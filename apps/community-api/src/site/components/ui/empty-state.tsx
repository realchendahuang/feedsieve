import { Inbox } from 'lucide-react';
import * as React from 'react';
import { cn } from './../../lib/utils';

export interface ToneEmptyStateProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  icon?: React.ReactNode | null;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  secondaryAction?: React.ReactNode;
  compact?: boolean;
}

/** 极简空态：单行标题 + 可选一行说明 + 最多一个主动作（零插画堆砌） */
export function ToneEmptyState({
  icon,
  title,
  description,
  action,
  secondaryAction,
  compact = false,
  className,
  children,
  ...props
}: ToneEmptyStateProps) {
  const renderedIcon =
    icon === null ? null : icon !== undefined ? (
      icon
    ) : (
      <Inbox
        className="size-5 text-[var(--tone-ink-faint)]"
        strokeWidth={1.5}
        absoluteStrokeWidth
        aria-hidden="true"
      />
    );

  return (
    <div
      data-slot="empty-state"
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'py-8' : 'py-14',
        className,
      )}
      {...props}
    >
      {renderedIcon && <div className="mb-3">{renderedIcon}</div>}
      <div className="text-[length:var(--tone-text-base)] font-medium text-[var(--tone-ink)]">
        {title}
      </div>
      {description && (
        <p className="mt-1.5 max-w-md text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-muted)]">
          {description}
        </p>
      )}
      {children}
      {(action || secondaryAction) && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {action}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}

export { ToneEmptyState as EmptyState };
