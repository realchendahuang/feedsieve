import { describe, expect, it } from 'vitest';
import { DAY_MS } from './config';
import { buildYearHeatmap } from './heatmap';
import {
  buildAudienceHeatmap,
  calibratePersonalRpm,
  computeContentFunnel,
  computeEligibilityProgress,
  recommendWindowsFromAudience,
  summarizeContentMetrics,
  summarizeVideoFunnel,
  tuesdayCutoffWindowForPayout,
  type StudioDailyMetric,
} from './studio';

function makeDailyRange(
  startUtcDate: string,
  days: number,
  verifiedPerDay: number,
  totalPerDay = verifiedPerDay * 4,
): StudioDailyMetric[] {
  const start = Date.parse(`${startUtcDate}T00:00:00Z`);
  return Array.from({ length: days }, (_, i) => ({
    date: new Date(start + i * DAY_MS).toISOString().slice(0, 10),
    impressions: totalPerDay,
    verifiedImpressions: verifiedPerDay,
    likes: 100,
    replies: 20,
    retweets: 10,
    quotes: 5,
    bookmarks: 30,
    shares: 8,
    profileVisits: 50,
    follows: 12,
    unfollows: 2,
    postsCreated: 2,
    repliesCreated: 5,
  }));
}

describe('studio metrics', () => {
  it('computes 4-step content funnel rates and reply impression share', () => {
    const rates = computeContentFunnel({
      impressions: 10_000,
      likes: 200,
      engagements: 600,
      bookmarks: 80,
      shares: 20,
      follows: 25,
      replies: 30,
      retweets: 15,
      profileVisits: 200,
      detailExpands: 500,
      urlClicks: 100,
      hashtagClicks: 0,
      permalinkClicks: 0,
      mediaViews: 0,
      videoViews: 0,
    });
    expect(rates.followsPer1k).toBeCloseTo(2.5, 4);
    expect(rates.detailExpandRate).toBeCloseTo(0.05, 4);
    expect(rates.profileVisitRate).toBeCloseTo(0.02, 4);
    expect(rates.profileToFollowRate).toBeCloseTo(0.125, 4);
    expect(rates.urlClickRate).toBeCloseTo(0.01, 4);
    expect(rates.shareBookmarkRate).toBeCloseTo(0.01, 4);

    const summary = summarizeContentMetrics([
      {
        postId: '1',
        createdAt: 1000,
        text: 'orig',
        isReply: false,
        isArticle: false,
        hasUrl: true,
        metrics: {
          impressions: 8000,
          likes: 100,
          engagements: 300,
          bookmarks: 40,
          shares: 10,
          follows: 20,
          replies: 10,
          retweets: 5,
          profileVisits: 100,
          detailExpands: 400,
          urlClicks: 80,
          hashtagClicks: 0,
          permalinkClicks: 0,
          mediaViews: 0,
          videoViews: 0,
        },
      },
      {
        postId: '2',
        createdAt: 2000,
        text: '@someone reply',
        isReply: true,
        isArticle: false,
        hasUrl: false,
        metrics: {
          impressions: 2000,
          likes: 5,
          engagements: 10,
          bookmarks: 0,
          shares: 0,
          follows: 0,
          replies: 1,
          retweets: 0,
          profileVisits: 5,
          detailExpands: 10,
          urlClicks: 0,
          hashtagClicks: 0,
          permalinkClicks: 0,
          mediaViews: 0,
          videoViews: 0,
        },
      },
    ]);
    expect(summary.replyImpressionShare).toBeCloseTo(0.2, 4);
    expect(summary.totalFollows).toBe(20);
  });

  it('aligns Friday payouts to Tuesday-cutoff 14-day windows and calibrates personal RPM range', () => {
    // 2026-12-04 is Friday -> Tuesday cutoff is 2026-12-01, 14d window = 2026-11-18..2026-12-01
    expect(tuesdayCutoffWindowForPayout('2026-12-04')).toEqual({
      windowStart: '2026-11-18',
      windowEnd: '2026-12-01',
    });

    const daily = makeDailyRange('2026-11-01', 44, 10_000); // 14d = 140,000 verified views
    const result = calibratePersonalRpm({
      payouts: [
        { payoutDate: '2026-12-04', amountUsd: 140 }, // RPM = $1.00
        { payoutDate: '2026-11-20', amountUsd: 112 }, // RPM = $0.80
      ],
      nextPayoutDate: '2026-12-18',
      daily,
      now: Date.UTC(2026, 11, 14, 12, 0, 0),
    });

    expect(result.calibrated).toBe(true);
    expect(result.sampleCycles).toBe(2);
    expect(result.rpmMedian).toBeCloseTo(0.9, 2);
    expect(result.rpmLow).toBeCloseTo(0.85, 2);
    expect(result.rpmHigh).toBeCloseTo(0.95, 2);
    expect(result.daysUntilNextPayout).toBe(4);
    expect(result.estimatedLowUsd).toBeGreaterThan(0);
    expect(result.estimatedHighUsd).toBeGreaterThan(result.estimatedLowUsd!);
  });

  it('refuses to fabricate money estimates when no payout history exists', () => {
    const daily = makeDailyRange('2026-11-01', 30, 5_000);
    const cal = calibratePersonalRpm({
      payouts: [],
      daily,
      now: Date.UTC(2026, 11, 1, 0, 0, 0),
    });
    expect(cal.calibrated).toBe(false);
    expect(cal.rpmLow).toBeNull();
    expect(cal.estimatedLowUsd).toBeNull();

    const elig = computeEligibilityProgress({
      daily,
      verifiedFollowers: 320,
      now: Date.UTC(2026, 10, 30, 0, 0, 0),
    });
    expect(elig.verifiedViews90d).toBe(150_000);
    expect(elig.dailyVerifiedPace14d).toBe(5_000);
    expect(elig.estimatedDaysToViewsTarget).toBe(70);
    expect(elig.followersRatio).toBeCloseTo(0.64, 2);
  });

  it('builds audience heatmap and recommends non-overlapping peak windows', () => {
    // Use local-time ISO timestamps at 10:00 and 20:00
    const mk = (hour: number, count: number) => {
      const d = new Date(2026, 11, 10, hour, 0, 0);
      return { isoHour: d.toISOString(), count };
    };
    const hm = buildAudienceHeatmap([mk(10, 200), mk(11, 180), mk(20, 300), mk(21, 250)]);
    const windows = recommendWindowsFromAudience(hm, 2);
    expect(windows).toHaveLength(2);
    expect(windows[0]!.startHour).toBe(10);
    expect(windows[1]!.startHour).toBe(20);
  });

  it('summarizes video completion funnel', () => {
    const v = summarizeVideoFunnel([
      {
        start: 1000,
        p25: 600,
        p50: 400,
        p75: 250,
        complete: 150,
        views: 500,
        watchTimeMs: 12_000_000,
      },
    ]);
    expect(v.completionRate).toBeCloseTo(0.15, 4);
    expect(v.avgWatchSec).toBe(24);
  });
});

describe('365-day year heatmap', () => {
  it('counts only originals/quotes, highlights mature 3x/10x outliers, and honors forgiving streak', () => {
    const now = new Date(2026, 11, 14, 15, 0, 0).getTime();
    const posts = Array.from({ length: 12 }, (_, i) => ({
      postId: String(1000 + i),
      createdAt: now - (i + 1) * DAY_MS, // yesterday back 12 days (today has 0 posts -> forgiving streak = 12)
      views: i === 2 ? 12_000 : i === 3 ? 4_000 : 1_000,
      kind: 'original' as const,
    }));
    // Add a reply on today that should NOT count
    posts.push({
      postId: '9999',
      createdAt: now - 1000,
      views: 50_000,
      kind: 'reply' as unknown as 'original',
    });

    const hm = buildYearHeatmap(posts, { now });
    expect(hm.totalPosts).toBe(12);
    expect(hm.currentStreak).toBe(12);
    expect(hm.longestStreak).toBe(12);
    expect(hm.outlierDays).toBe(2);
    expect(hm.superOutlierDays).toBe(1);
  });
});
