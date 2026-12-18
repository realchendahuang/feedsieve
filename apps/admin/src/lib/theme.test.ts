// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyTheme,
  cycleTheme,
  readStoredThemeMode,
  resolveTheme,
  THEME_COLORS,
  THEME_STORAGE_KEY,
  writeStoredThemeMode,
} from './theme';

describe('管理端主题状态机', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.className = '';
    delete document.documentElement.dataset.themeMode;
    delete document.documentElement.dataset.toneMode;
    document.head.innerHTML = '<meta name="theme-color" content="#f7f7f5" />';
  });

  it('resolveTheme 与 cycleTheme 覆盖三态', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');

    expect(cycleTheme('system')).toBe('light');
    expect(cycleTheme('light')).toBe('dark');
    expect(cycleTheme('dark')).toBe('system');
  });

  it('applyTheme 同步 html.dark、data 属性与 theme-color meta', () => {
    const resolved = applyTheme('dark', false);
    expect(resolved).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.themeMode).toBe('dark');
    expect(document.documentElement.dataset.toneMode).toBe('dark');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      THEME_COLORS.dark,
    );

    const light = applyTheme('system', false);
    expect(light).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.dataset.toneMode).toBe('light');
  });

  it('持久化读写非法值时回退 system', () => {
    expect(readStoredThemeMode()).toBe('system');
    writeStoredThemeMode('dark');
    expect(readStoredThemeMode()).toBe('dark');
    localStorage.setItem(THEME_STORAGE_KEY, 'invalid');
    expect(readStoredThemeMode()).toBe('system');
  });
});
