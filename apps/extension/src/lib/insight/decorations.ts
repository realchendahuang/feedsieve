/**
 * 时间线上的流速与作者量级。
 *
 * 显示规则：推文上直接显示的内容不出现汉字，只用 Lucide 图标、数字和英文缩写
 * （`↗ 168/h`、`☆ 32K`）；档位名、破圈倍数和解释都放在悬停卡片里，跟随界面语言（copy.ts）。
 *
 * 落点：
 * - 量级：@handle 那一行末尾，按 X 的元数据写法接「· ☆ 12.8K」；主页上不显示，
 *   资料卡已经写着粉丝数，帖子行再重复只会挤占元数据行。
 * - 倍数：主页主人自己的帖子，只在明显跑赢中位数（≥ MULTIPLE_MIN）时出现；
 *   1.2× 这种「基本正常」不占地方，具体数值在流速的悬停卡片里。
 * - 流速：时间线和详情页都在右上角按钮组的最前面；找不到时退回动作栏末尾。
 *
 * 窄屏：ResizeObserver 按 article 宽度写 `data-fs-size`（wide / mid / narrow），
 * 样式据此收起数字，不去量 X 自己的元素，也不改它们的尺寸。
 *
 * X 会复用 article 节点显示别的推文，所以每次装饰都按当前 postId / handle 重算；
 * 内容不变时不写 DOM（避免触发 MutationObserver 和多余重排）。全部文本走 textContent。
 */
import {
  accountFlags,
  accountTier,
  engagementDiagnosis,
  followRatio,
  MULTIPLE_MIN_AGE_HOURS,
  OUTLIER_MULTIPLE,
  outlierMultiple,
  resolveConfig,
  shouldShowBreakout,
  shouldShowVelocity,
  velocityDisplayLevel,
  type ProfileBaseline,
  type AccountTier,
  type VelocityLevel,
} from '@feedsieve/metrics';
import {
  extractTweetIdentity,
  findTweetActionGroup,
  findTweetAuthorArea,
  findTweetMenuButton,
  profileFromPath,
  QUOTE_CARD_SELECTOR,
  tweetSelectors,
} from '@feedsieve/x-adapter';
import { findAuthorMetaRow } from '../content/author-header';
import type { UiLanguage } from '../platform/i18n';
import { INSIGHT_COPY, tierTitle } from './copy';
import { compact, formatCount, formatReach, formatVelocity, tierCode } from './format';
import { createHovercard, type HoverContent } from './hovercard';
import { createIcon, TIER_ICONS, type IconName } from './icons';
import type { AuthorEntry, TweetInsight, TweetStatsStore } from './tweet-stats';

export const VELOCITY_CLASS = 'fs-velocity';
export const INSIGHT_TRIGGER_CLASS = 'fs-insight-trigger';
export const VIEWS_CLASS = 'fs-views';
export const TIER_CLASS = 'fs-tier';
/** 主页上主人自己的帖子：浏览是他中位数的几倍（`3.4×`）。 */
export const MULTIPLE_CLASS = 'fs-multiple';
/** 倍数至少高出中位数这么多才显示：再低就是「正常」，看一眼不做任何决定。 */
export const MULTIPLE_MIN = 1.5;
/** MutationObserver 反馈环过滤与清理共用。 */
export const INSIGHT_DECORATION_SELECTOR = `.${VELOCITY_CLASS}, .${INSIGHT_TRIGGER_CLASS}, .${VIEWS_CLASS}, .${TIER_CLASS}, .${MULTIPLE_CLASS}`;
const MULTIPLE_ATTR = 'data-fs-multiple';

const VELOCITY_ATTR = 'data-fs-velocity';
const INSIGHT_TRIGGER_ATTR = 'data-fs-post-insight';
const VIEWS_ATTR = 'data-fs-views';
const VIEWS_TIER_ATTR = 'data-fs-views-tier';
const VIEWS_LAYOUT_ATTR = 'data-fs-layout';
const VIEWS_RAW_ATTR = 'data-fs-views-raw';
const TIER_ATTR = 'data-fs-tier';
const LEVEL_ATTR = 'data-fs-level';
const TIER_LEVEL_ATTR = 'data-fs-tier-level';
const PLACE_ATTR = 'data-fs-place';
export const SIZE_ATTR = 'data-fs-size';
const REFRESH_DEBOUNCE_MS = 250;
const STATUS_PATH_RE = /\/status\/(\d+)/;
const NATIVE_VIEW_LABEL_RE = /(?:view(?:s)?|analytics|曝光|查看|观看|觀看|浏览|瀏覽|表示回数)/i;
const VIEWS_ICON_SIZE = 18.75;
/** 底部曝光量体量分档（中文推圈敏锐口径）：10K 沉稳蓝 / 50K 暖琥珀 / 500K 赤陶微胶囊，兼顾小号破圈提档。 */
const VIEWS_NOTABLE_MIN = 10_000;
const VIEWS_HIGH_MIN = 50_000;
const VIEWS_MEGA_MIN = 500_000;
const VIEWS_BREAKOUT_NOTABLE_VIEWS = 3_000;
const VIEWS_BREAKOUT_HIGH_VIEWS = 20_000;
const VIEWS_BREAKOUT_HIGH_RATIO = 10;
const VIEWS_BUMP_KEYFRAMES: Keyframe[] = [
  { opacity: 0.45, transform: 'translateY(2px)' },
  { opacity: 1, transform: 'translateY(0)' },
];
const VIEWS_BUMP_OPTIONS: KeyframeAnimationOptions = {
  duration: 220,
  easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
};
const activeViewsBumpAnimations = new WeakMap<HTMLElement, Animation>();

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * 同一条帖子实测曝光上涨时用 Web Animations API 触发合成层微闪：
 * 不读取 offsetWidth 等同步布局属性，消除 refreshAll 循环中的强制回流；
 * 自动尊重 prefers-reduced-motion。
 */
export function triggerViewsBump(el: HTMLElement): boolean {
  if (prefersReducedMotion()) return false;
  if (typeof el.animate !== 'function') return false;
  try {
    activeViewsBumpAnimations.get(el)?.cancel();
    const animation = el.animate(VIEWS_BUMP_KEYFRAMES, VIEWS_BUMP_OPTIONS);
    if (animation) activeViewsBumpAnimations.set(el, animation);
    return true;
  } catch {
    return false;
  }
}

export type ViewsTier = 'normal' | 'notable' | 'high' | 'mega';

/** article 宽度分档。桌面三栏布局里推文约 598px；X 在窗口变窄后才压缩中栏。 */
export function sizeBucket(width: number): 'wide' | 'mid' | 'narrow' {
  if (width >= 560) return 'wide';
  if (width >= 470) return 'mid';
  return 'narrow';
}

interface DecorateItem {
  postId?: string;
  author: { handle: string };
}

function localeOf(language: UiLanguage): string {
  return language === 'zh' ? 'zh-CN' : 'en';
}

export interface VelocityHoverOptions {
  multiple?: { value: number; estimated: boolean } | null;
  /** 是否为用户当前登录账号自己发的帖子（命中时切换创作者诊断视角）。 */
  isSelf?: boolean;
}

function displayLevelOf(insight: TweetInsight): VelocityLevel {
  return velocityDisplayLevel({
    velocityPerHour: insight.velocity,
    ...(insight.followers !== undefined ? { followers: insight.followers } : {}),
    breakout: insight.breakoutDetail?.value ?? insight.breakout,
    engagementRate: insight.engagementRate,
  });
}

/**
 * 底部时间线曝光量的体量色阶（与顶部朱红/翡翠绿流速职责正交、色相错峰）：
 * - normal:  < 10K 且未破圈（Tone 中性柔灰）
 * - notable: 10K–49.9K 或小号破圈 ≥3× 且 ≥3K（Tone Info 沉稳钴蓝）
 * - high:    50K–499.9K 或超级破圈 ≥10× 且 ≥20K（Tone Warning 暖琥珀金）
 * - mega:    ≥ 500K 现象级爆曝（Tone Terracotta 赤陶微胶囊）
 */
export function viewsTierOf(insight: TweetInsight): ViewsTier {
  const views = insight.views ?? 0;
  const breakout = insight.breakoutDetail?.value ?? insight.breakout;
  if (views >= VIEWS_MEGA_MIN) return 'mega';
  if (
    views >= VIEWS_HIGH_MIN ||
    (breakout !== null &&
      breakout >= VIEWS_BREAKOUT_HIGH_RATIO &&
      views >= VIEWS_BREAKOUT_HIGH_VIEWS)
  ) {
    return 'high';
  }
  if (
    views >= VIEWS_NOTABLE_MIN ||
    (shouldShowBreakout(breakout) && views >= VIEWS_BREAKOUT_NOTABLE_VIEWS)
  ) {
    return 'notable';
  }
  return 'normal';
}

function formatDurationShort(ms: number, language: UiLanguage): string {
  const totalMin = Math.max(1, Math.round(ms / 60_000));
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (language === 'zh') {
    if (hours <= 0) return `${mins} 分钟`;
    return mins > 0 ? `${hours} 小时 ${mins} 分` : `${hours} 小时`;
  }
  if (hours <= 0) return `${mins}m`;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

function formatHoursShort(hours: number, language: UiLanguage): string {
  if (hours < 1) {
    const mins = Math.max(1, Math.round(hours * 60));
    return language === 'zh' ? `${mins} 分钟` : `${mins}m`;
  }
  const shown = hours >= 10 ? String(Math.round(hours)) : hours.toFixed(1).replace(/\.0$/, '');
  return language === 'zh' ? `${shown} 小时` : `${shown}h`;
}

function formatPercent(rate: number): string {
  const pct = rate * 100;
  if (pct < 0.1) return '<0.1%';
  return `${pct >= 10 ? Math.round(pct) : pct.toFixed(1)}%`;
}

function velocityFooter(insight: TweetInsight, language: UiLanguage): string {
  const t = INSIGHT_COPY[language];
  const detail = insight.velocityDetail;
  if (detail?.source === 'measured' && detail.gapMs !== null && detail.deltaViews !== null) {
    const minutes = Math.max(1, Math.round(detail.gapMs / 60_000));
    return t.velocityFootMeasured(minutes, formatCount(detail.deltaViews, language));
  }
  if (insight.ageHours !== undefined) {
    return t.velocityFootEstimated(formatHoursShort(insight.ageHours, language));
  }
  return t.velocityFoot;
}

/** 流速胶囊的悬停内容。支持传入相对常态倍数及自己帖子的创作者诊断模式。 */
export function velocityHover(
  insight: TweetInsight,
  language: UiLanguage,
  multipleOrOptions?: { value: number; estimated: boolean } | VelocityHoverOptions | null,
): HoverContent {
  const options: VelocityHoverOptions =
    multipleOrOptions && 'value' in multipleOrOptions
      ? { multiple: multipleOrOptions }
      : (multipleOrOptions ?? {});
  const multiple = options.multiple ?? null;
  const isSelf = options.isSelf === true;
  const t = INSIGHT_COPY[language];
  const level: VelocityLevel = shouldShowVelocity(insight.velocity)
    ? displayLevelOf(insight)
    : 'none';
  const rows: HoverContent['rows'] = [];

  if (insight.velocity !== null) {
    const trend = insight.velocityDetail?.trend;
    const suffix =
      trend === 'accelerating' || trend === 'cooling' ? ` · ${t.velocityTrend[trend]}` : '';
    rows.push([t.velocityNow, `${formatVelocity(insight.velocity)}${suffix}`]);
  }
  if (insight.projected !== null) {
    rows.push([t.projected, formatCount(insight.projected, language)]);
  }
  if (insight.views !== undefined) {
    rows.push([t.views, formatCount(insight.views, language)]);
  }
  if (
    insight.engagementRate !== null &&
    (insight.likes !== undefined ||
      insight.replies !== undefined ||
      insight.retweets !== undefined ||
      insight.quotes !== undefined)
  ) {
    rows.push([t.engagementRate, formatPercent(insight.engagementRate)]);
  }
  if (multiple) {
    rows.push([t.multipleTitle.normal, formatMultiple(multiple.value, multiple.estimated)]);
  }
  const breakout = insight.breakoutDetail;
  if (breakout && shouldShowBreakout(breakout.value)) {
    const reach = formatReach(breakout.value).slice(1);
    rows.push([
      t.breakout,
      breakout.estimated ? t.breakoutProjectedValue(reach) : t.breakoutValue(reach),
    ]);
  }
  const opp = insight.opportunity;
  const goodReplyWindow =
    !isSelf && opp !== null && opp.hoursLeft >= 4 && opp.remainingViews >= 3_000 && opp.score >= 80;
  if (goodReplyWindow && opp) {
    rows.push([
      t.replyOpportunity,
      t.replyOpportunityValue(formatHoursShort(opp.hoursLeft, language), opp.competition),
    ]);
  }
  if (insight.viral !== null) rows.push([t.viral, `${insight.viral} / 100`]);

  const notes: string[] = [];
  if (insight.coldStart) {
    if (insight.views !== undefined && insight.coldStartRemainingMs !== null) {
      notes.push(
        t.coldStartProgress(
          insight.views,
          formatDurationShort(insight.coldStartRemainingMs, language),
        ),
      );
    } else {
      notes.push(t.coldStart);
    }
  }
  const diagnosis = engagementDiagnosis({
    ...(insight.views !== undefined ? { views: insight.views } : {}),
    ...(insight.likes !== undefined ? { likes: insight.likes } : {}),
    ...(insight.replies !== undefined ? { replies: insight.replies } : {}),
    ...(insight.retweets !== undefined ? { retweets: insight.retweets } : {}),
    ...(insight.quotes !== undefined ? { quotes: insight.quotes } : {}),
    ...(insight.bookmarks !== undefined ? { bookmarks: insight.bookmarks } : {}),
    forCreator: isSelf,
  });
  if (isSelf) {
    if (diagnosis === 'strong_discussion') notes.push(t.diagStrongDiscussion);
    else if (diagnosis === 'bookmark_rich') notes.push(t.diagBookmarkRich);
    else if (diagnosis === 'likes_heavy') notes.push(t.diagLikesHeavy);
    else if (diagnosis === 'low_engagement') notes.push(t.diagLowEngagement);
  } else {
    if (
      goodReplyWindow &&
      opp &&
      opp.remainingViews >= 5_000 &&
      opp.score >= 120 &&
      opp.competition <= 100
    ) {
      notes.push(
        t.replyOpportunityNote(formatHoursShort(opp.hoursLeft, language), opp.competition),
      );
    } else if (insight.velocityDetail?.trend === 'cooling') {
      notes.push(t.diagCooling);
    } else if (diagnosis === 'low_engagement') {
      notes.push(t.diagLowEngagement);
    }
  }

  return {
    title: isSelf ? t.creatorTitle : t.velocityTitle[level],
    rows,
    notes: notes.slice(0, 2),
    footer: velocityFooter(insight, language),
  };
}

/** 底部动作栏曝光量的悬停快报：精准千分位曝光 + 流速/互动/破圈速览 + 单帖洞察引导。 */
export function viewsHover(
  insight: TweetInsight,
  language: UiLanguage,
  options: VelocityHoverOptions = {},
): HoverContent | null {
  if (insight.views === undefined) return null;
  const t = INSIGHT_COPY[language];
  const exact = Math.round(insight.views).toLocaleString(localeOf(language));
  const tier = viewsTierOf(insight);
  const velocityLvl = shouldShowVelocity(insight.velocity) ? displayLevelOf(insight) : 'none';
  const breakout = insight.breakoutDetail?.value ?? insight.breakout;
  const tag =
    velocityLvl === 'rocket' || velocityLvl === 'hot'
      ? t.velocityTitle[velocityLvl]
      : insight.coldStart
        ? t.viewsColdTag
        : tier === 'mega'
          ? t.viewsMegaTag
          : shouldShowBreakout(breakout)
            ? t.viewsBreakoutTag
            : tier === 'high'
              ? t.viewsHighTag
              : null;
  const base = velocityHover(insight, language, options);
  // 标题已经是精准曝光数，去掉重复的 views 行；老帖预计 24h 与当前值相同时也不重复列
  const rows = base.rows.filter(([label]) => {
    if (label === t.views) return false;
    if (
      label === t.projected &&
      insight.projected !== null &&
      Math.round(insight.projected) <= Math.round(insight.views!)
    ) {
      return false;
    }
    return true;
  });
  const detail = insight.velocityDetail;
  const measured =
    detail?.source === 'measured' && detail.gapMs !== null && detail.deltaViews !== null
      ? t.velocityFootMeasured(
          Math.max(1, Math.round(detail.gapMs / 60_000)),
          formatCount(detail.deltaViews, language),
        )
      : null;
  return {
    title: tag ? `${t.viewsExactTitle(exact)} · ${tag}` : t.viewsExactTitle(exact),
    rows,
    notes: base.notes ?? [],
    footer: measured ? `${measured} · ${t.viewsClickHint}` : t.viewsClickHint,
  };
}

/** 倍数的写法：`3.4×`、`12×`；估算的前面加 `~`；不到 0.1 写 `<0.1×`。不出现汉字（见文件头约定）。 */
export function formatMultiple(value: number, estimated: boolean): string {
  if (value < 0.1) return '<0.1×';
  const shown = value >= 10 ? String(Math.round(value)) : value.toFixed(1);
  return `${estimated ? '~' : ''}${shown}×`;
}

export function multipleHover(
  result: { value: number; estimated: boolean },
  profile: { handle: string; baseline: ProfileBaseline; sample: number },
  language: UiLanguage,
): HoverContent {
  const t = INSIGHT_COPY[language];
  const outlier = result.value >= OUTLIER_MULTIPLE;
  return {
    title: t.multipleTitle[outlier ? 'outlier' : 'normal'],
    rows: [
      [
        t.multipleTitle.normal,
        // 文案里自带「倍」/「×」，这里只传数字（去掉末尾的 ×）
        t.multipleValue(formatMultiple(result.value, false).slice(0, -1), profile.handle),
      ],
      [t.multipleMedian, formatCount(Math.round(profile.baseline.medianViews), language)],
    ],
    notes: result.estimated ? [t.multipleEstimated] : [],
    footer: t.multipleSample(profile.sample),
  };
}

/** 量级标签的悬停内容。 */
export function tierHover(
  author: AuthorEntry & { followers: number },
  tier: AccountTier,
  language: UiLanguage,
  now: number,
): HoverContent {
  const t = INSIGHT_COPY[language];
  const locale = localeOf(language);
  const rows: HoverContent['rows'] = [[t.followers, formatCount(author.followers, language)]];
  if (author.followingCount !== undefined) {
    rows.push([t.following, formatCount(author.followingCount, language)]);
    const ratio = followRatio(author.followingCount, author.followers);
    if (ratio !== null) rows.push([t.ratio, ratio < 0.01 ? '<0.01' : ratio.toFixed(2)]);
  }
  if (author.createdAt !== undefined) {
    rows.push([
      t.joined,
      new Date(author.createdAt).toLocaleDateString(locale, { year: 'numeric', month: 'short' }),
    ]);
  }
  const flags = accountFlags({
    followers: author.followers,
    ...(author.followingCount !== undefined ? { followingCount: author.followingCount } : {}),
    ...(author.createdAt !== undefined ? { createdAt: author.createdAt } : {}),
    now,
  });
  const notes: string[] = [];
  if (flags.mutualFollowFarm) notes.push(t.flagMutual);
  if (flags.newAccount) notes.push(t.flagNew);
  if (flags.abnormalFollowRatio) notes.push(t.flagRatio);
  if (author.followers <= resolveConfig().coldStartFollowerCap) {
    notes.push(t.coldStartTier);
  }
  return { title: `${tierCode(tier)} · ${tierTitle(tier, language)}`, rows, notes };
}

type VelocityPlace = 'top' | 'bar';

interface VelocitySlot {
  parent: Element;
  before: Node | null;
  place: VelocityPlace;
}

function visibleSlotChildren(node: Element): Element[] {
  return [...node.children].filter((child) => {
    if (
      child.classList.contains(VELOCITY_CLASS) ||
      child.classList.contains(INSIGHT_TRIGGER_CLASS) ||
      child.classList.contains(VIEWS_CLASS) ||
      child.classList.contains(MULTIPLE_CLASS)
    ) {
      return false;
    }
    if (child.hasAttribute('data-plasmo-shadow-container')) return false;
    if (child.matches('button, a, [role="button"]')) return true;
    if (child.querySelector('button, a, svg, [role="button"]')) return true;
    return (child.textContent ?? '').trim().length > 0;
  });
}

/**
 * 流速的位置：时间线和详情页都在推文右上角，按钮组（推广 / Grok / ...）的最前面，
 * 用户在哪个页面都在同一个地方找。从 ... 按钮往上找第一个有多个可见子元素的祖先；
 * 跳过第三方扩展注入的空占位节点，且不越过作者信息区把流速放进左侧昵称前。
 * 找不到 ... 按钮时退回动作栏末尾。
 */
function velocitySlot(article: Element): VelocitySlot | null {
  const caret = findTweetMenuButton(article);
  const nameArea = findTweetAuthorArea(article);
  let rowFallback: Element | null = caret?.parentElement ?? null;
  let node: Element | null = caret?.parentElement ?? null;
  while (node && node !== article) {
    const kids = visibleSlotChildren(node);
    if (kids.length >= 2) {
      if (nameArea && kids.some((k) => k === nameArea || k.contains(nameArea))) {
        const target = rowFallback ?? caret?.parentElement;
        if (!target) return null;
        const firstVisible = visibleSlotChildren(target)[0] ?? target.firstElementChild;
        return { parent: target, before: firstVisible, place: 'top' };
      }
      return { parent: node, before: kids[0] ?? null, place: 'top' };
    }
    const style = typeof getComputedStyle === 'function' ? getComputedStyle(node) : null;
    if (!style || style.display !== 'flex' || !style.flexDirection.startsWith('column')) {
      rowFallback = node;
    }
    node = node.parentElement;
  }
  const actionGroup = findTweetActionGroup(article);
  return actionGroup ? { parent: actionGroup, before: null, place: 'bar' } : null;
}

function setText(element: Element, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

function setAttr(element: Element, name: string, value: string): void {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

/** 胶囊内部：[图标][流速]，只在内容变化时改 DOM。破圈倍数只在悬停卡片里。 */
function renderPill(element: HTMLElement, content: { icon: IconName; rate: string }): void {
  const icon = element.querySelector('svg');
  if (icon?.getAttribute('data-fs-icon') !== content.icon) {
    const next = createIcon(content.icon);
    if (icon) icon.replaceWith(next);
    else element.prepend(next);
  }
  let rate = element.querySelector<HTMLElement>('.fs-v-rate');
  if (!rate) {
    rate = document.createElement('span');
    rate.className = 'fs-v-rate';
    element.appendChild(rate);
  }
  setText(rate, content.rate);
}

function isInsideQuote(node: Element, article: Element): boolean {
  for (let cur: Element | null = node; cur && cur !== article; cur = cur.parentElement) {
    if (cur.tagName === 'ARTICLE') return true;
    if (cur.matches(QUOTE_CARD_SELECTOR) && cur.querySelector(tweetSelectors.statusLink)) {
      return true;
    }
  }
  return false;
}

function directSlotInGroup(node: Element, group: Element): Element {
  let cur: Element = node;
  while (cur.parentElement && cur.parentElement !== group) cur = cur.parentElement;
  return cur;
}

/**
 * X 原生是否已经展示了这条推文的曝光量（动作栏内、或详情页主帖时间行内）。
 * 存在原生曝光时绝不重复注入 .fs-views。
 */
function hasNativeViews(article: Element, actionGroup: Element, postId: string): boolean {
  if (STATUS_PATH_RE.exec(location.pathname)?.[1] === postId) return true;
  for (const link of article.querySelectorAll('a[href*="/analytics"]')) {
    if (!isInsideQuote(link, article)) return true;
  }
  for (const generic of actionGroup.querySelectorAll('[data-engagement-action="generic"]')) {
    if (generic.querySelector('use[href*="analytics"], use[xlink\\:href*="analytics"]')) {
      return true;
    }
    const btn = generic.matches('button[aria-label], a[aria-label]')
      ? generic
      : generic.querySelector('button[aria-label], a[aria-label]');
    const label = btn?.getAttribute('aria-label') ?? generic.getAttribute('aria-label') ?? '';
    if (label && NATIVE_VIEW_LABEL_RE.test(label)) return true;
  }
  // 2026-12 真机 XDS：首页动作栏原生曝光按钮无 data-engagement-action / href="/analytics"，
  // 仅靠 aria-label（如「34,696 次曝光，查看帖子数据」/「1.2K views」），需排除自家 .fs-views 按钮。
  for (const btn of actionGroup.querySelectorAll('button[aria-label], a[aria-label]')) {
    if (
      btn.closest(`.${VIEWS_CLASS}, [${VIEWS_ATTR}], [data-fs-action], [data-fs-manual-action]`)
    ) {
      continue;
    }
    const action = btn
      .closest(tweetSelectors.engagementAction)
      ?.getAttribute('data-engagement-action');
    if (action && action !== 'generic') continue;
    const label = btn.getAttribute('aria-label') ?? '';
    if (label && NATIVE_VIEW_LABEL_RE.test(label)) return true;
  }
  return false;
}

/** 曝光量落点：紧跟动作栏 like/unlike 槽位之后（即 X 原来的第 4 格）；找不到时放在自家动作按钮之前。 */
function viewsAnchorInGroup(actionGroup: Element): Node | null {
  const like = actionGroup.querySelector(tweetSelectors.actionAnchor);
  if (like) {
    const slot = directSlotInGroup(like, actionGroup);
    if (slot.parentElement === actionGroup) return slot.nextSibling;
  }
  const ownAction = actionGroup.querySelector(':scope > [data-fs-action]');
  return ownAction ?? null;
}

function resolvePostInsightTrigger(
  target: EventTarget | null,
): { postId: string; anchor: HTMLElement } | null {
  if (!(target instanceof Element)) return null;
  const anchor = target.closest<HTMLElement>(
    `.${VELOCITY_CLASS}, .${INSIGHT_TRIGGER_CLASS}, .${VIEWS_CLASS}`,
  );
  if (!anchor) return null;
  const postId =
    anchor.getAttribute(VELOCITY_ATTR) ??
    anchor.getAttribute(INSIGHT_TRIGGER_ATTR) ??
    anchor.getAttribute(VIEWS_ATTR) ??
    '';
  return postId ? { postId, anchor } : null;
}

export function createInsightDecorations(deps: {
  store: TweetStatsStore;
  getLanguage: () => UiLanguage;
  now?: () => number;
  /** 当前登录账号 handle（用于悬停快报切换创作者诊断视角）。 */
  getSelfHandle?: () => string | undefined;
  /** 每条被装饰的推文都交给已读追踪（停留够久算看过）。 */
  onArticle?: (article: Element) => void;
  /** 当前所在主页的主人和他的基线（主页洞察）；不在主页、样本不够时返回 null。 */
  profileBaseline?: () => { handle: string; baseline: ProfileBaseline; sample: number } | null;
  /** 点击推文右上角流速胶囊、数据图标或底部曝光量时打开实时单帖洞察浮层。 */
  onOpenPostInsight?: (request: { postId: string; anchor: HTMLElement }) => void;
  /** 全页装饰刷新后通知已打开的单帖洞察浮层实时重绘。 */
  onRefreshed?: () => void;
}) {
  const { store, getLanguage } = deps;
  const now = deps.now ?? (() => Date.now());
  let enabled = true;
  let viewsEnabled = true;
  let refreshTimer: number | undefined;

  function statMultiple(stat: TweetInsight | null | undefined, baseline: ProfileBaseline) {
    if (!stat || stat.kind === 'reply') return null;
    const at = now();
    return outlierMultiple(
      { ...stat, ...(stat.observedAt !== undefined ? { updatedAt: stat.observedAt } : {}) },
      baseline,
      at,
    );
  }

  // 流速胶囊改为点击直接展开单帖实时洞察浮层，不再叠一层悬停卡片（避免悬停+点击双弹窗重叠）；
  // 量级与主页倍数继续使用悬停卡片展示博主概览与中位基线。
  const hovercard = createHovercard({
    resolve(target) {
      const viewsBadge = target.closest<HTMLElement>(`.${VIEWS_CLASS}`);
      if (viewsBadge) {
        const postId = viewsBadge.getAttribute(VIEWS_ATTR) ?? '';
        const stat = postId ? store.insight(postId, now()) : null;
        if (!stat || stat.views === undefined) return null;
        const profile = deps.profileBaseline?.();
        const multiple =
          profile && profile.handle === stat.handle.toLowerCase()
            ? statMultiple(stat, profile.baseline)
            : null;
        const selfHandle = deps.getSelfHandle?.()?.toLowerCase();
        const content = viewsHover(stat, getLanguage(), {
          multiple,
          isSelf: Boolean(selfHandle && stat.handle.toLowerCase() === selfHandle),
        });
        if (!content) return null;
        return {
          anchor: viewsBadge.querySelector<HTMLElement>('.fs-views-btn') ?? viewsBadge,
          content,
        };
      }
      const badge = target.closest<HTMLElement>(`.${MULTIPLE_CLASS}`);
      if (badge) {
        const profile = deps.profileBaseline?.();
        const stat = store.insight(badge.getAttribute(MULTIPLE_ATTR) ?? '', now());
        const result = profile ? statMultiple(stat, profile.baseline) : null;
        if (!profile || !stat || !result) return null;
        return {
          anchor: badge,
          content: multipleHover(result, profile, getLanguage()),
        };
      }
      const chip = target.closest<HTMLElement>(`.${TIER_CLASS}`);
      if (chip) {
        const author = store.author(chip.getAttribute(TIER_ATTR) ?? '');
        const tier = accountTier(author?.followers);
        if (!author || tier === null || author.followers === undefined) return null;
        return {
          anchor: chip,
          content: tierHover(
            author as AuthorEntry & { followers: number },
            tier,
            getLanguage(),
            now(),
          ),
        };
      }
      return null;
    },
  });

  // 按 article 宽度分档；只观察装饰过的推文，节点离开文档后在下一次全量刷新时取消观察
  const observed = new Set<Element>();
  const sizeObserver =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver((entries) => {
          for (const entry of entries) {
            setAttr(entry.target, SIZE_ATTR, sizeBucket(entry.contentRect.width));
          }
        });

  function watchSize(article: Element): void {
    if (!sizeObserver || observed.has(article)) return;
    observed.add(article);
    sizeObserver.observe(article);
  }

  function pruneObserved(): void {
    for (const article of observed) {
      if (article.isConnected) continue;
      sizeObserver?.unobserve(article);
      observed.delete(article);
    }
  }

  function decorateVelocity(article: Element, postId: string | undefined) {
    const existing = article.querySelector<HTMLElement>(`[${VELOCITY_ATTR}]`);
    const existingTrigger = article.querySelector<HTMLElement>(`[${INSIGHT_TRIGGER_ATTR}]`);
    const insight = enabled && postId ? store.insight(postId, now()) : null;
    const visible = insight !== null && shouldShowVelocity(insight.velocity);
    const level = visible ? displayLevelOf(insight) : null;
    const slot = insight ? velocitySlot(article) : null;
    const actionLabel = getLanguage() === 'zh' ? '查看帖子数据' : 'View post insights';

    if (insight && level && slot) {
      existingTrigger?.remove();
      let element = existing;
      if (
        !element ||
        element.parentElement !== slot.parent ||
        (slot.before !== null && element.nextSibling !== slot.before && element !== slot.before)
      ) {
        element?.remove();
        element = document.createElement('span');
        element.className = VELOCITY_CLASS;
        element.setAttribute('role', 'button');
        element.tabIndex = 0;
        slot.parent.insertBefore(element, slot.before);
      }
      setAttr(element, VELOCITY_ATTR, postId!);
      setAttr(element, LEVEL_ATTR, level);
      setAttr(element, PLACE_ATTR, slot.place);
      setAttr(element, 'aria-label', actionLabel);
      renderPill(element, {
        icon: level === 'none' ? 'trending' : 'flame',
        rate: formatVelocity(insight.velocity!),
      });
      return;
    }

    existing?.remove();
    // 没达流速门槛或超过 48h 的帖子：放一颗淡色柱状图图标，点击同样可展开实时单帖数据浮层
    if (!insight || !slot) {
      existingTrigger?.remove();
      return;
    }
    let trigger = existingTrigger;
    if (
      !trigger ||
      trigger.parentElement !== slot.parent ||
      (slot.before !== null && trigger.nextSibling !== slot.before && trigger !== slot.before)
    ) {
      trigger?.remove();
      const button = document.createElement('button');
      button.type = 'button';
      button.className = INSIGHT_TRIGGER_CLASS;
      button.appendChild(createIcon('views', 14));
      slot.parent.insertBefore(button, slot.before);
      trigger = button;
    }
    setAttr(trigger, INSIGHT_TRIGGER_ATTR, postId!);
    setAttr(trigger, PLACE_ATTR, slot.place);
    setAttr(trigger, 'aria-label', actionLabel);
    setAttr(trigger, 'title', actionLabel);
  }

  /**
   * 主页上主人自己的帖子：倍数放在流速前面，但只标明显跑赢的（≥ MULTIPLE_MIN）且至少发出满 30 分钟；
   * 刚发不满 30 分钟的早期估算只放在悬停卡片里，避免刚发 10 分钟误打爆款标。
   * 回复不显示：基线只用原创和引用算，回复的浏览天然低，拿来比只会是一串 0.1×。
   */
  function decorateMultiple(article: Element, postId: string | undefined, handle: string) {
    const existing = article.querySelector<HTMLElement>(`[${MULTIPLE_ATTR}]`);
    const profile = enabled ? deps.profileBaseline?.() : null;
    const found =
      profile && postId && profile.handle === handle ? store.insight(postId, now()) : null;
    const result =
      profile && found && (found.ageHours === undefined || found.ageHours >= MULTIPLE_MIN_AGE_HOURS)
        ? statMultiple(found, profile.baseline)
        : null;
    const slot = result && result.value >= MULTIPLE_MIN ? velocitySlot(article) : null;
    if (!result || !slot) {
      existing?.remove();
      return;
    }
    const rightBadge = article.querySelector<HTMLElement>(
      `[${VELOCITY_ATTR}], [${INSIGHT_TRIGGER_ATTR}]`,
    );
    const before =
      rightBadge && rightBadge.parentElement === slot.parent ? rightBadge : slot.before;
    let element = existing;
    if (!element || element.parentElement !== slot.parent || element.nextSibling !== before) {
      element?.remove();
      element = document.createElement('span');
      element.className = MULTIPLE_CLASS;
      slot.parent.insertBefore(element, before);
    }
    setAttr(element, MULTIPLE_ATTR, postId!);
    setAttr(element, LEVEL_ATTR, result.value >= OUTLIER_MULTIPLE ? 'outlier' : 'normal');
    setAttr(element, PLACE_ATTR, slot.place);
    setText(element, formatMultiple(result.value, result.estimated));
  }

  function decorateTier(article: Element, handle: string) {
    const nameArea = findTweetAuthorArea(article);
    const existing = nameArea?.querySelector<HTMLElement>(`[${TIER_ATTR}]`);
    const author = enabled ? store.author(handle) : undefined;
    const tier = accountTier(author?.followers);
    const row = nameArea ? findAuthorMetaRow(nameArea) : null;
    // 主页资料卡已经写着粉丝数，帖子行上再重复一遍只会挤占 X 的元数据行。
    const onOwnerProfile = profileFromPath(location.pathname)?.handle === handle;
    if (!author || tier === null || author.followers === undefined || !row || onOwnerProfile) {
      existing?.remove();
      return;
    }
    const aiMark = row.querySelector(':scope > .fs-ai-mark');
    let element = existing;
    if (!element || element.parentElement !== row) {
      element?.remove();
      element = document.createElement('span');
      element.className = TIER_CLASS;
      const count = document.createElement('span');
      count.className = 'fs-tier-count';
      element.append(count);
      if (aiMark) row.insertBefore(element, aiMark);
      else row.appendChild(element);
    } else if (
      aiMark &&
      aiMark.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING
    ) {
      row.insertBefore(element, aiMark);
    }
    setAttr(element, TIER_ATTR, handle);
    setAttr(element, TIER_LEVEL_ATTR, String(tier));
    // 量级用这一行的次要文字色（X 把它写在行内 style 上，亮暗主题各不相同）。
    // 只读行内样式，不触发重排；找不到时用样式表里的默认灰。
    const secondary = row.querySelector<HTMLElement>('[style*="color"]')?.style.color ?? '';
    if (element.style.color !== secondary) element.style.color = secondary;
    const iconName = TIER_ICONS[tier];
    const icon = element.querySelector('svg');
    if (icon?.getAttribute('data-fs-icon') !== iconName) {
      const next = createIcon(iconName, 13);
      if (icon) icon.replaceWith(next);
      else element.prepend(next);
    }
    setText(element.querySelector('.fs-tier-count')!, compact(author.followers));
  }

  /**
   * 动作栏原位恢复并增强曝光量：
   * 2026-12 X 开启 responsive_web_grok_replaces_view_count_enabled 后隐藏了时间线曝光量，
   * 当动作栏缺失原生曝光、且 GraphQL 已有 views 时，在「喜欢」右侧补回原位曝光数（悬停看快报，点击看洞察）。
   */
  function decorateViews(article: Element, postId: string | undefined) {
    const existing = article.querySelector<HTMLElement>(`[${VIEWS_ATTR}]`);
    const insight = viewsEnabled && postId ? store.insight(postId, now()) : null;
    const actionGroup =
      insight && insight.views !== undefined ? findTweetActionGroup(article) : null;
    if (
      !insight ||
      insight.views === undefined ||
      !postId ||
      !actionGroup ||
      hasNativeViews(article, actionGroup, postId)
    ) {
      existing?.remove();
      return;
    }

    const before = viewsAnchorInGroup(actionGroup);
    let slot = existing;
    const alreadyInPlace =
      slot !== null &&
      slot.parentElement === actionGroup &&
      (slot === before || slot.nextSibling === before);
    if (!slot || !alreadyInPlace) {
      slot?.remove();
      slot = document.createElement('div');
      slot.className = VIEWS_CLASS;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'fs-views-btn';
      const ico = document.createElement('span');
      ico.className = 'fs-views-ico';
      ico.setAttribute('aria-hidden', 'true');
      const viewsIcon = createIcon('views', VIEWS_ICON_SIZE);
      // 与 X 动作栏其它图标及 action-slot 保持同粗细，避免 2.25 显得偏粗
      viewsIcon.setAttribute('stroke-width', '1.8');
      ico.appendChild(viewsIcon);
      const count = document.createElement('span');
      count.className = 'fs-views-count';
      button.append(ico, count);
      slot.appendChild(button);
      actionGroup.insertBefore(slot, before);
    }

    const prevPostId = slot.getAttribute(VIEWS_ATTR);
    const prevRaw = Number(slot.getAttribute(VIEWS_RAW_ATTR) ?? 'NaN');
    const nextRaw = Math.round(insight.views);
    const tier = viewsTierOf(insight);
    const layout = actionGroup.querySelector(tweetSelectors.engagementAction) ? 'xweb' : 'rweb';
    const language = getLanguage();
    const exact = nextRaw.toLocaleString(localeOf(language));

    setAttr(slot, VIEWS_ATTR, postId);
    setAttr(slot, VIEWS_TIER_ATTR, tier);
    setAttr(slot, VIEWS_LAYOUT_ATTR, layout);
    setAttr(slot, VIEWS_RAW_ATTR, String(nextRaw));

    const button = slot.querySelector<HTMLButtonElement>('.fs-views-btn');
    if (button) setAttr(button, 'aria-label', INSIGHT_COPY[language].viewsAria(exact));

    const countEl = slot.querySelector<HTMLElement>('.fs-views-count');
    if (countEl) {
      const nextText = compact(nextRaw);
      const changed = countEl.textContent !== nextText;
      if (changed) countEl.textContent = nextText;
      // 同一条帖子实测曝光上涨时用 WAAPI 轻柔微闪一次，不触发强制同步回流
      if (prevPostId === postId && Number.isFinite(prevRaw) && nextRaw > prevRaw) {
        triggerViewsBump(countEl);
      }
    }
  }

  /** 扫描路径与刷新路径共用：按当前 postId / handle 重算装饰。 */
  function decorate(article: Element, item: DecorateItem): void {
    const handle = item.author.handle.toLowerCase();
    decorateVelocity(article, item.postId);
    decorateViews(article, item.postId);
    decorateMultiple(article, item.postId, handle);
    decorateTier(article, handle);
    if (article.querySelector(INSIGHT_DECORATION_SELECTOR)) watchSize(article);
    deps.onArticle?.(article);
  }

  function refreshAll(): void {
    pruneObserved();
    for (const article of document.querySelectorAll(tweetSelectors.article)) {
      if (!article.isConnected) continue;
      const item = extractTweetIdentity(article);
      if (item) decorate(article, item);
    }
    deps.onRefreshed?.();
  }

  /** 新指标到达后合并刷新：同一批 GraphQL 响应只刷一次屏幕上的推文。 */
  function scheduleRefresh(): void {
    if (refreshTimer !== undefined) return;
    refreshTimer = window.setTimeout(() => {
      refreshTimer = undefined;
      refreshAll();
    }, REFRESH_DEBOUNCE_MS);
  }

  function onDocumentClick(event: MouseEvent): void {
    if (!deps.onOpenPostInsight) return;
    const hit = resolvePostInsightTrigger(event.target);
    if (!hit) return;
    event.preventDefault();
    event.stopPropagation();
    hovercard.hide();
    deps.onOpenPostInsight(hit);
  }

  function onDocumentKeyDown(event: KeyboardEvent): void {
    if (!deps.onOpenPostInsight) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const hit = resolvePostInsightTrigger(event.target);
    if (!hit) return;
    event.preventDefault();
    event.stopPropagation();
    hovercard.hide();
    deps.onOpenPostInsight(hit);
  }

  let interactionListening = false;

  function listenHover(): void {
    hovercard.listen();
    if (interactionListening) return;
    interactionListening = true;
    document.addEventListener('click', onDocumentClick, true);
    document.addEventListener('keydown', onDocumentKeyDown, true);
  }

  function clearBySelector(selector: string): void {
    hovercard.hide();
    for (const element of document.querySelectorAll(selector)) {
      element.remove();
    }
  }

  function clearAll(): void {
    clearBySelector(INSIGHT_DECORATION_SELECTOR);
  }

  function setEnabled(next: boolean): void {
    if (enabled === next) return;
    enabled = next;
    if (enabled) refreshAll();
    else
      clearBySelector(
        `.${VELOCITY_CLASS}, .${INSIGHT_TRIGGER_CLASS}, .${TIER_CLASS}, .${MULTIPLE_CLASS}`,
      );
  }

  function setViewsEnabled(next: boolean): void {
    if (viewsEnabled === next) return;
    viewsEnabled = next;
    if (viewsEnabled) refreshAll();
    else clearBySelector(`.${VIEWS_CLASS}`);
  }

  function dispose(): void {
    if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
    refreshTimer = undefined;
    sizeObserver?.disconnect();
    observed.clear();
    hovercard.unlisten();
    if (interactionListening) {
      interactionListening = false;
      document.removeEventListener('click', onDocumentClick, true);
      document.removeEventListener('keydown', onDocumentKeyDown, true);
    }
  }

  return {
    decorate,
    refreshAll,
    scheduleRefresh,
    clearAll,
    setEnabled,
    setViewsEnabled,
    dispose,
    listenHover,
    hideHover: hovercard.hide,
  };
}

export type InsightDecorations = ReturnType<typeof createInsightDecorations>;
