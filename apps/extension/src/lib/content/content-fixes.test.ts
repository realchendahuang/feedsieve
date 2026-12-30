// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TweetStatsStore } from '../insight/tweet-stats';
import { createCustomFilterRunner, CUSTOM_MARK_ATTR } from './custom-filter-runner';
import { createMediaDownloadController } from './media-download';
import { createMediaDownloadPopover } from './media-download-popover';
import { createContentState } from './page-state';
import { clearSearchFoldBar, SEARCH_FOLD_BAR_ID, updateSearchFoldBar } from './search-fold-bar';
import { CONTENT_Z_INDEX } from './tone-tokens';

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
    document.getElementById('feedsieve-media-popover-style')?.remove();
    document.getElementById('feedsieve-custom-filter-styles')?.remove();
  });

  it('media-download-popover uses valid tokens, on-accent color, popover z-index, smart focus restore, and cleans style on dispose', () => {
    const anchor = document.createElement('button');
    anchor.textContent = 'open';
    const outsideInput = document.createElement('input');
    document.body.append(anchor, outsideInput);

    const popover = createMediaDownloadPopover();
    popover.open({
      anchor,
      lang: 'en',
      entry: {
        postId: '1',
        handle: 'alice',
        items: [
          { kind: 'photo', url: 'https://pbs.twimg.com/media/1?name=orig', ext: 'jpg' },
          { kind: 'video', url: 'https://video.twimg.com/1.mp4', ext: 'mp4', bitrate: 2_000_000 },
        ],
      },
      downloadItem: async () => true,
      downloadAll: async () => 2,
    });

    const style = document.getElementById('feedsieve-media-popover-style')?.textContent ?? '';
    expect(style).toContain('var(--fs-tone-surface)');
    expect(style).toContain('var(--fs-tone-glass-shadow)');
    expect(style).toContain('var(--fs-tone-on-accent)');
    expect(style).not.toContain('fs-tone-surface-solid');
    expect(style).not.toContain('fs-tone-shadow-pop');
    expect(style).not.toContain('fs-tone-accent-ink');

    const panel = document.getElementById('feedsieve-media-popover')!;
    expect(panel.style.zIndex).toBe(String(CONTENT_Z_INDEX.popover));
    expect(panel.textContent).toContain('Download all');

    // pointerdown outside must NOT steal focus back to anchor
    outsideInput.focus();
    outsideInput.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(document.getElementById('feedsieve-media-popover')).toBeNull();
    expect(document.activeElement).toBe(outsideInput);

    // Escape DOES restore focus to anchor
    popover.open({
      anchor,
      lang: 'zh',
      entry: {
        postId: '1',
        handle: 'alice',
        items: [{ kind: 'photo', url: 'https://pbs.twimg.com/media/1?name=orig', ext: 'jpg' }],
      },
      downloadItem: async () => true,
      downloadAll: async () => 1,
    });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.activeElement).toBe(anchor);

    popover.dispose?.();
    expect(document.getElementById('feedsieve-media-popover-style')).toBeNull();
  });

  it('media-download triggers download without injecting action bar buttons, shows toast feedback, and disposes popover style', async () => {
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/alice">Alice</a></div>
        <a href="/alice/status/555"><time datetime="2026-12-01T00:00:00Z">1h</time></a>
        <img src="https://pbs.twimg.com/media/abc.jpg?name=small" />
        <div role="group"><button data-testid="like"></button></div>
      </article>`;
    const article = document.querySelector<HTMLElement>('article')!;
    const download = vi.fn(async () => false);
    const ctrl = createMediaDownloadController({ getLanguage: () => 'en', download });
    expect(ctrl.canDownload(article)).toBe(true);
    expect(article.querySelector('[data-fs-action]')).toBeNull();

    await ctrl.downloadForArticle(article);
    expect(download).toHaveBeenCalledTimes(1);
    const toast = document.getElementById('feedsieve-media-toast')!;
    expect(toast.textContent).toBe('Download failed');
    expect(toast.style.zIndex).toBe(String(CONTENT_Z_INDEX.toast));
    expect(toast.style.background).toContain('var(--fs-tone-surface)');

    ctrl.setEnabled(false);
    expect(ctrl.canDownload(article)).toBe(false);
    expect(document.getElementById('feedsieve-media-toast')).toBeNull();

    const injectedStyle = document.createElement('style');
    injectedStyle.id = 'feedsieve-media-popover-style';
    document.head.appendChild(injectedStyle);
    ctrl.dispose();
    expect(document.getElementById('feedsieve-media-popover-style')).toBeNull();
  });

  it('media-download skips quote-only media inside embedded tweets', () => {
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/alice">Alice</a></div>
        <a href="/alice/status/500"><time datetime="2026-12-20T00:00:00Z">1h</time></a>
        <div data-testid="tweetText">Text only main post</div>
        <div data-slot="embedded-tweet-frame">
          <div data-testid="tweetPhoto">
            <img src="https://pbs.twimg.com/media/quoted.jpg?name=small" />
          </div>
        </div>
        <div role="group"><button data-testid="like"></button></div>
      </article>`;
    const article = document.querySelector<HTMLElement>('article')!;
    const ctrl = createMediaDownloadController({ getLanguage: () => 'zh' });
    expect(ctrl.canDownload(article)).toBe(false);
    expect(article.querySelector('[data-fs-action]')).toBeNull();
    ctrl.dispose();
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

  it('custom-filter-runner includes createdAt in evalKey, updates existing tag text, and clears fold bar on stop', async () => {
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
    const runner = createCustomFilterRunner({ state, insightStore });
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
    runner.scanAll();
    const cell = document.querySelector<HTMLElement>('[data-testid="cellInnerDiv"]')!;
    expect(cell.getAttribute(CUSTOM_MARK_ATTR)).toBe('r2');
    expect(document.querySelector('.fs-custom-rule-tag')?.textContent).toContain('Rule:RuleNew');

    runner.stop();
    expect(cell.hasAttribute(CUSTOM_MARK_ATTR)).toBe(false);
    expect(document.getElementById('feedsieve-custom-filter-styles')).toBeNull();
  });

  it('media-download 识别 2026-12 XDS data-engagement-action="media" 与视频海报缩略图，且忽略引用帖', () => {
    document.body.innerHTML = `
      <article id="xds-photo-post">
        <div class="x-middot-group"><a href="/alice">Alice</a><a href="/alice/status/5001">1h</a></div>
        <div data-engagement-action="media"><a href="/alice/status/5001/photo/1"></a></div>
        <div data-engagement-action="like"><button></button></div>
      </article>
      <article id="xds-video-post">
        <div class="x-middot-group"><a href="/alice">Alice</a><a href="/alice/status/5002">1h</a></div>
        <img src="https://pbs.twimg.com/amplify_video_thumb/123/img/poster.jpg" />
        <div data-engagement-action="like"><button></button></div>
      </article>
      <article id="xds-quote-only">
        <div class="x-middot-group"><a href="/alice">Alice</a><a href="/alice/status/5003">1h</a></div>
        <div data-slot="embedded-tweet-frame">
          <div data-engagement-action="media"><a href="/bob/status/5004/photo/1"></a></div>
        </div>
        <div data-engagement-action="like"><button></button></div>
      </article>`;
    const ctrl = createMediaDownloadController();
    expect(ctrl.canDownload(document.getElementById('xds-photo-post')!)).toBe(true);
    expect(ctrl.canDownload(document.getElementById('xds-video-post')!)).toBe(true);
    expect(ctrl.canDownload(document.getElementById('xds-quote-only')!)).toBe(false);
    ctrl.dispose();
  });
});
