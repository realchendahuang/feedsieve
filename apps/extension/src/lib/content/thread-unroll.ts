/**
 * 任意串推 Unroll 收集与 Markdown 渲染器（零额外 X 请求，按需懒加载阅读弹层）：
 * - 在推文详情页（`/status/<id>`）按同作者 `inReplyToId` 链式拼接内存捕获的推文与当前页面 DOM，
 *   支持一键纯净阅读、复制/下载 Markdown 以及整串端侧翻译。
 */
import {
  extractTweetIdentity,
  findTweetOwnTextElements,
  toOriginalPhotoUrl,
  tweetSelectors,
} from '@feedsieve/x-adapter';
import type { UiLanguage } from '../platform/i18n';
import type { SanitizedTweetStat } from '../platform/xhr-bridge-guard';
import { resolveContentLang } from './content-i18n';
import { loadLazyModule } from './lazy-chunk';

export const UNROLL_SLOT_ID = 'thread-unroll';
const READER_STYLE_ID = 'feedsieve-thread-reader-style';
const MAX_TWEET_CACHE = 2000;

export interface ThreadTweetItem {
  postId: string;
  handle: string;
  displayName?: string;
  text: string;
  createdAt?: number;
  inReplyToId?: string;
  lang?: string;
  mediaUrls: string[];
}

export interface ThreadReaderModalController {
  open(params: {
    anchor: HTMLElement;
    handle: string;
    items: ThreadTweetItem[];
    lang?: UiLanguage;
  }): void;
  close(): void;
  dispose?(): void;
}

/** 按同作者 `inReplyToId` 双向拼接完整串推（保留时间正序、自动去重）。 */
export function assembleAuthorThread(
  pool: readonly ThreadTweetItem[],
  focalPostId: string,
  targetHandle?: string,
): ThreadTweetItem[] {
  const byId = new Map<string, ThreadTweetItem>();
  for (const item of pool) {
    if (!item.postId) continue;
    const prev = byId.get(item.postId);
    if (!prev || item.text.length > prev.text.length) {
      byId.set(item.postId, item);
    }
  }
  const focal = byId.get(focalPostId);
  if (!focal) return [];
  const handle = (targetHandle ?? focal.handle).toLowerCase();
  const sameAuthor = [...byId.values()].filter((t) => t.handle.toLowerCase() === handle);
  const authorById = new Map(sameAuthor.map((t) => [t.postId, t]));

  // 向上回溯根帖
  const visited = new Set<string>([focal.postId]);
  let root = focal;
  while (root.inReplyToId && authorById.has(root.inReplyToId) && !visited.has(root.inReplyToId)) {
    const parent = authorById.get(root.inReplyToId)!;
    visited.add(parent.postId);
    root = parent;
  }

  // 向下顺着同作者自回复收集整串
  const childrenByParent = new Map<string, ThreadTweetItem[]>();
  for (const item of sameAuthor) {
    if (!item.inReplyToId || !authorById.has(item.inReplyToId)) continue;
    const arr = childrenByParent.get(item.inReplyToId) ?? [];
    arr.push(item);
    childrenByParent.set(item.inReplyToId, arr);
  }
  for (const arr of childrenByParent.values()) {
    arr.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.postId.localeCompare(b.postId));
  }

  const ordered: ThreadTweetItem[] = [];
  const seen = new Set<string>();
  const walk = (node: ThreadTweetItem): void => {
    if (seen.has(node.postId)) return;
    seen.add(node.postId);
    ordered.push(node);
    for (const child of childrenByParent.get(node.postId) ?? []) {
      walk(child);
    }
  };
  walk(root);
  return ordered;
}

export function renderThreadMarkdown(handle: string, items: readonly ThreadTweetItem[]): string {
  if (items.length === 0) return '';
  const first = items[0]!;
  const cleanHandle = handle.trim().replace(/^@+/, '');
  const permalink = `https://x.com/${cleanHandle}/status/${first.postId}`;
  const createdIso =
    first.createdAt && Number.isFinite(first.createdAt)
      ? new Date(first.createdAt).toISOString()
      : '';
  const lines: string[] = [
    '---',
    `author: "@${cleanHandle}"`,
    ...(first.displayName ? [`author_name: "${first.displayName.replaceAll('"', '\\"')}"`] : []),
    `url: "${permalink}"`,
    `thread_count: ${items.length}`,
    ...(createdIso ? [`created_at: "${createdIso}"`] : []),
    'source: feedsieve-unroll',
    '---',
    '',
  ];
  items.forEach((item, idx) => {
    if (items.length > 1) lines.push(`### ${idx + 1}/${items.length}`, '');
    lines.push(item.text.trim(), '');
    for (const url of item.mediaUrls) {
      lines.push(`![](${url})`, '');
    }
    if (idx < items.length - 1) lines.push('---', '');
  });
  return lines.join('\n').trimEnd() + '\n';
}

function domArticlesAsThreadItems(): ThreadTweetItem[] {
  const out: ThreadTweetItem[] = [];
  for (const article of document.querySelectorAll<HTMLElement>(tweetSelectors.article)) {
    const id = extractTweetIdentity(article);
    if (!id?.postId || !id.author.handle) continue;
    const textEl = findTweetOwnTextElements(article)[0] as HTMLElement | undefined;
    const text = textEl?.innerText?.trim() ?? textEl?.textContent?.trim() ?? '';
    const mediaUrls: string[] = [];
    for (const img of article.querySelectorAll<HTMLImageElement>(
      'img[src*="pbs.twimg.com/media/"]',
    )) {
      const closest = img.closest('article');
      if (closest && closest !== article) continue;
      const quoteFrame = img.closest(
        '[data-slot="embedded-tweet-frame"], [data-testid="quoteTweet"]',
      );
      if (quoteFrame && article.contains(quoteFrame)) continue;
      const orig = toOriginalPhotoUrl(img.getAttribute('src') ?? img.src);
      if (orig && !mediaUrls.includes(orig.url)) mediaUrls.push(orig.url);
    }
    out.push({
      postId: id.postId,
      handle: id.author.handle,
      text,
      mediaUrls,
    });
  }
  return out;
}

export function createThreadUnrollController(deps?: {
  loadModal?: () => Promise<ThreadReaderModalController>;
  isEnabled?: () => boolean;
  getLanguage?: () => UiLanguage;
}) {
  const isEnabledDep = deps?.isEnabled ?? (() => true);
  let enabledOverride: boolean | null = null;
  const isEnabled = () => enabledOverride ?? isEnabledDep();
  const getLang = () => resolveContentLang(deps?.getLanguage?.());
  const loadModal =
    deps?.loadModal ??
    (() =>
      loadLazyModule<() => ThreadReaderModalController>('lazy-thread-reader.js').then((fn) =>
        fn(),
      ));

  const tweetCache = new Map<string, ThreadTweetItem>();
  let modalInstance: ThreadReaderModalController | null = null;

  const resolveItems = (
    postId: string,
    handle: string | undefined,
    domItems: readonly ThreadTweetItem[],
  ): ThreadTweetItem[] => {
    const mergedPool: ThreadTweetItem[] = [...tweetCache.values(), ...domItems];
    return assembleAuthorThread(mergedPool, postId, handle);
  };

  const getThreadCount = (article: HTMLElement): number => {
    if (!isEnabled()) return 0;
    if (!/\/status\/\d+/.test(location.pathname)) return 0;
    const id = extractTweetIdentity(article);
    if (!id?.postId) return 0;
    return resolveItems(id.postId, id.author.handle, domArticlesAsThreadItems()).length;
  };

  const openForArticle = async (
    article: HTMLElement,
    anchor?: HTMLElement | null,
  ): Promise<'opened' | 'copied' | 'failed' | 'empty'> => {
    if (!isEnabled()) return 'empty';
    const id = extractTweetIdentity(article);
    if (!id?.postId) return 'empty';

    const domItems = domArticlesAsThreadItems();
    let items = resolveItems(id.postId, id.author.handle, domItems);
    if (items.length === 0) {
      const fallback = domItems.find((t) => t.postId === id.postId);
      if (fallback) items = [fallback];
    }
    if (items.length === 0) return 'empty';

    try {
      modalInstance ??= await loadModal();
      modalInstance.open({
        anchor: anchor ?? article,
        handle: items[0]!.handle,
        items,
        lang: getLang(),
      });
      return 'opened';
    } catch {
      // 懒加载失败时退回直接复制 Markdown
      const md = renderThreadMarkdown(items[0]!.handle, items);
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(md);
          return 'copied';
        } catch {
          return 'failed';
        }
      }
      return 'failed';
    }
  };

  const clearDom = (): void => {
    modalInstance?.close();
    modalInstance?.dispose?.();
    modalInstance = null;
    document.getElementById(READER_STYLE_ID)?.remove();
  };

  return {
    recordTweets(tweets: readonly SanitizedTweetStat[]): void {
      for (const t of tweets) {
        const mediaUrls = (t.mediaItems ?? []).filter((m) => m.kind === 'photo').map((m) => m.url);
        if (mediaUrls.length === 0 && t.mediaUrl) mediaUrls.push(t.mediaUrl);
        tweetCache.set(t.postId, {
          postId: t.postId,
          handle: t.handle,
          displayName: t.displayName,
          text: t.snippet ?? '',
          createdAt: t.createdAt,
          inReplyToId: t.inReplyToId,
          lang: t.lang,
          mediaUrls,
        });
        while (tweetCache.size > MAX_TWEET_CACHE) {
          const oldest = tweetCache.keys().next().value;
          if (!oldest) break;
          tweetCache.delete(oldest);
        }
      }
    },
    getThreadCount,
    openForArticle,
    setEnabled(next: boolean): void {
      enabledOverride = next;
      if (!next) clearDom();
    },
    close(): void {
      modalInstance?.close();
    },
    dispose(): void {
      clearDom();
    },
  };
}
