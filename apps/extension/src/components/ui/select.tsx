import { Select as BaseSelect } from '@base-ui/react/select';
import { Check, ChevronDown } from 'lucide-react';
import * as React from 'react';
import { cn } from './cn';

export interface ToneSelectOption<T extends string = string> {
  value: T;
  label: React.ReactNode;
  disabled?: boolean;
}

export interface ToneSelectProps<T extends string = string> {
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  options: ReadonlyArray<ToneSelectOption<T>>;
  placeholder?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  align?: 'start' | 'center' | 'end';
  ariaLabel?: string;
  'aria-label'?: string;
  className?: string;
  contentClassName?: string;
}

/**
 * Accessible Base UI Select with `.tone-glass-floating` menu surface,
 * `--tone-z-popover` layering, and Apple G² squircle geometry.
 */
export function ToneSelect<T extends string = string>({
  value,
  defaultValue,
  onValueChange,
  options,
  placeholder,
  disabled = false,
  size = 'sm',
  align = 'start',
  ariaLabel,
  'aria-label': ariaLabelAttr,
  className,
  contentClassName,
}: ToneSelectProps<T>) {
  const itemsMap = React.useMemo(() => {
    const map: Record<string, React.ReactNode> = {};
    for (const option of options) {
      map[option.value] = option.label;
    }
    return map;
  }, [options]);

  return (
    <BaseSelect.Root<string>
      data-slot="select"
      value={value}
      defaultValue={defaultValue}
      disabled={disabled}
      items={itemsMap}
      onValueChange={
        onValueChange
          ? (next) => {
              if (typeof next === 'string') onValueChange(next as T);
            }
          : undefined
      }
    >
      <BaseSelect.Trigger
        data-slot="select-trigger"
        aria-label={ariaLabel ?? ariaLabelAttr}
        className={cn(
          'tone-focus inline-flex min-h-0 cursor-pointer items-center justify-between gap-2 rounded-[var(--tone-radius-md)] border border-[var(--tone-border-control)] bg-[var(--tone-bg-input)] text-[var(--tone-ink)] shadow-[var(--tone-input-trough)] transition-[border-color,box-shadow] duration-[var(--tone-dur-micro,120ms)] ease-[var(--tone-ease-out)] motion-reduce:transition-none hover:not-disabled:border-[var(--tone-border-hover)] focus-visible:border-[var(--tone-control-accent)] disabled:cursor-not-allowed disabled:opacity-45 [corner-shape:var(--tone-corner-shape)]',
          size === 'sm'
            ? 'h-[var(--tone-control-h-sm,30px)] px-2.5 text-[12px]'
            : 'h-[var(--tone-control-h-md,32px)] px-3 text-[13px]',
          className,
        )}
      >
        <BaseSelect.Value
          data-slot="select-value"
          placeholder={placeholder}
          className="truncate text-left data-[placeholder]:text-[var(--tone-ink-faint)]"
        />
        <BaseSelect.Icon className="inline-flex shrink-0 text-[var(--tone-ink-muted)]">
          <ChevronDown
            className="size-3.5"
            strokeWidth={1.5}
            absoluteStrokeWidth
            aria-hidden="true"
          />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>

      <BaseSelect.Portal>
        <BaseSelect.Positioner
          align={align}
          sideOffset={6}
          alignItemWithTrigger={false}
          collisionPadding={8}
          style={{ zIndex: 'var(--tone-z-popover)' }}
        >
          <BaseSelect.Popup
            data-slot="select-content"
            data-tone-glass-surface="true"
            className={cn(
              'tone-glass-floating tone-popup-motion tone-scrollbar relative max-h-64 min-w-[var(--anchor-width)] overflow-x-hidden overflow-y-auto rounded-[var(--tone-radius-lg)] border p-1 text-[var(--tone-ink)] [corner-shape:var(--tone-corner-shape)]',
              contentClassName,
            )}
          >
            <BaseSelect.List className="outline-none">
              {options.map((option) => (
                <BaseSelect.Item
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled}
                  data-slot="select-item"
                  className="relative flex cursor-pointer items-center justify-between gap-2 rounded-[var(--tone-radius-sm)] px-2.5 py-1.5 text-[12px] font-normal text-[var(--tone-ink)] outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-45 data-[highlighted]:bg-[var(--tone-bg-hover)] data-[selected]:bg-[var(--tone-bg-selected)] data-[selected]:font-medium data-[selected]:text-[var(--tone-accent-ink)]"
                >
                  <BaseSelect.ItemText className="truncate">{option.label}</BaseSelect.ItemText>
                  <BaseSelect.ItemIndicator className="inline-flex shrink-0 text-[var(--tone-accent-ink)]">
                    <Check
                      className="size-3.5"
                      strokeWidth={1.75}
                      absoluteStrokeWidth
                      aria-hidden="true"
                    />
                  </BaseSelect.ItemIndicator>
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}

export { ToneSelect as Select };
