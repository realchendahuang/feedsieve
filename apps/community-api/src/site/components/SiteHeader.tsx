import { Link, useLocation } from '@tanstack/react-router';
import { Moon, Monitor, Sun, Info, BookOpen, ArrowRight, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { WEEKLY_BAR_STORAGE_KEY, cycleTheme, type ThemeMode } from '../lib/theme';
import { cn } from '../lib/utils';
import { SITE_NAME, GITHUB_URL } from '../site';
import { useTheme } from './ThemeProvider';

/**
 * 全站单层顶栏导航：首页 + AI 号广场 + 黑名单 + 白名单 + 抢救 + 词库 + 教程。
 * 遵循 Tone UI v12.0：Tier 1 Substrate 吸顶浮层玻璃 + 持久化路由锚定 + `.tone-no-scrollbar` 无裸滚动条。
 */
const NAV = [
  { label: '首页', to: '/', match: (p: string) => p === '/' },
  { label: 'AI 号广场', to: '/ai', match: (p: string) => p === '/ai' || p.startsWith('/ai/') },
  { label: '黑名单', to: '/lists/blacklist', match: (p: string) => p === '/lists/blacklist' },
  { label: '白名单', to: '/lists/whitelist', match: (p: string) => p === '/lists/whitelist' },
  { label: '社区抢救', to: '/lists/rescue', match: (p: string) => p === '/lists/rescue' },
  { label: '开源词库', to: '/lists/keywords', match: (p: string) => p === '/lists/keywords' },
  { label: '使用教程', to: '/guide', match: (p: string) => p.startsWith('/guide') },
] as const;

const NAV_BASE_CLS =
  'tone-focus shrink-0 rounded-full px-3 py-1.5 text-[length:var(--tone-text-sm)] font-medium text-mist transition-colors duration-[var(--tone-dur-micro)] hover:text-ink whitespace-nowrap';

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

/** 标题/控件旁的 ! 辅助说明图标：仅在悬浮/聚焦时显示（文案克制约定 + Tone Floating Glass） */
export function HelpIcon({
  children,
  ariaLabel = '说明',
}: {
  children: ReactNode;
  ariaLabel?: string;
}) {
  return (
    <span className="group relative inline-flex items-center">
      <Info
        className="size-3.5 cursor-help text-fog transition-colors hover:text-ink"
        strokeWidth={1.5}
        absoluteStrokeWidth
        aria-label={ariaLabel}
        role="img"
      />
      <span
        role="tooltip"
        data-tone-glass-surface="true"
        style={{ zIndex: 'var(--tone-z-tooltip)' }}
        className="tone-glass-floating pointer-events-none absolute top-full left-1/2 mt-2 w-72 -translate-x-1/2 rounded-[var(--tone-radius-md)] border px-3.5 py-3 text-[length:var(--tone-text-sm)] leading-relaxed text-mist opacity-0 transition-opacity duration-[var(--tone-dur-control)] group-focus-within:opacity-100 group-hover:opacity-100"
      >
        {children}
      </span>
    </span>
  );
}

/**
 * 顶部推广条：推荐同域「小筛子周刊」（feedsieve.win/weekly）。
 * 遵循 Tone UI 90/9/1 克制原则：暖灰次底 + 纯墨单色胶囊 CTA，可关闭记 localStorage。
 */
function dismissWeeklyBar() {
  try {
    localStorage.setItem(WEEKLY_BAR_STORAGE_KEY, 'off');
  } catch {
    /* 隐私模式写不进就只关本次 */
  }
  document.documentElement.classList.add('weekly-bar-off');
}

function WeeklyBar() {
  return (
    <div className="weekly-bar border-b border-line bg-soft-surface text-mist">
      <div className="mx-auto flex h-9 max-w-5xl items-center gap-2 px-[clamp(18px,2.2vw,34px)] text-[length:var(--tone-text-sm)]">
        <BookOpen className="size-3.5 shrink-0 text-ink" strokeWidth={1.5} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">
          <b className="font-semibold text-ink">小筛子周刊</b>
          <span className="hidden sm:inline">
            ：福滤娃出品。X、公众号、GitHub、博客上的好内容，筛过一遍，每周五成刊。
          </span>
          <span className="sm:hidden">：各平台好内容，每周五精选</span>
        </span>
        <a
          href="/weekly/"
          className="tone-pressable tone-focus inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-[var(--tone-primary-hover)]"
        >
          去看看
          <ArrowRight className="size-3" strokeWidth={1.5} aria-hidden="true" />
        </a>
        <button
          type="button"
          onClick={dismissWeeklyBar}
          aria-label="关闭推广"
          className="tone-focus -mr-1 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-fog transition-colors hover:bg-wash hover:text-ink"
        >
          <X className="size-3.5" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}

export function SiteHeader({ withApply = false }: { withApply?: boolean }) {
  const { mode, setMode } = useTheme();
  const pathname = useLocation().pathname;

  return (
    <>
      <WeeklyBar />
      <header
        data-tone-glass-surface="true"
        style={{ zIndex: 'var(--tone-z-header)' }}
        className="tone-glass-substrate tone-vt-persist-header sticky top-0 border-b"
      >
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-[clamp(18px,2.2vw,34px)] sm:gap-4">
          {/* 左侧：品牌 */}
          <Link
            to="/"
            aria-label={SITE_NAME}
            className="tone-focus flex shrink-0 items-center gap-2 rounded-full"
          >
            <img
              src="/assets/avatar.png"
              alt=""
              width={28}
              height={28}
              className="size-7 rounded-full"
            />
            <span className="text-[length:var(--tone-text-caption)] font-semibold text-ink">
              {SITE_NAME}
            </span>
          </Link>

          {/* 中间：导航（移动端横滑，隐藏原生滚动条） */}
          <nav className="tone-no-scrollbar flex items-center gap-1 overflow-x-auto py-1">
            {NAV.map((n) => {
              const active = n.match(pathname);
              return (
                <Link
                  key={n.label}
                  to={n.to}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    NAV_BASE_CLS,
                    active && 'bg-surface text-ink shadow-[var(--panel-elev)]',
                  )}
                >
                  {n.label}
                </Link>
              );
            })}
            {/* 周刊是独立 Worker（feedsieve.win/weekly），用普通 a 走整页导航 */}
            <a href="/weekly/" className={cn(NAV_BASE_CLS, 'inline-flex items-center gap-1')}>
              <BookOpen className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
              周刊
            </a>
          </nav>

          {/* 右侧：申请入口（若需）+ GitHub 快捷入口 + 主题切换 */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {withApply && (
              <Link
                to="/lists/apply"
                className="tone-pressable tone-focus hidden h-8 items-center rounded-full border border-[var(--tone-border-strong)] bg-surface px-3.5 text-[length:var(--tone-text-sm)] font-medium text-ink shadow-[var(--tone-shadow-xs)] transition-colors hover:border-[var(--tone-border-control)] hover:bg-wash sm:inline-flex"
              >
                申请入册
              </Link>
            )}

            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="tone-pressable tone-press-icon tone-focus inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--tone-border-strong)] bg-surface text-mist shadow-[var(--tone-shadow-xs)] transition-colors select-none hover:border-[var(--tone-border-control)] hover:bg-wash hover:text-ink sm:size-9"
              aria-label="GitHub 源码仓库"
              title="GitHub 开源仓库"
            >
              <GithubIcon className="size-4 text-ink" />
            </a>

            <button
              type="button"
              onClick={() => setMode(cycleTheme(mode))}
              aria-label={`主题：${THEME_META[mode].label}，点击切换为${THEME_META[mode].next}`}
              title={`主题：${THEME_META[mode].label}（点击切换为${THEME_META[mode].next}）`}
              className="tone-pressable tone-press-icon tone-focus inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--tone-border-strong)] bg-surface text-mist shadow-[var(--tone-shadow-xs)] transition-colors select-none hover:border-[var(--tone-border-control)] hover:bg-wash hover:text-ink sm:size-9"
            >
              <Sun
                className="theme-icon theme-icon-light size-3.5 sm:size-4"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <Moon
                className="theme-icon theme-icon-dark size-3.5 sm:size-4"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <Monitor
                className="theme-icon theme-icon-system size-3.5 sm:size-4"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      </header>
    </>
  );
}
