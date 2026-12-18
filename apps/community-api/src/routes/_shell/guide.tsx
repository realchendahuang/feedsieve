import { createFileRoute } from '@tanstack/react-router';
import GuidePage from '@/site/pages/GuidePage';
import { pageHead } from '@/site/seo';

export const Route = createFileRoute('/_shell/guide')({
  head: () =>
    pageHead({
      title: '使用指南',
      description:
        'FeedSieve 安装方式、识别原则、批量拉黑限流边界、防误伤机制、热帖与主页分析及排查说明。',
      path: '/guide',
    }),
  component: GuidePage,
});
