import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createSavedSearchChannel,
  DEFAULT_SAVED_SEARCH_QUERY,
  deleteSavedSearchChannel,
  getSavedSearchChannels,
  MAX_CHANNEL_NAME_LENGTH,
  MAX_SAVED_CHANNELS,
  moveSavedSearchChannel,
  normalizeChannelColor,
  normalizeChannelName,
  replaceSavedSearchChannels,
  SAVED_SEARCHES_KEY,
  savedChannelQueryText,
  savedChannelSignature,
  subscribeSavedSearchChannels,
  updateSavedSearchChannel,
  type SavedSearchQuery,
} from './saved-searches';

type StorageListener = (
  changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
  areaName: string,
) => void;

let storeData: Record<string, unknown> = {};
let listeners: StorageListener[] = [];

function stubStorage(): void {
  storeData = {};
  listeners = [];
  vi.stubGlobal('browser', {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: storeData[key] })),
        set: vi.fn(async (patch: Record<string, unknown>) => {
          const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
          for (const [k, v] of Object.entries(patch)) {
            changes[k] = { oldValue: storeData[k], newValue: v };
            storeData[k] = v;
          }
          for (const fn of listeners.slice()) fn(changes, 'local');
        }),
      },
      onChanged: {
        addListener: (fn: StorageListener) => {
          listeners.push(fn);
        },
        removeListener: (fn: StorageListener) => {
          listeners = listeners.filter((item) => item !== fn);
        },
      },
    },
  });
}

function queryWith(patch: Partial<SavedSearchQuery>): SavedSearchQuery {
  return { ...DEFAULT_SAVED_SEARCH_QUERY, ...patch };
}

beforeEach(() => {
  stubStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('常驻频道本地存储（savedSearchesV1）', () => {
  it('空库返回空数组，清洗非法名称与颜色', async () => {
    expect(await getSavedSearchChannels()).toEqual([]);
    expect(normalizeChannelName('  AI\n\t 频道  ')).toBe('AI 频道');
    expect(normalizeChannelName('a'.repeat(50)).length).toBe(MAX_CHANNEL_NAME_LENGTH);
    expect(normalizeChannelColor('rose')).toBe('rose');
    expect(normalizeChannelColor('neon-pink')).toBe('slate');
    expect(normalizeChannelColor('neon-pink', 'blue')).toBe('blue');
  });

  it('创建、更新、移动和删除常驻频道，并校验空名与空查询', async () => {
    expect(
      await createSavedSearchChannel({
        name: '   ',
        color: 'blue',
        query: queryWith({ allWords: 'AI' }),
      }),
    ).toEqual({ ok: false, error: 'empty_name' });

    expect(
      await createSavedSearchChannel({
        name: '空频道',
        color: 'blue',
        query: queryWith({}),
      }),
    ).toEqual({ ok: false, error: 'empty_query' });

    const createdA = await createSavedSearchChannel({
      name: '  中文 AI 高赞  ',
      color: 'blue',
      query: queryWith({
        allWords: 'AI Agent',
        language: 'zh',
        from: '@Kim',
        minLikes: '500',
        timeRange: '7d',
      }),
    });
    expect(createdA.ok).toBe(true);
    if (!createdA.ok) return;
    expect(createdA.channel.name).toBe('中文 AI 高赞');
    expect(createdA.channel.query.from).toBe('Kim');
    expect(savedChannelQueryText(createdA.channel.query)).toBe(
      'AI Agent lang:zh from:Kim within_time:7d min_faves:500',
    );

    const createdB = await createSavedSearchChannel({
      name: '关注圈精选',
      color: 'emerald',
      query: queryWith({ followsOnly: true, timeRange: '1d' }),
    });
    expect(createdB.ok).toBe(true);
    if (!createdB.ok) return;

    // 顺序移动与越界保护
    const moved = await moveSavedSearchChannel(createdB.channel.id, -1);
    expect(moved.map((c) => c.id)).toEqual([createdB.channel.id, createdA.channel.id]);
    const clamped = await moveSavedSearchChannel(createdB.channel.id, -1);
    expect(clamped.map((c) => c.id)).toEqual([createdB.channel.id, createdA.channel.id]);

    // 更新名称、颜色、条件
    const updated = await updateSavedSearchChannel(createdA.channel.id, {
      name: 'AI 精选',
      color: 'violet',
      query: queryWith({ allWords: 'LLM', timeRange: '30d' }),
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.channel.name).toBe('AI 精选');
    expect(updated.channel.color).toBe('violet');
    expect(savedChannelQueryText(updated.channel.query)).toBe('LLM within_time:30d');

    expect(await updateSavedSearchChannel('missing-id', { name: 'x' })).toEqual({
      ok: false,
      error: 'not_found',
    });

    // 删除
    const afterDelete = await deleteSavedSearchChannel(createdB.channel.id);
    expect(afterDelete.map((c) => c.id)).toEqual([createdA.channel.id]);
  });

  it('达到上限（50 个）后拒绝继续创建', async () => {
    const seed = Array.from({ length: MAX_SAVED_CHANNELS }, (_, idx) => ({
      id: `ch-${idx}`,
      name: `频道 ${idx}`,
      color: 'blue' as const,
      query: queryWith({ allWords: `topic${idx}` }),
      createdAt: 100 + idx,
      updatedAt: 100 + idx,
    }));
    await replaceSavedSearchChannels(seed);
    expect((await getSavedSearchChannels()).length).toBe(MAX_SAVED_CHANNELS);

    const blocked = await createSavedSearchChannel({
      name: '第 51 个',
      color: 'amber',
      query: queryWith({ allWords: 'overflow' }),
    });
    expect(blocked).toEqual({ ok: false, error: 'limit_reached' });
  });

  it('并发创建经存储互斥锁串行化，不会互相覆盖丢失频道', async () => {
    const results = await Promise.all([
      createSavedSearchChannel({
        name: '频道一',
        color: 'blue',
        query: queryWith({ allWords: 'one' }),
      }),
      createSavedSearchChannel({
        name: '频道二',
        color: 'emerald',
        query: queryWith({ allWords: 'two' }),
      }),
      createSavedSearchChannel({
        name: '频道三',
        color: 'rose',
        query: queryWith({ allWords: 'three' }),
      }),
    ]);
    expect(results.every((r) => r.ok)).toBe(true);
    const list = await getSavedSearchChannels();
    expect(list.map((c) => c.name)).toEqual(['频道一', '频道二', '频道三']);
  });

  it('订阅变更实时收到最新频道列表，退订后不再回调', async () => {
    const seen: string[][] = [];
    const unsub = subscribeSavedSearchChannels((channels) => {
      seen.push(channels.map((c) => c.name));
    });

    await createSavedSearchChannel({
      name: '热帖',
      color: 'amber',
      query: queryWith({ allWords: 'AI' }),
    });
    expect(seen).toEqual([['热帖']]);

    unsub();
    await createSavedSearchChannel({
      name: '新帖',
      color: 'cyan',
      query: queryWith({ allWords: 'Rust' }),
    });
    expect(seen).toEqual([['热帖']]);
    expect(storeData[SAVED_SEARCHES_KEY]).toBeTruthy();
  });

  it('签名区分查询条件和排序，非自定义日期时忽略残留起止日期差异', () => {
    const a = {
      name: 'AI 频道',
      query: queryWith({ allWords: 'AI', timeRange: '7d', sort: 'top' }),
    };
    const b = {
      name: 'AI 频道',
      query: queryWith({ allWords: 'AI', timeRange: '7d', sort: 'live' }),
    };
    const c = {
      name: 'ai 频道',
      query: queryWith({ allWords: 'AI', timeRange: '7d', sort: 'top', since: '2025-01-01' }),
    };
    expect(savedChannelSignature(a)).not.toBe(savedChannelSignature(b));
    expect(savedChannelSignature(a)).toBe(savedChannelSignature(c));
  });
});
