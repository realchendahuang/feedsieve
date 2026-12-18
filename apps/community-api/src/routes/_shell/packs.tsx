import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';
import { getPacksCatalogData } from '@/site/data.functions';
import { PacksPage, type PacksQueryState, type PacksTab } from '@/site/pages/PacksPage';
import { pageHead } from '@/site/seo';

interface PacksSearch {
  tab?: PacksTab;
  q?: string;
}

const VALID_TABS = new Set<PacksTab>(['all', 'filter', 'starter']);

/**
 * 社区规则包与关注清单（/packs）：
 * 静态捆绑 community/packs/ 索引与经 ReDoS/Schema 门禁预检的官方/社区包，零数据库查询。
 */
export const Route = createFileRoute('/_shell/packs')({
  validateSearch: (search: Record<string, unknown>): PacksSearch => {
    const tab =
      typeof search.tab === 'string' &&
      search.tab !== 'all' &&
      VALID_TABS.has(search.tab as PacksTab)
        ? (search.tab as PacksTab)
        : undefined;
    const q = typeof search.q === 'string' && search.q.trim() ? search.q.slice(0, 64) : undefined;
    return {
      ...(tab ? { tab } : {}),
      ...(q ? { q } : {}),
    };
  },
  loader: () => getPacksCatalogData(),
  head: (ctx) => {
    const data = ctx.loaderData;
    return pageHead({
      title: '社区规则包与关注清单',
      description:
        '开源透明的 FeedSieve 垂直过滤规则包与中文高质量创作者 Starter Pack 清单：零新增权限、封闭被动 Schema、免费公益策展不卖推荐。',
      path: '/packs',
      noindex: !data || data.packs.length === 0,
    });
  },
  component: PacksRoute,
});

function PacksRoute() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();

  const handleStateChange = useCallback(
    (next: PacksQueryState) => {
      const trimmed = next.query.trim();
      void navigate({
        search: {
          ...(next.tab !== 'all' ? { tab: next.tab } : {}),
          ...(trimmed ? { q: trimmed } : {}),
        },
        replace: true,
      });
    },
    [navigate],
  );

  const handleRetry = useCallback(() => router.invalidate(), [router]);

  return (
    <PacksPage
      data={data}
      initialTab={search.tab ?? 'all'}
      initialQuery={search.q ?? ''}
      onStateChange={handleStateChange}
      onRetry={handleRetry}
    />
  );
}
