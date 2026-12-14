/**
 * 创作者工作室数据分析纯计算引擎（零 DOM / 零网络 / 纯函数）。
 *
 * 覆盖：
 * 1. 单帖 15 项私密指标转化漏斗（曝光 → 详情展开 → 进主页 → 涨粉；外链点击率；回复曝光水分）
 * 2. 个人历史实发 RPM 区间校准（对齐 X 14 天周二 UTC 截止窗口的蓝V认证曝光，绝不猜单价）
 * 3. 未开通 / 冲刺账号 90 天 50 万认证曝光 + 500 认证粉达标进度与预计达标日
 * 4. 受众 7×24 本地时区活跃热力图与「落笔」排期黄金时段推荐
 * 5. 视频完播漏斗汇总
 */
import { DAY_MS } from './config';

export interface StudioDailyMetric {
  date: string;
  impressions: number;
  verifiedImpressions: number;
  likes: number;
  replies: number;
  retweets: number;
  quotes: number;
  bookmarks: number;
  shares: number;
  profileVisits: number;
  follows: number;
  unfollows: number;
  postsCreated: number;
  repliesCreated: number;
}

export interface StudioContentMetricValues {
  impressions: number;
  likes: number;
  engagements: number;
  bookmarks: number;
  shares: number;
  follows: number;
  replies: number;
  retweets: number;
  profileVisits: number;
  detailExpands: number;
  urlClicks: number;
  hashtagClicks: number;
  permalinkClicks: number;
  mediaViews: number;
  videoViews: number;
}

export interface StudioContentInput {
  postId: string;
  createdAt: number;
  text: string;
  isReply: boolean;
  isArticle: boolean;
  hasUrl: boolean;
  metrics: StudioContentMetricValues;
}

export interface ContentFunnelRates {
  /** 每 1,000 次曝光带来新增关注数 */
  followsPer1k: number | null;
  /** 详情展开率 DetailExpands / Impressions */
  detailExpandRate: number | null;
  /** 进主页率 ProfileVisits / Impressions */
  profileVisitRate: number | null;
  /** 主页转粉率 Follows / ProfileVisits */
  profileToFollowRate: number | null;
  /** 外链点击率 UrlClicks / Impressions */
  urlClickRate: number | null;
  /** 高权传播率 (Shares + Bookmarks) / Impressions */
  shareBookmarkRate: number | null;
  /** 综合互动率 Engagements / Impressions */
  engagementRate: number | null;
}

export function computeContentFunnel(metrics: StudioContentMetricValues): ContentFunnelRates {
  const imp = metrics.impressions;
  const pv = metrics.profileVisits;
  return {
    followsPer1k: imp > 0 ? (metrics.follows / imp) * 1000 : null,
    detailExpandRate: imp > 0 ? metrics.detailExpands / imp : null,
    profileVisitRate: imp > 0 ? pv / imp : null,
    profileToFollowRate: pv > 0 ? metrics.follows / pv : null,
    urlClickRate: imp > 0 ? metrics.urlClicks / imp : null,
    shareBookmarkRate: imp > 0 ? (metrics.shares + metrics.bookmarks) / imp : null,
    engagementRate: imp > 0 ? metrics.engagements / imp : null,
  };
}

export interface StudioContentSummary {
  totalPosts: number;
  originalCount: number;
  articleCount: number;
  replyCount: number;
  totalImpressions: number;
  originalImpressions: number;
  replyImpressions: number;
  /** 回复曝光占总曝光比例（按 X 原创内容奖励规则，回复曝光收益为 0） */
  replyImpressionShare: number | null;
  totalFollows: number;
  totalProfileVisits: number;
  totalDetailExpands: number;
  totalUrlClicks: number;
  totalBookmarks: number;
  totalShares: number;
  /** 整体 4 步漏斗 */
  funnel: ContentFunnelRates;
  /** 短帖 vs 长文章对比 */
  shortPostAvgViews: number | null;
  articleAvgViews: number | null;
  shortPostAvgFollowsPer1k: number | null;
  articleAvgFollowsPer1k: number | null;
}

export function summarizeContentMetrics(
  items: readonly StudioContentInput[],
): StudioContentSummary {
  let originalCount = 0;
  let articleCount = 0;
  let replyCount = 0;
  let totalImpressions = 0;
  let originalImpressions = 0;
  let replyImpressions = 0;
  let totalFollows = 0;
  let totalProfileVisits = 0;
  let totalDetailExpands = 0;
  let totalUrlClicks = 0;
  let totalBookmarks = 0;
  let totalShares = 0;
  let totalEngagements = 0;

  let shortImp = 0;
  let shortFollows = 0;
  let shortCount = 0;
  let articleImp = 0;
  let articleFollows = 0;

  for (const item of items) {
    const m = item.metrics;
    totalImpressions += m.impressions;
    totalFollows += m.follows;
    totalProfileVisits += m.profileVisits;
    totalDetailExpands += m.detailExpands;
    totalUrlClicks += m.urlClicks;
    totalBookmarks += m.bookmarks;
    totalShares += m.shares;
    totalEngagements += m.engagements;

    if (item.isReply) {
      replyCount += 1;
      replyImpressions += m.impressions;
    } else {
      originalCount += 1;
      originalImpressions += m.impressions;
      if (item.isArticle) {
        articleCount += 1;
        articleImp += m.impressions;
        articleFollows += m.follows;
      } else {
        shortCount += 1;
        shortImp += m.impressions;
        shortFollows += m.follows;
      }
    }
  }

  return {
    totalPosts: items.length,
    originalCount,
    articleCount,
    replyCount,
    totalImpressions,
    originalImpressions,
    replyImpressions,
    replyImpressionShare: totalImpressions > 0 ? replyImpressions / totalImpressions : null,
    totalFollows,
    totalProfileVisits,
    totalDetailExpands,
    totalUrlClicks,
    totalBookmarks,
    totalShares,
    funnel: {
      followsPer1k: totalImpressions > 0 ? (totalFollows / totalImpressions) * 1000 : null,
      detailExpandRate: totalImpressions > 0 ? totalDetailExpands / totalImpressions : null,
      profileVisitRate: totalImpressions > 0 ? totalProfileVisits / totalImpressions : null,
      profileToFollowRate: totalProfileVisits > 0 ? totalFollows / totalProfileVisits : null,
      urlClickRate: totalImpressions > 0 ? totalUrlClicks / totalImpressions : null,
      shareBookmarkRate:
        totalImpressions > 0 ? (totalShares + totalBookmarks) / totalImpressions : null,
      engagementRate: totalImpressions > 0 ? totalEngagements / totalImpressions : null,
    },
    shortPostAvgViews: shortCount > 0 ? Math.round(shortImp / shortCount) : null,
    articleAvgViews: articleCount > 0 ? Math.round(articleImp / articleCount) : null,
    shortPostAvgFollowsPer1k: shortImp > 0 ? (shortFollows / shortImp) * 1000 : null,
    articleAvgFollowsPer1k: articleImp > 0 ? (articleFollows / articleImp) * 1000 : null,
  };
}

export interface StudioPayoutInput {
  payoutDate: string;
  amountUsd: number;
}

export interface CalibratedPayoutCycle {
  payoutDate: string;
  amountUsd: number;
  windowStart: string;
  windowEnd: string;
  coveredDays: number;
  verifiedImpressions: number;
  totalImpressions: number;
  rpmUsd: number;
}

export interface RpmCalibrationResult {
  calibrated: boolean;
  /** 参与校准的有效期数 */
  sampleCycles: number;
  /** 个人参考单价区间（美元 / 1,000 认证曝光） */
  rpmLow: number | null;
  rpmMedian: number | null;
  rpmHigh: number | null;
  /** 当前未结算周期 */
  currentCycleStart: string | null;
  currentCycleEnd: string | null;
  currentVerifiedImpressions: number;
  currentTotalImpressions: number;
  currentVerifiedShare: number | null;
  /** 基于个人参考区间计算的当期预估区间（美元） */
  estimatedLowUsd: number | null;
  estimatedHighUsd: number | null;
  /** 距下次发放日剩余天数 */
  daysUntilNextPayout: number | null;
  /** 回复曝光水分占比（来自 contentPageQuery，若尚未同步则为 null） */
  replyImpressionShare: number | null;
  cycles: CalibratedPayoutCycle[];
}

function parseUtcDateMs(dateStr: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function formatUtcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * X 原创内容奖励每两周发款（多为周五），结算窗口通常截止于发款日前最近的周二 UTC 结束。
 * 返回该发款日对应的 14 天结算窗口 `[windowStart, windowEnd]`（双端含，UTC 日期）。
 */
export function tuesdayCutoffWindowForPayout(payoutDate: string): {
  windowStart: string;
  windowEnd: string;
} | null {
  const payoutMs = parseUtcDateMs(payoutDate);
  if (payoutMs === null) return null;
  // 找发款日前 1–7 天内最近的周二（getUTCDay() === 2）
  const dow = new Date(payoutMs).getUTCDay();
  let daysBack = (dow - 2 + 7) % 7;
  if (daysBack === 0) daysBack = 7;
  const endMs = payoutMs - daysBack * DAY_MS;
  const startMs = endMs - 13 * DAY_MS;
  return {
    windowStart: formatUtcDate(startMs),
    windowEnd: formatUtcDate(endMs),
  };
}

function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0]!;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

const MIN_CYCLE_COVERED_DAYS = 10;
const MIN_CYCLE_VERIFIED_IMPRESSIONS = 1_000;
const SINGLE_CYCLE_SPREAD = 0.15;

export function calibratePersonalRpm(options: {
  payouts: readonly StudioPayoutInput[];
  nextPayoutDate?: string;
  daily: readonly StudioDailyMetric[];
  contentItems?: readonly StudioContentInput[];
  now?: number;
}): RpmCalibrationResult {
  const now = options.now ?? Date.now();
  const byDate = new Map<string, StudioDailyMetric>();
  for (const row of options.daily) byDate.set(row.date, row);

  const sumWindow = (start: string, end: string) => {
    const startMs = parseUtcDateMs(start);
    const endMs = parseUtcDateMs(end);
    if (startMs === null || endMs === null) {
      return { coveredDays: 0, verifiedImpressions: 0, totalImpressions: 0 };
    }
    let coveredDays = 0;
    let verifiedImpressions = 0;
    let totalImpressions = 0;
    for (let ms = startMs; ms <= endMs; ms += DAY_MS) {
      const row = byDate.get(formatUtcDate(ms));
      if (!row) continue;
      coveredDays += 1;
      verifiedImpressions += row.verifiedImpressions;
      totalImpressions += row.impressions;
    }
    return { coveredDays, verifiedImpressions, totalImpressions };
  };

  const cycles: CalibratedPayoutCycle[] = [];
  for (const payout of options.payouts) {
    if (!(payout.amountUsd > 0)) continue;
    const win = tuesdayCutoffWindowForPayout(payout.payoutDate);
    if (!win) continue;
    const agg = sumWindow(win.windowStart, win.windowEnd);
    if (
      agg.coveredDays >= MIN_CYCLE_COVERED_DAYS &&
      agg.verifiedImpressions >= MIN_CYCLE_VERIFIED_IMPRESSIONS
    ) {
      const rpmUsd = payout.amountUsd / (agg.verifiedImpressions / 1000);
      cycles.push({
        payoutDate: payout.payoutDate,
        amountUsd: payout.amountUsd,
        windowStart: win.windowStart,
        windowEnd: win.windowEnd,
        coveredDays: agg.coveredDays,
        verifiedImpressions: agg.verifiedImpressions,
        totalImpressions: agg.totalImpressions,
        rpmUsd: Math.round(rpmUsd * 100) / 100,
      });
    }
  }

  cycles.sort((a, b) => b.payoutDate.localeCompare(a.payoutDate));

  let rpmLow: number | null = null;
  let rpmMedian: number | null = null;
  let rpmHigh: number | null = null;

  if (cycles.length === 1) {
    const r = cycles[0]!.rpmUsd;
    rpmMedian = r;
    rpmLow = Math.round(r * (1 - SINGLE_CYCLE_SPREAD) * 100) / 100;
    rpmHigh = Math.round(r * (1 + SINGLE_CYCLE_SPREAD) * 100) / 100;
  } else if (cycles.length >= 2) {
    const sorted = cycles.map((c) => c.rpmUsd).toSorted((a, b) => a - b);
    rpmMedian = Math.round(quantile(sorted, 0.5) * 100) / 100;
    rpmLow = Math.round(quantile(sorted, 0.25) * 100) / 100;
    rpmHigh = Math.round(quantile(sorted, 0.75) * 100) / 100;
  }

  // 计算当前未结算窗口：优先依据 nextPayoutDate，否则取最近发款日后的下一期，再兜底最近 14 天
  const todayUtc = formatUtcDate(now);
  let currentWindow: { windowStart: string; windowEnd: string } | null = null;
  if (options.nextPayoutDate) {
    currentWindow = tuesdayCutoffWindowForPayout(options.nextPayoutDate);
  } else if (options.payouts.length > 0) {
    const latestPayout = options.payouts
      .map((p) => p.payoutDate)
      .toSorted((a, b) => b.localeCompare(a))[0];
    const latestWin = latestPayout ? tuesdayCutoffWindowForPayout(latestPayout) : null;
    if (latestWin) {
      const endMs = parseUtcDateMs(latestWin.windowEnd);
      if (endMs !== null) {
        currentWindow = {
          windowStart: formatUtcDate(endMs + DAY_MS),
          windowEnd: formatUtcDate(endMs + 14 * DAY_MS),
        };
      }
    }
  }
  if (!currentWindow) {
    const todayMs = parseUtcDateMs(todayUtc)!;
    currentWindow = {
      windowStart: formatUtcDate(todayMs - 13 * DAY_MS),
      windowEnd: todayUtc,
    };
  }

  const currentAgg = sumWindow(currentWindow.windowStart, currentWindow.windowEnd);
  const currentVerifiedShare =
    currentAgg.totalImpressions > 0
      ? currentAgg.verifiedImpressions / currentAgg.totalImpressions
      : null;

  const estimatedLowUsd =
    rpmLow !== null && currentAgg.verifiedImpressions > 0
      ? Math.round((currentAgg.verifiedImpressions / 1000) * rpmLow * 100) / 100
      : null;
  const estimatedHighUsd =
    rpmHigh !== null && currentAgg.verifiedImpressions > 0
      ? Math.round((currentAgg.verifiedImpressions / 1000) * rpmHigh * 100) / 100
      : null;

  let daysUntilNextPayout: number | null = null;
  if (options.nextPayoutDate) {
    const nextMs = parseUtcDateMs(options.nextPayoutDate);
    const todayMs = parseUtcDateMs(todayUtc);
    if (nextMs !== null && todayMs !== null) {
      daysUntilNextPayout = Math.max(0, Math.round((nextMs - todayMs) / DAY_MS));
    }
  }

  const replyImpressionShare =
    options.contentItems && options.contentItems.length > 0
      ? summarizeContentMetrics(options.contentItems).replyImpressionShare
      : null;

  return {
    calibrated: cycles.length > 0,
    sampleCycles: cycles.length,
    rpmLow,
    rpmMedian,
    rpmHigh,
    currentCycleStart: currentWindow.windowStart,
    currentCycleEnd: currentWindow.windowEnd,
    currentVerifiedImpressions: currentAgg.verifiedImpressions,
    currentTotalImpressions: currentAgg.totalImpressions,
    currentVerifiedShare,
    estimatedLowUsd,
    estimatedHighUsd,
    daysUntilNextPayout,
    replyImpressionShare,
    cycles,
  };
}

export const ELIGIBILITY_VERIFIED_VIEWS_TARGET = 500_000;
export const ELIGIBILITY_VERIFIED_FOLLOWERS_TARGET = 500;

export interface EligibilityProgress {
  verifiedViews90d: number;
  verifiedViewsTarget: number;
  viewsRatio: number;
  verifiedFollowers: number | null;
  verifiedFollowersTarget: number;
  followersRatio: number | null;
  /** 近 14 天日均认证曝光 */
  dailyVerifiedPace14d: number;
  /** 预计还需天数达到 50 万认证曝光；已达标为 0；节奏不足为 null */
  estimatedDaysToViewsTarget: number | null;
}

export function computeEligibilityProgress(options: {
  daily: readonly StudioDailyMetric[];
  verifiedFollowers?: number;
  now?: number;
}): EligibilityProgress {
  const now = options.now ?? Date.now();
  const todayMs = parseUtcDateMs(formatUtcDate(now))!;
  const start90Ms = todayMs - 89 * DAY_MS;
  const start14Ms = todayMs - 13 * DAY_MS;

  let verifiedViews90d = 0;
  let verifiedViews14d = 0;
  let days14 = 0;

  for (const row of options.daily) {
    const ms = parseUtcDateMs(row.date);
    if (ms === null || ms > todayMs) continue;
    if (ms >= start90Ms) verifiedViews90d += row.verifiedImpressions;
    if (ms >= start14Ms) {
      verifiedViews14d += row.verifiedImpressions;
      days14 += 1;
    }
  }

  const dailyVerifiedPace14d = days14 > 0 ? Math.round(verifiedViews14d / Math.max(days14, 1)) : 0;
  const remaining = Math.max(0, ELIGIBILITY_VERIFIED_VIEWS_TARGET - verifiedViews90d);
  let estimatedDaysToViewsTarget: number | null = null;
  if (remaining === 0) {
    estimatedDaysToViewsTarget = 0;
  } else if (dailyVerifiedPace14d > 0) {
    estimatedDaysToViewsTarget = Math.ceil(remaining / dailyVerifiedPace14d);
  }

  const vf = options.verifiedFollowers ?? null;
  return {
    verifiedViews90d,
    verifiedViewsTarget: ELIGIBILITY_VERIFIED_VIEWS_TARGET,
    viewsRatio: Math.min(1, verifiedViews90d / ELIGIBILITY_VERIFIED_VIEWS_TARGET),
    verifiedFollowers: vf,
    verifiedFollowersTarget: ELIGIBILITY_VERIFIED_FOLLOWERS_TARGET,
    followersRatio: vf !== null ? Math.min(1, vf / ELIGIBILITY_VERIFIED_FOLLOWERS_TARGET) : null,
    dailyVerifiedPace14d,
    estimatedDaysToViewsTarget,
  };
}

export interface AudienceHeatmap {
  /** 7 行（0=周日 .. 6=周六）× 24 列（本地 0..23 时）互动权重 */
  grid: number[][];
  maxCell: number;
  /** 按本地小时（0..23）汇总的 24 维活跃度，用于反哺排期推荐 */
  byHour: number[];
  totalEvents: number;
}

export function buildAudienceHeatmap(
  hourlyActivity: readonly { isoHour: string; count: number }[],
): AudienceHeatmap {
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  const byHour = Array.from({ length: 24 }, () => 0);
  let totalEvents = 0;

  for (const point of hourlyActivity) {
    if (!(point.count > 0)) continue;
    const ms = Date.parse(point.isoHour);
    if (!Number.isFinite(ms)) continue;
    const d = new Date(ms);
    const day = d.getDay();
    const hour = d.getHours();
    grid[day]![hour]! += point.count;
    byHour[hour]! += point.count;
    totalEvents += point.count;
  }

  let maxCell = 0;
  for (const row of grid) {
    for (const v of row) {
      if (v > maxCell) maxCell = v;
    }
  }
  return { grid, maxCell, byHour, totalEvents };
}

export interface AudienceRecommendedWindow {
  startHour: number;
  endHour: number;
  share: number;
}

/**
 * 基于受众 24 小时活跃曲线，挑出最多 3 个互不重叠的 2 小时黄金发帖窗口（可直接写入排期设置）。
 */
export function recommendWindowsFromAudience(
  heatmap: AudienceHeatmap,
  maxWindows = 3,
): AudienceRecommendedWindow[] {
  if (heatmap.totalEvents <= 0) return [];
  const candidates: Array<{ startHour: number; score: number }> = [];
  // 只考虑 6:00–24:00 的常规发文区间（凌晨 0–6 点即使海外受众活跃也优先排在清醒或由用户手调）
  for (let h = 6; h <= 22; h += 1) {
    const score = (heatmap.byHour[h] ?? 0) + (heatmap.byHour[h + 1] ?? 0);
    if (score > 0) candidates.push({ startHour: h, score });
  }
  candidates.sort((a, b) => b.score - a.score);

  const picked: AudienceRecommendedWindow[] = [];
  for (const candidate of candidates) {
    if (picked.length >= maxWindows) break;
    // 窗口间至少隔开 2 小时，避免把连续 4 小时拆成紧挨着的两个窗
    const overlaps = picked.some((p) => Math.abs(p.startHour - candidate.startHour) < 3);
    if (overlaps) continue;
    picked.push({
      startHour: candidate.startHour,
      endHour: Math.min(24, candidate.startHour + 2),
      share: candidate.score / heatmap.totalEvents,
    });
  }
  return picked.toSorted((a, b) => a.startHour - b.startHour);
}

export interface VideoFunnelSummary {
  start: number;
  p25: number;
  p50: number;
  p75: number;
  complete: number;
  views: number;
  watchTimeHours: number;
  avgWatchSec: number | null;
  completionRate: number | null;
  retention25: number | null;
  retention50: number | null;
  retention75: number | null;
}

export function summarizeVideoFunnel(
  daily: readonly {
    start: number;
    p25: number;
    p50: number;
    p75: number;
    complete: number;
    views: number;
    watchTimeMs: number;
  }[],
): VideoFunnelSummary {
  let start = 0;
  let p25 = 0;
  let p50 = 0;
  let p75 = 0;
  let complete = 0;
  let views = 0;
  let watchTimeMs = 0;
  for (const d of daily) {
    start += d.start;
    p25 += d.p25;
    p50 += d.p50;
    p75 += d.p75;
    complete += d.complete;
    views += d.views;
    watchTimeMs += d.watchTimeMs;
  }
  return {
    start,
    p25,
    p50,
    p75,
    complete,
    views,
    watchTimeHours: Math.round((watchTimeMs / 3_600_000) * 10) / 10,
    avgWatchSec: views > 0 ? Math.round(watchTimeMs / views / 1000) : null,
    completionRate: start > 0 ? complete / start : null,
    retention25: start > 0 ? p25 / start : null,
    retention50: start > 0 ? p50 / start : null,
    retention75: start > 0 ? p75 / start : null,
  };
}
