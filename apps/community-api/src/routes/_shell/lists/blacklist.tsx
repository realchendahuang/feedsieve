import { createFileRoute } from '@tanstack/react-router';
import { ToneBadge } from '@/site/components/ui/badge';
import { getBlacklistPageData } from '@/site/data.functions';
import { BlacklistPanel } from '@/site/pages/lists/BlacklistPanel';
import { HelpIcon, ListPageShell, fmtDate } from '@/site/pages/lists/lists-common';
import { pageHead } from '@/site/seo';

export const Route = createFileRoute('/_shell/lists/blacklist')({
  head: (ctx) => {
    const data = ctx.loaderData;
    return pageHead({
      title: '黑名单公示',
      description:
        'FeedSieve 黑名单公开镜像：近 30 天活跃的社区拉黑与抢救聚合，判定理由与证据帖公示，与扩展执行的名单同源。',
      path: '/lists/blacklist',
      noindex: !data,
    });
  },
  loader: () => getBlacklistPageData({ data: { page: 0, query: '' } }),
  component: BlacklistRoute,
});

function BlacklistRoute() {
  const data = Route.useLoaderData();

  return (
    <ListPageShell
      title="黑名单公示"
      help={
        <HelpIcon ariaLabel="黑名单说明">
          黑名单是举报与抢救投票的聚合（拉黑票 − 误标票 ≥ 3），仅下发近 30
          天活跃账号（超期无新信号自动休眠、再次出现自动恢复），
          反映社区意见，不构成对任何账号的事实认定；拉黑始终由扩展用户本人执行。
          <br />
          <a
            href="https://github.com/realchendahuang/feedsieve/blob/main/DISCLAIMER.md"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-block font-medium text-[var(--tone-ink)] underline underline-offset-4"
          >
            完整免责声明 →
          </a>
        </HelpIcon>
      }
      meta={
        data ? (
          <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="whitespace-nowrap">
              活跃黑名单{' '}
              <span className="tone-tabular font-medium text-[var(--tone-ink)]">
                {data.total_count}
              </span>{' '}
              条
            </span>
            <span aria-hidden="true" className="text-[var(--tone-border-strong)]">
              ·
            </span>
            <span className="whitespace-nowrap">净票 ≥ 3 · 近 30 天活跃</span>
            <span aria-hidden="true" className="text-[var(--tone-border-strong)]">
              ·
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="font-mono text-[length:var(--tone-text-xs)]">
                {data.snapshot_version}
              </span>
              <span className="tone-tabular">({fmtDate(data.generated_at)})</span>
              {data.signed && (
                <ToneBadge tone="success" size="sm">
                  已签名
                </ToneBadge>
              )}
            </span>
          </span>
        ) : undefined
      }
      empty={data ? undefined : '名单加载失败（快照暂不可用）'}
    >
      {data ? (
        <BlacklistPanel
          entries={data.entries}
          serverPaging={{
            filteredCount: data.filtered_count,
            page: data.page,
            pageSize: data.page_size,
            onFetchPage: ({ page, query }) => getBlacklistPageData({ data: { page, query } }),
          }}
        />
      ) : null}
    </ListPageShell>
  );
}
