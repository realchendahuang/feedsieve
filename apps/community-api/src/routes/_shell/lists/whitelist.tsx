import { createFileRoute } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { useCallback } from 'react';
import { ToneButton } from '@/site/components/ui/button';
import { getWhitelistData } from '@/site/data.functions';
import { HelpIcon, ListPageShell } from '@/site/pages/lists/lists-common';
import { WhitelistPanel } from '@/site/pages/lists/WhitelistPanel';
import { pageHead } from '@/site/seo';
import { WHITELIST_ISSUE_URL } from '@/site/site';

interface WhitelistSearch {
  q?: string;
}

export const Route = createFileRoute('/_shell/lists/whitelist')({
  validateSearch: (search: Record<string, unknown>): WhitelistSearch => {
    const q = typeof search.q === 'string' && search.q.trim() ? search.q.slice(0, 64) : undefined;
    return q ? { q } : {};
  },
  head: (ctx) => {
    const roster = ctx.loaderData;
    return pageHead({
      title: '推荐白名单',
      description: 'FeedSieve 推荐白名单公开镜像：与扩展执行的豁免规则同源。',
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
  const { q = '' } = Route.useSearch();
  const navigate = Route.useNavigate();

  const handleQueryChange = useCallback(
    (next: string) => {
      const trimmed = next.trim();
      void navigate({
        search: trimmed ? { q: trimmed } : {},
        replace: true,
      });
    },
    [navigate],
  );

  return (
    <ListPageShell
      title="推荐白名单"
      help={
        <HelpIcon ariaLabel="白名单说明">
          推荐白名单为维护者入册账号：扩展在任何识别强度下都不会把该账号标出或拉黑。如需推荐入册，可在
          GitHub 提交白名单申请 Issue。
        </HelpIcon>
      }
      meta={
        roster ? (
          <span className="font-mono text-[length:var(--tone-text-xs)] whitespace-nowrap">
            快照 {roster.snapshot_version}
          </span>
        ) : undefined
      }
      aside={
        <ToneButton
          variant="secondary"
          size="sm"
          render={<a href={WHITELIST_ISSUE_URL} target="_blank" rel="noopener noreferrer" />}
        >
          GitHub 推荐入册
          <ArrowRight
            className="size-3.5"
            strokeWidth={1.5}
            absoluteStrokeWidth
            aria-hidden="true"
          />
        </ToneButton>
      }
      empty={roster ? undefined : '名单加载失败（快照暂不可用）'}
    >
      {roster ? (
        <WhitelistPanel
          maintained={roster.whitelist.maintained}
          initialQuery={q}
          onQueryChange={handleQueryChange}
        />
      ) : null}
    </ListPageShell>
  );
}
