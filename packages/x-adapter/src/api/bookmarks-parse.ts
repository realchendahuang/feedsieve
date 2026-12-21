/**
 * X 书签与串推（Self-Thread）纯被动解析器（零网络请求、纯函数）。
 *
 * 为活体书签库提供底层响应解析能力，直接复用 `parse.ts` 的 `parseTweetResult`，
 * 不新增网络调用，不破坏任何既有时间线解析路径：
 * - 书签列表：`Bookmarks` / `BookmarkTimeline` / `BookmarkSearchTimeline` / `BookmarkFolderTimeline`
 * - 书签写操作：`CreateBookmark` / `DeleteBookmark` / `BookmarksAllDelete`（含 Relay 别名）
 * - 串推重建：`TweetDetail` 中同一作者连续自回复链路（`parseThreadFromTweetDetail` / `extractSelfThread`）
 *
 * 任何未知或损坏响应均安全返回 `null`，绝不 throw。
 */

import { parseTweetResult, type ParsedTweet, type ParsedTweetAuthor } from './parse';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

export const BOOKMARK_TIMELINE_GRAPHQL_OPERATIONS = [
  'Bookmarks',
  'BookmarkTimeline',
  'BookmarkSearchTimeline',
  'BookmarkFolderTimeline',
  'bookmarksQuery',
  'bookmarkTimelineQuery',
] as const;

export const BOOKMARK_CREATE_OPERATIONS = [
  'CreateBookmark',
  'BookmarkCreate',
  'createBookmarkMutation',
] as const;

export const BOOKMARK_DELETE_OPERATIONS = [
  'DeleteBookmark',
  'BookmarkDelete',
  'deleteBookmarkMutation',
] as const;

export const BOOKMARK_DELETE_ALL_OPERATIONS = [
  'BookmarksAllDelete',
  'DeleteAllBookmarks',
  'deleteAllBookmarksMutation',
] as const;

export const BOOKMARK_GRAPHQL_OPERATIONS = [
  ...BOOKMARK_TIMELINE_GRAPHQL_OPERATIONS,
  ...BOOKMARK_CREATE_OPERATIONS,
  ...BOOKMARK_DELETE_OPERATIONS,
  ...BOOKMARK_DELETE_ALL_OPERATIONS,
] as const;

export type BookmarkGraphqlOperation = (typeof BOOKMARK_GRAPHQL_OPERATIONS)[number];

const TIMELINE_OP_SET: ReadonlySet<string> = new Set(BOOKMARK_TIMELINE_GRAPHQL_OPERATIONS);
const CREATE_OP_SET: ReadonlySet<string> = new Set(BOOKMARK_CREATE_OPERATIONS);
const DELETE_OP_SET: ReadonlySet<string> = new Set(BOOKMARK_DELETE_OPERATIONS);
const DELETE_ALL_OP_SET: ReadonlySet<string> = new Set(BOOKMARK_DELETE_ALL_OPERATIONS);
const TWEET_DETAIL_OP_SET: ReadonlySet<string> = new Set([
  'TweetDetail',
  'CachedFocalTweetQuery',
  'TweetResultById',
  'TweetResultByRestId',
]);

const X_GRAPHQL_HOST_RE = /^(?:(?:api|mobile|pro)\.)?(?:x|twitter)\.com$/i;
const GRAPHQL_OP_PATH_RE = /^\/(?:i\/api\/)?graphql\/[\w-]{1,128}\/([A-Za-z][A-Za-z0-9_]*)$/;
const GRAPHQL_BARE_PATH_RE = /^\/(?:i\/api\/)?graphql\/?$/;
const OPERATION_NAME_RE = /^[A-Za-z][A-Za-z0-9_]*$/;
const POST_ID_RE = /^\d{1,25}$/;
const MAX_URLS_PER_TWEET = 20;

/** 书签 / 串推场景下的增强推文结构（完全兼容 ParsedTweet）。 */
export interface ParsedBookmarkTweet extends ParsedTweet {
  /** 会话 ID（X conversation_id_str），用于聚合同一串推。 */
  conversationId?: string;
  /** X 时间线条目 sortIndex，保留书签收藏顺序。 */
  sortIndex?: string;
  /** 推文正文与长帖中的展开外链（https/http，去重）。 */
  urls?: string[];
  /** 推文全部媒体图片/视频封面 URL（去重，含长文章封面）。 */
  mediaUrls?: string[];
  /** 被引用的原帖（Quote Tweet）。 */
  quotedTweet?: ParsedTweet;
}

/** 从 TweetDetail（或推文集合）重建的同一作者串推。 */
export interface ParsedThread {
  /** 串推根帖 ID。 */
  rootPostId: string;
  /** 会话 ID（缺失时回退为 rootPostId）。 */
  conversationId: string;
  /** 触发解析的焦点帖 ID（与根帖不同时提供）。 */
  focalPostId?: string;
  /** 串推作者信息。 */
  author: ParsedTweetAuthor;
  /** 按根到尾顺序排列的同一作者串推节点。 */
  tweets: ParsedBookmarkTweet[];
  /** 以双换行拼接的完整串推文本，便于本地全文检索。 */
  combinedText: string;
  /** 响应中是否存在未展开的后续串推游标（ShowMoreThreads / ShowMore）。 */
  hasMore: boolean;
}

export interface ParsedBookmarkListEvent {
  kind: 'list';
  operation: string;
  capturedAt: number;
  tweets: ParsedBookmarkTweet[];
  bottomCursor?: string;
  topCursor?: string;
  folderId?: string;
}

export interface ParsedBookmarkCreateEvent {
  kind: 'create';
  operation: string;
  capturedAt: number;
  postId: string;
  folderId?: string;
}

export interface ParsedBookmarkDeleteEvent {
  kind: 'delete';
  operation: string;
  capturedAt: number;
  postId: string;
}

export interface ParsedBookmarkDeleteAllEvent {
  kind: 'delete_all';
  operation: string;
  capturedAt: number;
}

export interface ParsedBookmarkThreadEvent {
  kind: 'thread';
  operation: string;
  capturedAt: number;
  thread: ParsedThread;
}

export type ParsedBookmarkEvent =
  | ParsedBookmarkListEvent
  | ParsedBookmarkCreateEvent
  | ParsedBookmarkDeleteEvent
  | ParsedBookmarkDeleteAllEvent
  | ParsedBookmarkThreadEvent;

export interface ParseBookmarkTimelineOptions {
  operation?: string;
  folderId?: string;
  now?: number;
}

export interface ParseThreadOptions {
  /** 已知焦点帖 ID（如 TweetDetail 请求 variables.focalTweetId）。 */
  focalPostId?: string;
  /** 判定为有效串推的最少同作者推文数；直接调用默认 1，经 parseBookmarkResponse 默认 2。 */
  minTweets?: number;
}

export interface ParseBookmarkResponseOptions {
  /** 裸 `/graphql` POST 透传的 operationName。 */
  operationName?: string | null;
  /** 原始请求体（JSON 字符串或对象），用于提取 mutation variables / focalTweetId / folderId。 */
  requestBody?: unknown;
  /** 自定义时间戳（Unix 毫秒，测试用）。 */
  now?: number;
  /** TweetDetail 识别为 thread 事件的最小同作者推文数，默认 2（避免单条帖子噪音）。 */
  minThreadTweets?: number;
}

export function isBookmarkTimelineOperation(operation: string | null | undefined): boolean {
  return typeof operation === 'string' && TIMELINE_OP_SET.has(operation);
}

export function isBookmarkMutationOperation(operation: string | null | undefined): boolean {
  return (
    typeof operation === 'string' &&
    (CREATE_OP_SET.has(operation) ||
      DELETE_OP_SET.has(operation) ||
      DELETE_ALL_OP_SET.has(operation))
  );
}

export function isBookmarkOperation(operation: string | null | undefined): boolean {
  return isBookmarkTimelineOperation(operation) || isBookmarkMutationOperation(operation);
}

function asObj(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asPostId(value: unknown): string | undefined {
  const raw = typeof value === 'number' ? String(value) : value;
  return typeof raw === 'string' && POST_ID_RE.test(raw) ? raw : undefined;
}

function asFolderId(value: unknown): string | undefined {
  const raw = typeof value === 'number' ? String(value) : value;
  return typeof raw === 'string' && /^[\w-]{1,64}$/.test(raw) ? raw : undefined;
}

function instructionType(instruction: Json): string {
  return String(instruction?.type ?? instruction?.__typename ?? '');
}

function isPromotedItem(entryId: string, itemContent: Json, container?: Json): boolean {
  return (
    entryId.startsWith('promoted-tweet') ||
    entryId.includes('promoted-tweet') ||
    Boolean(
      itemContent?.promotedMetadata ||
      itemContent?.promoted_metadata ||
      container?.promotedMetadata ||
      container?.promoted_metadata,
    )
  );
}

function unwrapTweetNode(result: Json): Json {
  let node = result;
  if (node?.__typename === 'TweetWithVisibilityResults') {
    node = node.tweet;
  }
  const retweeted =
    node?.legacy?.retweeted_status_result?.result ??
    node?.legacy?.retweeted_status_results?.result ??
    node?.retweeted_status_results?.result;
  if (retweeted) {
    node = retweeted;
    if (node?.__typename === 'TweetWithVisibilityResults') {
      node = node.tweet;
    }
  }
  return node;
}

function isHttpUrl(value: unknown): value is string {
  return typeof value === 'string' && (value.startsWith('https://') || value.startsWith('http://'));
}

function extractExpandedUrls(node: Json): string[] | undefined {
  const sources = [
    node?.legacy?.entities?.urls,
    node?.url_entities,
    node?.note_tweet?.note_tweet_results?.result?.entity_set?.urls,
  ];
  const out: string[] = [];
  for (const source of sources) {
    if (!Array.isArray(source)) continue;
    for (const item of source) {
      const candidate = item?.expanded_url ?? item?.url;
      if (isHttpUrl(candidate) && !out.includes(candidate)) {
        out.push(candidate);
        if (out.length >= MAX_URLS_PER_TWEET) return out;
      }
    }
  }
  return out.length > 0 ? out : undefined;
}

function extractMediaUrls(node: Json): string[] | undefined {
  const out: string[] = [];
  const push = (value: unknown): void => {
    if (typeof value === 'string' && value.startsWith('https://') && !out.includes(value)) {
      if (out.length < MAX_URLS_PER_TWEET) out.push(value);
    }
  };
  const legacyMedia = node?.legacy?.extended_entities?.media;
  const xwebMedia = node?.media_entities2;
  const mediaList =
    Array.isArray(legacyMedia) && legacyMedia.length > 0
      ? legacyMedia
      : Array.isArray(xwebMedia)
        ? xwebMedia
        : [];
  for (const item of mediaList) {
    push(item?.media_url_https);
  }
  push(node?.article?.article_results?.result?.cover_media?.media_info?.original_img_url);
  return out.length > 0 ? out : undefined;
}

function parseBookmarkTweetNode(
  rawResult: Json,
  isPromoted = false,
  sortIndex?: string,
  isPinned = false,
): ParsedBookmarkTweet | null {
  const base = parseTweetResult(rawResult, isPromoted);
  if (!base) return null;
  const inner = unwrapTweetNode(rawResult);
  const conversationId = asPostId(
    inner?.legacy?.conversation_id_str ??
      inner?.details?.conversation_id_str ??
      inner?.conversation_id_str,
  );
  const urls = extractExpandedUrls(inner);
  const mediaUrls = extractMediaUrls(inner);
  const quotedRaw = inner?.quoted_status_result?.result ?? inner?.quoted_tweet_results?.result;
  const quotedTweet = quotedRaw ? (parseTweetResult(quotedRaw, false) ?? undefined) : undefined;
  const cleanSortIndex =
    typeof sortIndex === 'string' && sortIndex.trim() ? sortIndex.trim() : undefined;

  return {
    ...base,
    ...(isPinned ? { isPinned: true } : {}),
    ...(conversationId ? { conversationId } : {}),
    ...(cleanSortIndex ? { sortIndex: cleanSortIndex } : {}),
    ...(urls ? { urls } : {}),
    ...(mediaUrls ? { mediaUrls } : {}),
    ...(quotedTweet ? { quotedTweet } : {}),
  };
}

function extractBookmarkInstructions(body: Json): Json[] | null {
  const candidates = [
    body?.data?.bookmark_timeline_v2?.timeline?.instructions,
    body?.data?.bookmark_timeline_v2?.instructions,
    body?.data?.bookmark_timeline?.timeline?.instructions,
    body?.data?.bookmark_search_timeline?.timeline?.instructions,
    body?.data?.bookmark_collection_timeline?.timeline?.instructions,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
  }
  return null;
}

function extractCursor(entry: Json): { kind: 'bottom' | 'top'; value: string } | null {
  const entryId = String(entry?.entryId ?? entry?.entry_id ?? '').toLowerCase();
  const content = entry?.content;
  const itemContent = content?.itemContent ?? content?.content;
  const cursorType = String(
    content?.cursorType ??
      content?.cursor_type ??
      itemContent?.cursorType ??
      itemContent?.cursor_type ??
      '',
  ).toLowerCase();
  const value = content?.value ?? itemContent?.value;
  if (typeof value !== 'string' || !value) return null;
  if (cursorType === 'bottom' || entryId.startsWith('cursor-bottom')) {
    return { kind: 'bottom', value };
  }
  if (cursorType === 'top' || entryId.startsWith('cursor-top')) {
    return { kind: 'top', value };
  }
  return null;
}

/**
 * 纯解析 X 书签时间线响应（Bookmarks / BookmarkTimeline / BookmarkSearchTimeline / BookmarkFolderTimeline）。
 * 未匹配到有效 instructions 结构时返回 null，避免误清空宿主缓存。
 */
export function parseBookmarkTimelineResponse(
  body: unknown,
  options: ParseBookmarkTimelineOptions = {},
): ParsedBookmarkListEvent | null {
  try {
    if (!body || typeof body !== 'object') return null;
    const instructions = extractBookmarkInstructions(body);
    if (!instructions) return null;

    const tweets: ParsedBookmarkTweet[] = [];
    const seenIds = new Set<string>();
    let bottomCursor: string | undefined;
    let topCursor: string | undefined;

    const pushTweet = (
      rawResult: Json,
      promoted: boolean,
      sortIndex: string | undefined,
      pinned: boolean,
    ): void => {
      if (promoted || !rawResult) return;
      const parsed = parseBookmarkTweetNode(rawResult, false, sortIndex, pinned);
      if (!parsed) return;
      if (parsed.postId) {
        if (seenIds.has(parsed.postId)) return;
        seenIds.add(parsed.postId);
      }
      tweets.push(parsed);
    };

    for (const instruction of instructions) {
      const entries: Array<{ entry: Json; pinned: boolean }> = [];
      for (const entry of Array.isArray(instruction?.entries) ? instruction.entries : []) {
        entries.push({ entry, pinned: false });
      }
      if (instructionType(instruction) === 'TimelinePinEntry' && instruction?.entry) {
        entries.push({ entry: instruction.entry, pinned: true });
      }

      for (const { entry, pinned } of entries) {
        const cursor = extractCursor(entry);
        if (cursor) {
          if (cursor.kind === 'bottom') bottomCursor = cursor.value;
          else topCursor = cursor.value;
          continue;
        }
        const entryId = String(entry?.entryId ?? entry?.entry_id ?? '');
        const sortIndex =
          typeof entry?.sortIndex === 'string'
            ? entry.sortIndex
            : typeof entry?.sort_index === 'string'
              ? entry.sort_index
              : undefined;
        const itemContent = entry?.content?.itemContent ?? entry?.content?.content;
        const items = entry?.content?.items;
        if (Array.isArray(items)) {
          for (const item of items) {
            const subEntryId = String(item?.entryId ?? item?.entry_id ?? '');
            const subContent = item?.item?.itemContent ?? item?.item?.content;
            const promoted =
              isPromotedItem(subEntryId, subContent, item?.item) ||
              isPromotedItem(entryId, itemContent, entry?.content);
            pushTweet(subContent?.tweet_results?.result, promoted, sortIndex, false);
          }
        } else if (itemContent?.tweet_results?.result) {
          pushTweet(
            itemContent.tweet_results.result,
            isPromotedItem(entryId, itemContent, entry?.content),
            sortIndex,
            pinned,
          );
        }
      }
    }

    const folderId = asFolderId(options.folderId);
    return {
      kind: 'list',
      operation: options.operation ?? 'Bookmarks',
      capturedAt: options.now ?? Date.now(),
      tweets,
      ...(bottomCursor ? { bottomCursor } : {}),
      ...(topCursor ? { topCursor } : {}),
      ...(folderId ? { folderId } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * 纯解析书签写操作（CreateBookmark / DeleteBookmark / BookmarksAllDelete）。
 * 当接口返回致命 GraphQL errors 或缺少有效 tweet_id 时安全返回 null。
 */
export function parseBookmarkMutationResponse(
  operation: string,
  variables: Record<string, unknown> | null,
  body: unknown,
  now: number = Date.now(),
): ParsedBookmarkCreateEvent | ParsedBookmarkDeleteEvent | ParsedBookmarkDeleteAllEvent | null {
  try {
    const res = asObj(body);
    if (!res) return null;
    const data = asObj(res.data);
    const hasErrors = Array.isArray(res.errors) && res.errors.length > 0;
    if (hasErrors && !data) return null;

    if (DELETE_ALL_OP_SET.has(operation)) {
      if (!data) return null;
      if ('tweet_bookmark_delete_all' in data && data.tweet_bookmark_delete_all === null) {
        return null;
      }
      if (hasErrors && !('tweet_bookmark_delete_all' in data)) return null;
      return { kind: 'delete_all', operation, capturedAt: now };
    }

    if (CREATE_OP_SET.has(operation)) {
      if (data && 'tweet_bookmark_put' in data && data.tweet_bookmark_put === null) {
        return null;
      }
      if (hasErrors && (!data || !('tweet_bookmark_put' in data))) return null;
      const putResult = asObj(data?.tweet_bookmark_put);
      const postId =
        asPostId(variables?.tweet_id) ??
        asPostId(variables?.tweetId) ??
        asPostId(variables?.post_id) ??
        asPostId(putResult?.tweet_id) ??
        asPostId(putResult?.rest_id);
      if (!postId) return null;
      const folderId = asFolderId(variables?.bookmark_collection_id ?? variables?.folder_id);
      return {
        kind: 'create',
        operation,
        capturedAt: now,
        postId,
        ...(folderId ? { folderId } : {}),
      };
    }

    if (DELETE_OP_SET.has(operation)) {
      if (data && 'tweet_bookmark_delete' in data && data.tweet_bookmark_delete === null) {
        return null;
      }
      if (hasErrors && (!data || !('tweet_bookmark_delete' in data))) return null;
      const delResult = asObj(data?.tweet_bookmark_delete);
      const postId =
        asPostId(variables?.tweet_id) ??
        asPostId(variables?.tweetId) ??
        asPostId(variables?.post_id) ??
        asPostId(delResult?.tweet_id) ??
        asPostId(delResult?.rest_id);
      if (!postId) return null;
      return {
        kind: 'delete',
        operation,
        capturedAt: now,
        postId,
      };
    }

    return null;
  } catch {
    return null;
  }
}

function isSameAuthor(a: ParsedTweetAuthor, b: ParsedTweetAuthor): boolean {
  if (a.xUserId && b.xUserId) {
    return a.xUserId === b.xUserId;
  }
  return a.handle.toLowerCase() === b.handle.toLowerCase();
}

/**
 * 从一组推文中提取同一作者的完整串推（Self-Thread）。
 *
 * 算法：
 * 1. 定位焦点帖（优先匹配 `focalPostId`，否则取第一条有效推文）；
 * 2. 沿 `inReplyToId` 向上追溯同作者祖先直至串推根帖（即使用户点开串推中间某一楼也能找回开头）；
 * 3. 从根帖向下沿同作者回复链依次串联，忽略第三方回复以及作者对第三方回复的分支；
 * 4. 兼容省略 `inReplyToId` 但同属 `conversationId` 的同作者串推节点。
 */
export function extractSelfThread(
  candidates: readonly ParsedBookmarkTweet[],
  options: ParseThreadOptions & { hasMore?: boolean } = {},
): ParsedThread | null {
  const minTweets = Math.max(1, options.minTweets ?? 1);
  type IdentifiedTweet = ParsedBookmarkTweet & { postId: string };
  const tweets: IdentifiedTweet[] = [];
  const byId = new Map<string, IdentifiedTweet>();
  for (const tweet of candidates) {
    if (tweet.isPromoted || tweet.isRetweet || !tweet.postId) continue;
    if (byId.has(tweet.postId)) continue;
    const identified: IdentifiedTweet = { ...tweet, postId: tweet.postId };
    byId.set(identified.postId, identified);
    tweets.push(identified);
  }
  if (tweets.length === 0) return null;

  const anchor = (options.focalPostId ? byId.get(options.focalPostId) : undefined) ?? tweets[0]!;

  // 1. 向上找同作者根帖
  let root = anchor;
  const upwardSeen = new Set<string>([root.postId]);
  const ancestorPath = new Set<string>([root.postId]);
  while (root.inReplyToId) {
    const parent = byId.get(root.inReplyToId);
    if (!parent || upwardSeen.has(parent.postId) || !isSameAuthor(parent.author, anchor.author)) {
      break;
    }
    upwardSeen.add(parent.postId);
    ancestorPath.add(parent.postId);
    root = parent;
  }

  // 2. 构建同作者子节点映射
  const childrenByParent = new Map<string, IdentifiedTweet[]>();
  for (const tweet of tweets) {
    if (!isSameAuthor(tweet.author, anchor.author) || !tweet.inReplyToId) continue;
    const list = childrenByParent.get(tweet.inReplyToId);
    if (list) list.push(tweet);
    else childrenByParent.set(tweet.inReplyToId, [tweet]);
  }

  // 3. 从根帖向下串联主链（有分支时优先通往焦点帖的路径，其次按发帖时间先后）
  const chain: IdentifiedTweet[] = [root];
  const inChain = new Set<string>([root.postId]);
  let tail = root;
  for (;;) {
    const children = (childrenByParent.get(tail.postId) ?? []).filter(
      (child) => !inChain.has(child.postId),
    );
    if (children.length === 0) break;
    let next = children.find((child) => ancestorPath.has(child.postId));
    if (!next) {
      next = [...children].toSorted((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))[0]!;
    }
    chain.push(next);
    inChain.add(next.postId);
    tail = next;
  }

  // 4. 兜底：若某些 Relay 载荷省略了 inReplyToId，按同作者 + 同 conversationId 追加
  const targetConversationId = root.conversationId ?? anchor.conversationId ?? root.postId;
  for (const tweet of tweets) {
    if (inChain.has(tweet.postId)) continue;
    if (!isSameAuthor(tweet.author, anchor.author)) continue;
    if (tweet.conversationId !== targetConversationId) continue;
    if (tweet.inReplyToId && !inChain.has(tweet.inReplyToId)) continue;
    chain.push(tweet);
    inChain.add(tweet.postId);
  }

  if (chain.length < minTweets) return null;

  const combinedText = chain
    .map((item) => item.text.trim())
    .filter(Boolean)
    .join('\n\n');

  return {
    rootPostId: root.postId,
    conversationId: targetConversationId,
    ...(anchor.postId !== root.postId ? { focalPostId: anchor.postId } : {}),
    author: root.author,
    tweets: chain,
    combinedText,
    hasMore: Boolean(options.hasMore),
  };
}

/**
 * 纯解析 X `TweetDetail` 响应中的作者串推（Self-Thread）。
 * 自动过滤广告与第三方评论，保留顺序与未展开标记 `hasMore`。
 */
export function parseThreadFromTweetDetail(
  body: unknown,
  options: ParseThreadOptions = {},
): ParsedThread | null {
  try {
    if (!body || typeof body !== 'object') return null;
    const json = body as Json;
    const instructions = json?.data?.threaded_conversation_with_injections_v2?.instructions;
    const tweets: ParsedBookmarkTweet[] = [];
    const seenIds = new Set<string>();
    let detectedFocalId: string | undefined = asPostId(options.focalPostId);
    let hasMore = false;

    const pushTweet = (rawResult: Json, promoted: boolean): ParsedBookmarkTweet | null => {
      if (promoted || !rawResult) return null;
      const parsed = parseBookmarkTweetNode(rawResult, false);
      if (!parsed?.postId) return null;
      if (seenIds.has(parsed.postId)) return null;
      seenIds.add(parsed.postId);
      tweets.push(parsed);
      return parsed;
    };

    const focalResult =
      json?.data?.tweet_result_by_rest_id?.result ?? json?.data?.tweetResult?.result;
    if (focalResult) {
      const focal = pushTweet(focalResult, false);
      if (focal?.postId && !detectedFocalId) {
        detectedFocalId = focal.postId;
      }
    }

    for (const instruction of Array.isArray(instructions) ? instructions : []) {
      for (const entry of Array.isArray(instruction?.entries) ? instruction.entries : []) {
        const entryId = String(entry?.entryId ?? entry?.entry_id ?? '');
        const itemContent = entry?.content?.itemContent ?? entry?.content?.content;
        const items = entry?.content?.items;

        if (Array.isArray(items)) {
          for (const item of items) {
            const subEntryId = String(item?.entryId ?? item?.entry_id ?? '');
            const subContent = item?.item?.itemContent ?? item?.item?.content;
            const cursorType = String(
              subContent?.cursorType ?? subContent?.cursor_type ?? '',
            ).toLowerCase();
            if (
              cursorType === 'showmorethreads' ||
              cursorType === 'showmore' ||
              subEntryId.toLowerCase().includes('cursor-showmore')
            ) {
              hasMore = true;
              continue;
            }
            const promoted =
              isPromotedItem(subEntryId, subContent, item?.item) ||
              isPromotedItem(entryId, itemContent, entry?.content);
            pushTweet(subContent?.tweet_results?.result, promoted);
          }
          continue;
        }

        const cursorType = String(
          entry?.content?.cursorType ??
            entry?.content?.cursor_type ??
            itemContent?.cursorType ??
            itemContent?.cursor_type ??
            '',
        ).toLowerCase();
        if (
          cursorType === 'showmorethreads' ||
          entryId.toLowerCase().includes('cursor-showmorethreads')
        ) {
          hasMore = true;
          continue;
        }

        if (itemContent?.tweet_results?.result) {
          const parsed = pushTweet(
            itemContent.tweet_results.result,
            isPromotedItem(entryId, itemContent, entry?.content),
          );
          // 顶部主帖条目通常是 `tweet-<id>` 且 displayType 为 Tweet / SelfThread
          if (parsed?.postId && !detectedFocalId && entryId.startsWith('tweet-')) {
            detectedFocalId = parsed.postId;
          }
        }
      }
    }

    if (tweets.length === 0) return null;
    return extractSelfThread(tweets, {
      ...(detectedFocalId ? { focalPostId: detectedFocalId } : {}),
      minTweets: options.minTweets ?? 1,
      hasMore,
    });
  } catch {
    return null;
  }
}

function extractOperationFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url, 'https://x.com');
    if (parsed.protocol !== 'https:' || !X_GRAPHQL_HOST_RE.test(parsed.hostname)) return null;
    const match = GRAPHQL_OP_PATH_RE.exec(parsed.pathname);
    return match ? match[1]! : null;
  } catch {
    return null;
  }
}

function isBareGraphqlUrl(url: string): boolean {
  try {
    const parsed = new URL(url, 'https://x.com');
    if (parsed.protocol !== 'https:' || !X_GRAPHQL_HOST_RE.test(parsed.hostname)) return false;
    return GRAPHQL_BARE_PATH_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

function parseBodyJson(requestBody: unknown): Record<string, unknown> | null {
  if (typeof requestBody === 'string') {
    if (!requestBody) return null;
    try {
      return asObj(JSON.parse(requestBody));
    } catch {
      return null;
    }
  }
  return asObj(requestBody);
}

function extractRequestVariables(
  url: string,
  requestBody?: unknown,
): Record<string, unknown> | null {
  const fromBody = asObj(parseBodyJson(requestBody)?.variables);
  if (fromBody) return fromBody;
  try {
    const raw = new URL(url, 'https://x.com').searchParams.get('variables');
    return raw ? asObj(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function extractOperationFromBody(requestBody: unknown): string | null {
  const op = parseBodyJson(requestBody)?.operationName;
  return typeof op === 'string' && OPERATION_NAME_RE.test(op) ? op : null;
}

/**
 * 统一被动书签与串推解析入口（零网络请求、纯解析）。
 *
 * 自动识别：
 * - `Bookmarks` / `BookmarkTimeline` / `BookmarkSearchTimeline` / `BookmarkFolderTimeline` -> `kind: 'list'`
 * - `CreateBookmark` / `DeleteBookmark` / `BookmarksAllDelete` -> `kind: 'create' | 'delete' | 'delete_all'`
 * - `TweetDetail` 含多条同作者串推 -> `kind: 'thread'`（默认至少 2 条同作者推文才产出，可通过 `minThreadTweets` 调整）
 * - 新版裸 `/graphql` 路径自动按 operationName 或响应体顶层形状兜底分发
 */
export function parseBookmarkResponse(
  url: string,
  body: unknown,
  options: ParseBookmarkResponseOptions = {},
): ParsedBookmarkEvent | null {
  try {
    if (!body || typeof body !== 'object') return null;
    const now = options.now ?? Date.now();
    const operation =
      (typeof options.operationName === 'string' && options.operationName
        ? options.operationName
        : null) ??
      extractOperationFromUrl(url) ??
      extractOperationFromBody(options.requestBody);
    const variables = extractRequestVariables(url, options.requestBody);

    if (operation) {
      if (isBookmarkTimelineOperation(operation)) {
        return parseBookmarkTimelineResponse(body, {
          operation,
          folderId: asFolderId(variables?.bookmark_collection_id ?? variables?.folder_id),
          now,
        });
      }
      if (isBookmarkMutationOperation(operation)) {
        return parseBookmarkMutationResponse(operation, variables, body, now);
      }
      if (TWEET_DETAIL_OP_SET.has(operation)) {
        const thread = parseThreadFromTweetDetail(body, {
          focalPostId: asPostId(variables?.focalTweetId ?? variables?.tweet_id),
          minTweets: options.minThreadTweets ?? 2,
        });
        return thread ? { kind: 'thread', operation, capturedAt: now, thread } : null;
      }
      return null;
    }

    if (!isBareGraphqlUrl(url)) return null;

    // 裸 /graphql 路径下按响应体顶层形状兜底
    const data = asObj((body as Record<string, unknown>).data);
    if (!data) return null;

    if (extractBookmarkInstructions(body)) {
      return parseBookmarkTimelineResponse(body, {
        operation: 'BookmarkTimeline',
        folderId: asFolderId(variables?.bookmark_collection_id ?? variables?.folder_id),
        now,
      });
    }
    if ('tweet_bookmark_put' in data) {
      return parseBookmarkMutationResponse('CreateBookmark', variables, body, now);
    }
    if ('tweet_bookmark_delete' in data) {
      return parseBookmarkMutationResponse('DeleteBookmark', variables, body, now);
    }
    if ('tweet_bookmark_delete_all' in data) {
      return parseBookmarkMutationResponse('BookmarksAllDelete', variables, body, now);
    }
    if (
      asObj(data.threaded_conversation_with_injections_v2)?.instructions ||
      asObj(data.tweet_result_by_rest_id)?.result ||
      asObj(data.tweetResult)?.result
    ) {
      const thread = parseThreadFromTweetDetail(body, {
        focalPostId: asPostId(variables?.focalTweetId ?? variables?.tweet_id),
        minTweets: options.minThreadTweets ?? 2,
      });
      return thread ? { kind: 'thread', operation: 'TweetDetail', capturedAt: now, thread } : null;
    }

    return null;
  } catch {
    return null;
  }
}
