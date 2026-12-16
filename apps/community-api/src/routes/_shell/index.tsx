import { createFileRoute } from '@tanstack/react-router';
import { getWeeklyPicks } from '@/site/data.functions';
import HomePage from '@/site/pages/HomePage';
import { pageHead } from '@/site/seo';

export const Route = createFileRoute('/_shell/')({
  // 周刊热帖拿不到时为 null，首页不显示该模块
  loader: () => getWeeklyPicks(),
  head: () =>
    pageHead({
      title: '净化 X 信息流，洞察高价值内容与创作者',
      description:
        '开源的 X（Twitter）信息流净化与创作分析工具：识别标注垃圾账号与 AI 回复、一键原生拉黑；提供热帖榜、博主排行榜与单人爆款洞察、创作者工作室数据分析及排期辅助，仅读取页面已加载内容。',
      path: '/',
    }),
  component: HomePage,
});
