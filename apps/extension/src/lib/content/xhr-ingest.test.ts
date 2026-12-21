// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { createTweetStatsStore } from '../insight/tweet-stats';
import { createXhrIngest } from './xhr-ingest';

describe('createXhrIngest replay hydration', () => {
  it('replays hydrate missing tweets/authors into local insightStore without re-emitting onInsightObserved', () => {
    const now = Date.UTC(2026, 11, 21, 4, 0, 0);
    const insightStore = createTweetStatsStore();
    const scheduleRefresh = vi.fn();
    const onInsightObserved = vi.fn();
    const ingest = createXhrIngest({
      state: {
        recordBio: vi.fn(() => false),
        dirtyHandles: new Set(),
        selfHandle: null,
      } as never,
      controller: {
        markDirtyForBio: vi.fn(),
        schedule: vi.fn(),
      } as never,
      followingSync: { onPage: vi.fn() } as never,
      resetPageDecorationsForHandles: vi.fn(),
      insightStore,
      insight: { scheduleRefresh } as never,
      onInsightObserved,
      now: () => now,
    });

    const ac = new AbortController();
    ingest.listenXhrBridge(ac.signal);

    document.dispatchEvent(
      new CustomEvent('feedsieve:xhr-items', {
        detail: JSON.stringify({
          replay: true,
          matchedEndpoints: ['HomeTimeline'],
          sourceUrl: 'https://api.x.com/graphql/abc/HomeLatestTimelineQuery',
          tweets: [
            {
              postId: '2134778081307173318',
              author: {
                handle: 'dotey',
                displayName: '宝玉',
                stats: { followers: 180_000 },
              },
              text: 'replayed home tweet',
              createdAt: now - 30 * 60 * 1000,
              metrics: { views: 2400, likes: 80 },
            },
          ],
          users: [],
          listMembers: [],
          following: [],
        }),
      }),
    );

    const hydrated = insightStore.insight('2134778081307173318', now);
    expect(hydrated).not.toBeNull();
    expect(hydrated?.views).toBe(2400);
    expect(hydrated?.velocity).not.toBeNull();
    expect(insightStore.author('dotey')?.followers).toBe(180_000);
    expect(scheduleRefresh).toHaveBeenCalledTimes(1);
    expect(onInsightObserved).not.toHaveBeenCalled();

    // 同一条帖子再次 replay：已存在记录不重复触发刷新
    document.dispatchEvent(
      new CustomEvent('feedsieve:xhr-items', {
        detail: JSON.stringify({
          replay: true,
          matchedEndpoints: ['HomeTimeline'],
          tweets: [
            {
              postId: '2134778081307173318',
              author: { handle: 'dotey', stats: { followers: 180_000 } },
              text: 'replayed home tweet',
              createdAt: now - 30 * 60 * 1000,
              metrics: { views: 2400, likes: 80 },
            },
          ],
          users: [],
          listMembers: [],
          following: [],
        }),
      }),
    );

    expect(scheduleRefresh).toHaveBeenCalledTimes(1);
    expect(onInsightObserved).not.toHaveBeenCalled();
    ac.abort();
  });
});
