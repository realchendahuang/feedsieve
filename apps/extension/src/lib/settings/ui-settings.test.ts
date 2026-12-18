// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_UI_SETTINGS,
  getUiSettings,
  nextUiThemeMode,
  normalizeUiSettings,
  readCachedUiThemeMode,
  resolveUiThemeDark,
  setUiSettings,
  setUiThemeMode,
  subscribeUiSettings,
  UI_SETTINGS_KEY,
  UI_SETTINGS_VERSION,
  UI_THEME_CACHE_KEY,
  writeCachedUiThemeMode,
} from './ui-settings';

let stored: Record<string, unknown>;
let listener: ((changes: Record<string, unknown>, area: string) => void) | null;
let removed: unknown;

beforeEach(() => {
  stored = {};
  listener = null;
  removed = null;
  (globalThis as unknown as { browser: unknown }).browser = {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: stored[key] })),
        set: vi.fn(async (patch: Record<string, unknown>) => {
          Object.assign(stored, patch);
        }),
      },
      onChanged: {
        addListener: vi.fn((fn: typeof listener) => {
          listener = fn;
        }),
        removeListener: vi.fn((fn: unknown) => {
          removed = fn;
        }),
      },
    },
  };
});

describe('ui-settings', () => {
  it('总开关和细项都默认关；只有明确写 true 才开', () => {
    expect(normalizeUiSettings(undefined)).toEqual(DEFAULT_UI_SETTINGS);
    expect(normalizeUiSettings({ cleanUi: 'yes' })).toEqual(DEFAULT_UI_SETTINGS);
    // 老版本存的脏值 / 字符串不会把细项打开
    expect(normalizeUiSettings({ hideTrends: 'true', hideGrok: 1, hideMetrics: 'yes' })).toEqual(
      DEFAULT_UI_SETTINGS,
    );
    expect(normalizeUiSettings({ cleanUi: true, hideTrends: true, hideMetrics: true })).toEqual({
      ...DEFAULT_UI_SETTINGS,
      cleanUi: true,
      hideTrends: true,
      hideMetrics: true,
    });
  });

  it('读写按字段合并', async () => {
    expect(await getUiSettings()).toEqual(DEFAULT_UI_SETTINGS);
    await setUiSettings({ cleanUi: true });
    expect((await getUiSettings()).cleanUi).toBe(true);
    await setUiSettings({ systemFont: false });
    expect((await getUiSettings()).systemFont).toBe(false);
    expect((await getUiSettings()).cleanUi).toBe(true);
  });

  it('旧版存储没有版本号：细项一律按新默认关闭，只保留总开关', async () => {
    stored[UI_SETTINGS_KEY] = {
      cleanUi: true,
      hideTrends: true,
      hidePromoted: true,
      hideGrok: true,
      systemFont: true,
    };
    expect(await getUiSettings()).toEqual({ ...DEFAULT_UI_SETTINGS, cleanUi: true });
  });

  it('旧数据上保存新选择：保留本次勾选，其余按新默认关闭', async () => {
    stored[UI_SETTINGS_KEY] = { cleanUi: true, hideTrends: true, hidePromoted: true };
    const next = await setUiSettings({ hidePromoteButton: true });
    expect(next).toEqual({ ...DEFAULT_UI_SETTINGS, cleanUi: true, hidePromoteButton: true });
    expect((await getUiSettings()).hidePromoteButton).toBe(true);
  });

  it('保存时写入存储版本号，新版数据读回保留勾选，且 v2 旧记录缺省新键时默认关不重置其它项', async () => {
    await setUiSettings({ cleanUi: true, hideGrok: true, hideMetrics: true });
    expect(stored[UI_SETTINGS_KEY]).toMatchObject({
      v: UI_SETTINGS_VERSION,
      cleanUi: true,
      hideGrok: true,
      hideMetrics: true,
      hideTrends: false,
    });
    expect((await getUiSettings()).hideGrok).toBe(true);
    expect((await getUiSettings()).hideMetrics).toBe(true);

    // 已有 v2 存储不含新增的 hideMetrics 键：保留既有勾选，新键默认关闭
    stored[UI_SETTINGS_KEY] = { v: UI_SETTINGS_VERSION, cleanUi: true, hideGrok: true };
    expect(await getUiSettings()).toEqual({
      ...DEFAULT_UI_SETTINGS,
      cleanUi: true,
      hideGrok: true,
      hideMetrics: false,
    });
  });

  it('订阅只认本键，取消后不再回调', () => {
    const seen: boolean[] = [];
    const unsubscribe = subscribeUiSettings((settings) => seen.push(settings.cleanUi));
    listener?.({ other: { newValue: 1 } }, 'local');
    listener?.({ uiSettingsV1: { newValue: { cleanUi: true } } }, 'sync');
    listener?.({ uiSettingsV1: { newValue: { cleanUi: true } } }, 'local');
    expect(seen).toEqual([true]);
    unsubscribe();
    expect(removed).toBe(listener);
  });

  it('themeMode 默认 system，支持三态读写、旧数据兼容与非法值兜底', async () => {
    expect(DEFAULT_UI_SETTINGS.themeMode).toBe('system');
    expect(normalizeUiSettings({ themeMode: 'sepia' }).themeMode).toBe('system');
    expect(normalizeUiSettings({ themeMode: 'dark' }).themeMode).toBe('dark');

    // 旧版 v2 数据缺少 themeMode 时默认 system 且保留其它开关
    stored[UI_SETTINGS_KEY] = { v: UI_SETTINGS_VERSION, cleanUi: true, hideTrends: true };
    expect((await getUiSettings()).themeMode).toBe('system');

    const darkNext = await setUiThemeMode('dark');
    expect(darkNext.themeMode).toBe('dark');
    expect(darkNext.cleanUi).toBe(true);
    expect(darkNext.hideTrends).toBe(true);
    expect((await getUiSettings()).themeMode).toBe('dark');

    const lightNext = await setUiThemeMode('light');
    expect(lightNext.themeMode).toBe('light');

    expect(nextUiThemeMode('system')).toBe('light');
    expect(nextUiThemeMode('light')).toBe('dark');
    expect(nextUiThemeMode('dark')).toBe('system');

    expect(resolveUiThemeDark('dark', false)).toBe(true);
    expect(resolveUiThemeDark('light', true)).toBe(false);
    expect(resolveUiThemeDark('system', true)).toBe(true);
    expect(resolveUiThemeDark('system', false)).toBe(false);

    localStorage.removeItem(UI_THEME_CACHE_KEY);
    expect(readCachedUiThemeMode()).toBe('system');
    writeCachedUiThemeMode('dark');
    expect(readCachedUiThemeMode()).toBe('dark');
    localStorage.setItem(UI_THEME_CACHE_KEY, 'invalid');
    expect(readCachedUiThemeMode()).toBe('system');
  });
});
