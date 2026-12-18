import { useRouterState } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

/** 路由 pending 顶部加载条（单色纯墨，完成时丝滑收敛至 100% 并淡出，严格遵守 reduced-motion） */
export function TopLoadingBar() {
  const isLoading = useRouterState({ select: (s) => s.status === 'pending' });
  const [phase, setPhase] = useState<'idle' | 'loading' | 'finishing'>('idle');
  const shownRef = useRef(false);

  useEffect(() => {
    if (isLoading) {
      const delayTimer = setTimeout(() => {
        shownRef.current = true;
        setPhase('loading');
      }, 60);
      return () => clearTimeout(delayTimer);
    }

    if (!shownRef.current) return;
    shownRef.current = false;
    const startFinish = setTimeout(() => setPhase('finishing'), 0);
    const doneTimer = setTimeout(() => setPhase('idle'), 200);
    return () => {
      clearTimeout(startFinish);
      clearTimeout(doneTimer);
    };
  }, [isLoading]);

  if (phase === 'idle') return null;
  return (
    <div
      aria-hidden="true"
      className={
        phase === 'finishing'
          ? 'tone-loadbar-finish pointer-events-none fixed inset-x-0 top-0 h-[2px] origin-left bg-[var(--tone-primary)]'
          : 'tone-loadbar pointer-events-none fixed inset-x-0 top-0 h-[2px] origin-left bg-[var(--tone-primary)]'
      }
      style={{ zIndex: 'var(--tone-z-tooltip)' }}
    />
  );
}
