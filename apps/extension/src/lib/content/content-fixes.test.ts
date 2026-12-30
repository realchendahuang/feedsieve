// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createUnifiedFilterController,
  CUSTOM_MARK_ATTR,
} from '../detection/unified-filter-engine';
import type { TweetStatsStore } from '../insight/tweet-stats';
import { createContentState } from './page-state';
import { clearSearchFoldBar, SEARCH_FOLD_BAR_ID, updateSearchFoldBar } from './search-fold-bar';

const storageListeners: Array<
  (changes: Record<string, { newValue?: unknown }>, area: string) => void
> = [];
let mockStorage: Record<string, unknown> = {};

function installBrowserMock(): void {
  mockStorage = {};
  storageListeners.length = 0;
  vi.stubGlobal('browser', {
    storage: {
      local: {
        get: vi.fn(async (key?: string | string[]) => {
          if (typeof key === 'string') return { [key]: mockStorage[key] };
          return { ...mockStorage };
        }),
        set: vi.fn(async (patch: Record<string, unknown>) => {
          Object.assign(mockStorage, patch);
          const changes: Record<string, { newValue?: unknown }> = {};
          for (const [k, v] of Object.entries(patch)) changes[k] = { newValue: v };
          for (const fn of storageListeners) fn(changes, 'local');
        }),
      },
      onChanged: {
        addListener: (fn: (typeof storageListeners)[number]) => storageListeners.push(fn),
        removeListener: (fn: (typeof storageListeners)[number]) => {
          const i = storageListeners.indexOf(fn);
          if (i >= 0) storageListeners.splice(i, 1);
        },
      },
    },
    runtime: {
      sendMessage: vi.fn(async () => ({ ok: true })),
    },
  });
}

describe('content UI fixes', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    history.replaceState(null, '', '/');
    installBrowserMock();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearSearchFoldBar();
    document.getElementById('feedsieve-custom-filter-styles')?.remove();
  });

  it('search-fold-bar works on redesign <main>, injects unfold CSS itself, supports en/zh, and clears style', () => {
    history.replaceState(null, '', '/search?q=test');
    document.body.innerHTML = `<main><div data-fs-custom-fold="1"></div></main>`;
    updateSearchFoldBar('en');
    const bar = document.getElementById(SEARCH_FOLD_BAR_ID)!;
    expect(bar).not.toBeNull();
    expect(bar.textContent).toBe('Hidden 1 · Show');
    const styleText = document.getElementById('feedsieve-search-fold-style')?.textContent ?? '';
    expect(styleText).toContain('data-fs-search-unfolded="true"');

    bar.querySelector('button')!.click();
    expect(bar.textContent).toBe('Showing 1 · Hide');

    clearSearchFoldBar();
    expect(document.getElementById(SEARCH_FOLD_BAR_ID)).toBeNull();
    expect(document.getElementById('feedsieve-search-fold-style')).toBeNull();
  });

  it('unified-filter-engine includes createdAt in evalKey, updates existing tag text, and clears fold bar on stop', async () => {
    history.replaceState(null, '', '/search?q=test');
    document.body.innerHTML = `
      <main>
        <div data-testid="cellInnerDiv">
          <article data-testid="tweet">
            <div data-testid="User-Name"><a href="/spammer">Spammer</a></div>
            <a href="/spammer/status/1"><time datetime="2026-12-01T00:00:00Z">1h</time></a>
            <div data-testid="tweetText">hello</div>
          </article>
        </div>
      </main>`;

    let createdAt: number | undefined;
    const insightStore = {
      author: () =>
        createdAt
          ? { followers: 5, followingCount: 10, createdAt }
          : { followers: 5, followingCount: 10 },
    } as unknown as TweetStatsStore;

    mockStorage.customFilterRulesV1 = [
      { id: 'r1', name: 'RuleA', enabled: true, action: 'mark', applyOn: 'all', maxFollowers: 100 },
      {
        id: 'r2',
        name: 'RuleNew',
        enabled: true,
        action: 'mark',
        applyOn: 'all',
        maxAccountAgeDays: 30,
      },
    ];
    const state = createContentState();
    state.uiLanguage = 'en';
    const runner = createUnifiedFilterController({ state, insightStore });
    runner.start();
    await new Promise((r) => setTimeout(r, 0));
    expect(document.querySelector('.fs-custom-rule-tag')?.textContent).toContain('Rule:RuleA');

    // Swap rules order so RuleNew wins only once createdAt arrives -> evalKey must detect createdAt
    mockStorage.customFilterRulesV1 = [
      {
        id: 'r2',
        name: 'RuleNew',
        enabled: true,
        action: 'mark',
        applyOn: 'all',
        maxAccountAgeDays: 30,
      },
      { id: 'r1', name: 'RuleA', enabled: true, action: 'mark', applyOn: 'all', maxFollowers: 100 },
    ];
    for (const fn of storageListeners) {
      fn({ customFilterRulesV1: { newValue: mockStorage.customFilterRulesV1 } }, 'local');
    }
    expect(document.querySelector('.fs-custom-rule-tag')?.textContent).toContain('Rule:RuleA');

    createdAt = Date.now() - 5 * 24 * 60 * 60 * 1000;
    runner.scanSecondary();
    const cell = document.querySelector<HTMLElement>('[data-testid="cellInnerDiv"]')!;
    expect(cell.getAttribute(CUSTOM_MARK_ATTR)).toBe('r2');
    expect(document.querySelector('.fs-custom-rule-tag')?.textContent).toContain('Rule:RuleNew');

    runner.stop();
    expect(cell.hasAttribute(CUSTOM_MARK_ATTR)).toBe(false);
    expect(document.getElementById('feedsieve-custom-filter-styles')).toBeNull();
  });
});
