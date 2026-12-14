import { DAY_MS } from '@feedsieve/metrics';
// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createStudioPageEnhance, STUDIO_ENHANCE_ATTR } from './studio-page-enhance';
import type { StudioAccountData } from './studio-store';

function sampleData(): StudioAccountData {
  const start = Date.parse('2026-11-01T00:00:00Z');
  return {
    handle: 'alice',
    updatedAt: Date.now(),
    followers: { total: 5000, verified: 1200 },
    daily: Array.from({ length: 44 }, (_, i) => ({
      date: new Date(start + i * DAY_MS).toISOString().slice(0, 10),
      impressions: 30_000,
      verifiedImpressions: 10_000,
      homeLinger: 0,
      likes: 100,
      replies: 20,
      retweets: 10,
      quotes: 5,
      bookmarks: 30,
      shares: 8,
      profileVisits: 50,
      follows: 15,
      unfollows: 2,
      postsCreated: 2,
      repliesCreated: 3,
      quotesCreated: 0,
      notInterested: 0,
      mutes: 0,
      videoViews: 500,
      mediaViews: 1000,
    })),
    contentItems: [
      {
        postId: '2129590240046362658',
        createdAt: Date.UTC(2026, 11, 6),
        text: '这是一段非常干货的开源工具演示视频',
        isReply: false,
        isArticle: false,
        media: 'video',
        hasUrl: false,
        metrics: {
          impressions: 14_000,
          likes: 300,
          engagements: 600,
          bookmarks: 90,
          shares: 30,
          follows: 42,
          replies: 15,
          retweets: 20,
          profileVisits: 180,
          detailExpands: 400,
          urlClicks: 0,
          hashtagClicks: 0,
          permalinkClicks: 0,
          mediaViews: 0,
          videoViews: 14_485,
        },
      },
    ],
    videoDaily: [
      {
        date: '2026-12-06',
        start: 1000,
        p25: 620,
        p50: 410,
        p75: 250,
        complete: 140,
        views: 600,
        watchTimeMs: 13_200_000,
      },
    ],
    videoList: [
      {
        mediaKey: '13_2129589741461131265',
        postId: '2129590240046362658',
        durationMs: 24_000,
        views: 14_485,
      },
    ],
    rewards: {
      capturedAt: Date.now(),
      enrolled: true,
      totalEarnedUsd: 252,
      nextPayoutDate: '2026-12-18',
      payouts: [
        { payoutDate: '2026-12-04', amountUsd: 140 },
        { payoutDate: '2026-11-20', amountUsd: 112 },
      ],
    },
  };
}

beforeEach(() => {
  document.body.replaceChildren();
  document.head.replaceChildren();
});

describe('studio-page-enhance', () => {
  it('injects 15-metric summary/export bar on content analytics page', async () => {
    window.history.replaceState(null, '', '/i/account_analytics/content?days=90');
    document.body.innerHTML =
      '<main><div data-testid="primaryColumn"><div role="tablist"></div></div></main>';
    const openStudioPanel = vi.fn();
    const enhancer = createStudioPageEnhance({
      getLanguage: () => 'zh',
      isEnabled: () => true,
      getData: async () => sampleData(),
      openStudioPanel,
    });
    enhancer.tick(sampleData());
    await new Promise((r) => setTimeout(r, 0));

    const bar = document.querySelector(`[${STUDIO_ENHANCE_ATTR}="content"]`);
    expect(bar?.textContent).toContain('涨粉 +42');
    bar?.querySelector<HTMLButtonElement>('.is-primary')?.click();
    expect(openStudioPanel).toHaveBeenCalledWith('studioContent');
    enhancer.stop();
    expect(document.querySelector(`[${STUDIO_ENHANCE_ATTR}]`)).toBeNull();
  });

  it('restores Untitled video rows with post snippet links and renders video completion funnel', async () => {
    window.history.replaceState(null, '', '/i/account_analytics/video');
    document.body.innerHTML =
      '<main><div data-testid="primaryColumn"><div role="tablist"></div><table><tr><td>0:24</td><td>Untitled</td><td>1.4万</td></tr></table></div></main>';
    const enhancer = createStudioPageEnhance({
      getLanguage: () => 'zh',
      isEnabled: () => true,
      getData: async () => sampleData(),
      openStudioPanel: vi.fn(),
    });
    enhancer.tick(sampleData());
    await new Promise((r) => setTimeout(r, 0));

    const link = document.querySelector<HTMLAnchorElement>(
      `[${STUDIO_ENHANCE_ATTR}="video-title"]`,
    );
    expect(link?.href).toContain('/alice/status/2129590240046362658');
    expect(link?.textContent).toContain('这是一段非常干货的开源工具演示视频');
    const videoBar = document.querySelector(`[${STUDIO_ENHANCE_ATTR}="video-bar"]`);
    expect(videoBar?.textContent).toContain('完播 14%');
    enhancer.stop();
  });

  it('overlays calibrated RPM bar on original_content_rewards page', async () => {
    window.history.replaceState(null, '', '/i/jf/creators/original_content_rewards');
    document.body.innerHTML =
      '<main><div data-testid="primaryColumn"><p>原创内容奖励</p></div></main>';
    const enhancer = createStudioPageEnhance({
      getLanguage: () => 'zh',
      isEnabled: () => true,
      getData: async () => sampleData(),
      openStudioPanel: vi.fn(),
    });
    enhancer.tick(sampleData());
    await new Promise((r) => setTimeout(r, 0));

    const bar = document.querySelector(`[${STUDIO_ENHANCE_ATTR}="rewards"]`);
    expect(bar?.textContent).toContain('$0.85–$0.95/1K 蓝V展');
    enhancer.stop();
  });
});
