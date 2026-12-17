import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from './../../lib/utils';
import { ToneSpinner } from './badge';

/**
 * Tone UI v1.2 按钮：
 * - 默认 Apple G² 超椭圆 `--tone-radius-md` + `corner-shape: var(--tone-corner-shape)`，`pill` 显式开启圆胶囊
 * - 对齐 `--tone-control-h-sm/md/lg` 高度阶梯与 `font-medium` (500)
 * - 零 `transition-all`；支持 Base UI `render` 与等宽 `loading`
 */
const buttonVariants = cva(
  "tone-pressable tone-focus inline-flex min-h-0 shrink-0 cursor-pointer items-center justify-center gap-[var(--tone-btn-gap)] border font-medium whitespace-nowrap no-underline select-none transition-[background-color,border-color,color,box-shadow,opacity] duration-[var(--tone-dur-micro)] ease-[var(--tone-ease-out)] disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-[var(--tone-danger)] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary:
          'tone-bevel-cta border-transparent bg-[var(--tone-primary)] text-[var(--tone-ink-on-primary)] shadow-[var(--tone-bevel-primary)] hover:bg-[var(--tone-primary-hover)] active:bg-[var(--tone-primary-active)] active:shadow-[var(--tone-bevel-pressed)]',
        secondary:
          'border-[var(--tone-border)] bg-[var(--tone-bg-surface)] text-[var(--tone-ink)] shadow-[var(--tone-shadow-xs)] hover:border-[var(--tone-border-control)] hover:bg-[var(--tone-bg-hover)] active:bg-[var(--tone-bg-active)]',
        ghost:
          'border-transparent bg-transparent text-[var(--tone-ink-secondary)] shadow-none hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)] active:bg-[var(--tone-bg-active)]',
        destructive:
          'tone-bevel-cta border-transparent bg-[var(--tone-danger-solid)] text-[var(--tone-ink-on-danger)] shadow-[var(--tone-bevel-solid)] hover:bg-[var(--tone-danger-solid-hover)] active:shadow-[var(--tone-bevel-pressed)]',
        link: 'h-auto border-transparent bg-transparent px-0 text-[var(--tone-ink)] shadow-none underline-offset-4 hover:underline',
      },
      size: {
        xs: 'h-7 px-[var(--tone-btn-px-xs)] text-[length:var(--tone-text-xs)] [&_svg:not([class*="size-"])]:size-3.5',
        sm: 'h-[var(--tone-control-h-sm)] px-[var(--tone-btn-px-sm)] text-[length:var(--tone-text-sm)]',
        md: 'h-[var(--tone-control-h-md)] px-[var(--tone-btn-px-md)] text-[length:var(--tone-text-caption)]',
        lg: 'h-[var(--tone-control-h-lg)] px-[var(--tone-btn-px-lg)] text-[length:var(--tone-text-base)]',
        icon: 'size-[var(--tone-control-h-md)] p-0',
        'icon-xs': 'size-7 p-0 [&_svg:not([class*="size-"])]:size-3.5',
        'icon-sm': 'size-[var(--tone-control-h-sm)] p-0',
        'icon-lg': 'size-[var(--tone-control-h-lg)] p-0',
      },
      pill: {
        false: 'rounded-[var(--tone-radius-md)] [corner-shape:var(--tone-corner-shape)]',
        true: 'rounded-full [corner-shape:round]',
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
  const isDisabled = disabled || loading;
  const content = loading ? (
    <span className="inline-grid place-items-center">
      <span className="invisible col-start-1 row-start-1 inline-flex items-center gap-[var(--tone-btn-gap)]">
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
