import { createFileRoute } from '@tanstack/react-router';
import { getKeywordData } from '@/site/data.functions';
import { KeywordsPanel } from '@/site/pages/lists/KeywordsPanel';
import { ListPageShell, HelpIcon } from '@/site/pages/lists/lists-common';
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
      meta={data ? `共 ${data.total_rules} 条公开规则 · 版本 ${data.pack_version}` : '词库加载失败'}
      aside={
        <HelpIcon ariaLabel="词库说明">
          官方词库包与扩展执行的规则同源同版本（签名发布）；访客可匿名提交新短语，
          先挂待审、运营审阅通过后才进入词库。
        </HelpIcon>
      }
      empty={data ? undefined : '词库加载失败'}
    >
      {data ? <KeywordsPanel data={data} /> : null}
    </ListPageShell>
  );
}
