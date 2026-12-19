import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import * as React from 'react';
import { useToneGlassPill } from '../../lib/use-tone-glass-pill';
import { cn } from '../../lib/utils';

export interface ToneTabItem<T extends string = string> {
  value: T;
  label: React.ReactNode;
  /** 可选纯文本锁宽副本，防选中切换时水平抖动；未传时默认使用 label */
  labelText?: string;
  count?: number;
  icon?: React.ReactNode;
  /** 仅用于无 count 数字时的细小指示点（如未保存脏标记） */
  dot?: boolean;
  dotLabel?: string;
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
  md: 'h-[var(--tone-control-h)] px-3.5 text-[length:var(--tone-text-caption)]',
} as const;

/**
 * 零轨道灵动液态玻璃切换栏（Tone UI v1.3）：
 * - 基于 `@base-ui/react/tabs` 原生键盘漫游（左右箭头 / Home / End）
 * - 独立滑动液滴胶囊层 `.tone-pill-indicator.tone-glass-pill-active` 弹簧跟随 + 指针折射 + 拖拽滑选
 * - `[data-tone-pill-ready='true']` 时激活项不叠双层玻璃底色；首帧 / jsdom fallback 保留激活样式
 * - 每项用 `inline-grid` + 隐藏 `font-semibold` 副本锁宽，切 Tab 零水平抖动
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

  const handleSelect = React.useCallback(
    (next: T) => {
      if (value === undefined) {
        setInternalValue(next);
      }
      onChange?.(next);
    },
    [onChange, value],
  );

  const handleValueChange = (next: unknown) => {
    if (typeof next !== 'string') return;
    handleSelect(next as T);
  };

  const pill = useToneGlassPill<T>({
    activeValue: currentValue ?? null,
    items: itemValues,
    onSelect: handleSelect,
  });

  return (
    <BaseTabs.Root
      data-slot="tabs"
      value={currentValue}
      onValueChange={handleValueChange}
      className={cn('min-w-0 max-w-full', rootClassName)}
    >
      <BaseTabs.List
        ref={pill.setHostRef}
        aria-label={ariaLabel ?? ariaLabelAttr}
        {...pill.hostProps}
        className={cn(
          'tone-no-scrollbar tone-pill-host relative inline-flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto bg-transparent p-0.5',
          fullWidth && 'flex w-full',
          className,
        )}
      >
        <span
          ref={pill.pillRef}
          aria-hidden="true"
          data-tone-glass-highlight=""
          className="tone-glass-pill-active tone-pill-indicator"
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
              data-active={active ? 'true' : undefined}
              onPointerDown={(event) => {
                if (!item.disabled) pill.onItemPointerDown(event, item.value);
              }}
              onClick={(event) => {
                if (pill.shouldSuppressClick()) {
                  event.preventDefault();
                }
              }}
              onKeyDown={(event) => pill.onItemKeyDown(event, item.value)}
              className={cn(
                'tone-focus tone-pill-tab relative z-[1] inline-flex min-h-0 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full [corner-shape:round] border border-transparent bg-transparent whitespace-nowrap shadow-none select-none transition-colors duration-[var(--tone-dur-micro)] ease-[var(--tone-ease-out)] disabled:pointer-events-none disabled:opacity-45',
                fullWidth && 'flex-1',
                PILL_SIZE[size],
                active
                  ? 'tone-pill-tab-active font-medium text-[var(--tone-ink)]'
                  : 'font-normal text-[var(--tone-ink-secondary)] hover:text-[var(--tone-ink)]',
              )}
            >
              {item.icon ? <span className="inline-flex shrink-0 items-center">{item.icon}</span> : null}
              <span className="inline-grid place-items-center">
                <span
                  aria-hidden="true"
                  className="invisible col-start-1 row-start-1 font-semibold"
                >
                  {item.labelText ?? item.label}
                </span>
                <span className="col-start-1 row-start-1">{item.label}</span>
              </span>
              {item.count !== undefined ? (
                <span className="tone-tabular text-xs text-[var(--tone-ink-muted)]">
                  {item.count}
                </span>
              ) : null}
              {item.dot ? (
                <span
                  aria-label={item.dotLabel ?? '有未保存修改'}
                  className="inline-block size-1.5 shrink-0 rounded-full bg-[var(--tone-warning)]"
                />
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
 * 零轨道灵动液态玻璃分段控制器（SegmentedControl）：
 * 复用 `ToneTabs`（Base UI 键盘漫游 + 滑动液滴玻璃胶囊 + 拖拽滑选 + `inline-grid` 锁宽）。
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
