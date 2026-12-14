import * as React from 'react';
import { cn } from '@/lib/utils';

/** Tone UI v12.0 表单字段标签：统一 --tone-ink-secondary + font-medium (500) */
function Label({ className, ...props }: React.ComponentProps<'label'>) {
  return (
    <label
      data-slot="label"
      className={cn(
        'flex items-center gap-2 text-[length:var(--tone-text-sm)] leading-none font-medium text-[var(--tone-ink-secondary)] select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-45 peer-disabled:cursor-not-allowed peer-disabled:opacity-45',
        className,
      )}
      {...props}
    />
  );
}

export { Label };
