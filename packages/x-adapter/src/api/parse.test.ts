import { describe, expect, it } from 'vitest';
import { mayMatchEndpoint, parseXApiResponse } from './parse';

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

  it('parses 2026-12 x-web Relay GraphQL user, profile timeline, and tweet detail payloads', () => {
    const profileUserBody = {
      data: {
        user_result_by_screen_name: {
          result: {
            __typename: 'User',
            rest_id: '2606432720',
            core: {
              created_at_ms: 1404607461789,
              name: 'Design Lead',
              screen_name: 'design_lead',
            },
            avatar: { image_url: 'https://pbs.twimg.com/profile_images/1/avatar_normal.png' },
            profile_bio: { description: 'building x-web' },
            relationship_counts: { followers: 236619, following: 502 },
            tweet_counts: { tweets: 1629 },
            privacy: { protected: false },
            verification: { is_blue_verified: true },
            legacy: { withheld_scope: '' },
          },
        },
      },
    };
    const userParsed = parseXApiResponse(
      'https://api.x.com/graphql/abc123/UserByScreenName?variables=%7B%7D',
      profileUserBody,
    );
    expect(userParsed.matchedEndpoints).toEqual(['UserByScreenName']);
    expect(userParsed.users).toEqual([
      {
        handle: 'design_lead',
        xUserId: '2606432720',
        displayName: 'Design Lead',
        bio: 'building x-web',
        avatarUrl: 'https://pbs.twimg.com/profile_images/1/avatar_normal.png',
        stats: {
          followers: 236619,
          followingCount: 502,
          tweets: 1629,
          createdAt: 1404607461789,
          isProtected: false,
          isBlueVerified: true,
        },
      },
    ]);

    const originalsBody = {
      data: {
        user_result_by_screen_name: {
          result: {
            __typename: 'User',
            profile_user_originals_timeline: {
              timeline: {
                instructions: [
                  { __typename: 'TimelineClearCache' },
                  {
                    __typename: 'TimelinePinEntry',
                    entry: {
                      entry_id: 'tweet-2036929094697545869',
                      content: {
                        __typename: 'TimelineTimelineItem',
                        content: {
                          tweet_results: {
                            result: {
                              __typename: 'Tweet',
                              rest_id: '2036929094697545869',
                              core: {
                                user_results: {
                                  result: {
                                    rest_id: '2606432720',
                                    core: { name: 'Design Lead', screen_name: 'design_lead' },
                                    relationship_counts: { followers: 236619, following: 502 },
                                    verification: { is_blue_verified: true },
                                  },
                                },
                              },
                              counts: {
                                bookmark_count: 717,
                                favorite_count: 12514,
                                quote_count: 244,
                                reply_count: 1290,
                                retweet_count: 876,
                              },
                              details: {
                                created_at_ms: 1774476715000,
                                full_text: 'Pinned x-web post',
                              },
                              legacy: { entities: {}, lang: 'en' },
                              media_entities2: [
                                {
                                  type: 'photo',
                                  media_url_https: 'https://pbs.twimg.com/media/XWEB1.jpg',
                                },
                              ],
                              quoted_tweet_results: { rest_id: '2129983509322252583' },
                              views: { count: '110466094' },
                            },
                          },
                        },
                      },
                    },
                  },
                  {
                    __typename: 'TimelineAddEntries',
                    entries: [
                      {
                        entry_id: 'tweet-2130429313900237150',
                        content: {
                          __typename: 'TimelineTimelineItem',
                          content: {
                            tweet_results: {
                              result: {
                                __typename: 'Tweet',
                                rest_id: '2130429313900237150',
                                retweeted_status_results: {
                                  result: {
                                    __typename: 'Tweet',
                                    rest_id: '2130400000000000001',
                                    core: {
                                      user_results: {
                                        result: {
                                          rest_id: '999',
                                          core: { name: 'Orig Author', screen_name: 'orig_author' },
                                        },
                                      },
                                    },
                                    counts: { favorite_count: 42 },
                                    details: {
                                      created_at_ms: 1796768904000,
                                      full_text: 'Reposted',
                                    },
                                    legacy: { lang: 'en' },
                                  },
                                },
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
      },
    };
    const timelineParsed = parseXApiResponse('https://api.x.com/graphql', originalsBody);
    expect(timelineParsed.matchedEndpoints).toEqual(['UserTimeline']);
    expect(timelineParsed.tweets).toHaveLength(2);
    expect(timelineParsed.tweets[0]).toMatchObject({
      postId: '2036929094697545869',
      text: 'Pinned x-web post',
      createdAt: 1774476715000,
      isPinned: true,
      isQuote: true,
      isReply: false,
      media: 'photo',
      mediaUrl: 'https://pbs.twimg.com/media/XWEB1.jpg',
      metrics: {
        views: 110466094,
        likes: 12514,
        retweets: 876,
        replies: 1290,
        quotes: 244,
        bookmarks: 717,
      },
    });
    expect(timelineParsed.tweets[1]).toMatchObject({
      postId: '2130400000000000001',
      isRetweet: true,
      author: { handle: 'orig_author', xUserId: '999' },
      text: 'Reposted',
      metrics: { likes: 42 },
    });

    const detailBody = {
      data: {
        threaded_conversation_with_injections_v2: {
          instructions: [
            {
              __typename: 'TimelineAddEntries',
              entries: [
                {
                  entry_id: 'conversationthread-1',
                  content: {
                    __typename: 'TimelineTimelineModule',
                    items: [
                      {
                        entry_id: 'conversationthread-1-tweet-2130317279413801312',
                        item: {
                          __typename: 'TimelineTimelineItem',
                          content: {
                            tweet_results: {
                              result: {
                                __typename: 'Tweet',
                                rest_id: '2130317279413801312',
                                core: {
                                  user_results: {
                                    result: {
                                      rest_id: '42',
                                      core: { name: 'Replier', screen_name: 'replier_x' },
                                    },
                                  },
                                },
                                counts: { favorite_count: 2 },
                                details: { created_at_ms: 1796742193000, full_text: 'Reply text' },
                                legacy: { lang: 'en' },
                                reply_to_results: { rest_id: '2130311619834237047' },
                                reply_to_user_results: {
                                  result: { core: { screen_name: 'design_lead' } },
                                },
                                views: { count: '286' },
                              },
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
        tweet_result_by_rest_id: {
          result: {
            __typename: 'Tweet',
            rest_id: '2130311619834237047',
            core: {
              user_results: {
                result: {
                  rest_id: '2606432720',
                  core: { name: 'Design Lead', screen_name: 'design_lead' },
                },
              },
            },
            counts: { favorite_count: 301, reply_count: 26 },
            details: { created_at_ms: 1796740844000, full_text: 'Focal post' },
            legacy: { lang: 'en' },
            views: { count: '9253' },
          },
        },
      },
    };
    const detailParsed = parseXApiResponse('https://x.com/graphql', detailBody);
    expect(detailParsed.matchedEndpoints).toEqual(['TweetDetail']);
    expect(detailParsed.tweets).toHaveLength(2);
    expect(detailParsed.tweets[0]).toMatchObject({
      postId: '2130317279413801312',
      isReply: true,
      inReplyToId: '2130311619834237047',
      inReplyToHandle: 'design_lead',
    });
    expect(detailParsed.tweets[1]).toMatchObject({
      postId: '2130311619834237047',
      text: 'Focal post',
      metrics: { views: 9253, likes: 301, replies: 26 },
    });

    // 裸 Relay GraphQL 路径放行，但 1.1 遥测端点和无关操作名继续跳过
    expect(mayMatchEndpoint('https://api.x.com/graphql')).toBe(true);
    expect(mayMatchEndpoint('https://x.com/i/api/graphql')).toBe(true);
    expect(mayMatchEndpoint('https://x.com/i/api/1.1/graphql/viewer_context.json')).toBe(false);
    expect(mayMatchEndpoint('https://api.x.com/graphql/abc/NotificationsTimeline')).toBe(false);
  });
});
