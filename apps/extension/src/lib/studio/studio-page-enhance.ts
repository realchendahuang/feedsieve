/**
 * X 创作者工作室后台页轻原位增强（Tone UI v12，跟随 X 深浅色主题，绝不破坏 X 原生表格结构）：
 * 1. `/i/account_analytics/content`：在内容表上方插轻量诊断 & 15 项指标导出条（总涨粉、回复水分、打开漏斗榜、导出 CSV、复制 MD）
 * 2. `/i/jf/creators/original_content_rewards`：在收益主列上方插紧凑 RPM 区间校准条（M4 启用）
 * 3. `/i/account_analytics/video`：原位将 `Untitled` 还原为对应推文摘要 + 直达链接（M5 启用）
 */
import {
  calibratePersonalRpm,
  summarizeContentMetrics,
  summarizeVideoFunnel,
} from '@feedsieve/metrics';
import { CONTENT_TONE_TOKENS_CSS } from '../content/tone-tokens';
import { formatCount } from '../insight/format';
import type { UiLanguage } from '../platform/i18n';
import { downloadTextFile, studioContentToCsv, studioContentToMarkdown } from './studio-export';
import { STUDIO_DEFAULT_BUCKET, type StudioAccountData } from './studio-store';

export const STUDIO_ENHANCE_ATTR = 'data-fs-studio-enhance';
const STYLE_ID = 'fs-studio-enhance-styles';
const CONTENT_PATH_RE = /^\/i\/account_analytics\/content(\/|$)/;
const REWARDS_PATH_RE = /^\/i\/jf\/creators\/original_content_rewards(\/|$)/;
const VIDEO_PATH_RE = /^\/i\/account_analytics\/video(\/|$)/;

const COPY = {
  zh: {
    contentTag: 'FeedSieve · 15 项指标',
    captured: (n: number) => `${n} 条`,
    follows: (n: number) => `涨粉 +${formatCount(n, 'zh')}`,
    replyShare: (pct: number) => `回复占展 ${pct}%`,
    urlClicks: (n: number) => `外链 ${formatCount(n, 'zh')}`,
    openFunnel: '打开漏斗榜',
    exportCsv: '导出 CSV',
    copyMd: '复制 MD',
    copied: '已复制',
    rewardsTag: 'FeedSieve · RPM 校准',
    rpmRange: (lo: string, hi: string) => `参考单价 $${lo}–$${hi}/1K 蓝V展`,
    cycleEst: (lo: string, hi: string) => `本期预估 $${lo}–$${hi}`,
    needOverview: '打开一次概览页即可校准单价',
    openOverview: '打开创作看板',
    openTweet: '原帖',
    videoTag: 'FeedSieve · 视频完播',
    videoFunnel: (p25: number, p50: number, comp: number) =>
      `25% ${p25}% · 50% ${p50}% · 完播 ${comp}%`,
    videoAvg: (sec: string) => `人均 ${sec}s`,
    videoLinked: (n: number) => `已还原 ${n} 条标题`,
  },
  en: {
    contentTag: 'FeedSieve · 15 metrics',
    captured: (n: number) => `${n} posts`,
    follows: (n: number) => `+${formatCount(n, 'en')} follows`,
    replyShare: (pct: number) => `Replies ${pct}%`,
    urlClicks: (n: number) => `${formatCount(n, 'en')} URL clicks`,
    openFunnel: 'Open funnel',
    exportCsv: 'CSV',
    copyMd: 'Copy MD',
    copied: 'Copied',
    rewardsTag: 'FeedSieve · RPM',
    rpmRange: (lo: string, hi: string) => `Personal RPM $${lo}–$${hi}/1K`,
    cycleEst: (lo: string, hi: string) => `Cycle est. $${lo}–$${hi}`,
    needOverview: 'Open Analytics overview once to calibrate RPM',
    openOverview: 'Open Studio panel',
    openTweet: 'Post',
    videoTag: 'FeedSieve · Video retention',
    videoFunnel: (p25: number, p50: number, comp: number) =>
      `25% ${p25}% · 50% ${p50}% · Complete ${comp}%`,
    videoAvg: (sec: string) => `Avg ${sec}s`,
    videoLinked: (n: number) => `${n} titles linked`,
  },
} as const;

function ensureStudioEnhanceStyles(): void {
  const css = `
    ${CONTENT_TONE_TOKENS_CSS}
    .fs-studio-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px 12px;
      margin: 10px 16px 12px;
      padding: 10px 14px;
      border-radius: var(--fs-tone-radius-lg, 16px);
      corner-shape: var(--fs-tone-corner, superellipse(1.75));
      border: 1px solid var(--fs-tone-border);
      background: var(--fs-tone-surface);
      color: var(--fs-tone-ink);
      font-family: var(--fs-tone-sans);
      font-size: 13px;
      line-height: 1.4;
      box-shadow: var(--fs-tone-specular-top, none), var(--fs-tone-shadow-card);
    }
    .fs-studio-bar-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      font-variant-numeric: tabular-nums;
    }
    .fs-studio-bar-brand {
      font-weight: 600;
      color: var(--fs-tone-ink);
      letter-spacing: -0.01em;
    }
    .fs-studio-bar-pill {
      padding: 2px 8px;
      border-radius: var(--fs-tone-radius-pill, 9999px);
      corner-shape: round;
      background: var(--fs-tone-recessed);
      color: var(--fs-tone-ink-secondary);
      font-size: 12px;
    }
    .fs-studio-bar-pill.is-warn {
      background: var(--fs-tone-warning-soft);
      color: var(--fs-tone-warning-ink);
    }
    .fs-studio-bar-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .fs-studio-bar-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      margin: 0;
      padding: 5px 11px;
      border-radius: var(--fs-tone-radius-pill, 9999px);
      corner-shape: round;
      border: 1px solid var(--fs-tone-border);
      background: var(--fs-tone-surface);
      color: var(--fs-tone-ink);
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      line-height: 1.2;
      text-align: center;
      white-space: nowrap;
      cursor: pointer;
      transition: background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), border-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease);
    }
    .fs-studio-bar-btn:hover {
      background: var(--fs-tone-hover);
      border-color: var(--fs-tone-border-strong);
    }
    .fs-studio-bar-btn:focus-visible {
      outline: none;
      box-shadow: var(--fs-tone-focus);
    }
    .fs-studio-bar-btn.is-primary {
      border-color: var(--fs-tone-primary);
      background: var(--fs-tone-primary);
      color: var(--fs-tone-on-primary);
      font-weight: 600;
    }
    .fs-studio-bar-btn.is-primary:hover {
      border-color: var(--fs-tone-primary-hover);
      background: var(--fs-tone-primary-hover);
    }
    .fs-video-title-link {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-left: 6px;
      color: var(--fs-tone-accent-ink);
      font-size: 12px;
      text-decoration: none;
      max-width: 240px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      vertical-align: middle;
      border-radius: 4px;
    }
    .fs-video-title-link:hover {
      text-decoration: underline;
    }
    .fs-video-title-link:focus-visible {
      outline: none;
      box-shadow: var(--fs-tone-focus);
    }
    @media (prefers-reduced-motion: reduce) {
      .fs-studio-bar-btn {
        transition: none;
      }
    }
  `;
  const existing = document.getElementById(STYLE_ID);
  if (existing) {
    if (existing.textContent !== css) existing.textContent = css;
    return;
  }
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = css;
  document.head.append(style);
}

function findPrimaryAnchor(): HTMLElement | null {
  const main = document.querySelector<HTMLElement>('main');
  if (!main) return null;
  return (
    main.querySelector<HTMLElement>('[data-testid="primaryColumn"]') ??
    (main.firstElementChild as HTMLElement | null) ??
    main
  );
}

function removeBars(): void {
  for (const el of document.querySelectorAll(`[${STUDIO_ENHANCE_ATTR}]`)) {
    el.remove();
  }
}

export function createStudioPageEnhance(deps: {
  getLanguage: () => UiLanguage;
  isEnabled: () => boolean;
  getData: () => Promise<StudioAccountData | null>;
  openStudioPanel: (view: 'studioOverview' | 'studioContent') => void;
}) {
  let latestData: StudioAccountData | null = null;
  let rendering = false;
  let videoObserver: MutationObserver | null = null;
  let videoRetryTimer: number | null = null;

  const stopVideoObserver = (): void => {
    videoObserver?.disconnect();
    videoObserver = null;
    if (videoRetryTimer !== null) {
      window.clearTimeout(videoRetryTimer);
      videoRetryTimer = null;
    }
  };

  const renderContentBar = (data: StudioAccountData): void => {
    if (data.contentItems.length === 0) return;
    const anchor = findPrimaryAnchor();
    if (!anchor) return;
    ensureStudioEnhanceStyles();

    const c = COPY[deps.getLanguage()];
    const summary = summarizeContentMetrics(data.contentItems);
    const replyPct =
      summary.replyImpressionShare !== null ? Math.round(summary.replyImpressionShare * 100) : 0;

    let bar = anchor.querySelector<HTMLElement>(`[${STUDIO_ENHANCE_ATTR}="content"]`);
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'fs-studio-bar';
      bar.setAttribute(STUDIO_ENHANCE_ATTR, 'content');
      // 尽量放在 tablist 之后，避免盖住顶部「概览 / 受众 / 内容 / 视频」导航
      const tablist = anchor.querySelector('[role="tablist"]');
      if (tablist?.parentElement) {
        tablist.parentElement.insertAdjacentElement('afterend', bar);
      } else {
        anchor.prepend(bar);
      }
    }

    bar.replaceChildren();
    const meta = document.createElement('div');
    meta.className = 'fs-studio-bar-meta';

    const brand = document.createElement('span');
    brand.className = 'fs-studio-bar-brand';
    brand.textContent = c.contentTag;
    meta.append(brand);

    const pills: Array<{ text: string; warn?: boolean }> = [
      { text: c.captured(summary.totalPosts) },
      { text: c.follows(summary.totalFollows) },
      ...(replyPct > 0 ? [{ text: c.replyShare(replyPct), warn: replyPct >= 20 }] : []),
      ...(summary.totalUrlClicks > 0 ? [{ text: c.urlClicks(summary.totalUrlClicks) }] : []),
    ];
    for (const p of pills) {
      const span = document.createElement('span');
      span.className = p.warn ? 'fs-studio-bar-pill is-warn' : 'fs-studio-bar-pill';
      span.textContent = p.text;
      meta.append(span);
    }

    const actions = document.createElement('div');
    actions.className = 'fs-studio-bar-actions';

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'fs-studio-bar-btn is-primary';
    openBtn.textContent = c.openFunnel;
    openBtn.addEventListener('click', () => deps.openStudioPanel('studioContent'));

    const csvBtn = document.createElement('button');
    csvBtn.type = 'button';
    csvBtn.className = 'fs-studio-bar-btn';
    csvBtn.textContent = c.exportCsv;
    csvBtn.addEventListener('click', () => {
      const sorted = data.contentItems.toSorted((a, b) => b.metrics.follows - a.metrics.follows);
      const csv = studioContentToCsv(sorted, data.handle);
      const stamp = new Date().toISOString().slice(0, 10);
      const name = data.handle !== STUDIO_DEFAULT_BUCKET ? data.handle : 'x-creator';
      downloadTextFile(`feedsieve-studio-${name}-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
    });

    const mdBtn = document.createElement('button');
    mdBtn.type = 'button';
    mdBtn.className = 'fs-studio-bar-btn';
    mdBtn.textContent = c.copyMd;
    mdBtn.addEventListener('click', () => {
      const sorted = data.contentItems.toSorted((a, b) => b.metrics.follows - a.metrics.follows);
      const md = studioContentToMarkdown(sorted, data.handle, { label: '90D' });
      void navigator.clipboard
        ?.writeText(md)
        .then(() => {
          mdBtn.textContent = c.copied;
          setTimeout(() => {
            mdBtn.textContent = c.copyMd;
          }, 1800);
        })
        .catch(() => {
          downloadTextFile(`feedsieve-studio-${Date.now()}.md`, md, 'text/markdown;charset=utf-8');
        });
    });

    actions.append(openBtn, csvBtn, mdBtn);
    bar.append(meta, actions);
  };

  const renderRewardsBar = (data: StudioAccountData): void => {
    if (!data.rewards) return;
    const anchor = findPrimaryAnchor();
    if (!anchor) return;
    ensureStudioEnhanceStyles();

    const c = COPY[deps.getLanguage()];
    const cal = calibratePersonalRpm({
      payouts: data.rewards.payouts,
      nextPayoutDate: data.rewards.nextPayoutDate,
      daily: data.daily,
      contentItems: data.contentItems,
    });

    let bar = anchor.querySelector<HTMLElement>(`[${STUDIO_ENHANCE_ATTR}="rewards"]`);
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'fs-studio-bar';
      bar.setAttribute(STUDIO_ENHANCE_ATTR, 'rewards');
      anchor.prepend(bar);
    }

    bar.replaceChildren();
    const meta = document.createElement('div');
    meta.className = 'fs-studio-bar-meta';

    const brand = document.createElement('span');
    brand.className = 'fs-studio-bar-brand';
    brand.textContent = c.rewardsTag;
    meta.append(brand);

    if (cal.calibrated && cal.rpmLow !== null && cal.rpmHigh !== null) {
      const p1 = document.createElement('span');
      p1.className = 'fs-studio-bar-pill';
      p1.textContent = c.rpmRange(cal.rpmLow.toFixed(2), cal.rpmHigh.toFixed(2));
      meta.append(p1);
      if (cal.estimatedLowUsd !== null && cal.estimatedHighUsd !== null) {
        const p2 = document.createElement('span');
        p2.className = 'fs-studio-bar-pill';
        p2.textContent = c.cycleEst(
          cal.estimatedLowUsd.toFixed(0),
          cal.estimatedHighUsd.toFixed(0),
        );
        meta.append(p2);
      }
    } else {
      const p = document.createElement('span');
      p.className = 'fs-studio-bar-pill';
      p.textContent = c.needOverview;
      meta.append(p);
    }

    const actions = document.createElement('div');
    actions.className = 'fs-studio-bar-actions';
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'fs-studio-bar-btn is-primary';
    openBtn.textContent = c.openOverview;
    openBtn.addEventListener('click', () => deps.openStudioPanel('studioOverview'));
    actions.append(openBtn);

    bar.append(meta, actions);
  };

  const renderVideoEnhancements = (data: StudioAccountData): void => {
    const anchor = findPrimaryAnchor();
    if (!anchor) return;
    ensureStudioEnhanceStyles();

    const textByPostId = new Map<string, string>();
    for (const item of data.contentItems) {
      if (item.text) textByPostId.set(item.postId, item.text.replace(/\s+/g, ' ').trim());
    }
    const handle = data.handle !== STUDIO_DEFAULT_BUCKET ? data.handle : 'i';
    const c = COPY[deps.getLanguage()];

    let linkedCount = 0;
    if (data.videoList.length > 0) {
      // 按视频表格行顺序匹配 Untitled 单元格与 videoListProviderQuery 列表（同序且带精确 postId）
      const rows = [...anchor.querySelectorAll('tr, [role="row"]')].filter((row) =>
        (row.textContent ?? '').includes('Untitled'),
      );
      rows.forEach((row, index) => {
        const video = data.videoList[index];
        if (!video?.postId) return;
        if (row.querySelector(`[${STUDIO_ENHANCE_ATTR}="video-title"]`)) {
          linkedCount += 1;
          return;
        }
        const untitledNode = [...row.querySelectorAll('td, div, span, p')].find(
          (el) => el.childElementCount === 0 && (el.textContent ?? '').trim() === 'Untitled',
        );
        if (!untitledNode?.parentElement) return;
        const snippet = textByPostId.get(video.postId);
        const link = document.createElement('a');
        link.className = 'fs-video-title-link';
        link.setAttribute(STUDIO_ENHANCE_ATTR, 'video-title');
        link.href = `https://x.com/${handle}/status/${video.postId}`;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = snippet
          ? snippet.slice(0, 28)
          : `${c.openTweet} #${video.postId.slice(-5)}`;
        link.title = snippet ?? link.href;
        untitledNode.insertAdjacentElement('afterend', link);
        linkedCount += 1;
      });
    }

    const funnel = summarizeVideoFunnel(data.videoDaily);
    if (funnel.start > 0 || linkedCount > 0) {
      let bar = anchor.querySelector<HTMLElement>(`[${STUDIO_ENHANCE_ATTR}="video-bar"]`);
      if (!bar) {
        bar = document.createElement('div');
        bar.className = 'fs-studio-bar';
        bar.setAttribute(STUDIO_ENHANCE_ATTR, 'video-bar');
        const tablist = anchor.querySelector('[role="tablist"]');
        if (tablist?.parentElement) {
          tablist.parentElement.insertAdjacentElement('afterend', bar);
        } else {
          anchor.prepend(bar);
        }
      }
      bar.replaceChildren();
      const meta = document.createElement('div');
      meta.className = 'fs-studio-bar-meta';

      const brand = document.createElement('span');
      brand.className = 'fs-studio-bar-brand';
      brand.textContent = c.videoTag;
      meta.append(brand);

      if (funnel.start > 0) {
        const pFunnel = document.createElement('span');
        pFunnel.className = 'fs-studio-bar-pill';
        pFunnel.textContent = c.videoFunnel(
          Math.round((funnel.retention25 ?? 0) * 100),
          Math.round((funnel.retention50 ?? 0) * 100),
          Math.round((funnel.completionRate ?? 0) * 100),
        );
        meta.append(pFunnel);
        if (funnel.avgWatchSec !== null) {
          const pAvg = document.createElement('span');
          pAvg.className = 'fs-studio-bar-pill';
          pAvg.textContent = c.videoAvg(String(funnel.avgWatchSec));
          meta.append(pAvg);
        }
      }
      if (linkedCount > 0) {
        const pLinked = document.createElement('span');
        pLinked.className = 'fs-studio-bar-pill';
        pLinked.textContent = c.videoLinked(linkedCount);
        meta.append(pLinked);
      }

      const actions = document.createElement('div');
      actions.className = 'fs-studio-bar-actions';
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'fs-studio-bar-btn is-primary';
      openBtn.textContent = c.openOverview;
      openBtn.addEventListener('click', () => deps.openStudioPanel('studioOverview'));
      actions.append(openBtn);
      bar.append(meta, actions);
    }

    // 表格行可能滞后于接口返回，监听一次主列 DOM 变更补齐 Untitled 还原
    if (data.videoList.length > 0 && !videoObserver) {
      videoObserver = new MutationObserver(() => {
        if (videoRetryTimer !== null) return;
        videoRetryTimer = window.setTimeout(() => {
          videoRetryTimer = null;
          if (latestData && VIDEO_PATH_RE.test(location.pathname)) {
            renderVideoEnhancements(latestData);
          }
        }, 250);
      });
      videoObserver.observe(anchor, { childList: true, subtree: true });
    }
  };

  const refresh = async (overrideData?: StudioAccountData | null): Promise<void> => {
    if (rendering) return;
    if (!deps.isEnabled()) {
      stopVideoObserver();
      removeBars();
      return;
    }
    const path = location.pathname;
    const onContent = CONTENT_PATH_RE.test(path);
    const onRewards = REWARDS_PATH_RE.test(path);
    const onVideo = VIDEO_PATH_RE.test(path);
    if (!onVideo) stopVideoObserver();
    if (!onContent && !onRewards && !onVideo) {
      removeBars();
      return;
    }
    rendering = true;
    try {
      latestData = overrideData !== undefined ? overrideData : await deps.getData();
      if (!latestData) return;
      if (onContent) renderContentBar(latestData);
      if (onRewards) renderRewardsBar(latestData);
      if (onVideo) renderVideoEnhancements(latestData);
    } finally {
      rendering = false;
    }
  };

  return {
    tick(overrideData?: StudioAccountData | null): void {
      void refresh(overrideData);
    },
    stop(): void {
      stopVideoObserver();
      latestData = null;
      removeBars();
    },
  };
}
