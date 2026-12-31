/**
 * 原生无损推文长截图的 Shadow DOM 预览、微调弹层与极速静默控制器
 * （按需懒加载于 `chunks/lazy-tweet-shot.js`）。
 *
 * 严格遵循 FeedSieve 界面约束与 Tone UI 原则：
 * - 零副标题、零解释段落、零营销文案，控件名自解释；
 * - 实底纸面为主（`--fs-tone-surface`）、G² 同心圆角、`≤250ms` 可打断动效、明暗 AA 对比度；
 * - 切换外框主题、原帖链接、二维码、路人打码与智能切片全部基于内存 `rawCanvas` 同步重绘（零重截）；
 * - 零 `innerHTML` 拼接任何页面数据，严格防止 XSS。
 */
import {
  CONTENT_Z_INDEX,
  detectContentTheme,
  SHADOW_TONE_TOKENS_CSS,
  type ContentPageTheme,
} from '../content/tone-tokens';
import type { UiLanguage } from '../platform/i18n';
import { TweetShotCaptureError } from './bridge';
import { captureTweetShot } from './capture';

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('toBlob failed'))),
      'image/png',
    ),
  );
}
import { SHOT_UI_ATTR } from './dom-prep';
import { renderFramedTweetShot } from './frame';
import { openTweetRangePicker } from './picker';
import { DEFAULT_TWEET_SHOT_PREFS, getTweetShotPrefs, setTweetShotPrefs } from './prefs';
import { renderSmartSlices, shouldSmartSlice } from './stitch';
import type {
  CapturedTweetShot,
  ShotFrameStyle,
  SlicedShotPage,
  TweetShotCaptureProgress,
  TweetShotOpenOptions,
  TweetShotPrefs,
} from './types';

export interface TweetShotController {
  run: (article: Element, options: TweetShotOpenOptions) => Promise<void>;
  close: () => void;
  dispose: () => void;
}

export type TweetShotControllerFactory = () => TweetShotController;

export interface TweetShotControllerDeps {
  openRangePicker: typeof openTweetRangePicker;
  captureShot: typeof captureTweetShot;
  renderFramed: typeof renderFramedTweetShot;
  shouldSlice: typeof shouldSmartSlice;
  renderSlices: typeof renderSmartSlices;
  getPrefs: typeof getTweetShotPrefs;
  setPrefs: typeof setTweetShotPrefs;
  toBlob: typeof canvasToBlob;
}

const DEFAULT_DEPS: TweetShotControllerDeps = {
  openRangePicker: openTweetRangePicker,
  captureShot: captureTweetShot,
  renderFramed: renderFramedTweetShot,
  shouldSlice: shouldSmartSlice,
  renderSlices: renderSmartSlices,
  getPrefs: getTweetShotPrefs,
  setPrefs: setTweetShotPrefs,
  toBlob: canvasToBlob,
};

export const TWEET_SHOT_HOST_ATTR = 'data-fs-tweet-shot';

const SILENT_TOAST_DISMISS_MS = 2_600;
const ERROR_TOAST_DISMISS_MS = 3_600;
const PERMISSION_TOAST_DISMISS_MS = 5_500;
const COPY_ICON_RESET_MS = 1_600;
const EXIT_ANIM_MS = 135;
const MULTI_DOWNLOAD_GAP_MS = 60;
const SVG_NS = 'http://www.w3.org/2000/svg';

type FrameChipId = Exclude<ShotFrameStyle, 'slate'>;

const FRAME_CHIPS: ReadonlyArray<{
  id: FrameChipId;
  swatch: string;
}> = [
  { id: 'auto', swatch: 'linear-gradient(135deg, #f3f4f6 50%, #191918 50%)' },
  { id: 'soft-gray', swatch: '#eef0f3' },
  { id: 'pure-white', swatch: '#ffffff' },
  { id: 'dark', swatch: '#141413' },
  {
    id: 'none',
    swatch: 'repeating-conic-gradient(#d4d4d0 0% 25%, #f7f7f5 0% 50%) 50% / 8px 8px',
  },
];

const ICONS = {
  close: ['M18 6 6 18', 'm6 6 12 12'],
  copy: [
    'M9 9h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z',
    'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  ],
  check: ['M20 6 9 17l-5-5'],
  download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm7 10 5 5 5-5', 'M12 15V3'],
  slice: ['M4 6h16', 'M4 12h16', 'M4 18h16'],
  zoomIn: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.35-4.35', 'M11 8v6', 'M8 11h6'],
  zoomOut: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.35-4.35', 'M8 11h6'],
} as const;

const COPY = {
  zh: {
    dialogTitle: '推文截图',
    capturing: '正在截图…',
    capturingStep: (cur: number, total: number) => `正在截图 ${cur}/${total}…`,
    stitching: '正在拼接…',
    recapturing: '正在更新…',
    copied: '已复制',
    copiedSilentMac: '已复制截图 · ⌘V 粘贴',
    copiedSilentWin: '已复制截图 · Ctrl+V 粘贴',
    copiedPage: (idx: number, total: number) => `已复制 ${idx}/${total}`,
    ready: '已就绪',
    copyFailed: '复制失败，请点下载 PNG',
    captureFailed: '截图失败，请重试',
    permissionRequired: '请先点击浏览器右上角福滤娃图标，再点「推文截图」',
    leftViewport: '原推文已离开视图',
    copy: '复制',
    copyPage: '复制当前页',
    download: '下载 PNG',
    downloadAll: '全部下载 PNG',
    smartSlice: '智能切片',
    close: '关闭',
    zoomIn: '1:1 放大查看',
    zoomOut: '退出 1:1 视图',
    frameGroupLabel: '外框主题',
    optionsGroupLabel: '截图选项',
    frames: {
      auto: '跟随主题',
      'soft-gray': '浅灰',
      'pure-white': '纯白',
      dark: '暗夜',
      none: '无外框',
    } as Record<FrameChipId, string>,
    showSourceUrl: '原帖链接',
    showQrCode: '二维码',
    anonymizeReplies: '路人打码',
    cleanMode: '纯净去痕',
    copySliceAria: (idx: number, total: number) => `复制第 ${idx}/${total} 页`,
    slicePreviewAlt: (idx: number, total: number) => `推文截图第 ${idx}/${total} 页`,
    previewAlt: '推文截图预览',
  },
  en: {
    dialogTitle: 'Tweet screenshot',
    capturing: 'Capturing…',
    capturingStep: (cur: number, total: number) => `Capturing ${cur}/${total}…`,
    stitching: 'Stitching…',
    recapturing: 'Updating…',
    copied: 'Copied',
    copiedSilentMac: 'Screenshot copied · ⌘V to paste',
    copiedSilentWin: 'Screenshot copied · Ctrl+V to paste',
    copiedPage: (idx: number, total: number) => `Copied ${idx}/${total}`,
    ready: 'Ready',
    copyFailed: 'Copy failed · Save PNG instead',
    captureFailed: 'Capture failed · Try again',
    permissionRequired: 'Click the FeedSieve toolbar icon once on this tab, then retry',
    leftViewport: 'Tweet left viewport',
    copy: 'Copy',
    copyPage: 'Copy page',
    download: 'Save PNG',
    downloadAll: 'Save all PNGs',
    smartSlice: 'Smart slice',
    close: 'Close',
    zoomIn: 'Zoom 1:1',
    zoomOut: 'Exit 1:1 zoom',
    frameGroupLabel: 'Frame style',
    optionsGroupLabel: 'Screenshot options',
    frames: {
      auto: 'Auto',
      'soft-gray': 'Soft gray',
      'pure-white': 'White',
      dark: 'Dark',
      none: 'None',
    } as Record<FrameChipId, string>,
    showSourceUrl: 'Source URL',
    showQrCode: 'QR code',
    anonymizeReplies: 'Blur others',
    cleanMode: 'Clean UI',
    copySliceAria: (idx: number, total: number) => `Copy page ${idx} of ${total}`,
    slicePreviewAlt: (idx: number, total: number) => `Tweet screenshot page ${idx} of ${total}`,
    previewAlt: 'Tweet screenshot preview',
  },
} as const;

const PREVIEW_UI_CSS = `
${SHADOW_TONE_TOKENS_CSS}
:host {
  all: initial;
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: var(--fs-z-modal, ${CONTENT_Z_INDEX.modal});
  font-family: var(--fs-tone-sans);
  color: var(--fs-tone-ink);
}
*, *::before, *::after {
  box-sizing: border-box;
}
.hidden {
  display: none !important;
}
.toast-pill {
  position: fixed;
  right: 20px;
  bottom: 20px;
  pointer-events: auto;
  z-index: var(--fs-z-toast, ${CONTENT_Z_INDEX.toast});
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 9px 14px;
  border-radius: var(--fs-tone-radius-pill, 9999px);
  background: var(--fs-tone-surface);
  color: var(--fs-tone-ink);
  border: 1px solid var(--fs-tone-border);
  box-shadow: var(--fs-tone-shadow-card);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
  animation: fs-shot-in 160ms var(--fs-tone-ease, cubic-bezier(0.23, 1, 0.32, 1)) both;
}
.toast-pill.is-error {
  border-color: var(--fs-tone-danger-border);
  color: var(--fs-tone-danger-ink);
  background: var(--fs-tone-danger-soft);
}
.toast-pill.is-success {
  border-color: var(--fs-tone-success-border);
  color: var(--fs-tone-success-ink);
}
.toast-pill.is-exiting {
  pointer-events: none;
  animation: fs-shot-out var(--fs-tone-dur-exit, 130ms) var(--fs-tone-ease-exit, cubic-bezier(0.4, 0, 1, 1)) forwards;
}
.spinner {
  width: 14px;
  height: 14px;
  border-radius: 9999px;
  border: 2px solid var(--fs-tone-border-strong);
  border-top-color: var(--fs-tone-accent);
  animation: fs-shot-spin 700ms linear infinite;
  flex: none;
}
@keyframes fs-shot-spin {
  to { transform: rotate(360deg); }
}
@keyframes fs-shot-in {
  from { opacity: 0; transform: translateY(4px) scale(0.985); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes fs-shot-out {
  from { opacity: 1; transform: translateY(0) scale(1); }
  to { opacity: 0; transform: translateY(4px) scale(0.985); }
}
@keyframes fs-shot-backdrop-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes fs-shot-backdrop-out {
  from { opacity: 1; }
  to { opacity: 0; }
}
@keyframes fs-shot-check-pop {
  from { opacity: 0; transform: scale(0.72); }
  to { opacity: 1; transform: scale(1); }
}
.check-pop {
  animation: fs-shot-check-pop 160ms var(--fs-tone-ease-press, cubic-bezier(0.22, 1.04, 0.36, 1)) both;
}
.backdrop {
  position: fixed;
  inset: 0;
  pointer-events: auto;
  background: var(--fs-tone-backdrop);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  animation: fs-shot-backdrop-in 160ms var(--fs-tone-ease, cubic-bezier(0.23, 1, 0.32, 1)) both;
}
.backdrop.is-exiting {
  pointer-events: none;
  animation: fs-shot-backdrop-out var(--fs-tone-dur-exit, 130ms) var(--fs-tone-ease-exit, cubic-bezier(0.4, 0, 1, 1)) forwards;
}
.dialog {
  width: min(880px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  background: var(--fs-tone-surface);
  color: var(--fs-tone-ink);
  border: 1px solid var(--fs-tone-border);
  border-radius: var(--fs-tone-radius-xl, 22px);
  corner-shape: var(--fs-tone-corner, superellipse(1.75));
  box-shadow:
    0 24px 64px -12px rgba(26, 26, 23, 0.22),
    0 4px 16px -2px rgba(26, 26, 23, 0.08);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  animation: fs-shot-in 180ms var(--fs-tone-ease-press, cubic-bezier(0.22, 1.04, 0.36, 1)) both;
}
:host([data-theme='dark']) .dialog,
:host([data-theme='dim']) .dialog {
  box-shadow:
    0 24px 64px -12px rgba(0, 0, 0, 0.65),
    0 4px 16px -2px rgba(0, 0, 0, 0.35);
}
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--fs-tone-border);
  flex: none;
}
.header-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--fs-tone-ink);
}
.status-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 9px;
  border-radius: var(--fs-tone-radius-pill, 9999px);
  background: var(--fs-tone-subtle);
  color: var(--fs-tone-ink-muted);
  border: 1px solid var(--fs-tone-border);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.status-badge.is-copied {
  background: var(--fs-tone-success-soft);
  border-color: var(--fs-tone-success-border);
  color: var(--fs-tone-success-ink);
}
.status-badge.is-error {
  background: var(--fs-tone-danger-soft);
  border-color: var(--fs-tone-danger-border);
  color: var(--fs-tone-danger-ink);
}
.icon-btn {
  width: 30px;
  height: 30px;
  flex: none;
  padding: 0;
  border: none;
  border-radius: var(--fs-tone-radius-pill, 9999px);
  background: transparent;
  color: var(--fs-tone-ink-muted);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition:
    background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease),
    color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease),
    transform var(--fs-tone-dur-press-out, 200ms) var(--fs-tone-ease-press);
}
.icon-btn:hover {
  background: var(--fs-tone-hover);
  color: var(--fs-tone-ink);
}
.icon-btn:active {
  transform: scale(0.92);
  transition-duration: var(--fs-tone-dur-press-in, 90ms);
}
.icon-btn:focus-visible {
  outline: none;
  box-shadow: var(--fs-tone-focus);
}
.stage {
  flex: 1 1 auto;
  min-height: 220px;
  overflow: auto;
  background: var(--fs-tone-recessed);
  padding: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
}
.stage.is-zoomed {
  align-items: flex-start;
  justify-content: flex-start;
}
.stage.is-sliced {
  align-items: flex-start;
}
.preview-btn {
  padding: 0;
  margin: 0;
  border: none;
  background: transparent;
  cursor: zoom-in;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--fs-tone-radius-md, 10px);
  corner-shape: var(--fs-tone-corner, superellipse(1.75));
}
.preview-btn:focus-visible {
  outline: none;
  box-shadow: var(--fs-tone-focus);
}
.preview-btn.is-zoomed {
  cursor: zoom-out;
}
.preview-img {
  display: block;
  max-width: 100%;
  max-height: calc(100vh - 248px);
  width: auto;
  height: auto;
  object-fit: contain;
  border-radius: var(--fs-tone-radius-md, 10px);
}
.preview-btn.is-zoomed .preview-img {
  max-width: none;
  max-height: none;
}
.slices-grid {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: flex-start;
  gap: 16px;
  width: 100%;
}
.slice-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border-radius: var(--fs-tone-radius-lg, 16px);
  corner-shape: var(--fs-tone-corner, superellipse(1.75));
  background: var(--fs-tone-surface);
  border: 1px solid var(--fs-tone-border);
  transition: border-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease);
}
.slice-card[aria-current="true"] {
  border-color: var(--fs-tone-accent-border);
  box-shadow: 0 0 0 1px var(--fs-tone-accent-border);
}
.slice-img-btn {
  padding: 0;
  border: none;
  background: transparent;
  cursor: zoom-in;
  display: block;
  border-radius: var(--fs-tone-radius-md, 10px);
  overflow: hidden;
}
.slice-img-btn:focus-visible {
  outline: none;
  box-shadow: var(--fs-tone-focus);
}
.slice-img {
  display: block;
  max-width: 260px;
  max-height: 360px;
  width: auto;
  height: auto;
  object-fit: contain;
}
.slice-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.slice-num {
  font-size: 12px;
  font-weight: 600;
  color: var(--fs-tone-ink-muted);
  font-variant-numeric: tabular-nums;
}
.zoom-overlay {
  position: fixed;
  inset: 0;
  z-index: 2;
  background: var(--fs-tone-backdrop);
  overflow: auto;
  padding: 24px;
  display: flex;
  align-items: flex-start;
  justify-content: center;
}
.zoom-overlay-inner {
  position: relative;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.zoom-overlay-img {
  display: block;
  max-width: none;
  max-height: none;
  border-radius: var(--fs-tone-radius-md, 10px);
  cursor: zoom-out;
}
.controls {
  padding: 12px 16px;
  border-top: 1px solid var(--fs-tone-border);
  background: var(--fs-tone-surface);
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: none;
}
.control-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.chip-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.divider {
  width: 1px;
  height: 18px;
  background: var(--fs-tone-border);
  flex: none;
}
.chip {
  height: 28px;
  padding: 0 10px;
  border-radius: var(--fs-tone-radius-pill, 9999px);
  border: 1px solid var(--fs-tone-border);
  background: var(--fs-tone-subtle);
  color: var(--fs-tone-ink);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  transition:
    background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease),
    border-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease),
    color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease),
    transform var(--fs-tone-dur-press-out, 200ms) var(--fs-tone-ease-press);
}
.chip:hover:not(:disabled) {
  background: var(--fs-tone-hover);
  border-color: var(--fs-tone-border-strong);
}
.chip:active:not(:disabled) {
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
.chip:disabled {
  color: var(--fs-tone-ink-faint);
  background: var(--fs-tone-recessed);
  border-color: var(--fs-tone-border-subtle);
  cursor: not-allowed;
}
.swatch-dot {
  width: 12px;
  height: 12px;
  border-radius: 9999px;
  border: 1px solid var(--fs-tone-border-strong);
  display: inline-block;
  flex: none;
}
.footer-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.footer-left,
.footer-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.btn {
  height: 32px;
  padding: 0 13px;
  border-radius: var(--fs-tone-radius-pill, 9999px);
  border: 1px solid var(--fs-tone-border);
  background: var(--fs-tone-surface);
  color: var(--fs-tone-ink);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  white-space: nowrap;
  transition:
    background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease),
    border-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease),
    color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease),
    transform var(--fs-tone-dur-press-out, 200ms) var(--fs-tone-ease-press);
}
.btn-sm {
  height: 26px;
  padding: 0 10px;
  font-size: 12px;
}
.btn svg {
  flex: none;
}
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
  color: var(--fs-tone-ink-faint);
  border-color: var(--fs-tone-border-subtle);
  cursor: not-allowed;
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
@media (prefers-reduced-motion: reduce) {
  .toast-pill,
  .toast-pill.is-exiting,
  .backdrop,
  .backdrop.is-exiting,
  .dialog,
  .spinner,
  .check-pop {
    animation: none;
  }
  .btn,
  .chip,
  .icon-btn,
  .slice-card {
    transition: none;
  }
  .btn:active,
  .chip:active,
  .icon-btn:active {
    transform: none;
  }
}
`;

function makeIcon(paths: readonly string[], size = 14, className?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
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

function setBtnContent(
  btn: HTMLButtonElement | null,
  icon: keyof typeof ICONS | null,
  label: string,
  pop = false,
): void {
  if (!btn) return;
  if (!icon) {
    btn.textContent = label;
    return;
  }
  btn.replaceChildren(
    makeIcon(ICONS[icon], 14, pop ? 'check-pop' : undefined),
    document.createTextNode(label),
  );
}

function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || '');
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function resolveTheme(pageTheme?: ContentPageTheme): ContentPageTheme {
  if (pageTheme === 'dim') return 'dim';
  if (pageTheme === 'dark') {
    return detectContentTheme() === 'dim' ? 'dim' : 'dark';
  }
  if (pageTheme === 'light') return 'light';
  return detectContentTheme();
}

function buildDownloadName(
  shot: CapturedTweetShot,
  page?: { index: number; total: number },
): string {
  const safeHandle = (shot.handle || 'tweet').replace(/[^a-zA-Z0-9_-]/g, '');
  const idPart = shot.postId ? `-${shot.postId}` : `-${Date.now()}`;
  const pagePart = page ? `-${page.index}of${page.total}` : '';
  return `feedsieve-shot-${safeHandle || 'tweet'}${idPart}${pagePart}.png`;
}

function triggerBlobDownload(blobUrl: string, fileName: string): void {
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

async function writeBlobToClipboard(blobPromise: Promise<Blob>): Promise<boolean> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    return false;
  }
  try {
    const item = new ClipboardItem({ 'image/png': blobPromise });
    await navigator.clipboard.write([item]);
    return true;
  } catch {
    return false;
  }
}

interface RenderedSliceItem {
  page: SlicedShotPage;
  blob: Blob;
  url: string;
}

export function createTweetShotController(
  overrides: Partial<TweetShotControllerDeps> = {},
): TweetShotController {
  const deps: TweetShotControllerDeps = { ...DEFAULT_DEPS, ...overrides };

  let host: HTMLDivElement | null = null;
  let shadow: ShadowRoot | null = null;
  let toastEl: HTMLDivElement | null = null;
  let backdropEl: HTMLDivElement | null = null;
  let dialogEl: HTMLDivElement | null = null;
  let titleEl: HTMLHeadingElement | null = null;
  let statusBadgeEl: HTMLSpanElement | null = null;
  let closeBtn: HTMLButtonElement | null = null;
  let stageEl: HTMLDivElement | null = null;
  let previewBtn: HTMLButtonElement | null = null;
  let previewImg: HTMLImageElement | null = null;
  let slicesGridEl: HTMLDivElement | null = null;
  let zoomOverlayEl: HTMLDivElement | null = null;
  let zoomOverlayImg: HTMLImageElement | null = null;
  let frameGroupEl: HTMLDivElement | null = null;
  let toggleGroupEl: HTMLDivElement | null = null;
  let sliceToggleBtn: HTMLButtonElement | null = null;
  let downloadBtn: HTMLButtonElement | null = null;
  let copyBtn: HTMLButtonElement | null = null;

  let activeSessionId = 0;
  let currentLang: UiLanguage = 'zh';
  let currentPrefs: TweetShotPrefs = { ...DEFAULT_TWEET_SHOT_PREFS };
  let currentShot: CapturedTweetShot | null = null;
  let currentArticles: Element[] = [];
  let currentExcluded: Element[] = [];
  let currentFocalArticle: Element | null = null;
  let currentSingleBlob: Blob | null = null;
  let currentSingleUrl: string | null = null;
  let currentSingleLogicalWidth = 0;
  let sliceMode = false;
  let canSmartSlice = false;
  let renderedSlices: RenderedSliceItem[] = [];
  let activeSliceIndex = 1;
  let zoomed = false;
  let sliceZoomedUrl: string | null = null;
  let busy = false;
  let modalOpen = false;
  let previousFocusEl: HTMLElement | null = null;

  let toastTimer: number | undefined;
  let exitTimer: number | undefined;
  let copyIconTimer: number | undefined;
  let keydownBound = false;
  let themeObserver: MutationObserver | null = null;
  const trackedUrls: string[] = [];

  const createTrackedUrl = (blob: Blob): string => {
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return '';
    }
    const url = URL.createObjectURL(blob);
    trackedUrls.push(url);
    return url;
  };

  const revokeAllUrls = (): void => {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      for (const url of trackedUrls) URL.revokeObjectURL(url);
    }
    trackedUrls.length = 0;
    currentSingleUrl = null;
    renderedSlices = [];
    sliceZoomedUrl = null;
  };

  const clearToastTimer = (): void => {
    if (toastTimer !== undefined) {
      window.clearTimeout(toastTimer);
      toastTimer = undefined;
    }
  };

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

  const disconnectThemeObserver = (): void => {
    themeObserver?.disconnect();
    themeObserver = null;
  };

  const syncTheme = (explicitTheme?: ContentPageTheme): void => {
    if (!host) return;
    host.setAttribute('data-theme', resolveTheme(explicitTheme));
  };

  const watchTheme = (): void => {
    disconnectThemeObserver();
    if (typeof MutationObserver === 'undefined') return;
    themeObserver = new MutationObserver(() => syncTheme());
    const opts: MutationObserverInit = {
      attributes: true,
      attributeFilter: ['data-theme', 'style', 'class'],
    };
    if (document.documentElement) themeObserver.observe(document.documentElement, opts);
    if (document.body) themeObserver.observe(document.body, opts);
  };

  const ensureHost = (theme?: ContentPageTheme): void => {
    if (host?.isConnected && shadow) {
      syncTheme(theme);
      return;
    }
    clearExitTimer();
    host = document.createElement('div');
    host.setAttribute(TWEET_SHOT_HOST_ATTR, '');
    host.setAttribute(SHOT_UI_ATTR, '1');
    syncTheme(theme);
    shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = PREVIEW_UI_CSS;
    shadow.appendChild(style);

    // 轻量进度/静默成功吐司
    toastEl = document.createElement('div');
    toastEl.className = 'toast-pill hidden';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    toastEl.setAttribute('aria-atomic', 'true');
    shadow.appendChild(toastEl);

    // 标准预览与微调弹层
    backdropEl = document.createElement('div');
    backdropEl.className = 'backdrop hidden';
    backdropEl.addEventListener('click', (event) => {
      if (event.target === backdropEl) close();
    });

    dialogEl = document.createElement('div');
    dialogEl.className = 'dialog';
    dialogEl.setAttribute('role', 'dialog');
    dialogEl.setAttribute('aria-modal', 'true');

    // Header
    const header = document.createElement('div');
    header.className = 'header';

    const headerLeft = document.createElement('div');
    headerLeft.className = 'header-left';

    titleEl = document.createElement('h2');
    titleEl.className = 'title';

    statusBadgeEl = document.createElement('span');
    statusBadgeEl.className = 'status-badge hidden';
    statusBadgeEl.setAttribute('role', 'status');
    statusBadgeEl.setAttribute('aria-live', 'polite');

    headerLeft.append(titleEl, statusBadgeEl);

    closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.setAttribute('data-action', 'close');
    closeBtn.appendChild(makeIcon(ICONS.close, 16));
    closeBtn.addEventListener('click', () => close());

    header.append(headerLeft, closeBtn);

    // Preview stage
    stageEl = document.createElement('div');
    stageEl.className = 'stage';

    previewBtn = document.createElement('button');
    previewBtn.type = 'button';
    previewBtn.className = 'preview-btn';
    previewBtn.setAttribute('data-action', 'zoom');
    previewBtn.addEventListener('click', () => toggleSingleZoom());

    previewImg = document.createElement('img');
    previewImg.className = 'preview-img';
    previewBtn.appendChild(previewImg);

    slicesGridEl = document.createElement('div');
    slicesGridEl.className = 'slices-grid hidden';

    zoomOverlayEl = document.createElement('div');
    zoomOverlayEl.className = 'zoom-overlay hidden';
    zoomOverlayEl.addEventListener('click', () => closeSliceZoom());

    const zoomInner = document.createElement('div');
    zoomInner.className = 'zoom-overlay-inner';
    zoomOverlayImg = document.createElement('img');
    zoomOverlayImg.className = 'zoom-overlay-img';
    zoomInner.appendChild(zoomOverlayImg);
    zoomOverlayEl.appendChild(zoomInner);

    stageEl.append(previewBtn, slicesGridEl);

    // Controls
    const controls = document.createElement('div');
    controls.className = 'controls';

    const controlRow = document.createElement('div');
    controlRow.className = 'control-row';

    frameGroupEl = document.createElement('div');
    frameGroupEl.className = 'chip-group';
    frameGroupEl.setAttribute('role', 'group');

    const divider = document.createElement('span');
    divider.className = 'divider';
    divider.setAttribute('aria-hidden', 'true');

    toggleGroupEl = document.createElement('div');
    toggleGroupEl.className = 'chip-group';
    toggleGroupEl.setAttribute('role', 'group');

    controlRow.append(frameGroupEl, divider, toggleGroupEl);

    const footerRow = document.createElement('div');
    footerRow.className = 'footer-row';

    const footerLeft = document.createElement('div');
    footerLeft.className = 'footer-left';

    sliceToggleBtn = document.createElement('button');
    sliceToggleBtn.type = 'button';
    sliceToggleBtn.className = 'chip hidden';
    sliceToggleBtn.setAttribute('data-action', 'toggle-slice');
    sliceToggleBtn.setAttribute('aria-pressed', 'false');
    sliceToggleBtn.addEventListener('click', () => toggleSliceMode());
    footerLeft.appendChild(sliceToggleBtn);

    const footerActions = document.createElement('div');
    footerActions.className = 'footer-actions';

    downloadBtn = document.createElement('button');
    downloadBtn.type = 'button';
    downloadBtn.className = 'btn';
    downloadBtn.setAttribute('data-action', 'download');
    downloadBtn.addEventListener('click', () => handleDownload());

    copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-primary';
    copyBtn.setAttribute('data-action', 'copy');
    copyBtn.addEventListener('click', () => handleCopyCurrent());

    footerActions.append(downloadBtn, copyBtn);
    footerRow.append(footerLeft, footerActions);

    controls.append(controlRow, footerRow);
    dialogEl.append(header, stageEl, controls);
    backdropEl.append(dialogEl, zoomOverlayEl);
    shadow.appendChild(backdropEl);

    document.body.appendChild(host);
    watchTheme();
  };

  const setStatusBadge = (
    text: string | null,
    tone: 'neutral' | 'copied' | 'error' = 'neutral',
  ): void => {
    if (!statusBadgeEl) return;
    if (!text) {
      statusBadgeEl.textContent = '';
      statusBadgeEl.className = 'status-badge hidden';
      return;
    }
    statusBadgeEl.className =
      tone === 'copied'
        ? 'status-badge is-copied'
        : tone === 'error'
          ? 'status-badge is-error'
          : 'status-badge';
    if (tone === 'copied') {
      statusBadgeEl.replaceChildren(
        makeIcon(ICONS.check, 12, 'check-pop'),
        document.createTextNode(text),
      );
    } else {
      statusBadgeEl.textContent = text;
    }
  };

  const flashCopyButtonCheck = (): void => {
    clearCopyIconTimer();
    const t = COPY[currentLang];
    const label = sliceMode ? t.copyPage : t.copy;
    setBtnContent(copyBtn, 'check', label, true);
    copyIconTimer = window.setTimeout(() => {
      copyIconTimer = undefined;
      const latest = COPY[currentLang];
      setBtnContent(copyBtn, 'copy', sliceMode ? latest.copyPage : latest.copy);
    }, COPY_ICON_RESET_MS);
  };

  const showToast = (
    text: string,
    kind: 'loading' | 'success' | 'error',
    autoDismissMs?: number,
  ): void => {
    ensureHost();
    if (!toastEl) return;
    clearToastTimer();
    toastEl.className =
      kind === 'success'
        ? 'toast-pill is-success'
        : kind === 'error'
          ? 'toast-pill is-error'
          : 'toast-pill';
    if (kind === 'loading') {
      const spinner = document.createElement('span');
      spinner.className = 'spinner';
      spinner.setAttribute('aria-hidden', 'true');
      toastEl.replaceChildren(spinner, document.createTextNode(text));
    } else if (kind === 'success') {
      toastEl.replaceChildren(
        makeIcon(ICONS.check, 14, 'check-pop'),
        document.createTextNode(text),
      );
    } else {
      toastEl.textContent = text;
    }
    if (autoDismissMs && autoDismissMs > 0) {
      toastTimer = window.setTimeout(() => {
        toastTimer = undefined;
        hideToastAndUnmountIfIdle();
      }, autoDismissMs);
    }
  };

  const hideToast = (): void => {
    clearToastTimer();
    if (toastEl) {
      toastEl.className = 'toast-pill hidden';
      toastEl.replaceChildren();
    }
  };

  const hideToastAndUnmountIfIdle = (): void => {
    if (modalOpen) {
      hideToast();
      return;
    }
    if (!toastEl || !host?.isConnected) {
      unmountNow();
      return;
    }
    if (prefersReducedMotion()) {
      unmountNow();
      return;
    }
    toastEl.classList.add('is-exiting');
    clearExitTimer();
    exitTimer = window.setTimeout(() => {
      exitTimer = undefined;
      if (!modalOpen) unmountNow();
    }, EXIT_ANIM_MS);
  };

  const updateZoomUi = (): void => {
    const t = COPY[currentLang];
    if (stageEl) {
      stageEl.classList.toggle('is-zoomed', zoomed && !sliceMode);
      stageEl.classList.toggle('is-sliced', sliceMode);
    }
    if (previewBtn) {
      previewBtn.classList.toggle('is-zoomed', zoomed);
      previewBtn.setAttribute('aria-label', zoomed ? t.zoomOut : t.zoomIn);
    }
    if (previewImg) {
      if (zoomed && currentSingleLogicalWidth > 0) {
        previewImg.style.width = `${currentSingleLogicalWidth}px`;
      } else {
        previewImg.style.width = '';
      }
    }
  };

  const toggleSingleZoom = (): void => {
    if (sliceMode || !currentSingleUrl) return;
    zoomed = !zoomed;
    updateZoomUi();
  };

  const openSliceZoom = (url: string, logicalWidth: number): void => {
    if (!zoomOverlayEl || !zoomOverlayImg) return;
    sliceZoomedUrl = url;
    zoomOverlayImg.src = url;
    zoomOverlayImg.style.width = logicalWidth > 0 ? `${logicalWidth}px` : '';
    zoomOverlayImg.alt = COPY[currentLang].zoomOut;
    zoomOverlayEl.classList.remove('hidden');
  };

  const closeSliceZoom = (): void => {
    sliceZoomedUrl = null;
    if (zoomOverlayEl) zoomOverlayEl.classList.add('hidden');
    if (zoomOverlayImg) zoomOverlayImg.removeAttribute('src');
  };

  const syncControlLabelsAndState = (): void => {
    const t = COPY[currentLang];
    if (titleEl) titleEl.textContent = t.dialogTitle;
    if (dialogEl) dialogEl.setAttribute('aria-label', t.dialogTitle);
    if (closeBtn) closeBtn.setAttribute('aria-label', t.close);
    if (previewImg) previewImg.alt = t.previewAlt;
    if (frameGroupEl) frameGroupEl.setAttribute('aria-label', t.frameGroupLabel);
    if (toggleGroupEl) toggleGroupEl.setAttribute('aria-label', t.optionsGroupLabel);

    // Frame chips
    if (frameGroupEl) {
      frameGroupEl.replaceChildren();
      for (const chipDef of FRAME_CHIPS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip';
        btn.setAttribute('data-frame', chipDef.id);
        btn.setAttribute('aria-pressed', String(currentPrefs.frame === chipDef.id));
        btn.disabled = busy;
        const dot = document.createElement('span');
        dot.className = 'swatch-dot';
        dot.style.background = chipDef.swatch;
        dot.setAttribute('aria-hidden', 'true');
        btn.append(dot, document.createTextNode(t.frames[chipDef.id]));
        btn.addEventListener('click', () => applyPrefPatch({ frame: chipDef.id }));
        frameGroupEl.appendChild(btn);
      }
    }

    // Toggle chips
    const hasAnonymizeZones = (currentShot?.anonymizeZones.length ?? 0) > 0;
    if (toggleGroupEl) {
      toggleGroupEl.replaceChildren();
      const toggles: ReadonlyArray<{
        key: 'showSourceUrl' | 'showQrCode' | 'anonymizeReplies' | 'cleanMode';
        label: string;
        pressed: boolean;
        disabled: boolean;
      }> = [
        {
          key: 'showSourceUrl',
          label: t.showSourceUrl,
          pressed: currentPrefs.showSourceUrl,
          disabled: busy,
        },
        {
          key: 'showQrCode',
          label: t.showQrCode,
          pressed: currentPrefs.showQrCode,
          disabled: busy,
        },
        {
          key: 'anonymizeReplies',
          label: t.anonymizeReplies,
          pressed: hasAnonymizeZones ? currentPrefs.anonymizeReplies : false,
          disabled: busy || !hasAnonymizeZones,
        },
        {
          key: 'cleanMode',
          label: t.cleanMode,
          pressed: currentPrefs.cleanMode,
          disabled: busy,
        },
      ];
      for (const item of toggles) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip';
        btn.setAttribute('data-toggle', item.key);
        btn.setAttribute('aria-pressed', String(item.pressed));
        btn.disabled = item.disabled;
        btn.textContent = item.label;
        btn.addEventListener('click', () => {
          if (item.key === 'cleanMode') {
            void handleCleanModeToggle();
          } else {
            applyPrefPatch({ [item.key]: !currentPrefs[item.key] });
          }
        });
        toggleGroupEl.appendChild(btn);
      }
    }

    // Smart slice toggle
    if (sliceToggleBtn) {
      sliceToggleBtn.classList.toggle('hidden', !canSmartSlice);
      sliceToggleBtn.setAttribute('aria-pressed', String(sliceMode));
      sliceToggleBtn.disabled = busy;
      sliceToggleBtn.replaceChildren(
        makeIcon(ICONS.slice, 13),
        document.createTextNode(t.smartSlice),
      );
    }

    // Footer buttons
    if (downloadBtn) {
      downloadBtn.disabled = busy || (!currentSingleBlob && renderedSlices.length === 0);
      setBtnContent(downloadBtn, 'download', sliceMode ? t.downloadAll : t.download);
    }
    if (copyBtn) {
      copyBtn.disabled = busy || (!currentSingleBlob && renderedSlices.length === 0);
      setBtnContent(copyBtn, 'copy', sliceMode ? t.copyPage : t.copy);
    }

    updateZoomUi();
  };

  const renderSlicesDom = (): void => {
    if (!slicesGridEl || !currentShot) return;
    const t = COPY[currentLang];
    const dpr = currentShot.dpr || 1;
    slicesGridEl.replaceChildren();

    for (const item of renderedSlices) {
      const card = document.createElement('div');
      card.className = 'slice-card';
      card.setAttribute('data-slice-index', String(item.page.index));
      card.setAttribute('aria-current', String(item.page.index === activeSliceIndex));
      card.addEventListener('click', () => {
        activeSliceIndex = item.page.index;
        for (const el of slicesGridEl?.querySelectorAll('.slice-card') ?? []) {
          el.setAttribute(
            'aria-current',
            String(el.getAttribute('data-slice-index') === String(activeSliceIndex)),
          );
        }
      });

      const imgBtn = document.createElement('button');
      imgBtn.type = 'button';
      imgBtn.className = 'slice-img-btn';
      imgBtn.setAttribute('aria-label', t.zoomIn);
      imgBtn.addEventListener('click', () => {
        activeSliceIndex = item.page.index;
        openSliceZoom(item.url, Math.round(item.page.width / dpr));
      });

      const img = document.createElement('img');
      img.className = 'slice-img';
      img.src = item.url;
      img.alt = t.slicePreviewAlt(item.page.index, item.page.total);
      imgBtn.appendChild(img);

      const bar = document.createElement('div');
      bar.className = 'slice-bar';

      const num = document.createElement('span');
      num.className = 'slice-num';
      num.textContent = `${item.page.index}/${item.page.total}`;

      const pageCopyBtn = document.createElement('button');
      pageCopyBtn.type = 'button';
      pageCopyBtn.className = 'btn btn-sm';
      pageCopyBtn.setAttribute('data-slice-copy', String(item.page.index));
      pageCopyBtn.setAttribute('aria-label', t.copySliceAria(item.page.index, item.page.total));
      setBtnContent(pageCopyBtn, 'copy', t.copy);
      pageCopyBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        activeSliceIndex = item.page.index;
        void copySlice(item, pageCopyBtn);
      });

      bar.append(num, pageCopyBtn);
      card.append(imgBtn, bar);
      slicesGridEl.appendChild(card);
    }
  };

  const copySlice = async (
    item: RenderedSliceItem,
    triggerBtn?: HTMLButtonElement,
  ): Promise<void> => {
    const t = COPY[currentLang];
    const ok = await writeBlobToClipboard(Promise.resolve(item.blob));
    if (ok) {
      setStatusBadge(t.copiedPage(item.page.index, item.page.total), 'copied');
      if (triggerBtn) {
        setBtnContent(triggerBtn, 'check', t.copy, true);
        window.setTimeout(() => {
          if (triggerBtn.isConnected) setBtnContent(triggerBtn, 'copy', COPY[currentLang].copy);
        }, COPY_ICON_RESET_MS);
      }
      flashCopyButtonCheck();
    } else {
      setStatusBadge(t.copyFailed, 'error');
    }
  };

  const renderPreview = async (
    sessionId: number,
    options: { autoCopy?: boolean } = {},
  ): Promise<void> => {
    if (!currentShot) return;
    const shot = currentShot;
    const t = COPY[currentLang];

    if (sliceMode) {
      const pages = deps.renderSlices(shot, currentPrefs);
      const blobs = await Promise.all(pages.map((page) => deps.toBlob(page.canvas)));
      if (sessionId !== activeSessionId) return;

      revokeAllUrls();
      renderedSlices = pages.map((page, i) => ({
        page,
        blob: blobs[i]!,
        url: createTrackedUrl(blobs[i]!),
      }));
      if (activeSliceIndex < 1 || activeSliceIndex > renderedSlices.length) {
        activeSliceIndex = 1;
      }
      currentSingleBlob = renderedSlices[0]?.blob ?? null;
      currentSingleUrl = renderedSlices[0]?.url ?? null;
      previewBtn?.classList.add('hidden');
      slicesGridEl?.classList.remove('hidden');
      closeSliceZoom();
      renderSlicesDom();
      syncControlLabelsAndState();

      if (options.autoCopy && renderedSlices[activeSliceIndex - 1]) {
        const target = renderedSlices[activeSliceIndex - 1]!;
        const ok = await writeBlobToClipboard(Promise.resolve(target.blob));
        if (sessionId !== activeSessionId) return;
        setStatusBadge(
          ok ? t.copiedPage(target.page.index, target.page.total) : t.ready,
          ok ? 'copied' : 'neutral',
        );
      }
      return;
    }

    const framed = deps.renderFramed(shot, currentPrefs);
    const blobPromise = deps.toBlob(framed.canvas);

    // 若在用户点击同步帧内（autoCopy），立刻发起剪贴板写入以保住浏览器瞬时用户激活态
    const clipboardPromise = options.autoCopy
      ? writeBlobToClipboard(blobPromise)
      : Promise.resolve<boolean | null>(null);

    const blob = await blobPromise;
    if (sessionId !== activeSessionId) return;

    revokeAllUrls();
    currentSingleBlob = blob;
    currentSingleUrl = createTrackedUrl(blob);
    currentSingleLogicalWidth = Math.round(framed.width / (shot.dpr || 1));

    slicesGridEl?.classList.add('hidden');
    previewBtn?.classList.remove('hidden');
    if (previewImg && currentSingleUrl) previewImg.src = currentSingleUrl;
    closeSliceZoom();
    syncControlLabelsAndState();

    const copied = await clipboardPromise;
    if (sessionId !== activeSessionId) return;
    if (copied === true) {
      setStatusBadge(t.copied, 'copied');
      flashCopyButtonCheck();
    } else if (copied === false) {
      setStatusBadge(t.ready, 'neutral');
    }
  };

  const applyPrefPatch = (patch: Partial<TweetShotPrefs>): void => {
    if (busy || !currentShot) return;
    currentPrefs = { ...currentPrefs, ...patch };
    void deps.setPrefs(patch).catch(() => undefined);
    const sessionId = activeSessionId;
    void renderPreview(sessionId, { autoCopy: !sliceMode }).catch(() => {
      if (sessionId === activeSessionId) setStatusBadge(COPY[currentLang].captureFailed, 'error');
    });
  };

  const handleCleanModeToggle = async (): Promise<void> => {
    if (busy || !currentShot) return;
    const nextClean = !currentPrefs.cleanMode;
    currentPrefs = { ...currentPrefs, cleanMode: nextClean };
    void deps.setPrefs({ cleanMode: nextClean }).catch(() => undefined);

    const focal = currentFocalArticle;
    const connectedArticles = currentArticles.filter((el) => el.isConnected);
    if (!focal?.isConnected || connectedArticles.length === 0) {
      syncControlLabelsAndState();
      setStatusBadge(COPY[currentLang].leftViewport, 'neutral');
      return;
    }

    const sessionId = activeSessionId;
    busy = true;
    syncControlLabelsAndState();
    setStatusBadge(COPY[currentLang].recapturing, 'neutral');

    try {
      const updatedShot = await deps.captureShot({
        articles: connectedArticles,
        excludedArticles: currentExcluded.filter((el) => el.isConnected),
        focalArticle: focal,
        cleanMode: currentPrefs.cleanMode,
        autoExpandMore: currentPrefs.autoExpandMore,
        pageTheme: currentShot.pageTheme,
      });
      if (sessionId !== activeSessionId) return;
      currentShot = updatedShot;
      canSmartSlice = deps.shouldSlice(updatedShot.width, updatedShot.height);
      if (!canSmartSlice) sliceMode = false;
      busy = false;
      await renderPreview(sessionId, { autoCopy: false });
      if (sessionId === activeSessionId) setStatusBadge(COPY[currentLang].ready, 'neutral');
    } catch {
      if (sessionId !== activeSessionId) return;
      busy = false;
      syncControlLabelsAndState();
      setStatusBadge(COPY[currentLang].captureFailed, 'error');
    }
  };

  const toggleSliceMode = (): void => {
    if (busy || !canSmartSlice || !currentShot) return;
    sliceMode = !sliceMode;
    zoomed = false;
    activeSliceIndex = 1;
    const sessionId = activeSessionId;
    void renderPreview(sessionId, { autoCopy: false }).catch(() => {
      if (sessionId === activeSessionId) setStatusBadge(COPY[currentLang].captureFailed, 'error');
    });
  };

  const handleCopyCurrent = (): void => {
    if (busy) return;
    const t = COPY[currentLang];
    if (sliceMode) {
      const item = renderedSlices[activeSliceIndex - 1] ?? renderedSlices[0];
      if (!item) return;
      void copySlice(item);
      return;
    }
    if (!currentSingleBlob) return;
    const blob = currentSingleBlob;
    void writeBlobToClipboard(Promise.resolve(blob)).then((ok) => {
      if (!modalOpen) return;
      if (ok) {
        setStatusBadge(t.copied, 'copied');
        flashCopyButtonCheck();
      } else {
        setStatusBadge(t.copyFailed, 'error');
      }
    });
  };

  const handleDownload = (): void => {
    if (busy || !currentShot) return;
    const shot = currentShot;
    if (sliceMode && renderedSlices.length > 0) {
      const items = [...renderedSlices];
      items.forEach((item, idx) => {
        if (idx === 0) {
          if (item.url) triggerBlobDownload(item.url, buildDownloadName(shot, item.page));
        } else {
          window.setTimeout(() => {
            if (item.url) triggerBlobDownload(item.url, buildDownloadName(shot, item.page));
          }, idx * MULTI_DOWNLOAD_GAP_MS);
        }
      });
      return;
    }
    if (currentSingleUrl) {
      triggerBlobDownload(currentSingleUrl, buildDownloadName(shot));
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!modalOpen || !host?.isConnected) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (sliceZoomedUrl) {
        closeSliceZoom();
        return;
      }
      if (zoomed) {
        zoomed = false;
        updateZoomUi();
        return;
      }
      close();
      return;
    }

    const mod = event.metaKey || event.ctrlKey;
    if (!mod || event.altKey) return;
    const key = event.key.toLowerCase();

    if (key === 'c') {
      const selection = typeof window.getSelection === 'function' ? window.getSelection() : null;
      if (selection && String(selection).length > 0) return;
      event.preventDefault();
      event.stopPropagation();
      handleCopyCurrent();
      return;
    }

    if (key === 's') {
      event.preventDefault();
      event.stopPropagation();
      handleDownload();
    }
  };

  const bindKeydown = (): void => {
    if (keydownBound) return;
    window.addEventListener('keydown', onKeyDown, true);
    keydownBound = true;
  };

  const unbindKeydown = (): void => {
    if (!keydownBound) return;
    window.removeEventListener('keydown', onKeyDown, true);
    keydownBound = false;
  };

  const unmountNow = (): void => {
    clearToastTimer();
    clearExitTimer();
    clearCopyIconTimer();
    unbindKeydown();
    disconnectThemeObserver();
    revokeAllUrls();
    modalOpen = false;
    zoomed = false;
    sliceMode = false;
    busy = false;
    currentShot = null;
    currentSingleBlob = null;
    currentArticles = [];
    currentExcluded = [];
    currentFocalArticle = null;
    host?.remove();
    host = null;
    shadow = null;
    toastEl = null;
    backdropEl = null;
    dialogEl = null;
    titleEl = null;
    statusBadgeEl = null;
    closeBtn = null;
    stageEl = null;
    previewBtn = null;
    previewImg = null;
    slicesGridEl = null;
    zoomOverlayEl = null;
    zoomOverlayImg = null;
    frameGroupEl = null;
    toggleGroupEl = null;
    sliceToggleBtn = null;
    downloadBtn = null;
    copyBtn = null;
  };

  const restoreFocus = (): void => {
    const target = previousFocusEl;
    previousFocusEl = null;
    if (target && target.isConnected && typeof target.focus === 'function') {
      target.focus({ preventScroll: true });
    }
  };

  const close = (): void => {
    activeSessionId += 1;
    const wasModalOpen = modalOpen;
    modalOpen = false;
    clearToastTimer();
    clearCopyIconTimer();
    unbindKeydown();

    if (!host?.isConnected) {
      unmountNow();
      if (wasModalOpen) restoreFocus();
      return;
    }

    if (!wasModalOpen || prefersReducedMotion()) {
      unmountNow();
      if (wasModalOpen) restoreFocus();
      return;
    }

    backdropEl?.classList.add('is-exiting');
    clearExitTimer();
    exitTimer = window.setTimeout(() => {
      exitTimer = undefined;
      unmountNow();
      restoreFocus();
    }, EXIT_ANIM_MS);
  };

  const dispose = (): void => {
    activeSessionId += 1;
    previousFocusEl = null;
    unmountNow();
  };

  const openModalForShot = async (
    sessionId: number,
    shot: CapturedTweetShot,
    options: {
      pageTheme: ContentPageTheme;
      initialStatus?: { text: string; tone: 'neutral' | 'copied' | 'error' };
      autoCopy: boolean;
    },
  ): Promise<void> => {
    ensureHost(options.pageTheme);
    hideToast();
    currentShot = shot;
    canSmartSlice = deps.shouldSlice(shot.width, shot.height);
    sliceMode = false;
    zoomed = false;
    activeSliceIndex = 1;
    modalOpen = true;

    backdropEl?.classList.remove('hidden', 'is-exiting');
    syncControlLabelsAndState();
    bindKeydown();

    await renderPreview(sessionId, { autoCopy: options.autoCopy });
    if (sessionId !== activeSessionId) return;

    if (options.initialStatus) {
      setStatusBadge(options.initialStatus.text, options.initialStatus.tone);
    }
    copyBtn?.focus({ preventScroll: true });
  };

  const run = async (article: Element, options: TweetShotOpenOptions): Promise<void> => {
    const sessionId = ++activeSessionId;
    currentLang = options.lang;
    const t = COPY[currentLang];

    previousFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (modalOpen) {
      modalOpen = false;
      backdropEl?.classList.add('hidden');
      unbindKeydown();
    }

    const prefs = await deps.getPrefs().catch(() => ({ ...DEFAULT_TWEET_SHOT_PREFS }));
    if (sessionId !== activeSessionId) return;
    currentPrefs = prefs;

    // 详情页非静默模式：先弹出范围选择器
    let targetArticles: Element[] = [article];
    let excludedArticles: Element[] = [];
    if (options.isFocal && !options.silent) {
      const picked = await deps.openRangePicker({
        focalArticle: article,
        lang: options.lang,
        pageTheme: options.pageTheme,
      });
      if (sessionId !== activeSessionId) return;
      if (!picked || picked.articles.length === 0) {
        restoreFocus();
        return;
      }
      targetArticles = picked.articles;
      excludedArticles = picked.excluded;
    }

    currentArticles = targetArticles;
    currentExcluded = excludedArticles;
    currentFocalArticle = article;

    ensureHost(options.pageTheme);
    showToast(t.capturing, 'loading');

    let shot: CapturedTweetShot;
    try {
      shot = await deps.captureShot({
        articles: targetArticles,
        excludedArticles,
        focalArticle: article,
        cleanMode: currentPrefs.cleanMode,
        autoExpandMore: currentPrefs.autoExpandMore,
        pageTheme: options.pageTheme,
        onProgress: (progress: TweetShotCaptureProgress) => {
          if (sessionId !== activeSessionId) return;
          if (progress.stage === 'stitching') {
            showToast(t.stitching, 'loading');
          } else if (progress.stage === 'capturing' && progress.total && progress.total > 1) {
            showToast(t.capturingStep(progress.current, progress.total), 'loading');
          } else {
            showToast(t.capturing, 'loading');
          }
        },
      });
    } catch (error) {
      if (sessionId !== activeSessionId) return;
      if (error instanceof TweetShotCaptureError && error.code === 'permission-denied') {
        showToast(t.permissionRequired, 'error', PERMISSION_TOAST_DISMISS_MS);
      } else {
        showToast(t.captureFailed, 'error', ERROR_TOAST_DISMISS_MS);
      }
      return;
    }
    if (sessionId !== activeSessionId) return;

    // 极速静默模式（Alt/Option + 点击）：直接装裱 → 写剪贴板 → 自动消失轻吐司；失败则降级打开预览弹层
    if (options.silent) {
      try {
        const framed = deps.renderFramed(shot, currentPrefs);
        const blob = await deps.toBlob(framed.canvas);
        if (sessionId !== activeSessionId) return;
        const copied = await writeBlobToClipboard(Promise.resolve(blob));
        if (sessionId !== activeSessionId) return;
        if (copied) {
          showToast(
            isMacPlatform() ? t.copiedSilentMac : t.copiedSilentWin,
            'success',
            SILENT_TOAST_DISMISS_MS,
          );
          return;
        }
        // 写剪贴板失败：降级打开完整预览层让用户点复制或下载
        await openModalForShot(sessionId, shot, {
          pageTheme: options.pageTheme,
          initialStatus: { text: t.copyFailed, tone: 'error' },
          autoCopy: false,
        });
        return;
      } catch {
        if (sessionId !== activeSessionId) return;
        showToast(t.captureFailed, 'error', ERROR_TOAST_DISMISS_MS);
        return;
      }
    }

    // 标准预览与微调弹层
    try {
      await openModalForShot(sessionId, shot, {
        pageTheme: options.pageTheme,
        autoCopy: true,
      });
    } catch {
      if (sessionId !== activeSessionId) return;
      showToast(t.captureFailed, 'error', ERROR_TOAST_DISMISS_MS);
    }
  };

  return { run, close, dispose };
}
