import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BookOpen,
  Clock,
  Flame,
  HeartHandshake,
  Layers,
  ShieldCheck,
  Tag,
  UserSearch,
} from 'lucide-react';
import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Hint, LoadError, Loading, PageHeader } from '../components/layout';
import { getDashboard } from '../lib/api';

type MetricTone = 'neutral' | 'success' | 'warning';

interface Metric {
  label: string;
  value: string | number | null;
  hint?: string;
  icon: React.ElementType;
  tone?: MetricTone;
}

const TONE_ICON: Record<MetricTone, string> = {
  neutral: 'bg-[var(--tone-bg-subtle)] text-[var(--tone-ink-secondary)]',
  success: 'bg-[var(--tone-success-soft)] text-[var(--tone-success-ink)]',
  warning: 'bg-[var(--tone-warning-soft)] text-[var(--tone-warning-ink)]',
};

function MetricCard({ metric }: { metric: Metric }) {
  const Icon = metric.icon;
  const iconCls = TONE_ICON[metric.tone ?? 'neutral'];
  return (
    <Card className="py-0">
      <CardContent className="space-y-2.5 p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-muted)]">
            {metric.label}
          </span>
          <div
            className={`flex size-8 items-center justify-center rounded-[var(--tone-radius-md)] ${iconCls}`}
          >
            <Icon className="size-4" strokeWidth={1.5} absoluteStrokeWidth />
          </div>
        </div>
        <div className="flex items-baseline gap-2">
          <div className="tone-tabular truncate text-3xl font-semibold text-[var(--tone-ink)]">
            {metric.value ?? '—'}
          </div>
          {metric.hint ? <Hint text={metric.hint} /> : null}
        </div>
      </CardContent>
    </Card>
  );
}

export function DashboardPage() {
  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: getDashboard,
    refetchInterval: 30_000,
  });
  const metrics: Metric[] = [
    {
      label: '社区名单',
      value: dashboard.data?.community_listed ?? null,
      hint: '当前公开名单里的社区账号（政策 v4：净票 ≥3 加独立性，或 2 票加规则命中佐证；已注销不算）',
      icon: ShieldCheck,
    },
    {
      label: '社区候选',
      value: dashboard.data?.community_candidates ?? null,
      hint: '有票但不在公开名单里的账号',
      icon: UserSearch,
    },
    {
      label: '维护名单',
      value: dashboard.data?.maintainer_entries ?? null,
      icon: BookOpen,
    },
    {
      label: '公开条目',
      value: dashboard.data?.public_entries ?? null,
      hint: '客户端实际下载的最终名单大小',
      icon: Layers,
      tone: 'success',
    },
    {
      label: '24h 举报',
      value: dashboard.data?.reports_last_24h ?? null,
      hint: '按安装 × 账号去重后的活跃记录，不是请求次数',
      icon: Flame,
    },
    {
      label: '24h 活跃',
      value: dashboard.data?.active_installations_last_24h ?? null,
      icon: Activity,
    },
    {
      label: '快照延迟',
      value:
        dashboard.data?.snapshot_lag_seconds != null
          ? `${dashboard.data.snapshot_lag_seconds}s`
          : null,
      hint: '名单生成与当前时间的差距',
      icon: Clock,
    },
    {
      label: '误标反馈',
      value: dashboard.data?.false_positive_feedback ?? null,
      hint: '去重后的当前抢救关系数',
      icon: HeartHandshake,
      tone: 'warning',
    },
  ];
  return (
    <section>
      <PageHeader title="概览" />
      {dashboard.isPending ? (
        <Loading rows={2} />
      ) : dashboard.isError ? (
        <LoadError error={dashboard.error} onRetry={() => void dashboard.refetch()} />
      ) : (
        <>
          <div className="mt-6 grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            {metrics.map((metric) => (
              <MetricCard key={metric.label} metric={metric} />
            ))}
          </div>
          <div className="mt-5 inline-flex items-center gap-2 rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-surface)] px-4 py-2.5 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)] shadow-[var(--tone-shadow-border),var(--tone-shadow-xs)] dark:shadow-[var(--tone-specular-top),var(--tone-shadow-border),var(--tone-shadow-xs)]">
            <Tag className="size-3.5 text-[var(--tone-ink-secondary)]" strokeWidth={1.5} />
            <span>名单快照版本</span>
            <strong className="font-mono font-medium text-[var(--tone-ink)]">
              {dashboard.data?.snapshot_version ?? '—'}
            </strong>
          </div>
        </>
      )}
    </section>
  );
}
