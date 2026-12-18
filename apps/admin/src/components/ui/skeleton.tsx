import * as React from 'react';
import { cn } from '../../lib/utils';

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      className={cn(
        'admin-skeleton-breathe rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-muted)]',
        className,
      )}
      {...props}
    />
  );
}

export { Skeleton };
