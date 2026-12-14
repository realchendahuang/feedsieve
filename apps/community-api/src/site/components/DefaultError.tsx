import { Link, type ErrorComponentProps } from '@tanstack/react-router';
import { useEffect } from 'react';
import { Button } from './ui/button';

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
        <Button size="sm" onClick={() => window.location.reload()}>
          刷新重试
        </Button>
        <Button variant="outline" size="sm" render={<Link to="/" />}>
          返回首页
        </Button>
      </div>
    </div>
  );
}
