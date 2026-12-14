import './mock-browser';
import '@feedsieve/shared/tone.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from '../entrypoints/popup/App';
import '../entrypoints/popup/popup.css';

type PreviewTheme = 'light' | 'dark' | 'system';

/**
 * 预览页明暗同步：默认跟随系统 prefers-color-scheme，
 * 支持 URL `?theme=dark|light` 或 `window.__setPreviewTheme('dark' | 'light' | 'system')` 覆盖，
 * 便于浏览器双模式核验。
 */
function initPreviewTheme(): void {
  const root = document.documentElement;
  root.dataset.toneDensity = 'compact';
  root.dataset.toneFont = 'system';
  document.body?.classList.add('tone-app');
  if (typeof window === 'undefined') return;

  const media =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  let override: 'light' | 'dark' | null = null;
  const queryTheme = new URLSearchParams(window.location.search).get('theme');
  if (queryTheme === 'dark' || queryTheme === 'light') {
    override = queryTheme;
  }

  const apply = (dark: boolean): void => {
    root.classList.toggle('dark', dark);
    root.dataset.toneMode = dark ? 'dark' : 'light';
  };

  const sync = (): void => {
    const dark = override ? override === 'dark' : Boolean(media?.matches);
    apply(dark);
  };

  sync();
  media?.addEventListener('change', () => {
    if (!override) sync();
  });

  (globalThis as { __setPreviewTheme?: (mode: PreviewTheme) => void }).__setPreviewTheme = (
    mode: PreviewTheme,
  ) => {
    override = mode === 'system' ? null : mode;
    sync();
  };
}

initPreviewTheme();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
