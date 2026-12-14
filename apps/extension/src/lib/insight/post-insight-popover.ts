/**
 * 单帖实时数据洞察浮层（按需懒加载模块：chunks/lazy-post-insight.js）。
 *
 * 在推文旁直接展开可交互的实时数据面板：
 * - 6 项精确计数（浏览 / 点赞 / 纯转发 / 引用 / 回复 / 收藏），转发与引用一键直达原生列表；
 * - 衍生比率（总互动率 / 加权互动率 / 藏赞比 / 转赞比 / 评赞比 / 引用占比）与 X vm-ranker 权重构成条；
 * - 流速趋势、预计 24h 浏览、破圈倍数、相对常态倍数、冷启动与回复机会诊断；
 * - 帖子详情页自动汇总当前已加载回复里的水军 / AI 号数量与高粉回复者（点击定位）；
 * - 页面收到新的 GraphQL 数据时原地实时刷新，全部文本走 textContent，零额外 X 请求。
 */
import {
  accountTier,
  engagementDiagnosis,
  engagementWeightBreakdown,
  postRatios,
  resolveConfig,
  viralScoreDetail,
  type AccountTier,
  type ViralScoreBreakdown,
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
const POST_INSIGHT_STYLE_ID = 'feedsieve-post-insight-styles';
const SVG_NS = 'http://www.w3.org/2000/svg';

const POST_INSIGHT_CSS = `
  .${POST_INSIGHT_POPOVER_CLASS} {
    --fs-pi-bg: rgba(253, 253, 252, 0.96);
    --fs-pi-surface: #ffffff;
    --fs-pi-subtle: #f7f7f5;
    --fs-pi-recessed: #f2f2ef;
    --fs-pi-hover: rgba(26, 26, 23, 0.055);
    --fs-pi-ink: #1a1a17;
    --fs-pi-ink-secondary: #4e4d49;
    --fs-pi-ink-muted: #5b5a55;
    --fs-pi-border: #e3e3e0;
    --fs-pi-border-subtle: rgba(26, 26, 23, 0.075);
    --fs-pi-border-strong: #d8d8d3;
    --fs-pi-primary: #1a1a17;
    --fs-pi-primary-hover: #2e2e2a;
    --fs-pi-on-primary: #fdfdfc;
    --fs-pi-accent: #cc3a1d;
    --fs-pi-accent-ink: #b92c11;
    --fs-pi-accent-soft: #feebe7;
    --fs-pi-accent-border: #f9c6bc;
    --fs-pi-success: #1a7e64;
    --fs-pi-success-ink: #156f57;
    --fs-pi-warning-ink: #945400;
    --fs-pi-info: #006fca;
    --fs-pi-ai: #5b5bd6;
    --fs-pi-track: rgba(26, 26, 23, 0.08);
    --fs-pi-shadow-xs: 0 0 0 1px rgba(26, 26, 23, 0.06), 0 1px 2px rgba(26, 26, 23, 0.05);
    --fs-pi-shadow-shell:
      inset 0 1px 0 0 rgba(255, 255, 255, 0.88),
      0 22px 54px -12px rgba(26, 26, 23, 0.18),
      0 4px 12px -2px rgba(26, 26, 23, 0.06),
      0 0 0 1px rgba(26, 26, 23, 0.09);
    --fs-pi-bevel-primary:
      inset 0 1px 0 0 rgba(255, 255, 255, 0.2),
      inset 0 -1px 0 0 rgba(26, 26, 23, 0.2),
      0 1px 2px rgba(26, 26, 23, 0.14);
    --fs-pi-focus: 0 0 0 2px #fdfdfc, 0 0 0 4px #cc3a1d, 0 0 0 6px rgba(204, 58, 29, 0.2);
    --fs-pi-ease: cubic-bezier(0.23, 1, 0.32, 1);
    --fs-pi-sans:
      "InterVariable", "Inter", "IBM Plex Sans SC", -apple-system, BlinkMacSystemFont,
      "PingFang SC", "HarmonyOS Sans SC", "MiSans", "Hiragino Sans GB", "Microsoft YaHei UI", sans-serif;

    position: fixed;
    z-index: 2147483647;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    max-height: min(92vh, 740px);
    overflow: hidden;
    border: 0;
    border-radius: 18px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-bg);
    backdrop-filter: blur(24px) saturate(150%);
    -webkit-backdrop-filter: blur(24px) saturate(150%);
    color: var(--fs-pi-ink);
    box-shadow: var(--fs-pi-shadow-shell);
    color-scheme: light;
    font: 13px/1.4 var(--fs-pi-sans);
    font-feature-settings: "cv02" 1, "cv03" 1, "cv04" 1;
    text-align: left;
    -webkit-font-smoothing: antialiased;
    animation: fs-pi-enter 160ms var(--fs-pi-ease);
  }
  .${POST_INSIGHT_POPOVER_CLASS} * { box-sizing: border-box; }
  @keyframes fs-pi-enter {
    from { opacity: 0; transform: translateY(-4px) scale(0.985); }
  }
  html[data-feedsieve-theme='dark'] .${POST_INSIGHT_POPOVER_CLASS} {
    --fs-pi-bg: rgba(24, 24, 23, 0.96);
    --fs-pi-surface: #222220;
    --fs-pi-subtle: #151514;
    --fs-pi-recessed: rgba(240, 240, 236, 0.048);
    --fs-pi-hover: rgba(240, 240, 236, 0.075);
    --fs-pi-ink: #f0f0ec;
    --fs-pi-ink-secondary: #cfcdc6;
    --fs-pi-ink-muted: #adaba3;
    --fs-pi-border: #2e2d2a;
    --fs-pi-border-subtle: rgba(240, 240, 236, 0.08);
    --fs-pi-border-strong: #3e3d39;
    --fs-pi-primary: #f0f0ec;
    --fs-pi-primary-hover: #deded8;
    --fs-pi-on-primary: #111110;
    --fs-pi-accent: #e54d2e;
    --fs-pi-accent-ink: #ff977d;
    --fs-pi-accent-soft: rgba(204, 58, 29, 0.18);
    --fs-pi-accent-border: rgba(229, 77, 46, 0.36);
    --fs-pi-success: #17785e;
    --fs-pi-success-ink: #1fd8a4;
    --fs-pi-warning-ink: #ffca16;
    --fs-pi-info: #70b8ff;
    --fs-pi-ai: #b1a9ff;
    --fs-pi-track: rgba(240, 240, 236, 0.09);
    --fs-pi-shadow-xs:
      inset 0 1px 0 0 rgba(255, 255, 255, 0.06),
      0 1px 3px rgba(0, 0, 0, 0.45),
      0 0 0 1px rgba(240, 240, 236, 0.08);
    --fs-pi-shadow-shell:
      inset 0 1px 0 0 rgba(255, 255, 255, 0.085),
      0 24px 56px -12px rgba(0, 0, 0, 0.78),
      0 0 0 1px rgba(240, 240, 236, 0.11);
    --fs-pi-bevel-primary:
      inset 0 1px 0 0 rgba(255, 255, 255, 0.42),
      inset 0 -1px 0 0 rgba(17, 17, 16, 0.16),
      0 1px 3px rgba(0, 0, 0, 0.4);
    --fs-pi-focus: 0 0 0 2px #111110, 0 0 0 4px #e54d2e, 0 0 0 6px rgba(229, 77, 46, 0.3);
    color-scheme: dark;
  }

  /* 顶栏：单行紧凑结构（标题 + 实时点 + 身份信息 | 状态徽标 + 关闭） */
  .fs-pi-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 11px 14px 10px;
    border-bottom: 1px solid var(--fs-pi-border-subtle);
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
    gap: 7px;
    flex: none;
  }
  .fs-pi-title {
    font-size: 14px;
    font-weight: 600;
    letter-spacing: -0.015em;
    color: var(--fs-pi-ink);
    white-space: nowrap;
  }
  .fs-pi-live {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: auto;
    padding: 0;
    border-radius: 0;
    background: transparent;
    color: var(--fs-pi-success-ink);
    font-size: 12px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
  }
  .fs-pi-live::before {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
  }
  .fs-pi-meta {
    min-width: 0;
    margin-top: 0;
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .fs-pi-head-right {
    display: inline-flex;
    align-items: center;
    gap: 6px;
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
    transition: background-color 140ms var(--fs-pi-ease), color 140ms var(--fs-pi-ease);
  }
  .fs-pi-close:hover { background: var(--fs-pi-hover); color: var(--fs-pi-ink); }
  .fs-pi-close:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }

  .fs-pi-body {
    overflow-y: auto;
    padding: 10px 14px 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    scrollbar-width: thin;
    scrollbar-color: transparent transparent;
  }
  .fs-pi-body:hover,
  .fs-pi-body:focus-within {
    scrollbar-color: var(--fs-pi-border-strong) transparent;
  }
  .fs-pi-body::-webkit-scrollbar { width: 4px; height: 0; }
  .fs-pi-body::-webkit-scrollbar-track { background: transparent; }
  .fs-pi-body::-webkit-scrollbar-thumb {
    border-radius: 999px;
    background: transparent;
  }
  .fs-pi-body:hover::-webkit-scrollbar-thumb {
    background: var(--fs-pi-border-strong);
  }

  /* Row 1: 6 项核心计数收进一整条 6 列宽横栏，一扫而过无需折两行 */
  .fs-pi-grid {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 2px;
    padding: 4px;
    border-radius: 13px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-recessed);
  }
  .fs-pi-cell {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 7px 8px;
    border: 0;
    border-radius: 9px;
    corner-shape: superellipse(1.75);
    background: transparent;
    color: inherit;
    text-decoration: none;
    min-width: 0;
  }
  .fs-pi-cell-link {
    cursor: pointer;
    transition: background-color 140ms var(--fs-pi-ease), box-shadow 140ms var(--fs-pi-ease);
  }
  .fs-pi-cell-link:hover {
    background: var(--fs-pi-surface);
    box-shadow: var(--fs-pi-shadow-xs);
  }
  .fs-pi-cell-link:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }
  .fs-pi-cell-label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 2px;
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
    font-weight: 500;
    line-height: 1.25;
  }
  .fs-pi-cell-label-main {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    white-space: nowrap;
  }
  .fs-pi-cell-label-main svg {
    flex: none;
    opacity: 0.72;
  }
  .fs-pi-arrow {
    display: inline-flex;
    align-items: center;
    color: var(--fs-pi-ink-muted);
    opacity: 0.6;
    transition: color 140ms var(--fs-pi-ease), opacity 140ms var(--fs-pi-ease), transform 140ms var(--fs-pi-ease);
  }
  .fs-pi-cell-link:hover .fs-pi-arrow {
    color: var(--fs-pi-accent-ink);
    opacity: 1;
    transform: translate(1px, -1px);
  }
  .fs-pi-cell-val {
    font-size: 17px;
    font-weight: 600;
    line-height: 1.2;
    letter-spacing: -0.025em;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Row 2 & 3: 双列 Bento 布局，左右对称分组、一屏展示零滚动 */
  .fs-pi-bento {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    align-items: stretch;
  }
  .fs-pi-bento > :only-child {
    grid-column: 1 / -1;
  }

  /* 分组指标列表（位于互动质量 / 传播表现 Bento 卡内） */
  .fs-pi-rows {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .fs-pi-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
    font-size: 12px;
    line-height: 1.4;
  }
  .fs-pi-row-label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--fs-pi-ink-muted);
    white-space: nowrap;
  }
  .fs-pi-row-val {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    text-align: right;
    color: var(--fs-pi-ink);
    white-space: nowrap;
  }
  .fs-pi-row-val.is-good { color: var(--fs-pi-success-ink); }
  .fs-pi-row-val.is-warn { color: var(--fs-pi-warning-ink); }
  .fs-pi-help {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: 14px;
    border: 0;
    border-radius: 50%;
    color: var(--fs-pi-ink-muted);
    opacity: 0.5;
    cursor: help;
    user-select: none;
    transition: opacity 120ms var(--fs-pi-ease), color 120ms var(--fs-pi-ease);
  }
  .fs-pi-help:hover,
  .fs-pi-row-label[data-fs-tip]:hover .fs-pi-help,
  .fs-pi-section-title[data-fs-tip]:hover .fs-pi-help {
    opacity: 1;
    color: var(--fs-pi-ink);
  }
  .fs-pi-row-label[data-fs-tip],
  .fs-pi-section-title[data-fs-tip],
  .fs-pi-score-name[data-fs-tip],
  .fs-pi-foot-note[data-fs-tip] {
    cursor: help;
  }
  .fs-pi-section-title svg {
    flex: none;
    color: var(--fs-pi-ink-muted);
  }

  /* 统一内凹托盘卡片（算法分 / 传播指数 / 互动质量 / 传播表现 / 评论体检） */
  .fs-pi-section {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 10px 12px;
    border-radius: 13px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-recessed);
    min-width: 0;
  }
  .fs-pi-section.is-inline {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
  }
  .fs-pi-section-head {
    display: flex;
    align-items: baseline;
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
  .fs-pi-score-total {
    color: var(--fs-pi-accent-ink);
    font-size: 15px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .fs-pi-score-total.is-neutral {
    color: var(--fs-pi-ink);
  }
  .fs-pi-score-total small {
    margin-left: 2px;
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
    font-weight: 500;
  }

  .fs-pi-bar {
    display: flex;
    width: 100%;
    height: 5px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--fs-pi-track);
    gap: 2px;
  }
  .fs-pi-seg { display: block; height: 100%; border-radius: 999px; }
  .fs-pi-seg-reply { background: var(--fs-pi-info); }
  .fs-pi-seg-quote { background: var(--fs-pi-ai); }
  .fs-pi-seg-retweet { background: var(--fs-pi-success); }
  .fs-pi-seg-like { background: var(--fs-pi-accent); }

  .fs-pi-score-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .fs-pi-score-entry {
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
  .fs-pi-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    flex: none;
  }
  .fs-pi-score-name {
    color: var(--fs-pi-ink);
    font-weight: 500;
    white-space: nowrap;
  }
  .fs-pi-score-formula {
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .fs-pi-score-right {
    display: inline-flex;
    align-items: baseline;
    justify-content: flex-end;
    gap: 4px;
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
    font-size: 12px;
  }
  .fs-pi-mini-track {
    width: 100%;
    height: 3px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--fs-pi-track);
  }
  .fs-pi-mini-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--fs-pi-accent);
  }

  /* 诊断状态徽标：内置在顶栏右侧，纯 SVG 图标 + 短结论，完整说明收进 hover */
  .fs-pi-notes {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
  }
  .fs-pi-note {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 8px;
    border: 1px solid var(--fs-pi-border-subtle);
    border-radius: 7px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-recessed);
    color: var(--fs-pi-ink-secondary);
    font-size: 12px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    cursor: help;
    transition: background-color 140ms var(--fs-pi-ease), border-color 140ms var(--fs-pi-ease), color 140ms var(--fs-pi-ease);
  }
  .fs-pi-note svg {
    flex: none;
    color: var(--fs-pi-ink-muted);
  }
  .fs-pi-note:hover {
    border-color: var(--fs-pi-border-strong);
    background: var(--fs-pi-surface);
    color: var(--fs-pi-ink);
  }
  .fs-pi-note.is-good svg { color: var(--fs-pi-success-ink); }
  .fs-pi-note.is-warn svg { color: var(--fs-pi-warning-ink); }
  .fs-pi-note.is-accent svg { color: var(--fs-pi-accent-ink); }

  /* 瞬时 Tone 悬浮解释浮签（承接全部说明文案） */
  .fs-pi-tip {
    position: fixed;
    z-index: 2147483647;
    max-width: min(272px, calc(100vw - 16px));
    padding: 7px 10px;
    border: 1px solid rgba(240, 240, 236, 0.14);
    border-radius: 9px;
    corner-shape: superellipse(1.75);
    background: rgba(26, 26, 23, 0.95);
    backdrop-filter: blur(14px) saturate(150%);
    -webkit-backdrop-filter: blur(14px) saturate(150%);
    color: #fdfdfc;
    font: 12px/1.45 var(--fs-pi-sans);
    box-shadow: 0 12px 30px -6px rgba(0, 0, 0, 0.36);
    pointer-events: none;
    white-space: pre-line;
  }
  html[data-feedsieve-theme='dark'] .fs-pi-tip {
    background: rgba(34, 34, 32, 0.96);
    color: #f0f0ec;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 14px 34px -6px rgba(0, 0, 0, 0.72);
  }
  .fs-pi-audit-summary {
    font-weight: 500;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-ink-secondary);
  }
  .fs-pi-vips {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
  }
  .fs-pi-vip-label {
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
    font-weight: 500;
  }
  .fs-pi-vip-chip {
    height: 24px;
    padding: 0 8px;
    border: 1px solid var(--fs-pi-border);
    border-radius: 7px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-surface);
    color: var(--fs-pi-ink);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition: border-color 140ms var(--fs-pi-ease), background-color 140ms var(--fs-pi-ease), color 140ms var(--fs-pi-ease);
  }
  .fs-pi-vip-chip:hover {
    border-color: var(--fs-pi-accent-border);
    background: var(--fs-pi-accent-soft);
    color: var(--fs-pi-accent-ink);
  }
  .fs-pi-vip-chip:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }

  /* 底部操作栏：暖灰底槽 + Tone 8px 超椭圆按钮 */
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
    transition: background-color 140ms var(--fs-pi-ease), border-color 140ms var(--fs-pi-ease), transform 110ms var(--fs-pi-ease);
  }
  .fs-pi-btn svg {
    flex: none;
  }
  .fs-pi-btn:hover { background: var(--fs-pi-hover); border-color: var(--fs-pi-border-strong); }
  .fs-pi-btn:active { transform: scale(0.98); }
  .fs-pi-btn:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }
  .fs-pi-btn-primary {
    border-color: transparent;
    background: var(--fs-pi-primary);
    color: var(--fs-pi-on-primary);
    font-weight: 600;
    box-shadow: var(--fs-pi-bevel-primary);
  }
  .fs-pi-btn-primary:hover { background: var(--fs-pi-primary-hover); border-color: transparent; }

  /* 窄屏自动收折：6 列收为 3×2，双列 Bento 收为单列 */
  @media (max-width: 580px) {
    .fs-pi-head { flex-wrap: wrap; }
    .fs-pi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .fs-pi-bento { grid-template-columns: 1fr; }
  }

  @media (prefers-reduced-transparency: reduce) {
    .${POST_INSIGHT_POPOVER_CLASS} {
      background: #fdfdfc;
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
    }
    html[data-feedsieve-theme='dark'] .${POST_INSIGHT_POPOVER_CLASS} {
      background: #191918;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .${POST_INSIGHT_POPOVER_CLASS} {
      animation: none;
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
  | 'info'
  | 'barChart'
  | 'gauge'
  | 'clock'
  | 'sprout'
  | 'target'
  | 'lightbulb'
  | 'alert'
  | 'trendDown'
  | 'zap'
  | 'copy'
  | 'check'
  | 'shield'
  | 'activity'
  | 'trendingUp';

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
  info: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z', 'M12 16v-4', 'M12 8h.01'],
  barChart: ['M3 3v18h18', 'M18 17V9', 'M13 17V5', 'M8 17v-3'],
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
  copy: [
    'M9 9h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z',
    'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  ],
  check: ['M20 6 9 17l-5-5'],
  shield: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z'],
  activity: ['M22 12h-4l-3 9L9 3l-3 9H2'],
  trendingUp: ['m22 7-8.5 8.5-5-5L2 17', 'M16 7h6v6'],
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
const TOP_REPLIERS_LIMIT = 3;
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
    selfTitle: '我的帖子数据',
    liveBadge: '实时',
    close: '关闭',
    views: '浏览',
    likes: '点赞',
    retweets: '转发',
    retweetsMd: '纯转发',
    quotes: '引用',
    replies: '回复',
    bookmarks: '收藏',
    openQuotes: '引用',
    openQuotesTip: '查看引用这条帖子的推文',
    openRetweets: '转发',
    openRetweetsTip: '查看纯转发列表',
    openLikes: '点赞名单',
    openPost: '查看帖子详情',
    groupQuality: '互动质量',
    groupReach: '传播表现',
    totalEngagement: '总互动率',
    weightedEngagement: '加权互动',
    weightedTip: '按 X vm-ranker 权重计算：回复 5×、引用 5×、纯转发 1×、点赞 0.708×',
    bookmarkToLike: '藏赞比',
    bookmarkToLikeTip: '收藏 ÷ 点赞，高于 30% 通常代表高干货 / 工具类内容',
    repostToLike: '转赞比',
    replyToLike: '评赞比',
    replyToLikeTip: '回复 ÷ 点赞，高于 100% 通常意味着强讨论或争议',
    quoteShare: '引用占比',
    quoteShareTip: '引用 ÷ (纯转发 + 引用)，反映带观点的二次传播比例',
    velocity: '当前流速',
    trend: { accelerating: '加速 ↑', steady: '平稳', cooling: '回落 ↓' },
    projected: '24h 预估',
    breakout: '破圈倍数',
    breakoutProjected: (x: string) => `~${x}`,
    multiple: '相对常态',
    multipleMedian: (m: string) => `中位 ${m}`,
    viral: '传播指数',
    viralTip:
      '对齐 X 推荐三大机制的 0–100 综合分：预计 24h 浏览（热门池，45 分）+ 平滑加权互动率（排序权重，35 分）+ 破圈表现（抵消非关注 OON ×0.75 折扣，20 分）。',
    viralViews: '24h 曝光',
    viralViewsTip: '预计 24h 浏览（X 热门池门槛，满分 45 分）',
    viralEngagement: '互动权重',
    viralEngagementTip: '平滑加权互动率（X 排序权重，满分 35 分）',
    viralBreakout: '破圈系数',
    viralBreakoutTip: '破圈表现（抵消非关注 OON ×0.75 折扣，满分 20 分）',
    xScoreTitle: 'X 公开互动分（千展）',
    xScoreLabel: 'X 互动分',
    xScoreUnit: '/ 千展',
    xScoreRawTitle: 'X 公开互动分（总计）',
    xScoreRawLabel: 'X 互动分',
    xScoreTip:
      '按 X 开源 vm-ranker 权重（回复 5×、引用 5×、转发 1×、点赞 0.708×）折算每千次浏览加分。不含私信 / 复制链接分享、停留时长、举报 / 不感兴趣等前端不可见信号。',
    weightKinds: { reply: '回复', quote: '引用', retweet: '转发', like: '点赞' },
    ageExpiredShort: '超 48h',
    ageExpiredTip: '已发满 48h：已过 X For You 推荐窗口（AgeFilter）',
    coldStartShort: (views: number) => `冷启动 ${views}/200`,
    coldStartTip: (views: number, remaining: string) =>
      `冷启动试水：曝光 ${views}/200 · 剩余 ${remaining}`,
    diagStrongDiscussionShort: '讨论强',
    diagStrongDiscussionTip: '回复与引用拉分强（5× 权重），具破圈潜质',
    diagBookmarkRichShort: '高收藏',
    diagBookmarkRichTip: '收藏转化高，偏干货 / 强回访内容',
    diagLikesHeavyShort: '偏轻点赞',
    diagLikesHeavyTip: '以纯点赞为主，讨论与二次转发较少',
    diagLowEngagementShort: '互动偏低',
    diagLowEngagementTip: '浏览偏高但互动率偏低，可能偏被动曝光',
    diagCoolingShort: '增速回落',
    diagCoolingTip: '近期实测增速明显回落，热度趋缓',
    diagDebateShort: '争议较高',
    diagDebateTip: '回复多于点赞，讨论争议度较高',
    replyOppShort: (hours: string, replies: number) => `回复窗 ${hours} · ${replies}评`,
    replyOppTip: (hours: string, replies: number) =>
      `回复窗口剩余 ${hours}，当前 ${replies} 条回复，适合切入讨论`,
    repliesTitle: '评论体检',
    repliesSummary: (loaded: number, spam: number, ai: number) =>
      `已加载 ${loaded} 条 · 水军 ${spam} · AI 号 ${ai}`,
    vipLabel: '高粉',
    copyData: '复制',
    copyDataTip: '复制完整 Markdown 数据摘要',
    copied: '已复制',
    copyFailed: '失败',
    footMeasured: (min: number, delta: string) => `近 ${min}m +${delta}`,
    footMeasuredTip: (min: number, delta: string) => `近 ${min} 分钟实测新增 +${delta} 浏览`,
    footLive: '实时更新',
    footLiveTip: '随页面数据实时刷新，零额外 X 请求',
    ageJustNow: '刚刚',
    ageMins: (m: number) => `${m}m`,
    ageHours: (h: string) => `${h}h`,
    ageDays: (d: number) => `${d}d`,
    durationMin: (m: number) => `${m} 分钟`,
    durationHour: (h: number, m: number) => (m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`),
    hoursShort: (h: string) => `${h}h`,
    minsShort: (m: number) => `${m}m`,
    followersShort: (n: string) => `${n} 粉`,
  },
  en: {
    title: 'Post insights',
    selfTitle: 'My post insights',
    liveBadge: 'Live',
    close: 'Close',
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
    groupQuality: 'Engagement',
    groupReach: 'Reach & velocity',
    totalEngagement: 'Engagement',
    weightedEngagement: 'Weighted',
    weightedTip: 'X vm-ranker weights: reply 5×, quote 5×, repost 1×, like 0.708×',
    bookmarkToLike: 'Save / Like',
    bookmarkToLikeTip: 'Bookmarks ÷ Likes; ≥30% usually signals high reference value',
    repostToLike: 'Share / Like',
    replyToLike: 'Reply / Like',
    replyToLikeTip: 'Replies ÷ Likes; ≥100% often signals heavy debate or ratio',
    quoteShare: 'Quote share',
    quoteShareTip: 'Quotes ÷ (Reposts + Quotes); share of reshares adding commentary',
    velocity: 'Velocity',
    trend: { accelerating: 'Rising ↑', steady: 'Steady', cooling: 'Cooling ↓' },
    projected: 'Est. 24h',
    breakout: 'Reach',
    breakoutProjected: (x: string) => `~${x}`,
    multiple: 'vs. typical',
    multipleMedian: (m: string) => `med ${m}`,
    viral: 'Viral score',
    viralTip:
      '0–100 composite aligned with X ranking: projected 24h views (popular pool, 45) + smoothed weighted engagement (35) + breakout vs OON ×0.75 discount (20).',
    viralViews: '24h reach',
    viralViewsTip: 'Projected 24h views (popular pool threshold, max 45)',
    viralEngagement: 'Engagement',
    viralEngagementTip: 'Smoothed weighted engagement (ranking weight, max 35)',
    viralBreakout: 'Breakout',
    viralBreakoutTip: 'Breakout vs out-of-network OON ×0.75 discount (max 20)',
    xScoreTitle: 'X public score (per 1K views)',
    xScoreLabel: 'X score',
    xScoreUnit: '/ 1K',
    xScoreRawTitle: 'X public score (raw)',
    xScoreRawLabel: 'X score',
    xScoreTip:
      'Estimated from open-source X vm-ranker weights (reply 5×, quote 5×, repost 1×, like 0.708×) per 1,000 views. Excludes hidden signals (DM/link shares, dwell time, reports, not-interested).',
    weightKinds: { reply: 'Replies', quote: 'Quotes', retweet: 'Reposts', like: 'Likes' },
    ageExpiredShort: 'Over 48h',
    ageExpiredTip: 'Over 48h old: outside X For You window (AgeFilter)',
    coldStartShort: (views: number) => `Cold start ${views}/200`,
    coldStartTip: (views: number, remaining: string) =>
      `Cold-start test: ${views}/200 views · ${remaining} left`,
    diagStrongDiscussionShort: 'High discussion',
    diagStrongDiscussionTip: 'Strong replies & quotes (5× weight) — breakout potential',
    diagBookmarkRichShort: 'High saves',
    diagBookmarkRichTip: 'High bookmark conversion — strong reference value',
    diagLikesHeavyShort: 'Likes-heavy',
    diagLikesHeavyTip: 'Mostly likes — low discussion and reshare depth',
    diagLowEngagementShort: 'Low engagement',
    diagLowEngagementTip: 'High views with low engagement — mostly passive reach',
    diagCoolingShort: 'Cooling',
    diagCoolingTip: 'Measured growth has slowed recently',
    diagDebateShort: 'High debate',
    diagDebateTip: 'More replies than likes — elevated debate / ratio',
    replyOppShort: (hours: string, replies: number) => `Window ${hours} · ${replies}`,
    replyOppTip: (hours: string, replies: number) =>
      `${hours} left in reply window · ${replies} replies so far`,
    repliesTitle: 'Loaded replies',
    repliesSummary: (loaded: number, spam: number, ai: number) =>
      `${loaded} loaded · ${spam} spam · ${ai} AI`,
    vipLabel: 'VIP',
    copyData: 'Copy',
    copyDataTip: 'Copy Markdown summary',
    copied: 'Copied',
    copyFailed: 'Failed',
    footMeasured: (min: number, delta: string) => `${min}m +${delta}`,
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
    ...(insight.followers !== undefined ? { followers: insight.followers } : {}),
  });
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
 * 详情页被动评论体检：只读当前 DOM 已加载的回复与本机缓存，零额外请求。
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
  const width = Math.min(560, window.innerWidth - 16);
  el.style.width = `${width}px`;
  const rect = anchor?.isConnected ? anchor.getBoundingClientRect() : null;
  const estHeight = Math.min(el.offsetHeight || 420, window.innerHeight - 16);
  let top: number;
  let left: number;
  if (rect && (rect.width > 0 || rect.height > 0)) {
    top = rect.bottom + 8;
    if (top + estHeight > window.innerHeight - 8) {
      top = Math.max(8, rect.top - estHeight - 8);
    }
    // 触发按钮通常在推文右上角：优先右对齐锚点，避免把弹窗顶出右边缘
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
}): HTMLElement {
  const tag = options.href ? 'a' : 'div';
  const cell = document.createElement(tag);
  cell.className = options.href ? 'fs-pi-cell fs-pi-cell-link' : 'fs-pi-cell';
  cell.setAttribute('data-fs-metric', options.metricKey);
  if (options.href && cell instanceof HTMLAnchorElement) {
    cell.href = options.href;
    cell.target = '_blank';
    cell.rel = 'noopener noreferrer';
    if (options.linkHint) {
      cell.setAttribute('data-fs-tip', options.linkHint);
      cell.setAttribute('aria-label', options.linkHint);
    }
  }

  const labelRow = document.createElement('span');
  labelRow.className = 'fs-pi-cell-label';
  const labelMain = document.createElement('span');
  labelMain.className = 'fs-pi-cell-label-main';
  labelMain.append(makeIcon(options.icon, 12), document.createTextNode(options.label));
  labelRow.appendChild(labelMain);
  if (options.href) {
    const arrow = document.createElement('span');
    arrow.className = 'fs-pi-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.appendChild(makeIcon('arrowUpRight', 12));
    labelRow.appendChild(arrow);
  }

  const val = document.createElement('span');
  val.className = 'fs-pi-cell-val';
  val.textContent = options.value;

  cell.append(labelRow, val);
  return cell;
}

interface MetricRowItem {
  label: string;
  value: string;
  tip?: string;
  tone?: 'good' | 'warn';
}

function buildGroupCard(icon: PiIconName, groupTitle: string, items: MetricRowItem[]): HTMLElement {
  const card = document.createElement('div');
  card.className = 'fs-pi-section';
  const headRow = document.createElement('div');
  headRow.className = 'fs-pi-section-head';
  const tSpan = document.createElement('span');
  tSpan.className = 'fs-pi-section-title';
  tSpan.append(makeIcon(icon, 13), document.createTextNode(groupTitle));
  headRow.appendChild(tSpan);

  const table = document.createElement('div');
  table.className = 'fs-pi-rows';
  for (const row of items) {
    const line = document.createElement('div');
    line.className = 'fs-pi-row';
    const left = document.createElement('span');
    left.className = 'fs-pi-row-label';
    left.textContent = row.label;
    if (row.tip) {
      left.setAttribute('data-fs-tip', row.tip);
      left.appendChild(makeHelpMark(row.tip));
    }
    const right = document.createElement('span');
    right.className = row.tone ? `fs-pi-row-val is-${row.tone}` : 'fs-pi-row-val';
    right.textContent = row.value;
    line.append(left, right);
    table.appendChild(line);
  }

  card.append(headRow, table);
  return card;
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

  if (ratios.replyToLike !== null && ratios.replyToLike >= 1 && (insight.replies ?? 0) >= 20) {
    chips.push({
      icon: 'zap',
      label: c.diagDebateShort,
      tip: c.diagDebateTip,
      tone: 'warn',
    });
  }

  if (insight.ageHours !== undefined && insight.ageHours > resolveConfig().velocityMaxAgeHours) {
    chips.push({
      icon: 'clock',
      label: c.ageExpiredShort,
      tip: c.ageExpiredTip,
      tone: 'accent',
    });
  }

  return chips.slice(0, 3);
}

async function defaultCopyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

export function createPostInsightPopover(deps: PostInsightDeps): PostInsightController {
  const copyText = deps.copyText ?? defaultCopyText;
  const locatePost = deps.locatePost ?? scrollToPost;

  let root: HTMLElement | null = null;
  let tipEl: HTMLElement | null = null;
  let tipTarget: HTMLElement | null = null;
  let activePostId: string | null = null;
  let activeAnchor: Element | null = null;
  let onOutsideDown: ((event: MouseEvent) => void) | null = null;
  let onKeyDown: ((event: KeyboardEvent) => void) | null = null;
  let copyTimer: number | undefined;
  let copyFeedback: 'idle' | 'copied' | 'failed' = 'idle';

  function hideTip(): void {
    tipTarget = null;
    tipEl?.remove();
    tipEl = null;
  }

  function showTip(anchor: HTMLElement, text: string): void {
    if (!text) return;
    tipTarget = anchor;
    if (!tipEl || !tipEl.isConnected) {
      tipEl = document.createElement('div');
      tipEl.className = 'fs-pi-tip';
      tipEl.setAttribute('role', 'tooltip');
      document.body.appendChild(tipEl);
    }
    tipEl.textContent = text;
    tipEl.style.visibility = 'hidden';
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
    tipEl.style.visibility = '';
  }

  function clearCopyTimer(): void {
    if (copyTimer !== undefined) {
      window.clearTimeout(copyTimer);
      copyTimer = undefined;
    }
  }

  function close(): void {
    clearCopyTimer();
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
    root?.remove();
    root = null;
    activePostId = null;
    activeAnchor = null;
  }

  function renderInto(panel: HTMLElement, snapshot: PostInsightSnapshot): void {
    const language = deps.getLanguage();
    const c = COPY[language];
    const { insight, author, multiple, isSelf } = snapshot;
    const ratios = postRatios(insight);
    const breakdown = engagementWeightBreakdown(insight);
    const viralDetail = computeViralBreakdown(snapshot);
    const audit = collectDetailReplyAudit(insight.postId, deps.getAuthor);
    const onDetail = isOnPostDetailPage(insight.postId);

    const prevBodyScroll = panel.querySelector<HTMLElement>('.fs-pi-body')?.scrollTop ?? 0;
    panel.replaceChildren();

    const diagnostics = buildDiagnostics(snapshot, ratios, language);

    // 顶栏：单行紧凑结构（左：标题 + 实时点 + 身份信息；右：诊断状态徽标 + 关闭）
    const head = document.createElement('div');
    head.className = 'fs-pi-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'fs-pi-title-wrap';

    const titleRow = document.createElement('div');
    titleRow.className = 'fs-pi-title-row';
    const title = document.createElement('span');
    title.className = 'fs-pi-title';
    title.textContent = isSelf ? c.selfTitle : c.title;
    const live = document.createElement('span');
    live.className = 'fs-pi-live';
    live.textContent = c.liveBadge;
    titleRow.append(title, live);

    const metaParts: string[] = [`@${insight.handle}`];
    if (author?.followers !== undefined) {
      metaParts.push(c.followersShort(formatCount(author.followers, language)));
    }
    const ageText = formatAge(insight.ageHours, language);
    if (ageText) metaParts.push(ageText);
    const meta = document.createElement('div');
    meta.className = 'fs-pi-meta';
    meta.textContent = metaParts.join(' · ');

    titleWrap.append(titleRow, meta);

    const headRight = document.createElement('div');
    headRight.className = 'fs-pi-head-right';

    if (diagnostics.length > 0) {
      const notesWrap = document.createElement('div');
      notesWrap.className = 'fs-pi-notes';
      for (const chip of diagnostics) {
        const item = document.createElement('span');
        item.className = chip.tone ? `fs-pi-note is-${chip.tone}` : 'fs-pi-note';
        item.setAttribute('data-fs-tip', chip.tip);
        item.setAttribute('aria-label', chip.tip);
        item.append(makeIcon(chip.icon, 12), document.createTextNode(chip.label));
        notesWrap.appendChild(item);
      }
      headRight.appendChild(notesWrap);
    }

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
    headRight.appendChild(closeBtn);

    head.append(titleWrap, headRight);
    panel.appendChild(head);

    // 主体
    const body = document.createElement('div');
    body.className = 'fs-pi-body';

    // 1. 核心 6 项精确计数（3×2）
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
      }),
      makeMetricCell({
        icon: 'heart',
        label: c.likes,
        value: formatExact(insight.likes),
        href: likesPath,
        linkHint: likesPath ? c.openLikes : undefined,
        metricKey: 'likes',
      }),
      makeMetricCell({
        icon: 'repeat',
        label: c.retweets,
        value: formatExact(insight.retweets),
        href: retweetsPath,
        linkHint: retweetsPath ? c.openRetweetsTip : undefined,
        metricKey: 'retweets',
      }),
      makeMetricCell({
        icon: 'quote',
        label: c.quotes,
        value: formatExact(insight.quotes),
        href: quotesPath,
        linkHint: quotesPath ? c.openQuotesTip : undefined,
        metricKey: 'quotes',
      }),
      makeMetricCell({
        icon: 'message',
        label: c.replies,
        value: formatExact(insight.replies),
        href: postPath,
        linkHint: postPath ? c.openPost : undefined,
        metricKey: 'replies',
      }),
      makeMetricCell({
        icon: 'bookmark',
        label: c.bookmarks,
        value: formatExact(insight.bookmarks),
        metricKey: 'bookmarks',
      }),
    );
    body.appendChild(grid);

    // 2. 双列算法分 Bento（左：X 互动分；右：传播指数）
    const scoreCards: HTMLElement[] = [];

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
        makeIcon('barChart', 13),
        document.createTextNode(usePer1k ? c.xScoreLabel : c.xScoreRawLabel),
        makeHelpMark(c.xScoreTip),
      );
      const sTotal = document.createElement('span');
      sTotal.className = 'fs-pi-score-total';
      sTotal.append(
        document.createTextNode(
          `+${formatScorePts(usePer1k ? breakdown.totalPer1kViews! : breakdown.totalWeighted)}`,
        ),
      );
      if (usePer1k) {
        const unit = document.createElement('small');
        unit.textContent = c.xScoreUnit;
        sTotal.appendChild(unit);
      }
      sHead.append(sLeft, sTotal);

      const bar = document.createElement('div');
      bar.className = 'fs-pi-bar';
      const orderedKinds: WeightBreakdownKind[] = ['reply', 'quote', 'retweet', 'like'];
      for (const kind of orderedKinds) {
        const part = breakdown.parts.find((p) => p.kind === kind);
        if (!part || part.weighted <= 0) continue;
        const seg = document.createElement('span');
        seg.className = `fs-pi-seg fs-pi-seg-${kind}`;
        seg.style.width = `${Math.max(2, part.share * 100).toFixed(1)}%`;
        bar.appendChild(seg);
      }

      const list = document.createElement('div');
      list.className = 'fs-pi-score-list';
      const sortedParts = breakdown.parts
        .filter((p) => p.weighted > 0)
        .toSorted((a, b) => b.weighted - a.weighted);
      for (const part of sortedParts) {
        const item = document.createElement('div');
        item.className = 'fs-pi-score-item';
        item.setAttribute('data-fs-score-kind', part.kind);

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

      section.append(sHead, bar, list);
      scoreCards.push(section);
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
      sLeft.append(
        makeIcon('gauge', 13),
        document.createTextNode(c.viral),
        makeHelpMark(c.viralTip),
      );
      const sTotal = document.createElement('span');
      sTotal.className = 'fs-pi-score-total is-neutral';
      const sNum = document.createTextNode(String(viralDetail.total));
      const sDenom = document.createElement('small');
      sDenom.textContent = '/ 100';
      sTotal.append(sNum, sDenom);
      sHead.append(sLeft, sTotal);

      const list = document.createElement('div');
      list.className = 'fs-pi-score-list';
      const subItems: Array<{
        key: string;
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
      for (const sub of subItems) {
        const entry = document.createElement('div');
        entry.className = 'fs-pi-score-entry';
        entry.setAttribute('data-fs-viral-part', sub.key);

        const item = document.createElement('div');
        item.className = 'fs-pi-score-item';

        const left = document.createElement('span');
        left.className = 'fs-pi-score-left';
        const name = document.createElement('span');
        name.className = 'fs-pi-score-name';
        name.setAttribute('data-fs-tip', sub.tip);
        name.textContent = sub.label;
        left.appendChild(name);

        const right = document.createElement('span');
        right.className = 'fs-pi-score-right';
        const pts = document.createElement('span');
        pts.className = sub.score > 0 ? 'fs-pi-score-pts' : 'fs-pi-score-pts is-zero';
        pts.textContent = `+${formatScorePts(sub.score)}`;
        const max = document.createElement('span');
        max.className = 'fs-pi-score-max';
        max.textContent = `/ ${sub.max}`;
        right.append(pts, max);

        item.append(left, right);

        const track = document.createElement('div');
        track.className = 'fs-pi-mini-track';
        const fill = document.createElement('span');
        fill.className = 'fs-pi-mini-fill';
        const ratio = sub.max > 0 ? Math.min(100, Math.max(0, (sub.score / sub.max) * 100)) : 0;
        fill.style.width = `${ratio.toFixed(1)}%`;
        track.appendChild(fill);

        entry.append(item, track);
        list.appendChild(entry);
      }

      section.append(sHead, list);
      scoreCards.push(section);
    }

    if (scoreCards.length > 0) {
      const scoreBento = document.createElement('div');
      scoreBento.className = 'fs-pi-bento';
      scoreBento.append(...scoreCards);
      body.appendChild(scoreBento);
    }

    // 3. 双列指标分组 Bento（左：互动质量；右：传播表现，语义分明无混排）
    const qualityRows: MetricRowItem[] = [];
    if (ratios.totalEngagementRate !== null) {
      qualityRows.push({
        label: c.totalEngagement,
        value: `${formatPercent(ratios.totalEngagementRate)} (${formatCount(ratios.totalEngagement, language)})`,
      });
    }
    if (insight.engagementRate !== null) {
      qualityRows.push({
        label: c.weightedEngagement,
        value: formatPercent(insight.engagementRate),
        tip: c.weightedTip,
      });
    }
    if (ratios.bookmarkToLike !== null) {
      qualityRows.push({
        label: c.bookmarkToLike,
        value: formatPercent(ratios.bookmarkToLike),
        tip: c.bookmarkToLikeTip,
        ...(ratios.bookmarkToLike >= 0.3 ? { tone: 'good' as const } : {}),
      });
    }
    if (ratios.repostToLike !== null) {
      qualityRows.push({
        label: c.repostToLike,
        value: formatPercent(ratios.repostToLike),
      });
    }
    if (ratios.replyToLike !== null) {
      qualityRows.push({
        label: c.replyToLike,
        value: formatPercent(ratios.replyToLike),
        tip: c.replyToLikeTip,
        ...(ratios.replyToLike >= 1 && (insight.replies ?? 0) >= 20
          ? { tone: 'warn' as const }
          : {}),
      });
    }
    if (ratios.quoteShare !== null) {
      qualityRows.push({
        label: c.quoteShare,
        value: formatPercent(ratios.quoteShare),
        tip: c.quoteShareTip,
      });
    }

    const reachRows: MetricRowItem[] = [];
    if (insight.velocity !== null) {
      const trend = insight.velocityDetail?.trend;
      const suffix = trend === 'accelerating' || trend === 'cooling' ? ` · ${c.trend[trend]}` : '';
      reachRows.push({
        label: c.velocity,
        value: `${formatVelocity(insight.velocity)}${suffix}`,
      });
    }
    if (insight.projected !== null && insight.ageHours !== undefined && insight.ageHours < 24) {
      reachRows.push({
        label: c.projected,
        value: formatCount(insight.projected, language),
      });
    }
    if (insight.breakoutDetail) {
      const reach = formatReach(insight.breakoutDetail.value);
      reachRows.push({
        label: c.breakout,
        value: insight.breakoutDetail.estimated ? c.breakoutProjected(reach) : reach,
        ...(insight.breakoutDetail.value >= 3 ? { tone: 'good' as const } : {}),
      });
    }
    if (multiple) {
      const multStr = `${multiple.estimated ? '~' : ''}${formatMultipleText(multiple.value)}`;
      const medPart =
        multiple.medianViews !== undefined
          ? ` (${c.multipleMedian(formatCount(Math.round(multiple.medianViews), language))})`
          : '';
      reachRows.push({
        label: c.multiple,
        value: `${multStr}${medPart}`,
        ...(multiple.value >= 3 ? { tone: 'good' as const } : {}),
      });
    }

    const metricCards: HTMLElement[] = [];
    if (qualityRows.length > 0) {
      metricCards.push(buildGroupCard('activity', c.groupQuality, qualityRows));
    }
    if (reachRows.length > 0) {
      metricCards.push(buildGroupCard('trendingUp', c.groupReach, reachRows));
    }
    if (metricCards.length > 0) {
      const metricsBento = document.createElement('div');
      metricsBento.className = 'fs-pi-bento';
      metricsBento.append(...metricCards);
      body.appendChild(metricsBento);
    }

    // 4. 详情页已加载评论体检（单行横向条）
    if (audit) {
      const section = document.createElement('div');
      section.className = 'fs-pi-section is-inline';

      const sHead = document.createElement('div');
      sHead.className = 'fs-pi-section-head';
      const sTitle = document.createElement('span');
      sTitle.className = 'fs-pi-section-title';
      sTitle.append(makeIcon('shield', 13), document.createTextNode(c.repliesTitle));
      const summary = document.createElement('span');
      summary.className = 'fs-pi-audit-summary';
      summary.textContent = c.repliesSummary(audit.loadedReplies, audit.spamCount, audit.aiCount);
      sHead.append(sTitle, summary);
      section.appendChild(sHead);

      if (audit.topRepliers.length > 0) {
        const vipRow = document.createElement('div');
        vipRow.className = 'fs-pi-vips';
        const label = document.createElement('span');
        label.className = 'fs-pi-vip-label';
        label.textContent = c.vipLabel;
        vipRow.appendChild(label);
        for (const vip of audit.topRepliers) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'fs-pi-vip-chip';
          chip.textContent = `@${vip.handle} · ${compact(vip.followers)}`;
          chip.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (vip.postId) locatePost(vip.postId);
            close();
          });
          vipRow.appendChild(chip);
        }
        section.appendChild(vipRow);
      }
      body.appendChild(section);
    }

    panel.appendChild(body);
    if (prevBodyScroll > 0) body.scrollTop = prevBodyScroll;

    // 底部：数据口径 + 快捷操作
    const foot = document.createElement('div');
    foot.className = 'fs-pi-foot';

    const footText = document.createElement('span');
    footText.className = 'fs-pi-foot-note';
    const vDetail = insight.velocityDetail;
    if (vDetail?.source === 'measured' && vDetail.gapMs !== null && vDetail.deltaViews !== null) {
      const mins = Math.max(1, Math.round(vDetail.gapMs / 60_000));
      const delta = formatCount(vDetail.deltaViews, language);
      footText.textContent = c.footMeasured(mins, delta);
      footText.setAttribute('data-fs-tip', c.footMeasuredTip(mins, delta));
    } else {
      footText.textContent = c.footLive;
      footText.setAttribute('data-fs-tip', c.footLiveTip);
    }

    const actions = document.createElement('div');
    actions.className = 'fs-pi-foot-actions';

    if (quotesPath) {
      const qLink = document.createElement('a');
      qLink.className = 'fs-pi-btn';
      qLink.href = quotesPath;
      qLink.target = '_blank';
      qLink.rel = 'noopener noreferrer';
      qLink.setAttribute('data-fs-tip', c.openQuotesTip);
      qLink.append(makeIcon('quote', 12), document.createTextNode(c.openQuotes));
      actions.appendChild(qLink);
    }
    if (retweetsPath) {
      const rLink = document.createElement('a');
      rLink.className = 'fs-pi-btn';
      rLink.href = retweetsPath;
      rLink.target = '_blank';
      rLink.rel = 'noopener noreferrer';
      rLink.setAttribute('data-fs-tip', c.openRetweetsTip);
      rLink.append(makeIcon('repeat', 12), document.createTextNode(c.openRetweets));
      actions.appendChild(rLink);
    }

    const renderCopyLabel = (btn: HTMLButtonElement, state: 'idle' | 'copied' | 'failed'): void => {
      const copyCopy = COPY[deps.getLanguage()];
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
    };

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'fs-pi-btn fs-pi-btn-primary';
    copyBtn.setAttribute('data-fs-tip', c.copyDataTip);
    renderCopyLabel(copyBtn, copyFeedback);
    copyBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const latest = deps.getSnapshot(insight.postId) ?? snapshot;
      const latestAudit = collectDetailReplyAudit(latest.insight.postId, deps.getAuthor);
      const md = formatPostInsightMarkdown(latest, deps.getLanguage(), latestAudit);
      void copyText(md)
        .then(() => {
          copyFeedback = 'copied';
          renderCopyLabel(copyBtn, 'copied');
          clearCopyTimer();
          copyTimer = window.setTimeout(() => {
            copyFeedback = 'idle';
            if (copyBtn.isConnected) renderCopyLabel(copyBtn, 'idle');
          }, COPY_RESET_MS);
        })
        .catch(() => {
          copyFeedback = 'failed';
          renderCopyLabel(copyBtn, 'failed');
          clearCopyTimer();
          copyTimer = window.setTimeout(() => {
            copyFeedback = 'idle';
            if (copyBtn.isConnected) renderCopyLabel(copyBtn, 'idle');
          }, COPY_RESET_MS);
        });
    });
    actions.appendChild(copyBtn);

    foot.append(footText, actions);
    panel.appendChild(foot);
  }

  function open(request: PostInsightOpenRequest): void {
    const snapshot = deps.getSnapshot(request.postId);
    if (!snapshot) {
      close();
      return;
    }
    close();
    ensurePostInsightStyles();
    activePostId = request.postId;
    activeAnchor = request.anchor ?? null;

    const panel = document.createElement('div');
    panel.className = POST_INSIGHT_POPOVER_CLASS;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', COPY[deps.getLanguage()].title);
    panel.addEventListener('click', (event) => {
      event.stopPropagation();
    });
    const onTipOver = (event: Event): void => {
      const target =
        event.target instanceof Element ? event.target.closest<HTMLElement>('[data-fs-tip]') : null;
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
          ? event.relatedTarget.closest<HTMLElement>('[data-fs-tip]')
          : null;
      if (!next || next !== tipTarget) hideTip();
    };
    panel.addEventListener('mouseover', onTipOver);
    panel.addEventListener('focusin', onTipOver);
    panel.addEventListener('mouseout', onTipOut);
    panel.addEventListener('focusout', hideTip);
    panel.addEventListener('mouseleave', hideTip);
    renderInto(panel, snapshot);
    document.body.appendChild(panel);
    positionPopover(panel, activeAnchor);
    root = panel;

    onOutsideDown = (event: MouseEvent): void => {
      const target = event.target instanceof Node ? event.target : null;
      if (!target || !root) return;
      if (root.contains(target)) return;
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
    if (!root || !activePostId) return;
    const snapshot = deps.getSnapshot(activePostId);
    if (!snapshot) return;
    renderInto(root, snapshot);
  }

  return {
    open,
    refresh,
    close,
    isOpen: () => Boolean(root?.isConnected),
    openPostId: () => (root?.isConnected ? activePostId : null),
    dispose: close,
  };
}
