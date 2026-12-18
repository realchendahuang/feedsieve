import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox';
import { Check, Minus } from 'lucide-react';
import * as React from 'react';
import { cn } from './cn';

export interface ToneCheckboxProps extends Omit<
  React.ComponentProps<typeof BaseCheckbox.Root>,
  'onCheckedChange'
> {
  checked?: boolean;
  defaultChecked?: boolean;
  indeterminate?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  label?: React.ReactNode;
}

/** Accessible Base UI checkbox using Cobalt `--tone-control-accent` checked fill and `--tone-ink-on-accent` glyph. */
export function ToneCheckbox({
  checked,
  defaultChecked,
  indeterminate = false,
  onCheckedChange,
  label,
  disabled,
  className,
  ...props
}: ToneCheckboxProps) {
  const box = (
    <BaseCheckbox.Root
      data-slot="checkbox"
      checked={checked}
      defaultChecked={defaultChecked}
      indeterminate={indeterminate}
      disabled={disabled}
      onCheckedChange={onCheckedChange ? (next) => onCheckedChange(next) : undefined}
      className={cn(
        'tone-focus inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border border-[var(--tone-border-control)] bg-[var(--tone-bg-input)] text-[var(--tone-ink-on-accent)] transition-[background-color,border-color,box-shadow] duration-[var(--tone-dur-micro,120ms)] ease-[var(--tone-ease-out)] motion-reduce:transition-none hover:not-disabled:border-[var(--tone-border-hover)] data-[checked]:border-[var(--tone-control-accent)] data-[checked]:bg-[var(--tone-control-accent)] data-[indeterminate]:border-[var(--tone-control-accent)] data-[indeterminate]:bg-[var(--tone-control-accent)] disabled:cursor-not-allowed disabled:opacity-45',
        className,
      )}
      {...props}
    >
      <BaseCheckbox.Indicator
        data-slot="checkbox-indicator"
        className="inline-flex items-center justify-center"
      >
        {indeterminate ? (
          <Minus className="size-3" strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
        ) : (
          <Check className="size-3" strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
        )}
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  );

  if (!label) return box;

  return (
    <label
      className={cn(
        'inline-flex cursor-pointer items-center gap-2 text-[13px] font-normal text-[var(--tone-ink)] select-none',
        disabled && 'cursor-not-allowed opacity-45',
      )}
    >
      {box}
      <span>{label}</span>
    </label>
  );
}

export { ToneCheckbox as Checkbox };
