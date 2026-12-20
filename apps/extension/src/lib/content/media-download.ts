/**
 * 推文一键媒体下载控制器（原图 / 最高码率 MP4 / GIF）：
 * - 零额外 X 请求：优先读取 XHR 桥捕获的 GraphQL `mediaItems`（最高码率 MP4 + orig 原图）；
 *   首屏 SSR 未捕获时回退解析推文 DOM 内 `pbs.twimg.com/media/` 图片并改写 `name=orig`。
 * - 原生下载体验：通过 background `browser.downloads.download` 直拉 twimg CDN，
 *   无 CORS 限制、无大视频内存膨胀、支持进度与重名自动编号。
 * - 单媒体一键直下，多媒体按需懒加载轻量选择浮层（lazy-media-download.js）。
 */
import {
  extractTweetIdentity,
  findTweetActionGroup,
  toOriginalPhotoUrl,
  tweetSelectors,
} from '@feedsieve/x-adapter';
import type { UiLanguage } from '../platform/i18n';
import {
  buildMediaFilename,
  MEDIA_DOWNLOAD_MESSAGE,
  type MediaDownloadResponse,
} from '../platform/media-download-bridge';
import type { SanitizedMediaItem, SanitizedTweetStat } from '../platform/xhr-bridge-guard';
import {
  actionIcon,
  alignActionSlot,
  createActionSlot,
  mountActionSlot,
  removeActionSlotElement,
  type ActionSlot,
} from './action-slot';
import { isZhLang, resolveContentLang } from './content-i18n';
import { loadLazyModule } from './lazy-chunk';
import { CONTENT_Z_INDEX } from './tone-tokens';

export const MEDIA_DOWNLOAD_SLOT_ID = 'media-download';
const TOAST_ID = 'feedsieve-media-toast';
const POPOVER_STYLE_ID = 'feedsieve-media-popover-style';
const MAX_CACHE_SIZE = 1200;

export interface TweetMediaEntry {
  postId: string;
  handle: string;
  createdAt?: number;
  items: SanitizedMediaItem[];
}

export interface MediaDownloadPopoverController {
  open(params: {
    anchor: HTMLElement;
    entry: TweetMediaEntry;
    lang?: UiLanguage;
    downloadItem: (item: SanitizedMediaItem, index: number) => Promise<boolean>;
    downloadAll: () => Promise<number>;
  }): void;
  close(restoreFocus?: boolean): void;
  dispose?(): void;
}

export interface MediaDownloadController {
  recordTweets(tweets: readonly SanitizedTweetStat[]): void;
  decorateArticle(article: HTMLElement): void;
  scanAll(root?: ParentNode, articles?: readonly HTMLElement[]): void;
  setEnabled(enabled: boolean): void;
  refreshLanguage(): void;
  closePopover(): void;
  dispose(): void;
  getEntry(postId: string): TweetMediaEntry | undefined;
}

function setSlotFeedback(slot: ActionSlot, iconOrText: string, ms = 1400): void {
  const prev = slot.root.dataset.fsTimer;
  if (prev) window.clearTimeout(Number(prev));
  slot.setContent(
    iconOrText === 'download' || iconOrText === 'check' ? actionIcon(iconOrText) : iconOrText,
  );
  if (iconOrText !== 'download' && ms > 0) {
    const id = window.setTimeout(() => {
      slot.setContent(actionIcon('download'));
      delete slot.root.dataset.fsTimer;
    }, ms);
    slot.root.dataset.fsTimer = String(id);
  }
}

function showInlineNotice(anchor: HTMLElement, text: string): void {
  const existing = document.getElementById(TOAST_ID);
  existing?.remove();
  const el = document.createElement('div');
  el.id = TOAST_ID;
  el.setAttribute('role', 'status');
  el.textContent = text;
  const rect = anchor.getBoundingClientRect();
  Object.assign(el.style, {
    position: 'fixed',
    zIndex: String(CONTENT_Z_INDEX.toast),
    left: '12px',
    top: `${Math.max(12, rect.top - 36)}px`,
    maxWidth: 'min(320px, calc(100vw - 24px))',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    padding: '6px 10px',
    borderRadius: '999px',
    background: 'var(--fs-tone-surface)',
    color: 'var(--fs-tone-ink)',
    border: '1px solid var(--fs-tone-border)',
    fontSize: '12px',
    fontFamily: 'var(--fs-tone-sans, system-ui, sans-serif)',
    boxShadow: 'var(--fs-tone-glass-shadow)',
    pointerEvents: 'none',
    whiteSpace: 'nowrap',
  });
  document.body.appendChild(el);
  const toastWidth = el.getBoundingClientRect().width || Math.min(320, window.innerWidth - 24);
  const maxLeft = Math.max(12, window.innerWidth - toastWidth - 12);
  el.style.left = `${Math.min(maxLeft, Math.max(12, rect.left - 80))}px`;
  window.setTimeout(() => el.remove(), 2200);
}

function isInsideQuotedMedia(el: Element, article: HTMLElement): boolean {
  const closestArticle = el.closest('article');
  if (closestArticle && closestArticle !== article) return true;
  const quoteFrame = el.closest('[data-slot="embedded-tweet-frame"], [data-testid="quoteTweet"]');
  return !!quoteFrame && article.contains(quoteFrame);
}

/** DOM 兜底：首屏 SSR 或未经过 GraphQL 的图片推文仍可一键下载 orig 原图。 */
export function extractDomPhotoItems(article: HTMLElement): SanitizedMediaItem[] {
  const seen = new Set<string>();
  const items: SanitizedMediaItem[] = [];
  const imgs = article.querySelectorAll<HTMLImageElement>('img[src*="pbs.twimg.com/media/"]');
  for (const img of imgs) {
    if (items.length >= 8) break;
    // 跳过引用帖内部图片，避免下错推文
    if (isInsideQuotedMedia(img, article)) continue;
    const rawSrc = img.getAttribute('src') ?? img.src;
    const normalized = toOriginalPhotoUrl(rawSrc);
    if (!normalized || seen.has(normalized.url)) continue;
    seen.add(normalized.url);
    items.push({
      kind: 'photo',
      url: normalized.url,
      previewUrl: rawSrc,
      ext: normalized.ext,
    });
  }
  return items;
}

function articleHasMediaDom(article: HTMLElement): boolean {
  for (const node of article.querySelectorAll(
    'img[src*="pbs.twimg.com/media/"], [data-testid="tweetPhoto"], [data-testid="videoPlayer"], video',
  )) {
    if (!isInsideQuotedMedia(node, article)) return true;
  }
  return false;
}

function articleHasVideoDom(article: HTMLElement): boolean {
  for (const video of article.querySelectorAll('video, [data-testid="videoPlayer"]')) {
    if (!isInsideQuotedMedia(video, article)) return true;
  }
  return false;
}

async function sendMediaDownload(
  entry: TweetMediaEntry,
  item: SanitizedMediaItem,
  index: number,
): Promise<boolean> {
  const filename = buildMediaFilename({
    handle: entry.handle,
    postId: entry.postId,
    createdAt: entry.createdAt,
    index,
    total: entry.items.length,
    ext: item.ext,
  });
  try {
    const res = await browser.runtime.sendMessage<unknown, MediaDownloadResponse | undefined>({
      type: MEDIA_DOWNLOAD_MESSAGE,
      url: item.url,
      filename,
    });
    return res?.ok === true;
  } catch {
    return false;
  }
}

export function createMediaDownloadController(deps?: {
  isEnabled?: () => boolean;
  getLanguage?: () => UiLanguage;
  loadPopover?: () => Promise<MediaDownloadPopoverController>;
  download?: (entry: TweetMediaEntry, item: SanitizedMediaItem, index: number) => Promise<boolean>;
}): MediaDownloadController {
  const isEnabledDep = deps?.isEnabled ?? (() => true);
  let enabledOverride: boolean | null = null;
  const isEnabled = () => enabledOverride ?? isEnabledDep();
  const getLang = () => resolveContentLang(deps?.getLanguage?.());
  const loadPopover =
    deps?.loadPopover ??
    (() =>
      loadLazyModule<() => MediaDownloadPopoverController>('lazy-media-download.js').then((fn) =>
        fn(),
      ));
  const downloadFn = deps?.download ?? sendMediaDownload;

  const cache = new Map<string, TweetMediaEntry>();
  let slots = new WeakMap<HTMLElement, ActionSlot>();
  let popoverInstance: MediaDownloadPopoverController | null = null;

  const setCache = (entry: TweetMediaEntry): void => {
    if (cache.has(entry.postId)) cache.delete(entry.postId);
    cache.set(entry.postId, entry);
    while (cache.size > MAX_CACHE_SIZE) {
      const oldest = cache.keys().next().value;
      if (!oldest) break;
      cache.delete(oldest);
    }
  };

  const resolveEntryForArticle = (article: HTMLElement): TweetMediaEntry | null => {
    const identity = extractTweetIdentity(article);
    const postId = identity?.postId ?? '';
    const cached = postId ? cache.get(postId) : undefined;
    if (cached && cached.items.length > 0) return cached;
    const domPhotos = extractDomPhotoItems(article);
    if (domPhotos.length > 0 && postId) {
      return {
        postId,
        handle: identity?.author.handle ?? 'x',
        items: domPhotos,
      };
    }
    return null;
  };

  const onButtonClick = async (
    article: HTMLElement,
    slot: ActionSlot,
    event: MouseEvent,
  ): Promise<void> => {
    event.preventDefault();
    event.stopPropagation();
    if (!isEnabled()) return;

    const lang = getLang();
    const zh = isZhLang(lang);
    const entry = resolveEntryForArticle(article);
    if (!entry || entry.items.length === 0) {
      if (articleHasVideoDom(article)) {
        showInlineNotice(
          slot.button,
          zh
            ? '未捕获视频源，点进详情页刷新后可下'
            : 'Video source not captured. Open post details and refresh.',
        );
      } else {
        showInlineNotice(slot.button, zh ? '暂无可下载媒体' : 'No downloadable media');
      }
      return;
    }

    if (entry.items.length === 1) {
      slot.button.disabled = true;
      slot.setContent('…');
      const ok = await downloadFn(entry, entry.items[0]!, 0);
      slot.button.disabled = false;
      setSlotFeedback(slot, ok ? 'check' : '!');
      if (!ok) showInlineNotice(slot.button, zh ? '下载失败，请重试' : 'Download failed, retry');
      return;
    }

    try {
      popoverInstance ??= await loadPopover();
      popoverInstance.open({
        anchor: slot.button,
        entry,
        lang,
        downloadItem: async (item, index) => {
          const ok = await downloadFn(entry, item, index);
          if (ok) setSlotFeedback(slot, 'check', 1000);
          else showInlineNotice(slot.button, zh ? '下载失败' : 'Download failed');
          return ok;
        },
        downloadAll: async () => {
          let okCount = 0;
          for (let i = 0; i < entry.items.length; i++) {
            const ok = await downloadFn(entry, entry.items[i]!, i);
            if (ok) okCount++;
          }
          setSlotFeedback(slot, okCount > 0 ? 'check' : '!');
          showInlineNotice(
            slot.button,
            okCount === entry.items.length
              ? zh
                ? `已开始下载 ${okCount} 项`
                : `Started ${okCount} downloads`
              : zh
                ? `成功 ${okCount}/${entry.items.length}`
                : `Started ${okCount}/${entry.items.length}`,
          );
          return okCount;
        },
      });
    } catch {
      // 浮层块加载失败时仍直接批量下载，保证核心功能可用
      let okCount = 0;
      for (let i = 0; i < entry.items.length; i++) {
        if (await downloadFn(entry, entry.items[i]!, i)) okCount++;
      }
      setSlotFeedback(slot, okCount > 0 ? 'check' : '!');
    }
  };

  const decorateArticle = (article: HTMLElement): void => {
    if (!isEnabled()) return;
    if (article.getAttribute('data-testid') === 'twitterArticleReadView') return;
    const identity = extractTweetIdentity(article);
    const cached = identity?.postId ? cache.get(identity.postId) : undefined;
    if (!cached && !articleHasMediaDom(article)) return;
    if (slots.has(article)) return;
    const group = findTweetActionGroup(article);
    if (!group) return;
    // 防止重挂载重复插入
    if (group.querySelector(`[data-fs-action="${MEDIA_DOWNLOAD_SLOT_ID}"]`)) return;

    const label = isZhLang(getLang()) ? '下载媒体' : 'Download media';
    const slot = createActionSlot(group, MEDIA_DOWNLOAD_SLOT_ID, label);
    slot.setContent(actionIcon('download'));
    slot.button.addEventListener('click', (event) => {
      void onButtonClick(article, slot, event);
    });
    mountActionSlot(group, slot.root);
    alignActionSlot(slot.root);
    slots.set(article, slot);
  };

  const clearDom = (): void => {
    popoverInstance?.close(false);
    popoverInstance?.dispose?.();
    popoverInstance = null;
    document.getElementById(POPOVER_STYLE_ID)?.remove();
    for (const el of document.querySelectorAll(`[data-fs-action="${MEDIA_DOWNLOAD_SLOT_ID}"]`)) {
      removeActionSlotElement(el);
    }
    document.getElementById(TOAST_ID)?.remove();
    slots = new WeakMap<HTMLElement, ActionSlot>();
  };

  return {
    recordTweets(tweets) {
      for (const tweet of tweets) {
        if (!tweet.mediaItems || tweet.mediaItems.length === 0) continue;
        setCache({
          postId: tweet.postId,
          handle: tweet.handle,
          createdAt: tweet.createdAt,
          items: tweet.mediaItems,
        });
      }
    },
    decorateArticle,
    scanAll(root: ParentNode = document, articles?: readonly HTMLElement[]) {
      if (!isEnabled()) return;
      const list = articles ?? root.querySelectorAll<HTMLElement>(tweetSelectors.article);
      for (const article of list) {
        decorateArticle(article);
      }
    },
    setEnabled(next: boolean) {
      enabledOverride = next;
      if (!next) {
        clearDom();
      }
    },
    refreshLanguage() {
      const label = isZhLang(getLang()) ? '下载媒体' : 'Download media';
      for (const btn of document.querySelectorAll<HTMLButtonElement>(
        `[data-fs-action="${MEDIA_DOWNLOAD_SLOT_ID}"] button`,
      )) {
        btn.setAttribute('aria-label', label);
        btn.title = label;
      }
    },
    closePopover() {
      popoverInstance?.close(false);
    },
    dispose() {
      clearDom();
    },
    getEntry(postId) {
      return cache.get(postId);
    },
  };
}
