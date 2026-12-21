import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import * as React from 'react';
import { cn } from './cn';

export interface ToneTooltipProviderProps {
  delay?: number;
  closeDelay?: number;
  timeout?: number;
  children: React.ReactNode;
}

export function ToneTooltipProvider({
  delay = 220,
  closeDelay = 80,
  timeout = 400,
  children,
}: ToneTooltipProviderProps) {
  return (
    <BaseTooltip.Provider
      data-slot="tooltip-provider"
      delay={delay}
      closeDelay={closeDelay}
      timeout={timeout}
    >
      {children}
    </BaseTooltip.Provider>
  );
}

export interface ToneTooltipProps {
  content: React.ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  delay?: number;
  closeDelay?: number;
  disabled?: boolean;
  className?: string;
  children: React.ReactElement;
}

/**
 * Accessible Base UI tooltip opening on both hover and keyboard focus.
 * Renders directly onto the child trigger via Base UI `render` (no nested interactive tags).
 */
export function ToneTooltip({
  content,
  side = 'top',
  align = 'center',
  sideOffset = 6,
  delay,
  closeDelay,
  disabled = false,
  className,
  children,
}: ToneTooltipProps) {
  if (disabled || content === null || content === undefined || content === '') {
    return children;
  }

  return (
    <BaseTooltip.Root data-slot="tooltip">
      <BaseTooltip.Trigger
        data-slot="tooltip-trigger"
        delay={delay}
        closeDelay={closeDelay}
        render={children}
      />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner
          side={side}
          align={align}
          sideOffset={sideOffset}
          collisionPadding={8}
          style={{ zIndex: 'var(--tone-z-tooltip)' }}
        >
          <BaseTooltip.Popup
            data-slot="tooltip-content"
            data-tone-glass-surface="true"
            className={cn(
              'tone-glass-floating tone-popup-motion w-max max-w-[260px] rounded-[var(--tone-radius-md)] border px-2.5 py-1.5 text-[12px] leading-snug font-normal whitespace-pre-line text-[var(--tone-ink)] [corner-shape:var(--tone-corner-shape)]',
              className,
            )}
          >
            {content}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}

export interface ToneHelpIconProps {
  text: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  className?: string;
}

/**
 * Minimalist `!` hover/focus help icon mandated by FeedSieve popup rules.
 * Necessary explanations stay tucked inside this icon rather than inline filler copy.
 */
export function ToneHelpIcon({
  text,
  side = 'bottom',
  align = 'center',
  className,
}: ToneHelpIconProps) {
  return (
    <ToneTooltip content={text} side={side} align={align} delay={120}>
      <button
        type="button"
        data-slot="help-icon"
        aria-label={text}
        className={cn(
          'help-icon group tone-focus -m-1.5 inline-flex size-7 min-h-0 shrink-0 cursor-help items-center justify-center rounded-full border-0 bg-transparent p-0 shadow-none hover:border-transparent hover:bg-transparent hover:shadow-none active:bg-transparent active:shadow-none [corner-shape:round]',
          className,
        )}
      >
        <span
          aria-hidden="true"
          className="inline-flex size-4 items-center justify-center rounded-full border border-[var(--tone-border-strong)] bg-transparent text-[12px] leading-none font-medium text-[var(--tone-ink-muted)] transition-[border-color,color,background-color] duration-[var(--tone-dur-micro,120ms)] ease-[var(--tone-ease-out)] motion-reduce:transition-none group-hover:border-[var(--tone-accent-border)] group-hover:bg-[var(--tone-accent-soft)] group-hover:text-[var(--tone-accent-ink)] [corner-shape:round]"
        >
          !
        </span>
      </button>
    </ToneTooltip>
  );
}

export { ToneHelpIcon as HelpIcon, ToneTooltip as Tooltip, ToneTooltipProvider as TooltipProvider };
