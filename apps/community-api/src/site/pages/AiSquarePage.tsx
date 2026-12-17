import { categoryLabel } from '@feedsieve/shared';
import { Link } from '@tanstack/react-router';
import { ExternalLink, Search, ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AiSquareAudit, AiSquareData, AiSquareEntry } from '@/ai-accounts/square';
import { StoreLinks } from '@/site/components/InstallButtons';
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
import { cn, initialOf } from '@/site/lib/utils';
import { ListPageHeader } from '@/site/pages/lists/lists-common';
import { GITHUB_URL, xProfileUrl } from '@/site/site';

const PAGE_SIZE = 24;

type FilterKey = 'all' | 'ai' | 'suspect' | 'audit' | 'listed';

const SORTS = [
  { value: 'default', label: '名单优先' },
  { value: 'score', label: '分数高到低' },
  { value: 'recent', label: '最近判定' },
] as const;
type SortKey = (typeof SORTS)[number]['value'];

const pad = (n: number) => String(n).padStart(2, '0');

/** 判定时间等展示用：按 UTC 固定格式，避免 SSR 与浏览器时区不同造成水合不一致。 */
function dayString(sec: number | null | undefined): string {
  if (sec == null) return '—';
  const d = new Date(sec * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** 相对时间只相对数据生成时刻算（服务器给定），同样保证 SSR/客户端一致。 */
function agoString(sec: number | null | undefined, nowSec: number): string {
  if (sec == null) return '—';
  const diff = Math.max(0, nowSec - sec);
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.round(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.round(diff / 3600)} 小时前`;
  if (diff < 86400 * 30) return `${Math.round(diff / 86400)} 天前`;
  return dayString(sec);
}

function fmtGap(sec: number | null | undefined): string {
  if (sec == null) return '—';
  if (sec < 60) return `${Math.max(1, Math.round(sec))} 秒`;
  if (sec < 3600) return `${Math.round(sec / 60)} 分钟`;
  if (sec < 86400) return `${(sec / 3600).toFixed(sec < 36000 ? 1 : 0)} 小时`;
  return `${Math.round(sec / 86400)} 天`;
}

function fmtPct(value: number | null | undefined): string {
  return value == null ? '—' : `${Math.round(value * 100)}%`;
}

/** 复制内容的唯一来源：每行一个 @handle（导出给单测断言口径） */
export function handlesToClipboard(handles: readonly string[]): string {
  return handles.map((handle) => `@${handle}`).join('\n');
}

function avatarUrlOf(entry: AiSquareEntry): string | null {
  return entry.avatarUrl?.replace(/_(normal|bigger|mini|x96)(\.[a-z]+)$/i, '_200x200$2') ?? null;
}

/**
 * AI 号广场（/ai）：可公示的 AI / 疑似 AI 账号聚合。
 * 数据与排序由 SSR loader 给出（listAiSquare 已按 listed → score → handle 排好），
 * 本页只做客户端筛选 / 搜索 / 显式排序与渐进展开。文案克制：说明收进 ! 悬浮。
 */
export function AiSquarePage({ data }: { data: AiSquareData | null }) {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('default');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const handleFilterChange = (next: FilterKey) => {
    setFilter(next);
    setVisibleCount(PAGE_SIZE);
  };

  const handleQueryChange = (next: string) => {
    setQuery(next);
    setVisibleCount(PAGE_SIZE);
  };

  const handleSortChange = (next: SortKey) => {
    setSort(next);
    setVisibleCount(PAGE_SIZE);
  };

  const resetFilters = () => {
    setQuery('');
    setFilter('all');
    setVisibleCount(PAGE_SIZE);
  };

  const rows = useMemo(() => {
    if (!data) return [];
    let list = data.entries;
    if (filter === 'ai') list = list.filter((e) => e.kind === 'ai' && e.origin !== 'maintainer');
    else if (filter === 'suspect') list = list.filter((e) => e.kind === 'suspect');
    else if (filter === 'audit') list = list.filter((e) => e.audit != null);
    else if (filter === 'listed') list = list.filter((e) => e.listed);
    const q = query.trim().toLowerCase().replace(/^@/, '');
    if (q) {
      list = list.filter(
        (e) => e.handle.includes(q) || (e.displayName ?? '').toLowerCase().includes(q),
      );
    }
    if (sort === 'score') list = list.toSorted((a, b) => (b.score ?? -1) - (a.score ?? -1));
    else if (sort === 'recent')
      list = list.toSorted((a, b) => (b.judgedAt ?? 0) - (a.judgedAt ?? 0));
    return list;
  }, [data, filter, query, sort]);

  const visibleRows = useMemo(() => rows.slice(0, visibleCount), [rows, visibleCount]);
  const remaining = Math.max(0, rows.length - visibleRows.length);

  const counts = data?.counts;
  const now = data?.generatedAt ?? 0;

  const filterOptions = useMemo<ReadonlyArray<ToneSegmentedOption<FilterKey>>>(
    () => [
      { value: 'all', label: '全部', count: counts?.all ?? 0 },
      { value: 'ai', label: 'AI 号', count: counts?.ai ?? 0 },
      { value: 'suspect', label: '疑似 AI', count: counts?.suspect ?? 0 },
      { value: 'audit', label: '维护者审计', count: counts?.audit ?? 0 },
      { value: 'listed', label: '已进名单', count: counts?.listed ?? 0 },
    ],
    [counts],
  );

  return (
    <div className="mx-auto max-w-[1120px] px-[var(--tone-page-px)] pt-8 pb-16">
      <ListPageHeader
        title="AI 号广场"
        help={
          <HelpIcon ariaLabel="AI 号广场说明">
            收录社区投票、模型判定与维护者审计收录的 AI / 疑似 AI 账号，按公共名单与分数排序。
            <br />
            内容来自这些账号的公开回复与维护者审计说明，仅供「是否值得屏蔽」参考，不构成事实认定；误判可申诉。
            <br />
            <a
              href={`${GITHUB_URL}/blob/main/DISCLAIMER.md`}
              target="_blank"
              rel="noopener noreferrer"
              className="tone-focus mt-1 inline-block rounded-[var(--tone-radius-sm)] font-medium text-[var(--tone-ink)] underline underline-offset-4"
            >
              完整免责声明 →
            </a>
          </HelpIcon>
        }
      />

      {!data ? (
        <ToneCard variant="default" className="mt-6">
          <ToneEmptyState title="广场数据加载失败" description="请稍后刷新页面重试。" />
        </ToneCard>
      ) : (
        <>
          <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <ToneSegmentedControl
              options={filterOptions}
              value={filter}
              onChange={handleFilterChange}
              size="sm"
              ariaLabel="筛选账号"
            />
            <div className="flex flex-wrap items-center gap-2">
              <ToneInput
                type="text"
                inputMode="search"
                size="sm"
                value={query}
                onChange={(e) => handleQueryChange(e.target.value)}
                onClear={() => handleQueryChange('')}
                clearable
                placeholder="搜账号"
                aria-label="搜索账号"
                leadingIcon={
                  <Search
                    className="size-3.5"
                    strokeWidth={1.5}
                    absoluteStrokeWidth
                    aria-hidden="true"
                  />
                }
                wrapperClassName="w-full sm:w-52"
              />
              <ToneSelect
                size="sm"
                value={sort}
                onChange={(e) => handleSortChange(e.target.value as SortKey)}
                aria-label="排序"
                options={SORTS}
                wrapperClassName="w-auto min-w-[126px]"
              />
              <ToneCopyButton
                value={() => handlesToClipboard(rows.map((entry) => entry.handle))}
                label={`复制全部（${rows.length}）`}
                copiedLabel={`已复制 ${rows.length} 个`}
                toastMessage={`已复制 ${rows.length} 个 handle`}
                disabled={rows.length === 0}
                variant="secondary"
                size="sm"
              />
            </div>
          </div>

          {data.entries.length === 0 ? (
            <ToneCard variant="default" className="mt-6">
              <ToneEmptyState
                title="广场暂时没有可公示的账号"
                description="装上福滤娃，测一个你怀疑的账号，社区确认后会出现在这里。"
              />
            </ToneCard>
          ) : rows.length === 0 ? (
            <ToneCard variant="default" className="mt-6">
              <ToneEmptyState
                title="没有匹配的账号"
                description="试试更换筛选分类或清空搜索关键词。"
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
                {visibleRows.map((entry) => (
                  <SquareCard key={entry.handle} entry={entry} now={now} />
                ))}
              </div>

              {remaining > 0 ? (
                <div className="mt-8 flex flex-col items-center justify-center gap-3 border-t border-[var(--tone-border-subtle)] pt-6 sm:flex-row">
                  <span className="tone-tabular text-[length:var(--tone-text-sm)] whitespace-nowrap text-[var(--tone-ink-muted)]">
                    已展示 {visibleRows.length} / {rows.length} 个账号
                  </span>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <ToneButton
                      variant="secondary"
                      size="sm"
                      onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                    >
                      加载更多（剩余 {remaining} 个）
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
                  已展示全部 {rows.length} 个账号
                </div>
              ) : null}
            </>
          )}

          <footer className="mt-10 flex flex-col gap-2 border-t border-[var(--tone-border-subtle)] pt-5 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)] sm:flex-row sm:items-center sm:justify-between">
            <div>
              内容来自被判定账号的公开回复或维护者的公开审计，仅供「是否值得屏蔽」参考，不构成事实认定。
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-4">
              <Link
                to="/lists/apply"
                className="tone-focus rounded-[var(--tone-radius-sm)] font-medium text-[var(--tone-ink)] no-underline underline-offset-4 hover:underline"
              >
                误判申诉 →
              </Link>
              <StoreLinks label="装扩展自动折叠" />
            </div>
          </footer>
        </>
      )}
    </div>
  );
}

/** 维护者审计说明：分类 + 公开理由 + 证据帖。合并到模型条目上时用 compact 形态。 */
function AuditInfo({ audit, compact = false }: { audit: AiSquareAudit; compact?: boolean }) {
  const evidence = audit.evidencePostIds[0];
  return (
    <div className="rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-subtle)] px-3 py-2.5 [corner-shape:var(--tone-corner-shape)]">
      <div className="flex flex-wrap items-center gap-1.5">
        <ToneBadge
          tone="accent"
          size="sm"
          className="border-0 bg-transparent px-0 py-0"
          icon={
            <ShieldCheck
              className="size-3"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
          }
        >
          维护者审计
        </ToneBadge>
        <span aria-hidden="true" className="text-[var(--tone-ink-faint)]">
          ·
        </span>
        <span className="text-[length:var(--tone-text-xs)] font-medium text-[var(--tone-ink-secondary)]">
          {categoryLabel(audit.category)}
        </span>
      </div>
      <p
        className={cn(
          'mt-2 text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]',
          compact ? 'line-clamp-2' : 'line-clamp-3',
        )}
      >
        {audit.note}
      </p>
      {evidence ? (
        <a
          href={`https://x.com/i/status/${evidence}`}
          target="_blank"
          rel="noopener noreferrer"
          className="tone-focus mt-1.5 inline-flex items-center gap-1 rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-xs)] font-medium text-[var(--tone-ink)] no-underline underline-offset-4 hover:underline"
        >
          查看证据帖
          <ExternalLink
            className="size-3"
            strokeWidth={1.5}
            absoluteStrokeWidth
            aria-hidden="true"
          />
        </a>
      ) : null}
    </div>
  );
}

function SquareCard({ entry, now }: { entry: AiSquareEntry; now: number }) {
  const name = entry.displayName || `@${entry.handle}`;
  const avatar = avatarUrlOf(entry);
  // 与 flavorOf 同口径：百分比按 5 取整，避免同一账号各页数字不一致
  const percent = entry.score == null ? null : Math.round((entry.score * 100) / 5) * 5;
  const rhythm = entry.rhythm;
  const latest = entry.samples[0];
  const latestLong = latest ? Array.from(latest.text).length >= 120 : false;

  return (
    <article className="h-full">
      <ToneCard variant="default" radius="lg" className="flex h-full flex-col">
        <ToneCardHeader className="items-start gap-3 px-5 pt-5">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            {avatar ? (
              <img
                src={avatar}
                alt=""
                loading="lazy"
                className="size-10 shrink-0 rounded-full object-cover ring-1 ring-[var(--tone-border)]"
              />
            ) : (
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--tone-bg-subtle)] text-[length:var(--tone-text-base)] font-medium text-[var(--tone-ink)] ring-1 ring-[var(--tone-border)]">
                {initialOf(name)}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <Link
                  to="/ai/$handle"
                  params={{ handle: entry.handle }}
                  className="tone-focus truncate rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)] no-underline underline-offset-4 hover:underline"
                >
                  {name}
                </Link>
                {entry.blueVerified ? (
                  <span className="shrink-0 text-[length:var(--tone-text-xs)] whitespace-nowrap text-[var(--tone-ink-muted)]">
                    蓝V
                  </span>
                ) : null}
              </div>
              <a
                href={xProfileUrl(entry.handle)}
                target="_blank"
                rel="noopener noreferrer"
                className="tone-focus inline-flex max-w-full items-center gap-1 truncate rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)]"
              >
                <span className="truncate">@{entry.handle}</span>
                <ExternalLink
                  className="size-3 shrink-0"
                  strokeWidth={1.5}
                  absoluteStrokeWidth
                  aria-hidden="true"
                />
              </a>
            </div>
          </div>

          {entry.origin === 'maintainer' ? (
            <ToneBadge
              tone="accent"
              size="sm"
              className="border-0 bg-transparent px-0 py-0"
              icon={
                <ShieldCheck
                  className="size-3"
                  strokeWidth={1.5}
                  absoluteStrokeWidth
                  aria-hidden="true"
                />
              }
            >
              维护者审计
            </ToneBadge>
          ) : entry.kind === 'ai' ? (
            <ToneBadge tone="error" size="sm">
              AI 号
            </ToneBadge>
          ) : (
            <ToneBadge tone="warning" size="sm">
              疑似 AI
            </ToneBadge>
          )}
        </ToneCardHeader>

        <ToneCardContent className="flex flex-1 flex-col gap-3 px-5 py-4">
          {percent != null ? (
            <div className="flex items-baseline gap-1.5">
              <span
                className={cn(
                  'tone-tabular text-[28px] leading-none font-semibold tracking-tight',
                  entry.kind === 'ai'
                    ? 'text-[var(--tone-danger-ink)]'
                    : 'text-[var(--tone-warning-ink)]',
                )}
              >
                {percent}
              </span>
              <span
                className={cn(
                  'text-[length:var(--tone-text-sm)] font-medium',
                  entry.kind === 'ai'
                    ? 'text-[var(--tone-danger-ink)]'
                    : 'text-[var(--tone-warning-ink)]',
                )}
              >
                %
              </span>
              <span className="ml-0.5 text-[length:var(--tone-text-xs)] whitespace-nowrap text-[var(--tone-ink-muted)]">
                AI 味
              </span>
              {entry.listed ? (
                <ToneBadge tone="neutral" size="sm" className="ml-auto border-0">
                  已进名单
                </ToneBadge>
              ) : null}
            </div>
          ) : entry.origin === 'maintainer' && entry.audit ? (
            <AuditInfo audit={entry.audit} />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {entry.listed ? (
                <>
                  <ToneBadge tone="accent" size="sm" className="border-0">
                    社区投票入名单
                  </ToneBadge>
                  <span className="text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                    无模型分数
                  </span>
                </>
              ) : (
                <span className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-muted)]">
                  暂无判定分数
                </span>
              )}
            </div>
          )}

          {entry.audit && percent != null ? <AuditInfo audit={entry.audit} compact /> : null}

          {rhythm ? (
            <div className="flex flex-wrap gap-1.5">
              <MetricChip>中位间隔 {fmtGap(rhythm.medianGap)}</MetricChip>
              <MetricChip>快回复 {fmtPct(rhythm.fast)}</MetricChip>
              <MetricChip>长度变异 {rhythm.cv.toFixed(2)}</MetricChip>
            </div>
          ) : entry.origin === 'maintainer' ? null : (
            <div className="text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
              暂无互动指标
            </div>
          )}

          {latest ? (
            <div className="rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-subtle)] px-3 py-2.5 [corner-shape:var(--tone-corner-shape)]">
              <p className="line-clamp-2 text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                {latest.text}
                {latestLong ? '…' : ''}
              </p>
              <div className="tone-tabular mt-1.5 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                {agoString(latest.postedAt, now)}
                {latest.gapSeconds != null ? ` · 间隔 ${fmtGap(latest.gapSeconds)}` : ''}
              </div>
            </div>
          ) : entry.origin === 'maintainer' ? null : (
            <div className="text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
              暂无回复样本
            </div>
          )}
        </ToneCardContent>

        <ToneCardFooter className="mt-auto justify-between gap-2 px-5 py-3">
          <div className="flex items-center gap-1">
            <ToneButton
              variant="ghost"
              size="xs"
              className="px-2 text-[var(--tone-ink)]"
              render={<Link to="/ai/$handle" params={{ handle: entry.handle }} />}
            >
              详情
            </ToneButton>
            <ToneButton
              variant="ghost"
              size="xs"
              className="px-2 text-[var(--tone-ink-muted)] hover:text-[var(--tone-ink)]"
              render={
                <a href={xProfileUrl(entry.handle)} target="_blank" rel="noopener noreferrer" />
              }
            >
              在 X 上查看
              <ExternalLink
                className="size-3"
                strokeWidth={1.5}
                absoluteStrokeWidth
                aria-hidden="true"
              />
            </ToneButton>
          </div>
          <ToneCopyButton
            value={`@${entry.handle}`}
            variant="ghost"
            size="icon-xs"
            aria-label={`复制 @${entry.handle}`}
            title="复制 handle"
            toastMessage={`已复制 @${entry.handle}`}
          />
        </ToneCardFooter>
      </ToneCard>
    </article>
  );
}

function MetricChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="tone-tabular rounded-[var(--tone-radius-sm)] bg-[var(--tone-bg-subtle)] px-2 py-0.5 text-[length:var(--tone-text-xs)] font-normal whitespace-nowrap text-[var(--tone-ink-secondary)] [corner-shape:var(--tone-corner-shape)]">
      {children}
    </span>
  );
}
