import { Link, useLocation } from '@tanstack/react-router';
import { ArrowUpRight, Info, Menu, Monitor, Moon, Sun, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { cycleTheme, type ThemeMode } from '../lib/theme';
import { cn } from '../lib/utils';
import { GITHUB_URL, SITE_NAME } from '../site';
import { useTheme } from './ThemeProvider';
import { ToneButton } from './ui/button';

/**
 * 全站单层吸顶顶栏（对齐 Tone UI v1.2 & tonenote.chendahuang.com/zh/ai）：
 * - 单行 `h-16` + `max-w-[1320px]` + 独立 `.tone-glass-bar` 背景层（避免与激活胶囊叠双模糊）
 * - 居中 5 项零轨道液滴玻璃导航（`data-tone-glass-host` + `.tone-glass-pill-active` + `inline-grid` 锁宽）
 * - 右侧克制工具区（申请入册 + GitHub + 主题切换 + 移动端浮层菜单）
 */
const NAV_ITEMS = [
  { label: '首页', to: '/', match: (p: string) => p === '/' },
  { label: 'AI 广场', to: '/ai', match: (p: string) => p === '/ai' || p.startsWith('/ai/') },
  {
    label: '名单公示',
    to: '/lists/blacklist',
    match: (p: string) =>
      (p === '/lists' || p.startsWith('/lists/')) && !p.startsWith('/lists/apply'),
  },
  { label: '指南', to: '/guide', match: (p: string) => p.startsWith('/guide') },
] as const;

const THEME_META: Record<ThemeMode, { label: string; next: string }> = {
  system: { label: '跟随系统', next: '浅色模式' },
  light: { label: '浅色模式', next: '深色模式' },
  dark: { label: '深色模式', next: '跟随系统' },
};

function GithubIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="currentColor">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  );
}

const HELP_ALIGN = {
  start: '-left-20 sm:left-0',
  center: 'left-1/2 -translate-x-1/2',
  end: 'right-0',
} as const;

/**
 * 标题/控件旁的 `!` 辅助说明图标（Router-free）：
 * 悬浮或键盘聚焦触发 `.tone-glass-floating` 浮层提示；收起态 `hidden` 不撑宽移动端视口。
 */
export function HelpIcon({
  children,
  ariaLabel = '说明',
  align = 'start',
}: {
  children: ReactNode;
  ariaLabel?: string;
  align?: keyof typeof HELP_ALIGN;
}) {
  return (
    <span className="group relative inline-flex items-center align-middle">
      <button
        type="button"
        aria-label={ariaLabel}
        className="tone-focus inline-flex size-6 min-h-0 cursor-help items-center justify-center rounded-full border-0 bg-transparent p-0 text-[var(--tone-ink-muted)] shadow-none transition-colors duration-[var(--tone-dur-micro)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
      >
        <Info
          className="size-3.5 shrink-0"
          strokeWidth={1.5}
          absoluteStrokeWidth
          aria-hidden="true"
        />
      </button>
      <span
        role="tooltip"
        data-tone-glass-surface="true"
        style={{ zIndex: 'var(--tone-z-tooltip)' }}
        className={cn(
          'tone-glass-floating pointer-events-none absolute top-full mt-2 hidden w-64 max-w-[calc(100vw-2rem)] rounded-[var(--tone-radius-md)] border px-3.5 py-3 text-left text-[length:var(--tone-text-sm)] leading-relaxed font-normal text-[var(--tone-ink-secondary)] [corner-shape:var(--tone-corner-shape)] group-focus-within:block group-hover:block sm:w-72',
          HELP_ALIGN[align],
        )}
      >
        {children}
      </span>
    </span>
  );
}

const NAV_LINK_BASE =
  'tone-focus relative inline-flex h-[var(--tone-control-h-sm)] shrink-0 items-center justify-center rounded-full [corner-shape:round] px-3.5 text-[length:var(--tone-text-sm)] whitespace-nowrap no-underline select-none transition-[color,background-color] duration-[var(--tone-dur-micro)] ease-[var(--tone-ease-out)]';

export function SiteHeader({ withApply = false }: { withApply?: boolean }) {
  const { mode, setMode } = useTheme();
  const pathname = useLocation().pathname;
  const [openPath, setOpenPath] = useState<string | null>(null);
  const mobileOpen = openPath === pathname;
  const isApplyActive = pathname === '/lists/apply' || pathname.startsWith('/lists/apply/');

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenPath(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  return (
    <header
      className="tone-vt-persist-header sticky top-0 h-16"
      style={{ zIndex: 'var(--tone-z-header)' }}
    >
      {/* 独立背景玻璃层：避免将 backdrop-filter 挂在 <header> 自身导致嵌套玻璃发灰或限制移动端抽屉定位 */}
      <div
        aria-hidden="true"
        data-tone-glass-surface="true"
        className="tone-glass-bar pointer-events-none absolute inset-0 border-b"
      />

      <div className="relative mx-auto flex h-full max-w-[1320px] items-center justify-between gap-3 px-[var(--tone-page-px)]">
        {/* 左侧：品牌 */}
        <Link
          to="/"
          aria-label={SITE_NAME}
          className="tone-focus flex shrink-0 items-center gap-2.5 rounded-[var(--tone-radius-md)] py-1 no-underline"
        >
          <img
            src="/assets/avatar.png"
            alt=""
            width={28}
            height={28}
            className="size-7 rounded-full border border-[var(--tone-border-subtle)]"
          />
          <span className="text-[length:var(--tone-text-caption)] font-semibold whitespace-nowrap text-[var(--tone-ink)]">
            {SITE_NAME}
          </span>
        </Link>

        {/* 中间：5 项零轨道液滴玻璃导航（桌面端居中） */}
        <nav
          aria-label="主导航"
          data-tone-glass-host="true"
          className="tone-no-scrollbar hidden items-center gap-0.5 bg-transparent md:flex"
        >
          {NAV_ITEMS.map((item) => {
            const active = item.match(pathname);
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                data-tone-glass-surface={active ? 'true' : undefined}
                className={cn(
                  NAV_LINK_BASE,
                  active
                    ? 'tone-glass-pill-active font-medium text-[var(--tone-ink)]'
                    : 'border border-transparent bg-transparent font-normal text-[var(--tone-ink-secondary)] hover:text-[var(--tone-ink)]',
                )}
              >
                <span className="inline-grid place-items-center">
                  <span
                    aria-hidden="true"
                    className="invisible col-start-1 row-start-1 font-semibold"
                  >
                    {item.label}
                  </span>
                  <span className="col-start-1 row-start-1">{item.label}</span>
                </span>
              </Link>
            );
          })}
          {/* 周刊是独立 Worker（feedsieve.win/weekly），走原生 <a> 整页跳转 */}
          <a
            href="/weekly/"
            className={cn(
              NAV_LINK_BASE,
              'gap-1 border border-transparent bg-transparent font-normal text-[var(--tone-ink-secondary)] hover:text-[var(--tone-ink)]',
            )}
          >
            <span>周刊</span>
            <ArrowUpRight
              className="size-3.5 text-[var(--tone-ink-faint)]"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
          </a>
        </nav>

        {/* 右侧：克制动作区 */}
        <div className="flex shrink-0 items-center gap-1.5">
          {withApply && (
            <ToneButton
              variant={isApplyActive ? 'primary' : 'secondary'}
              size="sm"
              aria-current={isApplyActive ? 'page' : undefined}
              render={<Link to="/lists/apply" />}
              className="hidden sm:inline-flex"
            >
              申请入册
            </ToneButton>
          )}

          <ToneButton
            variant="ghost"
            size="icon-sm"
            render={
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="GitHub 开源仓库"
                title="GitHub 开源仓库"
              />
            }
            className="tone-press-icon text-[var(--tone-ink-secondary)] hover:text-[var(--tone-ink)]"
          >
            <GithubIcon className="size-4" />
          </ToneButton>

          <ToneButton
            variant="ghost"
            size="icon-sm"
            onClick={() => setMode(cycleTheme(mode))}
            aria-label={`主题：${THEME_META[mode].label}，点击切换为${THEME_META[mode].next}`}
            title={`主题：${THEME_META[mode].label}（点击切换为${THEME_META[mode].next}）`}
            className="tone-press-icon text-[var(--tone-ink-secondary)] hover:text-[var(--tone-ink)]"
          >
            <Sun
              className="theme-icon theme-icon-light size-4"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
            <Moon
              className="theme-icon theme-icon-dark size-4"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
            <Monitor
              className="theme-icon theme-icon-system size-4"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
          </ToneButton>

          <ToneButton
            variant="ghost"
            size="icon-sm"
            onClick={() => setOpenPath((prev) => (prev === pathname ? null : pathname))}
            aria-expanded={mobileOpen}
            aria-controls="site-mobile-nav"
            aria-label={mobileOpen ? '关闭导航菜单' : '打开导航菜单'}
            className="tone-press-icon text-[var(--tone-ink-secondary)] hover:text-[var(--tone-ink)] md:hidden"
          >
            {mobileOpen ? (
              <X className="size-4" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
            ) : (
              <Menu className="size-4" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
            )}
          </ToneButton>
        </div>
      </div>

      {/* 移动端浮层菜单（仅 md 以下展开，使用 .tone-glass-floating） */}
      {mobileOpen && (
        <nav
          id="site-mobile-nav"
          aria-label="移动端导航"
          data-tone-glass-surface="true"
          style={{ zIndex: 'var(--tone-z-popover)' }}
          className="tone-glass-floating absolute inset-x-4 top-[calc(100%+0.5rem)] rounded-[var(--tone-radius-lg)] border p-2 [corner-shape:var(--tone-corner-shape)] md:hidden"
        >
          <div className="flex flex-col gap-0.5">
            {NAV_ITEMS.map((item) => {
              const active = item.match(pathname);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setOpenPath(null)}
                  className={cn(
                    'tone-focus flex h-10 items-center rounded-[var(--tone-radius-md)] px-3 text-[length:var(--tone-text-caption)] no-underline transition-colors duration-[var(--tone-dur-micro)]',
                    active
                      ? 'bg-[var(--tone-bg-selected)] font-medium text-[var(--tone-ink)]'
                      : 'font-normal text-[var(--tone-ink-secondary)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]',
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
            <a
              href="/weekly/"
              className="tone-focus flex h-10 items-center justify-between rounded-[var(--tone-radius-md)] px-3 text-[length:var(--tone-text-caption)] font-normal text-[var(--tone-ink-secondary)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
            >
              <span>周刊</span>
              <ArrowUpRight
                className="size-3.5 text-[var(--tone-ink-faint)]"
                strokeWidth={1.5}
                absoluteStrokeWidth
                aria-hidden="true"
              />
            </a>
            {withApply && (
              <div className="mt-1 border-t border-[var(--tone-border-subtle)] pt-2">
                <ToneButton
                  variant={isApplyActive ? 'primary' : 'secondary'}
                  size="sm"
                  aria-current={isApplyActive ? 'page' : undefined}
                  render={<Link to="/lists/apply" onClick={() => setOpenPath(null)} />}
                  className="w-full"
                >
                  申请入册
                </ToneButton>
              </div>
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
