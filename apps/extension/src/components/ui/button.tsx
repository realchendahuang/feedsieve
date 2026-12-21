import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { ToneSpinner } from './badge';
import { cn } from './cn';

const buttonVariants = cva(
  "tone-pressable tone-focus inline-flex min-h-0 shrink-0 cursor-pointer items-center justify-center gap-[var(--tone-btn-gap,6px)] border font-medium whitespace-nowrap no-underline select-none transition-[background-color,border-color,color,box-shadow,opacity] duration-[var(--tone-dur-micro,120ms)] ease-[var(--tone-ease-out)] motion-reduce:transition-none disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-[var(--tone-danger)] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary:
          'tone-bevel-cta border-transparent bg-[var(--tone-primary)] text-[var(--tone-ink-on-primary)] shadow-[var(--tone-bevel-primary)] hover:bg-[var(--tone-primary-hover)] active:bg-[var(--tone-primary-active,var(--tone-primary-hover))] active:shadow-[var(--tone-bevel-pressed)] disabled:border-[var(--tone-border)] disabled:bg-[var(--tone-bg-subtle)] disabled:text-[var(--tone-ink-muted)] disabled:opacity-100 disabled:shadow-none',
        accent:
          'tone-bevel-cta border-transparent bg-[var(--tone-accent-solid)] text-[var(--tone-ink-on-accent)] shadow-[var(--tone-bevel-solid)] hover:bg-[var(--tone-accent-solid-hover)] active:bg-[var(--tone-accent-active)] active:shadow-[var(--tone-bevel-pressed)] disabled:border-[var(--tone-border)] disabled:bg-[var(--tone-bg-subtle)] disabled:text-[var(--tone-ink-muted)] disabled:opacity-100 disabled:shadow-none',
        secondary:
          'border-[var(--tone-border)] bg-[var(--tone-bg-surface)] text-[var(--tone-ink)] shadow-[var(--tone-shadow-xs)] hover:border-[var(--tone-border-strong)] hover:bg-[var(--tone-bg-hover)] active:bg-[var(--tone-bg-active)]',
        ghost:
          'border-transparent bg-transparent text-[var(--tone-ink-secondary)] shadow-none hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)] active:bg-[var(--tone-bg-active)]',
        destructive:
          'tone-bevel-cta border-transparent bg-[var(--tone-danger-solid)] text-[var(--tone-ink-on-danger)] shadow-[var(--tone-bevel-solid)] hover:bg-[var(--tone-danger-solid-hover)] active:shadow-[var(--tone-bevel-pressed)] disabled:border-[var(--tone-border)] disabled:bg-[var(--tone-bg-subtle)] disabled:text-[var(--tone-ink-muted)] disabled:opacity-100 disabled:shadow-none',
        link: 'h-auto border-transparent bg-transparent px-0 text-[var(--tone-accent-ink)] shadow-none underline-offset-4 hover:underline',
      },
      size: {
        xs: 'h-7 px-2.5 text-[12px] [&_svg:not([class*="size-"])]:size-3.5',
        sm: 'h-[var(--tone-control-h-sm,30px)] px-2.5 text-[12px] [&_svg:not([class*="size-"])]:size-3.5',
        md: 'h-[var(--tone-control-h-md,32px)] px-3 text-[13px]',
        lg: 'h-[var(--tone-control-h-lg,38px)] px-4 text-[14px]',
        icon: 'size-[var(--tone-control-h-md,32px)] p-0',
        'icon-xs': 'size-7 p-0 [&_svg:not([class*="size-"])]:size-3.5',
        'icon-sm':
          'size-[var(--tone-control-h-sm,30px)] p-0 [&_svg:not([class*="size-"])]:size-3.5',
        'icon-lg': 'size-[var(--tone-control-h-lg,38px)] p-0',
      },
      pill: {
        false: 'rounded-[var(--tone-radius-md)] [corner-shape:var(--tone-corner-shape)]',
        true: 'rounded-[var(--tone-radius-pill)] [corner-shape:superellipse(1.06)]',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
      pill: false,
    },
  },
);

export type ToneButtonProps = useRender.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    loading?: boolean;
  };

/**
 * Tone UI tactile button powered by Base UI `useRender`.
 * Primary CTAs default to monochrome Pure Ink (`--tone-primary`); reserve `accent` strictly for <=1% brand emphasis.
 */
export function ToneButton({
  className,
  variant = 'primary',
  size = 'md',
  pill = false,
  loading = false,
  disabled,
  render,
  type,
  children,
  ...props
}: ToneButtonProps) {
  const isDisabled = disabled === true || loading;
  const content = loading ? (
    <span className="inline-grid place-items-center">
      <span className="invisible col-start-1 row-start-1 inline-flex items-center gap-[var(--tone-btn-gap,6px)]">
        {children}
      </span>
      <span className="col-start-1 row-start-1 inline-flex items-center justify-center">
        <ToneSpinner size={size === 'xs' || size === 'icon-xs' ? 'xs' : 'sm'} />
      </span>
    </span>
  ) : (
    children
  );

  return useRender({
    defaultTagName: 'button',
    render,
    props: {
      type: render ? type : (type ?? 'button'),
      disabled: render ? undefined : isDisabled,
      'aria-busy': loading || undefined,
      'aria-disabled': isDisabled || undefined,
      'data-slot': 'button',
      'data-variant': variant,
      'data-size': size,
      className: cn(buttonVariants({ variant, size, pill, className })),
      children: content,
      ...props,
    },
  });
}

export { ToneButton as Button, buttonVariants };
