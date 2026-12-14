import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

const mergeToneClasses = extendTailwindMerge({
  extend: {
    theme: {
      radius: ['tone-sm', 'tone-md', 'tone-lg', 'tone-xl', 'tone-pill', 'tone-concentric'],
      shadow: [
        'tone-xs',
        'tone-sm',
        'tone-md',
        'tone-lg',
        'tone-soft',
        'tone-focus',
        'tone-bevel-primary',
        'tone-bevel-pressed',
      ],
    },
    classGroups: {
      'text-color': [
        'text-tone-ink',
        'text-tone-ink-secondary',
        'text-tone-ink-muted',
        'text-tone-ink-faint',
      ],
      'bg-color': [
        'bg-tone-bg',
        'bg-tone-surface',
        'bg-tone-card',
        'bg-tone-subtle',
        'bg-tone-muted',
      ],
      'border-color': [
        'border-tone-border',
        'border-tone-border-subtle',
        'border-tone-border-strong',
      ],
    },
  },
});

export function toneCn(...inputs: ClassValue[]) {
  return mergeToneClasses(clsx(inputs));
}

export const cn = toneCn;
