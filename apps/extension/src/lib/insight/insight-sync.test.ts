import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHistorySync, createKnownBaselines } from './insight-sync';
import { createTweetStatsStore } from './tweet-stats';

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.UTC(2026, 11, 13, 12);

afterEach(() => {
  vi.useRealTimers();
});

describe('createHistorySync', () => {
  it('merges shared history from background once per post and triggers refresh', async () => {
    vi.useFakeTimers();
    const store = createTweetStatsStore();
    const createdAt = NOW - 4 * HOUR;
    store.recordTweet({ postId: '101', handle: 'alice', createdAt, views: 4_600 }, NOW);
    const onMerged = vi.fn();
    const request = vi.fn(async (postIds: string[]) =>
      postIds.includes('101')
        ? [{ postId: '101', history: [{ views: 4_100, at: NOW - 30 * MIN }] }]
        : [],
    );
    const sync = createHistorySync({ store, request, onMerged, delayMs: 200 });

    sync.observe(['101', 'bad-id']);
    await vi.advanceTimersByTimeAsync(200);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(['101']);
    expect(onMerged).toHaveBeenCalledTimes(1);
    // 合并了 30 分钟前的 4100 后，流速切到实测差分口径
    expect(store.insight('101', NOW)?.velocityDetail?.source).toBe('measured');
    expect(store.insight('101', NOW)?.velocityDetail?.deltaViews).toBe(500);

    // 同一帖子不重复向后台查询
    sync.observe(['101']);
    await vi.advanceTimersByTimeAsync(200);
    expect(request).toHaveBeenCalledTimes(1);
    sync.stop();
  });

  it('skips querying posts that already have a local differential baseline', async () => {
    vi.useFakeTimers();
    const store = createTweetStatsStore();
    const createdAt = NOW - 4 * HOUR;
    store.recordTweet({ postId: '202', handle: 'alice', createdAt, views: 4_000 }, NOW - 20 * MIN);
    store.recordTweet({ postId: '202', handle: 'alice', createdAt, views: 4_500 }, NOW);
    const request = vi.fn(async () => []);
    const sync = createHistorySync({ store, request, onMerged: vi.fn(), delayMs: 100 });

    sync.observe(['202']);
    await vi.advanceTimersByTimeAsync(200);
    expect(request).not.toHaveBeenCalled();
    sync.stop();
  });
});

describe('createKnownBaselines', () => {
  it('batches unknown handles, caches misses, and supports invalidation', async () => {
    vi.useFakeTimers();
    const onUpdated = vi.fn();
    const request = vi.fn(async (handles: string[]) =>
      handles.includes('alice')
        ? [{ handle: 'alice', baseline: { medianViews: 8_000, medianLikes: 90, sample: 25 } }]
        : [],
    );
    const baselines = createKnownBaselines({ request, onUpdated, delayMs: 200 });

    baselines.observe(['Alice', 'bob', 'not a handle']);
    await vi.advanceTimersByTimeAsync(200);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(['alice', 'bob']);
    expect(baselines.get('ALICE')).toEqual({ medianViews: 8_000, medianLikes: 90, sample: 25 });
    expect(baselines.get('bob')).toBeNull();
    expect(onUpdated).toHaveBeenCalledTimes(1);

    // 已缓存的命中和未命中均不再重复请求
    baselines.observe(['alice', 'bob']);
    await vi.advanceTimersByTimeAsync(200);
    expect(request).toHaveBeenCalledTimes(1);

    // 收到更新广播失效后重新查询
    baselines.invalidate(['bob']);
    baselines.observe(['bob']);
    await vi.advanceTimersByTimeAsync(200);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith(['bob']);
    baselines.stop();
  });
});
