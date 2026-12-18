import type { ParsedBookmarkEvent, ParsedBookmarkTweet, ParsedThread } from '@feedsieve/x-adapter';
import { beforeEach, describe, expect, it } from 'vitest';
import { FeedSieveIdb, resetDefaultFeedSieveIdbForTests } from '../storage/idb-store';
import {
  BookmarkStore,
  getBookmarkStats,
  ingestBookmarkEvent,
  ingestThreadForBookmark,
  resetDefaultBookmarkStoreForTests,
  searchBookmarks,
} from './bookmark-store';

function makeParsedTweet(
  postId: string,
  overrides: Partial<ParsedBookmarkTweet> = {},
): ParsedBookmarkTweet {
  return {
    postId,
    author: {
      handle: 'alice',
      displayName: 'Alice Dev',
      xUserId: '10001',
      avatarUrl: 'https://pbs.twimg.com/profile_images/alice.jpg',
      stats: { isBlueVerified: true },
    },
    text: `Tweet content ${postId}`,
    isRetweet: false,
    isPromoted: false,
    createdAt: 1_760_000_000_000,
    metrics: { views: 1200, likes: 45, retweets: 6, replies: 3, bookmarks: 19 },
    media: 'none',
    isReply: false,
    isQuote: false,
    ...overrides,
  };
}

describe('BookmarkStore', () => {
  let store: BookmarkStore;

  beforeEach(() => {
    resetDefaultBookmarkStoreForTests();
    resetDefaultFeedSieveIdbForTests();
    store = new BookmarkStore(new FeedSieveIdb({ forceMemory: true }));
  });

  it('ingestBookmarkEvent 处理 list 批量入库并保留已有本地标签、备注与串推', async () => {
    const firstList: ParsedBookmarkEvent = {
      kind: 'list',
      operation: 'Bookmarks',
      capturedAt: 1_760_100_000_000,
      folderId: 'ai-notes',
      tweets: [
        makeParsedTweet('101', {
          text: 'Local-first IndexedDB architecture for browser extensions',
          media: 'photo',
          mediaUrl: 'https://pbs.twimg.com/media/img1.jpg',
          mediaUrls: ['https://pbs.twimg.com/media/img1.jpg'],
          urls: ['https://example.com/idb-guide'],
          quotedTweet: {
            postId: '90',
            author: { handle: 'bob', displayName: 'Bob Systems' },
            text: 'Storage quota limits in Chromium MV3',
            isRetweet: false,
            isPromoted: false,
            metrics: {},
            media: 'none',
            isReply: false,
            isQuote: false,
          },
          isQuote: true,
        }),
        makeParsedTweet('102', {
          author: { handle: 'carol', displayName: 'Carol Rust' },
          text: 'Zero-dependency markdown rendering tricks',
        }),
      ],
    };

    const res1 = await store.ingestBookmarkEvent(firstList);
    expect(res1).toEqual({ kind: 'list', upserted: 2, created: 2, updated: 0, skipped: 0 });

    // 给 101 打标签与备注
    await store.updateBookmarkMeta('101', {
      tags: ['#Architecture', 'MV3', 'architecture'],
      note: '下周重构 storage 参考这篇',
    });

    // 再次收到 list 更新（指标变化、没有 folderId）时保留本地标签、备注、原 folderId 和原 bookmarkedAt
    const secondList: ParsedBookmarkEvent = {
      kind: 'list',
      operation: 'Bookmarks',
      capturedAt: 1_760_200_000_000,
      tweets: [
        makeParsedTweet('101', {
          text: 'Local-first IndexedDB architecture for browser extensions',
          metrics: { views: 2500, likes: 88 },
        }),
      ],
    };
    const res2 = await store.ingestBookmarkEvent(secondList);
    expect(res2).toEqual({ kind: 'list', upserted: 1, created: 0, updated: 1, skipped: 0 });

    const rec101 = await store.getBookmark('101');
    expect(rec101?.tags).toEqual(['Architecture', 'MV3']);
    expect(rec101?.note).toBe('下周重构 storage 参考这篇');
    expect(rec101?.folderId).toBe('ai-notes');
    expect(rec101?.bookmarkedAt).toBe(1_760_100_000_000);
    expect(rec101?.metrics?.views).toBe(2500);
    expect(rec101?.metrics?.bookmarks).toBe(19);
    expect(rec101?.quotedTweet?.authorHandle).toBe('bob');
  });

  it('ingestBookmarkEvent 处理 create 占位、后续补全、delete 软删/硬删与 delete_all 清空', async () => {
    // 1) create 创建占位记录
    const createRes = await store.ingestBookmarkEvent({
      kind: 'create',
      operation: 'CreateBookmark',
      capturedAt: 10_000,
      postId: '201',
      folderId: 'later',
    });
    expect(createRes).toEqual({ kind: 'create', tweetId: '201', created: true, restored: false });
    expect((await store.getBookmark('201'))?.folderId).toBe('later');

    // 2) list 到来后充实正文与作者，保留 bookmarkedAt 与 folderId
    await store.ingestBookmarkEvent({
      kind: 'list',
      operation: 'Bookmarks',
      capturedAt: 20_000,
      tweets: [makeParsedTweet('201', { text: 'Hydrated body after create' })],
    });
    const hydrated = await store.getBookmark('201');
    expect(hydrated?.text).toBe('Hydrated body after create');
    expect(hydrated?.bookmarkedAt).toBe(10_000);
    expect(hydrated?.folderId).toBe('later');

    // 3) 默认软删除：搜索不可见但记录可恢复
    const delSoft = await store.ingestBookmarkEvent({
      kind: 'delete',
      operation: 'DeleteBookmark',
      capturedAt: 30_000,
      postId: '201',
    });
    expect(delSoft).toEqual({ kind: 'delete', tweetId: '201', mode: 'soft', affected: true });
    expect((await store.searchBookmarks()).total).toBe(0);
    expect((await store.searchBookmarks({ includeDeleted: true })).total).toBe(1);

    // 4) 再次 create 自动恢复
    const restoreRes = await store.ingestBookmarkEvent({
      kind: 'create',
      operation: 'CreateBookmark',
      capturedAt: 40_000,
      postId: '201',
    });
    expect(restoreRes).toEqual({ kind: 'create', tweetId: '201', created: false, restored: true });
    expect((await store.searchBookmarks()).total).toBe(1);

    // 5) 硬删除彻底移除
    const delHard = await store.ingestBookmarkEvent(
      {
        kind: 'delete',
        operation: 'DeleteBookmark',
        capturedAt: 50_000,
        postId: '201',
      },
      { deleteMode: 'hard' },
    );
    expect(delHard).toEqual({ kind: 'delete', tweetId: '201', mode: 'hard', affected: true });
    expect(await store.getBookmark('201')).toBeUndefined();

    // 6) delete_all 清空
    await store.ingestBookmarkEvent({
      kind: 'list',
      operation: 'Bookmarks',
      capturedAt: 60_000,
      tweets: [makeParsedTweet('301'), makeParsedTweet('302')],
    });
    const clearRes = await store.ingestBookmarkEvent({
      kind: 'delete_all',
      operation: 'BookmarksAllDelete',
      capturedAt: 70_000,
    });
    expect(clearRes).toEqual({ kind: 'delete_all', cleared: 2 });
    expect((await store.getBookmarkStats()).total).toBe(0);
  });

  it('ingestThreadForBookmark 为已收藏帖子补全串推全文，不污染未收藏帖子', async () => {
    await store.ingestBookmarkEvent({
      kind: 'create',
      operation: 'CreateBookmark',
      capturedAt: 1000,
      postId: '501',
    });

    const thread: ParsedThread = {
      rootPostId: '500',
      conversationId: '500',
      focalPostId: '501',
      author: { handle: 'dave', displayName: 'Dave Writer' },
      tweets: [
        makeParsedTweet('500', {
          author: { handle: 'dave', displayName: 'Dave Writer' },
          conversationId: '500',
          text: '1/ 深入拆解 X 书签与第二大脑工作流',
        }),
        makeParsedTweet('501', {
          author: { handle: 'dave', displayName: 'Dave Writer' },
          conversationId: '500',
          text: '2/ 关键点在于 Obsidian 托管区合并，绝不覆盖手写笔记',
        }),
        makeParsedTweet('502', {
          author: { handle: 'dave', displayName: 'Dave Writer' },
          conversationId: '500',
          text: '3/ 全文索引走本地 IndexedDB，零延迟',
        }),
      ],
      combinedText:
        '1/ 深入拆解 X 书签与第二大脑工作流\n\n2/ 关键点在于 Obsidian 托管区合并，绝不覆盖手写笔记\n\n3/ 全文索引走本地 IndexedDB，零延迟',
      hasMore: false,
    };

    const res = await store.ingestThreadForBookmark(thread, { now: 2000 });
    expect(res).toEqual({ matchedTweetIds: ['501'], updated: 1, created: false });

    const enriched = await store.getBookmark('501');
    expect(enriched?.authorHandle).toBe('dave');
    expect(enriched?.text).toContain('Obsidian 托管区合并');
    expect(enriched?.threadTweets).toHaveLength(3);
    expect(enriched?.threadCombinedText).toContain('零延迟');

    // 未收藏的串推默认不写入
    const unmatchedThread: ParsedThread = {
      ...thread,
      rootPostId: '999',
      conversationId: '999',
      focalPostId: '999',
      tweets: [makeParsedTweet('999', { text: 'Not bookmarked' })],
      combinedText: 'Not bookmarked',
    };
    const resUnmatched = await store.ingestThreadForBookmark(unmatchedThread);
    expect(resUnmatched).toEqual({ matchedTweetIds: [], updated: 0, created: false });
    expect(await store.getBookmark('999')).toBeUndefined();

    // 通过 ParsedBookmarkEvent(kind='thread') 也可直接触发
    const threadEventRes = await store.ingestBookmarkEvent({
      kind: 'thread',
      operation: 'TweetDetail',
      capturedAt: 3000,
      thread,
    });
    expect(threadEventRes.kind).toBe('thread');
    if (threadEventRes.kind === 'thread') {
      expect(threadEventRes.updated).toBe(1);
    }
  });

  it('searchBookmarks 混合检索覆盖正文、作者、引用帖、串推全文、本地标签与结构化过滤', async () => {
    await store.ingestBookmarkEvent({
      kind: 'list',
      operation: 'Bookmarks',
      capturedAt: 50_000,
      folderId: 'engineering',
      tweets: [
        makeParsedTweet('701', {
          author: { handle: 'alice', displayName: 'Alice Lin' },
          text: 'Designing resilient IndexedDB stores',
          media: 'photo',
          mediaUrl: 'https://img.example/1.png',
          quotedTweet: {
            postId: '700',
            author: { handle: 'quinn', displayName: 'Quinn DB' },
            text: 'SQLite vs IndexedDB benchmark results',
            isRetweet: false,
            isPromoted: false,
            metrics: {},
            media: 'none',
            isReply: false,
            isQuote: false,
          },
          isQuote: true,
        }),
        makeParsedTweet('702', {
          author: { handle: 'bob', displayName: 'Bob Chen' },
          text: 'Weekly product reflections',
          media: 'none',
          isArticle: true,
          articleTitle: 'Deep Dive into Obsidian Sync',
        }),
      ],
    });

    await store.updateBookmarkMeta('701', { tags: ['storage', 'browser'] });
    await store.updateBookmarkMeta('702', { folderId: 'pkm', tags: ['obsidian'] });

    await store.ingestThreadForBookmark({
      rootPostId: '702',
      conversationId: '702',
      author: { handle: 'bob', displayName: 'Bob Chen' },
      tweets: [
        makeParsedTweet('702', {
          author: { handle: 'bob', displayName: 'Bob Chen' },
          text: 'Weekly product reflections',
        }),
        makeParsedTweet('703', {
          author: { handle: 'bob', displayName: 'Bob Chen' },
          text: 'Hidden detail in thread: bidirectional backlinks',
        }),
      ],
      combinedText:
        'Weekly product reflections\n\nHidden detail in thread: bidirectional backlinks',
      hasMore: false,
    });

    // 1) 命中引用帖文本
    const quoteHit = await store.searchBookmarks({ query: 'benchmark' });
    expect(quoteHit.items.map((r) => r.tweetId)).toEqual(['701']);
    expect(quoteHit.hits[0]?.matchedFields).toContain('quoted');

    // 2) 命中串推全文
    const threadHit = await store.searchBookmarks({ query: '"bidirectional backlinks"' });
    expect(threadHit.items.map((r) => r.tweetId)).toEqual(['702']);
    expect(threadHit.hits[0]?.matchedFields).toContain('thread');

    // 3) 命中本地标签（带 #）
    const tagHit = await store.searchBookmarks({ query: '#storage' });
    expect(tagHit.items.map((r) => r.tweetId)).toEqual(['701']);
    expect(tagHit.hits[0]?.matchedFields).toContain('tag');

    // 4) 命中作者显示名与 @handle
    const authorHit = await store.searchBookmarks({ query: '@bob' });
    expect(authorHit.items.map((r) => r.tweetId)).toEqual(['702']);
    expect(authorHit.hits[0]?.matchedFields).toContain('author');

    // 5) 组合结构化过滤：hasMedia + folderId + authorHandle
    const filtered = await store.searchBookmarks({
      authorHandle: '@ALICE',
      folderId: 'engineering',
      hasMedia: true,
    });
    expect(filtered.items.map((r) => r.tweetId)).toEqual(['701']);

    const noMedia = await store.searchBookmarks({ hasMedia: false, hasThread: true });
    expect(noMedia.items.map((r) => r.tweetId)).toEqual(['702']);

    // 6) 分页
    const paged = await store.searchBookmarks({ limit: 1, offset: 0 });
    expect(paged.items).toHaveLength(1);
    expect(paged.total).toBe(2);
    expect(paged.hasMore).toBe(true);
  });

  it('getBookmarkStats 返回准确统计摘要，且默认单例函数可直接使用', async () => {
    await ingestBookmarkEvent({
      kind: 'list',
      operation: 'Bookmarks',
      capturedAt: 100_000,
      folderId: 'tech',
      tweets: [
        makeParsedTweet('801', {
          author: { handle: 'alice', displayName: 'Alice' },
          media: 'photo',
          mediaUrl: 'https://img.example/a.jpg',
          isQuote: true,
        }),
        makeParsedTweet('802', {
          author: { handle: 'alice', displayName: 'Alice' },
          isArticle: true,
          articleTitle: 'Long Essay',
        }),
        makeParsedTweet('803', {
          author: { handle: 'bob', displayName: 'Bob' },
        }),
      ],
    });
    await ingestThreadForBookmark({
      rootPostId: '802',
      conversationId: '802',
      author: { handle: 'alice', displayName: 'Alice' },
      tweets: [makeParsedTweet('802'), makeParsedTweet('802b', { text: 'part 2' })],
      combinedText: 'Tweet content 802\n\npart 2',
      hasMore: false,
    });
    await ingestBookmarkEvent({
      kind: 'delete',
      operation: 'DeleteBookmark',
      capturedAt: 105_000,
      postId: '803',
    });

    const stats = await getBookmarkStats();
    expect(stats.total).toBe(3);
    expect(stats.activeCount).toBe(2);
    expect(stats.deletedCount).toBe(1);
    expect(stats.withMediaCount).toBe(1);
    expect(stats.withThreadCount).toBe(1);
    expect(stats.withQuoteCount).toBe(1);
    expect(stats.withArticleCount).toBe(1);
    expect(stats.uniqueAuthors).toBe(1);
    expect(stats.folderCounts).toEqual({ tech: 2 });
    expect(stats.topAuthors).toEqual([{ handle: 'alice', displayName: 'Alice', count: 2 }]);

    const searchRes = await searchBookmarks({ query: 'Long Essay' });
    expect(searchRes.items.map((r) => r.tweetId)).toEqual(['802']);
  });
});
