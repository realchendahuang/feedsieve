import { createFileRoute } from '@tanstack/react-router';
import GuidePage from '@/site/pages/GuidePage';
import { pageHead } from '@/site/seo';

export const Route = createFileRoute('/_shell/guide')({
  head: () =>
    pageHead({
      title: '使用指南',
      description:
        'FeedSieve 福滤娃使用指南：Chrome 与 Firefox 安装、识别原则、批量拉黑风控、防误伤机制、热帖与主页洞察及故障排查。',
      path: '/guide',
    }),
  component: GuidePage,
});
