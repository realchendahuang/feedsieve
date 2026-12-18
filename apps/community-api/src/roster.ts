import { publicPolicy } from './reports';
/**
 * 公示数据端（/v1/roster/latest）：官网名单公示页的唯一数据源。
 *
 * 内容 = 最新已发布快照的公示面：黑名单条目（含证据明细）、推荐白名单
 * （博主宣言）、社区抢救名单（verified）。语义与扩展实际执行的名单严格同源
 * （同一份签名快照），公示页不读快照以外的表、不二次加工。
 * 字段口径与既有的可读公开名单 /v1/blocklist/latest.yaml 一致：证据帖 ID、
 * 外链域名、换号别名公开，第三方可独立核验；指纹是 64bit SimHash 单向哈希，
 * 在任何公开面都不承载可读内容，不进公示响应。
 */
import { getLatestSnapshot, getLatestSnapshotFile, SNAPSHOT_PACK } from './snapshot';

export interface RosterBlacklistEntry {
  handle: string;
  category: string;
  sources: string[];
  net_votes: number;
  report_count: number;
  rescue_count: number;
  maintainer_note?: string;
  first_seen_at: string;
  updated_at: string;
  aliases?: string[];
  evidence_post_ids?: string[];
  domains?: string[];
}

export interface RosterWhitelistEntry {
  handle: string;
  /** 显示昵称（whitelist.yaml 维护者填写的公开昵称） */
  name?: string;
  /** X 公开头像 URL（pbs.twimg.com），快照里展示用 */
  avatar_url?: string;
  note: string;
  added_at: string;
}

export interface RosterVerifiedEntry {
  handle: string;
  net_votes: number;
  rescue_count: number;
  report_count: number;
  updated_at: string;
}

export interface RosterPayload {
  snapshot_version: string;
  generated_at: string;
  /** 快照是否带发布者签名（公示页展示校验徽章用） */
  signed: boolean;
  policy: ReturnType<typeof publicPolicy>;
  blacklist: { count: number; entries: RosterBlacklistEntry[] };
  whitelist: { maintained: RosterWhitelistEntry[]; verified: RosterVerifiedEntry[] };
}

export type BlacklistSortKey = 'net_votes' | 'report_count' | 'updated_at';
export type BlacklistSortDir = 'desc' | 'asc';

/** 黑名单公示页按页返回的数据切片：避免把全量黑名单 + 白名单序列化进 SSR HTML。 */
export interface BlacklistPageData {
  snapshot_version: string;
  generated_at: string;
  signed: boolean;
  total_count: number;
  filtered_count: number;
  page: number;
  page_size: number;
  sort?: BlacklistSortKey;
  dir?: BlacklistSortDir;
  entries: RosterBlacklistEntry[];
}

export const BLACKLIST_PAGE_SIZE = 100;

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/**
 * 公示 roster 按 snapshot_version 模块级 memo：6 个 SSR 路由 / OG 卡 /
 * /v1/roster/latest 在同一个 isolate 生命周期里共享一次 R2 读 + 全量 parse。
 * 快照版本化且发布后不可变，换版本即自然失效；单槽覆盖（同版本内黑/白名单页与 OG 卡全共享）。
 */
let rosterMemo: { version: string; value: RosterPayload } | null = null;

export async function getPublicRoster(env: Cloudflare.Env): Promise<RosterPayload | null> {
  const latest = await getLatestSnapshot(env);
  if (!latest) return null;
  // manifest 很小，只取版本号做 memo 键；大 body 在 miss 时才拉
  let manifestVersion: string;
  try {
    const m = JSON.parse(latest.manifest) as { snapshot_version?: unknown };
    if (typeof m.snapshot_version !== 'string') return null;
    manifestVersion = m.snapshot_version;
  } catch {
    return null;
  }
  if (rosterMemo && rosterMemo.version === manifestVersion) return rosterMemo.value;

  const bodyRaw = await getLatestSnapshotFile(env, SNAPSHOT_PACK);
  if (!bodyRaw) return null;

  let generatedAt: unknown;
  let signature: unknown;
  let body: { entries?: unknown; whitelist?: unknown; verified?: unknown };
  try {
    const manifest = JSON.parse(latest.manifest) as {
      generated_at?: unknown;
      signature?: unknown;
    };
    generatedAt = manifest.generated_at;
    signature = manifest.signature;
    body = JSON.parse(bodyRaw) as typeof body;
  } catch {
    return null;
  }
  if (typeof generatedAt !== 'string') {
    return null;
  }

  const blacklist: RosterBlacklistEntry[] = [];
  if (Array.isArray(body.entries)) {
    for (const raw of body.entries) {
      if (typeof raw !== 'object' || raw === null) continue;
      const entry = raw as Record<string, unknown>;
      if (typeof entry.handle !== 'string' || typeof entry.category !== 'string') continue;
      blacklist.push({
        handle: entry.handle,
        category: entry.category,
        sources: asStringArray(entry.sources),
        net_votes: typeof entry.net_votes === 'number' ? entry.net_votes : 0,
        report_count: typeof entry.report_count === 'number' ? entry.report_count : 0,
        rescue_count: typeof entry.rescue_count === 'number' ? entry.rescue_count : 0,
        ...(typeof entry.maintainer_note === 'string' && entry.maintainer_note.length > 0
          ? { maintainer_note: entry.maintainer_note }
          : {}),
        first_seen_at: typeof entry.first_seen_at === 'string' ? entry.first_seen_at : '',
        updated_at: typeof entry.updated_at === 'string' ? entry.updated_at : '',
        ...(asStringArray(entry.aliases).length > 0
          ? { aliases: asStringArray(entry.aliases) }
          : {}),
        ...(asStringArray(entry.evidence_post_ids).length > 0
          ? { evidence_post_ids: asStringArray(entry.evidence_post_ids) }
          : {}),
        ...(asStringArray(entry.domains).length > 0
          ? { domains: asStringArray(entry.domains) }
          : {}),
      });
    }
  }

  const maintained: RosterWhitelistEntry[] = [];
  if (Array.isArray(body.whitelist)) {
    for (const raw of body.whitelist) {
      if (typeof raw !== 'object' || raw === null) continue;
      const entry = raw as Record<string, unknown>;
      if (typeof entry.handle !== 'string') continue;
      maintained.push({
        handle: entry.handle,
        ...(typeof entry.name === 'string' && entry.name.length > 0 ? { name: entry.name } : {}),
        ...(typeof entry.avatar_url === 'string' && entry.avatar_url.length > 0
          ? { avatar_url: entry.avatar_url }
          : {}),
        note: typeof entry.note === 'string' ? entry.note : '',
        added_at: typeof entry.added_at === 'string' ? entry.added_at : '',
      });
    }
  }

  const verified: RosterVerifiedEntry[] = [];
  if (Array.isArray(body.verified)) {
    for (const raw of body.verified) {
      if (typeof raw !== 'object' || raw === null) continue;
      const entry = raw as Record<string, unknown>;
      if (typeof entry.handle !== 'string') continue;
      verified.push({
        handle: entry.handle,
        net_votes: typeof entry.net_votes === 'number' ? entry.net_votes : 0,
        rescue_count: typeof entry.rescue_count === 'number' ? entry.rescue_count : 0,
        report_count: typeof entry.report_count === 'number' ? entry.report_count : 0,
        updated_at: typeof entry.updated_at === 'string' ? entry.updated_at : '',
      });
    }
  }

  const payload = {
    snapshot_version: manifestVersion,
    generated_at: generatedAt,
    signed: signature != null,
    policy: publicPolicy(),
    blacklist: { count: blacklist.length, entries: blacklist },
    whitelist: { maintained, verified },
  };
  rosterMemo = { version: payload.snapshot_version, value: payload };
  sortedBlacklistMemo = null;
  return payload;
}

let sortedBlacklistMemo: { version: string; entries: RosterBlacklistEntry[] } | null = null;

/** 按净票降序缓存当前快照版本的黑名单列表，服务端分页/搜索零重复排序。 */
function sortedBlacklistOf(roster: RosterPayload): RosterBlacklistEntry[] {
  if (sortedBlacklistMemo && sortedBlacklistMemo.version === roster.snapshot_version) {
    return sortedBlacklistMemo.entries;
  }
  const entries = roster.blacklist.entries.toSorted((a, b) => b.net_votes - a.net_votes);
  sortedBlacklistMemo = { version: roster.snapshot_version, entries };
  return entries;
}

function compareBlacklistEntries(
  a: RosterBlacklistEntry,
  b: RosterBlacklistEntry,
  sort: BlacklistSortKey,
  dir: BlacklistSortDir,
): number {
  let diff = 0;
  if (sort === 'report_count') {
    diff = a.report_count - b.report_count;
  } else if (sort === 'updated_at') {
    diff = a.updated_at.localeCompare(b.updated_at);
  } else {
    diff = a.net_votes - b.net_votes;
  }
  if (diff === 0) {
    diff = a.net_votes - b.net_votes;
  }
  if (diff === 0) {
    return a.handle.localeCompare(b.handle);
  }
  return dir === 'asc' ? diff : -diff;
}

/** 从公示快照里切出黑名单单页（支持按 handle 子串搜索与排序）。 */
export function sliceBlacklistPage(
  roster: RosterPayload,
  options: {
    page?: number;
    query?: string;
    pageSize?: number;
    sort?: BlacklistSortKey;
    dir?: BlacklistSortDir;
  } = {},
): BlacklistPageData {
  const pageSize = Math.max(1, Math.min(200, Math.floor(options.pageSize ?? BLACKLIST_PAGE_SIZE)));
  const q = (options.query ?? '').trim().toLowerCase().replace(/^@/, '');
  const sort: BlacklistSortKey = options.sort ?? 'net_votes';
  const dir: BlacklistSortDir = options.dir ?? 'desc';
  const base =
    sort === 'net_votes' && dir === 'desc'
      ? sortedBlacklistOf(roster)
      : roster.blacklist.entries.toSorted((a, b) => compareBlacklistEntries(a, b, sort, dir));
  const filtered = q ? base.filter((entry) => entry.handle.toLowerCase().includes(q)) : base;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const requestedPage = Number.isFinite(options.page) ? Math.floor(options.page!) : 0;
  const page = Math.max(0, Math.min(requestedPage, pages - 1));
  return {
    snapshot_version: roster.snapshot_version,
    generated_at: roster.generated_at,
    signed: roster.signed,
    total_count: roster.blacklist.count,
    filtered_count: filtered.length,
    page,
    page_size: pageSize,
    sort,
    dir,
    entries: filtered.slice(page * pageSize, (page + 1) * pageSize),
  };
}
