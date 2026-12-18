import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowUpRight, Monitor, Moon, Sun } from 'lucide-react';
import React from 'react';
import { InlineCopyButton } from '@/components/admin-primitives';
import { LoadError, Loading, PageHeader } from '@/components/layout';
import { useTheme } from '@/components/theme-provider';
import { Button } from '@/components/ui/button';
import { getMe } from '@/lib/api';
import type { ThemeMode } from '@/lib/theme';
import { cn } from '@/lib/utils';

const THEME_MODES: ReadonlyArray<{ value: ThemeMode; label: string; icon: React.ElementType }> = [
  { value: 'system', label: '跟随系统', icon: Monitor },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
];

export function SettingsPage() {
  const { mode, setMode } = useTheme();
  const me = useQuery({
    queryKey: ['me'],
    queryFn: ({ signal }) => getMe(signal),
  });

  return (
    <section className="admin-page-enter">
      <PageHeader title="后台设置" />
      <div className="mt-5 max-w-2xl divide-y divide-[var(--tone-border)] rounded-[var(--tone-radius-lg)] bg-[var(--tone-bg-card)] shadow-[var(--tone-shadow-border),var(--tone-shadow-card)] dark:shadow-[var(--tone-specular-top),var(--tone-shadow-border),var(--tone-shadow-card)]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="min-w-0">
            <div className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-muted)]">
              维护者身份
            </div>
            {me.isPending ? (
              <Loading rows={1} />
            ) : me.isError ? (
              <LoadError error={me.error} onRetry={() => void me.refetch()} />
            ) : (
              <div className="mt-1 flex items-center gap-1.5">
                <span className="text-[length:var(--tone-text-caption)] font-semibold break-all text-[var(--tone-ink)]">
                  {me.data.email}
                </span>
                <InlineCopyButton
                  value={me.data.email}
                  toastLabel="邮箱"
                  ariaLabel="复制邮箱"
                  className="size-6"
                  iconClassName="size-3.5"
                />
              </div>
            )}
          </div>
          <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
            刷新会话
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <span className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-muted)]">
            外观模式
          </span>
          <div
            role="radiogroup"
            aria-label="外观模式"
            className="inline-flex items-center gap-0.5 rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] p-0.5"
          >
            {THEME_MODES.map(({ value, label, icon: Icon }) => {
              const active = mode === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-active={active}
                  onClick={() => setMode(value)}
                  className={cn(
                    'admin-segment-btn tone-focus inline-flex min-h-0 cursor-pointer items-center gap-1.5 border-0 shadow-none transition-colors',
                    active &&
                      'bg-[var(--tone-bg-surface)] text-[var(--tone-ink)] shadow-[var(--tone-shadow-xs)]',
                  )}
                >
                  <Icon className="size-3.5" strokeWidth={1.5} />
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <span className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-muted)]">
            紧急工具
          </span>
          <Button variant="outline" size="sm" render={<Link to="/ai-reviews" />}>
            AI 号人工复核
            <ArrowUpRight className="size-3.5" strokeWidth={1.5} />
          </Button>
        </div>
      </div>
    </section>
  );
}
