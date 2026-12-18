import { createFileRoute } from '@tanstack/react-router';
import { getKeywordData } from '@/site/data.functions';
import { KeywordsPanel } from '@/site/pages/lists/KeywordsPanel';
import { HelpIcon, ListPageShell } from '@/site/pages/lists/lists-common';
import { pageHead } from '@/site/seo';

export const Route = createFileRoute('/_shell/lists/keywords')({
  head: (ctx) => {
    const data = ctx.loaderData;
    return pageHead({
      title: '开源词库',
      description: 'FeedSieve 官方关键词库全量公示，与扩展执行的签名规则同源，支持匿名提交新词。',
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
      title="开源词库"
      help={
        <HelpIcon ariaLabel="词库说明">
          官方词库包与扩展执行的关键词规则同源同版本（签名发布）；访客可匿名提交新短语，
          审阅通过后进入词库。
        </HelpIcon>
      }
      empty={data ? undefined : '词库加载失败（快照暂不可用）'}
    >
      {data ? <KeywordsPanel data={data} /> : null}
    </ListPageShell>
  );
}
