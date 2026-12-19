/**
 * AI 号广场（/ai）：把「可以公示的 AI / 疑似 AI 账号」聚合起来给访客看。
 *
 * 可公示口径与 `lookup.ts` 的 listAiAccounts 完全同源 —— 这里抄的是同一段 where：
 *   1. 真人票 ≥ 3 且不落后 → 社区认为真人 / 争议，不进广场；
 *   2. 模型判 ai / suspect 且未过期且被第二个独立安装印证（confirmed=1）；或
 *   3. 社区「是 AI」票 ≥ 3 且领先。
 * 不再另立阈值：广场只做聚合，把主页画像、互动指标、最近回复样本拼上去。
 *
 * 数据来源：ai_account_verdicts（判定）/ ai_account_votes（票）/ profile_accounts（画像）
 * / ai_account_samples（回复样本，由 judge 落库与回填脚本写入）。
 */
import { sql } from 'drizzle-orm';
import { getDb } from '../db/client';
import { parseRhythm } from './check';
import { AI_LIST_MIN_VOTES, AI_VOTE_MIN_NETS } from './vote';

const HANDLE = /^[a-z0-9_]{1,15}$/;
/** 列表卡片带最近 3 条，详情页带 12 条 */
const LIST_SAMPLES = 3;
const DETAIL_SAMPLES = 12;
/** 页面展示的正文长度（库里的样本最多 200 码点，见 evidence.MAX_REPLY_CHARS） */
const VIEW_TEXT_CHARS = 120;

export type SquareKind = 'ai' | 'suspect';

/** 条目来源：模型判定 / 社区投票 / 维护者审计收录 */
export type SquareOrigin = 'model' | 'community' | 'maintainer';

/** 维护者审计收录的公开说明（合并到模型/社区条目上时也带） */
export interface AiSquareAudit {
  category: string;
  note: string;
  evidencePostIds: string[];
}

export interface AiSampleView {
  tweetId: string;
  /** 已截断到 120 码点 */
  text: string;
  parentText: string | null;
  /** Unix 秒 */
  postedAt: number | null;
  gapSeconds: number | null;
  url: string;
}

export interface AiSquareEntry {
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
  kind: SquareKind;
  /** 条目的权威来源；maintainer = 维护者审计收录（没有模型分与互动指标） */
  origin: SquareOrigin;
  /** 维护者审计收录信息；没有就是 null */
  audit: AiSquareAudit | null;
  /** 0–1；社区投票入名单但没有模型分时为 null */
  score: number | null;
  listed: boolean;
  votes: { ai_count: number; human_count: number };
  rhythm: {
    fast: number;
    short: number;
    cv: number;
    medianGap: number | null;
    span: number | null;
    authors: number | null;
    rounds: number | null;
  } | null;
  replyCount: number;
  blueVerified: boolean | null;
  /** Unix 秒 */
  judgedAt: number | null;
  /** Unix 秒 */
  expiresAt: number | null;
  /** 没采过主页就是 null —— 页面必须隐藏，不能显示 0 */
  profile: {
    followers: number | null;
    following: number | null;
    tweets: number | null;
    /** 毫秒（沿用 profile_accounts.joined_at 既有约定） */
    joinedAt: number | null;
    verified: boolean | null;
  } | null;
  /** 最近 N 条，按时间倒序；没有就是空数组 */
  samples: AiSampleView[];
}

export interface AiSquareCounts {
  all: number;
  ai: number;
  suspect: number;
  /** 带维护者审计收录信息的账号数（含与模型/社区条目合并的） */
  audit: number;
  listed: number;
}

export interface AiSquareData {
  /** Unix 秒 */
  generatedAt: number;
  counts: AiSquareCounts;
  entries: AiSquareEntry[];
}

type PublicRow = {
  handle: string;
  verdict: string | null;
  score: number | null;
  display_name: string | null;
  avatar_url: string | null;
  reply_count: number | null;
  rhythm: string | null;
  blue_verified: number | null;
  judged_at: number | null;
  expires_at: number | null;
  ai_count: number | string | null;
  human_count: number | string | null;
  listed: boolean;
  followers: number | string | null;
  following_count: number | string | null;
  tweets: number | string | null;
  joined_at: number | string | null;
  verified: number | null;
};

type SampleRow = {
  handle: string;
  tweet_id: string;
  parent_text: string | null;
  text: string;
  posted_at: number | string | null;
  gap_seconds: number | string | null;
};

type AuditRow = {
  handle: string;
  category: string;
  note: string;
  evidence_post_id: string | null;
  updated_at: number | string;
  display_name: string | null;
  avatar_url: string | null;
  followers: number | string | null;
  following_count: number | string | null;
  tweets: number | string | null;
  joined_at: number | string | null;
  verified: number | null;
};

/** postgres.js 的 bigint 可能回字符串，统一转成 number；NULL 保持 null */
function num(value: number | string | null | undefined): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** 按码点截断，去掉截断产生的孤立代理项 */
export function cutChars(value: string, max = VIEW_TEXT_CHARS): string {
  const chars = Array.from(value);
  if (chars.length <= max) return value;
  return chars
    .slice(0, max)
    .join('')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');
}

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const wrapped = result as { rows?: T[] } | null;
  return Array.isArray(wrapped?.rows) ? wrapped.rows : [];
}

/**
 * 取可公示账号的行（不取样本）。handles 给定时只查这些账号（详情页用）。
 * where 与 lookup.listAiAccounts 必须保持一致 —— 改一边就要改另一边。
 */
async function loadPublicRows(
  env: Cloudflare.Env,
  nowS: number,
  handles?: readonly string[],
): Promise<PublicRow[]> {
  const db = getDb(env);
  const handleList =
    handles && handles.length
      ? sql`(${sql.join(
          handles.map((h) => sql`${h}`),
          sql`, `,
        )})`
      : null;
  const voteHandleFilter = handleList ? sql` where handle in ${handleList}` : sql``;
  const handleFilter = handleList ? sql` and coalesce(v.handle, t.handle) in ${handleList}` : sql``;
  const aiNetOk = sql`(
    coalesce(t.ai_tagged, 0) = 0
    or coalesce(t.ai_nets, 0) >= ${AI_VOTE_MIN_NETS}
    or coalesce(t.ai, 0) - coalesce(t.ai_tagged, 0) >= ${AI_VOTE_MIN_NETS}
  )`;
  const humanNetOk = sql`(
    coalesce(t.human_tagged, 0) = 0
    or coalesce(t.human_nets, 0) >= ${AI_VOTE_MIN_NETS}
    or coalesce(t.human, 0) - coalesce(t.human_tagged, 0) >= ${AI_VOTE_MIN_NETS}
  )`;
  const aiEffective = sql`(coalesce(t.ai, 0) >= ${AI_LIST_MIN_VOTES} and ${aiNetOk})`;
  const humanEffective = sql`(coalesce(t.human, 0) >= ${AI_LIST_MIN_VOTES} and ${humanNetOk})`;
  const aiWin = sql`(${aiEffective} and (not ${humanEffective} or coalesce(t.ai, 0) > coalesce(t.human, 0)))`;
  const humanExcluded = sql`(${humanEffective} and (not ${aiEffective} or coalesce(t.human, 0) >= coalesce(t.ai, 0)))`;
  const result = await db.execute<PublicRow>(sql`
    with t as (
      select handle,
             count(*) filter (where vote = 'ai') as ai,
             count(ip_net) filter (where vote = 'ai') as ai_tagged,
             count(distinct ip_net) filter (where vote = 'ai') as ai_nets,
             count(*) filter (where vote = 'human') as human,
             count(ip_net) filter (where vote = 'human') as human_tagged,
             count(distinct ip_net) filter (where vote = 'human') as human_nets
      from ai_account_votes${voteHandleFilter}
      group by handle
    )
    select coalesce(v.handle, t.handle) as handle,
           case when v.verdict in ('ai', 'suspect') and v.expires_at > ${nowS}
                then v.verdict end as verdict,
           case when v.verdict in ('ai', 'suspect') and v.expires_at > ${nowS}
                then v.score end as score,
           -- 与 public-page.ts 一致：判定时记下的昵称/头像优先，缺了退回主页画像
           coalesce(v.display_name, p.display_name) as display_name,
           coalesce(v.avatar_url, p.avatar_url) as avatar_url,
           v.reply_count,
           v.rhythm,
           v.blue_verified,
           v.judged_at,
           v.expires_at,
           coalesce(t.ai, 0) as ai_count,
           coalesce(t.human, 0) as human_count,
           ${aiWin} as listed,
           p.followers,
           p.following_count,
           p.tweets,
           p.joined_at,
           p.verified
    from ai_account_verdicts v
    full outer join t on t.handle = v.handle
    left join profile_accounts p on p.handle = coalesce(v.handle, t.handle)
    where
      -- 有效真人阵营（≥ 3 且满足多网段独立性）胜出或与有效 AI 阵营持平（争议）：不进广场
      not ${humanExcluded}
      and (
        (v.verdict in ('ai', 'suspect') and v.expires_at > ${nowS} and v.confirmed = 1)
        or ${aiWin}
      )${handleFilter}
    order by coalesce(v.handle, t.handle) collate "C"
  `);
  return rowsOf<PublicRow>(result);
}

/**
 * 取样本：用窗口函数一次拿回所有账号各自的最近 perHandle 条（列表 3 / 详情 12）。
 * 账号量级 < 200，单条 SQL 足够。
 */
async function loadSamples(
  env: Cloudflare.Env,
  handles: readonly string[],
  perHandle: number,
): Promise<Map<string, AiSampleView[]>> {
  const out = new Map<string, AiSampleView[]>();
  if (!handles.length) return out;
  const result = await getDb(env).execute<SampleRow & { rn: number | string }>(sql`
    select handle, tweet_id, parent_text, text, posted_at, gap_seconds
    from (
      select handle, tweet_id, parent_text, text, posted_at, gap_seconds,
             row_number() over (
               partition by handle
               order by coalesce(posted_at, created_at) desc, tweet_id desc
             ) as rn
      from ai_account_samples
      where handle in (${sql.join(
        handles.map((h) => sql`${h}`),
        sql`, `,
      )})
    ) s
    where rn <= ${perHandle}
  `);
  for (const row of rowsOf<SampleRow & { rn: number | string }>(result)) {
    const list = out.get(row.handle) ?? [];
    list.push({
      tweetId: row.tweet_id,
      text: cutChars(row.text),
      parentText: row.parent_text,
      postedAt: num(row.posted_at),
      gapSeconds: num(row.gap_seconds),
      url: `https://x.com/${encodeURIComponent(row.handle)}/status/${row.tweet_id}`,
    });
    out.set(row.handle, list);
  }
  return out;
}

function toAuditPayload(row: AuditRow): AiSquareAudit {
  return {
    category: row.category,
    note: row.note,
    evidencePostIds: row.evidence_post_id ? [row.evidence_post_id] : [],
  };
}

/**
 * 取维护者审计收录行（不取样本）。
 *
 * 与模型/社区结论的优先级：账号一旦有「更权威的相反结论」，审计条目就不再展示——
 * - 社区真人票 ≥ 3 且不落后（含争议持平）；
 * - 未过期的已确认 human 判定。
 * 白名单 / 社区抢救名单（verified）由调用方在数据链路外排除（见 snapshot 的优先级口径），
 * 这里不重复实现；本表本身只放已核对过、不与这些名单冲突的账号。
 */
async function loadAuditRows(
  env: Cloudflare.Env,
  nowS: number,
  handles?: readonly string[],
): Promise<AuditRow[]> {
  const handleFilter =
    handles && handles.length
      ? sql` and a.handle in (${sql.join(
          handles.map((h) => sql`${h}`),
          sql`, `,
        )})`
      : sql``;
  const result = await getDb(env).execute<AuditRow>(sql`
    select a.handle, a.category, a.note, a.evidence_post_id, a.updated_at,
           p.display_name, p.avatar_url, p.followers, p.following_count,
           p.tweets, p.joined_at, p.verified
    from ai_account_audits a
    left join profile_accounts p on p.handle = a.handle
    where a.active = 1
      and not exists (
        select 1 from (
          select count(*) filter (where vote = 'human') as human,
                 count(ip_net) filter (where vote = 'human') as human_tagged,
                 count(distinct ip_net) filter (where vote = 'human') as human_nets,
                 count(*) filter (where vote = 'ai') as ai,
                 count(ip_net) filter (where vote = 'ai') as ai_tagged,
                 count(distinct ip_net) filter (where vote = 'ai') as ai_nets
          from ai_account_votes q
          where q.handle = a.handle
        ) t
        where t.human >= ${AI_LIST_MIN_VOTES}
          and (
            t.human_tagged = 0
            or t.human_nets >= ${AI_VOTE_MIN_NETS}
            or t.human - t.human_tagged >= ${AI_VOTE_MIN_NETS}
          )
          and (
            not (
              t.ai >= ${AI_LIST_MIN_VOTES}
              and (
                t.ai_tagged = 0
                or t.ai_nets >= ${AI_VOTE_MIN_NETS}
                or t.ai - t.ai_tagged >= ${AI_VOTE_MIN_NETS}
              )
            )
            or t.human >= t.ai
          )
      )
      and not exists (
        select 1 from ai_account_verdicts v
        where v.handle = a.handle
          and v.verdict = 'human'
          and v.confirmed = 1
          and v.expires_at > ${nowS}
      )${handleFilter}
    order by a.handle collate "C"
  `);
  return rowsOf<AuditRow>(result);
}

/** 只有维护者审计收录、没有模型判定/社区票的条目 */
function toAuditEntry(row: AuditRow): AiSquareEntry {
  const hasProfile =
    row.followers != null ||
    row.following_count != null ||
    row.tweets != null ||
    row.joined_at != null;
  const updatedAt = num(row.updated_at);
  return {
    handle: row.handle,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    kind: 'ai',
    origin: 'maintainer',
    audit: toAuditPayload(row),
    score: null,
    listed: false,
    votes: { ai_count: 0, human_count: 0 },
    rhythm: null,
    replyCount: 0,
    blueVerified: row.verified == null ? null : row.verified === 1,
    judgedAt: updatedAt,
    expiresAt: null,
    profile: hasProfile
      ? {
          followers: num(row.followers),
          following: num(row.following_count),
          tweets: num(row.tweets),
          joinedAt: num(row.joined_at),
          verified: row.verified == null ? null : row.verified === 1,
        }
      : null,
    samples: [],
  };
}

function toEntry(row: PublicRow, samples: AiSampleView[]): AiSquareEntry {
  const rhythm = parseRhythm(row.rhythm);
  // 有未过期模型判定 → model；只有社区票（无模型分）→ community；审计条目走 toAuditEntry
  const origin: SquareOrigin = row.verdict ? 'model' : 'community';
  const hasProfile =
    row.followers != null ||
    row.following_count != null ||
    row.tweets != null ||
    row.joined_at != null;
  return {
    handle: row.handle,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    kind: row.verdict === 'suspect' ? 'suspect' : 'ai',
    origin,
    audit: null,
    score: row.score ?? null,
    listed: row.listed,
    votes: { ai_count: num(row.ai_count) ?? 0, human_count: num(row.human_count) ?? 0 },
    rhythm: rhythm
      ? {
          fast: rhythm.fast,
          short: rhythm.short,
          cv: rhythm.cv,
          medianGap: num(rhythm.median_gap),
          span: num(rhythm.span),
          authors: num(rhythm.authors),
          rounds: num(rhythm.rounds),
        }
      : null,
    replyCount: num(row.reply_count) ?? 0,
    blueVerified: row.blue_verified == null ? null : row.blue_verified === 1,
    judgedAt: num(row.judged_at),
    expiresAt: num(row.expires_at),
    profile: hasProfile
      ? {
          followers: num(row.followers),
          following: num(row.following_count),
          tweets: num(row.tweets),
          joinedAt: num(row.joined_at),
          verified: row.verified == null ? null : row.verified === 1,
        }
      : null,
    samples,
  };
}

/** listed 优先，其次分数，最后按 handle 稳定排序 */
function compareEntries(a: AiSquareEntry, b: AiSquareEntry): number {
  if (a.listed !== b.listed) return a.listed ? -1 : 1;
  if (a.score !== b.score) {
    if (a.score == null) return 1;
    if (b.score == null) return -1;
    return b.score - a.score;
  }
  return a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0;
}

/** 广场列表：一次取全部可公示账号（当前量级 < 400，不分页） */
export async function listAiSquare(env: Cloudflare.Env, now = Date.now()): Promise<AiSquareData> {
  const nowS = Math.floor(now / 1000);
  const [rows, audits] = await Promise.all([loadPublicRows(env, nowS), loadAuditRows(env, nowS)]);
  const samples = await loadSamples(
    env,
    rows.map((r) => r.handle),
    LIST_SAMPLES,
  );
  // 维护者审计条目：与模型/社区条目同 handle 时只补审计说明（不覆盖更权威的分数与票数），
  // 否则作为独立条目展示。
  const auditByHandle = new Map(audits.map((audit) => [audit.handle, audit] as const));
  const entries = rows.map((row) => {
    const entry = toEntry(row, samples.get(row.handle) ?? []);
    const audit = auditByHandle.get(row.handle);
    if (audit) entry.audit = toAuditPayload(audit);
    return entry;
  });
  const listedHandles = new Set(entries.map((entry) => entry.handle));
  for (const audit of audits) {
    if (listedHandles.has(audit.handle)) continue;
    entries.push(toAuditEntry(audit));
  }
  entries.sort(compareEntries);
  const counts: AiSquareCounts = {
    all: entries.length,
    // 「AI 号」统计只算模型判定/社区票，维护者审计单独计数，避免把人工结论算成模型结论
    ai: entries.filter((e) => e.kind === 'ai' && e.origin !== 'maintainer').length,
    suspect: entries.filter((e) => e.kind === 'suspect').length,
    audit: entries.filter((e) => e.audit != null).length,
    listed: entries.filter((e) => e.listed).length,
  };
  return { generatedAt: nowS, counts, entries };
}

/** 单人详情：广场口径的完整条目（样本取最近 12 条）；不可展示返回 null */
export async function getAiSquareDetail(
  env: Cloudflare.Env,
  rawHandle: string,
  now = Date.now(),
): Promise<AiSquareEntry | null> {
  const handle = rawHandle.trim().replace(/^@/, '').toLowerCase();
  if (!HANDLE.test(handle)) return null;
  const nowS = Math.floor(now / 1000);
  const [rows, audits] = await Promise.all([
    loadPublicRows(env, nowS, [handle]),
    loadAuditRows(env, nowS, [handle]),
  ]);
  const row = rows[0];
  const audit = audits[0];
  if (row) {
    const samples = await loadSamples(env, [row.handle], DETAIL_SAMPLES);
    const entry = toEntry(row, samples.get(row.handle) ?? []);
    if (audit) entry.audit = toAuditPayload(audit);
    return entry;
  }
  if (!audit) return null;
  return toAuditEntry(audit);
}
