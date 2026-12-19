import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Loader2 } from 'lucide-react';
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
import { decideAiReview, getAiReviews, type AiReviewItem } from '@/lib/api';
import { errorText } from '@/lib/errors';
import { formatAgo, formatDateTime, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';

const VERDICT_LABELS: Record<string, string> = {
  ai: 'AI 号',
  suspect: '疑似',
  human: '真人',
  insufficient: '证据不足',
};

/** 失败统计里展示的键（ai-outcome:* 去掉前缀） */
const OUTCOME_LABELS: ReadonlyArray<[string, string]> = [
  ['judged', '新判定'],
  ['confirmed', '交叉确认'],
  ['cached', '命中缓存'],
  ['insufficient', '服务端证据不足'],
  ['client:insufficient', '扩展：回复不够'],
  ['client:narrow', '扩展：回复太集中'],
  ['client:no_data', '扩展：页面没数据'],
  ['client:stopped', '扩展：用户停止'],
];

/**
 * AI 号复核（仅紧急入口，不在主导航展示，可直达或从设置页进入）：
 * 公开结论由投票 + 模型判定自动决定，这里只作人工覆盖。
 * 改判真人 = 推翻结论、90 天内不重判；维持 = 恢复公开展示。
 */
export function AiReviewsPage() {
  const queryClient = useQueryClient();
  const [q, setQ] = React.useState('');
  const [onlyAppeals, setOnlyAppeals] = React.useState(false);
  const [confirmHuman, setConfirmHuman] = React.useState<AiReviewItem | null>(null);

  const response = useQuery({
    queryKey: ['ai-reviews'],
    queryFn: ({ signal }) => getAiReviews(signal),
  });

  const decide = useMutation({
    mutationFn: ({ handle, decision }: { handle: string; decision: 'human' | 'keep' }) =>
      decideAiReview(handle, decision),
    onSuccess: (_, { handle, decision }) => {
      toast.success(decision === 'human' ? `@${handle} 已改判真人` : `@${handle} 已维持原判`);
      setConfirmHuman(null);
      void queryClient.invalidateQueries({ queryKey: ['ai-reviews'] });
    },
    onError: (error) => toast.error(errorText(error)),
  });

  const rawItemsCount = response.data?.items.length ?? 0;
  const outcomes = response.data?.outcomes ?? {};
  const needle = q.trim().toLowerCase();

  const items = React.useMemo(
    () =>
      (response.data?.items ?? []).filter((item) => {
        if (onlyAppeals && item.appeals.length === 0) return false;
        if (needle && !item.handle.toLowerCase().includes(needle)) return false;
        return true;
      }),
    [response.data, onlyAppeals, needle],
  );

  const pendingVars = decide.isPending ? decide.variables : null;

  return (
    <section className="admin-page-enter">
      <PageHeader
        title="AI 号复核"
        count={response.data ? rawItemsCount : undefined}
        hint="仅紧急人工覆盖：改判真人将推翻结论且 90 天内不重判；维持则恢复公开展示。"
      >
        <RefreshButton fetching={response.isFetching} onRefresh={() => void response.refetch()} />
      </PageHeader>
      {response.isPending ? (
        <TableSkeleton rows={6} cols={6} />
      ) : response.isError ? (
        <LoadError error={response.error} onRetry={() => void response.refetch()} />
      ) : (
        <>
          <dl className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {OUTCOME_LABELS.map(([key, label]) => (
              <div
                key={key}
                className="rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-card)] px-3.5 py-2.5 shadow-[var(--tone-shadow-border),var(--tone-shadow-xs)] dark:shadow-[var(--tone-specular-top),var(--tone-shadow-border),var(--tone-shadow-xs)]"
              >
                <dt className="text-xs text-[var(--tone-ink-muted)]">{label} · 7 天</dt>
                <dd className="tone-tabular mt-0.5 text-lg font-semibold text-[var(--tone-ink)]">
                  {formatNumber(outcomes[key] ?? 0)}
                </dd>
              </div>
            ))}
          </dl>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <SearchInput value={q} onChange={setQ} placeholder="搜账号" />
            <Button
              variant={onlyAppeals ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => setOnlyAppeals((prev) => !prev)}
            >
              仅看有申诉
            </Button>
          </div>

          {items.length === 0 ? (
            <EmptyState
              variant={needle || onlyAppeals ? 'search' : 'ai'}
              message={needle || onlyAppeals ? '没有匹配的账号' : '没有待复核的账号'}
              description={
                needle || onlyAppeals
                  ? '可清除筛选查看全部待复核条目。'
                  : '模型判定与社区投票自动生效，出现争议或申诉后会汇总至此。'
              }
              action={
                needle || onlyAppeals ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setQ('');
                      setOnlyAppeals(false);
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
                !(needle || onlyAppeals) ? (
                  <Button variant="ghost" size="sm" render={<Link to="/applications" />}>
                    查看公示申请
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <Table containerClassName="mt-4">
              <TableHeader>
                <TableRow>
                  <TableHead>账号</TableHead>
                  <TableHead>结论</TableHead>
                  <TableHead className="w-28 text-right">是 AI / 真人</TableHead>
                  <TableHead className="max-w-xs">申诉</TableHead>
                  <TableHead className="w-24 text-right">判定</TableHead>
                  <TableHead className="w-36 text-right">处理</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => {
                  const rowPending = pendingVars?.handle === item.handle;
                  return (
                    <TableRow key={item.handle}>
                      <TableCell>
                        <HandleLink handle={item.handle} suffix="/with_replies" />
                      </TableCell>
                      <TableCell>
                        {item.verdict ? (
                          <span className="inline-flex items-center gap-2">
                            <Badge variant={item.verdict === 'human' ? 'secondary' : 'default'}>
                              {VERDICT_LABELS[item.verdict] ?? item.verdict}
                            </Badge>
                            {item.score !== null ? (
                              <span className="tone-tabular text-xs text-[var(--tone-ink-muted)]">
                                {Math.round(item.score * 100)}%
                              </span>
                            ) : null}
                            {item.confirmed ? null : (
                              <span className="text-xs text-[var(--tone-ink-faint)]">未确认</span>
                            )}
                          </span>
                        ) : (
                          <span className="text-[var(--tone-ink-muted)]">只有投票</span>
                        )}
                      </TableCell>
                      <TableCell className="tone-tabular text-right text-[var(--tone-ink-muted)]">
                        {item.ai_count} / {item.human_count}
                      </TableCell>
                      <TableCell className="max-w-xs">
                        {item.appeals.length ? (
                          <ul className="space-y-1 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-secondary)]">
                            {item.appeals.map((a) => (
                              <li
                                key={a.id}
                                className={cn('line-clamp-2 whitespace-normal')}
                                title={a.statement}
                              >
                                {a.statement}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-[var(--tone-ink-faint)]">—</span>
                        )}
                      </TableCell>
                      <TableCell
                        className="tone-tabular text-right text-xs text-[var(--tone-ink-muted)]"
                        title={item.judged_at ? formatDateTime(item.judged_at) : undefined}
                      >
                        {item.judged_at ? formatAgo(item.judged_at) : '—'}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={decide.isPending || !item.verdict}
                            onClick={() => decide.mutate({ handle: item.handle, decision: 'keep' })}
                          >
                            {rowPending && pendingVars?.decision === 'keep' ? (
                              <Loader2
                                className="size-3.5 animate-spin motion-reduce:animate-none"
                                strokeWidth={1.75}
                              />
                            ) : (
                              '维持'
                            )}
                          </Button>
                          <Button
                            size="sm"
                            disabled={decide.isPending}
                            onClick={() => setConfirmHuman(item)}
                          >
                            {rowPending && pendingVars?.decision === 'human' ? (
                              <Loader2
                                className="size-3.5 animate-spin motion-reduce:animate-none"
                                strokeWidth={1.75}
                              />
                            ) : (
                              '改判真人'
                            )}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirmHuman !== null}
        onOpenChange={(open) => !open && setConfirmHuman(null)}
        title={`将 @${confirmHuman?.handle ?? ''} 改判为真人？`}
        description="将立即推翻当前 AI 判定结论，且 90 天内不再自动重判。"
        actionLabel="确认改判真人"
        pendingLabel="提交中…"
        pending={decide.isPending}
        onAction={() =>
          confirmHuman && decide.mutate({ handle: confirmHuman.handle, decision: 'human' })
        }
      />
    </section>
  );
}
