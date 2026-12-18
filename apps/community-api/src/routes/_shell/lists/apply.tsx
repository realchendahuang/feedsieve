import { createFileRoute } from '@tanstack/react-router';
import ApplyPage, { extractHandleInput } from '@/site/pages/lists/ApplyPage';
import { pageHead } from '@/site/seo';

interface ApplySearch {
  kind?: 'whitelist' | 'appeal';
  handle?: string;
}

export const Route = createFileRoute('/_shell/lists/apply')({
  validateSearch: (search: Record<string, unknown>): ApplySearch => {
    const kind = search.kind === 'appeal' || search.kind === 'whitelist' ? search.kind : undefined;
    const rawHandle =
      typeof search.handle === 'string' ? extractHandleInput(search.handle).slice(0, 15) : '';
    return {
      ...(kind ? { kind } : {}),
      ...(rawHandle ? { handle: rawHandle } : {}),
    };
  },
  head: () =>
    pageHead({
      title: '申请与申诉',
      description: '提交 FeedSieve 推荐白名单申请或误标申诉，邮箱验证后进入人工复核。',
      path: '/lists/apply',
      ogImage: '/og/lists/apply.png',
    }),
  component: ApplyPage,
});
