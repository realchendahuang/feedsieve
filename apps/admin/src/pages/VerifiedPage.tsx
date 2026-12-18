import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import React from 'react';
import {
  EmptyState,
  HandleLink,
  RefreshButton,
  SearchInput,
  SortableHead,
  TableSkeleton,
  type SortDir,
} from '@/components/admin-primitives';
import { LoadError, PageHeader } from '@/components/layout';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { getVerified } from '@/lib/api';
import { formatAgo, formatDateTime } from '@/lib/format';
import { useDebouncedSearchSync } from '@/lib/hooks';
import { cn } from '@/lib/utils';

type SortField = 'net_votes' | 'rescue_count' | 'report_count' | 'updated_at';

/** 社区白名单（verified）：被验证为「误标正常」的账号，随签名快照下发。只读。 */
export function VerifiedPage() {
  const navigate = useNavigate({ from: '/verified' });
  const search = useSearch({ from: '/verified' });
  const urlQ = search.q ?? '';
  const syncUrlQ = React.useCallback(
    (nextQ: string | undefined) => {
      void navigate({
        replace: true,
        search: { q: nextQ },
      });
    },
    [navigate],
  );
  const { inputQ, setInputQ, clearDraft } = useDebouncedSearchSync(urlQ, syncUrlQ, 240);
  const [sort, setSort] = React.useState<{ field: SortField; dir: SortDir }>({
    field: 'net_votes',
    dir: 'desc',
  });

  const needle = urlQ;
  const response = useQuery({
    queryKey: ['verified', { needle }],
    queryFn: ({ signal }) => getVerified({ q: needle || undefined }, signal),
    placeholderData: keepPreviousData,
  });

  const entries = React.useMemo(() => {
    const raw = response.data?.entries ?? [];
    const mult = sort.dir === 'asc' ? 1 : -1;
    return raw.toSorted((a, b) => (a[sort.field] - b[sort.field]) * mult);
  }, [response.data, sort]);

  const toggleSort = (field: SortField) => {
    setSort((prev) =>
      prev.field === field
        ? { field, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { field, dir: 'desc' },
    );
  };

  return (
    <section className="admin-page-enter">
      <PageHeader title="验证正常" count={response.data ? entries.length : undefined}>
        <RefreshButton fetching={response.isFetching} onRefresh={() => void response.refetch()} />
      </PageHeader>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <SearchInput value={inputQ} onChange={setInputQ} placeholder="搜账号" />
      </div>

      {response.isPending ? (
        <TableSkeleton rows={6} cols={5} />
      ) : response.isError ? (
        <LoadError error={response.error} onRetry={() => void response.refetch()} />
      ) : entries.length === 0 ? (
        <EmptyState
          variant={needle ? 'search' : 'shield'}
          message={needle ? '没有匹配的账号' : '还没有验证为正常的账号'}
          description={
            needle
              ? '可清除筛选查看全部验证正常账号。'
              : '社区抢救达标后的误标账号会归档于此并免疫拉黑。'
          }
          action={
            needle ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  clearDraft();
                  syncUrlQ(undefined);
                }}
              >
                清除筛选
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => void response.refetch()}>
                刷新列表
              </Button>
            )
          }
          secondaryAction={
            !needle ? (
              <Button variant="ghost" size="sm" render={<Link to="/community" />}>
                查看社区候选
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Table
          containerClassName={cn(
            'mt-4 transition-opacity duration-150',
            response.isPlaceholderData && 'opacity-60',
          )}
        >
          <TableHeader>
            <TableRow>
              <TableHead>账号</TableHead>
              <SortableHead
                label="抢救净票"
                align="right"
                active={sort.field === 'net_votes'}
                dir={sort.dir}
                className="w-28"
                onToggle={() => toggleSort('net_votes')}
              />
              <SortableHead
                label="抢救"
                align="right"
                active={sort.field === 'rescue_count'}
                dir={sort.dir}
                className="w-20"
                onToggle={() => toggleSort('rescue_count')}
              />
              <SortableHead
                label="拉黑"
                align="right"
                active={sort.field === 'report_count'}
                dir={sort.dir}
                className="w-20"
                onToggle={() => toggleSort('report_count')}
              />
              <SortableHead
                label="更新"
                align="right"
                active={sort.field === 'updated_at'}
                dir={sort.dir}
                className="w-28"
                onToggle={() => toggleSort('updated_at')}
              />
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => (
              <TableRow key={entry.handle}>
                <TableCell>
                  <HandleLink
                    handle={entry.handle}
                    subtext={
                      entry.x_user_id ? (
                        <span className="font-mono text-xs text-[var(--tone-ink-faint)]">
                          {entry.x_user_id}
                        </span>
                      ) : null
                    }
                  />
                </TableCell>
                <TableCell className="tone-tabular text-right font-semibold text-[var(--tone-success-ink)]">
                  {entry.net_votes}
                </TableCell>
                <TableCell className="tone-tabular text-right text-[var(--tone-ink-muted)]">
                  {entry.rescue_count}
                </TableCell>
                <TableCell className="tone-tabular text-right text-[var(--tone-ink-muted)]">
                  {entry.report_count}
                </TableCell>
                <TableCell
                  className="tone-tabular text-right text-xs text-[var(--tone-ink-muted)]"
                  title={formatDateTime(entry.updated_at)}
                >
                  {formatAgo(entry.updated_at)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
