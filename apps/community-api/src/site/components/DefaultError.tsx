import { Link, type ErrorComponentProps } from '@tanstack/react-router';
import { useEffect } from 'react';
import { SITE_NAME } from '../site';
import { ToneBadge } from './ui/badge';
import { ToneButton } from './ui/button';
import { ToneCard, ToneCardContent } from './ui/card';

/** 全站默认错误兜底（Tone UI v1.2 克制排版 `max-w-[780px]`） */
export function DefaultError({ error }: ErrorComponentProps) {
  useEffect(() => {
    document.title = `出错了 · ${SITE_NAME}`;
  }, []);
  const message = error instanceof Error ? error.message : String(error);

  return (
    <div className="mx-auto max-w-[780px] px-[var(--tone-page-px)] py-16 sm:py-24">
      <ToneBadge tone="error" size="md">
        加载失败
      </ToneBadge>
      <h1 className="tone-display-heading mt-3 text-[28px] text-[var(--tone-ink)] sm:text-[34px]">
        页面出错了
      </h1>
      <p className="mt-2.5 text-[length:var(--tone-text-base)] leading-relaxed text-[var(--tone-ink-muted)]">
        数据加载失败，请刷新重试。
      </p>
      <ToneCard variant="subtle" radius="md" className="mt-5">
        <ToneCardContent className="py-3 font-mono text-[length:var(--tone-text-sm)] break-all text-[var(--tone-danger-ink)]">
          {message}
        </ToneCardContent>
      </ToneCard>
      <div className="mt-6 flex flex-wrap gap-2.5">
        <ToneButton variant="primary" size="md" onClick={() => window.location.reload()}>
          刷新重试
        </ToneButton>
        <ToneButton variant="secondary" size="md" render={<Link to="/" />}>
          返回首页
        </ToneButton>
      </div>
    </div>
  );
}
