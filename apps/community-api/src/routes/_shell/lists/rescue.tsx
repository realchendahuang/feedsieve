import { createFileRoute } from '@tanstack/react-router';
import type { RosterWhitelistEntry } from '@/roster';
import { getWhitelistData } from '@/site/data.functions';
import { HelpIcon, ListPageShell } from '@/site/pages/lists/lists-common';
import { RescuePanel } from '@/site/pages/lists/RescuePanel';
import { pageHead } from '@/site/seo';

export const Route = createFileRoute('/_shell/lists/rescue')({
  head: (ctx) => {
    const roster = ctx.loaderData;
    return pageHead({
      title: '社区抢救名单公示',
      description:
        'FeedSieve 社区抢救公开镜像：被验证为「误标正常」的账号，与扩展执行的豁免口径同源。',
      path: '/lists/rescue',
      ogImage: '/og/lists/rescue.png',
      noindex: !roster,
    });
  },
  loader: () => getWhitelistData(),
  component: RescueRoute,
});

function RescueRoute() {
  const roster = Route.useLoaderData();

  return (
    <ListPageShell
      title="社区抢救名单"
      help={
        <HelpIcon ariaLabel="抢救名单说明">
          社区抢救记录被验证为「误标正常」的账号：误标票翻案后入册，扩展不会再把该账号标出或拉黑。
        </HelpIcon>
      }
      meta={
        roster ? (
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="whitespace-nowrap">
              共{' '}
              <span className="tone-tabular font-medium text-[var(--tone-ink)]">
                {roster.whitelist.verified.length}
              </span>{' '}
              条
            </span>
            <span aria-hidden="true" className="text-[var(--tone-border-strong)]">
              ·
            </span>
            <span className="font-mono text-[length:var(--tone-text-xs)] whitespace-nowrap">
              快照 {roster.snapshot_version}
            </span>
          </span>
        ) : undefined
      }
      empty={roster ? undefined : '名单加载失败（快照暂不可用）'}
    >
      {roster ? (
        <RescuePanel
          verified={roster.whitelist.verified}
          whitelistHandles={
            new Set(
              roster.whitelist.maintained.map((e: RosterWhitelistEntry) => e.handle.toLowerCase()),
            )
          }
        />
      ) : null}
    </ListPageShell>
  );
}
