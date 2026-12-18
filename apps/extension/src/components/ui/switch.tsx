import { Switch as BaseSwitch } from '@base-ui/react/switch';
import * as React from 'react';
import { cn } from './cn';

export interface ToneSwitchProps extends Omit<
  React.ComponentProps<typeof BaseSwitch.Root>,
  'onCheckedChange'
> {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** Accessible label; renders visually when `showLabel` is true, otherwise applied as `aria-label`. */
  label?: string;
  showLabel?: boolean;
  size?: 'sm' | 'md';
}

const TRACK_SIZE = {
  sm: 'h-[20px] w-[34px] p-[2px]',
  md: 'h-[22px] w-[38px] p-[2px]',
} as const;

const THUMB_SIZE = {
  sm: 'size-[16px] data-[checked]:translate-x-[14px]',
  md: 'size-[18px] data-[checked]:translate-x-[16px]',
} as const;

/**
 * Accessible Base UI toggle switch with Cobalt (`--tone-control-accent`) checked track
 * and elevated specular thumb.
 */
export function ToneSwitch({
  checked,
  defaultChecked,
  onCheckedChange,
  label,
  showLabel = false,
  size = 'sm',
  disabled,
  className,
  'aria-label': ariaLabel,
  ...props
}: ToneSwitchProps) {
  const root = (
    <BaseSwitch.Root
      data-slot="switch"
      checked={checked}
      defaultChecked={defaultChecked}
      disabled={disabled}
      aria-label={ariaLabel ?? (showLabel ? undefined : label)}
      onCheckedChange={onCheckedChange ? (next) => onCheckedChange(next) : undefined}
      className={cn(
        'tone-focus relative inline-flex shrink-0 cursor-pointer items-center rounded-full border-0 bg-[var(--tone-switch-track)] transition-[background-color,box-shadow] duration-[var(--tone-dur-control,160ms)] ease-[var(--tone-ease-out)] motion-reduce:transition-none data-[checked]:bg-[var(--tone-control-accent)] disabled:cursor-not-allowed disabled:opacity-45 [corner-shape:round]',
        TRACK_SIZE[size],
        className,
      )}
      {...props}
    >
      <BaseSwitch.Thumb
        data-slot="switch-thumb"
        className={cn(
          'pointer-events-none block rounded-full bg-[var(--tone-switch-thumb-checked,#ffffff)] shadow-[var(--tone-switch-thumb-checked-shadow)] transition-transform duration-[var(--tone-dur-control,160ms)] ease-[var(--tone-ease-out)] motion-reduce:transition-none [corner-shape:round]',
          THUMB_SIZE[size],
        )}
      />
    </BaseSwitch.Root>
  );

  if (!showLabel || !label) return root;

  return (
    <label
      className={cn(
        'inline-flex cursor-pointer items-center gap-2 text-[13px] font-normal text-[var(--tone-ink)] select-none',
        disabled && 'cursor-not-allowed opacity-45',
      )}
    >
      {root}
      <span>{label}</span>
    </label>
  );
}

export { ToneSwitch as Switch };
