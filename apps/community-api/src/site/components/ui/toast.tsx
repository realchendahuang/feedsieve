import { useEffect, useState } from 'react';
import { cn } from './../../lib/utils';

type ToastType = 'success' | 'info';

interface ToastMessage {
  id: string;
  message: string;
  type?: ToastType;
}

const listeners = new Set<(toast: ToastMessage) => void>();

/** 瞬时成功提示：自动消失、不长时间遮挡界面（AGENTS.md & Tone UI Toast 约定） */
export const toast = {
  success: (msg: string) => {
    listeners.forEach((fn) => fn({ id: Math.random().toString(), message: msg, type: 'success' }));
  },
  info: (msg: string) => {
    listeners.forEach((fn) => fn({ id: Math.random().toString(), message: msg, type: 'info' }));
  },
};

export function Toaster() {
  const [current, setCurrent] = useState<ToastMessage | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const handler = (t: ToastMessage) => {
      setCurrent(t);
      clearTimeout(timer);
      timer = setTimeout(() => setCurrent(null), 2800);
    };
    listeners.add(handler);
    return () => {
      listeners.delete(handler);
      clearTimeout(timer);
    };
  }, []);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-5 flex justify-center px-4"
      style={{ zIndex: 'var(--tone-z-toast)' }}
    >
      <div role="status" aria-live="polite">
        {current && (
          <div
            key={current.id}
            data-tone-glass-surface="true"
            className={cn(
              'tone-glass-floating pointer-events-auto flex animate-[toast-in_200ms_var(--tone-ease-out)] items-center gap-2.5 rounded-full border px-4 py-2 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)]',
            )}
          >
            <span
              className={cn(
                'size-2 shrink-0 rounded-full',
                current.type === 'success' ? 'bg-[var(--tone-success)]' : 'bg-[var(--tone-ink-muted)]',
              )}
            />
            <span>{current.message}</span>
          </div>
        )}
      </div>
    </div>
  );
}
