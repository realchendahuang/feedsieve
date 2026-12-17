import { useEffect, useState } from 'react';
import { cn } from './../../lib/utils';
import { ToneStatusIcon, type ToneSemanticTone } from './badge';

export type ToastType = 'success' | 'info' | 'warning' | 'error';

interface ToastMessage {
  id: string;
  message: string;
  type: ToastType;
  durationMs: number;
}

const listeners = new Set<(toast: ToastMessage) => void>();

function emit(type: ToastType, message: string, durationMs = 2600) {
  const payload: ToastMessage = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    message,
    type,
    durationMs,
  };
  listeners.forEach((fn) => fn(payload));
}

/** 瞬时反馈提示：自动消失、不遮挡顶栏与底部主操作（AGENTS.md & Tone UI v1.2） */
export const toast = {
  success: (msg: string, durationMs?: number) => emit('success', msg, durationMs),
  info: (msg: string, durationMs?: number) => emit('info', msg, durationMs),
  warning: (msg: string, durationMs?: number) => emit('warning', msg, durationMs),
  error: (msg: string, durationMs?: number) => emit('error', msg, durationMs ?? 3600),
};

const TONE_MAP: Record<ToastType, ToneSemanticTone> = {
  success: 'success',
  info: 'info',
  warning: 'warning',
  error: 'error',
};

export function ToneToaster() {
  const [state, setState] = useState<{ item: ToastMessage; phase: 'enter' | 'exit' } | null>(null);

  useEffect(() => {
    let holdTimer: ReturnType<typeof setTimeout> | undefined;
    let unmountFallback: ReturnType<typeof setTimeout> | undefined;

    const handler = (item: ToastMessage) => {
      clearTimeout(holdTimer);
      clearTimeout(unmountFallback);
      setState({ item, phase: 'enter' });
      holdTimer = setTimeout(() => {
        setState((prev) => (prev?.item.id === item.id ? { item, phase: 'exit' } : prev));
        /* 若开启了 data-tone-motion="instant"（animation: none），兜底清理避免残留 */
        unmountFallback = setTimeout(() => {
          setState((prev) => (prev?.item.id === item.id ? null : prev));
        }, 180);
      }, item.durationMs);
    };

    listeners.add(handler);
    return () => {
      listeners.delete(handler);
      clearTimeout(holdTimer);
      clearTimeout(unmountFallback);
    };
  }, []);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-[4.5rem] flex justify-center px-4"
      style={{ zIndex: 'var(--tone-z-toast)' }}
    >
      <div role="status" aria-live="polite" aria-atomic="true">
        {state && (
          <div
            key={state.item.id}
            data-slot="toast"
            data-tone-glass-surface="true"
            onAnimationEnd={() => {
              if (state.phase === 'exit') {
                setState((prev) => (prev?.item.id === state.item.id ? null : prev));
              }
            }}
            className={cn(
              'tone-glass-floating pointer-events-auto flex items-center gap-2 rounded-full border px-4 py-2 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)] [corner-shape:round]',
              state.phase === 'enter' ? 'tone-toast-enter' : 'tone-toast-exit',
            )}
          >
            <ToneStatusIcon tone={TONE_MAP[state.item.type]} size="sm" />
            <span>{state.item.message}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export { ToneToaster as Toaster };
