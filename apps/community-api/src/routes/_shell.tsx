import { Outlet, createFileRoute } from '@tanstack/react-router';
import { SiteHeader } from '@/site/components/SiteHeader';

/**
 * 全站统一布局壳：SiteHeader 与 `<main className="tone-vt-main">` 只在这里挂载一次。
 * 顶栏之外的路由不进这个壳：OG 图片、未匹配路径的 404 兜底（在 __root）。
 */
export const Route = createFileRoute('/_shell')({
  component: ShellLayout,
});

function ShellLayout() {
  return (
    <>
      <SiteHeader withApply />
      <main id="main-content" className="tone-vt-main flex-1">
        <Outlet />
      </main>
    </>
  );
}
