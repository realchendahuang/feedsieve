import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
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

/** 统一空态：极简虚线区域 + 可选重置动作。 */
export function EmptyState({
  icon: Icon,
  message,
  action,
  className,
}: {
  icon?: React.ElementType;
  message: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'mt-5 flex min-h-40 flex-col items-center justify-center gap-2.5 rounded-[var(--tone-radius-lg)] border border-dashed border-[var(--tone-border-strong)] bg-[var(--tone-bg-subtle)] px-4 py-8 text-center text-[length:var(--tone-text-caption)] text-[var(--tone-ink-muted)]',
        className,
      )}
    >
      {Icon ? (
        <Icon
          className="size-6 text-[var(--tone-ink-faint)]"
          strokeWidth={1.5}
          absoluteStrokeWidth
        />
      ) : null}
      <span>{message}</span>
      {action ? <div className="mt-0.5">{action}</div> : null}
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
          if (event.key === 'Escape' && value) {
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
          className="size-3 shrink-0 text-[var(--tone-ink-faint)] opacity-0 transition-opacity group-hover/handle:opacity-100"
          strokeWidth={1.5}
        />
      </a>
      <button
        type="button"
        onClick={() => void copyToClipboard(`@${handle}`, `@${handle}`)}
        aria-label={`复制 @${handle}`}
        title={`复制 @${handle}`}
        className="admin-bare-btn tone-focus inline-flex size-5 min-h-0 shrink-0 cursor-pointer items-center justify-center rounded-[var(--tone-radius-sm)] border-0 bg-transparent p-0 text-[var(--tone-ink-faint)] opacity-0 shadow-none transition-opacity group-hover/handle:opacity-100 hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)] focus-visible:opacity-100"
      >
        <Copy className="size-3" strokeWidth={1.5} />
      </button>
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
        className={cn('size-3.5', fetching && 'animate-spin')}
        strokeWidth={1.5}
        absoluteStrokeWidth
      />
      <span className="hidden sm:inline">{fetching ? '刷新中' : '刷新'}</span>
    </Button>
  );
}
