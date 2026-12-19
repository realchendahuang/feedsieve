import React from 'react';
import ReactDOM from 'react-dom/client';
import {
  getUiSettings,
  readCachedUiThemeMode,
  resolveUiThemeDark,
  subscribeUiSettings,
  writeCachedUiThemeMode,
  type UiThemeMode,
} from '../../src/lib/settings/ui-settings';
import App from './App';
import './popup.css';

/**
 * 弹窗 / 侧边栏主题初始化与实时同步：
 * 1. 首帧先同步读取 localStorage 缓存，立即落盘 html.dark 与 data-tone-mode，消除首帧闪白/闪黑；
 * 2. 异步对齐 browser.storage.local 的 uiSettings.themeMode 并订阅变更（顶栏按钮与设置页共用真源）；
 * 3. 在 system 模式下实时跟随 prefers-color-scheme 变化。
 */
function syncThemeColorMeta(isDark: boolean): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = isDark ? '#111110' : '#f7f7f5';
}

function setupPopupTheme(): void {
  const root = document.documentElement;
  root.dataset.toneDensity = 'compact';
  root.dataset.toneFont = 'system';
  document.body?.classList.add('tone-app');

  const media =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  let currentMode: UiThemeMode = readCachedUiThemeMode();

  const apply = (mode: UiThemeMode, persistCache: boolean): void => {
    currentMode = mode;
    if (persistCache) writeCachedUiThemeMode(mode);
    const isDark = resolveUiThemeDark(mode, media?.matches ?? false);
    root.classList.toggle('dark', isDark);
    root.dataset.toneMode = isDark ? 'dark' : 'light';
    root.dataset.toneThemePref = mode;
    syncThemeColorMeta(isDark);
  };

  apply(currentMode, false);

  media?.addEventListener?.('change', () => {
    if (currentMode === 'system') apply('system', false);
  });

  if (typeof browser !== 'undefined' && browser.storage?.local) {
    void getUiSettings()
      .then((settings) => apply(settings.themeMode, true))
      .catch(() => undefined);
  }

  if (typeof browser !== 'undefined' && browser.storage?.onChanged) {
    subscribeUiSettings((settings) => apply(settings.themeMode, true));
  }
}

setupPopupTheme();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
