import { categoryLabel } from '@feedsieve/shared';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { BlacklistPageData, RosterBlacklistEntry } from '../../../roster';
import { cn } from './../../lib/utils';
import { HandleLink, fmtDate } from './lists-common';

export interface BlacklistServerPaging {
  filteredCount: number;
  page: number;
  pageSize: number;
  onFetchPage: (input: { page: number; query: string }) => Promise<BlacklistPageData | null>;
}

/**
 * 黑名单公示面板：搜索 + 100/页分页 + 行展开明细（维护者说明 / 证据帖 / 外链 / 历史名）。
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

  return (
    <div>
      <div className="mb-4 flex justify-end">
        <input
          type="search"
          value={query}
          onChange={(e) => handleQueryChange(e.target.value)}
          placeholder="搜账号"
          aria-label="搜索黑名单账号"
          id="blacklist-search"
          className="h-9 w-56 tone-field rounded-full px-4 text-[length:var(--tone-text-caption)]"
        />
      </div>
      <div className={cn('overflow-hidden panel-card transition-opacity', loading && 'opacity-60')}>
        <table className="w-full text-sm" id="blacklist-table">
          <thead>
            <tr className="border-b border-line/70 text-left text-xs text-mist">
              <th className="px-4 py-3 font-semibold">账号</th>
              <th className="px-4 py-3 font-semibold">分类</th>
              <th className="px-4 py-3 font-semibold">来源</th>
              <th className="px-4 py-3 text-right font-semibold">拉黑</th>
              <th className="px-4 py-3 text-right font-semibold">抢救</th>
              <th className="px-4 py-3 text-right font-semibold">净票</th>
              <th className="px-4 py-3 font-semibold">更新</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((entry) => {
              const expandable = !!(
                entry.maintainer_note ||
                entry.aliases?.length ||
                entry.evidence_post_ids?.length ||
                entry.domains?.length
              );
              // key 挂在 fragment 上：行 + 展开行作为一个可调和单元
              return (
                <Fragment key={entry.handle}>
                  <tr
                    onClick={(e) => {
                      const t = e.target as HTMLElement;
                      if (t.closest('a')) return;
                      if (!expandable) return;
                      setOpen((prev) => ({ ...prev, [entry.handle]: !prev[entry.handle] }));
                    }}
                    className={cn(
                      'border-b border-line/40',
                      expandable && 'cursor-pointer hover:bg-wash',
                    )}
                  >
                    <td className="px-4 py-2.5">
                      <HandleLink handle={entry.handle} />
                    </td>
                    <td className="px-4 py-2.5 text-mist">{categoryLabel(entry.category)}</td>
                    <td className="px-4 py-2.5">
                      {entry.sources.map((src) => (
                        <span
                          key={src}
                          className="mr-1 rounded-full bg-soft-surface px-2 py-0.5 text-xs font-medium text-ink"
                        >
                          {src === 'maintainer' ? '维护者' : '社区'}
                        </span>
                      ))}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{entry.report_count}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{entry.rescue_count}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                      {entry.net_votes}
                    </td>
                    <td className="px-4 py-2.5 text-mist tabular-nums">
                      {fmtDate(entry.updated_at)}
                    </td>
                  </tr>
                  {open[entry.handle] && expandable && (
                    <tr className="border-b border-line/40 bg-soft-surface">
                      <td colSpan={7} className="px-4 py-3 text-xs text-mist">
                        <DetailLine label="自述与说明" value={entry.maintainer_note} />
                        {entry.evidence_post_ids?.length ? (
                          <DetailLine label="证据帖">
                            {entry.evidence_post_ids.map((id) => (
                              <a
                                key={id}
                                href={`https://x.com/i/web/status/${encodeURIComponent(id)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mr-3 text-ink underline-offset-4 hover:underline"
                              >
                                {id}
                              </a>
                            ))}
                          </DetailLine>
                        ) : null}
                        {entry.domains?.length ? (
                          <DetailLine label="外链" value={entry.domains.join(' · ')} />
                        ) : null}
                        {entry.aliases?.length ? (
                          <DetailLine label="历史名" value={entry.aliases.join(' · ')} />
                        ) : null}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {totalFiltered === 0 && <p className="px-4 py-10 text-center text-mist">无匹配</p>}
      </div>
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3 text-sm text-mist">
          <button
            type="button"
            disabled={safePage <= 0 || loading}
            onClick={() => handlePageChange(safePage - 1)}
            className="tone-pressable tone-focus cursor-pointer rounded-full border border-[var(--tone-border-strong)] bg-surface px-4 py-1.5 text-[length:var(--tone-text-sm)] font-medium text-ink shadow-[var(--tone-shadow-xs)] transition-colors hover:border-[var(--tone-border-control)] hover:bg-wash disabled:cursor-not-allowed disabled:opacity-45"
          >
            上一页
          </button>
          <span className="tabular-nums">
            第 {safePage + 1} / {pages} 页 · {totalFiltered} 条
          </span>
          <button
            type="button"
            disabled={safePage >= pages - 1 || loading}
            onClick={() => handlePageChange(safePage + 1)}
            className="tone-pressable tone-focus cursor-pointer rounded-full border border-[var(--tone-border-strong)] bg-surface px-4 py-1.5 text-[length:var(--tone-text-sm)] font-medium text-ink shadow-[var(--tone-shadow-xs)] transition-colors hover:border-[var(--tone-border-control)] hover:bg-wash disabled:cursor-not-allowed disabled:opacity-45"
          >
            下一页
          </button>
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
    <div className="flex items-start gap-2 py-0.5">
      <span className="shrink-0 font-semibold text-mist">{label}</span>
      <span className="min-w-0 break-all">{value ?? children}</span>
    </div>
  );
}
