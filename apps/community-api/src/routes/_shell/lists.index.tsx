import { createFileRoute, redirect } from '@tanstack/react-router';
import { pageHead } from '@/site/seo';

/**
 * /lists 是公示家族的短入口：跳到黑名单页。
 * 公示家族的真路由：/lists/blacklist /lists/whitelist /lists/rescue /lists/keywords。
 */
export const Route = createFileRoute('/_shell/lists/')({
  head: () =>
    pageHead({
      title: '名单公示',
      description: 'FeedSieve 公开名单镜像：黑名单、白名单、社区抢救与开源词库。',
      path: '/lists',
    }),
  beforeLoad: () => {
    throw redirect({ to: '/lists/blacklist', replace: true });
  },
  component: () => null,
});
