/**
 * 搜索页净化折叠计数条：
 * - 仅在 `/search` 页面且实际折叠数 > 0 时渲染 1 行极简状态条（零副标题、零常态占位）。
 * - 点击原地切换「展开 / 收起」，不刷新页面、不删除 DOM。
 */

export const SEARCH_FOLD_BAR_ID = 'feedsieve-search-fold-bar';
export const SEARCH_UNFOLD_ATTR = 'data-fs-search-unfolded';
const SEARCH_FOLD_STYLE_ID = 'feedsieve-search-fold-style';

function ensureFoldBarStyles(): void {
  if (document.getElementById(SEARCH_FOLD_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = SEARCH_FOLD_STYLE_ID;
  style.textContent = `
    #${SEARCH_FOLD_BAR_ID} button:focus-visible {
      outline: 2px solid var(--fs-tone-accent, #0ea5e9);
      outline-offset: 2px;
    }
    #${SEARCH_FOLD_BAR_ID} button:hover {
      color: var(--fs-tone-ink, inherit);
    }
  `;
  (document.head ?? document.documentElement).appendChild(style);
}

function countFoldedOnSearch(): number {
  if (location.pathname !== '/search') return 0;
  const cells = document.querySelectorAll<HTMLElement>(
    '[data-fs-hidden-tweet], [data-fs-custom-fold="1"], article[data-fs-clean="promoted"]',
  );
  return cells.length;
}

export function updateSearchFoldBar(): void {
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
  const label = unfolded ? `已显示 ${count} 条 · 收起` : `已折叠 ${count} 条 · 展开`;

  if (existing) {
    const btn = existing.querySelector('button');
    if (btn && btn.textContent !== label) btn.textContent = label;
    return;
  }

  const host =
    document.querySelector('[data-testid="primaryColumn"] section[role="region"]') ??
    document.querySelector('[data-testid="primaryColumn"]');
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
    btn.textContent = nextUnfolded
      ? `已显示 ${currentCount} 条 · 收起`
      : `已折叠 ${currentCount} 条 · 展开`;
  });

  bar.appendChild(btn);
  host.prepend(bar);
}

export function clearSearchFoldBar(): void {
  document.getElementById(SEARCH_FOLD_BAR_ID)?.remove();
  document.documentElement.removeAttribute(SEARCH_UNFOLD_ATTR);
}
