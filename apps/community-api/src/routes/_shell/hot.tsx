import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';
import { getHotBoardsData } from '@/site/data.functions';
import {
  HotPage,
  type HotBoardTab,
  type HotLangFilter,
  type HotQueryState,
} from '@/site/pages/HotPage';
import { pageHead } from '@/site/seo';

interface HotSearch {
  tab?: HotBoardTab;
  lang?: HotLangFilter;
}

const VALID_TABS = new Set<HotBoardTab>(['rising', 'day']);
const VALID_LANGS = new Set<HotLangFilter>(['all', 'zh', 'en']);

/**
 * X 实时飙升榜 & 24h 热帖（/hot）：
 * 复用服务端 hot.ts 预计算数据源，切换榜单与语言筛选同步至 URL 查询参数。
 */
export const Route = createFileRoute('/_shell/hot')({
  validateSearch: (search: Record<string, unknown>): HotSearch => {
    const tab =
      typeof search.tab === 'string' &&
      search.tab !== 'rising' &&
      VALID_TABS.has(search.tab as HotBoardTab)
        ? (search.tab as HotBoardTab)
        : undefined;
    const lang =
      typeof search.lang === 'string' &&
      search.lang !== 'all' &&
      VALID_LANGS.has(search.lang as HotLangFilter)
        ? (search.lang as HotLangFilter)
        : undefined;
    return {
      ...(tab ? { tab } : {}),
      ...(lang ? { lang } : {}),
    };
  },
  loader: () => getHotBoardsData(),
  head: (ctx) => {
    const data = ctx.loaderData;
    return pageHead({
      title: 'X 热榜',
      description: 'X 实时飙升与 24 小时热帖榜，基于匿名聚合公开指标每 5 分钟更新。',
      path: '/hot',
      noindex: !data,
    });
  },
  component: HotRoute,
});

function HotRoute() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();

  const handleStateChange = useCallback(
    (next: HotQueryState) => {
      void navigate({
        search: {
          ...(next.tab !== 'rising' ? { tab: next.tab } : {}),
          ...(next.lang !== 'all' ? { lang: next.lang } : {}),
        },
        replace: true,
      });
    },
    [navigate],
  );

  const handleRetry = useCallback(() => router.invalidate(), [router]);

  return (
    <HotPage
      data={data}
      initialTab={search.tab ?? 'rising'}
      initialLang={search.lang ?? 'all'}
      onStateChange={handleStateChange}
      onRetry={handleRetry}
    />
  );
}
