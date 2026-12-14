import { Accordion as BaseAccordion } from '@base-ui/react/accordion';
import { ChevronDownIcon } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';

type AccordionProps = Omit<
  React.ComponentProps<typeof BaseAccordion.Root>,
  'multiple' | 'value' | 'defaultValue' | 'onValueChange'
> & {
  type?: 'single' | 'multiple';
  value?: string[];
  defaultValue?: string[];
  onValueChange?: (value: string[]) => void;
};

function Accordion({
  type = 'single',
  value,
  defaultValue,
  onValueChange,
  ...props
}: AccordionProps) {
  return (
    <BaseAccordion.Root
      data-slot="accordion"
      multiple={type === 'multiple'}
      value={value}
      defaultValue={defaultValue}
      onValueChange={
        onValueChange ? (next) => onValueChange(next.map((v) => String(v))) : undefined
      }
      {...props}
    />
  );
}

function AccordionItem({
  className,
  ...props
}: React.ComponentProps<typeof BaseAccordion.Item>) {
  return (
    <BaseAccordion.Item
      data-slot="accordion-item"
      className={cn('border-b border-[var(--tone-border)] last:border-b-0', className)}
      {...props}
    />
  );
}

function AccordionTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof BaseAccordion.Trigger>) {
  return (
    <BaseAccordion.Header className="m-0 flex">
      <BaseAccordion.Trigger
        data-slot="accordion-trigger"
        className={cn(
          'tone-focus flex min-h-0 flex-1 cursor-pointer items-center justify-between gap-4 rounded-[var(--tone-radius-md)] border-0 bg-transparent px-0 py-3.5 text-left text-[length:var(--tone-text-caption)] font-medium text-[var(--tone-ink)] shadow-none transition-colors duration-[var(--tone-dur-micro)] hover:bg-transparent hover:text-[var(--tone-ink)] disabled:pointer-events-none disabled:opacity-45 [&[data-panel-open]>svg]:rotate-180',
          className,
        )}
        {...props}
      >
        {children}
        <ChevronDownIcon
          className="pointer-events-none size-4 shrink-0 text-[var(--tone-ink-muted)] transition-transform duration-[var(--tone-dur-control)] ease-[var(--tone-ease-out)]"
          strokeWidth={1.5}
          absoluteStrokeWidth
        />
      </BaseAccordion.Trigger>
    </BaseAccordion.Header>
  );
}

function AccordionContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof BaseAccordion.Panel>) {
  return (
    <BaseAccordion.Panel
      data-slot="accordion-content"
      className="h-[var(--accordion-panel-height)] overflow-hidden text-[length:var(--tone-text-caption)] opacity-100 transition-[height,opacity] duration-[var(--tone-dur-panel)] ease-[var(--tone-ease-drawer)] data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[starting-style]:h-0 data-[starting-style]:opacity-0"
      {...props}
    >
      <div className={cn('pt-0 pb-4', className)}>{children}</div>
    </BaseAccordion.Panel>
  );
}

export { Accordion, AccordionItem, AccordionTrigger, AccordionContent };
