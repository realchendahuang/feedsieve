import { formatCountZh } from '@feedsieve/metrics';
import { ExternalLink, Search } from 'lucide-react';
import { useDeferredValue, useMemo, useRef, useState } from 'react';
import type { LeaderboardCreator, ProfileLeaderboard } from '@/profile-leaderboard';
import { AccountAvatar } from '@/site/components/AccountAvatar';
import { InstallButtons, StoreLinks } from '@/site/components/InstallButtons';
import { HelpIcon } from '@/site/components/SiteHeader';
import { ToneBadge } from '@/site/components/ui/badge';
import { ToneButton } from '@/site/components/ui/button';
import {
  ToneCard,
  ToneCardContent,
  ToneCardFooter,
  ToneCardHeader,
} from '@/site/components/ui/card';
import { ToneCopyButton } from '@/site/components/ui/copy-button';
import { ToneEmptyState } from '@/site/components/ui/empty-state';
import { ToneInput, ToneSelect } from '@/site/components/ui/input';
import { ToneSegmentedControl, type ToneSegmentedOption } from '@/site/components/ui/tabs';
import { useSearchShortcut } from '@/site/lib/use-search-shortcut';
import { cn } from '@/site/lib/utils';
import { ListPageHeader } from '@/site/pages/lists/lists-common';
import { GITHUB_URL, xProfileUrl } from '@/site/site';

const PAGE_SIZE = 24;

export type CreatorsSortKey = 'medianViews' | 'breakout' | 'outlierRate' | 'saveRate';
export type CreatorsLangFilter = 'all' | 'zh' | 'en';

export interface CreatorsQueryState {
  sort: CreatorsSortKey;
  lang: CreatorsLangFilter;
  query: string;
}

const SORT_OPTIONS: ReadonlyArray<ToneSegmentedOption<CreatorsSortKey>> = [
  { value: 'medianViews', label: '中位浏览' },
  { value: 'breakout', label: '破圈力' },
  { value: 'outlierRate', label: '3× 爆款率' },
  { value: 'saveRate', label: '高收藏率' },
];

const LANG_SELECT_OPTIONS = [
  { value: 'all', label: '全部语言' },
  { value: 'zh', label: '中文' },
  { value: 'en', label: '英文' },
] as const;

const pad = (n: number) => String(n).padStart(2, '0');

function formatUtcTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

function formatRelativeDay(postAtMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - postAtMs) / 1000));
  if (diffSec < 3600) return '1 小时内';
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  return `${Math.floor(diffSec / 86400)} 天前`;
}

function formatLangLabel(lang: string | undefined): string | null {
  if (!lang) return null;
  const lower = lang.toLowerCase();
  if (lower === 'zh' || lower.startsWith('zh-')) return '中文';
  if (lower === 'en' || lower.startsWith('en-')) return 'EN';
  if (lower === 'ja') return 'JA';
  return lower.toUpperCase();
}

function formatBreakout(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)}×`;
}

function formatOutlierRate(rate: number): string {
  if (!Number.isFinite(rate)) return '—';
  return `${(rate * 100).toFixed(1)}%`;
}

function formatSaveRate(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate)) return '—';
  return `${(rate * 100).toFixed(2)}%`;
}

/** 创作者语言筛选口径（导出供单测断言）。 */
export function matchesCreatorLang(lang: string | undefined, filter: CreatorsLangFilter): boolean {
  if (filter === 'all') return true;
  if (!lang) return false;
  const lower = lang.toLowerCase();
  if (filter === 'zh') return lower === 'zh' || lower.startsWith('zh-');
  return lower === 'en' || lower.startsWith('en-');
}

function metricValue(creator: LeaderboardCreator, sort: CreatorsSortKey): number | null {
  if (sort === 'medianViews') return creator.medianViews;
  if (sort === 'breakout') return creator.breakout;
  if (sort === 'outlierRate') return creator.outlierRate;
  return creator.saveRate;
}

/**
 * 创作者列表筛选与排序纯函数（导出供单测断言）：
 * - 按语言与搜索词过滤
 * - 按指定维度降序排序，该维度缺失（null）的条目排在末尾，平局按中位浏览与 handle 稳定排序
 */
export function filterAndSortCreators(
  creators: readonly LeaderboardCreator[],
  options: {
    sort: CreatorsSortKey;
    lang: CreatorsLangFilter;
    query: string;
  },
): LeaderboardCreator[] {
  const q = options.query.trim().toLowerCase().replace(/^@/, '');
  const filtered = creators.filter((creator) => {
    if (!matchesCreatorLang(creator.lang, options.lang)) return false;
    if (!q) return true;
    return (
      creator.handle.toLowerCase().includes(q) ||
      (creator.displayName?.toLowerCase().includes(q) ?? false)
    );
  });

  return filtered.toSorted((a, b) => {
    const va = metricValue(a, options.sort);
    const vb = metricValue(b, options.sort);
    if (va === null && vb !== null) return 1;
    if (va !== null && vb === null) return -1;
    if (va !== null && vb !== null && vb !== va) return vb - va;
    if (b.medianViews !== a.medianViews) return b.medianViews - a.medianViews;
    return a.handle.localeCompare(b.handle);
  });
}

/**
 * 高质量创作者发现榜（/creators，Router-free）：
 * 复用 profile-leaderboard.ts / GET /v1/profile-leaderboard 三段式净化预计算数据源。
 */
export function CreatorsPage({
  data,
  initialSort = 'medianViews',
  initialLang = 'all',
  initialQuery = '',
  onStateChange,
  onRetry,
}: {
  data: ProfileLeaderboard | null;
  initialSort?: CreatorsSortKey;
  initialLang?: CreatorsLangFilter;
  initialQuery?: string;
  onStateChange?: (state: CreatorsQueryState) => void;
  onRetry?: () => Promise<void> | void;
}) {
  const [sort, setSort] = useState<CreatorsSortKey>(initialSort);
  const [lang, setLang] = useState<CreatorsLangFilter>(initialLang);
  const [query, setQuery] = useState(initialQuery);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [retrying, setRetrying] = useState(false);
  const deferredQuery = useDeferredValue(query);
  const searchRef = useRef<HTMLInputElement>(null);

  useSearchShortcut(searchRef);

  const handleSortChange = (next: CreatorsSortKey) => {
    setSort(next);
    setVisibleCount(PAGE_SIZE);
    onStateChange?.({ sort: next, lang, query });
  };

  const handleLangChange = (next: CreatorsLangFilter) => {
    setLang(next);
    setVisibleCount(PAGE_SIZE);
    onStateChange?.({ sort, lang: next, query });
  };

  const handleQueryChange = (next: string) => {
    setQuery(next);
    setVisibleCount(PAGE_SIZE);
    onStateChange?.({ sort, lang, query: next });
  };

  const resetFilters = () => {
    setSort('medianViews');
    setLang('all');
    setQuery('');
    setVisibleCount(PAGE_SIZE);
    onStateChange?.({ sort: 'medianViews', lang: 'all', query: '' });
  };

  const handleRetry = async () => {
    setRetrying(true);
    try {
      if (onRetry) await onRetry();
      else window.location.reload();
    } catch {
      window.location.reload();
    } finally {
      setRetrying(false);
    }
  };

  const rows = useMemo(() => {
    if (!data) return [];
    return filterAndSortCreators(data.creators, { sort, lang, query: deferredQuery });
  }, [data, sort, lang, deferredQuery]);

  const visibleRows = useMemo(() => rows.slice(0, visibleCount), [rows, visibleCount]);
  const remaining = Math.max(0, rows.length - visibleRows.length);
  const hasQuery = query.trim().length > 0;

  const headerMeta = data
    ? `近 ${data.window_days} 天 · 收录 ${data.creators.length} 位 · 更新于 ${formatUtcTime(data.generated_at)}`
    : undefined;

  return (
    <div className="mx-auto max-w-[1120px] px-[var(--tone-page-px)] pt-8 pb-16">
      <ListPageHeader
        title="创作者发现"
        meta={headerMeta}
        help={
          <HelpIcon ariaLabel="创作者发现榜说明">
            基于近 30 天公开成熟原创帖（样本 ≥ 10 条）自动统计中位浏览、破圈力、3×
            爆款率与中位收藏率，每 2 小时自动刷新。
            <br />
            已自动剔除互关农场、空流量号、社区黑名单及引流内容。
          </HelpIcon>
        }
      />

      {!data ? (
        <ToneCard variant="default" className="mt-6">
          <ToneEmptyState
            variant="error"
            title="创作者数据加载失败"
            description="请重试或稍后再访问。"
            action={
              <ToneButton variant="primary" size="sm" loading={retrying} onClick={handleRetry}>
                重新加载
              </ToneButton>
            }
            secondaryAction={
              <ToneButton variant="secondary" size="sm" render={<a href="/" />}>
                返回首页
              </ToneButton>
            }
          />
        </ToneCard>
      ) : (
        <>
          <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <ToneSegmentedControl
              options={SORT_OPTIONS}
              value={sort}
              onChange={handleSortChange}
              size="sm"
              ariaLabel="排序维度"
            />
            <div className="flex flex-wrap items-center gap-2">
              <ToneSelect
                size="sm"
                value={lang}
                onChange={(e) => handleLangChange(e.target.value as CreatorsLangFilter)}
                aria-label="语言筛选"
                options={LANG_SELECT_OPTIONS}
                wrapperClassName="w-auto min-w-[112px]"
              />
              <ToneInput
                ref={searchRef}
                type="text"
                inputMode="search"
                size="sm"
                value={query}
                onChange={(e) => handleQueryChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && query) {
                    e.preventDefault();
                    handleQueryChange('');
                  }
                }}
                onClear={() => handleQueryChange('')}
                clearable
                placeholder="搜账号或昵称（按 / 聚焦）"
                aria-label="搜索创作者"
                leadingIcon={
                  <Search
                    className="size-3.5"
                    strokeWidth={1.5}
                    absoluteStrokeWidth
                    aria-hidden="true"
                  />
                }
                wrapperClassName="w-full sm:w-56"
              />
            </div>
          </div>

          {data.creators.length === 0 ? (
            <ToneCard variant="default" className="mt-6">
              <ToneEmptyState
                variant="list"
                title="暂无创作者榜单数据"
                description="安装扩展浏览 X 创作者主页即可参与匿名公开指标汇总。"
              >
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <InstallButtons
                    size="sm"
                    chromeLabel="Chrome 商店安装"
                    firefoxLabel="Firefox 商店安装"
                  />
                </div>
              </ToneEmptyState>
            </ToneCard>
          ) : rows.length === 0 ? (
            <ToneCard variant="default" className="mt-6">
              <ToneEmptyState
                variant="search"
                compact
                title={
                  hasQuery ? `没有匹配「${query.trim()}」的创作者` : '当前语言下暂无收录创作者'
                }
                description="可清空筛选浏览完整创作者发现榜。"
                action={
                  <ToneButton variant="secondary" size="sm" onClick={resetFilters}>
                    清除筛选
                  </ToneButton>
                }
              />
            </ToneCard>
          ) : (
            <>
              <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {visibleRows.map((creator, index) => (
                  <CreatorCard
                    key={creator.handle}
                    creator={creator}
                    rank={index + 1}
                    activeSort={sort}
                    nowMs={data.generated_at}
                  />
                ))}
              </div>

              {remaining > 0 ? (
                <div className="mt-8 flex flex-col items-center justify-center gap-3 border-t border-[var(--tone-border-subtle)] pt-6 sm:flex-row">
                  <span className="tone-tabular text-[length:var(--tone-text-sm)] whitespace-nowrap text-[var(--tone-ink-muted)]">
                    已展示 {visibleRows.length} / {rows.length} 位创作者
                  </span>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <ToneButton
                      variant="secondary"
                      size="sm"
                      onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                    >
                      加载更多（剩余 {remaining} 位）
                    </ToneButton>
                    <ToneButton
                      variant="ghost"
                      size="sm"
                      onClick={() => setVisibleCount(rows.length)}
                    >
                      展开全部
                    </ToneButton>
                  </div>
                </div>
              ) : rows.length > PAGE_SIZE ? (
                <div className="tone-tabular mt-6 text-center text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
                  已展示全部 {rows.length} 位创作者
                </div>
              ) : null}
            </>
          )}

          <footer className="mt-10 flex flex-col gap-2 border-t border-[var(--tone-border-subtle)] pt-5 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)] sm:flex-row sm:items-center sm:justify-between">
            <div>纯公开数据算法自动汇总，不卖推荐、不做担保。</div>
            <div className="flex shrink-0 flex-wrap items-center gap-4">
              <a
                href={`${GITHUB_URL}/issues`}
                target="_blank"
                rel="noopener noreferrer"
                className="tone-focus rounded-[var(--tone-radius-sm)] font-medium text-[var(--tone-ink)] no-underline underline-offset-4 hover:underline"
              >
                GitHub 反馈 / 退出收录 →
              </a>
              <StoreLinks label="安装扩展看完整主页洞察" />
            </div>
          </footer>
        </>
      )}
    </div>
  );
}

function CreatorCard({
  creator,
  rank,
  activeSort,
  nowMs,
}: {
  creator: LeaderboardCreator;
  rank: number;
  activeSort: CreatorsSortKey;
  nowMs: number;
}) {
  const name = creator.displayName || `@${creator.handle}`;
  const langLabel = formatLangLabel(creator.lang);
  const profileHref = xProfileUrl(creator.handle);

  return (
    <article className="h-full">
      <ToneCard
        variant="default"
        radius="lg"
        className="tone-card-interactive flex h-full flex-col hover:border-[var(--tone-border-strong)]"
      >
        <ToneCardHeader className="items-start gap-3 px-5 pt-5">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <AccountAvatar
              url={creator.avatarUrl}
              name={name}
              hdSize="200x200"
              className="size-10"
              fallbackClassName="text-[length:var(--tone-text-base)]"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <a
                  href={profileHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tone-focus truncate rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)] no-underline underline-offset-4 hover:underline"
                >
                  {name}
                </a>
                {langLabel ? (
                  <ToneBadge tone="neutral" size="sm" className="border-0">
                    {langLabel}
                  </ToneBadge>
                ) : null}
              </div>
              <div className="tone-tabular flex items-center gap-1.5 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                <span className="truncate">@{creator.handle}</span>
                {creator.followers != null && creator.followers > 0 ? (
                  <>
                    <span aria-hidden="true" className="text-[var(--tone-ink-faint)]">
                      ·
                    </span>
                    <span className="shrink-0">{formatCountZh(creator.followers)} 粉</span>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          <span
            className={cn(
              'tone-tabular shrink-0 text-[length:var(--tone-text-sm)] font-semibold',
              rank <= 3 ? 'text-[var(--tone-ink)]' : 'text-[var(--tone-ink-muted)]',
            )}
          >
            #{rank}
          </span>
        </ToneCardHeader>

        <ToneCardContent className="flex flex-1 flex-col gap-3 px-5 py-4">
          <div className="grid grid-cols-2 gap-2">
            <MetricCell
              label="中位浏览"
              value={formatCountZh(creator.medianViews)}
              highlighted={activeSort === 'medianViews'}
            />
            <MetricCell
              label="破圈力"
              value={formatBreakout(creator.breakout)}
              highlighted={activeSort === 'breakout'}
            />
            <MetricCell
              label="3× 爆款率"
              value={formatOutlierRate(creator.outlierRate)}
              highlighted={activeSort === 'outlierRate'}
            />
            <MetricCell
              label="收藏率"
              value={formatSaveRate(creator.saveRate)}
              highlighted={activeSort === 'saveRate'}
            />
          </div>

          <div className="tone-tabular flex flex-wrap items-center gap-x-2 gap-y-1 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
            <span>样本 {creator.sample} 帖</span>
            <span aria-hidden="true" className="text-[var(--tone-ink-faint)]">
              ·
            </span>
            <span>中位赞 {formatCountZh(creator.medianLikes)}</span>
            <span aria-hidden="true" className="text-[var(--tone-ink-faint)]">
              ·
            </span>
            <span>最近 {formatRelativeDay(creator.lastPostAt, nowMs)}</span>
          </div>
        </ToneCardContent>

        <ToneCardFooter className="mt-auto justify-between gap-2 px-5 py-3">
          <ToneButton
            variant="ghost"
            size="xs"
            className="px-2 text-[var(--tone-ink)]"
            render={<a href={profileHref} target="_blank" rel="noopener noreferrer" />}
          >
            <span>在 X 查看主页</span>
            <ExternalLink
              className="size-3"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
          </ToneButton>
          <ToneCopyButton
            value={`@${creator.handle}`}
            variant="ghost"
            size="icon-xs"
            aria-label={`复制 @${creator.handle}`}
            title="复制 handle"
            toastMessage={`已复制 @${creator.handle}`}
          />
        </ToneCardFooter>
      </ToneCard>
    </article>
  );
}

function MetricCell({
  label,
  value,
  highlighted,
}: {
  label: string;
  value: string;
  highlighted: boolean;
}) {
  return (
    <div
      className={cn(
        'rounded-[var(--tone-radius-md)] px-3 py-2 [corner-shape:var(--tone-corner-shape)]',
        highlighted ? 'bg-[var(--tone-bg-selected)]' : 'bg-[var(--tone-bg-subtle)]',
      )}
    >
      <div className="text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">{label}</div>
      <div
        className={cn(
          'tone-tabular mt-0.5 text-[length:var(--tone-text-base)] leading-snug',
          highlighted
            ? 'font-semibold text-[var(--tone-ink)]'
            : 'font-medium text-[var(--tone-ink-secondary)]',
        )}
      >
        {value}
      </div>
    </div>
  );
}
