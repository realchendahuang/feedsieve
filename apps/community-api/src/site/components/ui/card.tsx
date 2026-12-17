import * as React from 'react';
import { cn } from './../../lib/utils';

export type ToneCardVariant = 'default' | 'subtle' | 'elevated';
export type ToneCardRadius = 'md' | 'lg' | 'xl';

export interface ToneCardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: ToneCardVariant;
  radius?: ToneCardRadius;
  interactive?: boolean;
}

const RADIUS_CLS: Record<ToneCardRadius, string> = {
  md: 'rounded-[var(--tone-radius-md)]',
  lg: 'rounded-[var(--tone-radius-lg)]',
  xl: 'rounded-[var(--tone-radius-xl)]',
};

/**
 * Tone UI v1.2 不透明中性卡片：
 * - `default`：`.tone-card` 暖白纸面（深色自动带 `--tone-specular-top` 顶部 1px 高光）
 * - `subtle`：凹陷次表面 `--tone-bg-subtle` + `--tone-border-subtle`（用于卡片内嵌套或低层级分组）
 * - `elevated`：首页/展示面板专用大圆角容器（`--tone-radius-xl`，对齐 `/zh/ai` 展示面板）
 * 严禁在布局卡片上使用玻璃模糊。
 */
export function ToneCard({
  variant = 'default',
  radius,
  interactive = false,
  className,
  ...props
}: ToneCardProps) {
  const resolvedRadius = radius ?? (variant === 'elevated' ? 'xl' : 'lg');
  return (
    <div
      data-slot="card"
      data-variant={variant}
      className={cn(
        '[corner-shape:var(--tone-corner-shape)] text-[var(--tone-ink)]',
        variant === 'default' && 'tone-card',
        variant === 'subtle' &&
          'tone-card tone-card-subtle border border-[var(--tone-border-subtle)] bg-[var(--tone-bg-subtle)] shadow-none',
        variant === 'elevated' &&
          'relative isolate border border-[var(--tone-border)] bg-[var(--tone-bg-surface)] shadow-[var(--tone-shadow-xs)] dark:shadow-[var(--tone-specular-top),var(--tone-shadow-xs)]',
        RADIUS_CLS[resolvedRadius],
        interactive &&
          'transition-[border-color,background-color,box-shadow] duration-[var(--tone-dur-micro)] ease-[var(--tone-ease-out)] hover:border-[var(--tone-border-strong)] hover:bg-[var(--tone-bg-hover)]',
        className,
      )}
      {...props}
    />
  );
}

export function ToneCardHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="card-header"
      className={cn('flex items-start justify-between gap-3 px-5 pt-5', className)}
      {...props}
    />
  );
}

export function ToneCardTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      data-slot="card-title"
      className={cn(
        'text-[length:var(--tone-text-base)] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]',
        className,
      )}
      {...props}
    />
  );
}

export function ToneCardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      data-slot="card-description"
      className={cn(
        'mt-1 text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-muted)]',
        className,
      )}
      {...props}
    />
  );
}

export function ToneCardAction({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="card-action"
      className={cn('flex shrink-0 items-center gap-2', className)}
      {...props}
    />
  );
}

export function ToneCardContent({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="card-content" className={cn('px-5 py-4', className)} {...props} />;
}

export function ToneCardFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="card-footer"
      className={cn(
        'flex items-center justify-between gap-3 border-t border-[var(--tone-border-subtle)] px-5 py-3.5',
        className,
      )}
      {...props}
    />
  );
}

export {
  ToneCard as Card,
  ToneCardHeader as CardHeader,
  ToneCardTitle as CardTitle,
  ToneCardDescription as CardDescription,
  ToneCardAction as CardAction,
  ToneCardContent as CardContent,
  ToneCardFooter as CardFooter,
};
