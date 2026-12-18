import * as React from 'react';
import { cn } from '../../lib/utils';

/** Tone UI v12.0 输入框：WCAG 1.4.11 控件边框 + 内凹槽质感 + 16px 移动端防缩放底线 */
function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-[var(--tone-control-h)] min-h-0 w-full min-w-0 rounded-[var(--tone-radius-md)] border border-[var(--tone-border-control-soft)] bg-[var(--tone-bg-input)] px-3 py-1 text-[16px] text-[var(--tone-ink)] shadow-[var(--tone-input-trough)] transition-[border-color,box-shadow] duration-[var(--tone-dur-micro)] outline-none selection:bg-[var(--tone-selection-bg)] selection:text-[var(--tone-selection-ink)] file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-[var(--tone-ink)] placeholder:text-[var(--tone-ink-faint)] hover:not-disabled:border-[var(--tone-border-control)] focus-visible:border-[var(--tone-control-accent)] focus-visible:shadow-[var(--tone-shadow-input-focus)] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45 aria-invalid:border-[var(--tone-danger)] aria-invalid:shadow-[var(--tone-shadow-danger-focus)] md:text-[length:var(--tone-text-caption)]',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
