import { Menu as BaseMenu } from '@base-ui/react/menu';
import { Check } from 'lucide-react';
import * as React from 'react';
import { cn } from './cn';

export interface ToneDropdownMenuItem {
  id: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  shortcut?: string;
  checked?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
  onSelect?: () => void;
}

export interface ToneDropdownMenuProps {
  trigger: React.ReactElement;
  items: ReadonlyArray<ToneDropdownMenuItem>;
  align?: 'start' | 'end';
  side?: 'bottom' | 'top';
  sideOffset?: number;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

/**
 * Accessible Base UI Dropdown Menu (`@base-ui/react/menu`) with `.tone-glass-floating`
 * surface, keyboard navigation, Esc dismissal, and Cobalt active indicator.
 */
export function ToneDropdownMenu({
  trigger,
  items,
  align = 'end',
  side = 'bottom',
  sideOffset = 6,
  open,
  defaultOpen,
  onOpenChange,
  className,
}: ToneDropdownMenuProps) {
  return (
    <BaseMenu.Root
      data-slot="dropdown-menu"
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}
    >
      <BaseMenu.Trigger data-slot="dropdown-menu-trigger" render={trigger} />
      <BaseMenu.Portal>
        <BaseMenu.Positioner
          side={side}
          align={align}
          sideOffset={sideOffset}
          collisionPadding={8}
          style={{ zIndex: 'var(--tone-z-popover)' }}
        >
          <BaseMenu.Popup
            data-slot="dropdown-menu-content"
            data-tone-glass-surface="true"
            className={cn(
              'tone-glass-floating tone-popup-motion tone-focus min-w-[160px] rounded-[var(--tone-radius-lg)] border p-1 text-[var(--tone-ink)] [corner-shape:var(--tone-corner-shape)]',
              className,
            )}
          >
            {items.map((item) => (
              <React.Fragment key={item.id}>
                {item.separatorBefore ? (
                  <BaseMenu.Separator className="my-1 h-px bg-[var(--tone-border)]" />
                ) : null}
                <BaseMenu.Item
                  disabled={item.disabled}
                  onClick={item.onSelect}
                  data-slot="dropdown-menu-item"
                  className={cn(
                    'flex cursor-pointer items-center justify-between gap-2 rounded-[var(--tone-radius-sm)] px-2.5 py-1.5 text-[12px] font-normal outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-45 data-[highlighted]:bg-[var(--tone-bg-hover)]',
                    item.destructive
                      ? 'text-[var(--tone-danger-ink)] data-[highlighted]:bg-[var(--tone-danger-soft)]'
                      : 'text-[var(--tone-ink)]',
                  )}
                >
                  <span className="inline-flex min-w-0 items-center gap-2">
                    {item.icon ? (
                      <span className="inline-flex shrink-0 items-center text-[var(--tone-ink-muted)]">
                        {item.icon}
                      </span>
                    ) : null}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.checked ? (
                    <Check
                      className="size-3.5 shrink-0 text-[var(--tone-accent-ink)]"
                      strokeWidth={1.75}
                      absoluteStrokeWidth
                      aria-hidden="true"
                    />
                  ) : item.shortcut ? (
                    <span className="tone-tabular shrink-0 text-[12px] text-[var(--tone-ink-faint)]">
                      {item.shortcut}
                    </span>
                  ) : null}
                </BaseMenu.Item>
              </React.Fragment>
            ))}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

export { ToneDropdownMenu as DropdownMenu };
