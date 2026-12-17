import { categoryLabel } from '@feedsieve/shared';
import { ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { BlacklistPageData, RosterBlacklistEntry } from '../../../roster';
import { ToneBadge, ToneSpinner } from '../../components/ui/badge';
import { ToneButton } from '../../components/ui/button';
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
import { cn } from './../../lib/utils';
import { HandleLink, fmtDate } from './lists-common';

export interface BlacklistServerPaging {
  filteredCount: number;
  page: number;
  pageSize: number;
  onFetchPage: (input: { page: number; query: string }) => Promise<BlacklistPageData | null>;
}

/**
 * 黑名单公示面板（Router-free）：
 * 搜索 + 100/页分页 + 显式行展开明细（维护者说明 / 证据帖 / 外链 / 历史名）。
 * 支持服务端按页拉取（SSR 首屏仅序列化第 1 页 100 条），也兼容直接传入全量 entries 的本地模式。
 */
export function BlacklistPanel({
  entries,
  serverPaging,
}: {
  entries: RosterBlacklistEntry[];
  serverPaging?: BlacklistServerPaging;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(serverPaging?.page ?? 0);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [remoteState, setRemoteState] = useState<{
    entries: RosterBlacklistEntry[];
    filteredCount: number;
    page: number;
    pageSize: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const reqIdRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const PAGE_SIZE = serverPaging?.pageSize ?? 100;

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const fetchServerPage = (nextPage: number, nextQuery: string) => {
    if (!serverPaging) return;
    const reqId = ++reqIdRef.current;
    setLoading(true);
    void serverPaging
      .onFetchPage({ page: nextPage, query: nextQuery })
      .then((result) => {
        if (reqId !== reqIdRef.current || !result) return;
        setRemoteState({
          entries: result.entries,
          filteredCount: result.filtered_count,
          page: result.page,
          pageSize: result.page_size,
        });
        setPage(result.page);
      })
      .finally(() => {
        if (reqId === reqIdRef.current) setLoading(false);
      });
  };

  const sorted = useMemo(
    () => (serverPaging ? entries : entries.toSorted((a, b) => b.net_votes - a.net_votes)),
    [entries, serverPaging],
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
    if (!serverPaging) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (nextQuery === '') {
      fetchServerPage(0, '');
      return;
    }
    debounceRef.current = setTimeout(() => {
      fetchServerPage(0, nextQuery);
    }, 200);
  };

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    if (serverPaging) {
      fetchServerPage(nextPage, query);
    }
  };

  const toggleRow = (handle: string) => {
    setOpen((prev) => ({ ...prev, [handle]: !prev[handle] }));
  };

  const hasQuery = query.trim().length > 0;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="tone-tabular flex items-center gap-2 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
          <span>{hasQuery ? `匹配 ${totalFiltered} 条` : `共 ${totalFiltered} 条`}</span>
          {loading && <ToneSpinner size="xs" label="加载名单中" />}
        </div>
        <ToneInput
          type="search"
          size="sm"
          value={query}
          onChange={(e) => handleQueryChange(e.target.value)}
          clearable
          onClear={() => handleQueryChange('')}
          leadingIcon={
            <Search className="size-3.5" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
          }
          placeholder="搜账号"
          aria-label="搜索黑名单账号"
          id="blacklist-search"
          wrapperClassName="w-full sm:w-64"
        />
      </div>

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
            <ToneTableHead className="text-right">拉黑</ToneTableHead>
            <ToneTableHead className="text-right">抢救</ToneTableHead>
            <ToneTableHead className="text-right">净票</ToneTableHead>
            <ToneTableHead>更新</ToneTableHead>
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
                    <div className="flex items-center gap-1.5">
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
                          {isOpen ? (
                            <ChevronDown
                              className="size-3.5"
                              strokeWidth={1.5}
                              absoluteStrokeWidth
                              aria-hidden="true"
                            />
                          ) : (
                            <ChevronRight
                              className="size-3.5"
                              strokeWidth={1.5}
                              absoluteStrokeWidth
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      ) : (
                        <span className="inline-block size-5 shrink-0" aria-hidden="true" />
                      )}
                      <HandleLink handle={entry.handle} />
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
                      <div className="space-y-1.5 pl-6 text-[length:var(--tone-text-sm)]">
                        {entry.maintainer_note ? (
                          <DetailLine label="自述与说明" value={entry.maintainer_note} />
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
                                  className="tone-focus rounded-[var(--tone-radius-sm)] font-mono text-[length:var(--tone-text-xs)] text-[var(--tone-ink)] underline-offset-4 hover:underline"
                                >
                                  {id}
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
                  compact
                  title={hasQuery ? '无匹配账号' : '暂无黑名单记录'}
                  description={hasQuery ? '换个关键词试试' : undefined}
                  action={
                    hasQuery ? (
                      <ToneButton
                        variant="secondary"
                        size="sm"
                        onClick={() => handleQueryChange('')}
                      >
                        清空搜索
                      </ToneButton>
                    ) : undefined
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
