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
  sm: '[--tone-switch-w:36px] [--tone-switch-h:20px] [--tone-switch-thumb:16px] [--tone-switch-travel:16px]',
  md: '',
} as const;

/**
 * Accessible Base UI toggle switch aligned with Tone UI v1.3 `.tone-switch` / `.tone-switch-thumb`
 * single-source travel (`translate3d(var(--tone-switch-travel), 0, 0)`) and press droplet lens.
 */
export function ToneSwitch({
  checked,
  defaultChecked,
  onCheckedChange,
  label,
  showLabel = false,
  size = 'md',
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
        'tone-switch tone-focus shrink-0 border-0 motion-reduce:transition-none',
        TRACK_SIZE[size],
        className,
      )}
      {...props}
    >
      <BaseSwitch.Thumb
        data-slot="switch-thumb"
        className="tone-switch-thumb pointer-events-none motion-reduce:transition-none"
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
