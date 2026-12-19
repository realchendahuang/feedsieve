import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { Info, Menu, Monitor, Moon, Sun, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { cycleTheme, type ThemeMode } from '../lib/theme';
import { useToneGlassPill } from '../lib/use-tone-glass-pill';
import { cn } from '../lib/utils';
import { GITHUB_URL, SITE_NAME } from '../site';
import { useTheme } from './ThemeProvider';
import { ToneButton } from './ui/button';

/**
 * 全站单层吸顶顶栏（对齐 Tone UI v1.2 & tonenote.chendahuang.com/zh/ai）：
 * - 单行 `h-16` + `max-w-[1320px]` + 独立 `.tone-glass-bar` 背景层（避免与激活胶囊叠双模糊）
 * - 居中零轨道液滴玻璃导航（`data-tone-glass-host` + `.tone-glass-pill-active` + `inline-grid` 锁宽）
 * - 右侧克制工具区（申请入册 + GitHub + 主题切换 + 移动端浮层菜单）
 */
const NAV_ITEMS = [
  { label: '首页', to: '/', match: (p: string) => p === '/' },
  { label: '热榜', to: '/hot', match: (p: string) => p === '/hot' || p.startsWith('/hot/') },
  {
    label: '创作者',
    to: '/creators',
    match: (p: string) => p === '/creators' || p.startsWith('/creators/'),
  },
  {
    label: '规则包',
    to: '/packs',
    match: (p: string) => p === '/packs' || p.startsWith('/packs/'),
  },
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
 * 支持悬停、键盘聚焦与移动端点击展开；用 `pt-2` 桥接悬浮间隙且允许内部链接点击；
 * 展开后支持 Esc 或点击外部收起；收起态 `hidden` 不撑宽移动端视口。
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
  const [pinned, setPinned] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const tooltipId = useId();

  useEffect(() => {
    if (!pinned) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setPinned(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPinned(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pinned]);

  return (
    <span ref={rootRef} className="group relative inline-flex items-center align-middle">
      <ToneButton
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={ariaLabel}
        aria-expanded={pinned}
        aria-describedby={tooltipId}
        onClick={() => setPinned((prev) => !prev)}
        className={cn(
          'size-6 min-h-0 cursor-help rounded-full text-[var(--tone-ink-muted)] hover:text-[var(--tone-ink)]',
          pinned && 'bg-[var(--tone-bg-hover)] text-[var(--tone-ink)]',
        )}
      >
        <Info
          className="size-3.5 shrink-0"
          strokeWidth={1.5}
          absoluteStrokeWidth
          aria-hidden="true"
        />
      </ToneButton>
      <span
        id={tooltipId}
        role="tooltip"
        style={{ zIndex: 'var(--tone-z-tooltip)' }}
        className={cn(
          'absolute top-full pt-2',
          pinned ? 'block' : 'hidden group-focus-within:block group-hover:block',
          HELP_ALIGN[align],
        )}
      >
        <span
          data-tone-glass-surface="true"
          className="tone-glass-floating block w-64 max-w-[calc(100vw-2rem)] rounded-[var(--tone-radius-md)] border px-3.5 py-3 text-left text-[length:var(--tone-text-sm)] leading-relaxed font-normal text-[var(--tone-ink-secondary)] [corner-shape:var(--tone-corner-shape)] sm:w-72"
        >
          {children}
        </span>
      </span>
    </span>
  );
}

const NAV_LINK_BASE =
  'tone-focus relative inline-flex h-[var(--tone-control-h-sm)] shrink-0 items-center justify-center rounded-full [corner-shape:round] px-3.5 text-[length:var(--tone-text-sm)] whitespace-nowrap no-underline select-none transition-[color,background-color] duration-[var(--tone-dur-micro)] ease-[var(--tone-ease-out)]';

export function SiteHeader({ withApply = false }: { withApply?: boolean }) {
  const { mode, setMode } = useTheme();
  const pathname = useLocation().pathname;
  const navigate = useNavigate();
  const [openPath, setOpenPath] = useState<string | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const mobileOpen = openPath === pathname;
  const isApplyActive = pathname === '/lists/apply' || pathname.startsWith('/lists/apply/');
  const navValues = useMemo(() => NAV_ITEMS.map((item) => item.to), []);
  const activeNav = NAV_ITEMS.find((item) => item.match(pathname))?.to ?? null;
  const navPill = useToneGlassPill({
    activeValue: activeNav,
    items: navValues,
    onSelect: (to) => {
      void navigate({ to });
    },
  });

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenPath(null);
        menuBtnRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setOpenPath(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [mobileOpen]);

  return (
    <header
      ref={headerRef}
      className="tone-vt-persist-header sticky top-0 h-16"
      style={{ zIndex: 'var(--tone-z-header)' }}
    >
      <a
        href="#main-content"
        className="tone-focus sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-4 focus:z-[var(--tone-z-tooltip)] focus:inline-flex focus:h-9 focus:items-center focus:rounded-[var(--tone-radius-md)] focus:bg-[var(--tone-primary)] focus:px-3.5 focus:text-[length:var(--tone-text-sm)] focus:font-medium focus:text-[var(--tone-ink-on-primary)] focus:no-underline"
      >
        跳至正文
      </a>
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

        {/* 中间：零轨道灵动液态玻璃导航（桌面端居中） */}
        <nav
          ref={navPill.setHostRef}
          aria-label="主导航"
          {...navPill.hostProps}
          className="tone-no-scrollbar relative hidden items-center gap-0.5 bg-transparent md:flex"
        >
          <span
            ref={navPill.pillRef}
            aria-hidden="true"
            className="tone-glass-pill-active tone-pill-indicator"
            data-tone-glass-highlight=""
          />
          {NAV_ITEMS.map((item) => {
            const active = item.match(pathname);
            return (
              <Link
                key={item.to}
                ref={navPill.registerItem(item.to)}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                data-tone-glass-surface={active ? 'true' : undefined}
                onPointerDown={(e) => navPill.onItemPointerDown(e, item.to)}
                onClick={(e) => {
                  if (navPill.shouldSuppressClick()) e.preventDefault();
                }}
                onKeyDown={(e) => navPill.onItemKeyDown(e, item.to)}
                className={cn(
                  NAV_LINK_BASE,
                  'z-10',
                  active
                    ? 'tone-glass-pill-active tone-pill-item-active font-medium text-[var(--tone-ink)]'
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
            ref={menuBtnRef}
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
          className="tone-glass-floating absolute inset-x-4 top-[calc(100%+0.5rem)] tab-in rounded-[var(--tone-radius-lg)] border p-2 [corner-shape:var(--tone-corner-shape)] md:hidden"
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
