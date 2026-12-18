import { createFileRoute } from '@tanstack/react-router';
import { getAiSquareData } from '@/site/data.functions';
import { AiSquarePage } from '@/site/pages/AiSquarePage';
import { pageHead } from '@/site/seo';

/**
 * AI 广场：可公示的 AI / 疑似 AI 账号聚合（数据与排序见 ai-accounts/square.ts 的 listAiSquare）。
 * 页面本身只做客户端筛选 / 搜索 / 排序。
 */
export const Route = createFileRoute('/_shell/ai/')({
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
  return <AiSquarePage data={data} />;
}
