import { createFileRoute } from '@tanstack/react-router';
import { useCallback, useMemo } from 'react';
import type { RosterWhitelistEntry } from '@/roster';
import { getWhitelistData } from '@/site/data.functions';
import { HelpIcon, ListPageShell } from '@/site/pages/lists/lists-common';
import {
  RescuePanel,
  type RescueQueryState,
  type RescueSortDir,
  type RescueSortKey,
} from '@/site/pages/lists/RescuePanel';
import { pageHead } from '@/site/seo';

interface RescueSearch {
  q?: string;
  page?: number;
  sort?: RescueSortKey;
  dir?: RescueSortDir;
}

export const Route = createFileRoute('/_shell/lists/rescue')({
  validateSearch: (search: Record<string, unknown>): RescueSearch => {
    const q = typeof search.q === 'string' && search.q.trim() ? search.q.slice(0, 64) : undefined;
    const rawPage = Number(search.page);
    const page = Number.isFinite(rawPage) && rawPage > 1 ? Math.floor(rawPage) : undefined;
    const sort: RescueSortKey | undefined =
      search.sort === 'rescue_count' ||
      search.sort === 'report_count' ||
      search.sort === 'updated_at'
        ? search.sort
        : undefined;
    const dir: RescueSortDir | undefined = search.dir === 'asc' ? 'asc' : undefined;
    return {
      ...(q ? { q } : {}),
      ...(page ? { page } : {}),
      ...(sort ? { sort } : {}),
      ...(dir ? { dir } : {}),
    };
  },
  head: (ctx) => {
    const roster = ctx.loaderData;
    return pageHead({
      title: '社区抢救名单',
      description: 'FeedSieve 社区抢救名单：经复核撤销误标的账号，与扩展豁免规则同源。',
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
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  const whitelistHandles = useMemo(
    () =>
      roster
        ? new Set(
            roster.whitelist.maintained.map((e: RosterWhitelistEntry) => e.handle.toLowerCase()),
          )
        : undefined,
    [roster],
  );

  const handleStateChange = useCallback(
    (next: RescueQueryState) => {
      const trimmed = next.query.trim();
      void navigate({
        search: {
          ...(trimmed ? { q: trimmed } : {}),
          ...(next.page > 0 ? { page: next.page + 1 } : {}),
          ...(next.sort !== 'net_votes' ? { sort: next.sort } : {}),
          ...(next.dir !== 'desc' ? { dir: next.dir } : {}),
        },
        replace: true,
      });
    },
    [navigate],
  );

  return (
    <ListPageShell
      title="社区抢救名单"
      help={
        <HelpIcon ariaLabel="抢救名单说明">
          社区抢救记录被验证为误标的账号：经社区复核撤销误标后入册，扩展不会再把该账号标出或拉黑。
        </HelpIcon>
      }
      meta={
        roster ? (
          <span className="font-mono text-[length:var(--tone-text-xs)] whitespace-nowrap">
            快照 {roster.snapshot_version}
          </span>
        ) : undefined
      }
      empty={roster ? undefined : '名单加载失败（快照暂不可用）'}
    >
      {roster ? (
        <RescuePanel
          verified={roster.whitelist.verified}
          whitelistHandles={whitelistHandles}
          initialQuery={search.q ?? ''}
          initialPage={search.page ? search.page - 1 : 0}
          initialSort={search.sort ?? 'net_votes'}
          initialDir={search.dir ?? 'desc'}
          onStateChange={handleStateChange}
        />
      ) : null}
    </ListPageShell>
  );
}
