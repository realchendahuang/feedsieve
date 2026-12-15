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
  const css = `
    html {
      --fs-tone-bg: #f7f7f5;
      --fs-tone-surface: #ffffff;
      --fs-tone-recessed: #eeeeea;
      --fs-tone-subtle: #f2f2ef;
      --fs-tone-hover: rgba(26, 26, 23, 0.045);
      --fs-tone-ink: #1a1a17;
      --fs-tone-ink-secondary: #383733;
      --fs-tone-ink-muted: #504f4a;
      --fs-tone-ink-faint: #63625d;
      --fs-tone-border: #e6e6e1;
      --fs-tone-border-subtle: rgba(26, 26, 23, 0.055);
      --fs-tone-border-strong: #d2d1cb;
      --fs-tone-border-control: #8f8d86;
      --fs-tone-border-control-soft: color-mix(in srgb, #8f8d86 48%, #d2d1cb);
      --fs-tone-border-hover: #6f6d67;
      --fs-tone-primary: #1a1a17;
      --fs-tone-primary-hover: #2e2e2a;
      --fs-tone-on-primary: #fdfdfc;
      --fs-tone-accent: #1a1a17;
      --fs-tone-accent-ink: #1a1a17;
      --fs-tone-accent-soft: #eeeeea;
      --fs-tone-accent-border: #d4d3cd;
      --fs-tone-on-accent: #fdfdfc;
      --fs-tone-success: #1a7e64;
      --fs-tone-success-ink: #156f57;
      --fs-tone-success-soft: #eef8f3;
      --fs-tone-success-border: #cde8db;
      --fs-tone-warning: #d99b18;
      --fs-tone-warning-ink: #8a4f00;
      --fs-tone-warning-soft: #fcf8e3;
      --fs-tone-warning-border: #eedfa4;
      --fs-tone-danger: #ce2d32;
      --fs-tone-danger-ink: #bf2328;
      --fs-tone-danger-soft: #fdf1f2;
      --fs-tone-danger-border: #f4d1d2;
      --fs-tone-ink-on-danger: #ffffff;
      --fs-tone-blaze: #cc3a1d;
      --fs-tone-blaze-ink: #b92c11;
      --fs-tone-blaze-soft: rgba(204, 58, 29, 0.1);
      --fs-tone-blaze-border: #f9c6bc;
      --fs-tone-info: #2563a8;
      --fs-tone-info-ink: #1d5796;
      --fs-tone-info-soft: #f2f6fb;
      --fs-tone-info-border: #d7e4f2;
      --fs-tone-ai: #5b5bd6;
      --fs-tone-ai-ink: #524ec2;
      --fs-tone-ai-soft: #f4f4fd;
      --fs-tone-ai-border: #dcdef9;
      --fs-tone-specular-top: none;
      --fs-tone-shadow-card:
        0 1px 2px rgba(26, 26, 23, 0.045),
        0 4px 12px -2px rgba(26, 26, 23, 0.03);
      --fs-tone-input-trough:
        inset 0 1px 2px rgba(26, 26, 23, 0.04),
        0 1px 1px rgba(26, 26, 23, 0.02);
      --fs-tone-glass-bg: rgba(255, 255, 255, 0.94);
      --fs-tone-glass-border: rgba(26, 26, 23, 0.085);
      --fs-tone-glass-shadow:
        inset 0 1px 0 0 rgba(255, 255, 255, 0.72),
        0 20px 48px rgba(26, 26, 23, 0.12),
        0 3px 10px rgba(26, 26, 23, 0.05);
      --fs-tone-floating-dark-bg: rgba(26, 26, 23, 0.94);
      --fs-tone-floating-dark-fg: #fdfdfc;
      --fs-tone-floating-dark-muted: #b3b1a9;
      --fs-tone-floating-dark-border: rgba(240, 240, 236, 0.14);
      --fs-tone-backdrop: rgba(17, 17, 16, 0.36);
      --fs-tone-focus:
        0 0 0 2px var(--fs-tone-bg),
        0 0 0 4px var(--fs-tone-accent),
        0 0 0 6px color-mix(in srgb, var(--fs-tone-accent) 18%, transparent);
      --fs-tone-input-focus:
        var(--fs-tone-input-trough),
        0 0 0 3px color-mix(in srgb, var(--fs-tone-accent) 16%, transparent);
      --fs-tone-z-dock: 2147483040;
      --fs-tone-z-modal: 2147483050;
      --fs-tone-z-popover: 2147483060;
      --fs-tone-z-toast: 2147483070;
      --fs-tone-z-tooltip: 2147483080;
      --fs-tone-corner: superellipse(1.75);
      --fs-tone-dur-press-in: 90ms;
      --fs-tone-dur-micro: 110ms;
      --fs-tone-dur-control: 160ms;
      --fs-tone-dur-press-out: 200ms;
      --fs-tone-ease: cubic-bezier(0.23, 1, 0.32, 1);
      --fs-tone-ease-press: cubic-bezier(0.22, 1.04, 0.36, 1);
      --fs-tone-sans:
        "InterVariable", "Inter Variable", "Inter", "MiSans VF", "MiSans", "HarmonyOS Sans",
        "HarmonyOS Sans SC", "OPPO Sans 4.0", -apple-system, BlinkMacSystemFont, "PingFang SC",
        "Hiragino Sans GB", "Microsoft YaHei UI", sans-serif;
      --fs-tone-mono:
        "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "MiSans VF",
        "PingFang SC", monospace;
    }
    html[${THEME_ATTRIBUTE}='dark'] {
      --fs-tone-bg: #111110;
      --fs-tone-surface: #191918;
      --fs-tone-recessed: #131312;
      --fs-tone-subtle: #141413;
      --fs-tone-hover: rgba(240, 240, 236, 0.065);
      --fs-tone-ink: #f0f0ec;
      --fs-tone-ink-secondary: #d2d0c9;
      --fs-tone-ink-muted: #b3b1a9;
      --fs-tone-ink-faint: #929088;
      --fs-tone-border: #252522;
      --fs-tone-border-subtle: rgba(240, 240, 236, 0.06);
      --fs-tone-border-strong: #43423d;
      --fs-tone-border-control: #696760;
      --fs-tone-border-control-soft: color-mix(in srgb, #696760 48%, #43423d);
      --fs-tone-border-hover: #84827a;
      --fs-tone-primary: #f0f0ec;
      --fs-tone-primary-hover: #deded8;
      --fs-tone-on-primary: #111110;
      --fs-tone-accent: #eeeeec;
      --fs-tone-accent-ink: #eeeeec;
      --fs-tone-accent-soft: rgba(238, 238, 236, 0.1);
      --fs-tone-accent-border: rgba(238, 238, 236, 0.22);
      --fs-tone-on-accent: #111110;
      --fs-tone-success: #17785e;
      --fs-tone-success-ink: #1fd8a4;
      --fs-tone-success-soft: rgba(27, 127, 101, 0.16);
      --fs-tone-success-border: rgba(41, 163, 131, 0.34);
      --fs-tone-warning: #ffc53d;
      --fs-tone-warning-ink: #ffca16;
      --fs-tone-warning-soft: rgba(255, 197, 61, 0.15);
      --fs-tone-warning-border: rgba(255, 197, 61, 0.32);
      --fs-tone-danger: #c6292e;
      --fs-tone-danger-ink: #ff9592;
      --fs-tone-danger-soft: rgba(207, 46, 51, 0.16);
      --fs-tone-danger-border: rgba(229, 72, 77, 0.34);
      --fs-tone-ink-on-danger: #ffffff;
      --fs-tone-blaze: #c43519;
      --fs-tone-blaze-ink: #ff977d;
      --fs-tone-blaze-soft: rgba(255, 151, 125, 0.14);
      --fs-tone-blaze-border: rgba(255, 151, 125, 0.32);
      --fs-tone-info: #0068c0;
      --fs-tone-info-ink: #70b8ff;
      --fs-tone-info-soft: rgba(0, 112, 204, 0.16);
      --fs-tone-info-border: rgba(0, 144, 255, 0.34);
      --fs-tone-ai: #5858d2;
      --fs-tone-ai-ink: #b1a9ff;
      --fs-tone-ai-soft: rgba(91, 91, 214, 0.16);
      --fs-tone-ai-border: rgba(91, 91, 214, 0.34);
      --fs-tone-specular-top: inset 0 1px 0 rgba(255, 255, 255, 0.055);
      --fs-tone-shadow-card:
        0 1px 2px rgba(0, 0, 0, 0.36),
        0 6px 16px -4px rgba(0, 0, 0, 0.28);
      --fs-tone-input-trough: inset 0 1px 2px rgba(0, 0, 0, 0.3);
      --fs-tone-glass-bg: rgba(25, 25, 24, 0.94);
      --fs-tone-glass-border: rgba(255, 255, 255, 0.13);
      --fs-tone-glass-shadow:
        inset 0 1px 0 0 rgba(255, 255, 255, 0.09),
        0 20px 48px -10px rgba(0, 0, 0, 0.68),
        0 0 0 1px rgba(255, 255, 255, 0.08);
      --fs-tone-floating-dark-bg: rgba(34, 34, 32, 0.96);
      --fs-tone-floating-dark-fg: #f0f0ec;
      --fs-tone-floating-dark-muted: #b3b1a9;
      --fs-tone-floating-dark-border: rgba(240, 240, 236, 0.14);
      --fs-tone-backdrop: rgba(0, 0, 0, 0.58);
      --fs-tone-focus:
        0 0 0 2px var(--fs-tone-bg),
        0 0 0 4px var(--fs-tone-accent),
        0 0 0 6px color-mix(in srgb, var(--fs-tone-accent) 22%, transparent);
      --fs-tone-input-focus:
        var(--fs-tone-input-trough),
        0 0 0 3px color-mix(in srgb, var(--fs-tone-accent) 22%, transparent);
    }

    /* 标黄：左侧 3px 琥珀警示条 + 极浅暖黄底，融入 X 时间线 */
    [${MARK_ATTRIBUTE}] {
      box-shadow: inset 3px 0 0 var(--fs-tone-warning);
      background-color: rgba(255, 197, 61, 0.08);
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
    /* 标黄推文下方的一行：[盾牌] 理由 ……… [拉黑] 误标？ 抢救 公示 */
    .fs-badge {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: -2px 16px 0 64px;
      padding: 0 0 12px;
      color: var(--fs-tone-ink-muted);
      font-family: var(--fs-tone-sans);
      font-size: 13px;
      line-height: 1.4;
    }
    .fs-badge > svg { flex: none; color: var(--fs-tone-warning-ink); }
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
      transition: background-color 140ms var(--fs-tone-ease), border-color 140ms var(--fs-tone-ease), color 140ms var(--fs-tone-ease);
    }
    .fs-block-now {
      border: 1px solid var(--fs-tone-warning-border);
      background: var(--fs-tone-warning-soft);
      color: var(--fs-tone-warning-ink);
      font-weight: 600;
    }
    .fs-block-now:hover:not(:disabled) { filter: brightness(0.96); }
    .fs-block-now[data-fs-confirm='armed'] {
      border-color: var(--fs-tone-danger);
      background: var(--fs-tone-danger);
      color: #ffffff;
    }
    .fs-block-now[data-fs-confirm='armed']:hover:not(:disabled) {
      filter: brightness(0.94);
    }
    .fs-block-now:disabled { opacity: 0.6; cursor: wait; }
    .fs-allow {
      padding: 0 8px;
      border: 0;
      background: transparent;
      color: var(--fs-tone-ink-muted);
    }
    .fs-allow:hover { background: var(--fs-tone-hover); color: var(--fs-tone-ink); }
    ${ACTION_SLOT_CSS}
    @keyframes fs-pulse { 50% { opacity: 0.35; } }
    /* 流速徽章：平稳 = Tone Success 绿字；火了 = Tone Danger 浅红胶囊；爆了 = Tone Accent/Danger 实心胶囊 */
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
      color: var(--fs-tone-success-ink);
      font-size: 13px;
      font-weight: 600;
      line-height: 1;
      letter-spacing: -0.01em;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      transition:
        background-color var(--fs-tone-dur-control) var(--fs-tone-ease),
        color var(--fs-tone-dur-control) var(--fs-tone-ease),
        box-shadow var(--fs-tone-dur-control) var(--fs-tone-ease),
        transform var(--fs-tone-dur-press-out) var(--fs-tone-ease-press);
    }
    .fs-velocity:active {
      transform: scale(0.98);
      transition-duration: var(--fs-tone-dur-press-in);
    }
    @media (hover: hover) {
      .fs-velocity:hover {
        box-shadow: 0 0 0 1px color-mix(in srgb, currentColor 26%, transparent);
      }
      .fs-velocity[data-fs-level='rocket']:hover {
        filter: brightness(0.94);
        box-shadow: none;
      }
    }
    .fs-velocity:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-velocity svg { flex: none; }
    /* 无流速胶囊的帖子（老帖 / 低流速帖）：右上角单帖洞察入口；不叠 opacity 避开双重变淡（TONE-012） */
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
      color: var(--fs-tone-ink-faint);
      cursor: pointer;
      transition:
        background-color var(--fs-tone-dur-micro) var(--fs-tone-ease),
        color var(--fs-tone-dur-micro) var(--fs-tone-ease),
        opacity var(--fs-tone-dur-control) var(--fs-tone-ease);
    }
    @media (hover: hover) {
      .fs-insight-trigger:hover {
        background: var(--fs-tone-accent-soft);
        color: var(--fs-tone-accent-ink);
      }
    }
    .fs-insight-trigger:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-insight-trigger[data-fs-place='bar'] { margin: 0 0 0 4px; }
    /* 底部已渲染 .fs-views 时，右上角老帖触发器平时隐身、悬停推文或聚焦浮现，消除双柱状图冗余 */
    article:has(.fs-views) .fs-insight-trigger {
      opacity: 0;
      pointer-events: none;
    }
    article:has(.fs-views):hover .fs-insight-trigger,
    article:has(.fs-views):focus-within .fs-insight-trigger,
    article:has(.fs-views) .fs-insight-trigger:focus-visible {
      opacity: 1;
      pointer-events: auto;
    }
    @media (hover: none), (pointer: coarse) {
      article:has(.fs-views) .fs-insight-trigger {
        opacity: 1;
        pointer-events: auto;
      }
    }
    .fs-velocity[data-fs-level='hot'] {
      padding: 0 8px 0 6px;
      background: var(--fs-tone-danger-soft);
      color: var(--fs-tone-danger-ink);
    }
    .fs-velocity[data-fs-level='rocket'] {
      padding: 0 8px 0 6px;
      background: var(--fs-tone-danger);
      color: var(--fs-tone-ink-on-danger);
    }
    .fs-velocity[data-fs-level='rocket'] svg { animation: fs-flicker 1.6s ease-in-out infinite; }
    @keyframes fs-flicker {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.15); }
    }
    /* 底部动作栏兜底位置：不要胶囊外边距 */
    .fs-velocity[data-fs-place='bar'] { margin: 0 0 0 4px; }
    /* 时间线原位恢复曝光量：Tone UI v12 90/9/1 四档体量色阶，与顶部朱红/翡翠绿流速职责正交、色相错峰 */
    .fs-views {
      --fs-views-ink: var(--fs-tone-ink-faint);
      --fs-views-icon-ink: var(--fs-tone-ink-faint);
      --fs-views-hover-fg: var(--fs-tone-info-ink);
      --fs-views-hover-bg: color-mix(in srgb, var(--fs-tone-info) 12%, transparent);
      display: inline-flex;
      align-items: center;
      justify-content: flex-start;
      min-width: 0;
    }
    .fs-views[data-fs-layout='rweb'] {
      display: flex;
      flex: 1 1 0%;
    }
    .fs-views[data-fs-layout='xweb'] {
      flex: 0 0 auto;
    }
    .fs-views-btn {
      display: inline-flex;
      align-items: center;
      min-height: 22px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: var(--fs-views-ink);
      font-family: var(--fs-tone-sans);
      font-size: 13px;
      font-weight: 400;
      line-height: 16px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      transition:
        color var(--fs-tone-dur-control) var(--fs-tone-ease),
        background-color var(--fs-tone-dur-control) var(--fs-tone-ease),
        border-color var(--fs-tone-dur-control) var(--fs-tone-ease),
        transform var(--fs-tone-dur-press-out) var(--fs-tone-ease-press);
    }
    .fs-views-btn:active {
      transform: scale(0.98);
      transition-duration: var(--fs-tone-dur-press-in);
    }
    .fs-views-ico {
      position: relative;
      display: inline-grid;
      place-items: center;
      flex: none;
      width: 18.75px;
      height: 18.75px;
      color: var(--fs-views-icon-ink);
      transition: color var(--fs-tone-dur-control) var(--fs-tone-ease);
    }
    .fs-views-ico svg {
      display: block;
      position: relative;
      width: 18.75px;
      height: 18.75px;
    }
    .fs-views-ico::before {
      content: '';
      position: absolute;
      left: 50%;
      top: 50%;
      width: 34.75px;
      height: 34.75px;
      margin: -17.375px 0 0 -17.375px;
      border-radius: 9999px;
      background: transparent;
      transition: background-color var(--fs-tone-dur-control) var(--fs-tone-ease);
    }
    .fs-views-count {
      position: relative;
      padding-left: 5px;
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.01em;
    }
    @media (hover: hover) {
      .fs-views-btn:hover {
        color: var(--fs-views-hover-fg);
      }
      .fs-views-btn:hover .fs-views-ico {
        color: var(--fs-views-hover-fg);
      }
      .fs-views-btn:hover .fs-views-ico::before {
        background: var(--fs-views-hover-bg);
      }
      /* 上下视觉联动：悬停底部曝光时同步轻亮顶部流速，悬停顶部流速时同步响应底部曝光 */
      article:has(.fs-views-btn:hover) .fs-velocity {
        box-shadow: 0 0 0 1px color-mix(in srgb, currentColor 28%, transparent);
      }
      article:has(.fs-views-btn:hover) .fs-velocity[data-fs-level='rocket'] {
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--fs-tone-danger) 24%, transparent);
      }
      article:has(.fs-velocity:hover) .fs-views-btn {
        color: var(--fs-views-hover-fg);
      }
      article:has(.fs-velocity:hover) .fs-views-ico {
        color: var(--fs-views-hover-fg);
      }
    }
    .fs-views-btn:focus-visible {
      outline: none;
    }
    .fs-views-btn:focus-visible .fs-views-ico::before {
      box-shadow: var(--fs-tone-focus);
    }
    /* L1 破万 / 小号破圈（≥10K 或 ≥3× 破圈）：Tone Info 沉稳钴蓝图标 + 中性次要墨色数字 */
    .fs-views[data-fs-views-tier='notable'] {
      --fs-views-ink: var(--fs-tone-ink-secondary);
      --fs-views-icon-ink: var(--fs-tone-info-ink);
      --fs-views-hover-fg: var(--fs-tone-info-ink);
      --fs-views-hover-bg: color-mix(in srgb, var(--fs-tone-info) 12%, transparent);
    }
    .fs-views[data-fs-views-tier='notable'] .fs-views-count {
      font-weight: 500;
    }
    /* L2 5万+ 热曝（≥50K 或 ≥10× 超级破圈）：Tone Terracotta 赤陶色（清透无框，零土棕黄） */
    .fs-views[data-fs-views-tier='high'] {
      --fs-views-ink: var(--fs-tone-blaze-ink);
      --fs-views-icon-ink: var(--fs-tone-blaze-ink);
      --fs-views-hover-fg: var(--fs-tone-blaze-ink);
      --fs-views-hover-bg: color-mix(in srgb, var(--fs-tone-blaze) 12%, transparent);
    }
    .fs-views[data-fs-views-tier='high'] .fs-views-count {
      font-weight: 600;
    }
    /* L3 50万+ 现象爆曝（≥500K）：Tone Terracotta 赤陶淡底微胶囊，几何语言与顶部 999px 胶囊上下呼应 */
    .fs-views[data-fs-views-tier='mega'] {
      --fs-views-ink: var(--fs-tone-blaze-ink);
      --fs-views-icon-ink: var(--fs-tone-blaze-ink);
      --fs-views-hover-fg: var(--fs-tone-blaze-ink);
      --fs-views-hover-bg: transparent;
    }
    .fs-views[data-fs-views-tier='mega'] .fs-views-btn {
      height: 22px;
      margin-left: -6px;
      padding: 0 8px 0 6px;
      border: 1px solid var(--fs-tone-blaze-border);
      background: var(--fs-tone-blaze-soft);
    }
    .fs-views[data-fs-views-tier='mega'] .fs-views-ico {
      width: 15px;
      height: 15px;
    }
    .fs-views[data-fs-views-tier='mega'] .fs-views-ico svg {
      width: 15px;
      height: 15px;
    }
    .fs-views[data-fs-views-tier='mega'] .fs-views-ico::before {
      display: none;
    }
    .fs-views[data-fs-views-tier='mega'] .fs-views-count {
      padding-left: 4px;
      font-weight: 600;
    }
    @media (hover: hover) {
      .fs-views[data-fs-views-tier='mega'] .fs-views-btn:hover,
      article:has(.fs-velocity:hover) .fs-views[data-fs-views-tier='mega'] .fs-views-btn {
        background: color-mix(in srgb, var(--fs-tone-blaze) 17%, transparent);
        border-color: color-mix(in srgb, var(--fs-tone-blaze) 44%, transparent);
      }
    }
    .fs-views[data-fs-views-tier='mega'] .fs-views-btn:focus-visible {
      box-shadow: var(--fs-tone-focus);
    }
    .fs-views-count.fs-views-bump {
      animation: fs-views-bump 220ms var(--fs-tone-ease);
    }
    @keyframes fs-views-bump {
      0% { opacity: 0.45; transform: translateY(2px); }
      100% { opacity: 1; transform: translateY(0); }
    }
    /* 主页倍数：暖灰数字；≥3× Tone 琥珀胶囊（爆款） */
    .fs-multiple {
      align-self: center;
      flex: none;
      display: inline-flex;
      align-items: center;
      height: 22px;
      margin-right: 6px;
      padding: 0 2px;
      border-radius: 999px;
      color: var(--fs-tone-ink-muted);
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
      background: var(--fs-tone-warning-soft);
      color: var(--fs-tone-warning-ink);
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
      color: var(--fs-tone-ink-muted);
      font: inherit;
      font-size: 14px;
      line-height: 20px;
      text-align: left;
      cursor: pointer;
    }
    .fs-profile-line:hover .fs-profile-key { text-decoration: underline; }
    .fs-profile-line .fs-profile-key { color: var(--fs-tone-ink); font-weight: 600; }
    .fs-profile-line > span + span::before { content: '·'; margin-right: 6px; color: var(--fs-tone-ink-muted); }
    /* 补全进行中的页面停止按钮：Tone 浮层胶囊 */
    .fs-fill-stop {
      position: fixed;
      right: 20px;
      bottom: 20px;
      z-index: var(--fs-tone-z-dock);
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 36px;
      padding: 0 16px;
      border: 1px solid var(--fs-tone-floating-dark-border);
      border-radius: 999px;
      background: var(--fs-tone-floating-dark-bg);
      backdrop-filter: blur(16px) saturate(155%);
      -webkit-backdrop-filter: blur(16px) saturate(155%);
      color: var(--fs-tone-floating-dark-fg);
      font: 600 13px/1 var(--fs-tone-sans);
      cursor: pointer;
      box-shadow: var(--fs-tone-glass-shadow);
    }
    .fs-fill-stop:hover:not(:disabled) { filter: brightness(1.08); }
    .fs-fill-stop:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-fill-stop:disabled { opacity: 0.6; cursor: default; }
    .fs-fill-stop-count {
      padding: 2px 7px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.14);
      font-variant-numeric: tabular-nums;
    }
    /* 高级搜索入口：塞进搜索胶囊内部 */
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
      color: var(--fs-tone-ink-muted);
      cursor: pointer;
      transition: background-color 140ms var(--fs-tone-ease), color 140ms var(--fs-tone-ease);
    }
    .fs-search-trigger:hover { background: var(--fs-tone-hover); color: var(--fs-tone-ink); }
    .fs-search-trigger:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-search-trigger[aria-expanded='true'] { background: var(--fs-tone-hover); color: var(--fs-tone-ink); }

    /* 高级搜索弹窗：Tone 浮层毛玻璃弹窗 */
    .fs-adv-backdrop {
      position: fixed;
      inset: 0;
      z-index: var(--fs-tone-z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      background: var(--fs-tone-backdrop);
      backdrop-filter: blur(6px);
      -webkit-backdrop-filter: blur(6px);
    }
    .fs-adv-dialog {
      display: flex;
      flex-direction: column;
      width: min(620px, 100%);
      max-height: min(86vh, 780px);
      overflow: hidden;
      border: 1px solid var(--fs-tone-glass-border);
      border-radius: 20px;
      corner-shape: var(--fs-tone-corner);
      background: var(--fs-tone-glass-bg);
      backdrop-filter: blur(18px) saturate(165%);
      -webkit-backdrop-filter: blur(18px) saturate(165%);
      color: var(--fs-tone-ink);
      box-shadow: var(--fs-tone-glass-shadow);
      color-scheme: light;
      font: 14px/1.45 var(--fs-tone-sans);
    }
    .fs-adv-head {
      display: flex;
      flex: none;
      align-items: center;
      gap: 8px;
      padding: 16px 18px 12px;
      border-bottom: 1px solid var(--fs-tone-border-subtle);
    }
    .fs-adv-head h2 { flex: 1 1 auto; margin: 0; font-size: 18px; font-weight: 600; letter-spacing: -0.015em; }
    .fs-adv-close {
      width: 30px;
      height: 30px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: none;
      color: var(--fs-tone-ink-muted);
      font-size: 20px;
      line-height: 1;
      cursor: pointer;
      transition: background-color 140ms var(--fs-tone-ease), color 140ms var(--fs-tone-ease);
    }
    .fs-adv-close:hover { background: var(--fs-tone-hover); color: var(--fs-tone-ink); }
    .fs-adv-close:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-adv-body {
      overflow-x: hidden;
      overflow-y: auto;
      padding: 2px 18px 8px;
      scrollbar-width: thin;
      scrollbar-color: var(--fs-tone-border-strong) transparent;
    }
    .fs-adv-body::-webkit-scrollbar { width: 6px; height: 0; }
    .fs-adv-body::-webkit-scrollbar-track { background: transparent; }
    .fs-adv-body::-webkit-scrollbar-thumb {
      border-radius: 999px;
      background: var(--fs-tone-border-strong);
    }
    .fs-adv-body::-webkit-scrollbar-thumb:hover { background: var(--fs-tone-ink-muted); }
    .fs-adv-section { padding: 14px 0; border-bottom: 1px solid var(--fs-tone-border-subtle); }
    .fs-adv-section:last-child { border-bottom: 0; }
    .fs-adv-section-head { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
    .fs-adv-section-head h3 { margin: 0; font-size: 14px; font-weight: 600; }
    .fs-adv-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px 12px;
    }
    .fs-adv-grid-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .fs-adv-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .fs-adv-field-wide { grid-column: 1 / -1; }
    .fs-adv-label { color: var(--fs-tone-ink-muted); font-size: 12px; font-weight: 500; }
    .fs-adv-field input,
    .fs-adv-field select {
      box-sizing: border-box;
      width: 100%;
      height: 32px;
      min-width: 0;
      padding: 0 10px;
      border: 1px solid var(--fs-tone-border-control-soft);
      border-radius: 8px;
      corner-shape: var(--fs-tone-corner);
      background: var(--fs-tone-surface);
      box-shadow: var(--fs-tone-input-trough);
      color: var(--fs-tone-ink);
      font: inherit;
      font-size: 13px;
      transition: border-color 140ms var(--fs-tone-ease), box-shadow 140ms var(--fs-tone-ease);
    }
    .fs-adv-field input:hover,
    .fs-adv-field select:hover {
      border-color: var(--fs-tone-border-control);
    }
    .fs-adv-field input:focus-visible,
    .fs-adv-field select:focus-visible {
      border-color: var(--fs-tone-accent);
      outline: none;
      box-shadow: var(--fs-tone-input-focus);
    }
    .fs-adv-field input::placeholder { color: var(--fs-tone-ink-muted); }
    .fs-adv-field input[type='date'] { padding: 0 8px; }
    .fs-adv-within { display: flex; gap: 6px; }
    .fs-adv-within input { flex: 1 1 auto; }
    .fs-adv-within select { flex: none; width: 86px; padding: 0 6px; }
    .fs-adv-check-row { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; }
    .fs-adv-check {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--fs-tone-ink-secondary);
      font-size: 13px;
      cursor: pointer;
    }
    .fs-adv-check input {
      width: auto;
      height: auto;
      margin: 0;
      padding: 0;
      accent-color: var(--fs-tone-accent);
    }
    .fs-adv-foot {
      display: flex;
      flex: none;
      align-items: center;
      gap: 8px;
      padding: 12px 18px;
      border-top: 1px solid var(--fs-tone-border-subtle);
    }
    .fs-adv-spacer { flex: 1 1 auto; }
    .fs-adv-foot button {
      height: 34px;
      padding: 0 14px;
      border-radius: 999px;
      font: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 140ms var(--fs-tone-ease), border-color 140ms var(--fs-tone-ease), color 140ms var(--fs-tone-ease);
    }
    .fs-adv-foot button:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-adv-reset { padding-left: 0; border: 0; background: none; color: var(--fs-tone-ink-muted); font-weight: 500; }
    .fs-adv-reset:hover { color: var(--fs-tone-ink); }
    .fs-adv-google { border: 1px solid var(--fs-tone-border); background: var(--fs-tone-surface); color: var(--fs-tone-ink); }
    .fs-adv-google:hover { background: var(--fs-tone-hover); }
    .fs-adv-go { border: 0; background: var(--fs-tone-primary); color: var(--fs-tone-on-primary); }
    .fs-adv-go:hover:not(:disabled) { background: var(--fs-tone-primary-hover); }
    .fs-adv-foot button:disabled { opacity: 0.5; cursor: default; }
    .fs-adv-help {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 16px;
      height: 16px;
      border: 1px solid var(--fs-tone-border-strong);
      border-radius: 50%;
      color: var(--fs-tone-ink-muted);
      font-size: 12px;
      line-height: 1;
      cursor: help;
      user-select: none;
    }
    /* 8 色克制色板：对齐 Tone UI 语义色阶 */
    [data-fs-color='slate'] { --fs-ch-accent: #504f4a; --fs-ch-tint: rgba(80, 79, 74, 0.11); --fs-ch-ring: rgba(80, 79, 74, 0.42); }
    [data-fs-color='blue'] { --fs-ch-accent: #2563a8; --fs-ch-tint: rgba(37, 99, 168, 0.11); --fs-ch-ring: rgba(37, 99, 168, 0.42); }
    [data-fs-color='emerald'] { --fs-ch-accent: #1a7e64; --fs-ch-tint: rgba(26, 126, 100, 0.11); --fs-ch-ring: rgba(26, 126, 100, 0.42); }
    [data-fs-color='amber'] { --fs-ch-accent: #8a4f00; --fs-ch-tint: rgba(217, 155, 24, 0.16); --fs-ch-ring: rgba(138, 79, 0, 0.42); }
    [data-fs-color='rose'] { --fs-ch-accent: #ce2d32; --fs-ch-tint: rgba(206, 45, 50, 0.11); --fs-ch-ring: rgba(206, 45, 50, 0.42); }
    [data-fs-color='violet'] { --fs-ch-accent: #5b5bd6; --fs-ch-tint: rgba(91, 91, 214, 0.11); --fs-ch-ring: rgba(91, 91, 214, 0.42); }
    [data-fs-color='cyan'] { --fs-ch-accent: #0c7792; --fs-ch-tint: rgba(12, 119, 146, 0.11); --fs-ch-ring: rgba(12, 119, 146, 0.42); }
    [data-fs-color='indigo'] { --fs-ch-accent: #4f46e5; --fs-ch-tint: rgba(79, 70, 229, 0.11); --fs-ch-ring: rgba(79, 70, 229, 0.42); }

    /* X 右侧栏常驻频道卡片：布局卡片保持利落无毛玻璃 */
    .fs-ch-card {
      box-sizing: border-box;
      width: 100%;
      margin: 0 0 16px;
      padding: 12px 14px;
      border: 1px solid var(--fs-tone-border);
      border-radius: 16px;
      corner-shape: var(--fs-tone-corner);
      background: transparent;
      color: var(--fs-tone-ink);
      font: 13px/1.4 var(--fs-tone-sans);
    }
    .fs-ch-card[data-fs-ch-offset='1'] { margin-top: 60px; }
    .fs-ch-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 10px;
    }
    .fs-ch-title { font-size: 15px; font-weight: 600; line-height: 1.25; letter-spacing: -0.01em; }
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
      color: var(--fs-tone-ink-muted);
      cursor: pointer;
      transition: background-color 140ms var(--fs-tone-ease), color 140ms var(--fs-tone-ease);
    }
    .fs-ch-add:hover { background: var(--fs-tone-hover); color: var(--fs-tone-ink); }
    .fs-ch-add:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-ch-list { display: flex; flex-wrap: wrap; gap: 6px; }
    .fs-ch-chip {
      box-sizing: border-box;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 28px;
      max-width: 100%;
      padding: 0 10px 0 8px;
      border: 1px solid var(--fs-tone-border);
      border-radius: 999px;
      background: transparent;
      color: inherit;
      font-size: 13px;
      font-weight: 500;
      text-decoration: none;
      cursor: pointer;
      transition: background-color 140ms var(--fs-tone-ease), border-color 140ms var(--fs-tone-ease);
    }
    .fs-ch-chip:hover { background: var(--fs-tone-hover); }
    .fs-ch-chip:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-ch-chip[data-active='true'] {
      border-color: var(--fs-ch-ring, var(--fs-tone-accent-border));
      background: var(--fs-ch-tint, var(--fs-tone-accent-soft));
      font-weight: 600;
    }
    .fs-ch-dot {
      flex: none;
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--fs-ch-accent, var(--fs-tone-ink-muted));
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
      border-bottom: 1px solid var(--fs-tone-border-subtle);
      background: var(--fs-tone-recessed);
    }
    .fs-adv-channels-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .fs-adv-channels-label {
      color: var(--fs-tone-ink-muted);
      font-size: 12px;
      font-weight: 600;
    }
    .fs-adv-import-btn {
      padding: 2px 9px;
      border: 1px solid var(--fs-tone-border);
      border-radius: 999px;
      background: var(--fs-tone-surface);
      color: var(--fs-tone-ink-secondary);
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .fs-adv-import-btn:hover { background: var(--fs-tone-hover); color: var(--fs-tone-ink); }
    .fs-adv-channels-list { display: flex; flex-wrap: wrap; gap: 6px; }
    .fs-adv-chip-wrap {
      display: inline-flex;
      align-items: center;
      height: 28px;
      border: 1px solid var(--fs-tone-border);
      border-radius: 999px;
      background: var(--fs-tone-surface);
      overflow: hidden;
    }
    .fs-adv-chip-wrap[data-editing='true'] {
      border-color: var(--fs-ch-ring, var(--fs-tone-accent-border));
      background: var(--fs-ch-tint, var(--fs-tone-accent-soft));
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
    .fs-adv-chip:hover { background: var(--fs-tone-hover); }
    .fs-adv-chip-run {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 100%;
      padding: 0;
      border: 0;
      border-left: 1px solid var(--fs-tone-border-subtle);
      background: transparent;
      color: var(--fs-tone-ink-muted);
      font-size: 12px;
      cursor: pointer;
    }
    .fs-adv-chip-run:hover { background: var(--fs-tone-hover); color: var(--fs-tone-ink); }
    .fs-adv-tpl {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 28px;
      padding: 0 10px 0 8px;
      border: 1px dashed var(--fs-tone-border-strong);
      border-radius: 999px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .fs-adv-tpl:hover { border-style: solid; background: var(--fs-tone-hover); }
    .fs-adv-preview {
      flex: none;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 18px;
      border-top: 1px solid var(--fs-tone-border-subtle);
      background: var(--fs-tone-recessed);
    }
    .fs-adv-preview-text {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      color: var(--fs-tone-ink-muted);
      font-family: var(--fs-tone-mono);
      font-size: 12px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fs-adv-copy {
      flex: none;
      height: 24px;
      padding: 0 9px;
      border: 1px solid var(--fs-tone-border);
      border-radius: 999px;
      background: var(--fs-tone-surface);
      color: var(--fs-tone-ink-secondary);
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .fs-adv-copy:hover:not(:disabled) { background: var(--fs-tone-hover); color: var(--fs-tone-ink); }
    .fs-adv-copy:disabled { opacity: 0.45; cursor: default; }
    .fs-adv-save-bar {
      flex: none;
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px 18px;
      border-top: 1px solid var(--fs-tone-border-subtle);
      background: var(--fs-tone-accent-soft);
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
      border: 1px solid var(--fs-tone-border-control-soft);
      border-radius: 8px;
      corner-shape: var(--fs-tone-corner);
      background: var(--fs-tone-surface);
      box-shadow: var(--fs-tone-input-trough);
      color: var(--fs-tone-ink);
      font: inherit;
      font-size: 13px;
    }
    .fs-adv-save-input:hover { border-color: var(--fs-tone-border-control); }
    .fs-adv-save-input:focus-visible { border-color: var(--fs-tone-accent); outline: none; box-shadow: var(--fs-tone-input-focus); }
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
      background: var(--fs-ch-accent, var(--fs-tone-ink-muted));
    }
    .fs-adv-color-dot[aria-pressed='true'] { border-color: var(--fs-ch-accent, var(--fs-tone-ink-muted)); }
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
      background: var(--fs-tone-primary);
      color: var(--fs-tone-on-primary);
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .fs-adv-save-bar button.fs-adv-save-confirm:disabled { opacity: 0.45; cursor: default; }
    .fs-adv-save-bar button.fs-adv-save-cancel {
      height: 28px;
      padding: 0 10px;
      border: 1px solid var(--fs-tone-border);
      border-radius: 999px;
      background: var(--fs-tone-surface);
      color: var(--fs-tone-ink-secondary);
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .fs-adv-foot .fs-adv-save-btn {
      border: 1px solid var(--fs-tone-border);
      background: var(--fs-tone-surface);
      color: var(--fs-tone-ink);
    }
    .fs-adv-foot .fs-adv-danger {
      padding: 0 10px;
      border: 1px solid var(--fs-tone-danger-border);
      background: transparent;
      color: var(--fs-tone-danger-ink);
      font-weight: 600;
    }
    .fs-adv-foot .fs-adv-danger[data-armed='true'] {
      background: var(--fs-tone-danger);
      border-color: var(--fs-tone-danger);
      color: #ffffff;
    }
    .fs-adv-foot .fs-adv-order-btn {
      width: 30px;
      padding: 0;
      border: 1px solid var(--fs-tone-border);
      background: var(--fs-tone-surface);
      color: var(--fs-tone-ink-muted);
    }
    .fs-adv-dates-hidden { display: none; }
    @media (max-width: 520px) {
      .fs-adv-grid,
      .fs-adv-grid-3 { grid-template-columns: 1fr; }
      .fs-adv-field-wide { grid-column: auto; }
    }
    /* 窄推文（< 470px）：右上角只给正在火的帖子留位置，底部曝光量收紧字号 */
    article[data-fs-size='narrow'] .fs-velocity[data-fs-place='top'][data-fs-level='none'] { display: none; }
    article[data-fs-size='narrow'] .fs-velocity[data-fs-place='top'] { padding: 0 7px; margin-right: 4px; gap: 0; }
    article[data-fs-size='narrow'] .fs-velocity[data-fs-place='top'] svg { display: none; }
    article[data-fs-size='narrow'] .fs-views-btn { font-size: 12px; }
    article[data-fs-size='narrow'] .fs-views-ico,
    article[data-fs-size='narrow'] .fs-views-ico svg { width: 17px; height: 17px; }
    article[data-fs-size='narrow'] .fs-views-count { padding-left: 3px; }
    /* 热帖定位：从弹窗点击后短暂高亮所在格子 */
    [data-fs-flash] {
      animation: fs-flash 1.6s ease-out;
    }
    @keyframes fs-flash {
      0%, 30% { box-shadow: inset 0 0 0 2px var(--fs-tone-warning); background-color: var(--fs-tone-warning-soft); }
      100% { box-shadow: inset 0 0 0 2px transparent; background-color: transparent; }
    }
    /* 复制结果的瞬时提示，2 秒后自动移除：Tone 浮层胶囊 */
    .fs-toast {
      position: fixed;
      left: 50%;
      bottom: 32px;
      transform: translateX(-50%);
      z-index: var(--fs-tone-z-toast);
      padding: 8px 16px;
      border: 1px solid var(--fs-tone-floating-dark-border);
      border-radius: 999px;
      background: var(--fs-tone-floating-dark-bg);
      backdrop-filter: blur(16px) saturate(155%);
      -webkit-backdrop-filter: blur(16px) saturate(155%);
      color: var(--fs-tone-floating-dark-fg);
      font: 500 13px/1.4 var(--fs-tone-sans);
      box-shadow: var(--fs-tone-glass-shadow);
      pointer-events: none;
    }
    /* 量级：@handle 那一行末尾 */
    .fs-tier {
      align-self: center;
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      color: var(--fs-tone-ink-muted);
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
    /* 悬停卡片：Tone 浮层毛玻璃卡片，不拦截鼠标 */
    .fs-hovercard {
      position: fixed;
      z-index: var(--fs-tone-z-tooltip);
      display: none;
      box-sizing: border-box;
      min-width: 204px;
      max-width: min(324px, calc(100vw - 16px));
      padding: 10px 12px;
      border: 1px solid var(--fs-tone-floating-dark-border);
      border-radius: 14px;
      corner-shape: var(--fs-tone-corner);
      background: var(--fs-tone-floating-dark-bg);
      backdrop-filter: blur(18px) saturate(160%);
      -webkit-backdrop-filter: blur(18px) saturate(160%);
      color: var(--fs-tone-floating-dark-fg);
      box-shadow: var(--fs-tone-glass-shadow);
      font: 13px/1.45 var(--fs-tone-sans);
      overflow-wrap: anywhere;
      pointer-events: none;
    }
    .fs-hovercard[data-open] { display: block; }
    .fs-hc-title { font-weight: 600; color: var(--fs-tone-floating-dark-fg); margin-bottom: 6px; }
    .fs-hc-rows {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: 3px 14px;
      align-items: baseline;
    }
    .fs-hc-label { color: var(--fs-tone-floating-dark-muted); white-space: nowrap; }
    .fs-hc-value {
      min-width: 0;
      text-align: right;
      font-variant-numeric: tabular-nums;
      overflow-wrap: anywhere;
    }
    .fs-hc-note { margin-top: 7px; color: #ffca16; font-size: 12px; }
    .fs-hc-foot {
      margin-top: 8px;
      padding-top: 6px;
      border-top: 1px solid rgba(240, 240, 236, 0.12);
      color: var(--fs-tone-floating-dark-muted);
      font-size: 12px;
    }
    /* ---- 暗色模式补充（色板与 color-scheme） ---- */
    html[${THEME_ATTRIBUTE}='dark'] [${MARK_ATTRIBUTE}] {
      background-color: rgba(255, 197, 61, 0.12);
    }
    html[${THEME_ATTRIBUTE}='dark'] .fs-adv-dialog,
    html[${THEME_ATTRIBUTE}='dark'] .fs-block-dialog,
    html[${THEME_ATTRIBUTE}='dark'] .fs-note-popover,
    html[${THEME_ATTRIBUTE}='dark'] .fs-post-insight {
      color-scheme: dark;
    }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='slate'] { --fs-ch-accent: #adaba3; --fs-ch-tint: rgba(173, 171, 163, 0.16); --fs-ch-ring: rgba(173, 171, 163, 0.45); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='blue'] { --fs-ch-accent: #70b8ff; --fs-ch-tint: rgba(112, 184, 255, 0.16); --fs-ch-ring: rgba(112, 184, 255, 0.45); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='emerald'] { --fs-ch-accent: #1fd8a4; --fs-ch-tint: rgba(31, 216, 164, 0.16); --fs-ch-ring: rgba(31, 216, 164, 0.45); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='amber'] { --fs-ch-accent: #ffca16; --fs-ch-tint: rgba(255, 202, 22, 0.16); --fs-ch-ring: rgba(255, 202, 22, 0.45); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='rose'] { --fs-ch-accent: #ff9592; --fs-ch-tint: rgba(255, 149, 146, 0.16); --fs-ch-ring: rgba(255, 149, 146, 0.45); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='violet'] { --fs-ch-accent: #b1a9ff; --fs-ch-tint: rgba(177, 169, 255, 0.16); --fs-ch-ring: rgba(177, 169, 255, 0.45); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='cyan'] { --fs-ch-accent: #5eead4; --fs-ch-tint: rgba(94, 234, 212, 0.16); --fs-ch-ring: rgba(94, 234, 212, 0.45); }
    html[${THEME_ATTRIBUTE}='dark'] [data-fs-color='indigo'] { --fs-ch-accent: #9eb1ff; --fs-ch-tint: rgba(158, 177, 255, 0.16); --fs-ch-ring: rgba(158, 177, 255, 0.45); }

    /* 手动拉黑的居中确认弹窗：Tone 浮层毛玻璃弹窗 */
    .fs-block-backdrop {
      position: fixed;
      inset: 0;
      z-index: var(--fs-tone-z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      background: var(--fs-tone-backdrop);
      backdrop-filter: blur(6px);
      -webkit-backdrop-filter: blur(6px);
    }
    .fs-block-dialog {
      display: flex;
      flex-direction: column;
      width: min(420px, 100%);
      max-height: min(86vh, 620px);
      overflow: hidden;
      border: 1px solid var(--fs-tone-glass-border);
      border-radius: 18px;
      corner-shape: var(--fs-tone-corner);
      background: var(--fs-tone-glass-bg);
      backdrop-filter: blur(18px) saturate(165%);
      -webkit-backdrop-filter: blur(18px) saturate(165%);
      color: var(--fs-tone-ink);
      box-shadow: var(--fs-tone-glass-shadow);
      color-scheme: light;
      font: 14px/1.45 var(--fs-tone-sans);
      text-align: left;
    }
    .fs-block-dialog:focus-visible { outline: none; box-shadow: var(--fs-tone-focus), var(--fs-tone-glass-shadow); }
    .fs-block-head {
      display: flex;
      flex: none;
      align-items: center;
      gap: 8px;
      padding: 14px 16px 12px;
      border-bottom: 1px solid var(--fs-tone-border-subtle);
    }
    .fs-block-head h2 {
      flex: 1 1 auto;
      min-width: 0;
      margin: 0;
      overflow: hidden;
      font-size: 16px;
      font-weight: 600;
      letter-spacing: -0.012em;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fs-block-close {
      flex: none;
      width: 30px;
      height: 30px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: none;
      color: var(--fs-tone-ink-muted);
      font-size: 20px;
      line-height: 1;
      cursor: pointer;
    }
    .fs-block-close:hover { background: var(--fs-tone-hover); color: var(--fs-tone-ink); }
    .fs-block-close:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-block-body {
      overflow-y: auto;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .fs-block-target {
      padding: 10px 12px;
      border: 1px solid var(--fs-tone-border-subtle);
      border-radius: 12px;
      corner-shape: var(--fs-tone-corner);
      background: var(--fs-tone-recessed);
    }
    .fs-block-author {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 6px;
      min-width: 0;
    }
    .fs-block-name {
      font-weight: 600;
      color: var(--fs-tone-ink);
      word-break: break-word;
    }
    .fs-block-handle {
      color: var(--fs-tone-ink-muted);
      font-size: 13px;
    }
    .fs-block-snippet {
      margin: 6px 0 0;
      color: var(--fs-tone-ink-secondary);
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
      color: var(--fs-tone-ink-muted);
      font-size: 12px;
      font-weight: 600;
    }
    .fs-block-reason-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
    }
    .fs-reason-option {
      min-height: 36px;
      padding: 6px 12px;
      border: 1px solid var(--fs-tone-border);
      border-radius: 10px;
      corner-shape: var(--fs-tone-corner);
      background: var(--fs-tone-surface);
      color: var(--fs-tone-ink);
      font: inherit;
      font-size: 13px;
      text-align: left;
      cursor: pointer;
      transition: background-color 140ms var(--fs-tone-ease), border-color 140ms var(--fs-tone-ease), color 140ms var(--fs-tone-ease);
    }
    .fs-reason-option:hover {
      border-color: var(--fs-tone-warning-border);
      background: var(--fs-tone-warning-soft);
    }
    .fs-reason-option:focus-visible {
      outline: none;
      box-shadow: var(--fs-tone-focus);
    }
    .fs-reason-option[aria-checked='true'] {
      border-color: var(--fs-tone-warning-border);
      background: var(--fs-tone-warning-soft);
      color: var(--fs-tone-warning-ink);
      font-weight: 600;
    }
    .fs-block-divider {
      height: 1px;
      margin: 10px 0;
      background: var(--fs-tone-border-subtle);
    }
    .fs-reason-personal {
      width: 100%;
      color: var(--fs-tone-ink-secondary);
    }
    .fs-reason-personal[aria-checked='true'] {
      border-color: var(--fs-tone-border-strong);
      background: var(--fs-tone-hover);
      color: var(--fs-tone-ink);
    }
    .fs-block-foot {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      padding: 12px 16px;
      border-top: 1px solid var(--fs-tone-border-subtle);
    }
    .fs-block-cancel,
    .fs-block-confirm {
      height: 34px;
      padding: 0 16px;
      border-radius: 999px;
      font: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 140ms var(--fs-tone-ease), opacity 140ms var(--fs-tone-ease);
    }
    .fs-block-cancel:focus-visible,
    .fs-block-confirm:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-block-cancel {
      border: 1px solid var(--fs-tone-border);
      background: var(--fs-tone-surface);
      color: var(--fs-tone-ink);
    }
    .fs-block-cancel:hover { background: var(--fs-tone-hover); }
    .fs-block-confirm {
      border: 0;
      background: var(--fs-tone-danger);
      color: #ffffff;
    }
    .fs-block-confirm:hover:not(:disabled) { filter: brightness(0.94); }
    .fs-block-confirm:disabled {
      opacity: 0.42;
      cursor: not-allowed;
    }

    /* ---- 账号备注与历史对话（本地轻 CRM）：对齐 Tone UI 5 组语义色 + 暖灰 ---- */
    [data-fs-tag-color='slate'] { --fs-tag-dot: var(--fs-tone-ink-muted); --fs-tag-bg: var(--fs-tone-hover); --fs-tag-fg: var(--fs-tone-ink-secondary); --fs-tag-border: var(--fs-tone-border-strong); }
    [data-fs-tag-color='blue'] { --fs-tag-dot: var(--fs-tone-info); --fs-tag-bg: var(--fs-tone-info-soft); --fs-tag-fg: var(--fs-tone-info-ink); --fs-tag-border: var(--fs-tone-info-border); }
    [data-fs-tag-color='teal'] { --fs-tag-dot: var(--fs-tone-success); --fs-tag-bg: var(--fs-tone-success-soft); --fs-tag-fg: var(--fs-tone-success-ink); --fs-tag-border: color-mix(in srgb, var(--fs-tone-success) 34%, transparent); }
    [data-fs-tag-color='amber'] { --fs-tag-dot: var(--fs-tone-warning-ink); --fs-tag-bg: var(--fs-tone-warning-soft); --fs-tag-fg: var(--fs-tone-warning-ink); --fs-tag-border: var(--fs-tone-warning-border); }
    [data-fs-tag-color='plum'] { --fs-tag-dot: var(--fs-tone-ai); --fs-tag-bg: var(--fs-tone-ai-soft); --fs-tag-fg: var(--fs-tone-ai-ink); --fs-tag-border: color-mix(in srgb, var(--fs-tone-ai) 34%, transparent); }
    [data-fs-tag-color='rose'] { --fs-tag-dot: var(--fs-tone-danger); --fs-tag-bg: var(--fs-tone-danger-soft); --fs-tag-fg: var(--fs-tone-danger-ink); --fs-tag-border: var(--fs-tone-danger-border); }

    .fs-note-dot {
      flex: none;
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--fs-tag-dot, var(--fs-tone-ink-muted));
    }
    .fs-note-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 22px;
      max-width: 120px;
      padding: 0 8px 0 6px;
      border: 1px solid var(--fs-tag-border, var(--fs-tone-border-strong));
      border-radius: 999px;
      background: var(--fs-tag-bg, var(--fs-tone-hover));
      color: var(--fs-tag-fg, var(--fs-tone-ink-secondary));
      font-size: 12px;
      font-weight: 500;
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
      font: 13px/1.35 var(--fs-tone-sans);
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
      border: 1px solid var(--fs-tone-border);
      border-radius: 999px;
      background: transparent;
      color: var(--fs-tone-ink-secondary);
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      text-decoration: none;
      cursor: pointer;
      transition: background-color 140ms var(--fs-tone-ease), border-color 140ms var(--fs-tone-ease), color 140ms var(--fs-tone-ease);
    }
    .fs-crm-note-btn:hover,
    .fs-crm-conv-link:hover {
      background: var(--fs-tone-hover);
      color: var(--fs-tone-ink);
    }
    .fs-crm-note-btn:focus-visible,
    .fs-crm-conv-link:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-crm-note-btn.has-note {
      padding-left: 6px;
      border-color: var(--fs-tone-border-strong);
      background: var(--fs-tone-recessed);
      color: var(--fs-tone-ink);
    }
    .fs-crm-alias {
      font-weight: 600;
      max-width: 180px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fs-crm-snippet {
      color: var(--fs-tone-ink-muted);
      font-weight: 400;
      max-width: 180px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fs-crm-conv-link.has-history {
      border-color: var(--fs-tone-accent-border);
      background: var(--fs-tone-accent-soft);
      color: var(--fs-tone-accent-ink);
      font-weight: 600;
    }
    .fs-crm-conv-link.has-history:hover {
      filter: brightness(0.96);
    }
    .fs-crm-prev {
      color: var(--fs-tone-ink-muted);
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
      height: 20px;
      max-width: 136px;
      margin-left: 6px;
      padding: 0 8px 0 6px;
      border: 1px solid var(--fs-tag-border, var(--fs-tone-border-strong));
      border-radius: 999px;
      background: var(--fs-tag-bg, var(--fs-tone-hover));
      color: var(--fs-tag-fg, var(--fs-tone-ink-secondary));
      font: 500 12px/1 var(--fs-tone-sans);
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      transition: filter 120ms var(--fs-tone-ease);
    }
    .fs-note-chip:hover { filter: brightness(0.95); }
    .fs-note-chip:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-note-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    /* 窄推文：隐藏文字只留 6px 色点，悬停卡片查看全文 */
    article[data-fs-size='narrow'] .fs-note-chip { padding: 0 5px; gap: 0; }
    article[data-fs-size='narrow'] .fs-note-chip .fs-note-text { display: none; }

    /* 备注轻编辑浮层（Tone 浮层毛玻璃） */
    .fs-note-popover {
      position: fixed;
      z-index: var(--fs-tone-z-popover);
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      max-height: min(84vh, 520px);
      overflow: hidden;
      border: 1px solid var(--fs-tone-glass-border);
      border-radius: 16px;
      corner-shape: var(--fs-tone-corner);
      background: var(--fs-tone-glass-bg);
      backdrop-filter: blur(18px) saturate(165%);
      -webkit-backdrop-filter: blur(18px) saturate(165%);
      color: var(--fs-tone-ink);
      box-shadow: var(--fs-tone-glass-shadow);
      color-scheme: light;
      font: 13px/1.45 var(--fs-tone-sans);
      text-align: left;
    }
    .fs-np-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
      padding: 12px 14px 10px;
      border-bottom: 1px solid var(--fs-tone-border-subtle);
    }
    .fs-np-title-wrap { min-width: 0; flex: 1 1 auto; }
    .fs-np-title {
      font-size: 14px;
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fs-np-prev {
      margin-top: 2px;
      color: var(--fs-tone-ink-muted);
      font-size: 12px;
    }
    .fs-np-close {
      flex: none;
      width: 26px;
      height: 26px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: var(--fs-tone-ink-muted);
      font-size: 19px;
      line-height: 1;
      cursor: pointer;
    }
    .fs-np-close:hover { background: var(--fs-tone-hover); color: var(--fs-tone-ink); }
    .fs-np-close:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-np-body {
      overflow-y: auto;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      scrollbar-width: thin;
      scrollbar-color: var(--fs-tone-border-strong) transparent;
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
      color: var(--fs-tone-ink-muted);
      font-size: 12px;
      font-weight: 600;
    }
    .fs-np-field input,
    .fs-np-field textarea {
      box-sizing: border-box;
      width: 100%;
      padding: 6px 9px;
      border: 1px solid var(--fs-tone-border-control-soft);
      border-radius: 8px;
      corner-shape: var(--fs-tone-corner);
      background: var(--fs-tone-surface);
      box-shadow: var(--fs-tone-input-trough);
      color: var(--fs-tone-ink);
      font: inherit;
      font-size: 13px;
      resize: vertical;
    }
    .fs-np-field input:hover,
    .fs-np-field textarea:hover {
      border-color: var(--fs-tone-border-control);
    }
    .fs-np-field input:focus-visible,
    .fs-np-field textarea:focus-visible {
      border-color: var(--fs-tone-accent);
      outline: none;
      box-shadow: var(--fs-tone-input-focus);
    }
    .fs-np-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .fs-np-tag-btn {
      cursor: pointer;
      opacity: 0.65;
      transition: opacity 140ms var(--fs-tone-ease), box-shadow 140ms var(--fs-tone-ease);
    }
    .fs-np-tag-btn:hover { opacity: 0.92; }
    .fs-np-tag-btn.is-selected {
      opacity: 1;
      box-shadow: inset 0 0 0 1px var(--fs-tag-dot, var(--fs-tone-ink-muted));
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
      background: var(--fs-tag-dot, var(--fs-tone-ink-muted));
    }
    .fs-np-color.is-selected { border-color: var(--fs-tag-dot, var(--fs-tone-ink-muted)); }
    .fs-np-mini-btn {
      flex: none;
      height: 28px;
      padding: 0 9px;
      border: 1px solid var(--fs-tone-border);
      border-radius: 8px;
      corner-shape: var(--fs-tone-corner);
      background: var(--fs-tone-surface);
      color: var(--fs-tone-ink);
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .fs-np-mini-btn:hover { background: var(--fs-tone-hover); }
    .fs-np-url-row {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .fs-np-url-tag {
      color: var(--fs-tone-success-ink);
      font-size: 12px;
      font-weight: 600;
    }
    .fs-np-link-btn {
      padding: 0;
      border: 0;
      background: none;
      color: var(--fs-tone-accent-ink);
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .fs-np-link-btn:hover { text-decoration: underline; }
    .fs-np-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 14px;
      border-top: 1px solid var(--fs-tone-border-subtle);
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
      font-weight: 600;
      cursor: pointer;
      transition: background-color 140ms var(--fs-tone-ease), border-color 140ms var(--fs-tone-ease), color 140ms var(--fs-tone-ease);
    }
    .fs-np-primary-btn:focus-visible,
    .fs-np-ghost-btn:focus-visible,
    .fs-np-danger-btn:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-np-primary-btn {
      border: 0;
      background: var(--fs-tone-primary);
      color: var(--fs-tone-on-primary);
    }
    .fs-np-primary-btn:hover:not(:disabled) { background: var(--fs-tone-primary-hover); }
    .fs-np-primary-btn:disabled { opacity: 0.5; cursor: default; }
    .fs-np-ghost-btn {
      border: 1px solid var(--fs-tone-border);
      background: var(--fs-tone-surface);
      color: var(--fs-tone-ink-secondary);
    }
    .fs-np-ghost-btn:hover { background: var(--fs-tone-hover); color: var(--fs-tone-ink); }
    .fs-np-danger-btn {
      border: 1px solid var(--fs-tone-danger-border);
      background: transparent;
      color: var(--fs-tone-danger-ink);
    }
    .fs-np-danger-btn.is-armed {
      border-color: var(--fs-tone-danger);
      background: var(--fs-tone-danger);
      color: #ffffff;
    }

    /* 物理降级与减弱动态守卫 */
    @media (prefers-reduced-transparency: reduce) {
      .fs-note-popover,
      .fs-adv-dialog,
      .fs-block-dialog {
        background: var(--fs-tone-surface);
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
      }
      .fs-hovercard,
      .fs-toast,
      .fs-fill-stop {
        background: #191918;
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
      }
      .fs-adv-backdrop,
      .fs-block-backdrop {
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .fs-velocity[data-fs-level='rocket'] svg,
      .fs-views-count.fs-views-bump,
      [data-fs-flash] {
        animation: none;
      }
      .fs-velocity:active,
      .fs-views-btn:active {
        transform: none;
      }
    }
  `;
  const existing = document.getElementById(STYLE_ELEMENT_ID);
  if (existing) {
    if (existing.textContent !== css) existing.textContent = css;
  } else {
    const style = document.createElement('style');
    style.id = STYLE_ELEMENT_ID;
    style.textContent = css;
    document.documentElement.appendChild(style);
  }
  syncPageTheme();
  watchPageTheme();
}
