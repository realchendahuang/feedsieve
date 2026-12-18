// 站点级常量：品牌名、站点 URL（多页面共用，避免 URL 漂移）
export const SITE_NAME = 'FeedSieve';
export const SITE_URL = 'https://feedsieve.win';

/** GitHub 开源仓库（页脚/安装入口链接） */
export const GITHUB_URL = 'https://github.com/realchendahuang/feedsieve';

/** Chrome 应用商店安装页 */
export const CHROME_STORE_URL =
  'https://chromewebstore.google.com/detail/feedsieve/amhdjglnonjaoenddnifpnljgmocfdph';

/** Firefox 附加组件（AMO）安装页：官方条目，GUID feedsieve-official@feedsieve.win */
export const FIREFOX_STORE_URL = 'https://addons.mozilla.org/zh-CN/firefox/addon/feedsieve-fuluwa/';

/** 账号 X 主页链接（公示行/榜单行跳转用） */
export function xProfileUrl(handle: string): string {
  return `https://x.com/${encodeURIComponent(handle)}`;
}

/** X 原帖直达链接（热榜行跳转用） */
export function xPostUrl(handle: string, postId: string): string {
  return `https://x.com/${encodeURIComponent(handle)}/status/${encodeURIComponent(postId)}`;
}

/** 推荐白名单入册申请（GitHub Issue 表单，维护者手动拉取后入册） */
export const WHITELIST_ISSUE_URL = `${GITHUB_URL}/issues/new?template=whitelist-request.yml`;
