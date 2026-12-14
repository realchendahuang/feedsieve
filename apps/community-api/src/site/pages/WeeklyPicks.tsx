import { getRouteApi } from '@tanstack/react-router';
import { ArrowRight, BadgeCheck, ChevronUp, MessageCircle, Newspaper } from 'lucide-react';

const homeRoute = getRouteApi('/_shell/');

const KIND_CLS: Record<string, string> = {
  curate: 'bg-soft-surface text-ink',
  self: 'bg-[var(--tone-ai-soft)] text-[var(--tone-ai-ink)]',
  original: 'bg-soft-surface text-mist',
};

/**
 * 首页「本周 X 精选」：小筛子周刊社区的热帖（Tone UI v12.0 卡片与语义色阶）。
 */
export function WeeklyPicks() {
  const picks = homeRoute.useLoaderData();
  if (!picks || picks.length === 0) return null;

  return (
    <section className="mt-20">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[length:var(--tone-text-sm)] font-medium text-fog">
            <Newspaper className="size-4" strokeWidth={1.5} />
            <span>小筛子周刊 · 福滤娃出品</span>
          </div>
          <h2 className="mt-2 text-2xl font-semibold text-ink sm:text-3xl">本周 X 精选</h2>
          <p className="mt-2 max-w-xl text-[length:var(--tone-text-caption)] text-mist">
            滤掉噪音之后留下的好内容：大家在小筛子周刊里推荐、讨论，每周五精选成刊。
          </p>
        </div>
        <a
          href="/weekly/"
          className="tone-pressable tone-bevel-cta tone-focus inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-5 text-[length:var(--tone-text-caption)] font-medium text-primary-foreground shadow-[var(--tone-bevel-primary)] transition-colors hover:bg-[var(--tone-primary-hover)]"
        >
          逛逛小筛子周刊 <ArrowRight className="size-4" strokeWidth={1.5} />
        </a>
      </div>

      <div className="mt-8 grid gap-3.5 md:grid-cols-2 lg:grid-cols-3">
        {picks.map((p) => (
          <a
            key={p.id}
            href={`/weekly/p/${p.id}`}
            className="tone-pressable tone-press-card tone-focus flex flex-col panel-card p-5 transition-[box-shadow,transform]"
          >
            <div className="flex items-center gap-2 text-xs font-medium">
              <span
                className={`rounded-[var(--tone-radius-sm)] px-2 py-0.5 leading-5 ${KIND_CLS[p.kind] ?? KIND_CLS.original}`}
              >
                {p.kindLabel}
              </span>
              {p.board && <span className="text-fog">{p.board}</span>}
              {p.issueNumber && (
                <span className="rounded-[var(--tone-radius-sm)] bg-primary px-2 py-0.5 leading-5 text-primary-foreground">
                  第 {p.issueNumber} 期
                </span>
              )}
            </div>
            <h3 className="mt-2.5 line-clamp-2 text-[length:var(--tone-text-base)] leading-snug font-semibold text-ink">
              {p.title}
            </h3>
            {p.source ? (
              <div className="mt-3 rounded-[var(--tone-radius-md)] bg-soft-surface px-3 py-2.5 text-[length:var(--tone-text-sm)] leading-relaxed text-mist">
                <div className="flex items-center gap-1 font-medium text-ink">
                  <span className="truncate">{p.source.authorName ?? p.source.authorHandle}</span>
                  {p.source.whitelisted && (
                    <BadgeCheck
                      className="size-3.5 shrink-0 text-[var(--tone-success-ink)]"
                      strokeWidth={1.5}
                      aria-label="福滤娃白名单"
                    />
                  )}
                  {p.source.authorHandle && (
                    <span className="truncate font-normal text-fog">@{p.source.authorHandle}</span>
                  )}
                </div>
                {p.source.text && <p className="mt-1 line-clamp-2">{p.source.text}</p>}
              </div>
            ) : (
              p.excerpt && (
                <p className="mt-2 line-clamp-3 text-[length:var(--tone-text-sm)] leading-relaxed text-mist">
                  {p.excerpt}
                </p>
              )
            )}
            <div className="mt-auto flex items-center gap-3 pt-4 text-[length:var(--tone-text-sm)] font-medium text-fog">
              <span className="truncate">{p.author?.displayName ?? '访客投稿'}</span>
              <span className="tone-tabular ml-auto inline-flex items-center gap-0.5 text-ink">
                <ChevronUp className="size-3.5" strokeWidth={2} />
                {p.voteCount}
              </span>
              <span className="tone-tabular inline-flex items-center gap-1">
                <MessageCircle className="size-3.5" strokeWidth={1.5} />
                {p.commentCount}
              </span>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}
