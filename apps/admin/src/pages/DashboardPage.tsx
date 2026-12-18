import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowUpRight, Copy, Tag } from 'lucide-react';
import React from 'react';
import { MetricSkeleton, RefreshButton } from '@/components/admin-primitives';
import { Hint, LoadError, PageHeader } from '@/components/layout';
import { getDashboard } from '@/lib/api';
import { formatAgo, formatDateTime, formatDuration, formatNumber } from '@/lib/format';
import { copyToClipboard } from '@/lib/hooks';
import { cn } from '@/lib/utils';

type MetricTone = 'neutral' | 'success' | 'warning' | 'danger';

interface Metric {
  label: string;
  value: string;
  hint?: string;
  title?: string;
  tone?: MetricTone;
  to?: string;
  search?: Record<string, string>;
}

const VALUE_TONE: Record<MetricTone, string> = {
  neutral: 'text-[var(--tone-ink)]',
  success: 'text-[var(--tone-success-ink)]',
  warning: 'text-[var(--tone-warning-ink)]',
  danger: 'text-[var(--tone-danger-ink)]',
};

function lagTone(lag: number | null | undefined): MetricTone {
  if (lag == null) return 'neutral';
  if (lag >= 21_600) return 'danger';
  if (lag >= 3_600) return 'warning';
  return 'neutral';
}

function MetricTile({ metric }: { metric: Metric }) {
  const tone = metric.tone ?? 'neutral';
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-muted)]">
          {metric.label}
          {metric.hint ? <Hint text={metric.hint} /> : null}
        </span>
        {metric.to ? (
          <ArrowUpRight
            className="size-3.5 text-[var(--tone-ink-faint)] transition-transform duration-[var(--tone-dur-micro)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--tone-ink)]"
            strokeWidth={1.5}
          />
        ) : null}
      </div>
      <div
        title={metric.title}
        className={cn(
          'tone-tabular mt-2 truncate text-3xl font-semibold tracking-tight',
          VALUE_TONE[tone],
        )}
      >
        {metric.value}
      </div>
    </>
  );

  const surfaceCls =
    'group block rounded-[var(--tone-radius-lg)] bg-[var(--tone-bg-card)] px-4 py-4 shadow-[var(--tone-shadow-border),var(--tone-shadow-card)] transition-colors duration-[var(--tone-dur-micro)] dark:shadow-[var(--tone-specular-top),var(--tone-shadow-border),var(--tone-shadow-card)]';

  if (metric.to) {
    return (
      <Link
        to={metric.to}
        search={metric.search as never}
        className={cn(surfaceCls, 'tone-focus no-underline hover:bg-[var(--tone-bg-hover)]')}
      >
        {body}
      </Link>
    );
  }
  return <div className={surfaceCls}>{body}</div>;
}

export function DashboardPage() {
  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: ({ signal }) => getDashboard(signal),
    refetchInterval: 30_000,
  });

  const data = dashboard.data;
  const metrics: Metric[] = [
    {
      label: '社区名单',
      value: formatNumber(data?.community_listed),
      hint: '当前公开名单里的社区账号（政策 v4：净票 ≥3 加独立性，或 2 票加规则命中佐证；已注销不算）',
      to: '/community',
      search: { net: '3+' },
    },
    {
      label: '社区候选',
      value: formatNumber(data?.community_candidates),
      hint: '有票但不在公开名单里的账号',
      to: '/community',
    },
    {
      label: '维护名单',
      value: formatNumber(data?.maintainer_entries),
      to: '/accounts',
    },
    {
      label: '公开条目',
      value: formatNumber(data?.public_entries),
      hint: '客户端实际下载的最终名单大小',
      tone: 'success',
      to: '/releases',
      search: { kind: 'accounts' },
    },
    {
      label: '24h 举报',
      value: formatNumber(data?.reports_last_24h),
      hint: '按安装 × 账号去重后的活跃记录，不是请求次数',
      to: '/community',
    },
    {
      label: '24h 活跃',
      value: formatNumber(data?.active_installations_last_24h),
    },
    {
      label: '快照延迟',
      value: data?.snapshot_lag_seconds != null ? formatDuration(data.snapshot_lag_seconds) : '—',
      title: data?.snapshot_lag_seconds != null ? `${data.snapshot_lag_seconds} 秒` : undefined,
      hint: '名单生成与当前时间的差距',
      tone: lagTone(data?.snapshot_lag_seconds),
      to: '/releases',
      search: { kind: 'accounts' },
    },
    {
      label: '误标反馈',
      value: formatNumber(data?.false_positive_feedback),
      hint: '去重后的当前抢救关系数',
      tone: (data?.false_positive_feedback ?? 0) > 0 ? 'warning' : 'neutral',
      to: '/feedback',
      search: { tab: 'reports' },
    },
  ];

  return (
    <section>
      <PageHeader title="概览">
        <RefreshButton fetching={dashboard.isFetching} onRefresh={() => void dashboard.refetch()} />
      </PageHeader>
      {dashboard.isPending ? (
        <MetricSkeleton />
      ) : dashboard.isError ? (
        <LoadError error={dashboard.error} onRetry={() => void dashboard.refetch()} />
      ) : (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {metrics.map((metric) => (
              <MetricTile key={metric.label} metric={metric} />
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-surface)] px-4 py-2.5 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)] shadow-[var(--tone-shadow-border),var(--tone-shadow-xs)] dark:shadow-[var(--tone-specular-top),var(--tone-shadow-border),var(--tone-shadow-xs)]">
            <span className="inline-flex items-center gap-1.5">
              <Tag className="size-3.5 text-[var(--tone-ink-secondary)]" strokeWidth={1.5} />
              <span>快照版本</span>
              <strong className="tone-tabular font-mono font-medium text-[var(--tone-ink)]">
                {data?.snapshot_version ?? '—'}
              </strong>
              {data?.snapshot_version ? (
                <button
                  type="button"
                  onClick={() => void copyToClipboard(data.snapshot_version!, '快照版本号')}
                  aria-label="复制快照版本号"
                  title="复制版本号"
                  className="admin-bare-btn tone-focus inline-flex size-6 min-h-0 cursor-pointer items-center justify-center rounded-[var(--tone-radius-sm)] border-0 bg-transparent p-0 text-[var(--tone-ink-faint)] shadow-none transition-colors hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
                >
                  <Copy className="size-3" strokeWidth={1.5} />
                </button>
              ) : null}
            </span>
            {data?.snapshot_generated_at ? (
              <span className="tone-tabular" title={formatDateTime(data.snapshot_generated_at)}>
                生成于 {formatAgo(data.snapshot_generated_at)}
              </span>
            ) : null}
            <Link
              to="/releases"
              search={{ kind: 'accounts' }}
              className="tone-focus ml-auto inline-flex items-center gap-1 rounded-[var(--tone-radius-sm)] font-medium text-[var(--tone-ink-secondary)] no-underline hover:text-[var(--tone-ink)]"
            >
              发布记录
              <ArrowUpRight className="size-3.5" strokeWidth={1.5} />
            </Link>
          </div>
        </>
      )}
    </section>
  );
}
