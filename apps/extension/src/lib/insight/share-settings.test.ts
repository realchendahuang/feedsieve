import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SHARE_SETTINGS,
  getShareSettings,
  normalizeShareSettings,
  setShareSettings,
  SHARE_SETTINGS_KEY,
  subscribeShareSettings,
} from './share-settings';

describe('share-settings', () => {
  let store: Record<string, unknown>;
  let listeners: Array<(changes: Record<string, unknown>, areaName: string) => void>;

  beforeEach(() => {
    store = {};
    listeners = [];
    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: store[key] })),
          set: vi.fn(async (values: Record<string, unknown>) => {
            const changes: Record<string, unknown> = {};
            for (const [key, value] of Object.entries(values)) {
              changes[key] = { oldValue: store[key], newValue: value };
              store[key] = value;
            }
            for (const listener of listeners) listener(changes, 'local');
          }),
        },
        onChanged: {
          addListener: vi.fn((fn: (changes: Record<string, unknown>, areaName: string) => void) => {
            listeners.push(fn);
          }),
          removeListener: vi.fn(
            (fn: (changes: Record<string, unknown>, areaName: string) => void) => {
              listeners = listeners.filter((item) => item !== fn);
            },
          ),
        },
      },
    });
  });

  it('非法或缺失输入回退到默认值', () => {
    expect(normalizeShareSettings(undefined)).toEqual(DEFAULT_SHARE_SETTINGS);
    expect(normalizeShareSettings(null)).toEqual(DEFAULT_SHARE_SETTINGS);
    expect(
      normalizeShareSettings({
        nativeLinkClean: 'evil',
        previewProvider: 'evil.com',
      }),
    ).toEqual(DEFAULT_SHARE_SETTINGS);
    expect(
      normalizeShareSettings({
        nativeLinkClean: 'preview',
        previewProvider: 'fxtwitter',
      }),
    ).toEqual({
      nativeLinkClean: 'preview',
      previewProvider: 'fxtwitter',
    });
  });

  it('读写并实时通知订阅者', async () => {
    expect(await getShareSettings()).toEqual(DEFAULT_SHARE_SETTINGS);
    const seen: unknown[] = [];
    const unsubscribe = subscribeShareSettings((next) => seen.push(next));

    const updated = await setShareSettings({ previewProvider: 'vxtwitter' });
    expect(updated).toEqual({ nativeLinkClean: 'strip', previewProvider: 'vxtwitter' });
    expect(store[SHARE_SETTINGS_KEY]).toEqual(updated);
    expect(seen).toEqual([updated]);

    unsubscribe();
    await setShareSettings({ nativeLinkClean: 'off' });
    expect(seen).toHaveLength(1);
  });
});
