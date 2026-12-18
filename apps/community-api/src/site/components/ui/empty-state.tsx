import * as React from 'react';
import { cn } from './../../lib/utils';

export type ToneEmptyVariant =
  | 'inbox'
  | 'search'
  | 'list'
  | 'shield'
  | 'ai'
  | 'error'
  | 'not-found';

export interface ToneEmptyGlyphProps {
  variant?: ToneEmptyVariant;
  className?: string;
}

/**
 * 44px 极简几何线稿 SVG 空态徽章（1.5px 光学线宽，--tone-ink-muted 主线 + 极微 --tone-accent 点缀，明暗双模通透）
 */
export function ToneEmptyGlyph({ variant = 'inbox', className }: ToneEmptyGlyphProps) {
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
          <path d="M29.25 14.75h2.5M30.5 13.5v2.5" stroke="var(--tone-ink-faint)" strokeWidth="1.25" />
        </g>
      )}
      {variant === 'inbox' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M12.75 23.5 15 15.25h14l2.25 8.25" stroke="var(--tone-ink-muted)" strokeWidth="1.5" />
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
          <path d="m18.8 25.2 1.9-4.5 4.5-1.9-1.9 4.5-4.5 1.9Z" stroke="var(--tone-ink-muted)" strokeWidth="1.5" />
          <circle cx="22" cy="22" r="1.5" fill="var(--tone-accent)" />
        </g>
      )}
    </svg>
  );
}

export interface ToneEmptyStateProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  variant?: ToneEmptyVariant;
  icon?: React.ReactNode | null;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  secondaryAction?: React.ReactNode;
  compact?: boolean;
}

/** 极简空态：44px 光学线稿 SVG + 单行标题 + 可选一行说明 + 最多两个衔接动作 */
export function ToneEmptyState({
  variant = 'inbox',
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
    icon === null ? null : icon !== undefined ? icon : <ToneEmptyGlyph variant={variant} />;

  return (
    <div
      data-slot="empty-state"
      data-empty-variant={variant}
      className={cn(
        'tone-empty-enter flex flex-col items-center justify-center px-4 text-center',
        compact ? 'py-8' : 'py-14',
        className,
      )}
      {...props}
    >
      {renderedIcon && <div className="mb-3.5">{renderedIcon}</div>}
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
