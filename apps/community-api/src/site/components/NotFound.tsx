import { Link } from '@tanstack/react-router';
import { useEffect } from 'react';

/** 全站 404 兜底卡：与 Tone UI 站点一致的视觉 + 返回链接。 */
export function NotFound({ title, description }: { title: string; description?: string }) {
  useEffect(() => {
    document.title = `${title} · 福滤娃 FeedSieve`;
  }, [title]);

  return (
    <main className="mx-auto max-w-4xl px-[clamp(18px,2.2vw,34px)] py-12 text-center sm:py-16">
      <h1 className="text-3xl font-semibold text-ink">{title}</h1>
      {description && <p className="mt-3 text-mist">{description}</p>}
      <div className="mt-6 flex justify-center gap-3">
        <Link
          to="/"
          className="tone-pressable tone-bevel-cta tone-focus inline-flex h-9 items-center rounded-full bg-primary px-5 text-[length:var(--tone-text-caption)] font-medium text-primary-foreground no-underline shadow-[var(--tone-bevel-primary)] transition-colors hover:bg-[var(--tone-primary-hover)]"
        >
          返回首页
        </Link>
        <Link
          to="/lists/blacklist"
          className="tone-pressable tone-focus inline-flex h-9 items-center rounded-full border border-[var(--tone-border-strong)] bg-surface px-5 text-[length:var(--tone-text-caption)] font-medium text-ink no-underline shadow-[var(--tone-shadow-xs)] transition-colors hover:border-[var(--tone-border-control)] hover:bg-wash"
        >
          名单公示
        </Link>
      </div>
    </main>
  );
}
