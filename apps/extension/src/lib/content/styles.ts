/**
 * content script 的注入样式（ISOLATED world 无法共享样式文件，只能在这里注入）。
 * 调整主题时需要与 popup.css 同步检查基础色。
 */

import { HIDDEN_TWEET_CELL_ATTRIBUTE } from '../platform/remove-tweets';
import { ACTION_SLOT_CSS } from './action-slot';
import { MARK_ATTRIBUTE } from './page-state';

const STYLE_ELEMENT_ID = 'feedsieve-mark-styles';
const THEME_ATTRIBUTE = 'data-feedsieve-theme';

function parseOpaqueRgb(color: string): [number, number, number] | null {
  const trimmed = color.trim().toLowerCase();
  if (!trimmed || trimmed === 'transparent') return null;
  const match =
    /^rgba?\(\s*(\d+(?:\.\d+)?|\.\d+)[,\s]+(\d+(?:\.\d+)?|\.\d+)[,\s]+(\d+(?:\.\d+)?|\.\d+)(?:\s*[,/]\s*(\d+(?:\.\d+)?|\.\d+)(%?))?\s*\)$/.exec(
      trimmed,
    );
  if (!match) return null;
  if (match[4] !== undefined) {
    const rawAlpha = Number(match[4]);
    const alpha = match[5] === '%' ? rawAlpha / 100 : rawAlpha;
    if (!Number.isFinite(alpha) || alpha === 0) return null;
  }
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
  return [r, g, b];
}

/**
 * X 的主题与系统主题可独立设置：
 * 1. 新版 x-web 直接在 <html>/<body> 标 data-theme="light" | "dark"，优先读取；
 * 2. 再依次检查 body / html 的非透明 backgroundColor 亮度（跳过 rgba(0, 0, 0, 0) / transparent）；
 * 3. 若两者均透明，最后回退 matchMedia('(prefers-color-scheme: dark)')。
 */
export function detectPageTheme(): 'light' | 'dark' {
  for (const node of [document.documentElement, document.body]) {
    const explicit = node?.getAttribute('data-theme')?.trim().toLowerCase();
    if (explicit === 'dark' || explicit === 'light') return explicit;
  }
  for (const node of [document.body, document.documentElement]) {
    if (!node) continue;
    const rgb = parseOpaqueRgb(getComputedStyle(node).backgroundColor);
    if (!rgb) continue;
    const [r, g, b] = rgb;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.5 ? 'dark' : 'light';
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

/** 把当前 X 主题写进 <html>，样式表用属性选择器切换两套颜色。 */
export function syncPageTheme(): void {
  const theme = detectPageTheme();
  if (document.documentElement.getAttribute(THEME_ATTRIBUTE) !== theme) {
    document.documentElement.setAttribute(THEME_ATTRIBUTE, theme);
  }
}

let stopThemeWatch: (() => void) | null = null;

function watchPageTheme(): void {
  // 扩展重载/重复注入时不要叠第二份观察器
  stopThemeWatch?.();
  let pending = false;
  const schedule = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      syncPageTheme();
    });
  };
  const observer = new MutationObserver(schedule);
  for (const target of [document.documentElement, document.body]) {
    if (target) {
      observer.observe(target, {
        attributes: true,
        attributeFilter: ['style', 'class', 'data-theme'],
      });
    }
  }
  // X 切主题时也可能只改 <meta name="theme-color"> 或系统主题，兜一层。
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', schedule);
  stopThemeWatch = () => {
    observer.disconnect();
    media.removeEventListener('change', schedule);
    stopThemeWatch = null;
  };
}

/** 扩展被停用/重载时停掉主题观察，别让旧脚本继续响应页面切换。 */
export function unwatchPageTheme(): void {
  stopThemeWatch?.();
}

export function ensureStyles(): void {
  if (document.getElementById(STYLE_ELEMENT_ID)) {
    return;
  }
  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  // 颜色与 popup.css 同一套规则（docs/04 第 5 节）；isolated world 无法共享样式文件，两处需要同步检查。
  style.textContent = `
    /* 标黄：配色规则里黄色 = 需要你处理（见 docs/04 第 5 节）。
       不再整圈描边（像警戒围栏），改成左侧一条黄线 + 极浅的黄底，和 X 的时间线融在一起；
       box-shadow 不占布局空间，不挤压格子内容。 */
    [${MARK_ATTRIBUTE}] {
      box-shadow: inset 3px 0 0 #f59e0b;
      background-color: rgba(245, 158, 11, 0.06);
    }
    /* 嵌套命中（引用帖/媒体也自成 cellInnerDiv）只保留最外层的标记 */
    [${MARK_ATTRIBUTE}] [${MARK_ATTRIBUTE}] {
      box-shadow: none;
      background-color: transparent;
    }
    /* X 的 cell 仍由其 React/虚拟列表持有；只折叠显示，绝不从 DOM 物理删除。 */
    [${HIDDEN_TWEET_CELL_ATTRIBUTE}] {
      display: none !important;
    }
    /* 标黄推文下方的一行：[盾牌] 理由 ……… [拉黑] 误标？ 抢救 公示
       左边和推文正文对齐（16px 内边距 + 40px 头像 + 8px 间距），
       字体、字号跟 X 一致；理由用 X 的次要文字色，只有盾牌和「拉黑」是黄色。 */
    .fs-badge {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: -2px 16px 0 64px;
      padding: 0 0 12px;
      color: rgb(113, 118, 123);
      font-family: inherit;
      font-size: 13px;
      line-height: 1.4;
    }
    .fs-badge > svg { flex: none; color: #f59e0b; }
    .fs-reason {
      flex: 0 1 auto;
      min-width: 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .fs-actions { flex: none; display: flex; align-items: center; gap: 2px; margin-left: auto; white-space: nowrap; }
    .fs-actions-soft { margin-left: 0; }
    .fs-block-now,
    .fs-allow {
      height: 28px;
      padding: 0 12px;
      border-radius: 999px;
      font: inherit;
      font-size: 13px;
      white-space: nowrap;
      cursor: pointer;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      transition: background-color 120ms ease, color 120ms ease;
    }
    .fs-block-now {
      border: 1px solid rgba(245, 158, 11, 0.6);
      background: transparent;
      color: #d97706;
      font-weight: 700;
    }
    .fs-block-now:hover:not(:disabled) { background: rgba(245, 158, 11, 0.14); }
    .fs-block-now[data-fs-confirm='armed'] {
      border-color: #f4212e;
      background: #f4212e;
      color: #fff;
    }
    .fs-block-now[data-fs-confirm='armed']:hover:not(:disabled) {
      border-color: #dc1e2a;
      background: #dc1e2a;
    }
    .fs-block-now:disabled { opacity: 0.6; cursor: wait; }
    .fs-allow {
      padding: 0 8px;
      border: 0;
      background: transparent;
      color: rgb(113, 118, 123);
    }
    .fs-allow:hover { background: rgba(113, 118, 123, 0.12); }
    ${ACTION_SLOT_CSS}
    @keyframes fs-pulse { 50% { opacity: 0.35; } }
    /* 配色只分三路（见 docs/04 第 5 节）：
       - 灰：身份与元数据（量级）。继承 X 那一行的次要文字色，亮暗主题自动跟随。
       - 绿 → 红：热度（流速），页面上唯一的彩色刻度。越热越醒目：平稳只是绿字，
         火了加浅红底，爆了实心红底。只有流速会出现底色。
       - 黄：需要处理（标黄的垃圾账号、拉黑按钮的悬停）。
       流速：时间线和详情页都在推文右上角。数字用等宽数字，刷新时不跳。 */
    .fs-velocity {
      align-self: center;
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      height: 22px;
      margin-right: 6px;
      padding: 0 2px;
      border-radius: 999px;
      color: #00a36c;
      font-size: 13px;
      font-weight: 600;
      line-height: 1;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      transition: background-color 160ms ease, color 160ms ease, filter 120ms ease;
    }
    .fs-velocity:hover { filter: brightness(0.92); }
    .fs-velocity:focus-visible { outline: 2px solid #1d9bf0; outline-offset: 1px; }
    .fs-velocity svg { flex: none; }
    /* 无流速胶囊的帖子（老帖 / 低流速帖）：右上角极淡柱状图按钮，点击打开实时单帖数据浮层 */
    .fs-insight-trigger {
      align-self: center;
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      margin-right: 4px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: rgb(83, 100, 113);
      opacity: 0.72;
      cursor: pointer;
      transition: background-color 120ms ease, color 120ms ease, opacity 120ms ease;
    }
    .fs-insight-trigger:hover {
      background: rgba(29, 155, 240, 0.1);
      color: #1d9bf0;
      opacity: 1;
    }
    .fs-insight-trigger:focus-visible { outline: 2px solid #1d9bf0; outline-offset: 1px; }
    .fs-insight-trigger[data-fs-place='bar'] { margin: 0 0 0 4px; }
    .fs-velocity[data-fs-level='hot'] {
      padding: 0 8px 0 6px;
      background: rgba(244, 33, 46, 0.1);
      color: #f4212e;
    }
    .fs-velocity[data-fs-level='rocket'] {
      padding: 0 8px 0 6px;
      background: #f4212e;
      color: #fff;
    }
    .fs-velocity[data-fs-level='rocket'] svg { animation: fs-flicker 1.6s ease-in-out infinite; }
    @keyframes fs-flicker {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.15); }
    }
    @media (prefers-reduced-motion: reduce) {
      .fs-velocity[data-fs-level='rocket'] svg { animation: none; }
    }
    /* 底部动作栏兜底位置：不要胶囊外边距 */
    .fs-velocity[data-fs-place='bar'] { margin: 0 0 0 4px; }
    /* 主页倍数：灰色数字；≥3× 金色胶囊（爆款） */
    .fs-multiple {
      align-self: center;
      flex: none;
      display: inline-flex;
      align-items: center;
      height: 22px;
      margin-right: 6px;
      padding: 0 2px;
      border-radius: 999px;
      color: rgb(83, 100, 113);
      font-size: 13px;
      font-weight: 600;
      line-height: 1;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      cursor: default;
      user-select: none;
    }
    .fs-multiple[data-fs-level='outlier'] {
      padding: 0 8px;
      background: rgba(255, 173, 31, 0.16);
      color: #b26b00;
    }
    .fs-multiple[data-fs-place='bar'] { margin: 0 0 0 4px; }
    /* 主页资料卡下的洞察行 */
    .fs-profile-line {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0 6px;
      margin: 8px 0 0;
      padding: 0;
      border: 0;
      background: none;
      color: rgb(83, 100, 113);
      font: inherit;
      font-size: 14px;
      line-height: 20px;
      text-align: left;
      cursor: pointer;
    }
    .fs-profile-line:hover .fs-profile-key { text-decoration: underline; }
    .fs-profile-line .fs-profile-key { color: rgb(15, 20, 25); font-weight: 700; }
    .fs-profile-line > span + span::before { content: '·'; margin-right: 6px; color: rgb(83, 100, 113); }
    /* 补全进行中的页面停止按钮：面板关掉后用户仍能停下自动滚动。
       固定在右下角，不参与 X 布局；深色胶囊在亮暗主题下都可读。 */
    .fs-fill-stop {
      position: fixed;
      right: 20px;
      bottom: 20px;
      z-index: 2147483000;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 36px;
      padding: 0 16px;
      border: 0;
      border-radius: 999px;
      background: rgba(15, 20, 25, 0.92);
      color: #fff;
      font: 600 13px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", sans-serif;
      cursor: pointer;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.32);
    }
    .fs-fill-stop:hover:not(:disabled) { background: rgba(15, 20, 25, 1); }
    .fs-fill-stop:disabled { opacity: 0.6; cursor: default; }
    .fs-fill-stop-count {
      padding: 2px 6px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.16);
      font-variant-numeric: tabular-nums;
    }
    /* 高级搜索入口：塞进搜索胶囊内部（input 自然让位）。X 的搜索栏是
       fixed + align-items:center，普通文档流元素会把整条搜索栏顶出视口。 */
    .fs-search-trigger {
      display: inline-flex;
      flex: none;
      align-self: center;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      margin-right: 6px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: none;
      color: rgb(83, 100, 113);
      cursor: pointer;
    }
    .fs-search-trigger:hover { background: rgba(15, 20, 25, 0.08); }
    .fs-search-trigger:focus-visible { outline: 2px solid #1d9bf0; outline-offset: 1px; }
    .fs-search-trigger[aria-expanded='true'] { background: rgba(15, 20, 25, 0.08); color: rgb(15, 20, 25); }

    /* 高级搜索弹窗：挂在 body 上居中显示，不参与 X 的侧栏布局。 */
    .fs-adv-backdrop {
      position: fixed;
      inset: 0;
      z-index: 2147483600;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      background: rgba(0, 0, 0, 0.5);
    }
    .fs-adv-dialog {
      display: flex;
      flex-direction: column;
      width: min(620px, 100%);
      max-height: min(86vh, 780px);
      overflow: hidden;
      border-radius: 20px;
      background: #fff;
      color: rgb(15, 20, 25);
      box-shadow: 0 16px 48px rgba(0, 0, 0, 0.32);
      color-scheme: light;
      font: 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", sans-serif;
    }
    .fs-adv-head {
      display: flex;
      flex: none;
      align-items: center;
      gap: 8px;
      padding: 16px 18px 12px;
      border-bottom: 1px solid rgb(239, 243, 244);
    }
    .fs-adv-head h2 { flex: 1 1 auto; margin: 0; font-size: 19px; font-weight: 800; }
    .fs-adv-close {
      width: 32px;
      height: 32px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: none;
      color: inherit;
      font-size: 22px;
      line-height: 1;
      cursor: pointer;
    }
    .fs-adv-close:hover { background: rgba(15, 20, 25, 0.08); }
    .fs-adv-body {
      overflow-x: hidden;
      overflow-y: auto;
      padding: 2px 18px 8px;
      scrollbar-width: thin;
      scrollbar-color: rgba(83, 100, 113, 0.35) transparent;
    }
    /* X 的全局滚动条样式会给轨道刷浅色底，暗色下变成一条白边；这里收掉。 */
    .fs-adv-body::-webkit-scrollbar { width: 8px; height: 0; }
    .fs-adv-body::-webkit-scrollbar-track { background: transparent; }
    .fs-adv-body::-webkit-scrollbar-thumb {
      border-radius: 999px;
      background: rgba(83, 100, 113, 0.35);
    }
    .fs-adv-body::-webkit-scrollbar-thumb:hover { background: rgba(83, 100, 113, 0.55); }
    .fs-adv-section { padding: 14px 0; border-bottom: 1px solid rgb(239, 243, 244); }
    .fs-adv-section:last-child { border-bottom: 0; }
    .fs-adv-section-head { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
    .fs-adv-section-head h3 { margin: 0; font-size: 14px; font-weight: 700; }
    .fs-adv-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px 12px;
    }
    .fs-adv-grid-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .fs-adv-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .fs-adv-field-wide { grid-column: 1 / -1; }
    .fs-adv-label { color: rgb(83, 100, 113); font-size: 12px; }
    .fs-adv-field input,
    .fs-adv-field select {
      box-sizing: border-box;
      width: 100%;
      height: 32px;
      min-width: 0;
      padding: 0 10px;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 8px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 13px;
    }
    .fs-adv-field input::placeholder { color: rgb(83, 100, 113); }
    .fs-adv-field input[type='date'] { padding: 0 8px; }
    .fs-adv-within { display: flex; gap: 6px; }
    .fs-adv-within input { flex: 1 1 auto; }
    .fs-adv-within select { flex: none; width: 86px; padding: 0 6px; }
    .fs-adv-check-row { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; }
    .fs-adv-check {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: rgb(83, 100, 113);
      font-size: 13px;
      cursor: pointer;
    }
    .fs-adv-check input {
      width: auto;
      height: auto;
      margin: 0;
      padding: 0;
    }
    .fs-adv-foot {
      display: flex;
      flex: none;
      align-items: center;
      gap: 8px;
      padding: 12px 18px;
      border-top: 1px solid rgb(239, 243, 244);
    }
    .fs-adv-spacer { flex: 1 1 auto; }
    .fs-adv-foot button {
      height: 34px;
      padding: 0 14px;
      border-radius: 999px;
      font: inherit;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
    }
    .fs-adv-reset { padding-left: 0; border: 0; background: none; color: rgb(83, 100, 113); font-weight: 600; }
    .fs-adv-google { border: 1px solid rgb(207, 217, 222); background: transparent; color: inherit; }
    .fs-adv-go { border: 0; background: rgb(15, 20, 25); color: #fff; }
    .fs-adv-foot button:disabled { opacity: 0.5; cursor: default; }
    .fs-adv-help {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 16px;
      height: 16px;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 50%;
      color: rgb(83, 100, 113);
      font-size: 11px;
      line-height: 1;
      cursor: help;
      user-select: none;
    }
    /* 8 色克制色板：仅作用于 7px 圆点与激活态极淡底/细描边，避免与红绿流速、黄标冲突 */
    [data-fs-color='slate'] { --fs-ch-accent: #536471; --fs-ch-tint: rgba(83, 100, 113, 0.14); --fs-ch-ring: rgba(83, 100, 113, 0.55); }
    [data-fs-color='blue'] { --fs-ch-accent: #1d9bf0; --fs-ch-tint: rgba(29, 155, 240, 0.14); --fs-ch-ring: rgba(29, 155, 240, 0.55); }
    [data-fs-color='emerald'] { --fs-ch-accent: #00a36c; --fs-ch-tint: rgba(0, 163, 108, 0.14); --fs-ch-ring: rgba(0, 163, 108, 0.55); }
    [data-fs-color='amber'] { --fs-ch-accent: #d97706; --fs-ch-tint: rgba(217, 119, 6, 0.14); --fs-ch-ring: rgba(217, 119, 6, 0.55); }
    [data-fs-color='rose'] { --fs-ch-accent: #e11d48; --fs-ch-tint: rgba(225, 29, 72, 0.14); --fs-ch-ring: rgba(225, 29, 72, 0.55); }
    [data-fs-color='violet'] { --fs-ch-accent: #7c3aed; --fs-ch-tint: rgba(124, 58, 237, 0.14); --fs-ch-ring: rgba(124, 58, 237, 0.55); }
    [data-fs-color='cyan'] { --fs-ch-accent: #0891b2; --fs-ch-tint: rgba(8, 145, 178, 0.14); --fs-ch-ring: rgba(8, 145, 178, 0.55); }
    [data-fs-color='indigo'] { --fs-ch-accent: #4f46e5; --fs-ch-tint: rgba(79, 70, 229, 0.14); --fs-ch-ring: rgba(79, 70, 229, 0.55); }

    /* X 右侧栏常驻频道卡片：融入 X 原生圆角细边卡片 */
    .fs-ch-card {
      box-sizing: border-box;
      width: 100%;
      margin: 0 0 16px;
      padding: 12px 14px;
      border: 1px solid rgb(239, 243, 244);
      border-radius: 16px;
      background: transparent;
      color: rgb(15, 20, 25);
      font: 13px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", sans-serif;
    }
    .fs-ch-card[data-fs-ch-offset='1'] { margin-top: 60px; }
    .fs-ch-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 10px;
    }
    .fs-ch-title { font-size: 15px; font-weight: 800; line-height: 1.25; }
    .fs-ch-actions { display: inline-flex; align-items: center; gap: 6px; }
    .fs-ch-add {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: rgb(83, 100, 113);
      cursor: pointer;
    }
    .fs-ch-add:hover { background: rgba(15, 20, 25, 0.08); color: rgb(15, 20, 25); }
    .fs-ch-add:focus-visible { outline: 2px solid #1d9bf0; outline-offset: 1px; }
    .fs-ch-list { display: flex; flex-wrap: wrap; gap: 6px; }
    .fs-ch-chip {
      box-sizing: border-box;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 28px;
      max-width: 100%;
      padding: 0 10px 0 8px;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 999px;
      background: transparent;
      color: inherit;
      font-size: 13px;
      font-weight: 500;
      text-decoration: none;
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease;
    }
    .fs-ch-chip:hover { background: rgba(15, 20, 25, 0.06); }
    .fs-ch-chip:focus-visible { outline: 2px solid #1d9bf0; outline-offset: 1px; }
    .fs-ch-chip[data-active='true'] {
      border-color: var(--fs-ch-ring, rgb(29, 155, 240));
      background: var(--fs-ch-tint, rgba(29, 155, 240, 0.14));
      font-weight: 700;
    }
    .fs-ch-dot {
      flex: none;
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--fs-ch-accent, #536471);
    }
    .fs-ch-name {
      max-width: 148px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* 高级搜索弹窗顶部频道栏、预览条与原地保存条 */
    .fs-adv-channels {
      flex: none;
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px 18px;
      border-bottom: 1px solid rgb(239, 243, 244);
      background: rgba(15, 20, 25, 0.02);
    }
    .fs-adv-channels-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .fs-adv-channels-label {
      color: rgb(83, 100, 113);
      font-size: 12px;
      font-weight: 700;
    }
    .fs-adv-import-btn {
      padding: 2px 8px;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 999px;
      background: transparent;
      color: rgb(83, 100, 113);
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .fs-adv-import-btn:hover { background: rgba(15, 20, 25, 0.06); color: inherit; }
    .fs-adv-channels-list { display: flex; flex-wrap: wrap; gap: 6px; }
    .fs-adv-chip-wrap {
      display: inline-flex;
      align-items: center;
      height: 28px;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 999px;
      background: transparent;
      overflow: hidden;
    }
    .fs-adv-chip-wrap[data-editing='true'] {
      border-color: var(--fs-ch-ring, rgb(29, 155, 240));
      background: var(--fs-ch-tint, rgba(29, 155, 240, 0.14));
    }
    .fs-adv-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 100%;
      padding: 0 8px;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .fs-adv-chip:hover { background: rgba(15, 20, 25, 0.06); }
    .fs-adv-chip-run {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 100%;
      padding: 0;
      border: 0;
      border-left: 1px solid rgba(83, 100, 113, 0.2);
      background: transparent;
      color: rgb(83, 100, 113);
      font-size: 12px;
      cursor: pointer;
    }
    .fs-adv-chip-run:hover { background: rgba(15, 20, 25, 0.08); color: inherit; }
    .fs-adv-tpl {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 28px;
      padding: 0 10px 0 8px;
      border: 1px dashed rgb(207, 217, 222);
      border-radius: 999px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .fs-adv-tpl:hover { border-style: solid; background: rgba(15, 20, 25, 0.05); }
    .fs-adv-preview {
      flex: none;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 18px;
      border-top: 1px solid rgb(239, 243, 244);
      background: rgba(15, 20, 25, 0.02);
    }
    .fs-adv-preview-text {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      color: rgb(83, 100, 113);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fs-adv-copy {
      flex: none;
      height: 24px;
      padding: 0 8px;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 999px;
      background: transparent;
      color: rgb(83, 100, 113);
      font: inherit;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    .fs-adv-copy:hover:not(:disabled) { background: rgba(15, 20, 25, 0.06); color: inherit; }
    .fs-adv-copy:disabled { opacity: 0.45; cursor: default; }
    .fs-adv-save-bar {
      flex: none;
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px 18px;
      border-top: 1px solid rgb(239, 243, 244);
      background: rgba(29, 155, 240, 0.05);
    }
    .fs-adv-save-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .fs-adv-save-input {
      box-sizing: border-box;
      flex: 1 1 180px;
      min-width: 140px;
      height: 30px;
      padding: 0 10px;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 8px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 13px;
    }
    .fs-adv-color-picker {
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .fs-adv-color-dot {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 20px;
      padding: 0;
      border: 2px solid transparent;
      border-radius: 50%;
      background: transparent;
      cursor: pointer;
    }
    .fs-adv-color-dot::after {
      content: '';
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--fs-ch-accent, #536471);
    }
    .fs-adv-color-dot[aria-pressed='true'] { border-color: var(--fs-ch-accent, #536471); }
    .fs-adv-save-actions {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .fs-adv-save-btns { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; }
    .fs-adv-save-bar button.fs-adv-save-confirm {
      height: 28px;
      padding: 0 12px;
      border: 0;
      border-radius: 999px;
      background: rgb(15, 20, 25);
      color: #fff;
      font: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .fs-adv-save-bar button.fs-adv-save-confirm:disabled { opacity: 0.45; cursor: default; }
    .fs-adv-save-bar button.fs-adv-save-cancel {
      height: 28px;
      padding: 0 10px;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 999px;
      background: transparent;
      color: rgb(83, 100, 113);
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .fs-adv-foot .fs-adv-save-btn {
      border: 1px solid rgb(207, 217, 222);
      background: transparent;
      color: inherit;
    }
    .fs-adv-foot .fs-adv-danger {
      padding: 0 10px;
      border: 1px solid rgba(225, 29, 72, 0.45);
      background: transparent;
      color: #e11d48;
      font-weight: 600;
    }
    .fs-adv-foot .fs-adv-danger[data-armed='true'] {
      background: #e11d48;
      border-color: #e11d48;
      color: #fff;
    }
    .fs-adv-foot .fs-adv-order-btn {
      width: 30px;
      padding: 0;
      border: 1px solid rgb(207, 217, 222);
      background: transparent;
      color: rgb(83, 100, 113);
    }
    .fs-adv-dates-hidden { display: none; }
    @media (max-width: 520px) {
      .fs-adv-grid,
      .fs-adv-grid-3 { grid-template-columns: 1fr; }
      .fs-adv-field-wide { grid-column: auto; }
    }
    /* 窄推文（< 470px）：右上角只给正在火的帖子留位置，而且只留数字；
       平稳的绿色流速让位给作者名。详情页那一行空间够，不受影响。 */
    article[data-fs-size='narrow'] .fs-velocity[data-fs-place='top'][data-fs-level='none'] { display: none; }
    article[data-fs-size='narrow'] .fs-velocity[data-fs-place='top'] { padding: 0 7px; margin-right: 4px; gap: 0; }
    article[data-fs-size='narrow'] .fs-velocity[data-fs-place='top'] svg { display: none; }
    /* 热帖定位：从弹窗点击后短暂高亮所在格子 */
    [data-fs-flash] {
      animation: fs-flash 1.6s ease-out;
    }
    @keyframes fs-flash {
      0%, 30% { box-shadow: inset 0 0 0 2px rgba(245, 158, 11, 0.9); background-color: rgba(254, 243, 199, 0.45); }
      100% { box-shadow: inset 0 0 0 2px rgba(245, 158, 11, 0); background-color: transparent; }
    }
    /* 复制结果的瞬时提示，2 秒后自动移除 */
    .fs-toast {
      position: fixed;
      left: 50%;
      bottom: 32px;
      transform: translateX(-50%);
      z-index: 2147483647;
      padding: 8px 16px;
      border-radius: 999px;
      background: rgba(15, 20, 25, 0.92);
      color: #fff;
      font-size: 14px;
      pointer-events: none;
    }
    /* 量级：@handle 那一行末尾，按 X 自己的元数据写法接一个「·」：
       「@handle · 8小时 · ☆ 12.8K」。不加底色、不分颜色，六档只靠图标区分
       （嫩芽 → 皇冠）。颜色由脚本从这一行的行内样式里取 X 的次要文字色，
       取不到时用下面的默认灰（亮暗主题都可读）。档位名只在悬停卡片里。 */
    .fs-tier {
      align-self: center;
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      color: rgb(113, 118, 123);
      font-size: inherit;
      line-height: inherit;
      white-space: nowrap;
      cursor: default;
      user-select: none;
    }
    .fs-tier::before {
      content: '·';
      padding: 0 4px;
    }
    .fs-tier svg { flex: none; }
    .fs-tier-count { font-variant-numeric: tabular-nums; }
    /* 窄推文：只留档位图标，粉丝数在悬停卡片里 */
    article[data-fs-size='narrow'] .fs-tier-count { display: none; }
    /* 悬停卡片：深色浮层，亮暗主题通用；跟 X 原生提示一样不拦截鼠标 */
    .fs-hovercard {
      position: fixed;
      z-index: 2147483646;
      display: none;
      box-sizing: border-box;
      min-width: 200px;
      max-width: min(324px, calc(100vw - 16px));
      padding: 10px 12px;
      border-radius: 12px;
      background: rgba(15, 20, 25, 0.96);
      color: #e7e9ea;
      box-shadow: 0 8px 28px rgba(0, 0, 0, 0.28);
      font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", sans-serif;
      overflow-wrap: anywhere;
      pointer-events: none;
    }
    .fs-hovercard[data-open] { display: block; }
    .fs-hc-title { font-weight: 700; color: #fff; margin-bottom: 6px; }
    .fs-hc-rows {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: 3px 14px;
      align-items: baseline;
    }
    .fs-hc-label { color: #8b98a5; white-space: nowrap; }
    .fs-hc-value {
      min-width: 0;
      text-align: right;
      font-variant-numeric: tabular-nums;
      overflow-wrap: anywhere;
    }
    .fs-hc-note { margin-top: 7px; color: #ffd400; font-size: 12px; }
    .fs-hc-foot {
      margin-top: 8px;
      padding-top: 6px;
      border-top: 1px solid rgba(255, 255, 255, 0.1);
      color: #71767b;
      font-size: 11px;
    }
    /* ---- 跟随 X 主题（Default / Dim / Lights out）的暗色覆盖 ----
       Dim（#15202b）和 Lights out（#000）都算 dark；浮层类（hovercard、toast）
       本来就是深色，不受影响。 */
    html[${THEME_ATTRIBUTE}='dark'] [${MARK_ATTRIBUTE}] {
      background-color: rgba(245, 158, 11, 0.12);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-badge,
    html[${THEME_ATTRIBUTE}='dark'] .fs-tier,
    html[${THEME_ATTRIBUTE}='dark'] .fs-allow { color: rgb(139, 152, 165); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-allow:hover { background: rgba(139, 152, 165, 0.16); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-now {
      color: #fbbf24;
      border-color: rgba(245, 158, 11, 0.5);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-now:hover:not(:disabled) {
      background: rgba(245, 158, 11, 0.18);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-now[data-fs-confirm='armed'] {
      border-color: #f4212e;
      background: #f4212e;
      color: #fff;
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-now[data-fs-confirm='armed']:hover:not(:disabled) {
      border-color: #dc1e2a;
      background: #dc1e2a;
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-multiple { color: rgb(139, 152, 165); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-multiple[data-fs-level='outlier'] {
      color: #ffd400;
      background: rgba(255, 173, 31, 0.2);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-profile-line,
    html[${THEME_ATTRIBUTE}='dark'] .fs-profile-line > span + span::before {
      color: rgb(139, 152, 165);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-profile-line .fs-profile-key { color: rgb(231, 233, 234); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-search-trigger,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-label,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-check,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-help { color: rgb(139, 152, 165); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-search-trigger:hover,
    html[${THEME_ATTRIBUTE}='dark'] .fs-search-trigger[aria-expanded='true'] {
      background: rgba(255, 255, 255, 0.08);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-search-trigger[aria-expanded='true'] { color: rgb(231, 233, 234); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-backdrop { background: rgba(0, 0, 0, 0.65); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-dialog {
      border: 1px solid rgb(51, 54, 60);
      background: rgb(22, 24, 28);
      color: rgb(231, 233, 234);
      color-scheme: dark;
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-head,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-section,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-foot { border-color: rgb(51, 54, 60); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-close:hover { background: rgba(255, 255, 255, 0.08); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-field input,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-field select { border-color: rgb(51, 54, 60); color: rgb(231, 233, 234); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-label,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-check,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-reset,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-field input::placeholder { color: rgb(113, 118, 123); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-help { border-color: rgb(83, 100, 113); color: rgb(113, 118, 123); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-body {
      scrollbar-color: rgba(231, 233, 234, 0.28) transparent;
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-body::-webkit-scrollbar-thumb {
      background: rgba(231, 233, 234, 0.28);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-body::-webkit-scrollbar-thumb:hover {
      background: rgba(231, 233, 234, 0.44);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-go { background: rgb(239, 243, 244); color: rgb(15, 20, 25); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-google,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-foot .fs-adv-save-btn,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-foot .fs-adv-order-btn {
      border-color: rgb(51, 54, 60);
      color: rgb(231, 233, 234);
    }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='slate'] { --fs-ch-accent: #8b98a5; --fs-ch-tint: rgba(139, 152, 165, 0.16); --fs-ch-ring: rgba(139, 152, 165, 0.55); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='blue'] { --fs-ch-accent: #38a8f5; --fs-ch-tint: rgba(56, 168, 245, 0.16); --fs-ch-ring: rgba(56, 168, 245, 0.55); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='emerald'] { --fs-ch-accent: #22d39b; --fs-ch-tint: rgba(34, 211, 155, 0.16); --fs-ch-ring: rgba(34, 211, 155, 0.55); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='amber'] { --fs-ch-accent: #fbbf24; --fs-ch-tint: rgba(251, 191, 36, 0.16); --fs-ch-ring: rgba(251, 191, 36, 0.55); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='rose'] { --fs-ch-accent: #fb7185; --fs-ch-tint: rgba(251, 113, 133, 0.16); --fs-ch-ring: rgba(251, 113, 133, 0.55); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='violet'] { --fs-ch-accent: #a78bfa; --fs-ch-tint: rgba(167, 139, 250, 0.16); --fs-ch-ring: rgba(167, 139, 250, 0.55); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='cyan'] { --fs-ch-accent: #22d3ee; --fs-ch-tint: rgba(34, 211, 238, 0.16); --fs-ch-ring: rgba(34, 211, 238, 0.55); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='indigo'] { --fs-ch-accent: #818cf8; --fs-ch-tint: rgba(129, 140, 248, 0.16); --fs-ch-ring: rgba(129, 140, 248, 0.55); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-ch-card {
      border-color: rgb(47, 51, 54);
      color: rgb(231, 233, 234);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-ch-add { color: rgb(139, 152, 165); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-ch-add:hover { background: rgba(255, 255, 255, 0.08); color: rgb(231, 233, 234); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-ch-chip,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-chip-wrap,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-tpl,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-import-btn,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-copy,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-save-input,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-save-bar button.fs-adv-save-cancel {
      border-color: rgb(51, 54, 60);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-ch-chip:hover,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-chip:hover,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-chip-run:hover,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-tpl:hover,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-import-btn:hover,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-copy:hover:not(:disabled) {
      background: rgba(255, 255, 255, 0.08);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-channels,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-preview {
      border-color: rgb(51, 54, 60);
      background: rgba(255, 255, 255, 0.02);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-channels-label,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-preview-text,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-import-btn,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-copy,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-chip-run,
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-save-bar button.fs-adv-save-cancel {
      color: rgb(139, 152, 165);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-chip-run { border-left-color: rgb(51, 54, 60); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-save-bar {
      border-color: rgb(51, 54, 60);
      background: rgba(56, 168, 245, 0.08);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-save-bar button.fs-adv-save-confirm {
      background: rgb(239, 243, 244);
      color: rgb(15, 20, 25);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-foot .fs-adv-danger {
      border-color: rgba(251, 113, 133, 0.5);
      color: #fb7185;
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-foot .fs-adv-danger[data-armed='true'] {
      border-color: #e11d48;
      background: #e11d48;
      color: #fff;
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-velocity { color: #22d39b; }
    html[${THEME_ATTRIBUTE}='dark'] .fs-velocity[data-fs-level='hot'] {
      background: rgba(255, 107, 107, 0.16);
      color: #ff8a8a;
    }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-flash] { animation-name: fs-flash-dark; }
    @keyframes fs-flash-dark {
      0%, 30% { box-shadow: inset 0 0 0 2px rgba(245, 158, 11, 0.9); background-color: rgba(245, 158, 11, 0.16); }
      100% { box-shadow: inset 0 0 0 2px rgba(245, 158, 11, 0); background-color: transparent; }
    }
    /* 手动拉黑的居中确认弹窗：遮罩隔绝底层推文，先选原因再确认拉黑。 */
    .fs-block-backdrop {
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      background: rgba(0, 0, 0, 0.5);
    }
    .fs-block-dialog {
      display: flex;
      flex-direction: column;
      width: min(420px, 100%);
      max-height: min(86vh, 620px);
      overflow: hidden;
      border-radius: 16px;
      background: #fff;
      color: rgb(15, 20, 25);
      box-shadow: 0 16px 48px rgba(0, 0, 0, 0.28);
      color-scheme: light;
      font: 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", sans-serif;
      text-align: left;
    }
    .fs-block-dialog:focus { outline: none; }
    .fs-block-head {
      display: flex;
      flex: none;
      align-items: center;
      gap: 8px;
      padding: 14px 16px 12px;
      border-bottom: 1px solid rgb(239, 243, 244);
    }
    .fs-block-head h2 {
      flex: 1 1 auto;
      min-width: 0;
      margin: 0;
      overflow: hidden;
      font-size: 17px;
      font-weight: 800;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fs-block-close {
      flex: none;
      width: 32px;
      height: 32px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: none;
      color: inherit;
      font-size: 22px;
      line-height: 1;
      cursor: pointer;
    }
    .fs-block-close:hover { background: rgba(15, 20, 25, 0.08); }
    .fs-block-body {
      overflow-y: auto;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .fs-block-target {
      padding: 10px 12px;
      border: 1px solid rgb(239, 243, 244);
      border-radius: 12px;
      background: rgb(247, 249, 249);
    }
    .fs-block-author {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 6px;
      min-width: 0;
    }
    .fs-block-name {
      font-weight: 700;
      color: rgb(15, 20, 25);
      word-break: break-word;
    }
    .fs-block-handle {
      color: rgb(83, 100, 113);
      font-size: 13px;
    }
    .fs-block-snippet {
      margin: 6px 0 0;
      color: rgb(83, 100, 113);
      font-size: 13px;
      line-height: 1.45;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      word-break: break-word;
    }
    .fs-block-section-label {
      margin-bottom: 8px;
      color: rgb(83, 100, 113);
      font-size: 12px;
      font-weight: 700;
    }
    .fs-block-reason-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
    }
    .fs-reason-option {
      min-height: 36px;
      padding: 6px 12px;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 10px;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
    }
    .fs-reason-option:hover,
    .fs-reason-option:focus-visible {
      border-color: rgba(245, 158, 11, 0.65);
      background: rgba(245, 158, 11, 0.08);
      outline: none;
    }
    .fs-reason-option[aria-checked='true'] {
      border-color: #d97706;
      background: rgba(245, 158, 11, 0.14);
      color: #b45309;
      font-weight: 700;
    }
    .fs-block-divider {
      height: 1px;
      margin: 10px 0;
      background: rgb(239, 243, 244);
    }
    .fs-reason-personal {
      width: 100%;
      color: rgb(83, 100, 113);
    }
    .fs-reason-personal[aria-checked='true'] {
      border-color: rgb(15, 20, 25);
      background: rgba(15, 20, 25, 0.06);
      color: rgb(15, 20, 25);
    }
    .fs-block-foot {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      padding: 12px 16px;
      border-top: 1px solid rgb(239, 243, 244);
    }
    .fs-block-cancel,
    .fs-block-confirm {
      height: 36px;
      padding: 0 16px;
      border-radius: 999px;
      font: inherit;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      transition: background-color 120ms ease, opacity 120ms ease;
    }
    .fs-block-cancel {
      border: 1px solid rgb(207, 217, 222);
      background: transparent;
      color: inherit;
    }
    .fs-block-cancel:hover { background: rgba(15, 20, 25, 0.06); }
    .fs-block-confirm {
      border: 0;
      background: #f4212e;
      color: #fff;
    }
    .fs-block-confirm:hover:not(:disabled) { background: #dc1e2a; }
    .fs-block-confirm:disabled {
      opacity: 0.42;
      cursor: not-allowed;
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-backdrop { background: rgba(0, 0, 0, 0.65); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-dialog {
      border: 1px solid rgb(51, 54, 60);
      background: rgb(22, 24, 28);
      color: rgb(231, 233, 234);
      color-scheme: dark;
      box-shadow: 0 16px 48px rgba(0, 0, 0, 0.55);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-head,
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-foot,
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-divider { border-color: rgb(51, 54, 60); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-divider { background: rgb(51, 54, 60); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-close:hover { background: rgba(255, 255, 255, 0.08); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-target {
      border-color: rgb(51, 54, 60);
      background: rgba(255, 255, 255, 0.04);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-name { color: rgb(231, 233, 234); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-handle,
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-snippet,
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-section-label,
    html[${THEME_ATTRIBUTE}='dark'] .fs-reason-personal { color: rgb(139, 152, 165); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-reason-option { border-color: rgb(51, 54, 60); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-reason-option:hover,
    html[${THEME_ATTRIBUTE}='dark'] .fs-reason-option:focus-visible {
      border-color: rgba(251, 191, 36, 0.65);
      background: rgba(245, 158, 11, 0.14);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-reason-option[aria-checked='true'] {
      border-color: #fbbf24;
      background: rgba(245, 158, 11, 0.2);
      color: #fcd34d;
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-reason-personal[aria-checked='true'] {
      border-color: rgb(231, 233, 234);
      background: rgba(255, 255, 255, 0.1);
      color: rgb(231, 233, 234);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-cancel {
      border-color: rgb(51, 54, 60);
      color: rgb(231, 233, 234);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-cancel:hover { background: rgba(255, 255, 255, 0.08); }

    /* ---- 账号备注与历史对话（本地轻 CRM） ----
       6 色低饱和 Notion 风格标签色板，避开流速绿/红与标黄警示色。 */
    [data-fs-tag-color='slate'] { --fs-tag-dot: #64748b; --fs-tag-bg: rgba(100, 116, 139, 0.12); --fs-tag-fg: #475569; --fs-tag-border: rgba(100, 116, 139, 0.34); }
    [data-fs-tag-color='blue'] { --fs-tag-dot: #2563eb; --fs-tag-bg: rgba(37, 99, 235, 0.11); --fs-tag-fg: #1d4ed8; --fs-tag-border: rgba(37, 99, 235, 0.34); }
    [data-fs-tag-color='teal'] { --fs-tag-dot: #0d9488; --fs-tag-bg: rgba(13, 148, 136, 0.11); --fs-tag-fg: #0f766e; --fs-tag-border: rgba(13, 148, 136, 0.34); }
    [data-fs-tag-color='amber'] { --fs-tag-dot: #b45309; --fs-tag-bg: rgba(180, 83, 9, 0.11); --fs-tag-fg: #92400e; --fs-tag-border: rgba(180, 83, 9, 0.34); }
    [data-fs-tag-color='plum'] { --fs-tag-dot: #7e22ce; --fs-tag-bg: rgba(126, 34, 206, 0.11); --fs-tag-fg: #6b21a8; --fs-tag-border: rgba(126, 34, 206, 0.34); }
    [data-fs-tag-color='rose'] { --fs-tag-dot: #be123c; --fs-tag-bg: rgba(190, 18, 60, 0.11); --fs-tag-fg: #9f1239; --fs-tag-border: rgba(190, 18, 60, 0.34); }

    .fs-note-dot {
      flex: none;
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--fs-tag-dot, #64748b);
    }
    .fs-note-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 20px;
      max-width: 112px;
      padding: 0 7px 0 6px;
      border: 1px solid var(--fs-tag-border, rgba(100, 116, 139, 0.34));
      border-radius: 999px;
      background: var(--fs-tag-bg, rgba(100, 116, 139, 0.12));
      color: var(--fs-tag-fg, #475569);
      font-size: 11px;
      font-weight: 600;
      line-height: 1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .fs-note-pill > span:last-child {
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* 主页资料卡下关系与备注条 */
    .fs-profile-crm {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 8px;
      margin: 8px 0 0;
      font: 13px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", sans-serif;
    }
    .fs-crm-note-btn,
    .fs-crm-conv-link {
      box-sizing: border-box;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-height: 26px;
      max-width: 100%;
      padding: 2px 10px;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 999px;
      background: transparent;
      color: rgb(83, 100, 113);
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
    }
    .fs-crm-note-btn:hover,
    .fs-crm-conv-link:hover {
      background: rgba(15, 20, 25, 0.06);
      color: rgb(15, 20, 25);
    }
    .fs-crm-note-btn.has-note {
      padding-left: 6px;
      border-color: rgba(83, 100, 113, 0.35);
      background: rgba(15, 20, 25, 0.03);
      color: rgb(15, 20, 25);
    }
    .fs-crm-alias {
      font-weight: 700;
      max-width: 180px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fs-crm-snippet {
      color: rgb(83, 100, 113);
      font-weight: 500;
      max-width: 180px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fs-crm-conv-link.has-history {
      border-color: rgba(37, 99, 235, 0.36);
      background: rgba(37, 99, 235, 0.08);
      color: #1d4ed8;
    }
    .fs-crm-conv-link.has-history:hover {
      background: rgba(37, 99, 235, 0.14);
      color: #1e40af;
    }
    .fs-crm-prev {
      color: rgb(83, 100, 113);
      font-size: 12px;
    }

    /* 时间线作者 meta 行已备注胶囊：未备注账号零注入 */
    .fs-note-chip {
      box-sizing: border-box;
      align-self: center;
      flex: 0 1 auto;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 19px;
      max-width: 132px;
      margin-left: 6px;
      padding: 0 7px 0 6px;
      border: 1px solid var(--fs-tag-border, rgba(100, 116, 139, 0.34));
      border-radius: 999px;
      background: var(--fs-tag-bg, rgba(100, 116, 139, 0.12));
      color: var(--fs-tag-fg, #475569);
      font: 600 11px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", sans-serif;
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      transition: filter 120ms ease;
    }
    .fs-note-chip:hover { filter: brightness(0.95); }
    .fs-note-chip:focus-visible { outline: 2px solid #1d9bf0; outline-offset: 1px; }
    .fs-note-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    /* 窄推文：隐藏文字只留 6px 色点，悬停卡片查看全文 */
    article[data-fs-size='narrow'] .fs-note-chip { padding: 0 5px; gap: 0; }
    article[data-fs-size='narrow'] .fs-note-chip .fs-note-text { display: none; }

    /* 备注轻编辑浮层（按需懒加载 chunks/lazy-note-editor.js） */
    .fs-note-popover {
      position: fixed;
      z-index: 2147483647;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      max-height: min(84vh, 520px);
      overflow: hidden;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 16px;
      background: #fff;
      color: rgb(15, 20, 25);
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.22);
      color-scheme: light;
      font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", sans-serif;
      text-align: left;
    }
    .fs-np-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
      padding: 12px 14px 10px;
      border-bottom: 1px solid rgb(239, 243, 244);
    }
    .fs-np-title-wrap { min-width: 0; flex: 1 1 auto; }
    .fs-np-title {
      font-size: 14px;
      font-weight: 800;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fs-np-prev {
      margin-top: 2px;
      color: rgb(83, 100, 113);
      font-size: 11px;
    }
    .fs-np-close {
      flex: none;
      width: 26px;
      height: 26px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: rgb(83, 100, 113);
      font-size: 19px;
      line-height: 1;
      cursor: pointer;
    }
    .fs-np-close:hover { background: rgba(15, 20, 25, 0.08); color: rgb(15, 20, 25); }
    .fs-np-body {
      overflow-y: auto;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .fs-np-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .fs-np-field-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .fs-np-label {
      color: rgb(83, 100, 113);
      font-size: 11px;
      font-weight: 700;
    }
    .fs-np-field input,
    .fs-np-field textarea {
      box-sizing: border-box;
      width: 100%;
      padding: 6px 9px;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 8px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 13px;
      resize: vertical;
    }
    .fs-np-field input:focus,
    .fs-np-field textarea:focus {
      border-color: #1d9bf0;
      outline: none;
    }
    .fs-np-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .fs-np-tag-btn {
      cursor: pointer;
      opacity: 0.62;
      transition: opacity 120ms ease, box-shadow 120ms ease;
    }
    .fs-np-tag-btn:hover { opacity: 0.9; }
    .fs-np-tag-btn.is-selected {
      opacity: 1;
      box-shadow: inset 0 0 0 1px var(--fs-tag-dot, #64748b);
    }
    .fs-np-new-tag {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 2px;
    }
    .fs-np-new-tag input {
      flex: 1 1 auto;
      min-width: 0;
      height: 28px;
      padding: 0 8px;
      font-size: 12px;
    }
    .fs-np-colors {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      flex: none;
    }
    .fs-np-color {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 16px;
      height: 16px;
      padding: 0;
      border: 1.5px solid transparent;
      border-radius: 50%;
      background: transparent;
      cursor: pointer;
    }
    .fs-np-color::after {
      content: '';
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--fs-tag-dot, #64748b);
    }
    .fs-np-color.is-selected { border-color: var(--fs-tag-dot, #64748b); }
    .fs-np-mini-btn {
      flex: none;
      height: 28px;
      padding: 0 9px;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 8px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .fs-np-mini-btn:hover { background: rgba(15, 20, 25, 0.06); }
    .fs-np-url-row {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .fs-np-url-tag {
      color: #0d9488;
      font-size: 11px;
      font-weight: 600;
    }
    .fs-np-link-btn {
      padding: 0;
      border: 0;
      background: none;
      color: #1d9bf0;
      font: inherit;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    .fs-np-link-btn:hover { text-decoration: underline; }
    .fs-np-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 14px;
      border-top: 1px solid rgb(239, 243, 244);
    }
    .fs-np-foot-end {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-left: auto;
    }
    .fs-np-primary-btn,
    .fs-np-ghost-btn,
    .fs-np-danger-btn {
      height: 30px;
      padding: 0 12px;
      border-radius: 999px;
      font: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .fs-np-primary-btn {
      border: 0;
      background: rgb(15, 20, 25);
      color: #fff;
    }
    .fs-np-primary-btn:disabled { opacity: 0.5; cursor: default; }
    .fs-np-ghost-btn {
      border: 1px solid rgb(207, 217, 222);
      background: transparent;
      color: rgb(83, 100, 113);
    }
    .fs-np-ghost-btn:hover { background: rgba(15, 20, 25, 0.06); color: rgb(15, 20, 25); }
    .fs-np-danger-btn {
      border: 1px solid rgba(190, 18, 60, 0.35);
      background: transparent;
      color: #be123c;
    }
    .fs-np-danger-btn.is-armed {
      border-color: #be123c;
      background: #be123c;
      color: #fff;
    }

    /* 账号备注暗色主题覆盖（跟随 X 页面主题，不跟系统） */
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-tag-color='slate'] { --fs-tag-dot: #94a3b8; --fs-tag-bg: rgba(148, 163, 184, 0.16); --fs-tag-fg: #cbd5e1; --fs-tag-border: rgba(148, 163, 184, 0.35); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-tag-color='blue'] { --fs-tag-dot: #60a5fa; --fs-tag-bg: rgba(96, 165, 250, 0.16); --fs-tag-fg: #93c5fd; --fs-tag-border: rgba(96, 165, 250, 0.36); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-tag-color='teal'] { --fs-tag-dot: #2dd4bf; --fs-tag-bg: rgba(45, 212, 191, 0.15); --fs-tag-fg: #5eead4; --fs-tag-border: rgba(45, 212, 191, 0.36); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-tag-color='amber'] { --fs-tag-dot: #f59e0b; --fs-tag-bg: rgba(245, 158, 11, 0.16); --fs-tag-fg: #fcd34d; --fs-tag-border: rgba(245, 158, 11, 0.36); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-tag-color='plum'] { --fs-tag-dot: #c084fc; --fs-tag-bg: rgba(192, 132, 252, 0.16); --fs-tag-fg: #d8b4fe; --fs-tag-border: rgba(192, 132, 252, 0.36); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-tag-color='rose'] { --fs-tag-dot: #fb7185; --fs-tag-bg: rgba(251, 113, 133, 0.16); --fs-tag-fg: #fda4af; --fs-tag-border: rgba(251, 113, 133, 0.36); }

    html[${THEME_ATTRIBUTE}='dark'] .fs-crm-note-btn,
    html[${THEME_ATTRIBUTE}='dark'] .fs-crm-conv-link {
      border-color: rgb(51, 54, 60);
      color: rgb(139, 152, 165);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-crm-note-btn:hover,
    html[${THEME_ATTRIBUTE}='dark'] .fs-crm-conv-link:hover {
      background: rgba(255, 255, 255, 0.08);
      color: rgb(231, 233, 234);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-crm-note-btn.has-note {
      border-color: rgb(62, 65, 68);
      background: rgba(255, 255, 255, 0.05);
      color: rgb(231, 233, 234);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-crm-snippet,
    html[${THEME_ATTRIBUTE}='dark'] .fs-crm-prev { color: rgb(139, 152, 165); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-crm-conv-link.has-history {
      border-color: rgba(96, 165, 250, 0.4);
      background: rgba(96, 165, 250, 0.14);
      color: #93c5fd;
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-crm-conv-link.has-history:hover {
      background: rgba(96, 165, 250, 0.22);
      color: #bfdbfe;
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-note-chip:hover { filter: brightness(1.12); }

    html[${THEME_ATTRIBUTE}='dark'] .fs-note-popover {
      border-color: rgb(51, 54, 60);
      background: rgb(22, 24, 28);
      color: rgb(231, 233, 234);
      color-scheme: dark;
      box-shadow: 0 14px 40px rgba(0, 0, 0, 0.52);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-head,
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-foot { border-color: rgb(51, 54, 60); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-prev,
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-label,
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-close,
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-ghost-btn { color: rgb(139, 152, 165); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-close:hover,
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-mini-btn:hover,
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-ghost-btn:hover {
      background: rgba(255, 255, 255, 0.08);
      color: rgb(231, 233, 234);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-field input,
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-field textarea,
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-mini-btn,
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-ghost-btn { border-color: rgb(51, 54, 60); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-url-tag { color: #2dd4bf; }
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-primary-btn {
      background: rgb(239, 243, 244);
      color: rgb(15, 20, 25);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-danger-btn {
      border-color: rgba(251, 113, 133, 0.45);
      color: #fb7185;
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-np-danger-btn.is-armed {
      border-color: #e11d48;
      background: #e11d48;
      color: #fff;
    }

    /* 单帖实时数据洞察浮层（按需懒加载 chunks/lazy-post-insight.js） */
    .fs-post-insight {
      position: fixed;
      z-index: 2147483647;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      max-height: min(86vh, 560px);
      overflow: hidden;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 16px;
      background: #fff;
      color: rgb(15, 20, 25);
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.22);
      color-scheme: light;
      font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", sans-serif;
      text-align: left;
    }
    .fs-pi-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
      padding: 12px 14px 10px;
      border-bottom: 1px solid rgb(239, 243, 244);
    }
    .fs-pi-title-wrap { min-width: 0; flex: 1 1 auto; }
    .fs-pi-title-row { display: flex; align-items: center; gap: 6px; }
    .fs-pi-title { font-size: 14px; font-weight: 800; }
    .fs-pi-live {
      display: inline-flex;
      align-items: center;
      height: 18px;
      padding: 0 6px;
      border-radius: 999px;
      background: rgba(0, 163, 108, 0.12);
      color: #00a36c;
      font-size: 11px;
      font-weight: 700;
    }
    .fs-pi-meta {
      margin-top: 2px;
      color: rgb(83, 100, 113);
      font-size: 12px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fs-pi-close {
      flex: none;
      width: 26px;
      height: 26px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: rgb(83, 100, 113);
      font-size: 19px;
      line-height: 1;
      cursor: pointer;
    }
    .fs-pi-close:hover { background: rgba(15, 20, 25, 0.08); color: rgb(15, 20, 25); }
    .fs-pi-body {
      overflow-y: auto;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 11px;
      scrollbar-width: thin;
    }
    .fs-pi-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 7px;
    }
    .fs-pi-cell {
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      gap: 3px;
      padding: 8px 9px;
      border: 1px solid rgb(239, 243, 244);
      border-radius: 10px;
      background: rgb(247, 249, 249);
      color: inherit;
      text-decoration: none;
      min-width: 0;
    }
    .fs-pi-cell-link {
      cursor: pointer;
      transition: border-color 120ms ease, background-color 120ms ease;
    }
    .fs-pi-cell-link:hover {
      border-color: rgba(29, 155, 240, 0.45);
      background: rgba(29, 155, 240, 0.06);
    }
    .fs-pi-cell-label {
      display: inline-flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      color: rgb(83, 100, 113);
      font-size: 11px;
      font-weight: 600;
    }
    .fs-pi-arrow { color: #1d9bf0; font-size: 11px; line-height: 1; }
    .fs-pi-cell-val {
      font-size: 15px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fs-pi-rows {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .fs-pi-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 12px;
      line-height: 1.4;
    }
    .fs-pi-row-label {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      color: rgb(83, 100, 113);
    }
    .fs-pi-row-val {
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
    .fs-pi-row-val.is-good { color: #00a36c; }
    .fs-pi-row-val.is-warn { color: #d97706; }
    .fs-pi-help {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 14px;
      height: 14px;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 50%;
      color: rgb(83, 100, 113);
      font-size: 10px;
      font-weight: 700;
      line-height: 1;
      cursor: help;
      user-select: none;
    }
    .fs-pi-section {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-top: 9px;
      border-top: 1px solid rgb(239, 243, 244);
    }
    .fs-pi-section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      color: rgb(83, 100, 113);
      font-size: 11px;
      font-weight: 700;
    }
    .fs-pi-section-title {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .fs-pi-score-total {
      color: rgb(15, 20, 25);
      font-size: 13px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
    }
    .fs-pi-score-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .fs-pi-score-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      line-height: 1.35;
    }
    .fs-pi-score-left {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
    }
    .fs-pi-score-name {
      color: rgb(15, 20, 25);
      font-weight: 600;
      white-space: nowrap;
    }
    .fs-pi-score-formula {
      color: rgb(83, 100, 113);
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .fs-pi-score-right {
      display: inline-flex;
      align-items: baseline;
      gap: 4px;
      flex: none;
      font-variant-numeric: tabular-nums;
    }
    .fs-pi-score-pts {
      color: #00a36c;
      font-weight: 700;
    }
    .fs-pi-score-pts.is-zero {
      color: rgb(83, 100, 113);
      font-weight: 600;
    }
    .fs-pi-score-max {
      color: rgb(83, 100, 113);
      font-size: 11px;
    }
    .fs-pi-bar {
      display: flex;
      width: 100%;
      height: 7px;
      overflow: hidden;
      border-radius: 999px;
      background: rgb(239, 243, 244);
      gap: 1px;
    }
    .fs-pi-seg { display: block; height: 100%; }
    .fs-pi-seg-reply { background: #1d9bf0; }
    .fs-pi-seg-quote { background: #8b5cf6; }
    .fs-pi-seg-retweet { background: #00a36c; }
    .fs-pi-seg-like { background: #f43f5e; }
    .fs-pi-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 10px;
      color: rgb(83, 100, 113);
      font-size: 11px;
      font-variant-numeric: tabular-nums;
    }
    .fs-pi-legend-item {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .fs-pi-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      flex: none;
    }
    .fs-pi-notes {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 8px;
      border-top: 1px solid rgb(239, 243, 244);
    }
    .fs-pi-note {
      font-size: 12px;
      line-height: 1.4;
      color: rgb(15, 20, 25);
    }
    .fs-pi-audit-summary {
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: rgb(15, 20, 25);
    }
    .fs-pi-vips {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 5px;
    }
    .fs-pi-vip-label {
      color: rgb(83, 100, 113);
      font-size: 11px;
      font-weight: 600;
    }
    .fs-pi-vip-chip {
      height: 22px;
      padding: 0 8px;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 999px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 11px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
    }
    .fs-pi-vip-chip:hover {
      border-color: rgba(29, 155, 240, 0.5);
      background: rgba(29, 155, 240, 0.08);
      color: #1d9bf0;
    }
    .fs-pi-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 9px 14px;
      border-top: 1px solid rgb(239, 243, 244);
    }
    .fs-pi-foot-note {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: rgb(83, 100, 113);
      font-size: 11px;
    }
    .fs-pi-foot-actions {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .fs-pi-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 26px;
      padding: 0 9px;
      border: 1px solid rgb(207, 217, 222);
      border-radius: 999px;
      background: transparent;
      color: rgb(15, 20, 25);
      font: inherit;
      font-size: 11px;
      font-weight: 700;
      text-decoration: none;
      white-space: nowrap;
      cursor: pointer;
    }
    .fs-pi-btn:hover { background: rgba(15, 20, 25, 0.06); }
    .fs-pi-btn-primary {
      border-color: rgb(15, 20, 25);
      background: rgb(15, 20, 25);
      color: #fff;
    }
    .fs-pi-btn-primary:hover { background: rgb(39, 44, 48); }

    /* 单帖实时洞察暗色主题覆盖 */
    html[${THEME_ATTRIBUTE}='dark'] .fs-velocity:hover { filter: brightness(1.12); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-insight-trigger { color: rgb(139, 152, 165); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-insight-trigger:hover {
      background: rgba(29, 155, 240, 0.16);
      color: #60a5fa;
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-post-insight {
      border-color: rgb(51, 54, 60);
      background: rgb(22, 24, 28);
      color: rgb(231, 233, 234);
      color-scheme: dark;
      box-shadow: 0 14px 40px rgba(0, 0, 0, 0.52);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-head,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-section,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-notes,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-foot { border-color: rgb(51, 54, 60); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-meta,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-close,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-cell-label,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-row-label,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-section-head,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-score-formula,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-score-max,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-score-pts.is-zero,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-legend,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-vip-label,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-foot-note { color: rgb(139, 152, 165); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-close:hover {
      background: rgba(255, 255, 255, 0.08);
      color: rgb(231, 233, 234);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-cell {
      border-color: rgb(47, 51, 54);
      background: rgba(255, 255, 255, 0.04);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-cell-link:hover {
      border-color: rgba(96, 165, 250, 0.5);
      background: rgba(96, 165, 250, 0.12);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-help,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-vip-chip,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-btn { border-color: rgb(51, 54, 60); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-help { color: rgb(139, 152, 165); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-bar { background: rgb(47, 51, 54); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-note,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-score-total,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-score-name,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-audit-summary,
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-btn { color: rgb(231, 233, 234); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-score-pts { color: #34d399; }
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-btn:hover { background: rgba(255, 255, 255, 0.08); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-btn-primary {
      border-color: rgb(239, 243, 244);
      background: rgb(239, 243, 244);
      color: rgb(15, 20, 25);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-btn-primary:hover { background: rgb(215, 219, 220); }
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-row-val.is-good { color: #34d399; }
    html[${THEME_ATTRIBUTE}='dark'] .fs-pi-row-val.is-warn { color: #fbbf24; }
  `;
  document.documentElement.appendChild(style);
  syncPageTheme();
  watchPageTheme();
}
