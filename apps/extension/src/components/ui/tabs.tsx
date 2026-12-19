import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import * as React from 'react';
import { cn } from './cn';
import { useToneGlassPill } from './use-tone-glass-pill';

export interface ToneTabItem<T extends string = string> {
  value: T;
  label: React.ReactNode;
  /** Optional plain text width-lock copy to prevent shift when active weight changes. */
  labelText?: string;
  count?: number;
  icon?: React.ReactNode;
  disabled?: boolean;
  testId?: string;
}

export interface ToneTabsProps<T extends string = string> {
  items: ReadonlyArray<ToneTabItem<T>>;
  value?: T;
  defaultValue?: T;
  onChange?: (val: T) => void;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  ariaLabel?: string;
  'aria-label'?: string;
  className?: string;
  rootClassName?: string;
  children?: React.ReactNode;
}

const PILL_SIZE = {
  sm: 'h-[var(--tone-control-h-sm,30px)] px-2.5 text-[12px]',
  md: 'h-[var(--tone-control-h-md,32px)] px-3 text-[13px]',
} as const;

/**
 * Zero-track liquid droplet glass Tabs (`@base-ui/react/tabs`).
 * Inactive labels stay calm on `--tone-ink-secondary`; active trigger gets `.tone-glass-pill-active`
 * with width-locked typography to guarantee zero horizontal jitter.
 */
export function ToneTabs<T extends string = string>({
  items,
  value,
  defaultValue,
  onChange,
  size = 'sm',
  fullWidth = false,
  ariaLabel,
  'aria-label': ariaLabelAttr,
  className,
  rootClassName,
  children,
}: ToneTabsProps<T>) {
  const [internalValue, setInternalValue] = React.useState<T | undefined>(
    defaultValue ?? items[0]?.value,
  );
  const currentValue = value ?? internalValue;

  const handleValueChange = React.useCallback(
    (next: unknown) => {
      if (typeof next !== 'string') return;
      if (value === undefined) {
        setInternalValue(next as T);
      }
      onChange?.(next as T);
    },
    [value, onChange],
  );

  const itemValues = React.useMemo(() => items.map((item) => item.value), [items]);
  const glassPill = useToneGlassPill<T>({
    activeValue: currentValue ?? null,
    items: itemValues,
    onSelect: (next) => handleValueChange(next),
  });

  return (
    <BaseTabs.Root
      data-slot="tabs"
      value={currentValue}
      onValueChange={handleValueChange}
      className={cn('min-w-0', rootClassName)}
    >
      <BaseTabs.List
        ref={glassPill.setHostRef}
        aria-label={ariaLabel ?? ariaLabelAttr}
        {...glassPill.hostProps}
        className={cn(
          'tone-no-scrollbar relative inline-flex max-w-full items-center gap-0.5 overflow-x-auto bg-transparent p-0.5',
          fullWidth && 'flex w-full',
          className,
        )}
      >
        <span
          ref={glassPill.pillRef}
          aria-hidden="true"
          className="tone-glass-pill-active tone-pill-indicator"
          data-tone-glass-highlight=""
        />
        {items.map((item) => {
          const active = item.value === currentValue;
          const lockLabel = item.labelText ?? (typeof item.label === 'string' ? item.label : null);
          return (
            <BaseTabs.Tab
              key={item.value}
              ref={glassPill.registerItem(item.value)}
              value={item.value}
              disabled={item.disabled}
              data-testid={item.testId}
              data-tone-tab-active={active ? 'true' : undefined}
              data-tone-glass-surface={active ? 'true' : undefined}
              onPointerDown={(event) => {
                if (!item.disabled) glassPill.onItemPointerDown(event, item.value);
              }}
              onClick={(event) => {
                if (glassPill.shouldSuppressClick()) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
              className={cn(
                'tone-focus relative z-10 inline-flex min-h-0 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full whitespace-nowrap select-none transition-[color,background-color] duration-[var(--tone-dur-micro,120ms)] ease-[var(--tone-ease-out)] motion-reduce:transition-none disabled:pointer-events-none disabled:opacity-45 [corner-shape:round]',
                fullWidth && 'flex-1',
                PILL_SIZE[size],
                active
                  ? 'tone-glass-pill-active font-medium text-[var(--tone-ink)]'
                  : 'border border-transparent bg-transparent font-normal text-[var(--tone-ink-secondary)] shadow-none hover:text-[var(--tone-ink)]',
              )}
            >
              {item.icon ? (
                <span className="inline-flex shrink-0 items-center">{item.icon}</span>
              ) : null}
              {lockLabel ? (
                <span className="inline-grid place-items-center">
                  <span className="col-start-1 row-start-1">{item.label}</span>
                  <span
                    aria-hidden="true"
                    className="invisible col-start-1 row-start-1 h-0 overflow-hidden font-semibold select-none"
                  >
                    {lockLabel}
                  </span>
                </span>
              ) : (
                <span>{item.label}</span>
              )}
              {item.count !== undefined ? (
                <span className="tone-tabular text-[12px] text-[var(--tone-ink-muted)]">
                  {item.count}
                </span>
              ) : null}
            </BaseTabs.Tab>
          );
        })}
      </BaseTabs.List>
      {children}
    </BaseTabs.Root>
  );
}

export interface ToneTabPanelProps extends React.ComponentProps<typeof BaseTabs.Panel> {
  value: string;
}

export function ToneTabPanel({ className, ...props }: ToneTabPanelProps) {
  return (
    <BaseTabs.Panel data-slot="tab-panel" className={cn('tone-focus', className)} {...props} />
  );
}

export type ToneSegmentedControlProps<T extends string = string> = Omit<
  ToneTabsProps<T>,
  'children'
>;

/** Compact recessed-track segmented control backed by `ToneTabs` for single-choice inline options. */
export function ToneSegmentedControl<T extends string = string>({
  size = 'sm',
  className,
  ...props
}: ToneSegmentedControlProps<T>) {
  return (
    <ToneTabs
      size={size}
      className={cn(
        'rounded-full border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] p-0.5 [corner-shape:round]',
        className,
      )}
      {...props}
    />
  );
}

export { ToneSegmentedControl as SegmentedControl, ToneTabPanel as TabPanel, ToneTabs as Tabs };
