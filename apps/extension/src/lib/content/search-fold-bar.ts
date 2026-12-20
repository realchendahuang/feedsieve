/**
 * 搜索页净化折叠计数条：
 * - 仅在 `/search` 页面且实际折叠数 > 0 时渲染 1 行极简状态条（零副标题、零常态占位）。
 * - 点击原地切换「展开 / 收起」，不刷新页面、不删除 DOM。
 */

import type { UiLanguage } from '../platform/i18n';
import { isZhLang, resolveContentLang } from './content-i18n';

export const SEARCH_FOLD_BAR_ID = 'feedsieve-search-fold-bar';
export const SEARCH_UNFOLD_ATTR = 'data-fs-search-unfolded';
const SEARCH_FOLD_STYLE_ID = 'feedsieve-search-fold-style';
let lastLang: UiLanguage | undefined;

function ensureFoldBarStyles(): void {
  if (document.getElementById(SEARCH_FOLD_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = SEARCH_FOLD_STYLE_ID;
  style.textContent = `
    html[${SEARCH_UNFOLD_ATTR}="true"] [data-fs-hidden-tweet],
    html[${SEARCH_UNFOLD_ATTR}="true"] [data-fs-custom-fold="1"],
    html[${SEARCH_UNFOLD_ATTR}="true"] article[data-fs-clean="promoted"] {
      display: block !important;
      opacity: 0.72 !important;
    }
    #${SEARCH_FOLD_BAR_ID} button:focus-visible {
      outline: 2px solid var(--fs-tone-accent);
      outline-offset: 2px;
    }
    #${SEARCH_FOLD_BAR_ID} button:hover {
      color: var(--fs-tone-ink, inherit);
    }
  `;
  (document.head ?? document.documentElement).appendChild(style);
}

function foldBarLabel(count: number, unfolded: boolean, lang?: UiLanguage): string {
  const zh = isZhLang(lang);
  if (unfolded) {
    return zh ? `已显示 ${count} 条 · 收起` : `Showing ${count} · Hide`;
  }
  return zh ? `已折叠 ${count} 条 · 展开` : `Hidden ${count} · Show`;
}

function countFoldedOnSearch(): number {
  if (location.pathname !== '/search') return 0;
  const cells = document.querySelectorAll<HTMLElement>(
    '[data-fs-hidden-tweet], [data-fs-custom-fold="1"], article[data-fs-clean="promoted"]',
  );
  return cells.length;
}

export function updateSearchFoldBar(lang?: UiLanguage): void {
  if (lang) lastLang = lang;
  const uiLang = resolveContentLang(lang ?? lastLang);
  const existing = document.getElementById(SEARCH_FOLD_BAR_ID);
  if (location.pathname !== '/search') {
    existing?.remove();
    document.documentElement.removeAttribute(SEARCH_UNFOLD_ATTR);
    return;
  }
  const count = countFoldedOnSearch();
  if (count <= 0) {
    existing?.remove();
    return;
  }
  const unfolded = document.documentElement.getAttribute(SEARCH_UNFOLD_ATTR) === 'true';
  const label = foldBarLabel(count, unfolded, uiLang);

  if (existing) {
    const btn = existing.querySelector('button');
    if (btn && btn.textContent !== label) btn.textContent = label;
    return;
  }

  const host =
    document.querySelector('[data-testid="primaryColumn"] section[role="region"]') ??
    document.querySelector('[data-testid="primaryColumn"]') ??
    document.querySelector('main section[role="region"]') ??
    document.querySelector('main');
  if (!host) return;
  ensureFoldBarStyles();

  const bar = document.createElement('div');
  bar.id = SEARCH_FOLD_BAR_ID;
  bar.setAttribute('role', 'status');
  Object.assign(bar.style, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '6px 12px',
    borderBottom: '1px solid var(--fs-tone-border, rgba(128,128,128,0.2))',
    background: 'color-mix(in srgb, var(--fs-tone-warning, #d97706) 6%, transparent)',
    fontFamily: 'var(--fs-tone-sans, system-ui, sans-serif)',
    fontSize: '12px',
  });

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  Object.assign(btn.style, {
    border: '0',
    background: 'transparent',
    color: 'var(--fs-tone-ink-muted, #6b7280)',
    font: 'inherit',
    fontWeight: '600',
    cursor: 'pointer',
    padding: '2px 8px',
    borderRadius: '999px',
  });
  btn.addEventListener('click', () => {
    const nextUnfolded = document.documentElement.getAttribute(SEARCH_UNFOLD_ATTR) !== 'true';
    if (nextUnfolded) {
      document.documentElement.setAttribute(SEARCH_UNFOLD_ATTR, 'true');
    } else {
      document.documentElement.removeAttribute(SEARCH_UNFOLD_ATTR);
    }
    const currentCount = countFoldedOnSearch();
    btn.textContent = foldBarLabel(currentCount, nextUnfolded, resolveContentLang(lastLang));
  });

  bar.appendChild(btn);
  host.prepend(bar);
}

export function clearSearchFoldBar(): void {
  document.getElementById(SEARCH_FOLD_BAR_ID)?.remove();
  document.getElementById(SEARCH_FOLD_STYLE_ID)?.remove();
  document.documentElement.removeAttribute(SEARCH_UNFOLD_ATTR);
}
