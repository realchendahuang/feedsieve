import { createFileRoute } from '@tanstack/react-router';
import HomePage from '@/site/pages/HomePage';
import { pageHead } from '@/site/seo';

export const Route = createFileRoute('/_shell/')({
  head: () =>
    pageHead({
      title: '开源的 X 信息流过滤与创作分析扩展',
      description:
        'FeedSieve 是开源、本地优先的 X（Twitter）浏览器扩展：标注垃圾账号与 AI 回复、调用原生拉黑，并在本地完成热帖与主页分析。',
      path: '/',
    }),
  component: HomePage,
});
