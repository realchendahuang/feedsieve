import { describe, expect, it } from 'vitest';
import {
  extractSelfThread,
  isBookmarkMutationOperation,
  isBookmarkOperation,
  isBookmarkTimelineOperation,
  parseBookmarkMutationResponse,
  parseBookmarkResponse,
  parseBookmarkTimelineResponse,
  parseThreadFromTweetDetail,
  type ParsedBookmarkTweet,
} from './bookmarks-parse';

function makeTweetResult(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    __typename: 'Tweet',
    rest_id: '2000000000000000001',
    legacy: {
      full_text: 'Bookmarkable insight about distributed systems',
      created_at: 'Thu Oct 29 15:34:15 +0000 2026',
      lang: 'en',
      conversation_id_str: '2000000000000000001',
      favorite_count: 120,
      bookmark_count: 85,
      entities: {
        urls: [
          {
            url: 'https://t.co/abc123',
            expanded_url: 'https://example.com/distributed-systems',
          },
        ],
      },
      extended_entities: {
        media: [
          { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/one.jpg' },
          { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/two.jpg' },
        ],
      },
    },
    views: { count: '45000' },
    core: {
      user_results: {
        result: {
          __typename: 'User',
          rest_id: '800000000000000001',
          legacy: {
            screen_name: 'sys_architect',
            name: 'Sys Architect',
            description: 'Writing about distributed systems',
            following: true,
          },
        },
      },
    },
    ...overrides,
  };
}

function timelineEntry(
  entryId: string,
  result: unknown,
  sortIndex?: string,
): Record<string, unknown> {
  return {
    entryId,
    ...(sortIndex ? { sortIndex } : {}),
    content: {
      itemContent: {
        tweet_results: { result },
      },
    },
  };
}

describe('bookmark operation predicates', () => {
  it('区分书签时间线、写操作与无关操作', () => {
    expect(isBookmarkTimelineOperation('Bookmarks')).toBe(true);
    expect(isBookmarkTimelineOperation('BookmarkTimeline')).toBe(true);
    expect(isBookmarkTimelineOperation('BookmarkFolderTimeline')).toBe(true);
    expect(isBookmarkTimelineOperation('CreateBookmark')).toBe(false);

    expect(isBookmarkMutationOperation('CreateBookmark')).toBe(true);
    expect(isBookmarkMutationOperation('DeleteBookmark')).toBe(true);
    expect(isBookmarkMutationOperation('BookmarksAllDelete')).toBe(true);
    expect(isBookmarkMutationOperation('Bookmarks')).toBe(false);

    expect(isBookmarkOperation('Bookmarks')).toBe(true);
    expect(isBookmarkOperation('DeleteBookmark')).toBe(true);
    expect(isBookmarkOperation('HomeTimeline')).toBe(false);
    expect(isBookmarkOperation(null)).toBe(false);
  });
});

describe('parseBookmarkTimelineResponse', () => {
  it('解析 Bookmarks 响应中的推文、外链、多图、引用推文与分页游标，并跳过广告与重复项', () => {
    const quoted = makeTweetResult({
      rest_id: '1999999999999999999',
      legacy: {
        full_text: 'Original paper announcement',
        lang: 'en',
        conversation_id_str: '1999999999999999999',
      },
      core: {
        user_results: {
          result: {
            rest_id: '800000000000000099',
            legacy: { screen_name: 'paper_author', name: 'Paper Author' },
          },
        },
      },
    });

    const primary = makeTweetResult({
      quoted_status_result: { result: quoted },
    });

    const body = {
      data: {
        bookmark_timeline_v2: {
          timeline: {
            instructions: [
              {
                type: 'TimelineAddEntries',
                entries: [
                  timelineEntry('tweet-2000000000000000001', primary, '1800000000000000099'),
                  // 重复 postId 应去重
                  timelineEntry('tweet-2000000000000000001', primary, '1800000000000000098'),
                  // 推广贴应跳过
                  timelineEntry('promoted-tweet-999', makeTweetResult({ rest_id: '999' })),
                  {
                    entryId: 'cursor-bottom-1',
                    content: { cursorType: 'Bottom', value: 'CURSOR_NEXT_PAGE' },
                  },
                  {
                    entryId: 'cursor-top-1',
                    content: { cursorType: 'Top', value: 'CURSOR_TOP_PAGE' },
                  },
                ],
              },
            ],
          },
        },
      },
    };

    const event = parseBookmarkTimelineResponse(body, {
      operation: 'Bookmarks',
      folderId: 'folder-ai-42',
      now: 1_700_000_000_000,
    });
    expect(event).not.toBeNull();
    expect(event?.kind).toBe('list');
    expect(event?.operation).toBe('Bookmarks');
    expect(event?.folderId).toBe('folder-ai-42');
    expect(event?.bottomCursor).toBe('CURSOR_NEXT_PAGE');
    expect(event?.topCursor).toBe('CURSOR_TOP_PAGE');
    expect(event?.tweets).toHaveLength(1);
    expect(event?.tweets[0]).toMatchObject({
      postId: '2000000000000000001',
      conversationId: '2000000000000000001',
      sortIndex: '1800000000000000099',
      urls: ['https://example.com/distributed-systems'],
      mediaUrls: ['https://pbs.twimg.com/media/one.jpg', 'https://pbs.twimg.com/media/two.jpg'],
      metrics: { views: 45000, likes: 120, bookmarks: 85 },
    });
    expect(event?.tweets[0]?.quotedTweet?.postId).toBe('1999999999999999999');
    expect(event?.tweets[0]?.quotedTweet?.author.handle).toBe('paper_author');
  });

  it('兼容 BookmarkFolderTimeline 与空书签列表，形状不符返回 null', () => {
    const emptyFolder = parseBookmarkTimelineResponse(
      { data: { bookmark_collection_timeline: { timeline: { instructions: [] } } } },
      { operation: 'BookmarkFolderTimeline', now: 123 },
    );
    expect(emptyFolder).toEqual({
      kind: 'list',
      operation: 'BookmarkFolderTimeline',
      capturedAt: 123,
      tweets: [],
    });

    expect(parseBookmarkTimelineResponse({ data: { home: {} } })).toBeNull();
    expect(parseBookmarkTimelineResponse(null)).toBeNull();
  });
});

describe('parseBookmarkMutationResponse', () => {
  it('解析 CreateBookmark / DeleteBookmark / BookmarksAllDelete 响应', () => {
    expect(
      parseBookmarkMutationResponse(
        'CreateBookmark',
        { tweet_id: '2000000000000000001', bookmark_collection_id: 'col_7' },
        { data: { tweet_bookmark_put: 'Done' } },
        1000,
      ),
    ).toEqual({
      kind: 'create',
      operation: 'CreateBookmark',
      capturedAt: 1000,
      postId: '2000000000000000001',
      folderId: 'col_7',
    });

    expect(
      parseBookmarkMutationResponse(
        'DeleteBookmark',
        { tweet_id: '2000000000000000001' },
        { data: { tweet_bookmark_delete: 'Done' } },
        2000,
      ),
    ).toEqual({
      kind: 'delete',
      operation: 'DeleteBookmark',
      capturedAt: 2000,
      postId: '2000000000000000001',
    });

    expect(
      parseBookmarkMutationResponse(
        'BookmarksAllDelete',
        null,
        { data: { tweet_bookmark_delete_all: 'Done' } },
        3000,
      ),
    ).toEqual({
      kind: 'delete_all',
      operation: 'BookmarksAllDelete',
      capturedAt: 3000,
    });
  });

  it('遇到服务端错误或缺少 tweet_id 时返回 null', () => {
    expect(
      parseBookmarkMutationResponse(
        'CreateBookmark',
        { tweet_id: '2000000000000000001' },
        { errors: [{ message: 'Unauthorized' }] },
      ),
    ).toBeNull();
    expect(
      parseBookmarkMutationResponse(
        'CreateBookmark',
        { tweet_id: '2000000000000000001' },
        { data: { tweet_bookmark_put: null }, errors: [{ message: 'Not found' }] },
      ),
    ).toBeNull();
    expect(
      parseBookmarkMutationResponse(
        'DeleteBookmark',
        {},
        { data: { tweet_bookmark_delete: 'Done' } },
      ),
    ).toBeNull();
  });
});

describe('parseThreadFromTweetDetail & extractSelfThread', () => {
  it('从串推中间焦点帖双向重建完整同作者串推，并过滤第三方评论与作者对外回复', () => {
    const makeAuthorTweet = (id: string, text: string, inReplyToId?: string, createdAtMs = 1000) =>
      makeTweetResult({
        rest_id: id,
        details: { full_text: text, created_at_ms: createdAtMs, conversation_id_str: '101' },
        legacy: {
          full_text: text,
          conversation_id_str: '101',
          ...(inReplyToId ? { in_reply_to_status_id_str: inReplyToId } : {}),
        },
      });

    const thirdPartyReply = makeTweetResult({
      rest_id: '201',
      legacy: {
        full_text: 'Great thread!',
        conversation_id_str: '101',
        in_reply_to_status_id_str: '102',
      },
      core: {
        user_results: {
          result: {
            rest_id: '800000000000000999',
            legacy: { screen_name: 'random_reader', name: 'Reader' },
          },
        },
      },
    });

    const authorReplyToThirdParty = makeAuthorTweet('202', 'Thanks!', '201', 5000);

    const body = {
      data: {
        threaded_conversation_with_injections_v2: {
          instructions: [
            {
              type: 'TimelineAddEntries',
              entries: [
                timelineEntry(
                  'tweet-101',
                  makeAuthorTweet('101', '1/ Root thesis', undefined, 1000),
                ),
                timelineEntry('tweet-102', makeAuthorTweet('102', '2/ Core evidence', '101', 2000)),
                {
                  entryId: 'conversationthread-103',
                  content: {
                    items: [
                      {
                        entryId: 'conversationthread-103-tweet-103',
                        item: {
                          itemContent: {
                            tweet_results: {
                              result: makeAuthorTweet('103', '3/ Deep dive', '102', 3000),
                            },
                          },
                        },
                      },
                      {
                        entryId: 'conversationthread-103-tweet-104',
                        item: {
                          itemContent: {
                            tweet_results: {
                              result: makeAuthorTweet('104', '4/ Conclusion', '103', 4000),
                            },
                          },
                        },
                      },
                      {
                        entryId: 'conversationthread-103-cursor-showmore',
                        item: {
                          itemContent: {
                            cursorType: 'ShowMoreThreads',
                            value: 'MORE_CURSOR',
                          },
                        },
                      },
                    ],
                  },
                },
                {
                  entryId: 'conversationthread-201',
                  content: {
                    items: [
                      {
                        entryId: 'conversationthread-201-tweet-201',
                        item: { itemContent: { tweet_results: { result: thirdPartyReply } } },
                      },
                      {
                        entryId: 'conversationthread-201-tweet-202',
                        item: {
                          itemContent: { tweet_results: { result: authorReplyToThirdParty } },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          ],
        },
      },
    };

    const thread = parseThreadFromTweetDetail(body, { focalPostId: '102' });
    expect(thread).not.toBeNull();
    expect(thread?.rootPostId).toBe('101');
    expect(thread?.focalPostId).toBe('102');
    expect(thread?.conversationId).toBe('101');
    expect(thread?.author.handle).toBe('sys_architect');
    expect(thread?.tweets.map((t) => t.postId)).toEqual(['101', '102', '103', '104']);
    expect(thread?.combinedText).toBe(
      '1/ Root thesis\n\n2/ Core evidence\n\n3/ Deep dive\n\n4/ Conclusion',
    );
    expect(thread?.hasMore).toBe(true);
  });

  it('兼容省略 inReplyToId 的同会话自串推节点', () => {
    const tweets: ParsedBookmarkTweet[] = [
      {
        postId: '501',
        conversationId: '501',
        author: { handle: 'writer', xUserId: '1' },
        text: 'Part 1',
        isRetweet: false,
        isPromoted: false,
        metrics: {},
        media: 'none',
        isReply: false,
        isQuote: false,
      },
      {
        postId: '502',
        conversationId: '501',
        author: { handle: 'writer', xUserId: '1' },
        text: 'Part 2',
        isRetweet: false,
        isPromoted: false,
        metrics: {},
        media: 'none',
        isReply: true,
        isQuote: false,
      },
    ];
    const thread = extractSelfThread(tweets, { minTweets: 2 });
    expect(thread?.tweets.map((t) => t.postId)).toEqual(['501', '502']);
  });
});

describe('parseBookmarkResponse (unified passive entry)', () => {
  it('按 URL、operationName 与裸 /graphql 响应体形状分发书签与串推事件', () => {
    // 1. Classic Bookmarks GET
    const listRes = parseBookmarkResponse(
      'https://x.com/i/api/graphql/qid/Bookmarks?variables=%7B%22count%22%3A20%7D',
      {
        data: {
          bookmark_timeline_v2: {
            timeline: {
              instructions: [
                {
                  type: 'TimelineAddEntries',
                  entries: [timelineEntry('tweet-1', makeTweetResult({ rest_id: '1' }))],
                },
              ],
            },
          },
        },
      },
      { now: 10 },
    );
    expect(listRes?.kind).toBe('list');
    if (listRes?.kind === 'list') {
      expect(listRes.tweets).toHaveLength(1);
    }

    // 2. CreateBookmark POST
    const createRes = parseBookmarkResponse(
      'https://x.com/i/api/graphql/qid/CreateBookmark',
      { data: { tweet_bookmark_put: 'Done' } },
      {
        requestBody: JSON.stringify({ variables: { tweet_id: '987654321' } }),
        now: 20,
      },
    );
    expect(createRes).toEqual({
      kind: 'create',
      operation: 'CreateBookmark',
      capturedAt: 20,
      postId: '987654321',
    });

    // 3. Bare /graphql DeleteBookmark by shape
    const deleteRes = parseBookmarkResponse(
      'https://api.x.com/graphql',
      { data: { tweet_bookmark_delete: 'Done' } },
      {
        requestBody: { variables: { tweet_id: '987654321' } },
        now: 30,
      },
    );
    expect(deleteRes).toEqual({
      kind: 'delete',
      operation: 'DeleteBookmark',
      capturedAt: 30,
      postId: '987654321',
    });

    // 4. TweetDetail: 单条推文默认不产出 thread；>=2 条同作者串推产出 thread 事件
    const singleTweetDetail = {
      data: {
        threaded_conversation_with_injections_v2: {
          instructions: [
            { entries: [timelineEntry('tweet-1', makeTweetResult({ rest_id: '1' }))] },
          ],
        },
      },
    };
    expect(
      parseBookmarkResponse(
        'https://x.com/i/api/graphql/qid/TweetDetail?variables=%7B%22focalTweetId%22%3A%221%22%7D',
        singleTweetDetail,
      ),
    ).toBeNull();

    const multiTweetDetail = {
      data: {
        threaded_conversation_with_injections_v2: {
          instructions: [
            {
              entries: [
                timelineEntry(
                  'tweet-1',
                  makeTweetResult({
                    rest_id: '1',
                    legacy: { full_text: 'Thread 1', conversation_id_str: '1' },
                  }),
                ),
                timelineEntry(
                  'tweet-2',
                  makeTweetResult({
                    rest_id: '2',
                    legacy: {
                      full_text: 'Thread 2',
                      conversation_id_str: '1',
                      in_reply_to_status_id_str: '1',
                    },
                  }),
                ),
              ],
            },
          ],
        },
      },
    };
    const threadRes = parseBookmarkResponse(
      'https://x.com/i/api/graphql/qid/TweetDetail?variables=%7B%22focalTweetId%22%3A%222%22%7D',
      multiTweetDetail,
      { now: 40 },
    );
    expect(threadRes?.kind).toBe('thread');
    if (threadRes?.kind === 'thread') {
      expect(threadRes.thread.rootPostId).toBe('1');
      expect(threadRes.thread.focalPostId).toBe('2');
      expect(threadRes.thread.tweets).toHaveLength(2);
    }
  });
});
