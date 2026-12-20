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
  extractRichTweet,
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
import type { TweetCardController, TweetCardControllerFactory } from '../share/card-toast';
import type { TweetCardInsightInput } from '../share/tweet-card';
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
/** 图片卡片图标（24×24 单 path 填充矢量，内外环反向绕向兼容 nonzero/evenodd）。 */
const CARD_ICON =
  'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm0 2v10h16V7H4zm4.5 2a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM6 15.5l3.2-3.5 2.4 2.5 2.8-3.2L18 15.5H6z';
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

const SHARE_ARIA_LABEL_RE = /^(?:share(?:\s+post)?|分享(?:帖子)?|共有|partager|compartir)$/i;
/** 2026-12 X 开启 responsive_web_grok_replaces_view_count_enabled 后，动作栏出现无 data-testid 的 Grok 按钮。 */
const NON_SHARE_ACTION_LABEL_RE = /grok|解释这个帖子|explain this post/i;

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
  // 允许带 xds-menu-trigger + 明确分享 aria-label 的按钮作为安全兜底。
  if (group.querySelector(tweetSelectors.engagementAction)) {
    return button.matches('[data-slot="xds-menu-trigger"]') && SHARE_ARIA_LABEL_RE.test(label);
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
    node.closest('[hidden], [aria-hidden="true"]')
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

function findShareDropdown(preExistingVisible: WeakSet<Element>): Element | null {
  const candidates = [...document.querySelectorAll(menuSelectors.dropdown)].filter(
    (node) =>
      !preExistingVisible.has(node) &&
      !node.querySelector(`[${SHARE_ITEM_ATTRIBUTE}]`) &&
      Boolean(node.querySelector(menuSelectors.menuItem)) &&
      isVisibleMenu(node),
  );
  if (candidates.length === 0) return null;
  // 优先匹配 X 自己的弹层容器，避免被页面上第三方扩展的 [role="menu"] 截胡。
  return (
    candidates.find((node) =>
      node.matches('[data-testid="Dropdown"], [data-slot="xds-menu-content"]'),
    ) ?? candidates[0]!
  );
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

export function createShareMenu(deps: {
  getLanguage: () => UiLanguage;
  /** 模块总开关：关掉后不再接管分享按钮 */
  isEnabled?: () => boolean;
  /** 预览代理域偏好；缺省默认 fixupx，设为 'off' 时不注入预览链接项 */
  getPreviewProvider?: () => SharePreviewProvider;
  /** 读取内存中已拦截的 GraphQL 推文指标（补全截断长帖与精确计数） */
  getTweetInsight?: (postId: string) => TweetCardInsightInput | null;
  /** 当前是否开启「静心模式」（隐藏全站数字），供卡片首次默认隐藏互动数 */
  isCalmMetrics?: () => boolean;
  /** 当前 X 页面主题（含 light / dim / dark），供卡片首次默认跟随衬底 */
  getPageTheme?: () => ContentPageTheme;
  /** 按需懒加载推文卡片控制器（chunks/lazy-tweet-card.js）；未提供时不注入卡片菜单项 */
  loadTweetCard?: () => Promise<TweetCardControllerFactory>;
  /** 按需注入的额外菜单项（用于收口媒体下载、串推阅读、端侧翻译，绝不污染底栏） */
  getExtraItems?: (article: Element, anchor: HTMLElement | null) => ShareMenuExtraItem[];
}) {
  let pendingArticle: Element | null = null;
  let pendingAnchor: HTMLElement | null = null;
  let observer: MutationObserver | null = null;
  let waitTimer: number | undefined;
  let toastTimer: number | undefined;
  let disposed = false;
  let cardController: TweetCardController | null = null;
  let cardControllerPromise: Promise<TweetCardController> | null = null;
  let cardClickSeq = 0;

  function ensureCardController(): Promise<TweetCardController> {
    if (cardController) return Promise.resolve(cardController);
    if (!cardControllerPromise) {
      cardControllerPromise = deps.loadTweetCard!()
        .then((factory) => {
          const ctrl = factory();
          if (disposed) {
            ctrl.dispose();
            throw new Error('share menu disposed');
          }
          cardController = ctrl;
          return ctrl;
        })
        .catch((error) => {
          cardControllerPromise = null;
          throw error;
        });
    }
    return cardControllerPromise;
  }

  function onGenerateCard(article: Element): void {
    const lang = deps.getLanguage();
    const zh = lang === 'zh';
    // 必须在点击同步帧提取 DOM 快照，避免关闭菜单或虚拟滚动回收节点
    const snapshot = extractRichTweet(article);
    if (!snapshot) {
      toast(zh ? '未识别到推文内容' : 'Could not read tweet');
      return;
    }
    const insight = snapshot.postId ? (deps.getTweetInsight?.(snapshot.postId) ?? null) : null;
    const options = {
      lang,
      pageTheme: deps.getPageTheme?.() ?? 'light',
      calmMetrics: deps.isCalmMetrics?.() ?? false,
    };
    const seq = ++cardClickSeq;

    const blobPromise = ensureCardController().then((ctrl) =>
      ctrl.open(snapshot, insight, options),
    );
    blobPromise.catch(() => {
      if (!cardController && seq === cardClickSeq && !disposed) {
        toast(zh ? '卡片模块加载失败' : 'Failed to load card module');
      }
    });

    // 在 click 同步帧立即向剪贴板注册 Promise<Blob>，锁定 Chrome / Firefox 140+ 的瞬时用户激活态
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      try {
        const item = new ClipboardItem({ 'image/png': blobPromise });
        void navigator.clipboard.write([item]).then(
          () => {
            if (seq === cardClickSeq) cardController?.setClipboardOutcome(true);
          },
          () => {
            if (seq === cardClickSeq) cardController?.setClipboardOutcome(false);
          },
        );
      } catch {
        void blobPromise.then(
          () => {
            if (seq === cardClickSeq) cardController?.setClipboardOutcome(false);
          },
          () => undefined,
        );
      }
    } else {
      void blobPromise.then(
        () => {
          if (seq === cardClickSeq) cardController?.setClipboardOutcome(false);
        },
        () => undefined,
      );
    }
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

    if (deps.loadTweetCard) {
      items.push(
        buildShareItem(template, zh ? '生成推文卡片图' : 'Copy as image card', CARD_ICON, () => {
          onGenerateCard(article);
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
  }

  function waitForMenu(article: Element, anchor: HTMLElement | null): void {
    stopWaiting();
    pendingArticle = article;
    pendingAnchor = anchor;
    // 快照点击前已存在的可见菜单，排除第三方扩展预挂载或已打开的无关菜单。
    const preExistingVisible = new WeakSet(
      [...document.querySelectorAll(menuSelectors.dropdown)].filter(isVisibleMenu),
    );
    const tryInject = (): boolean => {
      // 菜单出现前模块被关掉：别把自定义项留在半路上
      if (deps.isEnabled?.() === false) {
        stopWaiting();
        return true;
      }
      const dropdown = findShareDropdown(preExistingVisible);
      if (!dropdown || !pendingArticle) return false;
      inject(dropdown, pendingArticle);
      stopWaiting();
      return true;
    };
    if (tryInject()) return;
    observer = new MutationObserver(() => void tryInject());
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden', 'aria-hidden'],
    });
    waitTimer = window.setTimeout(stopWaiting, MENU_WAIT_MS);
  }

  function onClick(event: MouseEvent): void {
    if (deps.isEnabled?.() === false) return;
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest('button, [role="button"]');
    if (!button || !isShareButton(button)) return;
    const article = button.closest(tweetSelectors.article);
    if (article) waitForMenu(article, button instanceof HTMLElement ? button : null);
  }

  let listening = false;

  function listen(): void {
    if (listening) return;
    listening = true;
    // 捕获阶段：X 的 React 处理器可能阻止冒泡
    document.addEventListener('click', onClick, true);
  }

  function closeCard(): void {
    cardClickSeq += 1;
    cardController?.close();
  }

  function dispose(): void {
    disposed = true;
    cardClickSeq += 1;
    cardController?.dispose();
    cardController = null;
    cardControllerPromise = null;
    stopWaiting();
    window.clearTimeout(toastTimer);
    toastTimer = undefined;
    document.querySelector(`.${TOAST_CLASS}`)?.remove();
    closeShareMenu();
    if (!listening) return;
    listening = false;
    document.removeEventListener('click', onClick, true);
  }

  return { listen, inject, closeCard, dispose };
}
