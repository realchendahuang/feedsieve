import { createFileRoute } from '@tanstack/react-router';
import { getWeeklyPicks } from '@/site/data.functions';
import HomePage from '@/site/pages/HomePage';
import { pageHead } from '@/site/seo';

export const Route = createFileRoute('/_shell/')({
  // 周刊热帖拿不到时为 null，首页不显示该模块
  loader: () => getWeeklyPicks(),
  head: () =>
    pageHead({
      title: '净化 X 信息流，专注高价值内容与创作者',
      description:
        '开源的 X（Twitter）信息流净化与创作分析扩展：识别标注垃圾账号与 AI 回复、一键原生拉黑；本地提供热帖流速追踪、博主主页爆款洞察与发帖排期辅助，仅读取页面已加载内容。',
      path: '/',
    }),
  component: HomePage,
});
