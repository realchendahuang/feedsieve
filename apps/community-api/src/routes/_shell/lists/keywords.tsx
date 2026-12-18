import { createFileRoute } from '@tanstack/react-router';
import { useCallback } from 'react';
import { getKeywordData } from '@/site/data.functions';
import { KeywordsPanel } from '@/site/pages/lists/KeywordsPanel';
import { HelpIcon, ListPageShell } from '@/site/pages/lists/lists-common';
import { pageHead } from '@/site/seo';

interface KeywordsSearch {
  q?: string;
}

export const Route = createFileRoute('/_shell/lists/keywords')({
  validateSearch: (search: Record<string, unknown>): KeywordsSearch => {
    const q = typeof search.q === 'string' && search.q.trim() ? search.q.slice(0, 64) : undefined;
    return q ? { q } : {};
  },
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
      title="开源词库"
      help={
        <HelpIcon ariaLabel="词库说明">
          官方词库包与扩展执行的关键词规则同源同版本（签名发布）；访客可匿名提交新短语，
          审阅通过后进入词库。
        </HelpIcon>
      }
      empty={data ? undefined : '词库加载失败（快照暂不可用）'}
    >
      {data ? (
        <KeywordsPanel data={data} initialQuery={q} onQueryChange={handleQueryChange} />
      ) : null}
    </ListPageShell>
  );
}
