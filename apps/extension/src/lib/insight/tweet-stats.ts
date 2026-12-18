import { detect, HOT_LIST_HEURISTICS } from '@feedsieve/detector';
/**
 * 本标签页的推文指标与作者统计（内存，不持久化，不上传）。
 *
 * 数据来自 MAIN-world 桥解析的 GraphQL 响应（已过 sanitizeBridgePayload）。
 * 同一条推文会随 X 的时间线轮询反复出现，每次都记一个浏览量观测点，
 * 两个观测点间隔够长时，流速改用差分计算（见 @feedsieve/metrics velocityPerHour）。
 */
import {
  accountTier,
  ageHours,
  breakoutDetail,
  breakoutRatio,
  coldStartRemainingMs,
  engagementRate,
  heatScore,
  isColdStartWindow,
  preViralScoreDetail,
  projectedViews,
  replyOpportunityV2,
  resolveConfig,
  TIER_LEVELS,
  velocityDetail,
  viralScore,
  type AccountTier,
  type BreakoutDetail,
  type MetricsConfig,
  type PreViralScoreBreakdown,
  type ReplyCrmContext,
  type ReplyOpportunityV2,
  type VelocityDetail,
  type ViewObservation,
} from '@feedsieve/metrics';
import type { SanitizedAuthorStat, SanitizedTweetStat } from '../platform/xhr-bridge-guard';

/** 内存上限：长时间刷推时按最早写入的条目淘汰。 */
const MAX_TWEETS = 3_000;
const MAX_AUTHORS = 3_000;
const MAX_SEEN = 3_000;
/**
 * 进出热帖列表的缓冲：到门槛才进，跌破门槛的 70% 才出。
 * 单个观测点的流速是模型推算的，会小幅波动；不加缓冲，门槛附近的帖子会时进时出。
 */
export const HOT_EXIT_RATIO = 0.7;
/** 按圈子调门槛：达到默认门槛的帖子少于这么多条、且样本够多时，改用本地流速分位数。 */
const ADAPTIVE_MIN_HOT = 5;
const ADAPTIVE_MIN_SAMPLES = 20;
const ADAPTIVE_QUANTILE = 0.9;
/** 自动调低也不低于这个流速（浏览/小时）。 */
export const ADAPTIVE_FLOOR_PER_HOUR = 300;

/**
 * 热帖门槛（浏览/小时）：默认 base（「火了」）；刷到的帖子普遍冷清、够门槛的不到 5 条时，
 * 取最近刷到的帖子里流速前 10% 的那条线，夹在 [ADAPTIVE_FLOOR_PER_HOUR, base] 之间。
 */
export function hotThreshold(velocities: readonly number[], base: number): number {
  if (velocities.length < ADAPTIVE_MIN_SAMPLES) return base;
  if (velocities.filter((v) => v >= base).length >= ADAPTIVE_MIN_HOT) return base;
  const sorted = velocities.toSorted((a, b) => a - b);
  const line = sorted[Math.floor(sorted.length * ADAPTIVE_QUANTILE)]!;
  return Math.min(base, Math.max(ADAPTIVE_FLOOR_PER_HOUR, line));
}
/** 差分目标回看跨度（30 分钟，与服务端热榜一致）、最大常规窗口（1 小时）与保留上限（90 分钟）；相邻采样至少隔 5 分钟避免高频轮询冲掉早期基准点。 */
const ANCHOR_TARGET_MS = 30 * 60 * 1000;
const ANCHOR_ROLL_MS = 60 * 60 * 1000;
const ANCHOR_MAX_AGE_MS = 90 * 60 * 1000;
const MIN_SAMPLE_GAP_MS = 5 * 60 * 1000;
const MAX_HISTORY = 20;
/** 单个标签页的热帖窗口：只看最近这么久内出现过的推文。 */
export const HOT_WINDOW_MS = 30 * 60 * 1000;
/** 跨标签页共享的热帖窗口：弹窗里的热帖看最近 2 小时在所有 X 标签页刷到的帖子。 */
export const SHARED_HOT_WINDOW_MS = 2 * 60 * 60 * 1000;
export const HOT_LIST_LIMIT = 20;
/** 跨标签页共享的热帖列表上限：弹窗分批显示，滚到底自动加载更多。 */
export const SHARED_HOT_LIST_LIMIT = 200;

export interface TweetEntry {
  stat: SanitizedTweetStat;
  latest: ViewObservation | null;
  anchor: ViewObservation | null;
  history?: ViewObservation[];
  lastSeenAt: number;
}

/**
 * 不进热帖的帖子：X 标了可能敏感（多为成人图片/视频），或正文、昵称是黄推 / 联系方式引流话术
 * （和全站热榜出榜前用同一组规则）。
 */
export function isHotListExcluded(stat: SanitizedTweetStat): boolean {
  if (stat.sensitive === true) return true;
  return (
    detect(
      {
        handle: stat.handle,
        ...(stat.displayName ? { displayName: stat.displayName } : {}),
        ...(stat.snippet ? { text: stat.snippet } : {}),
      },
      { heuristics: HOT_LIST_HEURISTICS },
    ) !== null
  );
}

export interface AuthorEntry {
  followers?: number;
  followingCount?: number;
  tweets?: number;
  createdAt?: number;
}

/** 可选本地上下文：CRM 关系加权 + 已建档作者常态中位浏览（全部纯本地只读）。 */
export interface TweetInsightContext {
  getCrmContext?: (handle: string, verified?: boolean) => ReplyCrmContext | undefined;
  getAuthorMedianViews?: (handle: string) => number | undefined;
}

export interface TweetInsight {
  postId: string;
  handle: string;
  /** 原创 / 回复 / 引用；主页上的倍数只给非回复的帖子算。 */
  kind?: SanitizedTweetStat['kind'];
  displayName?: string;
  avatarUrl?: string;
  verified?: boolean;
  snippet?: string;
  mediaUrl?: string;
  lang?: string;
  createdAt?: number;
  /** 第一次出现在用户屏幕上的时刻（「最近刷到」排序用）；X 预加载了但还没滑到的没有。 */
  seenAt?: number;
  views?: number;
  likes?: number;
  retweets?: number;
  replies?: number;
  quotes?: number;
  bookmarks?: number;
  followers?: number;
  /** 浏览/小时；算不出来为 null。 */
  velocity: number | null;
  /** 流速来源（实测差分 / 单点估算）、差分跨度与趋势方向；无流速时省略。 */
  velocityDetail?: VelocityDetail;
  breakout: number | null;
  /** 破圈详情：已达破圈用实际值，新帖达置信度时可提示预计 24h 破圈潜力。 */
  breakoutDetail: BreakoutDetail | null;
  /** X vm-ranker 权重加权互动率；无浏览量时为 null。 */
  engagementRate: number | null;
  heat: number | null;
  /** 发帖后小时数。 */
  ageHours?: number;
  /** 最近一次更新浏览量的观测时刻（Unix 毫秒）。 */
  observedAt?: number;
  /** 预计 24 小时浏览（X 热门帖子同款公式）。 */
  projected: number | null;
  /** 处在 X 冷启动试水期。 */
  coldStart: boolean;
  /** 处在冷启动试水期时，距 2 小时结束剩余毫秒数；否则为 null。 */
  coldStartRemainingMs: number | null;
  /** 爆帖指数 0–100。 */
  viral: number | null;
  /** 事前爆款 2.0 领先分与信号拆解；无法计算时为 null。 */
  preViral?: PreViralScoreBreakdown | null;
  /** 回复机会 2.0（含热评垄断度与本地 CRM 加权）；窗口已过为 null。 */
  opportunity: ReplyOpportunityV2 | null;
}

/**
 * heat 热度；opportunity 回复机会；followers 作者粉丝数；bookmarks 收藏数；
 * recent 最近刷到（按第一次出现在屏幕上的时刻，刚滑到的在前；只有「我刷到的」有）；
 * day 24 小时（全站热榜的第二个榜：24 小时内发布的帖子按浏览数；只有「全站」有）。
 */
export type HotSort = 'heat' | 'day' | 'opportunity' | 'followers' | 'bookmarks' | 'recent';
export const HOT_SORTS: readonly HotSort[] = [
  'heat',
  'day',
  'opportunity',
  'followers',
  'bookmarks',
  'recent',
];

export function isHotSort(value: unknown): value is HotSort {
  return typeof value === 'string' && (HOT_SORTS as readonly string[]).includes(value);
}

/** 各排序方式的排序键（越大越靠前）；缺数据的排到最后。 */
export function hotSortKey(
  item: {
    heat: number | null;
    opportunity: { score: number } | null;
    followers?: number;
    bookmarks?: number;
    seenAt?: number;
    views?: number;
  },
  sort: HotSort,
): number {
  switch (sort) {
    case 'heat':
      return item.heat ?? -1;
    case 'day':
      return item.views ?? -1;
    case 'opportunity':
      return item.opportunity?.score ?? -1;
    case 'followers':
      return item.followers ?? -1;
    case 'bookmarks':
      return item.bookmarks ?? -1;
    case 'recent':
      return item.seenAt ?? -1;
  }
}

export interface PageBrief {
  /** 最近 30 分钟见过的推文数。 */
  seen: number;
  /** 去重后的作者数。 */
  authors: number;
  /** 达到当前热帖门槛的推文数（和热帖列表同一个口径）。 */
  hot: number;
  /** 当前热帖门槛（浏览/小时）；冷清时会自动调低。 */
  threshold: number;
  /** 流速中位数（浏览/小时）。 */
  medianVelocity: number | null;
  /** 破圈倍数最高的一条。 */
  topBreakout: { ratio: number; handle: string; postId: string } | null;
  /** 作者量级分布（按去重作者）。 */
  tiers: Record<AccountTier, number>;
}

function touch<K, V>(map: Map<K, V>, key: K, value: V, max: number): void {
  // Map 保插入序：删了再插，等于把它移到「最近」
  map.delete(key);
  map.set(key, value);
  if (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

/** 可序列化的存储内容（跨标签页共享时写进 storage.session）。 */
export interface TweetStatsState {
  tweets: Array<[string, TweetEntry]>;
  authors: Array<[string, AuthorEntry]>;
  /** 帖子第一次出现在屏幕上的时刻；旧版本存的状态没有。 */
  seen?: Array<[string, number]>;
  /** 当前在热帖列表里的帖子（进出缓冲用）。 */
  hotMembers?: string[];
}

function validObservation(value: unknown): value is ViewObservation {
  if (!value || typeof value !== 'object') return false;
  const raw = value as Partial<ViewObservation>;
  return (
    typeof raw.views === 'number' &&
    Number.isFinite(raw.views) &&
    raw.views >= 0 &&
    typeof raw.at === 'number' &&
    Number.isFinite(raw.at) &&
    raw.at >= 0
  );
}

/**
 * 从历史观测里挑出最稳的差分基准点：
 * - 跳过老帖未水合的 `views === 0` 占位点；
 * - 优先在 `[latest.at - ANCHOR_ROLL_MS, latest.at - ANCHOR_TARGET_MS]`（30–60 分钟）里挑最新的一个，
 *   既压低 X 缓存滞后噪声，又甩掉更早的过时脉冲或缓存脏点；
 * - 若还没攒满 30 分钟，在 `[latest.at - ANCHOR_TARGET_MS, latest.at - minGapMs]`（15–30 分钟）里挑最早的一个，
 *   尽量拉长有效跨度；
 * - 若跨过 60 分钟边界且 60 分钟内没有满足 `minGapMs` 的点，退回 `(60, 90]` 分钟里最新的一个，避免窗口塌缩。
 */
function selectBaseline(
  history: readonly ViewObservation[],
  latest: ViewObservation,
  minGapMs: number,
  createdAt?: number,
  zeroGraceMs = 0,
): ViewObservation | null {
  let target: ViewObservation | null = null;
  let shortSpan: ViewObservation | null = null;
  let fallback: ViewObservation | null = null;
  for (const point of history) {
    const gap = latest.at - point.at;
    if (gap < minGapMs || gap > ANCHOR_MAX_AGE_MS || point.views > latest.views) continue;
    if (point.views === 0 && createdAt !== undefined && point.at - createdAt > zeroGraceMs) {
      continue;
    }
    if (gap <= ANCHOR_ROLL_MS) {
      if (gap >= ANCHOR_TARGET_MS) {
        if (!target || point.at > target.at) target = point;
      } else if (!shortSpan || point.at < shortSpan.at) {
        shortSpan = point;
      }
    } else if (!fallback || point.at > fallback.at) {
      fallback = point;
    }
  }
  return target ?? shortSpan ?? fallback;
}

function entryHistory(entry: TweetEntry): ViewObservation[] {
  if (entry.history && entry.history.length > 0) return entry.history;
  const seed: ViewObservation[] = [];
  if (entry.anchor) seed.push(entry.anchor);
  if (entry.latest && entry.latest.at !== entry.anchor?.at) seed.push(entry.latest);
  return seed;
}

function sanitizeHistory(points: readonly ViewObservation[]): ViewObservation[] {
  const sorted = points.toSorted((a, b) => a.at - b.at);
  const monotonic: ViewObservation[] = [];
  for (const point of sorted) {
    const prev = monotonic.at(-1);
    if (!prev) {
      monotonic.push(point);
    } else if (point.at === prev.at) {
      if (point.views >= prev.views) monotonic[monotonic.length - 1] = point;
    } else if (point.views >= prev.views) {
      monotonic.push(point);
    }
  }
  return monotonic.slice(-MAX_HISTORY);
}

function recordObservation(
  entry: TweetEntry,
  observation: ViewObservation,
  config: MetricsConfig,
): void {
  const points = [...entryHistory(entry)];
  const last = points.at(-1);
  if (last && observation.views < last.views) return;
  if (!last) {
    points.push(observation);
  } else if (last.at === observation.at) {
    points[points.length - 1] = observation;
  } else {
    const beforeLast = points.at(-2);
    if (beforeLast && observation.at - beforeLast.at < MIN_SAMPLE_GAP_MS) {
      points[points.length - 1] = observation;
    } else {
      points.push(observation);
    }
  }
  const cutoff = observation.at - ANCHOR_MAX_AGE_MS;
  entry.history = points.filter((point) => point.at >= cutoff).slice(-MAX_HISTORY);
  entry.latest = observation;
  entry.anchor = selectBaseline(
    entry.history,
    observation,
    config.velocityMinGapMs,
    entry.stat.createdAt,
    config.velocityZeroBaselineGraceMs,
  );
}

export function createTweetStatsStore(
  overrides?: Partial<MetricsConfig>,
  options: { hotWindowMs?: number } = {},
) {
  const config = resolveConfig(overrides);
  const hotWindowMs = options.hotWindowMs ?? HOT_WINDOW_MS;
  const tweets = new Map<string, TweetEntry>();
  const authors = new Map<string, AuthorEntry>();
  // 单独一张表：帖子上屏时 GraphQL 数据可能还没到，先记下时刻
  const seen = new Map<string, number>();
  // 上一次判定为热帖的帖子：跌破门槛的 70% 才移出
  let hotMembers = new Set<string>();
  // 内容过滤的结果按帖子缓存：正文不变就不用每次重跑规则
  const excluded = new Map<string, { stat: SanitizedTweetStat; value: boolean }>();

  function isExcluded(postId: string): boolean {
    const stat = tweets.get(postId)?.stat;
    if (!stat) return false;
    const cached = excluded.get(postId);
    if (cached?.stat === stat) return cached.value;
    const value = isHotListExcluded(stat);
    excluded.set(postId, { stat, value });
    if (excluded.size > MAX_TWEETS) {
      const oldest = excluded.keys().next().value;
      if (oldest !== undefined) excluded.delete(oldest);
    }
    return value;
  }

  /** 帖子出现在屏幕上：只记第一次（往回翻、重新刷到同一条，不算新刷到）。 */
  function recordSeen(postId: string, at: number): void {
    const first = seen.get(postId);
    if (first !== undefined && first <= at) return;
    seen.set(postId, at);
    if (seen.size > MAX_SEEN) {
      const oldest = seen.keys().next().value;
      if (oldest !== undefined) seen.delete(oldest);
    }
  }

  function recordTweet(stat: SanitizedTweetStat, at: number): void {
    const previous = tweets.get(stat.postId);
    // 多个标签页的观测可能乱序到达，且 X 跨端点（HomeTimeline / CachedFocalTweetQuery / TweetDetail）
    // 偶尔返回滞后缓存的更低浏览量：比已有观测更旧或浏览量倒退的，只补缺失字段，不写观测点、不污染历史基线。
    const regressedViews =
      previous?.latest !== null &&
      previous?.latest !== undefined &&
      typeof stat.views === 'number' &&
      stat.views < previous.latest.views;
    const stale = (previous?.latest ? at < previous.latest.at : false) || regressedViews;
    const mergedStat = previous
      ? stale
        ? { ...stat, ...previous.stat }
        : { ...previous.stat, ...stat }
      : { ...stat };
    if (!stale && !stat.isRetweet) delete mergedStat.isRetweet;
    const entry: TweetEntry = previous
      ? {
          ...previous,
          stat: mergedStat,
          lastSeenAt: Math.max(previous.lastSeenAt, at),
        }
      : { stat: mergedStat, latest: null, anchor: null, history: [], lastSeenAt: at };
    if (typeof stat.views === 'number' && !stale) {
      recordObservation(entry, { views: stat.views, at }, config);
    }
    touch(tweets, stat.postId, entry, MAX_TWEETS);
  }

  function recordAuthor(stat: SanitizedAuthorStat): void {
    // 名字、头像、蓝标只给主页洞察用（profile-catalog），这里只留计数
    const { handle, followers, followingCount, tweets: count, createdAt } = stat;
    const rest: AuthorEntry = {
      ...(followers !== undefined ? { followers } : {}),
      ...(followingCount !== undefined ? { followingCount } : {}),
      ...(count !== undefined ? { tweets: count } : {}),
      ...(createdAt !== undefined ? { createdAt } : {}),
    };
    touch(authors, handle, { ...authors.get(handle), ...rest }, MAX_AUTHORS);
  }

  function author(handle: string): AuthorEntry | undefined {
    return authors.get(handle.toLowerCase());
  }

  function insight(
    postId: string,
    now: number,
    context?: TweetInsightContext,
  ): TweetInsight | null {
    const entry = tweets.get(postId);
    if (!entry) return null;
    const { stat } = entry;
    const followers = authors.get(stat.handle)?.followers;
    const age = ageHours(stat.createdAt, now);
    const obsTime = entry.latest?.at ?? now;
    const obsAge = ageHours(stat.createdAt, obsTime);
    const history = entryHistory(entry);
    let vDetail: VelocityDetail | null = null;
    if (entry.latest && age !== null && age <= config.velocityMaxAgeHours) {
      const baseline = selectBaseline(
        history,
        entry.latest,
        config.velocityMinGapMs,
        stat.createdAt,
        config.velocityZeroBaselineGraceMs,
      );
      // 差分与单点模型都在观测时刻求值，结合 X vm-ranker 互动权重校准上行跳变，再由 velocityDetail 衰减到当前 now
      vDetail = velocityDetail(
        {
          createdAt: stat.createdAt,
          views: entry.latest.views,
          now,
          observedAt: entry.latest.at,
          ...(baseline ? { previous: baseline } : {}),
          ...(stat.likes !== undefined ? { likes: stat.likes } : {}),
          ...(stat.replies !== undefined ? { replies: stat.replies } : {}),
          ...(stat.retweets !== undefined ? { retweets: stat.retweets } : {}),
          ...(stat.quotes !== undefined ? { quotes: stat.quotes } : {}),
        },
        config,
      );
    }
    const velocity = vDetail?.rate ?? null;
    const breakout = breakoutRatio(stat.views, followers, config);
    const bDetail = breakoutDetail({ views: stat.views, ageHours: obsAge, followers }, config);
    const counts = {
      ...(stat.views !== undefined ? { views: stat.views } : {}),
      ...(stat.likes !== undefined ? { likes: stat.likes } : {}),
      ...(stat.retweets !== undefined ? { retweets: stat.retweets } : {}),
      ...(stat.replies !== undefined ? { replies: stat.replies } : {}),
      ...(stat.quotes !== undefined ? { quotes: stat.quotes } : {}),
      ...(stat.bookmarks !== undefined ? { bookmarks: stat.bookmarks } : {}),
    };
    const engRate = engagementRate(counts, config);
    const coldInput = {
      ageHours: age,
      ...(stat.kind ? { kind: stat.kind } : {}),
      ...(stat.isRetweet ? { isRetweet: true } : {}),
      ...(followers !== undefined ? { followers } : {}),
      ...(stat.views !== undefined ? { views: stat.views } : {}),
    };
    const authorMedianViews = context?.getAuthorMedianViews?.(stat.handle);
    const preViral = preViralScoreDetail(
      {
        ageHours: obsAge,
        ...counts,
        ...(followers !== undefined ? { followers } : {}),
        ...(authorMedianViews !== undefined ? { authorMedianViews } : {}),
        ...(history.length > 0 ? { history } : {}),
        ...(entry.latest ? { observedAt: entry.latest.at } : {}),
      },
      config,
    );
    const crm = context?.getCrmContext?.(stat.handle, stat.verified);
    return {
      postId,
      handle: stat.handle,
      ...(stat.kind ? { kind: stat.kind } : {}),
      ...(stat.displayName ? { displayName: stat.displayName } : {}),
      ...(stat.snippet ? { snippet: stat.snippet } : {}),
      ...(stat.avatarUrl ? { avatarUrl: stat.avatarUrl } : {}),
      ...(stat.verified !== undefined ? { verified: stat.verified } : {}),
      ...(stat.mediaUrl ? { mediaUrl: stat.mediaUrl } : {}),
      ...(stat.lang ? { lang: stat.lang } : {}),
      ...(stat.createdAt !== undefined ? { createdAt: stat.createdAt } : {}),
      ...(seen.has(postId) ? { seenAt: seen.get(postId)! } : {}),
      ...(entry.latest ? { observedAt: entry.latest.at } : {}),
      ...counts,
      ...(followers !== undefined ? { followers } : {}),
      velocity,
      ...(vDetail ? { velocityDetail: vDetail } : {}),
      breakout,
      breakoutDetail: bDetail,
      engagementRate: engRate,
      heat: heatScore({ velocityPerHour: velocity, breakout, ageHours: age }, config),
      ...(age !== null ? { ageHours: age } : {}),
      projected: projectedViews(stat.views, obsAge, config),
      coldStart: isColdStartWindow(coldInput, config),
      coldStartRemainingMs: coldStartRemainingMs(coldInput, config),
      viral: viralScore(
        { ageHours: obsAge, ...counts, ...(followers !== undefined ? { followers } : {}) },
        config,
      ),
      ...(preViral ? { preViral } : {}),
      opportunity: replyOpportunityV2(
        {
          velocityPerHour: velocity,
          ageHours: age,
          ...(stat.replies !== undefined ? { replies: stat.replies } : {}),
          ...(stat.likes !== undefined ? { postLikes: stat.likes } : {}),
          ...(crm ? { crm } : {}),
        },
        config,
      ),
    };
  }

  /** 窗口内所有推文的指标，以及按这批数据算出的热帖门槛。 */
  function windowInsights(
    now: number,
    context?: TweetInsightContext,
  ): { items: TweetInsight[]; threshold: number } {
    const items: TweetInsight[] = [];
    for (const [postId, entry] of tweets) {
      if (now - entry.lastSeenAt > hotWindowMs) continue;
      const item = insight(postId, now, context);
      if (item) items.push(item);
    }
    const velocities = items.flatMap((item) => (item.velocity === null ? [] : [item.velocity]));
    return { items, threshold: hotThreshold(velocities, config.velocityHotPerHour) };
  }

  function isHot(item: TweetInsight, threshold: number): boolean {
    if (item.heat === null || item.velocity === null) return false;
    if (isExcluded(item.postId)) return false;
    if (item.velocity >= threshold) return true;
    // 事前爆款 2.0 捕捉：流速尚在爬坡期但已出现强烈加速/藏赞剪刀差信号的新帖可提前进热帖
    if (item.preViral?.stage === 'breakout' && item.velocity >= ADAPTIVE_FLOOR_PER_HOUR) {
      return true;
    }
    return hotMembers.has(item.postId) && item.velocity >= threshold * HOT_EXIT_RATIO;
  }

  /**
   * 最近 hotWindowMs 内出现过、正在火的推文（流速达到 hotThreshold，带进出缓冲）。
   * 不够热的不进列表；排序方式只决定顺序。回复机会排序另外去掉窗口已过的帖子，
   * 最近刷到另外去掉没上过屏的帖子。同分时按热度。
   */
  function hotList(
    now: number,
    sort: HotSort = 'heat',
    limit = HOT_LIST_LIMIT,
    context?: TweetInsightContext,
  ): TweetInsight[] {
    const { items, threshold } = windowInsights(now, context);
    const hot = items.filter((item) => isHot(item, threshold));
    hotMembers = new Set(hot.map((item) => item.postId));
    const out = hot.filter(
      (item) =>
        (sort !== 'opportunity' || item.opportunity !== null) &&
        // 「最近刷到」只列真的滑到过的：X 预加载了、你还没看到的不算
        (sort !== 'recent' || item.seenAt !== undefined),
    );
    return out
      .toSorted(
        (a, b) =>
          hotSortKey(b, sort) - hotSortKey(a, sort) ||
          hotSortKey(b, 'heat') - hotSortKey(a, 'heat'),
      )
      .slice(0, limit);
  }

  /**
   * 简报：最近 hotWindowMs 内见过的推文的汇总（弹窗热帖页顶部）。
   * 作者量级按去重后的作者计。
   */
  function brief(now: number): PageBrief {
    const { items, threshold } = windowInsights(now);
    const velocities: number[] = [];
    const uniqueAuthors = new Set<string>();
    const tiers = Object.fromEntries(TIER_LEVELS.map((tier) => [tier, 0])) as PageBrief['tiers'];
    let seenCount = 0;
    let hot = 0;
    let topBreakout: PageBrief['topBreakout'] = null;
    for (const item of items) {
      seenCount += 1;
      if (item.velocity !== null) velocities.push(item.velocity);
      if (isHot(item, threshold)) hot += 1;
      if (item.breakout !== null && (!topBreakout || item.breakout > topBreakout.ratio)) {
        topBreakout = { ratio: item.breakout, handle: item.handle, postId: item.postId };
      }
      if (!uniqueAuthors.has(item.handle)) {
        uniqueAuthors.add(item.handle);
        const tier = accountTier(item.followers, config);
        if (tier !== null) tiers[tier] += 1;
      }
    }
    velocities.sort((a, b) => a - b);
    const mid = velocities.length >> 1;
    const medianVelocity =
      velocities.length === 0
        ? null
        : velocities.length % 2
          ? velocities[mid]!
          : (velocities[mid - 1]! + velocities[mid]!) / 2;
    return {
      seen: seenCount,
      authors: uniqueAuthors.size,
      hot,
      threshold,
      medianVelocity,
      topBreakout,
      tiers,
    };
  }

  /** 导出全部条目；插入顺序即淘汰顺序，导入后保持不变。 */
  function exportState(): TweetStatsState {
    return {
      tweets: [...tweets],
      authors: [...authors],
      seen: [...seen],
      hotMembers: [...hotMembers],
    };
  }

  /** 用导出的内容替换当前条目（只接受形状正确的条目）。 */
  function importState(state: unknown): void {
    tweets.clear();
    authors.clear();
    seen.clear();
    hotMembers = new Set();
    if (!state || typeof state !== 'object') return;
    const raw = state as Partial<TweetStatsState>;
    if (Array.isArray(raw.hotMembers)) {
      hotMembers = new Set(raw.hotMembers.filter((id): id is string => typeof id === 'string'));
    }
    for (const item of Array.isArray(raw.seen) ? raw.seen.slice(-MAX_SEEN) : []) {
      const [postId, at] = Array.isArray(item) ? item : [];
      if (typeof postId === 'string' && typeof at === 'number' && Number.isFinite(at)) {
        seen.set(postId, at);
      }
    }
    for (const item of Array.isArray(raw.tweets) ? raw.tweets.slice(-MAX_TWEETS) : []) {
      const [postId, entry] = Array.isArray(item) ? item : [];
      if (typeof postId === 'string' && entry && typeof entry === 'object' && entry.stat) {
        const rawHistory = Array.isArray(entry.history)
          ? entry.history.filter(validObservation)
          : [entry.anchor, entry.latest].filter(validObservation);
        const history = sanitizeHistory(rawHistory);
        const latest = history.at(-1) ?? (validObservation(entry.latest) ? entry.latest : null);
        const anchor = latest
          ? selectBaseline(
              history,
              latest,
              config.velocityMinGapMs,
              entry.stat.createdAt,
              config.velocityZeroBaselineGraceMs,
            )
          : null;
        tweets.set(postId, {
          ...entry,
          latest,
          anchor,
          history,
        });
      }
    }
    for (const item of Array.isArray(raw.authors) ? raw.authors.slice(-MAX_AUTHORS) : []) {
      const [handle, entry] = Array.isArray(item) ? item : [];
      if (typeof handle === 'string' && entry && typeof entry === 'object') {
        authors.set(handle, entry);
      }
    }
  }

  /** 导出指定帖子最近 90 分钟内的单调观测轨迹（跨标签页/刷新复用）。 */
  function historiesFor(
    postIds: readonly string[],
    now: number,
  ): Array<{ postId: string; history: ViewObservation[] }> {
    const cutoff = now - ANCHOR_MAX_AGE_MS;
    const out: Array<{ postId: string; history: ViewObservation[] }> = [];
    for (const postId of postIds) {
      const entry = tweets.get(postId);
      if (!entry) continue;
      const points = sanitizeHistory(entryHistory(entry)).filter((point) => point.at >= cutoff);
      if (points.length > 0) out.push({ postId, history: points });
    }
    return out;
  }

  /** 将后台跨标签页观测历史合并到当前页已有条目（单调去噪、不拉低最新浏览数）。返回有变化的条数。 */
  function mergeHistories(
    records: ReadonlyArray<{ postId: string; history: readonly ViewObservation[] }>,
  ): number {
    let updated = 0;
    for (const record of records) {
      const entry = tweets.get(record.postId);
      if (!entry?.latest || !Array.isArray(record.history) || record.history.length === 0) continue;
      const latest = entry.latest;
      const cutoff = latest.at - ANCHOR_MAX_AGE_MS;
      const incoming = record.history.filter(
        (point) =>
          validObservation(point) &&
          point.at >= cutoff &&
          point.at <= latest.at &&
          point.views <= latest.views,
      );
      if (incoming.length === 0) continue;
      const before = entryHistory(entry);
      const merged = sanitizeHistory([...before, ...incoming, latest]).filter(
        (point) => point.at >= cutoff,
      );
      const changed =
        merged.length !== before.length ||
        merged.some(
          (point, idx) => point.at !== before[idx]?.at || point.views !== before[idx]?.views,
        );
      if (!changed) continue;
      entry.history = merged;
      entry.anchor = selectBaseline(
        merged,
        latest,
        config.velocityMinGapMs,
        entry.stat.createdAt,
        config.velocityZeroBaselineGraceMs,
      );
      updated += 1;
    }
    return updated;
  }

  /** 判断某条帖子在当前 store 里是否已具备跨窗差分基准（用于避免重复向后台查历史）。 */
  function hasBaseline(postId: string): boolean {
    const entry = tweets.get(postId);
    if (!entry?.latest) return false;
    return (
      selectBaseline(
        entryHistory(entry),
        entry.latest,
        config.velocityMinGapMs,
        entry.stat.createdAt,
        config.velocityZeroBaselineGraceMs,
      ) !== null
    );
  }

  return {
    recordTweet,
    recordSeen,
    recordAuthor,
    author,
    insight,
    hotList,
    brief,
    historiesFor,
    mergeHistories,
    hasBaseline,
    exportState,
    importState,
  };
}

export type TweetStatsStore = ReturnType<typeof createTweetStatsStore>;
