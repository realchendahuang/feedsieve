/**
 * 单帖全维度数据洞察 OG 长图生成器（纯前端 Canvas 2D，离线生成，绝不上传）。
 *
 * 将单帖洞察浮层的四个 Tab（概览 / 算分 / 互动 / 评论）整合为一张 2× Retina 高清竖版长图：
 * - 逻辑宽 720px，2× 导出物理宽 1440px，高度按实际有效区块动态测算（零裁切、零留白空盒）；
 * - 自动跟随页面亮/暗 Tone UI 主题（纯白宣纸 / 深碳暗夜）+ 与外部流速胶囊同源的热度色阶；
 * - 顶部含作者头像/昵称/量级与帖子正文摘录，底部附原帖地址与品牌水印，适合直接粘贴分享。
 */
import {
  accountTier,
  engagementWeightBreakdown,
  postRatios,
  resolveConfig,
  shouldShowVelocity,
  TIER_NAMES,
  velocityDisplayLevel,
  viralScoreDetail,
  type VelocityLevel,
  type ViralScoreBreakdown,
  type WeightBreakdown,
  type WeightBreakdownKind,
} from '@feedsieve/metrics';
import { BRAND_COBALT } from '../content/tone-tokens';
import type { UiLanguage } from '../platform/i18n';
import {
  CARD_FONT,
  canvasToBlob,
  drawAvatar,
  loadAvatar,
  measureTextWithFont,
  roundRect,
  wrapText,
} from '../share/canvas-kit';
import {
  cleanText,
  compact,
  formatCount,
  formatMultipleText,
  formatReach,
  formatVelocity,
} from './format';
import { formatLocalTime } from './markdown';
import type { DetailReplyAudit, PostInsightSnapshot } from './post-insight-loader';

export const OG_LOGICAL_WIDTH = 720;
export const OG_EXPORT_SCALE = 2;

const OUTER_PAD = 28;
const CARD_X = OUTER_PAD;
const CARD_W = OG_LOGICAL_WIDTH - OUTER_PAD * 2;
const CARD_RADIUS = 22;
const INNER_PAD_X = 26;
const INNER_PAD_TOP = 24;
const INNER_PAD_BOTTOM = 22;
const CONTENT_X = CARD_X + INNER_PAD_X;
const CONTENT_W = CARD_W - INNER_PAD_X * 2;
const SECTION_GAP = 16;
const CARD_GAP = 10;
const BLOCK_RADIUS = 16;
const SUB_RADIUS = 11;
const POST_ID_RE = /^\d{1,20}$/;
const HANDLE_RE = /^[a-zA-Z0-9_]{1,15}$/;

export type InsightCardTheme = 'light' | 'dark';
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
  info: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z', 'M12 16v-4', 'M12 8h.01'],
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

interface CardPalette {
  outerBg: string;
  outerGrid: string;
  glowHot: string;
  glowGood: string;
  glowSteady: string;
  cardBg: string;
  cardBorder: string;
  cardTopHighlight: string;
  sectionBg: string;
  sectionBorder: string;
  subBg: string;
  subBorder: string;
  divider: string;
  ink: string;
  inkSecondary: string;
  inkMuted: string;
  inkFaint: string;
  track: string;
  tick: string;
  ringRocket: string;
  ringHot: string;
  meterHotStart: string;
  meterHotEnd: string;
  danger: string;
  dangerInk: string;
  dangerSoft: string;
  onDanger: string;
  success: string;
  successInk: string;
  warning: string;
  warningInk: string;
  info: string;
  sky: string;
  ai: string;
  warm: string;
  shadowDeep: string;
  shadowContact: string;
  avatarRing: string;
  verifiedBlue: string;
}

const PALETTES: Record<InsightCardTheme, CardPalette> = {
  dark: {
    outerBg: BRAND_COBALT.darkBg,
    outerGrid: 'rgba(240, 240, 236, 0.028)',
    glowHot: 'rgba(255, 99, 105, 0.16)',
    glowGood: 'rgba(26, 126, 100, 0.16)',
    glowSteady: 'rgba(101, 150, 241, 0.12)',
    cardBg: BRAND_COBALT.darkSurface,
    cardBorder: 'rgba(240, 240, 236, 0.13)',
    cardTopHighlight: 'rgba(255, 255, 255, 0.08)',
    sectionBg: '#1f1f1d',
    sectionBorder: 'rgba(240, 240, 236, 0.08)',
    subBg: '#252522',
    subBorder: 'rgba(240, 240, 236, 0.1)',
    divider: 'rgba(240, 240, 236, 0.085)',
    ink: BRAND_COBALT.darkPrimary,
    inkSecondary: '#d2d0c9',
    inkMuted: '#b3b1a9',
    inkFaint: '#929088',
    track: 'rgba(240, 240, 236, 0.11)',
    tick: 'rgba(240, 240, 236, 0.42)',
    ringRocket: '#fe8b83',
    ringHot: '#f26042',
    meterHotStart: '#f26042',
    meterHotEnd: '#fe8b83',
    danger: '#c6292e',
    dangerInk: '#fe8b83',
    dangerSoft: 'rgba(198, 41, 46, 0.22)',
    onDanger: '#ffffff',
    success: '#17785e',
    successInk: '#75c3a8',
    warning: '#c43519',
    warningInk: '#ff977d',
    info: BRAND_COBALT.darkAccent,
    sky: BRAND_COBALT.darkAccentInk,
    ai: '#9fa9ff',
    warm: '#e54d2e',
    shadowDeep: 'rgba(0, 0, 0, 0.54)',
    shadowContact: 'rgba(0, 0, 0, 0.30)',
    avatarRing: BRAND_COBALT.darkAccentBorder,
    verifiedBlue: '#1d9bf0',
  },
  light: {
    outerBg: BRAND_COBALT.lightBg,
    outerGrid: 'rgba(26, 26, 23, 0.03)',
    glowHot: 'rgba(204, 58, 29, 0.09)',
    glowGood: 'rgba(26, 126, 100, 0.08)',
    glowSteady: 'rgba(33, 89, 197, 0.07)',
    cardBg: BRAND_COBALT.lightSurface,
    cardBorder: 'rgba(26, 26, 23, 0.095)',
    cardTopHighlight: 'rgba(255, 255, 255, 0.92)',
    sectionBg: '#f2f2ef',
    sectionBorder: 'rgba(26, 26, 23, 0.068)',
    subBg: BRAND_COBALT.lightSurface,
    subBorder: 'rgba(26, 26, 23, 0.085)',
    divider: 'rgba(26, 26, 23, 0.08)',
    ink: BRAND_COBALT.lightPrimary,
    inkSecondary: '#383733',
    inkMuted: '#504f4a',
    inkFaint: '#63625d',
    track: 'rgba(26, 26, 23, 0.085)',
    tick: 'rgba(26, 26, 23, 0.34)',
    ringRocket: '#ce2d32',
    ringHot: '#cc3a1d',
    meterHotStart: '#cc3a1d',
    meterHotEnd: '#ce2d32',
    danger: '#ce2d32',
    dangerInk: '#a5292b',
    dangerSoft: '#fff0ee',
    onDanger: '#ffffff',
    success: '#1a7e64',
    successInk: '#006e56',
    warning: '#cc3a1d',
    warningInk: '#b92c11',
    info: BRAND_COBALT.lightAccent,
    sky: BRAND_COBALT.lightAccentSolid,
    ai: '#5b5bd6',
    warm: '#cc3a1d',
    shadowDeep: 'rgba(26, 26, 23, 0.11)',
    shadowContact: 'rgba(26, 26, 23, 0.045)',
    avatarRing: BRAND_COBALT.lightAccentBorder,
    verifiedBlue: '#1d9bf0',
  },
};

const CARD_COPY = {
  zh: {
    eyebrow: '单帖数据洞察',
    selfEyebrow: '我的帖子洞察',
    tabOverview: '概览',
    tabAlgorithm: '算分',
    tabEngagement: '互动',
    tabReplies: '评论',
    views: '浏览',
    likes: '点赞',
    retweets: '转发',
    quotes: '引用',
    replies: '回复',
    bookmarks: '收藏',
    boostChip: (pts: string) => `推流 +${pts}`,
    verdictMultiple: (m: string) => `高于平时 ${m}`,
    verdictHot: '爆款势头很强',
    verdictGood: '目前涨势不错',
    verdictExpired: '已过 48h 推荐期',
    verdictCold: '刚发还在试水',
    verdictDebate: '评论区很热闹',
    verdictSteady: '当前表现平稳',
    projectedInline: (n: string) => `预计 ${n}`,
    breakoutInline: (x: string) => `出圈 ${x}`,
    windowLabel: '推荐期',
    windowLeft: (h: string) => `剩 ${h}`,
    windowExpired: '已满 48h',
    multiple: '比平时',
    multipleMedian: (m: string, sample?: number) =>
      sample ? `平时约 ${m} · ${sample} 帖` : `平时约 ${m}`,
    xScoreTitle: 'X 推流分（每千次浏览）',
    xScoreRawTitle: 'X 推流分（总计）',
    xScoreUnit: '/ 千阅',
    xScoreRawUnit: '总分',
    xScoreTag: '公开权重',
    weightKinds: { reply: '回复', quote: '引用', retweet: '转发', like: '点赞' },
    viral: '热度分',
    viralViews: '24h 浏览',
    viralEngagement: '互动质量',
    viralBreakout: '出圈程度',
    totalEngagement: '互动率',
    weightedEngagement: '互动含金量',
    bookmarkToLike: '收藏 / 赞',
    repostToLike: '转发 / 赞',
    replyToLike: '回复 / 赞',
    quoteShare: '引用占比',
    benchTag: (pct: string) => `基准 ${pct}`,
    actionMixTitle: '互动分布',
    repliesTitle: '评论区',
    repliesSummary: (loaded: number, spam: number, ai: number) =>
      `已看 ${loaded} 条 · 水军 ${spam} · AI ${ai}`,
    repliesNormal: '正常',
    repliesSpam: '水军',
    repliesAi: 'AI',
    vipTitle: '高粉回复',
    vipCount: (n: number) => `${n} 位`,
    footMeasured: (min: number, delta: string) => `近 ${min}m +${delta}`,
    followersShort: (n: string) => `${n} 粉`,
    ageJustNow: '刚刚',
    ageMins: (m: number) => `${m}分钟前`,
    ageHours: (h: string) => `${h}h`,
    ageDays: (d: number) => `${d}天前`,
    hoursShort: (h: string) => `${h}h`,
    minsShort: (m: number) => `${m}分钟`,
    footerBrand: '福滤娃 FeedSieve · feedsieve.win',
  },
  en: {
    eyebrow: 'Post Insight',
    selfEyebrow: 'My Post Insight',
    tabOverview: 'Overview',
    tabAlgorithm: 'Score',
    tabEngagement: 'Quality',
    tabReplies: 'Replies',
    views: 'Views',
    likes: 'Likes',
    retweets: 'Reposts',
    quotes: 'Quotes',
    replies: 'Replies',
    bookmarks: 'Saves',
    boostChip: (pts: string) => `Boost +${pts}`,
    verdictMultiple: (m: string) => `${m} above usual`,
    verdictHot: 'Breaking out fast',
    verdictGood: 'Growing well',
    verdictExpired: 'Past 48h boost',
    verdictCold: 'Early test phase',
    verdictDebate: 'Active discussion',
    verdictSteady: 'Steady pace',
    projectedInline: (n: string) => `Est. ${n}`,
    breakoutInline: (x: string) => `Reach ${x}`,
    windowLabel: '48h boost',
    windowLeft: (h: string) => `${h} left`,
    windowExpired: 'Over 48h',
    multiple: 'vs. usual',
    multipleMedian: (m: string, sample?: number) =>
      sample ? `usual ${m} · ${sample} posts` : `usual ${m}`,
    xScoreTitle: 'X boost score (per 1K views)',
    xScoreRawTitle: 'X boost score (raw)',
    xScoreUnit: '/ 1K',
    xScoreRawUnit: 'pts',
    xScoreTag: 'Public weights',
    weightKinds: { reply: 'Replies', quote: 'Quotes', retweet: 'Reposts', like: 'Likes' },
    viral: 'Heat score',
    viralViews: '24h views',
    viralEngagement: 'Engagement',
    viralBreakout: 'Breakout',
    totalEngagement: 'Engage rate',
    weightedEngagement: 'Quality rate',
    bookmarkToLike: 'Saves / Likes',
    repostToLike: 'Reposts / Likes',
    replyToLike: 'Replies / Likes',
    quoteShare: 'Quote share',
    benchTag: (pct: string) => `≥${pct}`,
    actionMixTitle: 'Action mix',
    repliesTitle: 'Replies',
    repliesSummary: (loaded: number, spam: number, ai: number) =>
      `${loaded} seen · ${spam} spam · ${ai} AI`,
    repliesNormal: 'Clean',
    repliesSpam: 'Spam',
    repliesAi: 'AI',
    vipTitle: 'Big accounts',
    vipCount: (n: number) => `${n}`,
    footMeasured: (min: number, delta: string) => `+${delta} / ${min}m`,
    followersShort: (n: string) => `${n} followers`,
    ageJustNow: 'now',
    ageMins: (m: number) => `${m}m`,
    ageHours: (h: string) => `${h}h`,
    ageDays: (d: number) => `${d}d`,
    hoursShort: (h: string) => `${h}h`,
    minsShort: (m: number) => `${m}m`,
    footerBrand: 'FeedSieve · feedsieve.win',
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
  const c = CARD_COPY[language];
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
  const c = CARD_COPY[language];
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

export function detectInsightCardTheme(): InsightCardTheme {
  if (typeof document === 'undefined') return 'dark';
  const attr = document.documentElement.getAttribute('data-feedsieve-theme');
  return attr === 'dark' || attr === 'dim' ? 'dark' : 'light';
}

export function buildInsightCardFilename(handle: string, postId: string): string {
  const safeHandle = handle.replace(/[^a-zA-Z0-9_-]/g, '') || 'post';
  const safeId = postId.replace(/[^0-9]/g, '') || String(Date.now());
  return `feedsieve-insight-${safeHandle}-${safeId}.png`;
}

export function downloadInsightCardPng(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/**
 * 同步帧注册 `Promise<Blob>` 到系统剪贴板，避免异步加载头像导致用户激活态过期；
 * 若浏览器禁止图片写入剪贴板或环境不支持，自动回落为下载 PNG。
 */
export async function copyInsightCardImage(
  blobPromise: Promise<Blob>,
  filename: string,
  download: (blob: Blob, filename: string) => void = downloadInsightCardPng,
): Promise<'copied' | 'downloaded'> {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      const item = new ClipboardItem({ 'image/png': blobPromise });
      await navigator.clipboard.write([item]);
      return 'copied';
    } catch {
      // 某些环境不支持 Promise<Blob> 构造 ClipboardItem，回退到先 resolve 再写入
      try {
        const blob = await blobPromise;
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        return 'copied';
      } catch {
        // 剪贴板权限或环境受限时自动回落下载 PNG
      }
    }
  }
  const blob = await blobPromise;
  download(blob, filename);
  return 'downloaded';
}

export interface PostInsightCardInput {
  snapshot: PostInsightSnapshot;
  language: UiLanguage;
  audit?: DetailReplyAudit | null;
  theme?: InsightCardTheme;
  /** 可选正文兜底（当 GraphQL 缓存未带 snippet 时从当前 DOM 补充） */
  fallbackSnippet?: string;
  /** 覆盖时间戳（便于测试确定性） */
  now?: number;
  /** 预加载好的头像位图（用于测试注入，省略时自动按 avatarUrl 跨域加载） */
  avatar?: CanvasImageSource | null;
}

export interface DrawPostInsightCardResult {
  canvas: HTMLCanvasElement;
  logicalWidth: number;
  logicalHeight: number;
  sections: {
    overview: boolean;
    algorithm: boolean;
    engagement: boolean;
    replies: boolean;
  };
}

interface FactChip {
  icon: PiIconName;
  text: string;
  style: 'default' | 'good' | 'warn' | 'accent' | 'hot' | 'rocket';
  width: number;
}

interface BenchItem {
  icon: PiIconName;
  label: string;
  benchText: string;
  valueText: string;
  fillPct: number;
  tickPct: number;
  tone: 'default' | 'good' | 'warn' | 'info' | 'ai';
  valTone?: 'good' | 'warn';
}

interface RawMixItem {
  key: 'like' | 'bookmark' | 'reply' | 'retweet' | 'quote';
  label: string;
  count: number;
  share: number;
  text: string;
  width: number;
}

interface VipChipLayout {
  handle: string;
  followersText: string;
  width: number;
}

function truncateSingleLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: string,
  maxWidth: number,
): string {
  if (maxWidth <= 0) return '';
  if (measureTextWithFont(ctx, text, font) <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length > 1) {
    chars.pop();
    const candidate = `${chars.join('')}…`;
    if (measureTextWithFont(ctx, candidate, font) <= maxWidth) return candidate;
  }
  return `${chars[0] ?? ''}…`;
}

function fitFontForWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  sizes: readonly number[],
  maxWidth: number,
): string {
  for (const size of sizes) {
    const font = `${weight} ${size}px ${CARD_FONT}`;
    if (measureTextWithFont(ctx, text, font) <= maxWidth) return font;
  }
  return `${weight} ${sizes[sizes.length - 1]!}px ${CARD_FONT}`;
}

function drawPiIcon(
  ctx: CanvasRenderingContext2D,
  name: PiIconName,
  x: number,
  y: number,
  size: number,
  color: string,
  strokeWidth = 1.95,
): void {
  if (typeof Path2D !== 'function') return;
  const paths = PI_ICON_PATHS[name];
  ctx.save();
  ctx.translate?.(x, y);
  ctx.scale?.(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const d of paths) {
    ctx.stroke(new Path2D(d));
  }
  ctx.restore();
}

function drawVerifiedBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  fill: string,
): void {
  const cx = x + size / 2;
  const cy = y + size / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.beginPath();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.6, size * 0.13);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.moveTo(x + size * 0.27, y + size * 0.52);
  ctx.lineTo(x + size * 0.44, y + size * 0.69);
  ctx.lineTo(x + size * 0.74, y + size * 0.34);
  ctx.stroke();
  ctx.restore();
}

function drawOuterBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: CardPalette,
  heat: HeroHeatLevel,
): void {
  ctx.fillStyle = palette.outerBg;
  ctx.fillRect(0, 0, w, h);

  const glowColor =
    heat === 'rocket' || heat === 'hot'
      ? palette.glowHot
      : heat === 'good'
        ? palette.glowGood
        : palette.glowSteady;
  const glow = ctx.createRadialGradient(w * 0.82, 130, 24, w * 0.82, 130, 520);
  glow.addColorStop(0, glowColor);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // 细微建筑网格线（仅外框可见，卡片主体覆盖其上）
  ctx.strokeStyle = palette.outerGrid;
  ctx.lineWidth = 1;
  const step = 48;
  for (let gx = 0; gx <= w; gx += step) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }
  for (let gy = 0; gy <= h; gy += step) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }
}

function drawMainCardShell(
  ctx: CanvasRenderingContext2D,
  palette: CardPalette,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  ctx.save();
  ctx.shadowColor = palette.shadowDeep;
  ctx.shadowBlur = 42;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 16;
  roundRect(ctx, x, y, w, h, CARD_RADIUS);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.shadowColor = palette.shadowContact;
  ctx.shadowBlur = 10;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 3;
  roundRect(ctx, x, y, w, h, CARD_RADIUS);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.restore();

  // 主边框 + 顶部细高光
  ctx.save();
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, CARD_RADIUS);
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = palette.cardTopHighlight;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + CARD_RADIUS, y + 1);
  ctx.lineTo(x + w - CARD_RADIUS, y + 1);
  ctx.stroke();
  ctx.restore();
}

function drawSectionBox(
  ctx: CanvasRenderingContext2D,
  palette: CardPalette,
  x: number,
  y: number,
  w: number,
  h: number,
  radius = BLOCK_RADIUS,
): void {
  roundRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = palette.sectionBg;
  ctx.fill();
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, radius);
  ctx.strokeStyle = palette.sectionBorder;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawSubBox(
  ctx: CanvasRenderingContext2D,
  palette: CardPalette,
  x: number,
  y: number,
  w: number,
  h: number,
  radius = SUB_RADIUS,
): void {
  roundRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = palette.subBg;
  ctx.fill();
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, radius);
  ctx.strokeStyle = palette.subBorder;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawSectionEyebrow(
  ctx: CanvasRenderingContext2D,
  palette: CardPalette,
  icon: PiIconName,
  label: string,
  x: number,
  y: number,
  w: number,
  badge?: { text: string; warn: boolean },
): void {
  drawPiIcon(ctx, icon, x, y + 4, 13, palette.inkMuted);
  const labelFont = `600 12.5px ${CARD_FONT}`;
  ctx.font = labelFont;
  ctx.fillStyle = palette.inkSecondary;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillText(label, x + 19, y + 15);
  let lineStart = x + 19 + measureTextWithFont(ctx, label, labelFont) + 10;

  if (badge) {
    const badgeFont = `600 12px ${CARD_FONT}`;
    const bw = Math.max(22, measureTextWithFont(ctx, badge.text, badgeFont) + 12);
    const bh = 18;
    const bx = lineStart - 2;
    const by = y + 2;
    roundRect(ctx, bx, by, bw, bh, bh / 2);
    ctx.fillStyle = badge.warn ? palette.dangerSoft : palette.track;
    ctx.fill();
    ctx.font = badgeFont;
    ctx.fillStyle = badge.warn ? palette.dangerInk : palette.inkSecondary;
    ctx.textAlign = 'center';
    ctx.fillText(badge.text, bx + bw / 2, by + 13);
    ctx.textAlign = 'left';
    lineStart = bx + bw + 10;
  }

  if (lineStart < x + w) {
    ctx.fillStyle = palette.divider;
    ctx.fillRect(lineStart, y + 10.5, x + w - lineStart, 1);
  }
}

function heatRingColor(heat: HeroHeatLevel, palette: CardPalette): string {
  if (heat === 'rocket') return palette.ringRocket;
  if (heat === 'hot') return palette.ringHot;
  if (heat === 'good') return palette.success;
  return palette.ink;
}

function drawViralRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  score: number,
  heat: HeroHeatLevel,
  palette: CardPalette,
): void {
  const stroke = 9;
  const radius = (size - stroke) / 2;
  const pct = clampPct(score) / 100;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = palette.track;
  ctx.lineWidth = stroke;
  ctx.stroke();

  if (pct > 0) {
    const start = -Math.PI / 2;
    const end = start + Math.PI * 2 * pct;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, start, end);
    ctx.strokeStyle = heatRingColor(heat, palette);
    ctx.lineWidth = stroke;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = palette.ink;
  ctx.font = `700 28px ${CARD_FONT}`;
  ctx.fillText(String(Math.round(score)), cx, cy + 5);
  ctx.fillStyle = palette.inkMuted;
  ctx.font = `500 12px ${CARD_FONT}`;
  ctx.fillText('/100', cx, cy + 22);
  ctx.textAlign = 'left';
}

function segmentColor(
  kind: WeightBreakdownKind | 'bookmark' | 'normal' | 'spam' | 'ai',
  palette: CardPalette,
): string {
  switch (kind) {
    case 'reply':
      return palette.info;
    case 'quote':
      return palette.ai;
    case 'retweet':
      return palette.success;
    case 'like':
      return palette.warm;
    case 'bookmark':
      return palette.sky;
    case 'normal':
      return palette.success;
    case 'spam':
      return palette.danger;
    case 'ai':
      return palette.ai;
  }
}

function drawScoreDonut(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  breakdown: WeightBreakdown,
  unitText: string,
  palette: CardPalette,
): void {
  const stroke = 11.5;
  const radius = (size - stroke) / 2;
  const usePer1k = breakdown.totalPer1kViews !== null;
  const totalVal = usePer1k ? breakdown.totalPer1kViews! : breakdown.totalWeighted;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = palette.track;
  ctx.lineWidth = stroke;
  ctx.stroke();

  const orderedKinds: WeightBreakdownKind[] = ['reply', 'quote', 'retweet', 'like'];
  const activeParts = orderedKinds
    .map((kind) => breakdown.parts.find((p) => p.kind === kind))
    .filter((p): p is WeightBreakdown['parts'][number] => Boolean(p && p.weighted > 0));

  const gapRad = activeParts.length > 1 ? 0.06 : 0;
  const usableRad = Math.max(0.1, Math.PI * 2 - gapRad * activeParts.length);
  const minSweep = Math.min(0.11, usableRad / Math.max(1, activeParts.length));
  const rawSweeps = activeParts.map((part) => Math.max(minSweep, part.share * usableRad));
  const rawSum = rawSweeps.reduce((acc, v) => acc + v, 0) || 1;
  const sweepScale = usableRad / rawSum;

  let angle = -Math.PI / 2;
  for (let i = 0; i < activeParts.length; i += 1) {
    const part = activeParts[i]!;
    const sweep = rawSweeps[i]! * sweepScale;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, angle, angle + sweep);
    ctx.strokeStyle = segmentColor(part.kind, palette);
    ctx.lineWidth = stroke;
    ctx.lineCap = 'butt';
    ctx.stroke();
    angle += sweep + gapRad;
  }
  ctx.restore();

  const totalText = `+${formatScorePts(totalVal)}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = palette.ink;
  ctx.font = fitFontForWidth(ctx, totalText, 700, [19, 17, 15], size - stroke * 2 - 10);
  ctx.fillText(totalText, cx, cy + 4);
  ctx.fillStyle = palette.inkMuted;
  ctx.font = `500 12px ${CARD_FONT}`;
  ctx.fillText(unitText, cx, cy + 20);
  ctx.textAlign = 'left';
}

function drawMeterBar(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    w: number;
    h: number;
    fillPct: number;
    tone: 'default' | 'good' | 'warn' | 'accent' | 'info' | 'ai';
    ticks?: readonly number[];
    palette: CardPalette;
  },
): void {
  const { x, y, w, h, fillPct, tone, ticks, palette } = opts;
  const r = h / 2;

  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = palette.track;
  ctx.fill();

  const pct = clampPct(fillPct);
  if (pct > 0) {
    const fillW = Math.max(h, (w * pct) / 100);
    roundRect(ctx, x, y, Math.min(w, fillW), h, r);
    if (tone === 'accent') {
      const grad = ctx.createLinearGradient(x, 0, x + w, 0);
      grad.addColorStop(0, palette.meterHotStart);
      grad.addColorStop(1, palette.meterHotEnd);
      ctx.fillStyle = grad;
    } else if (tone === 'good') {
      ctx.fillStyle = palette.success;
    } else if (tone === 'warn') {
      ctx.fillStyle = palette.warning;
    } else if (tone === 'info') {
      ctx.fillStyle = palette.info;
    } else if (tone === 'ai') {
      ctx.fillStyle = palette.ai;
    } else {
      ctx.fillStyle = palette.ink;
    }
    ctx.fill();
  }

  if (ticks) {
    ctx.fillStyle = palette.tick;
    for (const tickPct of ticks) {
      const tx = x + (w * clampPct(tickPct)) / 100 - 1;
      roundRect(ctx, tx, y - 2.5, 2, h + 5, 1);
      ctx.fill();
    }
  }
}

function drawStackedBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  segments: ReadonlyArray<{ share: number; color: string }>,
  palette: CardPalette,
): void {
  const active = segments.filter((s) => s.share > 0);
  if (active.length === 0) {
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fillStyle = palette.track;
    ctx.fill();
    return;
  }
  const gap = active.length > 1 ? 3 : 0;
  const usableW = Math.max(0, w - gap * (active.length - 1));
  const minSegW = Math.min(8, usableW / active.length);
  const rawWidths = active.map((seg) => Math.max(minSegW, seg.share * usableW));
  const rawSum = rawWidths.reduce((acc, v) => acc + v, 0) || 1;
  const scale = usableW / rawSum;

  let cx = x;
  for (let i = 0; i < active.length; i += 1) {
    const segW = Math.max(2, rawWidths[i]! * scale);
    roundRect(ctx, cx, y, segW, h, h / 2);
    ctx.fillStyle = active[i]!.color;
    ctx.fill();
    cx += segW + gap;
  }
}

function packFlowRows<T extends { width: number }>(
  items: readonly T[],
  maxWidth: number,
  gapX: number,
): T[][] {
  const rows: T[][] = [];
  let row: T[] = [];
  let used = 0;
  for (const item of items) {
    const nextUsed = row.length === 0 ? item.width : used + gapX + item.width;
    if (row.length > 0 && nextUsed > maxWidth) {
      rows.push(row);
      row = [item];
      used = item.width;
    } else {
      row.push(item);
      used = nextUsed;
    }
  }
  if (row.length > 0) rows.push(row);
  return rows;
}

function resolveVerdict(
  snapshot: PostInsightSnapshot,
  ratios: ReturnType<typeof postRatios>,
  heroHeat: HeroHeatLevel,
  language: UiLanguage,
): { text: string; tone?: 'good' | 'accent' } {
  const { insight, multiple } = snapshot;
  const c = CARD_COPY[language];
  const maxHours = resolveConfig().velocityMaxAgeHours;
  const isHot = heroHeat === 'hot' || heroHeat === 'rocket';
  if (multiple && multiple.value >= 1.5) {
    const multStr = `${multiple.estimated ? '~' : ''}${formatMultipleText(multiple.value)}`;
    const tone =
      multiple.value >= 5 || (multiple.value >= 3 && isHot)
        ? ('accent' as const)
        : multiple.value >= 3
          ? ('good' as const)
          : undefined;
    return { text: c.verdictMultiple(multStr), ...(tone ? { tone } : {}) };
  }
  if (insight.ageHours !== undefined && insight.ageHours > maxHours) {
    return { text: c.verdictExpired };
  }
  if (isHot) return { text: c.verdictHot, tone: 'accent' };
  if (insight.coldStart) return { text: c.verdictCold };
  if (ratios.replyToLike !== null && ratios.replyToLike >= 1 && (insight.replies ?? 0) >= 20) {
    return { text: c.verdictDebate };
  }
  if (heroHeat === 'good') return { text: c.verdictGood, tone: 'good' };
  return { text: c.verdictSteady };
}

/**
 * 渲染单帖全维度数据洞察 OG 长图（整合概览 / 算分 / 互动 / 评论四个 Tab 的全部核心指标）。
 */
export async function drawPostInsightCard(
  input: PostInsightCardInput,
): Promise<DrawPostInsightCardResult> {
  const { snapshot, language } = input;
  const { insight, author, multiple, isSelf } = snapshot;
  const audit = input.audit ?? null;
  const theme = input.theme ?? detectInsightCardTheme();
  const palette = PALETTES[theme];
  const c = CARD_COPY[language];
  const nowMs = input.now ?? Date.now();

  const ratios = postRatios(insight);
  const breakdown = engagementWeightBreakdown(insight);
  const viralDetail = computeViralBreakdown(snapshot);
  const outerVelocityLevel = resolveOuterVelocityLevel(snapshot);
  const heroHeat = resolveHeroHeat(outerVelocityLevel, viralDetail, multiple);
  const verdict = resolveVerdict(snapshot, ratios, heroHeat, language);

  let ownedAvatar: ImageBitmap | null = null;
  let avatarSource: CanvasImageSource | null = input.avatar ?? null;
  if (input.avatar === undefined && insight.avatarUrl) {
    ownedAvatar = await loadAvatar(insight.avatarUrl);
    avatarSource = ownedAvatar;
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;

  try {
    // ── 第一遍：精确测算每个模块内容与高度，杜绝重叠或底部空洞 ──────────────
    const rawSnippet = cleanText(insight.snippet) || cleanText(input.fallbackSnippet);
    const snippetText = rawSnippet.replace(/\s+/g, ' ').trim();
    const snippetFont = `400 13.5px ${CARD_FONT}`;
    ctx.font = snippetFont;
    const snippetLines = snippetText ? wrapText(ctx, snippetText, CONTENT_W - 34, 3) : [];
    const snippetH = snippetLines.length > 0 ? 22 + snippetLines.length * 20 : 0;

    // Overview Hero 内部元素测算
    const hasHeroGauge = Boolean(viralDetail || breakdown);
    const heroPadX = 20;
    const heroPadY = 18;
    const gaugeSize = 104;
    const heroRightW = hasHeroGauge
      ? CONTENT_W - heroPadX * 2 - gaugeSize - 22
      : CONTENT_W - heroPadX * 2;

    const factFont = `600 12.5px ${CARD_FONT}`;
    const factChips: FactChip[] = [];
    const pushFact = (icon: PiIconName, text: string, style: FactChip['style']): void => {
      const w = 10 + 13 + 5 + measureTextWithFont(ctx, text, factFont) + 10;
      factChips.push({ icon, text, style, width: w });
    };

    if (insight.velocity !== null) {
      const trend = insight.velocityDetail?.trend;
      const trendMark = trend === 'accelerating' ? ' ↑' : trend === 'cooling' ? ' ↓' : '';
      const style: FactChip['style'] =
        outerVelocityLevel === 'rocket'
          ? 'rocket'
          : outerVelocityLevel === 'hot'
            ? 'hot'
            : trend === 'accelerating'
              ? 'good'
              : trend === 'cooling'
                ? 'warn'
                : 'default';
      pushFact(
        outerVelocityLevel === 'rocket' || outerVelocityLevel === 'hot' ? 'flame' : 'zap',
        `${formatVelocity(insight.velocity)}${trendMark}`,
        style,
      );
    }
    if (insight.projected !== null && insight.ageHours !== undefined && insight.ageHours < 24) {
      pushFact(
        'trendingUp',
        c.projectedInline(formatCount(insight.projected, language)),
        'default',
      );
    }
    if (insight.breakoutDetail) {
      const reach = formatReach(insight.breakoutDetail.value);
      pushFact(
        'target',
        c.breakoutInline(insight.breakoutDetail.estimated ? `~${reach}` : reach),
        insight.breakoutDetail.value >= 3 ? 'good' : 'default',
      );
    }
    if (multiple && insight.ageHours !== undefined && Number.isFinite(insight.ageHours)) {
      const maxHours = resolveConfig().velocityMaxAgeHours;
      const expired = insight.ageHours > maxHours;
      const leftText = formatHoursShort(Math.max(0, maxHours - insight.ageHours), language);
      pushFact(
        'clock',
        expired ? c.windowExpired : c.windowLeft(leftText),
        expired ? 'accent' : 'default',
      );
    }

    const factRows = packFlowRows(factChips, heroRightW, 8);
    const factsH = factRows.length > 0 ? factRows.length * 26 + (factRows.length - 1) * 7 : 0;
    const hasHeroMeter = Boolean(
      multiple || (insight.ageHours !== undefined && Number.isFinite(insight.ageHours)),
    );
    const heroRightH = 26 + (factsH > 0 ? 10 + factsH : 0) + (hasHeroMeter ? 12 + 30 : 0);
    const heroCardH = Math.max(hasHeroGauge ? gaugeSize : 0, heroRightH) + heroPadY * 2;
    const metricsStripH = 86;

    // Section 2: 算分（X 推流分 + 热度分）
    const activeBreakdownParts = breakdown
      ? breakdown.parts.filter((p) => p.weighted > 0).toSorted((a, b) => b.weighted - a.weighted)
      : [];
    const showXScore = Boolean(breakdown && activeBreakdownParts.length > 0);
    const donutSize = 112;
    const xScoreBodyH = Math.max(donutSize, activeBreakdownParts.length * 28);
    const xScoreCardH = showXScore ? 16 + 20 + 14 + xScoreBodyH + 16 : 0;
    const showViralBreakdown = Boolean(viralDetail);
    const viralCardH = showViralBreakdown ? 16 + 22 + 12 + 8 + 12 + 62 + 16 : 0;
    const showAlgorithm = showXScore || showViralBreakdown;

    // Section 3: 互动（互动率条 + 2×2 基准尺 + 互动分布）
    const hasRateStrip = ratios.totalEngagementRate !== null || insight.engagementRate !== null;
    const rateStripH = hasRateStrip ? 44 : 0;

    const benchItems: BenchItem[] = [
      {
        icon: 'bookmark',
        label: c.bookmarkToLike,
        benchText: c.benchTag('30%'),
        valueText: ratios.bookmarkToLike !== null ? formatPercent(ratios.bookmarkToLike) : '—',
        fillPct: ratios.bookmarkToLike !== null ? (ratios.bookmarkToLike / 0.6) * 100 : 0,
        tickPct: 50,
        tone: ratios.bookmarkToLike !== null && ratios.bookmarkToLike >= 0.3 ? 'good' : 'info',
        ...(ratios.bookmarkToLike !== null && ratios.bookmarkToLike >= 0.3
          ? { valTone: 'good' as const }
          : {}),
      },
      {
        icon: 'repeat',
        label: c.repostToLike,
        benchText: c.benchTag('20%'),
        valueText: ratios.repostToLike !== null ? formatPercent(ratios.repostToLike) : '—',
        fillPct: ratios.repostToLike !== null ? (ratios.repostToLike / 0.5) * 100 : 0,
        tickPct: 40,
        tone: ratios.repostToLike !== null && ratios.repostToLike >= 0.2 ? 'good' : 'info',
        ...(ratios.repostToLike !== null && ratios.repostToLike >= 0.2
          ? { valTone: 'good' as const }
          : {}),
      },
      {
        icon: 'message',
        label: c.replyToLike,
        benchText: c.benchTag('100%'),
        valueText: ratios.replyToLike !== null ? formatPercent(ratios.replyToLike) : '—',
        fillPct: ratios.replyToLike !== null ? (ratios.replyToLike / 1.5) * 100 : 0,
        tickPct: 66.7,
        tone:
          ratios.replyToLike !== null && ratios.replyToLike >= 1 && (insight.replies ?? 0) >= 20
            ? 'warn'
            : 'info',
        ...(ratios.replyToLike !== null && ratios.replyToLike >= 1 && (insight.replies ?? 0) >= 20
          ? { valTone: 'warn' as const }
          : {}),
      },
      {
        icon: 'quote',
        label: c.quoteShare,
        benchText: c.benchTag('30%'),
        valueText: ratios.quoteShare !== null ? formatPercent(ratios.quoteShare) : '—',
        fillPct: ratios.quoteShare !== null ? ratios.quoteShare * 100 : 0,
        tickPct: 30,
        tone: ratios.quoteShare !== null && ratios.quoteShare >= 0.3 ? 'ai' : 'default',
      },
    ];
    const hasAnyRatio =
      ratios.bookmarkToLike !== null ||
      ratios.repostToLike !== null ||
      ratios.replyToLike !== null ||
      ratios.quoteShare !== null;
    const benchGridH = hasAnyRatio ? 68 * 2 + CARD_GAP : 0;

    const rawCandidates: Array<{ key: RawMixItem['key']; label: string; count: number }> = [
      { key: 'like', label: c.likes, count: insight.likes ?? 0 },
      { key: 'bookmark', label: c.bookmarks, count: insight.bookmarks ?? 0 },
      { key: 'reply', label: c.replies, count: insight.replies ?? 0 },
      { key: 'retweet', label: c.retweets, count: insight.retweets ?? 0 },
      { key: 'quote', label: c.quotes, count: insight.quotes ?? 0 },
    ];
    const rawCounts = rawCandidates.filter((e) => e.count > 0);
    const rawTotal = rawCounts.reduce((sum, e) => sum + e.count, 0);
    const mixLegendFont = `500 12px ${CARD_FONT}`;
    const mixItems: RawMixItem[] =
      rawTotal > 0
        ? rawCounts
            .toSorted((a, b) => b.count - a.count)
            .map((e) => {
              const share = e.count / rawTotal;
              const text = `${e.label} ${Math.round(share * 100)}% (${formatExact(e.count)})`;
              return {
                ...e,
                share,
                text,
                width: 12 + measureTextWithFont(ctx, text, mixLegendFont),
              };
            })
        : [];
    const mixLegendRows = packFlowRows(mixItems, CONTENT_W - 36, 14);
    const mixCardH =
      mixItems.length > 0
        ? 14 + 20 + 10 + 8 + 12 + mixLegendRows.length * 18 + (mixLegendRows.length - 1) * 6 + 14
        : 0;
    const showEngagement = hasRateStrip || hasAnyRatio || mixItems.length > 0;

    // Section 4: 评论（仅详情页存在 audit 时展示）
    const showReplies = Boolean(audit);
    const replyHealthCardH = showReplies ? 16 + 20 + 12 + 10 + 12 + 44 + 16 : 0;
    const vipHandleFont = `600 12.5px ${CARD_FONT}`;
    const vipCountFont = `500 12px ${CARD_FONT}`;
    const vipChips: VipChipLayout[] =
      audit?.topRepliers.map((vip) => {
        const handle = `@${vip.handle}`;
        const followersText = ` · ${compact(vip.followers)}`;
        const w =
          22 +
          measureTextWithFont(ctx, handle, vipHandleFont) +
          measureTextWithFont(ctx, followersText, vipCountFont);
        return { handle, followersText, width: w };
      }) ?? [];
    const vipRows = packFlowRows(vipChips, CONTENT_W - 36, 8);
    const vipCardH =
      vipChips.length > 0 ? 14 + 20 + 10 + vipRows.length * 30 + (vipRows.length - 1) * 8 + 14 : 0;

    // 累加卡片总高度
    const eyebrowH = 22;
    let cursorH = INNER_PAD_TOP;
    cursorH += 20; // 顶栏品牌标 + 时间
    cursorH += 14 + 50; // 作者身份行
    if (snippetH > 0) cursorH += 14 + snippetH;

    // Section 1: 概览
    cursorH += SECTION_GAP + eyebrowH + 8 + heroCardH + CARD_GAP + metricsStripH;

    // Section 2: 算分
    if (showAlgorithm) {
      cursorH += SECTION_GAP + eyebrowH + 8;
      if (showXScore) cursorH += xScoreCardH;
      if (showXScore && showViralBreakdown) cursorH += CARD_GAP;
      if (showViralBreakdown) cursorH += viralCardH;
    }

    // Section 3: 互动
    if (showEngagement) {
      cursorH += SECTION_GAP + eyebrowH + 8;
      let engAdded = false;
      if (hasRateStrip) {
        cursorH += rateStripH;
        engAdded = true;
      }
      if (hasAnyRatio) {
        cursorH += (engAdded ? CARD_GAP : 0) + benchGridH;
        engAdded = true;
      }
      if (mixCardH > 0) {
        cursorH += (engAdded ? CARD_GAP : 0) + mixCardH;
      }
    }

    // Section 4: 评论
    if (showReplies) {
      cursorH += SECTION_GAP + eyebrowH + 8 + replyHealthCardH;
      if (vipCardH > 0) cursorH += CARD_GAP + vipCardH;
    }

    // Footer
    cursorH += 18 + 1 + 14 + 18 + INNER_PAD_BOTTOM;

    const cardH = Math.ceil(cursorH);
    const logicalHeight = cardH + OUTER_PAD * 2;

    // ── 第二遍：按 2× Retina 尺寸分配画布并逐区块绘制 ────────────────────────
    canvas.width = OG_LOGICAL_WIDTH * OG_EXPORT_SCALE;
    canvas.height = logicalHeight * OG_EXPORT_SCALE;

    ctx.save();
    ctx.scale?.(OG_EXPORT_SCALE, OG_EXPORT_SCALE);

    drawOuterBackdrop(ctx, OG_LOGICAL_WIDTH, logicalHeight, palette, heroHeat);
    drawMainCardShell(ctx, palette, CARD_X, OUTER_PAD, CARD_W, cardH);

    let y = OUTER_PAD + INNER_PAD_TOP;

    // 0A. 顶部品牌栏 + 时间戳
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.beginPath();
    ctx.arc(CONTENT_X + 4, y + 10, 4, 0, Math.PI * 2);
    ctx.fillStyle = heatRingColor(heroHeat, palette);
    ctx.fill();

    ctx.fillStyle = palette.inkSecondary;
    ctx.font = `600 12.5px ${CARD_FONT}`;
    ctx.fillText(isSelf ? c.selfEyebrow : c.eyebrow, CONTENT_X + 15, y + 14);

    ctx.textAlign = 'right';
    ctx.fillStyle = palette.inkFaint;
    ctx.font = `500 12px ${CARD_FONT}`;
    ctx.fillText(formatLocalTime(nowMs), CONTENT_X + CONTENT_W, y + 14);
    ctx.textAlign = 'left';
    y += 20;

    // 0B. 作者身份块（头像 + 昵称 + 认证标 + 量级徽章 + @handle/粉丝/贴龄/实测增量）
    y += 14;
    const avatarSize = 46;
    const displayName = insight.displayName?.trim() || `@${insight.handle}`;
    const initial = Array.from(displayName.replace(/^@/, '') || '?')[0]?.toUpperCase() ?? '?';
    drawAvatar(ctx, avatarSource, CONTENT_X, y + 2, avatarSize, initial);
    ctx.save();
    ctx.beginPath();
    ctx.arc(CONTENT_X + avatarSize / 2, y + 2 + avatarSize / 2, avatarSize / 2 + 1, 0, Math.PI * 2);
    ctx.strokeStyle = palette.avatarRing;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.restore();

    const nameX = CONTENT_X + avatarSize + 14;
    const nameAvailW = CONTENT_W - avatarSize - 14;
    const tier = accountTier(author?.followers ?? insight.followers);
    const tierLabel = tier !== null ? TIER_NAMES[tier][language] : null;
    const tierFont = `600 12px ${CARD_FONT}`;
    const tierPillW = tierLabel ? measureTextWithFont(ctx, tierLabel, tierFont) + 18 : 0;
    const verifiedReserve = insight.verified ? 22 : 0;
    const tierReserve = tierPillW > 0 ? tierPillW + 8 : 0;
    const nameFont = `700 18px ${CARD_FONT}`;
    const fittedName = truncateSingleLine(
      ctx,
      displayName,
      nameFont,
      Math.max(80, nameAvailW - verifiedReserve - tierReserve),
    );
    const nameW = measureTextWithFont(ctx, fittedName, nameFont);

    ctx.fillStyle = palette.ink;
    ctx.font = nameFont;
    ctx.fillText(fittedName, nameX, y + 20);

    let afterNameX = nameX + nameW;
    if (insight.verified) {
      drawVerifiedBadge(ctx, afterNameX + 6, y + 6, 15, palette.verifiedBlue);
      afterNameX += 22;
    }
    if (tierLabel && tierPillW > 0) {
      const px = afterNameX + 8;
      const py = y + 3;
      const ph = 20;
      roundRect(ctx, px, py, tierPillW, ph, ph / 2);
      ctx.fillStyle = palette.subBg;
      ctx.fill();
      roundRect(ctx, px + 0.5, py + 0.5, tierPillW - 1, ph - 1, ph / 2);
      ctx.strokeStyle = palette.subBorder;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.font = tierFont;
      ctx.fillStyle = palette.inkSecondary;
      ctx.textAlign = 'center';
      ctx.fillText(tierLabel, px + tierPillW / 2, py + 14);
      ctx.textAlign = 'left';
    }

    const handlePart = `@${insight.handle}`;
    const metaTail: string[] = [];
    const followerNum = author?.followers ?? insight.followers;
    if (followerNum !== undefined) {
      metaTail.push(c.followersShort(formatCount(followerNum, language)));
    }
    const ageText = formatAge(insight.ageHours, language);
    if (ageText) metaTail.push(ageText);
    const vDetail = insight.velocityDetail;
    if (vDetail?.source === 'measured' && vDetail.gapMs !== null && vDetail.deltaViews !== null) {
      const mins = Math.max(1, Math.round(vDetail.gapMs / 60_000));
      metaTail.push(c.footMeasured(mins, formatCount(vDetail.deltaViews, language)));
    }

    const handleFont = `500 13px ${CARD_FONT}`;
    const metaFont = `500 12.5px ${CARD_FONT}`;
    const handleShown = truncateSingleLine(ctx, handlePart, handleFont, nameAvailW);
    const handleW = measureTextWithFont(ctx, handleShown, handleFont);
    ctx.fillStyle = palette.inkSecondary;
    ctx.font = handleFont;
    ctx.fillText(handleShown, nameX, y + 42);

    if (metaTail.length > 0 && nameAvailW - handleW > 24) {
      const tailText = truncateSingleLine(
        ctx,
        ` · ${metaTail.join(' · ')}`,
        metaFont,
        nameAvailW - handleW,
      );
      ctx.fillStyle = palette.inkMuted;
      ctx.font = metaFont;
      ctx.fillText(tailText, nameX + handleW, y + 42);
    }
    y += 50;

    // 0C. 帖子正文摘录（无正文则省略）
    if (snippetLines.length > 0 && snippetH > 0) {
      y += 14;
      drawSectionBox(ctx, palette, CONTENT_X, y, CONTENT_W, snippetH, 12);
      roundRect(ctx, CONTENT_X + 10, y + 10, 3, snippetH - 20, 1.5);
      ctx.fillStyle = heatRingColor(heroHeat, palette);
      ctx.fill();

      ctx.fillStyle = palette.inkSecondary;
      ctx.font = snippetFont;
      for (let i = 0; i < snippetLines.length; i += 1) {
        ctx.fillText(snippetLines[i]!, CONTENT_X + 22, y + 25 + i * 20);
      }
      y += snippetH;
    }

    // ── Section 1: 概览（主舞台 + 6 项精确计数） ─────────────────────────────
    y += SECTION_GAP;
    drawSectionEyebrow(ctx, palette, 'layoutGrid', c.tabOverview, CONTENT_X, y, CONTENT_W);
    y += eyebrowH + 8;

    drawSectionBox(ctx, palette, CONTENT_X, y, CONTENT_W, heroCardH, BLOCK_RADIUS);
    const heroInnerX = CONTENT_X + heroPadX;
    if (hasHeroGauge) {
      const gaugeCy = y + heroCardH / 2;
      const gaugeCx = heroInnerX + gaugeSize / 2;
      if (viralDetail) {
        drawViralRing(ctx, gaugeCx, gaugeCy, gaugeSize, viralDetail.total, heroHeat, palette);
      } else if (breakdown) {
        drawScoreDonut(
          ctx,
          gaugeCx,
          gaugeCy,
          gaugeSize,
          breakdown,
          breakdown.totalPer1kViews !== null ? c.xScoreUnit : c.xScoreRawUnit,
          palette,
        );
      }
    }

    const rightX = hasHeroGauge ? heroInnerX + gaugeSize + 22 : heroInnerX;
    let ry = y + Math.round((heroCardH - heroRightH) / 2);

    // 结论行 + 右侧推流分胶囊
    let boostW = 0;
    if (breakdown) {
      const usePer1k = breakdown.totalPer1kViews !== null;
      const pts = formatScorePts(usePer1k ? breakdown.totalPer1kViews! : breakdown.totalWeighted);
      const boostText = c.boostChip(pts);
      const boostFont = `600 12px ${CARD_FONT}`;
      boostW = measureTextWithFont(ctx, boostText, boostFont) + 20;
      const bx = rightX + heroRightW - boostW;
      drawSubBox(ctx, palette, bx, ry, boostW, 26, 8);
      ctx.font = boostFont;
      ctx.fillStyle = palette.ink;
      ctx.textAlign = 'center';
      ctx.fillText(boostText, bx + boostW / 2, ry + 17.5);
      ctx.textAlign = 'left';
    }

    const verdictFont = `700 17.5px ${CARD_FONT}`;
    ctx.font = verdictFont;
    ctx.fillStyle =
      verdict.tone === 'accent'
        ? palette.dangerInk
        : verdict.tone === 'good'
          ? palette.successInk
          : palette.ink;
    const verdictFitted = truncateSingleLine(
      ctx,
      verdict.text,
      verdictFont,
      heroRightW - (boostW > 0 ? boostW + 10 : 0),
    );
    ctx.fillText(verdictFitted, rightX, ry + 19);
    ry += 26;

    // 行内核心指标胶囊（流速 / 预计 24h / 出圈倍数 / 推荐期）
    if (factRows.length > 0) {
      ry += 10;
      for (let r = 0; r < factRows.length; r += 1) {
        const row = factRows[r]!;
        let fx = rightX;
        for (const chip of row) {
          const chipH = 26;
          if (chip.style === 'rocket') {
            roundRect(ctx, fx, ry, chip.width, chipH, chipH / 2);
            ctx.fillStyle = palette.danger;
            ctx.fill();
          } else if (chip.style === 'hot') {
            roundRect(ctx, fx, ry, chip.width, chipH, chipH / 2);
            ctx.fillStyle = palette.dangerSoft;
            ctx.fill();
          } else {
            drawSubBox(ctx, palette, fx, ry, chip.width, chipH, chipH / 2);
          }

          const iconColor =
            chip.style === 'rocket'
              ? palette.onDanger
              : chip.style === 'hot' || chip.style === 'accent'
                ? palette.dangerInk
                : chip.style === 'good'
                  ? palette.successInk
                  : chip.style === 'warn'
                    ? palette.warningInk
                    : palette.inkMuted;
          const textColor =
            chip.style === 'rocket'
              ? palette.onDanger
              : chip.style === 'hot' || chip.style === 'accent'
                ? palette.dangerInk
                : chip.style === 'good'
                  ? palette.successInk
                  : chip.style === 'warn'
                    ? palette.warningInk
                    : palette.ink;

          drawPiIcon(ctx, chip.icon, fx + 9, ry + 6.5, 13, iconColor);
          ctx.font = factFont;
          ctx.fillStyle = textColor;
          ctx.fillText(chip.text, fx + 27, ry + 17.5);
          fx += chip.width + 8;
        }
        ry += 26 + (r < factRows.length - 1 ? 7 : 0);
      }
    }

    // 主视觉标尺（比平时 / 推荐期）
    if (hasHeroMeter) {
      ry += 12;
      if (multiple) {
        const multStr = `${multiple.estimated ? '~' : ''}${formatMultipleText(multiple.value)}`;
        const medStr =
          multiple.medianViews !== undefined
            ? formatCount(Math.round(multiple.medianViews), language)
            : null;
        const fillPct = Math.max(6, Math.min(100, (multiple.value / 5) * 100));
        const isHotMult =
          multiple.value >= 5 ||
          (multiple.value >= 3 && (heroHeat === 'hot' || heroHeat === 'rocket'));
        const tone = isHotMult
          ? 'accent'
          : multiple.value >= 3
            ? 'good'
            : multiple.value >= 1.5
              ? 'info'
              : 'default';

        drawPiIcon(ctx, 'barChart', rightX, ry + 1, 13, palette.inkMuted);
        const lblFont = `500 12px ${CARD_FONT}`;
        ctx.font = lblFont;
        ctx.fillStyle = palette.inkMuted;
        ctx.fillText(c.multiple, rightX + 18, ry + 12);
        if (medStr) {
          const medLabel = ` · ${c.multipleMedian(medStr, multiple.sample)}`;
          const lblW = measureTextWithFont(ctx, c.multiple, lblFont);
          const valW = measureTextWithFont(ctx, multStr, `600 13px ${CARD_FONT}`);
          const medMaxW = heroRightW - 18 - lblW - valW - 12;
          if (medMaxW > 40) {
            ctx.font = `400 12px ${CARD_FONT}`;
            ctx.fillStyle = palette.inkFaint;
            ctx.fillText(
              truncateSingleLine(ctx, medLabel, `400 12px ${CARD_FONT}`, medMaxW),
              rightX + 18 + lblW,
              ry + 12,
            );
          }
        }
        ctx.textAlign = 'right';
        ctx.font = `600 13px ${CARD_FONT}`;
        ctx.fillStyle = isHotMult
          ? palette.dangerInk
          : multiple.value >= 3
            ? palette.successInk
            : palette.ink;
        ctx.fillText(multStr, rightX + heroRightW, ry + 12);
        ctx.textAlign = 'left';

        drawMeterBar(ctx, {
          x: rightX,
          y: ry + 20,
          w: heroRightW,
          h: 7,
          fillPct,
          tone,
          ticks: [20, 60],
          palette,
        });
      } else if (insight.ageHours !== undefined && Number.isFinite(insight.ageHours)) {
        const maxHours = resolveConfig().velocityMaxAgeHours;
        const expired = insight.ageHours > maxHours;
        const elapsedPct = clampPct((insight.ageHours / maxHours) * 100);
        const leftText = formatHoursShort(Math.max(0, maxHours - insight.ageHours), language);
        const tone = expired ? 'accent' : elapsedPct >= 80 ? 'warn' : 'default';

        drawPiIcon(ctx, 'clock', rightX, ry + 1, 13, palette.inkMuted);
        ctx.font = `500 12px ${CARD_FONT}`;
        ctx.fillStyle = palette.inkMuted;
        ctx.fillText(c.windowLabel, rightX + 18, ry + 12);

        ctx.textAlign = 'right';
        ctx.font = `600 13px ${CARD_FONT}`;
        ctx.fillStyle = expired
          ? palette.dangerInk
          : elapsedPct >= 80
            ? palette.warningInk
            : palette.ink;
        ctx.fillText(
          expired ? c.windowExpired : c.windowLeft(leftText),
          rightX + heroRightW,
          ry + 12,
        );
        ctx.textAlign = 'left';

        drawMeterBar(ctx, {
          x: rightX,
          y: ry + 20,
          w: heroRightW,
          h: 7,
          fillPct: expired ? 100 : Math.max(4, elapsedPct),
          tone,
          palette,
        });
      }
    }

    y += heroCardH + CARD_GAP;

    // 6 项精确计数横条
    drawSectionBox(ctx, palette, CONTENT_X, y, CONTENT_W, metricsStripH, BLOCK_RADIUS);
    const metricCells: Array<{ icon: PiIconName; label: string; value: string }> = [
      { icon: 'eye', label: c.views, value: formatExact(insight.views) },
      { icon: 'heart', label: c.likes, value: formatExact(insight.likes) },
      { icon: 'repeat', label: c.retweets, value: formatExact(insight.retweets) },
      { icon: 'quote', label: c.quotes, value: formatExact(insight.quotes) },
      { icon: 'message', label: c.replies, value: formatExact(insight.replies) },
      { icon: 'bookmark', label: c.bookmarks, value: formatExact(insight.bookmarks) },
    ];
    const cellW = CONTENT_W / metricCells.length;
    for (let i = 0; i < metricCells.length; i += 1) {
      const cell = metricCells[i]!;
      const cx = CONTENT_X + i * cellW + cellW / 2;
      if (i > 0) {
        ctx.fillStyle = palette.divider;
        ctx.fillRect(CONTENT_X + i * cellW, y + 18, 1, metricsStripH - 36);
      }
      drawPiIcon(ctx, cell.icon, cx - 7.5, y + 14, 15, palette.inkMuted);

      ctx.textAlign = 'center';
      ctx.fillStyle = palette.ink;
      ctx.font = fitFontForWidth(ctx, cell.value, 700, [18, 16, 14, 12.5], cellW - 10);
      ctx.fillText(cell.value, cx, y + 52);

      ctx.fillStyle = palette.inkMuted;
      ctx.font = `500 12px ${CARD_FONT}`;
      ctx.fillText(cell.label, cx, y + 71);
    }
    ctx.textAlign = 'left';
    y += metricsStripH;

    // ── Section 2: 算分（X 推流分环形图 + 热度分三段容量条） ─────────────────
    if (showAlgorithm) {
      y += SECTION_GAP;
      drawSectionEyebrow(ctx, palette, 'pieChart', c.tabAlgorithm, CONTENT_X, y, CONTENT_W);
      y += eyebrowH + 8;

      if (showXScore && breakdown) {
        drawSectionBox(ctx, palette, CONTENT_X, y, CONTENT_W, xScoreCardH, BLOCK_RADIUS);
        const padX = 18;
        const innerW = CONTENT_W - padX * 2;
        const usePer1k = breakdown.totalPer1kViews !== null;

        drawPiIcon(ctx, 'pieChart', CONTENT_X + padX, y + 18, 13.5, palette.inkMuted);
        ctx.font = `600 12.5px ${CARD_FONT}`;
        ctx.fillStyle = palette.inkSecondary;
        ctx.fillText(usePer1k ? c.xScoreTitle : c.xScoreRawTitle, CONTENT_X + padX + 20, y + 29);
        ctx.textAlign = 'right';
        ctx.font = `500 12px ${CARD_FONT}`;
        ctx.fillStyle = palette.inkFaint;
        ctx.fillText(c.xScoreTag, CONTENT_X + padX + innerW, y + 29);
        ctx.textAlign = 'left';

        const bodyTop = y + 50;
        const donutCx = CONTENT_X + padX + donutSize / 2;
        const donutCy = bodyTop + xScoreBodyH / 2;
        drawScoreDonut(
          ctx,
          donutCx,
          donutCy,
          donutSize,
          breakdown,
          usePer1k ? c.xScoreUnit : c.xScoreRawUnit,
          palette,
        );

        const listX = CONTENT_X + padX + donutSize + 24;
        const listRight = CONTENT_X + padX + innerW;
        const listH = activeBreakdownParts.length * 28;
        let ly = bodyTop + Math.round((xScoreBodyH - listH) / 2);

        for (const part of activeBreakdownParts) {
          const rowCy = ly + 14;
          ctx.beginPath();
          ctx.arc(listX + 4, rowCy, 4, 0, Math.PI * 2);
          ctx.fillStyle = segmentColor(part.kind, palette);
          ctx.fill();

          const kindFont = `600 13px ${CARD_FONT}`;
          const kindText = c.weightKinds[part.kind];
          ctx.font = kindFont;
          ctx.fillStyle = palette.ink;
          ctx.fillText(kindText, listX + 15, rowCy + 4.5);

          const kindW = measureTextWithFont(ctx, kindText, kindFont);
          const formulaText = `${formatExact(part.count)} × ${formatWeightFactor(part.weight)}`;
          ctx.font = `400 12.5px ${CARD_FONT}`;
          ctx.fillStyle = palette.inkMuted;
          ctx.fillText(formulaText, listX + 15 + kindW + 10, rowCy + 4.5);

          const ptsVal = usePer1k ? part.per1kViews! : part.weighted;
          const ptsText = `+${formatScorePts(ptsVal)}`;
          const shareText = `${Math.round(part.share * 100)}%`;

          ctx.textAlign = 'right';
          ctx.font = `600 13px ${CARD_FONT}`;
          ctx.fillStyle = palette.successInk;
          ctx.fillText(ptsText, listRight - 46, rowCy + 4.5);

          ctx.font = `500 12.5px ${CARD_FONT}`;
          ctx.fillStyle = palette.inkMuted;
          ctx.fillText(shareText, listRight, rowCy + 4.5);
          ctx.textAlign = 'left';

          ly += 28;
        }

        y += xScoreCardH;
        if (showViralBreakdown) y += CARD_GAP;
      }

      if (showViralBreakdown && viralDetail) {
        drawSectionBox(ctx, palette, CONTENT_X, y, CONTENT_W, viralCardH, BLOCK_RADIUS);
        const padX = 18;
        const innerW = CONTENT_W - padX * 2;
        const innerX = CONTENT_X + padX;

        drawPiIcon(ctx, 'gauge', innerX, y + 18, 13.5, palette.inkMuted);
        ctx.font = `600 12.5px ${CARD_FONT}`;
        ctx.fillStyle = palette.inkSecondary;
        ctx.fillText(c.viral, innerX + 20, y + 29);

        const denomText = ' / 100';
        const denomFont = `500 12px ${CARD_FONT}`;
        const denomW = measureTextWithFont(ctx, denomText, denomFont);
        ctx.textAlign = 'right';
        ctx.font = denomFont;
        ctx.fillStyle = palette.inkMuted;
        ctx.fillText(denomText, innerX + innerW, y + 30);

        ctx.font = `700 17px ${CARD_FONT}`;
        ctx.fillStyle =
          heroHeat === 'hot' || heroHeat === 'rocket' ? palette.dangerInk : palette.ink;
        ctx.fillText(String(viralDetail.total), innerX + innerW - denomW, y + 30);
        ctx.textAlign = 'left';

        const subItems = [
          {
            label: c.viralViews,
            score: viralDetail.viewsScore,
            max: viralDetail.viewsMax,
            color: palette.info,
          },
          {
            label: c.viralEngagement,
            score: viralDetail.engagementScore,
            max: viralDetail.engagementMax,
            color: palette.warm,
          },
          {
            label: c.viralBreakout,
            score: viralDetail.breakoutScore,
            max: viralDetail.breakoutMax,
            color: palette.success,
          },
        ] as const;

        // 三段容量条（45 / 35 / 20 比例）
        const capY = y + 50;
        const capGap = 6;
        const totalMax = subItems.reduce((s, it) => s + it.max, 0) || 100;
        const capUsableW = innerW - capGap * (subItems.length - 1);
        let capX = innerX;
        for (const sub of subItems) {
          const zoneW = (capUsableW * sub.max) / totalMax;
          roundRect(ctx, capX, capY, zoneW, 8, 4);
          ctx.fillStyle = palette.track;
          ctx.fill();

          const pct = clampPct((sub.score / sub.max) * 100);
          if (pct > 0) {
            const fillW = Math.max(8, (zoneW * pct) / 100);
            roundRect(ctx, capX, capY, Math.min(zoneW, fillW), 8, 4);
            ctx.fillStyle = sub.color;
            ctx.fill();
          }
          capX += zoneW + capGap;
        }

        // 三列分项小卡
        const pillarY = capY + 8 + 12;
        const pillarGap = 10;
        const pillarW = (innerW - pillarGap * 2) / 3;
        const pillarH = 62;
        for (let i = 0; i < subItems.length; i += 1) {
          const sub = subItems[i]!;
          const px = innerX + i * (pillarW + pillarGap);
          drawSubBox(ctx, palette, px, pillarY, pillarW, pillarH, SUB_RADIUS);

          ctx.beginPath();
          ctx.arc(px + 15, pillarY + 20, 3.8, 0, Math.PI * 2);
          ctx.fillStyle = sub.color;
          ctx.fill();

          ctx.font = `500 12px ${CARD_FONT}`;
          ctx.fillStyle = palette.inkMuted;
          ctx.fillText(sub.label, px + 24, pillarY + 24);

          const ptsStr = `+${formatScorePts(sub.score)}`;
          const ptsFont = `700 16px ${CARD_FONT}`;
          ctx.font = ptsFont;
          ctx.fillStyle = palette.ink;
          ctx.fillText(ptsStr, px + 12, pillarY + 48);

          const ptsW = measureTextWithFont(ctx, ptsStr, ptsFont);
          ctx.font = `500 12px ${CARD_FONT}`;
          ctx.fillStyle = palette.inkMuted;
          ctx.fillText(` / ${sub.max}`, px + 12 + ptsW, pillarY + 48);
        }

        y += viralCardH;
      }
    }

    // ── Section 3: 互动（总互动率 + 2×2 基准刻度尺 + 互动分布条） ─────────────
    if (showEngagement) {
      y += SECTION_GAP;
      drawSectionEyebrow(ctx, palette, 'activity', c.tabEngagement, CONTENT_X, y, CONTENT_W);
      y += eyebrowH + 8;

      let engAdded = false;
      if (hasRateStrip) {
        drawSectionBox(ctx, palette, CONTENT_X, y, CONTENT_W, rateStripH, 13);
        const midX = CONTENT_X + CONTENT_W / 2;
        if (ratios.totalEngagementRate !== null && insight.engagementRate !== null) {
          ctx.fillStyle = palette.divider;
          ctx.fillRect(midX, y + 11, 1, rateStripH - 22);
        }

        if (ratios.totalEngagementRate !== null) {
          const rx = CONTENT_X + 16;
          drawPiIcon(ctx, 'activity', rx, y + 15, 14, palette.inkMuted);
          const lblFont = `500 12.5px ${CARD_FONT}`;
          ctx.font = lblFont;
          ctx.fillStyle = palette.inkMuted;
          ctx.fillText(c.totalEngagement, rx + 20, y + 26.5);
          const lblW = measureTextWithFont(ctx, c.totalEngagement, lblFont);
          const valText = `${formatPercent(ratios.totalEngagementRate)} (${formatCount(ratios.totalEngagement, language)})`;
          ctx.font = `700 14px ${CARD_FONT}`;
          ctx.fillStyle = ratios.totalEngagementRate >= 0.02 ? palette.successInk : palette.ink;
          ctx.fillText(valText, rx + 20 + lblW + 8, y + 26.5);
        }

        if (insight.engagementRate !== null) {
          const rx = ratios.totalEngagementRate !== null ? midX + 16 : CONTENT_X + 16;
          drawPiIcon(ctx, 'zap', rx, y + 15, 14, palette.inkMuted);
          const lblFont = `500 12.5px ${CARD_FONT}`;
          ctx.font = lblFont;
          ctx.fillStyle = palette.inkMuted;
          ctx.fillText(c.weightedEngagement, rx + 20, y + 26.5);
          const lblW = measureTextWithFont(ctx, c.weightedEngagement, lblFont);
          ctx.font = `700 14px ${CARD_FONT}`;
          ctx.fillStyle = insight.engagementRate >= 0.025 ? palette.successInk : palette.ink;
          ctx.fillText(formatPercent(insight.engagementRate), rx + 20 + lblW + 8, y + 26.5);
        }

        y += rateStripH;
        engAdded = true;
      }

      if (hasAnyRatio) {
        if (engAdded) y += CARD_GAP;
        const colW = (CONTENT_W - CARD_GAP) / 2;
        const cardHItem = 68;
        for (let i = 0; i < benchItems.length; i += 1) {
          const item = benchItems[i]!;
          const col = i % 2;
          const row = Math.floor(i / 2);
          const bx = CONTENT_X + col * (colW + CARD_GAP);
          const by = y + row * (cardHItem + CARD_GAP);
          drawSectionBox(ctx, palette, bx, by, colW, cardHItem, 13);

          const padX = 14;
          drawPiIcon(ctx, item.icon, bx + padX, by + 15, 13, palette.inkMuted);
          const lblFont = `500 12.5px ${CARD_FONT}`;
          ctx.font = lblFont;
          ctx.fillStyle = palette.inkMuted;
          ctx.fillText(item.label, bx + padX + 18, by + 26);

          const lblW = measureTextWithFont(ctx, item.label, lblFont);
          ctx.font = `400 12px ${CARD_FONT}`;
          ctx.fillStyle = palette.inkFaint;
          ctx.fillText(item.benchText, bx + padX + 18 + lblW + 7, by + 26);

          ctx.textAlign = 'right';
          ctx.font = `700 14px ${CARD_FONT}`;
          ctx.fillStyle =
            item.valTone === 'good'
              ? palette.successInk
              : item.valTone === 'warn'
                ? palette.warningInk
                : palette.ink;
          ctx.fillText(item.valueText, bx + colW - padX, by + 26);
          ctx.textAlign = 'left';

          drawMeterBar(ctx, {
            x: bx + padX,
            y: by + 44,
            w: colW - padX * 2,
            h: 6.5,
            fillPct: item.fillPct,
            tone: item.tone,
            ticks: [item.tickPct],
            palette,
          });
        }
        y += benchGridH;
        engAdded = true;
      }

      if (mixItems.length > 0 && mixCardH > 0) {
        if (engAdded) y += CARD_GAP;
        drawSectionBox(ctx, palette, CONTENT_X, y, CONTENT_W, mixCardH, BLOCK_RADIUS);
        const padX = 18;
        const innerX = CONTENT_X + padX;
        const innerW = CONTENT_W - padX * 2;

        drawPiIcon(ctx, 'barChart', innerX, y + 16, 13, palette.inkMuted);
        ctx.font = `600 12.5px ${CARD_FONT}`;
        ctx.fillStyle = palette.inkSecondary;
        ctx.fillText(c.actionMixTitle, innerX + 19, y + 27);

        ctx.textAlign = 'right';
        ctx.font = `600 12.5px ${CARD_FONT}`;
        ctx.fillStyle = palette.inkMuted;
        ctx.fillText(formatExact(rawTotal), innerX + innerW, y + 27);
        ctx.textAlign = 'left';

        drawStackedBar(
          ctx,
          innerX,
          y + 44,
          innerW,
          8,
          mixItems.map((it) => ({ share: it.share, color: segmentColor(it.key, palette) })),
          palette,
        );

        let ly = y + 64;
        for (const row of mixLegendRows) {
          let lx = innerX;
          for (const item of row) {
            ctx.beginPath();
            ctx.arc(lx + 4, ly + 8, 3.6, 0, Math.PI * 2);
            ctx.fillStyle = segmentColor(item.key, palette);
            ctx.fill();
            ctx.font = mixLegendFont;
            ctx.fillStyle = palette.inkSecondary;
            ctx.fillText(item.text, lx + 12, ly + 12);
            lx += item.width + 14;
          }
          ly += 24;
        }
        y += mixCardH;
      }
    }

    // ── Section 4: 评论（健康度堆叠图 + 高粉回复，仅详情页存在） ─────────────
    if (showReplies && audit) {
      y += SECTION_GAP;
      drawSectionEyebrow(ctx, palette, 'shield', c.tabReplies, CONTENT_X, y, CONTENT_W, {
        text: String(audit.loadedReplies),
        warn: audit.spamCount + audit.aiCount > 0,
      });
      y += eyebrowH + 8;

      drawSectionBox(ctx, palette, CONTENT_X, y, CONTENT_W, replyHealthCardH, BLOCK_RADIUS);
      const padX = 18;
      const innerX = CONTENT_X + padX;
      const innerW = CONTENT_W - padX * 2;

      drawPiIcon(ctx, 'shield', innerX, y + 18, 13.5, palette.inkMuted);
      ctx.font = `600 12.5px ${CARD_FONT}`;
      ctx.fillStyle = palette.inkSecondary;
      ctx.fillText(c.repliesTitle, innerX + 20, y + 29);

      ctx.textAlign = 'right';
      ctx.font = `500 12px ${CARD_FONT}`;
      ctx.fillStyle = palette.inkMuted;
      ctx.fillText(
        c.repliesSummary(audit.loadedReplies, audit.spamCount, audit.aiCount),
        innerX + innerW,
        y + 29,
      );
      ctx.textAlign = 'left';

      const normalCount = Math.max(0, audit.loadedReplies - audit.spamCount - audit.aiCount);
      const segSum = Math.max(1, normalCount + audit.spamCount + audit.aiCount);
      const healthSegs = [
        { key: 'normal' as const, label: c.repliesNormal, count: normalCount },
        { key: 'spam' as const, label: c.repliesSpam, count: audit.spamCount },
        { key: 'ai' as const, label: c.repliesAi, count: audit.aiCount },
      ];

      drawStackedBar(
        ctx,
        innerX,
        y + 48,
        innerW,
        10,
        healthSegs.map((seg) => ({
          share: seg.count / segSum,
          color: segmentColor(seg.key, palette),
        })),
        palette,
      );

      const statY = y + 70;
      const statGap = 10;
      const statW = (innerW - statGap * 2) / 3;
      const statH = 44;
      for (let i = 0; i < healthSegs.length; i += 1) {
        const seg = healthSegs[i]!;
        const sx = innerX + i * (statW + statGap);
        drawSubBox(ctx, palette, sx, statY, statW, statH, SUB_RADIUS);

        ctx.beginPath();
        ctx.arc(sx + 15, statY + statH / 2, 4, 0, Math.PI * 2);
        ctx.fillStyle = segmentColor(seg.key, palette);
        ctx.fill();

        ctx.font = `500 12.5px ${CARD_FONT}`;
        ctx.fillStyle = palette.inkMuted;
        ctx.fillText(seg.label, sx + 25, statY + 26.5);

        const pctStr = `${Math.round((seg.count / segSum) * 100)}%`;
        const pctFont = `500 12px ${CARD_FONT}`;
        const pctW = measureTextWithFont(ctx, pctStr, pctFont);

        ctx.textAlign = 'right';
        ctx.font = pctFont;
        ctx.fillStyle = palette.inkFaint;
        ctx.fillText(pctStr, sx + statW - 12, statY + 26.5);

        ctx.font = `700 14.5px ${CARD_FONT}`;
        ctx.fillStyle = palette.ink;
        ctx.fillText(String(seg.count), sx + statW - 12 - pctW - 5, statY + 26.5);
        ctx.textAlign = 'left';
      }
      y += replyHealthCardH;

      if (vipChips.length > 0 && vipCardH > 0) {
        y += CARD_GAP;
        drawSectionBox(ctx, palette, CONTENT_X, y, CONTENT_W, vipCardH, BLOCK_RADIUS);
        drawPiIcon(ctx, 'users', innerX, y + 16, 13.5, palette.inkMuted);
        ctx.font = `600 12.5px ${CARD_FONT}`;
        ctx.fillStyle = palette.inkSecondary;
        ctx.fillText(c.vipTitle, innerX + 20, y + 27);

        ctx.textAlign = 'right';
        ctx.font = `500 12px ${CARD_FONT}`;
        ctx.fillStyle = palette.inkMuted;
        ctx.fillText(c.vipCount(vipChips.length), innerX + innerW, y + 27);
        ctx.textAlign = 'left';

        let vy = y + 44;
        for (const row of vipRows) {
          let vx = innerX;
          for (const chip of row) {
            drawSubBox(ctx, palette, vx, vy, chip.width, 30, 9);
            ctx.font = vipHandleFont;
            ctx.fillStyle = palette.ink;
            ctx.fillText(chip.handle, vx + 11, vy + 19.5);
            const hw = measureTextWithFont(ctx, chip.handle, vipHandleFont);
            ctx.font = vipCountFont;
            ctx.fillStyle = palette.inkMuted;
            ctx.fillText(chip.followersText, vx + 11 + hw, vy + 19.5);
            vx += chip.width + 8;
          }
          vy += 38;
        }
        y += vipCardH;
      }
    }

    // ── Block 5: 页脚（原帖链接 + 品牌水印） ────────────────────────────────
    y += 18;
    ctx.fillStyle = palette.divider;
    ctx.fillRect(CONTENT_X, y, CONTENT_W, 1);
    y += 15;

    const brandFont = `600 12px ${CARD_FONT}`;
    const brandW = measureTextWithFont(ctx, c.footerBrand, brandFont);
    ctx.textAlign = 'right';
    ctx.font = brandFont;
    ctx.fillStyle = palette.inkMuted;
    ctx.fillText(c.footerBrand, CONTENT_X + CONTENT_W, y + 13);
    ctx.textAlign = 'left';

    const statusPath = safeStatusPath(insight.handle, insight.postId);
    if (statusPath) {
      const linkFont = `500 12px ${CARD_FONT}`;
      const linkText = truncateSingleLine(
        ctx,
        `x.com${statusPath}`,
        linkFont,
        CONTENT_W - brandW - 16,
      );
      ctx.font = linkFont;
      ctx.fillStyle = palette.inkFaint;
      ctx.fillText(linkText, CONTENT_X, y + 13);
    }

    ctx.restore();

    return {
      canvas,
      logicalWidth: OG_LOGICAL_WIDTH,
      logicalHeight,
      sections: {
        overview: true,
        algorithm: showAlgorithm,
        engagement: showEngagement,
        replies: showReplies,
      },
    };
  } finally {
    ownedAvatar?.close?.();
  }
}

export async function renderPostInsightCardBlob(input: PostInsightCardInput): Promise<Blob> {
  const { canvas } = await drawPostInsightCard(input);
  return canvasToBlob(canvas);
}
