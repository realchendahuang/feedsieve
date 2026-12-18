import { AlertCircle, AlertTriangle, CheckCircle2, Cpu, Info } from 'lucide-react';
import * as React from 'react';
import { cn } from './cn';

export type ToneSemanticTone =
  | 'neutral'
  | 'accent'
  | 'info'
  | 'success'
  | 'warning'
  | 'error'
  | 'ai';

const SPINNER_SIZE = {
  xs: 'size-3',
  sm: 'size-3.5',
  md: 'size-4',
  lg: 'size-5',
} as const;

export interface ToneSpinnerProps extends React.SVGAttributes<SVGSVGElement> {
  size?: keyof typeof SPINNER_SIZE;
  label?: string;
}

/** 1.5px optical linear loading spinner with prefers-reduced-motion fallback. */
export function ToneSpinner({
  size = 'md',
  label = '加载中',
  className,
  ...props
}: ToneSpinnerProps) {
  return (
    <span role="status" className="inline-flex shrink-0 items-center justify-center">
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        className={cn(
          'animate-spin text-current motion-reduce:animate-none',
          SPINNER_SIZE[size],
          className,
        )}
        {...props}
      >
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeOpacity="0.22"
        />
        <path
          d="M21 12a9 9 0 0 0-9-9"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      <span className="sr-only">{label}</span>
    </span>
  );
}

const STATUS_ICON_SIZE = {
  xs: 'size-3',
  sm: 'size-3.5',
  md: 'size-4',
} as const;

const STATUS_INK: Record<ToneSemanticTone, string> = {
  neutral: 'text-[var(--tone-ink-muted)]',
  accent: 'text-[var(--tone-accent-ink)]',
  info: 'text-[var(--tone-info-ink)]',
  success: 'text-[var(--tone-success-ink)]',
  warning: 'text-[var(--tone-warning-ink)]',
  error: 'text-[var(--tone-danger-ink)]',
  ai: 'text-[var(--tone-ai-ink)]',
};

export interface ToneStatusIconProps {
  tone?: ToneSemanticTone;
  size?: keyof typeof STATUS_ICON_SIZE;
  className?: string;
}

/** 1.5px optical linear semantic icon (replaces status dots and pastel status boxes). */
export function ToneStatusIcon({ tone = 'neutral', size = 'sm', className }: ToneStatusIconProps) {
  const cls = cn('shrink-0', STATUS_ICON_SIZE[size], STATUS_INK[tone], className);
  switch (tone) {
    case 'success':
      return (
        <CheckCircle2 className={cls} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
      );
    case 'warning':
      return (
        <AlertTriangle className={cls} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
      );
    case 'error':
      return (
        <AlertCircle className={cls} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
      );
    case 'ai':
      return <Cpu className={cls} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />;
    case 'info':
    case 'accent':
    case 'neutral':
      return <Info className={cls} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />;
  }
}

const BADGE_SIZE = {
  sm: 'min-h-[20px] px-1.5 text-[12px] leading-[1.2]',
  md: 'min-h-[24px] px-2 text-[12px] leading-[1.25]',
} as const;

const BADGE_TONE: Record<ToneSemanticTone, string> = {
  neutral:
    'border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] text-[var(--tone-ink-secondary)]',
  accent:
    'border-[var(--tone-accent-border)] bg-[var(--tone-accent-soft)] text-[var(--tone-accent-ink)]',
  info: 'border-transparent bg-transparent px-0 text-[var(--tone-info-ink)]',
  success: 'border-transparent bg-transparent px-0 text-[var(--tone-success-ink)]',
  warning: 'border-transparent bg-transparent px-0 text-[var(--tone-warning-ink)]',
  error: 'border-transparent bg-transparent px-0 text-[var(--tone-danger-ink)]',
  ai: 'border-transparent bg-transparent px-0 text-[var(--tone-ai-ink)]',
};

export interface ToneBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: ToneSemanticTone;
  size?: keyof typeof BADGE_SIZE;
  /** Pass `null` to omit default semantic icon; omit for automatic 1.5px status icon on semantic tones. */
  icon?: React.ReactNode | null;
}

/**
 * Chromeless 1.5px semantic status indicator & warm-sand metadata chip.
 * Semantic statuses (info/success/warning/error/ai) render chromeless with an optical linear icon;
 * `neutral` and `accent` render subtle Sand / Cobalt metadata chips while enforcing >=12px text.
 */
export function ToneBadge({
  tone = 'neutral',
  size = 'sm',
  icon,
  className,
  children,
  ...props
}: ToneBadgeProps) {
  const showDefaultIcon =
    icon === undefined &&
    (tone === 'info' ||
      tone === 'success' ||
      tone === 'warning' ||
      tone === 'error' ||
      tone === 'ai');

  return (
    <span
      data-slot="badge"
      data-tone={tone}
      className={cn(
        'tone-tabular inline-flex shrink-0 items-center gap-1 rounded-[var(--tone-radius-sm)] border font-medium whitespace-nowrap [corner-shape:var(--tone-corner-shape)]',
        BADGE_SIZE[size],
        BADGE_TONE[tone],
        className,
      )}
      {...props}
    >
      {icon === null ? null : icon !== undefined ? (
        icon
      ) : showDefaultIcon ? (
        <ToneStatusIcon tone={tone} size="xs" />
      ) : null}
      {children}
    </span>
  );
}

export { ToneBadge as Badge, ToneSpinner as Spinner };
