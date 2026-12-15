/**
 * 单帖实时数据洞察浮层（按需懒加载模块：chunks/lazy-post-insight.js）。
 *
 * 采用纯白 Tone 风格分段 Tab + 纯 SVG 动效图表，通俗直白、一屏零滚动：
 * - 概览：6 项图标计数横条 + 热度分 SVG 环形仪表盘 + X 推流分迷你条 + 当前涨势/比平时标尺/推荐期进度条；
 * - 算分：X 推流分 SVG 环形占比图（切片与右侧明细双向联动高亮）+ 热度分三段容量图；
 * - 互动：互动率/互动含金量 + 收藏/转发/回复/引用 2×2 基准刻度尺 + 互动分布条；
 * - 评论（详情页动态出现）：评论区健康度堆叠图（正常/水军/AI）+ 高粉回复点击直达；
 * - 持久顶栏/Tab 滑块/底栏 + 方向滑入与 SVG 绘制动效，实时刷新原地更新不闪屏，零额外 X 请求。
 */
import {
  accountTier,
  engagementDiagnosis,
  engagementWeightBreakdown,
  postRatios,
  resolveConfig,
  shouldShowVelocity,
  velocityDisplayLevel,
  viralScoreDetail,
  type AccountTier,
  type VelocityLevel,
  type ViralScoreBreakdown,
  type WeightBreakdown,
  type WeightBreakdownKind,
} from '@feedsieve/metrics';
import { extractTweetIdentity, tweetSelectors } from '@feedsieve/x-adapter';
import { MARK_ATTRIBUTE } from '../content/page-state';
import type { UiLanguage } from '../platform/i18n';
import { compact, formatCount, formatMultipleText, formatReach, formatVelocity } from './format';
import { scrollToPost } from './locate';
import type {
  PostInsightController,
  PostInsightDeps,
  PostInsightOpenRequest,
  PostInsightSnapshot,
} from './post-insight-loader';
import type { AuthorEntry } from './tweet-stats';

export const POST_INSIGHT_POPOVER_CLASS = 'fs-post-insight';
const POST_INSIGHT_EXIT_CLASS = 'fs-pi-exiting';
const POST_INSIGHT_STYLE_ID = 'feedsieve-post-insight-styles';
const SVG_NS = 'http://www.w3.org/2000/svg';

type PostInsightTab = 'overview' | 'algorithm' | 'engagement' | 'replies';

const TAB_ORDER: readonly PostInsightTab[] = ['overview', 'algorithm', 'engagement', 'replies'];

const POST_INSIGHT_CSS = `
  .${POST_INSIGHT_POPOVER_CLASS},
  .${POST_INSIGHT_EXIT_CLASS} {
    --fs-pi-bg: rgba(255, 255, 255, 0.9);
    --fs-pi-glass-fill: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.44) 0%,
      rgba(255, 255, 255, 0.08) 44%,
      rgba(255, 255, 255, 0) 76%,
      rgba(255, 255, 255, 0.18) 100%
    );
    --fs-pi-surface: #ffffff;
    --fs-pi-subtle: rgba(26, 26, 23, 0.024);
    --fs-pi-recessed: rgba(26, 26, 23, 0.032);
    --fs-pi-hover: rgba(26, 26, 23, 0.05);
    --fs-pi-ink: #1a1a17;
    --fs-pi-ink-secondary: #383733;
    --fs-pi-ink-muted: #504f4a;
    --fs-pi-ink-faint: #63625d;
    --fs-pi-border: rgba(26, 26, 23, 0.085);
    --fs-pi-border-subtle: rgba(26, 26, 23, 0.06);
    --fs-pi-border-strong: rgba(26, 26, 23, 0.16);
    --fs-pi-primary: #1a1a17;
    --fs-pi-primary-hover: #2e2e2a;
    --fs-pi-on-primary: #fdfdfc;
    --fs-pi-accent: #1a1a17;
    --fs-pi-accent-ink: #1a1a17;
    --fs-pi-accent-soft: rgba(26, 26, 23, 0.055);
    --fs-pi-accent-border: rgba(26, 26, 23, 0.16);
    --fs-pi-chart-warm: #e54d2e;
    --fs-pi-chart-sky: #0090ff;
    --fs-pi-chart-slate: #65645f;
    --fs-pi-danger: #ce2d32;
    --fs-pi-danger-ink: #bf2328;
    --fs-pi-danger-soft: #fdf1f2;
    --fs-pi-on-danger: #ffffff;
    --fs-pi-ring-hot: #e54d2e;
    --fs-pi-ring-rocket: #ce2d32;
    --fs-pi-meter-hot: linear-gradient(90deg, #e54d2e, #ce2d32);
    --fs-pi-success: #29a383;
    --fs-pi-success-ink: #156f57;
    --fs-pi-warning: #e54d2e;
    --fs-pi-warning-ink: #b92c11;
    --fs-pi-info: #2563a8;
    --fs-pi-ai: #5b5bd6;
    --fs-pi-track: rgba(26, 26, 23, 0.075);
    --fs-pi-tick: rgba(26, 26, 23, 0.28);
    --fs-pi-pill-bg: rgba(255, 255, 255, 0.78);
    --fs-pi-pill-fill: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.94) 0%,
      rgba(255, 255, 255, 0.22) 46%,
      rgba(255, 255, 255, 0.04) 74%,
      rgba(26, 26, 23, 0.032) 100%
    );
    --fs-pi-pill-border: rgba(26, 26, 23, 0.088);
    --fs-pi-pill-shadow:
      0 5px 16px -4px rgba(26, 26, 23, 0.11),
      0 1px 2.5px rgba(26, 26, 23, 0.06),
      inset 0 1.5px 2px rgba(255, 255, 255, 0.96),
      inset 0 -1.5px 2px rgba(26, 26, 23, 0.05);
    --fs-pi-glass-specular: rgba(255, 255, 255, 0.94);
    --fs-pi-glass-specular-mid: rgba(255, 255, 255, 0.24);
    --fs-pi-glass-specular-bottom: rgba(255, 255, 255, 0.64);
    --fs-pi-glass-glint: rgba(255, 255, 255, 0.56);
    --fs-pi-shadow-xs: 0 0 0 1px rgba(26, 26, 23, 0.06), 0 1px 2px rgba(26, 26, 23, 0.032);
    --fs-pi-shadow-shell:
      inset 0 1px 0 0 rgba(255, 255, 255, 0.76),
      inset 0 0 0 1px rgba(255, 255, 255, 0.28),
      0 20px 48px rgba(26, 26, 23, 0.11),
      0 3px 10px rgba(26, 26, 23, 0.045);
    --fs-pi-bevel-primary: 0 1px 2px rgba(26, 26, 23, 0.08);
    --fs-pi-focus: 0 0 0 2px #f7f7f5, 0 0 0 4px #1a1a17, 0 0 0 6px rgba(26, 26, 23, 0.18);
    --fs-pi-z-popover: var(--fs-tone-z-popover, 2147483060);
    --fs-pi-ease: cubic-bezier(0.23, 1, 0.32, 1);
    --fs-pi-ease-out: cubic-bezier(0.16, 1, 0.3, 1);
    --fs-pi-ease-spring: cubic-bezier(0.22, 1.03, 0.36, 1);
    --fs-pi-sans:
      "InterVariable", "Inter Variable", "Inter", "MiSans VF", "MiSans", "HarmonyOS Sans",
      "HarmonyOS Sans SC", "OPPO Sans 4.0", -apple-system, BlinkMacSystemFont, "PingFang SC",
      "Hiragino Sans GB", "Microsoft YaHei UI", sans-serif;

    position: fixed;
    z-index: var(--fs-pi-z-popover);
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    max-height: min(92vh, 640px);
    overflow: hidden;
    border: 1px solid var(--fs-pi-border);
    border-radius: 18px;
    corner-shape: superellipse(1.75);
    background-color: var(--fs-pi-bg);
    background-image: var(--fs-pi-glass-fill);
    -webkit-backdrop-filter: blur(18px) saturate(170%);
    backdrop-filter: blur(18px) saturate(170%);
    color: var(--fs-pi-ink);
    box-shadow: var(--fs-pi-shadow-shell);
    color-scheme: light;
    font: 13px/1.4 var(--fs-pi-sans);
    font-feature-settings: "cv02" 1, "cv03" 1, "cv04" 1;
    text-align: left;
    -webkit-font-smoothing: antialiased;
    transform-origin: top right;
  }
  .${POST_INSIGHT_POPOVER_CLASS} {
    animation: fs-pi-enter 240ms var(--fs-pi-ease-out) both;
  }
  .${POST_INSIGHT_EXIT_CLASS} {
    pointer-events: none;
    animation: fs-pi-exit 140ms ease-in forwards;
  }
  .${POST_INSIGHT_POPOVER_CLASS} *,
  .${POST_INSIGHT_EXIT_CLASS} * { box-sizing: border-box; }

  @keyframes fs-pi-enter {
    from { opacity: 0; transform: translateY(-6px) scale(0.965); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes fs-pi-exit {
    from { opacity: 1; transform: translateY(0) scale(1); }
    to { opacity: 0; transform: translateY(-4px) scale(0.975); }
  }
  @keyframes fs-pi-slide-right {
    from { opacity: 0; transform: translateX(14px); }
    to { opacity: 1; transform: translateX(0); }
  }
  @keyframes fs-pi-slide-left {
    from { opacity: 0; transform: translateX(-14px); }
    to { opacity: 1; transform: translateX(0); }
  }
  @keyframes fs-pi-fade-up {
    from { opacity: 0; transform: translateY(5px); }
    to { opacity: 1; transform: translateY(0); }
  }
  @keyframes fs-pi-ring-draw {
    from { stroke-dashoffset: var(--fs-pi-circ); }
    to { stroke-dashoffset: var(--fs-pi-offset); }
  }
  @keyframes fs-pi-donut-in {
    from { opacity: 0; transform: rotate(-22deg) scale(0.92); }
    to { opacity: 1; transform: rotate(0deg) scale(1); }
  }
  @keyframes fs-pi-pop-num {
    from { opacity: 0; transform: scale(0.88); }
    to { opacity: 1; transform: scale(1); }
  }
  @keyframes fs-pi-bar-grow {
    from { transform: scaleX(0); }
    to { transform: scaleX(1); }
  }
  @keyframes fs-pi-tip-in {
    from { opacity: 0; transform: translateY(4px) scale(0.97); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }

  html[data-feedsieve-theme='dark'] .${POST_INSIGHT_POPOVER_CLASS},
  html[data-feedsieve-theme='dark'] .${POST_INSIGHT_EXIT_CLASS} {
    --fs-pi-bg: rgba(21, 21, 20, 0.88);
    --fs-pi-glass-fill: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.035) 0%,
      rgba(255, 255, 255, 0.008) 38%,
      rgba(255, 255, 255, 0) 100%
    );
    --fs-pi-surface: rgba(255, 255, 255, 0.06);
    --fs-pi-subtle: rgba(255, 255, 255, 0.028);
    --fs-pi-recessed: rgba(255, 255, 255, 0.045);
    --fs-pi-hover: rgba(240, 240, 236, 0.075);
    --fs-pi-ink: #f0f0ec;
    --fs-pi-ink-secondary: #d2d0c9;
    --fs-pi-ink-muted: #b3b1a9;
    --fs-pi-ink-faint: #929088;
    --fs-pi-border: rgba(240, 240, 236, 0.14);
    --fs-pi-border-subtle: rgba(240, 240, 236, 0.08);
    --fs-pi-border-strong: rgba(240, 240, 236, 0.22);
    --fs-pi-primary: #f0f0ec;
    --fs-pi-primary-hover: #deded8;
    --fs-pi-on-primary: #111110;
    --fs-pi-accent: #eeeeec;
    --fs-pi-accent-ink: #eeeeec;
    --fs-pi-accent-soft: rgba(238, 238, 236, 0.1);
    --fs-pi-accent-border: rgba(238, 238, 236, 0.22);
    --fs-pi-chart-warm: #e54d2e;
    --fs-pi-chart-sky: #0090ff;
    --fs-pi-chart-slate: #a8a69e;
    --fs-pi-danger: #c6292e;
    --fs-pi-danger-ink: #ff9592;
    --fs-pi-danger-soft: rgba(207, 46, 51, 0.16);
    --fs-pi-on-danger: #ffffff;
    --fs-pi-ring-hot: #f26042;
    --fs-pi-ring-rocket: #ff6369;
    --fs-pi-meter-hot: linear-gradient(90deg, #f26042, #ff6369);
    --fs-pi-success: #29a383;
    --fs-pi-success-ink: #1fd8a4;
    --fs-pi-warning: #e54d2e;
    --fs-pi-warning-ink: #ff977d;
    --fs-pi-info: #70b8ff;
    --fs-pi-ai: #b1a9ff;
    --fs-pi-track: rgba(240, 240, 236, 0.1);
    --fs-pi-tick: rgba(240, 240, 236, 0.34);
    --fs-pi-pill-bg: rgba(44, 44, 41, 0.72);
    --fs-pi-pill-fill: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.09) 0%,
      rgba(255, 255, 255, 0.018) 46%,
      rgba(0, 0, 0, 0.14) 100%
    );
    --fs-pi-pill-border: rgba(240, 240, 236, 0.15);
    --fs-pi-pill-shadow:
      0 8px 20px -6px rgba(0, 0, 0, 0.56),
      0 2px 4px rgba(0, 0, 0, 0.34),
      inset 0 1px 0 rgba(255, 255, 255, 0.22);
    --fs-pi-glass-specular: rgba(255, 255, 255, 0.24);
    --fs-pi-glass-specular-mid: rgba(255, 255, 255, 0.06);
    --fs-pi-glass-specular-bottom: rgba(255, 255, 255, 0.1);
    --fs-pi-glass-glint: rgba(255, 255, 255, 0.12);
    --fs-pi-shadow-xs:
      inset 0 1px 0 0 rgba(255, 255, 255, 0.055),
      0 1px 3px rgba(0, 0, 0, 0.4),
      0 0 0 1px rgba(240, 240, 236, 0.07);
    --fs-pi-shadow-shell:
      inset 0 1px 0 0 rgba(255, 255, 255, 0.1),
      inset 0 0 0 1px rgba(255, 255, 255, 0.05),
      0 20px 48px rgba(0, 0, 0, 0.46),
      0 4px 12px rgba(0, 0, 0, 0.24);
    --fs-pi-bevel-primary: 0 1px 2px rgba(0, 0, 0, 0.34);
    --fs-pi-focus: 0 0 0 2px #111110, 0 0 0 4px #eeeeec, 0 0 0 6px rgba(238, 238, 236, 0.22);
    -webkit-backdrop-filter: blur(18px) saturate(145%);
    backdrop-filter: blur(18px) saturate(145%);
    color-scheme: dark;
  }

  /* 顶栏：单行紧凑（标题 + 身份 | 状态短签 + 关闭） */
  .fs-pi-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 11px 14px 8px;
  }
  .fs-pi-title-wrap {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
    flex: 1 1 auto;
  }
  .fs-pi-title-row {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex: none;
  }
  .fs-pi-title {
    font-size: 14px;
    font-weight: 600;
    letter-spacing: -0.015em;
    color: var(--fs-pi-ink);
    white-space: nowrap;
  }
  .fs-pi-meta {
    min-width: 0;
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .fs-pi-head-right {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex: none;
  }
  .fs-pi-close {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: 8px;
    corner-shape: superellipse(1.75);
    background: transparent;
    color: var(--fs-pi-ink-muted);
    cursor: pointer;
    transition: background-color 150ms var(--fs-pi-ease), color 150ms var(--fs-pi-ease), transform 120ms var(--fs-pi-ease);
  }
  .fs-pi-close:hover { background: var(--fs-pi-hover); color: var(--fs-pi-ink); }
  .fs-pi-close:active { transform: scale(0.92); }
  .fs-pi-close:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }

  /* 诊断状态短签 */
  .fs-pi-notes {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .fs-pi-note {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 9px;
    border: 1px solid var(--fs-pi-border);
    border-radius: 9999px;
    background: var(--fs-pi-surface);
    color: var(--fs-pi-ink-secondary);
    font-size: 12px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    cursor: help;
    transition:
      background-color 150ms var(--fs-pi-ease),
      border-color 150ms var(--fs-pi-ease),
      color 150ms var(--fs-pi-ease),
      transform 150ms var(--fs-pi-ease);
  }
  .fs-pi-note svg { flex: none; color: var(--fs-pi-ink-muted); }
  .fs-pi-note:hover {
    border-color: var(--fs-pi-border-strong);
    background: var(--fs-pi-surface);
    color: var(--fs-pi-ink);
    transform: translateY(-0.5px);
  }
  .fs-pi-note.is-good svg { color: var(--fs-pi-success-ink); }
  .fs-pi-note.is-warn svg { color: var(--fs-pi-warning-ink); }
  .fs-pi-note.is-accent svg { color: var(--fs-pi-danger-ink); }

  /* Tone UI v12 官方签名零轨道液滴玻璃 Tabs（对标 ToneTabs + .tone-glass-pill-active） */
  .fs-pi-tabs-wrap {
    padding: 2px 14px 10px;
    border-bottom: 1px solid var(--fs-pi-border-subtle);
  }
  .fs-pi-tabs {
    position: relative;
    isolation: isolate;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 100%;
    padding: 2px 0;
    border-radius: 9999px;
    background: transparent;
    user-select: none;
  }
  .fs-pi-tab-indicator {
    position: absolute;
    top: 2px;
    bottom: 2px;
    left: 0;
    border-radius: 9999px;
    background-color: var(--fs-pi-pill-bg);
    background-image: var(--fs-pi-pill-fill);
    border: 1px solid var(--fs-pi-pill-border);
    box-shadow: var(--fs-pi-pill-shadow);
    pointer-events: none;
    z-index: 0;
    will-change: transform, width;
    transition:
      transform 320ms var(--fs-pi-ease-spring),
      width 320ms var(--fs-pi-ease-spring);
  }
  /* 135° 纯无色菲涅耳高光边（复刻 .tone-glass-pill-active::before） */
  .fs-pi-tab-indicator::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    padding: 1px;
    pointer-events: none;
    background: linear-gradient(
      135deg,
      var(--fs-pi-glass-specular) 0%,
      var(--fs-pi-glass-specular-mid) 34%,
      transparent 54%,
      var(--fs-pi-glass-specular-bottom) 100%
    );
    -webkit-mask:
      linear-gradient(#000 0 0) content-box,
      linear-gradient(#000 0 0);
    -webkit-mask-composite: xor;
    mask:
      linear-gradient(#000 0 0) content-box,
      linear-gradient(#000 0 0);
    mask-composite: exclude;
  }
  .fs-pi-tab {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 30px;
    padding: 0 13px;
    border: 0;
    border-radius: 9999px;
    background: transparent;
    color: var(--fs-pi-ink-secondary);
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition: color 160ms var(--fs-pi-ease), transform 200ms var(--fs-pi-ease-spring);
  }
  .fs-pi-tab svg {
    flex: none;
    color: var(--fs-pi-ink-faint);
    transition: color 160ms var(--fs-pi-ease), transform 180ms var(--fs-pi-ease);
  }
  .fs-pi-tab:hover { color: var(--fs-pi-ink); }
  .fs-pi-tab:hover svg { color: var(--fs-pi-ink-secondary); }
  .fs-pi-tab:active { transform: scale(0.98); transition-duration: 90ms; }
  .fs-pi-tab[aria-selected='true'] {
    color: var(--fs-pi-ink);
    font-weight: 600;
  }
  .fs-pi-tab[aria-selected='true'] svg {
    color: var(--fs-pi-ink);
  }
  .fs-pi-tab:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }
  .fs-pi-tab-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 18px;
    height: 18px;
    padding: 0 5px;
    border-radius: 999px;
    background: var(--fs-pi-track);
    color: var(--fs-pi-ink-secondary);
    font-size: 12px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .fs-pi-tab-badge.is-warn {
    background: var(--fs-pi-danger-soft);
    color: var(--fs-pi-danger-ink);
  }

  /* 内容舞台：平滑过渡高度 + 方向滑入 */
  .fs-pi-stage {
    overflow: hidden;
    transition: height 260ms var(--fs-pi-ease);
  }
  .fs-pi-body {
    overflow-y: auto;
    padding: 14px 16px;
    min-height: 236px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    scrollbar-width: thin;
    scrollbar-color: transparent transparent;
  }
  .fs-pi-body.is-enter-fade { animation: fs-pi-fade-up 240ms var(--fs-pi-ease-out) both; }
  .fs-pi-body.is-enter-right { animation: fs-pi-slide-right 250ms var(--fs-pi-ease-out) both; }
  .fs-pi-body.is-enter-left { animation: fs-pi-slide-left 250ms var(--fs-pi-ease-out) both; }
  .fs-pi-body:hover,
  .fs-pi-body:focus-within { scrollbar-color: var(--fs-pi-border-strong) transparent; }
  .fs-pi-body::-webkit-scrollbar { width: 4px; height: 0; }
  .fs-pi-body::-webkit-scrollbar-track { background: transparent; }
  .fs-pi-body::-webkit-scrollbar-thumb { border-radius: 999px; background: transparent; }
  .fs-pi-body:hover::-webkit-scrollbar-thumb { background: var(--fs-pi-border-strong); }

  /* 图表条形统一 GPU scaleX 生长动画（仅入场/切 Tab 触发，静默刷新不重播） */
  .fs-pi-body.is-anim .fs-pi-meter-fill,
  .fs-pi-body.is-anim .fs-pi-cap-fill,
  .fs-pi-body.is-anim .fs-pi-bar-seg {
    transform-origin: left center;
    animation: fs-pi-bar-grow 540ms var(--fs-pi-ease-out) var(--fs-pi-delay, 70ms) backwards;
  }
  .fs-pi-body.is-anim .fs-pi-cell {
    animation: fs-pi-fade-up 260ms var(--fs-pi-ease-out) var(--fs-pi-delay, 0ms) backwards;
  }

  /* 概览 6 项图标主导数字条 */
  .fs-pi-grid {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 2px;
    padding: 6px 4px;
    border-radius: 14px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-recessed);
  }
  .fs-pi-cell {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 7px 4px 6px;
    border: 0;
    border-radius: 10px;
    corner-shape: superellipse(1.75);
    background: transparent;
    color: inherit;
    text-decoration: none;
    min-width: 0;
    text-align: center;
  }
  .fs-pi-cell-link {
    cursor: pointer;
    transition:
      background-color 160ms var(--fs-pi-ease),
      box-shadow 160ms var(--fs-pi-ease),
      transform 160ms var(--fs-pi-ease);
  }
  .fs-pi-cell-link:hover {
    background: var(--fs-pi-surface);
    box-shadow: var(--fs-pi-shadow-xs);
    transform: translateY(-1px);
  }
  .fs-pi-cell-link:active { transform: translateY(0) scale(0.97); }
  .fs-pi-cell-link:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }
  .fs-pi-cell-top {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    color: var(--fs-pi-ink-muted);
    transition: color 150ms var(--fs-pi-ease);
  }
  .fs-pi-cell-link:hover .fs-pi-cell-top { color: var(--fs-pi-ink); }
  .fs-pi-arrow {
    display: inline-flex;
    align-items: center;
    color: var(--fs-pi-ink-muted);
    opacity: 0.65;
    transition: color 150ms var(--fs-pi-ease), opacity 150ms var(--fs-pi-ease), transform 180ms var(--fs-pi-ease);
  }
  .fs-pi-cell-link:hover .fs-pi-arrow {
    color: var(--fs-pi-accent-ink);
    opacity: 1;
    transform: translate(1.5px, -1.5px);
  }
  .fs-pi-cell-val {
    font-size: 16px;
    font-weight: 600;
    line-height: 1.2;
    letter-spacing: -0.025em;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-ink);
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .fs-pi-cell-cap {
    font-size: 12px;
    font-weight: 400;
    line-height: 1.2;
    color: var(--fs-pi-ink-muted);
    white-space: nowrap;
  }

  /* 通用内凹卡片（算分 / 互动 / 评论页） */
  .fs-pi-section {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px;
    border-radius: 14px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-recessed);
    min-width: 0;
  }
  .fs-pi-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    color: var(--fs-pi-ink-secondary);
    font-size: 12px;
    font-weight: 600;
  }
  .fs-pi-section-title {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }
  .fs-pi-section-title svg { flex: none; color: var(--fs-pi-ink-muted); }
  .fs-pi-section-link {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 24px;
    padding: 0 8px;
    border: 0;
    border-radius: 7px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-surface);
    color: var(--fs-pi-accent-ink);
    box-shadow: var(--fs-pi-shadow-xs);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 150ms var(--fs-pi-ease), color 150ms var(--fs-pi-ease), transform 150ms var(--fs-pi-ease);
  }
  .fs-pi-section-link svg { transition: transform 180ms var(--fs-pi-ease); }
  .fs-pi-section-link:hover { background: var(--fs-pi-accent-soft); transform: translateY(-0.5px); }
  .fs-pi-section-link:hover svg { transform: translateX(2px); }
  .fs-pi-section-link:active { transform: scale(0.96); }
  .fs-pi-section-link:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }

  .fs-pi-help {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    color: var(--fs-pi-ink-muted);
    opacity: 0.5;
    cursor: help;
    user-select: none;
    transition: opacity 140ms var(--fs-pi-ease), color 140ms var(--fs-pi-ease);
  }
  .fs-pi-help:hover,
  [data-fs-tip]:hover > .fs-pi-help { opacity: 1; color: var(--fs-pi-ink); }
  [data-fs-tip] { cursor: help; }
  a[data-fs-tip],
  button[data-fs-tip] { cursor: pointer; }

  /* 概览首屏唯一主舞台：大环形仪表盘 + 一句话结论 + 3 个行内核心数 + 1 条标尺 */
  .fs-pi-hero {
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 15px 16px;
    border-radius: 14px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-recessed);
  }
  .fs-pi-ring-btn {
    position: relative;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
    border-radius: 50%;
    flex: none;
    transition: transform 180ms var(--fs-pi-ease);
  }
  .fs-pi-ring-btn:hover { transform: scale(1.035); }
  .fs-pi-ring-btn:active { transform: scale(0.97); }
  .fs-pi-ring-btn:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }
  .fs-pi-ring-wrap {
    position: relative;
    width: 98px;
    height: 98px;
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .fs-pi-ring-svg { display: block; width: 98px; height: 98px; }
  .fs-pi-ring-fg {
    transition: stroke-dashoffset 480ms var(--fs-pi-ease-out), stroke 260ms var(--fs-pi-ease);
  }
  .fs-pi-body.is-anim .fs-pi-ring-fg {
    animation: fs-pi-ring-draw 680ms var(--fs-pi-ease-out) 60ms backwards;
  }
  .fs-pi-ring-center {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    line-height: 1.05;
  }
  .fs-pi-body.is-anim .fs-pi-ring-center {
    animation: fs-pi-pop-num 420ms var(--fs-pi-ease-out) 80ms backwards;
  }
  .fs-pi-ring-val {
    font-size: 25px;
    font-weight: 600;
    letter-spacing: -0.03em;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-ink);
  }
  .fs-pi-ring-denom {
    font-size: 12px;
    font-weight: 400;
    color: var(--fs-pi-ink-muted);
    font-variant-numeric: tabular-nums;
  }
  .fs-pi-hero-main {
    display: flex;
    flex-direction: column;
    gap: 10px;
    flex: 1 1 auto;
    min-width: 0;
  }
  .fs-pi-hero-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .fs-pi-hero-verdict {
    font-size: 15px;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--fs-pi-ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .fs-pi-hero-verdict.is-good { color: var(--fs-pi-success-ink); }
  .fs-pi-hero-verdict.is-accent { color: var(--fs-pi-danger-ink); }
  .fs-pi-hero-facts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 14px;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-ink-secondary);
  }
  .fs-pi-fact {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
  }
  .fs-pi-fact svg { flex: none; color: var(--fs-pi-ink-muted); }
  .fs-pi-fact strong {
    font-weight: 600;
    color: var(--fs-pi-ink);
  }
  .fs-pi-fact.is-good strong { color: var(--fs-pi-success-ink); }
  .fs-pi-fact.is-warn strong { color: var(--fs-pi-warning-ink); }
  .fs-pi-fact.is-accent strong { color: var(--fs-pi-danger-ink); }
  .fs-pi-fact.is-hot {
    padding: 2px 7px 2px 5px;
    border-radius: 999px;
    background: var(--fs-pi-danger-soft);
    color: var(--fs-pi-danger-ink);
  }
  .fs-pi-fact.is-hot svg,
  .fs-pi-fact.is-hot strong { color: var(--fs-pi-danger-ink); }
  .fs-pi-fact.is-rocket {
    padding: 2px 7px 2px 5px;
    border-radius: 999px;
    background: var(--fs-pi-danger);
    color: var(--fs-pi-on-danger);
  }
  .fs-pi-fact.is-rocket svg,
  .fs-pi-fact.is-rocket strong { color: var(--fs-pi-on-danger); }

  /* 互动 Tab 顶部极简总览行（替代冗余的双卡进度条） */
  .fs-pi-rate-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 2px;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-ink-muted);
  }
  .fs-pi-rate-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }
  .fs-pi-rate-item svg { flex: none; }
  .fs-pi-rate-item strong {
    font-weight: 600;
    color: var(--fs-pi-ink);
  }
  .fs-pi-rate-item.is-good strong { color: var(--fs-pi-success-ink); }

  /* 标尺进度条（比平时 / 推荐期 / 互动基准尺） */
  .fs-pi-meter {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .fs-pi-meter-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 12px;
    line-height: 1.25;
  }
  .fs-pi-meter-label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--fs-pi-ink-muted);
    font-weight: 500;
    white-space: nowrap;
  }
  .fs-pi-meter-label svg { flex: none; }
  .fs-pi-meter-val {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-ink);
    white-space: nowrap;
  }
  .fs-pi-meter-val.is-good { color: var(--fs-pi-success-ink); }
  .fs-pi-meter-val.is-warn { color: var(--fs-pi-warning-ink); }
  .fs-pi-meter-val.is-accent { color: var(--fs-pi-danger-ink); }
  .fs-pi-meter-track {
    position: relative;
    width: 100%;
    height: 6px;
    border-radius: 999px;
    background: var(--fs-pi-track);
    overflow: visible;
  }
  .fs-pi-meter-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--fs-pi-ink);
    transition: width 360ms var(--fs-pi-ease-out);
  }
  .fs-pi-meter-fill.is-good { background: var(--fs-pi-success); }
  .fs-pi-meter-fill.is-warn { background: var(--fs-pi-warning); }
  .fs-pi-meter-fill.is-accent { background: var(--fs-pi-meter-hot); }
  .fs-pi-meter-fill.is-info { background: var(--fs-pi-info); }
  .fs-pi-meter-fill.is-ai { background: var(--fs-pi-ai); }
  .fs-pi-meter-tick {
    position: absolute;
    top: -2px;
    bottom: -2px;
    width: 2px;
    border-radius: 1px;
    background: var(--fs-pi-tick);
    transform: translateX(-50%);
    pointer-events: none;
  }

  /* 算分 Tab：SVG Donut + 图例明细双向联动高亮 */
  .fs-pi-donut-layout {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .fs-pi-donut-wrap {
    position: relative;
    width: 104px;
    height: 104px;
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .fs-pi-donut-svg { display: block; width: 104px; height: 104px; }
  .fs-pi-body.is-anim .fs-pi-donut-svg {
    animation: fs-pi-donut-in 540ms var(--fs-pi-ease-out) 40ms backwards;
  }
  .fs-pi-donut-seg {
    cursor: help;
    transition: stroke-width 180ms var(--fs-pi-ease), opacity 180ms var(--fs-pi-ease);
  }
  .fs-pi-donut-seg.fs-pi-seg-reply { stroke: var(--fs-pi-info); }
  .fs-pi-donut-seg.fs-pi-seg-quote { stroke: var(--fs-pi-ai); }
  .fs-pi-donut-seg.fs-pi-seg-retweet { stroke: var(--fs-pi-success); }
  .fs-pi-donut-seg.fs-pi-seg-like { stroke: var(--fs-pi-chart-warm); }

  .fs-pi-donut-layout[data-fs-hover-kind] .fs-pi-donut-seg { opacity: 0.3; }
  .fs-pi-donut-layout[data-fs-hover-kind='reply'] .fs-pi-donut-seg.fs-pi-seg-reply,
  .fs-pi-donut-layout[data-fs-hover-kind='quote'] .fs-pi-donut-seg.fs-pi-seg-quote,
  .fs-pi-donut-layout[data-fs-hover-kind='retweet'] .fs-pi-donut-seg.fs-pi-seg-retweet,
  .fs-pi-donut-layout[data-fs-hover-kind='like'] .fs-pi-donut-seg.fs-pi-seg-like {
    opacity: 1;
    stroke-width: 13;
  }
  .fs-pi-donut-layout[data-fs-hover-kind='reply'] [data-fs-score-kind='reply'],
  .fs-pi-donut-layout[data-fs-hover-kind='quote'] [data-fs-score-kind='quote'],
  .fs-pi-donut-layout[data-fs-hover-kind='retweet'] [data-fs-score-kind='retweet'],
  .fs-pi-donut-layout[data-fs-hover-kind='like'] [data-fs-score-kind='like'] {
    background: var(--fs-pi-surface);
    box-shadow: var(--fs-pi-shadow-xs);
  }

  .fs-pi-donut-center {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    line-height: 1.1;
  }
  .fs-pi-body.is-anim .fs-pi-donut-center {
    animation: fs-pi-pop-num 400ms var(--fs-pi-ease-out) 90ms backwards;
  }
  .fs-pi-donut-total {
    font-size: 17px;
    font-weight: 600;
    letter-spacing: -0.025em;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-accent-ink);
  }
  .fs-pi-donut-unit {
    font-size: 12px;
    font-weight: 500;
    color: var(--fs-pi-ink-muted);
  }

  .fs-pi-score-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
    flex: 1 1 auto;
    min-width: 0;
  }
  .fs-pi-score-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 6px;
    border-radius: 7px;
    corner-shape: superellipse(1.75);
    font-size: 12px;
    line-height: 1.3;
    transition: background-color 160ms var(--fs-pi-ease), box-shadow 160ms var(--fs-pi-ease);
  }
  .fs-pi-score-left {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .fs-pi-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex: none;
  }
  .fs-pi-dot.fs-pi-seg-reply,
  .fs-pi-bar .fs-pi-seg-reply { background: var(--fs-pi-info); }
  .fs-pi-dot.fs-pi-seg-quote,
  .fs-pi-bar .fs-pi-seg-quote { background: var(--fs-pi-ai); }
  .fs-pi-dot.fs-pi-seg-retweet,
  .fs-pi-bar .fs-pi-seg-retweet { background: var(--fs-pi-success); }
  .fs-pi-dot.fs-pi-seg-like,
  .fs-pi-bar .fs-pi-seg-like { background: var(--fs-pi-chart-warm); }
  .fs-pi-dot.fs-pi-seg-bookmark,
  .fs-pi-bar .fs-pi-seg-bookmark { background: var(--fs-pi-chart-sky); }
  .fs-pi-dot.fs-pi-seg-normal,
  .fs-pi-bar .fs-pi-seg-normal { background: var(--fs-pi-success); }
  .fs-pi-dot.fs-pi-seg-spam,
  .fs-pi-bar .fs-pi-seg-spam { background: var(--fs-pi-danger); }
  .fs-pi-dot.fs-pi-seg-ai,
  .fs-pi-bar .fs-pi-seg-ai { background: var(--fs-pi-ai); }

  .fs-pi-score-name {
    color: var(--fs-pi-ink);
    font-weight: 500;
    white-space: nowrap;
  }
  .fs-pi-score-formula {
    color: var(--fs-pi-ink-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .fs-pi-score-right {
    display: inline-flex;
    align-items: baseline;
    justify-content: flex-end;
    gap: 5px;
    flex: none;
    font-variant-numeric: tabular-nums;
  }
  .fs-pi-score-pts {
    color: var(--fs-pi-success-ink);
    font-weight: 600;
  }
  .fs-pi-score-pts.is-zero {
    color: var(--fs-pi-ink-muted);
    font-weight: 500;
  }
  .fs-pi-score-max {
    min-width: 32px;
    text-align: right;
    color: var(--fs-pi-ink-muted);
  }
  .fs-pi-score-total {
    color: var(--fs-pi-ink);
    font-size: 15px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .fs-pi-score-total.is-hot { color: var(--fs-pi-danger-ink); }
  .fs-pi-score-total small {
    margin-left: 2px;
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
    font-weight: 500;
  }

  /* 堆叠占比横条 */
  .fs-pi-bar {
    display: flex;
    width: 100%;
    height: 6px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--fs-pi-track);
    gap: 2px;
  }
  .fs-pi-bar.is-thick { height: 9px; }
  .fs-pi-bar-seg {
    display: block;
    height: 100%;
    border-radius: 999px;
    transition: width 360ms var(--fs-pi-ease-out);
  }

  /* 热度分 3 段容量条（45% / 35% / 20%） */
  .fs-pi-cap-bar {
    display: flex;
    width: 100%;
    gap: 4px;
    height: 7px;
  }
  .fs-pi-cap-zone {
    height: 100%;
    border-radius: 999px;
    background: var(--fs-pi-track);
    overflow: hidden;
  }
  .fs-pi-cap-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    transition: width 360ms var(--fs-pi-ease-out);
  }
  .fs-pi-cap-fill.is-views { background: var(--fs-pi-info); }
  .fs-pi-cap-fill.is-engagement { background: var(--fs-pi-chart-warm); }
  .fs-pi-cap-fill.is-breakout { background: var(--fs-pi-success); }

  .fs-pi-pillar-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .fs-pi-pillar-card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 9px;
    border-radius: 9px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-surface);
    box-shadow: var(--fs-pi-shadow-xs);
    min-width: 0;
    transition: transform 160ms var(--fs-pi-ease);
  }
  .fs-pi-pillar-card:hover { transform: translateY(-1px); }
  .fs-pi-pillar-top {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
  }
  .fs-pi-pillar-top svg { flex: none; }
  .fs-pi-pillar-nums {
    display: flex;
    align-items: baseline;
    gap: 3px;
    font-variant-numeric: tabular-nums;
  }
  .fs-pi-pillar-pts {
    font-size: 14px;
    font-weight: 600;
    color: var(--fs-pi-ink);
  }
  .fs-pi-pillar-max {
    font-size: 12px;
    color: var(--fs-pi-ink-muted);
  }

  /* 互动 Tab：2×2 基准刻度卡 + 互动分布条 */
  .fs-pi-bench-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .fs-pi-bench-card {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 9px 11px;
    border-radius: 11px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-recessed);
    min-width: 0;
    transition: background-color 160ms var(--fs-pi-ease);
  }
  .fs-pi-bench-card:hover { background: var(--fs-pi-hover); }
  .fs-pi-mix-legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-ink-secondary);
  }
  .fs-pi-mix-item {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
  }

  /* 评论 Tab：健康度图例 + 高粉回复定位卡 */
  .fs-pi-audit-summary {
    font-weight: 500;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-ink-muted);
  }
  .fs-pi-health-legend {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }
  .fs-pi-health-stat {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    padding: 6px 8px;
    border-radius: 8px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-surface);
    box-shadow: var(--fs-pi-shadow-xs);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .fs-pi-health-left {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--fs-pi-ink-muted);
  }
  .fs-pi-health-num {
    font-weight: 600;
    color: var(--fs-pi-ink);
  }
  .fs-pi-vips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .fs-pi-vip-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 9px;
    border: 1px solid var(--fs-pi-border);
    border-radius: 8px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-surface);
    color: var(--fs-pi-ink);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    box-shadow: var(--fs-pi-shadow-xs);
    transition:
      border-color 150ms var(--fs-pi-ease),
      background-color 150ms var(--fs-pi-ease),
      color 150ms var(--fs-pi-ease),
      transform 150ms var(--fs-pi-ease);
  }
  .fs-pi-vip-chip:hover {
    border-color: var(--fs-pi-accent-border);
    background: var(--fs-pi-accent-soft);
    color: var(--fs-pi-accent-ink);
    transform: translateY(-1px);
  }
  .fs-pi-vip-chip:active { transform: scale(0.97); }
  .fs-pi-vip-chip:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }

  .fs-pi-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 24px 12px;
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
    text-align: center;
  }

  /* 瞬时平滑跟随悬浮解释浮签 */
  .fs-pi-tip {
    --fs-pi-z-tip: var(--fs-tone-z-tooltip, 2147483080);
    position: fixed;
    z-index: var(--fs-pi-z-tip);
    max-width: min(276px, calc(100vw - 16px));
    padding: 7px 10px;
    border: 1px solid rgba(240, 240, 236, 0.14);
    border-radius: 9px;
    corner-shape: superellipse(1.75);
    background: #1a1a17;
    color: #fdfdfc;
    font: 12px/1.45 var(--fs-pi-sans);
    box-shadow: 0 12px 30px -6px rgba(26, 26, 23, 0.32);
    pointer-events: none;
    white-space: pre-line;
    animation: fs-pi-tip-in 150ms cubic-bezier(0.23, 1, 0.32, 1) both;
    transition:
      top 170ms cubic-bezier(0.23, 1, 0.32, 1),
      left 170ms cubic-bezier(0.23, 1, 0.32, 1),
      opacity 140ms ease;
  }
  html[data-feedsieve-theme='dark'] .fs-pi-tip {
    background: #222220;
    color: #f0f0ec;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 14px 34px -6px rgba(0, 0, 0, 0.72);
  }

  /* 底部操作栏：零厚重脏底槽，仅轻盈分割线 + Tone 单色墨黑操作按钮 */
  .fs-pi-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 14px;
    border-top: 1px solid var(--fs-pi-border-subtle);
    background: var(--fs-pi-subtle);
  }
  .fs-pi-foot-note {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
  }
  .fs-pi-foot-actions {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .fs-pi-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 28px;
    padding: 0 10px;
    border: 1px solid var(--fs-pi-border);
    border-radius: 8px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-surface);
    color: var(--fs-pi-ink);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    text-decoration: none;
    white-space: nowrap;
    cursor: pointer;
    box-shadow: var(--fs-pi-shadow-xs);
    transition:
      background-color 150ms var(--fs-pi-ease),
      border-color 150ms var(--fs-pi-ease),
      transform 120ms var(--fs-pi-ease);
  }
  .fs-pi-btn svg { flex: none; }
  .fs-pi-btn:hover { background: var(--fs-pi-hover); border-color: var(--fs-pi-border-strong); transform: translateY(-0.5px); }
  .fs-pi-btn:active { transform: scale(0.96); }
  .fs-pi-btn:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }
  .fs-pi-btn-primary {
    border-color: transparent;
    background: var(--fs-pi-primary);
    color: var(--fs-pi-on-primary);
    font-weight: 600;
    box-shadow: var(--fs-pi-bevel-primary);
  }
  .fs-pi-btn-primary:hover { background: var(--fs-pi-primary-hover); border-color: transparent; }

  @media (max-width: 480px) {
    .fs-pi-head { flex-wrap: wrap; }
    .fs-pi-hero { flex-direction: column; align-items: stretch; gap: 12px; }
    .fs-pi-ring-btn { align-self: center; }
    .fs-pi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .fs-pi-bench-grid,
    .fs-pi-pillar-grid { grid-template-columns: 1fr; }
    .fs-pi-donut-layout { flex-direction: column; }
    .fs-pi-body { min-height: 0; }
  }

  @media (prefers-reduced-transparency: reduce) {
    .${POST_INSIGHT_POPOVER_CLASS},
    .${POST_INSIGHT_EXIT_CLASS} {
      background-color: #ffffff;
      background-image: none;
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
    }
    html[data-feedsieve-theme='dark'] .${POST_INSIGHT_POPOVER_CLASS},
    html[data-feedsieve-theme='dark'] .${POST_INSIGHT_EXIT_CLASS} {
      background-color: #191918;
      background-image: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .${POST_INSIGHT_POPOVER_CLASS},
    .${POST_INSIGHT_EXIT_CLASS},
    .fs-pi-body,
    .fs-pi-body.is-anim *,
    .fs-pi-tip {
      animation: none !important;
      transition: none !important;
    }
    .fs-pi-tab-indicator,
    .fs-pi-stage {
      transition: none !important;
    }
  }
`;

function ensurePostInsightStyles(): void {
  const existing = document.getElementById(POST_INSIGHT_STYLE_ID);
  if (existing) {
    if (existing.textContent !== POST_INSIGHT_CSS) existing.textContent = POST_INSIGHT_CSS;
    return;
  }
  const style = document.createElement('style');
  style.id = POST_INSIGHT_STYLE_ID;
  style.textContent = POST_INSIGHT_CSS;
  document.documentElement.appendChild(style);
}

type PiIconName =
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
  | 'sprout'
  | 'target'
  | 'lightbulb'
  | 'alert'
  | 'trendDown'
  | 'zap'
  | 'flame'
  | 'copy'
  | 'check'
  | 'shield'
  | 'activity'
  | 'trendingUp'
  | 'users';

const PI_ICON_PATHS: Record<PiIconName, readonly string[]> = {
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
  sprout: [
    'M7 20h10',
    'M10 20c5.5-2.5.8-6.4 3-10',
    'M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8Z',
    'M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2Z',
  ],
  target: [
    'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z',
    'M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z',
    'M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
  ],
  lightbulb: [
    'M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5',
    'M9 18h6',
    'M10 22h4',
  ],
  alert: [
    'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z',
    'M12 9v4',
    'M12 17h.01',
  ],
  trendDown: ['m22 17-8.5-8.5-5 5L2 7', 'M16 17h6v-6'],
  zap: ['M13 2 3 14h9l-1 8 10-12h-9l1-8Z'],
  flame: [
    'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z',
  ],
  copy: [
    'M9 9h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z',
    'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  ],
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

function makeIcon(name: PiIconName, size = 13): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.85');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of PI_ICON_PATHS[name]) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

const POST_ID_RE = /^\d{1,20}$/;
const HANDLE_RE = /^[a-zA-Z0-9_]{1,15}$/;
const COPY_RESET_MS = 1_800;
const EXIT_ANIM_MS = 150;
const TOP_REPLIERS_LIMIT = 4;
const VIP_MIN_FOLLOWERS = 1_000;

export interface DetailReplyVip {
  handle: string;
  postId?: string;
  followers: number;
  tier: AccountTier;
}

export interface DetailReplyAudit {
  loadedReplies: number;
  spamCount: number;
  aiCount: number;
  topRepliers: DetailReplyVip[];
}

const COPY = {
  zh: {
    title: '帖子数据',
    selfTitle: '我的帖子',
    close: '关闭',
    tabOverview: '概览',
    tabAlgorithm: '算分',
    tabEngagement: '互动',
    tabReplies: '评论',
    tabListLabel: '切换数据视图',
    views: '浏览',
    likes: '点赞',
    retweets: '转发',
    retweetsMd: '纯转发',
    quotes: '引用',
    replies: '回复',
    bookmarks: '收藏',
    openQuotes: '引用',
    openQuotesTip: '去看看谁引用了这条帖',
    openRetweets: '转发',
    openRetweetsTip: '去看看转发列表',
    openLikes: '点赞的人',
    openPost: '打开这条帖子',
    drillBreakdown: '看算分',
    boostChip: (pts: string) => `推流 +${pts}`,
    verdictMultiple: (m: string) => `高于平时 ${m}`,
    verdictHot: '爆款势头很强',
    verdictGood: '目前涨势不错',
    verdictExpired: '已过 48h 推荐期',
    verdictCold: '刚发还在试水',
    verdictDebate: '评论区很热闹',
    verdictSteady: '当前表现平稳',
    projectedInline: (n: string) => `预计 ${n}`,
    totalEngagement: '互动率',
    totalEngagementTip: '所有赞、转、引、评、藏加起来 ÷ 浏览量，刻度线是 2% 优秀线',
    weightedEngagement: '互动含金量',
    weightedTip: '回复和引用比点赞更值钱，按权重折算后的互动率',
    bookmarkToLike: '收藏 / 赞',
    bookmarkToLikeTip: '收藏数 ÷ 点赞数，超过 30% 刻度线通常是实用干货',
    repostToLike: '转发 / 赞',
    repostToLikeTip: '转发数 ÷ 点赞数，超过 20% 刻度线说明大家很愿意转发',
    replyToLike: '回复 / 赞',
    replyToLikeTip: '回复数 ÷ 点赞数，超过 100% 刻度线说明讨论很热或有争议',
    quoteShare: '引用占比',
    quoteShareTip: '引用 ÷ (转发 + 引用)，超过 30% 刻度线说明很多人带着观点转',
    actionMixTitle: '互动分布',
    actionMixTip: '按实际操作次数看大家主要干了啥，可和「算分」页加权结果对比',
    velocity: '每小时涨',
    velocityTip: '现在平均每小时新增的浏览量',
    trend: { accelerating: '越涨越快 ↑', steady: '比较稳', cooling: '涨得变慢 ↓' },
    projected: '预计 24h',
    projectedTip: '按现在速度，发满 24 小时预计能看到多少浏览',
    breakout: '出圈倍数',
    breakoutTip: '浏览量 ÷ 博主粉丝数；刻度线分别是 1× 达粉线和 3× 出圈线',
    breakoutProjected: (x: string) => `~${x}`,
    multiple: '比平时',
    multipleMedian: (m: string) => `平时约 ${m}`,
    multipleTip: (med: string, sample?: number) =>
      `这位博主平时一条帖大约 ${med} 浏览${sample ? `（参考最近 ${sample} 帖）` : ''}；两条刻度分别是 1× 平时水平和 3× 爆款线`,
    windowLabel: '推荐期',
    windowLeft: (h: string) => `剩 ${h}`,
    windowExpired: '已满 48h',
    windowTipActive: (age: string, left: string) =>
      `已发 ${age}，X 新帖通常前 48 小时容易进推荐流，这条大概还剩 ${left}`,
    windowTipExpired: (age: string) => `已发 ${age}，超过了 48 小时推荐期，系统基本不再主推`,
    viral: '热度分',
    viralTip: '0–100 综合分，把预计浏览（45 分）、互动质量（35 分）和出圈程度（20 分）加在一起。',
    viralViews: '24h 浏览',
    viralViewsShort: '浏览',
    viralViewsTip: '按现在速度预计 24 小时的总浏览，50 万满分（满分 45 分）',
    viralEngagement: '互动质量',
    viralEngagementShort: '互动',
    viralEngagementTip: '综合回复、引用、转发、点赞与收藏的互动质量（满分 35 分）',
    viralBreakout: '出圈程度',
    viralBreakoutShort: '出圈',
    viralBreakoutTip: '浏览超出博主自身粉丝量的破圈能力（满分 20 分）',
    xScoreTitle: 'X 推流分（每千次浏览）',
    xScoreLabel: 'X 推流分',
    xScoreUnit: '/ 千阅',
    xScoreRawTitle: 'X 推流分（总计）',
    xScoreRawUnit: '总分',
    xScoreTag: '公开权重',
    xScoreTip:
      '按 X 开源推荐权重估算每千次浏览拿到的加分：回复 5 分、引用 5 分、转发 1 分、点赞 0.7 分。不含私信分享、停留时长、举报等隐藏数据。',
    weightKinds: { reply: '回复', quote: '引用', retweet: '转发', like: '点赞' },
    noScoreData: '暂时还没有公开互动加分',
    noRatioData: '暂时还没有互动比率数据',
    ageExpiredShort: '已过 48h',
    ageExpiredTip: '发帖已超过 48 小时，X 推荐流基本不再主推',
    coldStartShort: (views: number) => `刚发试水 ${views}/200`,
    coldStartTip: (views: number, remaining: string) =>
      `刚发不久的试水阶段：已有 ${views}/200 浏览，还剩 ${remaining}`,
    diagStrongDiscussionShort: '都在讨论',
    diagStrongDiscussionTip: '回复和引用多（5 倍加分），最容易被推荐放大',
    diagBookmarkRichShort: '大家爱收藏',
    diagBookmarkRichTip: '收藏特别高，属于高干货 / 实用内容',
    diagLikesHeavyShort: '只赞不评',
    diagLikesHeavyTip: '大多顺手点了个赞，转发和讨论不多',
    diagLowEngagementShort: '看多互动少',
    diagLowEngagementTip: '看的人不少但互动偏低，很多人划过去了',
    diagCoolingShort: '热度降了',
    diagCoolingTip: '最近这段时间涨得明显慢下来了',
    diagDebateShort: '有争议',
    diagDebateTip: '回复比点赞还多，评论区讨论激烈或有争议',
    replyOppShort: (_hours: string, replies: number) => `好回帖 · ${replies}评`,
    replyOppTip: (hours: string, replies: number) =>
      `流量还在涨且目前只有 ${replies} 条回复，未来 ${hours} 内去回复更容易被看到`,
    repliesTitle: '评论区',
    repliesSummary: (loaded: number, spam: number, ai: number) =>
      `已看 ${loaded} 条 · 水军 ${spam} · AI ${ai}`,
    repliesNormal: '正常',
    repliesSpam: '水军',
    repliesAi: 'AI',
    vipTitle: '高粉回复',
    vipHint: '点一下直达',
    copyData: '复制',
    copyDataTip: '复制完整数据摘要',
    copied: '已复制',
    copyFailed: '失败',
    footMeasured: (min: number, delta: string) => `近 ${min} 分钟 +${delta} 浏览`,
    footMeasuredTip: (min: number, delta: string) => `最近 ${min} 分钟实测涨了 ${delta} 次浏览`,
    footLive: '实时更新',
    footLiveTip: '随页面数据自动刷新，不发额外请求',
    ageJustNow: '刚刚',
    ageMins: (m: number) => `${m}分钟前`,
    ageHours: (h: string) => `${h}h`,
    ageDays: (d: number) => `${d}天前`,
    durationMin: (m: number) => `${m} 分钟`,
    durationHour: (h: number, m: number) => (m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`),
    hoursShort: (h: string) => `${h}h`,
    minsShort: (m: number) => `${m}分钟`,
    followersShort: (n: string) => `${n} 粉`,
  },
  en: {
    title: 'Post stats',
    selfTitle: 'My post',
    close: 'Close',
    tabOverview: 'Overview',
    tabAlgorithm: 'Score',
    tabEngagement: 'Quality',
    tabReplies: 'Replies',
    tabListLabel: 'Switch view',
    views: 'Views',
    likes: 'Likes',
    retweets: 'Reposts',
    retweetsMd: 'Reposts',
    quotes: 'Quotes',
    replies: 'Replies',
    bookmarks: 'Saves',
    openQuotes: 'Quotes',
    openQuotesTip: 'Open quote posts',
    openRetweets: 'Reposts',
    openRetweetsTip: 'Open repost list',
    openLikes: 'Liked by',
    openPost: 'Open post',
    drillBreakdown: 'Score',
    boostChip: (pts: string) => `Boost +${pts}`,
    verdictMultiple: (m: string) => `${m} above usual`,
    verdictHot: 'Breaking out fast',
    verdictGood: 'Growing well',
    verdictExpired: 'Past 48h boost',
    verdictCold: 'Early test phase',
    verdictDebate: 'Active discussion',
    verdictSteady: 'Steady pace',
    projectedInline: (n: string) => `Est. ${n}`,
    totalEngagement: 'Engage rate',
    totalEngagementTip: 'All public engagements ÷ views; tick marks 2% strong benchmark',
    weightedEngagement: 'Quality rate',
    weightedTip: 'Engagement weighted toward replies & quotes over passive likes',
    bookmarkToLike: 'Saves / Likes',
    bookmarkToLikeTip: 'Bookmarks ÷ Likes; ≥30% tick usually signals high reference value',
    repostToLike: 'Reposts / Likes',
    repostToLikeTip: 'Reposts ÷ Likes; ≥20% tick signals strong reshare intent',
    replyToLike: 'Replies / Likes',
    replyToLikeTip: 'Replies ÷ Likes; ≥100% tick often signals heavy debate or ratio',
    quoteShare: 'Quote share',
    quoteShareTip: 'Quotes ÷ (Reposts + Quotes); ≥30% tick shows commentary-driven spread',
    actionMixTitle: 'Action mix',
    actionMixTip: 'Share by raw action count (compare against weighted shares in Score)',
    velocity: 'Per hour',
    velocityTip: 'Current views gained per hour',
    trend: { accelerating: 'Speeding up ↑', steady: 'Steady', cooling: 'Slowing ↓' },
    projected: 'Est. 24h',
    projectedTip: 'Projected 24-hour views at current pace',
    breakout: 'Reach',
    breakoutTip: 'Views ÷ followers; ticks mark 1× baseline and 3× breakout',
    breakoutProjected: (x: string) => `~${x}`,
    multiple: 'vs. usual',
    multipleMedian: (m: string) => `usual ${m}`,
    multipleTip: (med: string, sample?: number) =>
      `vs author median (${med} views${sample ? `, ${sample} posts` : ''}); ticks at 1× usual & 3× breakout`,
    windowLabel: '48h boost',
    windowLeft: (h: string) => `${h} left`,
    windowExpired: 'Over 48h',
    windowTipActive: (age: string, left: string) =>
      `${age} old · ~${left} left in X's 48h For You boost window`,
    windowTipExpired: (age: string) => `${age} old · past X's 48h For You boost window`,
    viral: 'Heat score',
    viralTip:
      '0–100 score combining projected 24h views (45), weighted engagement (35), and breakout reach (20).',
    viralViews: '24h views',
    viralViewsShort: 'Views',
    viralViewsTip: 'Projected 24h views, full marks at 500K (max 45)',
    viralEngagement: 'Engagement',
    viralEngagementShort: 'Engage',
    viralEngagementTip: 'Weighted replies, quotes, reposts, likes & saves (max 35)',
    viralBreakout: 'Breakout',
    viralBreakoutShort: 'Reach',
    viralBreakoutTip: 'Views beyond follower count (max 20)',
    xScoreTitle: 'X boost score (per 1K views)',
    xScoreLabel: 'X boost',
    xScoreUnit: '/ 1K',
    xScoreRawTitle: 'X boost score (raw)',
    xScoreRawUnit: 'pts',
    xScoreTag: 'Public weights',
    xScoreTip:
      'Estimated from public X weights (reply 5×, quote 5×, repost 1×, like 0.708×) per 1,000 views. Excludes private shares, dwell time, and reports.',
    weightKinds: { reply: 'Replies', quote: 'Quotes', retweet: 'Reposts', like: 'Likes' },
    noScoreData: 'No public engagement score yet',
    noRatioData: 'No ratio metrics available yet',
    ageExpiredShort: 'Over 48h',
    ageExpiredTip: 'Over 48h old: past X For You boost window',
    coldStartShort: (views: number) => `Early ${views}/200`,
    coldStartTip: (views: number, remaining: string) =>
      `Early test phase: ${views}/200 views · ${remaining} left`,
    diagStrongDiscussionShort: 'Active talk',
    diagStrongDiscussionTip: 'Strong replies & quotes (5× weight) — high boost potential',
    diagBookmarkRichShort: 'High saves',
    diagBookmarkRichTip: 'High bookmark rate — strong reference value',
    diagLikesHeavyShort: 'Likes only',
    diagLikesHeavyTip: 'Mostly likes — low discussion and reshare depth',
    diagLowEngagementShort: 'Low engage',
    diagLowEngagementTip: 'High views with low engagement — mostly passive scroll',
    diagCoolingShort: 'Cooling',
    diagCoolingTip: 'Recent growth pace has slowed down',
    diagDebateShort: 'Debated',
    diagDebateTip: 'More replies than likes — elevated debate / ratio',
    replyOppShort: (_hours: string, replies: number) => `Good reply · ${replies}`,
    replyOppTip: (hours: string, replies: number) =>
      `Still growing with only ${replies} replies · ~${hours} left for high visibility`,
    repliesTitle: 'Replies',
    repliesSummary: (loaded: number, spam: number, ai: number) =>
      `${loaded} seen · ${spam} spam · ${ai} AI`,
    repliesNormal: 'Clean',
    repliesSpam: 'Spam',
    repliesAi: 'AI',
    vipTitle: 'Big accounts',
    vipHint: 'Click to jump',
    copyData: 'Copy',
    copyDataTip: 'Copy full Markdown summary',
    copied: 'Copied',
    copyFailed: 'Failed',
    footMeasured: (min: number, delta: string) => `+${delta} views in ${min}m`,
    footMeasuredTip: (min: number, delta: string) => `Measured +${delta} views over ${min}m`,
    footLive: 'Live',
    footLiveTip: 'Updates live from loaded page data · zero extra requests',
    ageJustNow: 'now',
    ageMins: (m: number) => `${m}m`,
    ageHours: (h: string) => `${h}h`,
    ageDays: (d: number) => `${d}d`,
    durationMin: (m: number) => `${m}m`,
    durationHour: (h: number, m: number) => (m > 0 ? `${h}h ${m}m` : `${h}h`),
    hoursShort: (h: string) => `${h}h`,
    minsShort: (m: number) => `${m}m`,
    followersShort: (n: string) => `${n} followers`,
  },
} as const;

type CopyPack = (typeof COPY)[UiLanguage];

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function formatScorePts(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 100) return String(Math.round(value));
  if (value >= 0.1) return value.toFixed(1);
  return '<0.1';
}

function formatWeightFactor(weight: number): string {
  return Number.isInteger(weight) ? String(weight) : String(weight);
}

function computeViralBreakdown(snapshot: PostInsightSnapshot): ViralScoreBreakdown | null {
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

type HeroHeatLevel = 'steady' | 'good' | 'hot' | 'rocket';

/** 与外部时间线流速胶囊同源的热度分档，保证「外热内热」无割裂。 */
function resolveOuterVelocityLevel(snapshot: PostInsightSnapshot): VelocityLevel {
  const { insight } = snapshot;
  if (!shouldShowVelocity(insight.velocity)) return 'none';
  return velocityDisplayLevel({
    velocityPerHour: insight.velocity,
    ...(insight.followers !== undefined ? { followers: insight.followers } : {}),
    breakout: insight.breakoutDetail?.value ?? insight.breakout,
    engagementRate: insight.engagementRate,
  });
}

function resolveHeroHeat(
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

function formatExact(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value) || value < 0) return '—';
  return Math.round(value).toLocaleString('en-US');
}

function formatPercent(rate: number): string {
  const pct = rate * 100;
  if (pct > 0 && pct < 0.1) return '<0.1%';
  if (pct >= 100) return `${Math.round(pct)}%`;
  if (pct >= 10) return `${pct.toFixed(1).replace(/\.0$/, '')}%`;
  return `${pct.toFixed(1)}%`;
}

function formatAge(ageHours: number | undefined, language: UiLanguage): string | null {
  if (ageHours === undefined || !Number.isFinite(ageHours) || ageHours < 0) return null;
  const c = COPY[language];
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

function formatHoursShort(hours: number, language: UiLanguage): string {
  const c = COPY[language];
  if (hours < 1) return c.minsShort(Math.max(1, Math.round(hours * 60)));
  const shown = hours >= 10 ? String(Math.round(hours)) : hours.toFixed(1).replace(/\.0$/, '');
  return c.hoursShort(shown);
}

function formatDurationMs(ms: number, language: UiLanguage): string {
  const c = COPY[language];
  const totalMin = Math.max(1, Math.round(ms / 60_000));
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return hours <= 0 ? c.durationMin(mins) : c.durationHour(hours, mins);
}

function safeStatusPath(
  handle: string,
  postId: string,
  suffix: '' | '/quotes' | '/retweets' | '/likes' = '',
): string | null {
  if (!HANDLE_RE.test(handle) || !POST_ID_RE.test(postId)) return null;
  return `/${handle}/status/${postId}${suffix}`;
}

export function isOnPostDetailPage(postId: string, pathname = location.pathname): boolean {
  if (!POST_ID_RE.test(postId)) return false;
  return new RegExp(`/status/${postId}(?:$|[/?#])`).test(pathname);
}

/**
 * 详情页被动评论区统计：只读当前 DOM 已加载回复与本机缓存，零额外请求。
 */
export function collectDetailReplyAudit(
  postId: string,
  getAuthor: (handle: string) => AuthorEntry | undefined,
  pathname = location.pathname,
): DetailReplyAudit | null {
  if (!isOnPostDetailPage(postId, pathname)) return null;
  const articles = [...document.querySelectorAll(tweetSelectors.article)];
  const focalIndex = articles.findIndex(
    (article) => extractTweetIdentity(article)?.postId === postId,
  );
  if (focalIndex < 0) return null;

  let loadedReplies = 0;
  let spamCount = 0;
  let aiCount = 0;
  const bestByHandle = new Map<string, DetailReplyVip>();

  for (let i = focalIndex + 1; i < articles.length; i++) {
    const article = articles[i]!;
    const identity = extractTweetIdentity(article);
    if (!identity) continue;
    loadedReplies += 1;
    const cell = article.closest(tweetSelectors.timelineCell) ?? article;
    if (cell.hasAttribute(MARK_ATTRIBUTE) || article.hasAttribute(MARK_ATTRIBUTE)) {
      spamCount += 1;
    }
    if (
      article.querySelector('.fs-ai-mark') !== null ||
      cell.querySelector('.fs-ai-foldbar') !== null
    ) {
      aiCount += 1;
    }
    const handle = identity.author.handle.toLowerCase();
    const followers = getAuthor(handle)?.followers;
    const tier = accountTier(followers);
    if (
      followers !== undefined &&
      tier !== null &&
      followers >= VIP_MIN_FOLLOWERS &&
      !bestByHandle.has(handle)
    ) {
      bestByHandle.set(handle, {
        handle: identity.author.handle,
        ...(identity.postId ? { postId: identity.postId } : {}),
        followers,
        tier,
      });
    }
  }

  if (loadedReplies === 0) return null;
  const topRepliers = [...bestByHandle.values()]
    .toSorted((a, b) => b.followers - a.followers)
    .slice(0, TOP_REPLIERS_LIMIT);
  return { loadedReplies, spamCount, aiCount, topRepliers };
}

/** 生成可粘贴给 AI 或笔记工具的单帖洞察 Markdown 摘要。 */
export function formatPostInsightMarkdown(
  snapshot: PostInsightSnapshot,
  language: UiLanguage,
  audit: DetailReplyAudit | null = null,
): string {
  const { insight, author, multiple } = snapshot;
  const c = COPY[language];
  const ratios = postRatios(insight);
  const path = safeStatusPath(insight.handle, insight.postId);
  const url = path ? `https://x.com${path}` : '';
  const lines: string[] = [];
  const followerPart =
    author?.followers !== undefined ? ` (${formatCount(author.followers, language)})` : '';
  lines.push(`### @${insight.handle}${followerPart}${url ? ` — ${url}` : ''}`);
  if (insight.snippet) {
    lines.push(`> ${insight.snippet.replace(/\s+/g, ' ').trim().slice(0, 240)}`);
  }
  lines.push('');
  lines.push(
    `- ${c.views}: ${formatExact(insight.views)} | ${c.likes}: ${formatExact(insight.likes)} | ${c.retweetsMd}: ${formatExact(insight.retweets)} | ${c.quotes}: ${formatExact(insight.quotes)} | ${c.replies}: ${formatExact(insight.replies)} | ${c.bookmarks}: ${formatExact(insight.bookmarks)}`,
  );
  const ratioParts: string[] = [];
  if (ratios.totalEngagementRate !== null) {
    ratioParts.push(`${c.totalEngagement} ${formatPercent(ratios.totalEngagementRate)}`);
  }
  if (insight.engagementRate !== null) {
    ratioParts.push(`${c.weightedEngagement} ${formatPercent(insight.engagementRate)}`);
  }
  if (ratios.bookmarkToLike !== null) {
    ratioParts.push(`${c.bookmarkToLike} ${formatPercent(ratios.bookmarkToLike)}`);
  }
  if (ratios.repostToLike !== null) {
    ratioParts.push(`${c.repostToLike} ${formatPercent(ratios.repostToLike)}`);
  }
  if (ratios.replyToLike !== null) {
    ratioParts.push(`${c.replyToLike} ${formatPercent(ratios.replyToLike)}`);
  }
  if (ratios.quoteShare !== null) {
    ratioParts.push(`${c.quoteShare} ${formatPercent(ratios.quoteShare)}`);
  }
  if (ratioParts.length > 0) lines.push(`- ${ratioParts.join(' · ')}`);

  const perfParts: string[] = [];
  if (insight.velocity !== null) {
    perfParts.push(`${c.velocity} ${formatVelocity(insight.velocity)}`);
  }
  if (insight.projected !== null && insight.ageHours !== undefined && insight.ageHours < 24) {
    perfParts.push(`${c.projected} ${formatCount(insight.projected, language)}`);
  }
  if (insight.breakoutDetail) {
    const reach = formatReach(insight.breakoutDetail.value);
    perfParts.push(
      `${c.breakout} ${insight.breakoutDetail.estimated ? c.breakoutProjected(reach) : reach}`,
    );
  }
  if (multiple) {
    perfParts.push(
      `${c.multiple} ${multiple.estimated ? '~' : ''}${formatMultipleText(multiple.value)}`,
    );
  }
  const breakdown = engagementWeightBreakdown(insight);
  if (breakdown) {
    const usePer1k = breakdown.totalPer1kViews !== null;
    const scoreHeader = usePer1k
      ? `${c.xScoreTitle}: +${formatScorePts(breakdown.totalPer1kViews!)}`
      : `${c.xScoreRawTitle}: +${formatScorePts(breakdown.totalWeighted)}`;
    const items = breakdown.parts
      .filter((p) => p.weighted > 0)
      .toSorted((a, b) => b.weighted - a.weighted)
      .map((p) => {
        const pts = usePer1k ? p.per1kViews! : p.weighted;
        return `${c.weightKinds[p.kind]} ${formatExact(p.count)}×${formatWeightFactor(p.weight)} (+${formatScorePts(pts)})`;
      });
    lines.push(`- ${scoreHeader} [${items.join(' · ')}]`);
  }

  const viralDetail = computeViralBreakdown(snapshot);
  if (viralDetail) {
    lines.push(
      `- ${c.viral}: ${viralDetail.total}/100 (${c.viralViews} +${formatScorePts(viralDetail.viewsScore)}/${viralDetail.viewsMax} · ${c.viralEngagement} +${formatScorePts(viralDetail.engagementScore)}/${viralDetail.engagementMax} · ${c.viralBreakout} +${formatScorePts(viralDetail.breakoutScore)}/${viralDetail.breakoutMax})`,
    );
  } else if (insight.viral !== null) {
    perfParts.push(`${c.viral} ${insight.viral}/100`);
  }
  if (perfParts.length > 0) lines.push(`- ${perfParts.join(' · ')}`);
  if (audit) {
    lines.push(
      `- ${c.repliesTitle}: ${c.repliesSummary(audit.loadedReplies, audit.spamCount, audit.aiCount)}`,
    );
  }
  return lines.join('\n');
}

function positionPopover(el: HTMLElement, anchor: Element | null | undefined): void {
  const width = Math.min(456, window.innerWidth - 16);
  el.style.width = `${width}px`;
  const rect = anchor?.isConnected ? anchor.getBoundingClientRect() : null;
  const estHeight = Math.min(el.offsetHeight || 360, window.innerHeight - 16);
  let top: number;
  let left: number;
  if (rect && (rect.width > 0 || rect.height > 0)) {
    top = rect.bottom + 8;
    if (top + estHeight > window.innerHeight - 8) {
      top = Math.max(8, rect.top - estHeight - 8);
    }
    left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8);
  } else {
    top = Math.max(24, (window.innerHeight - estHeight) / 2);
    left = Math.max(8, (window.innerWidth - width) / 2);
  }
  el.style.top = `${Math.round(top)}px`;
  el.style.left = `${Math.round(left)}px`;
}

function makeHelpMark(tip: string): HTMLElement {
  const mark = document.createElement('span');
  mark.className = 'fs-pi-help';
  mark.setAttribute('data-fs-tip', tip);
  mark.setAttribute('aria-label', tip);
  mark.appendChild(makeIcon('info', 12));
  return mark;
}

function makeMetricCell(options: {
  icon: PiIconName;
  label: string;
  value: string;
  href?: string | null;
  linkHint?: string;
  metricKey: string;
  delayMs?: number;
}): HTMLElement {
  const tag = options.href ? 'a' : 'div';
  const cell = document.createElement(tag);
  cell.className = options.href ? 'fs-pi-cell fs-pi-cell-link' : 'fs-pi-cell';
  cell.setAttribute('data-fs-metric', options.metricKey);
  if (options.delayMs) cell.style.setProperty('--fs-pi-delay', `${options.delayMs}ms`);
  if (options.href && cell instanceof HTMLAnchorElement) {
    cell.href = options.href;
    cell.target = '_blank';
    cell.rel = 'noopener noreferrer';
    if (options.linkHint) {
      cell.setAttribute('data-fs-tip', options.linkHint);
      cell.setAttribute('aria-label', options.linkHint);
    }
  }

  const top = document.createElement('span');
  top.className = 'fs-pi-cell-top';
  top.appendChild(makeIcon(options.icon, 14));
  if (options.href) {
    const arrow = document.createElement('span');
    arrow.className = 'fs-pi-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.appendChild(makeIcon('arrowUpRight', 11));
    top.appendChild(arrow);
  }

  const val = document.createElement('span');
  val.className = 'fs-pi-cell-val';
  val.textContent = options.value;

  const cap = document.createElement('span');
  cap.className = 'fs-pi-cell-cap';
  cap.textContent = options.label;

  cell.append(top, val, cap);
  return cell;
}

type MeterTone = 'default' | 'good' | 'warn' | 'accent' | 'info' | 'ai';

function buildMeter(options: {
  icon: PiIconName;
  label: string;
  valueText: string;
  fillPct: number;
  tone?: MeterTone;
  valTone?: 'good' | 'warn' | 'accent';
  ticks?: readonly number[];
  tip?: string;
  delayMs?: number;
}): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'fs-pi-meter';
  if (options.tip) wrap.setAttribute('data-fs-tip', options.tip);

  const head = document.createElement('div');
  head.className = 'fs-pi-meter-head';
  const label = document.createElement('span');
  label.className = 'fs-pi-meter-label';
  label.append(makeIcon(options.icon, 12), document.createTextNode(options.label));
  const val = document.createElement('span');
  val.className = options.valTone ? `fs-pi-meter-val is-${options.valTone}` : 'fs-pi-meter-val';
  val.textContent = options.valueText;
  head.append(label, val);

  const track = document.createElement('div');
  track.className = 'fs-pi-meter-track';
  const fill = document.createElement('span');
  fill.className =
    options.tone && options.tone !== 'default'
      ? `fs-pi-meter-fill is-${options.tone}`
      : 'fs-pi-meter-fill';
  fill.style.width = `${clampPct(options.fillPct).toFixed(1)}%`;
  if (options.delayMs !== undefined) {
    fill.style.setProperty('--fs-pi-delay', `${options.delayMs}ms`);
  }
  track.appendChild(fill);

  if (options.ticks) {
    for (const tickPct of options.ticks) {
      const tick = document.createElement('span');
      tick.className = 'fs-pi-meter-tick';
      tick.style.left = `${clampPct(tickPct).toFixed(1)}%`;
      track.appendChild(tick);
    }
  }

  wrap.append(head, track);
  return wrap;
}

/** 纯 SVG 环形仪表盘（热度分 0–100，支持弧线顺滑绘制动画与内外统一热度色阶） */
function buildViralRingGauge(score: number, heat: HeroHeatLevel): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'fs-pi-ring-wrap';
  wrap.setAttribute('data-fs-chart', 'viral-ring');
  wrap.setAttribute('data-fs-heat', heat);

  const size = 98;
  const stroke = 8;
  const cx = size / 2;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = clampPct(score) / 100;
  const targetOffset = circumference * (1 - pct);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'fs-pi-ring-svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('aria-hidden', 'true');

  const bgCircle = document.createElementNS(SVG_NS, 'circle');
  bgCircle.setAttribute('cx', String(cx));
  bgCircle.setAttribute('cy', String(cx));
  bgCircle.setAttribute('r', radius.toFixed(2));
  bgCircle.setAttribute('fill', 'none');
  bgCircle.setAttribute('stroke', 'var(--fs-pi-track)');
  bgCircle.setAttribute('stroke-width', String(stroke));
  svg.appendChild(bgCircle);

  if (pct > 0) {
    const fgCircle = document.createElementNS(SVG_NS, 'circle');
    fgCircle.setAttribute('class', 'fs-pi-ring-fg');
    fgCircle.setAttribute('cx', String(cx));
    fgCircle.setAttribute('cy', String(cx));
    fgCircle.setAttribute('r', radius.toFixed(2));
    fgCircle.setAttribute('fill', 'none');
    const colorVar =
      heat === 'rocket'
        ? 'var(--fs-pi-ring-rocket)'
        : heat === 'hot'
          ? 'var(--fs-pi-ring-hot)'
          : heat === 'good'
            ? 'var(--fs-pi-success)'
            : 'var(--fs-pi-ink)';
    fgCircle.setAttribute('stroke', colorVar);
    fgCircle.setAttribute('stroke-width', String(stroke));
    fgCircle.setAttribute('stroke-linecap', 'round');
    fgCircle.setAttribute('stroke-dasharray', circumference.toFixed(2));
    fgCircle.setAttribute('stroke-dashoffset', targetOffset.toFixed(2));
    fgCircle.style.setProperty('--fs-pi-circ', circumference.toFixed(2));
    fgCircle.style.setProperty('--fs-pi-offset', targetOffset.toFixed(2));
    fgCircle.setAttribute('transform', `rotate(-90 ${cx} ${cx})`);
    svg.appendChild(fgCircle);
  }

  const center = document.createElement('div');
  center.className = 'fs-pi-ring-center';
  const val = document.createElement('span');
  val.className = 'fs-pi-ring-val';
  val.textContent = String(Math.round(score));
  const denom = document.createElement('span');
  denom.className = 'fs-pi-ring-denom';
  denom.textContent = '/100';
  center.append(val, denom);

  wrap.append(svg, center);
  return wrap;
}

/** 纯 SVG 环形占比图（X 推流分拆解，支持与图例双向联动高亮） */
function buildScoreDonutChart(
  breakdown: WeightBreakdown,
  c: CopyPack,
  onHoverKind?: (kind: WeightBreakdownKind | null) => void,
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'fs-pi-donut-wrap';
  wrap.setAttribute('data-fs-chart', 'x-score-donut');

  const usePer1k = breakdown.totalPer1kViews !== null;
  const totalVal = usePer1k ? breakdown.totalPer1kViews! : breakdown.totalWeighted;

  const size = 104;
  const stroke = 10.5;
  const cx = size / 2;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'fs-pi-donut-svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('aria-hidden', 'true');

  const track = document.createElementNS(SVG_NS, 'circle');
  track.setAttribute('cx', String(cx));
  track.setAttribute('cy', String(cx));
  track.setAttribute('r', radius.toFixed(2));
  track.setAttribute('fill', 'none');
  track.setAttribute('stroke', 'var(--fs-pi-track)');
  track.setAttribute('stroke-width', String(stroke));
  svg.appendChild(track);

  const orderedKinds: WeightBreakdownKind[] = ['reply', 'quote', 'retweet', 'like'];
  const activeParts = orderedKinds
    .map((kind) => breakdown.parts.find((p) => p.kind === kind))
    .filter((p): p is WeightBreakdown['parts'][number] => Boolean(p && p.weighted > 0));

  const gap = activeParts.length > 1 ? 3.2 : 0;
  let offset = 0;
  for (const part of activeParts) {
    const rawLen = part.share * circumference;
    const segLen = Math.max(3, rawLen - gap);
    const arc = document.createElementNS(SVG_NS, 'circle');
    arc.setAttribute('class', `fs-pi-donut-seg fs-pi-seg fs-pi-seg-${part.kind}`);
    arc.setAttribute('cx', String(cx));
    arc.setAttribute('cy', String(cx));
    arc.setAttribute('r', radius.toFixed(2));
    arc.setAttribute('fill', 'none');
    arc.setAttribute('stroke-width', String(stroke));
    arc.setAttribute(
      'stroke-dasharray',
      `${segLen.toFixed(2)} ${(circumference - segLen).toFixed(2)}`,
    );
    arc.setAttribute('stroke-dashoffset', (-offset).toFixed(2));
    arc.setAttribute('transform', `rotate(-90 ${cx} ${cx})`);
    const pts = formatScorePts(usePer1k ? part.per1kViews! : part.weighted);
    arc.setAttribute(
      'data-fs-tip',
      `${c.weightKinds[part.kind]} ${formatExact(part.count)} × ${formatWeightFactor(part.weight)} = +${pts} (${Math.round(part.share * 100)}%)`,
    );
    if (onHoverKind) {
      arc.addEventListener('mouseenter', () => onHoverKind(part.kind));
      arc.addEventListener('mouseleave', () => onHoverKind(null));
    }
    svg.appendChild(arc);
    offset += rawLen;
  }

  const center = document.createElement('div');
  center.className = 'fs-pi-donut-center';
  const totalEl = document.createElement('span');
  totalEl.className = 'fs-pi-donut-total';
  totalEl.textContent = `+${formatScorePts(totalVal)}`;
  const unitEl = document.createElement('span');
  unitEl.className = 'fs-pi-donut-unit';
  unitEl.textContent = usePer1k ? c.xScoreUnit : c.xScoreRawUnit;
  center.append(totalEl, unitEl);

  wrap.append(svg, center);
  return wrap;
}

interface DiagnosticChip {
  icon: PiIconName;
  label: string;
  tip: string;
  tone?: 'good' | 'warn' | 'accent';
}

function buildDiagnostics(
  snapshot: PostInsightSnapshot,
  ratios: ReturnType<typeof postRatios>,
  language: UiLanguage,
): DiagnosticChip[] {
  const { insight, isSelf } = snapshot;
  const c = COPY[language];
  const chips: DiagnosticChip[] = [];

  // 优先级最高：超 48h 推荐期 / 有争议 / 冷启动试水
  if (insight.ageHours !== undefined && insight.ageHours > resolveConfig().velocityMaxAgeHours) {
    chips.push({
      icon: 'clock',
      label: c.ageExpiredShort,
      tip: c.ageExpiredTip,
      tone: 'accent',
    });
  }

  if (ratios.replyToLike !== null && ratios.replyToLike >= 1 && (insight.replies ?? 0) >= 20) {
    chips.push({
      icon: 'zap',
      label: c.diagDebateShort,
      tip: c.diagDebateTip,
      tone: 'warn',
    });
  }

  if (insight.coldStart && insight.views !== undefined && insight.coldStartRemainingMs !== null) {
    const remaining = formatDurationMs(insight.coldStartRemainingMs, language);
    chips.push({
      icon: 'sprout',
      label: c.coldStartShort(insight.views),
      tip: c.coldStartTip(insight.views, remaining),
      tone: 'good',
    });
  }

  const diag = engagementDiagnosis({
    ...(insight.views !== undefined ? { views: insight.views } : {}),
    ...(insight.likes !== undefined ? { likes: insight.likes } : {}),
    ...(insight.replies !== undefined ? { replies: insight.replies } : {}),
    ...(insight.retweets !== undefined ? { retweets: insight.retweets } : {}),
    ...(insight.quotes !== undefined ? { quotes: insight.quotes } : {}),
    ...(insight.bookmarks !== undefined ? { bookmarks: insight.bookmarks } : {}),
    forCreator: isSelf,
  });
  if (isSelf) {
    if (diag === 'strong_discussion') {
      chips.push({
        icon: 'target',
        label: c.diagStrongDiscussionShort,
        tip: c.diagStrongDiscussionTip,
        tone: 'good',
      });
    } else if (diag === 'bookmark_rich') {
      chips.push({
        icon: 'bookmark',
        label: c.diagBookmarkRichShort,
        tip: c.diagBookmarkRichTip,
        tone: 'good',
      });
    } else if (diag === 'likes_heavy') {
      chips.push({
        icon: 'lightbulb',
        label: c.diagLikesHeavyShort,
        tip: c.diagLikesHeavyTip,
      });
    } else if (diag === 'low_engagement') {
      chips.push({
        icon: 'alert',
        label: c.diagLowEngagementShort,
        tip: c.diagLowEngagementTip,
        tone: 'warn',
      });
    }
  } else {
    const opp = insight.opportunity;
    if (opp && opp.hoursLeft >= 4 && opp.remainingViews >= 3_000 && opp.score >= 80) {
      const h = formatHoursShort(opp.hoursLeft, language);
      chips.push({
        icon: 'message',
        label: c.replyOppShort(h, opp.competition),
        tip: c.replyOppTip(h, opp.competition),
        tone: 'good',
      });
    } else if (insight.velocityDetail?.trend === 'cooling') {
      chips.push({
        icon: 'trendDown',
        label: c.diagCoolingShort,
        tip: c.diagCoolingTip,
        tone: 'warn',
      });
    } else if (diag === 'low_engagement') {
      chips.push({
        icon: 'alert',
        label: c.diagLowEngagementShort,
        tip: c.diagLowEngagementTip,
        tone: 'warn',
      });
    }
  }

  return chips.slice(0, 1);
}

function resolveHeroVerdict(ctx: TabRenderContext): { text: string; tone?: 'good' | 'accent' } {
  const { snapshot, c, ratios, heroHeat } = ctx;
  const { insight, multiple } = snapshot;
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
    return {
      text: c.verdictMultiple(multStr),
      ...(tone ? { tone } : {}),
    };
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

interface TabRenderContext {
  snapshot: PostInsightSnapshot;
  language: UiLanguage;
  c: CopyPack;
  ratios: ReturnType<typeof postRatios>;
  breakdown: WeightBreakdown | null;
  viralDetail: ViralScoreBreakdown | null;
  outerVelocityLevel: VelocityLevel;
  heroHeat: HeroHeatLevel;
  audit: DetailReplyAudit | null;
  onDetail: boolean;
  onSelectTab: (tab: PostInsightTab) => void;
  onLocateVip: (postId?: string) => void;
}

/** Tab 1: 概览 — 只聚焦用户最关心的 2 件事：一眼结论主舞台 + 6 项核心计数 */
function buildOverviewTab(ctx: TabRenderContext): HTMLElement[] {
  const {
    snapshot,
    language,
    c,
    breakdown,
    viralDetail,
    outerVelocityLevel,
    heroHeat,
    onDetail,
    onSelectTab,
  } = ctx;
  const { insight, multiple, isSelf } = snapshot;
  const nodes: HTMLElement[] = [];

  // 1. 主舞台：大环形热度分 + 一句话结论 + 3 个行内核心数 + 1 条焦点标尺
  const hero = document.createElement('div');
  hero.className = 'fs-pi-hero';
  hero.setAttribute('data-fs-section', 'overview-hero');
  hero.setAttribute('data-fs-heat', heroHeat);

  if (viralDetail) {
    const ringBtn = document.createElement('button');
    ringBtn.type = 'button';
    ringBtn.className = 'fs-pi-ring-btn';
    ringBtn.setAttribute('data-fs-tip', `${c.viral} ${viralDetail.total}/100 · ${c.viralTip}`);
    ringBtn.setAttribute('aria-label', `${c.viral} ${viralDetail.total}/100`);
    ringBtn.appendChild(buildViralRingGauge(viralDetail.total, heroHeat));
    ringBtn.addEventListener('click', () => onSelectTab('algorithm'));
    hero.appendChild(ringBtn);
  } else if (breakdown) {
    hero.appendChild(buildScoreDonutChart(breakdown, c));
  }

  const main = document.createElement('div');
  main.className = 'fs-pi-hero-main';

  // 行 1：核心结论 + 跳转「算分」胶囊
  const head = document.createElement('div');
  head.className = 'fs-pi-hero-head';
  const verdict = resolveHeroVerdict(ctx);
  const verdictEl = document.createElement('span');
  verdictEl.className = verdict.tone
    ? `fs-pi-hero-verdict is-${verdict.tone}`
    : 'fs-pi-hero-verdict';
  verdictEl.textContent = verdict.text;
  head.appendChild(verdictEl);

  if (breakdown || viralDetail) {
    const drillBtn = document.createElement('button');
    drillBtn.type = 'button';
    drillBtn.className = 'fs-pi-section-link';
    if (breakdown) {
      const usePer1k = breakdown.totalPer1kViews !== null;
      const pts = formatScorePts(usePer1k ? breakdown.totalPer1kViews! : breakdown.totalWeighted);
      drillBtn.setAttribute('data-fs-tip', c.xScoreTip);
      drillBtn.append(document.createTextNode(c.boostChip(pts)), makeIcon('chevronRight', 12));
    } else {
      drillBtn.setAttribute('data-fs-tip', c.viralTip);
      drillBtn.append(document.createTextNode(c.drillBreakdown), makeIcon('chevronRight', 12));
    }
    drillBtn.addEventListener('click', () => onSelectTab('algorithm'));
    head.appendChild(drillBtn);
  }
  main.appendChild(head);

  // 行 2：最多 3 个最直观的行内数据（每小时涨 · 预计 24h · 推荐期剩余）
  const facts = document.createElement('div');
  facts.className = 'fs-pi-hero-facts';

  if (insight.velocity !== null) {
    const trend = insight.velocityDetail?.trend;
    const isVelRocket = outerVelocityLevel === 'rocket';
    const isVelHot = outerVelocityLevel === 'hot';
    const fact = document.createElement('span');
    fact.className = isVelRocket
      ? 'fs-pi-fact is-rocket'
      : isVelHot
        ? 'fs-pi-fact is-hot'
        : trend === 'accelerating'
          ? 'fs-pi-fact is-good'
          : trend === 'cooling'
            ? 'fs-pi-fact is-warn'
            : 'fs-pi-fact';
    fact.setAttribute(
      'data-fs-tip',
      trend && trend !== 'steady' ? `${c.velocityTip} · ${c.trend[trend]}` : c.velocityTip,
    );
    const strong = document.createElement('strong');
    const trendMark = trend === 'accelerating' ? ' ↑' : trend === 'cooling' ? ' ↓' : '';
    strong.textContent = `${formatVelocity(insight.velocity)}${trendMark}`;
    fact.append(makeIcon(isVelRocket || isVelHot ? 'flame' : 'zap', 13), strong);
    facts.appendChild(fact);
  }

  if (insight.projected !== null && insight.ageHours !== undefined && insight.ageHours < 24) {
    const fact = document.createElement('span');
    fact.className = 'fs-pi-fact';
    fact.setAttribute('data-fs-tip', c.projectedTip);
    const strong = document.createElement('strong');
    strong.textContent = c.projectedInline(formatCount(insight.projected, language));
    fact.append(makeIcon('trendingUp', 13), strong);
    facts.appendChild(fact);
  } else if (insight.breakoutDetail) {
    const fact = document.createElement('span');
    fact.className = insight.breakoutDetail.value >= 3 ? 'fs-pi-fact is-good' : 'fs-pi-fact';
    fact.setAttribute('data-fs-tip', c.breakoutTip);
    const reachStr = formatReach(insight.breakoutDetail.value);
    const strong = document.createElement('strong');
    strong.textContent = insight.breakoutDetail.estimated
      ? c.breakoutProjected(reachStr)
      : reachStr;
    fact.append(makeIcon('target', 13), strong);
    facts.appendChild(fact);
  }

  // 仅当下方标尺展示「比平时」时，行内补充剩余推荐期，避免与下方「推荐期」进度条重复
  if (multiple && insight.ageHours !== undefined && Number.isFinite(insight.ageHours)) {
    const maxHours = resolveConfig().velocityMaxAgeHours;
    const expired = insight.ageHours > maxHours;
    const ageLabel = formatAge(insight.ageHours, language) ?? `${insight.ageHours.toFixed(1)}h`;
    const leftText = formatHoursShort(Math.max(0, maxHours - insight.ageHours), language);
    const fact = document.createElement('span');
    fact.className = expired ? 'fs-pi-fact is-accent' : 'fs-pi-fact';
    fact.setAttribute(
      'data-fs-tip',
      expired ? c.windowTipExpired(ageLabel) : c.windowTipActive(ageLabel, leftText),
    );
    const strong = document.createElement('strong');
    strong.textContent = expired ? c.windowExpired : c.windowLeft(leftText);
    fact.append(makeIcon('clock', 13), strong);
    facts.appendChild(fact);
  }

  if (facts.childElementCount > 0) main.appendChild(facts);

  // 行 3：只保留 1 条最有信息量的视觉标尺（优先「比平时」，无基线时显示「推荐期」）
  if (multiple) {
    const multStr = `${multiple.estimated ? '~' : ''}${formatMultipleText(multiple.value)}`;
    const medStr =
      multiple.medianViews !== undefined
        ? formatCount(Math.round(multiple.medianViews), language)
        : '—';
    const fillPct = Math.max(6, Math.min(100, (multiple.value / 5) * 100));
    const isHotMultiple =
      multiple.value >= 5 || (multiple.value >= 3 && (heroHeat === 'hot' || heroHeat === 'rocket'));
    const tone: MeterTone = isHotMultiple
      ? 'accent'
      : multiple.value >= 3
        ? 'good'
        : multiple.value >= 1.5
          ? 'info'
          : 'default';
    main.appendChild(
      buildMeter({
        icon: 'barChart',
        label: c.multiple,
        valueText: multStr,
        fillPct,
        tone,
        ...(isHotMultiple
          ? { valTone: 'accent' as const }
          : multiple.value >= 3
            ? { valTone: 'good' as const }
            : {}),
        ticks: [20, 60],
        tip: c.multipleTip(medStr, multiple.sample),
        delayMs: 110,
      }),
    );
  } else if (insight.ageHours !== undefined && Number.isFinite(insight.ageHours)) {
    const maxHours = resolveConfig().velocityMaxAgeHours;
    const expired = insight.ageHours > maxHours;
    const elapsedPct = clampPct((insight.ageHours / maxHours) * 100);
    const ageLabel = formatAge(insight.ageHours, language) ?? `${insight.ageHours.toFixed(1)}h`;
    const leftText = formatHoursShort(Math.max(0, maxHours - insight.ageHours), language);
    const tone: MeterTone = expired ? 'accent' : elapsedPct >= 80 ? 'warn' : 'default';
    main.appendChild(
      buildMeter({
        icon: 'clock',
        label: c.windowLabel,
        valueText: expired ? c.windowExpired : c.windowLeft(leftText),
        fillPct: expired ? 100 : Math.max(4, elapsedPct),
        tone,
        ...(expired
          ? { valTone: 'accent' as const }
          : elapsedPct >= 80
            ? { valTone: 'warn' as const }
            : {}),
        tip: expired ? c.windowTipExpired(ageLabel) : c.windowTipActive(ageLabel, leftText),
        delayMs: 110,
      }),
    );
  }

  hero.appendChild(main);
  nodes.push(hero);

  // 2. 核心 6 项精确计数（转发 / 引用 / 回复 / 自己的点赞一键直达原生页）
  const quotesPath = safeStatusPath(insight.handle, insight.postId, '/quotes');
  const retweetsPath = safeStatusPath(insight.handle, insight.postId, '/retweets');
  const likesPath = isSelf ? safeStatusPath(insight.handle, insight.postId, '/likes') : null;
  const postPath = onDetail ? null : safeStatusPath(insight.handle, insight.postId);

  const grid = document.createElement('div');
  grid.className = 'fs-pi-grid';
  grid.append(
    makeMetricCell({
      icon: 'eye',
      label: c.views,
      value: formatExact(insight.views),
      metricKey: 'views',
      delayMs: 20,
    }),
    makeMetricCell({
      icon: 'heart',
      label: c.likes,
      value: formatExact(insight.likes),
      href: likesPath,
      linkHint: likesPath ? c.openLikes : undefined,
      metricKey: 'likes',
      delayMs: 45,
    }),
    makeMetricCell({
      icon: 'repeat',
      label: c.retweets,
      value: formatExact(insight.retweets),
      href: retweetsPath,
      linkHint: retweetsPath ? c.openRetweetsTip : undefined,
      metricKey: 'retweets',
      delayMs: 70,
    }),
    makeMetricCell({
      icon: 'quote',
      label: c.quotes,
      value: formatExact(insight.quotes),
      href: quotesPath,
      linkHint: quotesPath ? c.openQuotesTip : undefined,
      metricKey: 'quotes',
      delayMs: 95,
    }),
    makeMetricCell({
      icon: 'message',
      label: c.replies,
      value: formatExact(insight.replies),
      href: postPath,
      linkHint: postPath ? c.openPost : undefined,
      metricKey: 'replies',
      delayMs: 120,
    }),
    makeMetricCell({
      icon: 'bookmark',
      label: c.bookmarks,
      value: formatExact(insight.bookmarks),
      metricKey: 'bookmarks',
      delayMs: 145,
    }),
  );
  nodes.push(grid);

  return nodes;
}

/** Tab 2: 算分 — X 推流分环形图（双向联动高亮）+ 热度分三段容量图 */
function buildAlgorithmTab(ctx: TabRenderContext): HTMLElement[] {
  const { c, breakdown, viralDetail, heroHeat } = ctx;
  const nodes: HTMLElement[] = [];

  if (breakdown) {
    const section = document.createElement('div');
    section.className = 'fs-pi-section';
    section.setAttribute('data-fs-section', 'x-score');

    const usePer1k = breakdown.totalPer1kViews !== null;
    const sHead = document.createElement('div');
    sHead.className = 'fs-pi-section-head';
    const sLeft = document.createElement('span');
    sLeft.className = 'fs-pi-section-title';
    sLeft.setAttribute('data-fs-tip', c.xScoreTip);
    sLeft.append(
      makeIcon('pieChart', 13),
      document.createTextNode(c.xScoreLabel),
      makeHelpMark(c.xScoreTip),
    );
    const sTag = document.createElement('span');
    sTag.className = 'fs-pi-audit-summary';
    sTag.textContent = c.xScoreTag;
    sHead.append(sLeft, sTag);

    const layout = document.createElement('div');
    layout.className = 'fs-pi-donut-layout';
    const setHoverKind = (kind: WeightBreakdownKind | null): void => {
      if (kind) layout.setAttribute('data-fs-hover-kind', kind);
      else layout.removeAttribute('data-fs-hover-kind');
    };
    layout.appendChild(buildScoreDonutChart(breakdown, c, setHoverKind));

    const list = document.createElement('div');
    list.className = 'fs-pi-score-list';
    const sortedParts = breakdown.parts
      .filter((p) => p.weighted > 0)
      .toSorted((a, b) => b.weighted - a.weighted);
    for (const part of sortedParts) {
      const item = document.createElement('div');
      item.className = 'fs-pi-score-item';
      item.setAttribute('data-fs-score-kind', part.kind);
      item.addEventListener('mouseenter', () => setHoverKind(part.kind));
      item.addEventListener('mouseleave', () => setHoverKind(null));

      const left = document.createElement('span');
      left.className = 'fs-pi-score-left';
      const dot = document.createElement('span');
      dot.className = `fs-pi-dot fs-pi-seg-${part.kind}`;
      const name = document.createElement('span');
      name.className = 'fs-pi-score-name';
      name.textContent = c.weightKinds[part.kind];
      const formula = document.createElement('span');
      formula.className = 'fs-pi-score-formula';
      formula.textContent = `${formatExact(part.count)} × ${formatWeightFactor(part.weight)}`;
      left.append(dot, name, formula);

      const right = document.createElement('span');
      right.className = 'fs-pi-score-right';
      const pts = document.createElement('span');
      pts.className = 'fs-pi-score-pts';
      pts.textContent = `+${formatScorePts(usePer1k ? part.per1kViews! : part.weighted)}`;
      const share = document.createElement('span');
      share.className = 'fs-pi-score-max';
      share.textContent = `${Math.round(part.share * 100)}%`;
      right.append(pts, share);

      item.append(left, right);
      list.appendChild(item);
    }

    layout.appendChild(list);
    section.append(sHead, layout);
    nodes.push(section);
  }

  if (viralDetail) {
    const section = document.createElement('div');
    section.className = 'fs-pi-section';
    section.setAttribute('data-fs-section', 'viral-score');

    const sHead = document.createElement('div');
    sHead.className = 'fs-pi-section-head';
    const sLeft = document.createElement('span');
    sLeft.className = 'fs-pi-section-title';
    sLeft.setAttribute('data-fs-tip', c.viralTip);
    sLeft.append(makeIcon('gauge', 13), document.createTextNode(c.viral), makeHelpMark(c.viralTip));
    const sTotal = document.createElement('span');
    sTotal.className =
      heroHeat === 'hot' || heroHeat === 'rocket'
        ? 'fs-pi-score-total is-hot'
        : 'fs-pi-score-total';
    const sDenom = document.createElement('small');
    sDenom.textContent = '/ 100';
    sTotal.append(document.createTextNode(String(viralDetail.total)), sDenom);
    sHead.append(sLeft, sTotal);

    const subItems: Array<{
      key: 'views' | 'engagement' | 'breakout';
      icon: PiIconName;
      label: string;
      tip: string;
      score: number;
      max: number;
    }> = [
      {
        key: 'views',
        icon: 'eye',
        label: c.viralViews,
        tip: c.viralViewsTip,
        score: viralDetail.viewsScore,
        max: viralDetail.viewsMax,
      },
      {
        key: 'engagement',
        icon: 'activity',
        label: c.viralEngagement,
        tip: c.viralEngagementTip,
        score: viralDetail.engagementScore,
        max: viralDetail.engagementMax,
      },
      {
        key: 'breakout',
        icon: 'trendingUp',
        label: c.viralBreakout,
        tip: c.viralBreakoutTip,
        score: viralDetail.breakoutScore,
        max: viralDetail.breakoutMax,
      },
    ];

    const capBar = document.createElement('div');
    capBar.className = 'fs-pi-cap-bar';
    capBar.setAttribute('data-fs-chart', 'viral-capacity');
    for (let i = 0; i < subItems.length; i++) {
      const sub = subItems[i]!;
      const zone = document.createElement('div');
      zone.className = 'fs-pi-cap-zone';
      zone.style.flex = `${sub.max} 1 0`;
      zone.setAttribute('data-fs-tip', `${sub.tip}：+${formatScorePts(sub.score)} / ${sub.max}`);
      const fill = document.createElement('span');
      fill.className = `fs-pi-cap-fill is-${sub.key}`;
      fill.style.width = `${clampPct((sub.score / sub.max) * 100).toFixed(1)}%`;
      fill.style.setProperty('--fs-pi-delay', `${80 + i * 65}ms`);
      zone.appendChild(fill);
      capBar.appendChild(zone);
    }

    const pillarGrid = document.createElement('div');
    pillarGrid.className = 'fs-pi-pillar-grid';
    for (const sub of subItems) {
      const card = document.createElement('div');
      card.className = 'fs-pi-pillar-card';
      card.setAttribute('data-fs-viral-part', sub.key);
      card.setAttribute('data-fs-tip', sub.tip);

      const top = document.createElement('span');
      top.className = 'fs-pi-pillar-top';
      top.append(makeIcon(sub.icon, 12), document.createTextNode(sub.label));

      const nums = document.createElement('div');
      nums.className = 'fs-pi-pillar-nums';
      const pts = document.createElement('span');
      pts.className = 'fs-pi-pillar-pts';
      pts.textContent = `+${formatScorePts(sub.score)}`;
      const max = document.createElement('span');
      max.className = 'fs-pi-pillar-max';
      max.textContent = `/ ${sub.max}`;
      nums.append(pts, max);

      card.append(top, nums);
      pillarGrid.appendChild(card);
    }

    section.append(sHead, capBar, pillarGrid);
    nodes.push(section);
  }

  if (nodes.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'fs-pi-empty';
    empty.append(makeIcon('pieChart', 20), document.createTextNode(c.noScoreData));
    nodes.push(empty);
  }

  return nodes;
}

/** Tab 3: 互动 — 互动率 + 2×2 基准刻度卡 + 互动分布条 */
function buildEngagementTab(ctx: TabRenderContext): HTMLElement[] {
  const { snapshot, language, c, ratios } = ctx;
  const { insight } = snapshot;
  const nodes: HTMLElement[] = [];

  // 顶行极简总览（去掉额外卡片和重复进度条，视觉重心直接落到 2×2 基准尺）
  if (ratios.totalEngagementRate !== null || insight.engagementRate !== null) {
    const strip = document.createElement('div');
    strip.className = 'fs-pi-rate-strip';
    if (ratios.totalEngagementRate !== null) {
      const item = document.createElement('span');
      item.className =
        ratios.totalEngagementRate >= 0.02 ? 'fs-pi-rate-item is-good' : 'fs-pi-rate-item';
      item.setAttribute('data-fs-tip', c.totalEngagementTip);
      const val = document.createElement('strong');
      val.textContent = `${formatPercent(ratios.totalEngagementRate)} (${formatCount(ratios.totalEngagement, language)})`;
      item.append(makeIcon('activity', 13), document.createTextNode(c.totalEngagement), val);
      strip.appendChild(item);
    }
    if (insight.engagementRate !== null) {
      const item = document.createElement('span');
      item.className =
        insight.engagementRate >= 0.025 ? 'fs-pi-rate-item is-good' : 'fs-pi-rate-item';
      item.setAttribute('data-fs-tip', c.weightedTip);
      const val = document.createElement('strong');
      val.textContent = formatPercent(insight.engagementRate);
      item.append(makeIcon('zap', 13), document.createTextNode(c.weightedEngagement), val);
      strip.appendChild(item);
    }
    nodes.push(strip);
  }

  const benchItems: Array<{
    key: string;
    icon: PiIconName;
    label: string;
    rate: number | null;
    scaleMax: number;
    tickPct: number;
    tone: MeterTone;
    valTone?: 'good' | 'warn';
    tip: string;
  }> = [
    {
      key: 'bookmark-like',
      icon: 'bookmark',
      label: c.bookmarkToLike,
      rate: ratios.bookmarkToLike,
      scaleMax: 0.6,
      tickPct: 50,
      tone: ratios.bookmarkToLike !== null && ratios.bookmarkToLike >= 0.3 ? 'good' : 'info',
      ...(ratios.bookmarkToLike !== null && ratios.bookmarkToLike >= 0.3
        ? { valTone: 'good' as const }
        : {}),
      tip: c.bookmarkToLikeTip,
    },
    {
      key: 'repost-like',
      icon: 'repeat',
      label: c.repostToLike,
      rate: ratios.repostToLike,
      scaleMax: 0.5,
      tickPct: 40,
      tone: ratios.repostToLike !== null && ratios.repostToLike >= 0.2 ? 'good' : 'info',
      ...(ratios.repostToLike !== null && ratios.repostToLike >= 0.2
        ? { valTone: 'good' as const }
        : {}),
      tip: c.repostToLikeTip,
    },
    {
      key: 'reply-like',
      icon: 'message',
      label: c.replyToLike,
      rate: ratios.replyToLike,
      scaleMax: 1.5,
      tickPct: 66.7,
      tone:
        ratios.replyToLike !== null && ratios.replyToLike >= 1 && (insight.replies ?? 0) >= 20
          ? 'warn'
          : 'info',
      ...(ratios.replyToLike !== null && ratios.replyToLike >= 1 && (insight.replies ?? 0) >= 20
        ? { valTone: 'warn' as const }
        : {}),
      tip: c.replyToLikeTip,
    },
    {
      key: 'quote-share',
      icon: 'quote',
      label: c.quoteShare,
      rate: ratios.quoteShare,
      scaleMax: 1,
      tickPct: 30,
      tone: ratios.quoteShare !== null && ratios.quoteShare >= 0.3 ? 'ai' : 'default',
      tip: c.quoteShareTip,
    },
  ];

  const hasAnyRatio = benchItems.some((item) => item.rate !== null);
  if (hasAnyRatio) {
    const benchGrid = document.createElement('div');
    benchGrid.className = 'fs-pi-bench-grid';
    benchGrid.setAttribute('data-fs-section', 'engagement-benchmarks');
    for (let i = 0; i < benchItems.length; i++) {
      const item = benchItems[i]!;
      const card = document.createElement('div');
      card.className = 'fs-pi-bench-card';
      card.setAttribute('data-fs-ratio', item.key);
      card.appendChild(
        buildMeter({
          icon: item.icon,
          label: item.label,
          valueText: item.rate !== null ? formatPercent(item.rate) : '—',
          fillPct: item.rate !== null ? (item.rate / item.scaleMax) * 100 : 0,
          tone: item.tone,
          ...(item.valTone ? { valTone: item.valTone } : {}),
          ticks: [item.tickPct],
          tip: item.tip,
          delayMs: 110 + i * 45,
        }),
      );
      benchGrid.appendChild(card);
    }
    nodes.push(benchGrid);
  }

  const rawEntries: Array<{ key: string; label: string; count: number }> = [
    { key: 'like', label: c.likes, count: insight.likes ?? 0 },
    { key: 'bookmark', label: c.bookmarks, count: insight.bookmarks ?? 0 },
    { key: 'reply', label: c.replies, count: insight.replies ?? 0 },
    { key: 'retweet', label: c.retweets, count: insight.retweets ?? 0 },
    { key: 'quote', label: c.quotes, count: insight.quotes ?? 0 },
  ].filter((entry) => entry.count > 0);
  const rawTotal = rawEntries.reduce((sum, entry) => sum + entry.count, 0);

  if (rawTotal > 0) {
    const mixCard = document.createElement('div');
    mixCard.className = 'fs-pi-section';
    mixCard.setAttribute('data-fs-section', 'action-mix');

    const mHead = document.createElement('div');
    mHead.className = 'fs-pi-section-head';
    const mTitle = document.createElement('span');
    mTitle.className = 'fs-pi-section-title';
    mTitle.setAttribute('data-fs-tip', c.actionMixTip);
    mTitle.append(
      makeIcon('barChart', 13),
      document.createTextNode(c.actionMixTitle),
      makeHelpMark(c.actionMixTip),
    );
    const mTotal = document.createElement('span');
    mTotal.className = 'fs-pi-audit-summary';
    mTotal.textContent = formatExact(rawTotal);
    mHead.append(mTitle, mTotal);

    const bar = document.createElement('div');
    bar.className = 'fs-pi-bar';
    const legend = document.createElement('div');
    legend.className = 'fs-pi-mix-legend';

    const sortedRaw = rawEntries.toSorted((a, b) => b.count - a.count);
    for (let i = 0; i < sortedRaw.length; i++) {
      const entry = sortedRaw[i]!;
      const share = entry.count / rawTotal;
      const seg = document.createElement('span');
      seg.className = `fs-pi-bar-seg fs-pi-seg-${entry.key}`;
      seg.style.width = `${Math.max(3, share * 100).toFixed(1)}%`;
      seg.style.setProperty('--fs-pi-delay', `${170 + i * 40}ms`);
      seg.setAttribute(
        'data-fs-tip',
        `${entry.label} ${formatExact(entry.count)} (${Math.round(share * 100)}%)`,
      );
      bar.appendChild(seg);

      const item = document.createElement('span');
      item.className = 'fs-pi-mix-item';
      const dot = document.createElement('span');
      dot.className = `fs-pi-dot fs-pi-seg-${entry.key}`;
      item.append(dot, document.createTextNode(`${entry.label} ${Math.round(share * 100)}%`));
      legend.appendChild(item);
    }

    mixCard.append(mHead, bar, legend);
    nodes.push(mixCard);
  }

  if (nodes.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'fs-pi-empty';
    empty.append(makeIcon('activity', 20), document.createTextNode(c.noRatioData));
    nodes.push(empty);
  }

  return nodes;
}

/** Tab 4: 评论（仅详情页）— 评论区健康度堆叠图 + 高粉回复点击直达 */
function buildRepliesTab(ctx: TabRenderContext): HTMLElement[] {
  const { c, audit, onLocateVip } = ctx;
  if (!audit) return [];

  const nodes: HTMLElement[] = [];

  const healthCard = document.createElement('div');
  healthCard.className = 'fs-pi-section';
  healthCard.setAttribute('data-fs-section', 'replies-audit');

  const head = document.createElement('div');
  head.className = 'fs-pi-section-head';
  const title = document.createElement('span');
  title.className = 'fs-pi-section-title';
  title.append(makeIcon('shield', 13), document.createTextNode(c.repliesTitle));
  const summary = document.createElement('span');
  summary.className = 'fs-pi-audit-summary';
  summary.textContent = c.repliesSummary(audit.loadedReplies, audit.spamCount, audit.aiCount);
  head.append(title, summary);

  const normalCount = Math.max(0, audit.loadedReplies - audit.spamCount - audit.aiCount);
  const segSum = Math.max(1, normalCount + audit.spamCount + audit.aiCount);
  const healthSegs: Array<{ key: 'normal' | 'spam' | 'ai'; label: string; count: number }> = [
    { key: 'normal', label: c.repliesNormal, count: normalCount },
    { key: 'spam', label: c.repliesSpam, count: audit.spamCount },
    { key: 'ai', label: c.repliesAi, count: audit.aiCount },
  ];

  const bar = document.createElement('div');
  bar.className = 'fs-pi-bar is-thick';
  bar.setAttribute('data-fs-chart', 'reply-health');
  let i = 0;
  for (const seg of healthSegs) {
    if (seg.count <= 0) continue;
    const part = document.createElement('span');
    part.className = `fs-pi-bar-seg fs-pi-seg-${seg.key}`;
    part.style.width = `${Math.max(4, (seg.count / segSum) * 100).toFixed(1)}%`;
    part.style.setProperty('--fs-pi-delay', `${70 + i * 55}ms`);
    part.setAttribute(
      'data-fs-tip',
      `${seg.label} ${seg.count} 条 (${Math.round((seg.count / segSum) * 100)}%)`,
    );
    bar.appendChild(part);
    i += 1;
  }

  const legend = document.createElement('div');
  legend.className = 'fs-pi-health-legend';
  for (const seg of healthSegs) {
    const box = document.createElement('div');
    box.className = 'fs-pi-health-stat';
    const left = document.createElement('span');
    left.className = 'fs-pi-health-left';
    const dot = document.createElement('span');
    dot.className = `fs-pi-dot fs-pi-seg-${seg.key}`;
    left.append(dot, document.createTextNode(seg.label));
    const num = document.createElement('span');
    num.className = 'fs-pi-health-num';
    num.textContent = String(seg.count);
    box.append(left, num);
    legend.appendChild(box);
  }

  healthCard.append(head, bar, legend);
  nodes.push(healthCard);

  if (audit.topRepliers.length > 0) {
    const vipCard = document.createElement('div');
    vipCard.className = 'fs-pi-section';
    const vHead = document.createElement('div');
    vHead.className = 'fs-pi-section-head';
    const vTitle = document.createElement('span');
    vTitle.className = 'fs-pi-section-title';
    vTitle.append(makeIcon('users', 13), document.createTextNode(c.vipTitle));
    const vHint = document.createElement('span');
    vHint.className = 'fs-pi-audit-summary';
    vHint.textContent = c.vipHint;
    vHead.append(vTitle, vHint);

    const vipRow = document.createElement('div');
    vipRow.className = 'fs-pi-vips';
    for (const vip of audit.topRepliers) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'fs-pi-vip-chip';
      chip.append(
        document.createTextNode(`@${vip.handle} · ${compact(vip.followers)}`),
        makeIcon('arrowUpRight', 12),
      );
      chip.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        onLocateVip(vip.postId);
      });
      vipRow.appendChild(chip);
    }

    vipCard.append(vHead, vipRow);
    nodes.push(vipCard);
  }

  return nodes;
}

async function defaultCopyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

function renderCopyButtonLabel(
  btn: HTMLButtonElement,
  state: 'idle' | 'copied' | 'failed',
  language: UiLanguage,
): void {
  const copyCopy = COPY[language];
  btn.replaceChildren(
    makeIcon(state === 'copied' ? 'check' : 'copy', 12),
    document.createTextNode(
      state === 'copied'
        ? copyCopy.copied
        : state === 'failed'
          ? copyCopy.copyFailed
          : copyCopy.copyData,
    ),
  );
}

function measureAndMoveIndicator(
  tabList: HTMLElement,
  indicator: HTMLElement,
  activeTab: PostInsightTab,
  instant: boolean,
): void {
  const buttons = [...tabList.querySelectorAll<HTMLButtonElement>('.fs-pi-tab')];
  const idx = buttons.findIndex((b) => b.getAttribute('data-fs-tab') === activeTab);
  const activeBtn = idx >= 0 ? buttons[idx]! : buttons[0];
  if (!activeBtn) return;

  const apply = (): void => {
    const left = activeBtn.offsetLeft;
    const width = activeBtn.offsetWidth;
    if (width > 0) {
      indicator.style.width = `${width}px`;
      indicator.style.transform = `translateX(${left}px)`;
    } else if (buttons.length > 0) {
      const pct = 100 / buttons.length;
      indicator.style.width = `calc(${pct.toFixed(3)}% - 4px)`;
      indicator.style.transform = `translateX(calc(${idx * 100}% + ${3 + idx * 3}px))`;
    }
  };

  if (instant) {
    indicator.style.transition = 'none';
    apply();
    // 强制一帧后恢复平滑过渡，确保后续切换有滑动感
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        apply();
        requestAnimationFrame(() => {
          indicator.style.transition = '';
        });
      });
    } else {
      indicator.style.transition = '';
    }
    return;
  }

  indicator.style.transition = '';
  apply();
}

interface PopoverShell {
  panel: HTMLElement;
  titleEl: HTMLElement;
  metaEl: HTMLElement;
  notesWrapEl: HTMLElement;
  tabListEl: HTMLElement;
  tabIndicatorEl: HTMLElement;
  stageEl: HTMLElement;
  footNoteEl: HTMLElement;
  copyBtnEl: HTMLButtonElement;
  tabKeysSig: string;
}

export function createPostInsightPopover(deps: PostInsightDeps): PostInsightController {
  const copyText = deps.copyText ?? defaultCopyText;
  const locatePost = deps.locatePost ?? scrollToPost;

  let shell: PopoverShell | null = null;
  let exitingEl: HTMLElement | null = null;
  let exitTimer: number | undefined;
  let heightTimer: number | undefined;
  let tipEl: HTMLElement | null = null;
  let tipTarget: Element | null = null;
  let activePostId: string | null = null;
  let activeAnchor: Element | null = null;
  let activeTab: PostInsightTab = 'overview';
  let onOutsideDown: ((event: MouseEvent) => void) | null = null;
  let onKeyDown: ((event: KeyboardEvent) => void) | null = null;
  let copyTimer: number | undefined;
  let copyFeedback: 'idle' | 'copied' | 'failed' = 'idle';

  function hideTip(): void {
    tipTarget = null;
    tipEl?.remove();
    tipEl = null;
  }

  function showTip(anchor: Element, text: string): void {
    if (!text) return;
    tipTarget = anchor;
    if (!tipEl || !tipEl.isConnected) {
      tipEl = document.createElement('div');
      tipEl.className = 'fs-pi-tip';
      tipEl.setAttribute('role', 'tooltip');
      document.body.appendChild(tipEl);
    }
    tipEl.textContent = text;
    const rect = anchor.getBoundingClientRect();
    const w = tipEl.offsetWidth || 180;
    const h = tipEl.offsetHeight || 34;
    let top = rect.top - h - 6;
    if (top < 8) top = rect.bottom + 6;
    const left = Math.min(
      Math.max(8, rect.left + rect.width / 2 - w / 2),
      window.innerWidth - w - 8,
    );
    tipEl.style.top = `${Math.round(top)}px`;
    tipEl.style.left = `${Math.round(left)}px`;
  }

  function clearTimers(): void {
    if (copyTimer !== undefined) {
      window.clearTimeout(copyTimer);
      copyTimer = undefined;
    }
    if (heightTimer !== undefined) {
      window.clearTimeout(heightTimer);
      heightTimer = undefined;
    }
  }

  function clearExiting(): void {
    if (exitTimer !== undefined) {
      window.clearTimeout(exitTimer);
      exitTimer = undefined;
    }
    exitingEl?.remove();
    exitingEl = null;
  }

  function closeWithMode(animateOut: boolean): void {
    clearTimers();
    hideTip();
    copyFeedback = 'idle';
    if (onOutsideDown) {
      document.removeEventListener('mousedown', onOutsideDown, true);
      onOutsideDown = null;
    }
    if (onKeyDown) {
      document.removeEventListener('keydown', onKeyDown, true);
      onKeyDown = null;
    }
    const closingPanel = shell?.panel ?? null;
    shell = null;
    activePostId = null;
    activeAnchor = null;

    clearExiting();
    if (!closingPanel) return;
    if (!animateOut) {
      closingPanel.remove();
      return;
    }
    // 立刻撤除主类名确保 isOpen/DOM 查询同步归零，仅保留退场动画壳 140ms 后清理
    closingPanel.classList.remove(POST_INSIGHT_POPOVER_CLASS);
    closingPanel.classList.add(POST_INSIGHT_EXIT_CLASS);
    closingPanel.removeAttribute('role');
    exitingEl = closingPanel;
    exitTimer = window.setTimeout(() => {
      clearExiting();
    }, EXIT_ANIM_MS);
  }

  function close(): void {
    closeWithMode(true);
  }

  function dispose(): void {
    closeWithMode(false);
  }

  function syncTabs(
    currentShell: PopoverShell,
    c: CopyPack,
    audit: DetailReplyAudit | null,
    instantIndicator: boolean,
  ): void {
    const tabItems: Array<{
      id: PostInsightTab;
      icon: PiIconName;
      label: string;
      badge?: number;
      badgeWarn?: boolean;
    }> = [
      { id: 'overview', icon: 'layoutGrid', label: c.tabOverview },
      { id: 'algorithm', icon: 'pieChart', label: c.tabAlgorithm },
      { id: 'engagement', icon: 'activity', label: c.tabEngagement },
    ];
    if (audit) {
      tabItems.push({
        id: 'replies',
        icon: 'shield',
        label: c.tabReplies,
        badge: audit.loadedReplies,
        badgeWarn: audit.spamCount + audit.aiCount > 0,
      });
    }

    const sig = tabItems
      .map((t) => `${t.id}:${t.label}:${t.badge ?? ''}:${t.badgeWarn ? 1 : 0}`)
      .join('|');
    const rebuilt = sig !== currentShell.tabKeysSig;

    if (rebuilt) {
      currentShell.tabKeysSig = sig;
      currentShell.tabListEl.replaceChildren(currentShell.tabIndicatorEl);
      for (let idx = 0; idx < tabItems.length; idx++) {
        const tab = tabItems[idx]!;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fs-pi-tab';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('data-fs-tab', tab.id);
        btn.append(makeIcon(tab.icon, 13), document.createTextNode(tab.label));
        if (tab.badge !== undefined) {
          const badge = document.createElement('span');
          badge.className = tab.badgeWarn ? 'fs-pi-tab-badge is-warn' : 'fs-pi-tab-badge';
          badge.textContent = String(tab.badge);
          btn.appendChild(badge);
        }
        btn.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (tab.id !== activeTab) switchTab(tab.id);
        });
        btn.addEventListener('keydown', (event) => {
          if (
            event.key !== 'ArrowRight' &&
            event.key !== 'ArrowLeft' &&
            event.key !== 'Home' &&
            event.key !== 'End'
          ) {
            return;
          }
          event.preventDefault();
          const currentBtns = [
            ...currentShell.tabListEl.querySelectorAll<HTMLButtonElement>('.fs-pi-tab'),
          ];
          const curIdx = currentBtns.findIndex((b) => b.getAttribute('data-fs-tab') === activeTab);
          const nextIdx =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? currentBtns.length - 1
                : (curIdx + (event.key === 'ArrowRight' ? 1 : -1) + currentBtns.length) %
                  currentBtns.length;
          const nextTab = currentBtns[nextIdx]?.getAttribute('data-fs-tab') as
            | PostInsightTab
            | undefined;
          if (nextTab) switchTab(nextTab, true);
        });
        currentShell.tabListEl.appendChild(btn);
      }
    }

    for (const btn of currentShell.tabListEl.querySelectorAll<HTMLButtonElement>('.fs-pi-tab')) {
      const selected = btn.getAttribute('data-fs-tab') === activeTab;
      btn.setAttribute('aria-selected', String(selected));
      btn.tabIndex = selected ? 0 : -1;
    }

    measureAndMoveIndicator(
      currentShell.tabListEl,
      currentShell.tabIndicatorEl,
      activeTab,
      instantIndicator || rebuilt,
    );
  }

  function updateShell(
    currentShell: PopoverShell,
    snapshot: PostInsightSnapshot,
    mode: 'open' | 'refresh' | 'tab-left' | 'tab-right',
  ): void {
    const language = deps.getLanguage();
    const c = COPY[language];
    const { insight, author, isSelf } = snapshot;
    const ratios = postRatios(insight);
    const breakdown = engagementWeightBreakdown(insight);
    const viralDetail = computeViralBreakdown(snapshot);
    const outerVelocityLevel = resolveOuterVelocityLevel(snapshot);
    const heroHeat = resolveHeroHeat(outerVelocityLevel, viralDetail, snapshot.multiple);
    const audit = collectDetailReplyAudit(insight.postId, deps.getAuthor);
    const onDetail = isOnPostDetailPage(insight.postId);

    if (activeTab === 'replies' && !audit) activeTab = 'overview';

    // 1. 更新持久顶栏
    currentShell.titleEl.textContent = isSelf ? c.selfTitle : c.title;

    const metaParts: string[] = [`@${insight.handle}`];
    if (author?.followers !== undefined) {
      metaParts.push(c.followersShort(formatCount(author.followers, language)));
    }
    const ageText = formatAge(insight.ageHours, language);
    if (ageText) metaParts.push(ageText);
    currentShell.metaEl.textContent = metaParts.join(' · ');

    const diagnostics = buildDiagnostics(snapshot, ratios, language);
    currentShell.notesWrapEl.replaceChildren();
    for (const chip of diagnostics) {
      const item = document.createElement('span');
      item.className = chip.tone ? `fs-pi-note is-${chip.tone}` : 'fs-pi-note';
      item.setAttribute('data-fs-tip', chip.tip);
      item.setAttribute('aria-label', chip.tip);
      item.append(makeIcon(chip.icon, 12), document.createTextNode(chip.label));
      currentShell.notesWrapEl.appendChild(item);
    }

    // 2. 更新持久 Tab 栏与滑块位置
    syncTabs(currentShell, c, audit, mode === 'open');

    // 3. 更新内容舞台（切换 Tab 时平滑过渡高度 + 方向滑入；实时刷新静默原地更新）
    const stage = currentShell.stageEl;
    const prevHeight = mode === 'tab-left' || mode === 'tab-right' ? stage.offsetHeight : 0;

    const body = document.createElement('div');
    const enterClass =
      mode === 'open'
        ? 'fs-pi-body is-anim is-enter-fade'
        : mode === 'tab-right'
          ? 'fs-pi-body is-anim is-enter-right'
          : mode === 'tab-left'
            ? 'fs-pi-body is-anim is-enter-left'
            : 'fs-pi-body';
    body.className = enterClass;
    body.setAttribute('role', 'tabpanel');
    body.setAttribute('data-fs-panel', activeTab);

    const ctx: TabRenderContext = {
      snapshot,
      language,
      c,
      ratios,
      breakdown,
      viralDetail,
      outerVelocityLevel,
      heroHeat,
      audit,
      onDetail,
      onSelectTab: (tab) => switchTab(tab),
      onLocateVip: (postId) => {
        if (postId) locatePost(postId);
        close();
      },
    };

    const panelNodes =
      activeTab === 'overview'
        ? buildOverviewTab(ctx)
        : activeTab === 'algorithm'
          ? buildAlgorithmTab(ctx)
          : activeTab === 'engagement'
            ? buildEngagementTab(ctx)
            : buildRepliesTab(ctx);
    body.append(...panelNodes);

    if (prevHeight > 0) {
      if (heightTimer !== undefined) {
        window.clearTimeout(heightTimer);
        heightTimer = undefined;
      }
      stage.style.height = `${prevHeight}px`;
      stage.replaceChildren(body);
      const nextHeight = body.offsetHeight;
      if (nextHeight > 0 && nextHeight !== prevHeight) {
        void stage.offsetHeight;
        stage.style.height = `${nextHeight}px`;
        heightTimer = window.setTimeout(() => {
          stage.style.height = '';
          heightTimer = undefined;
        }, 280);
      } else {
        stage.style.height = '';
      }
    } else {
      stage.replaceChildren(body);
    }

    // 4. 更新持久底栏文案与按钮状态
    const vDetail = insight.velocityDetail;
    if (vDetail?.source === 'measured' && vDetail.gapMs !== null && vDetail.deltaViews !== null) {
      const mins = Math.max(1, Math.round(vDetail.gapMs / 60_000));
      const delta = formatCount(vDetail.deltaViews, language);
      currentShell.footNoteEl.textContent = c.footMeasured(mins, delta);
      currentShell.footNoteEl.setAttribute('data-fs-tip', c.footMeasuredTip(mins, delta));
    } else {
      currentShell.footNoteEl.textContent = c.footLive;
      currentShell.footNoteEl.setAttribute('data-fs-tip', c.footLiveTip);
    }
    renderCopyButtonLabel(currentShell.copyBtnEl, copyFeedback, language);
  }

  function switchTab(nextTab: PostInsightTab, focusButton = false): void {
    if (!shell || !activePostId) return;
    hideTip();
    const prevIdx = TAB_ORDER.indexOf(activeTab);
    const nextIdx = TAB_ORDER.indexOf(nextTab);
    const dir = nextIdx >= prevIdx ? 'tab-right' : 'tab-left';
    activeTab = nextTab;
    const latest = deps.getSnapshot(activePostId);
    if (!latest) return;
    updateShell(shell, latest, dir);
    if (focusButton) {
      shell.tabListEl
        .querySelector<HTMLButtonElement>(`.fs-pi-tab[data-fs-tab="${nextTab}"]`)
        ?.focus();
    }
  }

  function buildShell(snapshot: PostInsightSnapshot): PopoverShell {
    const language = deps.getLanguage();
    const c = COPY[language];
    const { insight } = snapshot;

    const panel = document.createElement('div');
    panel.className = POST_INSIGHT_POPOVER_CLASS;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', c.title);
    panel.addEventListener('click', (event) => {
      event.stopPropagation();
    });

    const onTipOver = (event: Event): void => {
      const target = event.target instanceof Element ? event.target.closest('[data-fs-tip]') : null;
      if (!target || !panel.contains(target)) {
        if (tipTarget) hideTip();
        return;
      }
      if (target === tipTarget) return;
      const tip = target.getAttribute('data-fs-tip');
      if (tip) showTip(target, tip);
    };
    const onTipOut = (event: MouseEvent): void => {
      const next =
        event.relatedTarget instanceof Element
          ? event.relatedTarget.closest('[data-fs-tip]')
          : null;
      if (!next || next !== tipTarget) hideTip();
    };
    panel.addEventListener('mouseover', onTipOver);
    panel.addEventListener('focusin', onTipOver);
    panel.addEventListener('mouseout', onTipOut);
    panel.addEventListener('focusout', hideTip);
    panel.addEventListener('mouseleave', hideTip);

    // 1. 持久顶栏
    const head = document.createElement('div');
    head.className = 'fs-pi-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'fs-pi-title-wrap';
    const titleRow = document.createElement('div');
    titleRow.className = 'fs-pi-title-row';
    const titleEl = document.createElement('span');
    titleEl.className = 'fs-pi-title';
    titleRow.append(titleEl);

    const metaEl = document.createElement('div');
    metaEl.className = 'fs-pi-meta';
    titleWrap.append(titleRow, metaEl);

    const headRight = document.createElement('div');
    headRight.className = 'fs-pi-head-right';
    const notesWrapEl = document.createElement('div');
    notesWrapEl.className = 'fs-pi-notes';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fs-pi-close';
    closeBtn.setAttribute('aria-label', c.close);
    closeBtn.setAttribute('data-fs-tip', c.close);
    closeBtn.appendChild(makeIcon('close', 14));
    closeBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      close();
    });
    headRight.append(notesWrapEl, closeBtn);
    head.append(titleWrap, headRight);
    panel.appendChild(head);

    // 2. 持久分段 Tab 导航条 + 滑动指示器
    const tabsWrap = document.createElement('div');
    tabsWrap.className = 'fs-pi-tabs-wrap';
    const tabListEl = document.createElement('div');
    tabListEl.className = 'fs-pi-tabs';
    tabListEl.setAttribute('role', 'tablist');
    tabListEl.setAttribute('aria-label', c.tabListLabel);
    const tabIndicatorEl = document.createElement('span');
    tabIndicatorEl.className = 'fs-pi-tab-indicator';
    tabIndicatorEl.setAttribute('aria-hidden', 'true');
    tabListEl.appendChild(tabIndicatorEl);
    tabsWrap.appendChild(tabListEl);
    panel.appendChild(tabsWrap);

    // 3. 持久内容舞台
    const stageEl = document.createElement('div');
    stageEl.className = 'fs-pi-stage';
    panel.appendChild(stageEl);

    // 4. 持久底栏（极简：左实测增速，右仅保留主复制按钮，避免与上方 6 格跳转重复）
    const foot = document.createElement('div');
    foot.className = 'fs-pi-foot';
    const footNoteEl = document.createElement('span');
    footNoteEl.className = 'fs-pi-foot-note';

    const actions = document.createElement('div');
    actions.className = 'fs-pi-foot-actions';

    const copyBtnEl = document.createElement('button');
    copyBtnEl.type = 'button';
    copyBtnEl.className = 'fs-pi-btn fs-pi-btn-primary';
    copyBtnEl.setAttribute('data-fs-tip', c.copyDataTip);
    copyBtnEl.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const postId = activePostId ?? insight.postId;
      const latest = deps.getSnapshot(postId) ?? snapshot;
      const latestAudit = collectDetailReplyAudit(latest.insight.postId, deps.getAuthor);
      const md = formatPostInsightMarkdown(latest, deps.getLanguage(), latestAudit);
      void copyText(md)
        .then(() => {
          copyFeedback = 'copied';
          renderCopyButtonLabel(copyBtnEl, 'copied', deps.getLanguage());
          if (copyTimer !== undefined) window.clearTimeout(copyTimer);
          copyTimer = window.setTimeout(() => {
            copyFeedback = 'idle';
            if (copyBtnEl.isConnected) renderCopyButtonLabel(copyBtnEl, 'idle', deps.getLanguage());
          }, COPY_RESET_MS);
        })
        .catch(() => {
          copyFeedback = 'failed';
          renderCopyButtonLabel(copyBtnEl, 'failed', deps.getLanguage());
          if (copyTimer !== undefined) window.clearTimeout(copyTimer);
          copyTimer = window.setTimeout(() => {
            copyFeedback = 'idle';
            if (copyBtnEl.isConnected) renderCopyButtonLabel(copyBtnEl, 'idle', deps.getLanguage());
          }, COPY_RESET_MS);
        });
    });
    actions.appendChild(copyBtnEl);

    foot.append(footNoteEl, actions);
    panel.appendChild(foot);

    return {
      panel,
      titleEl,
      metaEl,
      notesWrapEl,
      tabListEl,
      tabIndicatorEl,
      stageEl,
      footNoteEl,
      copyBtnEl,
      tabKeysSig: '',
    };
  }

  function open(request: PostInsightOpenRequest): void {
    const snapshot = deps.getSnapshot(request.postId);
    if (!snapshot) {
      closeWithMode(false);
      return;
    }
    const samePost = activePostId === request.postId;
    closeWithMode(false);
    ensurePostInsightStyles();
    activePostId = request.postId;
    activeAnchor = request.anchor ?? null;
    if (!samePost) activeTab = 'overview';

    const built = buildShell(snapshot);
    shell = built;
    document.body.appendChild(built.panel);
    updateShell(built, snapshot, 'open');
    positionPopover(built.panel, activeAnchor);
    // 面板挂载并确定宽度后立刻校准一次滑块像素位置
    measureAndMoveIndicator(built.tabListEl, built.tabIndicatorEl, activeTab, true);

    onOutsideDown = (event: MouseEvent): void => {
      const target = event.target instanceof Node ? event.target : null;
      if (!target || !shell) return;
      if (shell.panel.contains(target)) return;
      if (activeAnchor?.isConnected && activeAnchor.contains(target)) return;
      close();
    };
    onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        close();
      }
    };
    document.addEventListener('mousedown', onOutsideDown, true);
    document.addEventListener('keydown', onKeyDown, true);
  }

  function refresh(): void {
    if (!shell || !activePostId) return;
    const snapshot = deps.getSnapshot(activePostId);
    if (!snapshot) return;
    updateShell(shell, snapshot, 'refresh');
  }

  return {
    open,
    refresh,
    close,
    isOpen: () => Boolean(shell?.panel.isConnected),
    openPostId: () => (shell?.panel.isConnected ? activePostId : null),
    dispose,
  };
}
