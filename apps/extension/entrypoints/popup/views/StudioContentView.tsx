import { computeContentFunnel, DAY_MS, summarizeContentMetrics } from '@feedsieve/metrics';
import type { StudioContentItem } from '@feedsieve/x-adapter';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ToneBadge,
  ToneButton,
  ToneCard,
  ToneEmptyState,
  ToneHelpIcon,
  ToneInput,
  ToneSegmentedControl,
  ToneSelect,
} from '../../../src/components/ui';
import { formatCount } from '../../../src/lib/insight/format';
import type { UiLanguage } from '../../../src/lib/platform/i18n';
import {
  downloadTextFile,
  studioContentToCsv,
  studioContentToMarkdown,
} from '../../../src/lib/studio/studio-export';
import {
  getStudioData,
  STUDIO_DEFAULT_BUCKET,
  subscribeStudioData,
  type StudioAccountData,
} from '../../../src/lib/studio/studio-store';
import { AppIcon, formatAgo, IconButton, SkeletonList } from './shared';
import { useListPosition } from './use-list-position';

type ContentRange = '7' | '14' | '30' | '90' | 'all';
type ContentKindFilter = 'all' | 'original' | 'article' | 'reply';
type ContentSort =
  | 'follows'
  | 'followsPer1k'
  | 'impressions'
  | 'profileVisitRate'
  | 'profileToFollowRate'
  | 'urlClicks'
  | 'bookmarks'
  | 'shares'
  | 'recent';

const PAGE_SIZE = 20;
const CLOCK_MS = 60_000;
const RANGE_PREF_KEY = 'studioContentRangeV1';
const KIND_PREF_KEY = 'studioContentKindV1';
const SORT_PREF_KEY = 'studioContentSortV1';
const POSITION_KEY = 'studioContentPositionV1';
const CONTENT_URL =
  'https://x.com/i/account_analytics/content?type=all&sort=impressions&dir=desc&days=90';

const VALID_RANGES: ReadonlySet<string> = new Set(['7', '14', '30', '90', 'all']);
const VALID_KINDS: ReadonlySet<string> = new Set(['all', 'original', 'article', 'reply']);
const VALID_SORTS: ReadonlySet<string> = new Set([
  'follows',
  'followsPer1k',
  'impressions',
  'profileVisitRate',
  'profileToFollowRate',
  'urlClicks',
  'bookmarks',
  'shares',
  'recent',
]);

function savePref(key: string, value: unknown): void {
  void Promise.resolve(browser.storage?.local?.set({ [key]: value })).catch(() => undefined);
}

const COPY = {
  zh: {
    title: '内容漏斗',
    loadFailed: '读取内容数据失败',
    retry: '重试',
    rangeGroup: '时间范围',
    sortLabel: '排序方式',
    kindGroup: '内容类型',
    empty: '打开 X 内容分析页（90 天）同步 15 项指标',
    emptyHint:
      '打开 X 数据分析 › 内容页后，扩展会自动在本地收进近 90 天最多 1,000 条帖子的涨粉、进主页、详情展开、外链点击、收藏与分享，绝不后台轮询或上传。',
    openContent: '打开 X 内容分析（90 天）',
    refresh: '去 X 内容页刷新',
    exportCsv: '导出 15 项 CSV',
    copyMd: '复制复盘 MD',
    copiedMd: '已复制复盘 Markdown',
    downloadedMd: '已下载复盘 Markdown',
    exportedCsv: (n: number) => `已导出 ${n} 条帖子 CSV`,
    updated: (ago: string, n: number) => `${ago} · ${n} 条`,
    searchPlaceholder: '搜索帖子正文或标题',
    resetFilters: '重置筛选',
    ranges: { '7': '7 天', '14': '14 天', '30': '30 天', '90': '90 天', all: '全部' },
    kinds: { all: '全部', original: '原帖', article: '长文', reply: '回复' },
    sorts: {
      follows: '涨粉数',
      followsPer1k: '千展涨粉',
      impressions: '曝光',
      profileVisitRate: '进主页率',
      profileToFollowRate: '主页转粉率',
      urlClicks: '外链点击',
      bookmarks: '收藏',
      shares: '分享',
      recent: '最新',
    },
    kpiFollows: '涨粉',
    kpiFollowsHint: '仅来自当前窗口内帖子的直接新增关注，副数字为每 1,000 次曝光涨粉数。',
    kpiExpand: '详情展开',
    kpiExpandHint: 'DetailExpands ÷ Impressions：衡量开头钩子是否吸引人点开看全文。',
    kpiProfile: '进主页',
    kpiProfileHint: 'ProfileVisits ÷ Impressions：衡量看完帖子后想了解你本人的意愿。',
    kpiP2F: '主页转粉',
    kpiP2FHint: 'Follows ÷ ProfileVisits：衡量主页简介与置顶承接新访客的转化效率。',
    replyWater: (pct: string) => `回复占总曝光 ${pct}`,
    replyWaterHint:
      '按 X 原创内容奖励规则，回复产生的曝光不计入收益；若该比例偏高，说明大量曝光消耗在回复而非主帖上。',
    urlClicksTag: (n: number, pct: string) => `外链 ${formatCount(n, 'zh')} (${pct})`,
    shortVsArticle: (shortViews: string, artViews: string) =>
      `短帖均展 ${shortViews} · 长文均展 ${artViews}`,
    kindTag: { original: '原帖', article: '长文', reply: '回复' },
    noMatch: '当前筛选下没有帖子',
    loadMore: (left: number) => `展开更多（剩 ${left} 条）`,
    colViews: '展',
    colExpand: '展文',
    colProfile: '主页',
    colP2F: '转粉',
    colUrl: '链',
    colBookmark: '藏',
    colShare: '享',
  },
  en: {
    title: 'Content funnel',
    loadFailed: 'Could not load content data',
    retry: 'Retry',
    rangeGroup: 'Time range',
    sortLabel: 'Sort by',
    kindGroup: 'Post type',
    empty: 'Open X Content analytics (90D) to sync 15 metrics',
    emptyHint:
      'Passively captures up to 1,000 posts on device when you open X Content analytics. Never polls in background or uploads.',
    openContent: 'Open X Content analytics (90D)',
    refresh: 'Open X Content page to refresh',
    exportCsv: 'Export 15-metric CSV',
    copyMd: 'Copy MD report',
    copiedMd: 'Copied Markdown report',
    downloadedMd: 'Downloaded Markdown report',
    exportedCsv: (n: number) => `Exported ${n} posts to CSV`,
    updated: (ago: string, n: number) => `${ago} · ${n}`,
    searchPlaceholder: 'Search post text or title',
    resetFilters: 'Reset filters',
    ranges: { '7': '7D', '14': '14D', '30': '30D', '90': '90D', all: 'All' },
    kinds: { all: 'All', original: 'Posts', article: 'Articles', reply: 'Replies' },
    sorts: {
      follows: 'Follows',
      followsPer1k: 'Follows/1K',
      impressions: 'Views',
      profileVisitRate: 'Profile %',
      profileToFollowRate: 'Visit→Follow',
      urlClicks: 'URL clicks',
      bookmarks: 'Bookmarks',
      shares: 'Shares',
      recent: 'Latest',
    },
    kpiFollows: 'Follows',
    kpiFollowsHint:
      'Direct follows attributed to posts in range; sub-value is follows per 1K views.',
    kpiExpand: 'Expand',
    kpiExpandHint: 'DetailExpands / Impressions: hook strength to open the full post.',
    kpiProfile: 'Profile',
    kpiProfileHint: 'ProfileVisits / Impressions: curiosity about who you are.',
    kpiP2F: 'Visit→Follow',
    kpiP2FHint: 'Follows / ProfileVisits: how well your profile converts visitors.',
    replyWater: (pct: string) => `Replies: ${pct} of views`,
    replyWaterHint: 'Under X Original Content Rewards, reply impressions earn $0.',
    urlClicksTag: (n: number, pct: string) => `Links ${formatCount(n, 'en')} (${pct})`,
    shortVsArticle: (shortViews: string, artViews: string) =>
      `Short avg ${shortViews} · Article avg ${artViews}`,
    kindTag: { original: 'Post', article: 'Article', reply: 'Reply' },
    noMatch: 'No posts match this filter',
    loadMore: (left: number) => `Show more (${left} left)`,
    colViews: 'Views',
    colExpand: 'Exp',
    colProfile: 'Prof',
    colP2F: 'Conv',
    colUrl: 'URL',
    colBookmark: 'Save',
    colShare: 'Share',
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

function fmtPct(rate: number | null, digits = 1): string {
  if (rate === null || !Number.isFinite(rate)) return '—';
  return `${(rate * 100).toFixed(digits)}%`;
}

function shortDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function sortValue(item: StudioContentItem, sort: ContentSort): number {
  const m = item.metrics;
  const f = computeContentFunnel(m);
  switch (sort) {
    case 'follows':
      return m.follows;
    case 'followsPer1k':
      return m.impressions >= 200 ? (f.followsPer1k ?? -1) : -1;
    case 'impressions':
      return m.impressions;
    case 'profileVisitRate':
      return m.impressions >= 200 ? (f.profileVisitRate ?? -1) : -1;
    case 'profileToFollowRate':
      return m.profileVisits >= 10 ? (f.profileToFollowRate ?? -1) : -1;
    case 'urlClicks':
      return m.urlClicks;
    case 'bookmarks':
      return m.bookmarks;
    case 'shares':
      return m.shares;
    case 'recent':
      return item.createdAt;
  }
}

function postHref(handle: string, postId: string): string {
  const h = handle && handle !== STUDIO_DEFAULT_BUCKET ? handle : 'i';
  return `https://x.com/${h}/status/${postId}`;
}

interface StudioContentViewProps {
  language: UiLanguage;
  notify: (message: string | null) => void;
}

export default function StudioContentView({ language, notify }: StudioContentViewProps) {
  const c = COPY[language];
  const [data, setData] = useState<StudioAccountData | null | undefined>(undefined);
  const [loadError, setLoadError] = useState(false);
  const [range, setRange] = useState<ContentRange>('90');
  const [kind, setKind] = useState<ContentKindFilter>('all');
  const [sort, setSort] = useState<ContentSort>('follows');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [now, setNow] = useState(() => Date.now());
  const rootRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);
  const loadGenRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve(
      browser.storage?.local?.get([RANGE_PREF_KEY, KIND_PREF_KEY, SORT_PREF_KEY]),
    )
      .then((stored) => {
        if (!active || !stored) return;
        if (
          typeof stored[RANGE_PREF_KEY] === 'string' &&
          VALID_RANGES.has(stored[RANGE_PREF_KEY])
        ) {
          setRange(stored[RANGE_PREF_KEY] as ContentRange);
        }
        if (typeof stored[KIND_PREF_KEY] === 'string' && VALID_KINDS.has(stored[KIND_PREF_KEY])) {
          setKind(stored[KIND_PREF_KEY] as ContentKindFilter);
        }
        if (typeof stored[SORT_PREF_KEY] === 'string' && VALID_SORTS.has(stored[SORT_PREF_KEY])) {
          setSort(stored[SORT_PREF_KEY] as ContentSort);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const reload = useCallback(() => {
    const gen = ++loadGenRef.current;
    setLoadError(false);
    setData(undefined);
    return getStudioData()
      .then((d) => {
        if (!mountedRef.current || loadGenRef.current !== gen) return;
        setData(d);
        setNow(Date.now());
      })
      .catch(() => {
        if (!mountedRef.current || loadGenRef.current !== gen) return;
        setLoadError(true);
        setData(null);
      });
  }, []);

  useEffect(() => {
    let active = true;
    void getStudioData()
      .then((d) => {
        if (active) {
          setLoadError(false);
          setData(d);
        }
      })
      .catch(() => {
        if (active) {
          setLoadError(true);
          setData(null);
        }
      });
    const unsub = subscribeStudioData((d) => {
      if (active) {
        setLoadError(false);
        setData(d);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const rangedItems = useMemo(() => {
    const all = data?.contentItems ?? [];
    if (range === 'all') return all;
    const cutoff = now - Number(range) * DAY_MS;
    return all.filter((item) => item.createdAt >= cutoff);
  }, [data, range, now]);

  const summary = useMemo(() => summarizeContentMetrics(rangedItems), [rangedItems]);

  const filteredSorted = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const subset = rangedItems.filter((item) => {
      if (kind === 'original' && (item.isReply || item.isArticle)) return false;
      if (kind === 'article' && (item.isReply || !item.isArticle)) return false;
      if (kind === 'reply' && !item.isReply) return false;
      if (q) {
        const textHit = item.text.toLowerCase().includes(q);
        const titleHit = item.articleTitle?.toLowerCase().includes(q) ?? false;
        if (!textHit && !titleHit) return false;
      }
      return true;
    });
    return subset.toSorted(
      (a, b) =>
        sortValue(b, sort) - sortValue(a, sort) || b.metrics.impressions - a.metrics.impressions,
    );
  }, [rangedItems, kind, sort, deferredQuery]);

  const positionPageKey = `${range}|${kind}|${sort}|${deferredQuery.trim().toLowerCase()}`;
  useListPosition({
    storageKey: POSITION_KEY,
    pageKey: positionPageKey,
    rootRef,
    ready: Boolean(data && data.contentItems.length > 0),
    count: shown,
    restoreCount: setShown,
    minCount: PAGE_SIZE,
  });

  if (data === undefined) {
    return (
      <div className="view studio-view">
        <SkeletonList />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="view studio-view">
        <ToneEmptyState
          illustration="offline"
          title={c.loadFailed}
          action={
            <ToneButton variant="secondary" size="sm" onClick={() => void reload()}>
              {c.retry}
            </ToneButton>
          }
        />
      </div>
    );
  }

  const hasContent = Boolean(data && data.contentItems.length > 0);
  const handle = data?.handle ?? STUDIO_DEFAULT_BUCKET;

  function handleExportCsv(): void {
    if (filteredSorted.length === 0) return;
    const csv = studioContentToCsv(filteredSorted, handle);
    const stamp = new Date().toISOString().slice(0, 10);
    const name = handle !== STUDIO_DEFAULT_BUCKET ? handle : 'x-creator';
    downloadTextFile(`feedsieve-studio-${name}-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
    notify(c.exportedCsv(filteredSorted.length));
  }

  async function handleCopyMarkdown(): Promise<void> {
    if (filteredSorted.length === 0) return;
    const md = studioContentToMarkdown(filteredSorted, handle, {
      label: c.ranges[range],
      lang: language,
    });
    try {
      await navigator.clipboard.writeText(md);
      notify(c.copiedMd);
    } catch {
      downloadTextFile(`feedsieve-studio-${Date.now()}.md`, md, 'text/markdown;charset=utf-8');
      notify(c.downloadedMd);
    }
  }

  const hasActiveFilters = query.trim().length > 0 || kind !== 'all' || range !== 'all';
  function resetFilters(): void {
    setQuery('');
    setKind('all');
    setRange('all');
    setShown(PAGE_SIZE);
    savePref(KIND_PREF_KEY, 'all');
    savePref(RANGE_PREF_KEY, 'all');
  }

  return (
    <div className="view studio-view" ref={rootRef}>
      {hasContent || data?.contentUpdatedAt ? (
        <div className="view-bar">
          {data?.contentUpdatedAt ? (
            <span className="view-meta">
              {c.updated(formatAgo(data.contentUpdatedAt, language), data.contentItems.length)}
            </span>
          ) : null}
          <div className="view-tools">
            {hasContent ? (
              <>
                <IconButton
                  icon="download"
                  label={c.exportCsv}
                  disabled={filteredSorted.length === 0}
                  onClick={handleExportCsv}
                />
                <IconButton
                  icon="copy"
                  label={c.copyMd}
                  disabled={filteredSorted.length === 0}
                  onClick={() => void handleCopyMarkdown()}
                />
                <IconButton
                  icon="refresh"
                  label={c.refresh}
                  onClick={() => void openXUrl(CONTENT_URL)}
                />
              </>
            ) : null}
          </div>
        </div>
      ) : null}

      {!hasContent ? (
        <ToneEmptyState
          illustration="studio"
          title={c.empty}
          hint={c.emptyHint}
          action={
            <ToneButton variant="primary" size="sm" onClick={() => void openXUrl(CONTENT_URL)}>
              <span>{c.openContent}</span>
              <AppIcon name="external" size={14} />
            </ToneButton>
          }
        />
      ) : (
        <>
          <div className="studio-filter-row">
            <ToneSegmentedControl
              ariaLabel={c.rangeGroup}
              size="sm"
              value={range}
              onChange={(r) => {
                setRange(r);
                setShown(PAGE_SIZE);
                savePref(RANGE_PREF_KEY, r);
              }}
              items={(['7', '14', '30', '90', 'all'] as const).map((r) => ({
                value: r,
                label: c.ranges[r],
              }))}
            />
            <ToneSelect
              size="sm"
              ariaLabel={c.sortLabel}
              value={sort}
              onValueChange={(next) => {
                setSort(next);
                setShown(PAGE_SIZE);
                savePref(SORT_PREF_KEY, next);
              }}
              options={(Object.keys(c.sorts) as ContentSort[]).map((key) => ({
                value: key,
                label: c.sorts[key],
              }))}
            />
          </div>

          <div className="studio-kpi-grid">
            <ToneCard radius="md" className="studio-kpi">
              <div className="studio-kpi-label">
                <span>{c.kpiFollows}</span>
                <ToneHelpIcon text={c.kpiFollowsHint} />
              </div>
              <div className="studio-kpi-val tone-tabular">
                +{formatCount(summary.totalFollows, language)}
              </div>
              <div className="studio-kpi-sub tone-tabular">
                {summary.funnel.followsPer1k !== null
                  ? `${summary.funnel.followsPer1k.toFixed(2)}/1K`
                  : '—'}
              </div>
            </ToneCard>
            <ToneCard radius="md" className="studio-kpi">
              <div className="studio-kpi-label">
                <span>{c.kpiExpand}</span>
                <ToneHelpIcon text={c.kpiExpandHint} />
              </div>
              <div className="studio-kpi-val tone-tabular">
                {fmtPct(summary.funnel.detailExpandRate)}
              </div>
              <div className="studio-kpi-sub tone-tabular">
                {formatCount(summary.totalDetailExpands, language)}
              </div>
            </ToneCard>
            <ToneCard radius="md" className="studio-kpi">
              <div className="studio-kpi-label">
                <span>{c.kpiProfile}</span>
                <ToneHelpIcon text={c.kpiProfileHint} />
              </div>
              <div className="studio-kpi-val tone-tabular">
                {fmtPct(summary.funnel.profileVisitRate, 2)}
              </div>
              <div className="studio-kpi-sub tone-tabular">
                {formatCount(summary.totalProfileVisits, language)}
              </div>
            </ToneCard>
            <ToneCard radius="md" className="studio-kpi">
              <div className="studio-kpi-label">
                <span>{c.kpiP2F}</span>
                <ToneHelpIcon text={c.kpiP2FHint} />
              </div>
              <div className="studio-kpi-val tone-tabular">
                {fmtPct(summary.funnel.profileToFollowRate)}
              </div>
              <div className="studio-kpi-sub tone-tabular">
                {c.urlClicksTag(summary.totalUrlClicks, fmtPct(summary.funnel.urlClickRate, 2))}
              </div>
            </ToneCard>
          </div>

          <div className="studio-diag-strip">
            {summary.replyImpressionShare !== null && summary.replyImpressionShare > 0 ? (
              <span className="inline-flex items-center gap-1">
                <ToneBadge tone={summary.replyImpressionShare >= 0.2 ? 'warning' : 'neutral'}>
                  {c.replyWater(fmtPct(summary.replyImpressionShare, 0))}
                </ToneBadge>
                <ToneHelpIcon text={c.replyWaterHint} />
              </span>
            ) : null}
            {summary.shortPostAvgViews !== null && summary.articleAvgViews !== null ? (
              <ToneBadge tone="neutral">
                {c.shortVsArticle(
                  formatCount(summary.shortPostAvgViews, language),
                  formatCount(summary.articleAvgViews, language),
                )}
              </ToneBadge>
            ) : null}
          </div>

          <div className="studio-kind-chips" role="group" aria-label={c.kindGroup}>
            {(['all', 'original', 'article', 'reply'] as const).map((k) => {
              const count =
                k === 'all'
                  ? summary.totalPosts
                  : k === 'original'
                    ? summary.originalCount - summary.articleCount
                    : k === 'article'
                      ? summary.articleCount
                      : summary.replyCount;
              if (k === 'article' && count === 0 && kind !== 'article') return null;
              return (
                <ToneButton
                  key={k}
                  variant={kind === k ? 'accent' : 'secondary'}
                  size="xs"
                  pill
                  className={`studio-chip${kind === k ? ' is-active' : ''}`}
                  aria-pressed={kind === k}
                  onClick={() => {
                    setKind(k);
                    setShown(PAGE_SIZE);
                    savePref(KIND_PREF_KEY, k);
                  }}
                >
                  <span>{c.kinds[k]}</span>
                  <span className="studio-chip-count tone-tabular">{count}</span>
                </ToneButton>
              );
            })}
          </div>

          <ToneInput
            size="sm"
            type="search"
            value={query}
            clearable
            onClear={() => {
              setQuery('');
              setShown(PAGE_SIZE);
            }}
            placeholder={c.searchPlaceholder}
            aria-label={c.searchPlaceholder}
            onChange={(event) => {
              setQuery(event.target.value);
              setShown(PAGE_SIZE);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query) {
                event.stopPropagation();
                setQuery('');
                setShown(PAGE_SIZE);
              }
            }}
          />

          {filteredSorted.length === 0 ? (
            <ToneEmptyState
              illustration="search"
              title={c.noMatch}
              action={
                hasActiveFilters ? (
                  <ToneButton variant="secondary" size="xs" onClick={resetFilters}>
                    {c.resetFilters}
                  </ToneButton>
                ) : undefined
              }
            />
          ) : (
            <div className="studio-post-list">
              {filteredSorted.slice(0, shown).map((item) => {
                const m = item.metrics;
                const f = computeContentFunnel(m);
                const itemKind = item.isReply ? 'reply' : item.isArticle ? 'article' : 'original';
                const highlight = (() => {
                  switch (sort) {
                    case 'follows':
                      return `+${formatCount(m.follows, language)}`;
                    case 'followsPer1k':
                      return f.followsPer1k !== null ? `${f.followsPer1k.toFixed(2)}/1K` : '—';
                    case 'impressions':
                      return formatCount(m.impressions, language);
                    case 'profileVisitRate':
                      return fmtPct(f.profileVisitRate, 2);
                    case 'profileToFollowRate':
                      return fmtPct(f.profileToFollowRate, 1);
                    case 'urlClicks':
                      return `${formatCount(m.urlClicks, language)} ${c.colUrl}`;
                    case 'bookmarks':
                      return `${formatCount(m.bookmarks, language)} ${c.colBookmark}`;
                    case 'shares':
                      return `${formatCount(m.shares, language)} ${c.colShare}`;
                    case 'recent':
                      return shortDate(item.createdAt);
                  }
                })();

                return (
                  <ToneCard key={item.postId} radius="md" className="studio-post-card">
                    <div className="studio-post-head">
                      <ToneBadge
                        tone={
                          itemKind === 'article'
                            ? 'accent'
                            : itemKind === 'reply'
                              ? 'neutral'
                              : 'info'
                        }
                        icon={null}
                        className={`studio-kind-badge is-${itemKind}`}
                      >
                        {c.kindTag[itemKind]}
                      </ToneBadge>
                      <span className="studio-post-date tone-tabular">
                        {shortDate(item.createdAt)}
                      </span>
                      <span className="studio-post-highlight tone-tabular">{highlight}</span>
                    </div>
                    <a
                      className="studio-post-text"
                      href={postHref(handle, item.postId)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {item.articleTitle || item.text || '—'}
                    </a>
                    <div className="studio-post-metrics tone-tabular">
                      <span>
                        {c.colViews} {formatCount(m.impressions, language)}
                      </span>
                      <span>
                        {c.colExpand} {fmtPct(f.detailExpandRate, 1)}
                      </span>
                      <span>
                        {c.colProfile} {fmtPct(f.profileVisitRate, 2)}
                      </span>
                      <span>
                        {c.colP2F} {fmtPct(f.profileToFollowRate, 0)}
                      </span>
                      <span>
                        {c.colBookmark} {formatCount(m.bookmarks, language)}
                      </span>
                      <span>
                        {c.colShare} {formatCount(m.shares, language)}
                      </span>
                      {m.urlClicks > 0 ? (
                        <span>
                          {c.colUrl} {formatCount(m.urlClicks, language)}
                        </span>
                      ) : null}
                    </div>
                  </ToneCard>
                );
              })}
              {filteredSorted.length > shown ? (
                <ToneButton
                  variant="secondary"
                  size="sm"
                  className="studio-load-more w-full"
                  onClick={() => setShown((prev) => prev + PAGE_SIZE)}
                >
                  {c.loadMore(filteredSorted.length - shown)}
                </ToneButton>
              ) : null}
            </div>
          )}
        </>
      )}
    </div>
  );
}
