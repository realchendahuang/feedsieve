import { createFileRoute } from '@tanstack/react-router';
import { Button } from '@/site/components/ui/button';
import { getWhitelistData } from '@/site/data.functions';
import { ListPageShell, HelpIcon } from '@/site/pages/lists/lists-common';
import { WhitelistPanel } from '@/site/pages/lists/WhitelistPanel';
import { pageHead } from '@/site/seo';
import { WHITELIST_ISSUE_URL } from '@/site/site';

export const Route = createFileRoute('/_shell/lists/whitelist')({
  head: (ctx) => {
    const roster = ctx.loaderData;
    return pageHead({
      title: '推荐白名单公示',
      description: 'FeedSieve 推荐白名单公开镜像：博主宣言入册，与扩展执行的豁免口径同源。',
      path: '/lists/whitelist',
      ogImage: '/og/lists/whitelist.png',
      noindex: !roster,
    });
  },
  loader: () => getWhitelistData(),
  component: WhitelistRoute,
});

function WhitelistRoute() {
  const roster = Route.useLoaderData();

  return (
    <ListPageShell
      title="推荐白名单"
      meta={roster ? `快照 ${roster.snapshot_version}` : undefined}
      aside={
        <>
          <Button
            variant="outline"
            size="sm"
            render={<a href={WHITELIST_ISSUE_URL} target="_blank" rel="noopener noreferrer" />}
          >
            申请入册
          </Button>
          <HelpIcon ariaLabel="白名单说明">
            推荐白名单为维护者入册账号：扩展在任何识别强度下都不会把该账号标出或拉黑。想加入？点「申请入册」提交
            Issue。
          </HelpIcon>
        </>
      }
      empty={roster ? undefined : '名单加载失败（快照暂不可用）'}
    >
      {roster ? <WhitelistPanel maintained={roster.whitelist.maintained} /> : null}
    </ListPageShell>
  );
}
