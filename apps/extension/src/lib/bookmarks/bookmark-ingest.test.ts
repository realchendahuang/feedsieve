import { describe, expect, it, vi } from 'vitest';
import {
  BOOKMARK_DATA_EVENT,
  XHR_REPLAY_EVENT,
  installMainWorldBridge,
  type MainWorldBridgeWindow,
} from '../platform/main-world-bridge';
import { FeedSieveIdb } from '../storage/idb-store';
import {
  BOOKMARK_EXPORT_MARKDOWN_MESSAGE,
  BOOKMARK_INGEST_MESSAGE,
  BOOKMARK_SEARCH_MESSAGE,
  BOOKMARK_STATS_MESSAGE,
  createBookmarkWorker,
  sanitizeBookmarkEvent,
  type BookmarkMarkdownExportResult,
} from './bookmark-ingest';
import {
  BookmarkStore,
  type BookmarkSearchResult,
  type BookmarkStats,
  type IngestBookmarkResult,
} from './bookmark-store';

function makeRawTweetResult(options: {
  id: string;
  handle: string;
  displayName?: string;
  text: string;
  userId?: string;
  conversationId?: string;
  inReplyToId?: string;
  createdAt?: string;
  views?: string;
  likes?: number;
}) {
  return {
    __typename: 'Tweet',
    rest_id: options.id,
    core: {
      user_results: {
        result: {
          __typename: 'User',
          rest_id: options.userId ?? '9001',
          legacy: {
            screen_name: options.handle,
            name: options.displayName ?? options.handle,
          },
        },
      },
    },
    views: options.views ? { count: options.views } : undefined,
    legacy: {
      id_str: options.id,
      full_text: options.text,
      conversation_id_str: options.conversationId ?? options.id,
      ...(options.inReplyToId ? { in_reply_to_status_id_str: options.inReplyToId } : {}),
      created_at: options.createdAt ?? 'Fri Dec 18 10:00:00 +0000 2026',
      favorite_count: options.likes ?? 12,
      retweet_count: 3,
      reply_count: 2,
      bookmark_count: 8,
    },
  };
}

function makeBookmarksTimelineResponse(
  tweets: Array<ReturnType<typeof makeRawTweetResult>>,
  bottomCursor?: string,
) {
  return {
    data: {
      bookmark_timeline_v2: {
        timeline: {
          instructions: [
            {
              type: 'TimelineAddEntries',
              entries: [
                ...tweets.map((tweet, idx) => ({
                  entryId: `tweet-${tweet.rest_id}`,
                  sortIndex: String(2000 - idx),
                  content: {
                    entryType: 'TimelineTimelineItem',
                    itemContent: {
                      itemType: 'TimelineTweet',
                      tweet_results: { result: tweet },
                    },
                  },
                })),
                ...(bottomCursor
                  ? [
                      {
                        entryId: 'cursor-bottom-1',
                        content: {
                          cursorType: 'Bottom',
                          value: bottomCursor,
                        },
                      },
                    ]
                  : []),
              ],
            },
          ],
        },
      },
    },
  };
}

function makeTweetDetailResponse(tweets: Array<ReturnType<typeof makeRawTweetResult>>) {
  return {
    data: {
      threaded_conversation_with_injections_v2: {
        instructions: [
          {
            type: 'TimelineAddEntries',
            entries: tweets.map((tweet) => ({
              entryId: `tweet-${tweet.rest_id}`,
              content: {
                entryType: 'TimelineTimelineItem',
                itemContent: {
                  itemType: 'TimelineTweet',
                  tweet_results: { result: tweet },
                },
              },
            })),
          },
        ],
      },
    },
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('bookmark passive ingest (main-world-bridge -> sanitize -> BookmarkWorker -> IndexedDB)', () => {
  it('passively captures Bookmarks, Create/Delete/DeleteAll, and TweetDetail self-threads without extra requests', async () => {
    const t1 = makeRawTweetResult({
      id: '1900000001',
      handle: 'alice_dev',
      displayName: 'Alice Dev',
      text: 'Building local-first knowledge tools for X bookmarks.',
      conversationId: '1900000001',
      views: '4200',
      likes: 180,
    });
    const t1Part2 = makeRawTweetResult({
      id: '1900000002',
      handle: 'alice_dev',
      displayName: 'Alice Dev',
      text: 'Part 2: IndexedDB + Obsidian Markdown keeps your handwritten notes safe.',
      conversationId: '1900000001',
      inReplyToId: '1900000001',
    });

    const responses = new Map<string, unknown>([
      [
        'https://x.com/i/api/graphql/q1/BookmarkFolderTimeline?variables=%7B%22bookmark_collection_id%22%3A%22folder_ai%22%7D',
        makeBookmarksTimelineResponse([t1], 'cursor-next'),
      ],
      [
        'https://x.com/i/api/graphql/q2/TweetDetail?variables=%7B%22focalTweetId%22%3A%221900000001%22%7D',
        makeTweetDetailResponse([t1, t1Part2]),
      ],
      ['https://x.com/i/api/graphql/q3/CreateBookmark', { data: { tweet_bookmark_put: 'Done' } }],
      [
        'https://x.com/i/api/graphql/q4/DeleteBookmark',
        { data: { tweet_bookmark_delete: 'Done' } },
      ],
      [
        'https://x.com/i/api/graphql/q5/BookmarksAllDelete',
        { data: { tweet_bookmark_delete_all: 'Done' } },
      ],
    ]);

    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      return jsonResponse(responses.get(url) ?? {});
    });
    const win: MainWorldBridgeWindow = { fetch: fetchSpy };
    const doc = new EventTarget();
    const bridge = installMainWorldBridge({
      window: win,
      document: doc,
      now: () => 1_766_055_000_000,
    });

    const idb = new FeedSieveIdb({ forceMemory: true });
    const store = new BookmarkStore(idb);
    const broadcast = vi.fn();
    const worker = createBookmarkWorker({ store, broadcast, now: () => 1_766_055_123_000 });

    const pendingIngests: Array<Promise<unknown>> = [];
    doc.addEventListener(BOOKMARK_DATA_EVENT, (ev) => {
      const raw = JSON.parse((ev as CustomEvent<string>).detail) as unknown;
      const sanitized = sanitizeBookmarkEvent(raw);
      expect(sanitized).not.toBeNull();
      const res = worker.handleMessage({ type: BOOKMARK_INGEST_MESSAGE, event: sanitized });
      if (res) pendingIngests.push(res);
    });

    // 1. 被动观测书签文件夹时间线
    await win.fetch(
      'https://x.com/i/api/graphql/q1/BookmarkFolderTimeline?variables=%7B%22bookmark_collection_id%22%3A%22folder_ai%22%7D',
    );
    await flush();
    await Promise.all(pendingIngests);

    // 2. 被动观测同一帖子的 TweetDetail 串推 -> 自动补全书签的 threadTweets
    await win.fetch(
      'https://x.com/i/api/graphql/q2/TweetDetail?variables=%7B%22focalTweetId%22%3A%221900000001%22%7D',
    );
    await flush();
    await Promise.all(pendingIngests);

    // 3. 被动观测 CreateBookmark mutation（POST）
    await win.fetch('https://x.com/i/api/graphql/q3/CreateBookmark', {
      method: 'POST',
      body: JSON.stringify({ variables: { tweet_id: '1900000099' } }),
    });
    await flush();
    await Promise.all(pendingIngests);

    // 检索与统计
    const searchRes = (await worker.handleMessage({
      type: BOOKMARK_SEARCH_MESSAGE,
      query: { query: 'Obsidian' },
    })) as BookmarkSearchResult;
    expect(searchRes.total).toBe(1);
    expect(searchRes.items[0]?.tweetId).toBe('1900000001');
    expect(searchRes.items[0]?.folderId).toBe('folder_ai');
    expect(searchRes.items[0]?.threadTweets).toHaveLength(2);

    const stats = (await worker.handleMessage({
      type: BOOKMARK_STATS_MESSAGE,
    })) as BookmarkStats;
    expect(stats.activeCount).toBe(2);
    expect(stats.withThreadCount).toBe(1);
    expect(stats.folderCounts.folder_ai).toBe(1);

    // Obsidian Markdown 导出
    const mdExport = (await worker.handleMessage({
      type: BOOKMARK_EXPORT_MARKDOWN_MESSAGE,
      tweetIds: ['1900000001'],
    })) as BookmarkMarkdownExportResult;
    expect(mdExport.count).toBe(1);
    expect(mdExport.files[0]?.filename).toMatch(
      /^2025-12-18-alice_dev-1900000001\.md$|^\d{4}-\d{2}-\d{2}-alice_dev-1900000001\.md$/,
    );
    expect(mdExport.bundleMarkdown).toContain('<!-- feedsieve:start -->');
    expect(mdExport.bundleMarkdown).toContain('Part 2: IndexedDB + Obsidian Markdown');
    expect(mdExport.bundleMarkdown).toContain('<!-- feedsieve:end -->');

    // 4. 被动观测 DeleteBookmark
    await win.fetch('https://x.com/i/api/graphql/q4/DeleteBookmark', {
      method: 'POST',
      body: JSON.stringify({ variables: { tweet_id: '1900000099' } }),
    });
    await flush();
    await Promise.all(pendingIngests);

    const afterDelete = (await worker.handleMessage({
      type: BOOKMARK_STATS_MESSAGE,
    })) as BookmarkStats;
    expect(afterDelete.activeCount).toBe(1);
    expect(afterDelete.deletedCount).toBe(1);

    // 5. 被动观测 BookmarksAllDelete
    await win.fetch('https://x.com/i/api/graphql/q5/BookmarksAllDelete', {
      method: 'POST',
      body: JSON.stringify({ variables: {} }),
    });
    await flush();
    await Promise.all(pendingIngests);

    const afterClear = (await worker.handleMessage({
      type: BOOKMARK_STATS_MESSAGE,
    })) as BookmarkStats;
    expect(afterClear.activeCount).toBe(0);

    // 严格零额外请求：fetch 仅由模拟页面本身发起的 5 次调用触发
    expect(fetchSpy).toHaveBeenCalledTimes(5);
    expect(broadcast).toHaveBeenCalled();

    bridge.detach();
  });

  it('replays recent bookmark events on XHR_REPLAY_EVENT for late-attaching content scripts', async () => {
    const t1 = makeRawTweetResult({
      id: '1900000501',
      handle: 'bob_builder',
      text: 'Early bookmark payload before document_idle',
    });
    const win: MainWorldBridgeWindow = {
      fetch: vi.fn(async () => jsonResponse(makeBookmarksTimelineResponse([t1]))),
    };
    const doc = new EventTarget();
    const bridge = installMainWorldBridge({ window: win, document: doc });

    await win.fetch('https://x.com/i/api/graphql/abc/Bookmarks?variables=%7B%7D');
    await flush();

    // 晚挂载的监听器通过 replay 拿到刚收割的书签事件
    const replayed: string[] = [];
    doc.addEventListener(BOOKMARK_DATA_EVENT, (ev) => {
      replayed.push((ev as CustomEvent<string>).detail);
    });
    doc.dispatchEvent(new CustomEvent(XHR_REPLAY_EVENT));

    expect(replayed).toHaveLength(1);
    const parsed = sanitizeBookmarkEvent(JSON.parse(replayed[0]!));
    expect(parsed?.kind).toBe('list');
    if (parsed?.kind === 'list') {
      expect(parsed.tweets[0]?.postId).toBe('1900000501');
    }

    bridge.detach();
  });

  it('sanitizes forged bookmark payloads and drops unsafe URLs or invalid IDs', async () => {
    expect(sanitizeBookmarkEvent(null)).toBeNull();
    expect(
      sanitizeBookmarkEvent({ kind: 'create', operation: 'CreateBookmark', postId: 'abc' }),
    ).toBeNull();
    expect(sanitizeBookmarkEvent({ kind: 'list', operation: 'bad op!', tweets: [] })).toBeNull();

    const cleaned = sanitizeBookmarkEvent({
      kind: 'list',
      operation: 'Bookmarks',
      capturedAt: Date.UTC(2026, 5, 1),
      tweets: [
        {
          postId: 'not-a-number',
          author: { handle: 'alice' },
          text: 'dropped',
        },
        {
          postId: '1234567890',
          author: {
            handle: '@Valid_User',
            avatarUrl: 'https://evil.example/avatar.png',
          },
          text: 'Safe content',
          media: 'photo',
          mediaUrl: 'https://evil.example/img.jpg',
          mediaUrls: ['https://pbs.twimg.com/media/abc123.jpg', 'javascript:alert(1)'],
          urls: ['https://feedsieve.win/packs', 'javascript:alert(1)'],
        },
      ],
    });

    expect(cleaned?.kind).toBe('list');
    if (cleaned?.kind === 'list') {
      expect(cleaned.tweets).toHaveLength(1);
      expect(cleaned.tweets[0]?.author.handle).toBe('valid_user');
      expect(cleaned.tweets[0]?.author.avatarUrl).toBeUndefined();
      expect(cleaned.tweets[0]?.mediaUrl).toBeUndefined();
      expect(cleaned.tweets[0]?.mediaUrls).toEqual(['https://pbs.twimg.com/media/abc123.jpg']);
      expect(cleaned.tweets[0]?.urls).toEqual(['https://feedsieve.win/packs']);
    }

    const worker = createBookmarkWorker({
      store: new BookmarkStore(new FeedSieveIdb({ forceMemory: true })),
    });
    const ignored = (await worker.handleMessage({
      type: BOOKMARK_INGEST_MESSAGE,
      event: { kind: 'delete', operation: 'DeleteBookmark', postId: 'bad' },
    })) as IngestBookmarkResult | null;
    expect(ignored).toBeNull();
    expect(worker.handleMessage({ type: 'unrelated:msg' })).toBeUndefined();
  });
});
