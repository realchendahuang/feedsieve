/**
 * X 文章编辑器增强（内容脚本，只在 /compose/articles 下生效）：
 *
 * - 粘贴 Markdown 自动转成 X 文章格式（转换规则见 markdown-article.ts）。
 *   做法：拦下这次粘贴，换成转换好的 HTML 再交给 X 自己的编辑器粘贴，所以 ⌘Z 照常能撤销。
 *   ⌘⇧V / Ctrl+Shift+V 粘贴原文不转换；从网页、Word 复制来的带格式内容不接管。
 * - 右下角小面板：正文字数、预计阅读时长、小标题大纲（点击跳转）、导入 .md 文件、复制为 Markdown。
 * - 本地图片：Markdown 里的相对路径 / Obsidian 嵌入先变成「🖼 图片 N」占位段；面板出现
 *   「插入图片（N）」，选好文件后走 X 自己的「插入 › 媒体」上传入口换成真正的图片对象。
 * - 本机备份：编辑时把标题和正文（转成 Markdown）存进 storage.local，每篇留 5 个版本，
 *   X 编辑器出问题或误删时可以在面板「发帖 › 文章备份」里复制回来。
 *
 * 不替你点「发布」，内容不离开本机。
 */
import type { UiLanguage } from '../platform/i18n';
import { articleToMarkdown, articleToPlainText, readArticleBlocks } from './article-export';
import { insertLocalImages, readImageSlots } from './article-images';
import {
  htmlHasStructure,
  looksLikeMarkdown,
  markdownToArticle,
  textStats,
} from './markdown-article';
import { saveBackup } from './schedule-store';

const EDITOR_SELECTOR =
  ':is([data-article-part="body"][contenteditable="true"], [data-article-part="body"] [contenteditable="true"], [data-testid="composer"], .DraftEditor-editorContainer [contenteditable="true"], [role="textbox"][contenteditable="true"])';
const TITLE_SELECTOR =
  'textarea[data-article-part="title"], textarea[name="文章标题"], textarea[name="Article title"], [data-testid="twitter-article-title"] textarea';
const nativeTextareaDescriptor = Object.getOwnPropertyDescriptor(
  HTMLTextAreaElement.prototype,
  'value',
);
const PANEL_ID = 'feedsieve-article-panel';
const STYLE_ID = 'feedsieve-article-styles';
const TOAST_ID = 'feedsieve-article-toast';
const ARTICLE_PATH = /^\/compose\/articles\/edit\/(\d{1,25})/;
/** 编辑停下来这么久后存一次备份 */
const BACKUP_DEBOUNCE_MS = 5_000;

const COPY = {
  zh: {
    outline: '大纲',
    stats: (chars: number, words: number, minutes: number) =>
      `${chars.toLocaleString()} 字${words ? ` · ${words.toLocaleString()} 词` : ''} · ${minutes} 分钟`,
    importMd: '导入 Markdown 文件',
    copyMd: '复制为 Markdown',
    copied: '已复制 Markdown',
    copyFailed: '复制失败',
    collapse: '收起',
    expand: '展开',
    converted: '已按 Markdown 排版 · ⌘Z 撤销',
    convertedWithImages: (n: number) => `已排版 · ${n} 张本地图片待插入`,
    imported: '已导入',
    importFailed: '导入失败',
    insertImages: (n: number) => `插入图片（${n}）`,
    imageInserting: '正在插入图片…',
    imageInserted: (n: number) => `已插入 ${n} 张图片`,
    imageInsertedLeft: (n: number, left: number) => `已插入 ${n} 张，还剩 ${left} 张待插入`,
    imageInsertFailed: '图片插入失败，可手动插入或撤销',
  },
  en: {
    outline: 'Outline',
    stats: (chars: number, words: number, minutes: number) =>
      `${chars ? `${chars.toLocaleString()} chars · ` : ''}${words.toLocaleString()} words · ${minutes} min`,
    importMd: 'Import Markdown file',
    copyMd: 'Copy as Markdown',
    copied: 'Markdown copied',
    copyFailed: 'Copy failed',
    collapse: 'Collapse',
    expand: 'Expand',
    converted: 'Formatted from Markdown · ⌘Z to undo',
    convertedWithImages: (n: number) => `Formatted · ${n} local image${n > 1 ? 's' : ''} to insert`,
    imported: 'Imported',
    importFailed: 'Import failed',
    insertImages: (n: number) => `Insert images (${n})`,
    imageInserting: 'Inserting images…',
    imageInserted: (n: number) => `Inserted ${n} image${n > 1 ? 's' : ''}`,
    imageInsertedLeft: (n: number, left: number) => `Inserted ${n}; ${left} still to insert`,
    imageInsertFailed: 'Image insert failed; insert manually or undo',
  },
} as const;

/** 把 HTML 交给 X 的编辑器粘贴（Draft.js 走它自己的 HTML 转换，撤销栈正常）。 */
export function pasteHtml(editor: Element, html: string, text: string): void {
  const data = new DataTransfer();
  data.setData('text/html', html);
  data.setData('text/plain', text);
  editor.dispatchEvent(
    new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
  );
}

/** 编辑器里的小标题（兼容 Draft.js `h1/h2[data-block="true"]` 与 2026-12 x-web Lexical `h1/h2/h3`）。 */
export function readOutline(
  editor: Element,
): Array<{ level: 1 | 2 | 3; text: string; element: Element }> {
  return readArticleBlocks(editor)
    .filter(
      (element) => element.tagName === 'H1' || element.tagName === 'H2' || element.tagName === 'H3',
    )
    .map((element) => {
      const level: 1 | 2 | 3 = element.tagName === 'H1' ? 1 : element.tagName === 'H2' ? 2 : 3;
      return {
        level,
        text: (element.textContent ?? '').trim(),
        element,
      };
    })
    .filter((item) => item.text.length > 0);
}

function editorText(editor: Element): string {
  return articleToPlainText(editor);
}

function ensureArticleStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #${PANEL_ID} {
      position: fixed; right: 16px; bottom: 16px; z-index: var(--fs-tone-z-dock, 40); width: 240px; max-height: 50vh;
      display: flex; flex-direction: column; overflow: hidden;
      border: 1px solid var(--fs-tone-glass-border, rgba(26, 26, 23, 0.085));
      border-radius: 14px; corner-shape: var(--fs-tone-corner, superellipse(1.75));
      background: var(--fs-article-bg, var(--fs-tone-glass-bg, rgba(25, 25, 24, 0.94)));
      backdrop-filter: blur(18px) saturate(165%); -webkit-backdrop-filter: blur(18px) saturate(165%);
      color: var(--fs-article-fg, var(--fs-tone-ink, #f0f0ec));
      box-shadow: var(--fs-tone-glass-shadow, 0 20px 48px rgba(26, 26, 23, 0.14));
      font: 13px/1.4 var(--fs-tone-sans, "InterVariable", "Inter", "MiSans VF", "MiSans", -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", sans-serif);
    }
    #${PANEL_ID} .fs-ap-head { display: flex; align-items: center; gap: 6px; padding: 8px 8px 8px 12px; }
    #${PANEL_ID} .fs-ap-title { font-weight: 600; letter-spacing: -0.01em; }
    #${PANEL_ID} .fs-ap-stats { flex: 1; min-width: 0; color: var(--fs-tone-ink-muted, #504f4a); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #${PANEL_ID} button {
      display: inline-flex; align-items: center; justify-content: center; flex: none;
      width: 26px; height: 26px; padding: 0; border: 0; border-radius: 999px;
      background: transparent; color: inherit; cursor: pointer;
      transition: background-color 140ms var(--fs-tone-ease, cubic-bezier(0.23, 1, 0.32, 1));
    }
    #${PANEL_ID} button:hover { background: var(--fs-tone-hover, rgba(26, 26, 23, 0.06)); }
    #${PANEL_ID} button:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    #${PANEL_ID} svg { width: 16px; height: 16px; }
    #${PANEL_ID} ol { list-style: none; margin: 0; padding: 0 6px 8px; overflow: auto; }
    #${PANEL_ID} ol:empty { display: none; }
    #${PANEL_ID} li button {
      display: block; width: 100%; height: auto; padding: 4px 6px; border-radius: 7px; corner-shape: var(--fs-tone-corner, superellipse(1.75));
      text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font: inherit;
    }
    #${PANEL_ID} li.fs-ap-l2 button { padding-left: 18px; color: var(--fs-tone-ink-muted, #504f4a); }
    #${PANEL_ID} li.fs-ap-l3 button { padding-left: 30px; color: var(--fs-tone-ink-muted, #504f4a); }
    #${PANEL_ID} .fs-ap-image-row { padding: 0 6px 6px; }
    #${PANEL_ID} .fs-ap-image-row button {
      display: flex; align-items: center; justify-content: flex-start; gap: 6px;
      width: 100%; height: auto; padding: 6px 8px; border-radius: 8px; corner-shape: var(--fs-tone-corner, superellipse(1.75)); font: inherit;
    }
    #${PANEL_ID} .fs-ap-image-row button:hover { background: var(--fs-tone-hover, rgba(9, 9, 11, 0.05)); }
    #${PANEL_ID}.is-collapsed ol { display: none; }
    #${TOAST_ID} {
      position: fixed; left: 50%; bottom: 24px; z-index: var(--fs-tone-z-toast, 70); transform: translateX(-50%);
      padding: 8px 16px; border-radius: 999px; corner-shape: round;
      border: 1px solid var(--fs-tone-floating-dark-border, rgba(250, 250, 250, 0.14));
      background: var(--fs-tone-floating-dark-bg, rgba(18, 18, 20, 0.94));
      backdrop-filter: blur(16px) saturate(155%); -webkit-backdrop-filter: blur(16px) saturate(155%);
      color: var(--fs-tone-floating-dark-fg, #fafafa);
      box-shadow: var(--fs-tone-glass-shadow, 0 18px 44px -8px rgba(9, 9, 11, 0.22));
      font: 500 13px/1.35 var(--fs-tone-sans, "InterVariable", "Inter", "MiSans VF", "MiSans", -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", sans-serif);
      pointer-events: none;
    }
    .fs-ap-flash { animation: fs-ap-flash 1.2s ease-out; }
    @keyframes fs-ap-flash { from { background: var(--fs-tone-warning-soft, #fcf8e3); } to { background: transparent; } }
    @media (prefers-reduced-transparency: reduce) {
      #${PANEL_ID} { background: var(--fs-tone-surface, #ffffff); backdrop-filter: none; -webkit-backdrop-filter: none; }
      #${TOAST_ID} { background: #161618; backdrop-filter: none; -webkit-backdrop-filter: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      .fs-ap-flash { animation: none; }
    }
  `;
  (document.head ?? document.documentElement).append(style);
}

const SVG_NS = 'http://www.w3.org/2000/svg';

type SvgShape =
  | { tag: 'path'; attrs: Record<string, string> }
  | { tag: 'rect'; attrs: Record<string, string> }
  | { tag: 'circle'; attrs: Record<string, string> };

const ICON_SHAPES = {
  // lucide copy / file-down / image / chevron-down / chevron-up（ISC License）
  copy: [
    { tag: 'rect', attrs: { width: '14', height: '14', x: '8', y: '8', rx: '2' } },
    {
      tag: 'path',
      attrs: { d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' },
    },
  ],
  import: [
    {
      tag: 'path',
      attrs: { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z' },
    },
    { tag: 'path', attrs: { d: 'M14 2v4a2 2 0 0 0 2 2h4' } },
    { tag: 'path', attrs: { d: 'M12 18v-6' } },
    { tag: 'path', attrs: { d: 'm9 15 3 3 3-3' } },
  ],
  image: [
    { tag: 'rect', attrs: { width: '18', height: '18', x: '3', y: '3', rx: '2', ry: '2' } },
    { tag: 'circle', attrs: { cx: '9', cy: '9', r: '2' } },
    { tag: 'path', attrs: { d: 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21' } },
  ],
  down: [{ tag: 'path', attrs: { d: 'm6 9 6 6 6-6' } }],
  up: [{ tag: 'path', attrs: { d: 'm18 15-6-6-6 6' } }],
} as const satisfies Record<string, readonly SvgShape[]>;

type IconName = keyof typeof ICON_SHAPES;

function createIcon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const shape of ICON_SHAPES[name]) {
    const child = document.createElementNS(SVG_NS, shape.tag);
    for (const [key, value] of Object.entries(shape.attrs)) {
      child.setAttribute(key, value);
    }
    svg.append(child);
  }
  return svg;
}

export interface ArticleHelperDeps {
  getLanguage: () => UiLanguage;
}

const onArticlePage = () => ARTICLE_PATH.test(location.pathname);
const articleId = () => ARTICLE_PATH.exec(location.pathname)?.[1] ?? null;
const titleValue = () => document.querySelector<HTMLTextAreaElement>(TITLE_SELECTOR)?.value ?? '';
const editor = () => (onArticlePage() ? document.querySelector(EDITOR_SELECTOR) : null);

function currentMarkdown(editorEl: Element): string {
  return articleToMarkdown(editorEl, titleValue());
}

/** 标题框是空的才填（不覆盖你已经写好的标题）；填完把焦点还给正文。 */
function fillTitle(title: string, editorEl: Element): void {
  const input = document.querySelector<HTMLTextAreaElement>(TITLE_SELECTOR);
  if (!input || input.value.trim() !== '') return;
  input.focus();
  input.select();
  // execCommand 走浏览器原生输入，X 的受控组件能收到；失败时走原生 value setter + input 事件
  const ok =
    typeof document.execCommand === 'function' && document.execCommand('insertText', false, title);
  if (!ok || input.value !== title) {
    if (nativeTextareaDescriptor?.set) nativeTextareaDescriptor.set.call(input, title);
    else input.value = title;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  (editorEl as HTMLElement).focus();
}

function convertAndPaste(editorEl: Element, markdown: string): number {
  const result = markdownToArticle(markdown);
  if (result.html) pasteHtml(editorEl, result.html, result.text);
  // 等 X 把这次粘贴提交完再动焦点：粘贴还没渲染时就让编辑器失焦，它会拿粘贴前的内容覆盖回去
  if (result.title) {
    const title = result.title;
    setTimeout(() => fillTitle(title, editorEl), 300);
  }
  return result.images.length;
}

/** 光标放到正文最后（Draft / Lexical 靠 selectionchange 同步选区，等一下再粘贴）。 */
async function caretToEnd(editorEl: HTMLElement): Promise<void> {
  editorEl.focus();
  const texts = editorEl.querySelectorAll('[data-text="true"], [data-lexical-text="true"]');
  const last = texts[texts.length - 1];
  const selection = getSelection();
  if (!selection) return;
  const range = document.createRange();
  if (last?.firstChild) range.setStart(last.firstChild, last.firstChild.textContent?.length ?? 0);
  else {
    const blocks = readArticleBlocks(editorEl);
    const node = blocks[blocks.length - 1] ?? editorEl;
    range.selectNodeContents(node);
    range.collapse(false);
  }
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  await new Promise((resolve) => setTimeout(resolve, 60));
}

function parseOpaqueRgb(bg: string): [number, number, number] | null {
  const trimmed = bg.trim().toLowerCase();
  if (!trimmed || trimmed === 'transparent') return null;
  const match =
    /^rgba?\(\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)(?:\s*[,/]\s*(\d*(?:\.\d+)?%?))?\s*\)$/.exec(
      trimmed,
    );
  if (!match) return null;
  const rawAlpha = match[4];
  if (rawAlpha !== undefined) {
    const alpha = rawAlpha.endsWith('%') ? parseFloat(rawAlpha) / 100 : parseFloat(rawAlpha);
    if (!Number.isFinite(alpha) || alpha === 0) return null;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * 探测文章页当前明暗主题：
 * 1. 优先读 html / body 的 `data-theme`（light / dark）；
 * 2. 遍历 `[document.body, document.documentElement]` 背景色并跳过 alpha === 0 的透明色；
 * 3. 最后回退 `matchMedia('(prefers-color-scheme: dark)')`。
 */
export function detectArticleTheme(): 'light' | 'dark' {
  for (const el of [document.documentElement, document.body]) {
    const attr = el?.getAttribute('data-theme')?.trim().toLowerCase();
    if (attr === 'light') return 'light';
    if (attr === 'dark' || attr === 'dim') return 'dark';
  }
  for (const el of [document.body, document.documentElement]) {
    if (!el) continue;
    const rgb = parseOpaqueRgb(getComputedStyle(el).backgroundColor);
    if (!rgb) continue;
    const [r, g, b] = rgb;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.5 ? 'dark' : 'light';
  }
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

function themeColors(panel: HTMLElement): void {
  const light = detectArticleTheme() === 'light';
  panel.style.setProperty(
    '--fs-article-bg',
    light ? 'rgba(255, 255, 255, 0.94)' : 'rgba(22, 22, 24, 0.94)',
  );
  panel.style.setProperty('--fs-article-fg', light ? '#09090b' : '#fafafa');
}

export function createArticleHelper(deps: ArticleHelperDeps) {
  let enabled = true;
  let plainUntil = 0;
  let collapsed = false;
  let observer: MutationObserver | null = null;
  let observed: Element | null = null;
  let renderTimer: ReturnType<typeof setTimeout> | null = null;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  let backupTimer: ReturnType<typeof setTimeout> | null = null;
  let started = false;
  const copy = () => COPY[deps.getLanguage()];

  function scheduleBackup(): void {
    if (backupTimer) clearTimeout(backupTimer);
    backupTimer = setTimeout(() => {
      backupTimer = null;
      const editorEl = editor();
      const id = articleId();
      if (!editorEl || !id) return;
      void saveBackup(id, {
        savedAt: Date.now(),
        title: titleValue(),
        markdown: articleToMarkdown(editorEl),
      }).catch(() => undefined);
    }, BACKUP_DEBOUNCE_MS);
  }

  function copyMarkdown(): void {
    const editorEl = editor();
    if (!editorEl) return;
    void navigator.clipboard
      .writeText(currentMarkdown(editorEl))
      .then(() => toast(copy().copied))
      .catch(() => toast(copy().copyFailed));
  }
  function toast(text: string): void {
    document.getElementById(TOAST_ID)?.remove();
    const el = document.createElement('div');
    el.id = TOAST_ID;
    el.setAttribute('role', 'status');
    el.textContent = text;
    document.body.append(el);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.remove(), 2_500);
  }

  function onPaste(event: ClipboardEvent): void {
    if (!enabled || !event.isTrusted) return;
    const target = event.target as Element | null;
    const editorEl = target?.closest?.(EDITOR_SELECTOR);
    if (!editorEl || !onArticlePage()) return;
    if (Date.now() < plainUntil) return;
    const data = event.clipboardData;
    if (!data || data.files.length > 0) return;
    const text = data.getData('text/plain');
    const html = data.getData('text/html');
    if (!looksLikeMarkdown(text) || (html && htmlHasStructure(html))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const imageCount = convertAndPaste(editorEl, text);
    toast(imageCount > 0 ? copy().convertedWithImages(imageCount) : copy().converted);
    scheduleRender();
  }

  function onKeydown(event: KeyboardEvent): void {
    if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.code === 'KeyV') {
      plainUntil = Date.now() + 1_000;
    }
  }

  function importFile(): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.md,.markdown,.mdown,.txt,text/markdown,text/plain';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      const editorEl = editor() as HTMLElement | null;
      if (!file || !editorEl) return;
      void file
        .text()
        .then(async (text) => {
          await caretToEnd(editorEl);
          const blocks = readArticleBlocks(editorEl);
          // 最后一段有字：先回车起一个新段落，否则导入的第一段会并进去
          if ((blocks[blocks.length - 1]?.textContent ?? '').trim() !== '') {
            editorEl.dispatchEvent(
              new KeyboardEvent('keydown', {
                key: 'Enter',
                code: 'Enter',
                keyCode: 13,
                bubbles: true,
                cancelable: true,
              }),
            );
            await new Promise((resolve) => setTimeout(resolve, 60));
          }
          const imageCount = convertAndPaste(editorEl, text);
          toast(imageCount > 0 ? copy().convertedWithImages(imageCount) : copy().imported);
          scheduleRender();
        })
        .catch(() => toast(copy().importFailed));
    });
    input.click();
  }

  /** 面板上的「插入图片（N）」：选本地图片文件，再逐张插到占位段。 */
  function insertImagesFromPicker(): void {
    const editorEl = editor() as HTMLElement | null;
    if (!editorEl) return;
    if (readImageSlots(editorEl).length === 0) return;
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'image/*';
    picker.multiple = true;
    picker.addEventListener('change', () => {
      const files = [...(picker.files ?? [])];
      if (files.length > 0) void runImageInsert(editorEl, files);
    });
    picker.click();
  }

  async function runImageInsert(editorEl: HTMLElement, files: File[]): Promise<void> {
    const slots = readImageSlots(editorEl);
    if (slots.length === 0) return;
    toast(copy().imageInserting);
    const result = await insertLocalImages({ host: editorEl, files, slots }).catch(() => null);
    if (!result || result.inserted === 0) toast(copy().imageInsertFailed);
    else if (result.remaining > 0)
      toast(copy().imageInsertedLeft(result.inserted, result.remaining));
    else toast(copy().imageInserted(result.inserted));
    scheduleRender();
  }

  function ensurePanel(): HTMLElement {
    let panel = document.getElementById(PANEL_ID);
    if (panel) return panel;
    panel = document.createElement('section');
    panel.id = PANEL_ID;
    panel.setAttribute('aria-label', copy().outline);
    themeColors(panel);
    document.body.append(panel);
    return panel;
  }

  function scheduleRender(): void {
    if (renderTimer) return;
    renderTimer = setTimeout(() => {
      renderTimer = null;
      render();
    }, 400);
  }

  function render(): void {
    const editorEl = enabled ? editor() : null;
    if (!editorEl) {
      document.getElementById(PANEL_ID)?.remove();
      return;
    }
    const c = copy();
    const panel = ensurePanel();
    themeColors(panel);
    panel.classList.toggle('is-collapsed', collapsed);
    const stats = textStats(editorText(editorEl));
    const outline = readOutline(editorEl);
    const imageSlots = readImageSlots(editorEl);

    const head = document.createElement('div');
    head.className = 'fs-ap-head';
    const title = Object.assign(document.createElement('span'), {
      className: 'fs-ap-title',
      textContent: c.outline,
    });
    const statsEl = Object.assign(document.createElement('span'), {
      className: 'fs-ap-stats',
      textContent: c.stats(stats.cjk, stats.words, stats.minutes),
    });
    const importButton = document.createElement('button');
    importButton.type = 'button';
    importButton.title = c.importMd;
    importButton.setAttribute('aria-label', c.importMd);
    importButton.append(createIcon('import'));
    importButton.addEventListener('click', importFile);
    const copyButton = document.createElement('button');
    copyButton.type = 'button';
    copyButton.title = c.copyMd;
    copyButton.setAttribute('aria-label', c.copyMd);
    copyButton.append(createIcon('copy'));
    copyButton.addEventListener('click', copyMarkdown);
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.title = collapsed ? c.expand : c.collapse;
    toggle.setAttribute('aria-label', toggle.title);
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.append(createIcon(collapsed ? 'up' : 'down'));
    toggle.addEventListener('click', () => {
      collapsed = !collapsed;
      render();
    });
    head.append(title, statsEl, copyButton, importButton, toggle);

    const list = document.createElement('ol');
    for (const item of outline) {
      const li = document.createElement('li');
      li.className = `fs-ap-l${item.level}`;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = item.text;
      button.title = item.text;
      button.addEventListener('click', () => {
        item.element.scrollIntoView({ block: 'center', behavior: 'smooth' });
        item.element.classList.remove('fs-ap-flash');
        void (item.element as HTMLElement).offsetWidth;
        item.element.classList.add('fs-ap-flash');
      });
      li.append(button);
      list.append(li);
    }
    if (imageSlots.length > 0) {
      const row = document.createElement('div');
      row.className = 'fs-ap-image-row';
      const button = document.createElement('button');
      button.type = 'button';
      button.title = c.insertImages(imageSlots.length);
      button.setAttribute('aria-label', c.insertImages(imageSlots.length));
      button.append(
        createIcon('image'),
        Object.assign(document.createElement('span'), {
          textContent: c.insertImages(imageSlots.length),
        }),
      );
      button.addEventListener('click', insertImagesFromPicker);
      row.append(button);
      panel.replaceChildren(head, row, list);
      return;
    }
    panel.replaceChildren(head, list);
  }

  /** 每秒看一次：进出文章页、编辑器换了节点时重新挂监听（由页面巡检驱动）。 */
  function poll(): void {
    const editorEl = enabled ? editor() : null;
    if (editorEl !== observed) {
      observer?.disconnect();
      observed = editorEl;
      if (editorEl) {
        observer = new MutationObserver(() => {
          scheduleRender();
          scheduleBackup();
        });
        observer.observe(editorEl, { childList: true, subtree: true, characterData: true });
        // 打开一篇已有的文章也先存一份（X 那边的内容就是这一版）
        scheduleBackup();
      }
      render();
    }
  }

  function start(): void {
    if (started) return;
    started = true;
    ensureArticleStyles();
    document.addEventListener('paste', onPaste, true);
    document.addEventListener('keydown', onKeydown, true);
    // 标题框不在编辑器里，改标题也要备份
    document.addEventListener('input', onTitleInput, true);
    poll();
  }

  function onTitleInput(event: Event): void {
    if (enabled && (event.target as Element | null)?.matches?.(TITLE_SELECTOR)) scheduleBackup();
  }

  function setEnabled(next: boolean): void {
    enabled = next;
    poll();
    if (!enabled) document.getElementById(PANEL_ID)?.remove();
  }

  function stop(): void {
    started = false;
    document.removeEventListener('paste', onPaste, true);
    document.removeEventListener('keydown', onKeydown, true);
    document.removeEventListener('input', onTitleInput, true);
    if (backupTimer) clearTimeout(backupTimer);
    observer?.disconnect();
    observer = null;
    observed = null;
    if (renderTimer) clearTimeout(renderTimer);
    if (toastTimer) clearTimeout(toastTimer);
    for (const id of [PANEL_ID, STYLE_ID, TOAST_ID]) document.getElementById(id)?.remove();
  }

  return { start, stop, setEnabled, render, tick: poll };
}
