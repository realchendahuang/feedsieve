import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';
import { getCreatorsLeaderboardData } from '@/site/data.functions';
import {
  CreatorsPage,
  type CreatorsLangFilter,
  type CreatorsQueryState,
  type CreatorsSortKey,
} from '@/site/pages/CreatorsPage';
import { pageHead } from '@/site/seo';

interface CreatorsSearch {
  sort?: CreatorsSortKey;
  lang?: CreatorsLangFilter;
  q?: string;
}

const VALID_SORTS = new Set<CreatorsSortKey>([
  'medianViews',
  'breakout',
  'outlierRate',
  'saveRate',
]);
const VALID_LANGS = new Set<CreatorsLangFilter>(['all', 'zh', 'en']);

/**
 * 高质量创作者发现榜（/creators）：
 * 复用 profile-leaderboard.ts 三段式净化预计算数据源，筛选与排序同步至 URL 查询参数。
 */
export const Route = createFileRoute('/_shell/creators')({
  validateSearch: (search: Record<string, unknown>): CreatorsSearch => {
    const sort =
      typeof search.sort === 'string' &&
      search.sort !== 'medianViews' &&
      VALID_SORTS.has(search.sort as CreatorsSortKey)
        ? (search.sort as CreatorsSortKey)
        : undefined;
    const lang =
      typeof search.lang === 'string' &&
      search.lang !== 'all' &&
      VALID_LANGS.has(search.lang as CreatorsLangFilter)
        ? (search.lang as CreatorsLangFilter)
        : undefined;
    const q = typeof search.q === 'string' && search.q.trim() ? search.q.slice(0, 64) : undefined;
    return {
      ...(sort ? { sort } : {}),
      ...(lang ? { lang } : {}),
      ...(q ? { q } : {}),
    };
  },
  loader: () => getCreatorsLeaderboardData(),
  head: (ctx) => {
    const data = ctx.loaderData;
    return pageHead({
      title: '创作者发现',
      description:
        '基于近 30 天 X 公开原创帖自动汇总的创作者发现榜，支持按中位浏览、破圈力、3× 爆款率与收藏率筛选。',
      path: '/creators',
      noindex: !data,
    });
  },
  component: CreatorsRoute,
});

function CreatorsRoute() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();

  const handleStateChange = useCallback(
    (next: CreatorsQueryState) => {
      const trimmed = next.query.trim();
      void navigate({
        search: {
          ...(next.sort !== 'medianViews' ? { sort: next.sort } : {}),
          ...(next.lang !== 'all' ? { lang: next.lang } : {}),
          ...(trimmed ? { q: trimmed } : {}),
        },
        replace: true,
      });
    },
    [navigate],
  );

  const handleRetry = useCallback(() => router.invalidate(), [router]);

  return (
    <CreatorsPage
      data={data}
      initialSort={search.sort ?? 'medianViews'}
      initialLang={search.lang ?? 'all'}
      initialQuery={search.q ?? ''}
      onStateChange={handleStateChange}
      onRetry={handleRetry}
    />
  );
}
