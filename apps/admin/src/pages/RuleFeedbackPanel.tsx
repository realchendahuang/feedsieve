import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import React from 'react';
import { toast } from 'sonner';
import {
  EmptyState,
  SearchInput,
  SortableHead,
  TableSkeleton,
  type SortDir,
} from '@/components/admin-primitives';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Hint, LoadError } from '@/components/layout';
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
import { getRuleFeedback, setRuleMuted } from '@/lib/api';
import { errorText } from '@/lib/errors';
import { formatPercent } from '@/lib/format';
import { cn } from '@/lib/utils';

const STATE_LABEL = {
  active: '启用',
  muted: '已静音',
  exempt: '已恢复（豁免自动静音）',
} as const;

type StateFilter = 'all' | 'active' | 'muted' | 'exempt';
type SortField = 'fp_rate' | 'hit_accounts' | 'hit_nets' | 'rescue_accounts';

/**
 * 规则误伤：扩展匿名上报的规则命中（不是票）对比「误标」反馈。
 * 误伤率 = 14 天内点了误标的账号 ÷ 被这条规则打黄框的账号；超线自动静音，随快照下发。
 */
export function RuleFeedbackPanel() {
  const client = useQueryClient();
  const [stateFilter, setStateFilter] = React.useState<StateFilter>('all');
  const [q, setQ] = React.useState('');
  const [sort, setSort] = React.useState<{ field: SortField; dir: SortDir }>({
    field: 'fp_rate',
    dir: 'desc',
  });
  const [confirmTarget, setConfirmTarget] = React.useState<{
    ruleId: string;
    muted: boolean;
  } | null>(null);

  const query = useQuery({
    queryKey: ['rule-feedback'],
    queryFn: ({ signal }) => getRuleFeedback(signal),
  });

  const toggle = useMutation({
    mutationFn: ({ ruleId, muted }: { ruleId: string; muted: boolean }) =>
      setRuleMuted(ruleId, muted),
    onSuccess: (_data, variables) => {
      toast.success(
        variables.muted
          ? `已静音 ${variables.ruleId}（下轮快照生效）`
          : `已恢复 ${variables.ruleId}（下轮快照生效）`,
      );
      setConfirmTarget(null);
      void client.invalidateQueries({ queryKey: ['rule-feedback'] });
    },
    onError: (err) => toast.error(errorText(err)),
  });

  const rulesCount = query.data?.rules.length ?? 0;
  const needle = q.trim().toLowerCase();

  const visibleRules = React.useMemo(() => {
    const list = query.data?.rules ?? [];
    const filtered = list.filter((rule) => {
      if (stateFilter !== 'all' && rule.state !== stateFilter) return false;
      if (needle && !rule.rule_id.toLowerCase().includes(needle)) return false;
      return true;
    });
    const mult = sort.dir === 'asc' ? 1 : -1;
    return filtered.toSorted((a, b) => {
      const av = a[sort.field] ?? -1;
      const bv = b[sort.field] ?? -1;
      return (av - bv) * mult;
    });
  }, [query.data, stateFilter, needle, sort]);

  const toggleSort = (field: SortField) => {
    setSort((prev) =>
      prev.field === field
        ? { field, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { field, dir: 'desc' },
    );
  };

  if (query.isPending) return <TableSkeleton rows={6} cols={7} />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;

  const pendingRuleId = toggle.isPending ? toggle.variables?.ruleId : null;

  return (
    <div className="admin-page-enter mt-5 space-y-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <div
          role="tablist"
          aria-label="按规则状态筛选"
          className="inline-flex items-center gap-0.5 rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] p-0.5"
        >
          {(
            [
              { value: 'all', label: `全部 (${rulesCount})` },
              { value: 'active', label: '启用' },
              { value: 'muted', label: '已静音' },
              { value: 'exempt', label: '已恢复' },
            ] as const
          ).map((item) => (
            <Button
              key={item.value}
              variant="ghost"
              size="xs"
              role="tab"
              aria-selected={stateFilter === item.value}
              data-active={stateFilter === item.value}
              onClick={() => setStateFilter(item.value)}
              className={cn(
                'admin-segment-btn tone-tabular',
                stateFilter === item.value &&
                  'bg-[var(--tone-bg-surface)] text-[var(--tone-ink)] shadow-[var(--tone-shadow-xs)]',
              )}
            >
              {item.label}
            </Button>
          ))}
        </div>
        <SearchInput value={q} onChange={setQ} placeholder="搜规则 ID" />
        <Hint text="14 天内误标账号 ÷ 命中账号；超线自动静音，手动切换后随下轮快照下发。" />
      </div>

      {visibleRules.length === 0 ? (
        <EmptyState
          variant={needle || stateFilter !== 'all' ? 'search' : 'shield'}
          message={needle || stateFilter !== 'all' ? '没有匹配的规则' : '暂无规则命中数据'}
          description={
            needle || stateFilter !== 'all'
              ? '可清除筛选条件查看全部规则误伤统计。'
              : '近 14 天暂无扩展规则命中与误伤反馈记录。'
          }
          action={
            needle || stateFilter !== 'all' ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setQ('');
                  setStateFilter('all');
                }}
              >
                清除筛选
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
                刷新统计
              </Button>
            )
          }
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>规则</TableHead>
              <SortableHead
                label="命中账号"
                align="right"
                active={sort.field === 'hit_accounts'}
                dir={sort.dir}
                className="w-24"
                onToggle={() => toggleSort('hit_accounts')}
              />
              <SortableHead
                label="网段"
                align="right"
                active={sort.field === 'hit_nets'}
                dir={sort.dir}
                className="w-20"
                onToggle={() => toggleSort('hit_nets')}
              />
              <SortableHead
                label="误标账号"
                align="right"
                active={sort.field === 'rescue_accounts'}
                dir={sort.dir}
                className="w-24"
                onToggle={() => toggleSort('rescue_accounts')}
              />
              <SortableHead
                label="误伤率"
                align="right"
                active={sort.field === 'fp_rate'}
                dir={sort.dir}
                className="w-24"
                onToggle={() => toggleSort('fp_rate')}
              />
              <TableHead className="w-40">状态</TableHead>
              <TableHead className="w-24 text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleRules.map((rule) => {
              const highFp = rule.fp_rate !== null && rule.fp_rate >= 0.2;
              const isRowPending = pendingRuleId === rule.rule_id;
              return (
                <TableRow key={rule.rule_id}>
                  <TableCell className="font-mono text-xs text-[var(--tone-ink)]">
                    {rule.rule_id}
                  </TableCell>
                  <TableCell className="tone-tabular text-right text-[var(--tone-ink-muted)]">
                    {rule.hit_accounts}
                  </TableCell>
                  <TableCell className="tone-tabular text-right text-[var(--tone-ink-muted)]">
                    {rule.hit_nets}
                  </TableCell>
                  <TableCell className="tone-tabular text-right text-[var(--tone-ink-muted)]">
                    {rule.rescue_accounts}
                  </TableCell>
                  <TableCell
                    className={cn(
                      'tone-tabular text-right font-semibold',
                      highFp ? 'text-[var(--tone-danger-ink)]' : 'text-[var(--tone-ink)]',
                    )}
                  >
                    {formatPercent(rule.fp_rate)}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        rule.state === 'muted'
                          ? 'destructive'
                          : rule.state === 'exempt'
                            ? 'secondary'
                            : 'outline'
                      }
                      className="text-xs"
                    >
                      {STATE_LABEL[rule.state]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={toggle.isPending}
                      onClick={() =>
                        setConfirmTarget({
                          ruleId: rule.rule_id,
                          muted: rule.state !== 'muted',
                        })
                      }
                    >
                      {isRowPending ? (
                        <Loader2
                          className="size-3.5 animate-spin motion-reduce:animate-none"
                          strokeWidth={1.75}
                        />
                      ) : rule.state === 'muted' ? (
                        '恢复'
                      ) : (
                        '静音'
                      )}
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <ConfirmDialog
        open={confirmTarget !== null}
        onOpenChange={(open) => !open && setConfirmTarget(null)}
        variant={confirmTarget?.muted ? 'destructive' : 'default'}
        title={
          confirmTarget?.muted
            ? `静音规则 ${confirmTarget.ruleId}？`
            : `恢复规则 ${confirmTarget?.ruleId ?? ''}？`
        }
        description={
          confirmTarget?.muted
            ? '静音后该规则将在下轮快照下发时停止在扩展端触发。'
            : '恢复后该规则重新生效并豁免自动静音，随下轮快照下发。'
        }
        actionLabel={confirmTarget?.muted ? '确认静音' : '确认恢复'}
        pendingLabel="提交中…"
        pending={toggle.isPending}
        onAction={() => confirmTarget && toggle.mutate(confirmTarget)}
      />
    </div>
  );
}
