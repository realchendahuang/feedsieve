import * as React from 'react';
import { cn } from './cn';
import { ToneHelpIcon } from './tooltip';

export interface ToneEmptyStateProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  icon?: React.ReactNode;
  title: React.ReactNode;
  /** Necessary explanation stays tucked inside a `!` hover/focus tooltip (zero inline filler copy). */
  hint?: string;
  action?: React.ReactNode;
  secondaryAction?: React.ReactNode;
  compact?: boolean;
}

/** Minimalist empty state complying with FeedSieve popup copy-diet rules. */
export function ToneEmptyState({
  icon,
  title,
  hint,
  action,
  secondaryAction,
  compact = true,
  className,
  children,
  ...props
}: ToneEmptyStateProps) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        'flex flex-col items-center justify-center gap-2 text-center',
        compact ? 'px-4 py-8' : 'px-5 py-12',
        className,
      )}
      {...props}
    >
      {icon ? (
        <div className="inline-flex items-center justify-center text-[var(--tone-ink-faint)]">
          {icon}
        </div>
      ) : null}
      <div className="inline-flex flex-wrap items-center justify-center gap-1.5 text-[13px] font-medium text-[var(--tone-ink-secondary)]">
        <span>{title}</span>
        {hint ? <ToneHelpIcon text={hint} /> : null}
      </div>
      {children}
      {action || secondaryAction ? (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {action}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}

export { ToneEmptyState as EmptyState };
