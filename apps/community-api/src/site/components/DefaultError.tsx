import { Link, type ErrorComponentProps } from '@tanstack/react-router';
import { useEffect } from 'react';

/** 全站默认错误页：loader / 渲染抛错时的中文兜底（Tone UI v12.0 语义化样式）。 */
export function DefaultError({ error }: ErrorComponentProps) {
  useEffect(() => {
    document.title = '出错了 · 福滤娃 FeedSieve';
  }, []);
  const message = error instanceof Error ? error.message : String(error);

  return (
    <div className="mx-auto max-w-4xl px-[clamp(18px,2.2vw,34px)] py-12 sm:py-16">
      <h1 className="text-3xl font-semibold text-ink">页面出错了</h1>
      <p className="mt-3 text-mist">数据加载时出了点问题，通常是短暂故障，稍后重试即可恢复。</p>
      <p className="mt-4 rounded-[var(--tone-radius-md)] border border-[var(--tone-danger-border)] bg-[var(--tone-danger-soft)] px-4 py-3 font-mono text-[length:var(--tone-text-sm)] break-all text-[var(--tone-danger-ink)]">
        {message}
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="tone-pressable tone-bevel-cta tone-focus inline-flex h-9 cursor-pointer items-center rounded-full bg-primary px-4 text-[length:var(--tone-text-caption)] font-medium text-primary-foreground shadow-[var(--tone-bevel-primary)] transition-colors hover:bg-[var(--tone-primary-hover)]"
        >
          刷新重试
        </button>
        <Link
          to="/"
          className="tone-pressable tone-focus inline-flex h-9 items-center rounded-full border border-[var(--tone-border-strong)] bg-surface px-4 text-[length:var(--tone-text-caption)] font-medium text-ink shadow-[var(--tone-shadow-xs)] transition-colors hover:border-[var(--tone-border-control)] hover:bg-wash"
        >
          返回首页
        </Link>
      </div>
    </div>
  );
}
