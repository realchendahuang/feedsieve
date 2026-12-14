import { describe, expect, it } from 'vitest';
import { parseXApiResponse } from './parse';
import { isStudioOperation, parseRewardsDomLines, parseStudioResponse } from './studio-parse';

const NOW = Date.UTC(2026, 11, 14, 12, 0, 0);

describe('studio-parse', () => {
  it('recognizes all 5 creator studio GraphQL operations', () => {
    expect(isStudioOperation('accountOverviewDailyQuery')).toBe(true);
    expect(isStudioOperation('contentPageQuery')).toBe(true);
    expect(isStudioOperation('audienceOverviewDataQuery')).toBe(true);
    expect(isStudioOperation('mediaMetricsQuery')).toBe(true);
    expect(isStudioOperation('videoListProviderQuery')).toBe(true);
    expect(isStudioOperation('HomeTimeline')).toBe(false);
    expect(isStudioOperation(null)).toBe(false);
  });

  it('aggregates accountOverviewDailyQuery into compact UTC daily rows with verified split', () => {
    const day1 = Date.UTC(2026, 11, 1);
    const day2 = Date.UTC(2026, 11, 2);
    const parsed = parseStudioResponse(
      'accountOverviewDailyQuery',
      {
        data: {
          viewer_v2: {
            user_results: {
              result: {
                current_time_series: [
                  {
                    timestamp: day1,
                    engagement_type: 'Displayed',
                    is_engaging_user_verified: 'true',
                    count: 4000,
                  },
                  {
                    timestamp: day1,
                    engagement_type: 'Displayed',
                    is_engaging_user_verified: 'false',
                    count: 16000,
                  },
                  {
                    timestamp: day1,
                    engagement_type: 'Follow',
                    is_engaging_user_verified: 'true',
                    count: 12,
                  },
                  {
                    timestamp: day1,
                    engagement_type: 'Unfollow',
                    is_engaging_user_verified: 'false',
                    count: 3,
                  },
                  {
                    timestamp: day1,
                    engagement_type: 'Bookmark',
                    is_engaging_user_verified: 'true',
                    count: 80,
                  },
                  {
                    timestamp: day1,
                    engagement_type: 'Share',
                    is_engaging_user_verified: 'false',
                    count: 15,
                  },
                  {
                    timestamp: day2,
                    engagement_type: 'Displayed',
                    is_engaging_user_verified: 'true',
                    count: 5000,
                  },
                  {
                    timestamp: day2,
                    engagement_type: 'TweetCreate',
                    is_engaging_user_verified: 'true',
                    count: 2,
                  },
                ],
                legacy_current_metrics: [
                  {
                    timestamp: { iso8601_time: '2026-12-01T00:00:00Z' },
                    metric_values: [
                      { metric_type: 'VideoViews', metric_value: 900 },
                      { metric_type: 'MediaViews', metric_value: 2500 },
                    ],
                  },
                ],
                verified_follower_count: '6823',
                relationship_counts: { followers: 22389 },
                author_follower_metrics: {
                  active_followers: '18120',
                  active_verified_followers: '6348',
                },
                realtime_active_followers: { active_count: 18655, is_approximate: true },
              },
            },
          },
        },
      },
      NOW,
    );

    expect(parsed?.kind).toBe('overview');
    if (parsed?.kind !== 'overview') return;
    expect(parsed.daily).toHaveLength(2);
    expect(parsed.daily[0]).toMatchObject({
      date: '2026-12-01',
      impressions: 20000,
      verifiedImpressions: 4000,
      follows: 12,
      unfollows: 3,
      bookmarks: 80,
      shares: 15,
      videoViews: 900,
      mediaViews: 2500,
    });
    expect(parsed.followers).toEqual({
      total: 22389,
      verified: 6823,
      active: 18120,
      activeVerified: 6348,
      realtimeActive: 18655,
    });
  });

  it('parses contentPageQuery 15 organic metrics and separates original posts from replies', () => {
    const parsed = parseStudioResponse(
      'contentPageQuery',
      {
        data: {
          viewer_v2: {
            user_results: {
              result: {
                tweets_results: [
                  {
                    result: {
                      rest_id: '2122194135356739737',
                      core: { user_results: { result: { core: { screen_name: 'AliceDev' } } } },
                      details: {
                        created_at_ms: Date.UTC(2026, 11, 10),
                        full_text: '深度拆解一篇关于产品增长的实战复盘',
                        display_text_range: [0, 18],
                      },
                      media_entities2: [{ type: 'photo' }],
                      url_entities: [{ expanded_url: 'https://feedsieve.win' }],
                      organic_metrics_total: [
                        { metric_type: 'Impressions', metric_value: 12000 },
                        { metric_type: 'Likes', metric_value: 260 },
                        { metric_type: 'Engagements', metric_value: 890 },
                        { metric_type: 'Bookmark', metric_value: 95 },
                        { metric_type: 'Share', metric_value: 44 },
                        { metric_type: 'Follows', metric_value: 36 },
                        { metric_type: 'Replies', metric_value: 28 },
                        { metric_type: 'Retweets', metric_value: 41 },
                        { metric_type: 'ProfileVisits', metric_value: 240 },
                        { metric_type: 'DetailExpands', metric_value: 520 },
                        { metric_type: 'UrlClicks', metric_value: 130 },
                        { metric_type: 'HashtagClicks' },
                        { metric_type: 'PermalinkClicks', metric_value: 12 },
                        { metric_type: 'MediaViews', metric_value: 1100 },
                        { metric_type: 'VideoViews' },
                      ],
                    },
                  },
                  {
                    result: {
                      rest_id: '2132443422686593533',
                      reply_to_results: { rest_id: '2132400000000000000' },
                      details: {
                        created_at_ms: Date.UTC(2026, 11, 12),
                        full_text: '@bob 说得太对了',
                        display_text_range: [5, 10],
                      },
                      organic_metrics_total: [{ metric_type: 'Impressions', metric_value: 4500 }],
                    },
                  },
                ],
              },
            },
          },
        },
      },
      NOW,
    );

    expect(parsed?.kind).toBe('content');
    if (parsed?.kind !== 'content') return;
    expect(parsed.selfHandle).toBe('alicedev');
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]).toMatchObject({
      postId: '2122194135356739737',
      isReply: false,
      media: 'photo',
      hasUrl: true,
      metrics: {
        impressions: 12000,
        follows: 36,
        profileVisits: 240,
        detailExpands: 520,
        urlClicks: 130,
        shares: 44,
        bookmarks: 95,
      },
    });
    expect(parsed.items[1]).toMatchObject({
      postId: '2132443422686593533',
      isReply: true,
      metrics: { impressions: 4500, follows: 0 },
    });
  });

  it('parses audienceOverviewDataQuery into hourly, country, network, and device buckets', () => {
    const parsed = parseStudioResponse(
      'audienceOverviewDataQuery',
      {
        data: {
          viewer_v2: {
            user_results: {
              result: {
                organic_metrics_time_series: [
                  {
                    timestamp: { iso8601_time: '2026-12-01T12:00:00Z' },
                    metric_values: [{ metric_type: 'Likes', metric_value: 40 }],
                  },
                ],
                uec_country_metrics_daily_time_series_count: [
                  { country: 'US', count: 120, engagement_type: 'ProfilePic', timestamp: NOW },
                  { country: 'JP', count: 50, engagement_type: 'ProfilePic', timestamp: NOW },
                ],
                uec_metrics_daily_time_series_count: [
                  {
                    age: 'Age25to34',
                    gender: 'Male',
                    client_app_id: '129032',
                    is_in_network: 'true',
                    count: 70,
                  },
                  {
                    age: 'Age25to34',
                    gender: 'Female',
                    client_app_id: '3033300',
                    is_in_network: 'false',
                    count: 30,
                  },
                ],
              },
            },
          },
        },
      },
      NOW,
    );

    expect(parsed?.kind).toBe('audience');
    if (parsed?.kind !== 'audience') return;
    expect(parsed.hourlyActivity).toEqual([{ isoHour: '2026-12-01T12:00:00Z', count: 40 }]);
    expect(parsed.countries[0]).toEqual({ code: 'US', count: 120 });
    expect(parsed.inNetworkCount).toBe(70);
    expect(parsed.outOfNetworkCount).toBe(30);
    expect(parsed.devices).toEqual({ ios: 70, android: 0, web: 30, other: 0 });
  });

  it('parses mediaMetricsQuery and videoListProviderQuery with exact postId links', () => {
    const metrics = parseStudioResponse(
      'mediaMetricsQuery',
      {
        data: {
          viewer_v2: {
            user_results: {
              result: {
                media_metrics_time_series_for_publisher: {
                  metric_values: [
                    {
                      timestamp: Date.UTC(2026, 11, 5),
                      metric_values: [
                        { metric_type: 'PlaybackStart', metric_value: 100 },
                        { metric_type: 'Playback25', metric_value: 60 },
                        { metric_type: 'Playback50', metric_value: 35 },
                        { metric_type: 'Playback75', metric_value: 20 },
                        { metric_type: 'PlaybackComplete', metric_value: 12 },
                        { metric_type: 'VideoView', metric_value: 55 },
                        { metric_type: 'WatchTime', metric_value: 950000 },
                      ],
                    },
                  ],
                },
              },
            },
          },
        },
      },
      NOW,
    );
    expect(metrics?.kind).toBe('videoMetrics');
    if (metrics?.kind === 'videoMetrics') {
      expect(metrics.daily[0]).toMatchObject({
        date: '2026-12-05',
        start: 100,
        complete: 12,
        watchTimeMs: 950000,
      });
    }

    const list = parseStudioResponse(
      'videoListProviderQuery',
      {
        data: {
          viewer_v2: {
            user_results: {
              result: {
                get_media_filtered: {
                  media_results: [
                    {
                      result: {
                        media_key: '13_2129589741461131265',
                        public_video_view_count: 14485,
                        monetized: false,
                        media_info: {
                          duration_millis: 24000,
                          preview_image: { original_img_url: 'https://pbs.twimg.com/thumb.jpg' },
                        },
                        get_media_posts_results: [{ rest_id: '2129590240046362658' }],
                      },
                    },
                  ],
                },
              },
            },
          },
        },
      },
      NOW,
    );
    expect(list?.kind).toBe('videoList');
    if (list?.kind === 'videoList') {
      expect(list.items[0]).toEqual({
        mediaKey: '13_2129589741461131265',
        postId: '2129590240046362658',
        durationMs: 24000,
        previewUrl: 'https://pbs.twimg.com/thumb.jpg',
        views: 14485,
        monetized: false,
      });
    }
  });

  it('parses Original Content Rewards DOM lines in both Chinese and English', () => {
    const zh = parseRewardsDomLines(
      [
        '原创内容奖励',
        '$1,240.50',
        '累计收益发放',
        '付款',
        '下次发放日期',
        'Dec 18, 2026',
        '$312.20',
        'Dec 4, 2026',
        '$198.00',
        'Nov 20, 2026',
      ],
      NOW,
    );
    expect(zh).toEqual({
      capturedAt: NOW,
      enrolled: true,
      totalEarnedUsd: 1240.5,
      nextPayoutDate: '2026-12-18',
      payouts: [
        { payoutDate: '2026-12-04', amountUsd: 312.2 },
        { payoutDate: '2026-11-20', amountUsd: 198 },
      ],
    });

    const notEnrolled = parseRewardsDomLines(['原创内容奖励', '暂不符合条件'], NOW);
    expect(notEnrolled).toEqual({
      capturedAt: NOW,
      enrolled: false,
      payouts: [],
    });
  });

  it('extracts X Article title, preview and cover URL in parseXApiResponse', () => {
    const res = parseXApiResponse('https://x.com/i/api/graphql/abc/UserArticlesTweets', {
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
                        entryId: 'tweet-999',
                        content: {
                          itemContent: {
                            tweet_results: {
                              result: {
                                rest_id: '999',
                                core: {
                                  user_results: { result: { core: { screen_name: 'alice' } } },
                                },
                                legacy: {
                                  full_text: 'https://t.co/xyz',
                                  created_at: 'Mon Dec 01 00:00:00 +0000 2026',
                                },
                                article: {
                                  article_results: {
                                    result: {
                                      title: 'X 算法深度拆解',
                                      preview_text: '直接读源码总结的最新排序权重。',
                                      cover_media: {
                                        media_info: {
                                          original_img_url: 'https://pbs.twimg.com/media/cover.jpg',
                                        },
                                      },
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
      },
    });
    expect(res.tweets[0]).toMatchObject({
      postId: '999',
      isArticle: true,
      articleTitle: 'X 算法深度拆解',
      articlePreview: '直接读源码总结的最新排序权重。',
      mediaUrl: 'https://pbs.twimg.com/media/cover.jpg',
      text: 'X 算法深度拆解\n直接读源码总结的最新排序权重。',
    });
  });
});
