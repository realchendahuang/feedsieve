import { useState } from 'react';
import { cn, initialOf } from '../lib/utils';

function upscaleAvatarUrl(url: string, size: '200x200' | '400x400'): string {
  return url.replace(
    /_(?:normal|bigger|mini|x96|\d+x\d+)(\.(?:jpe?g|png|webp|gif))$/i,
    `_${size}$1`,
  );
}

/**
 * 账号头像（Router-free）：
 * 自动尝试升级分辨率变体（pbs.twimg.com），加载失败时回退原图，再失败优雅降级为首字母圆标，绝不出现破图。
 */
export function AccountAvatar({
  url,
  name,
  hdSize = '200x200',
  className,
  fallbackClassName,
}: {
  url: string | null | undefined;
  name: string;
  hdSize?: '200x200' | '400x400';
  className?: string;
  fallbackClassName?: string;
}) {
  const hd = url ? upscaleAvatarUrl(url, hdSize) : null;
  const initialStage = hd && hd !== url ? 0 : 1;
  const [state, setState] = useState<{ url: string | null | undefined; stage: number }>({
    url,
    stage: initialStage,
  });

  const stage = state.url === url ? state.stage : initialStage;

  if (!url || stage >= 2) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'grid shrink-0 place-items-center rounded-full border border-[var(--tone-border-subtle)] bg-[var(--tone-bg-subtle)] font-medium text-[var(--tone-ink-secondary)]',
          className,
          fallbackClassName,
        )}
      >
        {initialOf(name)}
      </span>
    );
  }

  return (
    <img
      src={stage === 0 && hd ? hd : url}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setState({ url, stage: stage + 1 })}
      className={cn(
        'shrink-0 rounded-full border border-[var(--tone-border-subtle)] bg-[var(--tone-bg-subtle)] object-cover',
        className,
      )}
    />
  );
}
