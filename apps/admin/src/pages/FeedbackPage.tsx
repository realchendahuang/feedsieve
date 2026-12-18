import { categoryLabel } from '@feedsieve/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { X } from 'lucide-react';
import React from 'react';
import {
  EmptyState,
  HandleLink,
  RefreshButton,
  SearchInput,
  TableSkeleton,
} from '@/components/admin-primitives';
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
import { getFeedback } from '@/lib/api';
import { formatAgo, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { RuleFeedbackPanel } from './RuleFeedbackPanel';
import { SamplesPanel } from './SamplesPanel';

const TABS = [
  { value: 'samples', label: '证据样本' },
  { value: 'rules', label: '规则误伤' },
  { value: 'reports', label: '误标记录' },
] as const;

export function FeedbackPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate({ from: '/feedback' });
  const search = useSearch({ from: '/feedback' });
  const tab = search.tab ?? 'samples';
  const activeRule = search.rule ?? null;
  const [detailFilter, setDetailFilter] = React.useState('');

  const feedback = useQuery({
    queryKey: ['feedback'],
    queryFn: ({ signal }) => getFeedback(signal),
    enabled: tab === 'reports',
  });

  const updateSearch = (patch: Partial<typeof search>) => {
    void navigate({
      replace: true,
      search: (prev) => ({ ...prev, ...patch }),
    });
  };

  const handleRefresh = () => {
    if (tab === 'samples') {
      void queryClient.invalidateQueries({ queryKey: ['samples'] });
    } else if (tab === 'rules') {
      void queryClient.invalidateQueries({ queryKey: ['rule-feedback'] });
    } else {
      void feedback.refetch();
    }
  };

  const needle = detailFilter.trim().toLowerCase();
  const filteredDetails = React.useMemo(() => {
    const list = feedback.data?.feedback ?? [];
    return list.filter((item) => {
      if (activeRule && (item.rule_id ?? 'unknown') !== activeRule) return false;
      if (!needle) return true;
      return (
        item.handle.toLowerCase().includes(needle) ||
        (item.rule_id?.toLowerCase().includes(needle) ?? false) ||
        (item.detection_reason?.toLowerCase().includes(needle) ?? false)
      );
    });
  }, [feedback.data, activeRule, needle]);

  return (
    <section className="admin-page-enter">
      <PageHeader title="用户反馈">
        <RefreshButton
          fetching={tab === 'reports' && feedback.isFetching}
          onRefresh={handleRefresh}
        />
      </PageHeader>

      <div className="mt-5 flex flex-wrap items-center gap-2.5">
        <div
          role="tablist"
          aria-label="反馈视图"
          className="inline-flex items-center gap-0.5 rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] p-0.5"
        >
          {TABS.map((item) => {
            const active = tab === item.value;
            return (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={active}
                data-active={active}
                onClick={() => updateSearch({ tab: item.value })}
                className={cn(
                  'admin-segment-btn tone-focus min-h-0 cursor-pointer border-0 px-3 shadow-none transition-colors',
                  active &&
                    'bg-[var(--tone-bg-surface)] text-[var(--tone-ink)] shadow-[var(--tone-shadow-xs)]',
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {tab === 'samples' ? <SamplesPanel /> : null}
      {tab === 'rules' ? <RuleFeedbackPanel /> : null}

      {tab === 'reports' ? (
        feedback.isPending ? (
          <TableSkeleton rows={6} cols={5} />
        ) : feedback.isError ? (
          <LoadError error={feedback.error} onRetry={() => void feedback.refetch()} />
        ) : (
          <div className="admin-page-enter mt-5 space-y-6">
            <div>
              <h2 className="text-[length:var(--tone-text-caption)] font-semibold text-[var(--tone-ink-secondary)]">
                规则汇总
              </h2>
              {feedback.data.summary.length === 0 ? (
                <EmptyState
                  variant="inbox"
                  compact
                  message="暂无误标汇总"
                  description="最近统计窗口内暂无规则误标聚合记录。"
                  action={
                    <Button variant="outline" size="sm" onClick={() => void feedback.refetch()}>
                      刷新数据
                    </Button>
                  }
                  className="mt-2 min-h-28 py-6"
                />
              ) : (
                <Table containerClassName="mt-2">
                  <TableHeader>
                    <TableRow>
                      <TableHead>来源</TableHead>
                      <TableHead>规则</TableHead>
                      <TableHead className="w-24 text-right">数量</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {feedback.data.summary.map((item) => {
                      const selected = activeRule === item.rule_id;
                      return (
                        <TableRow
                          key={`${item.detection_source}-${item.rule_id}`}
                          data-state={selected ? 'selected' : undefined}
                          onClick={() =>
                            updateSearch({ rule: selected ? undefined : item.rule_id })
                          }
                          className="cursor-pointer"
                        >
                          <TableCell className="font-medium text-[var(--tone-ink)]">
                            {item.detection_source}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[var(--tone-ink-muted)]">
                            {item.rule_id}
                          </TableCell>
                          <TableCell className="tone-tabular text-right font-semibold text-[var(--tone-ink)]">
                            {item.count}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-[length:var(--tone-text-caption)] font-semibold text-[var(--tone-ink-secondary)]">
                    误标明细
                  </h2>
                  <span className="tone-tabular text-xs text-[var(--tone-ink-muted)]">
                    {filteredDetails.length}
                  </span>
                  {activeRule ? (
                    <Badge variant="secondary" className="gap-1 font-mono text-xs">
                      {activeRule}
                      <button
                        type="button"
                        aria-label="清除规则筛选"
                        onClick={() => updateSearch({ rule: undefined })}
                        className="admin-bare-btn tone-focus ml-0.5 inline-flex size-4 min-h-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-[var(--tone-ink-muted)] shadow-none hover:bg-transparent hover:text-[var(--tone-ink)]"
                      >
                        <X className="size-3" />
                      </button>
                    </Badge>
                  ) : null}
                </div>
                <SearchInput
                  value={detailFilter}
                  onChange={setDetailFilter}
                  placeholder="搜账号、规则或原因"
                  className="max-w-64"
                />
              </div>

              {filteredDetails.length === 0 ? (
                <EmptyState
                  variant={activeRule || needle ? 'search' : 'inbox'}
                  compact
                  message={activeRule || needle ? '没有匹配的误标记录' : '暂无误标明细'}
                  description={
                    activeRule || needle
                      ? '可清除规则或关键词筛选查看全部记录。'
                      : '可刷新数据，或切换至证据样本查看最新扩展上报。'
                  }
                  action={
                    activeRule || needle ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setDetailFilter('');
                          updateSearch({ rule: undefined });
                        }}
                      >
                        清除筛选
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => updateSearch({ tab: 'samples' })}
                      >
                        查看证据样本
                      </Button>
                    )
                  }
                  className="mt-2 min-h-32"
                />
              ) : (
                <Table containerClassName="mt-2">
                  <TableHeader>
                    <TableRow>
                      <TableHead>账号</TableHead>
                      <TableHead>规则</TableHead>
                      <TableHead className="max-w-xs">原因</TableHead>
                      <TableHead className="w-24">分类</TableHead>
                      <TableHead className="w-20 text-right">拉黑/抢救</TableHead>
                      <TableHead className="w-20">版本</TableHead>
                      <TableHead className="w-28 text-right">时间</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredDetails.map((item, index) => (
                      <TableRow key={`${item.handle}-${item.created_at}-${index}`}>
                        <TableCell>
                          <HandleLink handle={item.handle} />
                        </TableCell>
                        <TableCell className="font-mono text-xs text-[var(--tone-ink-muted)]">
                          {item.rule_id ?? item.detection_source ?? '—'}
                        </TableCell>
                        <TableCell
                          className="max-w-xs truncate text-xs text-[var(--tone-ink-muted)]"
                          title={item.detection_reason ?? undefined}
                        >
                          {item.detection_reason ?? '—'}
                        </TableCell>
                        <TableCell>
                          {item.category ? (
                            <Badge variant="secondary" className="text-xs font-normal">
                              {categoryLabel(item.category, 'zh')}
                            </Badge>
                          ) : (
                            <span className="text-[var(--tone-ink-faint)]">—</span>
                          )}
                        </TableCell>
                        <TableCell className="tone-tabular text-right text-xs text-[var(--tone-ink-muted)]">
                          {item.report_count != null || item.rescue_count != null
                            ? `${item.report_count ?? 0}/${item.rescue_count ?? 0}`
                            : '—'}
                        </TableCell>
                        <TableCell className="tone-tabular font-mono text-xs text-[var(--tone-ink-faint)]">
                          {item.client_version ?? '—'}
                        </TableCell>
                        <TableCell
                          className="tone-tabular text-right text-xs text-[var(--tone-ink-muted)]"
                          title={formatDateTime(item.created_at)}
                        >
                          {formatAgo(item.created_at)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </div>
        )
      ) : null}
    </section>
  );
}
