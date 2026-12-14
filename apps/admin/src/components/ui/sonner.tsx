import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import * as React from 'react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

// 后台跟随 Tone UI 浅色 Radix Sand 令牌体系
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      className="toaster group"
      position="top-center"
      duration={2600}
      icons={{
        success: <CircleCheckIcon className="size-4 text-[var(--tone-success)]" strokeWidth={1.5} />,
        info: <InfoIcon className="size-4 text-[var(--tone-info)]" strokeWidth={1.5} />,
        warning: <TriangleAlertIcon className="size-4 text-[var(--tone-warning-ink)]" strokeWidth={1.5} />,
        error: <OctagonXIcon className="size-4 text-[var(--tone-danger)]" strokeWidth={1.5} />,
        loading: <Loader2Icon className="size-4 animate-spin text-[var(--tone-ink-muted)]" strokeWidth={1.5} />,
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
