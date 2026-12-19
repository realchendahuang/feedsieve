import { Link } from '@tanstack/react-router';
import { useEffect } from 'react';
import { SITE_NAME } from '../site';
import { ToneButton } from './ui/button';
import { ToneEmptyGlyph } from './ui/empty-state';

/** 全站 404 兜底视图（Tone UI v1.3 编辑宽 `max-w-[780px]` + 44px 1.5px 几何线稿 + 规范超椭圆按钮） */
export function NotFound({ title, description }: { title: string; description?: string }) {
  useEffect(() => {
    document.title = `${title} · ${SITE_NAME}`;
  }, [title]);

  return (
    <main
      id="main-content"
      className="tone-empty-enter mx-auto max-w-[780px] px-[var(--tone-page-px)] py-20 text-center sm:py-28"
    >
      <div className="mb-4 flex justify-center">
        <ToneEmptyGlyph variant="not-found" />
      </div>
      <div className="tone-tabular font-sans text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
        404
      </div>
      <h1 className="tone-display-heading mt-2 text-[28px] text-[var(--tone-ink)] sm:text-[34px]">
        {title}
      </h1>
      {description && (
        <p className="mt-3 text-[length:var(--tone-text-base)] leading-relaxed text-[var(--tone-ink-muted)]">
          {description}
        </p>
      )}
      <div className="mt-7 flex flex-wrap justify-center gap-2.5">
        <ToneButton variant="primary" size="md" render={<Link to="/" />}>
          返回首页
        </ToneButton>
        <ToneButton variant="secondary" size="md" render={<Link to="/lists/blacklist" />}>
          名单公示
        </ToneButton>
        <ToneButton variant="ghost" size="md" render={<Link to="/ai" />}>
          AI 广场
        </ToneButton>
      </div>
    </main>
  );
}
