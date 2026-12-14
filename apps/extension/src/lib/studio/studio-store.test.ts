// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearCreatorStudioData,
  getStudioData,
  getStudioGuideState,
  getStudioSettings,
  mergeStudioEvent,
  mergeStudioRewards,
  sanitizeStudioEvent,
  setStudioGuideState,
  setStudioSettings,
} from './studio-store';

let store: Record<string, unknown>;

beforeEach(() => {
  store = {};
  (globalThis as unknown as { browser: unknown }).browser = {
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[]) => {
          const list = Array.isArray(keys) ? keys : [keys];
          const out: Record<string, unknown> = {};
          for (const k of list) {
            if (k in store) out[k] = store[k];
          }
          return out;
        }),
        set: vi.fn(async (patch: Record<string, unknown>) => {
          Object.assign(store, patch);
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          const list = Array.isArray(keys) ? keys : [keys];
          for (const k of list) delete store[k];
        }),
      },
      onChanged: {
        addListener: vi.fn(),
        removeListener: vi.fn(),
      },
    },
  };
});

describe('studio-store', () => {
  it('merges overview, content, and rewards per handle, migrates default bucket, and advances guide state', async () => {
    await setStudioGuideState({ status: 'active', startedAt: 1000 });

    // Step 1: overview arrives before selfHandle is known -> lands in _default
    await mergeStudioEvent(null, {
      kind: 'overview',
      capturedAt: 2000,
      daily: [
        {
          date: '2026-12-01',
          impressions: 10000,
          verifiedImpressions: 2500,
          homeLinger: 0,
          likes: 50,
          replies: 10,
          retweets: 5,
          quotes: 2,
          bookmarks: 20,
          shares: 4,
          profileVisits: 30,
          follows: 8,
          unfollows: 1,
          postsCreated: 1,
          repliesCreated: 3,
          quotesCreated: 0,
          notInterested: 0,
          mutes: 0,
          videoViews: 0,
          mediaViews: 0,
        },
      ],
      followers: { total: 1000, verified: 400 },
    });

    // Step 2: content arrives with real handle -> migrates _default into @alice bucket
    await mergeStudioEvent(null, {
      kind: 'content',
      capturedAt: 3000,
      selfHandle: 'alice',
      items: [
        {
          postId: '123456',
          createdAt: 2500,
          text: 'hello studio',
          isReply: false,
          isArticle: false,
          media: 'none',
          hasUrl: false,
          metrics: {
            impressions: 5000,
            likes: 100,
            engagements: 200,
            bookmarks: 30,
            shares: 10,
            follows: 15,
            replies: 12,
            retweets: 8,
            profileVisits: 60,
            detailExpands: 120,
            urlClicks: 0,
            hashtagClicks: 0,
            permalinkClicks: 0,
            mediaViews: 0,
            videoViews: 0,
          },
        },
      ],
    });

    // Guide should still be active before rewards step completes
    expect((await getStudioGuideState()).status).toBe('active');

    // Step 3: rewards completes -> guide advances to ready_pending
    await mergeStudioRewards('alice', {
      capturedAt: 4000,
      enrolled: true,
      totalEarnedUsd: 500,
      nextPayoutDate: '2026-12-18',
      payouts: [{ payoutDate: '2026-12-04', amountUsd: 120 }],
    });

    expect((await getStudioGuideState()).status).toBe('ready_pending');
    const data = await getStudioData('alice');
    expect(data?.handle).toBe('alice');
    expect(data?.daily).toHaveLength(1);
    expect(data?.contentItems).toHaveLength(1);
    expect(data?.rewards?.totalEarnedUsd).toBe(500);
    expect(store['creatorStudioV1:_default']).toBeUndefined();

    await clearCreatorStudioData();
    expect(await getStudioData('alice')).toBeNull();
  });

  it('keeps homeSidebarCard off by default and sanitizes malformed events', async () => {
    expect(await getStudioSettings()).toEqual({ homeSidebarCard: false, pageEnhancements: true });
    await setStudioSettings({ homeSidebarCard: true });
    expect(await getStudioSettings()).toEqual({ homeSidebarCard: true, pageEnhancements: true });

    expect(sanitizeStudioEvent(null)).toBeNull();
    expect(sanitizeStudioEvent({ kind: 'unknown' })).toBeNull();
    expect(
      sanitizeStudioEvent({
        kind: 'content',
        capturedAt: 100,
        items: [{ postId: 'not-numeric', metrics: {} }],
      }),
    ).toMatchObject({ kind: 'content', items: [] });
  });
});
