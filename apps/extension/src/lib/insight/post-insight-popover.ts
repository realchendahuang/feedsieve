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
    --fs-pi-bg: rgba(253, 253, 252, 0.9);
    --fs-pi-surface: #ffffff;
    --fs-pi-subtle: #f9f9f8;
    --fs-pi-recessed: #f3f3f2;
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
      inset 0 1px 0 0 rgba(255, 255, 255, 0.84),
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
    max-height: min(86vh, 660px);
    overflow: hidden;
    border: 0;
    border-radius: 18px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-bg);
    backdrop-filter: blur(22px) saturate(165%);
    -webkit-backdrop-filter: blur(22px) saturate(165%);
    color: var(--fs-pi-ink);
    box-shadow: var(--fs-pi-shadow-shell);
    color-scheme: light;
    font: 13px/1.45 var(--fs-pi-sans);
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
    --fs-pi-bg: rgba(24, 24, 23, 0.92);
    --fs-pi-surface: #222220;
    --fs-pi-subtle: #161615;
    --fs-pi-recessed: rgba(240, 240, 236, 0.045);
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

  .fs-pi-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    padding: 14px 16px 12px;
    border-bottom: 1px solid var(--fs-pi-border-subtle);
  }
  .fs-pi-title-wrap { min-width: 0; flex: 1 1 auto; }
  .fs-pi-title-row { display: flex; align-items: center; gap: 8px; }
  .fs-pi-title {
    font-size: 15px;
    font-weight: 600;
    letter-spacing: -0.015em;
    color: var(--fs-pi-ink);
  }
  .fs-pi-live {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--fs-pi-success-ink);
    font-size: 12px;
    font-weight: 500;
    line-height: 1;
  }
  .fs-pi-live::before {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
  }
  .fs-pi-meta {
    margin-top: 3px;
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
    transition: background-color 140ms var(--fs-pi-ease), color 140ms var(--fs-pi-ease);
  }
  .fs-pi-close:hover { background: var(--fs-pi-hover); color: var(--fs-pi-ink); }
  .fs-pi-close:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }

  .fs-pi-body {
    overflow-y: auto;
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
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

  /* 6 项核心计数：统一收进一块暖灰内凹托盘，取消 6 个硬框嵌套 */
  .fs-pi-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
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
    padding: 8px 10px;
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
  .fs-pi-cell-link:hover .fs-pi-arrow {
    color: var(--fs-pi-accent-ink);
    transform: translate(1px, -1px);
  }
  .fs-pi-cell-link:focus-visible { outline: none; box-shadow: var(--fs-pi-focus); }
  .fs-pi-cell-label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
    font-weight: 500;
    line-height: 1.25;
  }
  .fs-pi-arrow {
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
    line-height: 1;
    transition: color 140ms var(--fs-pi-ease), transform 140ms var(--fs-pi-ease);
  }
  .fs-pi-cell-val {
    font-size: 18px;
    font-weight: 600;
    line-height: 1.2;
    letter-spacing: -0.025em;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* 衍生比率与表现指标：紧凑双列排布，消灭长墙滚动 */
  .fs-pi-rows {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px 18px;
    padding: 0 4px;
  }
  .fs-pi-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
    font-size: 12px;
    line-height: 1.45;
  }
  .fs-pi-row.is-wide {
    grid-column: 1 / -1;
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
    border: 1px solid var(--fs-pi-border-strong);
    border-radius: 50%;
    color: var(--fs-pi-ink-muted);
    font-size: 12px;
    font-weight: 600;
    line-height: 1;
    cursor: help;
    user-select: none;
  }

  /* 算法得分与传播指数卡片：无硬边框暖灰内凹托盘 */
  .fs-pi-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 11px 12px;
    border-radius: 13px;
    corner-shape: superellipse(1.75);
    background: var(--fs-pi-recessed);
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
  }
  .fs-pi-score-total {
    color: var(--fs-pi-accent-ink);
    font-size: 16px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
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
    gap: 10px;
    font-size: 12px;
    line-height: 1.35;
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
    gap: 6px;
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
    min-width: 34px;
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

  .fs-pi-notes {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 0 2px;
  }
  .fs-pi-note {
    font-size: 12px;
    line-height: 1.45;
    color: var(--fs-pi-ink-secondary);
  }
  .fs-pi-audit-summary {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--fs-pi-ink);
  }
  .fs-pi-vips {
    display: flex;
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
    padding: 10px 14px;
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

function makeCloseIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p1 = document.createElementNS(SVG_NS, 'path');
  p1.setAttribute('d', 'M4 4l8 8');
  const p2 = document.createElementNS(SVG_NS, 'path');
  p2.setAttribute('d', 'M12 4l-8 8');
  svg.append(p1, p2);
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
    retweets: '纯转发',
    quotes: '引用',
    replies: '回复',
    bookmarks: '收藏',
    openQuotes: '看引用',
    openRetweets: '看转发',
    openLikes: '点赞名单',
    openPost: '详情',
    totalEngagement: '总互动率',
    weightedEngagement: '加权互动率',
    weightedTip: '按 X vm-ranker 权重计算：回复 5×、引用 5×、纯转发 1×、点赞 0.708×',
    bookmarkToLike: '藏赞比',
    bookmarkToLikeTip: '收藏 ÷ 点赞，高于 30% 通常代表高干货/工具类内容',
    repostToLike: '转赞比',
    replyToLike: '评赞比',
    replyToLikeTip: '回复 ÷ 点赞，高于 100% 通常意味着强讨论或争议',
    quoteShare: '引用占比',
    quoteShareTip: '引用 ÷ (纯转发 + 引用)，反映带观点的二次传播比例',
    velocity: '当前流速',
    trend: { accelerating: '加速 ↑', steady: '平稳', cooling: '回落 ↓' },
    projected: '预计 24h 浏览',
    breakout: '破圈倍数',
    breakoutProjected: (x: string) => `预计 ~${x}`,
    multiple: '相对常态',
    multipleMedian: (m: string) => `中位 ${m}`,
    viral: '传播指数',
    viralTip:
      '对齐 X 推荐三大机制的 0–100 综合分：预计 24h 浏览（热门池，45 分）+ 平滑加权互动率（排序权重，35 分）+ 破圈表现（抵消非关注 OON ×0.75 折扣，20 分）。',
    viralViews: '预计 24h 浏览（热门池）',
    viralEngagement: '加权互动率（排序权重）',
    viralBreakout: '破圈表现（OON 折扣）',
    xScoreTitle: 'X 公开互动分（千展）',
    xScoreRawTitle: 'X 公开互动分（总计）',
    xScoreTip:
      '按 X 开源 vm-ranker 权重（回复 5×、引用 5×、转发 1×、点赞 0.708×）折算每千次浏览加分。不含私信/复制链接分享、停留时长、举报/不感兴趣等前端不可见信号。',
    weightKinds: { reply: '回复', quote: '引用', retweet: '转发', like: '点赞' },
    ageExpired: '⏱ 已发满 48h：已过 X For You 推荐窗口（AgeFilter）',
    coldStart: (views: number, remaining: string) =>
      `🌱 冷启动试水：曝光 ${views}/200 · 剩余 ${remaining}`,
    diagStrongDiscussion: '🎯 回复与引用拉分强（5× 权重），具破圈潜质',
    diagBookmarkRich: '🔖 收藏转化高，偏干货/强回访内容',
    diagLikesHeavy: '💡 以纯点赞为主，讨论与二次转发较少',
    diagLowEngagement: '⚠️ 浏览偏高但互动率偏低，可能偏被动曝光',
    diagCooling: '📉 近期实测增速明显回落，热度趋缓',
    diagDebate: '⚡ 回复多于点赞，讨论争议度较高',
    replyOpp: (hours: string, replies: number) => `💬 回复窗口剩 ${hours} · 当前 ${replies} 条回复`,
    repliesTitle: '已加载评论体检',
    repliesSummary: (loaded: number, spam: number, ai: number) =>
      `已加载 ${loaded} 条 · 水军 ${spam} · AI 号 ${ai}`,
    vipLabel: '高粉回复',
    copyData: '复制数据',
    copied: '已复制 ✓',
    copyFailed: '复制失败',
    footMeasured: (min: number, delta: string) => `近 ${min} 分钟实测 +${delta} 浏览`,
    footLive: '随页面实时更新 · 零额外请求',
    ageJustNow: '刚刚',
    ageMins: (m: number) => `${m} 分钟前`,
    ageHours: (h: string) => `${h} 小时前`,
    ageDays: (d: number) => `${d} 天前`,
    durationMin: (m: number) => `${m} 分钟`,
    durationHour: (h: number, m: number) => (m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`),
    hoursShort: (h: string) => `${h} 小时`,
    minsShort: (m: number) => `${m} 分钟`,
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
    quotes: 'Quotes',
    replies: 'Replies',
    bookmarks: 'Bookmarks',
    openQuotes: 'Quotes',
    openRetweets: 'Reposts',
    openLikes: 'Liked by',
    openPost: 'Post',
    totalEngagement: 'Engagement rate',
    weightedEngagement: 'Weighted rate',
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
    projected: 'Projected 24h',
    breakout: 'Reach vs followers',
    breakoutProjected: (x: string) => `Est. ~${x}`,
    multiple: 'vs. typical',
    multipleMedian: (m: string) => `median ${m}`,
    viral: 'Viral score',
    viralTip:
      '0–100 composite aligned with X ranking: projected 24h views (popular pool, 45) + smoothed weighted engagement (35) + breakout vs OON ×0.75 discount (20).',
    viralViews: 'Projected 24h views (pool)',
    viralEngagement: 'Weighted engagement',
    viralBreakout: 'Breakout (vs OON discount)',
    xScoreTitle: 'X public score (per 1K views)',
    xScoreRawTitle: 'X public score (raw)',
    xScoreTip:
      'Estimated from open-source X vm-ranker weights (reply 5×, quote 5×, repost 1×, like 0.708×) per 1,000 views. Excludes hidden signals (DM/link shares, dwell time, reports, not-interested).',
    weightKinds: { reply: 'Replies', quote: 'Quotes', retweet: 'Reposts', like: 'Likes' },
    ageExpired: '⏱ Over 48h old: outside X For You window (AgeFilter)',
    coldStart: (views: number, remaining: string) =>
      `🌱 Cold-start test: ${views}/200 views · ${remaining} left`,
    diagStrongDiscussion: '🎯 Strong replies & quotes (5× weight) — breakout potential',
    diagBookmarkRich: '🔖 High bookmark conversion — strong reference value',
    diagLikesHeavy: '💡 Mostly likes — low discussion and reshare depth',
    diagLowEngagement: '⚠️ High views with low engagement — mostly passive reach',
    diagCooling: '📉 Measured growth has slowed recently',
    diagDebate: '⚡ More replies than likes — elevated debate / ratio',
    replyOpp: (hours: string, replies: number) =>
      `💬 ${hours} left in window · ${replies} replies so far`,
    repliesTitle: 'Loaded replies check',
    repliesSummary: (loaded: number, spam: number, ai: number) =>
      `${loaded} loaded · ${spam} spam · ${ai} AI`,
    vipLabel: 'Notable replies',
    copyData: 'Copy data',
    copied: 'Copied ✓',
    copyFailed: 'Copy failed',
    footMeasured: (min: number, delta: string) => `Measured +${delta} views over ${min}m`,
    footLive: 'Updates live from loaded page data',
    ageJustNow: 'just now',
    ageMins: (m: number) => `${m}m ago`,
    ageHours: (h: string) => `${h}h ago`,
    ageDays: (d: number) => `${d}d ago`,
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
    `- ${c.views}: ${formatExact(insight.views)} | ${c.likes}: ${formatExact(insight.likes)} | ${c.retweets}: ${formatExact(insight.retweets)} | ${c.quotes}: ${formatExact(insight.quotes)} | ${c.replies}: ${formatExact(insight.replies)} | ${c.bookmarks}: ${formatExact(insight.bookmarks)}`,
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
  const width = Math.min(404, window.innerWidth - 16);
  el.style.width = `${width}px`;
  const rect = anchor?.isConnected ? anchor.getBoundingClientRect() : null;
  const estHeight = Math.min(el.offsetHeight || 460, window.innerHeight - 16);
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
  mark.textContent = '!';
  mark.title = tip;
  mark.setAttribute('aria-label', tip);
  return mark;
}

function makeMetricCell(options: {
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
    if (options.linkHint) cell.title = options.linkHint;
  }

  const labelRow = document.createElement('span');
  labelRow.className = 'fs-pi-cell-label';
  labelRow.textContent = options.label;
  if (options.href) {
    const arrow = document.createElement('span');
    arrow.className = 'fs-pi-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '↗';
    labelRow.appendChild(arrow);
  }

  const val = document.createElement('span');
  val.className = 'fs-pi-cell-val';
  val.textContent = options.value;

  cell.append(labelRow, val);
  return cell;
}

function buildDiagnostics(
  snapshot: PostInsightSnapshot,
  ratios: ReturnType<typeof postRatios>,
  language: UiLanguage,
): string[] {
  const { insight, isSelf } = snapshot;
  const c = COPY[language];
  const notes: string[] = [];

  if (insight.coldStart && insight.views !== undefined && insight.coldStartRemainingMs !== null) {
    notes.push(
      c.coldStart(insight.views, formatDurationMs(insight.coldStartRemainingMs, language)),
    );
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
    if (diag === 'strong_discussion') notes.push(c.diagStrongDiscussion);
    else if (diag === 'bookmark_rich') notes.push(c.diagBookmarkRich);
    else if (diag === 'likes_heavy') notes.push(c.diagLikesHeavy);
    else if (diag === 'low_engagement') notes.push(c.diagLowEngagement);
  } else {
    const opp = insight.opportunity;
    if (opp && opp.hoursLeft >= 4 && opp.remainingViews >= 3_000 && opp.score >= 80) {
      notes.push(c.replyOpp(formatHoursShort(opp.hoursLeft, language), opp.competition));
    } else if (insight.velocityDetail?.trend === 'cooling') {
      notes.push(c.diagCooling);
    } else if (diag === 'low_engagement') {
      notes.push(c.diagLowEngagement);
    }
  }

  if (ratios.replyToLike !== null && ratios.replyToLike >= 1 && (insight.replies ?? 0) >= 20) {
    notes.push(c.diagDebate);
  }

  if (insight.ageHours !== undefined && insight.ageHours > resolveConfig().velocityMaxAgeHours) {
    notes.push(c.ageExpired);
  }

  return notes.slice(0, 2);
}

async function defaultCopyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

export function createPostInsightPopover(deps: PostInsightDeps): PostInsightController {
  const copyText = deps.copyText ?? defaultCopyText;
  const locatePost = deps.locatePost ?? scrollToPost;

  let root: HTMLElement | null = null;
  let activePostId: string | null = null;
  let activeAnchor: Element | null = null;
  let onOutsideDown: ((event: MouseEvent) => void) | null = null;
  let onKeyDown: ((event: KeyboardEvent) => void) | null = null;
  let copyTimer: number | undefined;
  let copyFeedback: 'idle' | 'copied' | 'failed' = 'idle';

  function clearCopyTimer(): void {
    if (copyTimer !== undefined) {
      window.clearTimeout(copyTimer);
      copyTimer = undefined;
    }
  }

  function close(): void {
    clearCopyTimer();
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

    // 顶栏：标题 + 实时标签 + @handle / 粉丝 / 年龄 + 关闭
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

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fs-pi-close';
    closeBtn.setAttribute('aria-label', c.close);
    closeBtn.appendChild(makeCloseIcon());
    closeBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      close();
    });

    head.append(titleWrap, closeBtn);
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
      makeMetricCell({ label: c.views, value: formatExact(insight.views), metricKey: 'views' }),
      makeMetricCell({
        label: c.likes,
        value: formatExact(insight.likes),
        href: likesPath,
        linkHint: likesPath ? c.openLikes : undefined,
        metricKey: 'likes',
      }),
      makeMetricCell({
        label: c.retweets,
        value: formatExact(insight.retweets),
        href: retweetsPath,
        linkHint: retweetsPath ? c.openRetweets : undefined,
        metricKey: 'retweets',
      }),
      makeMetricCell({
        label: c.quotes,
        value: formatExact(insight.quotes),
        href: quotesPath,
        linkHint: quotesPath ? c.openQuotes : undefined,
        metricKey: 'quotes',
      }),
      makeMetricCell({
        label: c.replies,
        value: formatExact(insight.replies),
        href: postPath,
        linkHint: postPath ? c.openPost : undefined,
        metricKey: 'replies',
      }),
      makeMetricCell({
        label: c.bookmarks,
        value: formatExact(insight.bookmarks),
        metricKey: 'bookmarks',
      }),
    );
    body.appendChild(grid);

    // 2. 衍生比率与表现坐标
    const rows: Array<{
      label: string;
      value: string;
      tip?: string;
      tone?: 'good' | 'warn';
    }> = [];

    if (ratios.totalEngagementRate !== null) {
      rows.push({
        label: c.totalEngagement,
        value: `${formatPercent(ratios.totalEngagementRate)} (${formatCount(ratios.totalEngagement, language)})`,
      });
    }
    if (insight.engagementRate !== null) {
      rows.push({
        label: c.weightedEngagement,
        value: formatPercent(insight.engagementRate),
        tip: c.weightedTip,
      });
    }
    if (ratios.bookmarkToLike !== null) {
      rows.push({
        label: c.bookmarkToLike,
        value: formatPercent(ratios.bookmarkToLike),
        tip: c.bookmarkToLikeTip,
        ...(ratios.bookmarkToLike >= 0.3 ? { tone: 'good' as const } : {}),
      });
    }
    if (ratios.repostToLike !== null) {
      rows.push({
        label: c.repostToLike,
        value: formatPercent(ratios.repostToLike),
      });
    }
    if (ratios.replyToLike !== null) {
      rows.push({
        label: c.replyToLike,
        value: formatPercent(ratios.replyToLike),
        tip: c.replyToLikeTip,
        ...(ratios.replyToLike >= 1 && (insight.replies ?? 0) >= 20
          ? { tone: 'warn' as const }
          : {}),
      });
    }
    if (ratios.quoteShare !== null) {
      rows.push({
        label: c.quoteShare,
        value: formatPercent(ratios.quoteShare),
        tip: c.quoteShareTip,
      });
    }
    if (insight.velocity !== null) {
      const trend = insight.velocityDetail?.trend;
      const suffix = trend === 'accelerating' || trend === 'cooling' ? ` · ${c.trend[trend]}` : '';
      rows.push({
        label: c.velocity,
        value: `${formatVelocity(insight.velocity)}${suffix}`,
      });
    }
    if (insight.projected !== null && insight.ageHours !== undefined && insight.ageHours < 24) {
      rows.push({
        label: c.projected,
        value: formatCount(insight.projected, language),
      });
    }
    if (insight.breakoutDetail) {
      const reach = formatReach(insight.breakoutDetail.value);
      rows.push({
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
      rows.push({
        label: c.multiple,
        value: `${multStr}${medPart}`,
        ...(multiple.value >= 3 ? { tone: 'good' as const } : {}),
      });
    }

    if (rows.length > 0) {
      const table = document.createElement('div');
      table.className = 'fs-pi-rows';
      for (const row of rows) {
        const line = document.createElement('div');
        const isWide = row.value.length > 11 || row.label.length + row.value.length > 18;
        line.className = isWide ? 'fs-pi-row is-wide' : 'fs-pi-row';
        const left = document.createElement('span');
        left.className = 'fs-pi-row-label';
        left.textContent = row.label;
        if (row.tip) left.appendChild(makeHelpMark(row.tip));
        const right = document.createElement('span');
        right.className = row.tone ? `fs-pi-row-val is-${row.tone}` : 'fs-pi-row-val';
        right.textContent = row.value;
        line.append(left, right);
        table.appendChild(line);
      }
      body.appendChild(table);
    }

    // 3. X 公开互动分（千展估算 + 4 项加分明细 + 权重构成条）
    if (breakdown) {
      const section = document.createElement('div');
      section.className = 'fs-pi-section';
      section.setAttribute('data-fs-section', 'x-score');

      const usePer1k = breakdown.totalPer1kViews !== null;
      const sHead = document.createElement('div');
      sHead.className = 'fs-pi-section-head';
      const sLeft = document.createElement('span');
      sLeft.className = 'fs-pi-section-title';
      sLeft.textContent = usePer1k ? c.xScoreTitle : c.xScoreRawTitle;
      sLeft.appendChild(makeHelpMark(c.xScoreTip));
      const sTotal = document.createElement('span');
      sTotal.className = 'fs-pi-score-total';
      sTotal.textContent = `+${formatScorePts(usePer1k ? breakdown.totalPer1kViews! : breakdown.totalWeighted)}`;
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
        share.textContent = `(${Math.round(part.share * 100)}%)`;
        right.append(pts, share);

        item.append(left, right);
        list.appendChild(item);
      }

      section.append(sHead, bar, list);
      body.appendChild(section);
    }

    // 4. 传播指数（0–100 三项加分明细）
    if (viralDetail) {
      const section = document.createElement('div');
      section.className = 'fs-pi-section';
      section.setAttribute('data-fs-section', 'viral-score');

      const sHead = document.createElement('div');
      sHead.className = 'fs-pi-section-head';
      const sLeft = document.createElement('span');
      sLeft.className = 'fs-pi-section-title';
      sLeft.textContent = c.viral;
      sLeft.appendChild(makeHelpMark(c.viralTip));
      const sTotal = document.createElement('span');
      sTotal.className = 'fs-pi-score-total is-neutral';
      const sNum = document.createTextNode(String(viralDetail.total));
      const sDenom = document.createElement('small');
      sDenom.textContent = '/ 100';
      sTotal.append(sNum, sDenom);
      sHead.append(sLeft, sTotal);

      const list = document.createElement('div');
      list.className = 'fs-pi-score-list';
      const subItems: Array<{ key: string; label: string; score: number; max: number }> = [
        {
          key: 'views',
          label: c.viralViews,
          score: viralDetail.viewsScore,
          max: viralDetail.viewsMax,
        },
        {
          key: 'engagement',
          label: c.viralEngagement,
          score: viralDetail.engagementScore,
          max: viralDetail.engagementMax,
        },
        {
          key: 'breakout',
          label: c.viralBreakout,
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
      body.appendChild(section);
    }

    // 4. 诊断标签（最多 2 条）
    const diagnostics = buildDiagnostics(snapshot, ratios, language);
    if (diagnostics.length > 0) {
      const notesWrap = document.createElement('div');
      notesWrap.className = 'fs-pi-notes';
      for (const noteText of diagnostics) {
        const item = document.createElement('div');
        item.className = 'fs-pi-note';
        item.textContent = noteText;
        notesWrap.appendChild(item);
      }
      body.appendChild(notesWrap);
    }

    // 5. 详情页已加载评论体检
    if (audit) {
      const section = document.createElement('div');
      section.className = 'fs-pi-section';

      const sHead = document.createElement('div');
      sHead.className = 'fs-pi-section-head';
      const sTitle = document.createElement('span');
      sTitle.textContent = c.repliesTitle;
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
    footText.textContent =
      vDetail?.source === 'measured' && vDetail.gapMs !== null && vDetail.deltaViews !== null
        ? c.footMeasured(
            Math.max(1, Math.round(vDetail.gapMs / 60_000)),
            formatCount(vDetail.deltaViews, language),
          )
        : c.footLive;

    const actions = document.createElement('div');
    actions.className = 'fs-pi-foot-actions';

    if (quotesPath) {
      const qLink = document.createElement('a');
      qLink.className = 'fs-pi-btn';
      qLink.href = quotesPath;
      qLink.target = '_blank';
      qLink.rel = 'noopener noreferrer';
      qLink.textContent = c.openQuotes;
      actions.appendChild(qLink);
    }
    if (retweetsPath) {
      const rLink = document.createElement('a');
      rLink.className = 'fs-pi-btn';
      rLink.href = retweetsPath;
      rLink.target = '_blank';
      rLink.rel = 'noopener noreferrer';
      rLink.textContent = c.openRetweets;
      actions.appendChild(rLink);
    }

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'fs-pi-btn fs-pi-btn-primary';
    copyBtn.textContent =
      copyFeedback === 'copied' ? c.copied : copyFeedback === 'failed' ? c.copyFailed : c.copyData;
    copyBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const latest = deps.getSnapshot(insight.postId) ?? snapshot;
      const latestAudit = collectDetailReplyAudit(latest.insight.postId, deps.getAuthor);
      const md = formatPostInsightMarkdown(latest, deps.getLanguage(), latestAudit);
      void copyText(md)
        .then(() => {
          copyFeedback = 'copied';
          copyBtn.textContent = COPY[deps.getLanguage()].copied;
          clearCopyTimer();
          copyTimer = window.setTimeout(() => {
            copyFeedback = 'idle';
            if (copyBtn.isConnected) copyBtn.textContent = COPY[deps.getLanguage()].copyData;
          }, COPY_RESET_MS);
        })
        .catch(() => {
          copyFeedback = 'failed';
          copyBtn.textContent = COPY[deps.getLanguage()].copyFailed;
          clearCopyTimer();
          copyTimer = window.setTimeout(() => {
            copyFeedback = 'idle';
            if (copyBtn.isConnected) copyBtn.textContent = COPY[deps.getLanguage()].copyData;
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
