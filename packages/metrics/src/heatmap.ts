/**
 * 365 天创作与爆款足迹热力图（纯计算，零 DOM 依赖）。
 *
 * 算法严格按 docs/internal/24-365天创作热力图-调研与方案.md 定稿实现：
 * - 本地日历日 YYYY-MM-DD（消除跨时区 UTC 归日漂移）
 * - 固定统计原创 + 引用（post.kind !== 'reply'），与主页基线 100% 同口径
 * - Hybrid P90-Capped Quantile 4 档翠绿分级（屏蔽单日极端峰值）
 * - 成熟 3× 爆款当日鎏金高亮，≥10× 超爆款叠加微星标
 * - 今日宽容连更规则（今天未发但昨天发了，当前连更仍不断）
 */
import { DAY_MS } from './config';
import {
  OUTLIER_MULTIPLE,
  outlierMultiple,
  profileBaseline,
  snowflakeTime,
  type ProfileBaseline,
  type ProfilePost,
} from './profile';

export const SUPER_OUTLIER_MULTIPLE = 10;

export interface YearHeatmapCell {
  /** 本地日历日 YYYY-MM-DD */
  date: string;
  /** 星期几（0=周日 .. 6=周六） */
  weekday: number;
  /** 当日原创+引用发帖数 */
  count: number;
  /** 0=无产出，1..4=四阶翠绿强度 */
  level: 0 | 1 | 2 | 3 | 4;
  /** 当日是否出现成熟 3× 爆款 */
  hasOutlier: boolean;
  /** 当日是否出现成熟 ≥10× 超爆款 */
  hasSuperOutlier: boolean;
  /** 当日最高成熟爆款倍数（无成熟爆款为 null） */
  maxMultiple: number | null;
  /** 当日总浏览数（已知样本） */
  totalViews: number;
  /** 是否在未来日期（用于末尾补齐完整 7 行周列） */
  future: boolean;
}

export interface YearHeatmapData {
  /** 53 周 × 7 天网格（按列组织，每列 7 天从周日到周六） */
  weeks: YearHeatmapCell[][];
  /** 过去 365 天内总原创+引用帖子数 */
  totalPosts: number;
  /** 过去 365 天活跃天数 */
  activeDays: number;
  /** 当前连更天数（今日宽容） */
  currentStreak: number;
  /** 过去 365 天最长连更天数 */
  longestStreak: number;
  /** 出现成熟 3× 爆款的天数 */
  outlierDays: number;
  /** 出现成熟 ≥10× 超爆款的天数 */
  superOutlierDays: number;
  /** 窗口起始与结束本地日历日 */
  startDate: string;
  endDate: string;
  /** 已有最早样本日期（用于标注覆盖边界，缺失不编码成零） */
  earliestPostDate: string | null;
  /** Hybrid P90 分档上限（方便调试与图例展示） */
  p90: number;
}

function formatDateObjKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatLocalDateKey(ms: number): string {
  return formatDateObjKey(new Date(ms));
}

function localMidnightMs(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function addLocalDays(midnightMs: number, deltaDays: number): number {
  const d = new Date(midnightMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + deltaDays).getTime();
}

function levelForCount(count: number, p90: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (p90 <= 5) {
    if (count === 1) return 1;
    if (count === 2) return 2;
    if (count <= 4) return 3;
    return 4;
  }
  const ratio = Math.min(1, count / p90);
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

export function buildYearHeatmap(
  posts: readonly ProfilePost[],
  options?: {
    baseline?: ProfileBaseline | null;
    now?: number;
    days?: number;
  },
): YearHeatmapData {
  const now = options?.now ?? Date.now();
  const totalDays = options?.days ?? 365;
  const baseline = options?.baseline !== undefined ? options.baseline : profileBaseline(posts, now);

  const todayMidnight = localMidnightMs(now);
  const startMidnight = addLocalDays(todayMidnight, -(totalDays - 1));
  const startDate = formatLocalDateKey(startMidnight);
  const endDate = formatLocalDateKey(todayMidnight);

  // 对齐到起始日所在周的周日（左边界）和今天所在周的周六（右边界），形成完整周列矩阵
  const startDow = new Date(startMidnight).getDay();
  const gridStart = addLocalDays(startMidnight, -startDow);
  const endDow = new Date(todayMidnight).getDay();
  const gridEnd = addLocalDays(todayMidnight, 6 - endDow);

  interface Bucket {
    count: number;
    hasOutlier: boolean;
    hasSuperOutlier: boolean;
    maxMultiple: number | null;
    totalViews: number;
  }
  const buckets = new Map<string, Bucket>();
  let earliestMs = Number.POSITIVE_INFINITY;

  for (const post of posts) {
    if (post.kind === 'reply') continue;
    const createdAt = post.createdAt ?? snowflakeTime(post.postId);
    if (!createdAt) continue;
    if (createdAt < earliestMs) earliestMs = createdAt;
    const dayKey = formatLocalDateKey(createdAt);
    if (dayKey < startDate || dayKey > endDate) continue;

    let bucket = buckets.get(dayKey);
    if (!bucket) {
      bucket = {
        count: 0,
        hasOutlier: false,
        hasSuperOutlier: false,
        maxMultiple: null,
        totalViews: 0,
      };
      buckets.set(dayKey, bucket);
    }
    bucket.count += 1;
    if (typeof post.views === 'number' && post.views > 0) bucket.totalViews += post.views;

    if (baseline) {
      const score = outlierMultiple(post, baseline, now);
      if (score && !score.estimated && score.value >= OUTLIER_MULTIPLE) {
        bucket.hasOutlier = true;
        if (score.value >= SUPER_OUTLIER_MULTIPLE) bucket.hasSuperOutlier = true;
        if (bucket.maxMultiple === null || score.value > bucket.maxMultiple) {
          bucket.maxMultiple = score.value;
        }
      }
    }
  }

  const activeCounts = [...buckets.values()]
    .map((b) => b.count)
    .filter((c) => c > 0)
    .toSorted((a, b) => a - b);
  const p90 =
    activeCounts.length > 0
      ? activeCounts[
          Math.min(activeCounts.length - 1, Math.floor((activeCounts.length - 1) * 0.9))
        ]!
      : 1;

  // 逐天扫描计算统计与连更（仅限 [startMidnight, todayMidnight]，复用单个 Date 游标避免千次临时分配）
  let totalPosts = 0;
  let activeDays = 0;
  let outlierDays = 0;
  let superOutlierDays = 0;
  let longestStreak = 0;
  let running = 0;
  const statCursor = new Date(startMidnight);

  for (let i = 0; i < totalDays; i += 1) {
    const key = formatDateObjKey(statCursor);
    const bucket = buckets.get(key);
    if (bucket && bucket.count > 0) {
      totalPosts += bucket.count;
      activeDays += 1;
      if (bucket.hasOutlier) outlierDays += 1;
      if (bucket.hasSuperOutlier) superOutlierDays += 1;
      running += 1;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 0;
    }
    statCursor.setDate(statCursor.getDate() + 1);
  }

  // 今日宽容连更：今天有发帖从今天往回数；今天没发帖则从昨天往回数
  let currentStreak = 0;
  const todayCount = buckets.get(endDate)?.count ?? 0;
  const probeDate = new Date(todayMidnight);
  if (todayCount === 0) probeDate.setDate(probeDate.getDate() - 1);
  while (probeDate.getTime() >= startMidnight) {
    const key = formatDateObjKey(probeDate);
    if ((buckets.get(key)?.count ?? 0) > 0) {
      currentStreak += 1;
      probeDate.setDate(probeDate.getDate() - 1);
    } else {
      break;
    }
  }

  // 构建完整周列矩阵（复用单个 Date 游标）
  const weeks: YearHeatmapCell[][] = [];
  const gridCursor = new Date(gridStart);
  while (gridCursor.getTime() <= gridEnd) {
    const week: YearHeatmapCell[] = [];
    for (let dow = 0; dow < 7; dow += 1) {
      const dayMs = gridCursor.getTime();
      const date = formatDateObjKey(gridCursor);
      const inRange = dayMs >= startMidnight && dayMs <= todayMidnight;
      const bucket = inRange ? buckets.get(date) : undefined;
      const count = bucket?.count ?? 0;
      week.push({
        date,
        weekday: dow,
        count,
        level: levelForCount(count, p90),
        hasOutlier: Boolean(bucket?.hasOutlier),
        hasSuperOutlier: Boolean(bucket?.hasSuperOutlier),
        maxMultiple: bucket?.maxMultiple ?? null,
        totalViews: bucket?.totalViews ?? 0,
        future: dayMs > todayMidnight || dayMs < startMidnight,
      });
      gridCursor.setDate(gridCursor.getDate() + 1);
    }
    weeks.push(week);
    // 安全退出防 DST 死循环
    if (weeks.length > 56 || gridCursor.getTime() - gridStart > 400 * DAY_MS) break;
  }

  return {
    weeks,
    totalPosts,
    activeDays,
    currentStreak,
    longestStreak,
    outlierDays,
    superOutlierDays,
    startDate,
    endDate,
    earliestPostDate: Number.isFinite(earliestMs) ? formatLocalDateKey(earliestMs) : null,
    p90,
  };
}
