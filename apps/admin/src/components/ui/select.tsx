import { Select as BaseSelect } from '@base-ui/react/select';
import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';

/** 递归收集 children 内 SelectItem 的 value -> label，确保下拉尚未展开时首帧也能显示友好文本 */
function collectSelectItems(node: React.ReactNode, map: Record<string, React.ReactNode>): void {
  React.Children.forEach(node, (child) => {
    if (!React.isValidElement<{ value?: unknown; children?: React.ReactNode }>(child)) return;
    if (child.type === SelectItem && typeof child.props.value === 'string') {
      map[child.props.value] = child.props.children;
      return;
    }
    if (child.props.children) {
      collectSelectItems(child.props.children, map);
    }
  });
}

type SelectProps = Omit<
  React.ComponentProps<typeof BaseSelect.Root<string>>,
  'onValueChange' | 'items'
> & {
  onValueChange?: (value: string) => void;
  items?: Record<string, React.ReactNode>;
};

function Select({ children, onValueChange, items, ...props }: SelectProps) {
  const autoItems = React.useMemo(() => {
    if (items) return items;
    const map: Record<string, React.ReactNode> = {};
    collectSelectItems(children, map);
    return map;
  }, [children, items]);

  return (
    <BaseSelect.Root<string>
      data-slot="select"
      items={autoItems}
      onValueChange={
        onValueChange
          ? (next) => {
              if (next != null) onValueChange(next);
            }
          : undefined
      }
      {...props}
    >
      {children}
    </BaseSelect.Root>
  );
}

function SelectGroup(props: React.ComponentProps<typeof BaseSelect.Group>) {
  return <BaseSelect.Group data-slot="select-group" {...props} />;
}

function SelectValue({
  placeholder,
  ...props
}: React.ComponentProps<typeof BaseSelect.Value> & { placeholder?: React.ReactNode }) {
  return <BaseSelect.Value data-slot="select-value" placeholder={placeholder} {...props} />;
}

function SelectTrigger({
  className,
  size = 'default',
  children,
  ...props
}: React.ComponentProps<typeof BaseSelect.Trigger> & {
  size?: 'sm' | 'default';
}) {
  return (
    <BaseSelect.Trigger
      data-slot="select-trigger"
      data-size={size}
      className={cn(
        'tone-focus flex min-h-0 w-fit cursor-pointer items-center justify-between gap-2 rounded-[var(--tone-radius-md)] border border-[var(--tone-border-control-soft)] bg-[var(--tone-bg-input)] px-3 py-2 text-[length:var(--tone-text-caption)] whitespace-nowrap text-[var(--tone-ink)] shadow-[var(--tone-input-trough)] transition-[border-color,box-shadow] duration-[var(--tone-dur-micro)] hover:not-disabled:border-[var(--tone-border-control)] hover:not-disabled:bg-[var(--tone-bg-input)] focus-visible:border-[var(--tone-control-accent)] disabled:cursor-not-allowed disabled:opacity-45 aria-invalid:border-[var(--tone-danger)] data-[placeholder]:text-[var(--tone-ink-faint)] data-[size=default]:h-[var(--tone-control-h)] data-[size=sm]:h-[var(--tone-control-h-sm)] *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4 [&_svg:not([class*="text-"])]:text-[var(--tone-ink-muted)]',
        className,
      )}
      {...props}
    >
      {children}
      <BaseSelect.Icon className="inline-flex text-[var(--tone-ink-muted)]">
        <ChevronDownIcon className="size-4" strokeWidth={1.5} absoluteStrokeWidth />
      </BaseSelect.Icon>
    </BaseSelect.Trigger>
  );
}

function SelectContent({
  className,
  children,
  align = 'start',
  sideOffset = 6,
  ...props
}: React.ComponentProps<typeof BaseSelect.Popup> & {
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
}) {
  return (
    <BaseSelect.Portal>
      <BaseSelect.Positioner
        align={align}
        sideOffset={sideOffset}
        alignItemWithTrigger={false}
        style={{ zIndex: 'var(--tone-z-popover)' }}
      >
        <BaseSelect.Popup
          data-slot="select-content"
          data-tone-glass-surface="true"
          className={cn(
            'tone-glass-floating tone-popup-motion tone-scrollbar relative max-h-72 min-w-[var(--anchor-width)] overflow-x-hidden overflow-y-auto rounded-[var(--tone-radius-lg)] border p-1 text-[var(--tone-ink)]',
            className,
          )}
          {...props}
        >
          <SelectScrollUpButton />
          <BaseSelect.List className="outline-none">{children}</BaseSelect.List>
          <SelectScrollDownButton />
        </BaseSelect.Popup>
      </BaseSelect.Positioner>
    </BaseSelect.Portal>
  );
}

function SelectLabel({
  className,
  ...props
}: React.ComponentProps<typeof BaseSelect.GroupLabel>) {
  return (
    <BaseSelect.GroupLabel
      data-slot="select-label"
      className={cn('px-2 py-1.5 text-xs font-medium text-[var(--tone-ink-muted)]', className)}
      {...props}
    />
  );
}

function SelectItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof BaseSelect.Item>) {
  return (
    <BaseSelect.Item
      data-slot="select-item"
      className={cn(
        'relative flex w-full cursor-pointer items-center gap-2 rounded-[var(--tone-radius-sm)] py-1.5 pr-8 pl-2.5 text-[length:var(--tone-text-caption)] font-normal text-[var(--tone-ink)] outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-45 data-[highlighted]:bg-[var(--tone-bg-hover)] data-[selected]:font-medium [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4 [&_svg:not([class*="text-"])]:text-[var(--tone-ink-muted)]',
        className,
      )}
      {...props}
    >
      <span
        data-slot="select-item-indicator"
        className="absolute right-2 flex size-3.5 items-center justify-center"
      >
        <BaseSelect.ItemIndicator>
          <CheckIcon className="size-3.5 text-[var(--tone-ink)]" strokeWidth={1.75} />
        </BaseSelect.ItemIndicator>
      </span>
      <BaseSelect.ItemText>{children}</BaseSelect.ItemText>
    </BaseSelect.Item>
  );
}

function SelectSeparator({
  className,
  ...props
}: React.ComponentProps<typeof BaseSelect.Separator>) {
  return (
    <BaseSelect.Separator
      data-slot="select-separator"
      className={cn('pointer-events-none -mx-1 my-1 h-px bg-[var(--tone-border)]', className)}
      {...props}
    />
  );
}

function SelectScrollUpButton({
  className,
  ...props
}: React.ComponentProps<typeof BaseSelect.ScrollUpArrow>) {
  return (
    <BaseSelect.ScrollUpArrow
      data-slot="select-scroll-up-button"
      className={cn('flex cursor-default items-center justify-center py-1 text-[var(--tone-ink-muted)]', className)}
      {...props}
    >
      <ChevronUpIcon className="size-4" strokeWidth={1.5} />
    </BaseSelect.ScrollUpArrow>
  );
}

function SelectScrollDownButton({
  className,
  ...props
}: React.ComponentProps<typeof BaseSelect.ScrollDownArrow>) {
  return (
    <BaseSelect.ScrollDownArrow
      data-slot="select-scroll-down-button"
      className={cn('flex cursor-default items-center justify-center py-1 text-[var(--tone-ink-muted)]', className)}
      {...props}
    >
      <ChevronDownIcon className="size-4" strokeWidth={1.5} />
    </BaseSelect.ScrollDownArrow>
  );
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
};
