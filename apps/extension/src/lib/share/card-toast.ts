/**
 * 推文精美卡片的 Shadow DOM 预览与即时微调浮条（按需懒加载于 chunks/lazy-tweet-card.js）。
 *
 * 严格遵循 FeedSieve 界面约束：无副标题、无营销文案、无解释段落；
 * 只留缩略图（点开放大）、状态反馈、6 衬底 / 4 比例 / 开关芯片、复制与下载按钮。
 * 切换任意样式时复用内存中的 HydratedCardAssets 同步重绘（<20ms），零重复网络请求。
 */
import type { RichTweetSnapshot } from '@feedsieve/x-adapter';
import {
  CONTENT_THEME_ATTRIBUTE,
  CONTENT_Z_INDEX,
  detectContentTheme,
  SHADOW_TONE_TOKENS_CSS,
  type ContentPageTheme,
} from '../content/tone-tokens';
import type { UiLanguage } from '../platform/i18n';
import { canvasToBlob } from './canvas-kit';
import {
  CARD_BACKDROPS,
  drawTweetCard,
  hydrateTweetCardAssets,
  mergeInsightWithRichTweet,
  type HydratedCardAssets,
  type TweetCardInput,
  type TweetCardInsightInput,
} from './tweet-card';
import {
  CARD_ASPECT_RATIOS,
  CARD_BACKDROP_IDS,
  DEFAULT_SHARE_CARD_PREFS,
  getShareCardPrefs,
  resolveEffectiveCardPrefs,
  setShareCardPrefs,
  type CardAspectRatio,
  type ShareCardPrefs,
} from './tweet-card-prefs';

export interface TweetCardOpenOptions {
  lang: UiLanguage;
  pageTheme: ContentPageTheme;
  calmMetrics: boolean;
}

export interface TweetCardController {
  open: (
    snapshot: RichTweetSnapshot,
    insight: TweetCardInsightInput | null | undefined,
    options: TweetCardOpenOptions,
  ) => Promise<Blob>;
  setClipboardOutcome: (ok: boolean) => void;
  close: () => void;
  dispose: () => void;
}

export type TweetCardControllerFactory = () => TweetCardController;

const AUTO_DISMISS_MS = 8_000;
const EXIT_ANIM_MS = 135;
const COPY_ICON_RESET_MS = 1_600;
const HOST_ATTR = 'data-fs-card-toast';
const HOST_EXIT_ATTR = 'data-fs-card-toast-exiting';
const SVG_NS = 'http://www.w3.org/2000/svg';

function makeLinearIcon(paths: readonly string[], size = 13, className?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

const CARD_ICONS = {
  close: ['M18 6 6 18', 'm6 6 12 12'],
  copy: [
    'M9 9h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z',
    'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  ],
  check: ['M20 6 9 17l-5-5'],
  download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm7 10 5 5 5-5', 'M12 15V3'],
  retry: ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5'],
} as const;

const COPY = {
  zh: {
    generating: '正在生成卡片…',
    ready: '卡片已就绪',
    copiedMac: '已复制卡片图 · ⌘V 粘贴',
    copiedWin: '已复制卡片图 · Ctrl+V 粘贴',
    copiedShort: '已复制卡片图',
    needManualCopy: '已生成 · 点复制或下载',
    copyFailed: '复制失败，请点下载 PNG',
    renderFailed: '生成失败，请重试',
    truncatedHint: '内容较长已裁切 · 可切「自适应」',
    copy: '复制',
    download: '下载 PNG',
    retry: '重试',
    close: '关闭',
    zoomAlt: '预览卡片大图',
    ratioAuto: '自适应',
    hideMetrics: '隐藏互动',
    hideMedia: '隐藏配图',
    hideQuote: '隐藏引用',
    watermark: '角标',
  },
  en: {
    generating: 'Generating card…',
    ready: 'Card ready',
    copiedMac: 'Copied · ⌘V to paste',
    copiedWin: 'Copied · Ctrl+V to paste',
    copiedShort: 'Card copied',
    needManualCopy: 'Ready · Copy or save PNG',
    copyFailed: 'Copy failed · Save PNG instead',
    renderFailed: 'Failed to render card',
    truncatedHint: 'Trimmed to fit · Try Auto',
    copy: 'Copy',
    download: 'Save PNG',
    retry: 'Retry',
    close: 'Close',
    zoomAlt: 'Enlarge card preview',
    ratioAuto: 'Auto',
    hideMetrics: 'Hide metrics',
    hideMedia: 'Hide media',
    hideQuote: 'Hide quote',
    watermark: 'Badge',
  },
} as const;

const TOAST_CSS = `
${SHADOW_TONE_TOKENS_CSS}
:host {
  all: initial;
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: var(--fs-z-toast, ${CONTENT_Z_INDEX.toast});
  font-family: var(--fs-tone-sans);
}
*, *::before, *::after {
  box-sizing: border-box;
}
.panel {
  width: 356px;
  max-width: calc(100vw - 24px);
  border-radius: var(--fs-tone-radius-lg, 16px);
  corner-shape: var(--fs-tone-corner, superellipse(1.75));
  background: var(--fs-tone-glass-bg);
  color: var(--fs-tone-ink);
  border: 1px solid var(--fs-tone-glass-border);
  box-shadow: var(--fs-tone-glass-shadow);
  backdrop-filter: blur(18px) saturate(165%);
  -webkit-backdrop-filter: blur(18px) saturate(165%);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  animation: fs-card-in 180ms var(--fs-tone-ease-press, cubic-bezier(0.22, 1.04, 0.36, 1)) both;
}
:host([data-theme='dim']) .panel {
  box-shadow:
    inset 0 1px 0 0 rgba(218, 232, 245, 0.12),
    0 20px 44px -10px rgba(6, 13, 21, 0.56),
    0 0 0 1px rgba(218, 232, 245, 0.08);
}
.panel.is-exiting {
  pointer-events: none;
  animation: fs-card-out var(--fs-tone-dur-exit, 130ms) var(--fs-tone-ease-exit, cubic-bezier(0.4, 0, 1, 1)) forwards;
}
@keyframes fs-card-in {
  from { opacity: 0; transform: translateY(4px) scale(0.985); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes fs-card-out {
  from { opacity: 1; transform: translateY(0) scale(1); }
  to { opacity: 0; transform: translateY(4px) scale(0.985); }
}
@keyframes fs-lightbox-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes fs-card-check-pop {
  from { opacity: 0; transform: scale(0.72); }
  to { opacity: 1; transform: scale(1); }
}
.check-pop {
  animation: fs-card-check-pop 160ms var(--fs-tone-ease-press, cubic-bezier(0.22, 1.04, 0.36, 1)) both;
}
.head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.thumb-btn {
  width: 68px;
  height: 68px;
  flex: 0 0 68px;
  padding: 0;
  border-radius: var(--fs-tone-radius-md, 10px);
  corner-shape: var(--fs-tone-corner, superellipse(1.75));
  border: 1px solid var(--fs-tone-border);
  background: var(--fs-tone-subtle);
  overflow: hidden;
  cursor: zoom-in;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
}
.thumb-btn:focus-visible {
  outline: none;
  box-shadow: var(--fs-tone-focus);
}
.thumb-btn:disabled {
  cursor: default;
}
.thumb-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.thumb-skeleton {
  width: 100%;
  height: 100%;
  background: linear-gradient(90deg, var(--fs-tone-subtle) 25%, var(--fs-tone-hover) 50%, var(--fs-tone-subtle) 75%);
  background-size: 200% 100%;
  animation: fs-shimmer 1.1s linear infinite;
}
@keyframes fs-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
.meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.status-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 6px;
}
.status-text {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--fs-tone-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.trunc-note {
  font-size: 12px;
  color: var(--fs-tone-ink-muted);
  line-height: 1.25;
}
.close-btn {
  flex: 0 0 auto;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: var(--fs-tone-radius-pill, 9999px);
  background: transparent;
  color: var(--fs-tone-ink-muted);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  transition: background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), transform var(--fs-tone-dur-press-out, 200ms) var(--fs-tone-ease-press);
}
.close-btn:hover {
  background: var(--fs-tone-hover);
  color: var(--fs-tone-ink);
}
.close-btn:active {
  transform: scale(0.92);
  transition-duration: var(--fs-tone-dur-press-in, 90ms);
}
.close-btn:focus-visible {
  outline: none;
  box-shadow: var(--fs-tone-focus);
}
.actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.btn {
  height: 28px;
  padding: 0 11px;
  border-radius: var(--fs-tone-radius-pill, 9999px);
  border: 1px solid var(--fs-tone-border);
  background: var(--fs-tone-surface);
  color: var(--fs-tone-ink);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  white-space: nowrap;
  transition: background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), border-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), transform var(--fs-tone-dur-press-out, 200ms) var(--fs-tone-ease-press);
}
.btn svg { flex: none; }
.btn:hover:not(:disabled) {
  background: var(--fs-tone-hover);
  border-color: var(--fs-tone-border-strong);
}
.btn:active:not(:disabled) {
  transform: scale(0.97);
  transition-duration: var(--fs-tone-dur-press-in, 90ms);
}
.btn:focus-visible {
  outline: none;
  box-shadow: var(--fs-tone-focus);
}
.btn:disabled {
  opacity: 0.45;
  cursor: default;
}
.btn-primary {
  background: var(--fs-tone-primary);
  border-color: var(--fs-tone-primary);
  color: var(--fs-tone-on-primary);
}
.btn-primary:hover:not(:disabled) {
  background: var(--fs-tone-primary-hover);
  border-color: var(--fs-tone-primary-hover);
}
.row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.swatch-row {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 5px;
}
.swatch-btn {
  border: 1px solid var(--fs-tone-border);
  background: var(--fs-tone-subtle);
  color: var(--fs-tone-ink);
  border-radius: var(--fs-tone-radius-md, 10px);
  corner-shape: var(--fs-tone-corner, superellipse(1.75));
  padding: 5px 2px 4px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  font: inherit;
  font-size: 12px;
  line-height: 1.15;
  transition: background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), border-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), transform var(--fs-tone-dur-press-out, 200ms) var(--fs-tone-ease-press);
}
.swatch-btn:hover {
  background: var(--fs-tone-hover);
}
.swatch-btn:active {
  transform: scale(0.96);
  transition-duration: var(--fs-tone-dur-press-in, 90ms);
}
.swatch-btn:focus-visible {
  outline: none;
  box-shadow: var(--fs-tone-focus);
}
.swatch-btn[aria-pressed="true"] {
  border-color: var(--fs-tone-accent-border);
  background: var(--fs-tone-accent-soft);
  color: var(--fs-tone-accent-ink);
  font-weight: 600;
}
.swatch-dot {
  width: 18px;
  height: 18px;
  border-radius: var(--fs-tone-radius-pill, 9999px);
  border: 1px solid var(--fs-tone-border-strong);
  display: block;
}
.chip {
  height: 26px;
  padding: 0 9px;
  border-radius: var(--fs-tone-radius-pill, 9999px);
  border: 1px solid var(--fs-tone-border);
  background: var(--fs-tone-subtle);
  color: var(--fs-tone-ink);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), border-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), transform var(--fs-tone-dur-press-out, 200ms) var(--fs-tone-ease-press);
}
.chip:hover {
  background: var(--fs-tone-hover);
}
.chip:active {
  transform: scale(0.96);
  transition-duration: var(--fs-tone-dur-press-in, 90ms);
}
.chip:focus-visible {
  outline: none;
  box-shadow: var(--fs-tone-focus);
}
.chip[aria-pressed="true"] {
  border-color: var(--fs-tone-accent-border);
  background: var(--fs-tone-accent-soft);
  color: var(--fs-tone-accent-ink);
  font-weight: 600;
}
.lightbox {
  position: fixed;
  inset: 0;
  background: var(--fs-tone-backdrop);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  z-index: var(--fs-z-toast, ${CONTENT_Z_INDEX.toast});
  animation: fs-lightbox-in 160ms var(--fs-tone-ease, cubic-bezier(0.23, 1, 0.32, 1)) both;
}
.lightbox-img {
  max-width: min(92vw, 760px);
  max-height: 82vh;
  border-radius: var(--fs-tone-radius-lg, 16px);
  corner-shape: var(--fs-tone-corner, superellipse(1.75));
  box-shadow: var(--fs-tone-glass-shadow);
  display: block;
  animation: fs-card-in 180ms var(--fs-tone-ease-press, cubic-bezier(0.22, 1.04, 0.36, 1)) both;
}
.lightbox-bar {
  display: flex;
  align-items: center;
  gap: 8px;
}
.hidden {
  display: none !important;
}
@media (prefers-reduced-transparency: reduce) {
  .panel {
    background: var(--fs-tone-surface);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
  .lightbox {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .panel,
  .panel.is-exiting,
  .lightbox,
  .lightbox-img,
  .check-pop,
  .thumb-skeleton {
    animation: none;
  }
  .btn,
  .close-btn,
  .swatch-btn,
  .chip {
    transition: none;
  }
  .btn:active,
  .close-btn:active,
  .swatch-btn:active,
  .chip:active {
    transform: none;
  }
}
`;

function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || '');
}

function buildDownloadName(input: TweetCardInput): string {
  const safeHandle = (input.handle || 'tweet').replace(/[^a-zA-Z0-9_-]/g, '');
  const idPart = input.postId ? `-${input.postId}` : `-${Date.now()}`;
  return `feedsieve-card-${safeHandle || 'tweet'}${idPart}.png`;
}

function ratioLabel(ratio: CardAspectRatio, lang: UiLanguage): string {
  return ratio === 'auto' ? COPY[lang].ratioAuto : ratio;
}

function resolveTheme(pageTheme?: ContentPageTheme): ContentPageTheme {
  if (pageTheme === 'dim') return 'dim';
  if (pageTheme === 'dark') {
    return detectContentTheme() === 'dim' ? 'dim' : 'dark';
  }
  if (pageTheme === 'light') return 'light';
  return detectContentTheme();
}

function setBtnLabel(
  btn: HTMLButtonElement | null,
  icon: keyof typeof CARD_ICONS | null,
  label: string,
  pop = false,
): void {
  if (!btn) return;
  if (!icon) {
    btn.textContent = label;
    return;
  }
  btn.replaceChildren(
    makeLinearIcon(CARD_ICONS[icon], 13, pop ? 'check-pop' : undefined),
    document.createTextNode(label),
  );
}

export function createTweetCardController(): TweetCardController {
  let host: HTMLDivElement | null = null;
  let shadow: ShadowRoot | null = null;
  let panel: HTMLDivElement | null = null;
  let thumbBtn: HTMLButtonElement | null = null;
  let thumbImg: HTMLImageElement | null = null;
  let thumbSkeleton: HTMLDivElement | null = null;
  let statusEl: HTMLDivElement | null = null;
  let truncNoteEl: HTMLDivElement | null = null;
  let copyBtn: HTMLButtonElement | null = null;
  let downloadBtn: HTMLButtonElement | null = null;
  let retryBtn: HTMLButtonElement | null = null;
  let closeBtn: HTMLButtonElement | null = null;
  let swatchRow: HTMLDivElement | null = null;
  let ratioRow: HTMLDivElement | null = null;
  let toggleRow: HTMLDivElement | null = null;
  let lightbox: HTMLDivElement | null = null;
  let lightboxImg: HTMLImageElement | null = null;
  let lightboxCopyBtn: HTMLButtonElement | null = null;
  let lightboxDownloadBtn: HTMLButtonElement | null = null;
  let lightboxCloseBtn: HTMLButtonElement | null = null;

  let activeSessionId = 0;
  let currentLang: UiLanguage = 'zh';
  let currentInput: TweetCardInput | null = null;
  let currentAssets: HydratedCardAssets | null = null;
  let currentPrefs: ShareCardPrefs = { ...DEFAULT_SHARE_CARD_PREFS };
  let currentBlob: Blob | null = null;
  let currentObjectUrl: string | null = null;
  let lastOpenArgs: {
    snapshot: RichTweetSnapshot;
    insight: TweetCardInsightInput | null | undefined;
    options: TweetCardOpenOptions;
  } | null = null;
  let hoverPaused = false;
  let lightboxOpen = false;
  let dismissTimer: number | undefined;
  let exitTimer: number | undefined;
  let copyIconTimer: number | undefined;
  let keydownBound = false;
  let themeObserver: MutationObserver | null = null;

  const clearExitTimer = (): void => {
    if (exitTimer !== undefined) {
      window.clearTimeout(exitTimer);
      exitTimer = undefined;
    }
  };

  const clearCopyIconTimer = (): void => {
    if (copyIconTimer !== undefined) {
      window.clearTimeout(copyIconTimer);
      copyIconTimer = undefined;
    }
  };

  const flashCopyCheck = (): void => {
    clearCopyIconTimer();
    const label = COPY[currentLang].copy;
    setBtnLabel(copyBtn, 'check', label, true);
    setBtnLabel(lightboxCopyBtn, 'check', label, true);
    copyIconTimer = window.setTimeout(() => {
      copyIconTimer = undefined;
      setBtnLabel(copyBtn, 'copy', COPY[currentLang].copy);
      setBtnLabel(lightboxCopyBtn, 'copy', COPY[currentLang].copy);
    }, COPY_ICON_RESET_MS);
  };

  const clearTimer = (): void => {
    if (dismissTimer !== undefined) {
      window.clearTimeout(dismissTimer);
      dismissTimer = undefined;
    }
  };

  const scheduleAutoDismiss = (): void => {
    clearTimer();
    if (hoverPaused || lightboxOpen) return;
    dismissTimer = window.setTimeout(() => {
      close();
    }, AUTO_DISMISS_MS);
  };

  const revokeUrl = (): void => {
    if (
      currentObjectUrl &&
      typeof URL !== 'undefined' &&
      typeof URL.revokeObjectURL === 'function'
    ) {
      URL.revokeObjectURL(currentObjectUrl);
    }
    currentObjectUrl = null;
  };

  const releaseAssets = (): void => {
    currentAssets?.release();
    currentAssets = null;
  };

  const setStatus = (text: string): void => {
    if (statusEl) statusEl.textContent = text;
  };

  const setTruncatedHint = (truncated: boolean): void => {
    if (!truncNoteEl) return;
    if (truncated) {
      truncNoteEl.textContent = COPY[currentLang].truncatedHint;
      truncNoteEl.classList.remove('hidden');
    } else {
      truncNoteEl.textContent = '';
      truncNoteEl.classList.add('hidden');
    }
  };

  const setBusyState = (busy: boolean): void => {
    if (thumbBtn) thumbBtn.disabled = busy;
    if (copyBtn) copyBtn.disabled = busy;
    if (downloadBtn) downloadBtn.disabled = busy;
    if (retryBtn) retryBtn.classList.add('hidden');
    if (thumbSkeleton) thumbSkeleton.classList.toggle('hidden', !busy);
    if (thumbImg) thumbImg.classList.toggle('hidden', busy);
  };

  const setFailedState = (): void => {
    if (thumbBtn) thumbBtn.disabled = true;
    if (copyBtn) copyBtn.disabled = true;
    if (downloadBtn) downloadBtn.disabled = true;
    if (thumbSkeleton) thumbSkeleton.classList.add('hidden');
    if (thumbImg) thumbImg.classList.add('hidden');
    if (retryBtn) {
      setBtnLabel(retryBtn, 'retry', COPY[currentLang].retry);
      retryBtn.classList.remove('hidden');
    }
    setStatus(COPY[currentLang].renderFailed);
  };

  const writePngPromiseToClipboard = (blobPromise: Promise<Blob>): void => {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      setStatus(COPY[currentLang].needManualCopy);
      return;
    }
    try {
      const item = new ClipboardItem({ 'image/png': blobPromise });
      void navigator.clipboard.write([item]).then(
        () => {
          setStatus(COPY[currentLang].copiedShort);
          flashCopyCheck();
        },
        () => setStatus(COPY[currentLang].copyFailed),
      );
    } catch {
      setStatus(COPY[currentLang].copyFailed);
    }
  };

  const triggerManualCopy = (): void => {
    if (!currentBlob) return;
    writePngPromiseToClipboard(Promise.resolve(currentBlob));
    scheduleAutoDismiss();
  };

  const triggerDownload = (): void => {
    if (!currentInput || !currentObjectUrl) return;
    const anchor = document.createElement('a');
    anchor.href = currentObjectUrl;
    anchor.download = buildDownloadName(currentInput);
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    scheduleAutoDismiss();
  };

  const setLightboxVisible = (visible: boolean): void => {
    lightboxOpen = visible;
    if (lightbox) lightbox.classList.toggle('hidden', !visible);
    if (visible) {
      clearTimer();
      if (lightboxImg && currentObjectUrl) lightboxImg.src = currentObjectUrl;
      lightboxCloseBtn?.focus({ preventScroll: true });
    } else {
      scheduleAutoDismiss();
      if (thumbBtn && !thumbBtn.disabled) thumbBtn.focus({ preventScroll: true });
    }
  };

  const hasCompetingPageOverlayOrEditor = (): boolean => {
    const active = document.activeElement;
    if (
      active &&
      active !== host &&
      active !== document.body &&
      active !== document.documentElement
    ) {
      if (active instanceof HTMLElement) {
        if (
          active.isContentEditable ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'INPUT' ||
          active.closest('[role="dialog"], [aria-modal="true"]')
        ) {
          return true;
        }
      }
    }
    return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    if (!host?.isConnected) return;
    if (lightboxOpen) {
      event.preventDefault();
      event.stopPropagation();
      setLightboxVisible(false);
      return;
    }
    const focusInsideToast = document.activeElement === host || Boolean(shadow?.activeElement);
    if (!focusInsideToast && hasCompetingPageOverlayOrEditor()) return;
    if (focusInsideToast) {
      event.preventDefault();
      event.stopPropagation();
    }
    close();
  };

  const ensureKeydownBound = (): void => {
    if (keydownBound) return;
    window.addEventListener('keydown', onKeyDown, true);
    keydownBound = true;
  };

  const unbindKeydown = (): void => {
    if (!keydownBound) return;
    window.removeEventListener('keydown', onKeyDown, true);
    keydownBound = false;
  };

  const rerenderFromCache = (sessionId: number): Promise<Blob> => {
    if (!currentInput || !currentAssets) {
      return Promise.reject(new Error('card session not ready'));
    }
    const result = drawTweetCard(currentInput, currentPrefs, currentAssets);
    setTruncatedHint(result.truncated);
    return canvasToBlob(result.canvas).then((blob) => {
      if (sessionId !== activeSessionId) return blob;
      currentBlob = blob;
      revokeUrl();
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        currentObjectUrl = URL.createObjectURL(blob);
        if (thumbImg) thumbImg.src = currentObjectUrl;
        if (lightboxOpen && lightboxImg) lightboxImg.src = currentObjectUrl;
      }
      setBusyState(false);
      return blob;
    });
  };

  const applyPrefChange = (patch: Partial<ShareCardPrefs>): void => {
    if (!currentInput || !currentAssets) return;
    currentPrefs = { ...currentPrefs, ...patch };
    syncControlStates();
    void setShareCardPrefs(patch).catch(() => undefined);
    const sessionId = activeSessionId;
    const blobPromise = rerenderFromCache(sessionId);
    blobPromise.catch(() => {
      if (sessionId === activeSessionId) setFailedState();
    });
    writePngPromiseToClipboard(blobPromise);
    scheduleAutoDismiss();
  };

  const syncControlStates = (): void => {
    if (swatchRow) {
      for (const btn of swatchRow.querySelectorAll<HTMLButtonElement>('[data-backdrop]')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.backdrop === currentPrefs.backdrop));
      }
    }
    if (ratioRow) {
      for (const btn of ratioRow.querySelectorAll<HTMLButtonElement>('[data-ratio]')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.ratio === currentPrefs.ratio));
      }
    }
    if (toggleRow) {
      for (const btn of toggleRow.querySelectorAll<HTMLButtonElement>('[data-toggle]')) {
        const key = btn.dataset.toggle as
          | 'hideMetrics'
          | 'hideMedia'
          | 'hideQuote'
          | 'showWatermark';
        btn.setAttribute('aria-pressed', String(currentPrefs[key]));
      }
    }
  };

  const rebuildControls = (): void => {
    const t = COPY[currentLang];
    setBtnLabel(copyBtn, 'copy', t.copy);
    setBtnLabel(downloadBtn, 'download', t.download);
    setBtnLabel(retryBtn, 'retry', t.retry);
    if (closeBtn) closeBtn.setAttribute('aria-label', t.close);
    if (thumbBtn) thumbBtn.setAttribute('aria-label', t.zoomAlt);
    setBtnLabel(lightboxCopyBtn, 'copy', t.copy);
    setBtnLabel(lightboxDownloadBtn, 'download', t.download);
    if (lightboxCloseBtn) lightboxCloseBtn.textContent = t.close;
    if (lightbox) lightbox.setAttribute('aria-label', t.zoomAlt);

    if (swatchRow) {
      swatchRow.replaceChildren();
      for (const id of CARD_BACKDROP_IDS) {
        const spec = CARD_BACKDROPS[id];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'swatch-btn';
        btn.dataset.backdrop = id;
        btn.setAttribute('aria-pressed', String(currentPrefs.backdrop === id));
        const dot = document.createElement('span');
        dot.className = 'swatch-dot';
        dot.style.background = spec.swatch;
        const label = document.createElement('span');
        label.textContent = spec.label[currentLang];
        btn.append(dot, label);
        btn.addEventListener('click', () => {
          applyPrefChange({ backdrop: id, backdropTouched: true });
        });
        swatchRow.appendChild(btn);
      }
    }

    if (ratioRow) {
      ratioRow.replaceChildren();
      for (const ratio of CARD_ASPECT_RATIOS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip';
        btn.dataset.ratio = ratio;
        btn.setAttribute('aria-pressed', String(currentPrefs.ratio === ratio));
        btn.textContent = ratioLabel(ratio, currentLang);
        btn.addEventListener('click', () => {
          applyPrefChange({ ratio });
        });
        ratioRow.appendChild(btn);
      }
    }

    if (toggleRow) {
      toggleRow.replaceChildren();
      const hasMedia = Boolean(
        currentInput &&
        (currentInput.media.length > 0 ||
          currentInput.linkCard ||
          (currentInput.quote?.media.length ?? 0) > 0),
      );
      const hasQuote = Boolean(currentInput?.quote);
      const defs: Array<{
        key: 'hideMetrics' | 'hideMedia' | 'hideQuote' | 'showWatermark';
        label: string;
        show: boolean;
      }> = [
        { key: 'hideMetrics', label: t.hideMetrics, show: true },
        { key: 'hideMedia', label: t.hideMedia, show: hasMedia },
        { key: 'hideQuote', label: t.hideQuote, show: hasQuote },
        { key: 'showWatermark', label: t.watermark, show: true },
      ];
      for (const def of defs) {
        if (!def.show) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip';
        btn.dataset.toggle = def.key;
        btn.setAttribute('aria-pressed', String(currentPrefs[def.key]));
        btn.textContent = def.label;
        btn.addEventListener('click', () => {
          const nextValue = !currentPrefs[def.key];
          const patch: Partial<ShareCardPrefs> =
            def.key === 'hideMetrics'
              ? { hideMetrics: nextValue, hideMetricsTouched: true }
              : { [def.key]: nextValue };
          applyPrefChange(patch);
        });
        toggleRow.appendChild(btn);
      }
    }
  };

  const ensureMounted = (pageTheme?: ContentPageTheme): void => {
    if (!host) {
      host = document.createElement('div');
      host.setAttribute(HOST_ATTR, '');
      shadow = host.attachShadow({ mode: 'open' });

      const style = document.createElement('style');
      style.textContent = TOAST_CSS;

      panel = document.createElement('div');
      panel.className = 'panel';
      panel.setAttribute('role', 'region');
      panel.addEventListener('mouseenter', () => {
        hoverPaused = true;
        clearTimer();
      });
      panel.addEventListener('mouseleave', () => {
        hoverPaused = false;
        scheduleAutoDismiss();
      });

      const head = document.createElement('div');
      head.className = 'head';

      thumbBtn = document.createElement('button');
      thumbBtn.type = 'button';
      thumbBtn.className = 'thumb-btn';
      thumbBtn.addEventListener('click', () => {
        if (currentObjectUrl) setLightboxVisible(true);
      });

      thumbSkeleton = document.createElement('div');
      thumbSkeleton.className = 'thumb-skeleton';

      thumbImg = document.createElement('img');
      thumbImg.className = 'thumb-img hidden';
      thumbImg.alt = '';
      thumbBtn.append(thumbSkeleton, thumbImg);

      const meta = document.createElement('div');
      meta.className = 'meta';

      const statusRow = document.createElement('div');
      statusRow.className = 'status-row';

      statusEl = document.createElement('div');
      statusEl.className = 'status-text';
      statusEl.setAttribute('role', 'status');
      statusEl.setAttribute('aria-live', 'polite');

      closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'close-btn';
      closeBtn.appendChild(makeLinearIcon(CARD_ICONS.close, 14));
      closeBtn.addEventListener('click', () => close());

      statusRow.append(statusEl, closeBtn);

      truncNoteEl = document.createElement('div');
      truncNoteEl.className = 'trunc-note hidden';

      const actions = document.createElement('div');
      actions.className = 'actions';

      copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn btn-primary';
      copyBtn.addEventListener('click', triggerManualCopy);

      downloadBtn = document.createElement('button');
      downloadBtn.type = 'button';
      downloadBtn.className = 'btn';
      downloadBtn.addEventListener('click', triggerDownload);

      retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'btn btn-primary hidden';
      retryBtn.addEventListener('click', () => {
        if (!lastOpenArgs) return;
        const { snapshot, insight, options } = lastOpenArgs;
        void open(snapshot, insight, { ...options, pageTheme: detectContentTheme() }).catch(
          () => undefined,
        );
      });

      actions.append(copyBtn, downloadBtn, retryBtn);
      meta.append(statusRow, truncNoteEl, actions);
      head.append(thumbBtn, meta);

      swatchRow = document.createElement('div');
      swatchRow.className = 'swatch-row';

      ratioRow = document.createElement('div');
      ratioRow.className = 'row';

      toggleRow = document.createElement('div');
      toggleRow.className = 'row';

      panel.append(head, swatchRow, ratioRow, toggleRow);

      lightbox = document.createElement('div');
      lightbox.className = 'lightbox hidden';
      lightbox.setAttribute('role', 'dialog');
      lightbox.setAttribute('aria-modal', 'true');
      lightbox.addEventListener('click', (event) => {
        if (event.target === lightbox) setLightboxVisible(false);
      });

      lightboxImg = document.createElement('img');
      lightboxImg.className = 'lightbox-img';
      lightboxImg.alt = '';

      const lightboxBar = document.createElement('div');
      lightboxBar.className = 'lightbox-bar';

      lightboxCopyBtn = document.createElement('button');
      lightboxCopyBtn.type = 'button';
      lightboxCopyBtn.className = 'btn btn-primary';
      lightboxCopyBtn.addEventListener('click', triggerManualCopy);

      lightboxDownloadBtn = document.createElement('button');
      lightboxDownloadBtn.type = 'button';
      lightboxDownloadBtn.className = 'btn';
      lightboxDownloadBtn.addEventListener('click', triggerDownload);

      lightboxCloseBtn = document.createElement('button');
      lightboxCloseBtn.type = 'button';
      lightboxCloseBtn.className = 'btn';
      lightboxCloseBtn.addEventListener('click', () => setLightboxVisible(false));

      lightboxBar.append(lightboxCopyBtn, lightboxDownloadBtn, lightboxCloseBtn);
      lightbox.append(lightboxImg, lightboxBar);

      shadow.append(style, panel, lightbox);
    }

    clearExitTimer();
    for (const stale of document.querySelectorAll(`[${HOST_EXIT_ATTR}]`)) {
      if (stale !== host) stale.remove();
    }
    host.removeAttribute(HOST_EXIT_ATTR);
    host.setAttribute(HOST_ATTR, '');
    panel?.classList.remove('is-exiting');
    const resolvedTheme = resolveTheme(pageTheme);
    host.dataset.theme = resolvedTheme;
    if (panel) panel.dataset.theme = resolvedTheme;
    if (!host.isConnected) document.body.appendChild(host);
    if (!themeObserver && typeof MutationObserver !== 'undefined') {
      themeObserver = new MutationObserver(() => {
        if (!host?.isConnected) return;
        const nextTheme = detectContentTheme();
        host.dataset.theme = nextTheme;
        if (panel) panel.dataset.theme = nextTheme;
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: [CONTENT_THEME_ATTRIBUTE, 'data-theme'],
      });
    }
    ensureKeydownBound();
  };

  function closeWithMode(animateOut: boolean): void {
    activeSessionId += 1;
    clearTimer();
    clearCopyIconTimer();
    unbindKeydown();
    themeObserver?.disconnect();
    themeObserver = null;
    hoverPaused = false;
    lightboxOpen = false;
    if (lightbox) lightbox.classList.add('hidden');
    revokeUrl();
    releaseAssets();
    currentInput = null;
    currentBlob = null;
    lastOpenArgs = null;
    clearExitTimer();
    if (!host) return;
    if (!animateOut || prefersReducedMotion() || !host.isConnected) {
      host.removeAttribute(HOST_EXIT_ATTR);
      panel?.classList.remove('is-exiting');
      host.remove();
      return;
    }
    const closingHost = host;
    const closingPanel = panel;
    closingHost.removeAttribute(HOST_ATTR);
    closingHost.setAttribute(HOST_EXIT_ATTR, '');
    closingPanel?.classList.add('is-exiting');
    exitTimer = window.setTimeout(() => {
      exitTimer = undefined;
      closingHost.removeAttribute(HOST_EXIT_ATTR);
      closingPanel?.classList.remove('is-exiting');
      if (!closingHost.hasAttribute(HOST_ATTR)) {
        closingHost.remove();
      }
    }, EXIT_ANIM_MS);
  }

  function close(): void {
    closeWithMode(true);
  }

  function dispose(): void {
    closeWithMode(false);
    host = null;
    shadow = null;
    panel = null;
  }

  async function open(
    snapshot: RichTweetSnapshot,
    insight: TweetCardInsightInput | null | undefined,
    options: TweetCardOpenOptions,
  ): Promise<Blob> {
    const sessionId = ++activeSessionId;
    clearTimer();
    revokeUrl();
    releaseAssets();
    currentBlob = null;
    currentLang = options.lang;
    lastOpenArgs = { snapshot, insight, options };
    currentInput = mergeInsightWithRichTweet(snapshot, insight, options.lang);

    ensureMounted(options.pageTheme);
    lightboxOpen = false;
    if (lightbox) lightbox.classList.add('hidden');
    setTruncatedHint(false);
    setBusyState(true);
    setStatus(COPY[currentLang].generating);

    const storedPrefs = await getShareCardPrefs().catch(() => ({ ...DEFAULT_SHARE_CARD_PREFS }));
    if (sessionId !== activeSessionId) throw new Error('card session superseded');

    currentPrefs = resolveEffectiveCardPrefs(storedPrefs, {
      pageTheme: options.pageTheme === 'light' ? 'light' : 'dark',
      calmMetrics: options.calmMetrics,
    });
    rebuildControls();

    const assets = await hydrateTweetCardAssets(currentInput);
    if (sessionId !== activeSessionId) {
      assets.release();
      throw new Error('card session superseded');
    }
    currentAssets = assets;

    try {
      const blob = await rerenderFromCache(sessionId);
      if (sessionId !== activeSessionId) return blob;
      setStatus(COPY[currentLang].ready);
      scheduleAutoDismiss();
      return blob;
    } catch (error) {
      if (sessionId === activeSessionId) {
        setFailedState();
        scheduleAutoDismiss();
      }
      throw error;
    }
  }

  function setClipboardOutcome(ok: boolean): void {
    if (!host?.isConnected || !host.hasAttribute(HOST_ATTR)) return;
    const t = COPY[currentLang];
    setStatus(ok ? (isMacPlatform() ? t.copiedMac : t.copiedWin) : t.needManualCopy);
    if (ok) flashCopyCheck();
    scheduleAutoDismiss();
  }

  return {
    open,
    setClipboardOutcome,
    close,
    dispose,
  };
}
