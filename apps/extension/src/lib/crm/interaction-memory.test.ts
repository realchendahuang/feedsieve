import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createInteractionMemory,
  INTERACTION_MEMORY_KEY,
  type InteractionStorage,
} from './interaction-memory';

function createMemoryStorage(initial: Record<string, unknown> = {}): InteractionStorage & {
  data: Record<string, unknown>;
} {
  const data: Record<string, unknown> = { ...initial };
  return {
    data,
    get: vi.fn(async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(list.map((k) => [k, data[k]]));
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(data, items);
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) delete data[k];
    }),
  };
}

describe('interaction-memory passive local recorder', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-24T10:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('passively records me<->them replies, deduplicates by postId, caps recent snippets at 5, and partitions by selfHandle', async () => {
    const storage = createMemoryStorage();
    let self: string | null = 'me_main';
    const broadcast = vi.fn();

    const memory = createInteractionMemory({
      storage,
      getSelfHandle: async () => self,
      broadcast,
    });

    const changed = await memory.ingest([
      {
        at: Date.now(),
        shareable: true,
        authors: [],
        tweets: [
          // 我回复 alice
          {
            postId: '1001',
            handle: 'me_main',
            inReplyToHandle: 'alice',
            createdAt: 1_700_000_001_000,
            snippet: '很赞同这个观点',
          },
          // 重复同一 postId 不应重复累加
          {
            postId: '1001',
            handle: 'me_main',
            inReplyToHandle: 'alice',
            createdAt: 1_700_000_001_000,
            snippet: '很赞同这个观点',
          },
          // alice 回复我
          {
            postId: '1002',
            handle: 'alice',
            inReplyToHandle: 'me_main',
            createdAt: 1_700_000_002_000,
            snippet: '谢谢交流！',
          },
          // 自己回自己（串推）：忽略
          {
            postId: '1003',
            handle: 'me_main',
            inReplyToHandle: 'me_main',
            createdAt: 1_700_000_003_000,
            snippet: '续写一条',
          },
          // 无关两人互动：忽略
          {
            postId: '1004',
            handle: 'alice',
            inReplyToHandle: 'bob',
            createdAt: 1_700_000_004_000,
            snippet: '无关回复',
          },
        ],
      },
    ]);

    expect(changed).toBe(2);
    const summary = await memory.get('alice');
    expect(summary?.meToThem).toBe(1);
    expect(summary?.themToMe).toBe(1);
    expect(summary?.recent.map((r) => r.postId)).toEqual(['1002', '1001']);
    expect(summary?.recent[0]?.dir).toBe('them');
    expect(summary?.recent[1]?.dir).toBe('me');

    // 再塞 5 条新回复，recent 只保留最新的 5 条
    await memory.ingest([
      {
        at: Date.now(),
        shareable: true,
        authors: [],
        tweets: Array.from({ length: 5 }, (_, i) => ({
          postId: `200${i}`,
          handle: 'me_main',
          inReplyToHandle: 'alice',
          createdAt: 1_700_000_010_000 + i * 1000,
          snippet: `第 ${i} 条`,
        })),
      },
    ]);
    const capped = await memory.get('alice');
    expect(capped?.meToThem).toBe(6);
    expect(capped?.themToMe).toBe(1);
    expect(capped?.recent).toHaveLength(5);
    expect(capped?.recent[0]?.postId).toBe('2004');

    // 切换到小号：与大号完全隔离，查不到大号对 alice 的互动
    self = 'me_alt';
    expect(await memory.get('alice')).toBeNull();

    // 等 5s 防抖写盘与 1s 广播
    await vi.advanceTimersByTimeAsync(5_500);
    expect(broadcast).toHaveBeenCalledWith('me_main', ['alice']);
    expect(storage.data[INTERACTION_MEMORY_KEY]).toBeDefined();

    // 重建实例从 storage.local 恢复数据
    const reloaded = createInteractionMemory({
      storage,
      getSelfHandle: async () => 'me_main',
    });
    const restored = await reloaded.get('alice');
    expect(restored?.meToThem).toBe(6);
    expect(restored?.themToMe).toBe(1);

    // 清空
    await reloaded.clear();
    expect(await reloaded.get('alice')).toBeNull();
    expect(storage.data[INTERACTION_MEMORY_KEY]).toBeUndefined();
  });
});
