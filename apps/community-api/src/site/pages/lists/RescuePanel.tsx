import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useDeferredValue, useMemo, useRef, useState } from 'react';
import type { RosterVerifiedEntry } from '../../../roster';
import { ToneBadge } from '../../components/ui/badge';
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
import { HandleLink, fmtDate } from './lists-common';

export type RescueSortKey = 'net_votes' | 'rescue_count' | 'report_count' | 'updated_at';
export type RescueSortDir = 'desc' | 'asc';

export interface RescueQueryState {
  query: string;
  page: number;
  sort: RescueSortKey;
  dir: RescueSortDir;
}

function compareRescueEntries(
  a: RosterVerifiedEntry,
  b: RosterVerifiedEntry,
  sort: RescueSortKey,
  dir: RescueSortDir,
): number {
  let diff = 0;
  if (sort === 'rescue_count') diff = a.rescue_count - b.rescue_count;
  else if (sort === 'report_count') diff = a.report_count - b.report_count;
  else if (sort === 'updated_at') diff = a.updated_at.localeCompare(b.updated_at);
  else diff = a.net_votes - b.net_votes;
  if (diff === 0) diff = a.net_votes - b.net_votes;
  if (diff === 0) return a.handle.localeCompare(b.handle);
  return dir === 'asc' ? diff : -diff;
}

/**
 * 社区抢救公示面板（Router-free）：
 * 客户端实时搜索（`/` 聚焦）+ 列排序 + 50/页分页（翻页回顶）。
 * 已被维护者迁入推荐白名单的条目打「已入册」标（点击带 `?q=` 直达白名单定位）。
 */
export function RescuePanel({
  verified,
  whitelistHandles,
  initialQuery = '',
  initialPage = 0,
  initialSort = 'net_votes',
  initialDir = 'desc',
  onStateChange,
}: {
  verified: RosterVerifiedEntry[];
  /** 推荐白名单现有 handle（小写），与抢救名单交叉识别已入册条目 */
  whitelistHandles?: ReadonlySet<string>;
  initialQuery?: string;
  initialPage?: number;
  initialSort?: RescueSortKey;
  initialDir?: RescueSortDir;
  onStateChange?: (state: RescueQueryState) => void;
}) {
  const PAGE_SIZE = 50;
  const [query, setQuery] = useState(initialQuery);
  const [page, setPage] = useState(initialPage);
  const [sort, setSort] = useState<RescueSortKey>(initialSort);
  const [dir, setDir] = useState<RescueSortDir>(initialDir);
  const deferredQuery = useDeferredValue(query);
  const searchRef = useRef<HTMLInputElement>(null);
  const topRef = useRef<HTMLElement>(null);

  useSearchShortcut(searchRef);

  const sorted = useMemo(
    () => verified.toSorted((a, b) => compareRescueEntries(a, b, sort, dir)),
    [verified, sort, dir],
  );
  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase().replace(/^@/, '');
    return q ? sorted.filter((entry) => entry.handle.toLowerCase().includes(q)) : sorted;
  }, [sorted, deferredQuery]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pages - 1);
  const rows = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const hasQuery = query.trim().length > 0;

  const handleQueryChange = (nextQuery: string) => {
    setQuery(nextQuery);
    setPage(0);
    onStateChange?.({ query: nextQuery, page: 0, sort, dir });
  };

  const handleSort = (column: RescueSortKey) => {
    const nextDir: RescueSortDir = sort === column ? (dir === 'desc' ? 'asc' : 'desc') : 'desc';
    setSort(column);
    setDir(nextDir);
    setPage(0);
    onStateChange?.({ query, page: 0, sort: column, dir: nextDir });
  };

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    onStateChange?.({ query, page: nextPage, sort, dir });
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  return (
    <section ref={topRef} className="scroll-mt-24">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="tone-tabular text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
          {hasQuery ? `匹配 ${filtered.length} / ${sorted.length} 条` : `共 ${sorted.length} 条`}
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
          aria-label="搜索社区抢救账号"
          wrapperClassName="w-full sm:w-64"
        />
      </div>

      <ToneTable id="verified-table">
        <ToneTableHeader>
          <ToneTableRow className="hover:bg-transparent">
            <ToneTableHead>账号</ToneTableHead>
            <ToneTableHead
              className="text-right"
              sortable
              sortDirection={sort === 'rescue_count' ? dir : false}
              onSort={() => handleSort('rescue_count')}
            >
              抢救
            </ToneTableHead>
            <ToneTableHead
              className="text-right"
              sortable
              sortDirection={sort === 'report_count' ? dir : false}
              onSort={() => handleSort('report_count')}
            >
              拉黑
            </ToneTableHead>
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
          {rows.map((entry) => (
            <ToneTableRow key={entry.handle}>
              <ToneTableCell>
                <div className="group/cell inline-flex flex-wrap items-center gap-2">
                  <HandleLink handle={entry.handle} />
                  {whitelistHandles?.has(entry.handle.toLowerCase()) && (
                    <a
                      href={`/lists/whitelist?q=${encodeURIComponent(entry.handle)}`}
                      title="该账号已迁入推荐白名单：点击前往白名单查看"
                      className="tone-focus inline-flex items-center rounded-[var(--tone-radius-sm)] no-underline underline-offset-4 hover:underline"
                    >
                      <ToneBadge tone="success" size="sm">
                        已入册
                      </ToneBadge>
                    </a>
                  )}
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
              <ToneTableCell className="tone-tabular text-right text-[var(--tone-ink-secondary)]">
                {entry.rescue_count}
              </ToneTableCell>
              <ToneTableCell className="tone-tabular text-right text-[var(--tone-ink-secondary)]">
                {entry.report_count}
              </ToneTableCell>
              <ToneTableCell className="tone-tabular text-right font-medium text-[var(--tone-ink)]">
                {entry.net_votes}
              </ToneTableCell>
              <ToneTableCell className="tone-tabular whitespace-nowrap text-[var(--tone-ink-muted)]">
                {fmtDate(entry.updated_at)}
              </ToneTableCell>
            </ToneTableRow>
          ))}
          {filtered.length === 0 && (
            <ToneTableRow className="hover:bg-transparent">
              <ToneTableCell colSpan={5} className="p-0">
                <ToneEmptyState
                  variant={hasQuery ? 'search' : 'shield'}
                  compact
                  title={hasQuery ? `没有匹配「${query.trim()}」的账号` : '暂无社区抢救记录'}
                  description={
                    hasQuery
                      ? '可清空搜索重新浏览，或在 GitHub 提交误标反馈。'
                      : '误标账号经社区抢救达标后将归档于此，也可在 GitHub 提交反馈。'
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
                    ) : (
                      <ToneButton
                        variant="secondary"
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
                      <ToneButton variant="ghost" size="sm" render={<a href="/lists/blacklist" />}>
                        查看黑名单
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
            disabled={safePage <= 0}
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
            第 {safePage + 1} / {pages} 页 · {filtered.length} 条
          </span>
          <ToneButton
            variant="secondary"
            size="sm"
            disabled={safePage >= pages - 1}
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
    </section>
  );
}
