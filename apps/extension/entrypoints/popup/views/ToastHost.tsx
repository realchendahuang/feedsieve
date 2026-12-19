import { useEffect, useRef, useState } from 'react';
import { ToneButton } from '../../../src/components/ui';
import {
  dismissToast,
  getToast,
  subscribeToast,
  TOAST_MS,
  TOAST_WITH_ACTION_MS,
  type ToastEntry,
} from '../../../src/lib/platform/toast';

/**
 * 全局吐司宿主：订阅 toast 通道，永远只渲染一条。
 * 浮于底部浮岛 Dock 上方，纯提示不挡点击（pointer-events: none）；带「撤销」等操作时可悬停/聚焦暂停倒计时。
 */
export default function ToastHost() {
  const [toast, setToast] = useState<ToastEntry | null>(getToast);
  const [paused, setPaused] = useState(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(
    () =>
      subscribeToast((next) => {
        setToast(next);
        setPaused(false);
      }),
    [],
  );

  const hasActions = Boolean(toast?.actions?.length);

  useEffect(() => {
    if (!toast || (hasActions && paused)) return;
    const timeout = window.setTimeout(
      () => dismissToast(),
      toast.duration ?? (hasActions ? TOAST_WITH_ACTION_MS : TOAST_MS),
    );
    return () => window.clearTimeout(timeout);
  }, [toast, hasActions, paused]);

  if (!toast) return null;

  const restoreFocusIfNeeded = (): void => {
    const prev = previousFocusRef.current;
    previousFocusRef.current = null;
    if (prev?.isConnected) prev.focus();
  };

  return (
    <div
      key={toast.id}
      className={`toast-notice tone-glass-floating${hasActions ? ' is-interactive' : ''}`}
      role="status"
      aria-live="polite"
      aria-atomic
      onPointerEnter={hasActions ? () => setPaused(true) : undefined}
      onPointerLeave={hasActions ? () => setPaused(false) : undefined}
      onFocusCapture={
        hasActions
          ? (event) => {
              if (
                event.relatedTarget instanceof HTMLElement &&
                !event.currentTarget.contains(event.relatedTarget)
              ) {
                previousFocusRef.current = event.relatedTarget;
              }
              setPaused(true);
            }
          : undefined
      }
      onBlurCapture={
        hasActions
          ? (event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                setPaused(false);
              }
            }
          : undefined
      }
      onKeyDown={
        hasActions
          ? (event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                dismissToast();
                restoreFocusIfNeeded();
              }
            }
          : undefined
      }
    >
      <span>{toast.text}</span>
      {toast.actions?.map((action) => (
        <ToneButton
          key={action.label}
          variant="link"
          size="xs"
          onClick={() => {
            dismissToast();
            action.run();
          }}
        >
          {action.label}
        </ToneButton>
      ))}
    </div>
  );
}
