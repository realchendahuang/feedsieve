/**
 * 推文精美卡片图 Canvas 2D 引擎（纯本地离线生成，零服务器流量）。
 *
 * - 逻辑宽 720px，2× Retina 导出（物理宽 1440px），最大逻辑高 3200px。
 * - 6 套精选衬底（纯白 / 暗夜 / 晨曦 / 冰蓝 / 暮紫 / 暖砂）+ 微噪点防色带 + 双层柔光阴影。
 * - 支持富文本多段折行（粗斜体、@/# / 链接高亮、内联 72×72 Twemoji）、1–4 图网格与视频角标、
 *   外链预览卡、引用帖、三色认证标、一键隐藏互动数字与定比（3:4 / 4:5 / 1:1）防蚂蚁字裁剪。
 */
import {
  normalizeCardMediaUrl,
  textToInlineRuns,
  type RichInlineRun,
  type RichLinkCard,
  type RichQuotedTweet,
  type RichTweetMedia,
  type RichTweetMetrics,
  type RichTweetSnapshot,
  type VerifiedKind,
} from '@feedsieve/x-adapter';
import { BRAND_COBALT } from '../content/tone-tokens';
import { cleanText, formatCount } from '../insight/format';
import { ICONS, type IconName } from '../insight/icons';
import { formatLocalTime } from '../insight/markdown';
import type { TweetInsight } from '../insight/tweet-stats';
import type { UiLanguage } from '../platform/i18n';
import {
  CARD_FONT,
  drawAvatar,
  drawCoverImage,
  loadAvatar,
  loadCorsImage,
  measureTextWithFont,
  roundRect,
  wrapRichParagraphs,
  wrapText,
  type RichWrappedLine,
} from './canvas-kit';
import type { CardAspectRatio, CardBackdropId, ShareCardPrefs } from './tweet-card-prefs';

export const CARD_LOGICAL_WIDTH = 720;
export const CARD_EXPORT_SCALE = 2;
export const CARD_MAX_LOGICAL_HEIGHT = 3200;

const MAX_HYDRATED_TWEMOJI = 24;
const CARD_RADIUS = 22;
const SUB_CARD_RADIUS = 14;
const PAD_X = 32;
const PAD_TOP = 30;
const PAD_BOTTOM = 26;
const HEADER_H = 52;
const BODY_FONT_SIZE = 20;
const BODY_LINE_H = 31;
const BODY_EMPTY_H = 15;
const QUOTE_FONT_SIZE = 15;
const QUOTE_LINE_H = 22.5;
const QUOTE_EMPTY_H = 11;
const DEFAULT_BODY_MAX_LINES = 80;
const RATIO_SOFT_SCALE_LIMIT = 1.28;
const RATIO_TRUNCATE_SCALE = 0.88;

export interface CardBackdropSpec {
  id: CardBackdropId;
  label: { zh: string; en: string };
  swatch: string;
  frame: number;
  dark: boolean;
  outerColor: string;
  stops?: ReadonlyArray<readonly [number, string]>;
  glow?: { x: number; y: number; r: number; color: string };
  cardBg: string;
  cardBorder: string;
  subCardBg: string;
  subCardBorder: string;
  textPrimary: string;
  textSecondary: string;
  accent: string;
  divider: string;
  shadowDeep: string;
  shadowContact: string;
}

export const CARD_BACKDROPS: Record<CardBackdropId, CardBackdropSpec> = {
  'pure-light': {
    id: 'pure-light',
    label: { zh: '纯白', en: 'Light' },
    swatch: 'linear-gradient(135deg, #ffffff 0%, #eeeeea 100%)',
    frame: 32,
    dark: false,
    outerColor: '#f7f7f5',
    cardBg: '#ffffff',
    cardBorder: 'rgba(26, 26, 23, 0.08)',
    subCardBg: '#f2f2ef',
    subCardBorder: 'rgba(26, 26, 23, 0.09)',
    textPrimary: '#1a1a17',
    textSecondary: '#504f4a',
    accent: BRAND_COBALT.lightAccent,
    divider: 'rgba(26, 26, 23, 0.075)',
    shadowDeep: 'rgba(26, 26, 23, 0.10)',
    shadowContact: 'rgba(26, 26, 23, 0.045)',
  },
  'pure-dark': {
    id: 'pure-dark',
    label: { zh: '暗夜', en: 'Dark' },
    swatch: 'linear-gradient(135deg, #222220 0%, #111110 100%)',
    frame: 36,
    dark: true,
    outerColor: '#111110',
    cardBg: '#191918',
    cardBorder: 'rgba(240, 240, 236, 0.10)',
    subCardBg: '#222220',
    subCardBorder: 'rgba(240, 240, 236, 0.10)',
    textPrimary: '#f0f0ec',
    textSecondary: '#b3b1a9',
    accent: BRAND_COBALT.darkAccent,
    divider: 'rgba(240, 240, 236, 0.09)',
    shadowDeep: 'rgba(0, 0, 0, 0.44)',
    shadowContact: 'rgba(0, 0, 0, 0.24)',
  },
  'grad-peach': {
    id: 'grad-peach',
    label: { zh: '晨曦', en: 'Peach' },
    swatch: 'linear-gradient(135deg, #ffecd2 0%, #fcb69f 55%, #f7a8b8 100%)',
    frame: 48,
    dark: false,
    outerColor: '#fcb69f',
    stops: [
      [0, '#ffecd2'],
      [0.55, '#fcb69f'],
      [1, '#f7a8b8'],
    ],
    glow: { x: 0.18, y: 0.15, r: 0.62, color: 'rgba(255, 255, 255, 0.34)' },
    cardBg: '#ffffff',
    cardBorder: 'rgba(255, 255, 255, 0.65)',
    subCardBg: '#fafbfc',
    subCardBorder: 'rgba(15, 20, 25, 0.10)',
    textPrimary: '#0f1419',
    textSecondary: '#536471',
    accent: BRAND_COBALT.lightAccent,
    divider: 'rgba(15, 20, 25, 0.08)',
    shadowDeep: 'rgba(15, 23, 42, 0.16)',
    shadowContact: 'rgba(15, 23, 42, 0.07)',
  },
  'grad-sky': {
    id: 'grad-sky',
    label: { zh: '冰蓝', en: 'Sky' },
    swatch: 'linear-gradient(135deg, #e0f2fe 0%, #bae6fd 52%, #c7d2fe 100%)',
    frame: 48,
    dark: false,
    outerColor: '#bae6fd',
    stops: [
      [0, '#e0f2fe'],
      [0.52, '#bae6fd'],
      [1, '#c7d2fe'],
    ],
    glow: { x: 0.82, y: 0.18, r: 0.65, color: 'rgba(255, 255, 255, 0.38)' },
    cardBg: '#ffffff',
    cardBorder: 'rgba(255, 255, 255, 0.75)',
    subCardBg: '#f8fafc',
    subCardBorder: 'rgba(15, 20, 25, 0.10)',
    textPrimary: '#0f1419',
    textSecondary: '#536471',
    accent: BRAND_COBALT.lightAccentSolid,
    divider: 'rgba(15, 20, 25, 0.08)',
    shadowDeep: 'rgba(15, 23, 42, 0.15)',
    shadowContact: 'rgba(15, 23, 42, 0.07)',
  },
  'grad-dusk': {
    id: 'grad-dusk',
    label: { zh: '暮紫', en: 'Dusk' },
    swatch: 'linear-gradient(135deg, #1e1b4b 0%, #312e81 60%, #172554 100%)',
    frame: 48,
    dark: true,
    outerColor: '#1e1b4b',
    stops: [
      [0, '#1e1b4b'],
      [0.6, '#312e81'],
      [1, '#172554'],
    ],
    glow: { x: 0.15, y: 0.85, r: 0.7, color: 'rgba(15, 23, 42, 0.55)' },
    cardBg: '#15202b',
    cardBorder: 'rgba(255, 255, 255, 0.12)',
    subCardBg: '#1c2a38',
    subCardBorder: 'rgba(255, 255, 255, 0.11)',
    textPrimary: '#f7f9f9',
    textSecondary: '#8b98a5',
    accent: BRAND_COBALT.darkAccentInk,
    divider: 'rgba(255, 255, 255, 0.10)',
    shadowDeep: 'rgba(2, 6, 23, 0.46)',
    shadowContact: 'rgba(2, 6, 23, 0.24)',
  },
  'grad-sand': {
    id: 'grad-sand',
    label: { zh: '暖砂', en: 'Sand' },
    swatch: 'linear-gradient(135deg, #f7f7f5 0%, #e6e6e1 100%)',
    frame: 44,
    dark: false,
    outerColor: '#eeeeea',
    stops: [
      [0, '#f7f7f5'],
      [1, '#e6e6e1'],
    ],
    glow: { x: 0.22, y: 0.12, r: 0.6, color: 'rgba(255, 255, 255, 0.45)' },
    cardBg: '#ffffff',
    cardBorder: 'rgba(26, 26, 23, 0.09)',
    subCardBg: '#f2f2ef',
    subCardBorder: 'rgba(26, 26, 23, 0.10)',
    textPrimary: '#1a1a17',
    textSecondary: '#504f4a',
    accent: BRAND_COBALT.lightAccent,
    divider: 'rgba(26, 26, 23, 0.08)',
    shadowDeep: 'rgba(26, 26, 23, 0.12)',
    shadowContact: 'rgba(26, 26, 23, 0.055)',
  },
};

export interface TweetCardInput {
  postId?: string;
  handle: string;
  displayName?: string;
  avatarUrl?: string;
  verifiedKind?: VerifiedKind | null;
  createdAt?: number;
  runs: readonly RichInlineRun[];
  media: readonly RichTweetMedia[];
  linkCard?: RichLinkCard | null;
  quote?: RichQuotedTweet | null;
  metrics?: RichTweetMetrics;
  lang: UiLanguage;
}

export interface HydratedMediaItem {
  bitmap: ImageBitmap;
  isVideo?: boolean;
}

export interface HydratedCardAssets {
  avatar: ImageBitmap | null;
  quoteAvatar: ImageBitmap | null;
  media: HydratedMediaItem[];
  quoteMedia: HydratedMediaItem[];
  linkImage: ImageBitmap | null;
  emojis: Map<string, ImageBitmap>;
  release: () => void;
}

export function createEmptyCardAssets(): HydratedCardAssets {
  return {
    avatar: null,
    quoteAvatar: null,
    media: [],
    quoteMedia: [],
    linkImage: null,
    emojis: new Map(),
    release: () => undefined,
  };
}

export type TweetCardInsightInput = Pick<
  TweetInsight,
  | 'postId'
  | 'handle'
  | 'displayName'
  | 'avatarUrl'
  | 'verified'
  | 'snippet'
  | 'mediaUrl'
  | 'createdAt'
  | 'views'
  | 'likes'
  | 'retweets'
  | 'replies'
  | 'bookmarks'
>;

/** 将 DOM 快照与内存中的 GraphQL 推文缓存合并：长帖折叠时补全正文，互动数优先用精确数字。 */
export function mergeInsightWithRichTweet(
  snapshot: RichTweetSnapshot,
  insight: TweetCardInsightInput | null | undefined,
  lang: UiLanguage,
): TweetCardInput {
  const cleanedSnippet = cleanText(insight?.snippet);
  const useInsightText =
    snapshot.isTruncated && cleanedSnippet.length > snapshot.plainText.trim().length;
  const runs = useInsightText
    ? textToInlineRuns(cleanedSnippet)
    : snapshot.runs.length > 0
      ? snapshot.runs
      : cleanedSnippet
        ? textToInlineRuns(cleanedSnippet)
        : [];

  const fallbackMediaUrl = normalizeCardMediaUrl(insight?.mediaUrl);
  const media: RichTweetMedia[] =
    snapshot.media.length > 0
      ? [...snapshot.media]
      : fallbackMediaUrl
        ? [{ url: fallbackMediaUrl }]
        : [];

  const metrics: RichTweetMetrics = {
    ...(insight?.replies !== undefined
      ? { replies: insight.replies }
      : snapshot.metrics?.replies !== undefined
        ? { replies: snapshot.metrics.replies }
        : {}),
    ...(insight?.retweets !== undefined
      ? { retweets: insight.retweets }
      : snapshot.metrics?.retweets !== undefined
        ? { retweets: snapshot.metrics.retweets }
        : {}),
    ...(insight?.likes !== undefined
      ? { likes: insight.likes }
      : snapshot.metrics?.likes !== undefined
        ? { likes: snapshot.metrics.likes }
        : {}),
    ...(insight?.views !== undefined
      ? { views: insight.views }
      : snapshot.metrics?.views !== undefined
        ? { views: snapshot.metrics.views }
        : {}),
    ...(insight?.bookmarks !== undefined
      ? { bookmarks: insight.bookmarks }
      : snapshot.metrics?.bookmarks !== undefined
        ? { bookmarks: snapshot.metrics.bookmarks }
        : {}),
  };

  const displayName = snapshot.displayName || insight?.displayName;
  const avatarUrl = snapshot.avatarUrl || insight?.avatarUrl;
  const verifiedKind = snapshot.verifiedKind ?? (insight?.verified ? 'blue' : null);
  const createdAt = snapshot.createdAt ?? insight?.createdAt;

  return {
    ...(snapshot.postId ? { postId: snapshot.postId } : {}),
    handle: snapshot.handle || insight?.handle || 'unknown',
    ...(displayName ? { displayName } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(verifiedKind ? { verifiedKind } : {}),
    ...(createdAt !== undefined ? { createdAt } : {}),
    runs,
    media,
    ...(snapshot.linkCard ? { linkCard: snapshot.linkCard } : {}),
    ...(snapshot.quote ? { quote: snapshot.quote } : {}),
    ...(Object.keys(metrics).length > 0 ? { metrics } : {}),
    lang,
  };
}

/** 并发拉取头像、配图、引用图、外链封面与去重后的内联 Twemoji（单卡上限 24 个）。 */
export async function hydrateTweetCardAssets(input: TweetCardInput): Promise<HydratedCardAssets> {
  const emojiUrls: string[] = [];
  const seenEmoji = new Set<string>();
  for (const run of input.runs) {
    if (run.kind !== 'emoji' || !run.url || seenEmoji.has(run.url)) continue;
    seenEmoji.add(run.url);
    emojiUrls.push(run.url);
    if (emojiUrls.length >= MAX_HYDRATED_TWEMOJI) break;
  }

  const [avatar, quoteAvatar, rawMedia, rawQuoteMedia, linkImage, rawEmojis] = await Promise.all([
    loadAvatar(input.avatarUrl),
    loadAvatar(input.quote?.avatarUrl),
    Promise.all(
      input.media.slice(0, 4).map(async (item) => ({
        bitmap: await loadCorsImage(item.url),
        ...(item.isVideo ? { isVideo: true } : {}),
      })),
    ),
    Promise.all(
      (input.quote?.media ?? []).slice(0, 4).map(async (item) => ({
        bitmap: await loadCorsImage(item.url),
        ...(item.isVideo ? { isVideo: true } : {}),
      })),
    ),
    input.media.length === 0 ? loadCorsImage(input.linkCard?.imageUrl) : Promise.resolve(null),
    Promise.all(emojiUrls.map(async (url) => [url, await loadCorsImage(url)] as const)),
  ]);

  const media: HydratedMediaItem[] = [];
  for (const entry of rawMedia) {
    if (entry.bitmap) {
      media.push({ bitmap: entry.bitmap, ...(entry.isVideo ? { isVideo: true } : {}) });
    }
  }
  const quoteMedia: HydratedMediaItem[] = [];
  for (const entry of rawQuoteMedia) {
    if (entry.bitmap) {
      quoteMedia.push({ bitmap: entry.bitmap, ...(entry.isVideo ? { isVideo: true } : {}) });
    }
  }
  const emojis = new Map<string, ImageBitmap>();
  for (const [url, bitmap] of rawEmojis) {
    if (bitmap) emojis.set(url, bitmap);
  }

  let released = false;
  const assets: HydratedCardAssets = {
    avatar,
    quoteAvatar,
    media,
    quoteMedia,
    linkImage,
    emojis,
    release() {
      if (released) return;
      released = true;
      assets.avatar?.close?.();
      assets.quoteAvatar?.close?.();
      assets.linkImage?.close?.();
      for (const item of assets.media) item.bitmap.close?.();
      for (const item of assets.quoteMedia) item.bitmap.close?.();
      for (const bitmap of assets.emojis.values()) bitmap.close?.();
      assets.avatar = null;
      assets.quoteAvatar = null;
      assets.linkImage = null;
      assets.media = [];
      assets.quoteMedia = [];
      assets.emojis.clear();
    },
  };
  return assets;
}

interface MetricPill {
  icon: IconName;
  text: string;
}

function resolveVisibleMetrics(
  metrics: RichTweetMetrics | undefined,
  hideMetrics: boolean,
  lang: UiLanguage,
): MetricPill[] {
  if (hideMetrics || !metrics) return [];
  const raw: Array<{ icon: IconName; value: number | undefined }> = [
    { icon: 'reply', value: metrics.replies },
    { icon: 'repost', value: metrics.retweets },
    { icon: 'like', value: metrics.likes },
    { icon: 'views', value: metrics.views },
  ];
  const defined = raw.filter(
    (entry): entry is { icon: IconName; value: number } =>
      entry.value !== undefined && Number.isFinite(entry.value) && entry.value >= 0,
  );
  if (defined.length === 0) return [];
  const hasPositive = defined.some((entry) => entry.value > 0);
  const filtered = hasPositive ? defined.filter((entry) => entry.value > 0) : defined;
  return filtered
    .map((entry) => ({ icon: entry.icon, text: formatCount(entry.value, lang) }))
    .filter((entry) => Boolean(entry.text));
}

function richLinesHeight(lines: readonly RichWrappedLine[], lineH: number, emptyH: number): number {
  let height = 0;
  for (const line of lines) height += line.isEmpty ? emptyH : lineH;
  return height;
}

function mediaBlockHeight(items: readonly HydratedMediaItem[], contentW: number): number {
  if (items.length === 0) return 0;
  if (items.length === 1) {
    const { width, height } = items[0]!.bitmap;
    const ratio = width > 0 && height > 0 ? height / width : 0.62;
    return Math.round(Math.min(440, Math.max(contentW * 0.46, contentW * Math.min(1.12, ratio))));
  }
  if (items.length === 2) return 248;
  if (items.length === 3) return 292;
  return 324;
}

interface LinkCardLayout {
  card: RichLinkCard;
  imageH: number;
  titleLines: string[];
  descLines: string[];
  totalH: number;
}

interface QuoteCardLayout {
  quote: RichQuotedTweet;
  bodyLines: RichWrappedLine[];
  mediaH: number;
  totalH: number;
}

interface CardLayout {
  cardW: number;
  cardH: number;
  contentW: number;
  bodyLines: RichWrappedLine[];
  bodyH: number;
  bodyTruncated: boolean;
  mediaH: number;
  linkLayout: LinkCardLayout | null;
  quoteLayout: QuoteCardLayout | null;
  metrics: MetricPill[];
  timeText: string;
  showWatermark: boolean;
  hasFooter: boolean;
  footerH: number;
}

function measureCardLayout(
  ctx: CanvasRenderingContext2D,
  input: TweetCardInput,
  prefs: ShareCardPrefs,
  assets: HydratedCardAssets,
  theme: CardBackdropSpec,
  bodyMaxLines: number,
  quoteMaxLines = 6,
): CardLayout {
  const cardW = CARD_LOGICAL_WIDTH - theme.frame * 2;
  const contentW = cardW - PAD_X * 2;

  const wrappedBody = wrapRichParagraphs(ctx, input.runs, {
    maxWidth: contentW,
    maxLines: Math.max(1, bodyMaxLines),
    fontSize: BODY_FONT_SIZE,
  });
  const bodyH = richLinesHeight(wrappedBody.lines, BODY_LINE_H, BODY_EMPTY_H);

  const visibleMedia = prefs.hideMedia ? [] : assets.media;
  const mediaH = mediaBlockHeight(visibleMedia, contentW);

  let linkLayout: LinkCardLayout | null = null;
  if (!prefs.hideMedia && visibleMedia.length === 0 && input.linkCard) {
    const innerW = contentW - 32;
    const imageH = assets.linkImage ? 176 : 0;
    const prevFont = ctx.font;
    ctx.font = `600 15px ${CARD_FONT}`;
    const titleLines = input.linkCard.title ? wrapText(ctx, input.linkCard.title, innerW, 2) : [];
    ctx.font = `400 13.5px ${CARD_FONT}`;
    const descLines = input.linkCard.description
      ? wrapText(ctx, input.linkCard.description, innerW, 2)
      : [];
    ctx.font = prevFont;
    let textH = 14 + 18; // top pad + domain line
    if (titleLines.length > 0) textH += 4 + titleLines.length * 21;
    if (descLines.length > 0) textH += 4 + descLines.length * 19;
    textH += 14;
    linkLayout = {
      card: input.linkCard,
      imageH,
      titleLines,
      descLines,
      totalH: imageH + textH,
    };
  }

  let quoteLayout: QuoteCardLayout | null = null;
  if (!prefs.hideQuote && input.quote) {
    const qInnerW = contentW - 36;
    const qRuns = textToInlineRuns(input.quote.text);
    const wrappedQuote = wrapRichParagraphs(ctx, qRuns, {
      maxWidth: qInnerW,
      maxLines: Math.max(2, quoteMaxLines),
      fontSize: QUOTE_FONT_SIZE,
    });
    const qBodyH = richLinesHeight(wrappedQuote.lines, QUOTE_LINE_H, QUOTE_EMPTY_H);
    const qMedia = prefs.hideMedia ? [] : assets.quoteMedia;
    const qMediaH = qMedia.length === 0 ? 0 : qMedia.length === 1 ? 156 : 112;
    let totalH = 16 + 24; // top pad + mini header
    if (qBodyH > 0) totalH += 10 + qBodyH;
    if (qMediaH > 0) totalH += 12 + qMediaH;
    totalH += 16;
    quoteLayout = {
      quote: input.quote,
      bodyLines: wrappedQuote.lines,
      mediaH: qMediaH,
      totalH,
    };
  }

  const metrics = resolveVisibleMetrics(input.metrics, prefs.hideMetrics, input.lang);
  const timeText = input.createdAt !== undefined ? formatLocalTime(input.createdAt) : '';
  const showWatermark = prefs.showWatermark;
  const hasBottomMeta = Boolean(timeText || showWatermark);
  const hasFooter = metrics.length > 0 || hasBottomMeta;

  let footerH = 0;
  if (hasFooter) {
    footerH += 18; // divider gap
    if (metrics.length > 0) footerH += 24;
    if (metrics.length > 0 && hasBottomMeta) footerH += 12;
    if (hasBottomMeta) footerH += 18;
  }

  let cardH = PAD_TOP + HEADER_H;
  if (bodyH > 0) cardH += 18 + bodyH;
  if (mediaH > 0) cardH += 18 + mediaH;
  if (linkLayout) cardH += 18 + linkLayout.totalH;
  if (quoteLayout) cardH += 18 + quoteLayout.totalH;
  if (hasFooter) cardH += 20 + footerH;
  cardH += PAD_BOTTOM;

  return {
    cardW,
    cardH,
    contentW,
    bodyLines: wrappedBody.lines,
    bodyH,
    bodyTruncated: wrappedBody.truncated,
    mediaH,
    linkLayout,
    quoteLayout,
    metrics,
    timeText,
    showWatermark,
    hasFooter,
    footerH,
  };
}

function fixedTargetHeight(ratio: CardAspectRatio): number | null {
  if (ratio === '3:4') return 960;
  if (ratio === '4:5') return 900;
  if (ratio === '1:1') return 720;
  return null;
}

/** 定比防蚂蚁字算法：先温和缩放，超限则裁剪正文行数再适度缩放，确保文字始终清晰可读。 */
function resolveCanvasPlan(
  ctx: CanvasRenderingContext2D,
  input: TweetCardInput,
  prefs: ShareCardPrefs,
  assets: HydratedCardAssets,
  theme: CardBackdropSpec,
): { layout: CardLayout; logicalH: number; scale: number; truncated: boolean } {
  let layout = measureCardLayout(ctx, input, prefs, assets, theme, DEFAULT_BODY_MAX_LINES);
  const targetH = fixedTargetHeight(prefs.ratio);

  if (targetH === null) {
    const maxCardH = CARD_MAX_LOGICAL_HEIGHT - theme.frame * 2;
    if (layout.cardH > maxCardH && layout.bodyLines.length > 4) {
      const nonBodyH = layout.cardH - layout.bodyH;
      const allowedLines = Math.max(4, Math.floor((maxCardH - nonBodyH) / BODY_LINE_H));
      layout = measureCardLayout(ctx, input, prefs, assets, theme, allowedLines);
    }
    const logicalH = Math.min(
      CARD_MAX_LOGICAL_HEIGHT,
      Math.max(260, Math.ceil(layout.cardH + theme.frame * 2)),
    );
    const availH = logicalH - theme.frame * 2;
    const scale = layout.cardH > availH ? availH / layout.cardH : 1;
    return { layout, logicalH, scale, truncated: layout.bodyTruncated };
  }

  const availH = targetH - theme.frame * 2;
  if (layout.cardH <= availH) {
    return { layout, logicalH: targetH, scale: 1, truncated: layout.bodyTruncated };
  }
  if (layout.cardH <= availH * RATIO_SOFT_SCALE_LIMIT) {
    return {
      layout,
      logicalH: targetH,
      scale: availH / layout.cardH,
      truncated: layout.bodyTruncated,
    };
  }

  // 超过 1.28× 溢出阈值：优先限制正文行数（保留至少 3 行），不把文字硬压成蚂蚁字
  const budgetH = availH / RATIO_TRUNCATE_SCALE;
  const nonBodyH = layout.cardH - layout.bodyH;
  const targetLines = Math.max(3, Math.floor((budgetH - nonBodyH) / BODY_LINE_H));
  if (targetLines < layout.bodyLines.length) {
    layout = measureCardLayout(ctx, input, prefs, assets, theme, targetLines, 4);
  }
  const scale = layout.cardH > availH ? availH / layout.cardH : 1;
  return { layout, logicalH: targetH, scale, truncated: layout.bodyTruncated };
}

let cachedNoiseCanvas: HTMLCanvasElement | null | undefined;

function getNoisePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (typeof ctx.createPattern !== 'function') return null;
  if (cachedNoiseCanvas === undefined) {
    try {
      const tile = document.createElement('canvas');
      tile.width = 128;
      tile.height = 128;
      const nctx = tile.getContext('2d');
      if (!nctx || typeof nctx.createImageData !== 'function') {
        cachedNoiseCanvas = null;
      } else {
        const img = nctx.createImageData(128, 128);
        let seed = 0x51a7c3d1;
        for (let i = 0; i < img.data.length; i += 4) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          const v = seed >>> 24;
          img.data[i] = v;
          img.data[i + 1] = v;
          img.data[i + 2] = v;
          img.data[i + 3] = 255;
        }
        nctx.putImageData(img, 0, 0);
        cachedNoiseCanvas = tile;
      }
    } catch {
      cachedNoiseCanvas = null;
    }
  }
  if (!cachedNoiseCanvas) return null;
  try {
    return ctx.createPattern(cachedNoiseCanvas, 'repeat');
  } catch {
    return null;
  }
}

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  theme: CardBackdropSpec,
  width: number,
  height: number,
): void {
  if (theme.stops && theme.stops.length >= 2) {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    for (const [offset, color] of theme.stops) grad.addColorStop(offset, color);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = theme.outerColor;
  }
  ctx.fillRect(0, 0, width, height);

  if (theme.glow) {
    const gx = width * theme.glow.x;
    const gy = height * theme.glow.y;
    const gr = Math.max(width, height) * theme.glow.r;
    const glow = ctx.createRadialGradient(gx, gy, 10, gx, gy, gr);
    glow.addColorStop(0, theme.glow.color);
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  }

  // 渐变与暗色衬底叠一层 2.8% 微噪点，消除 8-bit 渐变色带
  if (theme.stops || theme.dark) {
    const pattern = getNoisePattern(ctx);
    if (pattern) {
      ctx.save();
      ctx.globalAlpha = 0.028;
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }
}

function drawCardShell(
  ctx: CanvasRenderingContext2D,
  theme: CardBackdropSpec,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  // 1) 底层大弥散柔光阴影
  ctx.save();
  ctx.shadowColor = theme.shadowDeep;
  ctx.shadowBlur = 44;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 18;
  roundRect(ctx, x, y, w, h, CARD_RADIUS);
  ctx.fillStyle = theme.cardBg;
  ctx.fill();
  ctx.restore();

  // 2) 顶层贴边接触阴影
  ctx.save();
  ctx.shadowColor = theme.shadowContact;
  ctx.shadowBlur = 10;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 3;
  roundRect(ctx, x, y, w, h, CARD_RADIUS);
  ctx.fillStyle = theme.cardBg;
  ctx.fill();
  ctx.restore();

  // 3) 1px 高光细边
  ctx.save();
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, CARD_RADIUS);
  ctx.strokeStyle = theme.cardBorder;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function truncateSingleLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: string,
  maxWidth: number,
): string {
  if (measureTextWithFont(ctx, text, font) <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length > 1) {
    chars.pop();
    const candidate = `${chars.join('')}…`;
    if (measureTextWithFont(ctx, candidate, font) <= maxWidth) return candidate;
  }
  return `${chars[0] ?? ''}…`;
}

function drawVerifiedBadge(
  ctx: CanvasRenderingContext2D,
  kind: VerifiedKind,
  x: number,
  y: number,
  size: number,
): void {
  const color = kind === 'gold' ? '#e8a800' : kind === 'gray' ? '#829aab' : '#1d9bf0';
  const cx = x + size / 2;
  const cy = y + size / 2;
  const r = size / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  ctx.beginPath();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.8, size * 0.12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.moveTo(x + size * 0.28, y + size * 0.52);
  ctx.lineTo(x + size * 0.44, y + size * 0.68);
  ctx.lineTo(x + size * 0.74, y + size * 0.35);
  ctx.stroke();
  ctx.restore();
}

function drawXLogo(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(18.244, 2.25);
  ctx.lineTo(21.552, 2.25);
  ctx.lineTo(14.325, 10.51);
  ctx.lineTo(22.827, 21.75);
  ctx.lineTo(16.17, 21.75);
  ctx.lineTo(10.956, 14.933);
  ctx.lineTo(4.99, 21.75);
  ctx.lineTo(1.68, 21.75);
  ctx.lineTo(9.41, 12.915);
  ctx.lineTo(1.254, 2.25);
  ctx.lineTo(8.08, 2.25);
  ctx.lineTo(12.793, 8.481);
  ctx.closePath();
  ctx.moveTo(17.083, 19.77);
  ctx.lineTo(18.916, 19.77);
  ctx.lineTo(7.084, 4.126);
  ctx.lineTo(5.117, 4.126);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawRichLines(
  ctx: CanvasRenderingContext2D,
  lines: readonly RichWrappedLine[],
  startX: number,
  startY: number,
  fontSize: number,
  lineH: number,
  emptyH: number,
  theme: CardBackdropSpec,
  emojis: ReadonlyMap<string, ImageBitmap>,
): number {
  let y = startY;
  const emojiSize = Math.round(fontSize * 0.96);
  const baselineOffset = Math.round(fontSize * 0.85);
  const emojiOffset = Math.round((lineH - emojiSize) / 2) - 2;

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  for (const line of lines) {
    if (line.isEmpty) {
      y += emptyH;
      continue;
    }
    let x = startX;
    for (const seg of line.segments) {
      if (seg.kind === 'emoji') {
        const bitmap = seg.url ? emojis.get(seg.url) : undefined;
        if (bitmap) {
          ctx.drawImage(bitmap, x, y + emojiOffset, emojiSize, emojiSize);
        } else {
          ctx.font = seg.font;
          ctx.fillStyle = theme.textPrimary;
          ctx.fillText(seg.alt, x, y + baselineOffset);
        }
        x += seg.width;
      } else {
        ctx.font = seg.font;
        ctx.fillStyle = seg.accent ? theme.accent : theme.textPrimary;
        ctx.fillText(seg.text, x, y + baselineOffset);
        x += seg.width;
      }
    }
    y += lineH;
  }
  return y;
}

function drawPlayBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const r = 24;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 20, 25, 0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx - 7, cy - 10);
  ctx.lineTo(cx + 11, cy);
  ctx.lineTo(cx - 7, cy + 10);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
}

function drawMediaGrid(
  ctx: CanvasRenderingContext2D,
  items: readonly HydratedMediaItem[],
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  borderColor: string,
): void {
  if (items.length === 0 || h <= 0) return;
  const gap = 6;
  type Tile = { item: HydratedMediaItem; x: number; y: number; w: number; h: number };
  const tiles: Tile[] = [];

  if (items.length === 1) {
    tiles.push({ item: items[0]!, x, y, w, h });
  } else if (items.length === 2) {
    const colW = (w - gap) / 2;
    tiles.push(
      { item: items[0]!, x, y, w: colW, h },
      { item: items[1]!, x: x + colW + gap, y, w: colW, h },
    );
  } else if (items.length === 3) {
    const colW = (w - gap) / 2;
    const rowH = (h - gap) / 2;
    tiles.push(
      { item: items[0]!, x, y, w: colW, h },
      { item: items[1]!, x: x + colW + gap, y, w: colW, h: rowH },
      { item: items[2]!, x: x + colW + gap, y: y + rowH + gap, w: colW, h: rowH },
    );
  } else {
    const colW = (w - gap) / 2;
    const rowH = (h - gap) / 2;
    tiles.push(
      { item: items[0]!, x, y, w: colW, h: rowH },
      { item: items[1]!, x: x + colW + gap, y, w: colW, h: rowH },
      { item: items[2]!, x, y: y + rowH + gap, w: colW, h: rowH },
      { item: items[3]!, x: x + colW + gap, y: y + rowH + gap, w: colW, h: rowH },
    );
  }

  ctx.save();
  roundRect(ctx, x, y, w, h, radius);
  ctx.clip();
  for (const tile of tiles) {
    drawCoverImage(ctx, tile.item.bitmap, tile.x, tile.y, tile.w, tile.h, 0);
    if (tile.item.isVideo) {
      drawPlayBadge(ctx, tile.x + tile.w / 2, tile.y + tile.h / 2);
    }
  }
  ctx.restore();

  ctx.save();
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, radius);
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function drawLinkCard(
  ctx: CanvasRenderingContext2D,
  layout: LinkCardLayout,
  image: ImageBitmap | null,
  x: number,
  y: number,
  w: number,
  theme: CardBackdropSpec,
): void {
  const { totalH, imageH, card, titleLines, descLines } = layout;

  ctx.save();
  roundRect(ctx, x, y, w, totalH, SUB_CARD_RADIUS);
  ctx.clip();
  ctx.fillStyle = theme.subCardBg;
  ctx.fillRect(x, y, w, totalH);
  if (image && imageH > 0) {
    drawCoverImage(ctx, image, x, y, w, imageH, 0);
  }
  ctx.restore();

  let cursorY = y + imageH + 14;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  ctx.font = `400 13px ${CARD_FONT}`;
  ctx.fillStyle = theme.textSecondary;
  ctx.fillText(truncateSingleLine(ctx, card.domain, ctx.font, w - 32), x + 16, cursorY + 13);
  cursorY += 18;

  if (titleLines.length > 0) {
    cursorY += 4;
    ctx.font = `600 15px ${CARD_FONT}`;
    ctx.fillStyle = theme.textPrimary;
    for (const line of titleLines) {
      ctx.fillText(line, x + 16, cursorY + 14);
      cursorY += 21;
    }
  }

  if (descLines.length > 0) {
    cursorY += 4;
    ctx.font = `400 13.5px ${CARD_FONT}`;
    ctx.fillStyle = theme.textSecondary;
    for (const line of descLines) {
      ctx.fillText(line, x + 16, cursorY + 13);
      cursorY += 19;
    }
  }

  ctx.save();
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, totalH - 1, SUB_CARD_RADIUS);
  ctx.strokeStyle = theme.subCardBorder;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function drawQuoteCard(
  ctx: CanvasRenderingContext2D,
  layout: QuoteCardLayout,
  assets: HydratedCardAssets,
  hideMedia: boolean,
  x: number,
  y: number,
  w: number,
  theme: CardBackdropSpec,
): void {
  const { quote, bodyLines, mediaH, totalH } = layout;

  ctx.save();
  roundRect(ctx, x, y, w, totalH, SUB_CARD_RADIUS);
  ctx.fillStyle = theme.subCardBg;
  ctx.fill();
  ctx.strokeStyle = theme.subCardBorder;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  const innerX = x + 18;
  const innerW = w - 36;
  let cursorY = y + 16;

  // 迷你头部：24px 头像 + 昵称 + @handle
  const qName = quote.displayName?.trim() || `@${quote.handle}`;
  const initial = (quote.displayName?.trim() || quote.handle || '?').slice(0, 1).toUpperCase();
  drawAvatar(ctx, assets.quoteAvatar, innerX, cursorY, 24, initial);

  const nameFont = `600 14.5px ${CARD_FONT}`;
  const handleFont = `400 13.5px ${CARD_FONT}`;
  const metaSuffix = quote.displayName?.trim() ? `@${quote.handle}` : '';
  const datePart =
    quote.createdAt !== undefined ? ` · ${formatLocalTime(quote.createdAt).slice(0, 10)}` : '';
  const tailText = `${metaSuffix}${datePart}`;
  const maxHeaderW = innerW - 32;
  const maxNameW = tailText ? maxHeaderW * 0.58 : maxHeaderW;
  const fittedName = truncateSingleLine(ctx, qName, nameFont, maxNameW);
  const nameW = measureTextWithFont(ctx, fittedName, nameFont);

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.font = nameFont;
  ctx.fillStyle = theme.textPrimary;
  ctx.fillText(fittedName, innerX + 32, cursorY + 17);

  if (tailText) {
    const restW = Math.max(40, maxHeaderW - nameW - 6);
    const fittedTail = truncateSingleLine(ctx, tailText, handleFont, restW);
    ctx.font = handleFont;
    ctx.fillStyle = theme.textSecondary;
    ctx.fillText(fittedTail, innerX + 32 + nameW + 6, cursorY + 17);
  }
  cursorY += 24;

  if (bodyLines.length > 0) {
    cursorY += 10;
    cursorY = drawRichLines(
      ctx,
      bodyLines,
      innerX,
      cursorY,
      QUOTE_FONT_SIZE,
      QUOTE_LINE_H,
      QUOTE_EMPTY_H,
      theme,
      assets.emojis,
    );
  }

  const qMedia = hideMedia ? [] : assets.quoteMedia;
  if (qMedia.length > 0 && mediaH > 0) {
    cursorY += 12;
    drawMediaGrid(ctx, qMedia, innerX, cursorY, innerW, mediaH, 10, theme.subCardBorder);
  }
}

function drawLucideIcon(
  ctx: CanvasRenderingContext2D,
  name: IconName,
  x: number,
  y: number,
  size: number,
  color: string,
): void {
  if (typeof Path2D !== 'function') return;
  const parts = ICONS[name];
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const part of parts) {
    if (part.tag === 'path' && part.attrs.d) {
      ctx.stroke(new Path2D(part.attrs.d));
    }
  }
  ctx.restore();
}

export interface DrawTweetCardResult {
  canvas: HTMLCanvasElement;
  logicalWidth: number;
  logicalHeight: number;
  truncated: boolean;
}

/** 同步绘制推文卡片图（依赖预水合好的 assets，切换预设/开关重绘 <20ms）。 */
export function drawTweetCard(
  input: TweetCardInput,
  prefs: ShareCardPrefs,
  assets: HydratedCardAssets,
): DrawTweetCardResult {
  const theme = CARD_BACKDROPS[prefs.backdrop] ?? CARD_BACKDROPS['grad-peach'];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;

  const plan = resolveCanvasPlan(ctx, input, prefs, assets, theme);
  const { layout, logicalH, scale, truncated } = plan;

  canvas.width = CARD_LOGICAL_WIDTH * CARD_EXPORT_SCALE;
  canvas.height = Math.round(logicalH * CARD_EXPORT_SCALE);

  ctx.save();
  ctx.scale?.(CARD_EXPORT_SCALE, CARD_EXPORT_SCALE);

  drawBackdrop(ctx, theme, CARD_LOGICAL_WIDTH, logicalH);

  // 卡片在画布内水平 + 垂直居中
  const scaledW = layout.cardW * scale;
  const scaledH = layout.cardH * scale;
  const cardX = (CARD_LOGICAL_WIDTH - scaledW) / 2;
  const cardY = (logicalH - scaledH) / 2;

  ctx.save();
  ctx.translate?.(cardX, cardY);
  if (scale !== 1) ctx.scale?.(scale, scale);

  drawCardShell(ctx, theme, 0, 0, layout.cardW, layout.cardH);

  const innerX = PAD_X;
  const innerW = layout.contentW;
  let y = PAD_TOP;

  // 1) Header：头像 + 昵称 + 认证标 + @handle + 极简 X 标
  const displayName = input.displayName?.trim() || `@${input.handle}`;
  const initial = (input.displayName?.trim() || input.handle || '?').slice(0, 1).toUpperCase();
  drawAvatar(ctx, assets.avatar, innerX, y, HEADER_H, initial);

  const nameX = innerX + HEADER_H + 14;
  const badgeReserve = input.verifiedKind ? 24 : 0;
  const logoReserve = 30;
  const maxNameW = innerW - HEADER_H - 14 - badgeReserve - logoReserve;
  const nameFont = `700 19px ${CARD_FONT}`;
  const fittedName = truncateSingleLine(ctx, displayName, nameFont, maxNameW);
  const nameW = measureTextWithFont(ctx, fittedName, nameFont);

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.font = nameFont;
  ctx.fillStyle = theme.textPrimary;
  ctx.fillText(fittedName, nameX, y + 22);

  if (input.verifiedKind) {
    drawVerifiedBadge(ctx, input.verifiedKind, nameX + nameW + 6, y + 6, 18);
  }

  const handleFont = `400 15px ${CARD_FONT}`;
  const handleText = `@${input.handle}`;
  ctx.font = handleFont;
  ctx.fillStyle = theme.textSecondary;
  ctx.fillText(
    truncateSingleLine(ctx, handleText, handleFont, innerW - HEADER_H - 14 - logoReserve),
    nameX,
    y + 44,
  );

  drawXLogo(ctx, innerX + innerW - 20, y + 4, 20, theme.textSecondary);
  y += HEADER_H;

  // 2) 正文富文本（含换行、粗斜体、@/# / 链接蓝、内联 Twemoji）
  if (layout.bodyH > 0) {
    y += 18;
    y = drawRichLines(
      ctx,
      layout.bodyLines,
      innerX,
      y,
      BODY_FONT_SIZE,
      BODY_LINE_H,
      BODY_EMPTY_H,
      theme,
      assets.emojis,
    );
  }

  // 3) 配图网格（1–4 张 + 视频播放徽章）
  const visibleMedia = prefs.hideMedia ? [] : assets.media;
  if (visibleMedia.length > 0 && layout.mediaH > 0) {
    y += 18;
    drawMediaGrid(
      ctx,
      visibleMedia,
      innerX,
      y,
      innerW,
      layout.mediaH,
      SUB_CARD_RADIUS,
      theme.subCardBorder,
    );
    y += layout.mediaH;
  }

  // 4) 外链预览卡（无媒体时）
  if (layout.linkLayout) {
    y += 18;
    drawLinkCard(ctx, layout.linkLayout, assets.linkImage, innerX, y, innerW, theme);
    y += layout.linkLayout.totalH;
  }

  // 5) 引用帖卡片
  if (layout.quoteLayout) {
    y += 18;
    drawQuoteCard(ctx, layout.quoteLayout, assets, prefs.hideMedia, innerX, y, innerW, theme);
    y += layout.quoteLayout.totalH;
  }

  // 6) 底栏：分隔线 + 互动数字（可选）+ 时间戳 + 极简角标（可选）
  if (layout.hasFooter) {
    y += 20;
    ctx.fillStyle = theme.divider;
    ctx.fillRect(innerX, y, innerW, 1);
    y += 18;

    if (layout.metrics.length > 0) {
      let mx = innerX;
      const metricFont = `500 14px ${CARD_FONT}`;
      ctx.font = metricFont;
      ctx.fillStyle = theme.textSecondary;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';

      for (const pill of layout.metrics) {
        drawLucideIcon(ctx, pill.icon, mx, y + 2, 15, theme.textSecondary);
        mx += 20;
        ctx.fillText(pill.text, mx, y + 15);
        mx += measureTextWithFont(ctx, pill.text, metricFont) + 22;
      }
      y += 24;
      if (layout.timeText || layout.showWatermark) y += 12;
    }

    if (layout.timeText) {
      ctx.font = `400 13.5px ${CARD_FONT}`;
      ctx.fillStyle = theme.textSecondary;
      ctx.textAlign = 'left';
      ctx.fillText(layout.timeText, innerX, y + 14);
    }

    if (layout.showWatermark) {
      ctx.save();
      ctx.globalAlpha = 0.65;
      ctx.font = `600 13px ${CARD_FONT}`;
      ctx.fillStyle = theme.textSecondary;
      ctx.textAlign = 'right';
      ctx.fillText('FeedSieve', innerX + innerW, y + 14);
      ctx.restore();
    }
  }

  ctx.restore();
  ctx.restore();

  return {
    canvas,
    logicalWidth: CARD_LOGICAL_WIDTH,
    logicalHeight: logicalH,
    truncated,
  };
}
