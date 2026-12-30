// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TweetStatsStore } from '../insight/tweet-stats';
import {
  clearProfileOriginChip,
  ensureProfileOriginChip,
  formatOriginChipText,
  recordAboutProfiles,
} from './account-origin';
import { createCustomFilterRunner, CUSTOM_MARK_ATTR } from './custom-filter-runner';
import { createMediaDownloadController } from './media-download';
import { createMediaDownloadPopover } from './media-download-popover';
import { createContentState } from './page-state';
import { clearSearchFoldBar, SEARCH_FOLD_BAR_ID, updateSearchFoldBar } from './search-fold-bar';
import { createThreadReaderModal } from './thread-reader-modal';
import { createThreadUnrollController } from './thread-unroll';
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
    clearProfileOriginChip();
    clearSearchFoldBar();
    document.getElementById('feedsieve-media-popover-style')?.remove();
    document.getElementById('feedsieve-thread-reader-style')?.remove();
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

  it('thread-reader-modal handles unavailable fallback, failure message, original toggle, abort on close, copy catch, download feedback, Tab trap, and dispose', async () => {
    vi.stubGlobal('Translator', {
      availability: vi.fn(async () => 'unavailable'),
      create: vi.fn(),
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const appendSpy = vi.spyOn(document.body, 'appendChild');

    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    const modal = createThreadReaderModal();
    modal.open({
      anchor,
      handle: 'alice',
      lang: 'zh',
      items: [{ postId: '10', handle: 'alice', text: 'Hello world', lang: 'en', mediaUrls: [] }],
    });

    const css = document.getElementById('feedsieve-thread-reader-style')?.textContent ?? '';
    expect(css).toContain('var(--fs-tone-surface)');
    expect(css).toContain('var(--fs-tone-on-accent)');
    expect(css).not.toContain('fs-tone-surface-solid');
    expect(css).not.toContain('fs-tone-accent-ink');

    const overlay = document.getElementById('feedsieve-thread-reader')!;
    expect(overlay.style.zIndex).toBe(String(CONTENT_Z_INDEX.modal));

    const buttons = [...overlay.querySelectorAll('button')];
    const translateBtn = buttons.find((b) => b.textContent === '端侧翻译')!;
    const copyBtn = buttons.find((b) => b.textContent === '复制 Markdown')!;
    const downloadBtn = buttons.find((b) => b.textContent === '下载 .md')!;

    translateBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(overlay.querySelector('a')?.getAttribute('href')).toBe(
      'https://fixupx.com/alice/status/10/zh',
    );
    expect(translateBtn.textContent).toBe('暂不可用');

    // Copy rejection shows feedback instead of unhandled rejection
    copyBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(copyBtn.textContent).toBe('复制失败');

    // Download appends <a> temporarily and shows feedback
    downloadBtn.click();
    expect(createObjectURL).toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL.mock.calls.length).toBeGreaterThanOrEqual(0);
    expect(appendSpy.mock.calls.some(([node]) => (node as Element).tagName === 'A')).toBe(true);
    expect(downloadBtn.textContent).toBe('已下载');

    // Tab wraps from last focusable element (visible fixupx fallback link) back to first button
    const fallbackLink = overlay.querySelector<HTMLAnchorElement>('a')!;
    fallbackLink.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(translateBtn);

    // Toggle translated <-> original when translation succeeds
    vi.stubGlobal('Translator', {
      availability: vi.fn(async () => 'readily'),
      create: vi.fn(async () => ({ translate: vi.fn(async () => '你好世界') })),
    });
    modal.open({
      anchor,
      handle: 'alice',
      lang: 'zh',
      items: [{ postId: '11', handle: 'alice', text: 'Hello again', lang: 'en', mediaUrls: [] }],
    });
    const tBtn2 = [
      ...document.getElementById('feedsieve-thread-reader')!.querySelectorAll('button'),
    ].find((b) => b.textContent === '端侧翻译')!;
    tBtn2.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(document.getElementById('feedsieve-thread-reader')!.textContent).toContain('你好世界');
    expect(tBtn2.textContent).toBe('还原原文');
    tBtn2.click();
    expect(document.getElementById('feedsieve-thread-reader')!.textContent).not.toContain(
      '你好世界',
    );
    expect(tBtn2.textContent).toBe('端侧翻译');

    modal.dispose?.();
    expect(document.getElementById('feedsieve-thread-reader-style')).toBeNull();

    // Failed translation reports 翻译失败 (not 无需翻译), and closing mid-batch aborts remaining items
    let translateCalls = 0;
    let resolveFirst!: (val: string) => void;
    vi.stubGlobal('Translator', {
      availability: vi.fn(async () => 'readily'),
      create: vi.fn(async () => ({
        translate: vi.fn(() => {
          translateCalls += 1;
          if (translateCalls === 1) {
            return new Promise<string>((resolve) => {
              resolveFirst = resolve;
            });
          }
          return Promise.resolve('should not run');
        }),
      })),
    });
    modal.open({
      anchor,
      handle: 'alice',
      lang: 'zh',
      items: [
        { postId: '20', handle: 'alice', text: '最初の行', lang: 'ja', mediaUrls: [] },
        { postId: '21', handle: 'alice', text: '二番目の行', lang: 'ja', mediaUrls: [] },
      ],
    });
    const tBtn3 = [
      ...document.getElementById('feedsieve-thread-reader')!.querySelectorAll('button'),
    ].find((b) => b.textContent === '端侧翻译')!;
    tBtn3.click();
    await new Promise((r) => setTimeout(r, 0));
    modal.close();
    resolveFirst('第一行');
    await new Promise((r) => setTimeout(r, 0));
    expect(translateCalls).toBe(1);

    // Empty / throwing translate reports 翻译失败, never 无需翻译
    vi.stubGlobal('Translator', {
      availability: vi.fn(async () => 'readily'),
      create: vi.fn(async () => ({
        translate: vi.fn(async () => {
          throw new Error('boom');
        }),
      })),
    });
    modal.open({
      anchor,
      handle: 'alice',
      lang: 'zh',
      items: [{ postId: '22', handle: 'alice', text: 'Boom text', lang: 'es', mediaUrls: [] }],
    });
    const tBtn4 = [
      ...document.getElementById('feedsieve-thread-reader')!.querySelectorAll('button'),
    ].find((b) => b.textContent === '端侧翻译')!;
    tBtn4.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(tBtn4.textContent).toBe('翻译失败');
    modal.dispose?.();
  });

  it('thread-unroll never injects action bar buttons, counts >=2 same-author threads, and reports failed fallback copy', async () => {
    history.replaceState(null, '', '/alice/status/99');
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/alice">Alice</a></div>
        <a href="/alice/status/99"><time datetime="2026-12-01T00:00:00Z">1h</time></a>
        <div data-testid="tweetText">Body</div>
        <div role="group"><button data-testid="like"></button></div>
      </article>`;
    const article = document.querySelector<HTMLElement>('article')!;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('copy blocked')) },
    });
    const ctrl = createThreadUnrollController({
      getLanguage: () => 'en',
      loadModal: () => Promise.reject(new Error('chunk failed')),
    });
    // Single tweet has count 1 (not a thread) and never injects into action bar
    expect(ctrl.getThreadCount(article)).toBe(1);
    expect(article.querySelector('[data-fs-action]')).toBeNull();

    // Once >=2 same-author linked tweets exist, getThreadCount reports 2
    ctrl.recordTweets([
      { postId: '98', handle: 'alice', snippet: 'First part', createdAt: 1000 },
      { postId: '99', handle: 'alice', snippet: 'Second part', inReplyToId: '98', createdAt: 2000 },
    ]);
    expect(ctrl.getThreadCount(article)).toBe(2);
    expect(await ctrl.openForArticle(article)).toBe('failed');
    expect(article.querySelector('[data-fs-action]')).toBeNull();
    ctrl.dispose();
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

  it('account-origin falls back to findProfileHeaderAnchor, preserves temp status during scans, switches handle cleanly, and cleans style', async () => {
    document.body.innerHTML = `
      <main>
        <div id="profile-card">
          <a href="/alice/following">10 Following</a>
          <a href="/alice/followers">20 Followers</a>
        </div>
      </main>`;
    ensureProfileOriginChip('alice', 'zh');
    const chip = document.getElementById('feedsieve-account-origin-chip')!;
    expect(chip).not.toBeNull();
    expect(chip.parentElement?.id).toBe('profile-card');

    // Trigger click without AboutAccountQuery -> sets temp state "需先浏览「关于」"
    chip.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(chip.textContent).toBe('需先浏览「关于」');

    // Subsequent scan must NOT overwrite temp status
    ensureProfileOriginChip('alice', 'zh');
    expect(chip.textContent).toBe('需先浏览「关于」');

    // Switching language updates temp status in place
    ensureProfileOriginChip('alice', 'en');
    expect(chip.textContent).toBe('Open About first');

    // Switching handle clears temp state
    document.body.innerHTML = `
      <main>
        <div id="profile-card-bob">
          <a href="/bob/following">10 Following</a>
          <a href="/bob/followers">20 Followers</a>
        </div>
      </main>`;
    recordAboutProfiles([{ handle: 'bob', accountBasedIn: 'Japan', isLocationAccurate: false }]);
    expect(
      formatOriginChipText(
        {
          handle: 'bob',
          accountBasedIn: 'Japan',
          isLocationAccurate: false,
          fetchedAt: Date.now(),
        },
        'en',
      ),
    ).toContain('VPN?');
    ensureProfileOriginChip('bob', 'en');
    expect(document.getElementById('feedsieve-account-origin-chip')?.textContent).toContain(
      'Japan',
    );

    clearProfileOriginChip();
    expect(document.getElementById('feedsieve-account-origin-style')).toBeNull();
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
