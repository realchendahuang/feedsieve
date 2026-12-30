import { categoryLabel } from '@feedsieve/shared';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  RefreshCw,
  Search,
} from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BlacklistPageData,
  BlacklistSortDir,
  BlacklistSortKey,
  RosterBlacklistEntry,
} from '../../../roster';
import { ToneBadge, ToneSpinner } from '../../components/ui/badge';
import { ToneButton } from '../../components/ui/button';
import { ToneCopyButton } from '../../components/ui/copy-button';
import { ToneEmptyState } from '../../components/ui/empty-state';
import { ToneInput } from '../../components/ui/input';
import {
  ToneTable,
  ToneTableBody,
  ToneTableCell,
  ToneTableHead,
  ToneTableHeader,
  ToneTableRow,
} from '../../components/ui/table';
import { useSearchShortcut } from '../../lib/use-search-shortcut';
import { GITHUB_URL } from '../../site';
import { cn } from './../../lib/utils';
import { HandleLink, fmtDate } from './lists-common';

export interface BlacklistQueryState {
  query: string;
  page: number;
  sort: BlacklistSortKey;
  dir: BlacklistSortDir;
}

export interface BlacklistServerPaging {
  filteredCount: number;
  page: number;
  pageSize: number;
  sort?: BlacklistSortKey;
  dir?: BlacklistSortDir;
  onFetchPage: (input: {
    page: number;
    query: string;
    sort: BlacklistSortKey;
    dir: BlacklistSortDir;
  }) => Promise<BlacklistPageData | null>;
}

function compareEntries(
  a: RosterBlacklistEntry,
  b: RosterBlacklistEntry,
  sort: BlacklistSortKey,
  dir: BlacklistSortDir,
): number {
  let diff = 0;
  if (sort === 'report_count') diff = a.report_count - b.report_count;
  else if (sort === 'updated_at') diff = a.updated_at.localeCompare(b.updated_at);
  else diff = a.net_votes - b.net_votes;
  if (diff === 0) diff = a.net_votes - b.net_votes;
  if (diff === 0) return a.handle.localeCompare(b.handle);
  return dir === 'asc' ? diff : -diff;
}

/**
 * 黑名单公示面板（Router-free）：
 * 搜索（防抖 + `/` 快捷键）+ 列排序 + 100/页分页（带错误重试与翻页回顶）+ 显式行展开明细。
 * 支持服务端按页拉取（SSR 首屏仅序列化当前页），也兼容直接传入全量 entries 的本地模式。
 */
export function BlacklistPanel({
  entries,
  serverPaging,
  initialQuery = '',
  initialSort,
  initialDir,
  onStateChange,
}: {
  entries: RosterBlacklistEntry[];
  serverPaging?: BlacklistServerPaging;
  initialQuery?: string;
  initialSort?: BlacklistSortKey;
  initialDir?: BlacklistSortDir;
  onStateChange?: (state: BlacklistQueryState) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [page, setPage] = useState(serverPaging?.page ?? 0);
  const [sort, setSort] = useState<BlacklistSortKey>(
    initialSort ?? serverPaging?.sort ?? 'net_votes',
  );
  const [dir, setDir] = useState<BlacklistSortDir>(initialDir ?? serverPaging?.dir ?? 'desc');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [remoteState, setRemoteState] = useState<{
    entries: RosterBlacklistEntry[];
    filteredCount: number;
    page: number;
    pageSize: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const lastRequestRef = useRef<BlacklistQueryState>({
    query: initialQuery,
    page: serverPaging?.page ?? 0,
    sort: initialSort ?? serverPaging?.sort ?? 'net_votes',
    dir: initialDir ?? serverPaging?.dir ?? 'desc',
  });
  const reqIdRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const PAGE_SIZE = serverPaging?.pageSize ?? 100;

  useSearchShortcut(searchRef);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const syncUrl = (next: BlacklistQueryState) => {
    onStateChange?.(next);
  };

  const fetchServerPage = (
    nextPage: number,
    nextQuery: string,
    nextSort: BlacklistSortKey,
    nextDir: BlacklistSortDir,
    scrollTop = false,
  ) => {
    if (!serverPaging) return;
    const reqId = ++reqIdRef.current;
    lastRequestRef.current = { query: nextQuery, page: nextPage, sort: nextSort, dir: nextDir };
    setLoading(true);
    setFetchError(null);
    void serverPaging
      .onFetchPage({ page: nextPage, query: nextQuery, sort: nextSort, dir: nextDir })
      .then((result) => {
        if (reqId !== reqIdRef.current) return;
        if (!result) {
          setFetchError('名单快照暂不可用，请重试。');
          return;
        }
        setRemoteState({
          entries: result.entries,
          filteredCount: result.filtered_count,
          page: result.page,
          pageSize: result.page_size,
        });
        setPage(result.page);
        syncUrl({ query: nextQuery, page: result.page, sort: nextSort, dir: nextDir });
        if (scrollTop) {
          topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      })
      .catch(() => {
        if (reqId !== reqIdRef.current) return;
        setFetchError('加载失败，请检查网络后重试。');
      })
      .finally(() => {
        if (reqId === reqIdRef.current) setLoading(false);
      });
  };

  const sorted = useMemo(
    () => (serverPaging ? entries : entries.toSorted((a, b) => compareEntries(a, b, sort, dir))),
    [entries, serverPaging, sort, dir],
  );
  const filtered = useMemo(() => {
    if (serverPaging) return remoteState?.entries ?? entries;
    const q = query.trim().toLowerCase().replace(/^@/, '');
    return q ? sorted.filter((e) => e.handle.toLowerCase().includes(q)) : sorted;
  }, [sorted, query, serverPaging, remoteState, entries]);

  const totalFiltered = serverPaging
    ? (remoteState?.filteredCount ?? serverPaging.filteredCount)
    : filtered.length;
  const effectivePageSize = serverPaging ? (remoteState?.pageSize ?? PAGE_SIZE) : PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(totalFiltered / effectivePageSize));
  const safePage = serverPaging
    ? Math.min(remoteState?.page ?? page, pages - 1)
    : Math.min(page, pages - 1);
  const rows = serverPaging
    ? filtered
    : filtered.slice(safePage * effectivePageSize, (safePage + 1) * effectivePageSize);

  const handleQueryChange = (nextQuery: string) => {
    setQuery(nextQuery);
    setPage(0);
    if (!serverPaging) {
      syncUrl({ query: nextQuery, page: 0, sort, dir });
      return;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (nextQuery === '') {
      fetchServerPage(0, '', sort, dir);
      return;
    }
    debounceRef.current = setTimeout(() => {
      fetchServerPage(0, nextQuery, sort, dir);
    }, 200);
  };

  const handleSort = (column: BlacklistSortKey) => {
    const nextDir: BlacklistSortDir = sort === column ? (dir === 'desc' ? 'asc' : 'desc') : 'desc';
    setSort(column);
    setDir(nextDir);
    setPage(0);
    if (serverPaging) {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      fetchServerPage(0, query, column, nextDir);
    } else {
      syncUrl({ query, page: 0, sort: column, dir: nextDir });
    }
  };

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    if (serverPaging) {
      fetchServerPage(nextPage, query, sort, dir, true);
    } else {
      syncUrl({ query, page: nextPage, sort, dir });
      topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const retryLastFetch = () => {
    const last = lastRequestRef.current;
    fetchServerPage(last.page, last.query, last.sort, last.dir);
  };

  const toggleRow = (handle: string) => {
    setOpen((prev) => ({ ...prev, [handle]: !prev[handle] }));
  };

  const hasQuery = query.trim().length > 0;

  return (
    <div ref={topRef} className="scroll-mt-24">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="tone-tabular flex items-center gap-2 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
          <span>{hasQuery ? `匹配 ${totalFiltered} 条` : `共 ${totalFiltered} 条`}</span>
          {loading && <ToneSpinner size="xs" label="加载名单中" />}
        </div>
        <ToneInput
          ref={searchRef}
          type="search"
          size="sm"
          value={query}
          onChange={(e) => handleQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query) {
              e.preventDefault();
              handleQueryChange('');
            }
          }}
          clearable
          onClear={() => handleQueryChange('')}
          leadingIcon={
            <Search className="size-3.5" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
          }
          placeholder="搜账号（按 / 聚焦）"
          aria-label="搜索黑名单账号"
          id="blacklist-search"
          wrapperClassName="w-full sm:w-64"
        />
      </div>

      {fetchError && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] px-3.5 py-2.5 text-[length:var(--tone-text-sm)] [corner-shape:var(--tone-corner-shape)]"
        >
          <span className="inline-flex items-center gap-2 font-medium text-[var(--tone-danger-ink)]">
            <AlertCircle
              className="size-4 shrink-0"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
            <span>{fetchError}</span>
          </span>
          <ToneButton variant="secondary" size="xs" loading={loading} onClick={retryLastFetch}>
            <RefreshCw
              className="size-3.5"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
            重试
          </ToneButton>
        </div>
      )}

      <ToneTable
        id="blacklist-table"
        wrapperClassName={cn(
          'transition-opacity duration-[var(--tone-dur-control)]',
          loading && 'opacity-60',
        )}
      >
        <ToneTableHeader>
          <ToneTableRow className="hover:bg-transparent">
            <ToneTableHead>账号</ToneTableHead>
            <ToneTableHead>分类</ToneTableHead>
            <ToneTableHead>来源</ToneTableHead>
            <ToneTableHead
              className="text-right"
              sortable
              sortDirection={sort === 'report_count' ? dir : false}
              onSort={() => handleSort('report_count')}
            >
              拉黑
            </ToneTableHead>
            <ToneTableHead className="text-right">抢救</ToneTableHead>
            <ToneTableHead
              className="text-right"
              sortable
              sortDirection={sort === 'net_votes' ? dir : false}
              onSort={() => handleSort('net_votes')}
            >
              净票
            </ToneTableHead>
            <ToneTableHead
              sortable
              sortDirection={sort === 'updated_at' ? dir : false}
              onSort={() => handleSort('updated_at')}
            >
              更新
            </ToneTableHead>
          </ToneTableRow>
        </ToneTableHeader>
        <ToneTableBody>
          {rows.map((entry) => {
            const expandable = Boolean(
              entry.maintainer_note ||
              entry.aliases?.length ||
              entry.evidence_post_ids?.length ||
              entry.domains?.length,
            );
            const isOpen = Boolean(open[entry.handle]) && expandable;

            return (
              <Fragment key={entry.handle}>
                <ToneTableRow
                  interactive={expandable}
                  onClick={(e) => {
                    const target = e.target as HTMLElement;
                    if (target.closest('a, button')) return;
                    if (!expandable) return;
                    toggleRow(entry.handle);
                  }}
                >
                  <ToneTableCell>
                    <div className="group/cell flex items-center gap-1.5">
                      {expandable ? (
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          aria-label={
                            isOpen ? `收起 @${entry.handle} 详情` : `展开 @${entry.handle} 详情`
                          }
                          onClick={() => toggleRow(entry.handle)}
                          className="tone-focus inline-flex size-5 min-h-0 shrink-0 cursor-pointer items-center justify-center rounded-[var(--tone-radius-sm)] border-0 bg-transparent p-0 text-[var(--tone-ink-muted)] shadow-none transition-colors duration-[var(--tone-dur-micro)] hover:bg-[var(--tone-bg-active)] hover:text-[var(--tone-ink)]"
                        >
                          <ChevronRight
                            className={cn(
                              'size-3.5 transition-transform duration-[var(--tone-dur-control)] ease-[var(--tone-ease-out)] motion-reduce:transition-none',
                              isOpen && 'rotate-90',
                            )}
                            strokeWidth={1.5}
                            absoluteStrokeWidth
                            aria-hidden="true"
                          />
                        </button>
                      ) : (
                        <span className="inline-block size-5 shrink-0" aria-hidden="true" />
                      )}
                      <HandleLink handle={entry.handle} />
                      <ToneCopyButton
                        value={`@${entry.handle}`}
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`复制 @${entry.handle}`}
                        title="复制 handle"
                        toastMessage={`已复制 @${entry.handle}`}
                        className="opacity-0 transition-opacity duration-[var(--tone-dur-micro)] group-hover/cell:opacity-100 focus-visible:opacity-100"
                      />
                    </div>
                  </ToneTableCell>
                  <ToneTableCell className="whitespace-nowrap text-[var(--tone-ink-secondary)]">
                    {categoryLabel(entry.category)}
                  </ToneTableCell>
                  <ToneTableCell>
                    <div className="flex flex-wrap items-center gap-1">
                      {entry.sources.map((src) => (
                        <ToneBadge key={src} tone="neutral" size="sm">
                          {src === 'maintainer' ? '维护者' : '社区'}
                        </ToneBadge>
                      ))}
                    </div>
                  </ToneTableCell>
                  <ToneTableCell className="tone-tabular text-right text-[var(--tone-ink-secondary)]">
                    {entry.report_count}
                  </ToneTableCell>
                  <ToneTableCell className="tone-tabular text-right text-[var(--tone-ink-secondary)]">
                    {entry.rescue_count}
                  </ToneTableCell>
                  <ToneTableCell className="tone-tabular text-right font-medium text-[var(--tone-ink)]">
                    {entry.net_votes}
                  </ToneTableCell>
                  <ToneTableCell className="tone-tabular whitespace-nowrap text-[var(--tone-ink-muted)]">
                    {fmtDate(entry.updated_at)}
                  </ToneTableCell>
                </ToneTableRow>
                {isOpen && (
                  <ToneTableRow className="bg-[var(--tone-bg-subtle)] hover:bg-[var(--tone-bg-subtle)]">
                    <ToneTableCell colSpan={7} className="px-4 py-3.5">
                      <div className="tone-expand-enter space-y-1.5 pl-6 text-[length:var(--tone-text-sm)]">
                        {entry.maintainer_note ? (
                          <DetailLine label="备注说明" value={entry.maintainer_note} />
                        ) : null}
                        {entry.evidence_post_ids?.length ? (
                          <DetailLine label="证据帖">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              {entry.evidence_post_ids.map((id) => (
                                <a
                                  key={id}
                                  href={`https://x.com/i/web/status/${encodeURIComponent(id)}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="tone-focus inline-flex items-center gap-1 rounded-[var(--tone-radius-sm)] font-mono text-[length:var(--tone-text-xs)] text-[var(--tone-ink)] underline-offset-4 hover:underline"
                                >
                                  <span>{id}</span>
                                  <ExternalLink
                                    className="size-3 text-[var(--tone-ink-muted)]"
                                    strokeWidth={1.5}
                                    absoluteStrokeWidth
                                    aria-hidden="true"
                                  />
                                </a>
                              ))}
                            </div>
                          </DetailLine>
                        ) : null}
                        {entry.domains?.length ? (
                          <DetailLine label="外链" value={entry.domains.join(' · ')} />
                        ) : null}
                        {entry.aliases?.length ? (
                          <DetailLine label="历史名" value={entry.aliases.join(' · ')} />
                        ) : null}
                        <div className="flex flex-wrap items-center gap-3 pt-1 text-[length:var(--tone-text-xs)]">
                          <a
                            href={`${GITHUB_URL}/issues`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="tone-focus rounded-[var(--tone-radius-sm)] font-medium text-[var(--tone-ink-secondary)] no-underline underline-offset-4 transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)] hover:underline"
                          >
                            认为误标？在 GitHub 反馈 →
                          </a>
                        </div>
                      </div>
                    </ToneTableCell>
                  </ToneTableRow>
                )}
              </Fragment>
            );
          })}
          {totalFiltered === 0 && (
            <ToneTableRow className="hover:bg-transparent">
              <ToneTableCell colSpan={7} className="p-0">
                <ToneEmptyState
                  variant={hasQuery ? 'search' : 'shield'}
                  compact
                  title={hasQuery ? `没有匹配「${query.trim()}」的账号` : '暂无黑名单记录'}
                  description={
                    hasQuery
                      ? '该账号未在黑名单公示中，可清空搜索或提交相关申请。'
                      : '当前黑名单快照为空或尚未同步，可重试加载或浏览其他名单。'
                  }
                  action={
                    hasQuery ? (
                      <ToneButton
                        variant="secondary"
                        size="sm"
                        onClick={() => handleQueryChange('')}
                      >
                        清空搜索
                      </ToneButton>
                    ) : serverPaging ? (
                      <ToneButton
                        variant="secondary"
                        size="sm"
                        loading={loading}
                        onClick={retryLastFetch}
                      >
                        重新加载
                      </ToneButton>
                    ) : (
                      <ToneButton
                        variant="secondary"
                        size="sm"
                        render={<a href="/lists/whitelist" />}
                      >
                        查看白名单
                      </ToneButton>
                    )
                  }
                  secondaryAction={
                    hasQuery ? (
                      <ToneButton
                        variant="ghost"
                        size="sm"
                        render={
                          <a
                            href={`${GITHUB_URL}/issues`}
                            target="_blank"
                            rel="noopener noreferrer"
                          />
                        }
                      >
                        在 GitHub 反馈误标
                      </ToneButton>
                    ) : (
                      <ToneButton variant="ghost" size="sm" render={<a href="/lists/keywords" />}>
                        浏览开源词库
                      </ToneButton>
                    )
                  }
                />
              </ToneTableCell>
            </ToneTableRow>
          )}
        </ToneTableBody>
      </ToneTable>

      {pages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
          <ToneButton
            variant="secondary"
            size="sm"
            disabled={safePage <= 0 || loading}
            onClick={() => handlePageChange(safePage - 1)}
          >
            <ChevronLeft
              className="size-3.5"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
            上一页
          </ToneButton>
          <span className="tone-tabular whitespace-nowrap">
            第 {safePage + 1} / {pages} 页 · {totalFiltered} 条
          </span>
          <ToneButton
            variant="secondary"
            size="sm"
            disabled={safePage >= pages - 1 || loading}
            onClick={() => handlePageChange(safePage + 1)}
          >
            下一页
            <ChevronRight
              className="size-3.5"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
          </ToneButton>
        </div>
      )}
    </div>
  );
}

function DetailLine({
  label,
  value,
  children,
}: {
  label: string;
  value?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 py-0.5">
      <span className="w-20 shrink-0 font-medium text-[var(--tone-ink-muted)]">{label}</span>
      <span className="min-w-0 flex-1 break-all text-[var(--tone-ink-secondary)]">
        {value ?? children}
      </span>
    </div>
  );
}
