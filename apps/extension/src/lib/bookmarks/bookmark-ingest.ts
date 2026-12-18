/**
 * 活体书签与串推被动收割桥（ISOLATED world 消毒 + Background Worker 消息路由）。
 *
 * 严格红线：
 * - 100% 被动接收用户正常浏览 / 点书签 / 打开串推详情时 X 已返回的响应；
 * - 绝不主动发请求、绝不自动翻页；
 * - 100% 写入本机扩展侧 IndexedDB（BookmarkStore），绝不上传到任何远程服务器；
 * - 跨 world CustomEvent detail 视作不可信输入，所有字段先经严格形态消毒再入库。
 */
import type {
  ParsedBookmarkEvent,
  ParsedBookmarkTweet,
  ParsedMediaKind,
  ParsedThread,
  ParsedTweet,
  ParsedTweetAuthor,
  ParsedTweetMetrics,
} from '@feedsieve/x-adapter';
import { normalizeStrictHandle, sanitizeXUserId } from '../platform/xhr-bridge-guard';
import {
  BookmarkStore,
  getDefaultBookmarkStore,
  type BookmarkDeleteMode,
  type BookmarkSearchQuery,
  type BookmarkSearchResult,
  type BookmarkStats,
  type IngestBookmarkResult,
} from './bookmark-store';
import {
  buildObsidianFilename,
  renderObsidianBookmarkNote,
  type RenderObsidianOptions,
} from './markdown-export';

export const BOOKMARK_INGEST_MESSAGE = 'feedsieve:bookmarks-ingest';
export const BOOKMARK_SEARCH_MESSAGE = 'feedsieve:bookmarks-search';
export const BOOKMARK_STATS_MESSAGE = 'feedsieve:bookmarks-stats';
export const BOOKMARK_EXPORT_MARKDOWN_MESSAGE = 'feedsieve:bookmarks-export-markdown';
export const BOOKMARK_UPDATED_MESSAGE = 'feedsieve:bookmarks-updated';

const POST_ID_RE = /^\d{1,25}$/;
const FOLDER_ID_RE = /^[\w-]{1,64}$/;
const OPERATION_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const TWIMG_URL_RE = /^https:\/\/pbs\.twimg\.com\/[\w./?=&%-]{1,400}$/;
const MEDIA_KINDS: ReadonlySet<ParsedMediaKind> = new Set([
  'none',
  'photo',
  'video',
  'gif',
  'mixed',
]);

const TIMESTAMP_MIN = Date.UTC(2006, 0, 1);
const TIMESTAMP_MAX = Date.UTC(2100, 0, 1);
const COUNT_MAX = 1e13;
const MAX_TWEETS_PER_EVENT = 200;
const MAX_THREAD_TWEETS = 120;
const MAX_TEXT_LENGTH = 64_000;
const MAX_DISPLAY_NAME_LENGTH = 80;
const MAX_ARTICLE_TITLE_LENGTH = 300;
const MAX_ARTICLE_PREVIEW_LENGTH = 4_000;
const MAX_URLS_PER_TWEET = 20;
const MAX_URL_LENGTH = 1_024;
const MAX_EXPORT_LIMIT = 5_000;

export interface BookmarkMarkdownFile {
  filename: string;
  tweetId: string;
  authorHandle: string;
  markdown: string;
}

export interface BookmarkMarkdownExportResult {
  count: number;
  exportedAt: number;
  files: BookmarkMarkdownFile[];
  bundleMarkdown: string;
}

function asObj(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function sanitizePostId(value: unknown): string | undefined {
  return typeof value === 'string' && POST_ID_RE.test(value) ? value : undefined;
}

function sanitizeFolderId(value: unknown): string | undefined {
  return typeof value === 'string' && FOLDER_ID_RE.test(value) ? value : undefined;
}

function sanitizeTimestamp(value: unknown): number | undefined {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= TIMESTAMP_MIN &&
    value <= TIMESTAMP_MAX
    ? value
    : undefined;
}

function sanitizeCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= COUNT_MAX
    ? value
    : undefined;
}

function sanitizeString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

function sanitizeTwimgUrl(value: unknown): string | undefined {
  return typeof value === 'string' && TWIMG_URL_RE.test(value) ? value : undefined;
}

function sanitizeHttpUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_URL_LENGTH) {
    return undefined;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
}

function sanitizeUrlList(raw: unknown, twimgOnly: boolean): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const url = twimgOnly ? sanitizeTwimgUrl(item) : sanitizeHttpUrl(item);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push(url);
    if (out.length >= MAX_URLS_PER_TWEET) break;
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeMetrics(raw: unknown): ParsedTweetMetrics | undefined {
  const obj = asObj(raw);
  if (!obj) return undefined;
  const out: ParsedTweetMetrics = {};
  let hasAny = false;
  const keys: ReadonlyArray<keyof ParsedTweetMetrics> = [
    'views',
    'likes',
    'retweets',
    'replies',
    'quotes',
    'bookmarks',
  ];
  for (const key of keys) {
    const count = sanitizeCount(obj[key]);
    if (count !== undefined) {
      out[key] = count;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

function sanitizeAuthor(raw: unknown): ParsedTweetAuthor | null {
  const obj = asObj(raw);
  if (!obj) return null;
  const handle = normalizeStrictHandle(obj.handle);
  if (!handle) return null;
  const xUserId = sanitizeXUserId(obj.xUserId);
  const displayName = sanitizeString(obj.displayName, MAX_DISPLAY_NAME_LENGTH)?.trim();
  const avatarUrl = sanitizeTwimgUrl(obj.avatarUrl);
  const statsObj = asObj(obj.stats);
  const isBlueVerified =
    statsObj && typeof statsObj.isBlueVerified === 'boolean' ? statsObj.isBlueVerified : undefined;

  return {
    handle,
    ...(xUserId ? { xUserId } : {}),
    ...(displayName ? { displayName } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(isBlueVerified !== undefined ? { stats: { isBlueVerified } } : {}),
  };
}

function sanitizeBaseTweet(raw: unknown): ParsedTweet | null {
  const obj = asObj(raw);
  if (!obj) return null;
  const author = sanitizeAuthor(obj.author);
  if (!author) return null;
  const postId = sanitizePostId(obj.postId);
  const text = sanitizeString(obj.text, MAX_TEXT_LENGTH) ?? '';
  const createdAt = sanitizeTimestamp(obj.createdAt);
  const media: ParsedMediaKind = MEDIA_KINDS.has(obj.media as ParsedMediaKind)
    ? (obj.media as ParsedMediaKind)
    : 'none';
  const mediaUrl = sanitizeTwimgUrl(obj.mediaUrl);
  const metrics = sanitizeMetrics(obj.metrics);
  const inReplyToId = sanitizePostId(obj.inReplyToId);
  const inReplyToHandle = normalizeStrictHandle(obj.inReplyToHandle) ?? undefined;
  const articleTitle = sanitizeString(obj.articleTitle, MAX_ARTICLE_TITLE_LENGTH)?.trim();
  const articlePreview = sanitizeString(obj.articlePreview, MAX_ARTICLE_PREVIEW_LENGTH)?.trim();

  return {
    ...(postId ? { postId } : {}),
    author,
    text,
    isPromoted: false,
    isRetweet: obj.isRetweet === true,
    isReply: obj.isReply === true,
    isQuote: obj.isQuote === true,
    ...(createdAt !== undefined ? { createdAt } : {}),
    metrics: metrics ?? {},
    ...(obj.isPinned === true ? { isPinned: true } : {}),
    ...(obj.possiblySensitive === true ? { possiblySensitive: true } : {}),
    ...(inReplyToId ? { inReplyToId } : {}),
    ...(inReplyToHandle ? { inReplyToHandle } : {}),
    media,
    ...(mediaUrl ? { mediaUrl } : {}),
    ...(obj.isArticle === true ? { isArticle: true } : {}),
    ...(articleTitle ? { articleTitle } : {}),
    ...(articlePreview ? { articlePreview } : {}),
  };
}

export function sanitizeBookmarkTweet(raw: unknown): ParsedBookmarkTweet | null {
  const base = sanitizeBaseTweet(raw);
  if (!base || !base.postId) return null;
  const obj = raw as Record<string, unknown>;
  const conversationId = sanitizePostId(obj.conversationId);
  const sortIndex = sanitizeString(obj.sortIndex, 64)?.trim();
  const urls = sanitizeUrlList(obj.urls, false);
  const mediaUrls = sanitizeUrlList(obj.mediaUrls, true);
  const quotedTweet = obj.quotedTweet
    ? (sanitizeBaseTweet(obj.quotedTweet) ?? undefined)
    : undefined;

  return {
    ...base,
    ...(conversationId ? { conversationId } : {}),
    ...(sortIndex ? { sortIndex } : {}),
    ...(urls ? { urls } : {}),
    ...(mediaUrls ? { mediaUrls } : {}),
    ...(quotedTweet ? { quotedTweet } : {}),
  };
}

function sanitizeThread(raw: unknown): ParsedThread | null {
  const obj = asObj(raw);
  if (!obj) return null;
  const rootPostId = sanitizePostId(obj.rootPostId);
  if (!rootPostId) return null;
  const conversationId = sanitizePostId(obj.conversationId) ?? rootPostId;
  const focalPostId = sanitizePostId(obj.focalPostId);
  const author = sanitizeAuthor(obj.author);
  if (!author) return null;
  if (!Array.isArray(obj.tweets) || obj.tweets.length === 0) return null;

  const tweets: ParsedBookmarkTweet[] = [];
  for (const item of obj.tweets) {
    const clean = sanitizeBookmarkTweet(item);
    if (!clean) continue;
    tweets.push(clean);
    if (tweets.length >= MAX_THREAD_TWEETS) break;
  }
  if (tweets.length === 0) return null;

  const combinedText =
    sanitizeString(obj.combinedText, MAX_TEXT_LENGTH * 2)?.trim() ||
    tweets
      .map((item) => item.text.trim())
      .filter(Boolean)
      .join('\n\n');

  return {
    rootPostId,
    conversationId,
    ...(focalPostId ? { focalPostId } : {}),
    author,
    tweets,
    combinedText,
    hasMore: obj.hasMore === true,
  };
}

/**
 * 严格消毒跨 world 传来的 `ParsedBookmarkEvent`，抵御页面脚本事件伪造。
 * 任何非法载荷静默返回 `null`。
 */
export function sanitizeBookmarkEvent(raw: unknown): ParsedBookmarkEvent | null {
  const obj = asObj(raw);
  if (!obj) return null;
  const kind = obj.kind;
  const operation =
    typeof obj.operation === 'string' && OPERATION_RE.test(obj.operation) ? obj.operation : null;
  const capturedAt = sanitizeTimestamp(obj.capturedAt) ?? Date.now();
  if (!operation) return null;

  if (kind === 'list') {
    if (!Array.isArray(obj.tweets)) return null;
    const tweets: ParsedBookmarkTweet[] = [];
    for (const item of obj.tweets) {
      const clean = sanitizeBookmarkTweet(item);
      if (!clean) continue;
      tweets.push(clean);
      if (tweets.length >= MAX_TWEETS_PER_EVENT) break;
    }
    const bottomCursor = sanitizeString(obj.bottomCursor, 256)?.trim();
    const topCursor = sanitizeString(obj.topCursor, 256)?.trim();
    const folderId = sanitizeFolderId(obj.folderId);
    return {
      kind: 'list',
      operation,
      capturedAt,
      tweets,
      ...(bottomCursor ? { bottomCursor } : {}),
      ...(topCursor ? { topCursor } : {}),
      ...(folderId ? { folderId } : {}),
    };
  }

  if (kind === 'create') {
    const postId = sanitizePostId(obj.postId);
    if (!postId) return null;
    const folderId = sanitizeFolderId(obj.folderId);
    return {
      kind: 'create',
      operation,
      capturedAt,
      postId,
      ...(folderId ? { folderId } : {}),
    };
  }

  if (kind === 'delete') {
    const postId = sanitizePostId(obj.postId);
    if (!postId) return null;
    return {
      kind: 'delete',
      operation,
      capturedAt,
      postId,
    };
  }

  if (kind === 'delete_all') {
    return {
      kind: 'delete_all',
      operation,
      capturedAt,
    };
  }

  if (kind === 'thread') {
    const thread = sanitizeThread(obj.thread);
    if (!thread) return null;
    return {
      kind: 'thread',
      operation,
      capturedAt,
      thread,
    };
  }

  return null;
}

function sanitizeSearchQuery(raw: unknown): BookmarkSearchQuery {
  const obj = asObj(raw);
  if (!obj) return {};
  const sortBy =
    obj.sortBy === 'relevance' ||
    obj.sortBy === 'bookmarkedAt' ||
    obj.sortBy === 'createdAt' ||
    obj.sortBy === 'updatedAt'
      ? obj.sortBy
      : undefined;
  const limit =
    typeof obj.limit === 'number' && Number.isFinite(obj.limit)
      ? Math.max(1, Math.min(MAX_EXPORT_LIMIT, Math.floor(obj.limit)))
      : undefined;
  const offset =
    typeof obj.offset === 'number' && Number.isFinite(obj.offset)
      ? Math.max(0, Math.floor(obj.offset))
      : undefined;

  return {
    ...(typeof obj.query === 'string' ? { query: obj.query.slice(0, 200) } : {}),
    ...(typeof obj.authorHandle === 'string'
      ? { authorHandle: obj.authorHandle.slice(0, 32) }
      : {}),
    ...(typeof obj.folderId === 'string' ? { folderId: obj.folderId.slice(0, 64) } : {}),
    ...(typeof obj.hasMedia === 'boolean' ? { hasMedia: obj.hasMedia } : {}),
    ...(typeof obj.hasThread === 'boolean' ? { hasThread: obj.hasThread } : {}),
    ...(typeof obj.tag === 'string' ? { tag: obj.tag.slice(0, 64) } : {}),
    ...(typeof obj.includeDeleted === 'boolean' ? { includeDeleted: obj.includeDeleted } : {}),
    ...(sortBy ? { sortBy } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ...(offset !== undefined ? { offset } : {}),
  };
}

function sanitizeRenderOptions(raw: unknown): RenderObsidianOptions {
  const obj = asObj(raw);
  if (!obj) return {};
  const extraTags = Array.isArray(obj.extraTags)
    ? obj.extraTags
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .slice(0, 16)
    : undefined;
  return {
    ...(typeof obj.includeMedia === 'boolean' ? { includeMedia: obj.includeMedia } : {}),
    ...(typeof obj.includeLinks === 'boolean' ? { includeLinks: obj.includeLinks } : {}),
    ...(typeof obj.includeLocalNote === 'boolean'
      ? { includeLocalNote: obj.includeLocalNote }
      : {}),
    ...(extraTags ? { extraTags } : {}),
  };
}

function hasMutation(result: IngestBookmarkResult): boolean {
  switch (result.kind) {
    case 'list':
      return result.upserted > 0;
    case 'create':
      return result.created || result.restored;
    case 'delete':
      return result.affected;
    case 'delete_all':
      return result.cleared > 0;
    case 'thread':
      return result.updated > 0 || result.created;
  }
}

export interface BookmarkWorker {
  handleMessage(
    message: unknown,
  ):
    | Promise<
        | IngestBookmarkResult
        | BookmarkSearchResult
        | BookmarkStats
        | BookmarkMarkdownExportResult
        | null
      >
    | undefined;
}

/**
 * 后台书签消息处理器：将内容脚本被动收割的事件安全落盘至本机 IndexedDB，
 * 并向弹窗与 Local Bridge 暴露检索、统计与 Obsidian Markdown 导出接口。
 */
export function createBookmarkWorker(
  deps: {
    store?: BookmarkStore;
    broadcast?: (detail: { kind: ParsedBookmarkEvent['kind'] }) => void;
    now?: () => number;
  } = {},
): BookmarkWorker {
  const getStore = (): BookmarkStore => deps.store ?? getDefaultBookmarkStore();
  const now = deps.now ?? (() => Date.now());

  return {
    handleMessage(message: unknown) {
      const msg = asObj(message);
      if (!msg || typeof msg.type !== 'string') return undefined;

      if (msg.type === BOOKMARK_INGEST_MESSAGE) {
        const event = sanitizeBookmarkEvent(msg.event);
        if (!event) return Promise.resolve(null);
        const deleteMode: BookmarkDeleteMode = msg.deleteMode === 'hard' ? 'hard' : 'soft';
        const fallbackTweet = msg.fallbackTweet
          ? (sanitizeBookmarkTweet(msg.fallbackTweet) ?? undefined)
          : undefined;
        return getStore()
          .ingestBookmarkEvent(event, {
            deleteMode,
            ...(fallbackTweet ? { fallbackTweet } : {}),
          })
          .then((result) => {
            if (hasMutation(result)) {
              deps.broadcast?.({ kind: event.kind });
            }
            return result;
          });
      }

      if (msg.type === BOOKMARK_SEARCH_MESSAGE) {
        const query = sanitizeSearchQuery(msg.query);
        return getStore().searchBookmarks(query);
      }

      if (msg.type === BOOKMARK_STATS_MESSAGE) {
        return getStore().getBookmarkStats();
      }

      if (msg.type === BOOKMARK_EXPORT_MARKDOWN_MESSAGE) {
        const query = sanitizeSearchQuery(msg.query);
        const renderOptions = sanitizeRenderOptions(msg.options);
        const tweetIdSet = Array.isArray(msg.tweetIds)
          ? new Set(
              msg.tweetIds.filter(
                (id): id is string => typeof id === 'string' && POST_ID_RE.test(id),
              ),
            )
          : null;

        return getStore()
          .searchBookmarks({
            ...query,
            includeDeleted: false,
            limit: query.limit ?? MAX_EXPORT_LIMIT,
            offset: query.offset ?? 0,
          })
          .then((result): BookmarkMarkdownExportResult => {
            const records = tweetIdSet
              ? result.items.filter((item) => tweetIdSet.has(item.tweetId))
              : result.items;
            const files: BookmarkMarkdownFile[] = records.map((record) => ({
              filename: buildObsidianFilename(record),
              tweetId: record.tweetId,
              authorHandle: record.authorHandle,
              markdown: renderObsidianBookmarkNote(record, renderOptions),
            }));
            const bundleMarkdown = files.map((file) => file.markdown.trimEnd()).join('\n\n');
            return {
              count: files.length,
              exportedAt: now(),
              files,
              bundleMarkdown: bundleMarkdown ? `${bundleMarkdown}\n` : '',
            };
          });
      }

      return undefined;
    },
  };
}
