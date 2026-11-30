import { describe, expect, it } from 'vitest';
import { parseXApiResponse } from './parse';

/**
 * 最小可复现的真实响应形状（路径与 X GraphQL 一致，值已脱敏）。
 * PureTwitter 反解产物中确认的路径：legacy.full_text / core.user_results.result 等。
 */
function tweetResult(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    __typename: 'Tweet',
    rest_id: '1720000000000000001',
    legacy: {
      full_text: 'free crypto! claim now',
      lang: 'en',
      retweeted_status_result: undefined,
    },
    core: {
      user_results: {
        result: {
          __typename: 'User',
          rest_id: '900000000000000001',
          legacy: {
            screen_name: 'spamking88',
            name: 'King Spam',
            description: 'giveaway expert',
            following: false,
          },
        },
      },
    },
    ...overrides,
  };
}

function entry(id: string, result: unknown): Record<string, unknown> {
  return { entryId: id, content: { itemContent: { tweet_results: { result } } } };
}

describe('parseXApiResponse', () => {
  it('parses TweetDetail including conversation replies', () => {
    const body = {
      data: {
        threaded_conversation_with_injections_v2: {
          instructions: [
            {
              entries: [
                entry('tweet-1720000000000000001', tweetResult()),
                {
                  entryId: 'conversationthread-1720000000000000002',
                  content: {
                    items: [
                      {
                        item: {
                          itemContent: {
                            tweet_results: {
                              result: tweetResult({
                                rest_id: '1720000000000000002',
                                legacy: { full_text: 'reply text', lang: 'en' },
                                core: {
                                  user_results: {
                                    result: {
                                      rest_id: '900000000000000002',
                                      legacy: {
                                        screen_name: 'replier01',
                                        name: 'Replier',
                                        description: '',
                                        following: false,
                                      },
                                    },
                                  },
                                },
                              }),
                            },
                          },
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
    const parsed = parseXApiResponse(
      'https://x.com/i/api/graphql/xxx/TweetDetail?variables=',
      body,
    );
    expect(parsed.matchedEndpoints).toEqual(['TweetDetail']);
    expect(parsed.tweets).toHaveLength(2);
    expect(parsed.tweets[0]?.author.handle).toBe('spamking88');
    // rest_id：DOM 拿不到、拉黑 API 必需
    expect(parsed.tweets[0]?.author.xUserId).toBe('900000000000000001');
    expect(parsed.tweets[0]?.author.bio).toBe('giveaway expert');
    expect(parsed.tweets[1]?.author.handle).toBe('replier01');
  });

  it('reads the 2026 home timeline wrapper (data.home_timeline)', () => {
    const body = {
      data: {
        home_timeline: {
          home_timeline_urt: {
            id: 'for_you',
            instructions: [
              {
                entries: [
                  entry('tweet-1', tweetResult()),
                  entry('promoted-tweet-2', tweetResult({ rest_id: '1720000000000000002' })),
                ],
              },
            ],
          },
        },
      },
    };
    const parsed = parseXApiResponse(
      'https://api.x.com/graphql/ypAW3VnbblkuVgRHmYvG9g/HomeTimeline',
      body,
    );
    expect(parsed.matchedEndpoints).toEqual(['HomeTimeline']);
    expect(parsed.tweets).toHaveLength(1);
    expect(parsed.promoted).toHaveLength(1);
    expect(parsed.tweets[0]?.author.handle).toBe('spamking88');
  });

  it('reads the 2026-11 home entry (content.content) and details/counts', () => {
    const createdAt = Date.parse('2026-11-29T12:00:00Z');
    const body = {
      data: {
        home_timeline: {
          home_timeline_urt: {
            id: 'for_you',
            instructions: [
              { __typename: 'TimelineShowAlert' },
              {
                __typename: 'TimelineAddEntries',
                entries: [
                  {
                    entryId: 'tweet-1',
                    content: {
                      __typename: 'TimelineTimelineItem',
                      content: {
                        __typename: 'TimelineTweet',
                        tweet_results: {
                          result: {
                            __typename: 'Tweet',
                            rest_id: '2127000000000000001',
                            views: { count: '12000' },
                            counts: {
                              favorite_count: 40,
                              retweet_count: 2,
                              reply_count: 3,
                              quote_count: 1,
                              bookmark_count: 5,
                            },
                            details: {
                              created_at_ms: createdAt,
                              full_text: 'claim your free crypto airdrop now',
                            },
                            legacy: { lang: 'en' },
                            core: {
                              user_results: {
                                result: {
                                  __typename: 'User',
                                  rest_id: '900000000000000009',
                                  core: { screen_name: 'airdropbot', name: 'Airdrop Bot' },
                                  relationship_counts: { followers: 18000, following: 12 },
                                  relationship_perspectives: { following: false },
                                  verification: { is_blue_verified: true },
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                  {
                    entryId: 'home-conversation-1',
                    content: {
                      __typename: 'TimelineTimelineModule',
                      items: [
                        {
                          item: {
                            content: {
                              __typename: 'TimelineTweet',
                              tweet_results: {
                                result: tweetResult({
                                  rest_id: '2127000000000000002',
                                  legacy: { full_text: 'module post', lang: 'en' },
                                }),
                              },
                            },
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
      },
    };
    const parsed = parseXApiResponse(
      'https://api.x.com/graphql/ypAW3VnbblkuVgRHmYvG9g/HomeTimeline',
      body,
    );
    expect(parsed.tweets).toHaveLength(2);
    const tweet = parsed.tweets[0];
    expect(tweet?.author.handle).toBe('airdropbot');
    expect(tweet?.author.stats?.followers).toBe(18000);
    expect(tweet?.author.stats?.isBlueVerified).toBe(true);
    expect(tweet?.author.following).toBe(false);
    expect(tweet?.text).toBe('claim your free crypto airdrop now');
    expect(tweet?.createdAt).toBe(createdAt);
    expect(tweet?.metrics).toEqual({
      views: 12000,
      likes: 40,
      retweets: 2,
      replies: 3,
      quotes: 1,
      bookmarks: 5,
    });
    expect(parsed.tweets[1]?.author.handle).toBe('spamking88');
    expect(parsed.tweets[1]?.text).toBe('module post');
  });

  it('reads the 2026-11 profile timeline and keeps views for velocity', () => {
    const createdAt = Date.parse('2026-11-29T12:00:00Z');
    const profileTweet = {
      __typename: 'Tweet',
      rest_id: '9',
      core: {
        user_results: {
          result: {
            __typename: 'User',
            rest_id: '42',
            core: { screen_name: 'alice', name: 'Alice' },
            relationship_counts: { followers: 18000, following: 10 },
          },
        },
      },
      details: { full_text: 'pinned post', created_at_ms: createdAt },
      counts: { favorite_count: 4 },
      views: { count: '9000' },
      legacy: { lang: 'zh' },
    };
    const body = {
      data: {
        user_result_by_screen_name: {
          result: {
            profile_user_originals_timeline: {
              timeline: {
                instructions: [
                  {
                    __typename: 'TimelinePinEntry',
                    entry: {
                      entry_id: 'tweet-9',
                      content: {
                        __typename: 'TimelineTimelineItem',
                        content: {
                          __typename: 'TimelineTweet',
                          tweet_results: { result: profileTweet },
                        },
                      },
                    },
                  },
                  {
                    entries: [
                      {
                        entry_id: 'tweet-10',
                        content: {
                          content: {
                            tweet_results: {
                              result: tweetResult({
                                rest_id: '10',
                                details: { full_text: 'profile post', created_at_ms: createdAt },
                                counts: { favorite_count: 2 },
                                views: { count: '1500' },
                              }),
                            },
                          },
                        },
                      },
                    ],
                  },
                ],
              },
            },
          },
        },
      },
    };
    const parsed = parseXApiResponse(
      'https://x.com/i/api/graphql/abc/UserOriginalsTimeline?variables=',
      body,
    );
    expect(parsed.matchedEndpoints).toEqual(['UserTimeline']);
    expect(parsed.tweets.map((tweet) => tweet.postId)).toEqual(['9', '10']);
    expect(parsed.tweets[0]?.isPinned).toBe(true);
    expect(parsed.tweets[0]?.text).toBe('pinned post');
    expect(parsed.tweets[0]?.createdAt).toBe(createdAt);
    expect(parsed.tweets[0]?.metrics.views).toBe(9000);
    expect(parsed.tweets[1]?.text).toBe('profile post');
    expect(parsed.tweets[1]?.metrics.views).toBe(1500);
  });

  it('parses TweetResultByRestId for a single status', () => {
    const body = { data: { tweetResult: { result: tweetResult() } } };
    const parsed = parseXApiResponse(
      'https://api.x.com/graphql/xxx/TweetResultByRestId?variables=',
      body,
    );
    expect(parsed.matchedEndpoints).toEqual(['TweetResultByRestId']);
    expect(parsed.tweets).toHaveLength(1);
    expect(parsed.tweets[0]?.author.handle).toBe('spamking88');
    expect(parsed.tweets[0]?.postId).toBe('1720000000000000001');
  });

  it('reads the avatar and the first media thumbnail', () => {
    const body = {
      data: {
        home: {
          home_timeline_urt: {
            instructions: [
              {
                entries: [
                  entry(
                    'tweet-1',
                    tweetResult({
                      legacy: {
                        full_text: 'look',
                        extended_entities: {
                          media: [
                            { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/A.jpg' },
                          ],
                        },
                      },
                      core: {
                        user_results: {
                          result: {
                            __typename: 'User',
                            rest_id: '1',
                            core: { screen_name: 'alice', name: 'Alice' },
                            avatar: {
                              image_url: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg',
                            },
                          },
                        },
                      },
                    }),
                  ),
                ],
              },
            ],
          },
        },
      },
    };
    const tweet = parseXApiResponse('https://x.com/i/api/graphql/xxx/HomeTimeline', body).tweets[0];
    expect(tweet?.author.avatarUrl).toBe('https://pbs.twimg.com/profile_images/1/a_normal.jpg');
    expect(tweet?.mediaUrl).toBe('https://pbs.twimg.com/media/A.jpg');
    expect(tweet?.media).toBe('photo');
  });

  it('uses the full note_tweet text for long posts', () => {
    const body = {
      data: {
        home: {
          home_timeline_urt: {
            instructions: [
              {
                entries: [
                  entry(
                    'tweet-1',
                    tweetResult({
                      legacy: { full_text: '前 280 字… https://t.co/abc', lang: 'zh' },
                      note_tweet: { note_tweet_results: { result: { text: '完整的长帖正文' } } },
                    }),
                  ),
                ],
              },
            ],
          },
        },
      },
    };
    const parsed = parseXApiResponse('https://x.com/i/api/graphql/xxx/HomeTimeline', body);
    expect(parsed.tweets[0]?.text).toBe('完整的长帖正文');
  });

  it('unwraps retweets and TweetWithVisibilityResults', () => {
    const body = {
      data: {
        home: {
          home_timeline_urt: {
            instructions: [
              {
                entries: [
                  entry(
                    'tweet-1',
                    tweetResult({
                      __typename: 'TweetWithVisibilityResults',
                      tweet: tweetResult(),
                      legacy: undefined,
                      core: undefined,
                    }),
                  ),
                  entry(
                    'tweet-2',
                    tweetResult({
                      legacy: {
                        full_text: 'RT @other: hi',
                        lang: 'en',
                        retweeted_status_result: {
                          result: tweetResult({
                            core: {
                              user_results: {
                                result: {
                                  rest_id: '900000000000000003',
                                  legacy: {
                                    screen_name: 'original01',
                                    name: 'Orig',
                                    description: '',
                                    following: false,
                                  },
                                },
                              },
                            },
                          }),
                        },
                      },
                    }),
                  ),
                  entry('promoted-tweet-3', tweetResult()),
                ],
              },
            ],
          },
        },
      },
    };
    const parsed = parseXApiResponse('https://x.com/i/api/graphql/xxx/HomeLatestTimeline', body);
    expect(parsed.matchedEndpoints).toEqual(['HomeTimeline']);
    expect(parsed.tweets).toHaveLength(2);
    expect(parsed.promoted).toHaveLength(1);
    expect(parsed.tweets[0]?.author.handle).toBe('spamking88');
    const retweet = parsed.tweets.find((t) => t.isRetweet);
    expect(retweet?.author.handle).toBe('original01');
  });

  it('parses SearchTimeline (search f=live) with rest_id and bio', () => {
    const body = {
      data: {
        search_by_raw_query: {
          search_timeline: {
            timeline: {
              instructions: [
                {
                  entries: [
                    entry('tweet-1720000000000000001', tweetResult()),
                    entry('promoted-tweet-2', tweetResult({ rest_id: '1720000000000000002' })),
                  ],
                },
              ],
            },
          },
        },
      },
    };
    const parsed = parseXApiResponse(
      'https://x.com/i/api/graphql/xxx/SearchTimeline?variables=',
      body,
    );
    expect(parsed.matchedEndpoints).toEqual(['SearchTimeline']);
    expect(parsed.tweets).toHaveLength(1);
    expect(parsed.promoted).toHaveLength(1);
    expect(parsed.tweets[0]?.author.xUserId).toBe('900000000000000001');
    expect(parsed.tweets[0]?.author.bio).toBe('giveaway expert');
  });

  it('parses ListMembers with rest_id and blocking state', () => {
    const body = {
      data: {
        list: {
          members_timeline: {
            timeline: {
              instructions: [
                {
                  type: 'TimelineAddEntries',
                  entries: [
                    {
                      entryId: 'user-1',
                      content: {
                        itemContent: {
                          user_results: {
                            result: {
                              rest_id: '900000000000000001',
                              legacy: { screen_name: 'spamking88', blocking: false },
                            },
                          },
                        },
                      },
                    },
                    {
                      entryId: 'user-2',
                      content: {
                        itemContent: {
                          user_results: {
                            result: {
                              rest_id: '900000000000000009',
                              legacy: { screen_name: 'already01', blocking: true },
                            },
                          },
                        },
                      },
                    },
                  ],
                },
              ],
            },
          },
        },
      },
    };
    const parsed = parseXApiResponse(
      'https://x.com/i/api/graphql/xxx/ListMembers?variables=',
      body,
    );
    expect(parsed.listMembers).toEqual([
      { xUserId: '900000000000000001', handle: 'spamking88', blocking: false },
      { xUserId: '900000000000000009', handle: 'already01', blocking: true },
    ]);
  });

  it('parses self handle from account settings', () => {
    const parsed = parseXApiResponse('https://api.x.com/1.1/account/settings.json', {
      screen_name: 'kim',
    });
    expect(parsed.selfHandle).toBe('kim');
  });

  it('parses Following accounts, stable IDs and the bottom cursor', () => {
    const parsed = parseXApiResponse('https://x.com/i/api/graphql/query/Following?variables=', {
      data: {
        user: {
          result: {
            timeline: {
              timeline: {
                instructions: [
                  {
                    type: 'TimelineAddEntries',
                    entries: [
                      {
                        entryId: 'user-1',
                        content: {
                          itemContent: {
                            user_results: {
                              result: {
                                rest_id: '101',
                                legacy: { screen_name: 'FollowedOne' },
                              },
                            },
                          },
                        },
                      },
                      {
                        entryId: 'user-2',
                        content: {
                          itemContent: {
                            user_results: {
                              result: {
                                rest_id: '102',
                                core: { screen_name: 'CurrentShape', name: 'Current Shape' },
                                profile_bio: { description: 'new user shape' },
                                relationship_perspectives: { following: true },
                              },
                            },
                          },
                        },
                      },
                      {
                        entryId: 'cursor-bottom-0',
                        content: { cursorType: 'Bottom', value: 'next-cursor' },
                      },
                    ],
                  },
                ],
              },
            },
          },
        },
      },
    });

    expect(parsed.following).toEqual([
      { handle: 'FollowedOne', xUserId: '101' },
      { handle: 'CurrentShape', xUserId: '102' },
    ]);
    expect(parsed.followingCursor).toBe('next-cursor');
  });

  it('returns empty result for unknown endpoints and garbage', () => {
    expect(parseXApiResponse('https://x.com/i/api/other', {}).matchedEndpoints).toEqual([]);
    expect(
      parseXApiResponse('https://x.com/i/api/graphql/HomeTimeline', 'not-an-object').tweets,
    ).toEqual([]);
    expect(parseXApiResponse('https://x.com/i/api/graphql/HomeTimeline', null).tweets).toEqual([]);
    // 畸形条目安全跳过，不 throw
    const parsed = parseXApiResponse('https://x.com/i/api/graphql/HomeTimeline', {
      data: {
        home: {
          home_timeline_urt: { instructions: [{ entries: [entry('tweet-1', { broken: true })] }] },
        },
      },
    });
    expect(parsed.tweets).toEqual([]);
  });
});
