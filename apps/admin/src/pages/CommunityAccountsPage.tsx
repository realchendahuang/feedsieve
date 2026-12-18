import { categoryLabel } from '@feedsieve/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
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
import { Hint, LoadError, PageHeader } from '@/components/layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { getCommunityCandidates } from '@/lib/api';
import { formatAgo, formatDateTime } from '@/lib/format';
import { useDebouncedSearchSync } from '@/lib/hooks';
import { cn } from '@/lib/utils';

const NET_OPTIONS = [
  { value: 'all', label: '全部票数' },
  { value: '0', label: '0 票' },
  { value: '1', label: '1 票' },
  { value: '2', label: '2 票' },
  { value: '3+', label: '3 票以上' },
] as const;

const SOURCE_LABELS: Record<string, string> = {
  manual: '手动',
  heuristic: '规则',
  fingerprint: '指纹',
  domain: '域名',
  'community-list': '名单',
  'builtin-list': '内置',
  ai: 'AI',
};

type SortField = 'default' | 'net_votes' | 'blocked_installs' | 'allowed_installs' | 'updated_at';

export function CommunityAccountsPage() {
  const navigate = useNavigate({ from: '/community' });
  const search = useSearch({ from: '/community' });
  const urlQ = search.q ?? '';
  const syncUrlQ = React.useCallback(
    (nextQ: string | undefined) => {
      void navigate({
        replace: true,
        search: (prev) => ({ ...prev, q: nextQ }),
      });
    },
    [navigate],
  );
  const { inputQ, setInputQ, clearDraft } = useDebouncedSearchSync(urlQ, syncUrlQ, 260);
  const [sort, setSort] = React.useState<{ field: SortField; dir: SortDir }>({
    field: 'default',
    dir: 'desc',
  });

  const net = search.net ?? 'all';
  const category = search.category ?? 'all';
  const needle = urlQ;
  const filterKey = `${net}|${needle}|${category}`;
  const [paging, setPaging] = React.useState<{ key: string; stack: string[] }>({
    key: filterKey,
    stack: [],
  });
  const cursors = paging.key === filterKey ? paging.stack : [];
  const setCursors = (updater: (prev: string[]) => string[]) =>
    setPaging((prev) => ({
      key: filterKey,
      stack: updater(prev.key === filterKey ? prev.stack : []),
    }));
  const cursor = cursors.length > 0 ? cursors[cursors.length - 1] : undefined;

  const response = useQuery({
    queryKey: ['community-accounts', { net, needle, category, cursor, limit: 50 }],
    queryFn: ({ signal }) =>
      getCommunityCandidates(
        {
          net,
          q: needle || undefined,
          category: category === 'all' ? undefined : category,
          cursor,
          limit: 50,
        },
        signal,
      ),
    placeholderData: keepPreviousData,
  });

  const entries = React.useMemo(() => {
    const raw = response.data?.entries ?? [];
    if (sort.field === 'default') return raw;
    const mult = sort.dir === 'asc' ? 1 : -1;
    const key = sort.field;
    return raw.toSorted((a, b) => (a[key] - b[key]) * mult);
  }, [response.data, sort]);

  const toggleSort = (field: Exclude<SortField, 'default'>) => {
    setSort((prev) =>
      prev.field === field
        ? { field, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { field, dir: 'desc' },
    );
  };

  const updateFilter = (patch: Partial<typeof search>) => {
    setCursors(() => []);
    void navigate({
      replace: true,
      search: (prev) => ({ ...prev, ...patch }),
    });
  };

  const hasFilters = Boolean(needle || net !== 'all' || category !== 'all');
  const pageNumber = cursors.length + 1;

  return (
    <section className="admin-page-enter">
      <PageHeader title="社区候选">
        <RefreshButton fetching={response.isFetching} onRefresh={() => void response.refetch()} />
      </PageHeader>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <SearchInput value={inputQ} onChange={setInputQ} placeholder="搜账号" />
        <Select
          value={net}
          onValueChange={(value) =>
            updateFilter({
              net: value === 'all' ? undefined : (value as (typeof NET_OPTIONS)[number]['value']),
            })
          }
        >
          <SelectTrigger className="w-32" aria-label="按净票筛选">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {NET_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={category}
          onValueChange={(value) => updateFilter({ category: value === 'all' ? undefined : value })}
        >
          <SelectTrigger className="w-36" aria-label="按分类筛选">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部分类</SelectItem>
            {(response.data?.categories ?? []).map((item) => (
              <SelectItem key={item} value={item}>
                {categoryLabel(item, 'zh')}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {hasFilters ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              clearDraft();
              updateFilter({ net: undefined, q: undefined, category: undefined });
            }}
          >
            重置
          </Button>
        ) : null}
      </div>
      {response.isPending ? (
        <TableSkeleton rows={8} cols={8} />
      ) : response.isError ? (
        <LoadError error={response.error} onRetry={() => void response.refetch()} />
      ) : entries.length === 0 ? (
        <EmptyState
          variant={hasFilters ? 'search' : 'list'}
          message={hasFilters ? '没有匹配的社区候选' : '暂无社区候选'}
          description={
            hasFilters
              ? '可清除筛选条件浏览全部候选账号。'
              : '扩展上报并累计净票后将自动汇入此列表。'
          }
          action={
            hasFilters ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  clearDraft();
                  updateFilter({ net: undefined, q: undefined, category: undefined });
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
            !hasFilters ? (
              <Button variant="ghost" size="sm" render={<Link to="/accounts" />}>
                查看维护名单
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <Table
            containerClassName={cn(
              'mt-4 transition-opacity duration-150',
              response.isPlaceholderData && 'opacity-60',
            )}
          >
            <TableHeader>
              <TableRow>
                <TableHead>账号</TableHead>
                <TableHead className="w-24">分类</TableHead>
                <SortableHead
                  label="净票"
                  align="right"
                  active={sort.field === 'net_votes'}
                  dir={sort.dir}
                  className="w-24"
                  onToggle={() => toggleSort('net_votes')}
                />
                <SortableHead
                  label="拉黑"
                  align="right"
                  active={sort.field === 'blocked_installs'}
                  dir={sort.dir}
                  className="w-16"
                  onToggle={() => toggleSort('blocked_installs')}
                />
                <SortableHead
                  label="抢救"
                  align="right"
                  active={sort.field === 'allowed_installs'}
                  dir={sort.dir}
                  className="w-16"
                  onToggle={() => toggleSort('allowed_installs')}
                />
                <TableHead className="w-20 text-right">指纹/域名</TableHead>
                <TableHead className="w-24 text-right">
                  <span className="inline-flex items-center justify-end gap-1">
                    命中网段
                    <Hint text="近 7 天被本地规则命中的不同网段数（≥3 且净票 ≥2、无误标时佐证上榜）" />
                  </span>
                </TableHead>
                <TableHead>来源</TableHead>
                <SortableHead
                  label="更新"
                  active={sort.field === 'updated_at'}
                  dir={sort.dir}
                  className="w-24"
                  onToggle={() => toggleSort('updated_at')}
                />
                <TableHead className="w-20 text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => (
                <TableRow key={entry.handle}>
                  <TableCell>
                    <HandleLink handle={entry.handle} />
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="text-xs font-normal">
                      {categoryLabel(entry.category, 'zh')}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <span className="inline-flex items-center justify-end gap-1.5">
                      {entry.listed ? (
                        <span className="rounded-full bg-[var(--tone-success-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--tone-success-ink)]">
                          已上榜
                        </span>
                      ) : null}
                      <span
                        className={cn(
                          'tone-tabular font-semibold',
                          entry.listed
                            ? 'text-[var(--tone-success-ink)]'
                            : 'text-[var(--tone-ink)]',
                        )}
                      >
                        {entry.net_votes}
                      </span>
                    </span>
                  </TableCell>
                  <TableCell className="tone-tabular text-right text-[var(--tone-ink-muted)]">
                    {entry.blocked_installs}
                  </TableCell>
                  <TableCell className="tone-tabular text-right text-[var(--tone-ink-muted)]">
                    {entry.allowed_installs}
                  </TableCell>
                  <TableCell className="tone-tabular text-right text-[var(--tone-ink-muted)]">
                    {entry.fingerprints > 0 || entry.domains > 0
                      ? `${entry.fingerprints}/${entry.domains}`
                      : '—'}
                  </TableCell>
                  <TableCell className="tone-tabular text-right text-[var(--tone-ink-muted)]">
                    {entry.hit_networks_7d > 0 ? entry.hit_networks_7d : '—'}
                  </TableCell>
                  <TableCell>
                    {entry.sources.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {entry.sources.map((source) => (
                          <Badge key={source} variant="outline" className="text-xs font-normal">
                            {SOURCE_LABELS[source] ?? source}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[var(--tone-ink-faint)]">—</span>
                    )}
                  </TableCell>
                  <TableCell
                    className="tone-tabular text-xs text-[var(--tone-ink-muted)]"
                    title={formatDateTime(entry.updated_at)}
                  >
                    {formatAgo(entry.updated_at)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        void navigate({
                          to: '/accounts',
                          search: {
                            draft: entry.handle,
                            category: entry.category,
                          },
                        })
                      }
                    >
                      转维护
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--tone-ink-muted)]">
            <span className="tone-tabular">
              第 {pageNumber} 页 · 本页 {entries.length} 条
            </span>
            <div className="flex items-center gap-2">
              {cursors.length > 1 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={response.isFetching}
                  onClick={() => setCursors(() => [])}
                >
                  首页
                </Button>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                disabled={cursors.length === 0 || response.isFetching}
                onClick={() => setCursors((prev) => prev.slice(0, -1))}
              >
                <ChevronLeft className="size-4" />
                上一页
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!response.data?.next_cursor || response.isFetching}
                onClick={() =>
                  setCursors((prev) =>
                    response.data?.next_cursor ? [...prev, response.data.next_cursor] : prev,
                  )
                }
              >
                下一页
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
