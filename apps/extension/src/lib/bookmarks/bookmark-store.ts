/**
 * 被动活体书签库（`BookmarkStore`）。
 *
 * 直接消费 Wave 1 `@feedsieve/x-adapter` 解析出的 `ParsedBookmarkEvent` 与 `ParsedThread`，
 * 写入本地 `FeedSieveIdb`（零网络请求、零云端上传），并提供：
 * - `ingestBookmarkEvent(event)`：`list` 批量入库、`create` 标记、`delete` 软删/移除、`delete_all` 清空、`thread` 串推补全；
 * - `ingestThreadForBookmark(thread)`：为已收藏帖子自动补全同作者串推全文；
 * - `searchBookmarks(query)`：覆盖正文、作者名/handle、引用帖文本、串推全文、本地标签/备注的本地极速混合检索；
 * - `getBookmarkStats()`：书签库实时统计摘要。
 */
import type {
  ParsedBookmarkEvent,
  ParsedBookmarkTweet,
  ParsedThread,
  ParsedTweet,
  ParsedTweetMetrics,
} from '@feedsieve/x-adapter';
import {
  type BookmarkIndexQuery,
  type BookmarkPageResult,
  type BookmarkQuotedTweet,
  type BookmarkRecord,
  type BookmarkThreadTweet,
  FeedSieveIdb,
  getDefaultFeedSieveIdb,
} from '../storage/idb-store';

export type { BookmarkQuotedTweet, BookmarkRecord, BookmarkThreadTweet };

export type BookmarkDeleteMode = 'soft' | 'hard';

export interface IngestBookmarkOptions {
  /** `delete` 事件的删除模式，默认 `'soft'`（软删除，保留可恢复性）。 */
  deleteMode?: BookmarkDeleteMode;
  /** `create` 事件若能附带当前 DOM/缓存里的完整推文，可直接充实而非先建占位记录。 */
  fallbackTweet?: ParsedBookmarkTweet;
}

export type IngestBookmarkResult =
  | {
      kind: 'list';
      upserted: number;
      created: number;
      updated: number;
      skipped: number;
    }
  | {
      kind: 'create';
      tweetId: string;
      created: boolean;
      restored: boolean;
    }
  | {
      kind: 'delete';
      tweetId: string;
      mode: BookmarkDeleteMode;
      affected: boolean;
    }
  | {
      kind: 'delete_all';
      cleared: number;
    }
  | {
      kind: 'thread';
      matchedTweetIds: string[];
      updated: number;
      created: boolean;
    };

export interface IngestThreadOptions {
  now?: number;
  /** 当书签库里没有匹配帖子时，是否仍以串推根帖新建一条书签，默认 `false`（仅补全已收藏帖）。 */
  createIfMissing?: boolean;
  folderId?: string;
}

export interface IngestThreadResult {
  matchedTweetIds: string[];
  updated: number;
  created: boolean;
}

export type BookmarkSearchField =
  | 'text'
  | 'author'
  | 'quoted'
  | 'thread'
  | 'tag'
  | 'article'
  | 'note'
  | 'url';

export interface BookmarkSearchQuery {
  query?: string;
  authorHandle?: string;
  folderId?: string;
  hasMedia?: boolean;
  hasThread?: boolean;
  tag?: string;
  includeDeleted?: boolean;
  sortBy?: 'relevance' | 'bookmarkedAt' | 'createdAt' | 'updatedAt';
  limit?: number;
  offset?: number;
}

export interface BookmarkSearchHit {
  record: BookmarkRecord;
  score: number;
  matchedFields: BookmarkSearchField[];
}

export interface BookmarkSearchResult {
  items: BookmarkRecord[];
  hits: BookmarkSearchHit[];
  total: number;
  hasMore: boolean;
  offset: number;
  limit: number;
}

export interface BookmarkStats {
  total: number;
  activeCount: number;
  deletedCount: number;
  withMediaCount: number;
  withThreadCount: number;
  withQuoteCount: number;
  withArticleCount: number;
  withNoteCount: number;
  uniqueAuthors: number;
  folderCounts: Record<string, number>;
  tagCounts: Record<string, number>;
  topAuthors: Array<{ handle: string; displayName?: string; count: number }>;
  oldestBookmarkedAt?: number;
  newestBookmarkedAt?: number;
  lastUpdatedAt?: number;
}

export interface UpdateBookmarkMetaPatch {
  tags?: string[];
  folderId?: string;
  note?: string;
}

const MAX_TAGS_PER_BOOKMARK = 32;

function normalizeHandle(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

function normalizeTag(raw: string): string {
  return raw.trim().replace(/^#+/, '').replace(/\s+/g, '-');
}

function normalizeTags(raw: readonly string[] | undefined): string[] {
  if (!raw || raw.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = normalizeTag(item);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= MAX_TAGS_PER_BOOKMARK) break;
  }
  return out;
}

function dedupeStrings(values: readonly string[] | undefined): string[] | undefined {
  if (!values || values.length === 0) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const clean = value.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out.length > 0 ? out : undefined;
}

function mergeMetrics(
  existing: ParsedTweetMetrics | undefined,
  incoming: ParsedTweetMetrics | undefined,
): ParsedTweetMetrics | undefined {
  if (!existing && !incoming) return undefined;
  const merged: ParsedTweetMetrics = {};
  const keys: ReadonlyArray<keyof ParsedTweetMetrics> = [
    'views',
    'likes',
    'retweets',
    'replies',
    'quotes',
    'bookmarks',
  ];
  let hasAny = false;
  for (const key of keys) {
    const val = incoming?.[key] ?? existing?.[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      merged[key] = val;
      hasAny = true;
    }
  }
  return hasAny ? merged : undefined;
}

function toQuotedSnapshot(quoted: ParsedTweet | undefined): BookmarkQuotedTweet | undefined {
  if (!quoted) return undefined;
  return {
    ...(quoted.postId ? { postId: quoted.postId } : {}),
    authorHandle: normalizeHandle(quoted.author.handle),
    ...(quoted.author.displayName ? { authorDisplayName: quoted.author.displayName } : {}),
    text: quoted.text,
    ...(quoted.createdAt !== undefined ? { createdAt: quoted.createdAt } : {}),
    ...(quoted.media !== 'none' ? { media: quoted.media } : {}),
    ...(quoted.mediaUrl ? { mediaUrl: quoted.mediaUrl } : {}),
  };
}

function toThreadTweets(thread: ParsedThread): BookmarkThreadTweet[] {
  const out: BookmarkThreadTweet[] = [];
  const seen = new Set<string>();
  for (const tweet of thread.tweets) {
    const id = tweet.postId?.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const mediaUrls = dedupeStrings(
      tweet.mediaUrls ?? (tweet.mediaUrl ? [tweet.mediaUrl] : undefined),
    );
    const urls = dedupeStrings(tweet.urls);
    out.push({
      tweetId: id,
      text: tweet.text,
      ...(tweet.createdAt !== undefined ? { createdAt: tweet.createdAt } : {}),
      ...(tweet.media !== 'none' ? { media: tweet.media } : {}),
      ...(tweet.mediaUrl ? { mediaUrl: tweet.mediaUrl } : {}),
      ...(mediaUrls ? { mediaUrls } : {}),
      ...(urls ? { urls } : {}),
    });
  }
  return out;
}

function mergeTweetIntoRecord(
  tweet: ParsedBookmarkTweet,
  existing: BookmarkRecord | undefined,
  meta: {
    tweetId: string;
    bookmarkedAt: number;
    updatedAt: number;
    folderId?: string;
    source: BookmarkRecord['source'];
  },
): BookmarkRecord {
  const incomingHandle = normalizeHandle(tweet.author.handle);
  const authorHandle = incomingHandle || existing?.authorHandle || '';
  const authorDisplayName = tweet.author.displayName ?? existing?.authorDisplayName;
  const authorUserId = tweet.author.xUserId ?? existing?.authorUserId;
  const authorAvatarUrl = tweet.author.avatarUrl ?? existing?.authorAvatarUrl;
  const authorBlueVerified = tweet.author.stats?.isBlueVerified ?? existing?.authorBlueVerified;

  const incomingMediaUrls = dedupeStrings(
    tweet.mediaUrls ?? (tweet.mediaUrl ? [tweet.mediaUrl] : undefined),
  );
  const mediaUrls = incomingMediaUrls ?? existing?.mediaUrls;
  const mediaUrl = tweet.mediaUrl ?? mediaUrls?.[0] ?? existing?.mediaUrl;
  const media =
    tweet.media !== 'none'
      ? tweet.media
      : existing && existing.media !== 'none'
        ? existing.media
        : 'none';
  const urls = dedupeStrings(tweet.urls) ?? existing?.urls;
  const metrics = mergeMetrics(existing?.metrics, tweet.metrics);
  const quotedTweet = toQuotedSnapshot(tweet.quotedTweet) ?? existing?.quotedTweet;
  const isQuote = tweet.isQuote || Boolean(quotedTweet) || existing?.isQuote === true;
  const folderId = meta.folderId?.trim() || existing?.folderId || '';

  return {
    tweetId: meta.tweetId,
    authorHandle,
    ...(authorDisplayName ? { authorDisplayName } : {}),
    ...(authorUserId ? { authorUserId } : {}),
    ...(authorAvatarUrl ? { authorAvatarUrl } : {}),
    ...(authorBlueVerified !== undefined ? { authorBlueVerified } : {}),
    text: tweet.text || existing?.text || '',
    ...(tweet.createdAt !== undefined
      ? { createdAt: tweet.createdAt }
      : existing?.createdAt !== undefined
        ? { createdAt: existing.createdAt }
        : {}),
    bookmarkedAt:
      existing && existing.deletedAt === undefined ? existing.bookmarkedAt : meta.bookmarkedAt,
    updatedAt: meta.updatedAt,
    folderId,
    ...((tweet.sortIndex ?? existing?.sortIndex)
      ? { sortIndex: tweet.sortIndex ?? existing?.sortIndex }
      : {}),
    ...((tweet.conversationId ?? existing?.conversationId)
      ? { conversationId: tweet.conversationId ?? existing?.conversationId }
      : {}),
    media,
    ...(mediaUrl ? { mediaUrl } : {}),
    ...(mediaUrls ? { mediaUrls } : {}),
    ...(urls ? { urls } : {}),
    ...(metrics ? { metrics } : {}),
    ...(isQuote ? { isQuote: true } : {}),
    ...(quotedTweet ? { quotedTweet } : {}),
    ...((tweet.isArticle ?? existing?.isArticle)
      ? { isArticle: tweet.isArticle ?? existing?.isArticle }
      : {}),
    ...((tweet.articleTitle ?? existing?.articleTitle)
      ? { articleTitle: tweet.articleTitle ?? existing?.articleTitle }
      : {}),
    ...((tweet.articlePreview ?? existing?.articlePreview)
      ? { articlePreview: tweet.articlePreview ?? existing?.articlePreview }
      : {}),
    ...(existing?.threadTweets ? { threadTweets: existing.threadTweets } : {}),
    ...(existing?.threadCombinedText ? { threadCombinedText: existing.threadCombinedText } : {}),
    ...(existing?.threadHasMore !== undefined ? { threadHasMore: existing.threadHasMore } : {}),
    tags: existing?.tags ? [...existing.tags] : [],
    ...(existing?.note !== undefined ? { note: existing.note } : {}),
    source: meta.source,
  };
}

function recordHasMedia(record: BookmarkRecord): boolean {
  return (
    record.media !== 'none' ||
    Boolean(record.mediaUrl) ||
    (record.mediaUrls !== undefined && record.mediaUrls.length > 0)
  );
}

function recordHasThread(record: BookmarkRecord): boolean {
  return (
    (record.threadTweets !== undefined && record.threadTweets.length > 1) ||
    Boolean(record.threadCombinedText && record.threadCombinedText.trim().length > 0)
  );
}

/**
 * 解析搜索查询：支持 `"短语"` 精确匹配与空白分词（AND 语义）。
 */
function tokenizeQuery(rawQuery: string): string[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];
  const tokens: string[] = [];
  const re = /"([^"]+)"|(\S+)/g;
  let match: RegExpExecArray | null = re.exec(trimmed);
  while (match !== null) {
    const token = (match[1] ?? match[2] ?? '').trim().toLowerCase();
    if (token) tokens.push(token);
    match = re.exec(trimmed);
  }
  return tokens;
}

function scoreRecordAgainstQuery(
  record: BookmarkRecord,
  rawQuery: string,
  tokens: readonly string[],
): BookmarkSearchHit | null {
  if (tokens.length === 0) {
    return { record, score: 0, matchedFields: [] };
  }

  const textLower = record.text.toLowerCase();
  const handleLower = record.authorHandle.toLowerCase();
  const displayNameLower = (record.authorDisplayName ?? '').toLowerCase();
  const authorCombined = `${handleLower} @${handleLower} ${displayNameLower}`;
  const quotedLower = record.quotedTweet
    ? `${record.quotedTweet.text} ${record.quotedTweet.authorHandle} ${record.quotedTweet.authorDisplayName ?? ''}`.toLowerCase()
    : '';
  const threadLower = (
    record.threadCombinedText ??
    record.threadTweets?.map((t) => t.text).join('\n') ??
    ''
  ).toLowerCase();
  const articleLower = `${record.articleTitle ?? ''} ${record.articlePreview ?? ''}`.toLowerCase();
  const noteLower = (record.note ?? '').toLowerCase();
  const urlsLower = (record.urls ?? []).join(' ').toLowerCase();
  const tagsLower = record.tags.map((t) => t.toLowerCase());

  const matchedFieldSet = new Set<BookmarkSearchField>();
  let totalScore = 0;

  for (const token of tokens) {
    const bareHandle = token.startsWith('@') ? token.slice(1) : token;
    const bareTag = token.startsWith('#') ? token.slice(1) : token;
    let tokenScore = 0;

    if (bareTag && tagsLower.some((tag) => tag === bareTag)) {
      tokenScore += 32;
      matchedFieldSet.add('tag');
    } else if (bareTag && tagsLower.some((tag) => tag.includes(bareTag))) {
      tokenScore += 20;
      matchedFieldSet.add('tag');
    }

    if (bareHandle && handleLower === bareHandle) {
      tokenScore += 30;
      matchedFieldSet.add('author');
    } else if (authorCombined.includes(token)) {
      tokenScore += 18;
      matchedFieldSet.add('author');
    }

    if (articleLower && articleLower.includes(token)) {
      tokenScore += 16;
      matchedFieldSet.add('article');
    }

    if (textLower.includes(token)) {
      tokenScore += 14;
      matchedFieldSet.add('text');
    }

    if (quotedLower && quotedLower.includes(token)) {
      tokenScore += 10;
      matchedFieldSet.add('quoted');
    }

    if (threadLower && threadLower.includes(token)) {
      tokenScore += 8;
      matchedFieldSet.add('thread');
    }

    if (noteLower && noteLower.includes(token)) {
      tokenScore += 8;
      matchedFieldSet.add('note');
    }

    if (urlsLower && urlsLower.includes(token)) {
      tokenScore += 5;
      matchedFieldSet.add('url');
    }

    // AND 语义：每个词元必须至少命中一个字段
    if (tokenScore === 0) {
      return null;
    }
    totalScore += tokenScore;
  }

  // 完整短语额外加分
  const fullLower = rawQuery.trim().toLowerCase();
  if (tokens.length > 1) {
    if (textLower.includes(fullLower) || articleLower.includes(fullLower)) {
      totalScore += 25;
    } else if (threadLower.includes(fullLower) || quotedLower.includes(fullLower)) {
      totalScore += 12;
    }
  }

  return {
    record,
    score: totalScore,
    matchedFields: Array.from(matchedFieldSet),
  };
}

export class BookmarkStore {
  readonly idb: FeedSieveIdb;

  constructor(idb?: FeedSieveIdb) {
    this.idb = idb ?? getDefaultFeedSieveIdb();
  }

  async getBookmark(tweetId: string): Promise<BookmarkRecord | undefined> {
    return this.idb.getBookmark(tweetId);
  }

  async queryBookmarks(query?: BookmarkIndexQuery): Promise<BookmarkPageResult> {
    return this.idb.queryBookmarksByIndex(query);
  }

  /**
   * 消费 `@feedsieve/x-adapter` 解析出的书签事件：
   * - `list`：批量入库/更新（保留本地标签、备注与已补全串推）；
   * - `create`：标记书签（或恢复已软删条目 / 建占位等待后续补全）；
   * - `delete`：默认软删除（支持 `deleteMode: 'hard'` 物理删除）；
   * - `delete_all`：清空本地书签表；
   * - `thread`：为已收藏帖子补全串推全文。
   */
  async ingestBookmarkEvent(
    event: ParsedBookmarkEvent,
    options: IngestBookmarkOptions = {},
  ): Promise<IngestBookmarkResult> {
    switch (event.kind) {
      case 'list': {
        let created = 0;
        let updated = 0;
        let skipped = 0;
        const recordsToPut: BookmarkRecord[] = [];
        const seenInBatch = new Set<string>();

        for (let i = 0; i < event.tweets.length; i++) {
          const tweet = event.tweets[i];
          const tweetId = tweet?.postId?.trim();
          if (!tweet || !tweetId || seenInBatch.has(tweetId)) {
            skipped++;
            continue;
          }
          seenInBatch.add(tweetId);
          const existing = await this.idb.getBookmark(tweetId);
          const merged = mergeTweetIntoRecord(tweet, existing, {
            tweetId,
            bookmarkedAt: Math.max(0, event.capturedAt - i),
            updatedAt: event.capturedAt,
            folderId: event.folderId,
            source: 'timeline',
          });
          recordsToPut.push(merged);
          if (existing) {
            updated++;
          } else {
            created++;
          }
        }

        const upserted = await this.idb.putBookmarks(recordsToPut);
        return { kind: 'list', upserted, created, updated, skipped };
      }

      case 'create': {
        const tweetId = event.postId.trim();
        const existing = await this.idb.getBookmark(tweetId);
        const restored = existing?.deletedAt !== undefined;
        let next: BookmarkRecord;

        if (options.fallbackTweet) {
          next = mergeTweetIntoRecord(options.fallbackTweet, existing, {
            tweetId,
            bookmarkedAt: event.capturedAt,
            updatedAt: event.capturedAt,
            folderId: event.folderId,
            source: 'create',
          });
          next.bookmarkedAt = event.capturedAt;
        } else if (existing) {
          next = {
            ...existing,
            bookmarkedAt: event.capturedAt,
            updatedAt: event.capturedAt,
            folderId: event.folderId?.trim() || existing.folderId,
            deletedAt: undefined,
          };
        } else {
          next = {
            tweetId,
            authorHandle: '',
            text: '',
            bookmarkedAt: event.capturedAt,
            updatedAt: event.capturedAt,
            folderId: event.folderId?.trim() ?? '',
            media: 'none',
            tags: [],
            source: 'create',
          };
        }

        await this.idb.putBookmark(next);
        return { kind: 'create', tweetId, created: !existing, restored };
      }

      case 'delete': {
        const tweetId = event.postId.trim();
        const mode: BookmarkDeleteMode = options.deleteMode ?? 'soft';
        if (mode === 'hard') {
          const affected = await this.idb.deleteBookmark(tweetId);
          return { kind: 'delete', tweetId, mode, affected };
        }
        const existing = await this.idb.getBookmark(tweetId);
        if (!existing || existing.deletedAt !== undefined) {
          return { kind: 'delete', tweetId, mode, affected: false };
        }
        await this.idb.putBookmark(
          {
            ...existing,
            deletedAt: event.capturedAt,
            updatedAt: event.capturedAt,
          },
          { enforceCap: false },
        );
        return { kind: 'delete', tweetId, mode, affected: true };
      }

      case 'delete_all': {
        const cleared = await this.idb.countBookmarks({ includeDeleted: true });
        await this.idb.clearBookmarks();
        return { kind: 'delete_all', cleared };
      }

      case 'thread': {
        const res = await this.ingestThreadForBookmark(event.thread, { now: event.capturedAt });
        return { kind: 'thread', ...res };
      }
    }
  }

  /**
   * 为已收藏帖子补全同作者串推全文（支持按 rootPostId、focalPostId、串推任意节点 ID 或 conversationId 匹配）。
   */
  async ingestThreadForBookmark(
    thread: ParsedThread,
    options: IngestThreadOptions = {},
  ): Promise<IngestThreadResult> {
    const now = options.now ?? Date.now();
    const threadTweets = toThreadTweets(thread);
    const threadCombinedText =
      thread.combinedText.trim() ||
      threadTweets
        .map((t) => t.text.trim())
        .filter(Boolean)
        .join('\n\n');

    const candidateIds = new Set<string>();
    if (thread.rootPostId) candidateIds.add(thread.rootPostId.trim());
    if (thread.focalPostId) candidateIds.add(thread.focalPostId.trim());
    for (const item of threadTweets) {
      candidateIds.add(item.tweetId);
    }

    const matchedMap = new Map<string, BookmarkRecord>();
    for (const id of candidateIds) {
      if (!id) continue;
      const existing = await this.idb.getBookmark(id);
      if (existing && existing.deletedAt === undefined) {
        matchedMap.set(existing.tweetId, existing);
      }
    }

    // 若同作者同会话下还有其它已收藏节点，一并补全串推全文
    const authorHandle = normalizeHandle(thread.author.handle);
    if (authorHandle && thread.conversationId) {
      const byAuthor = await this.idb.queryBookmarksByIndex({
        index: 'authorHandle',
        equals: authorHandle,
        limit: Number.MAX_SAFE_INTEGER,
      });
      for (const item of byAuthor.items) {
        if (item.conversationId === thread.conversationId) {
          matchedMap.set(item.tweetId, item);
        }
      }
    }

    if (matchedMap.size === 0) {
      if (options.createIfMissing === true && thread.tweets.length > 0) {
        const rootTweet =
          thread.tweets.find((t) => t.postId === thread.rootPostId) ?? thread.tweets[0];
        if (rootTweet) {
          const record = mergeTweetIntoRecord(rootTweet, undefined, {
            tweetId: thread.rootPostId || rootTweet.postId || '',
            bookmarkedAt: now,
            updatedAt: now,
            folderId: options.folderId,
            source: 'thread',
          });
          record.conversationId = thread.conversationId;
          record.threadTweets = threadTweets;
          record.threadCombinedText = threadCombinedText;
          record.threadHasMore = thread.hasMore;
          if (!record.authorHandle && authorHandle) {
            record.authorHandle = authorHandle;
          }
          if (!record.authorDisplayName && thread.author.displayName) {
            record.authorDisplayName = thread.author.displayName;
          }
          await this.idb.putBookmark(record);
          return { matchedTweetIds: [record.tweetId], updated: 1, created: true };
        }
      }
      return { matchedTweetIds: [], updated: 0, created: false };
    }

    const tweetById = new Map<string, ParsedBookmarkTweet>();
    for (const t of thread.tweets) {
      if (t.postId) tweetById.set(t.postId, t);
    }
    const fallbackRoot = tweetById.get(thread.rootPostId) ?? thread.tweets[0];

    const updates: BookmarkRecord[] = [];
    for (const existing of matchedMap.values()) {
      const matchingParsed = tweetById.get(existing.tweetId) ?? fallbackRoot;
      let next: BookmarkRecord;
      if (matchingParsed && (!existing.text || !existing.authorHandle)) {
        next = mergeTweetIntoRecord(matchingParsed, existing, {
          tweetId: existing.tweetId,
          bookmarkedAt: existing.bookmarkedAt,
          updatedAt: now,
          folderId: options.folderId,
          source: existing.source ?? 'thread',
        });
      } else {
        next = {
          ...existing,
          updatedAt: now,
        };
      }

      if (!next.authorHandle && authorHandle) {
        next.authorHandle = authorHandle;
      }
      if (!next.authorDisplayName && thread.author.displayName) {
        next.authorDisplayName = thread.author.displayName;
      }
      next.conversationId = thread.conversationId || next.conversationId;
      next.threadTweets = threadTweets;
      next.threadCombinedText = threadCombinedText;
      next.threadHasMore = thread.hasMore;
      updates.push(next);
    }

    await this.idb.putBookmarks(updates, { enforceCap: false });
    return {
      matchedTweetIds: updates.map((item) => item.tweetId),
      updated: updates.length,
      created: false,
    };
  }

  /**
   * 更新单条书签的本地元数据（标签、文件夹、备注）。
   */
  async updateBookmarkMeta(
    tweetId: string,
    patch: UpdateBookmarkMetaPatch,
    now: number = Date.now(),
  ): Promise<BookmarkRecord | undefined> {
    const existing = await this.idb.getBookmark(tweetId);
    if (!existing) return undefined;

    const next: BookmarkRecord = {
      ...existing,
      ...(patch.tags !== undefined ? { tags: normalizeTags(patch.tags) } : {}),
      ...(patch.folderId !== undefined ? { folderId: patch.folderId.trim() } : {}),
      ...(patch.note !== undefined ? { note: patch.note } : {}),
      updatedAt: now,
    };

    await this.idb.putBookmark(next, { enforceCap: false });
    return next;
  }

  /**
   * 本地极速混合检索（结构化索引预筛 + 全文/作者/引用帖/串推/标签加权匹配）。
   */
  async searchBookmarks(query: BookmarkSearchQuery = {}): Promise<BookmarkSearchResult> {
    const includeDeleted = query.includeDeleted === true;
    const offset = Math.max(0, Math.floor(query.offset ?? 0));
    const limit = Math.max(0, Math.floor(query.limit ?? 50));
    const normalizedAuthor = query.authorHandle ? normalizeHandle(query.authorHandle) : undefined;
    const normalizedFolder = query.folderId !== undefined ? query.folderId.trim() : undefined;
    const normalizedTag = query.tag ? normalizeTag(query.tag).toLowerCase() : undefined;

    // 优先走二级索引缩小候选集
    let candidates: BookmarkRecord[];
    if (normalizedAuthor) {
      const page = await this.idb.queryBookmarksByIndex({
        index: 'authorHandle',
        equals: normalizedAuthor,
        includeDeleted,
        limit: Number.MAX_SAFE_INTEGER,
      });
      candidates = page.items;
    } else if (normalizedFolder !== undefined) {
      const page = await this.idb.queryBookmarksByIndex({
        index: 'folderId',
        equals: normalizedFolder,
        includeDeleted,
        limit: Number.MAX_SAFE_INTEGER,
      });
      candidates = page.items;
    } else {
      candidates = await this.idb.getAllBookmarks({ includeDeleted });
    }

    // 应用其余结构化过滤条件
    const filtered = candidates.filter((record) => {
      if (normalizedAuthor && record.authorHandle !== normalizedAuthor) return false;
      if (normalizedFolder !== undefined && record.folderId !== normalizedFolder) return false;
      if (query.hasMedia !== undefined && recordHasMedia(record) !== query.hasMedia) return false;
      if (query.hasThread !== undefined && recordHasThread(record) !== query.hasThread) {
        return false;
      }
      if (normalizedTag && !record.tags.some((t) => t.toLowerCase() === normalizedTag)) {
        return false;
      }
      return true;
    });

    const rawQuery = query.query ?? '';
    const tokens = tokenizeQuery(rawQuery);
    const hits: BookmarkSearchHit[] = [];

    for (const record of filtered) {
      const hit = scoreRecordAgainstQuery(record, rawQuery, tokens);
      if (hit) hits.push(hit);
    }

    const effectiveSort = query.sortBy ?? (tokens.length > 0 ? 'relevance' : 'bookmarkedAt');

    hits.sort((a, b) => {
      if (effectiveSort === 'relevance' && b.score !== a.score) {
        return b.score - a.score;
      }
      if (effectiveSort === 'createdAt') {
        const ca = a.record.createdAt ?? 0;
        const cb = b.record.createdAt ?? 0;
        if (cb !== ca) return cb - ca;
      }
      if (effectiveSort === 'updatedAt' && b.record.updatedAt !== a.record.updatedAt) {
        return b.record.updatedAt - a.record.updatedAt;
      }
      if (b.record.bookmarkedAt !== a.record.bookmarkedAt) {
        return b.record.bookmarkedAt - a.record.bookmarkedAt;
      }
      if (b.record.updatedAt !== a.record.updatedAt) {
        return b.record.updatedAt - a.record.updatedAt;
      }
      return b.record.tweetId.localeCompare(a.record.tweetId);
    });

    const total = hits.length;
    const pagedHits = hits.slice(offset, offset + limit);
    return {
      items: pagedHits.map((hit) => hit.record),
      hits: pagedHits,
      total,
      hasMore: offset + pagedHits.length < total,
      offset,
      limit,
    };
  }

  /**
   * 统计本地书签库概览摘要（默认基于有效书签，同时上报软删除总数）。
   */
  async getBookmarkStats(): Promise<BookmarkStats> {
    const all = await this.idb.getAllBookmarks({ includeDeleted: true });
    let activeCount = 0;
    let deletedCount = 0;
    let withMediaCount = 0;
    let withThreadCount = 0;
    let withQuoteCount = 0;
    let withArticleCount = 0;
    let withNoteCount = 0;

    const folderCounts: Record<string, number> = {};
    const tagCounts: Record<string, number> = {};
    const authorMap = new Map<string, { displayName?: string; count: number }>();

    let oldestBookmarkedAt: number | undefined;
    let newestBookmarkedAt: number | undefined;
    let lastUpdatedAt: number | undefined;

    for (const record of all) {
      if (lastUpdatedAt === undefined || record.updatedAt > lastUpdatedAt) {
        lastUpdatedAt = record.updatedAt;
      }
      if (record.deletedAt !== undefined) {
        deletedCount++;
        continue;
      }
      activeCount++;

      if (recordHasMedia(record)) withMediaCount++;
      if (recordHasThread(record)) withThreadCount++;
      if (record.isQuote || record.quotedTweet) withQuoteCount++;
      if (record.isArticle) withArticleCount++;
      if (record.note && record.note.trim().length > 0) withNoteCount++;

      const folderKey = record.folderId || 'uncategorized';
      folderCounts[folderKey] = (folderCounts[folderKey] ?? 0) + 1;

      for (const tag of record.tags) {
        tagCounts[tag] = (tagCounts[tag] ?? 0) + 1;
      }

      if (record.authorHandle) {
        const entry = authorMap.get(record.authorHandle);
        if (entry) {
          entry.count++;
          if (!entry.displayName && record.authorDisplayName) {
            entry.displayName = record.authorDisplayName;
          }
        } else {
          authorMap.set(record.authorHandle, {
            ...(record.authorDisplayName ? { displayName: record.authorDisplayName } : {}),
            count: 1,
          });
        }
      }

      if (oldestBookmarkedAt === undefined || record.bookmarkedAt < oldestBookmarkedAt) {
        oldestBookmarkedAt = record.bookmarkedAt;
      }
      if (newestBookmarkedAt === undefined || record.bookmarkedAt > newestBookmarkedAt) {
        newestBookmarkedAt = record.bookmarkedAt;
      }
    }

    const topAuthors = Array.from(authorMap.entries())
      .map(([handle, info]) => ({
        handle,
        ...(info.displayName ? { displayName: info.displayName } : {}),
        count: info.count,
      }))
      .toSorted((a, b) =>
        b.count !== a.count ? b.count - a.count : a.handle.localeCompare(b.handle),
      )
      .slice(0, 10);

    return {
      total: all.length,
      activeCount,
      deletedCount,
      withMediaCount,
      withThreadCount,
      withQuoteCount,
      withArticleCount,
      withNoteCount,
      uniqueAuthors: authorMap.size,
      folderCounts,
      tagCounts,
      topAuthors,
      ...(oldestBookmarkedAt !== undefined ? { oldestBookmarkedAt } : {}),
      ...(newestBookmarkedAt !== undefined ? { newestBookmarkedAt } : {}),
      ...(lastUpdatedAt !== undefined ? { lastUpdatedAt } : {}),
    };
  }
}

let defaultStore: BookmarkStore | null = null;

export function getDefaultBookmarkStore(): BookmarkStore {
  if (!defaultStore) {
    defaultStore = new BookmarkStore(getDefaultFeedSieveIdb());
  }
  return defaultStore;
}

export function resetDefaultBookmarkStoreForTests(): void {
  defaultStore = null;
}

export function ingestBookmarkEvent(
  event: ParsedBookmarkEvent,
  options?: IngestBookmarkOptions,
): Promise<IngestBookmarkResult> {
  return getDefaultBookmarkStore().ingestBookmarkEvent(event, options);
}

export function ingestThreadForBookmark(
  thread: ParsedThread,
  options?: IngestThreadOptions,
): Promise<IngestThreadResult> {
  return getDefaultBookmarkStore().ingestThreadForBookmark(thread, options);
}

export function searchBookmarks(query?: BookmarkSearchQuery): Promise<BookmarkSearchResult> {
  return getDefaultBookmarkStore().searchBookmarks(query);
}

export function getBookmarkStats(): Promise<BookmarkStats> {
  return getDefaultBookmarkStore().getBookmarkStats();
}
