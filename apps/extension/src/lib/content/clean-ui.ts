/**
 * 界面净化：按设置隐藏 X 的推荐模块、换字体、给纯回复位的蓝标回复降透明度。
 *
 * 只改 X 自己的 DOM / CSS，不碰内容；总开关在设置里，默认关闭。
 * 选择器按 2026-11-06 的真实 DOM 写，X 改版后在这里补。
 *
 * 隐藏任何东西之前先问一句：这个 [data-testid] 在 X 里是不是只服务于这一个用途？
 * 0.17.1 的事故就是这么来的：`placementTracking` 看着像广告位，其实 X 也拿它
 * 包推文里的视频/GIF 播放器，隐藏它等于把所有视频和 GIF 一起藏掉。认不准的标记
 * 就别拿来当判据，宁可改成认文案再打自己的标记。
 */
import {
  extractHandleFromPath,
  extractTweetIdentity,
  findTweetActionGroup,
  findTweetAuthorArea,
  findTweetOwnTextElements,
  menuSelectors,
  QUOTE_CARD_SELECTOR,
  tweetSelectors,
} from '@feedsieve/x-adapter';
import { getUiSettings, subscribeUiSettings, type UiSettings } from '../settings/ui-settings';
import { clearSearchFoldBar, updateSearchFoldBar } from './search-fold-bar';

const STYLE_ID = 'feedsieve-clean-ui-styles';
const MARK_ATTR = 'data-fs-clean';
const FOR_YOU = ['为你推荐', 'For you'];
const FOLLOWING = ['正在关注', 'Following'];
const LATEST_TAB_LABELS = ['最新', 'Latest'];
const WHO_TO_FOLLOW = ['推荐关注', 'Who to follow', '你可能喜欢', 'You might like'];
const TRENDS_PREFIXES = [
  '当前趋势',
  '有什么新鲜事',
  '今日新闻',
  'What’s happening',
  "What's happening",
  'Today’s News',
  "Today's News",
  'Trending now',
  'Trending',
];
const TRENDS_HEADINGS = new Set(TRENDS_PREFIXES);
const SIDEBAR_NON_CARD_SELECTOR =
  '[data-fs-channels], form, [role="search"], [role="radiogroup"], [data-testid="SearchBox_Search_Input"], input, select, textarea, a[href*="/tos"], a[href*="/privacy"], a[href*="/i/premium_sign_up"], a[href*="/i/verified-choose"]';
const SIDEBAR_HEADING_SELECTOR = 'h1, h2, h3, [role="heading"]';
/** 新版无 data-testid 时间线里，帖子右上角及动作栏 Grok 按钮的无障碍文案（2026-11 / 2026-12 真机确认） */
const GROK_POST_LABELS = new Set([
  '解释这个帖子',
  '解釋這個帖子',
  '解釋這則貼文',
  'Explain this post',
  'このポストを説明',
]);
/** X 给付费广告/推广帖打的标签（2026-12-20 x-web 中文为「广告」、英文「Ad」，旧版为「推广 / Promoted」） */
const PROMOTED_LABELS = new Set(['推广', 'Promoted', '广告', 'Ad']);
/** 帖子右上角「推广」按钮的文案：X 给作者本人看的 Promote 入口（2026-11-09 真机确认） */
const PROMOTE_BUTTON_LABELS = new Set(['推广', 'Promote']);
/** 正文少于这么多字的蓝标回复，按「只为回复位买蓝 V」处理 */
export const PREMIUM_REPLY_MAX_CHARS = 20;
const SCAN_DEBOUNCE_MS = 400;
/** 推文状态链接（.../status/123）里的 id：详情页的 URL 和推文里的时间戳链接用同一套格式 */
const STATUS_ID = /\/status\/(\d+)/;
/** 新版推文底部回复动作链接里的本帖 id（推广帖无 /status/ 时间戳链接时仍带此链接） */
const IN_REPLY_TO_ID = /[?&]in_reply_to=(\d+)/;
/** 推文指标类子链接（浏览量 / 转帖 / 引用 / 点赞 / 书签统计，不含纯时间戳 /status/123） */
const METRIC_STATUS_LINK_RE =
  /\/status\/\d+\/(?:analytics|retweets|quotes|likes|bookmarks)(?:[/?#].*)?$/i;
/** 紧凑计数数字（含千分位与 K/M/B/万/亿 后缀） */
const COMPACT_METRIC_NUMBER_RE = /^[\d,.]+\s*[KMBkmb万亿]?$/;
/** 个人主页吸顶帖数与趋势帖数文案 */
const POST_COUNT_TEXT_RE =
  /^[\d,.]+\s*[KMBkmb万亿]?\s*(?:帖子|贴文|推文|posts?|tweets?|件のポスト)$/i;
/** 详情页无链接时的纯文本浏览量（如「10K 查看」「1.2K Views」「34,696 次曝光」「1.2萬 次觀看」「1,234 表示回数」） */
const VIEW_COUNT_TEXT_RE =
  /^[\d,.]+\s*[KMBkmb万亿萬億]?\s*(?:次?查看|次?观看|次?觀看|次?曝光|浏览|瀏覽|表示回数|views?)$/i;
/** 投票百分比与纯票数文案 */
const POLL_PERCENT_RE = /^\d+(?:\.\d+)?%$/;
const POLL_VOTES_ONLY_RE = /^[\d,.]+\s*[KMBkmb万亿]?\s*(?:票|人投票|votes?)$/i;
/** 导航角标无障碍未读提示 */
const UNREAD_LABEL_RE = /未读|unread/i;
/** 纯中点分隔符（隐藏紧邻的浏览量/票数后顺手收掉，避免留孤立符号） */
const MIDDOT_SEPARATORS = new Set(['·', '•', '・']);
/** 导航与账号切换未读角标宿主选择器（兼容 rweb 与 2026-12 x-web） */
const NAV_BADGE_HOST_SELECTOR = [
  'nav a[href^="/notifications"]',
  'nav a[href="/home"]',
  'nav a[href="/messages"]',
  'nav a[href="/i/chat"]',
  'header button:has(.x-avatar)',
  '[data-slot="xds-dock"] button',
  '[data-slot="xds-dock-launcher"] button',
  '[data-testid="AppTabBar_Notifications_Link"]',
  '[data-testid="AppTabBar_Home_Link"]',
  '[data-testid="AppTabBar_DirectMessage_Link"]',
  '[data-testid="SideNav_AccountSwitcher_Button"]',
].join(', ');
const FOLLOW_METRIC_LINK_SELECTOR =
  'a[href$="/following"], a[href$="/followers"], a[href$="/verified_followers"], a[href$="/followers_you_follow"]';

const CLEAN_UI_CSS = `
  /* Chirp / XVF 不含中文字形，覆盖新版 x-web 的字体变量并回退到系统字体 */
  html[data-fs-clean-font] {
    --x-font-brand: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB",
      "Microsoft YaHei", "Segoe UI", system-ui, sans-serif !important;
    --x-font-sans: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB",
      "Microsoft YaHei", "Segoe UI", system-ui, sans-serif !important;
    --default-font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB",
      "Microsoft YaHei", "Segoe UI", system-ui, sans-serif !important;
  }
  html[data-fs-clean-font] body,
  html[data-fs-clean-font] button,
  html[data-fs-clean-font] input,
  html[data-fs-clean-font] textarea {
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB",
      "Microsoft YaHei", "Segoe UI", system-ui, sans-serif !important;
  }
  /* 推广帖整条隐藏：标记由 isPromotedArticle() 认「推广」标签后打上。
     别改成隐藏 X 自己的容器标记，那些标记常被普通内容复用（见文件头注释）。 */
  html[data-fs-clean-promoted] article[data-fs-clean="promoted"] { display: none !important; }
  /* 帖子右上角的「推广」按钮：X 只给作者本人看，认文案打标记。
     这个按钮没有 data-testid / aria-label，不能按 X 的 class 找。 */
  html[data-fs-clean-promote-btn] [data-fs-clean="promote-btn"] { display: none !important; }
  html[data-fs-clean-grok] [data-fs-clean="grok"] { display: none !important; }
  html[data-fs-clean-foryou] [data-fs-clean="foryou"] { display: none !important; }
  html[data-fs-clean-wide] [data-testid="sidebarColumn"] { display: none !important; }
  html[data-fs-clean-wide] [data-testid="primaryColumn"] { max-width: 780px !important; }
  /* 2026-12 x-web 无 sidebarColumn/primaryColumn：外层双列 grid 直接包住 > main 和 > aside */
  html[data-fs-clean-wide] div:has(> main):has(> aside) {
    grid-template-columns: minmax(0, 1fr) !important;
  }
  html[data-fs-clean-wide] div:has(> main):has(> aside) > aside {
    display: none !important;
  }
  html[data-fs-clean-wide] div:has(> main):has(> aside) > main {
    --x-main-column-width: 780px !important;
    max-width: 780px !important;
  }
  html[data-fs-clean-trends] [data-fs-clean="trends"] { display: none !important; }
  html[data-fs-clean-follow] [data-fs-clean="follow"] { display: none !important; }
  /* 只淡化真正的推文：页面里还有别的 <article>（长文卡片、模块容器），
     那些不是推文，不该被压暗。 */
  html[data-fs-clean-premium] article[data-testid="tweet"][data-fs-clean="premium"],
  html[data-fs-clean-premium] article:not([data-testid="twitterArticleReadView"]):has([data-engagement-action="like"], [data-engagement-action="unlike"])[data-fs-clean="premium"] {
    opacity: .38 !important;
    transition: opacity .15s ease;
  }
  /* ---- 静心模式（隐藏全站数字，兼容旧版 rweb 与 2026-11 新版 xweb）---- */
  /* 旧版 rweb 动作栏计数：用 visibility:hidden 防点赞时列宽抖动，排除 svg 与自家 [data-fs-action] */
  html[data-fs-clean-metrics] :is(article, [aria-modal="true"]) [role="group"] :is(
    [data-testid="reply"],
    [data-testid$="retweet"],
    [data-testid$="like"],
    [data-testid="bookmark"],
    [data-testid="removeBookmark"]
  ) :is([data-testid="app-text-transition-container"], span:not(:has(svg))) {
    visibility: hidden !important;
  }
  /* 新版 xweb 动作栏计数：仅藏含 .x-animated-count-visual 的计数容器，避开已点赞红心 span */
  html[data-fs-clean-metrics] :is(article, [aria-modal="true"]) :is(
    [data-engagement-action="reply"],
    [data-engagement-action="retweet"],
    [data-engagement-action="unretweet"],
    [data-engagement-action="like"],
    [data-engagement-action="unlike"],
    [data-engagement-action="generic"],
    [data-engagement-action="bookmark"],
    [data-engagement-action="removeBookmark"]
  ) :is(.x-engagement-pill > span:has(.x-animated-count-visual), .x-animated-count-visual) {
    display: none !important;
  }
  /* 动作栏 / 空互动栏（xweb 省略 role="group"） / 2026-12 x-web 浏览量槽位（generic 或无 data-engagement-action 纯 aria-label 曝光按钮） / 图片灯箱内的浏览量格子，及详情页浏览量前孤立中点 */
  html[data-fs-clean-metrics] :is(article, [aria-modal="true"]) [role="group"] > div:has(> a[href$="/analytics"]),
  html[data-fs-clean-metrics] :is(article, [aria-modal="true"]) div:has(> a.x-engagement-button[href$="/analytics"]),
  html[data-fs-clean-metrics] :is(article, [aria-modal="true"]) [data-engagement-action="generic"]:has(
    > button[aria-label*="view" i],
    > button[aria-label*="查看"],
    > button[aria-label*="观看"],
    > button[aria-label*="觀看"],
    > button[aria-label*="曝光"],
    > button[aria-label*="浏览"],
    > button[aria-label*="表示回数"]
  ),
  html[data-fs-clean-metrics] :is(article, [aria-modal="true"]) [role="group"] > :is(div, span):has(
    > button[aria-label*="曝光"],
    > button[aria-label*="查看帖子数据"],
    > button[aria-label*="view post analytics" i]
  ),
  html[data-fs-clean-metrics] :is(article, [aria-modal="true"]) [role="group"] > button:is(
    [aria-label*="曝光"],
    [aria-label*="查看帖子数据"],
    [aria-label*="view post analytics" i]
  ),
  html[data-fs-clean-metrics] article [aria-hidden="true"]:not([data-testid="tweetText"] *, .whitespace-pre-wrap *, [data-testid="card.wrapper"] *, blockquote *):has(+ a[href*="/status/"][href$="/analytics"]) {
    display: none !important;
  }
  /* 个人主页与悬停卡关注/粉丝数字：只藏数字，保留文字链接可点击；rweb 补 pre-line 收掉夹缝空格 */
  html[data-fs-clean-metrics] :is(#layers, [data-testid="primaryColumn"], [data-testid="HoverCard"]) a:is(
    [href$="/following"],
    [href$="/followers"],
    [href$="/verified_followers"],
    [href$="/followers_you_follow"]
  ):not(nav *, [role="tablist"] *, article *) > span:first-child:not(:only-child),
  html[data-fs-clean-metrics] :is(main, [data-base-ui-portal]) a:is(
    [href$="/following"],
    [href$="/followers"],
    [href$="/verified_followers"],
    [href$="/followers_you_follow"]
  ):not(nav *, [role="tablist"] *, article *) :is(span.font-bold, span.font-semibold) {
    display: none !important;
  }
  html[data-fs-clean-metrics] :is(#layers, [data-testid="primaryColumn"], [data-testid="HoverCard"]) a:is(
    [href$="/following"],
    [href$="/followers"],
    [href$="/verified_followers"],
    [href$="/followers_you_follow"]
  ):not(nav *, [role="tablist"] *, article *) {
    white-space: pre-line;
  }
  /* 导航红点、未读胶囊与聊天抽屉角标（rweb aria-live/aria-label + xweb .bg-btn-brand） */
  html[data-fs-clean-metrics] header nav > :is(a[href^="/notifications"], a[href="/i/chat"], a[href="/messages"], a[href="/home"]) div[aria-live],
  html[data-fs-clean-metrics] button[data-testid="SideNav_AccountSwitcher_Button"] > div > div[aria-label],
  html[data-fs-clean-metrics] [data-testid="HoverCard"] button[data-testid="UserCell"] div[aria-live],
  html[data-fs-clean-metrics] [data-testid="xchat-drawer-unread-badge"],
  html[data-fs-clean-metrics] :is(
    nav a,
    nav button,
    button:has(.x-avatar),
    a[href="/account/switch"],
    [data-slot="xds-dock"] button,
    [data-slot="xds-menu-content"]:has(a[href="/account/switch"])
  ) span.bg-btn-brand:is([aria-label], [aria-hidden="true"]),
  html[data-fs-clean-metrics] [data-slot="xds-menu-content"]:has(a[href="/account/switch"]) [role="menuitemradio"]:has(.bg-btn-brand) .sr-only {
    display: none !important;
  }
  /* JS 精确扫描打标项（详情页统计与浏览量、孤立分隔符、主页吸顶帖数、投票/趋势计数、角标兜底） */
  html[data-fs-clean-metrics] [data-fs-clean="metric"],
  html[data-fs-clean-metrics] [data-fs-clean="metric-dot"] {
    display: none !important;
  }
  /* 联动隐藏福滤娃自家流量/粉丝数字装饰（保留水军黄框 .fs-badge 与 [data-fs-action]） */
  html[data-fs-clean-metrics] .fs-velocity,
  html[data-fs-clean-metrics] .fs-insight-trigger,
  html[data-fs-clean-metrics] .fs-views,
  html[data-fs-clean-metrics] .fs-multiple,
  html[data-fs-clean-metrics] .fs-tier,
  html[data-fs-clean-metrics] .fs-profile-line,
  html[data-fs-clean-metrics] .fs-hovercard,
  html[data-fs-clean-metrics] .fs-post-insight {
    display: none !important;
  }
`;

function textOf(el: Element | null): string {
  return (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** 2026-12 x-web 的 Tab 内部同时有 aria-hidden="true" 的等宽占位 span 与可见文案 span，取文案时跳过占位节点。 */
function visibleTextOf(el: Element | null): string {
  if (!el) return '';
  if (!el.querySelector('[aria-hidden="true"]')) return textOf(el);
  const parts: string[] = [];
  const walk = (node: Node): void => {
    if (node.nodeType === 3) {
      if (node.textContent) parts.push(node.textContent);
      return;
    }
    if (node.nodeType === 1) {
      const elem = node as Element;
      if (elem.getAttribute('aria-hidden') === 'true') return;
      for (const child of elem.childNodes) walk(child);
    }
  };
  walk(el);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

export function isForYouTab(el: Element): boolean {
  return el.getAttribute('role') === 'tab' && FOR_YOU.includes(visibleTextOf(el));
}

export function isFollowingTab(el: Element): boolean {
  return el.getAttribute('role') === 'tab' && FOLLOWING.includes(visibleTextOf(el));
}

export function isWhoToFollowHeading(el: Element): boolean {
  return WHO_TO_FOLLOW.includes(textOf(el));
}

export function isTrendHeading(el: Element): boolean {
  return TRENDS_HEADINGS.has(textOf(el));
}

function headingLevel(el: Element): number {
  const ariaLevel = Number.parseInt(el.getAttribute('aria-level') ?? '', 10);
  if (ariaLevel >= 1 && ariaLevel <= 6) return ariaLevel;
  const match = /^H([1-6])$/.exec(el.tagName);
  return match ? Number(match[1]) : 2;
}

function isSingleSidebarCard(
  node: Element,
  heading: Element,
  isOwnHeading: (el: Element) => boolean,
  prefixes: readonly string[],
): boolean {
  if (
    node.matches('article, main, nav, header, footer') ||
    node.querySelector('article, main, nav, header, footer')
  ) {
    return false;
  }
  // 侧栏搜索框、筛选单选组、Premium 引导和页脚链接绝不会出现在趋势或推荐关注卡片内：见到即停止上溯
  if (node.matches(SIDEBAR_NON_CARD_SELECTOR) || node.querySelector(SIDEBAR_NON_CARD_SELECTOR)) {
    return false;
  }
  for (const landmark of node.querySelectorAll('section, aside')) {
    if (landmark.tagName === 'ASIDE') {
      if (!landmark.contains(heading)) return false;
      continue;
    }
    if (!landmark.contains(heading)) {
      // 2026-12-31 x-web：「有什么新鲜事」外层 <section> 内嵌套子 <section>（如「当前趋势」），
      // 仅当外层本身是独立趋势 <section> 且内部子 <section> 不含其他模块标题时允许整块归为单张趋势卡。
      if (
        !(
          node.matches('section') &&
          isOwnHeading === isTrendHeading &&
          ![...landmark.querySelectorAll(SIDEBAR_HEADING_SELECTOR)].some(
            (h) => isWhoToFollowHeading(h) || (!isTrendHeading(h) && headingLevel(h) <= 2),
          )
        )
      ) {
        return false;
      }
    }
  }
  const headings = [
    ...(node.matches(SIDEBAR_HEADING_SELECTOR) ? [node] : []),
    ...node.querySelectorAll(SIDEBAR_HEADING_SELECTOR),
  ];
  const ownHeadings = headings.filter(isOwnHeading);
  if (ownHeadings.length === 0) return false;
  // 仅允许独立 <section> 卡片内出现更深层级（h3+）且非其它模块标题的子 heading，防止吞掉同级 #live-card / #wtf-card
  const allowNestedSubheadings = node.matches('section');
  const minSubLevel = Math.max(3, ...ownHeadings.map((h) => headingLevel(h) + 1));
  if (
    !headings.every(
      (h) =>
        isOwnHeading(h) ||
        (allowNestedSubheadings &&
          !isWhoToFollowHeading(h) &&
          !isTrendHeading(h) &&
          headingLevel(h) >= minSubLevel),
    )
  ) {
    return false;
  }
  const text = textOf(node);
  return prefixes.some((prefix) => text.startsWith(prefix));
}

const SIDEBAR_FALLBACK_SELECTOR = 'aside, [role="complementary"]';

function climbSidebarCard(
  heading: Element,
  isOwnHeading: (el: Element) => boolean,
  prefixes: readonly string[],
): Element | null {
  const column = heading.closest('[data-testid="sidebarColumn"]');
  if (!column && !heading.closest(SIDEBAR_FALLBACK_SELECTOR)) return null;
  let node: Element | null = heading;
  let best: Element | null = null;
  while (node && (column ? node !== column : Boolean(node.closest(SIDEBAR_FALLBACK_SELECTOR)))) {
    if (!isSingleSidebarCard(node, heading, isOwnHeading, prefixes)) break;
    best = node;
    node = node.parentElement;
  }
  return best && best !== heading ? best : null;
}

/**
 * 「推荐关注 / 你可能喜欢」标题所属的模块卡片：从标题上溯到「只含这一类标题且不含搜索框/其它模块」的最大容器。
 *
 * 兼容旧版 [data-testid="sidebarColumn"] 与新版右侧栏 <aside> / [role="complementary"]
 * （无论单模块独立容器还是整栏共用单个外层容器），防止把顶部搜索框或相邻模块连坐隐藏。
 */
export function whoToFollowCard(heading: Element): Element | null {
  return climbSidebarCard(heading, isWhoToFollowHeading, WHO_TO_FOLLOW);
}

/** 「有什么新鲜事 / 当前趋势 / 今日新闻」标题所属的侧栏模块卡片，不连坐共用侧栏内的搜索框或其它模块。 */
export function trendsCard(heading: Element): Element | null {
  const column = heading.closest('[data-testid="sidebarColumn"]');
  if (!column && !heading.closest(SIDEBAR_FALLBACK_SELECTOR)) return null;
  const section = heading.closest('section[role="region"]') ?? heading.closest('section');
  if (
    section &&
    (column ? column.contains(section) : Boolean(section.closest(SIDEBAR_FALLBACK_SELECTOR))) &&
    isSingleSidebarCard(section, heading, isTrendHeading, TRENDS_PREFIXES)
  ) {
    return section;
  }
  return climbSidebarCard(heading, isTrendHeading, TRENDS_PREFIXES);
}

/** 从侧栏里的一个节点上溯到它所属的模块根（[data-testid="sidebarColumn"] 的直接子级）。 */
export function moduleRoot(el: Element): Element | null {
  const column = el.closest('[data-testid="sidebarColumn"]');
  if (!column) return null;
  let node: Element = el;
  while (node.parentElement && node.parentElement !== column) node = node.parentElement;
  return node.parentElement === column ? node : null;
}

/** 详情页 URL 里的主帖 id（/user/status/123、/i/web/status/123 都算）；其它页面为 null。 */
export function focalStatusId(pathname: string = location.pathname): string | null {
  return STATUS_ID.exec(pathname)?.[1] ?? null;
}

function statusIdOf(href: string): string | null {
  return STATUS_ID.exec(href)?.[1] ?? null;
}

function isQuoted(element: Element, article: Element): boolean {
  for (let node: Element | null = element; node && node !== article; node = node.parentElement) {
    if (node.tagName === 'ARTICLE') return true;
    if (node.matches(QUOTE_CARD_SELECTOR) && node.querySelector(tweetSelectors.statusLink))
      return true;
  }
  return false;
}

function isEmbeddedOrBodyNode(element: Element, article: Element): boolean {
  if (isQuoted(element, article)) return true;
  for (let node: Element | null = element; node && node !== article; node = node.parentElement) {
    if (
      node.matches(
        `${tweetSelectors.text}, [data-testid="card.wrapper"], [data-testid="birdwatch-pivot"], [role="link"], [role="radiogroup"], blockquote`,
      )
    ) {
      return true;
    }
  }
  return false;
}

function ownPostIdOf(article: Element): string | null {
  const identityId = extractTweetIdentity(article)?.postId;
  if (identityId) return identityId;
  const ownStatusLinks = [...article.querySelectorAll('a[href*="/status/"]')].filter(
    (link) => !isEmbeddedOrBodyNode(link, article),
  );
  const timestamp = ownStatusLinks.find((link) => link.querySelector('time'));
  const permalink = ownStatusLinks.find((link) =>
    /\/status\/\d+\/?(?:[?#].*)?$/.test(link.getAttribute('href') ?? ''),
  );
  for (const link of [timestamp, permalink, ...ownStatusLinks]) {
    const id = link ? statusIdOf(link.getAttribute('href') ?? '') : null;
    if (id) return id;
  }
  for (const link of article.querySelectorAll(
    '[data-engagement-action="reply"] a[href*="in_reply_to="]',
  )) {
    if (isEmbeddedOrBodyNode(link, article)) continue;
    const id = IN_REPLY_TO_ID.exec(link.getAttribute('href') ?? '')?.[1] ?? null;
    if (id) return id;
  }
  return null;
}

function articleAuthorHandle(article: Element): string | null {
  const identityHandle = extractTweetIdentity(article)?.author.handle;
  if (identityHandle) return identityHandle.toLowerCase();
  const legacyLink = article.querySelector<HTMLAnchorElement>(
    '[data-testid="User-Name"] a[href^="/"]',
  );
  const handle = legacyLink ? extractHandleFromPath(legacyLink.getAttribute('href') ?? '') : null;
  return handle ? handle.toLowerCase() : null;
}

/**
 * 这条推文是不是 URL 指向的主帖。
 *
 * 不能靠「详情页第一条 article 就是主帖」：X 会先渲染置顶推文、父帖、广告或其它
 * article，主帖未必排在第一；按顺序猜会把主帖当回复压暗或当广告藏掉。
 * 这里认推文自己带的状态链接 id（及新版无时间戳链接时的回复动作 in_reply_to id）。
 * 默认引用卡片里指向主帖的链接也算（宁可少淡化一条回复）；推广帖豁免传 includeQuoted=false。
 */
export function isFocalTweet(
  article: Element,
  focalId: string | null = focalStatusId(),
  options?: { includeQuoted?: boolean },
): boolean {
  if (!focalId) return false;
  if (ownPostIdOf(article) === focalId) return true;
  const includeQuoted = options?.includeQuoted ?? true;
  if (!includeQuoted) return false;
  for (const link of article.querySelectorAll('a[href*="/status/"]')) {
    if (statusIdOf(link.getAttribute('href') ?? '') === focalId) return true;
  }
  return false;
}

/**
 * 只对评论区（详情页）里蓝标作者、正文很短的回复降透明度。
 * 主帖由 isFocalTweet 按 status id 认，不靠 DOM 顺序；不是推文的 <article> 不碰。
 * 没有正文（纯媒体/纯转发）也不动。
 */
export function isThinPremiumReply(
  article: Element,
  focalId: string | null = focalStatusId(),
): boolean {
  if (!article.matches(tweetSelectors.article)) return false;
  if (isFocalTweet(article, focalId)) return false;
  const name = findTweetAuthorArea(article);
  const texts = findTweetOwnTextElements(article);
  if (!name || texts.length === 0) return false;
  if (!name.querySelector(tweetSelectors.verifiedBadge)) return false;
  const combined = texts
    .map((el) => textOf(el))
    .filter(Boolean)
    .join(' ');
  return combined.length < PREMIUM_REPLY_MAX_CHARS;
}

/**
 * 这条推文是不是标着「广告 / 推广」的付费帖。
 *
 * 兼容旧版作者名那一行非链接的「推广 / Promoted」<span> 与 2026-12-20 x-web 头部右侧的
 * `<a id="...-promoted">广告 / Ad</a>` 角标：昵称、正文、链接卡片里出现同样的字不算。
 * 不要改用 X 自己的容器标记（例如 placementTracking）来判断，那个标记连推文里的视频/GIF
 * 播放器一起包着，隐藏它会在时间线上留下空白媒体框。
 */
export function isPromotedArticle(article: Element): boolean {
  if (
    !article.querySelector(
      '[data-testid="User-Name"], .x-middot-group, [data-anchor-to-hovered-child]',
    ) &&
    !article.matches(tweetSelectors.article)
  ) {
    return false;
  }
  for (const link of article.querySelectorAll('a[id$="-promoted"]')) {
    if (link.closest('[data-testid="User-Name"]')) continue;
    if (isEmbeddedOrBodyNode(link, article)) continue;
    if (link.closest(`[role="menu"], ${menuSelectors.dropdown}, button, [role="button"]`)) continue;
    if (PROMOTED_LABELS.has(textOf(link))) return true;
  }
  for (const el of article.querySelectorAll('span')) {
    if (el.childElementCount > 0) continue;
    if (!PROMOTED_LABELS.has(textOf(el))) continue;
    if (el.closest('[data-testid="User-Name"]')) continue;
    if (isEmbeddedOrBodyNode(el, article)) continue;
    // 下拉菜单里的「推广 / 推广此帖」是操作文案，不是帖子的推广标签
    if (el.closest(`[role="menu"], ${menuSelectors.dropdown}`)) continue;
    // 话题、提及、正文里的链接都是 <a>；作者自己的「推广」按钮是 button，都不是广告标签
    if (el.closest('a, button, [role="button"]')) continue;
    return true;
  }
  return false;
}

/**
 * 帖子右上角的「推广」按钮（X 给作者本人看的 Promote 入口，点了进广告投放）。
 *
 * 兼容旧版纯文案 button/[role="button"] 与 2026-12-31 x-web 的 `<a href=".../quick_promote_web/...">推广</a>`。
 * 正文、引用卡片、下拉菜单里出现同样的字样不算——那要么是用户写的内容，要么是 X 的菜单项。
 */
export function isPromoteButton(el: Element): boolean {
  const isPromoteLink = el.matches('a[href*="/quick_promote_web"]');
  if (!isPromoteLink && !el.matches('button, [role="button"]')) return false;
  if (!PROMOTE_BUTTON_LABELS.has(textOf(el))) return false;
  const article = el.closest('article');
  if (article && isQuoted(el, article)) return false;
  if (
    el.closest(
      `${tweetSelectors.text}, [data-testid="card.wrapper"], [role="menu"], ${menuSelectors.dropdown}`,
    )
  ) {
    return false;
  }
  return true;
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CLEAN_UI_CSS;
  document.documentElement.appendChild(style);
}

function clearMarks(): void {
  for (const el of document.querySelectorAll(`[${MARK_ATTR}]`)) el.removeAttribute(MARK_ATTR);
}

function applyFlags(next: UiSettings): void {
  const root = document.documentElement;
  const on = next.cleanUi;
  root.toggleAttribute('data-fs-clean-font', on && next.systemFont);
  root.toggleAttribute('data-fs-clean-promoted', on && next.hidePromoted);
  root.toggleAttribute('data-fs-clean-promote-btn', on && next.hidePromoteButton);
  root.toggleAttribute('data-fs-clean-grok', on && next.hideGrok);
  root.toggleAttribute('data-fs-clean-foryou', on && next.hideForYou);
  root.toggleAttribute('data-fs-clean-trends', on && next.hideTrends);
  root.toggleAttribute('data-fs-clean-follow', on && next.hideWhoToFollow);
  root.toggleAttribute('data-fs-clean-premium', on && next.dimPremiumReplies);
  root.toggleAttribute('data-fs-clean-metrics', on && next.hideMetrics);
  root.toggleAttribute('data-fs-clean-wide', on && next.wideTimeline);
}

function mark(el: Element | null, kind: string, tracker?: Set<Element>): void {
  if (!el) return;
  tracker?.add(el);
  if (el.getAttribute(MARK_ATTR) !== kind) {
    el.setAttribute(MARK_ATTR, kind);
  }
}

function queryAllIn(root: ParentNode, selector: string): Element[] {
  const result: Element[] = [];
  if (root instanceof Element && root.matches(selector)) {
    result.push(root);
  }
  for (const el of root.querySelectorAll(selector)) {
    result.push(el);
  }
  return result;
}

function outermostArticle(el: Element): Element | null {
  let current = el.closest('article');
  if (!current) return null;
  let parent = current.parentElement?.closest('article') ?? null;
  while (parent) {
    current = parent;
    parent = current.parentElement?.closest('article') ?? null;
  }
  return current;
}

function normalizeDirtyRoot(node: Node): Element | null {
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
  if (!el || !el.isConnected) return null;
  if (el.id === STYLE_ID) return null;
  const article = outermostArticle(el);
  if (article) return article;
  const modal = el.closest('[aria-modal="true"]');
  if (modal) return modal;
  const navHost = el.closest(NAV_BADGE_HOST_SELECTOR);
  if (navHost) return navHost;
  const followLink = el.closest(FOLLOW_METRIC_LINK_SELECTOR);
  if (followLink) return followLink;
  return el;
}

function coalesceRoots(roots: Iterable<Element>): Element[] {
  const list = [...roots].filter((el) => el.isConnected);
  if (list.length <= 1) return list;
  return list.filter(
    (candidate) => !list.some((other) => other !== candidate && other.contains(candidate)),
  );
}

function pruneStaleMarksIn(root: Element, keep: ReadonlySet<Element>): void {
  if (root.hasAttribute(MARK_ATTR) && !keep.has(root)) {
    root.removeAttribute(MARK_ATTR);
  }
  for (const el of root.querySelectorAll(`[${MARK_ATTR}]`)) {
    if (!keep.has(el)) el.removeAttribute(MARK_ATTR);
  }
}

function markMiddotBefore(el: Element, tracker?: Set<Element>): void {
  const directPrev = el.previousElementSibling;
  if (
    directPrev &&
    !directPrev.closest(
      '[data-testid="User-Name"], .x-middot-group, [data-anchor-to-hovered-child]',
    ) &&
    MIDDOT_SEPARATORS.has(textOf(directPrev))
  ) {
    mark(directPrev, 'metric', tracker);
    return;
  }
  const wrapper = el.parentElement;
  const wrapperPrev = wrapper?.previousElementSibling;
  if (
    wrapper &&
    wrapper.children.length === 1 &&
    wrapperPrev &&
    !wrapperPrev.closest(
      '[data-testid="User-Name"], .x-middot-group, [data-anchor-to-hovered-child]',
    ) &&
    MIDDOT_SEPARATORS.has(textOf(wrapperPrev))
  ) {
    mark(wrapperPrev, 'metric', tracker);
  }
}

function markMiddotAfter(el: Element, tracker?: Set<Element>): void {
  const next = el.nextElementSibling;
  if (next && MIDDOT_SEPARATORS.has(textOf(next))) mark(next, 'metric', tracker);
}

function directSlotInGroup(el: Element, group: Element): Element {
  let node: Element = el;
  while (node.parentElement && node.parentElement !== group) node = node.parentElement;
  return node;
}

/**
 * 标记推文与图片灯箱内的详情指标、浏览量槽位（豁免正文与引用卡内用户贴出的链接，保留时间戳）。
 */
function markTweetMetrics(root: ParentNode, tracker?: Set<Element>): void {
  for (const container of queryAllIn(root, 'article, [aria-modal="true"]')) {
    const isArticle = container.tagName === 'ARTICLE';
    for (const link of container.querySelectorAll('a[href*="/status/"]')) {
      if (isArticle && isEmbeddedOrBodyNode(link, container)) continue;
      const href = link.getAttribute('href') ?? '';
      const isMetricSubLink = METRIC_STATUS_LINK_RE.test(href);
      // 2026-12 x-web 详情页主帖浏览量链接直接复用主帖 permalink（不含 /analytics、不含 <time>），靠文本精确识别
      const isPlainViewsLink =
        !isMetricSubLink && !link.querySelector('time') && VIEW_COUNT_TEXT_RE.test(textOf(link));
      if (!isMetricSubLink && !isPlainViewsLink) continue;
      const group = link.closest(tweetSelectors.actionGroup);
      if (group) {
        if (/\/analytics(?:[/?#].*)?$/i.test(href)) {
          mark(directSlotInGroup(link, group), 'metric', tracker);
        }
        continue;
      }
      mark(link, 'metric', tracker);
      markMiddotBefore(link, tracker);
    }

    if (!isArticle) continue;
    // 旧版详情页中他人推文的「10K 查看」有时不是 <a> 链接，而是紧跟在时间戳链接后的纯文本槽位
    for (const time of container.querySelectorAll('a[href*="/status/"] time')) {
      const timeLink = time.closest('a[href*="/status/"]');
      if (!timeLink || isEmbeddedOrBodyNode(timeLink, container)) continue;
      let item: Element = timeLink;
      while (
        item.parentElement &&
        item.parentElement !== container &&
        item.parentElement.children.length === 1
      ) {
        item = item.parentElement;
      }
      for (let sib = item.nextElementSibling; sib; sib = sib.nextElementSibling) {
        if (VIEW_COUNT_TEXT_RE.test(textOf(sib))) {
          mark(sib, 'metric', tracker);
          markMiddotBefore(sib, tracker);
        }
      }
    }
  }
}

/**
 * 个人主页与悬停卡的关注/粉丝数兜底标记：只藏纯数字子节点，保留「正在关注 / 关注者」链接可点击。
 */
function markFollowerCounts(root: ParentNode, tracker?: Set<Element>): void {
  for (const link of queryAllIn(root, FOLLOW_METRIC_LINK_SELECTOR)) {
    if (link.closest('nav, [role="tablist"], article')) continue;
    const linkText = textOf(link);
    if (!linkText) continue;
    for (const span of link.querySelectorAll('span')) {
      if (span.childElementCount > 0) continue;
      const value = textOf(span);
      if (!value || value === linkText) continue;
      if (COMPACT_METRIC_NUMBER_RE.test(value)) mark(span, 'metric', tracker);
    }
  }
}

const PROFILE_HEADER_ROOT_SELECTOR =
  '[data-testid="primaryColumn"] > div > div:first-of-type, main > div > div:first-of-type, main > div.sticky, main > div:nth-of-type(-n+3), main > header, header.x-page-header-surface, header[data-page-header]';

/** 个人主页顶部吸顶栏里的发帖总数（如「1,234 帖子」「12.5K posts」），不碰博主名称与返回按钮。 */
function markProfileHeaderPostCount(root: ParentNode, tracker?: Set<Element>): void {
  if (root instanceof Element && root.closest('article, nav, [role="tablist"]')) return;
  const headerRoots = new Set<Element>();
  if (root instanceof Element) {
    const ancestorHeader = root.closest(PROFILE_HEADER_ROOT_SELECTOR);
    if (ancestorHeader) headerRoots.add(root);
  }
  for (const el of queryAllIn(root, PROFILE_HEADER_ROOT_SELECTOR)) {
    headerRoots.add(el);
  }
  for (const headerRoot of headerRoots) {
    for (const el of queryAllIn(headerRoot, 'div, span')) {
      if (el.childElementCount > 0) continue;
      if (el.closest('article, nav, [role="tablist"]')) continue;
      if (POST_COUNT_TEXT_RE.test(textOf(el))) mark(el, 'metric', tracker);
    }
  }
}

/** 左侧主导航与账号切换未读红点/计数胶囊兜底标记：严防误伤 <svg> 图标与「通知」等菜单文字。 */
function markNavNotificationBadges(root: ParentNode, tracker?: Set<Element>): void {
  for (const host of queryAllIn(root, NAV_BADGE_HOST_SELECTOR)) {
    for (const el of host.querySelectorAll('[aria-live], [aria-label]')) {
      if (el.matches('svg') || el.closest('svg') || el.querySelector('svg')) continue;
      const label = el.getAttribute('aria-label') ?? '';
      if (el.hasAttribute('aria-live') || UNREAD_LABEL_RE.test(label)) {
        mark(el, 'metric-dot', tracker);
      }
    }
    for (const svg of host.querySelectorAll('svg')) {
      const parent = svg.parentElement;
      if (!parent) continue;
      for (const sib of parent.children) {
        if (sib === svg || sib.querySelector('svg')) continue;
        const text = textOf(sib);
        if (/^\d+\+?$/.test(text)) {
          mark(sib, 'metric-dot', tracker);
        } else if (
          text === '' &&
          (sib.hasAttribute('aria-label') ||
            sib.getAttribute('role') === 'status' ||
            sib.classList.contains('bg-btn-brand'))
        ) {
          mark(sib, 'metric-dot', tracker);
        }
      }
    }
  }
}

const TREND_METRIC_SCOPE_SELECTOR =
  '[data-testid="trend"], [data-testid="sidebarColumn"], aside, [role="complementary"]';

/** 推文投票百分比/总票数，以及未隐藏趋势时的热度帖数行（保留选项文案、剩余时间与话题名）。 */
function markPollAndTrendMetrics(
  root: ParentNode,
  hideTrends: boolean,
  tracker?: Set<Element>,
): void {
  for (const poll of queryAllIn(root, '[data-testid="cardPoll"], [role="radiogroup"]')) {
    if (!poll.closest('article')) continue;
    if (poll.closest('aside, [data-testid="sidebarColumn"]')) continue;
    for (const el of poll.querySelectorAll('span, div')) {
      if (el.childElementCount > 0) continue;
      const text = textOf(el);
      if (POLL_PERCENT_RE.test(text)) {
        mark(el, 'metric', tracker);
      } else if (POLL_VOTES_ONLY_RE.test(text)) {
        mark(el, 'metric', tracker);
        markMiddotAfter(el, tracker);
      }
    }
    // 新版投票的总票数行可能排在 [role="radiogroup"] 紧邻之后，只看后续兄弟，绝不回扫正文
    if (poll.matches('[role="radiogroup"]')) {
      for (let sib = poll.nextElementSibling; sib; sib = sib.nextElementSibling) {
        if (
          sib.matches(`${tweetSelectors.actionGroup}, ${tweetSelectors.text}`) ||
          sib.querySelector(tweetSelectors.engagementAction)
        ) {
          break;
        }
        for (const el of sib.querySelectorAll('span, div')) {
          if (el.childElementCount > 0) continue;
          if (el.closest(`${tweetSelectors.actionGroup}, a[href*="/status/"]`)) continue;
          if (POLL_VOTES_ONLY_RE.test(textOf(el))) {
            mark(el, 'metric', tracker);
            markMiddotAfter(el, tracker);
          }
        }
      }
    }
  }

  if (!hideTrends) {
    const scopes = new Set<Element>();
    if (root instanceof Element && root.closest(TREND_METRIC_SCOPE_SELECTOR)) {
      scopes.add(root);
    }
    for (const scope of queryAllIn(root, TREND_METRIC_SCOPE_SELECTOR)) {
      scopes.add(scope);
    }
    for (const scope of scopes) {
      if (scope.closest('article, nav')) continue;
      for (const span of queryAllIn(scope, 'span')) {
        if (span.childElementCount > 0) continue;
        if (span.closest('article, nav, form, a[href*="/status/"]')) continue;
        if (POST_COUNT_TEXT_RE.test(textOf(span))) mark(span, 'metric', tracker);
      }
    }
  }
}

function isTabSelected(tab: Element): boolean {
  return (
    tab.getAttribute('aria-selected') === 'true' ||
    (tab.hasAttribute('data-active') && tab.getAttribute('data-active') !== 'false')
  );
}

export function createCleanUi() {
  let settings: UiSettings | null = null;
  let observer: MutationObserver | null = null;
  let observing = false;
  let timer: number | undefined;
  let initialTimer: number | undefined;
  let switchedToFollowing = false;
  let lastSearchLatestKey = '';
  let lastPath = location.pathname;
  let lastSearch = location.search;
  let unsubscribe: (() => void) | null = null;
  let active = false;
  let needsFullScan = true;
  let focalTweetSeen = false;
  let focalMatchedOnPage = false;
  const pendingRoots = new Set<Element>();

  function onMutations(records: MutationRecord[]): void {
    for (const record of records) {
      if (record.addedNodes.length === 0) continue;
      for (const node of record.addedNodes) {
        const root = normalizeDirtyRoot(node);
        if (root) pendingRoots.add(root);
      }
    }
    schedule();
  }

  /**
   * 观察器跟着总开关走：默认关闭时不该常驻监听整页 DOM，设置关掉后也不该继续跑，
   * 所以只在 cleanUi 为 true 时挂上、关掉就断开；start 后第一条设置到达时再决定。
   */
  function syncObserver(on: boolean): void {
    if (on && active) {
      if (observing) return;
      // 懒创建：没打开过界面净化就一个观察器都不建
      observer ??= new MutationObserver(onMutations);
      observer.observe(document.documentElement, { childList: true, subtree: true });
      observing = true;
      return;
    }
    if (!observing) return;
    observer?.disconnect();
    observing = false;
  }

  function scanForYouTabs(tracker?: Set<Element>): void {
    const tabs = [
      ...document.querySelectorAll('#ScrollSnap-List [role="tab"], [role="tablist"] [role="tab"]'),
    ];
    const forYou = tabs.find(isForYouTab) ?? null;
    const following = tabs.find(isFollowingTab) ?? null;
    // 当前选中的 Tab 绝不隐藏：藏掉的是自己正在看的那个，标签栏会像 X 坏了。
    // 停在「为你推荐」时先切到「正在关注」，切过去之后下一轮扫描再隐藏。
    // 只有真正找到并点击了「正在关注」才置位，避免首屏异步加载时错过一次锁定机会。
    if (forYou && isTabSelected(forYou)) {
      if (!switchedToFollowing && following) {
        switchedToFollowing = true;
        (following as HTMLElement).click();
      }
    } else {
      mark(forYou, 'foryou', tracker);
    }
  }

  function scanSearchLatestTab(): void {
    if (location.pathname !== '/search') return;
    const params = new URLSearchParams(location.search);
    if (!params.get('q') || params.has('f')) return;
    const key = `${location.pathname}${location.search}`;
    if (lastSearchLatestKey === key) return;
    const tabs = [...document.querySelectorAll('[role="tablist"] [role="tab"]')];
    const latest = tabs.find(
      (el) => el.getAttribute('role') === 'tab' && LATEST_TAB_LABELS.includes(visibleTextOf(el)),
    );
    if (!latest) return;
    lastSearchLatestKey = key;
    if (!isTabSelected(latest)) {
      (latest as HTMLElement).click();
    }
  }

  function scanScope(root: ParentNode, current: UiSettings, isFull: boolean): void {
    const tracker = isFull ? undefined : new Set<Element>();

    if (current.hideGrok) {
      // 只藏左侧导航里的入口（整行 50px）。全页匹配 a[href="/i/grok"] 会连推文、
      // 引用卡片、下拉菜单里同 href 的链接一起藏掉——那些是用户内容。
      // 导航外层是整个左侧 NAV，不能连坐，所以只标记 <a> 本身。
      for (const link of queryAllIn(root, 'a[href="/i/grok"]')) {
        if (!link.closest('nav')) continue;
        mark(link, 'grok', tracker);
      }
      // 2026-12 x-web 个人主页/首页吸顶顶栏右侧的 Grok 按钮（排除推文正文与菜单）
      for (const button of queryAllIn(root, 'button[aria-label*="Grok" i]')) {
        if (button.closest('article, [role="menu"]')) continue;
        if (
          !button.matches(
            'main > div.sticky button[aria-label*="Grok" i], main > div:nth-of-type(-n+3) button[aria-label*="Grok" i], main > header button[aria-label*="Grok" i], header.x-page-header-surface button[aria-label*="Grok" i], header[data-page-header] button[aria-label*="Grok" i]',
          )
        ) {
          continue;
        }
        mark(button, 'grok', tracker);
      }
      // 右下角独立 Grok 悬浮抽屉入口（旧版 GrokDrawer + 2026-12 x-web xds-dock-window / xds-dock-item；不动聊天/私信窗口）
      for (const drawer of queryAllIn(root, '[data-testid="GrokDrawer"]')) {
        mark(drawer, 'grok', tracker);
      }
      for (const dockNode of queryAllIn(
        root,
        '[data-slot="xds-dock-window"], [data-slot="xds-dock-item"]',
      )) {
        if (
          dockNode.querySelector(
            '[data-slot="xds-dock-launcher"] button[aria-label*="Grok" i], button[aria-label*="Grok" i], a[href="/i/grok"]',
          )
        ) {
          mark(dockNode, 'grok', tracker);
        }
      }
      // 帖子头部及底部动作栏的 Grok 操作按钮（2026-12 X 将时间线曝光量槽位换成了 Grok 按钮）：
      // 旧版挂 aria-label="Grok 操作"/"Grok actions"，新版挂 aria-label="解释这个帖子"。
      // 正文、引用卡片和下拉菜单里的同名字样不碰；动作栏内优先藏独生槽位，避免留下空白洞。
      for (const article of queryAllIn(root, tweetSelectors.article)) {
        const actionGroup = findTweetActionGroup(article);
        for (const button of article.querySelectorAll('button[aria-label]')) {
          const label = button.getAttribute('aria-label') ?? '';
          if (!/grok/i.test(label) && !GROK_POST_LABELS.has(label)) continue;
          if (isQuoted(button, article)) continue;
          if (
            button.closest(
              `${tweetSelectors.text}, [data-testid="card.wrapper"], [role="menu"], ${menuSelectors.dropdown}`,
            )
          ) {
            continue;
          }
          if (actionGroup && actionGroup.contains(button)) {
            const slot = directSlotInGroup(button, actionGroup);
            const interactiveCount = slot.querySelectorAll('button, a, [role="button"]').length;
            mark(interactiveCount === 1 ? slot : button, 'grok', tracker);
          } else {
            mark(button, 'grok', tracker);
          }
        }
      }
    }

    if (current.hideTrends) {
      // 设置文案是「隐藏右侧栏的趋势模块」，就只动侧栏：探索页主栏也有一模一样的
      // [data-testid="trend"]，跟着 section[role=region] 上溯会把主页内容整块藏掉。
      const sidebar = document.querySelector('[data-testid="sidebarColumn"]');
      if (sidebar) {
        const trendsInRoot = queryAllIn(root, '[data-testid="trend"]').filter((el) =>
          sidebar.contains(el),
        );
        if (trendsInRoot.length > 0) {
          for (const trend of trendsInRoot) {
            mark(trend.closest('section[role="region"]') ?? trend.parentElement, 'trends', tracker);
          }
        } else if (sidebar.querySelector('[data-testid="trend"]') === null) {
          for (const heading of queryAllIn(root, SIDEBAR_HEADING_SELECTOR)) {
            if (!sidebar.contains(heading) || !isTrendHeading(heading)) continue;
            mark(trendsCard(heading), 'trends', tracker);
          }
        }
      } else {
        for (const heading of queryAllIn(root, SIDEBAR_HEADING_SELECTOR)) {
          if (
            !heading.closest(SIDEBAR_FALLBACK_SELECTOR) ||
            !isTrendHeading(heading) ||
            heading.closest('[data-testid="primaryColumn"], main, article')
          ) {
            continue;
          }
          mark(trendsCard(heading), 'trends', tracker);
        }
      }
    }

    if (current.hideWhoToFollow) {
      const sidebar = document.querySelector('[data-testid="sidebarColumn"]');
      for (const heading of queryAllIn(root, SIDEBAR_HEADING_SELECTOR)) {
        const inSidebar = sidebar
          ? sidebar.contains(heading)
          : Boolean(heading.closest(SIDEBAR_FALLBACK_SELECTOR));
        if (
          !inSidebar ||
          !isWhoToFollowHeading(heading) ||
          heading.closest('[data-testid="primaryColumn"], main, article')
        ) {
          continue;
        }
        mark(whoToFollowCard(heading), 'follow', tracker);
      }
    }

    if (current.hidePromoted) {
      // 详情页的主帖是用户自己点进来的，藏掉等于把整页清空：优先按 URL 的 status id
      // 认主帖（兼容前面渲染了父帖、置顶帖或广告的线程详情页）；若旧版推广主帖完全不带
      // 本帖状态 id，排除已知属于其它 id 的推文后优先匹配 URL 作者 handle 的推文豁免。
      const focalId = focalStatusId();
      const articles = queryAllIn(root, 'article');
      if (articles.length > 0) {
        if (focalId === null) {
          for (const article of articles) {
            if (isPromotedArticle(article)) mark(article, 'promoted', tracker);
          }
        } else {
          const isOwnFocal = (article: Element) =>
            isFocalTweet(article, focalId, { includeQuoted: false });
          const rootHasFocal = articles.some(isOwnFocal);
          if (rootHasFocal) focalMatchedOnPage = true;
          if (focalMatchedOnPage) {
            for (const article of articles) {
              if (isOwnFocal(article)) continue;
              if (isPromotedArticle(article)) mark(article, 'promoted', tracker);
            }
          } else {
            const allArticles = isFull ? articles : [...document.querySelectorAll('article')];
            const focalHandle = extractHandleFromPath(location.pathname);
            const hasMatchedFocal = allArticles.some(isOwnFocal);
            if (hasMatchedFocal) focalMatchedOnPage = true;
            let fallbackFocal: Element | null = null;
            if (!hasMatchedFocal) {
              const statusless = allArticles.filter((article) => ownPostIdOf(article) === null);
              const tweetCandidates = statusless.filter(
                (article) =>
                  article.matches(tweetSelectors.article) ||
                  Boolean(
                    article.querySelector(
                      '[data-testid="User-Name"], .x-middot-group, [data-anchor-to-hovered-child]',
                    ),
                  ),
              );
              const pool = tweetCandidates.length > 0 ? tweetCandidates : statusless;
              fallbackFocal =
                (focalHandle
                  ? pool.find((article) => articleAuthorHandle(article) === focalHandle)
                  : undefined) ??
                pool[0] ??
                null;
            }
            for (const article of articles) {
              if (hasMatchedFocal ? isOwnFocal(article) : article === fallbackFocal) continue;
              if (isPromotedArticle(article)) mark(article, 'promoted', tracker);
            }
          }
        }
      }
    }

    if (current.hidePromoteButton) {
      // 按钮挂在帖子头部右侧，和 Grok、浏览速度同一行；只藏按钮本身。
      // 兼容旧版 button/[role="button"] 与 2026-12-31 x-web `<a href=".../quick_promote_web/...">推广</a>`。
      for (const article of queryAllIn(root, tweetSelectors.article)) {
        for (const el of article.querySelectorAll(
          'button, [role="button"], a[href*="/quick_promote_web"]',
        )) {
          if (isPromoteButton(el)) mark(el, 'promote-btn', tracker);
        }
      }
    }

    if (current.dimPremiumReplies) {
      const focalId = focalStatusId();
      // 只在详情页淡化回复：主帖是用户自己点进来的，不能压暗
      if (focalId) {
        const tweets = queryAllIn(root, tweetSelectors.article);
        if (tweets.length > 0) {
          // 认不出主帖（比如 X 没给时间戳挂状态链接）就整页不淡化：
          // 宁可不生效，也不能靠顺序猜、把主帖当回复一起压暗。
          const justFoundFocal =
            !focalTweetSeen && tweets.some((article) => isFocalTweet(article, focalId));
          if (justFoundFocal) focalTweetSeen = true;
          if (focalTweetSeen) {
            // 主帖刚晚到时补扫一次页面已渲染的回复；之后增量只扫本次新增/变动的推文
            const targetTweets =
              justFoundFocal && !isFull
                ? [...document.querySelectorAll(tweetSelectors.article)]
                : tweets;
            for (const article of targetTweets) {
              if (article.getAttribute(MARK_ATTR) === 'promoted') continue;
              if (isThinPremiumReply(article, focalId)) mark(article, 'premium', tracker);
            }
          }
        }
      }
    }

    if (current.hideMetrics) {
      markTweetMetrics(root, tracker);
      markFollowerCounts(root, tracker);
      markProfileHeaderPostCount(root, tracker);
      markNavNotificationBadges(root, tracker);
      markPollAndTrendMetrics(root, current.hideTrends, tracker);
    }

    if (tracker && root instanceof Element) {
      pruneStaleMarksIn(root, tracker);
    }
  }

  function scan(): void {
    timer = undefined;
    if (!settings?.cleanUi) {
      // 总开关关闭：没有观察的必要，顺手断开
      syncObserver(false);
      pendingRoots.clear();
      needsFullScan = true;
      focalTweetSeen = false;
      focalMatchedOnPage = false;
      clearMarks();
      clearSearchFoldBar();
      return;
    }
    syncObserver(true);
    // 换了页面（SPA 路由）就重新给「为你推荐」一次自动切换的机会并全量重评
    if (location.pathname !== lastPath || location.search !== lastSearch) {
      lastPath = location.pathname;
      lastSearch = location.search;
      switchedToFollowing = false;
      lastSearchLatestKey = '';
      focalTweetSeen = false;
      focalMatchedOnPage = false;
      needsFullScan = true;
    }
    ensureStyle();

    if (needsFullScan) {
      needsFullScan = false;
      pendingRoots.clear();
      focalTweetSeen = false;
      focalMatchedOnPage = false;
      clearMarks();
      if (settings.hideForYou) scanForYouTabs();
      if (settings.searchDefaultLatest) scanSearchLatestTab();
      scanScope(document, settings, true);
      updateSearchFoldBar();
      return;
    }

    // 增量扫描：不调用 clearMarks()，仅针对 MutationObserver 新增/变更子树重评
    const roots = coalesceRoots(pendingRoots);
    pendingRoots.clear();
    if (settings.hideForYou) {
      const hasTabChange = roots.some(
        (root) =>
          root.matches('#ScrollSnap-List, [role="tablist"], [role="tab"]') ||
          Boolean(root.closest('#ScrollSnap-List, [role="tablist"]')) ||
          Boolean(root.querySelector('[role="tab"]')),
      );
      if (hasTabChange || document.querySelector(`[${MARK_ATTR}="foryou"]`) === null) {
        scanForYouTabs();
      }
    }
    for (const root of roots) {
      scanScope(root, settings, false);
    }
    if (settings.searchDefaultLatest) scanSearchLatestTab();
    updateSearchFoldBar();
  }

  function schedule(): void {
    // 固定节奏，不跟着每次 mutation 重置：X 播放视频、输入时 DOM 一直在变，
    // 每来一次改动就 clearTimeout 会把 scan 无限往后推，用户改了设置像没生效。
    // 已经排队就等它跑完（最多 SCAN_DEBOUNCE_MS 一轮），不做尾随重置。
    if (timer !== undefined) return;
    timer = window.setTimeout(scan, SCAN_DEBOUNCE_MS);
  }

  function apply(next: UiSettings): void {
    // stop 之后到达的异步结果不能再改页面
    if (!active) return;
    settings = next;
    needsFullScan = true;
    pendingRoots.clear();
    applyFlags(next);
    syncObserver(next.cleanUi);
    if (next.cleanUi) ensureStyle();
    schedule();
  }

  function start(): void {
    active = true;
    needsFullScan = true;
    // 先不观察：等设置读回来、确认总开关打开再挂，默认关闭时别常驻监听整页
    void getUiSettings().then(apply);
    unsubscribe = subscribeUiSettings(apply);
    // X 首屏渲染比 content script 晚，补一次全量首屏扫描
    initialTimer = window.setTimeout(() => {
      needsFullScan = true;
      schedule();
    }, 1500);
  }

  function stop(): void {
    active = false;
    syncObserver(false);
    observer = null;
    unsubscribe?.();
    unsubscribe = null;
    window.clearTimeout(timer);
    window.clearTimeout(initialTimer);
    clearSearchFoldBar();
    timer = undefined;
    initialTimer = undefined;
    pendingRoots.clear();
    needsFullScan = true;
    focalTweetSeen = false;
    focalMatchedOnPage = false;
    // 置空后，万一还有排队的 scan 也只会清标记，不会重新注入
    settings = null;
    document.getElementById(STYLE_ID)?.remove();
    for (const flag of [
      'data-fs-clean-font',
      'data-fs-clean-promoted',
      'data-fs-clean-promote-btn',
      'data-fs-clean-grok',
      'data-fs-clean-foryou',
      'data-fs-clean-trends',
      'data-fs-clean-follow',
      'data-fs-clean-premium',
      'data-fs-clean-metrics',
      'data-fs-clean-wide',
    ]) {
      document.documentElement.removeAttribute(flag);
    }
    clearMarks();
  }

  return { start, stop };
}

export type CleanUi = ReturnType<typeof createCleanUi>;
