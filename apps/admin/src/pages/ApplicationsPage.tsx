import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Check, Loader2, X } from 'lucide-react';
import React from 'react';
import { toast } from 'sonner';
import {
  EmptyState,
  HandleLink,
  RefreshButton,
  SearchInput,
  TableSkeleton,
} from '@/components/admin-primitives';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Hint, LoadError, PageHeader } from '@/components/layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { decideApplication, getApplications, type ApplicationEntry } from '@/lib/api';
import { errorText } from '@/lib/errors';
import { formatAgo, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';

const STATUS_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'verified', label: '待处理' },
  { value: 'pending', label: '待验证邮箱' },
  { value: 'approved', label: '已通过' },
  { value: 'rejected', label: '已拒绝' },
] as const;

const STATUS_LABELS: Record<string, string> = {
  pending: '待验证邮箱',
  verified: '待处理',
  approved: '已通过',
  rejected: '已拒绝',
};

const KIND_LABELS: Record<string, string> = {
  whitelist: '白名单',
  appeal: '申诉',
};

const isActionable = (entry: ApplicationEntry) =>
  entry.status === 'pending' || entry.status === 'verified';

export function ApplicationsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate({ from: '/applications' });
  const search = useSearch({ from: '/applications' });
  const status = search.status ?? 'all';
  const filter = search.q ?? '';

  const [review, setReview] = React.useState<ApplicationEntry | null>(null);
  const [note, setNote] = React.useState('');
  const [selected, setSelected] = React.useState<Set<number>>(() => new Set());
  const [batchTarget, setBatchTarget] = React.useState<{
    decision: 'approved' | 'rejected';
    items: ApplicationEntry[];
  } | null>(null);
  const [batchNote, setBatchNote] = React.useState('');

  const response = useQuery({
    queryKey: ['applications', { status }],
    queryFn: ({ signal }) =>
      getApplications({ status: status === 'all' ? undefined : status }, signal),
    placeholderData: keepPreviousData,
  });

  const needle = filter.trim().toLowerCase();
  const entries = React.useMemo(() => {
    const raw = response.data?.entries ?? [];
    if (!needle) return raw;
    return raw.filter(
      (entry) =>
        entry.handle.toLowerCase().includes(needle) ||
        entry.statement.toLowerCase().includes(needle) ||
        (entry.decision_note?.toLowerCase().includes(needle) ?? false),
    );
  }, [response.data, needle]);

  const actionableEntries = React.useMemo(() => entries.filter(isActionable), [entries]);
  const selectedEntries = React.useMemo(
    () => actionableEntries.filter((entry) => selected.has(entry.id)),
    [actionableEntries, selected],
  );
  const allActionableSelected =
    actionableEntries.length > 0 && actionableEntries.every((entry) => selected.has(entry.id));

  const updateSearch = (patch: Partial<typeof search>) => {
    setSelected(new Set());
    void navigate({
      replace: true,
      search: (prev) => ({ ...prev, ...patch }),
    });
  };

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['applications'] });

  const decide = useMutation({
    mutationFn: ({
      entry,
      decision,
      note: reviewNote,
    }: {
      entry: ApplicationEntry;
      decision: 'approved' | 'rejected';
      note?: string;
    }) =>
      decideApplication(entry.id, decision, reviewNote, {
        handle: entry.handle,
        kind: entry.kind,
      }),
    onSuccess: async (_data, variables) => {
      toast.success(
        variables.decision === 'approved'
          ? `已通过 @${variables.entry.handle}`
          : `已拒绝 @${variables.entry.handle}`,
      );
      setReview(null);
      setNote('');
      setSelected((prev) => {
        if (!prev.has(variables.entry.id)) return prev;
        const next = new Set(prev);
        next.delete(variables.entry.id);
        return next;
      });
      await invalidate();
    },
    onError: (error) => toast.error(errorText(error)),
  });

  const batchDecide = useMutation({
    mutationFn: async ({
      items,
      decision,
      note: sharedNote,
    }: {
      items: ApplicationEntry[];
      decision: 'approved' | 'rejected';
      note: string;
    }) => {
      let ok = 0;
      let failed = 0;
      for (const entry of items) {
        try {
          await decideApplication(entry.id, decision, sharedNote, {
            handle: entry.handle,
            kind: entry.kind,
          });
          ok += 1;
        } catch {
          failed += 1;
        }
      }
      return { ok, failed, decision };
    },
    onSuccess: async ({ ok, failed, decision }) => {
      const verb = decision === 'approved' ? '通过' : '拒绝';
      if (failed === 0) {
        toast.success(`已批量${verb} ${ok} 条`);
      } else if (ok > 0) {
        toast.warning(`已${verb} ${ok} 条，失败 ${failed} 条`);
      } else {
        toast.error(`批量${verb}失败，请重试`);
      }
      setBatchTarget(null);
      setBatchNote('');
      setSelected(new Set());
      await invalidate();
    },
    onError: (error) => toast.error(errorText(error)),
  });

  const openReview = (entry: ApplicationEntry) => {
    setReview(entry);
    setNote('');
  };

  const toggleAll = () => {
    if (allActionableSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(actionableEntries.map((entry) => entry.id)));
    }
  };

  const toggleOne = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const pendingDecision = decide.isPending ? decide.variables?.decision : null;

  return (
    <section className="admin-page-enter">
      <PageHeader title="公示申请" count={response.data ? entries.length : undefined}>
        <RefreshButton fetching={response.isFetching} onRefresh={() => void response.refetch()} />
      </PageHeader>
      <div className="mt-5 flex flex-wrap items-center gap-2.5">
        <div
          role="tablist"
          aria-label="按申请状态筛选"
          className="inline-flex flex-wrap items-center gap-0.5 rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] p-0.5"
        >
          {STATUS_OPTIONS.map((option) => {
            const active = status === option.value;
            return (
              <Button
                key={option.value}
                variant="ghost"
                size="xs"
                role="tab"
                aria-selected={active}
                data-active={active}
                onClick={() =>
                  updateSearch({ status: option.value === 'all' ? undefined : option.value })
                }
                className={cn(
                  'admin-segment-btn',
                  active &&
                    'bg-[var(--tone-bg-surface)] text-[var(--tone-ink)] shadow-[var(--tone-shadow-xs)]',
                )}
              >
                {option.label}
              </Button>
            );
          })}
        </div>
        <SearchInput
          value={filter}
          onChange={(value) => updateSearch({ q: value || undefined })}
          placeholder="搜账号或陈述"
        />
        {selectedEntries.length > 0 ? (
          <div className="ml-auto flex items-center gap-1.5">
            <span className="tone-tabular text-[length:var(--tone-text-sm)] text-[var(--tone-ink-secondary)]">
              已选 {selectedEntries.length} 条
            </span>
            <Button
              size="sm"
              onClick={() => {
                setBatchNote('');
                setBatchTarget({ decision: 'approved', items: selectedEntries });
              }}
            >
              <Check className="size-3.5" strokeWidth={1.75} />
              批量通过
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="text-[var(--tone-danger-ink)] hover:bg-[var(--tone-danger-soft)] hover:text-[var(--tone-danger-ink)]"
              onClick={() => {
                setBatchNote('');
                setBatchTarget({ decision: 'rejected', items: selectedEntries });
              }}
            >
              <X className="size-3.5" strokeWidth={1.75} />
              批量拒绝
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              取消
            </Button>
          </div>
        ) : null}
      </div>

      {response.isPending ? (
        <TableSkeleton rows={6} cols={6} />
      ) : response.isError ? (
        <LoadError error={response.error} onRetry={() => void response.refetch()} />
      ) : entries.length === 0 ? (
        <EmptyState
          variant={needle || status !== 'all' ? 'search' : 'inbox'}
          message={needle || status !== 'all' ? '没有匹配的申请' : '暂无公示申请'}
          description={
            needle || status !== 'all'
              ? '可清除状态或搜索条件查看全部申请。'
              : '来自官网的白名单入册与误标申诉将汇总于此。'
          }
          action={
            needle || status !== 'all' ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => updateSearch({ status: undefined, q: undefined })}
              >
                清除筛选
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => void response.refetch()}>
                刷新列表
              </Button>
            )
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
              <TableHead className="w-10">
                {actionableEntries.length > 0 ? (
                  <input
                    type="checkbox"
                    aria-label="全选待处理申请"
                    checked={allActionableSelected}
                    onChange={toggleAll}
                    className="size-3.5 cursor-pointer accent-[var(--tone-primary)]"
                  />
                ) : null}
              </TableHead>
              <TableHead>账号</TableHead>
              <TableHead className="w-20">类型</TableHead>
              <TableHead className="max-w-sm">陈述</TableHead>
              <TableHead className="w-24">状态</TableHead>
              <TableHead className="w-24">提交</TableHead>
              <TableHead className="w-40 text-right">处理</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => {
              const actionable = isActionable(entry);
              const checked = selected.has(entry.id);
              const decisionMeta = [
                entry.decision_note,
                entry.decided_by,
                entry.decided_at ? formatDateTime(entry.decided_at) : null,
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <TableRow key={entry.id} data-state={checked ? 'selected' : undefined}>
                  <TableCell>
                    {actionable ? (
                      <input
                        type="checkbox"
                        aria-label={`选择 @${entry.handle}`}
                        checked={checked}
                        onChange={() => toggleOne(entry.id)}
                        className="size-3.5 cursor-pointer accent-[var(--tone-primary)]"
                      />
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <HandleLink handle={entry.handle} />
                  </TableCell>
                  <TableCell className="text-[var(--tone-ink-muted)]">
                    {KIND_LABELS[entry.kind] ?? entry.kind}
                  </TableCell>
                  <TableCell
                    className="max-w-sm truncate text-[var(--tone-ink-muted)]"
                    title={entry.statement}
                  >
                    {entry.statement}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        entry.status === 'approved'
                          ? 'secondary'
                          : entry.status === 'rejected'
                            ? 'destructive'
                            : 'outline'
                      }
                      className={cn(
                        'text-xs',
                        entry.status === 'verified' &&
                          'border-[var(--tone-warning-border)] bg-[var(--tone-warning-soft)] text-[var(--tone-warning-ink)]',
                      )}
                    >
                      {STATUS_LABELS[entry.status] ?? entry.status}
                    </Badge>
                  </TableCell>
                  <TableCell
                    className="tone-tabular text-xs text-[var(--tone-ink-muted)]"
                    title={formatDateTime(entry.created_at)}
                  >
                    {formatAgo(entry.created_at)}
                  </TableCell>
                  <TableCell className="max-w-44 text-right">
                    {actionable ? (
                      <Button variant="ghost" size="sm" onClick={() => openReview(entry)}>
                        处理
                      </Button>
                    ) : (
                      <span
                        className="block truncate text-xs text-[var(--tone-ink-muted)]"
                        title={decisionMeta || undefined}
                      >
                        {entry.decision_note ||
                          (entry.decided_at ? formatAgo(entry.decided_at) : '—')}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <Dialog
        open={review != null}
        onOpenChange={(open) => {
          if (decide.isPending && !open) return;
          if (!open) setReview(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              {review ? <HandleLink handle={review.handle} /> : null}
              {review ? (
                <Badge variant="secondary" className="text-xs font-normal">
                  {KIND_LABELS[review.kind] ?? review.kind}
                </Badge>
              ) : null}
              {review?.status === 'pending' ? (
                <Badge variant="outline" className="text-xs font-normal">
                  邮箱未验证
                </Badge>
              ) : null}
            </DialogTitle>
          </DialogHeader>
          <div className="tone-scrollbar max-h-48 overflow-y-auto rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] px-3.5 py-2.5 text-[length:var(--tone-text-caption)] break-words whitespace-pre-wrap text-[var(--tone-ink-secondary)]">
            {review?.statement}
          </div>
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="decision-note" className="inline-flex items-center gap-1">
                处理备注
                <Hint text="可选，将公开展示在处理记录中" />
              </Label>
              <span className="tone-tabular text-xs text-[var(--tone-ink-faint)]">
                {note.length}/200
              </span>
            </div>
            <Input
              id="decision-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={200}
              disabled={decide.isPending}
              placeholder="可选，公开展示"
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={decide.isPending} onClick={() => setReview(null)}>
              取消
            </Button>
            <Button
              variant="outline"
              className="text-[var(--tone-danger-ink)] hover:bg-[var(--tone-danger-soft)] hover:text-[var(--tone-danger-ink)]"
              disabled={decide.isPending}
              onClick={() => review && decide.mutate({ entry: review, decision: 'rejected', note })}
            >
              {pendingDecision === 'rejected' ? (
                <>
                  <Loader2
                    className="size-3.5 animate-spin motion-reduce:animate-none"
                    strokeWidth={1.75}
                  />
                  拒绝中…
                </>
              ) : (
                '拒绝'
              )}
            </Button>
            <Button
              disabled={decide.isPending}
              onClick={() => review && decide.mutate({ entry: review, decision: 'approved', note })}
            >
              {pendingDecision === 'approved' ? (
                <>
                  <Loader2
                    className="size-3.5 animate-spin motion-reduce:animate-none"
                    strokeWidth={1.75}
                  />
                  通过中…
                </>
              ) : (
                '通过'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={batchTarget !== null}
        onOpenChange={(open) => !open && setBatchTarget(null)}
        variant={batchTarget?.decision === 'rejected' ? 'destructive' : 'default'}
        title={
          batchTarget?.decision === 'approved'
            ? `批量通过 ${batchTarget.items.length} 条申请？`
            : `批量拒绝 ${batchTarget?.items.length ?? 0} 条申请？`
        }
        description="将逐条提交裁决结果并写入公开处理记录。"
        detail={
          batchTarget ? (
            <div className="space-y-2">
              <div className="max-h-24 overflow-y-auto font-mono text-xs">
                {batchTarget.items.map((item) => `@${item.handle}`).join('、')}
              </div>
              <Input
                value={batchNote}
                onChange={(event) => setBatchNote(event.target.value)}
                maxLength={200}
                disabled={batchDecide.isPending}
                placeholder="统一处理备注（可选）"
              />
            </div>
          ) : undefined
        }
        actionLabel={batchTarget?.decision === 'approved' ? '确认批量通过' : '确认批量拒绝'}
        pendingLabel="处理中…"
        pending={batchDecide.isPending}
        onAction={() =>
          batchTarget &&
          batchDecide.mutate({
            items: batchTarget.items,
            decision: batchTarget.decision,
            note: batchNote,
          })
        }
      />
    </section>
  );
}
