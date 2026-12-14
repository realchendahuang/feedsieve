import * as React from 'react';
import { cn } from '@/lib/utils';

/** Tone UI v12.0 多行文本框：WCAG 1.4.11 控件边框 + 内凹槽质感 + .tone-scrollbar */
function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'tone-scrollbar flex field-sizing-content min-h-16 w-full rounded-[var(--tone-radius-md)] border border-[var(--tone-border-control-soft)] bg-[var(--tone-bg-input)] px-3 py-2 text-[16px] text-[var(--tone-ink)] shadow-[var(--tone-input-trough)] transition-[border-color,box-shadow] duration-[var(--tone-dur-micro)] outline-none placeholder:text-[var(--tone-ink-faint)] hover:not-disabled:border-[var(--tone-border-control)] focus-visible:border-[var(--tone-control-accent)] focus-visible:shadow-[var(--tone-shadow-input-focus)] disabled:cursor-not-allowed disabled:opacity-45 aria-invalid:border-[var(--tone-danger)] aria-invalid:shadow-[var(--tone-shadow-danger-focus)] md:text-[length:var(--tone-text-caption)]',
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
