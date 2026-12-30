/**
 * 推文详情页「所见即所选」范围选择器（Shadow DOM 零侵入）：
 * - 收集当前详情页主帖及下方回复列表，默认高亮主帖；
 * - 鼠标移过任意回复时实时高亮 `[主帖 .. 悬停回复]` 整个区间；
 * - 每条被框选的非主帖回复右上角浮一个极简开关，支持单点踢除/恢复废楼；
 * - 顶部紧凑药丸栏提供「仅主帖」「主帖 + 作者串推」「截选中 N 条」「取消」，支持 Esc 取消；
 * - 点击某条回复或顶栏按钮立即 resolve 返回 `{ articles, excluded }`，取消返回 `null`。
 */

import { extractTweetIdentity, tweetSelectors } from '@feedsieve/x-adapter';
import { CONTENT_Z_INDEX, SHADOW_TONE_TOKENS_CSS } from '../content/tone-tokens';
import { SHOT_UI_ATTR } from './dom-prep';
import type { ShotPageTheme } from './types';

export interface TweetRangePickerOptions {
  focalArticle: Element;
  lang: 'zh' | 'en';
  pageTheme: ShotPageTheme;
  doc?: Document;
}

export interface TweetRangeSelection {
  articles: Element[];
  excluded: Element[];
}

interface PickerCopy {
  toolbarLabel: string;
  focalOnly: string;
  authorThread: string;
  captureSelected: (count: number) => string;
  cancel: string;
  excludeReply: string;
  restoreReply: string;
  excludedTag: string;
}

function getPickerCopy(lang: 'zh' | 'en'): PickerCopy {
  if (lang === 'zh') {
    return {
      toolbarLabel: '选择推文截图范围',
      focalOnly: '仅主帖',
      authorThread: '主帖 + 作者串推',
      captureSelected: (n) => `截选中 ${n} 条`,
      cancel: '取消',
      excludeReply: '踢除此回复',
      restoreReply: '恢复此回复',
      excludedTag: '已踢除',
    };
  }
  return {
    toolbarLabel: 'Select screenshot range',
    focalOnly: 'Post only',
    authorThread: 'Post + thread',
    captureSelected: (n) => `Capture ${n}`,
    cancel: 'Cancel',
    excludeReply: 'Exclude reply',
    restoreReply: 'Restore reply',
    excludedTag: 'Excluded',
  };
}

function normalizeHandle(raw: string | undefined): string {
  return (raw ?? '').trim().replace(/^@+/, '').toLowerCase();
}

const EMBEDDED_QUOTE_SELECTOR = '[data-slot="embedded-tweet-frame"]';

function isSelectableTweetArticle(el: Element): boolean {
  if (el.closest(EMBEDDED_QUOTE_SELECTOR)) return false;
  if (el.getAttribute('data-testid') === 'twitterArticleReadView') return false;
  // 排除 2026-12 转推外层 <article role="none"> 包装壳（内部含非引用 <article>）
  if (
    el.getAttribute('role') === 'none' &&
    [...el.querySelectorAll('article')].some((child) => !child.closest(EMBEDDED_QUOTE_SELECTOR))
  ) {
    return false;
  }
  return true;
}

/** 收集详情页主帖及其下方所有可见推文节点，并识别紧随主帖的同作者连续串推。 */
export function collectDetailThreadArticles(
  focalArticle: Element,
  doc: Document = document,
): { all: Element[]; authorThread: Element[] } {
  const matched = [...doc.querySelectorAll(tweetSelectors.article)];
  const candidates = matched.includes(focalArticle)
    ? matched
    : [...doc.querySelectorAll('article')].filter(isSelectableTweetArticle);

  const focalIdx = candidates.indexOf(focalArticle);
  const all = focalIdx >= 0 ? candidates.slice(focalIdx) : [focalArticle];

  const focalHandle = normalizeHandle(extractTweetIdentity(focalArticle)?.author.handle);
  const authorThread: Element[] = [focalArticle];
  if (focalHandle) {
    for (let i = 1; i < all.length; i += 1) {
      const candidate = all[i]!;
      const handle = normalizeHandle(extractTweetIdentity(candidate)?.author.handle);
      if (handle === focalHandle) {
        authorThread.push(candidate);
      } else {
        break;
      }
    }
  }

  return { all, authorThread };
}

const PICKER_STYLES = `
${SHADOW_TONE_TOKENS_CSS}

:host {
  all: initial;
  position: fixed;
  inset: 0;
  z-index: ${CONTENT_Z_INDEX.floating};
  pointer-events: none;
  font-family: var(--fs-tone-sans);
  color: var(--fs-tone-ink);
  -webkit-font-smoothing: antialiased;
}

*, *::before, *::after {
  box-sizing: border-box;
}

.fs-picker-frames {
  position: fixed;
  inset: 0;
  pointer-events: none;
}

.fs-picker-box {
  position: fixed;
  border-radius: var(--fs-tone-radius-md);
  border: 2px solid var(--fs-tone-accent);
  background: var(--fs-tone-selected);
  pointer-events: none;
  transition:
    background-color var(--fs-tone-dur-micro) var(--fs-tone-ease),
    border-color var(--fs-tone-dur-micro) var(--fs-tone-ease),
    opacity var(--fs-tone-dur-micro) var(--fs-tone-ease);
}

.fs-picker-box[data-excluded='true'] {
  border-style: dashed;
  border-color: var(--fs-tone-border-strong);
  background: var(--fs-tone-recessed);
  opacity: 0.72;
}

.fs-picker-toggle {
  position: fixed;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border-radius: var(--fs-tone-radius-pill);
  border: 1px solid var(--fs-tone-border-strong);
  background: var(--fs-tone-surface);
  color: var(--fs-tone-ink-secondary);
  font-family: var(--fs-tone-sans);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  box-shadow: var(--fs-tone-shadow-card);
  transition:
    background-color var(--fs-tone-dur-micro) var(--fs-tone-ease),
    color var(--fs-tone-dur-micro) var(--fs-tone-ease),
    border-color var(--fs-tone-dur-micro) var(--fs-tone-ease);
}

.fs-picker-toggle:hover {
  background: var(--fs-tone-danger-soft);
  border-color: var(--fs-tone-danger-border);
  color: var(--fs-tone-danger-ink);
}

.fs-picker-toggle[data-excluded='true'] {
  background: var(--fs-tone-surface);
  border-color: var(--fs-tone-accent-border);
  color: var(--fs-tone-accent-ink);
}

.fs-picker-toggle[data-excluded='true']:hover {
  background: var(--fs-tone-accent-soft);
}

.fs-picker-toggle:focus-visible {
  outline: none;
  box-shadow: var(--fs-tone-focus);
}

.fs-picker-bar-wrap {
  position: fixed;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  z-index: ${CONTENT_Z_INDEX.modal};
  pointer-events: auto;
  max-width: calc(100vw - 24px);
}

.fs-picker-bar {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: var(--fs-tone-radius-pill);
  border: 1px solid var(--fs-tone-border-strong);
  background: var(--fs-tone-surface);
  box-shadow: var(--fs-tone-glass-shadow);
  flex-wrap: wrap;
}

.fs-picker-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  padding: 0 12px;
  border-radius: var(--fs-tone-radius-pill);
  border: 1px solid transparent;
  background: transparent;
  color: var(--fs-tone-ink);
  font-family: var(--fs-tone-sans);
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition:
    background-color var(--fs-tone-dur-control) var(--fs-tone-ease),
    color var(--fs-tone-dur-control) var(--fs-tone-ease),
    border-color var(--fs-tone-dur-control) var(--fs-tone-ease);
}

.fs-picker-btn:hover:not(:disabled) {
  background: var(--fs-tone-hover);
}

.fs-picker-btn:active:not(:disabled) {
  background: var(--fs-tone-active);
}

.fs-picker-btn:disabled {
  color: var(--fs-tone-ink-faint);
  cursor: not-allowed;
}

.fs-picker-btn:focus-visible {
  outline: none;
  box-shadow: var(--fs-tone-focus);
}

.fs-picker-btn[data-variant='primary'] {
  background: var(--fs-tone-accent-solid);
  color: var(--fs-tone-on-accent);
  font-weight: 600;
}

.fs-picker-btn[data-variant='primary']:hover:not(:disabled) {
  background: var(--fs-tone-accent-hover);
}

.fs-picker-btn[data-variant='primary']:active:not(:disabled) {
  background: var(--fs-tone-accent-active);
}

.fs-picker-btn[data-variant='ghost'] {
  color: var(--fs-tone-ink-muted);
}

.fs-picker-sep {
  width: 1px;
  height: 16px;
  background: var(--fs-tone-border);
  flex: none;
}

@media (prefers-reduced-motion: reduce) {
  .fs-picker-box,
  .fs-picker-toggle,
  .fs-picker-btn {
    transition: none;
  }
}
`;

/** 打开详情页范围选择器；确认后返回 `{ articles, excluded }`，取消返回 `null`。 */
export function openTweetRangePicker(
  options: TweetRangePickerOptions,
): Promise<TweetRangeSelection | null> {
  const doc = options.doc ?? document;
  const win = doc.defaultView ?? globalThis.window;
  const copy = getPickerCopy(options.lang);
  const previousFocus = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;

  // 若已有未清理的选择器，先移除
  doc.querySelector(`[${SHOT_UI_ATTR}="picker"]`)?.remove();

  return new Promise<TweetRangeSelection | null>((resolve) => {
    let { all, authorThread } = collectDetailThreadArticles(options.focalArticle, doc);
    let lockedEndIndex = 0;
    let hoverEndIndex: number | null = null;
    const excludedSet = new Set<Element>();
    let settled = false;
    let rafId: number | null = null;

    const host = doc.createElement('div');
    host.setAttribute(SHOT_UI_ATTR, 'picker');
    host.setAttribute('data-theme', options.pageTheme);
    const shadow = host.attachShadow({ mode: 'open' });

    const styleEl = doc.createElement('style');
    styleEl.textContent = PICKER_STYLES;
    shadow.appendChild(styleEl);

    const framesLayer = doc.createElement('div');
    framesLayer.className = 'fs-picker-frames';
    shadow.appendChild(framesLayer);

    const barWrap = doc.createElement('div');
    barWrap.className = 'fs-picker-bar-wrap';

    const bar = doc.createElement('div');
    bar.className = 'fs-picker-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', copy.toolbarLabel);

    const focalBtn = doc.createElement('button');
    focalBtn.type = 'button';
    focalBtn.className = 'fs-picker-btn';
    focalBtn.setAttribute('data-action', 'focal-only');
    focalBtn.textContent = copy.focalOnly;

    const threadBtn = doc.createElement('button');
    threadBtn.type = 'button';
    threadBtn.className = 'fs-picker-btn';
    threadBtn.setAttribute('data-action', 'author-thread');
    threadBtn.textContent = copy.authorThread;
    threadBtn.disabled = authorThread.length <= 1;

    const sep = doc.createElement('span');
    sep.className = 'fs-picker-sep';
    sep.setAttribute('aria-hidden', 'true');

    const confirmBtn = doc.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'fs-picker-btn';
    confirmBtn.setAttribute('data-action', 'confirm');
    confirmBtn.setAttribute('data-variant', 'primary');

    const cancelBtn = doc.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'fs-picker-btn';
    cancelBtn.setAttribute('data-action', 'cancel');
    cancelBtn.setAttribute('data-variant', 'ghost');
    cancelBtn.textContent = copy.cancel;

    bar.append(focalBtn, threadBtn, sep, confirmBtn, cancelBtn);
    barWrap.appendChild(bar);
    shadow.appendChild(barWrap);
    (doc.body ?? doc.documentElement).appendChild(host);

    const getActiveEndIndex = (): number => {
      const maxIdx = Math.max(0, all.length - 1);
      const raw = hoverEndIndex !== null ? hoverEndIndex : lockedEndIndex;
      return Math.min(Math.max(0, raw), maxIdx);
    };

    const buildSelectionForRange = (endIdx: number): TweetRangeSelection => {
      const clamped = Math.min(Math.max(0, endIdx), Math.max(0, all.length - 1));
      const articles: Element[] = [];
      const excluded: Element[] = [];
      for (let i = 0; i <= clamped; i += 1) {
        const el = all[i]!;
        if (i === 0 || !excludedSet.has(el)) {
          articles.push(el);
        } else {
          excluded.push(el);
        }
      }
      return { articles, excluded };
    };

    const render = (): void => {
      if (settled) return;
      const activeEnd = getActiveEndIndex();
      const selection = buildSelectionForRange(activeEnd);
      confirmBtn.textContent = copy.captureSelected(selection.articles.length);
      threadBtn.disabled = authorThread.length <= 1;

      const fragment = doc.createDocumentFragment();
      const viewportH = win?.innerHeight || 900;
      const viewportW = win?.innerWidth || 1280;

      for (let i = 0; i <= activeEnd; i += 1) {
        const article = all[i]!;
        const rect = article.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        // 跳过完全在视口外的框
        if (rect.bottom < 0 || rect.top > viewportH) continue;

        const isExcluded = i > 0 && excludedSet.has(article);

        const box = doc.createElement('div');
        box.className = 'fs-picker-box';
        box.setAttribute('data-index', String(i));
        box.setAttribute('data-excluded', isExcluded ? 'true' : 'false');
        box.style.left = `${Math.max(0, rect.left)}px`;
        box.style.top = `${rect.top}px`;
        box.style.width = `${Math.min(rect.width, viewportW)}px`;
        box.style.height = `${rect.height}px`;
        fragment.appendChild(box);

        if (i > 0) {
          const toggle = doc.createElement('button');
          toggle.type = 'button';
          toggle.className = 'fs-picker-toggle';
          toggle.setAttribute('data-exclude-index', String(i));
          toggle.setAttribute('data-excluded', isExcluded ? 'true' : 'false');
          toggle.setAttribute('aria-label', isExcluded ? copy.restoreReply : copy.excludeReply);
          toggle.setAttribute('aria-pressed', isExcluded ? 'true' : 'false');
          toggle.textContent = isExcluded ? `+ ${copy.excludedTag}` : '×';
          const btnTop = Math.max(58, rect.top + 8);
          const btnRight = Math.max(8, viewportW - rect.right + 8);
          toggle.style.top = `${btnTop}px`;
          toggle.style.right = `${btnRight}px`;
          toggle.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (excludedSet.has(article)) {
              excludedSet.delete(article);
            } else {
              excludedSet.add(article);
            }
            // 用户操作踢除开关时锁定当前区间，避免移动鼠标去点顶栏确认时选区缩回
            lockedEndIndex = Math.max(lockedEndIndex, activeEnd, i);
            render();
          });
          fragment.appendChild(toggle);
        }
      }

      framesLayer.replaceChildren(fragment);
    };

    const scheduleRender = (): void => {
      if (settled || rafId !== null) return;
      if (typeof win?.requestAnimationFrame === 'function') {
        rafId = win.requestAnimationFrame(() => {
          rafId = null;
          render();
        });
      } else {
        render();
      }
    };

    const refreshArticles = (): void => {
      const next = collectDetailThreadArticles(options.focalArticle, doc);
      all = next.all;
      authorThread = next.authorThread;
      scheduleRender();
    };

    const isEventInsidePicker = (event: Event): boolean => {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      if (path.includes(host) || path.includes(shadow)) return true;
      const target = event.target;
      return target instanceof Node && (host.contains(target) || shadow.contains(target));
    };

    const findArticleIndexFromEvent = (event: Event): number => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return -1;
      let article: Element | null = target.closest('article');
      // 2026-12 x-web 引用卡内嵌独立 <article>，需要向上穿透到所属回复推文
      while (article && !isSelectableTweetArticle(article)) {
        article = article.parentElement?.closest('article') ?? null;
      }
      if (!article) return -1;
      const idx = all.indexOf(article);
      if (idx >= 0) return idx;
      // 可能是刚滚动出来的新楼层，刷新列表后再查一次
      const next = collectDetailThreadArticles(options.focalArticle, doc);
      all = next.all;
      authorThread = next.authorThread;
      return all.indexOf(article);
    };

    const onMouseMove = (event: MouseEvent): void => {
      if (settled) return;
      if (isEventInsidePicker(event)) return;
      const idx = findArticleIndexFromEvent(event);
      if (idx >= 0 && idx !== hoverEndIndex) {
        hoverEndIndex = idx;
        render();
      }
    };

    // 阻止在选区模式按下时触发 XDS `@base-ui/react` 菜单的 pointerdown 抢跑
    const onPointerDown = (event: PointerEvent): void => {
      if (settled) return;
      if (isEventInsidePicker(event)) return;
      if (findArticleIndexFromEvent(event) >= 0) {
        event.stopPropagation();
      }
    };

    const onDocumentClick = (event: MouseEvent): void => {
      if (settled) return;
      if (isEventInsidePicker(event)) return;
      const idx = findArticleIndexFromEvent(event);
      if (idx >= 0) {
        event.preventDefault();
        event.stopPropagation();
        finish(buildSelectionForRange(idx));
      }
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (settled) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(null);
      }
    };

    const cleanup = (): void => {
      if (rafId !== null && typeof win?.cancelAnimationFrame === 'function') {
        win.cancelAnimationFrame(rafId);
        rafId = null;
      }
      doc.removeEventListener('mousemove', onMouseMove, true);
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('click', onDocumentClick, true);
      doc.removeEventListener('keydown', onKeyDown, true);
      win?.removeEventListener('scroll', refreshArticles, true);
      win?.removeEventListener('resize', scheduleRender);
      host.remove();
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };

    const finish = (result: TweetRangeSelection | null): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    focalBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      finish({ articles: [options.focalArticle], excluded: [] });
    });

    threadBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (authorThread.length <= 1) return;
      finish({ articles: [...authorThread], excluded: [] });
    });

    confirmBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      finish(buildSelectionForRange(getActiveEndIndex()));
    });

    cancelBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      finish(null);
    });

    doc.addEventListener('mousemove', onMouseMove, true);
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('click', onDocumentClick, true);
    doc.addEventListener('keydown', onKeyDown, true);
    win?.addEventListener('scroll', refreshArticles, { capture: true, passive: true });
    win?.addEventListener('resize', scheduleRender, { passive: true });

    render();
    confirmBtn.focus({ preventScroll: true });
  });
}
