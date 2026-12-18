import { Link, useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { SITE_NAME } from '../site';
import { ToneBadge } from './ui/badge';
import { ToneButton } from './ui/button';
import { ToneCard, ToneCardContent } from './ui/card';
import { ToneEmptyGlyph } from './ui/empty-state';

/** 全站默认错误兜底（Tone UI v1.2 克制排版 `max-w-[780px]` + 44px 1.5px 几何线稿） */
export function DefaultError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    document.title = `出错了 · ${SITE_NAME}`;
  }, []);

  const message =
    error instanceof Error && error.message.trim()
      ? error.message
      : typeof error === 'string' && error.trim()
        ? error
        : '服务暂时不可用，请稍后重试。';

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await router.invalidate();
      reset();
    } catch {
      window.location.reload();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="tone-empty-enter mx-auto max-w-[780px] px-[var(--tone-page-px)] py-16 sm:py-24">
      <div className="mb-4 flex items-center gap-3">
        <ToneEmptyGlyph variant="error" />
        <ToneBadge tone="error" size="md">
          加载失败
        </ToneBadge>
      </div>
      <h1 className="tone-display-heading text-[28px] text-[var(--tone-ink)] sm:text-[34px]">
        页面出错了
      </h1>
      <p className="mt-2.5 text-[length:var(--tone-text-base)] leading-relaxed text-[var(--tone-ink-muted)]">
        数据加载失败，可先重试或返回首页。
      </p>
      <ToneCard variant="subtle" radius="md" className="mt-5">
        <ToneCardContent className="py-3 font-mono text-[length:var(--tone-text-sm)] break-all text-[var(--tone-danger-ink)]">
          {message}
        </ToneCardContent>
      </ToneCard>
      <div className="mt-6 flex flex-wrap gap-2.5">
        <ToneButton variant="primary" size="md" loading={retrying} onClick={handleRetry}>
          重试
        </ToneButton>
        <ToneButton variant="secondary" size="md" onClick={() => window.location.reload()}>
          刷新页面
        </ToneButton>
        <ToneButton variant="ghost" size="md" render={<Link to="/" />}>
          返回首页
        </ToneButton>
      </div>
    </div>
  );
}
