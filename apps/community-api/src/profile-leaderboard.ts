import {
  accountFlags,
  OUTLIER_MULTIPLE,
  PROFILE_MIN_SAMPLE,
  PROFILE_RECENT_DAYS,
  PROFILE_RECENT_MAX_POSTS,
} from '@feedsieve/metrics';
/**
 * 众包全站博主排行榜（基于 profile_accounts + profile_posts 预计算）：
 *
 * - 计算口径与主页洞察（@feedsieve/metrics profile.ts）一致：取近 90 天发出满 24 小时的原创/引用、
 *   非置顶、有浏览数帖子，每人最多取最新 100 条算中位浏览、中位点赞、爆款率（≥3×）、破圈力与中位收藏率。
 * - 只读公开聚合指标，不下发正文；强制过滤社区黑名单（accounts.listed = 1）、已确认公开 AI 号、
 *   维护者审计 AI 号，以及互关农场 / 异常关注比账号（accountFlags）。
 * - 零实时全表扫描：利用 profile_posts 主键 post_id（Twitter Snowflake 时间单调递增）范围扫描，
 *   计算结果作为紧凑 JSON 缓存进 meta 表（每 2 小时由 cron 刷新，请求侧带锁兜底防击穿）。
 */
import { and, eq, sql } from 'drizzle-orm';
import { getDb } from './db/client';
import {
  accounts as communityAccounts,
  aiAccountAudits,
  aiAccountVerdicts,
  meta,
  profileAccounts,
  profilePosts,
} from './db/schema';
import { compareText } from './lib/sql';
import { snowflakeCutoffForTime } from './profiles';

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const TWITTER_EPOCH = 1288834974657;

/** 与 profiles.ts 中的 flags 位编码一致：低 2 位类型（reply = 2），第 6 位（32）置顶。 */
const KIND_MASK = 0b11;
const KIND_REPLY = 2;
const PINNED_BIT = 1 << 5;

/** 成熟帖子门槛（24 小时），与 @feedsieve/metrics PROFILE_MATURE_HOURS 一致。 */
const MATURE_AGE_MS = 24 * HOUR_MS;
/** 统计窗口（90 天），与 PROFILE_RECENT_DAYS 一致。 */
export const LEADERBOARD_WINDOW_DAYS = PROFILE_RECENT_DAYS;
/** 活跃窗口（30 天）：活跃达标人数足够时，优先只展示近期仍有发帖的博主。 */
const ACTIVE_WINDOW_DAYS = 30;
/** 活跃池超过这么多人时过滤掉 30 天未发帖的休眠博主；冷启动不足时保留整个 90 天窗口。 */
const ACTIVE_POOL_FLOOR = 20;
/** 参与基线的最低成熟原帖数（与 PROFILE_MIN_SAMPLE 一致，确保点进详情一定算得出基线）。 */
export const LEADERBOARD_MIN_SAMPLE = PROFILE_MIN_SAMPLE;
/** 算中位收藏率需要的最低浏览量与最低带收藏样本数。 */
const SAVE_RATE_MIN_VIEWS = 100;
const SAVE_RATE_MIN_SAMPLE = 5;
/** 破圈力计算门槛：粉丝下限与平滑底座（避免百粉小号因基数极小失真）。 */
const BREAKOUT_MIN_FOLLOWERS = 100;
const BREAKOUT_FOLLOWER_FLOOR = 500;
/** 爆款率 / 收藏率保底入池的中位浏览下限（防极低浏览账号靠低基数占榜）。 */
const QUALITY_MIN_MEDIAN_VIEWS = 500;
/** 每个排序维度在全站 / 中文池里各保底取前这么多名，再合并去重。 */
const PER_METRIC_QUOTA = 40;
/** 最终快照最多保留的博主数。 */
export const LEADERBOARD_LIMIT = 200;
/** 快照有效期：2 小时（与 scheduled.ts 的 FULL_CRON 对齐）。 */
export const LEADERBOARD_TTL_MS = 2 * HOUR_MS;
/** 重算锁超时：避免并发请求重复扫表。 */
const LEADERBOARD_LOCK_MS = 120_000;

export const LEADERBOARD_KEY = 'profiles:leaderboard:v1';
const LEADERBOARD_LOCK_KEY = 'profiles:leaderboard-lock:v1';

/** 中文帖占比达到该阈值即标记主语言为 zh，照顾中英混发的华人博主。 */
const ZH_SHARE_THRESHOLD = 0.35;

export interface LeaderboardCreator {
  handle: string;
  displayName?: string;
  avatarUrl?: string;
  verified?: boolean;
  followers?: number;
  followingCount?: number;
  tweets?: number;
  joinedAt?: number;
  /** 主语言（zh / en / ja 等） */
  lang?: string;
  /** 近 90 天参与基线的成熟原帖样本数（最高 100） */
  sample: number;
  /** 近 90 天成熟原帖中位浏览 */
  medianViews: number;
  /** 近 90 天成熟原帖中位点赞 */
  medianLikes: number;
  /** 爆款率（0–1，浏览 ≥ 3× 中位数的帖子占比） */
  outlierRate: number;
  /** 破圈力（中位浏览 ÷ max(粉丝数, 500)），缺粉丝或不足百粉时为 null */
  breakout: number | null;
  /** 中位收藏率（bookmarks ÷ views），样本不足时为 null */
  saveRate: number | null;
  /** 最新一条成熟原帖的发帖时间戳（ms） */
  lastPostAt: number;
}

export interface ProfileLeaderboard {
  generated_at: number;
  window_days: number;
  min_sample: number;
  creators: LeaderboardCreator[];
}

type RawCreatorRow = {
  handle: string;
  display_name: string | null;
  avatar_url: string | null;
  verified: number | null;
  followers: number | null;
  following_count: number | null;
  tweets: number | null;
  joined_at: number | null;
  sample: number;
  active_sample: number;
  median_views: number;
  median_likes: number;
  median_save_rate: number | null;
  save_sample: number;
  last_post_at: number;
  lang_total: number;
  zh_count: number;
  outlier_count: number;
  top_lang: string | null;
};

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function normalizeLang(lang: string | null): string | undefined {
  if (!lang) return undefined;
  const lower = lang.toLowerCase();
  if (lower.startsWith('zh')) return 'zh';
  return /^[a-z]{2,3}(-[a-z]{2,4})?$/.test(lower) ? lower : undefined;
}

function resolvePrimaryLang(row: RawCreatorRow): string | undefined {
  if (row.lang_total > 0 && row.zh_count / row.lang_total >= ZH_SHARE_THRESHOLD) return 'zh';
  return normalizeLang(row.top_lang);
}

function parseJson<T>(value: string | undefined): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

/**
 * 从多个维度（中位浏览、破圈力、爆款率、收藏率）在全站池与中文池各取保底名额合并，
 * 避免外文大号挤掉中文博主，或单一指标挤掉干货/黑马博主。
 */
function selectTopCreators(candidates: LeaderboardCreator[]): LeaderboardCreator[] {
  const picked = new Map<string, LeaderboardCreator>();
  const addTop = (
    pool: LeaderboardCreator[],
    filter: (c: LeaderboardCreator) => boolean,
    score: (c: LeaderboardCreator) => number,
    quota: number,
  ): void => {
    const ranked = pool
      .filter(filter)
      .toSorted(
        (a, b) =>
          score(b) - score(a) || b.medianViews - a.medianViews || compareText(a.handle, b.handle),
      )
      .slice(0, quota);
    for (const item of ranked) {
      if (!picked.has(item.handle)) picked.set(item.handle, item);
    }
  };

  const pools = [candidates, candidates.filter((c) => c.lang === 'zh')];
  for (const pool of pools) {
    if (pool.length === 0) continue;
    addTop(
      pool,
      () => true,
      (c) => c.medianViews,
      PER_METRIC_QUOTA,
    );
    addTop(
      pool,
      (c) => c.breakout !== null && c.medianViews >= QUALITY_MIN_MEDIAN_VIEWS,
      (c) => c.breakout!,
      PER_METRIC_QUOTA,
    );
    addTop(
      pool,
      (c) => c.medianViews >= QUALITY_MIN_MEDIAN_VIEWS && c.outlierRate > 0,
      (c) => c.outlierRate,
      PER_METRIC_QUOTA,
    );
    addTop(
      pool,
      (c) => c.saveRate !== null && c.medianViews >= QUALITY_MIN_MEDIAN_VIEWS,
      (c) => c.saveRate!,
      PER_METRIC_QUOTA,
    );
  }

  return [...picked.values()]
    .toSorted((a, b) => b.medianViews - a.medianViews || compareText(a.handle, b.handle))
    .slice(0, LEADERBOARD_LIMIT);
}

/** 实时执行一次聚合计算（供 cron 与带锁回源调用）。 */
export async function computeProfileLeaderboard(
  env: Cloudflare.Env,
  now = Date.now(),
): Promise<ProfileLeaderboard> {
  const db = getDb(env);
  const minPostId = snowflakeCutoffForTime(now - LEADERBOARD_WINDOW_DAYS * DAY_MS);
  const maxPostId = snowflakeCutoffForTime(now - MATURE_AGE_MS);
  const activeCutoff = snowflakeCutoffForTime(now - ACTIVE_WINDOW_DAYS * DAY_MS);

  const rows = await db.execute<RawCreatorRow>(sql`
    WITH recent_posts AS (
      SELECT
        p.creator_id,
        p.post_id,
        p.views,
        p.likes,
        p.bookmarks,
        p.lang,
        ROW_NUMBER() OVER (PARTITION BY p.creator_id ORDER BY p.post_id DESC) AS rn
      FROM ${profilePosts} p
      WHERE p.post_id >= ${minPostId}::bigint
        AND p.post_id <= ${maxPostId}::bigint
        AND p.views IS NOT NULL
        AND p.views > 0
        AND (p.flags & ${KIND_MASK}::smallint) <> ${KIND_REPLY}::smallint
        AND (p.flags & ${PINNED_BIT}::smallint) = 0
    ),
    capped AS (
      SELECT creator_id, post_id, views, likes, bookmarks, lang
      FROM recent_posts
      WHERE rn <= ${PROFILE_RECENT_MAX_POSTS}::int
    ),
    stats AS (
      SELECT
        creator_id,
        COUNT(*)::int AS sample,
        COUNT(*) FILTER (WHERE post_id >= ${activeCutoff}::bigint)::int AS active_sample,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY views)::double precision AS median_views,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY COALESCE(likes, 0))::double precision AS median_likes,
        percentile_cont(0.5) WITHIN GROUP (
          ORDER BY bookmarks::double precision / views::double precision
        ) FILTER (
          WHERE bookmarks IS NOT NULL AND views >= ${SAVE_RATE_MIN_VIEWS}::bigint
        )::double precision AS median_save_rate,
        COUNT(*) FILTER (
          WHERE bookmarks IS NOT NULL AND views >= ${SAVE_RATE_MIN_VIEWS}::bigint
        )::int AS save_sample,
        ((MAX(post_id) >> 22) + ${TWITTER_EPOCH}::bigint)::bigint AS last_post_at,
        COUNT(*) FILTER (
          WHERE lang IS NOT NULL
            AND lang NOT IN ('und', 'zxx', 'qme', 'qam', 'qct', 'qht', 'qst')
        )::int AS lang_total,
        COUNT(*) FILTER (WHERE lang LIKE 'zh%')::int AS zh_count
      FROM capped
      GROUP BY creator_id
      HAVING COUNT(*) >= ${LEADERBOARD_MIN_SAMPLE}::int
        AND percentile_cont(0.5) WITHIN GROUP (ORDER BY views) > 0
    ),
    outliers AS (
      SELECT
        c.creator_id,
        COUNT(*) FILTER (
          WHERE c.views >= s.median_views * ${OUTLIER_MULTIPLE}::double precision
        )::int AS outlier_count
      FROM capped c
      INNER JOIN stats s ON s.creator_id = c.creator_id
      GROUP BY c.creator_id
    ),
    top_langs AS (
      SELECT DISTINCT ON (creator_id)
        creator_id,
        lang
      FROM (
        SELECT creator_id, lang, COUNT(*) AS cnt
        FROM capped
        WHERE lang IS NOT NULL
          AND lang NOT IN ('und', 'zxx', 'qme', 'qam', 'qct', 'qht', 'qst')
        GROUP BY creator_id, lang
      ) ranked_langs
      ORDER BY creator_id, cnt DESC, lang ASC
    )
    SELECT
      a.handle,
      a.display_name,
      a.avatar_url,
      a.verified,
      a.followers,
      a.following_count,
      a.tweets,
      a.joined_at,
      s.sample,
      s.active_sample,
      s.median_views,
      s.median_likes,
      s.median_save_rate,
      s.save_sample,
      s.last_post_at,
      s.lang_total,
      s.zh_count,
      o.outlier_count,
      tl.lang AS top_lang
    FROM stats s
    INNER JOIN ${profileAccounts} a ON a.id = s.creator_id
    INNER JOIN outliers o ON o.creator_id = s.creator_id
    LEFT JOIN top_langs tl ON tl.creator_id = s.creator_id
    WHERE NOT EXISTS (
        SELECT 1 FROM ${communityAccounts} ca
        WHERE ca.handle = a.handle AND ca.listed = 1
      )
      AND NOT EXISTS (
        SELECT 1 FROM ${aiAccountVerdicts} av
        WHERE av.handle = a.handle AND av.confirmed = 1 AND av.verdict = 'ai'
      )
      AND NOT EXISTS (
        SELECT 1 FROM ${aiAccountAudits} aa
        WHERE aa.handle = a.handle AND aa.active = 1
      )
  `);

  // 过滤互关农场 / 异常关注比小号，防止垃圾增长号占榜
  const eligibleRows = rows.filter((row) => {
    const followers = row.followers ?? undefined;
    const followingCount = row.following_count ?? undefined;
    const joinedAt = row.joined_at ?? undefined;
    const flags = accountFlags({
      ...(followers !== undefined ? { followers } : {}),
      ...(followingCount !== undefined ? { followingCount } : {}),
      ...(joinedAt !== undefined ? { createdAt: joinedAt } : {}),
      now,
    });
    return !flags.mutualFollowFarm && !flags.abnormalFollowRatio;
  });

  const activeRows = eligibleRows.filter((row) => row.active_sample >= 1);
  const chosenRows = activeRows.length >= ACTIVE_POOL_FLOOR ? activeRows : eligibleRows;

  const candidates: LeaderboardCreator[] = chosenRows.map((row) => {
    const medianViews = Math.round(row.median_views);
    const medianLikes = Math.round(row.median_likes);
    const followers = row.followers ?? undefined;
    const breakout =
      followers !== undefined && followers >= BREAKOUT_MIN_FOLLOWERS
        ? round(row.median_views / Math.max(followers, BREAKOUT_FOLLOWER_FLOOR), 2)
        : null;
    const saveRate =
      row.save_sample >= SAVE_RATE_MIN_SAMPLE &&
      typeof row.median_save_rate === 'number' &&
      Number.isFinite(row.median_save_rate)
        ? round(Math.min(1, Math.max(0, row.median_save_rate)), 4)
        : null;
    const lang = resolvePrimaryLang(row);
    const item: LeaderboardCreator = {
      handle: row.handle,
      sample: row.sample,
      medianViews,
      medianLikes,
      outlierRate: round(row.sample > 0 ? row.outlier_count / row.sample : 0, 4),
      breakout,
      saveRate,
      lastPostAt: row.last_post_at,
    };
    if (row.display_name) item.displayName = row.display_name;
    if (row.avatar_url) item.avatarUrl = row.avatar_url;
    if (row.verified !== null) item.verified = row.verified === 1;
    if (followers !== undefined) item.followers = followers;
    if (row.following_count !== null) item.followingCount = row.following_count;
    if (row.tweets !== null) item.tweets = row.tweets;
    if (row.joined_at !== null) item.joinedAt = row.joined_at;
    if (lang) item.lang = lang;
    return item;
  });

  return {
    generated_at: now,
    window_days: LEADERBOARD_WINDOW_DAYS,
    min_sample: LEADERBOARD_MIN_SAMPLE,
    creators: selectTopCreators(candidates),
  };
}

async function readLeaderboard(env: Cloudflare.Env): Promise<ProfileLeaderboard | null> {
  const stored = await getDb(env)
    .select({ value: meta.value })
    .from(meta)
    .where(eq(meta.key, LEADERBOARD_KEY));
  const board = parseJson<ProfileLeaderboard>(stored[0]?.value);
  return board && Array.isArray(board.creators) && typeof board.generated_at === 'number'
    ? board
    : null;
}

async function saveLeaderboard(env: Cloudflare.Env, board: ProfileLeaderboard): Promise<void> {
  await getDb(env)
    .insert(meta)
    .values({ key: LEADERBOARD_KEY, value: JSON.stringify(board) })
    .onConflictDoUpdate({ target: meta.key, set: { value: sql`excluded.value` } });
}

async function takeLock(env: Cloudflare.Env, now: number): Promise<string | null> {
  const token = `${now}:${crypto.randomUUID()}`;
  const rows = await getDb(env)
    .insert(meta)
    .values({ key: LEADERBOARD_LOCK_KEY, value: token })
    .onConflictDoUpdate({
      target: meta.key,
      set: { value: sql`excluded.value` },
      setWhere: sql`split_part(${meta.value}, ':', 1)::bigint < ${now - LEADERBOARD_LOCK_MS}`,
    })
    .returning({ key: meta.key });
  return rows.length > 0 ? token : null;
}

function isFresh(board: ProfileLeaderboard | null, now: number): board is ProfileLeaderboard {
  return board !== null && now - board.generated_at < LEADERBOARD_TTL_MS;
}

/** cron 定时刷新快照：强制重算并覆盖 meta 中的缓存。 */
export async function refreshProfileLeaderboard(
  env: Cloudflare.Env,
  now = Date.now(),
): Promise<ProfileLeaderboard> {
  const board = await computeProfileLeaderboard(env, now);
  await saveLeaderboard(env, board);
  return board;
}

/**
 * 公开读取博主排行榜：缓存未过期直接返回；过期后单请求抢锁重算，其余请求先回旧版，
 * 避免并发回源扫表。
 */
export async function getProfileLeaderboard(
  env: Cloudflare.Env,
  now = Date.now(),
): Promise<ProfileLeaderboard> {
  const current = await readLeaderboard(env);
  if (isFresh(current, now)) return current;
  const token = await takeLock(env, now);
  if (!token) return current ?? computeProfileLeaderboard(env, now);
  const db = getDb(env);
  try {
    const latest = await readLeaderboard(env);
    if (isFresh(latest, now)) return latest;
    const next = await computeProfileLeaderboard(env, now);
    await saveLeaderboard(env, next);
    return next;
  } catch (error) {
    if (!current) throw error;
    console.error('[community-api] profile leaderboard rebuild failed', error);
    return current;
  } finally {
    await db
      .delete(meta)
      .where(and(eq(meta.key, LEADERBOARD_LOCK_KEY), eq(meta.value, token)))
      .catch(() => undefined);
  }
}
