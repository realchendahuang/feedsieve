import * as React from 'react';
import { cn } from './cn';

export type ToneCardVariant = 'default' | 'subtle';
export type ToneCardRadius = 'md' | 'lg';

export interface ToneCardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: ToneCardVariant;
  radius?: ToneCardRadius;
  interactive?: boolean;
}

const RADIUS_CLS: Record<ToneCardRadius, string> = {
  md: 'rounded-[var(--tone-radius-md)]',
  lg: 'rounded-[var(--tone-radius-lg)]',
};

/**
 * Architectural Sand opaque paper card (`--tone-bg-surface` / `--tone-bg-subtle`).
 * Never apply backdrop blur to layout cards; avoid nested bordered cards inside cards.
 */
export function ToneCard({
  variant = 'default',
  radius = 'lg',
  interactive = false,
  className,
  ...props
}: ToneCardProps) {
  return (
    <div
      data-slot="card"
      data-variant={variant}
      className={cn(
        'text-[var(--tone-ink)] [corner-shape:var(--tone-corner-shape)]',
        variant === 'default' && 'tone-card',
        variant === 'subtle' &&
          'border border-[var(--tone-border-subtle,var(--tone-border))] bg-[var(--tone-bg-subtle)] shadow-none',
        RADIUS_CLS[radius],
        interactive &&
          'transition-[border-color,background-color,box-shadow] duration-[var(--tone-dur-micro,120ms)] ease-[var(--tone-ease-out)] motion-reduce:transition-none hover:border-[var(--tone-border-strong)] hover:bg-[var(--tone-bg-hover)]',
        className,
      )}
      {...props}
    />
  );
}

export function ToneCardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="card-header"
      className={cn('flex items-center justify-between gap-2 px-3.5 pt-3', className)}
      {...props}
    />
  );
}

export function ToneCardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      data-slot="card-title"
      className={cn(
        'text-[14px] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]',
        className,
      )}
      {...props}
    />
  );
}

export function ToneCardAction({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="card-action"
      className={cn('flex shrink-0 items-center gap-1.5', className)}
      {...props}
    />
  );
}

export function ToneCardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="card-content" className={cn('px-3.5 py-3', className)} {...props} />;
}

export function ToneCardFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="card-footer"
      className={cn(
        'flex items-center justify-between gap-2 border-t border-[var(--tone-border)] px-3.5 py-2.5',
        className,
      )}
      {...props}
    />
  );
}

export interface ToneListGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Optional compact section heading rendered outside the card (never ALL-CAPS wide-tracked). */
  heading?: React.ReactNode;
}

/** Flat single-layer Sand list group separating rows with quiet hairlines (zero nested card boxes). */
export function ToneListGroup({ heading, className, children, ...props }: ToneListGroupProps) {
  return (
    <section data-slot="list-group" className={cn('flex flex-col gap-1.5', className)} {...props}>
      {heading ? (
        <h3 className="px-1 text-[12px] font-medium text-[var(--tone-ink-muted)]">{heading}</h3>
      ) : null}
      <div className="tone-card divide-y divide-[var(--tone-border)] overflow-hidden rounded-[var(--tone-radius-lg)] [corner-shape:var(--tone-corner-shape)]">
        {children}
      </div>
    </section>
  );
}

export interface ToneListCellProps extends React.HTMLAttributes<HTMLDivElement> {
  label: React.ReactNode;
  help?: React.ReactNode;
  control?: React.ReactNode;
}

/** Single row inside a `ToneListGroup`: label (+ optional `!` help icon) on the left, control on the right. */
export function ToneListCell({
  label,
  help,
  control,
  className,
  children,
  ...props
}: ToneListCellProps) {
  return (
    <div
      data-slot="list-cell"
      className={cn(
        'flex min-h-[42px] items-center justify-between gap-3 px-3.5 py-2 text-[13px] text-[var(--tone-ink)]',
        className,
      )}
      {...props}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="truncate font-normal text-[var(--tone-ink)]">{label}</span>
        {help}
      </div>
      {control !== undefined ? (
        <div className="flex shrink-0 items-center gap-2">{control}</div>
      ) : (
        children
      )}
    </div>
  );
}

export {
  ToneCard as Card,
  ToneCardAction as CardAction,
  ToneCardContent as CardContent,
  ToneCardFooter as CardFooter,
  ToneCardHeader as CardHeader,
  ToneCardTitle as CardTitle,
};
