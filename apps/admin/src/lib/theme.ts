/**
 * 维护后台明暗三态机：system（默认跟随系统）/ light / dark。
 * 持久化于 localStorage['feedsieve:theme']，同步写入 html.dark、data-theme-mode、
 * data-tone-mode 与 meta[name="theme-color"]，与 index.html 防闪烁脚本保持一致。
 */
export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'feedsieve:theme';

export const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: '#f7f7f5',
  dark: '#111110',
};

const CYCLE: readonly ThemeMode[] = ['system', 'light', 'dark'];

export function resolveTheme(mode: ThemeMode, systemDark: boolean): ResolvedTheme {
  if (mode === 'system') return systemDark ? 'dark' : 'light';
  return mode;
}

export function cycleTheme(mode: ThemeMode): ThemeMode {
  return CYCLE[(CYCLE.indexOf(mode) + 1) % CYCLE.length] ?? 'system';
}

export function readStoredThemeMode(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    return raw === 'light' || raw === 'dark' ? raw : 'system';
  } catch {
    return 'system';
  }
}

export function writeStoredThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // 隐私模式或存储受限时仅保留本次会话状态
  }
}

export function readSystemDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyTheme(mode: ThemeMode, systemDark: boolean): ResolvedTheme {
  const resolved = resolveTheme(mode, systemDark);
  const root = document.documentElement;
  root.classList.toggle('dark', resolved === 'dark');
  root.dataset.themeMode = mode;
  root.dataset.toneMode = resolved;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', THEME_COLORS[resolved]);
  return resolved;
}
