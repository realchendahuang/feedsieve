import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import * as React from 'react';
import { cn } from './cn';
import { useToneLiquidPill } from './use-tone-glass-pill';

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
  size?: 'sm' | 'md' | 'lg';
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
  lg: 'h-[var(--tone-control-h-lg,38px)] px-4 text-[14px]',
} as const;

const CAPSULE_RADIUS_CLS = 'rounded-[var(--tone-radius-pill)] [corner-shape:superellipse(1.06)]';
const EMPTY_TAB_ITEMS: ReadonlyArray<ToneTabItem<never>> = [];

function useHorizontalScrollOverflow(
  hostRef: React.RefObject<HTMLElement | null>,
  depsKey: number,
) {
  const [scrollState, setScrollState] = React.useState({
    overflowing: false,
    canScrollStart: false,
    canScrollEnd: false,
  });

  const sync = React.useCallback(() => {
    const el = hostRef.current;
    if (!el) return;
    const overflowing = el.scrollWidth > el.clientWidth + 1;
    const canScrollStart = overflowing && el.scrollLeft > 1;
    const canScrollEnd = overflowing && el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setScrollState((prev) =>
      prev.overflowing === overflowing &&
      prev.canScrollStart === canScrollStart &&
      prev.canScrollEnd === canScrollEnd
        ? prev
        : { overflowing, canScrollStart, canScrollEnd },
    );
  }, [hostRef]);

  React.useEffect(() => {
    sync();
    const el = hostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [depsKey, hostRef, sync]);

  const edgeFadeMask = scrollState.overflowing
    ? scrollState.canScrollStart && scrollState.canScrollEnd
      ? 'linear-gradient(to right, transparent 0, #000 12px, #000 calc(100% - 12px), transparent 100%)'
      : scrollState.canScrollStart
        ? 'linear-gradient(to right, transparent 0, #000 12px, #000 100%)'
        : scrollState.canScrollEnd
          ? 'linear-gradient(to right, #000 0, #000 calc(100% - 12px), transparent 100%)'
          : undefined
    : undefined;

  return { scrollState, sync, edgeFadeMask };
}

/**
 * Zero-track liquid droplet glass Tabs (`@base-ui/react/tabs`).
 * Powered by Tone UI v1.3 250Hz dual-spring WAAPI physics (`useToneLiquidPill`),
 * Apple G² continuous capsule geometry (`superellipse(1.06)`), and width-locked typography.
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
  const listElRef = React.useRef<HTMLDivElement | null>(null);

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
  const disabledSet = React.useMemo(
    () => new Set(items.filter((item) => item.disabled).map((item) => item.value)),
    [items],
  );

  const liquidPill = useToneLiquidPill<T>({
    activeValue: currentValue ?? null,
    items: itemValues,
    disabledItems: disabledSet,
    onSelect: (next) => handleValueChange(next),
  });

  const {
    scrollState,
    sync: syncScroll,
    edgeFadeMask,
  } = useHorizontalScrollOverflow(listElRef, items.length);

  const setListRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      listElRef.current = node;
      liquidPill.setHostRef(node);
    },
    [liquidPill],
  );

  return (
    <BaseTabs.Root
      data-slot="tabs"
      value={currentValue}
      onValueChange={(next) => {
        if (liquidPill.shouldSuppressClick()) return;
        handleValueChange(next);
      }}
      className={cn('min-w-0', rootClassName)}
    >
      <BaseTabs.List
        ref={setListRef}
        aria-label={ariaLabel ?? ariaLabelAttr}
        onScroll={scrollState.overflowing ? syncScroll : undefined}
        style={
          edgeFadeMask ? { maskImage: edgeFadeMask, WebkitMaskImage: edgeFadeMask } : undefined
        }
        {...liquidPill.hostProps}
        className={cn(
          'relative isolate max-w-full touch-pan-y items-center gap-1 bg-transparent px-0.5 py-1.5 select-none',
          scrollState.overflowing
            ? 'tone-no-scrollbar overflow-x-auto overflow-y-hidden'
            : 'overflow-visible',
          fullWidth ? 'flex w-full' : 'inline-flex',
          className,
        )}
      >
        <span
          ref={liquidPill.pillRef}
          aria-hidden="true"
          data-tone-glass-highlight=""
          data-tone-glass-overlay="true"
          className={cn(
            'tone-glass-pill-active tone-pill-indicator pointer-events-none absolute top-0 left-0',
            CAPSULE_RADIUS_CLS,
          )}
        />
        {items.map((item) => {
          const active = item.value === currentValue;
          const lockLabel = item.labelText ?? (typeof item.label === 'string' ? item.label : null);
          return (
            <BaseTabs.Tab
              key={item.value}
              ref={liquidPill.registerItem(item.value)}
              value={item.value}
              disabled={item.disabled}
              data-testid={item.testId}
              data-tone-tab-active={active ? 'true' : undefined}
              onPointerDown={(event) => {
                if (!item.disabled) liquidPill.onItemPointerDown(event, item.value);
              }}
              onClick={(event) => {
                if (liquidPill.shouldSuppressClick()) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
              className={cn(
                'tone-focus relative z-10 inline-flex min-h-0 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap select-none transition-colors duration-[var(--tone-dur-micro,120ms)] ease-[var(--tone-ease-out)] motion-reduce:transition-none disabled:pointer-events-none disabled:opacity-45',
                CAPSULE_RADIUS_CLS,
                fullWidth && 'min-w-0 flex-1',
                PILL_SIZE[size],
                active
                  ? 'font-semibold text-[var(--tone-ink)]'
                  : 'border border-transparent bg-transparent font-medium text-[var(--tone-ink-secondary)] shadow-none hover:text-[var(--tone-ink)]',
              )}
            >
              {active && !liquidPill.ready ? (
                <span
                  aria-hidden="true"
                  data-tone-glass-highlight=""
                  data-tone-glass-overlay="true"
                  className={cn(
                    'tone-glass-pill-active pointer-events-none absolute inset-0',
                    CAPSULE_RADIUS_CLS,
                  )}
                />
              ) : null}
              <span
                data-tone-pill-label=""
                className="relative z-10 inline-flex items-center justify-center gap-1.5"
              >
                {item.icon ? (
                  <span className="inline-flex shrink-0 items-center">{item.icon}</span>
                ) : null}
                {lockLabel ? (
                  <span className="tone-pill-label" data-label={lockLabel}>
                    {item.label}
                  </span>
                ) : (
                  <span>{item.label}</span>
                )}
                {item.count !== undefined ? (
                  <span className="tone-tabular text-[12px] text-[var(--tone-ink-muted)]">
                    {item.count}
                  </span>
                ) : null}
              </span>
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

export interface ToneSegmentedControlProps<T extends string = string> {
  /** 选项列表（与 `options` 互斥，保持历史调用向后兼容）。 */
  items?: ReadonlyArray<ToneTabItem<T>>;
  /** Tone UI SSOT 标准属性名，等同于 `items`。 */
  options?: ReadonlyArray<ToneTabItem<T>>;
  value?: T;
  defaultValue?: T;
  onChange?: (val: T) => void;
  size?: 'sm' | 'md' | 'lg';
  /** `track` 带内凹轨道（p-1 留足投影空间）；`floating` 零轨空气液滴。 */
  variant?: 'floating' | 'track';
  fullWidth?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  'aria-label'?: string;
  className?: string;
  rootClassName?: string;
}

/**
 * Accessible WAI-ARIA `role="radiogroup"` segmented control powered by `useToneLiquidPill`.
 * Supports both recessed `track` (`p-1` so liquid glass shadow & Fresnel rim never clip)
 * and zero-track `floating` variants.
 */
export function ToneSegmentedControl<T extends string = string>({
  items,
  options,
  value,
  defaultValue,
  onChange,
  size = 'sm',
  variant = 'track',
  fullWidth = false,
  disabled = false,
  ariaLabel,
  'aria-label': ariaLabelAttr,
  className,
  rootClassName,
}: ToneSegmentedControlProps<T>) {
  const list: ReadonlyArray<ToneTabItem<T>> = items ?? options ?? EMPTY_TAB_ITEMS;
  const [internalValue, setInternalValue] = React.useState<T | undefined>(
    defaultValue ?? list[0]?.value,
  );
  const currentValue = value ?? internalValue;
  const hostElRef = React.useRef<HTMLDivElement | null>(null);

  const selectValue = React.useCallback(
    (next: T) => {
      if (disabled || next === currentValue) return;
      if (value === undefined) {
        setInternalValue(next);
      }
      onChange?.(next);
    },
    [disabled, currentValue, value, onChange],
  );

  const itemValues = React.useMemo(() => list.map((item) => item.value), [list]);
  const disabledSet = React.useMemo(
    () => new Set(list.filter((item) => disabled || item.disabled).map((item) => item.value)),
    [list, disabled],
  );

  const liquidPill = useToneLiquidPill<T>({
    activeValue: currentValue ?? null,
    items: itemValues,
    disabledItems: disabledSet,
    enabled: !disabled,
    onSelect: selectValue,
  });

  const {
    scrollState,
    sync: syncScroll,
    edgeFadeMask,
  } = useHorizontalScrollOverflow(hostElRef, list.length);

  const setHostRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      hostElRef.current = node;
      liquidPill.setHostRef(node);
    },
    [liquidPill],
  );

  const firstEnabledIdx = list.findIndex((item) => !disabled && !item.disabled);
  const hasActive = list.some((item) => item.value === currentValue && !disabled && !item.disabled);

  return (
    <div
      ref={setHostRef}
      role="radiogroup"
      data-slot="segmented-control"
      data-variant={variant}
      data-disabled={disabled ? 'true' : undefined}
      aria-label={ariaLabel ?? ariaLabelAttr}
      aria-disabled={disabled || undefined}
      onScroll={scrollState.overflowing ? syncScroll : undefined}
      style={edgeFadeMask ? { maskImage: edgeFadeMask, WebkitMaskImage: edgeFadeMask } : undefined}
      {...liquidPill.hostProps}
      className={cn(
        'relative isolate max-w-full touch-pan-y items-center select-none',
        CAPSULE_RADIUS_CLS,
        variant === 'track'
          ? 'border border-[var(--tone-border)] bg-[var(--tone-control-track,var(--tone-bg-subtle))] p-1 shadow-[var(--tone-input-trough)]'
          : 'bg-transparent py-1',
        size === 'sm' ? 'gap-0.5' : 'gap-1',
        disabled && 'opacity-45',
        scrollState.overflowing
          ? 'tone-no-scrollbar overflow-x-auto overflow-y-hidden'
          : 'overflow-visible',
        fullWidth ? 'flex w-full' : 'inline-flex',
        rootClassName,
        className,
      )}
    >
      <span
        ref={liquidPill.pillRef}
        aria-hidden="true"
        data-tone-glass-highlight=""
        data-tone-glass-overlay="true"
        className={cn(
          'tone-glass-pill-active tone-pill-indicator pointer-events-none absolute top-0 left-0',
          CAPSULE_RADIUS_CLS,
        )}
      />
      {list.map((item, idx) => {
        const active = item.value === currentValue;
        const itemDisabled = Boolean(disabled || item.disabled);
        const isFocusable = active || (!hasActive && idx === firstEnabledIdx);
        const lockLabel = item.labelText ?? (typeof item.label === 'string' ? item.label : null);
        return (
          <button
            key={item.value}
            ref={liquidPill.registerItem(item.value)}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={itemDisabled ? -1 : isFocusable ? 0 : -1}
            disabled={itemDisabled}
            data-testid={item.testId}
            data-tone-tab-active={active ? 'true' : undefined}
            onPointerDown={(event) => {
              if (!itemDisabled) liquidPill.onItemPointerDown(event, item.value);
            }}
            onKeyDown={(event) => {
              if (!itemDisabled) liquidPill.onItemKeyDown(event, item.value);
            }}
            onClick={(event) => {
              if (liquidPill.shouldSuppressClick()) {
                event.preventDefault();
                event.stopPropagation();
                return;
              }
              if (!itemDisabled) selectValue(item.value);
            }}
            className={cn(
              'tone-focus relative z-10 inline-flex min-h-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap select-none transition-colors duration-[var(--tone-dur-micro,120ms)] ease-[var(--tone-ease-out)] motion-reduce:transition-none disabled:pointer-events-none disabled:opacity-45',
              CAPSULE_RADIUS_CLS,
              fullWidth ? 'min-w-0 flex-1' : 'shrink-0',
              PILL_SIZE[size],
              active
                ? 'font-semibold text-[var(--tone-ink)]'
                : 'border border-transparent bg-transparent font-medium text-[var(--tone-ink-secondary)] shadow-none hover:text-[var(--tone-ink)]',
            )}
          >
            {active && !liquidPill.ready ? (
              <span
                aria-hidden="true"
                data-tone-glass-highlight=""
                data-tone-glass-overlay="true"
                className={cn(
                  'tone-glass-pill-active pointer-events-none absolute inset-0',
                  CAPSULE_RADIUS_CLS,
                )}
              />
            ) : null}
            <span
              data-tone-pill-label=""
              className="relative z-10 inline-flex items-center justify-center gap-1.5"
            >
              {item.icon ? (
                <span className="inline-flex shrink-0 items-center">{item.icon}</span>
              ) : null}
              {lockLabel ? (
                <span className="tone-pill-label" data-label={lockLabel}>
                  {item.label}
                </span>
              ) : (
                <span>{item.label}</span>
              )}
              {item.count !== undefined ? (
                <span className="tone-tabular text-[12px] text-[var(--tone-ink-muted)]">
                  {item.count}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export { ToneSegmentedControl as SegmentedControl, ToneTabPanel as TabPanel, ToneTabs as Tabs };
