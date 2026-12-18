import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import React from 'react';
import { toast } from 'sonner';
import { EmptyState, RefreshButton, TableSkeleton } from '@/components/admin-primitives';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { LoadError, PageHeader } from '@/components/layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { getReleases, rollbackRelease, type Release } from '@/lib/api';
import { errorText } from '@/lib/errors';
import { formatAgo, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';

const KIND_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'accounts', label: '名单' },
  { value: 'keywords', label: '词库' },
] as const;

const DETAIL_KEY_LABELS: Record<string, string> = {
  entries: '条目',
  maintainer_entries: '维护',
  community_entries: '社区',
  packs: '分类',
  rules: '规则',
  rollback_from: '回退自',
  version: '版本',
};

function summarizeDetail(detail: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(detail)) {
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      continue;
    }
    const label = DETAIL_KEY_LABELS[key] ?? key;
    parts.push(`${label} ${String(value)}`);
    if (parts.length >= 4) break;
  }
  return parts.join(' · ');
}

export function ReleasesPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate({ from: '/releases' });
  const search = useSearch({ from: '/releases' });
  const kind = search.kind ?? 'all';

  const releases = useQuery({
    queryKey: ['releases'],
    queryFn: ({ signal }) => getReleases(signal),
  });
  const [pending, setPending] = React.useState<Release | null>(null);

  const rollbackMutation = useMutation({
    mutationFn: (release: Release) => rollbackRelease(release.id),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['releases'] }),
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['keywords'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
      toast.success(`已回退至 ${result.snapshot_version ?? result.version ?? ''}`);
      setPending(null);
    },
    onError: (error) => toast.error(errorText(error)),
  });

  // 每种类型的最新一条即为线上当前版本，避免误回退当前版本。
  const latestByKind = React.useMemo(() => {
    const map = new Map<Release['kind'], number>();
    for (const release of releases.data ?? []) {
      if (!map.has(release.kind)) map.set(release.kind, release.id);
    }
    return map;
  }, [releases.data]);

  const visibleReleases = React.useMemo(() => {
    const all = releases.data ?? [];
    return kind === 'all' ? all : all.filter((item) => item.kind === kind);
  }, [releases.data, kind]);

  return (
    <section className="admin-page-enter">
      <PageHeader title="发布记录" count={releases.data ? visibleReleases.length : undefined}>
        <RefreshButton fetching={releases.isFetching} onRefresh={() => void releases.refetch()} />
      </PageHeader>
      <div className="mt-5 flex items-center gap-2">
        <div
          role="tablist"
          aria-label="按发布类型筛选"
          className="inline-flex items-center gap-0.5 rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] p-0.5"
        >
          {KIND_OPTIONS.map((option) => {
            const active = kind === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={active}
                data-active={active}
                onClick={() =>
                  void navigate({
                    replace: true,
                    search: { kind: option.value === 'all' ? undefined : option.value },
                  })
                }
                className={cn(
                  'admin-segment-btn tone-focus min-h-0 cursor-pointer border-0 px-3 shadow-none transition-colors',
                  active &&
                    'bg-[var(--tone-bg-surface)] text-[var(--tone-ink)] shadow-[var(--tone-shadow-xs)]',
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {releases.isPending ? (
        <TableSkeleton rows={6} cols={6} />
      ) : releases.isError ? (
        <LoadError error={releases.error} onRetry={() => void releases.refetch()} />
      ) : visibleReleases.length === 0 ? (
        <EmptyState
          variant={kind !== 'all' ? 'search' : 'list'}
          message={
            kind === 'accounts'
              ? '暂无名单发布记录'
              : kind === 'keywords'
                ? '暂无词库发布记录'
                : '暂无发布记录'
          }
          description={
            kind !== 'all'
              ? '可切换回全部类型查看完整发布历史。'
              : '账号或词库保存生效后将自动归档签名快照版本。'
          }
          action={
            kind !== 'all' ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void navigate({ replace: true, search: { kind: undefined } })}
              >
                查看全部发布
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => void releases.refetch()}>
                刷新记录
              </Button>
            )
          }
          secondaryAction={
            kind === 'all' ? (
              <Button variant="ghost" size="sm" render={<Link to="/accounts" />}>
                前往账号管理
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Table containerClassName="mt-4">
          <TableHeader>
            <TableRow>
              <TableHead className="w-20">类型</TableHead>
              <TableHead>版本</TableHead>
              <TableHead>摘要</TableHead>
              <TableHead>维护者</TableHead>
              <TableHead className="w-32">时间</TableHead>
              <TableHead className="w-24 text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleReleases.map((release) => {
              const isLatest = latestByKind.get(release.kind) === release.id;
              const detailSummary = summarizeDetail(release.detail);
              return (
                <TableRow key={release.id}>
                  <TableCell>
                    <Badge
                      variant={release.kind === 'accounts' ? 'default' : 'secondary'}
                      className="text-xs"
                    >
                      {release.kind === 'accounts' ? '名单' : '词库'}
                    </Badge>
                  </TableCell>
                  <TableCell className="tone-tabular font-mono text-xs font-semibold text-[var(--tone-ink)]">
                    <span className="inline-flex items-center gap-1.5">
                      {release.version}
                      {isLatest ? (
                        <span className="rounded-full bg-[var(--tone-success-soft)] px-1.5 py-0.5 font-sans text-xs font-medium text-[var(--tone-success-ink)]">
                          当前
                        </span>
                      ) : null}
                    </span>
                  </TableCell>
                  <TableCell
                    className="max-w-xs truncate text-xs text-[var(--tone-ink-muted)]"
                    title={detailSummary ? JSON.stringify(release.detail) : undefined}
                  >
                    {detailSummary || '—'}
                  </TableCell>
                  <TableCell
                    className="max-w-44 truncate text-[var(--tone-ink-muted)]"
                    title={release.actor_email}
                  >
                    {release.actor_email}
                  </TableCell>
                  <TableCell
                    className="tone-tabular text-xs text-[var(--tone-ink-muted)]"
                    title={formatDateTime(release.created_at)}
                  >
                    {formatAgo(release.created_at)}
                  </TableCell>
                  <TableCell className="text-right">
                    {isLatest ? (
                      <span className="text-xs text-[var(--tone-ink-faint)]">当前版本</span>
                    ) : (
                      <Button variant="ghost" size="sm" onClick={() => setPending(release)}>
                        回退
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={`回退${pending?.kind === 'accounts' ? '名单' : '词库'}到 ${pending?.version ?? ''}？`}
        description="线上将立即恢复到该归档版本，并生成一条新的发布记录。"
        detail={
          pending ? (
            <div className="space-y-0.5 text-xs">
              <div>
                目标版本：
                <span className="font-mono font-semibold text-[var(--tone-ink)]">
                  {pending.version}
                </span>
              </div>
              <div>
                发布时间：{formatDateTime(pending.created_at)}（{pending.actor_email}）
              </div>
            </div>
          ) : undefined
        }
        actionLabel="确认回退"
        pendingLabel="回退中…"
        pending={rollbackMutation.isPending}
        onAction={() => pending && rollbackMutation.mutate(pending)}
      />
    </section>
  );
}
