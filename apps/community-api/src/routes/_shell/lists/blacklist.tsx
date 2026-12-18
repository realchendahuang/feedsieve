import { createFileRoute } from '@tanstack/react-router';
import { useCallback } from 'react';
import type { BlacklistPageData, BlacklistSortDir, BlacklistSortKey } from '@/roster';
import { ToneBadge } from '@/site/components/ui/badge';
import { getBlacklistPageData } from '@/site/data.functions';
import { BlacklistPanel, type BlacklistQueryState } from '@/site/pages/lists/BlacklistPanel';
import { HelpIcon, ListPageShell, fmtDate } from '@/site/pages/lists/lists-common';
import { pageHead } from '@/site/seo';

interface BlacklistSearch {
  q?: string;
  page?: number;
  sort?: BlacklistSortKey;
  dir?: BlacklistSortDir;
}

function parseSearch(search: Record<string, unknown>): BlacklistSearch {
  const q = typeof search.q === 'string' && search.q.trim() ? search.q.slice(0, 64) : undefined;
  const rawPage = Number(search.page);
  const page = Number.isFinite(rawPage) && rawPage > 1 ? Math.floor(rawPage) : undefined;
  const sort: BlacklistSortKey | undefined =
    search.sort === 'report_count' || search.sort === 'updated_at' ? search.sort : undefined;
  const dir: BlacklistSortDir | undefined = search.dir === 'asc' ? 'asc' : undefined;
  return {
    ...(q ? { q } : {}),
    ...(page ? { page } : {}),
    ...(sort ? { sort } : {}),
    ...(dir ? { dir } : {}),
  };
}

export const Route = createFileRoute('/_shell/lists/blacklist')({
  validateSearch: parseSearch,
  loaderDeps: ({ search }) => ({
    q: search.q ?? '',
    page: search.page ? search.page - 1 : 0,
    sort: search.sort ?? 'net_votes',
    dir: search.dir ?? 'desc',
  }),
  loader: ({ deps }): Promise<BlacklistPageData | null> =>
    getBlacklistPageData({
      data: { page: deps.page, query: deps.q, sort: deps.sort, dir: deps.dir },
    }),
  head: (ctx) => {
    const data = ctx.loaderData;
    return pageHead({
      title: '黑名单公示',
      description: 'FeedSieve 黑名单公开镜像：近 30 天活跃社区聚合记录，与扩展执行的签名快照同源。',
      path: '/lists/blacklist',
      noindex: !data,
    });
  },
  component: BlacklistRoute,
});

function BlacklistRoute() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();

  const handleStateChange = useCallback((next: BlacklistQueryState) => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams();
    if (next.query.trim()) params.set('q', next.query.trim());
    if (next.page > 0) params.set('page', String(next.page + 1));
    if (next.sort !== 'net_votes') params.set('sort', next.sort);
    if (next.dir !== 'desc') params.set('dir', next.dir);
    const qs = params.toString();
    const target = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    if (target !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(window.history.state, '', target);
    }
  }, []);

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
          initialQuery={search.q ?? ''}
          initialSort={search.sort ?? data.sort ?? 'net_votes'}
          initialDir={search.dir ?? data.dir ?? 'desc'}
          onStateChange={handleStateChange}
          serverPaging={{
            filteredCount: data.filtered_count,
            page: data.page,
            pageSize: data.page_size,
            sort: data.sort,
            dir: data.dir,
            onFetchPage: ({ page, query, sort, dir }) =>
              getBlacklistPageData({ data: { page, query, sort, dir } }),
          }}
        />
      ) : null}
    </ListPageShell>
  );
}
