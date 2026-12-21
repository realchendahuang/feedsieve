/**
 * 单帖实时数据洞察浮层（按需懒加载模块：chunks/lazy-post-insight.js）。
 *
 * 严格对齐 Tone UI v1.3（TN-BRAND-111）：
 * - 极简通透主舞台：纯净纸白（Light）/ 深邃烟熏墨黑（Dark），零嵌套灰卡与冗余图标，仅以 1px hairline 与克制留白分层；
 * - 顶部零轨道液态玻璃 Tab：共用 `tone-liquid-pill-core` 250Hz 离线双弹簧 WAAPI 物理引擎、`superellipse(1.06)` 胶囊几何、
 *   148° 菲涅耳折射边、108° 棱镜焦散扫光、`pointerdown` 0ms 抢跑、原位浮起与横向拖拽滑选；
 * - 概览：纤细 4px 热度分环 + 一句话结论 + 行内核心事实 + 4px 极简进度条 + 6 项纯排版精确计数；
 * - 算分 / 互动 / 评论：纯 SVG 图表与扁平 hairline 分栏，实时刷新原地更新不闪屏，零额外 X 请求。
 */
import {
  accountTier,
  engagementWeightBreakdown,
  postRatios,
  resolveConfig,
  type VelocityLevel,
  type ViralScoreBreakdown,
  type WeightBreakdown,
  type WeightBreakdownKind,
} from '@feedsieve/metrics';
import { extractTweetIdentity, tweetSelectors } from '@feedsieve/x-adapter';
import {
  HEIGHT_SPRING,
  interpolateFlightAt,
  launchCausticSheen,
  LEAD_SPRING,
  prefersReducedMotion,
  pulseDestinationLabel,
  rubberBandOffset,
  setDataFlag,
  solveLiquidFlight,
  TRAIL_SPRING,
  type PillFlightState,
  type PillKinematics,
  type PillSlotRect,
} from '../../components/ui/tone-liquid-pill-core';
import { MARK_ATTRIBUTE } from '../content/page-state';
import { CONTENT_TONE_TOKENS_CSS, CONTENT_Z_INDEX } from '../content/tone-tokens';
import type { UiLanguage } from '../platform/i18n';
import { compact, formatCount, formatMultipleText, formatReach, formatVelocity } from './format';
import { scrollToPost } from './locate';
import {
  buildInsightCardFilename,
  clampPct,
  computeViralBreakdown,
  copyInsightCardImage,
  detectInsightCardTheme,
  downloadInsightCardPng,
  formatAge,
  formatExact,
  formatHoursShort,
  formatPercent,
  formatScorePts,
  formatWeightFactor,
  PI_ICON_PATHS,
  renderPostInsightCardBlob,
  resolveHeroHeat,
  resolveOuterVelocityLevel,
  safeStatusPath,
  type HeroHeatLevel,
  type PiIconName,
} from './post-insight-card';
import type {
  DetailReplyAudit,
  DetailReplyVip,
  PostInsightController,
  PostInsightDeps,
  PostInsightOpenRequest,
  PostInsightSnapshot,
} from './post-insight-loader';
import type { AuthorEntry } from './tweet-stats';

export type { DetailReplyAudit, DetailReplyVip };

export const POST_INSIGHT_POPOVER_CLASS = 'fs-post-insight';
const POST_INSIGHT_EXIT_CLASS = 'fs-pi-exiting';
const POST_INSIGHT_STYLE_ID = 'feedsieve-post-insight-styles';
const SVG_NS = 'http://www.w3.org/2000/svg';

type PostInsightTab = 'overview' | 'algorithm' | 'engagement' | 'replies';

const TAB_ORDER: readonly PostInsightTab[] = ['overview', 'algorithm', 'engagement', 'replies'];

const POST_INSIGHT_CSS = `
  ${CONTENT_TONE_TOKENS_CSS}
  .${POST_INSIGHT_POPOVER_CLASS},
  .${POST_INSIGHT_EXIT_CLASS} {
    --fs-pi-bg: rgba(255, 255, 255, 0.96);
    --fs-pi-shell-border: rgba(9, 9, 11, 0.08);
    --fs-pi-hairline: rgba(9, 9, 11, 0.07);
    --fs-pi-surface: var(--fs-tone-surface);
    --fs-pi-subtle: var(--fs-tone-subtle);
    --fs-pi-recessed: var(--fs-tone-recessed);
    --fs-pi-hover: rgba(9, 9, 11, 0.04);
    --fs-pi-ink: var(--fs-tone-ink);
    --fs-pi-ink-secondary: var(--fs-tone-ink-secondary);
    --fs-pi-ink-muted: var(--fs-tone-ink-muted);
    --fs-pi-ink-faint: var(--fs-tone-ink-faint);
    --fs-pi-border: var(--fs-tone-border);
    --fs-pi-border-subtle: var(--fs-pi-hairline);
    --fs-pi-border-strong: var(--fs-tone-border-strong);
    --fs-pi-primary: var(--fs-tone-primary);
    --fs-pi-primary-hover: var(--fs-tone-primary-hover);
    --fs-pi-on-primary: var(--fs-tone-on-primary);
    --fs-pi-accent: var(--fs-tone-accent);
    --fs-pi-accent-ink: var(--fs-tone-accent-ink);
    --fs-pi-accent-soft: var(--fs-tone-accent-soft);
    --fs-pi-accent-border: var(--fs-tone-accent-border);
    --fs-pi-chart-warm: var(--fs-tone-blaze);
    --fs-pi-chart-sky: var(--fs-tone-warning);
    --fs-pi-chart-slate: var(--fs-tone-ink-faint);
    --fs-pi-danger: var(--fs-tone-danger);
    --fs-pi-danger-ink: var(--fs-tone-danger-ink);
    --fs-pi-danger-soft: var(--fs-tone-danger-soft);
    --fs-pi-on-danger: var(--fs-tone-ink-on-danger);
    --fs-pi-ring-hot: var(--fs-tone-blaze);
    --fs-pi-ring-rocket: var(--fs-tone-danger);
    --fs-pi-meter-hot: linear-gradient(90deg, var(--fs-tone-blaze), var(--fs-tone-danger));
    --fs-pi-success: var(--fs-tone-success);
    --fs-pi-success-ink: var(--fs-tone-success-ink);
    --fs-pi-warning: var(--fs-tone-blaze);
    --fs-pi-warning-ink: var(--fs-tone-blaze-ink);
    --fs-pi-info: var(--fs-tone-accent);
    --fs-pi-ai: var(--fs-tone-ai);
    --fs-pi-track: rgba(9, 9, 11, 0.08);
    --fs-pi-tick: rgba(9, 9, 11, 0.28);
    /* Tone UI v1.3 液态玻璃胶囊光学层（Light） */
    --fs-pi-pill-bg: rgba(255, 255, 255, 0.62);
    --fs-pi-pill-active-bg: rgba(255, 255, 255, 0.48);
    --fs-pi-pill-fill: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.72) 0%,
      rgba(255, 255, 255, 0.16) 44%,
      rgba(255, 255, 255, 0.04) 74%,
      rgba(255, 255, 255, 0.28) 100%
    );
    --fs-pi-pill-border: rgba(9, 9, 11, 0.085);
    --fs-pi-pill-shadow:
      0 3px 12px -3px rgba(9, 9, 11, 0.09),
      0 1px 2px rgba(9, 9, 11, 0.045),
      inset 0 1px 0.75px rgba(255, 255, 255, 0.96),
      inset 0 -1px 1.25px rgba(9, 9, 11, 0.055);
    --fs-pi-pill-active-shadow:
      0 14px 30px -6px rgba(9, 9, 11, 0.16),
      0 3px 8px -2px rgba(9, 9, 11, 0.07),
      inset 0 1.25px 1px rgba(255, 255, 255, 0.98),
      inset 0 -1.25px 1.75px rgba(9, 9, 11, 0.075);
    --fs-pi-pill-blur: 10px;
    --fs-pi-pill-saturate: 195%;
    --fs-pi-pill-brightness: 1.02;
    --fs-pi-pill-specular: rgba(255, 255, 255, 0.98);
    --fs-pi-pill-specular-mid: rgba(255, 255, 255, 0.22);
    --fs-pi-pill-rim-edge: rgba(9, 9, 11, 0.07);
    --fs-pi-pill-specular-bottom: rgba(255, 255, 255, 0.78);
    --fs-pi-shadow-shell:
      0 20px 44px -12px rgba(9, 9, 11, 0.14),
      0 4px 12px -2px rgba(9, 9, 11, 0.06);
    --fs-pi-focus: var(--fs-tone-focus);
    --fs-pi-z-popover: var(--fs-z-popover, ${CONTENT_Z_INDEX.popover});
    --fs-pi-ease: var(--fs-tone-ease, cubic-bezier(0.23, 1, 0.32, 1));
    --fs-pi-ease-exit: var(--fs-tone-ease-exit, cubic-bezier(0.4, 0, 1, 1));
    --fs-pi-ease-out: cubic-bezier(0.16, 1, 0.3, 1);
    --fs-pi-ease-spring: cubic-bezier(0.22, 1.03, 0.36, 1);
    --fs-pi-sans: var(--fs-tone-sans);

    position: fixed;
    z-index: var(--fs-pi-z-popover);
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    max-height: min(92vh, 640px);
    overflow: hidden;
    border: 1px solid var(--fs-pi-shell-border);
    border-radius: var(--fs-tone-radius-lg, 16px);
    corner-shape: var(--fs-tone-corner, superellipse(1.75));
    background-color: var(--fs-pi-bg);
    background-image: none;
    -webkit-backdrop-filter: blur(20px) saturate(160%);
    backdrop-filter: blur(20px) saturate(160%);
    color: var(--fs-pi-ink);
    box-shadow: var(--fs-pi-shadow-shell);
    font: 13px/1.4 var(--fs-pi-sans);
    font-feature-settings: "cv02" 1, "cv03" 1, "cv04" 1;
    text-align: left;
    -webkit-font-smoothing: antialiased;
    transform-origin: top right;
  }
  .${POST_INSIGHT_POPOVER_CLASS}:focus { outline: none; }
  .${POST_INSIGHT_POPOVER_CLASS} {
    animation: fs-pi-enter 180ms var(--fs-pi-ease-spring) both;
  }
  .${POST_INSIGHT_EXIT_CLASS} {
    pointer-events: none;
    animation: fs-pi-exit 130ms var(--fs-pi-ease-exit) forwards;
  }
  .${POST_INSIGHT_POPOVER_CLASS} *,
  .${POST_INSIGHT_EXIT_CLASS} * { box-sizing: border-box; }

  @keyframes fs-pi-enter {
    from { opacity: 0; transform: translateY(4px) scale(0.985); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes fs-pi-exit {
    from { opacity: 1; transform: translateY(0) scale(1); }
    to { opacity: 0; transform: translateY(4px) scale(0.985); }
  }
  @keyframes fs-pi-slide-right {
    from { opacity: 0; transform: translateX(8px); }
    to { opacity: 1; transform: translateX(0); }
  }
  @keyframes fs-pi-slide-left {
    from { opacity: 0; transform: translateX(-8px); }
    to { opacity: 1; transform: translateX(0); }
  }
  @keyframes fs-pi-fade-up {
    from { opacity: 0; transform: translateY(4px); }
    to { opacity: 1; transform: translateY(0); }
  }
  @keyframes fs-pi-ring-draw {
    from { stroke-dashoffset: var(--fs-pi-circ); }
    to { stroke-dashoffset: var(--fs-pi-offset); }
  }
  @keyframes fs-pi-donut-in {
    from { opacity: 0; transform: rotate(-14deg) scale(0.96); }
    to { opacity: 1; transform: rotate(0deg) scale(1); }
  }
  @keyframes fs-pi-pop-num {
    from { opacity: 0; transform: scale(0.94); }
    to { opacity: 1; transform: scale(1); }
  }
  @keyframes fs-pi-bar-grow {
    from { transform: scaleX(0.35); }
    to { transform: scaleX(1); }
  }
  @keyframes fs-pi-tip-in {
    from { opacity: 0; transform: translateY(4px) scale(0.985); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes fs-pi-check-pop {
    from { opacity: 0; transform: scale(0.72); }
    to { opacity: 1; transform: scale(1); }
  }

  html[data-feedsieve-theme='dark'] .${POST_INSIGHT_POPOVER_CLASS},
  html[data-feedsieve-theme='dark'] .${POST_INSIGHT_EXIT_CLASS},
  html[data-feedsieve-theme='dim'] .${POST_INSIGHT_POPOVER_CLASS},
  html[data-feedsieve-theme='dim'] .${POST_INSIGHT_EXIT_CLASS} {
    --fs-pi-bg: rgba(20, 20, 22, 0.96);
    --fs-pi-shell-border: rgba(255, 255, 255, 0.1);
    --fs-pi-hairline: rgba(255, 255, 255, 0.08);
    --fs-pi-hover: rgba(255, 255, 255, 0.06);
    --fs-pi-ring-hot: var(--fs-tone-blaze-ink);
    --fs-pi-ring-rocket: var(--fs-tone-danger-ink);
    --fs-pi-meter-hot: linear-gradient(90deg, var(--fs-tone-blaze-ink), var(--fs-tone-danger-ink));
    --fs-pi-track: rgba(255, 255, 255, 0.1);
    --fs-pi-tick: rgba(255, 255, 255, 0.34);
    /* 收敛暗色烟熏水晶液滴胶囊（与 Popup 暗色光学精调同源） */
    --fs-pi-pill-bg: rgba(255, 255, 255, 0.09);
    --fs-pi-pill-active-bg: rgba(255, 255, 255, 0.13);
    --fs-pi-pill-fill: linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.055) 0%,
      rgba(255, 255, 255, 0.012) 44%,
      rgba(0, 0, 0, 0.18) 100%
    );
    --fs-pi-pill-border: rgba(255, 255, 255, 0.11);
    --fs-pi-pill-shadow:
      0 6px 18px -6px rgba(0, 0, 0, 0.56),
      0 1px 2px rgba(0, 0, 0, 0.34),
      inset 0 1px 0.75px rgba(255, 255, 255, 0.16),
      inset 0 -1px 1.25px rgba(0, 0, 0, 0.42);
    --fs-pi-pill-active-shadow:
      0 14px 30px -6px rgba(0, 0, 0, 0.68),
      0 3px 8px rgba(0, 0, 0, 0.42),
      inset 0 1px 1px rgba(255, 255, 255, 0.22),
      inset 0 -1.25px 1.75px rgba(0, 0, 0, 0.48);
    --fs-pi-pill-blur: 10px;
    --fs-pi-pill-saturate: 148%;
    --fs-pi-pill-brightness: 1;
    --fs-pi-pill-specular: rgba(255, 255, 255, 0.24);
    --fs-pi-pill-specular-mid: rgba(255, 255, 255, 0.06);
    --fs-pi-pill-rim-edge: rgba(0, 0, 0, 0.36);
    --fs-pi-pill-specular-bottom: rgba(255, 255, 255, 0.1);
    --fs-pi-shadow-shell:
      inset 0 1px 0 rgba(255, 255, 255, 0.06),
      0 22px 48px -12px rgba(0, 0, 0, 0.72),
      0 4px 12px -2px rgba(0, 0, 0, 0.42);
    -webkit-backdrop-filter: blur(20px) saturate(145%);
    backdrop-filter: blur(20px) saturate(145%);
  }
  html[data-feedsieve-theme='dim'] .${POST_INSIGHT_POPOVER_CLASS},
  html[data-feedsieve-theme='dim'] .${POST_INSIGHT_EXIT_CLASS} {
    --fs-pi-bg: rgba(21, 32, 43, 0.96);
    --fs-pi-shell-border: rgba(218, 232, 245, 0.12);
    --fs-pi-hairline: rgba(218, 232, 245, 0.1);
    --fs-pi-pill-bg: rgba(218, 232, 245, 0.1);
    --fs-pi-pill-active-bg: rgba(218, 232, 245, 0.14);
    --fs-pi-pill-border: rgba(218, 232, 245, 0.14);
    --fs-pi-pill-shadow:
      0 6px 18px -6px rgba(6, 13, 21, 0.5),
      0 1px 2px rgba(6, 13, 21, 0.28),
      inset 0 1px 0.75px rgba(218, 232, 245, 0.18),
      inset 0 -1px 1.25px rgba(6, 13, 21, 0.38);
    --fs-pi-shadow-shell:
      inset 0 1px 0 rgba(218, 232, 245, 0.08),
      0 22px 48px -12px rgba(6, 13, 21, 0.64),
      0 4px 12px -2px rgba(6, 13, 21, 0.36);
  }

  /* 顶栏与 Tab 导航合一：左 Tone v1.3 零轨道液态玻璃 Tabs，右关闭按钮 */
  .fs-pi-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 12px 10px 16px;
    border-bottom: 1px solid var(--fs-pi-hairline);
  }
  .fs-pi-close {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 8px;
    corner-shape: superellipse(1.75);
    background: transparent;
    color: var(--fs-pi-ink-muted);
    cursor: pointer;
    transition: background-color 140ms var(--fs-pi-ease), color 140ms var(--fs-pi-ease), transform 110ms var(--fs-pi-ease);
  }
  .fs-pi-close:hover { background: var(--fs-pi-hover); color: var(--fs-pi-ink); }
  .fs-pi-close:active { transform: scale(0.92); }
  .fs-pi-close:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }

  /* Tone UI v1.3 零轨道液态玻璃 Tabs（250Hz 离线双弹簧 WAAPI + superellipse(1.06) + 148° 菲涅耳 + 108° 焦散） */
  .fs-pi-tabs {
    position: relative;
    isolation: isolate;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    max-width: 100%;
    overflow: visible;
    padding: 3px 2px;
    border-radius: 9999px;
    corner-shape: superellipse(1.06);
    background: transparent;
    touch-action: pan-y;
    user-select: none;
  }
  .fs-pi-tab-indicator {
    position: absolute;
    top: 0;
    left: 0;
    z-index: 0;
    pointer-events: none;
    opacity: 0;
    overflow: hidden;
    contain: layout style;
    transform-origin: 0 50%;
    will-change: transform;
    border-radius: 9999px;
    corner-shape: superellipse(1.06);
    background-color: var(--fs-pi-pill-bg);
    background-image: var(--fs-pi-pill-fill);
    border: 1px solid var(--fs-pi-pill-border);
    box-shadow: var(--fs-pi-pill-shadow);
    -webkit-backdrop-filter: blur(var(--fs-pi-pill-blur)) saturate(var(--fs-pi-pill-saturate)) brightness(var(--fs-pi-pill-brightness));
    backdrop-filter: blur(var(--fs-pi-pill-blur)) saturate(var(--fs-pi-pill-saturate)) brightness(var(--fs-pi-pill-brightness));
    transition:
      background-color 120ms var(--fs-pi-ease),
      border-color 120ms var(--fs-pi-ease),
      box-shadow 160ms var(--fs-pi-ease);
  }
  .fs-pi-tabs[data-tone-pill-ready='true'] > .fs-pi-tab-indicator {
    opacity: 1;
  }
  .fs-pi-tab-indicator[data-gliding='true'],
  .fs-pi-tab-indicator[data-scrubbing='true'] {
    background-color: var(--fs-pi-pill-active-bg);
    box-shadow: var(--fs-pi-pill-active-shadow);
  }
  /* 1.25px 148° Apple 菲涅耳折射边（预栅格化一次，飞行零重绘） */
  .fs-pi-tab-indicator::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    corner-shape: inherit;
    padding: 1.25px;
    pointer-events: none;
    z-index: 2;
    background: linear-gradient(
      148deg,
      var(--fs-pi-pill-specular) 0%,
      var(--fs-pi-pill-specular-mid) 28%,
      var(--fs-pi-pill-rim-edge) 52%,
      transparent 70%,
      var(--fs-pi-pill-specular-bottom) 100%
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
  /* 108° 棱镜焦散扫光层（由 WAAPI 驱动伪元素 transform + opacity） */
  .fs-pi-tab-indicator::after {
    content: '';
    position: absolute;
    inset: -25% -60%;
    pointer-events: none;
    z-index: 1;
    opacity: 0;
    will-change: transform, opacity;
    background: linear-gradient(
      108deg,
      transparent 28%,
      rgba(130, 212, 255, 0.16) 43%,
      rgba(255, 255, 255, 0.42) 50%,
      rgba(255, 206, 158, 0.14) 57%,
      transparent 72%
    );
  }
  html[data-feedsieve-theme='dark'] .fs-pi-tab-indicator::after,
  html[data-feedsieve-theme='dim'] .fs-pi-tab-indicator::after {
    background: linear-gradient(
      108deg,
      transparent 30%,
      rgba(148, 218, 255, 0.1) 44%,
      rgba(255, 255, 255, 0.16) 50%,
      rgba(255, 214, 170, 0.08) 56%,
      transparent 70%
    );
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
    border: 1px solid transparent;
    border-radius: 9999px;
    corner-shape: superellipse(1.06);
    background: transparent;
    color: var(--fs-pi-ink-secondary);
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 120ms var(--fs-pi-ease), color 120ms var(--fs-pi-ease);
  }
  @media (hover: hover) and (pointer: fine) {
    .fs-pi-tab:hover:not([aria-selected='true']) {
      background: var(--fs-pi-hover);
      color: var(--fs-pi-ink);
    }
  }
  .fs-pi-tab[aria-selected='true'] {
    color: var(--fs-pi-ink);
    font-weight: 600;
  }
  .fs-pi-tab:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }
  .fs-pi-tab-label-wrap {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    transform-origin: center center;
    will-change: transform;
  }
  /* 隐形 600 字重宽度锁：选中切换 500->600 时零横向抖动且不污染 textContent */
  .fs-pi-tab-label {
    display: inline-grid;
    align-items: center;
    justify-items: center;
  }
  .fs-pi-tab-label::after {
    content: attr(data-label);
    grid-area: 1 / 1;
    visibility: hidden;
    height: 0;
    overflow: hidden;
    font-weight: 600;
    pointer-events: none;
    user-select: none;
  }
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

  /* 内容舞台：扁平通透主舞台，零灰卡套娃 */
  .fs-pi-stage {
    overflow: hidden;
    transition: height 190ms var(--fs-pi-ease);
  }
  .fs-pi-body {
    overflow-y: auto;
    padding: 16px;
    min-height: 204px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    scrollbar-width: thin;
    scrollbar-color: transparent transparent;
  }
  .fs-pi-body.is-enter-fade { animation: fs-pi-fade-up 170ms var(--fs-pi-ease) both; }
  .fs-pi-body.is-enter-right { animation: fs-pi-slide-right 180ms var(--fs-pi-ease) both; }
  .fs-pi-body.is-enter-left { animation: fs-pi-slide-left 180ms var(--fs-pi-ease) both; }
  .fs-pi-body:hover,
  .fs-pi-body:focus-within { scrollbar-color: var(--fs-pi-border-strong) transparent; }
  .fs-pi-body::-webkit-scrollbar { width: 4px; height: 0; }
  .fs-pi-body::-webkit-scrollbar-track { background: transparent; }
  .fs-pi-body::-webkit-scrollbar-thumb { border-radius: 999px; background: transparent; }
  .fs-pi-body:hover::-webkit-scrollbar-thumb { background: var(--fs-pi-border-strong); }

  /* 图表条形统一 GPU scaleX 生长动画（仅入场/切 Tab 触发，静默刷新不重播，<=200ms 零隐藏延迟） */
  .fs-pi-body.is-anim .fs-pi-meter-fill,
  .fs-pi-body.is-anim .fs-pi-cap-fill,
  .fs-pi-body.is-anim .fs-pi-bar-seg {
    transform-origin: left center;
    animation: fs-pi-bar-grow 180ms var(--fs-pi-ease-out);
  }
  .fs-pi-body.is-anim .fs-pi-cell {
    animation: fs-pi-fade-up 180ms var(--fs-pi-ease-out) both;
  }

  /* 概览 6 项极简数字行（零图标、零灰底槽、仅 1px hairline 分隔） */
  .fs-pi-grid {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 4px;
    padding: 14px 0 0;
    border-top: 1px solid var(--fs-pi-hairline);
    background: transparent;
  }
  .fs-pi-cell {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 6px 2px;
    border: 0;
    border-radius: 8px;
    corner-shape: superellipse(1.75);
    background: transparent;
    color: inherit;
    text-decoration: none;
    min-width: 0;
    text-align: center;
  }
  .fs-pi-cell-link {
    cursor: pointer;
    transition: background-color 140ms var(--fs-pi-ease), color 140ms var(--fs-pi-ease);
  }
  .fs-pi-cell-link:hover {
    background: var(--fs-pi-hover);
  }
  .fs-pi-cell-link:hover .fs-pi-cell-cap {
    color: var(--fs-pi-accent-ink);
  }
  .fs-pi-cell-link:active { transform: scale(0.97); }
  .fs-pi-cell-link:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }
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
    transition: color 140ms var(--fs-pi-ease);
  }

  /* 扁平分栏（算分 / 互动 / 评论页）：零嵌套灰卡，以 1px hairline 分层 */
  .fs-pi-section {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 0;
    background: transparent;
    min-width: 0;
  }
  .fs-pi-section + .fs-pi-section,
  .fs-pi-bench-grid + .fs-pi-section {
    padding-top: 14px;
    border-top: 1px solid var(--fs-pi-hairline);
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
    gap: 4px;
    white-space: nowrap;
  }
  .fs-pi-section-link {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    height: 22px;
    padding: 0 5px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--fs-pi-accent-ink);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 140ms var(--fs-pi-ease), color 140ms var(--fs-pi-ease);
  }
  .fs-pi-link-chevron {
    display: inline-block;
    font-size: 14px;
    line-height: 1;
    transition: transform 150ms var(--fs-pi-ease);
  }
  .fs-pi-section-link:hover { background: var(--fs-pi-hover); }
  .fs-pi-section-link:hover .fs-pi-link-chevron { transform: translateX(2px); }
  .fs-pi-section-link:active { transform: scale(0.97); }
  .fs-pi-section-link:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }

  .fs-pi-help {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--fs-pi-ink-muted);
    opacity: 0.62;
    cursor: help;
    user-select: none;
    transition: opacity 140ms var(--fs-pi-ease), color 140ms var(--fs-pi-ease);
  }
  .fs-pi-help:hover,
  .fs-pi-help:focus-visible,
  [data-fs-tip]:hover > .fs-pi-help { opacity: 1; color: var(--fs-pi-accent-ink); }
  .fs-pi-help:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }
  [data-fs-tip] { cursor: help; }
  a[data-fs-tip],
  button[data-fs-tip] { cursor: pointer; }
  button.fs-pi-help[data-fs-tip] { cursor: help; }

  /* 概览首屏唯一主舞台：纤细 4px 热度环 + 一句话结论 + 行内核心事实 + 4px 极简条 */
  .fs-pi-hero {
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 2px 0;
    background: transparent;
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
  .fs-pi-ring-btn:hover { transform: scale(1.03); }
  .fs-pi-ring-btn:active { transform: scale(0.97); }
  .fs-pi-ring-btn:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }
  .fs-pi-ring-wrap {
    position: relative;
    width: 84px;
    height: 84px;
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .fs-pi-ring-svg { display: block; width: 84px; height: 84px; }
  .fs-pi-ring-fg {
    transition: stroke-dashoffset 200ms var(--fs-pi-ease), stroke 180ms var(--fs-pi-ease);
  }
  .fs-pi-body.is-anim .fs-pi-ring-fg {
    animation: fs-pi-ring-draw 200ms var(--fs-pi-ease) backwards;
  }
  .fs-pi-ring-center {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    line-height: 1.08;
  }
  .fs-pi-body.is-anim .fs-pi-ring-center {
    animation: fs-pi-pop-num 180ms var(--fs-pi-ease) backwards;
  }
  .fs-pi-ring-val {
    font-size: 24px;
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
    gap: 8px;
    flex: 1 1 auto;
    min-width: 0;
  }
  .fs-pi-hero-head {
    display: flex;
    align-items: baseline;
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
    gap: 4px 6px;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-ink-secondary);
  }
  .fs-pi-fact-sep {
    color: var(--fs-pi-ink-faint);
    opacity: 0.6;
    user-select: none;
  }
  .fs-pi-fact {
    display: inline-flex;
    align-items: center;
    white-space: nowrap;
  }
  .fs-pi-fact strong {
    font-weight: 500;
    color: var(--fs-pi-ink);
  }
  .fs-pi-fact.is-good strong { color: var(--fs-pi-success-ink); }
  .fs-pi-fact.is-warn strong { color: var(--fs-pi-warning-ink); }
  .fs-pi-fact.is-accent strong { color: var(--fs-pi-danger-ink); }
  .fs-pi-fact.is-hot strong {
    font-weight: 600;
    color: var(--fs-pi-danger-ink);
  }
  .fs-pi-fact.is-rocket {
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--fs-pi-danger-soft);
    color: var(--fs-pi-danger-ink);
  }
  .fs-pi-fact.is-rocket strong {
    font-weight: 600;
    color: var(--fs-pi-danger-ink);
  }

  /* 互动 Tab 顶部极简总览行 */
  .fs-pi-rate-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-ink-muted);
  }
  .fs-pi-rate-item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }
  .fs-pi-rate-item strong {
    font-weight: 600;
    color: var(--fs-pi-ink);
  }
  .fs-pi-rate-item.is-good strong { color: var(--fs-pi-success-ink); }

  /* 标尺进度条（概览内联极简 4px 条 / 互动基准尺） */
  .fs-pi-meter {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .fs-pi-meter.is-inline {
    flex-direction: row;
    align-items: center;
    gap: 10px;
  }
  .fs-pi-meter.is-inline .fs-pi-meter-track {
    flex: 1 1 auto;
    height: 4px;
  }
  .fs-pi-meter-inline-text {
    flex: none;
    display: inline-flex;
    align-items: baseline;
    gap: 4px;
    font-size: 12px;
    line-height: 1.25;
    white-space: nowrap;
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
    color: var(--fs-pi-ink-muted);
    font-weight: 400;
    white-space: nowrap;
  }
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
    height: 4px;
    border-radius: 999px;
    background: var(--fs-pi-track);
    overflow: visible;
  }
  .fs-pi-meter-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--fs-pi-ink);
    transition: width 200ms var(--fs-pi-ease);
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
    width: 1.5px;
    border-radius: 1px;
    background: var(--fs-pi-tick);
    transform: translateX(-50%);
    pointer-events: none;
  }

  /* 算分 Tab：纤细 SVG Donut + 图例明细双向联动高亮 */
  .fs-pi-donut-layout {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .fs-pi-donut-wrap {
    position: relative;
    width: 96px;
    height: 96px;
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .fs-pi-donut-svg { display: block; width: 96px; height: 96px; }
  .fs-pi-body.is-anim .fs-pi-donut-svg {
    animation: fs-pi-donut-in 200ms var(--fs-pi-ease) backwards;
  }
  .fs-pi-donut-seg {
    cursor: help;
    transition: stroke-width 180ms var(--fs-pi-ease), opacity 180ms var(--fs-pi-ease);
  }
  .fs-pi-donut-seg.fs-pi-seg-reply { stroke: var(--fs-pi-info); }
  .fs-pi-donut-seg.fs-pi-seg-quote { stroke: var(--fs-pi-ai); }
  .fs-pi-donut-seg.fs-pi-seg-retweet { stroke: var(--fs-pi-success); }
  .fs-pi-donut-seg.fs-pi-seg-like { stroke: var(--fs-pi-chart-warm); }

  .fs-pi-donut-layout[data-fs-hover-kind] .fs-pi-donut-seg { opacity: 0.28; }
  .fs-pi-donut-layout[data-fs-hover-kind='reply'] .fs-pi-donut-seg.fs-pi-seg-reply,
  .fs-pi-donut-layout[data-fs-hover-kind='quote'] .fs-pi-donut-seg.fs-pi-seg-quote,
  .fs-pi-donut-layout[data-fs-hover-kind='retweet'] .fs-pi-donut-seg.fs-pi-seg-retweet,
  .fs-pi-donut-layout[data-fs-hover-kind='like'] .fs-pi-donut-seg.fs-pi-seg-like {
    opacity: 1;
    stroke-width: 10;
  }
  .fs-pi-donut-layout[data-fs-hover-kind='reply'] [data-fs-score-kind='reply'],
  .fs-pi-donut-layout[data-fs-hover-kind='quote'] [data-fs-score-kind='quote'],
  .fs-pi-donut-layout[data-fs-hover-kind='retweet'] [data-fs-score-kind='retweet'],
  .fs-pi-donut-layout[data-fs-hover-kind='like'] [data-fs-score-kind='like'] {
    background: var(--fs-pi-hover);
  }

  .fs-pi-donut-center {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    line-height: 1.12;
  }
  .fs-pi-body.is-anim .fs-pi-donut-center {
    animation: fs-pi-pop-num 180ms var(--fs-pi-ease) backwards;
  }
  .fs-pi-donut-total {
    font-size: 16px;
    font-weight: 600;
    letter-spacing: -0.025em;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-ink);
  }
  .fs-pi-donut-unit {
    font-size: 12px;
    font-weight: 400;
    color: var(--fs-pi-ink-muted);
  }

  .fs-pi-score-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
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
    transition: background-color 140ms var(--fs-pi-ease);
  }
  .fs-pi-score-left {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .fs-pi-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    flex: none;
  }
  .fs-pi-dot.fs-pi-seg-reply,
  .fs-pi-bar .fs-pi-seg-reply,
  .fs-pi-dot.is-views { background: var(--fs-pi-info); }
  .fs-pi-dot.fs-pi-seg-quote,
  .fs-pi-bar .fs-pi-seg-quote { background: var(--fs-pi-ai); }
  .fs-pi-dot.fs-pi-seg-retweet,
  .fs-pi-bar .fs-pi-seg-retweet,
  .fs-pi-dot.is-breakout { background: var(--fs-pi-success); }
  .fs-pi-dot.fs-pi-seg-like,
  .fs-pi-bar .fs-pi-seg-like,
  .fs-pi-dot.is-engagement { background: var(--fs-pi-chart-warm); }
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
    font-weight: 400;
  }

  /* 堆叠占比横条 */
  .fs-pi-bar {
    display: flex;
    width: 100%;
    height: 5px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--fs-pi-track);
    gap: 2px;
  }
  .fs-pi-bar.is-thick { height: 6px; }
  .fs-pi-bar-seg {
    display: block;
    height: 100%;
    border-radius: 999px;
    transition: width 200ms var(--fs-pi-ease);
  }

  /* 热度分 3 段容量条（45% / 35% / 20%） */
  .fs-pi-cap-bar {
    display: flex;
    width: 100%;
    gap: 4px;
    height: 5px;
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
    transition: width 200ms var(--fs-pi-ease);
  }
  .fs-pi-cap-fill.is-views { background: var(--fs-pi-info); }
  .fs-pi-cap-fill.is-engagement { background: var(--fs-pi-chart-warm); }
  .fs-pi-cap-fill.is-breakout { background: var(--fs-pi-success); }

  .fs-pi-pillar-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }
  .fs-pi-pillar-card {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 4px 2px 0;
    background: transparent;
    min-width: 0;
  }
  .fs-pi-pillar-top {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
    font-weight: 400;
    white-space: nowrap;
  }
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

  /* 互动 Tab：2×2 扁平基准刻度尺 + 互动分布条 */
  .fs-pi-bench-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px 16px;
    padding-top: 12px;
    border-top: 1px solid var(--fs-pi-hairline);
  }
  .fs-pi-bench-card {
    display: flex;
    flex-direction: column;
    padding: 4px 2px;
    border-radius: 8px;
    background: transparent;
    min-width: 0;
    transition: background-color 140ms var(--fs-pi-ease);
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
    gap: 5px;
    white-space: nowrap;
  }

  /* 评论 Tab：扁平健康度图例 + 轻量高粉回复定位 */
  .fs-pi-audit-summary {
    font-weight: 400;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-ink-muted);
  }
  .fs-pi-health-legend {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }
  .fs-pi-health-stat {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    padding: 4px 2px 0;
    background: transparent;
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
    gap: 4px;
    height: 26px;
    padding: 0 9px;
    border: 1px solid var(--fs-pi-hairline);
    border-radius: 999px;
    background: transparent;
    color: var(--fs-pi-ink);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition:
      border-color 140ms var(--fs-pi-ease),
      background-color 140ms var(--fs-pi-ease),
      color 140ms var(--fs-pi-ease);
  }
  .fs-pi-vip-chip:hover {
    border-color: var(--fs-pi-accent-border);
    background: var(--fs-pi-accent-soft);
    color: var(--fs-pi-accent-ink);
  }
  .fs-pi-vip-chip:active { transform: scale(0.97); }
  .fs-pi-vip-chip:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }

  .fs-pi-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 28px 16px;
    background: transparent;
    color: var(--fs-pi-ink-muted);
    font-size: 13px;
    text-align: center;
  }
  .fs-pi-empty-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: var(--fs-tone-radius-md, 10px);
    corner-shape: var(--fs-tone-corner, superellipse(1.75));
    border: 1px solid var(--fs-pi-hairline);
    background: transparent;
    color: var(--fs-pi-ink-muted);
  }
  .fs-pi-empty-icon.is-error {
    border-color: var(--fs-tone-danger-border);
    background: var(--fs-pi-danger-soft);
    color: var(--fs-pi-danger-ink);
  }
  .fs-pi-empty-title {
    color: var(--fs-pi-ink);
    font-size: 13px;
    font-weight: 600;
    line-height: 1.35;
  }
  .fs-pi-empty-actions {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    margin-top: 2px;
  }
  .fs-pi-head-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 14px;
    font-weight: 600;
    color: var(--fs-pi-ink);
  }
  .fs-pi-check-pop {
    animation: fs-pi-check-pop 160ms var(--fs-pi-ease-spring) both;
  }

  /* 瞬时平滑跟随悬浮解释浮签 */
  .fs-pi-tip {
    --fs-pi-z-tip: var(--fs-z-tooltip, ${CONTENT_Z_INDEX.tooltip});
    position: fixed;
    z-index: var(--fs-pi-z-tip);
    max-width: min(276px, calc(100vw - 16px));
    padding: 7px 10px;
    border: 1px solid var(--fs-tone-floating-dark-border);
    border-radius: var(--fs-tone-radius-md, 10px);
    corner-shape: var(--fs-tone-corner, superellipse(1.75));
    background: var(--fs-tone-floating-dark-bg);
    color: var(--fs-tone-floating-dark-fg);
    font: 12px/1.45 var(--fs-tone-sans);
    box-shadow: var(--fs-tone-glass-shadow);
    pointer-events: none;
    white-space: pre-line;
    animation: fs-pi-tip-in 150ms var(--fs-tone-ease, cubic-bezier(0.23, 1, 0.32, 1)) both;
    transition:
      top 170ms var(--fs-tone-ease, cubic-bezier(0.23, 1, 0.32, 1)),
      left 170ms var(--fs-tone-ease, cubic-bezier(0.23, 1, 0.32, 1)),
      opacity 140ms ease;
  }

  /* 底部操作栏：零底色割裂，融入纯净主舞台 */
  .fs-pi-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 16px;
    border-top: 1px solid var(--fs-pi-hairline);
    background: transparent;
  }
  .fs-pi-foot-note {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .fs-pi-foot-handle {
    color: var(--fs-pi-ink-secondary);
    font-weight: 500;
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
    border: 1px solid var(--fs-pi-hairline);
    border-radius: 8px;
    corner-shape: superellipse(1.75);
    background: transparent;
    color: var(--fs-pi-ink);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    text-decoration: none;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color 140ms var(--fs-pi-ease),
      border-color 140ms var(--fs-pi-ease),
      transform 110ms var(--fs-pi-ease);
  }
  .fs-pi-btn svg { flex: none; }
  .fs-pi-btn:hover { background: var(--fs-pi-hover); border-color: var(--fs-pi-border-strong); }
  .fs-pi-btn:active { transform: scale(0.96); }
  .fs-pi-btn:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }
  .fs-pi-btn:disabled { opacity: 0.62; cursor: progress; transform: none; }
  .fs-pi-btn-icon {
    width: 28px;
    padding: 0;
  }
  .fs-pi-btn-primary {
    border-color: transparent;
    background: var(--fs-pi-primary);
    color: var(--fs-pi-on-primary);
    font-weight: 500;
  }
  .fs-pi-btn-primary:hover { background: var(--fs-pi-primary-hover); border-color: transparent; }

  @media (max-width: 480px) {
    .fs-pi-tabs { overflow-x: auto; scrollbar-width: none; }
    .fs-pi-tabs::-webkit-scrollbar { display: none; }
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
    .${POST_INSIGHT_EXIT_CLASS},
    .fs-pi-tab-indicator {
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
    }
    .${POST_INSIGHT_POPOVER_CLASS},
    .${POST_INSIGHT_EXIT_CLASS} {
      background-color: var(--fs-tone-surface);
      background-image: none;
    }
    .fs-pi-tab-indicator {
      background-color: var(--fs-tone-surface);
      background-image: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .${POST_INSIGHT_POPOVER_CLASS},
    .${POST_INSIGHT_EXIT_CLASS},
    .fs-pi-body,
    .fs-pi-body.is-anim *,
    .fs-pi-check-pop,
    .fs-pi-tip {
      animation: none !important;
      transition: none !important;
    }
    .fs-pi-tab-indicator,
    .fs-pi-tab-indicator::after,
    .fs-pi-stage,
    .fs-pi-close,
    .fs-pi-tab,
    .fs-pi-cell-link,
    .fs-pi-section-link,
    .fs-pi-ring-btn,
    .fs-pi-vip-chip,
    .fs-pi-btn {
      transition: none !important;
      transform: none !important;
    }
  }

  :root[data-tone-motion='instant'] .fs-pi-tab-indicator,
  :root[data-tone-motion='instant'] .fs-pi-tab-indicator::after {
    transition: none !important;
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

function makeIcon(name: PiIconName, size = 13, className?: string): SVGSVGElement {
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
  for (const d of PI_ICON_PATHS[name]) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

const POST_ID_RE = /^\d{1,20}$/;
const COPY_RESET_MS = 1_800;
const EXIT_ANIM_MS = 135;
const TOP_REPLIERS_LIMIT = 4;
const VIP_MIN_FOLLOWERS = 1_000;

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
    viralEngagementTip:
      '综合回复、引用、转发、点赞与收藏，并按曝光量做泛流量稀释校准（满分 35 分）',
    viralBreakout: '出圈程度',
    viralBreakoutShort: '出圈',
    viralBreakoutTip: '预计 24h 浏览超出博主粉丝量的破圈能力，8× 满分（满分 20 分）',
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
    noSnapshotData: '暂未采到帖子数据',
    loadSnapshotFailed: '加载帖子数据失败',
    backToOverview: '返回概览',
    retryLoad: '重新获取',
    repliesTitle: '评论区',
    repliesSummary: (loaded: number, spam: number, ai: number) =>
      `已看 ${loaded} 条 · 水军 ${spam} · AI ${ai}`,
    repliesNormal: '正常',
    repliesSpam: '水军',
    repliesAi: 'AI',
    vipTitle: '高粉回复',
    vipHint: '点一下直达',
    copyData: '复制长图',
    copyDataTip: '复制整合全部 Tab 的数据长图',
    copyBusy: '生成中…',
    copied: '已复制',
    saved: '已下载',
    copyFailed: '失败',
    downloadImageTip: '下载数据长图 PNG',
    footMeasured: (min: number, delta: string) => `近 ${min}m +${delta}`,
    footMeasuredTip: (min: number, delta: string) => `最近 ${min} 分钟实测涨了 ${delta} 次浏览`,
    ageJustNow: '刚刚',
    ageMins: (m: number) => `${m}分钟前`,
    ageHours: (h: string) => `${h}h`,
    ageDays: (d: number) => `${d}天前`,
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
    viralEngagementTip:
      'Weighted replies, quotes, reposts, likes & saves, adjusted for broad-feed dilution (max 35)',
    viralBreakout: 'Breakout',
    viralBreakoutShort: 'Reach',
    viralBreakoutTip: 'Projected 24h views beyond follower count, full marks at 8× (max 20)',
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
    noSnapshotData: 'No post metrics yet',
    loadSnapshotFailed: 'Failed to load post stats',
    backToOverview: 'Overview',
    retryLoad: 'Retry',
    repliesTitle: 'Replies',
    repliesSummary: (loaded: number, spam: number, ai: number) =>
      `${loaded} seen · ${spam} spam · ${ai} AI`,
    repliesNormal: 'Clean',
    repliesSpam: 'Spam',
    repliesAi: 'AI',
    vipTitle: 'Big accounts',
    vipHint: 'Click to jump',
    copyData: 'Copy image',
    copyDataTip: 'Copy full insight OG image',
    copyBusy: 'Rendering…',
    copied: 'Copied',
    saved: 'Saved',
    copyFailed: 'Failed',
    downloadImageTip: 'Save insight PNG',
    footMeasured: (min: number, delta: string) => `+${delta} / ${min}m`,
    footMeasuredTip: (min: number, delta: string) => `Measured +${delta} views over ${min}m`,
    ageJustNow: 'now',
    ageMins: (m: number) => `${m}m`,
    ageHours: (h: string) => `${h}h`,
    ageDays: (d: number) => `${d}d`,
    hoursShort: (h: string) => `${h}h`,
    minsShort: (m: number) => `${m}m`,
    followersShort: (n: string) => `${n} followers`,
  },
} as const;

type CopyPack = (typeof COPY)[UiLanguage];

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
  const vw = Math.max(window.innerWidth, 280);
  const vh = Math.max(window.innerHeight, 240);
  const width = Math.max(264, Math.min(456, vw - 16));
  el.style.width = `${width}px`;
  const rect = anchor?.isConnected ? anchor.getBoundingClientRect() : null;
  const estHeight = Math.min(el.offsetHeight || 360, vh - 16);
  let top: number;
  let left: number;
  if (rect && (rect.width > 0 || rect.height > 0)) {
    top = rect.bottom + 8;
    if (top + estHeight > vh - 8) {
      top = rect.top - estHeight - 8;
    }
    top = Math.max(8, Math.min(top, vh - estHeight - 8));
    left = Math.max(8, Math.min(rect.right - width, vw - width - 8));
  } else {
    top = Math.max(8, (vh - estHeight) / 2);
    left = Math.max(8, (vw - width) / 2);
  }
  el.style.top = `${Math.round(top)}px`;
  el.style.left = `${Math.round(left)}px`;
}

function clampPopoverInViewport(el: HTMLElement): void {
  const vw = Math.max(window.innerWidth, 280);
  const vh = Math.max(window.innerHeight, 240);
  const width = Math.max(264, Math.min(456, vw - 16));
  el.style.width = `${width}px`;
  const rect = el.getBoundingClientRect();
  const h = Math.min(el.offsetHeight || rect.height || 360, vh - 16);
  const currentTop = Number.parseFloat(el.style.top) || rect.top || 8;
  const currentLeft = Number.parseFloat(el.style.left) || rect.left || 8;
  const nextTop = Math.max(8, Math.min(currentTop, vh - h - 8));
  const nextLeft = Math.max(8, Math.min(currentLeft, vw - width - 8));
  el.style.top = `${Math.round(nextTop)}px`;
  el.style.left = `${Math.round(nextLeft)}px`;
}

function makeHelpMark(tip: string): HTMLButtonElement {
  const mark = document.createElement('button');
  mark.type = 'button';
  mark.className = 'fs-pi-help';
  mark.setAttribute('data-fs-tip', tip);
  mark.setAttribute('aria-label', tip);
  mark.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  mark.appendChild(makeIcon('info', 12));
  return mark;
}

function makeMetricCell(options: {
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

  const val = document.createElement('span');
  val.className = 'fs-pi-cell-val';
  val.textContent = options.value;

  const cap = document.createElement('span');
  cap.className = 'fs-pi-cell-cap';
  cap.textContent = options.label;

  cell.append(val, cap);
  return cell;
}

type MeterTone = 'default' | 'good' | 'warn' | 'accent' | 'info' | 'ai';

function buildMeter(options: {
  label: string;
  valueText: string;
  fillPct: number;
  tone?: MeterTone;
  valTone?: 'good' | 'warn' | 'accent';
  ticks?: readonly number[];
  inline?: boolean;
  tip?: string;
  delayMs?: number;
}): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = options.inline ? 'fs-pi-meter is-inline' : 'fs-pi-meter';
  if (options.tip) wrap.setAttribute('data-fs-tip', options.tip);

  const label = document.createElement('span');
  label.className = 'fs-pi-meter-label';
  label.textContent = options.label;

  const val = document.createElement('span');
  val.className = options.valTone ? `fs-pi-meter-val is-${options.valTone}` : 'fs-pi-meter-val';
  val.textContent = options.valueText;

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

  if (options.inline) {
    const inlineText = document.createElement('span');
    inlineText.className = 'fs-pi-meter-inline-text';
    inlineText.append(label, val);
    wrap.append(track, inlineText);
    return wrap;
  }

  const head = document.createElement('div');
  head.className = 'fs-pi-meter-head';
  head.append(label, val);
  wrap.append(head, track);
  return wrap;
}

/** 纯 SVG 纤细环形仪表盘（热度分 0–100，4px 精工细环 + 内外统一热度色阶） */
function buildViralRingGauge(score: number, heat: HeroHeatLevel): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'fs-pi-ring-wrap';
  wrap.setAttribute('data-fs-chart', 'viral-ring');
  wrap.setAttribute('data-fs-heat', heat);

  const size = 84;
  const stroke = 4;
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

/** 纯 SVG 纤细环形占比图（X 推流分拆解，支持与图例双向联动高亮） */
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

  const size = 96;
  const stroke = 8;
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
  onRefresh: () => void;
  onLocateVip: (postId?: string) => void;
}

function buildEmptyCard(options: {
  icon: PiIconName;
  title: string;
  tone?: 'default' | 'error';
  actions?: ReadonlyArray<{ label: string; primary?: boolean; onClick: () => void }>;
}): HTMLElement {
  const empty = document.createElement('div');
  empty.className = 'fs-pi-empty';
  const iconWrap = document.createElement('span');
  iconWrap.className = options.tone === 'error' ? 'fs-pi-empty-icon is-error' : 'fs-pi-empty-icon';
  iconWrap.appendChild(makeIcon(options.icon, 18));
  const titleEl = document.createElement('div');
  titleEl.className = 'fs-pi-empty-title';
  titleEl.textContent = options.title;
  empty.append(iconWrap, titleEl);
  if (options.actions && options.actions.length > 0) {
    const actionsRow = document.createElement('div');
    actionsRow.className = 'fs-pi-empty-actions';
    for (const act of options.actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = act.primary ? 'fs-pi-btn fs-pi-btn-primary' : 'fs-pi-btn';
      btn.textContent = act.label;
      btn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        act.onClick();
      });
      actionsRow.appendChild(btn);
    }
    empty.appendChild(actionsRow);
  }
  return empty;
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

  // 行 1：核心结论 + 跳转「算分」安静文字链（无白底阴影药丸）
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
    const chevron = document.createElement('span');
    chevron.className = 'fs-pi-link-chevron';
    chevron.setAttribute('aria-hidden', 'true');
    chevron.textContent = '›';
    if (breakdown) {
      const usePer1k = breakdown.totalPer1kViews !== null;
      const pts = formatScorePts(usePer1k ? breakdown.totalPer1kViews! : breakdown.totalWeighted);
      drillBtn.setAttribute('data-fs-tip', c.xScoreTip);
      drillBtn.append(document.createTextNode(c.boostChip(pts)), chevron);
    } else {
      drillBtn.setAttribute('data-fs-tip', c.viralTip);
      drillBtn.append(document.createTextNode(c.drillBreakdown), chevron);
    }
    drillBtn.addEventListener('click', () => onSelectTab('algorithm'));
    head.appendChild(drillBtn);
  }
  main.appendChild(head);

  // 行 2：最多 3 个纯排版行内事实（零图标，仅用 · 轻分隔）
  const factNodes: HTMLElement[] = [];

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
    fact.appendChild(strong);
    factNodes.push(fact);
  }

  if (insight.projected !== null && insight.ageHours !== undefined && insight.ageHours < 24) {
    const fact = document.createElement('span');
    fact.className = 'fs-pi-fact';
    fact.setAttribute('data-fs-tip', c.projectedTip);
    const strong = document.createElement('strong');
    const projNum =
      insight.projected < 10_000
        ? formatExact(Math.round(insight.projected))
        : formatCount(insight.projected, language);
    strong.textContent = c.projectedInline(projNum);
    fact.appendChild(strong);
    factNodes.push(fact);
  } else if (insight.breakoutDetail) {
    const fact = document.createElement('span');
    fact.className = insight.breakoutDetail.value >= 3 ? 'fs-pi-fact is-good' : 'fs-pi-fact';
    fact.setAttribute('data-fs-tip', c.breakoutTip);
    const reachStr = formatReach(insight.breakoutDetail.value);
    const strong = document.createElement('strong');
    strong.textContent = insight.breakoutDetail.estimated
      ? c.breakoutProjected(reachStr)
      : reachStr;
    fact.appendChild(strong);
    factNodes.push(fact);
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
    fact.appendChild(strong);
    factNodes.push(fact);
  }

  if (factNodes.length > 0) {
    const facts = document.createElement('div');
    facts.className = 'fs-pi-hero-facts';
    for (let i = 0; i < factNodes.length; i += 1) {
      if (i > 0) {
        const sep = document.createElement('span');
        sep.className = 'fs-pi-fact-sep';
        sep.setAttribute('aria-hidden', 'true');
        sep.textContent = '·';
        facts.appendChild(sep);
      }
      facts.appendChild(factNodes[i]!);
    }
    main.appendChild(facts);
  }

  // 行 3：单行极简 4px 进度条（无图标、无刻度线噪音，右端紧凑展示「比平时 ~0.5×」或「推荐期 剩 26h」）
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
        label: c.multiple,
        valueText: multStr,
        fillPct,
        tone,
        inline: true,
        ...(isHotMultiple
          ? { valTone: 'accent' as const }
          : multiple.value >= 3
            ? { valTone: 'good' as const }
            : {}),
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
        label: c.windowLabel,
        valueText: expired ? c.windowExpired : c.windowLeft(leftText),
        fillPct: expired ? 100 : Math.max(4, elapsedPct),
        tone,
        inline: true,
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

  // 2. 核心 6 项纯排版精确计数（无冗余图标与外链箭头；转发 / 引用 / 回复 / 自己的点赞仍可直接点击直达原生页）
  const quotesPath = safeStatusPath(insight.handle, insight.postId, '/quotes');
  const retweetsPath = safeStatusPath(insight.handle, insight.postId, '/retweets');
  const likesPath = isSelf ? safeStatusPath(insight.handle, insight.postId, '/likes') : null;
  const postPath = onDetail ? null : safeStatusPath(insight.handle, insight.postId);

  const grid = document.createElement('div');
  grid.className = 'fs-pi-grid';
  grid.append(
    makeMetricCell({
      label: c.views,
      value: formatExact(insight.views),
      metricKey: 'views',
      delayMs: 20,
    }),
    makeMetricCell({
      label: c.likes,
      value: formatExact(insight.likes),
      href: likesPath,
      linkHint: likesPath ? c.openLikes : undefined,
      metricKey: 'likes',
      delayMs: 45,
    }),
    makeMetricCell({
      label: c.retweets,
      value: formatExact(insight.retweets),
      href: retweetsPath,
      linkHint: retweetsPath ? c.openRetweetsTip : undefined,
      metricKey: 'retweets',
      delayMs: 70,
    }),
    makeMetricCell({
      label: c.quotes,
      value: formatExact(insight.quotes),
      href: quotesPath,
      linkHint: quotesPath ? c.openQuotesTip : undefined,
      metricKey: 'quotes',
      delayMs: 95,
    }),
    makeMetricCell({
      label: c.replies,
      value: formatExact(insight.replies),
      href: postPath,
      linkHint: postPath ? c.openPost : undefined,
      metricKey: 'replies',
      delayMs: 120,
    }),
    makeMetricCell({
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
    sLeft.append(document.createTextNode(c.xScoreLabel), makeHelpMark(c.xScoreTip));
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
    sLeft.append(document.createTextNode(c.viral), makeHelpMark(c.viralTip));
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
      label: string;
      tip: string;
      score: number;
      max: number;
    }> = [
      {
        key: 'views',
        label: c.viralViews,
        tip: c.viralViewsTip,
        score: viralDetail.viewsScore,
        max: viralDetail.viewsMax,
      },
      {
        key: 'engagement',
        label: c.viralEngagement,
        tip: c.viralEngagementTip,
        score: viralDetail.engagementScore,
        max: viralDetail.engagementMax,
      },
      {
        key: 'breakout',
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
      const dot = document.createElement('span');
      dot.className = `fs-pi-dot is-${sub.key}`;
      top.append(dot, document.createTextNode(sub.label));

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
    nodes.push(
      buildEmptyCard({
        icon: 'pieChart',
        title: c.noScoreData,
        actions: [
          { label: c.backToOverview, primary: true, onClick: () => ctx.onSelectTab('overview') },
          { label: c.retryLoad, onClick: () => ctx.onRefresh() },
        ],
      }),
    );
  }

  return nodes;
}

/** Tab 3: 互动 — 极简顶行 + 2×2 扁平基准刻度尺 + 互动分布条 */
function buildEngagementTab(ctx: TabRenderContext): HTMLElement[] {
  const { snapshot, language, c, ratios } = ctx;
  const { insight } = snapshot;
  const nodes: HTMLElement[] = [];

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
      item.append(document.createTextNode(c.totalEngagement), val);
      strip.appendChild(item);
    }
    if (insight.engagementRate !== null) {
      const item = document.createElement('span');
      item.className =
        insight.engagementRate >= 0.025 ? 'fs-pi-rate-item is-good' : 'fs-pi-rate-item';
      item.setAttribute('data-fs-tip', c.weightedTip);
      const val = document.createElement('strong');
      val.textContent = formatPercent(insight.engagementRate);
      item.append(document.createTextNode(c.weightedEngagement), val);
      strip.appendChild(item);
    }
    nodes.push(strip);
  }

  const benchItems: Array<{
    key: string;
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
    mTitle.append(document.createTextNode(c.actionMixTitle), makeHelpMark(c.actionMixTip));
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
    nodes.push(
      buildEmptyCard({
        icon: 'activity',
        title: c.noRatioData,
        actions: [
          { label: c.backToOverview, primary: true, onClick: () => ctx.onSelectTab('overview') },
          { label: c.retryLoad, onClick: () => ctx.onRefresh() },
        ],
      }),
    );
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
  title.textContent = c.repliesTitle;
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
    vTitle.textContent = c.vipTitle;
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
      chip.textContent = `@${vip.handle} · ${compact(vip.followers)}`;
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

type CopyFeedbackState = 'idle' | 'busy' | 'copied' | 'saved' | 'failed';

function readDomFallbackSnippet(postId: string): string | undefined {
  if (!POST_ID_RE.test(postId)) return undefined;
  for (const article of document.querySelectorAll(tweetSelectors.article)) {
    if (extractTweetIdentity(article)?.postId === postId) {
      const text = article.querySelector(tweetSelectors.text)?.textContent?.trim();
      return text || undefined;
    }
  }
  return undefined;
}

function renderCopyButtonLabel(
  btn: HTMLButtonElement,
  state: CopyFeedbackState,
  language: UiLanguage,
): void {
  const copyCopy = COPY[language];
  btn.disabled = state === 'busy';
  const isSuccess = state === 'copied' || state === 'saved';
  btn.replaceChildren(
    makeIcon(
      isSuccess ? 'check' : state === 'failed' ? 'info' : 'image',
      12,
      isSuccess ? 'fs-pi-check-pop' : undefined,
    ),
    document.createTextNode(
      state === 'busy'
        ? copyCopy.copyBusy
        : state === 'copied'
          ? copyCopy.copied
          : state === 'saved'
            ? copyCopy.saved
            : state === 'failed'
              ? copyCopy.copyFailed
              : copyCopy.copyData,
    ),
  );
}

interface LiquidTabController {
  sync: (activeTab: PostInsightTab, instant: boolean) => void;
  handlePointerDown: (
    event: PointerEvent,
    tabId: PostInsightTab,
    getActiveTab: () => PostInsightTab,
    onSelect: (tab: PostInsightTab) => void,
  ) => void;
  shouldSuppressClick: () => boolean;
  remeasure: (activeTab: PostInsightTab) => void;
  observe: (getActiveTab: () => PostInsightTab) => void;
  dispose: () => void;
}

const pillNowMs = (): number =>
  typeof performance !== 'undefined' ? performance.now() : Date.now();

const isPillMotionEnabled = (): boolean => !prefersReducedMotion();

/**
 * 原生 DOM 液态玻璃 Tab 物理控制器（零 React，单源复用 `tone-liquid-pill-core` 250Hz 离线双弹簧内核）。
 * 实现与 Popup `useToneLiquidPill` 1:1 对齐：0ms pointerdown 抢跑、纯 transform WAAPI 飞行、
 * 原位浮起按压（1.03×1.13）、落点文字透镜脉冲、`::after` 棱镜焦散扫光与横向拖拽滑选。
 */
function createLiquidTabController(
  tabList: HTMLElement,
  indicator: HTMLElement,
): LiquidTabController {
  const THRESHOLD_PX = 6;
  let disposed = false;
  let hasMeasured = false;
  let dragging = false;
  let prevTab: PostInsightTab | null = null;
  let pendingTarget: PostInsightTab | undefined;
  let suppressClickUntil = 0;

  let pillAnim: Animation | null = null;
  let flight: PillFlightState | null = null;
  let glideTimer: number | null = null;
  let ro: ResizeObserver | null = null;

  const rest = { l: 0, r: 0, cy: 0, h: 0 };
  let dragRaf: number | null = null;
  let dragLastFrame = 0;
  const dragState = {
    l: 0,
    r: 0,
    vl: 0,
    vr: 0,
    h: 0,
    vh: 0,
    cy: 0,
    baseW: 0,
    baseH: 0,
  };
  let dragCleanup: (() => void) | null = null;

  const clearGlideTimer = (): void => {
    if (glideTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(glideTimer);
      glideTimer = null;
    }
  };

  const setGlidingDom = (on: boolean): void => {
    setDataFlag(tabList, 'toneGlassGliding', on);
    setDataFlag(indicator, 'gliding', on);
  };

  const cancelAnimations = (): void => {
    if (pillAnim) {
      pillAnim.cancel();
      pillAnim = null;
    }
    flight = null;
  };

  const stopDragLoop = (): void => {
    if (dragRaf !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(dragRaf);
      dragRaf = null;
    }
  };

  const detachDrag = (): void => {
    const cleanup = dragCleanup;
    dragCleanup = null;
    if (cleanup) cleanup();
  };

  const getButtons = (): HTMLButtonElement[] => [
    ...tabList.querySelectorAll<HTMLButtonElement>('.fs-pi-tab'),
  ];

  const measureSlot = (
    tabId: PostInsightTab,
  ): (PillSlotRect & { el: HTMLButtonElement }) | null => {
    const el = tabList.querySelector<HTMLButtonElement>(`.fs-pi-tab[data-fs-tab="${tabId}"]`);
    if (!el) return null;

    const hostRect = tabList.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    if (elRect.width > 0 && elRect.height > 0 && hostRect.width > 0) {
      const left = elRect.left - hostRect.left + tabList.scrollLeft;
      const top = elRect.top - hostRect.top + tabList.scrollTop;
      return {
        el,
        left,
        top,
        width: elRect.width,
        height: elRect.height,
        center: left + elRect.width / 2,
      };
    }

    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (w > 0 && h > 0) {
      return {
        el,
        left: el.offsetLeft,
        top: el.offsetTop,
        width: w,
        height: h,
        center: el.offsetLeft + w / 2,
      };
    }
    return null;
  };

  const getLiveState = (): PillKinematics => {
    if (dragging) {
      return {
        l: dragState.l,
        r: dragState.r,
        vl: dragState.vl,
        vr: dragState.vr,
        h: dragState.h,
        vh: dragState.vh,
      };
    }
    if (flight) {
      const now = pillNowMs();
      if (now < flight.startTime + flight.duration) {
        return interpolateFlightAt(flight, now);
      }
    }
    return { l: rest.l, r: rest.r, vl: 0, vr: 0, h: rest.h, vh: 0 };
  };

  const commitRestingBox = (slot: PillSlotRect): void => {
    const w = Math.max(slot.height, slot.width);
    rest.l = slot.left;
    rest.r = slot.left + slot.width;
    rest.cy = slot.top + slot.height * 0.5;
    rest.h = slot.height;
    indicator.style.opacity = '1';
    indicator.style.width = `${Number(w.toFixed(2))}px`;
    indicator.style.height = `${Number(slot.height.toFixed(2))}px`;
    indicator.style.transformOrigin = '0 50%';
    indicator.style.transform = `translate3d(${Number(slot.left.toFixed(2))}px, ${Number(slot.top.toFixed(2))}px, 0)`;
    setDataFlag(tabList, 'tonePillReady', true);
  };

  const launchFlight = (
    from: PillKinematics,
    target: PillSlotRect & { el?: HTMLElement | null },
    takeoffLift: boolean,
  ): void => {
    cancelAnimations();
    commitRestingBox(target);

    const motionOn = isPillMotionEnabled();
    setDataFlag(indicator, 'animated', motionOn);
    if (!motionOn) {
      clearGlideTimer();
      setGlidingDom(false);
      return;
    }

    const tl = target.left;
    const tr = target.left + target.width;
    const targetW = Math.max(target.height, target.width);
    const targetH = target.height;
    const ty = target.top;
    const tcy = target.top + target.height * 0.5;

    const { duration, samples } = solveLiquidFlight(from, { tl, tr, th: targetH }, takeoffLift);

    clearGlideTimer();
    setGlidingDom(true);
    glideTimer = window.setTimeout(() => {
      glideTimer = null;
      if (!dragging && !disposed) setGlidingDom(false);
    }, duration);

    flight = { startTime: pillNowMs(), duration, tl, tr, tcy, th: targetH, samples };

    const dir: 1 | -1 = (tl + tr) * 0.5 >= (from.l + from.r) * 0.5 ? 1 : -1;

    if (typeof indicator.animate === 'function') {
      const pillFrames: Keyframe[] = [];
      for (let i = 0; i < samples.length; i += 1) {
        const s = samples[i]!;
        const w = Math.max(targetH * 0.85, s.r - s.l);
        const sx = w / targetW;
        const sy = s.h / targetH;
        pillFrames.push({
          transform: `translate3d(${s.l.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale3d(${sx.toFixed(4)}, ${sy.toFixed(4)}, 1)`,
        });
      }

      try {
        const anim = indicator.animate(pillFrames, {
          duration,
          easing: 'linear',
          fill: 'none',
        });
        pillAnim = anim;
        anim.onfinish = () => {
          if (pillAnim === anim) {
            pillAnim = null;
            flight = null;
            if (!dragging && !disposed) {
              clearGlideTimer();
              setGlidingDom(false);
            }
          }
        };
      } catch {
        flight = null;
      }

      if (Math.abs((from.l + from.r) * 0.5 - target.center) > 6) {
        launchCausticSheen(indicator, duration, dir);
      }
    }

    if (target.el && Math.abs((from.l + from.r) * 0.5 - target.center) > 8) {
      pulseDestinationLabel(target.el, Math.round(duration * 0.28));
    }
  };

  const launchPressLift = (slot: PillSlotRect): void => {
    if (!isPillMotionEnabled()) return;
    cancelAnimations();
    commitRestingBox(slot);
    setGlidingDom(true);
    if (typeof indicator.animate !== 'function') return;
    const ty = slot.top;
    const tx = slot.left;
    try {
      pillAnim = indicator.animate(
        [
          {
            transform: `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale3d(1, 1, 1)`,
          },
          {
            transform: `translate3d(${(tx - slot.width * 0.015).toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale3d(1.03, 1.13, 1)`,
          },
        ],
        {
          duration: 130,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'forwards',
        },
      );
    } catch {
      // 无 WAAPI 支持环境静默跳过
    }
  };

  const sync = (activeTab: PostInsightTab, instant: boolean): void => {
    if (dragging || disposed) return;
    const changed = prevTab !== null && prevTab !== activeTab;
    prevTab = activeTab;
    pendingTarget = undefined;

    const slot = measureSlot(activeTab);
    if (!slot) {
      // 测试环境（无布局引擎）降级兜底，不报错且保持指示器可见
      const buttons = getButtons();
      const idx = Math.max(
        0,
        buttons.findIndex((b) => b.getAttribute('data-fs-tab') === activeTab),
      );
      if (buttons.length > 0) {
        const pct = 100 / buttons.length;
        indicator.style.width = `calc(${pct.toFixed(3)}% - 4px)`;
        indicator.style.height = '30px';
        indicator.style.transform = `translate3d(calc(${idx * 100}% + ${2 + idx * 3}px), 3px, 0)`;
        indicator.style.opacity = '1';
        setDataFlag(tabList, 'tonePillReady', true);
      }
      return;
    }

    const shouldAnimate = !instant && hasMeasured && changed && isPillMotionEnabled();
    if (!shouldAnimate) {
      hasMeasured = true;
      cancelAnimations();
      clearGlideTimer();
      setGlidingDom(false);
      setDataFlag(indicator, 'animated', false);
      commitRestingBox(slot);
      return;
    }

    const alreadyHeadingThere =
      Math.abs(rest.l - slot.left) < 1 &&
      Math.abs(rest.r - (slot.left + slot.width)) < 1 &&
      Math.abs(rest.h - slot.height) < 1;
    if (alreadyHeadingThere) return;

    launchFlight(getLiveState(), slot, true);
  };

  const handlePointerDown = (
    event: PointerEvent,
    tabId: PostInsightTab,
    getActiveTab: () => PostInsightTab,
    onSelect: (tab: PostInsightTab) => void,
  ): void => {
    if (event.button !== 0 || typeof window === 'undefined' || disposed) return;
    detachDrag();
    stopDragLoop();
    if (!isPillMotionEnabled()) return;

    const buttons = getButtons();
    const slots: Array<PillSlotRect & { id: PostInsightTab; el: HTMLButtonElement }> = [];
    for (const btn of buttons) {
      const id = btn.getAttribute('data-fs-tab') as PostInsightTab | null;
      if (!id) continue;
      const slot = measureSlot(id);
      if (slot) slots.push({ ...slot, id });
    }
    if (slots.length === 0) return;

    const firstSlot = slots[0]!;
    const lastSlot = slots[slots.length - 1]!;
    const clickedSlot = slots.find((s) => s.id === tabId);
    const isDifferentTab = Boolean(clickedSlot && tabId !== getActiveTab());

    // pointerdown 0ms 抢跑起飞 / 当前激活项原位液滴浮起
    if (isDifferentTab && clickedSlot) {
      pendingTarget = tabId;
      launchFlight(getLiveState(), clickedSlot, true);
    } else if (clickedSlot) {
      launchPressLift(clickedSlot);
    }

    const hostRect = tabList.getBoundingClientRect();
    const liveNow = getLiveState();
    const drag = {
      active: true,
      moved: false,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastTime: pillNowMs(),
      smoothVel: 0,
      hostLeft: hostRect.left,
      minL: firstSlot.left,
      maxR: lastSlot.left + lastSlot.width,
      dragCenterX: (liveNow.l + liveNow.r) * 0.5,
      dragW: Math.max(liveNow.h, liveNow.r - liveNow.l),
      lastEmitted: clickedSlot ? tabId : getActiveTab(),
    };

    const startDragLoop = (): void => {
      if (dragRaf !== null || disposed) return;
      dragLastFrame = pillNowMs();

      const tick = (now: number): void => {
        if (disposed || !dragging) {
          dragRaf = null;
          return;
        }
        const dt = Math.min(0.032, Math.max(0.001, (now - dragLastFrame) / 1000));
        dragLastFrame = now;
        const vel = drag.smoothVel;
        const speedNorm = Math.min(1, Math.abs(vel) / 1400);
        const targetH = dragState.baseH + 7 - speedNorm * 2.5;
        const elasticExtra = Math.min(24, Math.abs(vel) * 0.016);

        let dragTargetL = drag.dragCenterX - drag.dragW / 2;
        let dragTargetR = drag.dragCenterX + drag.dragW / 2;
        if (vel > 20) {
          dragTargetR += elasticExtra * 0.45;
          dragTargetL -= elasticExtra * 0.55;
        } else if (vel < -20) {
          dragTargetL -= elasticExtra * 0.45;
          dragTargetR += elasticExtra * 0.55;
        }
        if (dragTargetL < drag.minL) {
          dragTargetL = drag.minL - rubberBandOffset(drag.minL - dragTargetL, 18, 0.34);
        }
        if (dragTargetR > drag.maxR) {
          dragTargetR = drag.maxR + rubberBandOffset(dragTargetR - drag.maxR, 18, 0.34);
        }

        const leftSpr = vel >= 0 ? TRAIL_SPRING : LEAD_SPRING;
        const rightSpr = vel >= 0 ? LEAD_SPRING : TRAIL_SPRING;
        const subSteps = Math.max(2, Math.ceil(dt / 0.008));
        const h = dt / subSteps;

        for (let i = 0; i < subSteps; i += 1) {
          const al =
            (-leftSpr.k * (dragState.l - dragTargetL) - leftSpr.c * dragState.vl) / leftSpr.m;
          const ar =
            (-rightSpr.k * (dragState.r - dragTargetR) - rightSpr.c * dragState.vr) / rightSpr.m;
          dragState.vl += al * h;
          dragState.l += dragState.vl * h;
          dragState.vr += ar * h;
          dragState.r += dragState.vr * h;
          if (dragState.r - dragState.l < dragState.baseH * 0.85) {
            const mid = (dragState.l + dragState.r) * 0.5;
            dragState.l = mid - dragState.baseH * 0.425;
            dragState.r = mid + dragState.baseH * 0.425;
          }
          const ah =
            (-HEIGHT_SPRING.k * (dragState.h - targetH) - HEIGHT_SPRING.c * dragState.vh) /
            HEIGHT_SPRING.m;
          dragState.vh += ah * h;
          dragState.h += dragState.vh * h;
        }

        if (dragState.baseW > 0 && dragState.baseH > 0) {
          const w = Math.max(dragState.baseH * 0.85, dragState.r - dragState.l);
          const sx = w / dragState.baseW;
          const sy = dragState.h / dragState.baseH;
          const ty = dragState.cy - dragState.baseH * 0.5;
          indicator.style.transform = `translate3d(${dragState.l.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale3d(${sx.toFixed(4)}, ${sy.toFixed(4)}, 1)`;
        }

        dragRaf = window.requestAnimationFrame(tick);
      };

      dragRaf = window.requestAnimationFrame(tick);
    };

    const finish = (cancelled: boolean): void => {
      const wasMoved = drag.moved;
      const targetVal = drag.lastEmitted;
      const releaseVel =
        wasMoved && !cancelled ? Math.max(-2200, Math.min(2200, drag.smoothVel)) : 0;

      drag.active = false;
      drag.moved = false;
      dragging = false;
      setDataFlag(indicator, 'scrubbing', false);
      stopDragLoop();
      detachDrag();

      if (wasMoved && !cancelled) {
        suppressClickUntil = pillNowMs() + 240;
        const slot = slots.find((s) => s.id === targetVal);
        if (slot) {
          pendingTarget = targetVal;
          launchFlight(
            {
              l: dragState.l,
              r: dragState.r,
              vl: releaseVel * 0.85,
              vr: releaseVel * 0.85,
              h: dragState.h,
              vh: dragState.vh,
            },
            slot,
            false,
          );
        }
        if (targetVal !== getActiveTab()) {
          onSelect(targetVal);
        }
      } else if (cancelled) {
        pendingTarget = undefined;
        const activeSlot = slots.find((s) => s.id === getActiveTab());
        if (activeSlot) {
          launchFlight(getLiveState(), activeSlot, false);
        } else {
          setGlidingDom(false);
        }
      } else if (!isDifferentTab && clickedSlot) {
        launchFlight(
          {
            l: clickedSlot.left - clickedSlot.width * 0.015,
            r: clickedSlot.left + clickedSlot.width * 1.015,
            vl: 0,
            vr: 0,
            h: clickedSlot.height * 1.13,
            vh: 0,
          },
          clickedSlot,
          false,
        );
      }
    };

    const onPointerMove = (ev: PointerEvent): void => {
      if (!drag.active || ev.pointerId !== drag.pointerId) return;
      const absDx = Math.abs(ev.clientX - drag.startX);
      const absDy = Math.abs(ev.clientY - drag.startY);
      if (!drag.moved) {
        if (absDx < THRESHOLD_PX && absDy < THRESHOLD_PX) return;
        if (absDy > absDx) {
          finish(true);
          return;
        }
        const snap = getLiveState();
        cancelAnimations();
        dragState.l = snap.l;
        dragState.r = snap.r;
        dragState.vl = snap.vl;
        dragState.vr = snap.vr;
        dragState.h = snap.h;
        dragState.vh = snap.vh;
        dragState.cy = rest.cy;
        dragState.baseW = Math.max(rest.h, rest.r - rest.l);
        dragState.baseH = rest.h;
        drag.moved = true;
        dragging = true;
        clearGlideTimer();
        setDataFlag(indicator, 'scrubbing', true);
        setGlidingDom(true);
        startDragLoop();
      }

      const now = pillNowMs();
      const dt = Math.max(0.004, (now - drag.lastTime) / 1000);
      const instantVel = (ev.clientX - drag.lastX) / dt;
      drag.smoothVel = Math.max(-2200, Math.min(2200, drag.smoothVel * 0.55 + instantVel * 0.45));
      drag.lastX = ev.clientX;
      drag.lastTime = now;

      const localX = ev.clientX - drag.hostLeft + tabList.scrollLeft;
      drag.dragCenterX = localX;

      let nearest = slots[0]!;
      let minDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < slots.length; i += 1) {
        const sl = slots[i]!;
        const dist = Math.abs(localX - sl.center);
        if (dist < minDist) {
          minDist = dist;
          nearest = sl;
        }
      }
      drag.dragW = nearest.width;
      if (nearest.id !== drag.lastEmitted) {
        drag.lastEmitted = nearest.id;
        if (nearest.id !== getActiveTab()) {
          onSelect(nearest.id);
        }
      }
    };

    const onPointerUp = (ev: PointerEvent): void => {
      if (!drag.active || ev.pointerId !== drag.pointerId) return;
      finish(false);
    };
    const onPointerCancel = (ev: PointerEvent): void => {
      if (!drag.active || ev.pointerId !== drag.pointerId) return;
      finish(true);
    };
    const onBlur = (): void => {
      if (!drag.active) return;
      finish(true);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerCancel, { passive: true });
    window.addEventListener('blur', onBlur);
    dragCleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('blur', onBlur);
    };
  };

  const remeasure = (activeTab: PostInsightTab): void => {
    if (dragging || disposed) return;
    const activeFlight = flight !== null && pillNowMs() < flight.startTime + flight.duration;
    if (activeFlight) return;
    const slot = measureSlot(pendingTarget ?? activeTab);
    if (slot) {
      hasMeasured = true;
      commitRestingBox(slot);
    }
  };

  const observe = (getActiveTab: () => PostInsightTab): void => {
    ro?.disconnect();
    ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => remeasure(getActiveTab()));
      ro.observe(tabList);
      for (const btn of getButtons()) ro.observe(btn);
    }
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!disposed) remeasure(getActiveTab());
      });
    }
  };

  const dispose = (): void => {
    disposed = true;
    clearGlideTimer();
    ro?.disconnect();
    ro = null;
    detachDrag();
    stopDragLoop();
    cancelAnimations();
  };

  return {
    sync,
    handlePointerDown,
    shouldSuppressClick: () => pillNowMs() < suppressClickUntil,
    remeasure,
    observe,
    dispose,
  };
}

interface PopoverShell {
  panel: HTMLElement;
  tabListEl: HTMLElement;
  tabIndicatorEl: HTMLElement;
  liquidTabs: LiquidTabController;
  stageEl: HTMLElement;
  footNoteEl: HTMLElement;
  downloadBtnEl: HTMLButtonElement;
  copyBtnEl: HTMLButtonElement;
  tabKeysSig: string;
}

export function createPostInsightPopover(deps: PostInsightDeps): PostInsightController {
  const downloadImage = deps.downloadImage ?? downloadInsightCardPng;
  const copyImage =
    deps.copyImage ??
    ((blobPromise: Promise<Blob>, filename: string) =>
      copyInsightCardImage(blobPromise, filename, downloadImage));
  const getTheme = deps.getTheme ?? detectInsightCardTheme;
  const locatePost = deps.locatePost ?? scrollToPost;

  let shell: PopoverShell | null = null;
  let fallbackPanel: HTMLElement | null = null;
  let exitingEl: HTMLElement | null = null;
  let exitTimer: number | undefined;
  let heightTimer: number | undefined;
  let tipEl: HTMLElement | null = null;
  let tipTarget: Element | null = null;
  let activePostId: string | null = null;
  let activeAnchor: Element | null = null;
  let prevFocused: HTMLElement | null = null;
  let activeTab: PostInsightTab = 'overview';
  let onOutsideDown: ((event: MouseEvent) => void) | null = null;
  let onKeyDown: ((event: KeyboardEvent) => void) | null = null;
  let onResize: (() => void) | null = null;
  let onScroll: (() => void) | null = null;
  let copyTimer: number | undefined;
  let copySeq = 0;
  let copyFeedback: CopyFeedbackState = 'idle';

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
    const vw = Math.max(window.innerWidth, 240);
    const vh = Math.max(window.innerHeight, 240);
    const rect = anchor.getBoundingClientRect();
    const w = tipEl.offsetWidth || 180;
    const h = tipEl.offsetHeight || 34;
    let top = rect.top - h - 6;
    if (top < 8) top = rect.bottom + 6;
    top = Math.max(8, Math.min(top, vh - h - 8));
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - w / 2, vw - w - 8));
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
    for (const stale of document.querySelectorAll(`.${POST_INSIGHT_EXIT_CLASS}`)) {
      stale.remove();
    }
  }

  function closeWithMode(animateOut: boolean): void {
    clearTimers();
    hideTip();
    copySeq += 1;
    copyFeedback = 'idle';
    if (onOutsideDown) {
      document.removeEventListener('mousedown', onOutsideDown, true);
      onOutsideDown = null;
    }
    if (onKeyDown) {
      document.removeEventListener('keydown', onKeyDown, true);
      onKeyDown = null;
    }
    if (onResize) {
      window.removeEventListener('resize', onResize);
      onResize = null;
    }
    if (onScroll) {
      window.removeEventListener('scroll', onScroll, true);
      onScroll = null;
    }
    const closingShell = shell;
    const closingPanel = closingShell?.panel ?? fallbackPanel ?? null;
    const focusToRestore =
      closingPanel && closingPanel.contains(document.activeElement) ? prevFocused : null;
    closingShell?.liquidTabs.dispose();
    shell = null;
    fallbackPanel = null;
    activePostId = null;
    activeAnchor = null;
    prevFocused = null;

    clearExiting();
    if (!closingPanel) return;
    if (!animateOut) {
      closingPanel.remove();
      if (focusToRestore?.isConnected) focusToRestore.focus({ preventScroll: true });
      return;
    }
    // 立刻撤除主类名确保 isOpen/DOM 查询同步归零，仅保留退场动画壳 140ms 后清理
    closingPanel.classList.remove(POST_INSIGHT_POPOVER_CLASS);
    closingPanel.classList.add(POST_INSIGHT_EXIT_CLASS);
    closingPanel.removeAttribute('role');
    closingPanel.removeAttribute('aria-modal');
    if (focusToRestore?.isConnected) focusToRestore.focus({ preventScroll: true });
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
      label: string;
      badge?: number;
      badgeWarn?: boolean;
    }> = [
      { id: 'overview', label: c.tabOverview },
      { id: 'algorithm', label: c.tabAlgorithm },
      { id: 'engagement', label: c.tabEngagement },
    ];
    if (audit) {
      tabItems.push({
        id: 'replies',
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
        btn.id = `fs-pi-tab-${tab.id}`;
        btn.className = 'fs-pi-tab';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-controls', `fs-pi-panel-${tab.id}`);
        btn.setAttribute('data-fs-tab', tab.id);

        const labelWrap = document.createElement('span');
        labelWrap.className = 'fs-pi-tab-label-wrap';
        labelWrap.setAttribute('data-tone-pill-label', '');
        const labelSpan = document.createElement('span');
        labelSpan.className = 'fs-pi-tab-label';
        labelSpan.setAttribute('data-label', tab.label);
        labelSpan.textContent = tab.label;
        labelWrap.appendChild(labelSpan);
        if (tab.badge !== undefined) {
          const badge = document.createElement('span');
          badge.className = tab.badgeWarn ? 'fs-pi-tab-badge is-warn' : 'fs-pi-tab-badge';
          badge.textContent = String(tab.badge);
          labelWrap.appendChild(badge);
        }
        btn.appendChild(labelWrap);

        btn.addEventListener('pointerdown', (event) => {
          currentShell.liquidTabs.handlePointerDown(
            event,
            tab.id,
            () => activeTab,
            (next) => switchTab(next),
          );
        });
        btn.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (currentShell.liquidTabs.shouldSuppressClick()) return;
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
      currentShell.liquidTabs.observe(() => activeTab);
    }

    for (const btn of currentShell.tabListEl.querySelectorAll<HTMLButtonElement>('.fs-pi-tab')) {
      const selected = btn.getAttribute('data-fs-tab') === activeTab;
      btn.setAttribute('aria-selected', String(selected));
      btn.tabIndex = selected ? 0 : -1;
    }

    currentShell.liquidTabs.sync(activeTab, instantIndicator || rebuilt);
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

    // 1. 更新无障碍名称与顶部单行 Tab 导航
    currentShell.panel.setAttribute('aria-label', isSelf ? c.selfTitle : c.title);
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
    body.id = `fs-pi-panel-${activeTab}`;
    body.className = enterClass;
    body.setAttribute('role', 'tabpanel');
    body.setAttribute('aria-labelledby', `fs-pi-tab-${activeTab}`);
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
      onRefresh: () => refresh(),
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
        }, 210);
      } else {
        stage.style.height = '';
      }
    } else {
      stage.replaceChildren(body);
    }

    // 3. 更新持久底栏：左为作者身份与实测增量，右为复制按钮
    const handleEl = document.createElement('span');
    handleEl.className = 'fs-pi-foot-handle';
    handleEl.textContent = `@${insight.handle}`;

    const tailParts: string[] = [];
    if (author?.followers !== undefined) {
      tailParts.push(c.followersShort(formatCount(author.followers, language)));
    }
    const ageText = formatAge(insight.ageHours, language);
    if (ageText) tailParts.push(ageText);

    const vDetail = insight.velocityDetail;
    const hasMeasured =
      vDetail?.source === 'measured' && vDetail.gapMs !== null && vDetail.deltaViews !== null;
    if (hasMeasured) {
      const mins = Math.max(1, Math.round(vDetail.gapMs! / 60_000));
      const delta = formatCount(vDetail.deltaViews!, language);
      tailParts.push(c.footMeasured(mins, delta));
      currentShell.footNoteEl.setAttribute('data-fs-tip', c.footMeasuredTip(mins, delta));
    } else {
      currentShell.footNoteEl.removeAttribute('data-fs-tip');
    }
    currentShell.footNoteEl.replaceChildren(
      handleEl,
      ...(tailParts.length > 0 ? [document.createTextNode(` · ${tailParts.join(' · ')}`)] : []),
    );
    currentShell.downloadBtnEl.setAttribute('aria-label', c.downloadImageTip);
    currentShell.downloadBtnEl.setAttribute('data-fs-tip', c.downloadImageTip);
    currentShell.downloadBtnEl.disabled = copyFeedback === 'busy';
    currentShell.copyBtnEl.setAttribute('data-fs-tip', c.copyDataTip);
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
    clampPopoverInViewport(shell.panel);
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
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', c.title);
    panel.tabIndex = -1;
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

    // 1. 单行顶栏：左零轨道液滴玻璃 Tab 导航，右关闭按钮
    const head = document.createElement('div');
    head.className = 'fs-pi-head';

    const tabListEl = document.createElement('div');
    tabListEl.className = 'fs-pi-tabs';
    tabListEl.setAttribute('role', 'tablist');
    tabListEl.setAttribute('aria-label', c.tabListLabel);
    tabListEl.setAttribute('data-tone-glass-host', '');
    const tabIndicatorEl = document.createElement('span');
    tabIndicatorEl.className = 'fs-pi-tab-indicator';
    tabIndicatorEl.setAttribute('aria-hidden', 'true');
    tabIndicatorEl.setAttribute('data-tone-glass-highlight', '');
    tabIndicatorEl.setAttribute('data-tone-glass-overlay', 'true');
    tabListEl.appendChild(tabIndicatorEl);
    const liquidTabs = createLiquidTabController(tabListEl, tabIndicatorEl);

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
    head.append(tabListEl, closeBtn);
    panel.appendChild(head);

    // 2. 持久内容舞台
    const stageEl = document.createElement('div');
    stageEl.className = 'fs-pi-stage';
    panel.appendChild(stageEl);

    // 3. 持久底栏：左作者身份与实测增量，右下载/复制全维度数据长图按钮
    const foot = document.createElement('div');
    foot.className = 'fs-pi-foot';
    const footNoteEl = document.createElement('span');
    footNoteEl.className = 'fs-pi-foot-note';

    const actions = document.createElement('div');
    actions.className = 'fs-pi-foot-actions';

    const setActionState = (next: CopyFeedbackState, autoReset: boolean): void => {
      copyFeedback = next;
      if (copyTimer !== undefined) {
        window.clearTimeout(copyTimer);
        copyTimer = undefined;
      }
      if (copyBtnEl.isConnected) {
        renderCopyButtonLabel(copyBtnEl, next, deps.getLanguage());
      }
      if (downloadBtnEl.isConnected) {
        downloadBtnEl.disabled = next === 'busy';
      }
      if (autoReset) {
        copyTimer = window.setTimeout(() => {
          copyFeedback = 'idle';
          if (copyBtnEl.isConnected) renderCopyButtonLabel(copyBtnEl, 'idle', deps.getLanguage());
          if (downloadBtnEl.isConnected) downloadBtnEl.disabled = false;
        }, COPY_RESET_MS);
      }
    };

    const prepareCardRender = () => {
      const postId = activePostId ?? insight.postId;
      const latest = deps.getSnapshot(postId) ?? snapshot;
      const latestAudit = collectDetailReplyAudit(latest.insight.postId, deps.getAuthor);
      const fallbackSnippet = latest.insight.snippet
        ? undefined
        : readDomFallbackSnippet(latest.insight.postId);
      const filename = buildInsightCardFilename(latest.insight.handle, latest.insight.postId);
      const blobPromise = renderPostInsightCardBlob({
        snapshot: latest,
        language: deps.getLanguage(),
        audit: latestAudit,
        theme: getTheme(),
        ...(fallbackSnippet ? { fallbackSnippet } : {}),
        ...(deps.now ? { now: deps.now() } : {}),
      });
      return { blobPromise, filename };
    };

    const downloadBtnEl = document.createElement('button');
    downloadBtnEl.type = 'button';
    downloadBtnEl.className = 'fs-pi-btn fs-pi-btn-icon';
    downloadBtnEl.setAttribute('data-fs-action', 'download-image');
    downloadBtnEl.setAttribute('aria-label', c.downloadImageTip);
    downloadBtnEl.setAttribute('data-fs-tip', c.downloadImageTip);
    downloadBtnEl.appendChild(makeIcon('download', 13));
    downloadBtnEl.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (copyFeedback === 'busy') return;
      const seq = ++copySeq;
      setActionState('busy', false);
      const { blobPromise, filename } = prepareCardRender();
      void blobPromise
        .then((blob) => {
          downloadImage(blob, filename);
          if (seq !== copySeq) return;
          setActionState('saved', true);
        })
        .catch(() => {
          if (seq !== copySeq) return;
          setActionState('failed', true);
        });
    });

    const copyBtnEl = document.createElement('button');
    copyBtnEl.type = 'button';
    copyBtnEl.className = 'fs-pi-btn fs-pi-btn-primary';
    copyBtnEl.setAttribute('data-fs-action', 'copy-image');
    copyBtnEl.setAttribute('data-fs-tip', c.copyDataTip);
    copyBtnEl.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (copyFeedback === 'busy') return;
      const seq = ++copySeq;
      setActionState('busy', false);
      const { blobPromise, filename } = prepareCardRender();
      void copyImage(blobPromise, filename)
        .then((outcome) => {
          if (seq !== copySeq) return;
          setActionState(outcome === 'downloaded' ? 'saved' : 'copied', true);
        })
        .catch(() => {
          if (seq !== copySeq) return;
          setActionState('failed', true);
        });
    });
    actions.append(downloadBtnEl, copyBtnEl);

    foot.append(footNoteEl, actions);
    panel.appendChild(foot);

    return {
      panel,
      tabListEl,
      tabIndicatorEl,
      liquidTabs,
      stageEl,
      footNoteEl,
      downloadBtnEl,
      copyBtnEl,
      tabKeysSig: '',
    };
  }

  function readSnapshotSafe(postId: string): {
    snapshot: PostInsightSnapshot | null;
    failed: boolean;
  } {
    try {
      return { snapshot: deps.getSnapshot(postId), failed: false };
    } catch {
      return { snapshot: null, failed: true };
    }
  }

  function buildFallbackPanel(postId: string, failed: boolean): HTMLElement {
    const c = COPY[deps.getLanguage()];
    const panel = document.createElement('div');
    panel.className = POST_INSIGHT_POPOVER_CLASS;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', c.title);
    panel.setAttribute('data-fs-state', failed ? 'error' : 'empty');
    panel.tabIndex = -1;
    panel.addEventListener('click', (event) => {
      event.stopPropagation();
    });

    const head = document.createElement('div');
    head.className = 'fs-pi-head';
    const headTitle = document.createElement('span');
    headTitle.className = 'fs-pi-head-title';
    headTitle.textContent = c.title;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fs-pi-close';
    closeBtn.setAttribute('aria-label', c.close);
    closeBtn.appendChild(makeIcon('close', 14));
    closeBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      close();
    });
    head.append(headTitle, closeBtn);

    const body = document.createElement('div');
    body.className = 'fs-pi-body';
    body.appendChild(
      buildEmptyCard({
        icon: failed ? 'info' : 'barChart',
        title: failed ? c.loadSnapshotFailed : c.noSnapshotData,
        tone: failed ? 'error' : 'default',
        actions: [
          {
            label: c.retryLoad,
            primary: true,
            onClick: () => open({ postId, anchor: activeAnchor }),
          },
          {
            label: c.close,
            onClick: () => close(),
          },
        ],
      }),
    );

    panel.append(head, body);
    return panel;
  }

  function bindGlobalListeners(panel: HTMLElement): void {
    onOutsideDown = (event: MouseEvent): void => {
      const target = event.target instanceof Node ? event.target : null;
      if (!target || !panel.isConnected) return;
      if (panel.contains(target)) return;
      if (activeAnchor?.isConnected && activeAnchor.contains(target)) return;
      close();
    };
    onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      if (event.key === 'Tab' && panel.isConnected) {
        const focusables = [
          ...panel.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], [tabindex="0"]'),
        ].filter((el) => el.tabIndex >= 0);
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        } else if (
          event.shiftKey &&
          (document.activeElement === first || document.activeElement === panel)
        ) {
          event.preventDefault();
          last.focus();
        }
      }
    };
    onResize = (): void => {
      hideTip();
      if (shell?.panel.isConnected) {
        positionPopover(shell.panel, activeAnchor);
        shell.liquidTabs.remeasure(activeTab);
      } else if (fallbackPanel?.isConnected) {
        positionPopover(fallbackPanel, activeAnchor);
      }
    };
    onScroll = (): void => {
      hideTip();
    };
    document.addEventListener('mousedown', onOutsideDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
  }

  function open(request: PostInsightOpenRequest): void {
    const { snapshot, failed } = readSnapshotSafe(request.postId);
    const samePost = activePostId === request.postId;
    const openerFocus =
      request.anchor instanceof HTMLElement
        ? request.anchor
        : document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    closeWithMode(false);
    ensurePostInsightStyles();
    activePostId = request.postId;
    activeAnchor = request.anchor ?? null;
    prevFocused = openerFocus;
    if (!samePost) activeTab = 'overview';

    if (!snapshot) {
      const emptyPanel = buildFallbackPanel(request.postId, failed);
      fallbackPanel = emptyPanel;
      document.body.appendChild(emptyPanel);
      positionPopover(emptyPanel, activeAnchor);
      emptyPanel.focus({ preventScroll: true });
      bindGlobalListeners(emptyPanel);
      return;
    }

    const built = buildShell(snapshot);
    shell = built;
    document.body.appendChild(built.panel);
    updateShell(built, snapshot, 'open');
    positionPopover(built.panel, activeAnchor);
    // 面板挂载并确定宽度后立刻校准一次液滴胶囊像素位置
    built.liquidTabs.sync(activeTab, true);
    built.panel.focus({ preventScroll: true });
    bindGlobalListeners(built.panel);
  }

  function refresh(): void {
    if (!activePostId) return;
    if (fallbackPanel?.isConnected) {
      const { snapshot } = readSnapshotSafe(activePostId);
      if (snapshot) open({ postId: activePostId, anchor: activeAnchor });
      return;
    }
    if (!shell) return;
    const { snapshot } = readSnapshotSafe(activePostId);
    if (!snapshot) return;
    updateShell(shell, snapshot, 'refresh');
  }

  return {
    open,
    refresh,
    close,
    isOpen: () => Boolean(shell?.panel.isConnected || fallbackPanel?.isConnected),
    openPostId: () =>
      shell?.panel.isConnected || fallbackPanel?.isConnected ? activePostId : null,
    dispose,
  };
}
