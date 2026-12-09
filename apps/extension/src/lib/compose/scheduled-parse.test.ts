import { describe, expect, it } from 'vitest';
import { reduceScheduledCache, upcomingTimes, EMPTY_SCHEDULED_CACHE } from './schedule-store';
import {
  asScheduledEvent,
  graphqlOperation,
  isScheduledListOperation,
  isScheduledOperation,
  parseScheduledList,
  parseScheduledMutation,
  requestVariables,
} from './scheduled-parse';

describe('X 预排期接口解析', () => {
  it('从 URL 取操作名（兼容 /i/api/graphql 与 api.x.com/graphql，操作名允许数字与下划线）', () => {
    expect(
      graphqlOperation(
        'https://x.com/i/api/graphql/H2elmT2R9DLhWoo0DZFNkA/FetchScheduledTweets?variables=%7B%7D',
      ),
    ).toBe('FetchScheduledTweets');
    expect(
      graphqlOperation('https://api.x.com/graphql/abc-123/scheduledPostsQuery?variables=%7B%7D'),
    ).toBe('scheduledPostsQuery');
    expect(graphqlOperation('/i/api/graphql/xyz/schedule_tweet_v2')).toBe('schedule_tweet_v2');
    expect(graphqlOperation('https://api.x.com/graphql/abc/scheduleTweetCreateMutation')).toBe(
      'scheduleTweetCreateMutation',
    );
    expect(graphqlOperation('https://api.x.com/graphql')).toBeNull();
    expect(graphqlOperation('https://evil.example/graphql/abc/scheduledPostsQuery')).toBeNull();
    expect(graphqlOperation('https://x.com/home')).toBeNull();
  });

  it('识别新旧全部预排期列表与写操作名', () => {
    for (const op of [
      'FetchScheduledTweets',
      'scheduledPostsQuery',
      'scheduledTweetComposerQuery',
    ]) {
      expect(isScheduledListOperation(op)).toBe(true);
      expect(isScheduledOperation(op)).toBe(true);
    }
    for (const op of [
      'CreateScheduledTweet',
      'scheduleTweetCreateMutation',
      'EditScheduledTweet',
      'scheduleTweetUpdateMutation',
      'DeleteScheduledTweet',
      'deleteScheduledTweetMutation',
    ]) {
      expect(isScheduledListOperation(op)).toBe(false);
      expect(isScheduledOperation(op)).toBe(true);
    }
    expect(isScheduledListOperation('HomeTimeline')).toBe(false);
    expect(isScheduledOperation('HomeTimeline')).toBe(false);
    expect(isScheduledOperation(null)).toBe(false);
  });

  it('列表：秒和毫秒都认，坏条目丢掉，按时间排序', () => {
    const posts = parseScheduledList({
      data: {
        viewer: {
          scheduled_tweet_list: [
            {
              rest_id: '2',
              scheduling_info: { execute_at: 1793500000, state: 'Scheduled' },
              tweet_create_request: {
                type: 'PostTweetRequest',
                status: '第二条',
                media_ids: ['1', '2'],
              },
            },
            {
              rest_id: '1',
              scheduling_info: { execute_at: 1793400000000 },
              tweet_create_request: { status: '第一条' },
              media_entities: [{}],
            },
            { rest_id: 'bad', scheduling_info: { execute_at: 1 } },
          ],
        },
      },
    });
    expect(posts).toEqual([
      { id: '1', executeAt: 1793400000000, text: '第一条', media: 1 },
      { id: '2', executeAt: 1793500000000, text: '第二条', media: 2 },
    ]);
    expect(parseScheduledList({ data: { viewer: { scheduled_tweet_list: [] } } })).toEqual([]);
    expect(parseScheduledList({ errors: [] })).toBeNull();
  });

  it('新建：时间正文来自请求体，ID 来自响应', () => {
    const vars = requestVariables(
      'https://x.com/i/api/graphql/abc/CreateScheduledTweet',
      JSON.stringify({
        variables: {
          post_tweet_request: { status: 'hello', media_ids: [] },
          execute_at: 1793500000,
        },
      }),
    );
    expect(
      parseScheduledMutation('CreateScheduledTweet', vars, { data: { tweet: { rest_id: '99' } } }),
    ).toEqual({
      kind: 'upsert',
      post: { id: '99', executeAt: 1793500000000, text: 'hello', media: 0 },
    });
    expect(parseScheduledMutation('CreateScheduledTweet', vars, { errors: [{}] })).toBeNull();
  });

  it('修改和删除用请求里的 scheduled_tweet_id', () => {
    expect(
      parseScheduledMutation(
        'EditScheduledTweet',
        { scheduled_tweet_id: '7', execute_at: 1793600000, post_tweet_request: { status: 'x' } },
        { data: {} },
      ),
    ).toEqual({ kind: 'upsert', post: { id: '7', executeAt: 1793600000000, text: 'x', media: 0 } });
    expect(parseScheduledMutation('DeleteScheduledTweet', { scheduled_tweet_id: '7' }, {})).toEqual(
      {
        kind: 'delete',
        id: '7',
      },
    );
  });

  it('列表里带图片时保留缩略图，只收 X 的 CDN', () => {
    const posts = parseScheduledList({
      data: {
        viewer: {
          scheduled_tweet_list: [
            {
              rest_id: '3',
              scheduling_info: { execute_at: 1793600000 },
              tweet_create_request: { status: '带图' },
              media_entities: [
                { media_url_https: 'https://pbs.twimg.com/media/a.jpg' },
                { media_url: 'https://pbs.twimg.com/media/b.jpg' },
                { media_url_https: 'https://evil.example/c.jpg' },
              ],
            },
          ],
        },
      },
    });
    expect(posts).toEqual([
      {
        id: '3',
        executeAt: 1793600000000,
        text: '带图',
        media: 3,
        mediaUrls: ['https://pbs.twimg.com/media/a.jpg', 'https://pbs.twimg.com/media/b.jpg'],
      },
    ]);

    expect(
      asScheduledEvent({
        kind: 'upsert',
        post: {
          id: '1',
          executeAt: 1793500000000,
          text: 't',
          media: 2,
          mediaUrls: ['https://pbs.twimg.com/media/a.jpg', 'https://evil.example/x.jpg'],
        },
      }),
    ).toEqual({
      kind: 'upsert',
      post: {
        id: '1',
        executeAt: 1793500000000,
        text: 't',
        media: 2,
        mediaUrls: ['https://pbs.twimg.com/media/a.jpg'],
      },
    });
  });

  it('内容脚本侧再校验一遍', () => {
    expect(asScheduledEvent({ kind: 'delete', id: '<x>' })).toBeNull();
    // 2026-11 X 放开单帖最多 20 项媒体：20 合法，21 超限归 0
    expect(
      asScheduledEvent({
        kind: 'upsert',
        post: { id: '1', executeAt: 1793500000000, text: 't', media: 20 },
      }),
    ).toEqual({
      kind: 'upsert',
      post: { id: '1', executeAt: 1793500000000, text: 't', media: 20 },
    });
    expect(
      asScheduledEvent({
        kind: 'upsert',
        post: { id: '1', executeAt: 1793500000000, text: 't', media: 21 },
      }),
    ).toEqual({ kind: 'upsert', post: { id: '1', executeAt: 1793500000000, text: 't', media: 0 } });
  });

  it('2026-12 x-web：兼容 viewer_v2、media_entities2 与 media_entities_results（严格白名单）', () => {
    const posts = parseScheduledList({
      data: {
        viewer_v2: {
          scheduled_tweet_list: [
            {
              rest_id: '101',
              scheduling_info: { execute_at: 1793700000 },
              tweet_create_request: { status: '新版结果' },
              media_entities_results: [
                {
                  result: {
                    media_info: {
                      original_img_url: 'https://pbs.twimg.com/media/photo1.jpg',
                    },
                  },
                },
                {
                  result: {
                    media_info: {
                      preview_image: {
                        original_img_url: 'https://pbs.twimg.com/ext_tw_video_thumb/vid1.jpg',
                      },
                    },
                  },
                },
                {
                  result: {
                    media_info: {
                      original_img_url: 'https://evil.example/phish.jpg',
                    },
                  },
                },
              ],
            },
            {
              rest_id: '102',
              scheduling_info: { execute_at: 1793600000 },
              tweet_create_request: { status: 'media2' },
              media_entities2: [
                { media_url_https: 'https://pbs.twimg.com/media/m2.jpg' },
                { media_url_https: 'http://pbs.twimg.com/media/insecure.jpg' },
              ],
            },
          ],
        },
      },
    });
    expect(posts).toEqual([
      {
        id: '102',
        executeAt: 1793600000000,
        text: 'media2',
        media: 2,
        mediaUrls: ['https://pbs.twimg.com/media/m2.jpg'],
      },
      {
        id: '101',
        executeAt: 1793700000000,
        text: '新版结果',
        media: 3,
        mediaUrls: [
          'https://pbs.twimg.com/media/photo1.jpg',
          'https://pbs.twimg.com/ext_tw_video_thumb/vid1.jpg',
        ],
      },
    ]);
  });

  it('2026-12 x-web：新建 / 更新 / 删除新操作名与新字段', () => {
    const createVars = requestVariables(
      'https://api.x.com/graphql/abc/scheduleTweetCreateMutation',
      JSON.stringify({
        queryId: 'abc',
        variables: {
          execute_at: 1793800000,
          post_tweet_request: { status: 'new create', media_ids: ['1', '2'] },
        },
      }),
    );
    expect(
      parseScheduledMutation('scheduleTweetCreateMutation', createVars, {
        data: { scheduledtweet_v2_insert: { rest_id: '201' } },
      }),
    ).toEqual({
      kind: 'upsert',
      post: { id: '201', executeAt: 1793800000000, text: 'new create', media: 2 },
    });

    // 兼容 tweet_request 变量名
    expect(
      parseScheduledMutation(
        'CreateScheduledTweet',
        { execute_at: 1793800000, tweet_request: { status: 'legacy req', media_ids: ['9'] } },
        { data: { tweet: { rest_id: '202' } } },
      ),
    ).toEqual({
      kind: 'upsert',
      post: { id: '202', executeAt: 1793800000000, text: 'legacy req', media: 1 },
    });

    expect(
      parseScheduledMutation(
        'scheduleTweetUpdateMutation',
        {
          scheduled_tweet_id: '201',
          execute_at: 1793900000,
          post_tweet_request: { status: 'updated' },
        },
        { data: { scheduledtweet_put: 'Done' } },
      ),
    ).toEqual({
      kind: 'upsert',
      post: { id: '201', executeAt: 1793900000000, text: 'updated', media: 0 },
    });

    expect(
      parseScheduledMutation(
        'scheduleTweetUpdateMutation',
        {
          scheduled_tweet_id: '201',
          execute_at: 1793900000,
          tweet_request: { status: 'updated v2', media_ids: ['a'] },
        },
        { data: { scheduledtweet_put: 'Done' } },
      ),
    ).toEqual({
      kind: 'upsert',
      post: { id: '201', executeAt: 1793900000000, text: 'updated v2', media: 1 },
    });

    expect(
      parseScheduledMutation(
        'deleteScheduledTweetMutation',
        { scheduled_tweet_id: '201' },
        { data: { scheduledtweet_delete: 'Done' } },
      ),
    ).toEqual({ kind: 'delete', id: '201' });

    expect(
      parseScheduledMutation(
        'deleteScheduledTweetMutation',
        { scheduled_tweet_id: '201' },
        { errors: [{ message: 'fail' }], data: { scheduledtweet_delete: null } },
      ),
    ).toBeNull();
  });
});

describe('缓存合并', () => {
  const now = 1793400000000;
  const post = (id: string, executeAt: number) => ({ id, executeAt, text: id, media: 0 });

  it('列表整体替换并记下同步时间；增量按 ID 合并；过期的拿掉', () => {
    let cache = reduceScheduledCache(
      EMPTY_SCHEDULED_CACHE,
      { kind: 'list', posts: [post('a', now + 3e6), post('old', now - 3e6)] },
      'me',
      now,
    );
    expect(cache).toEqual({ account: 'me', syncedAt: now, posts: [post('a', now + 3e6)] });
    cache = reduceScheduledCache(cache, { kind: 'upsert', post: post('b', now + 1e6) }, 'me', now);
    expect(cache.posts.map((p) => p.id)).toEqual(['b', 'a']);
    cache = reduceScheduledCache(cache, { kind: 'delete', id: 'a' }, 'me', now);
    expect(cache.posts.map((p) => p.id)).toEqual(['b']);
    expect(upcomingTimes(cache, now)).toEqual([now + 1e6]);
  });

  it('换了账号从空开始', () => {
    const mine = reduceScheduledCache(
      EMPTY_SCHEDULED_CACHE,
      { kind: 'list', posts: [post('a', now + 1e6)] },
      'me',
      now,
    );
    const other = reduceScheduledCache(
      mine,
      { kind: 'upsert', post: post('b', now + 2e6) },
      'alt',
      now,
    );
    expect(other).toEqual({ account: 'alt', syncedAt: null, posts: [post('b', now + 2e6)] });
  });
});
