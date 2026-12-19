import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import * as React from 'react';
import { useToneGlassPill } from './../../lib/use-tone-glass-pill';
import { cn } from './../../lib/utils';

export interface ToneTabItem<T extends string = string> {
  value: T;
  label: React.ReactNode;
  /** 可选纯文本锁宽副本，防选中切换时水平抖动；未传时默认使用 label */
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
  sm: 'h-[var(--tone-control-h-sm)] px-3 text-[length:var(--tone-text-sm)]',
  md: 'h-[var(--tone-control-h-md)] px-3.5 text-[length:var(--tone-text-caption)]',
} as const;

/**
 * 零轨道（Zero-Track）液滴玻璃标签栏：
 * - 基于 `@base-ui/react/tabs` 原生键盘漫游（左右箭头 / Home / End）
 * - 外壳透明 `data-tone-glass-host="true"`，仅激活项带 `.tone-glass-pill-active`
 * - 每项用 `inline-grid` + 隐藏 `font-semibold` 副本锁宽，切 Tab 零位移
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
  const itemValues = React.useMemo(() => items.map((item) => item.value), [items]);

  const handleValueChange = (next: unknown) => {
    if (typeof next !== 'string') return;
    if (value === undefined) {
      setInternalValue(next as T);
    }
    onChange?.(next as T);
  };

  const pill = useToneGlassPill<T>({
    activeValue: currentValue ?? null,
    items: itemValues,
    onSelect: (next) => {
      if (value === undefined) {
        setInternalValue(next);
      }
      onChange?.(next);
    },
  });

  return (
    <BaseTabs.Root
      data-slot="tabs"
      value={currentValue}
      onValueChange={handleValueChange}
      className={cn('min-w-0', rootClassName)}
    >
      <BaseTabs.List
        ref={pill.setHostRef}
        aria-label={ariaLabel ?? ariaLabelAttr}
        {...pill.hostProps}
        className={cn(
          'tone-no-scrollbar relative inline-flex max-w-full items-center gap-1 overflow-x-auto bg-transparent p-0.5',
          fullWidth && 'flex w-full',
          className,
        )}
      >
        <span
          ref={pill.pillRef}
          aria-hidden="true"
          className="tone-glass-pill-active tone-pill-indicator"
          data-tone-glass-highlight=""
        />
        {items.map((item) => {
          const active = item.value === currentValue;
          return (
            <BaseTabs.Tab
              key={item.value}
              ref={pill.registerItem(item.value)}
              value={item.value}
              disabled={item.disabled}
              data-testid={item.testId}
              data-tone-glass-surface={active ? 'true' : undefined}
              onPointerDown={(e) => pill.onItemPointerDown(e, item.value)}
              onClick={(e) => {
                if (pill.shouldSuppressClick()) e.preventDefault();
              }}
              className={cn(
                'tone-focus relative z-10 inline-flex min-h-0 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full [corner-shape:round] whitespace-nowrap select-none transition-[color,background-color] duration-[var(--tone-dur-micro)] ease-[var(--tone-ease-out)] disabled:pointer-events-none disabled:opacity-45',
                fullWidth && 'flex-1',
                PILL_SIZE[size],
                active
                  ? 'tone-glass-pill-active tone-pill-item-active font-medium text-[var(--tone-ink)]'
                  : 'border border-transparent bg-transparent font-normal text-[var(--tone-ink-secondary)] shadow-none hover:text-[var(--tone-ink)]',
              )}
            >
              {item.icon && <span className="inline-flex shrink-0 items-center">{item.icon}</span>}
              <span className="inline-grid place-items-center">
                <span
                  aria-hidden="true"
                  className="invisible col-start-1 row-start-1 font-semibold"
                >
                  {item.labelText ?? item.label}
                </span>
                <span className="col-start-1 row-start-1">{item.label}</span>
              </span>
              {item.count !== undefined && (
                <span className="tone-tabular text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                  {item.count}
                </span>
              )}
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
    <BaseTabs.Panel
      data-slot="tab-panel"
      className={cn('tab-in tone-focus mt-4 rounded-[var(--tone-radius-md)]', className)}
      {...props}
    />
  );
}

export type ToneSegmentedOption<T extends string = string> = ToneTabItem<T>;

export interface ToneSegmentedControlProps<T extends string = string> {
  options: ReadonlyArray<ToneSegmentedOption<T>>;
  value?: T;
  defaultValue?: T;
  onChange?: (value: T) => void;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  ariaLabel?: string;
  'aria-label'?: string;
  className?: string;
}

/**
 * 零轨道分段控制器（SegmentedControl）：
 * 复用 Base UI Tabs 键盘漫游 + 透明轨道 + `.tone-glass-pill-active` 激活胶囊 + `inline-grid` 锁宽。
 */
export function ToneSegmentedControl<T extends string = string>({
  options,
  value,
  defaultValue,
  onChange,
  size = 'sm',
  fullWidth = false,
  ariaLabel,
  'aria-label': ariaLabelAttr,
  className,
}: ToneSegmentedControlProps<T>) {
  return (
    <ToneTabs
      items={options}
      value={value}
      defaultValue={defaultValue}
      onChange={onChange}
      size={size}
      fullWidth={fullWidth}
      ariaLabel={ariaLabel ?? ariaLabelAttr}
      className={className}
    />
  );
}

export {
  ToneTabs as Tabs,
  ToneTabPanel as TabPanel,
  ToneSegmentedControl as SegmentedControl,
};
