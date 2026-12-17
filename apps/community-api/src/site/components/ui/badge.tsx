import { AlertCircle, AlertTriangle, CheckCircle2, Cpu, Info } from 'lucide-react';
import * as React from 'react';
import { cn } from './../../lib/utils';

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

/** 1.5px 光学线宽加载指示器（遵守 Tone UI 减弱动态降级） */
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
  accent: 'text-[var(--tone-ink)]',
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

/** 1.5px 光学线宽语义图标（替代所有彩色圆点 status dot） */
export function ToneStatusIcon({
  tone = 'neutral',
  size = 'sm',
  className,
}: ToneStatusIconProps) {
  const cls = cn('shrink-0', STATUS_ICON_SIZE[size], STATUS_INK[tone], className);
  switch (tone) {
    case 'success':
      return <CheckCircle2 className={cls} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />;
    case 'warning':
      return <AlertTriangle className={cls} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />;
    case 'error':
      return <AlertCircle className={cls} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />;
    case 'ai':
      return <Cpu className={cls} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />;
    case 'info':
    case 'accent':
    case 'neutral':
    default:
      return <Info className={cls} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />;
  }
}

export interface ToneBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: ToneSemanticTone;
  size?: 'sm' | 'md';
  /** 默认为语义色附带 1.5px Lucide 图标；传 `null` 可隐藏图标，传自定义节点可替换 */
  icon?: React.ReactNode | null;
  /** `chip` 为暖沙中性元数据胶囊，`chromeless` 为无底色纯 1.5px 图标 + 语义墨色 */
  variant?: 'chip' | 'chromeless';
}

const BADGE_SIZE = {
  sm: 'px-2 py-0.5 text-[length:var(--tone-text-xs)] gap-1',
  md: 'px-2.5 py-1 text-[length:var(--tone-text-sm)] gap-1.5',
} as const;

const BADGE_CHROMELESS_SIZE = {
  sm: 'text-[length:var(--tone-text-xs)] gap-1',
  md: 'text-[length:var(--tone-text-sm)] gap-1.5',
} as const;

/**
 * Tone UI v1.2 Badge：
 * - `neutral` / `accent`：暖沙中性胶囊（`--tone-bg-subtle` + `--tone-border`），零彩色底块。
 * - `success` / `warning` / `error` / `info` / `ai`：默认无底色 1.5px 线性图标 + 语义墨色。
 */
export function ToneBadge({
  tone = 'neutral',
  size = 'sm',
  icon,
  variant,
  className,
  children,
  ...props
}: ToneBadgeProps) {
  const resolvedVariant = variant ?? (tone === 'neutral' || tone === 'accent' ? 'chip' : 'chromeless');
  const isSemantic = tone !== 'neutral' && tone !== 'accent';
  const renderedIcon =
    icon === null ? null : icon !== undefined ? (
      <span className="inline-flex shrink-0 items-center">{icon}</span>
    ) : isSemantic ? (
      <ToneStatusIcon tone={tone} size={size === 'md' ? 'sm' : 'xs'} />
    ) : null;

  return (
    <span
      data-slot="badge"
      data-tone={tone}
      className={cn(
        'inline-flex shrink-0 items-center leading-tight font-medium whitespace-nowrap',
        resolvedVariant === 'chip'
          ? cn(
              'rounded-[var(--tone-radius-sm)] border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] [corner-shape:var(--tone-corner-shape)]',
              tone === 'accent'
                ? 'border-[var(--tone-border-strong)] text-[var(--tone-ink)]'
                : tone === 'neutral'
                  ? 'text-[var(--tone-ink-secondary)]'
                  : STATUS_INK[tone],
              BADGE_SIZE[size],
            )
          : cn(STATUS_INK[tone], BADGE_CHROMELESS_SIZE[size]),
        className,
      )}
      {...props}
    >
      {renderedIcon}
      <span>{children}</span>
    </span>
  );
}

export { ToneBadge as Badge, ToneSpinner as Spinner };
