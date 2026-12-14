import { Link, Outlet } from '@tanstack/react-router';
import {
  ClipboardList,
  History,
  Inbox,
  LayoutDashboard,
  MessageSquareWarning,
  CircleAlert,
  Settings,
  ShieldCheck,
  UserRoundX,
  UserSearch,
} from 'lucide-react';
import React from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { errorText } from '../lib/errors';

const navigation = [
  { to: '/', label: '概览', icon: LayoutDashboard },
  { to: '/accounts', label: '账号', icon: UserRoundX },
  { to: '/community', label: '候选', icon: UserSearch },
  { to: '/verified', label: '验证正常', icon: ShieldCheck },
  { to: '/applications', label: '公示申请', icon: ClipboardList },
  { to: '/keywords', label: '词库', icon: MessageSquareWarning },
  { to: '/feedback', label: '反馈', icon: Inbox },
  { to: '/releases', label: '发布', icon: History },
  { to: '/settings', label: '设置', icon: Settings },
] as const;

const navItemClass =
  'tone-focus group flex items-center gap-2.5 rounded-[var(--tone-radius-md)] px-3 py-2 text-[length:var(--tone-text-caption)] font-normal whitespace-nowrap text-[var(--tone-ink-secondary)] transition-colors duration-[var(--tone-dur-micro)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)] data-[status=active]:bg-[var(--tone-bg-surface)] data-[status=active]:font-medium data-[status=active]:text-[var(--tone-ink)] data-[status=active]:shadow-[var(--tone-shadow-xs)]';

export function Layout() {
  return (
    <div
      data-tone-density="default"
      className="relative flex min-h-svh flex-col bg-[var(--tone-bg)] md:flex-row"
    >
      {/* 实色暖灰侧边栏（Tone UI 严禁给侧边栏加玻璃模糊与装饰性光晕） */}
      <aside className="tone-vt-persist-sidebar flex shrink-0 flex-row items-center gap-4 border-b border-[var(--tone-border)] bg-[var(--tone-bg-sidebar)] px-4 py-3 md:w-56 md:flex-col md:items-stretch md:gap-6 md:border-r md:border-b-0 md:px-3.5 md:py-6">
        <div className="flex items-center gap-2.5 px-1.5 py-0.5">
          <div className="flex size-8 items-center justify-center rounded-[var(--tone-radius-md)] bg-[var(--tone-primary)] text-[var(--tone-ink-on-primary)] shadow-[var(--tone-bevel-primary)]">
            <svg
              aria-hidden="true"
              className="size-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 3.25 5 6.1v5.15c0 4.3 2.82 7.7 7 9.5 4.18-1.8 7-5.2 7-9.5V6.1L12 3.25Z" />
              <path d="m8.6 12 2.15 2.15 4.75-5" />
            </svg>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[length:var(--tone-text-base)] font-semibold text-[var(--tone-ink)]">
              FeedSieve
            </span>
            <span className="rounded-full bg-[var(--tone-bg-stage)] px-2 py-0.5 text-xs font-medium text-[var(--tone-ink-secondary)]">
              Admin
            </span>
          </div>
        </div>
        <nav
          aria-label="管理导航"
          className="tone-no-scrollbar flex gap-1 overflow-x-auto md:flex-col"
        >
          {navigation.map(({ to, label, icon: Icon }) => (
            <Link key={to} to={to} className={navItemClass}>
              <Icon
                className="size-4 shrink-0 text-[var(--tone-ink-muted)] transition-colors group-hover:text-[var(--tone-ink)] group-data-[status=active]:text-[var(--tone-ink)]"
                strokeWidth={1.5}
                absoluteStrokeWidth
              />
              {label}
            </Link>
          ))}
        </nav>
      </aside>
      <main className="tone-vt-main relative min-w-0 flex-1 px-5 py-7 md:px-8 lg:px-12">
        <div className="mx-auto w-full max-w-6xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

export function PageHeader({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--tone-border)] pb-3.5">
      <h1 className="text-2xl font-semibold text-[var(--tone-ink)]">{title}</h1>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </header>
  );
}

/** 辅助说明收进 `!` 图标，悬浮才显示（Tone UI Floating Glass Tooltip）。 */
export function Hint({ text }: { text: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        className="tone-focus inline-flex cursor-help items-center rounded-full text-[var(--tone-ink-faint)] transition-colors hover:text-[var(--tone-ink)]"
        aria-label={text}
      >
        <CircleAlert className="size-3.5" strokeWidth={1.5} absoluteStrokeWidth />
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}

export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div className="mt-6 space-y-3">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-12 w-full rounded-[var(--tone-radius-lg)]" />
      ))}
    </div>
  );
}

export function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  // Access 会话过期（401）后重试 API 永远失败，需要整页重载走边缘登录。
  const message = errorText(error);
  const needsRelogin = message === 'access_required' || message === 'http_401';
  return (
    <div className="mt-6 flex flex-col items-start gap-3 rounded-[var(--tone-radius-lg)] border border-[var(--tone-danger-border)] bg-[var(--tone-danger-soft)] p-5 text-[length:var(--tone-text-caption)] text-[var(--tone-ink)]">
      <span className="font-medium text-[var(--tone-danger-ink)]">{message}</span>
      {needsRelogin ? (
        <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
          重新登录
        </Button>
      ) : (
        <Button variant="outline" size="sm" onClick={onRetry}>
          重试
        </Button>
      )}
    </div>
  );
}
