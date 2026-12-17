import { useRouterState } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

/** 路由 pending 顶部加载条（单色纯墨，遵守 Tone UI 90/9/1 与 prefers-reduced-motion 降级） */
export function TopLoadingBar() {
  const isLoading = useRouterState({ select: (s) => s.status === 'pending' });
  const [delayed, setDelayed] = useState(false);

  useEffect(() => {
    if (!isLoading) return;
    const timer = setTimeout(() => setDelayed(true), 60);
    return () => {
      clearTimeout(timer);
      setDelayed(false);
    };
  }, [isLoading]);

  if (!delayed) return null;
  return (
    <div
      aria-hidden="true"
      className="tone-loadbar pointer-events-none fixed inset-x-0 top-0 h-[2px] origin-left bg-[var(--tone-primary)]"
      style={{ zIndex: 'var(--tone-z-tooltip)' }}
    />
  );
}
