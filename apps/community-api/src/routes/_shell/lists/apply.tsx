import { createFileRoute } from '@tanstack/react-router';
import ApplyPage from '@/site/pages/lists/ApplyPage';
import { pageHead } from '@/site/seo';

export const Route = createFileRoute('/_shell/lists/apply')({
  head: () =>
    pageHead({
      title: '申请与申诉',
      description: '提交 FeedSieve 推荐白名单申请或误标申诉，邮箱验证后进入人工复核。',
      path: '/lists/apply',
      ogImage: '/og/lists/apply.png',
    }),
  component: ApplyPage,
});
