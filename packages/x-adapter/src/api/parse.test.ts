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
    expect(mayMatchEndpoint('https://twitter.com/i/api/graphql')).toBe(true);
    expect(mayMatchEndpoint('https://api.twitter.com/graphql')).toBe(true);
    expect(mayMatchEndpoint('https://evil.example/graphql')).toBe(false);
    expect(mayMatchEndpoint('https://sub.x.com/graphql')).toBe(false);
    expect(mayMatchEndpoint('http://x.com/graphql')).toBe(false);
    expect(mayMatchEndpoint('https://x.com/i/api/1.1/graphql/viewer_context.json')).toBe(false);
    expect(mayMatchEndpoint('https://api.x.com/graphql/abc/DirectMessageInboxQuery')).toBe(false);
  });

  it('supports all 2026-12 x-web GraphQL operation names and response paths', () => {
    const newOps = [
      'SearchByRawQuery',
      'ListTimeline',
      'listMembersQuery',
      'followingQuery',
      'UserRepliesTimeline',
      'UserRepostsTimeline',
      'UserPhotoTimeline',
      'UserVideoTimeline',
      'UserArticlesTweets',
      'likesQuery',
      'userHoverCardBodyQuery',
      'userHoverCardCachedQuery',
      'CachedFocalTweetQuery',
      'TweetResultById',
      'TweetResultByRestId',
      'BookmarkTimeline',
    ];
    for (const op of newOps) {
      expect(mayMatchEndpoint(`https://api.x.com/graphql/qid/${op}?variables=%7B%7D`)).toBe(true);
    }

    // SearchByRawQuery
    const search = parseXApiResponse('https://api.x.com/graphql/qid/SearchByRawQuery?variables=', {
      data: {
        search_by_raw_query: {
          search_timeline: {
            timeline: { instructions: [{ entries: [entry('tweet-1', tweetResult())] }] },
          },
        },
      },
    });
    expect(search.matchedEndpoints).toEqual(['SearchTimeline']);
    expect(search.tweets).toHaveLength(1);

    // ListTimeline & listMembersQuery with list_by_rest_id_v2
    const listTweets = parseXApiResponse('https://api.x.com/graphql/qid/ListTimeline?variables=', {
      data: {
        list_by_rest_id_v2: {
          tweets_timeline: {
            timeline: { instructions: [{ entries: [entry('tweet-1', tweetResult())] }] },
          },
        },
      },
    });
    expect(listTweets.matchedEndpoints).toEqual(['ListLatestTweetsTimeline']);
    expect(listTweets.tweets).toHaveLength(1);

    const listMembersBody = {
      data: {
        list_by_rest_id_v2: {
          members_timeline: {
            timeline: {
              instructions: [
                {
                  __typename: 'TimelineAddEntries',
                  entries: [
                    {
                      entry_id: 'user-900',
                      content: {
                        content: {
                          user_results: {
                            result: {
                              rest_id: '900',
                              core: { screen_name: 'list_member' },
                              relationship_perspectives: { blocking: true },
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
    const listMembers = parseXApiResponse(
      'https://api.x.com/graphql/qid/listMembersQuery?variables=',
      listMembersBody,
    );
    expect(listMembers.matchedEndpoints).toEqual(['ListMembers']);
    expect(listMembers.listMembers).toEqual([
      { xUserId: '900', handle: 'list_member', blocking: true },
    ]);
    expect(parseXApiResponse('https://api.x.com/graphql', listMembersBody).listMembers).toEqual([
      { xUserId: '900', handle: 'list_member', blocking: true },
    ]);

    // followingQuery (both URL and bare /graphql shape)
    const followingBody = {
      data: {
        user_result_by_screen_name: {
          result: {
            following_timeline: {
              timeline: {
                instructions: [
                  {
                    __typename: 'TimelineAddEntries',
                    entries: [
                      {
                        entry_id: 'user-555',
                        content: {
                          content: {
                            user_results: {
                              result: {
                                rest_id: '555',
                                core: { screen_name: 'friend_x' },
                              },
                            },
                          },
                        },
                      },
                      {
                        entry_id: 'cursor-bottom-1',
                        content: { cursor_type: 'Bottom', value: 'cur-next' },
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
    const followingByUrl = parseXApiResponse(
      'https://api.x.com/graphql/qid/followingQuery?variables=',
      followingBody,
    );
    expect(followingByUrl.matchedEndpoints).toEqual(['Following']);
    expect(followingByUrl.following).toEqual([{ handle: 'friend_x', xUserId: '555' }]);
    expect(followingByUrl.followingCursor).toBe('cur-next');

    const followingByShape = parseXApiResponse('https://api.x.com/graphql', followingBody);
    expect(followingByShape.matchedEndpoints).toEqual(['Following']);
    expect(followingByShape.following).toEqual([{ handle: 'friend_x', xUserId: '555' }]);

    // likesQuery (data.user_result_by_rest_id.result.favorites_by_time_timeline_v2)
    const likesBody = {
      data: {
        user_result_by_rest_id: {
          result: {
            favorites_by_time_timeline_v2: {
              timeline: { instructions: [{ entries: [entry('tweet-1', tweetResult())] }] },
            },
          },
        },
      },
    };
    expect(
      parseXApiResponse('https://api.x.com/graphql/qid/likesQuery?variables=', likesBody).tweets,
    ).toHaveLength(1);
    expect(parseXApiResponse('https://api.x.com/graphql', likesBody).matchedEndpoints).toEqual([
      'UserTimeline',
    ]);

    // userHoverCardBodyQuery / userHoverCardCachedQuery
    const hoverBody = {
      data: {
        user_result_by_screen_name: {
          result: {
            rest_id: '303',
            core: { screen_name: 'hover_user', name: 'Hover User' },
            profile_bio: { description: 'hover bio' },
            relationship_perspectives: { following: true },
          },
        },
      },
    };
    for (const op of ['userHoverCardBodyQuery', 'userHoverCardCachedQuery']) {
      const parsed = parseXApiResponse(`https://api.x.com/graphql/qid/${op}`, hoverBody);
      expect(parsed.matchedEndpoints).toEqual(['UserByScreenName']);
      expect(parsed.users[0]).toMatchObject({
        handle: 'hover_user',
        xUserId: '303',
        bio: 'hover bio',
        following: true,
      });
    }

    // CachedFocalTweetQuery / TweetResultById / TweetResultByRestId
    const focalBody = {
      data: { tweet_result_by_rest_id: { result: tweetResult({ rest_id: '888' }) } },
    };
    for (const op of ['CachedFocalTweetQuery', 'TweetResultById', 'TweetResultByRestId']) {
      const parsed = parseXApiResponse(`https://api.x.com/graphql/qid/${op}`, focalBody);
      expect(parsed.matchedEndpoints).toEqual(['TweetDetail']);
      expect(parsed.tweets[0]?.postId).toBe('888');
    }

    // BookmarkTimeline (bookmark_timeline_v2)
    const bookmarksBody = {
      data: {
        bookmark_timeline_v2: {
          timeline: { instructions: [{ entries: [entry('tweet-1', tweetResult())] }] },
        },
      },
    };
    expect(
      parseXApiResponse('https://api.x.com/graphql/qid/BookmarkTimeline', bookmarksBody)
        .matchedEndpoints,
    ).toEqual(['BookmarkTimeline']);
    expect(
      parseXApiResponse('https://x.com/i/api/graphql/qid/Bookmarks?variables={}', bookmarksBody)
        .matchedEndpoints,
    ).toEqual(['BookmarkTimeline']);
    expect(mayMatchEndpoint('https://x.com/i/api/graphql/qid/Bookmarks?variables={}')).toBe(true);
    expect(mayMatchEndpoint('https://x.com/i/api/graphql/qid/BookmarksAllDelete')).toBe(false);
    expect(parseXApiResponse('https://api.x.com/graphql', bookmarksBody).tweets).toHaveLength(1);
  });

  it('dispatches bare /graphql by operationName and isolates user-list timelines from UserTimeline', () => {
    // 透传 operationName：即使空末页没有 user- 条目，也按 Following 分发
    const emptyFollowing = {
      data: {
        user: {
          result: {
            timeline: { timeline: { instructions: [{ type: 'TimelineAddEntries', entries: [] }] } },
          },
        },
      },
    };
    expect(
      parseXApiResponse('https://api.x.com/graphql', emptyFollowing, 'Following').matchedEndpoints,
    ).toEqual(['Following']);
    // 非 X 域名即使带 operationName 也必须拒绝
    expect(
      parseXApiResponse('https://evil.example/graphql', emptyFollowing, 'Following')
        .matchedEndpoints,
    ).toEqual([]);

    // 无 operationName 时按扁平 user- 条目形状识别旧版 Following
    const legacyFollowing = {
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
                        entryId: 'user-77',
                        content: {
                          itemContent: {
                            user_results: {
                              result: { rest_id: '77', legacy: { screen_name: 'legacy_f' } },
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
    const parsedLegacy = parseXApiResponse('https://x.com/graphql', legacyFollowing);
    expect(parsedLegacy.matchedEndpoints).toEqual(['Following']);
    expect(parsedLegacy.following).toEqual([{ handle: 'legacy_f', xUserId: '77' }]);

    // 裸 /graphql 透传 Followers 等非关注操作名时，即便响应是旧版 data.user.result.timeline + user-*，也绝不误判为 Following
    for (const op of [
      'Followers',
      'BlueVerifiedFollowers',
      'VerifiedFollowers',
      'FollowersYouKnow',
    ]) {
      const parsedFollower = parseXApiResponse('https://api.x.com/graphql', legacyFollowing, op);
      expect(parsedFollower.matchedEndpoints).toEqual([]);
      expect(parsedFollower.following).toEqual([]);
      expect(parsedFollower.tweets).toEqual([]);
    }

    // followers_timeline 等用户列表 timeline 不得被 profileTimelineInstructions 误判为推文或 Following
    for (const key of [
      'followers_timeline',
      'blue_verified_followers_timeline',
      'friends_following_timeline',
      'business_profile_team_timeline',
    ]) {
      const nonFollowing = {
        data: {
          user_result_by_screen_name: {
            result: {
              __typename: 'User',
              [key]: {
                timeline: {
                  instructions: [
                    {
                      __typename: 'TimelineAddEntries',
                      entries: [
                        {
                          entry_id: 'user-1',
                          content: {
                            content: {
                              user_results: {
                                result: { rest_id: '1', core: { screen_name: 'follower_only' } },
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
      const parsed = parseXApiResponse('https://api.x.com/graphql', nonFollowing);
      expect(parsed.matchedEndpoints).toEqual([]);
      expect(parsed.following).toEqual([]);
      expect(parsed.tweets).toEqual([]);
    }

    // 载荷同时含 user_result_by_screen_name 资料与 *_timeline 时一并填充 data.users 与 data.tweets
    const combined = parseXApiResponse('https://api.x.com/graphql', {
      data: {
        user_result_by_screen_name: {
          result: {
            __typename: 'User',
            rest_id: '2606432720',
            core: { screen_name: 'design_lead', name: 'Design Lead' },
            profile_bio: { description: 'combined bio' },
            relationship_perspectives: { following: true },
            profile_user_originals_timeline: {
              timeline: { instructions: [{ entries: [entry('tweet-1', tweetResult())] }] },
            },
          },
        },
      },
    });
    expect(combined.matchedEndpoints).toEqual(['UserTimeline']);
    expect(combined.tweets).toHaveLength(1);
    expect(combined.users).toEqual([
      {
        handle: 'design_lead',
        xUserId: '2606432720',
        displayName: 'Design Lead',
        bio: 'combined bio',
        following: true,
        stats: {},
      },
    ]);
  });

  it('handles verification.verified_type, reply_to_user_results, and promoted module sub-items', () => {
    // verification.verified_type（金/灰标无 is_blue_verified）
    const bizUser = parseXApiResponse('https://api.x.com/graphql/qid/UserByScreenName', {
      data: {
        user_result_by_screen_name: {
          result: {
            rest_id: '10',
            core: { screen_name: 'biz_corp' },
            verification: { verified_type: 'Business' },
          },
        },
      },
    });
    expect(bizUser.users[0]?.stats.isBlueVerified).toBe(true);

    const noneUser = parseXApiResponse('https://api.x.com/graphql/qid/UserByScreenName', {
      data: {
        user_result_by_screen_name: {
          result: {
            rest_id: '11',
            core: { screen_name: 'plain_user' },
            verification: { verified_type: 'None' },
          },
        },
      },
    });
    expect(noneUser.users[0]?.stats.isBlueVerified).toBeUndefined();

    // 回复已删帖：无 reply_to_results，仅剩 reply_to_user_results 时 isReply 为 true；空对象保持 false
    const detail = parseXApiResponse('https://api.x.com/graphql/qid/TweetDetail', {
      data: {
        threaded_conversation_with_injections_v2: {
          instructions: [
            {
              __typename: 'TimelineAddEntries',
              entries: [
                {
                  entry_id: 'conversationthread-1',
                  content: {
                    items: [
                      {
                        entry_id: 'conversationthread-1-tweet-1',
                        item: {
                          content: {
                            tweet_results: {
                              result: tweetResult({
                                rest_id: '1001',
                                legacy: { full_text: 'reply to deleted', lang: 'en' },
                                reply_to_user_results: {
                                  result: { core: { screen_name: 'deleted_op' } },
                                },
                              }),
                            },
                          },
                        },
                      },
                      {
                        entry_id: 'conversationthread-1-tweet-2',
                        item: {
                          content: {
                            tweet_results: {
                              result: tweetResult({
                                rest_id: '1002',
                                legacy: { full_text: 'normal post', lang: 'en' },
                                reply_to_user_results: {},
                              }),
                            },
                          },
                        },
                      },
                      {
                        entry_id: 'conversationthread-1-tweet-3',
                        item: {
                          content: {
                            promoted_metadata: { impressionId: 'ad-1' },
                            tweet_results: {
                              result: tweetResult({
                                rest_id: '1003',
                                legacy: { full_text: 'sponsored reply', lang: 'en' },
                              }),
                            },
                          },
                        },
                      },
                      {
                        entry_id: 'conversationthread-1-tweet-4',
                        item: {
                          itemContent: {
                            promotedMetadata: { impressionId: 'ad-2' },
                            tweet_results: {
                              result: tweetResult({
                                rest_id: '1004',
                                legacy: { full_text: 'sponsored reply 2', lang: 'en' },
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
    });
    expect(detail.tweets.map((t) => [t.postId, t.isReply, t.inReplyToHandle])).toEqual([
      ['1001', true, 'deleted_op'],
      ['1002', false, undefined],
    ]);
    expect(detail.promoted.map((t) => [t.postId, t.isPromoted])).toEqual([
      ['1003', true],
      ['1004', true],
    ]);
  });

  it('2026-12 x-web 转推嵌套在 legacy.retweeted_status_results.result 时解包原帖与浏览量', () => {
    const home = parseXApiResponse(
      'https://api.x.com/graphql/sFLKAE3ANfxMeG59Ck3JiQ/HomeLatestTimelineQuery',
      {
        data: {
          home: {
            home_timeline_urt: {
              instructions: [
                {
                  __typename: 'TimelineAddEntries',
                  entries: [
                    {
                      entry_id: 'tweet-2134859342843432968',
                      content: {
                        __typename: 'TimelineTimelineItem',
                        itemContent: {
                          tweet_results: {
                            result: {
                              __typename: 'Tweet',
                              rest_id: '2134859342843432968',
                              core: {
                                user_results: {
                                  result: {
                                    rest_id: '555',
                                    core: { name: 'Retweeter', screen_name: 'retweeter_user' },
                                  },
                                },
                              },
                              legacy: {
                                lang: 'zh',
                                retweeted_status_results: {
                                  rest_id: '2134778081307173318',
                                  result: {
                                    __typename: 'Tweet',
                                    rest_id: '2134778081307173318',
                                    core: {
                                      user_results: {
                                        result: {
                                          rest_id: '3178231',
                                          core: { name: '宝玉', screen_name: 'dotey' },
                                          relationship_counts: { followers: 200000 },
                                        },
                                      },
                                    },
                                    details: {
                                      full_text: '原帖内容',
                                      created_at_ms: 1797800000000,
                                    },
                                    counts: { favorite_count: 100, retweet_count: 25 },
                                    views: { count: '15800' },
                                  },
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
    );

    expect(home.matchedEndpoints).toEqual(['HomeTimeline']);
    expect(home.tweets).toHaveLength(1);
    expect(home.tweets[0]).toMatchObject({
      postId: '2134778081307173318',
      isRetweet: true,
      author: { handle: 'dotey', displayName: '宝玉', stats: { followers: 200000 } },
      text: '原帖内容',
      metrics: { views: 15800, likes: 100, retweets: 25 },
    });
  });

  it('裸 /graphql 响应同时带 profile_user_originals_timeline 与 about_profile 时不丢推文并保留属地', () => {
    const parsed = parseXApiResponse('https://x.com/graphql', {
      data: {
        user_result_by_screen_name: {
          result: {
            __typename: 'User',
            rest_id: '1003108045851770881',
            core: { screen_name: 'edison_aware', name: 'Edison' },
            about_profile: { account_based_in: 'Japan', is_location_accurate: true },
            profile_user_originals_timeline: {
              timeline: {
                instructions: [
                  {
                    __typename: 'TimelineAddEntries',
                    entries: [
                      {
                        entry_id: 'tweet-2134840785338302554',
                        content: {
                          __typename: 'TimelineTimelineItem',
                          itemContent: {
                            tweet_results: {
                              result: {
                                __typename: 'Tweet',
                                rest_id: '2134840785338302554',
                                core: {
                                  user_results: {
                                    result: {
                                      rest_id: '1003108045851770881',
                                      core: { screen_name: 'edison_aware', name: 'Edison' },
                                    },
                                  },
                                },
                                details: {
                                  full_text: 'timeline post',
                                  created_at_ms: 1797820000000,
                                },
                                views: { count: '569' },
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
    });

    expect(parsed.matchedEndpoints).toEqual(['UserTimeline']);
    expect(parsed.tweets).toHaveLength(1);
    expect(parsed.tweets[0]?.postId).toBe('2134840785338302554');
    expect(parsed.tweets[0]?.metrics.views).toBe(569);
  });

  it('2026-12 x-web viewerQuery（直链、裸 /graphql 操作名与 shape 分发）提取当前登录 selfHandle', () => {
    const viewerBody = {
      data: {
        viewer: {
          user_results: {
            result: {
              __typename: 'User',
              rest_id: '1779691567546269696',
              core: { screen_name: 'realchendahuang', name: '陈大黄' },
              relationship_counts: { followers: 23666, following: 3445 },
            },
          },
        },
      },
    };

    expect(
      mayMatchEndpoint('https://api.x.com/graphql/sUuqkmiut/viewerQuery?variables=%7B%7D'),
    ).toBe(true);
    for (const parsed of [
      parseXApiResponse('https://api.x.com/graphql/sUuqkmiut/viewerQuery', viewerBody),
      parseXApiResponse('https://x.com/graphql', viewerBody, 'viewerQuery'),
      parseXApiResponse('https://x.com/graphql', viewerBody),
    ]) {
      expect(parsed.matchedEndpoints).toEqual(['Viewer']);
      expect(parsed.selfHandle).toBe('realchendahuang');
      expect(parsed.users[0]).toMatchObject({
        handle: 'realchendahuang',
        xUserId: '1779691567546269696',
        stats: { followers: 23666, followingCount: 3445 },
      });
    }
  });

  it('2026-12 x-web NotificationsTimeline（直链、裸 /graphql 操作名与 shape 分发）提取通知页内嵌推文', () => {
    const notifBody = {
      data: {
        viewer_v2: {
          user_results: {
            result: {
              __typename: 'User',
              notification_timeline: {
                timeline: {
                  instructions: [
                    { __typename: 'TimelineClearCache' },
                    {
                      __typename: 'TimelineAddEntries',
                      entries: [
                        {
                          entryId: 'cursor-top-1',
                          content: { __typename: 'TimelineTimelineCursor', value: 'top' },
                        },
                        {
                          entryId: 'notification-1',
                          content: {
                            __typename: 'TimelineTimelineItem',
                            itemContent: {
                              __typename: 'TimelineNotification',
                              rich_message: { text: 'Alice 点赞了你的帖子' },
                            },
                          },
                        },
                        {
                          entryId: 'tweet-2138560789065937068',
                          content: {
                            __typename: 'TimelineTimelineItem',
                            itemContent: {
                              __typename: 'TimelineTweet',
                              tweet_results: {
                                result: {
                                  __typename: 'Tweet',
                                  rest_id: '2138560789065937068',
                                  core: {
                                    user_results: {
                                      result: {
                                        __typename: 'User',
                                        rest_id: '10086',
                                        core: { screen_name: 'yinervc', name: 'Yiner' },
                                        relationship_counts: { followers: 4200, following: 300 },
                                      },
                                    },
                                  },
                                  details: {
                                    full_text: '@realchendahuang 回复测试',
                                    created_at_ms: 1798707000000,
                                  },
                                  counts: { favorite_count: 12, reply_count: 2 },
                                  views: { count: '980' },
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
      },
    };

    expect(
      mayMatchEndpoint('https://api.x.com/graphql/abc123/NotificationsTimeline?variables=%7B%7D'),
    ).toBe(true);
    for (const parsed of [
      parseXApiResponse('https://api.x.com/graphql/abc123/NotificationsTimeline', notifBody),
      parseXApiResponse('https://x.com/graphql', notifBody, 'NotificationsTimeline'),
      parseXApiResponse('https://x.com/graphql', notifBody),
    ]) {
      expect(parsed.matchedEndpoints).toEqual(['NotificationsTimeline']);
      expect(parsed.tweets).toHaveLength(1);
      expect(parsed.tweets[0]).toMatchObject({
        postId: '2138560789065937068',
        author: { handle: 'yinervc', xUserId: '10086' },
        metrics: { views: 980, likes: 12, replies: 2 },
      });
    }
  });
});
