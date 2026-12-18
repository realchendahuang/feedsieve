import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';
import { getAiSquareData } from '@/site/data.functions';
import {
  AiSquarePage,
  type AiSquareFilterKey,
  type AiSquareQueryState,
  type AiSquareSortKey,
} from '@/site/pages/AiSquarePage';
import { pageHead } from '@/site/seo';

interface AiSquareSearch {
  filter?: AiSquareFilterKey;
  q?: string;
  sort?: AiSquareSortKey;
}

const VALID_FILTERS = new Set<AiSquareFilterKey>(['all', 'ai', 'suspect', 'audit', 'listed']);
const VALID_SORTS = new Set<AiSquareSortKey>(['default', 'score', 'recent']);

/**
 * AI 广场：可公示的 AI / 疑似 AI 账号聚合（数据与排序见 ai-accounts/square.ts 的 listAiSquare）。
 * 筛选 / 搜索 / 排序同步至 URL 查询参数，刷新与从详情页返回均保留状态。
 */
export const Route = createFileRoute('/_shell/ai/')({
  validateSearch: (search: Record<string, unknown>): AiSquareSearch => {
    const filter =
      typeof search.filter === 'string' &&
      search.filter !== 'all' &&
      VALID_FILTERS.has(search.filter as AiSquareFilterKey)
        ? (search.filter as AiSquareFilterKey)
        : undefined;
    const q = typeof search.q === 'string' && search.q.trim() ? search.q.slice(0, 64) : undefined;
    const sort =
      typeof search.sort === 'string' &&
      search.sort !== 'default' &&
      VALID_SORTS.has(search.sort as AiSquareSortKey)
        ? (search.sort as AiSquareSortKey)
        : undefined;
    return {
      ...(filter ? { filter } : {}),
      ...(q ? { q } : {}),
      ...(sort ? { sort } : {}),
    };
  },
  loader: () => getAiSquareData(),
  head: (ctx) => {
    const data = ctx.loaderData;
    return pageHead({
      title: 'AI 广场',
      description:
        'FeedSieve 社区公示的 AI 及疑似 AI 回复账号，含互动节奏指标、近期公开回复与申诉入口。',
      path: '/ai',
      noindex: !data,
    });
  },
  component: AiSquareRoute,
});

function AiSquareRoute() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();

  const handleStateChange = useCallback(
    (next: AiSquareQueryState) => {
      const trimmed = next.query.trim();
      void navigate({
        search: {
          ...(next.filter !== 'all' ? { filter: next.filter } : {}),
          ...(trimmed ? { q: trimmed } : {}),
          ...(next.sort !== 'default' ? { sort: next.sort } : {}),
        },
        replace: true,
      });
    },
    [navigate],
  );

  const handleRetry = useCallback(() => router.invalidate(), [router]);

  return (
    <AiSquarePage
      data={data}
      initialFilter={search.filter ?? 'all'}
      initialQuery={search.q ?? ''}
      initialSort={search.sort ?? 'default'}
      onStateChange={handleStateChange}
      onRetry={handleRetry}
    />
  );
}
