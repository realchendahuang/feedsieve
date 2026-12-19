import { useQuery } from '@tanstack/react-query';
import { Link, Outlet } from '@tanstack/react-router';
import {
  CircleAlert,
  ClipboardList,
  History,
  Inbox,
  LayoutDashboard,
  Menu,
  MessageSquareWarning,
  Monitor,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  UserRoundX,
  UserSearch,
} from 'lucide-react';
import React from 'react';
import { getApplications } from '../lib/api';
import { errorText, isAuthError } from '../lib/errors';
import { useDocumentTitle } from '../lib/hooks';
import { cycleTheme, type ThemeMode } from '../lib/theme';
import { cn } from '../lib/utils';
import { AdminEmptyGlyph } from './admin-primitives';
import { useTheme } from './theme-provider';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogTitle } from './ui/dialog';
import { Skeleton } from './ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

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

const THEME_OPTIONS: ReadonlyArray<{ value: ThemeMode; label: string; icon: React.ElementType }> = [
  { value: 'system', label: '跟随系统', icon: Monitor },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
];

const THEME_LABEL: Record<ThemeMode, string> = {
  system: '跟随系统',
  light: '浅色',
  dark: '深色',
};

const navItemClass =
  'tone-focus group flex items-center gap-2.5 rounded-[var(--tone-radius-md)] px-3 py-2 text-[length:var(--tone-text-caption)] font-normal whitespace-nowrap text-[var(--tone-ink-secondary)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)] data-[status=active]:bg-[var(--tone-bg-surface)] data-[status=active]:font-medium data-[status=active]:text-[var(--tone-ink)] data-[status=active]:shadow-[var(--tone-shadow-xs)]';

function MobileThemeButton() {
  const { mode, setMode } = useTheme();
  const nextMode = cycleTheme(mode);
  const ActiveIcon = mode === 'dark' ? Moon : mode === 'light' ? Sun : Monitor;

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      data-testid="sidebar-theme-cycle"
      className="tone-press-icon shrink-0"
      onClick={() => setMode(nextMode)}
      aria-label={`外观：${THEME_LABEL[mode]}，切换为${THEME_LABEL[nextMode]}`}
      title={`外观：${THEME_LABEL[mode]}（点击切换为${THEME_LABEL[nextMode]}）`}
    >
      <ActiveIcon className="size-4" strokeWidth={1.5} absoluteStrokeWidth />
    </Button>
  );
}

function ThemeSwitcher() {
  const { mode, setMode } = useTheme();

  return (
    <div className="mt-auto hidden border-t border-[var(--tone-border-subtle)] pt-3 md:block">
      <div
        role="radiogroup"
        aria-label="外观模式"
        data-testid="sidebar-theme-switcher"
        className="grid grid-cols-3 gap-0.5 rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] p-0.5"
      >
        {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
          const active = mode === value;
          return (
            <Button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={label}
              title={label}
              data-theme-option={value}
              variant="ghost"
              size="xs"
              onClick={() => setMode(value)}
              className={cn(
                'h-7 w-full rounded-[var(--tone-radius-sm)] px-0 text-[var(--tone-ink-muted)] shadow-none transition-[background-color,color,box-shadow] duration-[var(--tone-dur-micro)] ease-[var(--tone-ease-out)]',
                active
                  ? 'bg-[var(--tone-bg-surface)] text-[var(--tone-ink)] shadow-[var(--tone-shadow-xs)] hover:bg-[var(--tone-bg-surface)] dark:shadow-[var(--tone-specular-top),var(--tone-shadow-xs)]'
                  : 'hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]',
              )}
            >
              <Icon className="size-3.5" strokeWidth={1.5} absoluteStrokeWidth />
            </Button>
          );
        })}
      </div>
    </div>
  );
}

function NavLinks({
  pendingAppCount,
  onNavigate,
}: {
  pendingAppCount: number;
  onNavigate?: () => void;
}) {
  return (
    <>
      {navigation.map(({ to, label, icon: Icon }) => {
        const badgeCount = to === '/applications' ? pendingAppCount : 0;
        return (
          <Link
            key={to}
            to={to}
            onClick={onNavigate}
            activeOptions={to === '/' ? { exact: true } : undefined}
            className={navItemClass}
          >
            <Icon
              className="size-4 shrink-0 text-[var(--tone-ink-muted)] transition-colors group-hover:text-[var(--tone-ink)] group-data-[status=active]:text-[var(--tone-ink)]"
              strokeWidth={1.5}
              absoluteStrokeWidth
            />
            <span className="flex-1">{label}</span>
            {badgeCount > 0 ? (
              <span
                aria-label={`${badgeCount} 条待处理`}
                className="tone-tabular inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--tone-warning-soft)] px-1.5 text-xs font-semibold text-[var(--tone-warning-ink)]"
              >
                {badgeCount > 99 ? '99+' : badgeCount}
              </span>
            ) : null}
          </Link>
        );
      })}
    </>
  );
}

export function Layout() {
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const pendingApps = useQuery({
    queryKey: ['applications', { status: 'verified' }],
    queryFn: ({ signal }) => getApplications({ status: 'verified' }, signal),
    staleTime: 60_000,
    retry: false,
  });
  const pendingAppCount = pendingApps.data?.entries.length ?? 0;

  return (
    <div
      data-tone-density="default"
      className="relative flex min-h-svh flex-col bg-[var(--tone-bg)] md:flex-row"
    >
      {/* 实色暖灰侧边栏（Tone UI 严禁给侧边栏加玻璃模糊与装饰性光晕） */}
      <aside className="tone-vt-persist-sidebar tone-scrollbar sticky top-0 z-20 flex shrink-0 flex-row items-center justify-between gap-3 border-b border-[var(--tone-border)] bg-[var(--tone-bg-sidebar)] px-4 py-2.5 md:h-svh md:w-52 md:flex-col md:items-stretch md:justify-start md:gap-5 md:overflow-y-auto md:border-r md:border-b-0 md:px-3 md:py-5">
        <Link
          to="/"
          className="tone-focus flex shrink-0 items-center gap-2 rounded-[var(--tone-radius-md)] px-1.5 py-0.5 no-underline"
        >
          <span className="inline-flex size-7 items-center justify-center rounded-[var(--tone-radius-md)] bg-[var(--tone-primary)] text-[var(--tone-ink-on-primary)] shadow-[var(--tone-bevel-primary)]">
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
          </span>
          <div className="flex items-center gap-1.5">
            <span className="text-[length:var(--tone-text-base)] font-semibold text-[var(--tone-ink)]">
              FeedSieve
            </span>
            <span className="rounded-full bg-[var(--tone-bg-stage)] px-1.5 py-0.5 text-xs font-medium text-[var(--tone-ink-secondary)]">
              Admin
            </span>
          </div>
        </Link>

        {/* 移动端操作区：主题切换 + 抽屉导航入口（消除 9 项水平挤切） */}
        <div className="flex items-center gap-1 md:hidden">
          <MobileThemeButton />
          <Button
            variant="ghost"
            size="icon-sm"
            data-testid="mobile-nav-toggle"
            className="relative shrink-0"
            aria-label={
              pendingAppCount > 0 ? `打开导航（${pendingAppCount} 条待处理）` : '打开导航'
            }
            aria-expanded={mobileNavOpen}
            aria-controls="admin-mobile-nav"
            onClick={() => setMobileNavOpen(true)}
          >
            <Menu className="size-4" strokeWidth={1.75} absoluteStrokeWidth />
            {pendingAppCount > 0 ? (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-[var(--tone-warning)]"
              />
            ) : null}
          </Button>
        </div>

        {/* 桌面端固定侧边导航 */}
        <nav aria-label="管理导航" className="hidden md:flex md:flex-none md:flex-col md:gap-1">
          <NavLinks pendingAppCount={pendingAppCount} />
        </nav>
        <ThemeSwitcher />
      </aside>

      {/* 移动端导航抽屉（基于 @base-ui/react/dialog：天然支持 Esc 关闭、焦点锁定与回归） */}
      <Dialog open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <DialogContent
          id="admin-mobile-nav"
          data-testid="mobile-nav-drawer"
          className="fixed top-0 right-0 left-auto flex h-dvh max-h-dvh w-64 max-w-[82vw] translate-x-0 translate-y-0 flex-col gap-4 rounded-none border-0 border-l border-[var(--tone-border)] bg-[var(--tone-bg-sidebar)] p-4 shadow-[var(--tone-shadow-lg)] backdrop-blur-none sm:max-w-[82vw]"
        >
          <DialogTitle className="pr-8 text-[length:var(--tone-text-base)] font-semibold text-[var(--tone-ink)]">
            管理导航
          </DialogTitle>
          <nav
            aria-label="移动端管理导航"
            className="tone-scrollbar flex flex-1 flex-col gap-1 overflow-y-auto"
          >
            <NavLinks
              pendingAppCount={pendingAppCount}
              onNavigate={() => setMobileNavOpen(false)}
            />
          </nav>
        </DialogContent>
      </Dialog>

      <main className="tone-vt-main relative min-w-0 flex-1 px-4 py-5 md:px-7 md:py-6 lg:px-10">
        <div className="mx-auto w-full max-w-6xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

export function PageHeader({
  title,
  count,
  hint,
  children,
}: {
  title: string;
  count?: number;
  hint?: string;
  children?: React.ReactNode;
}) {
  useDocumentTitle(title);
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--tone-border)] pb-3.5">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-semibold text-[var(--tone-ink)]">{title}</h1>
        {count !== undefined ? (
          <span className="tone-tabular rounded-full bg-[var(--tone-bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--tone-ink-muted)]">
            {count}
          </span>
        ) : null}
        {hint ? <Hint text={hint} /> : null}
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </header>
  );
}

/** 辅助说明收进 `!` 图标，悬浮才显示（Tone UI Floating Glass Tooltip）。 */
export function Hint({ text }: { text: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        className="tone-focus inline-flex min-h-0 cursor-help items-center rounded-full border-0 bg-transparent p-0 text-[var(--tone-ink-faint)] shadow-none transition-colors hover:bg-transparent hover:text-[var(--tone-ink)]"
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
    <div aria-busy="true" aria-label="加载中" className="mt-5 space-y-2.5">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-11 w-full rounded-[var(--tone-radius-lg)]" />
      ))}
    </div>
  );
}

export function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  // Access 会话过期（401）后重试 API 永远失败，需要整页重载走边缘登录。
  const message = errorText(error);
  const needsRelogin = isAuthError(error);
  return (
    <div
      role="alert"
      className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[var(--tone-radius-lg)] border border-[var(--tone-danger-border)] bg-[var(--tone-danger-soft)] px-4 py-3.5 text-[length:var(--tone-text-caption)] text-[var(--tone-ink)]"
    >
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

export function NotFoundView() {
  useDocumentTitle('页面不存在');
  return (
    <section className="admin-empty-enter flex min-h-[50vh] flex-col items-center justify-center gap-3 text-center">
      <AdminEmptyGlyph variant="not-found" />
      <div className="tone-tabular font-sans text-sm text-[var(--tone-ink-muted)]">404</div>
      <div className="text-[length:var(--tone-text-base)] font-medium text-[var(--tone-ink)]">
        页面不存在
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
        <Button variant="default" size="sm" render={<Link to="/" />}>
          返回概览
        </Button>
        <Button variant="outline" size="sm" render={<Link to="/accounts" />}>
          账号黑名单
        </Button>
      </div>
    </section>
  );
}

export function RouteErrorView({ error, reset }: { error: unknown; reset: () => void }) {
  return (
    <section className="admin-page-enter">
      <PageHeader title="页面异常">
        <Button variant="outline" size="sm" render={<Link to="/" />}>
          返回概览
        </Button>
      </PageHeader>
      <LoadError error={error} onRetry={reset} />
    </section>
  );
}
