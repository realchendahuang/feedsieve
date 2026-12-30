/**
 * 个人主页资料卡锚点定位（供 profile-insight.ts 与 profile-crm.ts 共用）。
 *
 * 优先旧版 data-testid（UserProfileHeader_Items → UserDescription → UserName）；
 * 新版无 testid 时回退到资料卡底部的关注/粉丝链接共同父容器。
 */
import { profileSelectors } from '@feedsieve/x-adapter';

const EXCLUDED_PROFILE_ANCESTOR =
  'article, [role="tablist"], nav, aside, [data-testid="sidebarColumn"], [role="complementary"], [data-base-ui-portal], [data-testid="HoverCard"], [role="dialog"]';

export function findProfileHeaderAnchor(
  targetHandle: string,
  doc: Document = document,
): Element | null {
  for (const selector of profileSelectors.headerAnchors) {
    const node = doc.querySelector(selector);
    if (node) return node;
  }
  const lower = targetHandle.toLowerCase();
  const followingPath = `/${lower}/following`;
  const followerPaths = new Set([`/${lower}/followers`, `/${lower}/verified_followers`]);
  const links = [...doc.querySelectorAll<HTMLAnchorElement>('a[href^="/"]')].filter(
    (anchor) => !anchor.closest(EXCLUDED_PROFILE_ANCESTOR),
  );
  const followingLink = links.find(
    (anchor) => anchor.pathname.replace(/\/+$/, '').toLowerCase() === followingPath,
  );
  const followerLink = links.find((anchor) =>
    followerPaths.has(anchor.pathname.replace(/\/+$/, '').toLowerCase()),
  );
  if (followingLink && followerLink) {
    for (
      let node: Element | null = followingLink.parentElement;
      node && node !== doc.body;
      node = node.parentElement
    ) {
      if (node.querySelector('[role="tablist"], article, nav, aside')) break;
      if (node.contains(followerLink)) return node;
    }
  }
  // 2026-12 x-web 兜底：若关注/粉丝链接尚未渲染，回退到资料卡内「加入时间」a[href="/<handle>/about"]
  const aboutPath = `/${lower}/about`;
  const aboutLink = links.find(
    (anchor) => anchor.pathname.replace(/\/+$/, '').toLowerCase() === aboutPath,
  );
  if (aboutLink?.parentElement && !aboutLink.parentElement.querySelector('[role="tablist"]')) {
    return aboutLink.parentElement;
  }
  return null;
}
