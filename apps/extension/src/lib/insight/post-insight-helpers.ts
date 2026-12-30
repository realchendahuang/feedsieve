/**
 * 单帖数据洞察浮层纯辅助函数与矢量图标路径（无 Canvas 依赖）。
 */
import {
  shouldShowVelocity,
  velocityDisplayLevel,
  viralScoreDetail,
  type VelocityLevel,
  type ViralScoreBreakdown,
} from '@feedsieve/metrics';
import type { UiLanguage } from '../platform/i18n';
import type { PostInsightSnapshot } from './post-insight-loader';

const POST_ID_RE = /^\d{1,20}$/;
const HANDLE_RE = /^[a-zA-Z0-9_]{1,15}$/;

export type HeroHeatLevel = 'steady' | 'good' | 'hot' | 'rocket';

export type PiIconName =
  | 'close'
  | 'eye'
  | 'heart'
  | 'repeat'
  | 'quote'
  | 'message'
  | 'bookmark'
  | 'arrowUpRight'
  | 'chevronRight'
  | 'info'
  | 'barChart'
  | 'pieChart'
  | 'layoutGrid'
  | 'gauge'
  | 'clock'
  | 'target'
  | 'zap'
  | 'flame'
  | 'copy'
  | 'image'
  | 'download'
  | 'check'
  | 'shield'
  | 'activity'
  | 'trendingUp'
  | 'users';

export const PI_ICON_PATHS: Record<PiIconName, readonly string[]> = {
  close: ['M18 6 6 18', 'm6 6 12 12'],
  eye: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z'],
  heart: [
    'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z',
  ],
  repeat: [
    'm17 2 4 4-4 4',
    'M3 11v-1a4 4 0 0 1 4-4h14',
    'm7 22-4-4 4-4',
    'M21 13v1a4 4 0 0 1-4 4H3',
  ],
  quote: [
    'M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1Z',
    'M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1Z',
  ],
  message: ['M7.9 20A9 9 0 1 0 4 16.1L2 22Z'],
  bookmark: ['m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z'],
  arrowUpRight: ['M7 7h10v10', 'M7 17 17 7'],
  chevronRight: ['m9 18 6-6-6-6'],
  info: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z', 'M12 8v4', 'M12 16h.01'],
  barChart: ['M3 3v18h18', 'M18 17V9', 'M13 17V5', 'M8 17v-3'],
  pieChart: ['M21.21 15.89A10 10 0 1 1 8 2.83', 'M22 12A10 10 0 0 0 12 2v10Z'],
  layoutGrid: ['M3 3h7v7H3z', 'M14 3h7v7h-7z', 'M14 14h7v7h-7z', 'M3 14h7v7H3z'],
  gauge: ['m12 14 4-4', 'M3.34 19a10 10 0 1 1 17.32 0'],
  clock: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z', 'M12 6v6l4 2'],
  target: [
    'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z',
    'M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z',
    'M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
  ],
  zap: ['M13 2 3 14h9l-1 8 10-12h-9l1-8Z'],
  flame: [
    'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z',
  ],
  copy: [
    'M9 9h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z',
    'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  ],
  image: [
    'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
    'M9 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
    'm21 15-4.2-4.2a2 2 0 0 0-2.8 0L6 19',
  ],
  download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm7 10 5 5 5-5', 'M12 15V3'],
  check: ['M20 6 9 17l-5-5'],
  shield: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z'],
  activity: ['M22 12h-4l-3 9L9 3l-3 9H2'],
  trendingUp: ['m22 7-8.5 8.5-5-5L2 17', 'M16 7h6v6'],
  users: [
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2',
    'M9 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
    'M22 21v-2a4 4 0 0 0-3-3.87',
    'M16 3.13a4 4 0 0 1 0 7.75',
  ],
};

const AGE_COPY = {
  zh: {
    ageJustNow: '刚刚',
    ageMins: (m: number) => `${m}分钟前`,
    ageHours: (h: string) => `${h}h`,
    ageDays: (d: number) => `${d}天前`,
    minsShort: (m: number) => `${m}分钟`,
    hoursShort: (h: string) => `${h}h`,
  },
  en: {
    ageJustNow: 'now',
    ageMins: (m: number) => `${m}m`,
    ageHours: (h: string) => `${h}h`,
    ageDays: (d: number) => `${d}d`,
    minsShort: (m: number) => `${m}m`,
    hoursShort: (h: string) => `${h}h`,
  },
} as const;

export function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

export function formatScorePts(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 100) return String(Math.round(value));
  if (value >= 0.1) return value.toFixed(1);
  return '<0.1';
}

export function formatWeightFactor(weight: number): string {
  return Number.isInteger(weight) ? String(weight) : String(weight);
}

export function formatExact(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value) || value < 0) return '—';
  return Math.round(value).toLocaleString('en-US');
}

export function formatPercent(rate: number): string {
  const pct = rate * 100;
  if (pct > 0 && pct < 0.1) return '<0.1%';
  if (pct >= 100) return `${Math.round(pct)}%`;
  if (pct >= 10) return `${pct.toFixed(1).replace(/\.0$/, '')}%`;
  return `${pct.toFixed(1)}%`;
}

export function formatAge(ageHours: number | undefined, language: UiLanguage): string | null {
  if (ageHours === undefined || !Number.isFinite(ageHours) || ageHours < 0) return null;
  const c = AGE_COPY[language];
  const mins = Math.round(ageHours * 60);
  if (mins < 1) return c.ageJustNow;
  if (mins < 60) return c.ageMins(mins);
  if (ageHours < 48) {
    const shown =
      ageHours >= 10 ? String(Math.round(ageHours)) : ageHours.toFixed(1).replace(/\.0$/, '');
    return c.ageHours(shown);
  }
  return c.ageDays(Math.floor(ageHours / 24));
}

export function formatHoursShort(hours: number, language: UiLanguage): string {
  const c = AGE_COPY[language];
  if (hours < 1) return c.minsShort(Math.max(1, Math.round(hours * 60)));
  const shown = hours >= 10 ? String(Math.round(hours)) : hours.toFixed(1).replace(/\.0$/, '');
  return c.hoursShort(shown);
}

export function safeStatusPath(
  handle: string,
  postId: string,
  suffix: '' | '/quotes' | '/retweets' | '/likes' = '',
): string | null {
  if (!HANDLE_RE.test(handle) || !POST_ID_RE.test(postId)) return null;
  return `/${handle}/status/${postId}${suffix}`;
}

export function computeViralBreakdown(snapshot: PostInsightSnapshot): ViralScoreBreakdown | null {
  const { insight } = snapshot;
  const obsAge =
    insight.createdAt !== undefined && insight.observedAt !== undefined
      ? Math.max(0, (insight.observedAt - insight.createdAt) / 3_600_000)
      : (insight.ageHours ?? null);
  return viralScoreDetail({
    ageHours: obsAge,
    ...(insight.views !== undefined ? { views: insight.views } : {}),
    ...(insight.likes !== undefined ? { likes: insight.likes } : {}),
    ...(insight.retweets !== undefined ? { retweets: insight.retweets } : {}),
    ...(insight.replies !== undefined ? { replies: insight.replies } : {}),
    ...(insight.quotes !== undefined ? { quotes: insight.quotes } : {}),
    ...(insight.bookmarks !== undefined ? { bookmarks: insight.bookmarks } : {}),
    ...(insight.followers !== undefined ? { followers: insight.followers } : {}),
  });
}

/** 与外部时间线流速胶囊同源的热度分档，保证「外热内热」无割裂。 */
export function resolveOuterVelocityLevel(snapshot: PostInsightSnapshot): VelocityLevel {
  const { insight } = snapshot;
  if (!shouldShowVelocity(insight.velocity)) return 'none';
  return velocityDisplayLevel({
    velocityPerHour: insight.velocity,
    ...(insight.followers !== undefined ? { followers: insight.followers } : {}),
    breakout: insight.breakoutDetail?.value ?? insight.breakout,
    engagementRate: insight.engagementRate,
  });
}

export function resolveHeroHeat(
  outerVelocityLevel: VelocityLevel,
  viralDetail: ViralScoreBreakdown | null,
  multiple: PostInsightSnapshot['multiple'],
): HeroHeatLevel {
  if (outerVelocityLevel === 'rocket' || (viralDetail !== null && viralDetail.total >= 85)) {
    return 'rocket';
  }
  if (
    outerVelocityLevel === 'hot' ||
    (viralDetail !== null && viralDetail.total >= 65) ||
    (multiple !== null && multiple !== undefined && multiple.value >= 5)
  ) {
    return 'hot';
  }
  if (
    (viralDetail !== null && viralDetail.total >= 40) ||
    (multiple !== null && multiple !== undefined && multiple.value >= 2.5)
  ) {
    return 'good';
  }
  return 'steady';
}
