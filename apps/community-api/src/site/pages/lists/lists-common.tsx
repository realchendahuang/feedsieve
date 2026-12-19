import { Link, useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import { Children, Fragment, isValidElement, useMemo, useState, type ReactNode } from 'react';
import { xProfileUrl } from '../../site';
import { HelpIcon } from './../../components/SiteHeader';
import { ToneButton } from './../../components/ui/button';
import { ToneEmptyState } from './../../components/ui/empty-state';
import { useToneGlassPill } from './../../lib/use-tone-glass-pill';
import { cn } from './../../lib/utils';

/** 公示家族子导航（真路由 + 零轨道液滴玻璃胶囊）：当前路由高亮。 */
const TABS = [
  { key: 'blacklist', label: '黑名单', to: '/lists/blacklist' },
  { key: 'whitelist', label: '白名单', to: '/lists/whitelist' },
  { key: 'rescue', label: '社区抢救', to: '/lists/rescue' },
  { key: 'keywords', label: '开源词库', to: '/lists/keywords' },
] as const;

export function ListsTabs({ className }: { className?: string }) {
  const pathname = useLocation().pathname;
  const navigate = useNavigate();
  const tabPaths = useMemo(() => TABS.map((t) => t.to), []);
  const activeTab = TABS.find((t) => t.to === pathname)?.to ?? null;
  const pill = useToneGlassPill({
    activeValue: activeTab,
    items: tabPaths,
    onSelect: (to) => {
      void navigate({ to });
    },
  });

  return (
    <nav
      ref={pill.setHostRef}
      aria-label="公示分区"
      {...pill.hostProps}
      className={cn(
        'tone-no-scrollbar relative inline-flex max-w-full items-center gap-1 overflow-x-auto bg-transparent p-0.5',
        className,
      )}
    >
      <span
        ref={pill.pillRef}
        aria-hidden="true"
        className="tone-glass-pill-active tone-pill-indicator"
        data-tone-glass-highlight=""
      />
      {TABS.map((tab) => {
        const active = pathname === tab.to;
        return (
          <Link
            key={tab.key}
            ref={pill.registerItem(tab.to)}
            to={tab.to}
            aria-current={active ? 'page' : undefined}
            data-tone-glass-surface={active ? 'true' : undefined}
            onPointerDown={(e) => pill.onItemPointerDown(e, tab.to)}
            onClick={(e) => {
              if (pill.shouldSuppressClick()) e.preventDefault();
            }}
            onKeyDown={(e) => pill.onItemKeyDown(e, tab.to)}
            className={cn(
              'tone-focus relative z-10 inline-flex h-[var(--tone-control-h-sm)] shrink-0 items-center justify-center rounded-full px-3.5 text-[length:var(--tone-text-sm)] whitespace-nowrap no-underline transition-[color,background-color] duration-[var(--tone-dur-micro)] ease-[var(--tone-ease-out)] select-none [corner-shape:round]',
              active
                ? 'tone-glass-pill-active tone-pill-item-active font-medium text-[var(--tone-ink)]'
                : 'border border-transparent bg-transparent font-normal text-[var(--tone-ink-secondary)] hover:text-[var(--tone-ink)]',
            )}
          >
            <span className="inline-grid place-items-center">
              <span aria-hidden="true" className="invisible col-start-1 row-start-1 font-semibold">
                {tab.label}
              </span>
              <span className="col-start-1 row-start-1">{tab.label}</span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

/** 兼容旧调用：若调用方仍把 `<HelpIcon>` 放进 `aside`，自动提到标题旁，避免说明图标孤立在最右侧 */
function splitAsideHelp(
  help: ReactNode,
  aside: ReactNode,
): { titleHelp: ReactNode; rightAside: ReactNode } {
  if (help != null || aside == null) {
    return { titleHelp: help, rightAside: aside };
  }
  if (isValidElement(aside) && aside.type === HelpIcon) {
    return { titleHelp: aside, rightAside: null };
  }
  if (isValidElement<{ children?: ReactNode }>(aside) && aside.type === Fragment) {
    const helps: ReactNode[] = [];
    const rest: ReactNode[] = [];
    Children.forEach(aside.props.children, (child) => {
      if (isValidElement(child) && child.type === HelpIcon) {
        helps.push(child);
      } else if (child != null && child !== false) {
        rest.push(child);
      }
    });
    if (helps.length > 0) {
      return {
        titleHelp: helps.length === 1 ? helps[0] : helps,
        rightAside: rest.length > 0 ? rest : null,
      };
    }
  }
  return { titleHelp: null, rightAside: aside };
}

/**
 * 公示页家族共用页头标题行：
 * - `HelpIcon` 紧贴 `<h1>` 标题右侧，悬浮/聚焦弹出左对齐防溢边 `.tone-glass-floating` 说明
 * - `aside` 仅承接右侧操作按钮（如「申请入册」）；`tabs` 独立成行左对齐锚定不跳动
 */
export function ListPageHeader({
  title,
  meta,
  help,
  tabs,
  aside,
}: {
  title: string;
  meta?: ReactNode;
  /** 紧贴标题右侧的辅助说明（如 `<HelpIcon>`） */
  help?: ReactNode;
  /** 可选子导航（公示家族默认展示零轨道液滴玻璃 `ListsTabs`） */
  tabs?: ReactNode;
  /** 右侧操作按钮区（如「申请入册」等） */
  aside?: ReactNode;
}) {
  const { titleHelp, rightAside } = splitAsideHelp(help, aside);

  return (
    <div className="border-b border-[var(--tone-border-subtle)] pb-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="tone-display-heading text-[24px] text-[var(--tone-ink)] sm:text-[28px]">
              {title}
            </h1>
            {titleHelp}
          </div>
          {meta && (
            <div className="tone-tabular mt-1.5 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
              {meta}
            </div>
          )}
        </div>
        {rightAside != null && (
          <div className="flex flex-wrap items-center gap-2">{rightAside}</div>
        )}
      </div>
      {tabs != null && <div className="mt-4 flex flex-wrap items-center gap-2">{tabs}</div>}
    </div>
  );
}

const FALLBACK_LINKS = [
  { label: '推荐白名单', to: '/lists/whitelist' },
  { label: '开源词库', to: '/lists/keywords' },
  { label: 'AI 广场', to: '/ai' },
] as const;

function ListEmptyRecovery({ message }: { message: string }) {
  const pathname = useLocation().pathname;
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);
  const links = FALLBACK_LINKS.filter((item) => item.to !== pathname);

  const handleReload = async () => {
    setRetrying(true);
    try {
      await router.invalidate();
    } catch {
      window.location.reload();
    } finally {
      setRetrying(false);
    }
  };

  const variant = /失败|不可用|异常|错误/.test(message) ? 'error' : 'list';

  return (
    <ToneEmptyState
      variant={variant}
      title={message}
      description="可尝试重新加载，或先浏览其他公开名单分区。"
      className="mt-6"
      action={
        <ToneButton variant="primary" size="sm" loading={retrying} onClick={handleReload}>
          重新加载
        </ToneButton>
      }
      secondaryAction={
        links[0] ? (
          <ToneButton variant="secondary" size="sm" render={<Link to={links[0].to} />}>
            查看{links[0].label}
          </ToneButton>
        ) : undefined
      }
    >
      {links.length > 1 && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
          {links.slice(1).map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="tone-focus rounded-[var(--tone-radius-sm)] text-[var(--tone-ink-secondary)] no-underline underline-offset-4 transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)] hover:underline"
            >
              {item.label}
            </Link>
          ))}
        </div>
      )}
    </ToneEmptyState>
  );
}

/** 公示页共用壳：统一版心、页头、默认 `ListsTabs` 与可恢复空态（外层 `<main>` 由 `_shell.tsx` 唯一承接） */
export function ListPageShell({
  title,
  meta,
  help,
  tabs,
  aside,
  empty,
  children,
}: {
  title: string;
  meta?: ReactNode;
  help?: ReactNode;
  /** 默认自动渲染 `<ListsTabs />`；显式传 `null` 可隐藏 */
  tabs?: ReactNode;
  aside?: ReactNode;
  empty?: string;
  children?: ReactNode;
}) {
  const resolvedTabs = tabs === undefined ? <ListsTabs /> : tabs;

  return (
    <div className="mx-auto max-w-5xl px-[var(--tone-page-px)] pt-8 pb-16">
      <ListPageHeader title={title} meta={meta} help={help} tabs={resolvedTabs} aside={aside} />
      {empty != null ? (
        <ListEmptyRecovery message={empty} />
      ) : (
        <div className="mt-6">{children}</div>
      )}
    </div>
  );
}

/** Router-free 账号外链（供面板组件在 vitest renderToString 中独立渲染） */
export function HandleLink({ handle, className }: { handle: string; className?: string }) {
  return (
    <a
      href={xProfileUrl(handle)}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        'tone-focus rounded-[var(--tone-radius-sm)] font-medium text-[var(--tone-ink)] no-underline underline-offset-4 hover:underline',
        className,
      )}
    >
      @{handle}
    </a>
  );
}

export function fmtDate(iso: string | null | undefined): string {
  return iso ? iso.slice(0, 10) : '—';
}

export { HelpIcon, xProfileUrl, cn };
