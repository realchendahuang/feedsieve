/**
 * 公示站数据服务函数（KOSX data.functions.ts 同款模式）：
 * SSR loader 在同一 Worker 内直接调现有取数函数（roster / R2 词库），
 * 不要走 HTTP 自调用；客户端 hydration 后再需要的数据走这些
 * server function 的 RPC 端点，口径与 /v1 同源。
 */
import { createServerFn } from '@tanstack/react-start';
import { env } from 'cloudflare:workers';
import { describeDbError } from '../db/client';
import type { HotBoards } from '../hot';
import type { PacksCatalogPayload } from '../packs-catalog';
import type { ProfileLeaderboard } from '../profile-leaderboard';
import {
  getPublicRoster,
  sliceBlacklistPage,
  type BlacklistPageData,
  type BlacklistSortDir,
  type BlacklistSortKey,
  type RosterPayload,
} from '../roster';

export const getRosterData = createServerFn({ method: 'GET' }).handler(
  async (): Promise<RosterPayload | null> => getPublicRoster(env),
);

function parseBlacklistSort(value: unknown): BlacklistSortKey {
  return value === 'report_count' || value === 'updated_at' ? value : 'net_votes';
}

function parseBlacklistDir(value: unknown): BlacklistSortDir {
  return value === 'asc' ? 'asc' : 'desc';
}

/** 黑名单公示页的瘦身分页 loader：SSR 首屏只序列化第 1 页（100 条），避免整份快照塞进 HTML。 */
export const getBlacklistPageData = createServerFn({ method: 'GET' })
  .validator(
    (data?: {
      page?: number;
      query?: string;
      sort?: BlacklistSortKey;
      dir?: BlacklistSortDir;
    }) => ({
      page:
        typeof data?.page === 'number' && Number.isFinite(data.page)
          ? Math.max(0, Math.floor(data.page))
          : 0,
      query: typeof data?.query === 'string' ? data.query.slice(0, 64) : '',
      sort: parseBlacklistSort(data?.sort),
      dir: parseBlacklistDir(data?.dir),
    }),
  )
  .handler(async ({ data }): Promise<BlacklistPageData | null> => {
    const roster = await getPublicRoster(env);
    if (!roster) return null;
    return sliceBlacklistPage(roster, {
      page: data.page,
      query: data.query,
      sort: data.sort,
      dir: data.dir,
    });
  });

/** 白名单/抢救公示面的瘦身 loader：这两个页面用不到 blacklist.entries（含全部
 *  证据字段），整份 RosterPayload 反序列化进 HTML 是公示站最重两页的传输放大。 */
export interface WhitelistRosterData {
  snapshot_version: string;
  whitelist: Pick<RosterPayload['whitelist'], 'maintained' | 'verified'>;
}

export const getWhitelistData = createServerFn({ method: 'GET' }).handler(
  async (): Promise<WhitelistRosterData | null> => {
    const roster = await getPublicRoster(env);
    if (!roster) return null;
    return {
      snapshot_version: roster.snapshot_version,
      whitelist: { maintained: roster.whitelist.maintained, verified: roster.whitelist.verified },
    };
  },
);

/** 词库公示面：latest manifest + 版本化 official.json（R2 内部直读，与 /v1 同源） */
export interface KeywordPackView {
  id: string;
  name: { zh: string } | null;
  rules: Array<{ phrase: string }>;
}
export interface KeywordPublicData {
  pack_version: string;
  signed: boolean;
  total_rules: number;
  packs: KeywordPackView[];
}

export const getKeywordData = createServerFn({
  method: 'GET',
}).handler(async (): Promise<KeywordPublicData | null> => {
  const manifestObject = await env.KEYWORD_PACKS?.get('keyword-packs/latest.json');
  const manifestRaw = manifestObject ? await manifestObject.text() : null;
  if (!manifestRaw) return null;
  let manifestVersion: string;
  let signed: boolean;
  try {
    const manifest = JSON.parse(manifestRaw) as { pack_version?: unknown; signature?: unknown };
    if (typeof manifest.pack_version !== 'string') return null;
    manifestVersion = manifest.pack_version;
    signed = manifest.signature != null;
  } catch {
    return null;
  }
  // 词库包发布后不可变：解析结果按 pack_version 模块级 memo，
  // 词库 Tab 的每次 SSR 请求只读一个小 manifest
  if (keywordMemo && keywordMemo.version === manifestVersion) return keywordMemo.value;

  const bodyObject = await env.KEYWORD_PACKS?.get(
    `keyword-packs/${encodeURIComponent(manifestVersion)}/official.json`,
  );
  const bodyRaw = bodyObject ? await bodyObject.text() : null;
  if (!bodyRaw) return null;
  let body: {
    packs?: Array<{ id?: unknown; name?: unknown; rules?: Array<Record<string, unknown>> }>;
  };
  try {
    body = JSON.parse(bodyRaw) as typeof body;
  } catch {
    return null;
  }
  const packs: KeywordPackView[] = (body.packs ?? [])
    .filter(
      (p): p is object =>
        typeof p === 'object' && p !== null && typeof (p as { id?: unknown }).id === 'string',
    )
    .map((p) => {
      const raw = p as { id: string; name?: { zh?: unknown }; rules?: unknown };
      const list = Array.isArray(raw.rules) ? (raw.rules as Array<Record<string, unknown>>) : [];
      return {
        id: raw.id,
        name: typeof raw.name?.zh === 'string' ? { zh: raw.name.zh } : null,
        rules: rawRulesToPhrases(list),
      };
    });
  const total = packs.reduce((n, p) => n + p.rules.length, 0);
  const value: KeywordPublicData = {
    pack_version: manifestVersion,
    signed,
    total_rules: total,
    packs,
  };
  keywordMemo = { version: manifestVersion, value };
  return value;
});

let keywordMemo: { version: string; value: KeywordPublicData } | null = null;

function rawRulesToPhrases(raw: Array<Record<string, unknown>>): Array<{ phrase: string }> {
  return raw
    .map((rule) =>
      typeof rule.phrase === 'string' ? rule.phrase : typeof rule.id === 'string' ? rule.id : '',
    )
    .filter((phrase) => phrase.length > 0)
    .map((phrase) => ({ phrase }));
}

/** AI 回复检测公开结果页（/ai/:handle）：只给可公开的结论，单人未确认的显示「待复核」（见 ai-accounts/public-page.ts） */
export const getAiPublicData = createServerFn({ method: 'GET' })
  .validator((data: { handle: string }) => ({ handle: (data?.handle ?? '').slice(0, 32) }))
  .handler(async ({ data }) => {
    const { getAiPublic } = await import('../ai-accounts/public-page');
    return getAiPublic(env, data.handle);
  });

/** AI 广场（/ai）：可公示的 AI / 疑似账号聚合，含主页画像与最近回复样本（见 ai-accounts/square.ts） */
export const getAiSquareData = createServerFn({ method: 'GET' }).handler(async () => {
  const { listAiSquare } = await import('../ai-accounts/square');
  return listAiSquare(env);
});

/** AI 广场单人详情（/ai/:handle）：广场口径的完整条目；不可公示返回 null */
export const getAiSquareDetail = createServerFn({ method: 'GET' })
  .validator((data: { handle: string }) => ({ handle: (data?.handle ?? '').slice(0, 32) }))
  .handler(async ({ data }) => {
    const { getAiSquareDetail: load } = await import('../ai-accounts/square');
    return load(env, data.handle);
  });

/** 全站 X 热榜（/hot）：实时飙升与 24 小时热帖，与 GET /v1/hot 同源（见 hot.ts） */
export const getHotBoardsData = createServerFn({ method: 'GET' }).handler(
  async (): Promise<HotBoards | null> => {
    try {
      const { getHotBoards } = await import('../hot');
      return await getHotBoards(env);
    } catch (error) {
      console.error(`[community-api] getHotBoardsData failed: ${describeDbError(error)}`);
      return null;
    }
  },
);

/** 创作者发现榜（/creators）：三段式净化预计算博主榜，与 GET /v1/profile-leaderboard 同源（见 profile-leaderboard.ts） */
export const getCreatorsLeaderboardData = createServerFn({ method: 'GET' }).handler(
  async (): Promise<ProfileLeaderboard | null> => {
    try {
      const { getProfileLeaderboard } = await import('../profile-leaderboard');
      return await getProfileLeaderboard(env);
    } catch (error) {
      console.error(`[community-api] getCreatorsLeaderboardData failed: ${describeDbError(error)}`);
      return null;
    }
  },
);

/** 社区规则包与 Starter Pack 目录（/packs）：静态捆绑预检数据，与 GET /v1/packs/* 同源（零数据库查询） */
export const getPacksCatalogData = createServerFn({ method: 'GET' }).handler(
  async (): Promise<PacksCatalogPayload | null> => {
    try {
      const { getPacksCatalog } = await import('../packs-catalog');
      return getPacksCatalog();
    } catch (error) {
      console.error(`[community-api] getPacksCatalogData failed: ${describeDbError(error)}`);
      return null;
    }
  },
);
