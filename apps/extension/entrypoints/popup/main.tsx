import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './popup.css';

/**
 * 将系统/浏览器深浅色外观同步到 html.dark 与 data-tone-mode，
 * 使弹窗与侧边栏直接复用 @feedsieve/shared/tone.css 的全套 Light/Dark 令牌与基础契约。
 */
function syncSystemTheme(): void {
  const root = document.documentElement;
  root.dataset.toneDensity = 'compact';
  root.dataset.toneFont = 'system';
  document.body?.classList.add('tone-app');
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const apply = (dark: boolean) => {
    root.classList.toggle('dark', dark);
    root.dataset.toneMode = dark ? 'dark' : 'light';
  };
  apply(media.matches);
  media.addEventListener('change', (event) => apply(event.matches));
}

syncSystemTheme();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
