import { getRouteApi } from '@tanstack/react-router';
import { ArrowRight, BadgeCheck, ChevronUp, MessageCircle } from 'lucide-react';
import { ToneHairlineList, ToneHairlineRow } from '../components/ui/table';

const homeRoute = getRouteApi('/_shell/');

/**
 * 首页「本周 X 精选」：小筛子周刊社区热帖（独立 Worker，严格使用原生 `<a>`）。
 * 采用 Tone UI v1.2 编辑式细线列表，无卡片墙与堆叠徽章。
 */
export function WeeklyPicks() {
  const picks = homeRoute.useLoaderData();
  if (!picks || picks.length === 0) return null;

  return (
    <section aria-labelledby="weekly-picks-heading" className="mx-auto max-w-[780px]">
      <div className="flex items-baseline justify-between gap-4">
        <h2
          id="weekly-picks-heading"
          className="text-[18px] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]"
        >
          本周 X 精选
        </h2>
        <a
          href="/weekly/"
          className="tone-focus inline-flex shrink-0 items-center gap-1 rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-sm)] font-medium whitespace-nowrap text-[var(--tone-ink-secondary)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)]"
        >
          <span>查看全部周刊</span>
          <ArrowRight
            className="size-3.5"
            strokeWidth={1.5}
            absoluteStrokeWidth
            aria-hidden="true"
          />
        </a>
      </div>

      <ToneHairlineList className="mt-4">
        {picks.map((p) => {
          const previewText = p.source?.text || p.excerpt;
          const metaParts = [
            p.kindLabel,
            p.board,
            p.issueNumber ? `第 ${p.issueNumber} 期` : null,
            p.author?.displayName ?? '访客投稿',
          ].filter(Boolean);

          return (
            <ToneHairlineRow key={p.id} className="p-0">
              <a
                href={`/weekly/p/${p.id}`}
                className="tone-focus flex flex-col gap-2 rounded-[var(--tone-radius-sm)] px-2 py-3.5 no-underline sm:flex-row sm:items-start sm:justify-between sm:gap-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="line-clamp-1 text-[length:var(--tone-text-caption)] font-medium text-[var(--tone-ink)]">
                    {p.title}
                  </div>

                  {p.source ? (
                    <div className="mt-1 flex items-center gap-1.5 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
                      <span className="truncate text-[var(--tone-ink-secondary)]">
                        {p.source.authorName ?? p.source.authorHandle}
                      </span>
                      {p.source.whitelisted && (
                        <BadgeCheck
                          className="size-3.5 shrink-0 text-[var(--tone-success-ink)]"
                          strokeWidth={1.5}
                          absoluteStrokeWidth
                          aria-label="福滤娃白名单"
                        />
                      )}
                      {p.source.authorHandle && (
                        <span className="truncate text-[var(--tone-ink-faint)]">
                          @{p.source.authorHandle}
                        </span>
                      )}
                      {previewText && (
                        <>
                          <span aria-hidden="true" className="text-[var(--tone-ink-faint)]">
                            ·
                          </span>
                          <span className="line-clamp-1 min-w-0 flex-1">{previewText}</span>
                        </>
                      )}
                    </div>
                  ) : (
                    previewText && (
                      <div className="mt-1 line-clamp-1 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
                        {previewText}
                      </div>
                    )
                  )}

                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                    {metaParts.map((part, idx) => (
                      <span key={`${p.id}-meta-${idx}`} className="inline-flex items-center gap-2">
                        {idx > 0 && (
                          <span aria-hidden="true" className="text-[var(--tone-ink-faint)]">
                            ·
                          </span>
                        )}
                        <span className="whitespace-nowrap">{part}</span>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="tone-tabular flex shrink-0 items-center gap-3 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)] sm:pt-0.5">
                  <span
                    className="inline-flex items-center gap-0.5 whitespace-nowrap text-[var(--tone-ink-secondary)]"
                    aria-label={`${p.voteCount} 票`}
                  >
                    <ChevronUp
                      className="size-3.5"
                      strokeWidth={1.5}
                      absoluteStrokeWidth
                      aria-hidden="true"
                    />
                    <span>{p.voteCount}</span>
                  </span>
                  <span
                    className="inline-flex items-center gap-1 whitespace-nowrap"
                    aria-label={`${p.commentCount} 条评论`}
                  >
                    <MessageCircle
                      className="size-3.5"
                      strokeWidth={1.5}
                      absoluteStrokeWidth
                      aria-hidden="true"
                    />
                    <span>{p.commentCount}</span>
                  </span>
                </div>
              </a>
            </ToneHairlineRow>
          );
        })}
      </ToneHairlineList>
    </section>
  );
}
