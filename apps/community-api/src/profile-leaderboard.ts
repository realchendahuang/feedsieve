import { accountFlags, OUTLIER_MULTIPLE, PROFILE_MIN_SAMPLE } from '@feedsieve/metrics';
/**
 * 众包全站博主排行榜（基于 profile_accounts + profile_posts 预计算）：
 *
 * - 取近 30 天发出满 24 小时的原创/引用、非置顶、有浏览数帖子（样本 ≥ 10 条），
 *   算中位浏览、中位点赞、爆款率（≥3×）、破圈力与中位收藏率。
 * - 三段式极速查询（1-pass 聚合，避免大表窗口排序与全表风控联查）：
 *   1. 单趟扫描近 30 天 profile_posts（走 post_id 主键范围索引）+ MODE() / percentile_cont / unnest 算出全部数值指标；
 *   2. 对 JS 初筛后的 Top 候选池（≤ 600 个 handle）并行按主键精确点查黑名单、未抵消举报、规则命中、AI 号与白名单；
 *   3. 对通过风控的非白名单候选池按 idx_profile_posts_creator 精确抽样最近 8 条正文，过 @feedsieve/detector、官方词库与推荐榜 NSFW 净化过滤。
 */
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { describeDbError, getDb } from './db/client';
import {
  accounts as communityAccounts,
  adminKeywordPacks,
  adminKeywordRules,
  aiAccountAudits,
  aiAccountVerdicts,
  maintainerBlocklist,
  maintainerWhitelist,
  meta,
  profileAccounts,
  profilePosts,
  ruleHits,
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
/** 榜单统计窗口：近 30 天活跃原创/引用帖。 */
export const LEADERBOARD_WINDOW_DAYS = 30;
/** 参与基线的最低成熟原帖数（与 PROFILE_MIN_SAMPLE 一致，确保点进详情一定算得出基线）。 */
export const LEADERBOARD_MIN_SAMPLE = PROFILE_MIN_SAMPLE;
/** 算中位收藏率需要的最低浏览量与最低带收藏样本数。 */
const SAVE_RATE_MIN_VIEWS = 100;
const SAVE_RATE_MIN_SAMPLE = 5;
/** 互动健康门槛：筛掉百万浏览却几乎零点赞的空流量/搬运/买量水号。 */
const MIN_MEDIAN_LIKES = 10;
const MIN_LIKE_RATE = 0.002;
/** 破圈力计算门槛：粉丝至少 1000 且以 2000 做底座平滑，防百粉盗号小号蹭波流量屠榜。 */
const BREAKOUT_MIN_FOLLOWERS = 1_000;
const BREAKOUT_FOLLOWER_FLOOR = 2_000;
/** 爆款率 / 收藏率保底入池的中位浏览下限（防极低浏览账号靠低基数占榜）。 */
const QUALITY_MIN_MEDIAN_VIEWS = 500;
/** 近期内容审查抽样条数（仅对入围候选人点查）。 */
const SNIPPET_AUDIT_LIMIT = 8;
/** 风控与正文复核阶段每维度每语言池预抽候选名额（留足被黑名单/NSFW 剔除后的余量）。 */
const AUDIT_POOL_QUOTA = 120;
/** 近期有效文字均值下限（去掉 t.co 短链与空白后，筛掉纯擦边色图/一句撩人水号，留下真正写内容的博主）。 */
const MIN_AVG_TEXT_LEN_ZH = 20;
const MIN_AVG_TEXT_LEN_OTHER = 30;
/** 近期抽样正文去重比率下限：筛掉反复发同一套推广模板（如 AI 图生视频引流）的复读机账号。 */
const MIN_UNIQUE_SNIPPET_RATIO = 0.65;
/** 每个排序维度在全站 / 中文池里各保底取前这么多名，再合并去重。 */
const PER_METRIC_QUOTA = 40;
/** 最终快照最多保留的博主数。 */
export const LEADERBOARD_LIMIT = 200;
/** 快照有效期：2 小时（与 scheduled.ts 的 FULL_CRON 对齐）。 */
export const LEADERBOARD_TTL_MS = 2 * HOUR_MS;
/** 重算锁超时：避免并发请求重复扫表。 */
const LEADERBOARD_LOCK_MS = 120_000;

export const LEADERBOARD_KEY = 'profiles:leaderboard:v4';
const LEADERBOARD_LOCK_KEY = 'profiles:leaderboard-lock:v4';

/** 中文帖占比达到该阈值即标记主语言为 zh，照顾中英混发的华人博主。 */
const ZH_SHARE_THRESHOLD = 0.35;

/**
 * 仅用于公共推荐榜的成人 / NSFW / 擦边引流净化规则（绝不用于拉黑或标黄用户账号）。
 * 账号 handle / 昵称命中任意一条即剔除；近期抽样帖子正文命中即剔除。
 */
const BOARD_NSFW_IDENTITY_RE =
  /(?:onlyfans|pornhub|xvideos|xnxx|jav(?:hd|bus|db)?|goojav|hentai|nsfw|horny|waifu|nudes?|xxx|18\+|r18|r-?18|ecchi|erotic|boobs|pussy|dick|cock|fuck|milf|slut|fetish|bdsm|cams?girl|escort|gangbang|biantai|\bsex\b|sex(?:y|girl|video)|flndsex|av女|成人|色情|淫妻|双飞|约炮|约啪|福利姬|福利群|精品视频|黑料|吃瓜网|门事件|露出|反差|母狗|骚货|调教|足控|恋足|黑丝|白丝|肉丝|丝袜|萝莉|爆乳|巨乳|大奶|奶妹|奶白|咪咪|嫩模|小婊|嫩鲍|鲍鱼|自慰|潮吹|内射|做爱|性爱|情色|涩图|黄片|片源|看片|私拍|旅拍|门槛|电报群|tg群|进群看|完整版在|同城约|外围|楼凤|嫩妹|御姐|人妻|绿帽|口交|后入|无码|有码|av资源|里番|本子|同人本|肉番|拉丝大赛|女菩萨|🍑|🔞)/iu;

const BOARD_NSFW_POST_RE =
  /(?:onlyfans\.com|pornhub|xvideos|xnxx|my\.fans|fansly|candfans|fantia|dlsite|porn|nsfw|hentai|horny|nude|xxx|18\+|r18|bdsm|fetish|gangbang|淫妻|双飞|约炮|约啪|福利姬|福利群|精品视频|黑料|门事件|露出|反差婊|母狗|骚货|调教|足控|恋足|自慰|潮吹|内射|做爱|性爱|色情|成人视频|黄片|看片|无码|有码|里番|肉番|嫩鲍|口交|后入|绿帽|楼凤|外围|同城约|门槛群|进群看完整|主页看完整|评论区看完整|私信发原图|点赞私发|置顶有惊喜|免费看完整版|高清完整版|私拍|电报看|飞机群|榨干你|苦茶子|图生视频.{0,30}(?:女神|疯狂|摇摆|自定义)|女神变女友|建议自定义.{0,12}效果更好)/iu;

const BOARD_SEXY_EMOJI_RE = /[💦🍑🍆🍒👅🔞👙💋]/u;
const BOARD_SEXY_TEASE_RE =
  /(?:私信|门槛|进群|电报|福利|原图|完整版|约|夹|湿|骚|舔|丝袜|黑丝|白丝|胸|乳|腿|臀|腰|娇喘|老公|主人|哥哥|爸爸)/u;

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
  /** 近 30 天参与基线的成熟原帖样本数 */
  sample: number;
  /** 近 30 天成熟原帖中位浏览 */
  medianViews: number;
  /** 近 30 天成熟原帖中位点赞 */
  medianLikes: number;
  /** 爆款率（0–1，浏览 ≥ 3× 中位数的帖子占比） */
  outlierRate: number;
  /** 破圈力（中位浏览 ÷ max(粉丝数, 2000)），缺粉丝或不足千粉时为 null */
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
  creator_id: number;
  handle: string;
  display_name: string | null;
  avatar_url: string | null;
  verified: number | null;
  followers: number | null;
  following_count: number | null;
  tweets: number | null;
  joined_at: number | null;
  sample: number;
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

type CandidateWithMeta = {
  creatorId: number;
  item: LeaderboardCreator;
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

function stripUrls(text: string): string {
  return text.replace(/https?:\/\/\S+/gu, '').trim();
}

function hasNsfwIdentity(handle: string, displayName: string | null | undefined): boolean {
  if (BOARD_NSFW_IDENTITY_RE.test(handle)) return true;
  if (displayName && BOARD_NSFW_IDENTITY_RE.test(displayName)) return true;
  return false;
}

function hasNsfwPost(text: string): boolean {
  if (BOARD_NSFW_POST_RE.test(text)) return true;
  if (BOARD_SEXY_EMOJI_RE.test(text) && BOARD_SEXY_TEASE_RE.test(text)) return true;
  return false;
}

function matchesKeywordPhrase(haystackLower: string, phrases: readonly string[]): boolean {
  for (const phrase of phrases) {
    if (phrase.length >= 2 && haystackLower.includes(phrase)) return true;
  }
  return false;
}

/**
 * 从多个维度（中位浏览、破圈力、爆款率、收藏率）在全站池与中文池各取保底名额合并，
 * 避免外文大号挤掉中文博主，或单一指标挤掉干货/黑马博主。
 */
function pickByQuota<T extends { item: LeaderboardCreator }>(
  candidates: readonly T[],
  perMetricQuota: number,
  limit: number,
): T[] {
  const picked = new Map<string, T>();
  const addTop = (
    pool: readonly T[],
    filter: (c: LeaderboardCreator) => boolean,
    score: (c: LeaderboardCreator) => number,
  ): void => {
    const ranked = pool
      .filter((entry) => filter(entry.item))
      .toSorted(
        (a, b) =>
          score(b.item) - score(a.item) ||
          b.item.medianViews - a.item.medianViews ||
          compareText(a.item.handle, b.item.handle),
      )
      .slice(0, perMetricQuota);
    for (const entry of ranked) {
      if (!picked.has(entry.item.handle)) picked.set(entry.item.handle, entry);
    }
  };

  const pools = [candidates, candidates.filter((entry) => entry.item.lang === 'zh')];
  for (const pool of pools) {
    if (pool.length === 0) continue;
    addTop(
      pool,
      () => true,
      (c) => c.medianViews,
    );
    addTop(
      pool,
      (c) => c.breakout !== null && c.medianViews >= QUALITY_MIN_MEDIAN_VIEWS,
      (c) => c.breakout!,
    );
    addTop(
      pool,
      (c) => c.medianViews >= QUALITY_MIN_MEDIAN_VIEWS && c.outlierRate > 0,
      (c) => c.outlierRate,
    );
    addTop(
      pool,
      (c) => c.saveRate !== null && c.medianViews >= QUALITY_MIN_MEDIAN_VIEWS,
      (c) => c.saveRate!,
    );
  }

  return [...picked.values()]
    .toSorted(
      (a, b) =>
        b.item.medianViews - a.item.medianViews || compareText(a.item.handle, b.item.handle),
    )
    .slice(0, limit);
}

/** 实时执行一次聚合计算（供 cron 与带锁回源调用）。 */
export async function computeProfileLeaderboard(
  env: Cloudflare.Env,
  now = Date.now(),
): Promise<ProfileLeaderboard> {
  const db = getDb(env);
  const { detect, DEFAULT_HEURISTICS } = await import('@feedsieve/detector');
  const minPostId = snowflakeCutoffForTime(now - LEADERBOARD_WINDOW_DAYS * DAY_MS);
  const maxPostId = snowflakeCutoffForTime(now - MATURE_AGE_MS);

  // 第一段：单趟扫描近 30 天 profile_posts（走主键范围扫描，零窗口函数、零外部风控联查、零读正文）
  const [rows, activeKeywordRows] = await Promise.all([
    db.execute<RawCreatorRow>(sql`
      WITH stats AS (
        SELECT
          creator_id,
          COUNT(*)::int AS sample,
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
          COUNT(*) FILTER (WHERE lang LIKE 'zh%')::int AS zh_count,
          MODE() WITHIN GROUP (ORDER BY lang) FILTER (
            WHERE lang IS NOT NULL
              AND lang NOT IN ('und', 'zxx', 'qme', 'qam', 'qct', 'qht', 'qst')
          ) AS top_lang,
          ARRAY_AGG(views) AS views_arr
        FROM ${profilePosts}
        WHERE post_id >= ${minPostId}::bigint
          AND post_id <= ${maxPostId}::bigint
          AND views IS NOT NULL
          AND views > 0
          AND (flags & ${KIND_MASK}::smallint) <> ${KIND_REPLY}::smallint
          AND (flags & ${PINNED_BIT}::smallint) = 0
        GROUP BY creator_id
        HAVING COUNT(*) >= ${LEADERBOARD_MIN_SAMPLE}::int
          AND percentile_cont(0.5) WITHIN GROUP (ORDER BY views) > 0
          AND percentile_cont(0.5) WITHIN GROUP (ORDER BY COALESCE(likes, 0)) >= ${MIN_MEDIAN_LIKES}::double precision
      )
      SELECT
        a.id AS creator_id,
        a.handle,
        a.display_name,
        a.avatar_url,
        a.verified,
        a.followers,
        a.following_count,
        a.tweets,
        a.joined_at,
        s.sample,
        s.median_views,
        s.median_likes,
        s.median_save_rate,
        s.save_sample,
        s.last_post_at,
        s.lang_total,
        s.zh_count,
        s.top_lang,
        (
          SELECT COUNT(*)::int
          FROM unnest(s.views_arr) AS v
          WHERE v >= s.median_views * ${OUTLIER_MULTIPLE}::double precision
        ) AS outlier_count
      FROM stats s
      INNER JOIN ${profileAccounts} a ON a.id = s.creator_id
    `),
    db
      .select({ phrase: adminKeywordRules.phrase })
      .from(adminKeywordRules)
      .innerJoin(adminKeywordPacks, eq(adminKeywordPacks.id, adminKeywordRules.packId))
      .where(and(eq(adminKeywordRules.active, 1), eq(adminKeywordPacks.active, 1))),
  ]);

  const keywordPhrases = activeKeywordRows
    .map((r) => r.phrase.trim().toLowerCase())
    .filter((p) => p.length >= 2);

  // 内存初筛：互关农场、空流量号、handle/昵称 NSFW 与官方词库
  const preFiltered: CandidateWithMeta[] = [];
  for (const row of rows) {
    const followers = row.followers ?? undefined;
    const followingCount = row.following_count ?? undefined;
    const joinedAt = row.joined_at ?? undefined;
    const flags = accountFlags({
      ...(followers !== undefined ? { followers } : {}),
      ...(followingCount !== undefined ? { followingCount } : {}),
      ...(joinedAt !== undefined ? { createdAt: joinedAt } : {}),
      now,
    });
    if (flags.mutualFollowFarm || flags.abnormalFollowRatio) continue;
    if (row.median_likes / Math.max(row.median_views, 1) < MIN_LIKE_RATE) continue;
    if (hasNsfwIdentity(row.handle, row.display_name)) continue;
    const identityText = `${row.handle} ${row.display_name ?? ''}`.toLowerCase();
    if (matchesKeywordPhrase(identityText, keywordPhrases)) continue;

    const medianViews = Math.round(row.median_views);
    const medianLikes = Math.round(row.median_likes);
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
    preFiltered.push({ creatorId: row.creator_id, item });
  }

  // 取各维度预入围候选池（最多 ~600 人），仅对这部分候选人精确点查风控表与近期正文
  const auditPool = pickByQuota(preFiltered, AUDIT_POOL_QUOTA, AUDIT_POOL_QUOTA * 6);
  if (auditPool.length === 0) {
    return {
      generated_at: now,
      window_days: LEADERBOARD_WINDOW_DAYS,
      min_sample: LEADERBOARD_MIN_SAMPLE,
      creators: [],
    };
  }

  const candidateHandles = auditPool.map((entry) => entry.item.handle);

  // 第二段：并行按主键精确点查 6 张风控/白名单表（全走索引，毫秒级）
  const [
    whitelistedRows,
    blocklistedRows,
    communityBadRows,
    ruleHitRows,
    aiVerdictRows,
    aiAuditRows,
  ] = await Promise.all([
    db
      .select({ handle: maintainerWhitelist.handle })
      .from(maintainerWhitelist)
      .where(
        and(
          inArray(maintainerWhitelist.handle, candidateHandles),
          eq(maintainerWhitelist.active, 1),
        ),
      ),
    db
      .select({ handle: maintainerBlocklist.handle })
      .from(maintainerBlocklist)
      .where(
        and(
          inArray(maintainerBlocklist.handle, candidateHandles),
          eq(maintainerBlocklist.active, 1),
        ),
      ),
    db
      .select({ handle: communityAccounts.handle })
      .from(communityAccounts)
      .where(
        and(
          inArray(communityAccounts.handle, candidateHandles),
          or(
            eq(communityAccounts.listed, 1),
            sql`${communityAccounts.reportCount} > ${communityAccounts.rescueCount}`,
          ),
        ),
      ),
    db
      .selectDistinct({ handle: ruleHits.handle })
      .from(ruleHits)
      .where(inArray(ruleHits.handle, candidateHandles)),
    db
      .select({ handle: aiAccountVerdicts.handle })
      .from(aiAccountVerdicts)
      .where(
        and(
          inArray(aiAccountVerdicts.handle, candidateHandles),
          eq(aiAccountVerdicts.confirmed, 1),
          inArray(aiAccountVerdicts.verdict, ['ai', 'suspect']),
        ),
      ),
    db
      .select({ handle: aiAccountAudits.handle })
      .from(aiAccountAudits)
      .where(and(inArray(aiAccountAudits.handle, candidateHandles), eq(aiAccountAudits.active, 1))),
  ]);

  const whitelistedSet = new Set(whitelistedRows.map((r) => r.handle));
  const hardBlockedSet = new Set([
    ...blocklistedRows.map((r) => r.handle),
    ...aiVerdictRows.map((r) => r.handle),
    ...aiAuditRows.map((r) => r.handle),
  ]);
  const softBlockedSet = new Set([
    ...communityBadRows.map((r) => r.handle),
    ...ruleHitRows.map((r) => r.handle),
  ]);

  const afterRiskCheck = auditPool.filter((entry) => {
    const h = entry.item.handle;
    if (hardBlockedSet.has(h)) return false;
    if (whitelistedSet.has(h)) return true;
    return !softBlockedSet.has(h);
  });

  // 第三段：对通过风控的非白名单候选人抽样最近 8 条正文，过 detector + 官方词库 + NSFW 净化
  const toAuditIds = afterRiskCheck
    .filter((entry) => !whitelistedSet.has(entry.item.handle))
    .map((entry) => entry.creatorId);
  const snippetsByCreator = new Map<number, string[]>();

  if (toAuditIds.length > 0) {
    const snippetRows = await db.execute<{ creator_id: number; snippet: string }>(sql`
      SELECT ids.creator_id, p.snippet
      FROM unnest(ARRAY[${sql.join(
        toAuditIds.map((id) => sql`${id}::int`),
        sql`, `,
      )}]) AS ids(creator_id)
      CROSS JOIN LATERAL (
        SELECT snippet
        FROM ${profilePosts} p
        WHERE p.creator_id = ids.creator_id
          AND p.post_id >= ${minPostId}::bigint
          AND p.post_id <= ${maxPostId}::bigint
          AND p.snippet IS NOT NULL
          AND (p.flags & ${KIND_MASK}::smallint) <> ${KIND_REPLY}::smallint
          AND (p.flags & ${PINNED_BIT}::smallint) = 0
        ORDER BY p.post_id DESC
        LIMIT ${SNIPPET_AUDIT_LIMIT}::int
      ) p
    `);
    for (const row of snippetRows) {
      const list = snippetsByCreator.get(row.creator_id);
      if (list) list.push(row.snippet);
      else snippetsByCreator.set(row.creator_id, [row.snippet]);
    }
  }

  const audited = afterRiskCheck.filter((entry) => {
    if (whitelistedSet.has(entry.item.handle)) return true;
    const snippets = snippetsByCreator.get(entry.creatorId) ?? [];
    if (snippets.length === 0) {
      return (
        detect(
          {
            handle: entry.item.handle,
            ...(entry.item.displayName ? { displayName: entry.item.displayName } : {}),
          },
          { heuristics: DEFAULT_HEURISTICS },
        ) === null
      );
    }
    let cleanCharSum = 0;
    const fingerprints = new Set<string>();
    for (const snippet of snippets) {
      if (hasNsfwPost(snippet)) return false;
      if (matchesKeywordPhrase(snippet.toLowerCase(), keywordPhrases)) return false;
      if (
        detect(
          {
            handle: entry.item.handle,
            ...(entry.item.displayName ? { displayName: entry.item.displayName } : {}),
            text: snippet,
          },
          { heuristics: DEFAULT_HEURISTICS },
        ) !== null
      ) {
        return false;
      }
      const cleaned = stripUrls(snippet);
      cleanCharSum += cleaned.length;
      const normKey = cleaned
        .replace(/[\s\p{P}\p{S}]+/gu, '')
        .toLowerCase()
        .slice(0, 18);
      if (normKey) fingerprints.add(normKey);
    }
    // 复读机推广模板号过滤：抽样 ≥4 条时，不同正文前缀占比低于 65% 直接淘汰
    if (snippets.length >= 4 && fingerprints.size / snippets.length < MIN_UNIQUE_SNIPPET_RATIO) {
      return false;
    }
    const minAvgLen = entry.item.lang === 'zh' ? MIN_AVG_TEXT_LEN_ZH : MIN_AVG_TEXT_LEN_OTHER;
    return cleanCharSum / snippets.length >= minAvgLen;
  });

  return {
    generated_at: now,
    window_days: LEADERBOARD_WINDOW_DAYS,
    min_sample: LEADERBOARD_MIN_SAMPLE,
    creators: pickByQuota(audited, PER_METRIC_QUOTA, LEADERBOARD_LIMIT).map((entry) => entry.item),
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
    console.error(`[community-api] profile leaderboard rebuild failed: ${describeDbError(error)}`);
    return current;
  } finally {
    await db
      .delete(meta)
      .where(and(eq(meta.key, LEADERBOARD_LOCK_KEY), eq(meta.value, token)))
      .catch(() => undefined);
  }
}
