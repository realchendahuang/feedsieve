/**
 * 原生无损截图 DOM 预处理与元数据采集：
 * - `prepareDomForCapture`：临时注入样式隐藏 X 吸顶/悬浮干扰与 FeedSieve 自注入元素、
 *   无缝隐藏排除评论、纯净去痕（caret/Grok/翻译评价行/点赞收藏高亮柔化）、自动展开长推「显示更多」、
 *   等待目标区图片解码完成，并返回 100% 幂等的 `restore()` 还原函数。
 * - `collectCaptureMetadata`：提取每条推文的 `ArticleBreak[]` 与非主帖作者回复的 `AnonymizeZone[]`
 *   （相对原始拼接图左上角的 CSS 逻辑像素坐标）。
 */

import {
  extractTweetIdentity,
  findTweetActionGroup,
  findTweetAvatarContainer,
  findTweetIdentityBlock,
  findTweetMenuButton,
  layoutSelectors,
  tweetSelectors,
} from '@feedsieve/x-adapter';
import type { AnonymizeZone, ArticleBreak } from './types';

export const SHOT_PREP_STYLE_ID = 'feedsieve-tweet-shot-prep-style';
export const SHOT_UI_ATTR = 'data-fs-shot-ui';
const HIDDEN_CHROME_ATTR = 'data-fs-shot-hidden-chrome';
const EXCLUDED_ATTR = 'data-fs-shot-excluded';
const CLEAN_HIDDEN_ATTR = 'data-fs-shot-clean-hidden';
const CLEAN_TARGET_ATTR = 'data-fs-shot-target';

const DEFAULT_IMAGE_WAIT_MS = 2_500;
const DEFAULT_EXPAND_WAIT_MS = 280;

const SHOW_MORE_SELECTOR = tweetSelectors.showMoreLink;
const SHOW_MORE_TEXT_RE = /^(?:显示更多|顯示更多|show more|もっと見る)$/i;
const EMBEDDED_QUOTE_SELECTOR = '[data-slot="embedded-tweet-frame"], [data-testid="quoteTweet"]';

const TRANSLATION_NOISE_RE =
  /^(?:评价此翻译|显示原文|显示翻译|翻译帖子|由\s*.+\s*翻译|rate this translation|show original|show translation|translate post|translated from\b)/i;

const FEEDSIEVE_INJECTED_SELECTORS = [
  '[data-fs-action]',
  '[data-fs-manual-action]',
  '[data-fs-views]',
  '[data-fs-card-toast]',
  '[data-fs-share-item]',
  '[data-fs-tweet-shot]',
  `[${SHOT_UI_ATTR}]`,
  '.fs-views',
  '.fs-velocity',
  '.fs-insight-trigger',
  '.fs-badge',
  '.fs-multiple',
  '.fs-toast',
  '.fs-hovercard',
  '.fs-note-chip',
  '.fs-note-pill',
  '.fs-note-popover',
  '.fs-crm-alias',
  '.fs-crm-prev',
  '.fs-crm-note-btn',
  '.fs-post-insight',
  '.fs-profile-line',
  '.fs-profile-crm',
  '.fs-search-trigger',
  '.fs-fill-stop',
];

const X_CHROME_HIDE_SELECTORS = [
  'header[role="banner"]',
  '[data-testid="sidebarColumn"]',
  '[data-testid="BottomBar"]',
  '[data-testid="DMDrawer"]',
  '[data-testid="GrokDrawer"]',
  '[data-testid="toast"]',
  '[data-testid="Dropdown"]',
  '[data-slot="xds-menu-content"]',
  layoutSelectors.stickyHeader,
  layoutSelectors.floatingDock,
  layoutSelectors.portal,
  '[data-testid="primaryColumn"] [style*="position: sticky"]',
  '[data-testid="primaryColumn"] [style*="position:sticky"]',
  'main [style*="position: sticky"]',
  'main [style*="position:sticky"]',
  `[${HIDDEN_CHROME_ATTR}="1"]`,
];

export interface PrepareDomForCaptureOptions {
  excludedArticles?: readonly Element[];
  cleanMode?: boolean;
  autoExpandMore?: boolean;
  imageWaitTimeoutMs?: number;
  expandWaitMs?: number;
  doc?: Document;
}

export interface PreparedDomCapture {
  /** 幂等还原函数，必须放进 `try/finally` 确保页面 100% 恢复原状 */
  restore(): void;
  /** 自动展开的「显示更多」链接数量 */
  expandedCount: number;
}

function buildPrepStylesheet(cleanMode: boolean): string {
  const blocks: string[] = [
    // 隐藏页面滚动条并禁用平滑滚动，防止截屏边缘出现滚动条或滚屏动画未落位
    `html, body { scrollbar-width: none !important; scroll-behavior: auto !important; }
     html::-webkit-scrollbar, body::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }`,
    // 用 visibility: hidden 隐藏 X 吸顶栏/悬浮栏/侧栏，避免触发页面重排导致滚屏位移
    `${X_CHROME_HIDE_SELECTORS.join(', ')} { visibility: hidden !important; opacity: 0 !important; pointer-events: none !important; }`,
    // 隐藏 FeedSieve 自身注入的所有动作按钮、曝光量、热帖胶囊、气泡等
    `${FEEDSIEVE_INJECTED_SELECTORS.join(', ')} { display: none !important; }`,
    // 隐藏用户手动踢除的废楼，使保留评论无缝贴合
    `[${EXCLUDED_ATTR}="1"] { display: none !important; }`,
  ];

  if (cleanMode) {
    blocks.push(
      // 隐藏右上角 caret、Grok 解释按钮及 JS 精准标记出的新版 caret/翻译评价/显示原文行
      `[${CLEAN_TARGET_ATTR}="1"] [data-testid="caret"],
       [${CLEAN_TARGET_ATTR}="1"] button[aria-label*="Grok" i],
       [${CLEAN_TARGET_ATTR}="1"] button[aria-label*="解释这个帖子"],
       [${CLEAN_TARGET_ATTR}="1"] button[aria-label*="Explain this post" i],
       [${CLEAN_TARGET_ATTR}="1"] [data-testid*="grok" i],
       [${CLEAN_HIDDEN_ATTR}="1"] { display: none !important; }`,
      // 柔化/中性化用户本人的已点赞红心、已收藏高亮、已转推高亮（兼容旧版 testid 与 2026-12 x-web aria-pressed="true"）
      `[${CLEAN_TARGET_ATTR}="1"] [data-testid="unlike"],
       [${CLEAN_TARGET_ATTR}="1"] [data-engagement-action="unlike"],
       [${CLEAN_TARGET_ATTR}="1"] [data-engagement-action="like"] button[aria-pressed="true"],
       [${CLEAN_TARGET_ATTR}="1"] button[data-engagement-action="like"][aria-pressed="true"],
       [${CLEAN_TARGET_ATTR}="1"] [data-testid="removeBookmark"],
       [${CLEAN_TARGET_ATTR}="1"] [data-engagement-action="removeBookmark"],
       [${CLEAN_TARGET_ATTR}="1"] [data-engagement-action="bookmark"] button[aria-pressed="true"],
       [${CLEAN_TARGET_ATTR}="1"] button[data-engagement-action="bookmark"][aria-pressed="true"],
       [${CLEAN_TARGET_ATTR}="1"] [data-testid="unretweet"],
       [${CLEAN_TARGET_ATTR}="1"] [data-engagement-action="unretweet"],
       [${CLEAN_TARGET_ATTR}="1"] [data-engagement-action="retweet"] button[aria-pressed="true"],
       [${CLEAN_TARGET_ATTR}="1"] button[data-engagement-action="retweet"][aria-pressed="true"] {
         filter: grayscale(1) saturate(0) opacity(0.76) !important;
       }`,
    );
  }

  return blocks.join('\n');
}

function isInsideEmbeddedQuote(node: Element, article: Element): boolean {
  for (let cur: Element | null = node; cur && cur !== article; cur = cur.parentElement) {
    if (cur.tagName === 'ARTICLE') return true;
    if (cur.matches(EMBEDDED_QUOTE_SELECTOR)) return true;
  }
  return false;
}

function containsAny(container: Element, targets: readonly Element[]): boolean {
  return targets.some((target) => container === target || container.contains(target));
}

function isInsideAny(node: Element, targets: readonly Element[]): boolean {
  return targets.some((target) => target === node || target.contains(node));
}

/** 扫描计算样式为 sticky / fixed 的 X 页面悬浮条及 2026-12 侧栏壳层（绝不触碰目标推文或其祖先容器）。 */
function markStickyAndFixedChrome(doc: Document, targets: readonly Element[]): Element[] {
  const marked: Element[] = [];
  const win = doc.defaultView ?? globalThis.window;

  const markNode = (el: Element): void => {
    if (el.hasAttribute(HIDDEN_CHROME_ATTR) || el.hasAttribute(SHOT_UI_ATTR)) return;
    if (containsAny(el, targets) || isInsideAny(el, targets)) return;
    el.setAttribute(HIDDEN_CHROME_ATTR, '1');
    marked.push(el);
  };

  // 2026-12 x-web 右侧栏 <aside> 与主栏外左侧导航 <nav>（无 data-testid）
  for (const el of doc.querySelectorAll('aside, nav')) {
    if (el.closest('main, [data-testid="primaryColumn"]')) continue;
    markNode(el);
  }

  if (!win || typeof win.getComputedStyle !== 'function') return marked;

  const candidates = new Set<Element>();
  for (const primary of doc.querySelectorAll(layoutSelectors.primaryColumn)) {
    for (const el of primary.querySelectorAll('div, header, nav, aside')) {
      candidates.add(el);
    }
  }
  for (const el of doc.querySelectorAll(
    'body > div, #layers > div, [role="banner"], [role="region"], header',
  )) {
    candidates.add(el);
  }

  for (const el of candidates) {
    if (el.hasAttribute(HIDDEN_CHROME_ATTR) || el.hasAttribute(SHOT_UI_ATTR)) continue;
    if (containsAny(el, targets) || isInsideAny(el, targets)) continue;
    const style = win.getComputedStyle(el);
    if (style.position === 'sticky' || style.position === 'fixed') {
      markNode(el);
    }
  }
  return marked;
}

/** 标记纯净去痕需要隐藏的新版右上角 caret 按钮、翻译评价行与显示原文按钮。 */
function markCleanModeNoise(targets: readonly Element[]): Element[] {
  const marked: Element[] = [];
  for (const article of targets) {
    const actionGroup = findTweetActionGroup(article);

    // 精准标记本帖右上角 `···` 菜单按钮（零互动推文下不会误伤底部分享按钮）
    const caret = findTweetMenuButton(article);
    if (caret && !caret.hasAttribute(CLEAN_HIDDEN_ATTR)) {
      caret.setAttribute(CLEAN_HIDDEN_ATTR, '1');
      marked.push(caret);
    }

    for (const el of article.querySelectorAll('button, [role="button"], span, div')) {
      if (el.hasAttribute(CLEAN_HIDDEN_ATTR)) continue;
      if (el.closest(tweetSelectors.text)) continue;
      if (isInsideEmbeddedQuote(el, article)) continue;
      // 仅匹配短叶子控件，避免误伤整条推文外壳
      if (el.children.length > 3) continue;
      const text = (el.textContent ?? '').trim();
      if (!text || text.length > 48) continue;
      if (!TRANSLATION_NOISE_RE.test(text)) continue;

      // 优先隐藏外层独立按钮或单行容器（保证不藏掉正文或动作栏）
      const button = el.closest('button, [role="button"]');
      const targetNode =
        button &&
        article.contains(button) &&
        !button.closest(tweetSelectors.actionGroup) &&
        (!actionGroup || !actionGroup.contains(button))
          ? button
          : el;
      if (
        targetNode === article ||
        targetNode.contains(article) ||
        targetNode.querySelector(tweetSelectors.text) ||
        targetNode.querySelector(tweetSelectors.actionGroup) ||
        (actionGroup && (targetNode.contains(actionGroup) || actionGroup.contains(targetNode)))
      ) {
        continue;
      }
      if (!targetNode.hasAttribute(CLEAN_HIDDEN_ATTR)) {
        targetNode.setAttribute(CLEAN_HIDDEN_ATTR, '1');
        marked.push(targetNode);
      }
    }
  }
  return marked;
}

/** 标记用户手动排除的评论节点（若外层 timelineCell 仅包含该条评论且非绝对定位虚拟项，则一并隐藏以消除空缝）。 */
function markExcludedArticles(
  excluded: readonly Element[],
  keptTargets: readonly Element[],
  doc: Document,
): Element[] {
  const marked: Element[] = [];
  const win = doc.defaultView ?? globalThis.window;
  for (const article of excluded) {
    if (keptTargets.includes(article)) continue;
    const cell = article.closest(tweetSelectors.timelineCell);
    const shouldHideCell =
      cell !== null &&
      !containsAny(cell, keptTargets) &&
      cell.querySelectorAll('article').length <= 1 &&
      (!win || win.getComputedStyle(cell).position !== 'absolute');
    const node = shouldHideCell ? cell : article;
    if (!node.hasAttribute(EXCLUDED_ATTR)) {
      node.setAttribute(EXCLUDED_ATTR, '1');
      marked.push(node);
    }
  }
  return marked;
}

/** 点击目标推文内的「显示更多」按钮并短暂等待 DOM 展开（兼容旧版 testid 与 2026-12 无 testid 文本按钮）。 */
async function expandShowMoreLinks(
  targets: readonly Element[],
  waitMs: number,
  doc: Document,
): Promise<number> {
  const buttons: HTMLElement[] = [];
  const seen = new Set<HTMLElement>();
  for (const article of targets) {
    const actionGroup = findTweetActionGroup(article);
    const pushBtn = (btn: HTMLElement): void => {
      if (seen.has(btn)) return;
      if (isInsideEmbeddedQuote(btn, article)) return;
      if (btn.closest(tweetSelectors.actionGroup) || actionGroup?.contains(btn)) return;
      seen.add(btn);
      buttons.push(btn);
    };

    for (const btn of article.querySelectorAll<HTMLElement>(SHOW_MORE_SELECTOR)) {
      pushBtn(btn);
    }
    for (const btn of article.querySelectorAll<HTMLElement>('button, a[role="button"]')) {
      if (seen.has(btn)) continue;
      const text = (btn.textContent ?? '').trim();
      if (!SHOW_MORE_TEXT_RE.test(text)) continue;
      pushBtn(btn);
    }
  }
  if (buttons.length === 0) return 0;

  for (const btn of buttons) {
    btn.click();
  }

  if (waitMs <= 0) return buttons.length;

  await new Promise<void>((resolve) => {
    let settled = false;
    let observer: MutationObserver | null = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      observer?.disconnect();
      globalThis.clearTimeout(timer);
      resolve();
    };
    const timer = globalThis.setTimeout(finish, waitMs);
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        const stillHasLink = buttons.some((btn) => btn.isConnected && doc.contains(btn));
        if (!stillHasLink) {
          // 链接消失后给浏览器一帧回流稳定
          globalThis.setTimeout(finish, 32);
        }
      });
      for (const article of targets) {
        observer.observe(article, { childList: true, subtree: true });
      }
    }
  });

  return buttons.length;
}

function waitForSingleImage(img: HTMLImageElement): Promise<void> {
  if (img.complete) {
    if (img.naturalWidth > 0 && typeof img.decode === 'function') {
      return img.decode().catch(() => undefined);
    }
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const done = () => {
      img.removeEventListener('load', done);
      img.removeEventListener('error', done);
      if (img.naturalWidth > 0 && typeof img.decode === 'function') {
        void img.decode().then(resolve, resolve);
      } else {
        resolve();
      }
    };
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', done, { once: true });
  });
}

/** 等待目标推文区域内全部可见 `<img>` 加载与解码完毕，超时后安全放行避免死等。 */
export async function waitForTargetImages(
  targets: readonly Element[],
  timeoutMs = DEFAULT_IMAGE_WAIT_MS,
): Promise<void> {
  const imgs: HTMLImageElement[] = [];
  const seen = new Set<HTMLImageElement>();
  for (const target of targets) {
    for (const img of target.querySelectorAll<HTMLImageElement>('img')) {
      if (seen.has(img)) continue;
      const src = img.currentSrc || img.getAttribute('src') || '';
      if (!src) continue;
      seen.add(img);
      imgs.push(img);
    }
  }
  if (imgs.length === 0) return;

  let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
  const timeoutPromise = new Promise<void>((resolve) => {
    timer = globalThis.setTimeout(resolve, Math.max(0, timeoutMs));
  });

  try {
    await Promise.race([Promise.allSettled(imgs.map(waitForSingleImage)), timeoutPromise]);
  } finally {
    if (timer !== undefined) globalThis.clearTimeout(timer);
  }
}

/**
 * 截图前预处理页面 DOM，返回幂等 `restore()` 还原函数。
 * 如预处理中途抛错会自动先执行 `restore()`，绝不残留临时样式或属性。
 */
export async function prepareDomForCapture(
  targets: readonly Element[],
  options?: PrepareDomForCaptureOptions,
): Promise<PreparedDomCapture> {
  const doc = options?.doc ?? document;
  const cleanMode = options?.cleanMode ?? true;
  const autoExpandMore = options?.autoExpandMore ?? true;
  const imageWaitTimeoutMs = options?.imageWaitTimeoutMs ?? DEFAULT_IMAGE_WAIT_MS;
  const expandWaitMs = options?.expandWaitMs ?? DEFAULT_EXPAND_WAIT_MS;
  const excludedArticles = options?.excludedArticles ?? [];

  const targetMarks: Element[] = [];
  const chromeMarks: Element[] = [];
  const excludedMarks: Element[] = [];
  const cleanMarks: Element[] = [];
  let styleEl: HTMLStyleElement | null = null;
  let restored = false;

  const restore = (): void => {
    if (restored) return;
    restored = true;
    styleEl?.remove();
    styleEl = null;
    for (const el of targetMarks) el.removeAttribute(CLEAN_TARGET_ATTR);
    for (const el of chromeMarks) el.removeAttribute(HIDDEN_CHROME_ATTR);
    for (const el of excludedMarks) el.removeAttribute(EXCLUDED_ATTR);
    for (const el of cleanMarks) el.removeAttribute(CLEAN_HIDDEN_ATTR);
    targetMarks.length = 0;
    chromeMarks.length = 0;
    excludedMarks.length = 0;
    cleanMarks.length = 0;
  };

  try {
    // 1. 先展开「显示更多」，再做纯净标记与图片等待
    let expandedCount = 0;
    if (autoExpandMore && targets.length > 0) {
      expandedCount = await expandShowMoreLinks(targets, expandWaitMs, doc);
    }

    // 2. 标记目标推文、吸顶干扰元素、排除楼层与纯净去痕噪音
    for (const target of targets) {
      target.setAttribute(CLEAN_TARGET_ATTR, '1');
      targetMarks.push(target);
    }
    chromeMarks.push(...markStickyAndFixedChrome(doc, targets));
    if (excludedArticles.length > 0) {
      excludedMarks.push(...markExcludedArticles(excludedArticles, targets, doc));
    }
    if (cleanMode) {
      cleanMarks.push(...markCleanModeNoise(targets));
    }

    // 3. 注入临时样式表
    doc.getElementById(SHOT_PREP_STYLE_ID)?.remove();
    styleEl = doc.createElement('style');
    styleEl.id = SHOT_PREP_STYLE_ID;
    styleEl.textContent = buildPrepStylesheet(cleanMode);
    (doc.head ?? doc.documentElement).appendChild(styleEl);

    // 4. 等待目标区图片加载与解码
    await waitForTargetImages(targets, imageWaitTimeoutMs);

    return { restore, expandedCount };
  } catch (error) {
    restore();
    throw error;
  }
}

function normalizeHandle(raw: string | undefined): string {
  return (raw ?? '').trim().replace(/^@+/, '').toLowerCase();
}

function snapCssCoord(value: number, dpr: number): number {
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return Math.round(value * safeDpr) / safeDpr;
}

function findOwnAvatarElement(article: Element): Element | null {
  return findTweetAvatarContainer(article);
}

function findOwnIdentityElement(article: Element): Element | null {
  return findTweetIdentityBlock(article);
}

export interface CollectSingleArticleMetadataInput {
  article: Element;
  index: number;
  focalHandle: string;
  baseTop: number;
  baseLeft: number;
  dpr: number;
  focalArticle?: Element | null;
  focalPostId?: string;
  /** 默认 true；多屏采集在叠加 frameOffset 前可传 false 保留精确负偏移 */
  clampToZero?: boolean;
}

/** 采集单条 `article` 在原始拼接图中的纵向断点与（若为非主帖作者回复）打码区域。 */
export function collectSingleArticleMetadata(input: CollectSingleArticleMetadataInput): {
  articleBreak: ArticleBreak;
  anonymizeZones: AnonymizeZone[];
} {
  const { article, index, baseTop, baseLeft, dpr } = input;
  const clamp = input.clampToZero ?? true;
  const norm = (val: number) =>
    clamp ? Math.max(0, snapCssCoord(val, dpr)) : snapCssCoord(val, dpr);
  const normalizedFocal = normalizeHandle(input.focalHandle);
  const identity = extractTweetIdentity(article);
  const postId = identity?.postId;
  const authorHandle = normalizeHandle(identity?.author.handle);

  const isFocal =
    (input.focalArticle != null && article === input.focalArticle) ||
    (Boolean(input.focalPostId) && postId === input.focalPostId) ||
    (input.focalArticle == null && !input.focalPostId && index === 0);

  const isAuthor =
    isFocal ||
    (Boolean(normalizedFocal) && Boolean(authorHandle) && authorHandle === normalizedFocal);

  const rect = article.getBoundingClientRect();
  const top = norm(rect.top - baseTop);
  const bottom = Math.max(top, norm(rect.bottom - baseTop));

  const articleBreak: ArticleBreak = {
    index,
    ...(postId ? { postId } : {}),
    top,
    bottom,
    isFocal,
    isAuthor,
  };

  const anonymizeZones: AnonymizeZone[] = [];
  if (!isAuthor) {
    const avatarEl = findOwnAvatarElement(article);
    if (avatarEl) {
      const r = avatarEl.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        anonymizeZones.push({
          x: norm(r.left - baseLeft),
          y: norm(r.top - baseTop),
          width: snapCssCoord(r.width, dpr),
          height: snapCssCoord(r.height, dpr),
          kind: 'avatar',
        });
      }
    }

    const identityEl = findOwnIdentityElement(article);
    if (identityEl) {
      const r = identityEl.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        anonymizeZones.push({
          x: norm(r.left - baseLeft),
          y: norm(r.top - baseTop),
          width: snapCssCoord(r.width, dpr),
          height: snapCssCoord(r.height, dpr),
          kind: 'identity',
        });
      }
    }
  }

  return { articleBreak, anonymizeZones };
}

export interface CollectCaptureMetadataOptions {
  baseLeft?: number;
  focalArticle?: Element | null;
  focalPostId?: string;
}

/**
 * 批量提取目标推文相对截图左上角 `(baseLeft, baseTop)` 的 `ArticleBreak[]` 与 `AnonymizeZone[]`。
 * 所有坐标均为 CSS 逻辑像素，与 `types.ts` 契约一致。
 */
export function collectCaptureMetadata(
  targets: readonly Element[],
  focalHandle: string,
  baseTop: number,
  dpr: number,
  options?: CollectCaptureMetadataOptions,
): {
  articleBreaks: ArticleBreak[];
  anonymizeZones: AnonymizeZone[];
} {
  if (targets.length === 0) {
    return { articleBreaks: [], anonymizeZones: [] };
  }

  const baseLeft =
    options?.baseLeft ?? Math.min(...targets.map((el) => el.getBoundingClientRect().left));

  const articleBreaks: ArticleBreak[] = [];
  const anonymizeZones: AnonymizeZone[] = [];

  for (let i = 0; i < targets.length; i += 1) {
    const res = collectSingleArticleMetadata({
      article: targets[i]!,
      index: i,
      focalHandle,
      baseTop,
      baseLeft,
      dpr,
      focalArticle: options?.focalArticle,
      focalPostId: options?.focalPostId,
    });
    articleBreaks.push(res.articleBreak);
    anonymizeZones.push(...res.anonymizeZones);
  }

  return { articleBreaks, anonymizeZones };
}
