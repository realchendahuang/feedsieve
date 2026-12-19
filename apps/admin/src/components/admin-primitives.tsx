import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Copy,
  ExternalLink,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import React from 'react';
import { copyToClipboard } from '../lib/hooks';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Skeleton } from './ui/skeleton';
import { TableHead } from './ui/table';

export type AdminEmptyVariant =
  | 'inbox'
  | 'search'
  | 'list'
  | 'shield'
  | 'ai'
  | 'error'
  | 'not-found';

/**
 * 44px 极简几何线稿 SVG 空态徽章（1.5px 光学线宽，--tone-ink-muted 主线 + 极微 --tone-accent 点缀，明暗双模通透）
 */
export function AdminEmptyGlyph({
  variant = 'inbox',
  className,
}: {
  variant?: AdminEmptyVariant;
  className?: string;
}) {
  const frameStroke = variant === 'error' ? 'var(--tone-danger-border)' : 'var(--tone-border)';

  return (
    <svg
      width={44}
      height={44}
      viewBox="0 0 44 44"
      fill="none"
      aria-hidden="true"
      data-slot="empty-glyph"
      data-empty-glyph={variant}
      className={cn('size-11 shrink-0 select-none', className)}
    >
      <rect
        x="4"
        y="4"
        width="36"
        height="36"
        rx="11"
        stroke={frameStroke}
        strokeWidth="1"
        opacity="0.75"
      />
      {variant === 'search' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <circle cx="20.5" cy="20.5" r="7.25" stroke="var(--tone-ink-muted)" strokeWidth="1.5" />
          <path d="M25.75 25.75 30.75 30.75" stroke="var(--tone-ink-muted)" strokeWidth="1.5" />
          <path d="M18 20.5h5" stroke="var(--tone-ink-faint)" strokeWidth="1.5" />
          <circle cx="29.5" cy="14.5" r="1.75" fill="var(--tone-accent)" />
        </g>
      )}
      {variant === 'list' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 16h12" stroke="var(--tone-ink-muted)" strokeWidth="1.5" />
          <path d="M18 22h10" stroke="var(--tone-ink-muted)" strokeWidth="1.5" />
          <path d="M18 28h7" stroke="var(--tone-ink-faint)" strokeWidth="1.5" />
          <circle cx="14" cy="16" r="1.6" fill="var(--tone-accent)" />
          <circle cx="14" cy="22" r="1.25" fill="var(--tone-ink-faint)" />
          <circle cx="14" cy="28" r="1.25" fill="var(--tone-ink-faint)" />
        </g>
      )}
      {variant === 'shield' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M22 11.75 13.75 15.1v6.25c0 4.95 3.45 8.85 8.25 10.9 4.8-2.05 8.25-5.95 8.25-10.9V15.1L22 11.75Z"
            stroke="var(--tone-ink-muted)"
            strokeWidth="1.5"
          />
          <path d="m18.5 22.25 2.3 2.3 4.7-4.8" stroke="var(--tone-ink-muted)" strokeWidth="1.5" />
          <circle cx="22" cy="15.4" r="1.4" fill="var(--tone-accent)" />
        </g>
      )}
      {variant === 'ai' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M22 12.5 25.1 18.9 31.5 22 25.1 25.1 22 31.5 18.9 25.1 12.5 22 18.9 18.9 22 12.5Z"
            stroke="var(--tone-ink-muted)"
            strokeWidth="1.5"
          />
          <circle cx="22" cy="22" r="1.9" fill="var(--tone-accent)" />
          <path
            d="M29.25 14.75h2.5M30.5 13.5v2.5"
            stroke="var(--tone-ink-faint)"
            strokeWidth="1.25"
          />
        </g>
      )}
      {variant === 'inbox' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M12.75 23.5 15 15.25h14l2.25 8.25"
            stroke="var(--tone-ink-muted)"
            strokeWidth="1.5"
          />
          <path
            d="M12.75 23.5h5.05l1.55 2.4h5.3l1.55-2.4h5.05v3.75a2 2 0 0 1-2 2h-14.5a2 2 0 0 1-2-2V23.5Z"
            stroke="var(--tone-ink-muted)"
            strokeWidth="1.5"
          />
          <circle cx="22" cy="19.25" r="1.6" fill="var(--tone-accent)" />
        </g>
      )}
      {variant === 'error' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <circle cx="22" cy="22" r="9.25" stroke="var(--tone-ink-muted)" strokeWidth="1.5" />
          <path d="M22 17.5v5" stroke="var(--tone-danger-ink)" strokeWidth="1.5" />
          <circle cx="22" cy="26.15" r="1.35" fill="var(--tone-danger-ink)" />
        </g>
      )}
      {variant === 'not-found' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <circle
            cx="22"
            cy="22"
            r="9.25"
            stroke="var(--tone-ink-muted)"
            strokeWidth="1.5"
            strokeDasharray="3 3"
          />
          <path
            d="m18.8 25.2 1.9-4.5 4.5-1.9-1.9 4.5-4.5 1.9Z"
            stroke="var(--tone-ink-muted)"
            strokeWidth="1.5"
          />
          <circle cx="22" cy="22" r="1.5" fill="var(--tone-accent)" />
        </g>
      )}
    </svg>
  );
}

/** 统一空态：44px 光学线稿 SVG + 清晰标题/说明 + 下一步衔接动作（零套框）。 */
export function EmptyState({
  variant,
  icon: Icon,
  message,
  description,
  action,
  secondaryAction,
  compact = false,
  className,
}: {
  variant?: AdminEmptyVariant;
  icon?: React.ElementType;
  message: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  secondaryAction?: React.ReactNode;
  compact?: boolean;
  className?: string;
}) {
  const resolvedVariant = variant ?? 'inbox';
  return (
    <div
      data-slot="empty-state"
      data-empty-variant={resolvedVariant}
      className={cn(
        'admin-empty-enter mt-5 flex flex-col items-center justify-center rounded-[var(--tone-radius-lg)] border border-[var(--tone-border-subtle)] bg-[var(--tone-bg-subtle)] px-5 text-center',
        compact ? 'min-h-28 py-6' : 'min-h-44 py-10',
        className,
      )}
    >
      {variant !== undefined || !Icon ? (
        <AdminEmptyGlyph variant={resolvedVariant} className="mb-3" />
      ) : (
        <Icon
          className="mb-2.5 size-6 text-[var(--tone-ink-faint)]"
          strokeWidth={1.5}
          absoluteStrokeWidth
          aria-hidden="true"
        />
      )}
      <div className="text-[length:var(--tone-text-base)] font-medium text-[var(--tone-ink)]">
        {message}
      </div>
      {description ? (
        <p className="mt-1 max-w-md text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-muted)]">
          {description}
        </p>
      ) : null}
      {action || secondaryAction ? (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {action}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}

/** 统一搜索框：带前缀图标、一键清空按钮及 Esc 清空。 */
export function SearchInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div className={cn('relative w-full max-w-xs', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-[var(--tone-ink-faint)]" />
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onChange('');
          }
        }}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className={cn('pl-8', value ? 'pr-8' : '')}
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="清空搜索"
          className="admin-bare-btn tone-focus absolute top-1/2 right-1.5 inline-flex size-6 min-h-0 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[var(--tone-radius-sm)] border-0 bg-transparent p-0 text-[var(--tone-ink-faint)] shadow-none transition-colors hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
        >
          <X className="size-3.5" strokeWidth={1.75} />
        </button>
      ) : null}
    </div>
  );
}

/** 带成功微弹反馈的内联复制图标按钮。 */
export function InlineCopyButton({
  value,
  toastLabel,
  ariaLabel,
  title,
  className,
  iconClassName = 'size-3',
}: {
  value: string;
  toastLabel: string;
  ariaLabel: string;
  title?: string;
  className?: string;
  iconClassName?: string;
}) {
  const [copied, setCopied] = React.useState(false);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  React.useEffect(() => {
    return () => clearTimeout(timerRef.current);
  }, []);

  const handleClick = async () => {
    await copyToClipboard(value, toastLabel);
    setCopied(true);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 1600);
  };

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      aria-label={ariaLabel}
      title={title ?? ariaLabel}
      className={cn(
        'admin-bare-btn tone-focus inline-flex size-5 min-h-0 shrink-0 cursor-pointer items-center justify-center rounded-[var(--tone-radius-sm)] border-0 bg-transparent p-0 text-[var(--tone-ink-faint)] shadow-none transition-[color,background-color,opacity] duration-[var(--tone-dur-micro)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]',
        className,
      )}
    >
      {copied ? (
        <Check
          className={cn('admin-check-pop text-[var(--tone-success-ink)]', iconClassName)}
          strokeWidth={1.5}
          absoluteStrokeWidth
          aria-hidden="true"
        />
      ) : (
        <Copy className={iconClassName} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
      )}
    </button>
  );
}

/** 账号直达外链 + 悬浮复制按钮（全后台统一交互）。 */
export function HandleLink({
  handle,
  suffix = '',
  subtext,
  className,
}: {
  handle: string;
  suffix?: string;
  subtext?: React.ReactNode;
  className?: string;
}) {
  const url = `https://x.com/${encodeURIComponent(handle)}${suffix}`;
  return (
    <div className={cn('group/handle inline-flex min-w-0 items-center gap-1', className)}>
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="tone-focus inline-flex min-w-0 items-center gap-1 truncate rounded-[var(--tone-radius-sm)] font-semibold text-[var(--tone-ink)] no-underline hover:underline"
      >
        <span className="truncate">@{handle}</span>
        <ExternalLink
          className="size-3 shrink-0 text-[var(--tone-ink-faint)] opacity-0 transition-opacity duration-[var(--tone-dur-micro)] group-hover/handle:opacity-100"
          strokeWidth={1.5}
        />
      </a>
      <InlineCopyButton
        value={`@${handle}`}
        toastLabel={`@${handle}`}
        ariaLabel={`复制 @${handle}`}
        className="opacity-0 group-hover/handle:opacity-100 focus-visible:opacity-100"
      />
      {subtext ? <span className="ml-1 shrink-0">{subtext}</span> : null}
    </div>
  );
}

/** 表格形态加载骨架。 */
export function TableSkeleton({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div
      aria-busy="true"
      aria-label="加载中"
      className="mt-4 overflow-hidden rounded-[var(--tone-radius-lg)] bg-[var(--tone-bg-card)] shadow-[var(--tone-shadow-border),var(--tone-shadow-card)] dark:shadow-[var(--tone-specular-top),var(--tone-shadow-border),var(--tone-shadow-card)]"
    >
      <div className="flex gap-4 border-b border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] px-3 py-2.5">
        {Array.from({ length: cols }, (_, index) => (
          <Skeleton key={index} className="h-4 flex-1 rounded-[var(--tone-radius-sm)]" />
        ))}
      </div>
      <div className="divide-y divide-[var(--tone-border-subtle)]">
        {Array.from({ length: rows }, (_row, rowIndex) => (
          <div key={rowIndex} className="flex items-center gap-4 px-3 py-3">
            {Array.from({ length: cols }, (_col, colIndex) => (
              <Skeleton
                key={colIndex}
                className={cn(
                  'h-4 rounded-[var(--tone-radius-sm)]',
                  colIndex === 0 ? 'w-32 shrink-0' : 'flex-1',
                )}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** 概览指标卡网格骨架。 */
export function MetricSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div
      aria-busy="true"
      aria-label="加载中"
      className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="space-y-3 rounded-[var(--tone-radius-lg)] bg-[var(--tone-bg-card)] p-4 shadow-[var(--tone-shadow-border),var(--tone-shadow-card)] dark:shadow-[var(--tone-specular-top),var(--tone-shadow-border),var(--tone-shadow-card)]"
        >
          <Skeleton className="h-3.5 w-20 rounded-[var(--tone-radius-sm)]" />
          <Skeleton className="h-8 w-24 rounded-[var(--tone-radius-sm)]" />
        </div>
      ))}
    </div>
  );
}

export type SortDir = 'asc' | 'desc';

/** 可排序表头单元。 */
export function SortableHead({
  label,
  active,
  dir,
  align = 'left',
  className,
  onToggle,
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  align?: 'left' | 'right';
  className?: string;
  onToggle: () => void;
}) {
  const Icon = !active ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <TableHead
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn(align === 'right' && 'text-right', className)}
    >
      <button
        type="button"
        onClick={onToggle}
        className={cn(
          'admin-bare-btn tone-focus inline-flex min-h-0 cursor-pointer items-center gap-1 rounded-[var(--tone-radius-sm)] border-0 bg-transparent p-0 text-[length:var(--tone-text-sm)] font-medium shadow-none transition-colors hover:bg-transparent hover:text-[var(--tone-ink)]',
          active ? 'text-[var(--tone-ink)]' : 'text-[var(--tone-ink-secondary)]',
          align === 'right' && 'flex-row-reverse',
        )}
      >
        <span>{label}</span>
        <Icon
          className={cn(
            'size-3.5 shrink-0',
            active ? 'text-[var(--tone-ink)]' : 'text-[var(--tone-ink-faint)]',
          )}
          strokeWidth={1.5}
        />
      </button>
    </TableHead>
  );
}

/** 内联字段校验错误。 */
export function FieldError({ message }: { message: string | undefined }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-danger-ink)]"
    >
      {message}
    </p>
  );
}

/** 统一手动刷新按钮。 */
export function RefreshButton({
  fetching,
  onRefresh,
}: {
  fetching: boolean;
  onRefresh: () => void;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={fetching}
      onClick={onRefresh}
      aria-label="刷新数据"
      title="刷新"
    >
      <RefreshCw
        className={cn('size-3.5', fetching && 'animate-spin motion-reduce:animate-none')}
        strokeWidth={1.5}
        absoluteStrokeWidth
      />
      <span className="hidden sm:inline">{fetching ? '刷新中' : '刷新'}</span>
    </Button>
  );
}
