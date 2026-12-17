import { createFileRoute } from '@tanstack/react-router';
import { ToneBadge } from '@/site/components/ui/badge';
import { getKeywordData } from '@/site/data.functions';
import { KeywordsPanel } from '@/site/pages/lists/KeywordsPanel';
import { HelpIcon, ListPageShell } from '@/site/pages/lists/lists-common';
import { pageHead } from '@/site/seo';

export const Route = createFileRoute('/_shell/lists/keywords')({
  head: (ctx) => {
    const data = ctx.loaderData;
    return pageHead({
      title: '关键词词库公示',
      description:
        'FeedSieve 官方关键词词库全量公示：与扩展执行的黄标规则同源同版本，可匿名贡献新短语。',
      path: '/lists/keywords',
      ogImage: '/og/lists/keywords.png',
      noindex: !data,
    });
  },
  loader: () => getKeywordData(),
  component: KeywordsRoute,
});

function KeywordsRoute() {
  const data = Route.useLoaderData();

  return (
    <ListPageShell
      title="开源关键词库"
      help={
        <HelpIcon ariaLabel="词库说明">
          官方词库包与扩展执行的规则同源同版本（签名发布）；访客可匿名提交新短语，
          先挂待审、运营审阅通过后才进入词库。
        </HelpIcon>
      }
      meta={
        data ? (
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="whitespace-nowrap">
              共{' '}
              <span className="tone-tabular font-medium text-[var(--tone-ink)]">
                {data.total_rules}
              </span>{' '}
              条公开规则
            </span>
            <span aria-hidden="true" className="text-[var(--tone-border-strong)]">
              ·
            </span>
            <span className="font-mono text-[length:var(--tone-text-xs)] whitespace-nowrap">
              版本 {data.pack_version}
            </span>
            {data.signed && (
              <ToneBadge tone="success" size="sm">
                已签名
              </ToneBadge>
            )}
          </span>
        ) : undefined
      }
      empty={data ? undefined : '词库加载失败（快照暂不可用）'}
    >
      {data ? <KeywordsPanel data={data} /> : null}
    </ListPageShell>
  );
}
