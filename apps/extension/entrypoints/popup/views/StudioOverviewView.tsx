import {
  buildYearHeatmap,
  calibratePersonalRpm,
  computeEligibilityProgress,
  summarizeContentMetrics,
  summarizeVideoFunnel,
  type ProfilePost,
} from '@feedsieve/metrics';
import { useEffect, useMemo, useState } from 'react';
import { getSelfHandle } from '../../../src/lib/community/following-allowlist';
import { COMPOSE_ATTACH_IMAGE_MESSAGE } from '../../../src/lib/compose/compose-image';
import { formatCount } from '../../../src/lib/insight/format';
import type { CatalogEntry } from '../../../src/lib/insight/profile-catalog';
import { UI_COPY, type UiLanguage } from '../../../src/lib/platform/i18n';
import { canvasToBlob } from '../../../src/lib/share/canvas-kit';
import { STUDIO_SYNC_STEPS } from '../../../src/lib/studio/studio-guide-ui';
import {
  copyOrDownloadCanvas,
  downloadCanvasPng,
  drawStudioReportPoster,
  drawYearHeatmapPoster,
  type StudioCardRatio,
  type StudioCardTheme,
} from '../../../src/lib/studio/studio-share-card';
import {
  getStudioData,
  getStudioGuideState,
  setStudioGuideState,
  STUDIO_DEFAULT_BUCKET,
  subscribeStudioData,
  type StudioAccountData,
} from '../../../src/lib/studio/studio-store';
import { asCatalogEntry } from './profile-model';
import { AppIcon, formatAgo, HelpIcon, IconButton, SkeletonList } from './shared';
import YearHeatmapCard from './YearHeatmapCard';

const OVERVIEW_URL = 'https://x.com/i/account_analytics/overview';
const AUDIENCE_URL = 'https://x.com/i/account_analytics/audience';
const VIDEO_URL = 'https://x.com/i/account_analytics/video';
const COMPOSE_URL = 'https://x.com/compose/post';

const COPY = {
  zh: {
    title: '创作概览',
    startGuide: '开始 3 步同步引导',
    startGuideHint:
      '激活 X 页面右下角轻步骤条，按顺序打开概览、内容(90天)、原创内容奖励页即可在本机完成同步；绝不后台轮询，数据不出设备。',
    refresh: '打开 X 数据分析概览更新',
    syncedAt: (ago: string) => `${ago}前`,
    window14: '14 天',
    window90: '90 天',
    kpiViews: '总曝光',
    kpiVerifiedShare: (pct: string) => `蓝V占比 ${pct}`,
    kpiNetFollows: '净涨粉',
    kpiFollowers: (total: string, ver: string) => `总 ${total} · 蓝V ${ver}`,
    kpiActive: '24h 活跃粉',
    kpiActiveSub: (pct: string) => `占总粉 ${pct}`,
    kpiReplyWater: '回复曝光占比',
    kpiReplyWaterHint: '来自内容分析页：回复曝光在 X 原创内容奖励中不计收益。',
    payoutCardTitle: '收益与个人 RPM 校准',
    rpmRange: (lo: string, hi: string) => `$${lo}–$${hi} / 1K 蓝V展`,
    cycleEst: (lo: string, hi: string) => `本期预估 $${lo}–$${hi}`,
    nextPayout: (date: string, days: number | null) =>
      days !== null ? `下次发放 ${date}（剩 ${days} 天）` : `下次发放 ${date}`,
    totalEarned: (amt: string) => `累计实发 $${amt}`,
    estLabel: '本期',
    sprintTitle: '原创内容奖励达标冲刺',
    sprintHint:
      'X 原创内容奖励门槛：近 90 天累计 50 万认证主页曝光 + 500 蓝V认证粉丝（回复曝光不计入）。未有历史实发记录前绝不瞎猜金额。',
    sprintViews: '90 天蓝V曝光',
    sprintFollowers: '蓝V认证粉丝',
    sprintPace: (daily: string, days: number | null) =>
      days === 0
        ? '已达 50 万认证曝光门槛'
        : days !== null
          ? `近 14 天日均 ${daily} · 预计 ${days} 天达标`
          : `近 14 天日均 ${daily}`,
    audienceTitle: '受众与视频',
    outOfNetwork: (pct: string) => `破圈互动 ${pct}`,
    videoComplete: (pct: string, sec: number | null) =>
      sec !== null ? `视频完播 ${pct} · 均看 ${sec}s` : `视频完播 ${pct}`,
    syncAudience: '同步受众',
    syncVideo: '同步视频',
    syncRewards: '同步收益页',
    formulaHeader: (n: number) => `基于近 ${n} 期实发对齐周二 UTC 截止 14 天蓝V曝光反推：`,
    formulaRow: (date: string, amt: string, win: string, views: string, rpm: string) =>
      `${date} 实发 $${amt} ÷ ${win} 蓝V展 ${views} = $${rpm}/1K`,
    formulaReplyNote: (pct: string) => `提示：近期回复占总曝光 ${pct}（回复不计原创奖励）。`,
    sharePoster: '生成战报图',
    shareLayoutReport: '周期战报',
    shareLayoutHeatmap: '365 天足迹',
    themePaper: '宣纸白',
    themeCarbon: '碳黑',
    themeGold: '鎏金黑',
    includeDollars: '显示收益金额（默认隐藏）',
    copyImage: '复制图片',
    downloadPng: '下载 PNG',
    attachComposer: '填入 X 发帖框',
    imageCopied: '战报图已复制到剪贴板',
    imageDownloaded: '战报图已下载为 PNG',
    composerAttached: '已填入 X 发帖框，检查后由你点击发布',
    composerFallback: '图片已复制，已打开发帖框，直接粘贴即可',
    shareFailed: '生成图片失败',
  },
  en: {
    title: 'Overview',
    startGuide: 'Start 3-step sync guide',
    startGuideHint:
      'Shows a compact corner guide on X to visit Overview, Content (90D), and Rewards once. Zero background polling; stays on device.',
    refresh: 'Open X Analytics overview to refresh',
    syncedAt: (ago: string) => `${ago} ago`,
    window14: '14D',
    window90: '90D',
    kpiViews: 'Impressions',
    kpiVerifiedShare: (pct: string) => `Verified ${pct}`,
    kpiNetFollows: 'Net follows',
    kpiFollowers: (total: string, ver: string) => `${total} total · ${ver} ver.`,
    kpiActive: '24h active',
    kpiActiveSub: (pct: string) => `${pct} of followers`,
    kpiReplyWater: 'Reply share',
    kpiReplyWaterHint:
      'From Content analytics: reply impressions earn $0 under Original Content Rewards.',
    payoutCardTitle: 'Payout & personal RPM',
    rpmRange: (lo: string, hi: string) => `$${lo}–$${hi} / 1K ver.`,
    cycleEst: (lo: string, hi: string) => `Cycle est. $${lo}–$${hi}`,
    nextPayout: (date: string, days: number | null) =>
      days !== null ? `Next ${date} (${days}d left)` : `Next ${date}`,
    totalEarned: (amt: string) => `Total $${amt}`,
    estLabel: 'Est.',
    sprintTitle: 'Rewards eligibility sprint',
    sprintHint:
      'Requires 500K verified Home Timeline views in 90 days + 500 verified followers (replies excluded). No fabricated dollar estimates without payout history.',
    sprintViews: '90D verified views',
    sprintFollowers: 'Verified followers',
    sprintPace: (daily: string, days: number | null) =>
      days === 0
        ? '500K verified-view goal reached'
        : days !== null
          ? `${daily}/day (14D) · ~${days}d left`
          : `${daily}/day (14D)`,
    audienceTitle: 'Audience & video',
    outOfNetwork: (pct: string) => `Non-followers ${pct}`,
    videoComplete: (pct: string, sec: number | null) =>
      sec !== null ? `Completion ${pct} · avg ${sec}s` : `Completion ${pct}`,
    syncAudience: 'Sync audience',
    syncVideo: 'Sync video',
    syncRewards: 'Sync rewards',
    formulaHeader: (n: number) =>
      `Calibrated from ${n} payouts aligned to Tuesday-cutoff 14D verified views:`,
    formulaRow: (date: string, amt: string, win: string, views: string, rpm: string) =>
      `${date} $${amt} / ${win} (${views}) = $${rpm}/1K`,
    formulaReplyNote: (pct: string) => `Note: replies are ${pct} of views ($0 payout).`,
    sharePoster: 'Share card',
    shareLayoutReport: 'Report',
    shareLayoutHeatmap: '365D map',
    themePaper: 'Paper',
    themeCarbon: 'Carbon',
    themeGold: 'Obsidian Gold',
    includeDollars: 'Show dollar amounts (hidden by default)',
    copyImage: 'Copy image',
    downloadPng: 'Download PNG',
    attachComposer: 'Insert into X composer',
    imageCopied: 'Card copied to clipboard',
    imageDownloaded: 'Card downloaded as PNG',
    composerAttached: 'Attached to X composer — review and post yourself',
    composerFallback: 'Copied image and opened composer — paste to attach',
    shareFailed: 'Could not render image',
  },
} as const;

async function openXUrl(url: string): Promise<void> {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id && /^https:\/\/(www\.)?x\.com\//.test(tab.url ?? '')) {
      await browser.tabs.update(tab.id, { url });
      return;
    }
    await browser.tabs.create({ url, active: true });
  } catch {
    window.open(url, '_blank', 'noopener');
  }
}

interface StudioOverviewViewProps {
  language: UiLanguage;
  notify?: (message: string | null) => void;
  sendToXPage?: (message: {
    type: string;
    dataUrl?: string;
    filename?: string;
  }) => Promise<unknown>;
  onOpenSettings: () => void;
  /** 可选附加区域 */
  extraSection?: React.ReactNode;
}

export default function StudioOverviewView({
  language,
  notify,
  sendToXPage,
  onOpenSettings,
  extraSection,
}: StudioOverviewViewProps) {
  const c = COPY[language];
  const t = UI_COPY[language];
  const [data, setData] = useState<StudioAccountData | null | undefined>(undefined);
  const [daysWindow, setDaysWindow] = useState<14 | 90>(14);
  const [selfCatalog, setSelfCatalog] = useState<CatalogEntry | null>(null);
  const [guideIdentity, setGuideIdentity] = useState<{
    avatarUrl?: string;
    displayName?: string;
  }>({});
  const [shareOpen, setShareOpen] = useState(false);
  const [shareLayout, setShareLayout] = useState<'report' | 'heatmap'>('report');
  const [shareTheme, setShareTheme] = useState<StudioCardTheme>('paper');
  const [shareRatio, setShareRatio] = useState<StudioCardRatio>('16:9');
  const [includeDollars, setIncludeDollars] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void getStudioData().then((d) => {
      if (active) setData(d);
    });
    void getStudioGuideState()
      .then((g) => {
        if (active) setGuideIdentity({ avatarUrl: g.avatarUrl, displayName: g.displayName });
      })
      .catch(() => undefined);
    const unsub = subscribeStudioData((d) => {
      if (active) setData(d);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  // 只读读取本机自己的主页帖子库，在内存中合并 90 天工作室原创帖生成 365 天足迹（绝不回写主页库、不触发众包）
  useEffect(() => {
    let active = true;
    const resolveSelf = async () => {
      const studioHandle =
        data?.handle && data.handle !== STUDIO_DEFAULT_BUCKET ? data.handle : null;
      const handle = studioHandle ?? (await getSelfHandle().catch(() => null));
      if (!handle || !browser.runtime?.sendMessage) return;
      const raw = await browser.runtime
        .sendMessage({ type: 'feedsieve:profile-get', handle })
        .catch(() => null);
      if (active) setSelfCatalog(asCatalogEntry(raw, handle));
    };
    void resolveSelf();
    return () => {
      active = false;
    };
  }, [data?.handle]);

  const mergedYearPosts = useMemo<ProfilePost[]>(() => {
    const byId = new Map<string, ProfilePost>();
    if (selfCatalog) {
      for (const post of Object.values(selfCatalog.posts)) {
        if (post.kind === 'reply') continue;
        byId.set(post.postId, post);
      }
    }
    for (const item of data?.contentItems ?? []) {
      if (item.isReply) continue;
      const existing = byId.get(item.postId);
      const views = Math.max(existing?.views ?? 0, item.metrics.impressions);
      byId.set(item.postId, {
        postId: item.postId,
        createdAt: existing?.createdAt ?? item.createdAt,
        views,
        kind: existing?.kind ?? 'original',
      });
    }
    return [...byId.values()];
  }, [selfCatalog, data?.contentItems]);

  const windowStats = useMemo(() => {
    const rows = (data?.daily ?? []).slice(-daysWindow);
    let impressions = 0;
    let verifiedImpressions = 0;
    let follows = 0;
    let unfollows = 0;
    for (const r of rows) {
      impressions += r.impressions;
      verifiedImpressions += r.verifiedImpressions;
      follows += r.follows;
      unfollows += r.unfollows;
    }
    return {
      impressions,
      verifiedImpressions,
      verifiedShare: impressions > 0 ? verifiedImpressions / impressions : null,
      netFollows: follows - unfollows,
    };
  }, [data, daysWindow]);

  const contentSummary = useMemo(
    () =>
      data && data.contentItems.length > 0 ? summarizeContentMetrics(data.contentItems) : null,
    [data],
  );

  const calibration = useMemo(() => {
    if (!data) return null;
    return calibratePersonalRpm({
      payouts: data.rewards?.payouts ?? [],
      nextPayoutDate: data.rewards?.nextPayoutDate,
      daily: data.daily,
      contentItems: data.contentItems,
    });
  }, [data]);

  const eligibility = useMemo(() => {
    if (!data) return null;
    return computeEligibilityProgress({
      daily: data.daily,
      verifiedFollowers: data.followers.verified,
    });
  }, [data]);

  const videoFunnel = useMemo(
    () => (data && data.videoDaily.length > 0 ? summarizeVideoFunnel(data.videoDaily) : null),
    [data],
  );

  if (data === undefined) {
    return (
      <div className="view studio-view">
        <SkeletonList />
      </div>
    );
  }

  const hasOverview = Boolean(data && data.daily.length > 0);
  const hasContent = Boolean(data && data.contentItems.length > 0);
  const hasRewards = Boolean(data?.rewards);
  const allThreeSynced = hasOverview && hasContent && hasRewards;

  async function startThreeStepGuide(): Promise<void> {
    await setStudioGuideState({ status: 'active', startedAt: Date.now() });
    const firstPending =
      STUDIO_SYNC_STEPS.find((step) => {
        if (step.id === 'overview') return !hasOverview;
        if (step.id === 'content') return !hasContent;
        return !hasRewards;
      }) ?? STUDIO_SYNC_STEPS[0]!;
    await openXUrl(firstPending.url);
  }

  const formulaTooltip = calibration?.calibrated
    ? [
        c.formulaHeader(calibration.sampleCycles),
        ...calibration.cycles
          .slice(0, 5)
          .map((cy) =>
            c.formulaRow(
              cy.payoutDate.slice(5),
              cy.amountUsd.toFixed(0),
              `${cy.windowStart.slice(5)}~${cy.windowEnd.slice(5)}`,
              formatCount(cy.verifiedImpressions, language),
              cy.rpmUsd.toFixed(2),
            ),
          ),
        ...(calibration.replyImpressionShare !== null && calibration.replyImpressionShare > 0
          ? [c.formulaReplyNote(`${Math.round(calibration.replyImpressionShare * 100)}%`)]
          : []),
      ].join('\n')
    : '';

  const recentPayoutBars = (() => {
    const list = (data?.rewards?.payouts ?? [])
      .slice(0, 5)
      .toReversed()
      .map((p) => ({
        label: p.payoutDate.slice(5).replace('-', '/'),
        amount: p.amountUsd,
        estimated: false,
      }));
    if (
      calibration?.calibrated &&
      calibration.estimatedLowUsd !== null &&
      calibration.estimatedHighUsd !== null
    ) {
      list.push({
        label: c.estLabel,
        amount:
          Math.round(((calibration.estimatedLowUsd + calibration.estimatedHighUsd) / 2) * 100) /
          100,
        estimated: true,
      });
    }
    const max = Math.max(1, ...list.map((b) => b.amount));
    return list.map((b) => ({ ...b, heightPct: Math.max(12, Math.round((b.amount / max) * 100)) }));
  })();

  const activeFollowers = data?.followers.realtimeActive ?? data?.followers.active;
  const activeSharePct =
    activeFollowers && data?.followers.total && data.followers.total > 0
      ? `${Math.round((activeFollowers / data.followers.total) * 100)}%`
      : '—';

  const audienceTotalNet =
    (data?.audience?.inNetworkCount ?? 0) + (data?.audience?.outOfNetworkCount ?? 0);
  const outOfNetPct =
    audienceTotalNet > 0
      ? `${Math.round(((data?.audience?.outOfNetworkCount ?? 0) / audienceTotalNet) * 100)}%`
      : null;

  const displayHandle =
    data?.handle && data.handle !== STUDIO_DEFAULT_BUCKET
      ? `@${data.handle}`
      : selfCatalog?.account.handle
        ? `@${selfCatalog.account.handle}`
        : null;
  const rawHandle =
    data?.handle && data.handle !== STUDIO_DEFAULT_BUCKET
      ? data.handle
      : (selfCatalog?.account.handle ?? 'creator');
  const displayName = selfCatalog?.account.displayName ?? guideIdentity.displayName;
  const avatarUrl = selfCatalog?.account.avatarUrl ?? guideIdentity.avatarUrl;

  async function renderSelectedPoster(): Promise<{ canvas: HTMLCanvasElement; filename: string }> {
    const stamp = new Date().toISOString().slice(0, 10);
    if (shareLayout === 'heatmap') {
      const heatmap = buildYearHeatmap(mergedYearPosts);
      const canvas = await drawYearHeatmapPoster({
        handle: rawHandle,
        displayName,
        avatarUrl,
        heatmap,
        theme: shareTheme,
        ratio: shareRatio,
        lang: language,
      });
      return {
        canvas,
        filename: `feedsieve-heatmap-${rawHandle}-${shareRatio.replace(':', 'x')}-${stamp}.png`,
      };
    }

    const topPosts = (data?.contentItems ?? [])
      .filter((item) => !item.isReply)
      .toSorted(
        (a, b) =>
          b.metrics.follows - a.metrics.follows || b.metrics.impressions - a.metrics.impressions,
      )
      .slice(0, 3)
      .map((item) => ({
        text: item.articleTitle ?? item.text,
        impressions: item.metrics.impressions,
        follows: item.metrics.follows,
        bookmarks: item.metrics.bookmarks,
        isArticle: item.isArticle,
      }));
    const canvas = await drawStudioReportPoster({
      handle: rawHandle,
      displayName,
      avatarUrl,
      daysWindow,
      impressions: windowStats.impressions,
      verifiedShare: windowStats.verifiedShare,
      netFollows: windowStats.netFollows,
      totalFollowers: data?.followers.total,
      contentFollows: contentSummary?.totalFollows ?? 0,
      replyImpressionShare: contentSummary?.replyImpressionShare ?? null,
      activeFollowers,
      topPosts,
      includeDollars,
      rpmRange:
        calibration?.calibrated && calibration.rpmLow !== null && calibration.rpmHigh !== null
          ? { low: calibration.rpmLow, high: calibration.rpmHigh }
          : null,
      cycleEstimateUsd:
        calibration?.estimatedLowUsd !== null &&
        calibration?.estimatedLowUsd !== undefined &&
        calibration.estimatedHighUsd !== null
          ? { low: calibration.estimatedLowUsd, high: calibration.estimatedHighUsd }
          : null,
      totalEarnedUsd: data?.rewards?.totalEarnedUsd ?? null,
      theme: shareTheme,
      ratio: shareRatio,
      lang: language,
    });
    return {
      canvas,
      filename: `feedsieve-report-${rawHandle}-${daysWindow}d-${shareRatio.replace(':', 'x')}-${stamp}.png`,
    };
  }

  async function handleShareAction(mode: 'copy' | 'download' | 'composer'): Promise<void> {
    if (shareBusy) return;
    setShareBusy(true);
    try {
      const { canvas, filename } = await renderSelectedPoster();
      if (mode === 'download') {
        const blob = await canvasToBlob(canvas);
        downloadCanvasPng(blob, filename);
        notify?.(c.imageDownloaded);
        return;
      }
      if (mode === 'copy') {
        const outcome = await copyOrDownloadCanvas(canvas, filename);
        notify?.(outcome === 'copied' ? c.imageCopied : c.imageDownloaded);
        return;
      }
      // 填入 X 发帖框：仅把图附进 X 编辑器，绝不替用户点击发布
      const dataUrl = canvas.toDataURL('image/png');
      const res = (await sendToXPage?.({
        type: COMPOSE_ATTACH_IMAGE_MESSAGE,
        dataUrl,
        filename,
      }).catch(() => null)) as { ok?: boolean } | null;
      if (res?.ok) {
        notify?.(c.composerAttached);
        return;
      }
      await copyOrDownloadCanvas(canvas, filename);
      await openXUrl(COMPOSE_URL);
      notify?.(c.composerFallback);
    } catch {
      notify?.(c.shareFailed);
    } finally {
      setShareBusy(false);
    }
  }

  const hasDollarData =
    Boolean(calibration?.calibrated) || data?.rewards?.totalEarnedUsd !== undefined;

  return (
    <div className="view studio-view">
      <div className="view-bar">
        <span className="view-title">
          {displayHandle ? `${c.title} · ${displayHandle}` : c.title}
        </span>
        {data?.overviewUpdatedAt ? (
          <span className="view-meta">
            {c.syncedAt(formatAgo(data.overviewUpdatedAt, language))}
          </span>
        ) : null}
        <div className="view-tools">
          {hasOverview || mergedYearPosts.length > 0 ? (
            <IconButton
              icon="image"
              label={c.sharePoster}
              onClick={() => setShareOpen((prev) => !prev)}
            />
          ) : null}
          {hasOverview ? (
            <IconButton
              icon="refresh"
              label={c.refresh}
              onClick={() => void openXUrl(OVERVIEW_URL)}
            />
          ) : null}
          <IconButton icon="settings" label={t.studioSettings} onClick={onOpenSettings} />
        </div>
      </div>

      {shareOpen ? (
        <section className="studio-card studio-share-panel tone-card" aria-label={c.sharePoster}>
          <div className="studio-share-row">
            <div className="segmented studio-segmented" role="group">
              <button
                type="button"
                className={`tone-focus${shareLayout === 'report' ? ' is-selected' : ''}`}
                aria-pressed={shareLayout === 'report'}
                onClick={() => setShareLayout('report')}
              >
                {c.shareLayoutReport}
              </button>
              <button
                type="button"
                className={`tone-focus${shareLayout === 'heatmap' ? ' is-selected' : ''}`}
                aria-pressed={shareLayout === 'heatmap'}
                onClick={() => setShareLayout('heatmap')}
              >
                {c.shareLayoutHeatmap}
              </button>
            </div>
            <div className="segmented studio-segmented" role="group">
              {(['16:9', '4:5'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`tone-focus${shareRatio === r ? ' is-selected' : ''}`}
                  aria-pressed={shareRatio === r}
                  onClick={() => setShareRatio(r)}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="studio-share-themes" role="group">
            {(
              [
                ['paper', c.themePaper],
                ['carbon', c.themeCarbon],
                ['obsidian-gold', c.themeGold],
              ] as const
            ).map(([themeId, label]) => (
              <button
                key={themeId}
                type="button"
                className={`studio-chip tone-focus tone-pressable${shareTheme === themeId ? ' is-active' : ''}`}
                aria-pressed={shareTheme === themeId}
                onClick={() => setShareTheme(themeId)}
              >
                {label}
              </button>
            ))}
          </div>

          {shareLayout === 'report' && hasDollarData ? (
            <label className="studio-share-opt">
              <input
                type="checkbox"
                checked={includeDollars}
                onChange={(e) => setIncludeDollars(e.target.checked)}
              />
              <span>{c.includeDollars}</span>
            </label>
          ) : null}

          <div className="studio-share-actions">
            <button
              type="button"
              className="primary-btn primary-button tone-btn tone-focus"
              disabled={shareBusy}
              onClick={() => void handleShareAction('copy')}
            >
              {c.copyImage}
            </button>
            <button
              type="button"
              className="studio-chip tone-focus tone-pressable"
              disabled={shareBusy}
              onClick={() => void handleShareAction('download')}
            >
              {c.downloadPng}
            </button>
            <button
              type="button"
              className="studio-chip tone-focus tone-pressable"
              disabled={shareBusy}
              onClick={() => void handleShareAction('composer')}
            >
              {c.attachComposer}
            </button>
          </div>
        </section>
      ) : null}

      {!allThreeSynced ? (
        <section className="studio-card tone-card">
          <div className="studio-card-head">
            <span className="studio-card-title">
              <span>{c.startGuide}</span>
              <HelpIcon text={c.startGuideHint} />
            </span>
            <button
              type="button"
              className="primary-btn primary-button tone-btn tone-focus"
              onClick={() => void startThreeStepGuide()}
            >
              <span>{c.startGuide}</span>
            </button>
          </div>
          <div className="studio-checklist">
            {STUDIO_SYNC_STEPS.map((step, index) => {
              const done =
                step.id === 'overview'
                  ? hasOverview
                  : step.id === 'content'
                    ? hasContent
                    : hasRewards;
              return (
                <button
                  key={step.id}
                  type="button"
                  className={`studio-check-row tone-focus${done ? ' is-done' : ''}`}
                  onClick={() => void openXUrl(step.url)}
                >
                  <span className="studio-check-left">
                    <span className="studio-check-badge tone-tabular">
                      {done ? '✓' : index + 1}
                    </span>
                    <span>{language === 'zh' ? step.zh : step.en}</span>
                  </span>
                  <AppIcon name="external" size={14} />
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {hasOverview ? (
        <>
          <div className="studio-filter-row">
            <div className="segmented studio-segmented" role="group">
              {([14, 90] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  className={`tone-focus${daysWindow === w ? ' is-selected' : ''}`}
                  aria-pressed={daysWindow === w}
                  onClick={() => setDaysWindow(w)}
                >
                  {w === 14 ? c.window14 : c.window90}
                </button>
              ))}
            </div>
          </div>

          <div className="studio-kpi-grid">
            <div className="studio-kpi tone-surface">
              <div className="studio-kpi-label">{c.kpiViews}</div>
              <div className="studio-kpi-val tone-tabular">
                {formatCount(windowStats.impressions, language) || '0'}
              </div>
              <div className="studio-kpi-sub tone-tabular">
                {c.kpiVerifiedShare(
                  windowStats.verifiedShare !== null
                    ? `${Math.round(windowStats.verifiedShare * 100)}%`
                    : '—',
                )}
              </div>
            </div>

            <div className="studio-kpi tone-surface">
              <div className="studio-kpi-label">{c.kpiNetFollows}</div>
              <div className="studio-kpi-val tone-tabular">
                {windowStats.netFollows >= 0
                  ? `+${formatCount(windowStats.netFollows, language) || '0'}`
                  : `-${formatCount(Math.abs(windowStats.netFollows), language)}`}
              </div>
              <div className="studio-kpi-sub tone-tabular">
                {data?.followers.total !== undefined
                  ? c.kpiFollowers(
                      formatCount(data.followers.total, language),
                      data.followers.verified !== undefined
                        ? formatCount(data.followers.verified, language)
                        : '—',
                    )
                  : '—'}
              </div>
            </div>

            <div className="studio-kpi tone-surface">
              <div className="studio-kpi-label">{c.kpiActive}</div>
              <div className="studio-kpi-val tone-tabular">
                {activeFollowers !== undefined ? formatCount(activeFollowers, language) : '—'}
              </div>
              <div className="studio-kpi-sub tone-tabular">{c.kpiActiveSub(activeSharePct)}</div>
            </div>

            <div className="studio-kpi tone-surface">
              <div className="studio-kpi-label">
                <span>{c.kpiReplyWater}</span>
                <HelpIcon text={c.kpiReplyWaterHint} />
              </div>
              <div className="studio-kpi-val tone-tabular">
                {contentSummary?.replyImpressionShare !== null &&
                contentSummary?.replyImpressionShare !== undefined
                  ? `${Math.round(contentSummary.replyImpressionShare * 100)}%`
                  : '—'}
              </div>
              <div className="studio-kpi-sub tone-tabular">
                {contentSummary
                  ? `+${formatCount(contentSummary.totalFollows, language)} ${language === 'zh' ? '内容涨粉' : 'follows'}`
                  : '—'}
              </div>
            </div>
          </div>

          {calibration?.calibrated &&
          calibration.rpmLow !== null &&
          calibration.rpmHigh !== null ? (
            <section className="studio-card tone-card">
              <div className="studio-card-head">
                <span className="studio-card-title">
                  <span>{c.payoutCardTitle}</span>
                  {formulaTooltip ? <HelpIcon text={formulaTooltip} /> : null}
                </span>
                <button
                  type="button"
                  className="studio-chip tone-focus tone-pressable"
                  onClick={() => void openXUrl(STUDIO_SYNC_STEPS[2]!.url)}
                >
                  {c.syncRewards}
                </button>
              </div>
              <div className="studio-diag-strip tone-tabular">
                <span className="studio-pill is-good">
                  {c.rpmRange(calibration.rpmLow.toFixed(2), calibration.rpmHigh.toFixed(2))}
                </span>
                {calibration.estimatedLowUsd !== null && calibration.estimatedHighUsd !== null ? (
                  <span className="studio-pill">
                    {c.cycleEst(
                      calibration.estimatedLowUsd.toFixed(0),
                      calibration.estimatedHighUsd.toFixed(0),
                    )}
                  </span>
                ) : null}
                {data?.rewards?.totalEarnedUsd !== undefined ? (
                  <span className="studio-pill">
                    {c.totalEarned(data.rewards.totalEarnedUsd.toLocaleString('en-US'))}
                  </span>
                ) : null}
              </div>
              {data?.rewards?.nextPayoutDate ? (
                <div className="studio-kpi-sub">
                  {c.nextPayout(data.rewards.nextPayoutDate, calibration.daysUntilNextPayout)}
                </div>
              ) : null}
              {recentPayoutBars.length > 0 ? (
                <div className="studio-bars tone-tabular" aria-label="payout history">
                  {recentPayoutBars.map((bar) => (
                    <div key={bar.label} className="studio-bar-col">
                      <span className="studio-bar-amt">${Math.round(bar.amount)}</span>
                      <div
                        className={`studio-bar-stick${bar.estimated ? ' is-est' : ''}`}
                        style={{ height: `${Math.round((bar.heightPct / 100) * 34)}px` }}
                      />
                      <span className="studio-bar-date">{bar.label}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          ) : eligibility ? (
            <section className="studio-card tone-card">
              <div className="studio-card-head">
                <span className="studio-card-title">
                  <span>{c.sprintTitle}</span>
                  <HelpIcon text={c.sprintHint} />
                </span>
                {!hasRewards ? (
                  <button
                    type="button"
                    className="studio-chip tone-focus tone-pressable"
                    onClick={() => void openXUrl(STUDIO_SYNC_STEPS[2]!.url)}
                  >
                    {c.syncRewards}
                  </button>
                ) : null}
              </div>

              <div className="studio-progress-row">
                <div className="studio-progress-meta tone-tabular">
                  <span>{c.sprintViews}</span>
                  <span>
                    {formatCount(eligibility.verifiedViews90d, language) || '0'} /{' '}
                    {formatCount(eligibility.verifiedViewsTarget, language)} (
                    {Math.round(eligibility.viewsRatio * 100)}%)
                  </span>
                </div>
                <div className="studio-progress-track">
                  <div
                    className={`studio-progress-fill${eligibility.viewsRatio >= 1 ? ' is-done' : ''}`}
                    style={{ width: `${Math.round(eligibility.viewsRatio * 100)}%` }}
                  />
                </div>
              </div>

              {eligibility.verifiedFollowers !== null && eligibility.followersRatio !== null ? (
                <div className="studio-progress-row">
                  <div className="studio-progress-meta">
                    <span>{c.sprintFollowers}</span>
                    <span>
                      {formatCount(eligibility.verifiedFollowers, language)} /{' '}
                      {eligibility.verifiedFollowersTarget} (
                      {Math.round(eligibility.followersRatio * 100)}%)
                    </span>
                  </div>
                  <div className="studio-progress-track">
                    <div
                      className={`studio-progress-fill${eligibility.followersRatio >= 1 ? ' is-done' : ''}`}
                      style={{ width: `${Math.round(eligibility.followersRatio * 100)}%` }}
                    />
                  </div>
                </div>
              ) : null}

              <div className="studio-kpi-sub">
                {c.sprintPace(
                  formatCount(eligibility.dailyVerifiedPace14d, language) || '0',
                  eligibility.estimatedDaysToViewsTarget,
                )}
              </div>
            </section>
          ) : null}

          <section className="studio-card tone-card">
            <div className="studio-card-head">
              <span className="studio-card-title">{c.audienceTitle}</span>
              <div className="studio-card-actions">
                <button
                  type="button"
                  className="studio-chip tone-focus tone-pressable"
                  onClick={() => void openXUrl(AUDIENCE_URL)}
                >
                  {c.syncAudience}
                </button>
                <button
                  type="button"
                  className="studio-chip tone-focus tone-pressable"
                  onClick={() => void openXUrl(VIDEO_URL)}
                >
                  {c.syncVideo}
                </button>
              </div>
            </div>
            <div className="studio-diag-strip tone-tabular">
              {outOfNetPct ? (
                <span className="studio-pill">{c.outOfNetwork(outOfNetPct)}</span>
              ) : null}
              {(data?.audience?.countries ?? []).slice(0, 3).map((country) => (
                <span key={country.code} className="studio-pill">
                  {country.code}
                </span>
              ))}
              {videoFunnel && videoFunnel.completionRate !== null ? (
                <span className="studio-pill">
                  {c.videoComplete(
                    `${(videoFunnel.completionRate * 100).toFixed(1)}%`,
                    videoFunnel.avgWatchSec,
                  )}
                </span>
              ) : null}
            </div>
          </section>
        </>
      ) : null}

      {mergedYearPosts.length > 0 ? (
        <YearHeatmapCard
          posts={mergedYearPosts}
          handle={rawHandle}
          displayName={displayName}
          avatarUrl={avatarUrl}
          language={language}
          notify={notify}
          theme={shareTheme}
        />
      ) : null}

      {extraSection ?? null}
    </div>
  );
}
