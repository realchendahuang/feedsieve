import { createFileRoute } from '@tanstack/react-router';
import { getBlacklistPageData } from '@/site/data.functions';
import { BlacklistPanel } from '@/site/pages/lists/BlacklistPanel';
import { ListPageHeader, HelpIcon, fmtDate } from '@/site/pages/lists/lists-common';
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
    <main className="mx-auto max-w-5xl px-[clamp(18px,2.2vw,34px)] pt-8 pb-16">
      <ListPageHeader
        title="黑名单公示"
        aside={
          <HelpIcon ariaLabel="黑名单说明">
            黑名单是举报与抢救投票的聚合（拉黑票 − 误标票 ≥ 3），仅下发近 30
            天活跃账号（超期无新信号自动休眠、再次出现自动恢复），
            反映社区意见，不构成对任何账号的事实认定；拉黑始终由扩展用户本人执行。
            <br />
            <a
              href="https://github.com/realchendahuang/feedsieve/blob/main/DISCLAIMER.md"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-block font-medium text-ink underline underline-offset-4"
            >
              完整免责声明 →
            </a>
          </HelpIcon>
        }
      />
      {!data ? (
        <p className="mt-10 text-center text-mist">名单加载失败（快照暂不可用）</p>
      ) : (
        <>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <StatCard label="活跃黑名单（近 30 天）" value={String(data.total_count)} />
            <StatCard label="入榜门槛" value="净票 ≥ 3 · 近 30 天活跃" small />
            <StatCard
              label="快照"
              value={`${data.snapshot_version} · ${fmtDate(data.generated_at)}${data.signed ? ' · 已签名' : ''}`}
              small
            />
          </div>
          <div className="mt-6">
            <BlacklistPanel
              entries={data.entries}
              serverPaging={{
                filteredCount: data.filtered_count,
                page: data.page,
                pageSize: data.page_size,
                onFetchPage: ({ page, query }) => getBlacklistPageData({ data: { page, query } }),
              }}
            />
          </div>
        </>
      )}
    </main>
  );
}

function StatCard({
  label,
  value,
  small = false,
}: {
  label: string;
  value: string;
  small?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 panel-card p-5">
      <span className="text-[length:var(--tone-text-sm)] font-medium text-fog">{label}</span>
      <span
        className={
          small
            ? 'tone-tabular text-[length:var(--tone-text-caption)] font-semibold break-all text-ink'
            : 'tone-tabular text-2xl font-semibold text-ink'
        }
      >
        {value}
      </span>
    </div>
  );
}
