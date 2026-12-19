import { Outlet, createRootRoute, HeadContent, Scripts } from '@tanstack/react-router';
import { NotFound } from '@/site/components/NotFound';
import { SiteFooter } from '@/site/components/SiteFooter';
import { SiteHeader } from '@/site/components/SiteHeader';
import { ThemeProvider } from '@/site/components/ThemeProvider';
import { TopLoadingBar } from '@/site/components/TopLoadingBar';
import { Toaster } from '@/site/components/ui/toast';
import { THEME_BOOT_SCRIPT } from '@/site/lib/theme';
import { SITE_NAME, SITE_URL } from '@/site/site';
import '@/site/styles.css';

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      // 初始给浅色值（Tone UI v1.3 Radix Sand 暖纸画布）；深色用户的真实值由 THEME_BOOT_SCRIPT 首帧前改写
      { name: 'theme-color', content: '#f7f7f5' },
      // 全站共享的站点级 meta（各页只写页面级 title/og，避免重复标签）
      { property: 'og:site_name', content: SITE_NAME },
    ],
    links: [{ rel: 'icon', href: '/assets/avatar.png', type: 'image/png' }],
    scripts: [
      // 站点级 JSON-LD：告诉搜索引擎这是什么站点
      {
        type: 'application/ld+json',
        children: JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: SITE_NAME,
          url: SITE_URL,
          inLanguage: 'zh-CN',
        }),
      },
    ],
  }),
  component: RootComponent,
  // 全局未匹配路径的 404 兜底：与站点一致的视觉，子路由的 notFoundComponent 优先
  notFoundComponent: GlobalNotFound,
});

function RootComponent() {
  return (
    <html lang="zh-CN" data-tone-density="default">
      <head>
        <HeadContent />
        {/* 主题启动脚本：阻塞在 head、首帧前按存储/系统偏好落 .dark，深色用户不闪白屏 */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="tone-app flex min-h-dvh flex-col bg-[var(--tone-bg)] text-[var(--tone-ink)] antialiased">
        <ThemeProvider>
          <TopLoadingBar />
          <Toaster />
          {/* flex-1：内容不足一屏时页脚也贴底 */}
          <div className="flex flex-1 flex-col">
            <Outlet />
          </div>
          <SiteFooter />
          <Scripts />
        </ThemeProvider>
      </body>
    </html>
  );
}

function GlobalNotFound() {
  return (
    <>
      <SiteHeader withApply />
      <NotFound title="页面不存在" description="该页面不存在或已移动。" />
    </>
  );
}
