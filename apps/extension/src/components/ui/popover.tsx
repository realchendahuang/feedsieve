import { Popover as BasePopover } from '@base-ui/react/popover';
import { X } from 'lucide-react';
import * as React from 'react';
import { cn } from './cn';

export interface TonePopoverProps {
  trigger: React.ReactElement;
  children: React.ReactNode;
  title?: React.ReactNode;
  ariaLabel?: string;
  showClose?: boolean;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  alignOffset?: number;
  className?: string;
}

/**
 * Accessible Base UI Popover with `.tone-glass-floating` surface,
 * `--tone-z-popover` layering, Esc dismissal, and focus return.
 */
export function TonePopover({
  trigger,
  children,
  title,
  ariaLabel,
  showClose = false,
  open,
  defaultOpen,
  onOpenChange,
  side = 'bottom',
  align = 'start',
  sideOffset = 6,
  alignOffset = 0,
  className,
}: TonePopoverProps) {
  return (
    <BasePopover.Root
      data-slot="popover"
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}
    >
      <BasePopover.Trigger data-slot="popover-trigger" render={trigger} />
      <BasePopover.Portal>
        <BasePopover.Positioner
          side={side}
          align={align}
          sideOffset={sideOffset}
          alignOffset={alignOffset}
          collisionPadding={8}
          style={{ zIndex: 'var(--tone-z-popover)' }}
        >
          <BasePopover.Popup
            data-slot="popover-content"
            data-tone-glass-surface="true"
            aria-label={ariaLabel}
            className={cn(
              'tone-glass-floating tone-popup-motion tone-focus w-72 max-w-[calc(100vw-16px)] rounded-[var(--tone-radius-lg)] border p-3 text-[13px] text-[var(--tone-ink)] [corner-shape:var(--tone-corner-shape)]',
              className,
            )}
          >
            {title || showClose ? (
              <div className="mb-2 flex items-center justify-between gap-2">
                {title ? (
                  <BasePopover.Title className="text-[13px] font-semibold text-[var(--tone-ink)]">
                    {title}
                  </BasePopover.Title>
                ) : (
                  <span />
                )}
                {showClose ? (
                  <BasePopover.Close
                    aria-label="关闭"
                    className="tone-focus inline-flex size-6 min-h-0 cursor-pointer items-center justify-center rounded-[var(--tone-radius-sm)] border-0 bg-transparent p-0 text-[var(--tone-ink-muted)] transition-colors duration-[var(--tone-dur-micro,120ms)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
                  >
                    <X
                      className="size-3.5"
                      strokeWidth={1.5}
                      absoluteStrokeWidth
                      aria-hidden="true"
                    />
                  </BasePopover.Close>
                ) : null}
              </div>
            ) : null}
            {children}
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
}

export function TonePopoverHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="popover-header"
      className={cn('mb-2 flex items-center justify-between gap-2', className)}
      {...props}
    />
  );
}

export function TonePopoverBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="popover-body" className={cn('space-y-2', className)} {...props} />;
}

export function TonePopoverFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="popover-footer"
      className={cn(
        'mt-3 flex items-center justify-end gap-2 border-t border-[var(--tone-border)] pt-2.5',
        className,
      )}
      {...props}
    />
  );
}

export {
  TonePopover as Popover,
  TonePopoverBody as PopoverBody,
  TonePopoverFooter as PopoverFooter,
  TonePopoverHeader as PopoverHeader,
};
