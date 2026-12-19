import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import * as React from 'react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { useTheme } from '@/components/theme-provider';

const Toaster = ({ theme, ...props }: ToasterProps) => {
  const { resolved } = useTheme();
  return (
    <Sonner
      theme={theme ?? resolved}
      className="toaster group"
      position="top-center"
      duration={2600}
      icons={{
        success: (
          <CircleCheckIcon className="size-4 text-[var(--tone-success-ink)]" strokeWidth={1.5} />
        ),
        info: <InfoIcon className="size-4 text-[var(--tone-info-ink)]" strokeWidth={1.5} />,
        warning: (
          <TriangleAlertIcon className="size-4 text-[var(--tone-warning-ink)]" strokeWidth={1.5} />
        ),
        error: <OctagonXIcon className="size-4 text-[var(--tone-danger-ink)]" strokeWidth={1.5} />,
        loading: (
          <Loader2Icon
            className="size-4 animate-spin text-[var(--tone-ink-muted)] motion-reduce:animate-none"
            strokeWidth={1.5}
          />
        ),
      }}
      style={
        {
          '--normal-bg': 'var(--tone-bg-popover)',
          '--normal-text': 'var(--tone-ink)',
          '--normal-border': 'var(--tone-border)',
          '--border-radius': 'var(--tone-radius-md)',
          fontFamily: 'var(--tone-font-sans)',
        } as React.CSSProperties
      }
      {...props}
    />
  );
};

export { Toaster };
