/**
 * 在 X 的分享菜单顶部注入：
 * - 预览代理链接（「复制 fixupx / fxtwitter / vxtwitter 链接」，按住 Alt/Option 在 FxEmbed 下追加翻译后缀）
 * - 「复制为 Markdown」
 * - 详情页主推文的「复制帖子与评论」
 *
 * 流程：捕获分享按钮的点击 → 记下所在推文 → 1.5 秒内出现的 Dropdown / XDS 菜单视为它的分享菜单
 * → 复制 X 原生菜单项的节点结构（沿用 X 的样式类，不复制 React 事件）并换掉图标和文字。
 * ... 菜单（caret）也用 Dropdown，但不是由分享按钮触发，所以不会被注入。
 *
 * 所有文字走 textContent，图标是写死的填充型 SVG path，不拼接任何页面数据进 HTML。
 */
import {
  extractFeedItem,
  extractTweetIdentity,
  extractTweetTime,
  findTweetActionGroup,
  KNOWN_ACTION_TEST_IDS,
  menuSelectors,
  tweetSelectors,
} from '@feedsieve/x-adapter';
import { ACTION_SLOT_ATTR } from '../content/action-slot';
import type { ContentPageTheme } from '../content/tone-tokens';
import type { UiLanguage } from '../platform/i18n';
import type { TweetShotController, TweetShotControllerFactory } from '../screenshot/preview-ui';
import type { TweetShotOpenOptions } from '../screenshot/types';
import { threadToMarkdown, tweetToMarkdown, type MarkdownTweet } from './markdown';
import { DEFAULT_SHARE_SETTINGS } from './share-settings';
import { buildTweetUrl, supportsFxEmbedExtras, type SharePreviewProvider } from './tweet-link';

export const SHARE_ITEM_ATTRIBUTE = 'data-fs-share-item';
export const TOAST_CLASS = 'fs-toast';
const MENU_WAIT_MS = 1_500;
const MAX_REPLIES = 100;
const SVG_NS = 'http://www.w3.org/2000/svg';
/**
 * 我们自己注入的动作栏格子：AI 检测和手动拉黑都带 data-fs-action，热帖胶囊是 .fs-velocity，
 * 恢复的曝光量是 .fs-views。这些按钮没有 X 的 data-testid，不排除的话会被当成分享按钮。
 */
const OWN_ACTION_SELECTOR = `[${ACTION_SLOT_ATTR}], [data-fs-manual-action], [data-fs-views], .fs-views, .fs-velocity, .fs-insight-trigger`;
const TWITTER_EPOCH = 1288834974657n;

function snowflakeTimeOf(postId: string | undefined): number | undefined {
  if (!postId || !/^\d{1,20}$/.test(postId)) return undefined;
  const ms = Number((BigInt(postId) >> 22n) + TWITTER_EPOCH);
  return ms > Number(TWITTER_EPOCH) ? ms : undefined;
}
/** 预览外链卡片图标（24×24 单 path 填充矢量，与 X 原生链条图标区分）。 */
const PREVIEW_LINK_ICON =
  'M5 5h6v2H6v11h11v-5h2v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm8-1h7v7h-2V7.41l-6.29 6.3-1.42-1.42L16.59 6H13V4z';
/** Markdown 标志（M↓）。 */
const MARKDOWN_ICON =
  'M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm2 3v8h2v-5l2 3 2-3v5h2V8H9.5L8 10.5 6.5 8H5zm11 0v4h-2l3 4 3-4h-2V8h-2z';
/** 推文截图相机图标（24×24 单 path 填充矢量，内外环反向绕向兼容 nonzero/evenodd）。 */
const SCREENSHOT_ICON =
  'M9 4h6l1.5 2H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3.5L9 4zM12 9a4 4 0 1 0 0 8 4 4 0 1 0 0-8zM12 11a2 2 0 1 1 0 4 2 2 0 1 1 0-4z';
/** 对话气泡。 */
const THREAD_ICON =
  'M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4v-4H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm1 2v9h1.5v2l2.5-2h10V6H5zm2 2h10v1.5H7V8zm0 3h7v1.5H7V11z';

/** 下载图标（24×24 填充矢量）。 */
const DOWNLOAD_ICON = 'M11 3h2v9.17l3.59-3.58L18 10l-6 6-6-6 1.41-1.41L11 12.17V3zM5 18h14v2H5v-2z';
/** 串推阅读文档图标（24×24 填充矢量）。 */
const UNROLL_ICON =
  'M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm0 2v14h12V5H6zm2 3h8v2H8V8zm0 4h8v2H8v-2zm0 4h5v2H8v-2z';
/** 翻译图标（24×24 填充矢量）。 */
const TRANSLATE_ICON =
  'M12.87 15.07l-2.54-2.51.03-.03A17.52 17.52 0 0 0 14.07 6H17V4h-7V2H8v2H1v2h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z';

export const SHARE_MENU_ICONS = {
  download: DOWNLOAD_ICON,
  unroll: UNROLL_ICON,
  translate: TRANSLATE_ICON,
} as const;

export interface ShareMenuExtraItem {
  label: string;
  icon: string;
  onSelect: (article: Element, anchor: HTMLElement | null, event: MouseEvent) => void;
}

const SHARE_ARIA_LABEL_RE =
  /^(?:share(?:\s+(?:this\s+)?post)?|分享(?:此|该)?(?:帖子)?|共有|partager|compartir)$/i;
/** 2026-12 X 开启 responsive_web_grok_replaces_view_count_enabled 后，动作栏出现无 data-testid 的 Grok 按钮；同时排除其它明确非分享动作按钮。 */
const NON_SHARE_ACTION_LABEL_RE =
  /grok|解释这个帖子|explain this post|\brepost\b|\bretweet\b|转贴|转发|\bbookmark\b|书签|\blike\b|喜欢|\breply\b|回复|次曝光|查看帖子数据|\bviews?\b|analytics/i;
const POINTER_DEDUP_MS = 800;

/** 动作栏里没有 data-testid 的按钮就是分享按钮（见 KNOWN_ACTION_TEST_IDS）。 */
export function isShareButton(button: Element): boolean {
  const article = button.closest('article');
  const group =
    button.closest(tweetSelectors.actionGroup) ?? (article ? findTweetActionGroup(article) : null);
  if (!group || !group.contains(button)) return false;
  // 我们自己注入的按钮同样没有 X 的 data-testid：不先排除，点「AI 检查」「拉黑」「曝光量」
  // 也会去等分享菜单，把自定义项塞进随后出现的任意 Dropdown。
  if (button.closest(OWN_ACTION_SELECTOR)) return false;
  if (button.matches('a[href*="/analytics"]') || button.closest('a[href*="/analytics"]')) {
    return false;
  }
  const label = button.getAttribute('aria-label')?.trim() ?? '';
  if (label && NON_SHARE_ACTION_LABEL_RE.test(label)) return false;
  const engagement = button.closest(tweetSelectors.engagementAction);
  if (engagement) return engagement.getAttribute('data-engagement-action') === 'share';
  // 新版 analytics / generic 等没有 share 标记，但若 XDS 去掉了 data-engagement-action="share"，
  // 允许带 xds-menu-trigger 或 aria-haspopup="menu" + 明确分享 aria-label 的按钮作为安全兜底。
  if (group.querySelector(tweetSelectors.engagementAction)) {
    const isMenuTrigger =
      button.matches('[data-slot="xds-menu-trigger"]') ||
      button.getAttribute('aria-haspopup') === 'menu';
    return isMenuTrigger && SHARE_ARIA_LABEL_RE.test(label);
  }
  const testId = button.getAttribute('data-testid');
  return !testId || !(KNOWN_ACTION_TEST_IDS as readonly string[]).includes(testId);
}

function readTweet(article: Element): MarkdownTweet | null {
  const item = extractFeedItem(article);
  if (!item) return null;
  const createdAt = extractTweetTime(article) ?? snowflakeTimeOf(item.postId);
  return {
    handle: item.author.handle,
    ...(item.author.displayName ? { displayName: item.author.displayName } : {}),
    ...(item.postId ? { postId: item.postId } : {}),
    text: item.text,
    ...(createdAt !== undefined ? { createdAt } : {}),
  };
}

/** 当前是这条推文的详情页：URL 里的 status id 等于它的 postId。 */
function isFocalTweet(article: Element): boolean {
  const postId = extractTweetIdentity(article)?.postId;
  return !!postId && new RegExp(`/status/${postId}(?:$|[/?#])`).test(location.pathname);
}

function collectReplies(main: Element): MarkdownTweet[] {
  const replies: MarkdownTweet[] = [];
  let afterMain = false;
  for (const article of document.querySelectorAll(tweetSelectors.article)) {
    if (article === main) {
      afterMain = true;
      continue;
    }
    if (!afterMain) continue;
    const tweet = readTweet(article);
    if (tweet && tweet.text.trim()) replies.push(tweet);
    if (replies.length >= MAX_REPLIES) break;
  }
  return replies;
}

function isVisibleMenu(node: Element): boolean {
  if (
    node.getAttribute('aria-hidden') === 'true' ||
    node.hasAttribute('data-closed') ||
    node.getAttribute('data-state') === 'closed' ||
    node.closest('[hidden], [aria-hidden="true"], [data-closed], [data-state="closed"]')
  ) {
    return false;
  }
  const style = window.getComputedStyle(node);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  // 真实浏览器下 body 有布局尺寸；happy-dom 下所有元素 rect 均为 0×0，仅在真实布局环境校验尺寸。
  if (document.body.getBoundingClientRect().width > 0) {
    const rect = node.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
  }
  return true;
}

function isInjectableDropdown(node: Element): boolean {
  return (
    !node.querySelector(`[${SHARE_ITEM_ATTRIBUTE}]`) &&
    Boolean(node.querySelector(menuSelectors.menuItem)) &&
    isVisibleMenu(node)
  );
}

function findShareDropdown(
  preExistingVisible: WeakSet<Element>,
  triggerButton: Element | null,
): Element | null {
  // 1. 优先通过触发按钮的 aria-controls 精准定位，绕过时序竞态且绝不误伤第三方菜单。
  const controlsId = triggerButton?.getAttribute('aria-controls')?.trim();
  if (controlsId) {
    const controlled = document.getElementById(controlsId);
    if (controlled) {
      const target = controlled.matches(menuSelectors.dropdown)
        ? controlled
        : (controlled.querySelector(menuSelectors.dropdown) ?? controlled);
      if (isInjectableDropdown(target)) return target;
    }
  }

  const allMenus = [...document.querySelectorAll(menuSelectors.dropdown)];

  // 2. @base-ui/react 实测通过菜单上的 aria-labelledby="<trigger.id>" 反向关联触发按钮。
  const triggerId = triggerButton?.getAttribute('id')?.trim();
  if (triggerId) {
    const labelledMenu = allMenus.find(
      (node) => node.getAttribute('aria-labelledby') === triggerId && isInjectableDropdown(node),
    );
    if (labelledMenu) return labelledMenu;
  }

  // 3. 常规路径：本次触发之后新出现或新变为可见的菜单。
  const candidates = allMenus.filter(
    (node) => !preExistingVisible.has(node) && isInjectableDropdown(node),
  );
  if (candidates.length > 0) {
    // 优先匹配 X 分享菜单标记与原生弹层容器，避免被页面上第三方扩展的 [role="menu"] 截胡。
    return (
      candidates.find((node) => node.hasAttribute('data-share-menu')) ??
      candidates.find((node) =>
        node.matches('[data-testid="Dropdown"], [data-slot="xds-menu-content"]'),
      ) ??
      candidates[0]!
    );
  }

  // 4. 双保险：若存在显式 [data-share-menu] 或触发按钮已展开（aria-expanded="true"）且存在尚未注入的
  // X 原生菜单容器，说明菜单先于 click 挂载，直接放行 X 原生容器（绝不放行第三方无关 [role="menu"]）。
  const explicitShareMenu = allMenus.find(
    (node) => node.hasAttribute('data-share-menu') && isInjectableDropdown(node),
  );
  if (explicitShareMenu) return explicitShareMenu;

  if (triggerButton?.getAttribute('aria-expanded') === 'true') {
    const nativeOpen = allMenus.find(
      (node) =>
        node.matches('[data-testid="Dropdown"], [data-slot="xds-menu-content"]') &&
        isInjectableDropdown(node),
    );
    if (nativeOpen) return nativeOpen;
  }

  return null;
}

function closeShareMenu(): void {
  // 只撤回我们插进去的菜单项，不合成 Escape：X 的 Escape 是全局快捷键，
  // 会顺手关掉用户正开着的其它浮层（图片查看器、发帖框）。
  for (const item of document.querySelectorAll(`[${SHARE_ITEM_ATTRIBUTE}]`)) item.remove();
}

function isShareLabelLeaf(el: Element): boolean {
  return (
    !el.querySelector('svg') &&
    !el.closest('svg') &&
    Boolean(el.textContent?.trim()) &&
    ![...el.children].some((child) => Boolean(child.textContent?.trim()))
  );
}

function buildShareItem(
  template: Element,
  label: string,
  iconPath: string,
  handleClick: (event: MouseEvent) => void,
) {
  const item = template.cloneNode(true) as HTMLElement;
  item.removeAttribute('id');
  item.removeAttribute('aria-label');
  item.removeAttribute('data-testid');
  item.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
  item.querySelectorAll('[aria-label]').forEach((node) => node.removeAttribute('aria-label'));
  item.querySelectorAll('[data-testid]').forEach((node) => node.removeAttribute('data-testid'));
  item.setAttribute(SHARE_ITEM_ATTRIBUTE, '');
  const svg = item.querySelector('svg');
  if (svg) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', iconPath);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'currentColor');
    svg.removeAttribute('stroke');
    svg.replaceChildren(path);
  }
  // 兼容旧版 <div><svg/></div><div><span>复制链接</span></div> 与 2026-12-20 新版 XDS
  // <span><svg/></span><div class="flex-1">通过聊天发送</div>：绝不把图标容器当成文字槽覆盖。
  const spans = [...item.querySelectorAll('span')];
  const divs = [...item.querySelectorAll('div, p')];
  const target =
    spans.find(isShareLabelLeaf) ??
    divs.find(isShareLabelLeaf) ??
    spans.find((span) => !span.querySelector('svg') && !span.closest('svg')) ??
    divs.find((div) => !div.querySelector('svg') && !div.closest('svg'));
  if (target) {
    target.textContent = label;
    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    const staleTextNodes: Text[] = [];
    let current = walker.nextNode();
    while (current) {
      if (
        !target.contains(current) &&
        !current.parentElement?.closest('svg') &&
        current.nodeValue?.trim()
      ) {
        staleTextNodes.push(current as Text);
      }
      current = walker.nextNode();
    }
    for (const node of staleTextNodes) node.nodeValue = '';
    for (const span of spans) {
      if (
        span !== target &&
        !span.contains(target) &&
        !target.contains(span) &&
        !span.querySelector('svg') &&
        !span.closest('svg')
      ) {
        span.remove();
      }
    }
  } else if (!svg) {
    item.textContent = label;
  } else {
    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    const staleTextNodes: Text[] = [];
    let current = walker.nextNode();
    while (current) {
      if (!current.parentElement?.closest('svg') && current.nodeValue?.trim()) {
        staleTextNodes.push(current as Text);
      }
      current = walker.nextNode();
    }
    for (const node of staleTextNodes) node.nodeValue = '';
    const labelEl = document.createElement('span');
    labelEl.textContent = label;
    item.appendChild(labelEl);
  }
  const activate = (event: MouseEvent | KeyboardEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    handleClick(event as MouseEvent);
    closeShareMenu();
  };
  item.addEventListener('click', activate);
  item.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    activate(event);
  });
  return item;
}

function resolveShareTrigger(target: EventTarget | null): {
  button: Element;
  article: Element;
} | null {
  const el = target instanceof Element ? target : null;
  const button = el?.closest('button, [role="button"]');
  if (!button || !isShareButton(button)) return null;
  const article = button.closest(tweetSelectors.article);
  if (!article) return null;
  return { button, article };
}

export function createShareMenu(deps: {
  getLanguage: () => UiLanguage;
  /** 模块总开关：关掉后不再接管分享按钮 */
  isEnabled?: () => boolean;
  /** 预览代理域偏好；缺省默认 fixupx，设为 'off' 时不注入预览链接项 */
  getPreviewProvider?: () => SharePreviewProvider;
  /** 当前 X 页面主题（含 light / dim / dark），供截图外框自动跟随页面主题 */
  getPageTheme?: () => ContentPageTheme;
  /** 按需懒加载推文截图控制器（chunks/lazy-tweet-shot.js）；未提供时不注入截图菜单项 */
  loadTweetShot?: () => Promise<TweetShotControllerFactory>;
  /** 按需注入的额外菜单项（用于收口媒体下载、串推阅读、端侧翻译，绝不污染底栏） */
  getExtraItems?: (article: Element, anchor: HTMLElement | null) => ShareMenuExtraItem[];
}) {
  let pendingArticle: Element | null = null;
  let pendingAnchor: HTMLElement | null = null;
  let activeTryInject: (() => boolean) | null = null;
  let recentTrigger: {
    button: Element;
    article: Element;
    at: number;
    injected: boolean;
  } | null = null;
  let observer: MutationObserver | null = null;
  let waitTimer: number | undefined;
  let toastTimer: number | undefined;
  let disposed = false;
  let shotController: TweetShotController | null = null;
  let shotControllerPromise: Promise<TweetShotController> | null = null;
  let shotClickSeq = 0;

  function ensureShotController(): Promise<TweetShotController> {
    if (shotController) return Promise.resolve(shotController);
    if (!shotControllerPromise) {
      shotControllerPromise = deps.loadTweetShot!()
        .then((factory) => {
          const ctrl = factory();
          if (disposed) {
            ctrl.dispose();
            throw new Error('share menu disposed');
          }
          shotController = ctrl;
          return ctrl;
        })
        .catch((error) => {
          shotControllerPromise = null;
          throw error;
        });
    }
    return shotControllerPromise;
  }

  function onScreenshotTweet(article: Element, event: MouseEvent): void {
    const lang = deps.getLanguage();
    const zh = lang === 'zh';
    const options: TweetShotOpenOptions = {
      lang,
      pageTheme: deps.getPageTheme?.() ?? 'light',
      silent: event.altKey,
      isFocal: isFocalTweet(article),
    };
    const seq = ++shotClickSeq;
    void ensureShotController()
      .then((ctrl) => {
        if (seq !== shotClickSeq || disposed) return;
        return ctrl.run(article, options);
      })
      .catch(() => {
        if (!shotController && seq === shotClickSeq && !disposed) {
          toast(zh ? '截图模块加载失败' : 'Failed to load screenshot module');
        }
      });
  }

  function toast(text: string): void {
    let element = document.querySelector<HTMLElement>(`.${TOAST_CLASS}`);
    if (!element) {
      element = document.createElement('div');
      element.className = TOAST_CLASS;
      element.setAttribute('role', 'status');
      element.setAttribute('aria-live', 'polite');
      element.setAttribute('aria-atomic', 'true');
      document.body.appendChild(element);
    }
    element.textContent = text;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => element?.remove(), 2_000);
  }

  async function copy(text: string, successMessage?: string): Promise<void> {
    const zh = deps.getLanguage() === 'zh';
    try {
      await navigator.clipboard.writeText(text);
      toast(successMessage ?? (zh ? '已复制' : 'Copied'));
    } catch {
      toast(zh ? '复制失败' : 'Copy failed');
    }
  }

  function inject(dropdown: Element, article: Element): void {
    if (dropdown.querySelector(`[${SHARE_ITEM_ATTRIBUTE}]`)) return;
    const template = dropdown.querySelector(menuSelectors.menuItem);
    if (!template?.parentElement) return;
    const lang = deps.getLanguage();
    const zh = lang === 'zh';
    const items: HTMLElement[] = [];

    const provider = deps.getPreviewProvider?.() ?? DEFAULT_SHARE_SETTINGS.previewProvider;
    if (provider !== 'off') {
      const identity = extractTweetIdentity(article);
      if (buildTweetUrl(identity, { provider })) {
        items.push(
          buildShareItem(
            template,
            zh ? `复制 ${provider} 链接` : `Copy ${provider} link`,
            PREVIEW_LINK_ICON,
            (event) => {
              const latest = extractTweetIdentity(article);
              const translateLang =
                event.altKey && supportsFxEmbedExtras(provider) ? (zh ? 'zh' : 'en') : undefined;
              const url = buildTweetUrl(latest, {
                provider,
                ...(translateLang ? { translateLang } : {}),
              });
              if (!url) return;
              const notice = translateLang
                ? zh
                  ? `已复制 ${provider} 翻译链接（/${translateLang}）`
                  : `${provider} link copied (/${translateLang})`
                : zh
                  ? `已复制 ${provider} 链接`
                  : `${provider} link copied`;
              void copy(url, notice);
            },
          ),
        );
      }
    }

    items.push(
      buildShareItem(template, zh ? '复制为 Markdown' : 'Copy as Markdown', MARKDOWN_ICON, () => {
        const tweet = readTweet(article);
        if (!tweet) {
          toast(zh ? '未识别到推文内容' : 'Could not read tweet');
          return;
        }
        void copy(tweetToMarkdown(tweet, deps.getLanguage()));
      }),
    );

    if (deps.loadTweetShot) {
      items.push(
        buildShareItem(template, zh ? '推文截图' : 'Screenshot tweet', SCREENSHOT_ICON, (event) => {
          onScreenshotTweet(article, event);
        }),
      );
    }

    if (isFocalTweet(article)) {
      items.push(
        buildShareItem(
          template,
          zh ? '复制帖子与评论' : 'Copy post and replies',
          THREAD_ICON,
          () => {
            const tweet = readTweet(article);
            if (!tweet) {
              toast(zh ? '未识别到推文内容' : 'Could not read tweet');
              return;
            }
            void copy(threadToMarkdown(tweet, collectReplies(article), deps.getLanguage()));
          },
        ),
      );
    }

    const anchor = pendingAnchor;
    if (deps.getExtraItems) {
      for (const extra of deps.getExtraItems(article, anchor)) {
        items.push(
          buildShareItem(template, extra.label, extra.icon, (event) => {
            extra.onSelect(article, anchor, event);
          }),
        );
      }
    }

    for (const item of items) {
      template.parentElement.insertBefore(item, template);
    }
  }

  function stopWaiting(): void {
    observer?.disconnect();
    observer = null;
    window.clearTimeout(waitTimer);
    pendingArticle = null;
    pendingAnchor = null;
    activeTryInject = null;
  }

  function waitForMenu(
    article: Element,
    anchor: HTMLElement | null,
    triggerButton: Element | null = anchor,
  ): void {
    stopWaiting();
    pendingArticle = article;
    pendingAnchor = anchor;
    // 快照触发前已存在的可见菜单，排除第三方扩展预挂载或已打开的无关菜单。
    const preExistingVisible = new WeakSet(
      [...document.querySelectorAll(menuSelectors.dropdown)].filter(isVisibleMenu),
    );
    const tryInject = (): boolean => {
      // 菜单出现前模块被关掉：别把自定义项留在半路上
      if (deps.isEnabled?.() === false) {
        stopWaiting();
        return true;
      }
      const dropdown = findShareDropdown(preExistingVisible, triggerButton);
      if (!dropdown || !pendingArticle) return false;
      inject(dropdown, pendingArticle);
      if (recentTrigger && triggerButton && recentTrigger.button === triggerButton) {
        recentTrigger.injected = true;
      }
      stopWaiting();
      return true;
    };
    activeTryInject = tryInject;
    if (tryInject()) return;
    observer = new MutationObserver(() => void tryInject());
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'style',
        'class',
        'hidden',
        'aria-hidden',
        'aria-controls',
        'aria-expanded',
        'data-open',
        'data-closed',
        'data-state',
        'data-starting-style',
      ],
    });
    waitTimer = window.setTimeout(stopWaiting, MENU_WAIT_MS);
  }

  function onPointerDown(event: PointerEvent): void {
    if (deps.isEnabled?.() === false) return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const hit = resolveShareTrigger(event.target);
    if (!hit) return;
    recentTrigger = { button: hit.button, article: hit.article, at: Date.now(), injected: false };
    waitForMenu(hit.article, hit.button instanceof HTMLElement ? hit.button : null, hit.button);
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (deps.isEnabled?.() === false) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const hit = resolveShareTrigger(event.target);
    if (!hit) return;
    recentTrigger = { button: hit.button, article: hit.article, at: Date.now(), injected: false };
    waitForMenu(hit.article, hit.button instanceof HTMLElement ? hit.button : null, hit.button);
  }

  function onClick(event: MouseEvent): void {
    if (deps.isEnabled?.() === false) return;
    const hit = resolveShareTrigger(event.target);
    if (!hit) return;
    // 若同一按钮刚由 pointerdown/keydown 接管（@base-ui/react 会在 pointerdown 阶段即挂载菜单），
    // 绝不重新快照 preExistingVisible 把刚打开的分享菜单拉黑；仅在尚未注入时顺手再试一次。
    if (
      recentTrigger &&
      recentTrigger.button === hit.button &&
      Date.now() - recentTrigger.at <= POINTER_DEDUP_MS
    ) {
      if (recentTrigger.injected) return;
      if (activeTryInject && pendingArticle === hit.article) {
        activeTryInject();
        return;
      }
    }
    waitForMenu(hit.article, hit.button instanceof HTMLElement ? hit.button : null, hit.button);
  }

  let listening = false;

  function listen(): void {
    if (listening) return;
    listening = true;
    // 捕获阶段：@base-ui/react 在 pointerdown 就可能同步打开菜单，且 React 处理器可能阻止冒泡
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('click', onClick, true);
  }

  function closeShot(): void {
    shotClickSeq += 1;
    shotController?.close();
  }

  function dispose(): void {
    disposed = true;
    shotClickSeq += 1;
    shotController?.dispose();
    shotController = null;
    shotControllerPromise = null;
    recentTrigger = null;
    stopWaiting();
    window.clearTimeout(toastTimer);
    toastTimer = undefined;
    document.querySelector(`.${TOAST_CLASS}`)?.remove();
    closeShareMenu();
    if (!listening) return;
    listening = false;
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('click', onClick, true);
  }

  return { listen, inject, closeShot, dispose };
}
