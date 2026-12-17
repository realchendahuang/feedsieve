import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { RosterVerifiedEntry } from '../../../roster';
import { ToneBadge } from '../../components/ui/badge';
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
import { HandleLink, fmtDate } from './lists-common';

/**
 * 社区抢救公示面板（Router-free）：
 * 客户端实时搜索 + 50/页分页（净票降序）。
 * 已被维护者迁入推荐白名单的条目打「已入册」标（纯 <a> 跳白名单页）。
 */
export function RescuePanel({
  verified,
  whitelistHandles,
}: {
  verified: RosterVerifiedEntry[];
  /** 推荐白名单现有 handle（小写），与抢救名单交叉识别已入册条目 */
  whitelistHandles?: ReadonlySet<string>;
}) {
  const PAGE_SIZE = 50;
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);

  const sorted = useMemo(() => verified.toSorted((a, b) => b.net_votes - a.net_votes), [verified]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^@/, '');
    return q ? sorted.filter((entry) => entry.handle.toLowerCase().includes(q)) : sorted;
  }, [sorted, query]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pages - 1);
  const rows = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const hasQuery = query.trim().length > 0;

  const handleQueryChange = (nextQuery: string) => {
    setQuery(nextQuery);
    setPage(0);
  };

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="tone-tabular text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
          {hasQuery ? `匹配 ${filtered.length} / ${sorted.length} 条` : `共 ${sorted.length} 条`}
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
          aria-label="搜索社区抢救账号"
          wrapperClassName="w-full sm:w-64"
        />
      </div>

      <ToneTable id="verified-table">
        <ToneTableHeader>
          <ToneTableRow className="hover:bg-transparent">
            <ToneTableHead>账号</ToneTableHead>
            <ToneTableHead className="text-right">抢救</ToneTableHead>
            <ToneTableHead className="text-right">拉黑</ToneTableHead>
            <ToneTableHead className="text-right">净票</ToneTableHead>
            <ToneTableHead>更新</ToneTableHead>
          </ToneTableRow>
        </ToneTableHeader>
        <ToneTableBody>
          {rows.map((entry) => (
            <ToneTableRow key={entry.handle}>
              <ToneTableCell>
                <div className="inline-flex flex-wrap items-center gap-2">
                  <HandleLink handle={entry.handle} />
                  {whitelistHandles?.has(entry.handle.toLowerCase()) && (
                    <a
                      href="/lists/whitelist"
                      title="该账号已迁入推荐白名单：命中即一票豁免"
                      className="tone-focus inline-flex items-center rounded-[var(--tone-radius-sm)] no-underline underline-offset-4 hover:underline"
                    >
                      <ToneBadge tone="success" size="sm">
                        已入册
                      </ToneBadge>
                    </a>
                  )}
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
                  compact
                  title={hasQuery ? '无匹配账号' : '暂无记录'}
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
            disabled={safePage <= 0}
            onClick={() => setPage(safePage - 1)}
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
            onClick={() => setPage(safePage + 1)}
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
