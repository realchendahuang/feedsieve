import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_TWEET_SHOT_PREFS,
  TWEET_SHOT_PREFS_KEY,
  getTweetShotPrefs,
  isShotFrameStyle,
  normalizeTweetShotPrefs,
  setTweetShotPrefs,
  subscribeTweetShotPrefs,
} from './prefs';

type StorageChangeListener = (
  changes: Record<string, { newValue?: unknown }>,
  areaName: string,
) => void;

function mockBrowserStorage(initial: Record<string, unknown> = {}) {
  const store: Record<string, unknown> = { ...initial };
  const listeners = new Set<StorageChangeListener>();

  const browserMock = {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: store[key] })),
        set: vi.fn(async (items: Record<string, unknown>) => {
          const changes: Record<string, { newValue?: unknown }> = {};
          for (const [k, v] of Object.entries(items)) {
            store[k] = v;
            changes[k] = { newValue: v };
          }
          for (const fn of listeners) {
            fn(changes, 'local');
          }
        }),
      },
      onChanged: {
        addListener: vi.fn((fn: StorageChangeListener) => {
          listeners.add(fn);
        }),
        removeListener: vi.fn((fn: StorageChangeListener) => {
          listeners.delete(fn);
        }),
      },
    },
  };

  vi.stubGlobal('browser', browserMock);
  return { store, listeners, browserMock };
}

describe('tweet-shot prefs', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('校验合法外框样式并拒绝未知值', () => {
    expect(isShotFrameStyle('auto')).toBe(true);
    expect(isShotFrameStyle('soft-gray')).toBe(true);
    expect(isShotFrameStyle('pure-white')).toBe(true);
    expect(isShotFrameStyle('dark')).toBe(true);
    expect(isShotFrameStyle('slate')).toBe(true);
    expect(isShotFrameStyle('none')).toBe(true);
    expect(isShotFrameStyle('grad-peach')).toBe(false);
    expect(isShotFrameStyle(null)).toBe(false);
  });

  it('normalizeTweetShotPrefs 对缺失或非法字段安全回退默认值，且保留 true 默认项', () => {
    expect(normalizeTweetShotPrefs(undefined)).toEqual(DEFAULT_TWEET_SHOT_PREFS);
    expect(normalizeTweetShotPrefs(null)).toEqual(DEFAULT_TWEET_SHOT_PREFS);
    expect(
      normalizeTweetShotPrefs({
        frame: 'invalid',
        cleanMode: 'no',
        anonymizeReplies: 1,
        showSourceUrl: null,
        showQrCode: 'yes',
        autoExpandMore: 0,
      }),
    ).toEqual(DEFAULT_TWEET_SHOT_PREFS);

    expect(
      normalizeTweetShotPrefs({
        frame: 'dark',
        cleanMode: false,
        anonymizeReplies: true,
        showSourceUrl: false,
        showQrCode: true,
        autoExpandMore: false,
      }),
    ).toEqual({
      frame: 'dark',
      cleanMode: false,
      anonymizeReplies: true,
      showSourceUrl: false,
      showQrCode: true,
      autoExpandMore: false,
    });
  });

  it('getTweetShotPrefs 与 setTweetShotPrefs 读写 browser.storage.local 并合并增量更新', async () => {
    const { store } = mockBrowserStorage();

    expect(await getTweetShotPrefs()).toEqual(DEFAULT_TWEET_SHOT_PREFS);

    const updated = await setTweetShotPrefs({ frame: 'pure-white', showQrCode: true });
    expect(updated).toEqual({
      ...DEFAULT_TWEET_SHOT_PREFS,
      frame: 'pure-white',
      showQrCode: true,
    });
    expect(store[TWEET_SHOT_PREFS_KEY]).toEqual(updated);

    const second = await setTweetShotPrefs({ anonymizeReplies: true, showSourceUrl: false });
    expect(second).toEqual({
      ...updated,
      anonymizeReplies: true,
      showSourceUrl: false,
    });
  });

  it('subscribeTweetShotPrefs 仅响应 local 区域的目标键并支持取消订阅', async () => {
    const { listeners } = mockBrowserStorage();
    const onChange = vi.fn();
    const unsubscribe = subscribeTweetShotPrefs(onChange);

    for (const fn of listeners) {
      fn({ [TWEET_SHOT_PREFS_KEY]: { newValue: { frame: 'slate' } } }, 'sync');
      fn({ otherKey: { newValue: { frame: 'dark' } } }, 'local');
    }
    expect(onChange).not.toHaveBeenCalled();

    await setTweetShotPrefs({ frame: 'slate', showQrCode: true });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_TWEET_SHOT_PREFS,
      frame: 'slate',
      showQrCode: true,
    });

    unsubscribe();
    await setTweetShotPrefs({ frame: 'none' });
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
