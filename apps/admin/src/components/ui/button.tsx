import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  "tone-pressable tone-focus inline-flex min-h-0 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[var(--tone-radius-md)] border text-[length:var(--tone-text-caption)] font-medium whitespace-nowrap select-none disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-[var(--tone-danger)] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          'tone-bevel-cta border-transparent bg-[var(--tone-primary)] text-[var(--tone-ink-on-primary)] shadow-[var(--tone-bevel-primary)] hover:bg-[var(--tone-primary-hover)] active:bg-[var(--tone-primary-active)] active:shadow-[var(--tone-bevel-pressed)]',
        destructive:
          'tone-bevel-cta border-transparent bg-[var(--tone-danger-solid)] text-[var(--tone-ink-on-danger)] shadow-[var(--tone-bevel-solid)] hover:bg-[var(--tone-danger-solid-hover)] active:shadow-[var(--tone-bevel-pressed)]',
        outline:
          'border-[var(--tone-border-strong)] bg-[var(--tone-bg-surface)] text-[var(--tone-ink)] shadow-[var(--tone-shadow-xs)] hover:border-[var(--tone-border-control)] hover:bg-[var(--tone-bg-hover)]',
        secondary:
          'border-[var(--tone-border-strong)] bg-[var(--tone-secondary)] text-[var(--tone-ink-on-secondary)] shadow-none hover:bg-[var(--tone-secondary-hover)] active:bg-[var(--tone-bg-active)]',
        ghost:
          'border-transparent bg-transparent text-[var(--tone-ink-secondary)] shadow-none hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]',
        link: 'border-transparent bg-transparent text-[var(--tone-ink)] shadow-none underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-[var(--tone-control-h)] px-4 has-[>svg]:px-3',
        xs: 'h-7 gap-1 rounded-[var(--tone-radius-sm)] px-2.5 text-xs has-[>svg]:px-2 [&_svg:not([class*="size-"])]:size-3',
        sm: 'h-[var(--tone-control-h-sm)] gap-1.5 px-3 text-[length:var(--tone-text-sm)] has-[>svg]:px-2.5',
        lg: 'h-[var(--tone-control-h-lg)] px-6 has-[>svg]:px-4',
        icon: 'size-[var(--tone-control-h)] p-0',
        'icon-xs': 'size-7 rounded-[var(--tone-radius-sm)] p-0 [&_svg:not([class*="size-"])]:size-3',
        'icon-sm': 'size-[var(--tone-control-h-sm)] p-0',
        'icon-lg': 'size-[var(--tone-control-h-lg)] p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

type ButtonProps = useRender.ComponentProps<'button'> & VariantProps<typeof buttonVariants>;

function Button({
  className,
  variant = 'default',
  size = 'default',
  render,
  type,
  ...props
}: ButtonProps) {
  return useRender({
    defaultTagName: 'button',
    render,
    props: {
      type: render ? type : (type ?? 'button'),
      'data-slot': 'button',
      'data-variant': variant,
      'data-size': size,
      className: cn(buttonVariants({ variant, size, className })),
      ...props,
    },
  });
}

export { Button, buttonVariants };
