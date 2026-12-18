import * as React from 'react';
import { cn } from './cn';
import { ToneEmptyIllustration, type EmptyIllustrationKind } from './empty-illustrations';
import { ToneHelpIcon } from './tooltip';

export interface ToneEmptyStateProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  icon?: React.ReactNode;
  illustration?: EmptyIllustrationKind;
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
  illustration,
  title,
  hint,
  action,
  secondaryAction,
  compact = true,
  className,
  children,
  ...props
}: ToneEmptyStateProps) {
  const visual = icon ?? (illustration ? <ToneEmptyIllustration kind={illustration} /> : null);
  return (
    <div
      data-slot="empty-state"
      className={cn(
        'tone-empty-state flex flex-col items-center justify-center gap-2.5 text-center',
        compact ? 'px-4 py-8' : 'px-5 py-12',
        className,
      )}
      {...props}
    >
      {visual ? (
        <div
          data-slot="empty-visual"
          className="tone-empty-visual inline-flex items-center justify-center text-[var(--tone-ink-faint)]"
        >
          {visual}
        </div>
      ) : null}
      <div className="inline-flex flex-wrap items-center justify-center gap-1.5 text-[13px] font-medium text-[var(--tone-ink-secondary)]">
        <span>{title}</span>
        {hint ? <ToneHelpIcon text={hint} /> : null}
      </div>
      {children}
      {action || secondaryAction ? (
        <div
          data-slot="empty-actions"
          className="mt-1 flex flex-wrap items-center justify-center gap-2"
        >
          {action}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}

export { ToneEmptyState as EmptyState };
