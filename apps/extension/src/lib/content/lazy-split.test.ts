// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAiCheckCore } from '../ai-check/ai-check-core';
import { buildAccountNoteIndex } from '../crm/account-notes';
import { createInsightDecorations } from '../insight/decorations';
import { createLazyPostInsight } from '../insight/post-insight-loader';
import { createShareMenu, SHARE_ITEM_ATTRIBUTE } from '../insight/share-menu';
import { createTweetStatsStore } from '../insight/tweet-stats';
import { DEFAULT_SAVED_SEARCH_QUERY } from '../settings/saved-searches';
import { DEFAULT_SEARCH_ASSIST_PREFS } from '../settings/search-assist';
import { createLazyNoteEditor } from './author-notes';
import { createProfileCrm } from './profile-crm';
import { createSearchAssistTrigger } from './search-assist-trigger';

describe('content script 按需拆包轻入口', () => {
  beforeEach(() => {
    document.body.replaceChildren();
    vi.stubGlobal('browser', {
      runtime: {
        getURL: vi.fn((p: string) => `chrome-extension://ext${p}`),
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      storage: {
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
        local: { get: vi.fn(async () => ({})) },
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('search-assist-trigger 在未点击前不加载弹窗块，点击后才异步装载并打开', async () => {
    document.body.innerHTML =
      '<div data-testid="sidebarColumn"><form role="search"><label data-testid="SearchBox_Search_Input_label"><input /></label></form></div>';
    const open = vi.fn();
    let openState = false;
    const factory = vi.fn(() => ({
      ready: async () => undefined,
      open: () => {
        openState = true;
        open();
      },
      close: () => {
        openState = false;
      },
      syncLocation: () => undefined,
      syncChannels: () => undefined,
      syncBackdrop: () => undefined,
      reopenForLanguage: () => undefined,
      isOpen: () => openState,
      stop: () => {
        openState = false;
      },
    }));
    const loadDialog = vi.fn(async () => factory);

    const assist = createSearchAssistTrigger({
      getLanguage: () => 'zh',
      isEnabled: () => true,
      getPath: () => '/home',
      getSearch: () => '',
      loadPrefs: async () => ({ ...DEFAULT_SEARCH_ASSIST_PREFS }),
      savePrefs: async () => undefined,
      loadDialog,
    });

    expect(assist.mounted()).toBe(true);
    expect(loadDialog).not.toHaveBeenCalled();

    document.querySelector<HTMLButtonElement>('.fs-search-trigger')!.click();
    await new Promise((r) => setTimeout(r, 0));

    expect(loadDialog).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
    expect(assist.isOpen()).toBe(true);
    assist.stop();
  });

  it('右侧栏常驻频道渲染与一键切换绝不加载重弹窗块，仅点「+」时按需加载', async () => {
    document.body.innerHTML = [
      '<div data-testid="sidebarColumn">',
      '  <div id="stack">',
      '    <div style="position: fixed"><form role="search"><label data-testid="SearchBox_Search_Input_label"><input /></label></form></div>',
      '    <section role="region" id="trends"><h2>有什么新鲜事</h2></section>',
      '  </div>',
      '</div>',
    ].join('');
    const opened: string[] = [];
    const open = vi.fn();
    let openState = false;
    const factory = vi.fn(() => ({
      ready: async () => undefined,
      open: () => {
        openState = true;
        open();
      },
      close: () => {
        openState = false;
      },
      syncLocation: () => undefined,
      syncChannels: () => undefined,
      syncBackdrop: () => undefined,
      reopenForLanguage: () => undefined,
      isOpen: () => openState,
      stop: () => {
        openState = false;
      },
    }));
    const loadDialog = vi.fn(async () => factory);

    const assist = createSearchAssistTrigger({
      getLanguage: () => 'zh',
      isEnabled: () => true,
      getPath: () => '/home',
      getSearch: () => '',
      openUrl: (url) => opened.push(url),
      loadPrefs: async () => ({ ...DEFAULT_SEARCH_ASSIST_PREFS }),
      savePrefs: async () => undefined,
      channelsStore: {
        load: async () => [
          {
            id: 'ch-1',
            name: '中文 AI 高赞',
            color: 'blue',
            query: {
              ...DEFAULT_SAVED_SEARCH_QUERY,
              allWords: 'AI Agent',
              language: 'zh',
              timeRange: '7d',
            },
            createdAt: 1,
            updatedAt: 1,
          },
        ],
        subscribe: () => () => undefined,
      },
      loadDialog,
    });

    await new Promise((r) => setTimeout(r, 0));
    expect(assist.channelsMounted()).toBe(true);
    expect(loadDialog).not.toHaveBeenCalled();

    const chip = document.querySelector<HTMLAnchorElement>('.fs-ch-chip');
    expect(chip).not.toBeNull();
    chip!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    expect(opened).toHaveLength(1);
    expect(opened[0]).toContain('within_time%3A7d');
    expect(loadDialog).not.toHaveBeenCalled();

    document.querySelector<HTMLButtonElement>('.fs-ch-add')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(loadDialog).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
    assist.stop();
  });

  it('ai-check-core 在仅渲染回复入口/主页 Tab 时不加载重型检测面板，触发后按需装配', async () => {
    const openFromTab = vi.fn();
    const factory = vi.fn(() => ({
      openFromTab,
      showKnown: vi.fn(),
      startFromPanel: vi.fn(),
      run: vi.fn(async () => undefined),
      onApiTweets: vi.fn(),
      tick: vi.fn(),
      hasPendingFor: () => false,
      closePanel: vi.fn(),
      stop: vi.fn(),
    }));
    const loadRunner = vi.fn(async () => factory);

    history.replaceState(null, '', '/target_user');
    document.body.innerHTML = [
      '<div data-testid="primaryColumn">',
      '  <div role="tablist">',
      '    <div role="presentation"><a role="tab" href="/target_user" aria-selected="true"><span>帖子</span></a></div>',
      '    <div role="presentation"><a role="tab" href="/target_user/with_replies" aria-selected="false"><span>回复</span></a></div>',
      '  </div>',
      '</div>',
    ].join('');

    const core = createAiCheckCore({
      getLanguage: () => 'zh',
      getSelfHandle: () => null,
      isEnabled: () => true,
      send: async () => ({ remote: null, mine: null, myVote: null }),
      loadRunner,
    });
    core.start();

    const aiTab = document.querySelector<HTMLElement>('[data-fs-ai-tab="target_user"]');
    expect(aiTab).not.toBeNull();
    expect(loadRunner).not.toHaveBeenCalled();

    aiTab!.click();
    await new Promise((r) => setTimeout(r, 0));

    expect(loadRunner).toHaveBeenCalledTimes(1);
    expect(openFromTab).toHaveBeenCalledWith('target_user');
    core.stop();
  });

  it('share-menu 在仅展开分享菜单时不加载 lazy-tweet-card 块，点击「生成推文卡片图」才按需加载', async () => {
    const open = vi.fn(async () => new Blob(['png'], { type: 'image/png' }));
    const loadTweetCard = vi.fn(async () => () => ({
      open,
      setClipboardOutcome: vi.fn(),
      close: vi.fn(),
      dispose: vi.fn(),
    }));

    document.body.innerHTML = [
      '<article data-testid="tweet">',
      '  <div data-testid="User-Name"><a href="/alice">Alice</a></div>',
      '  <a href="/alice/status/1850000000000000001"><time datetime="2026-11-23T08:00:00.000Z">1h</time></a>',
      '  <div data-testid="tweetText">懒加载分包验证</div>',
      '  <div role="group"><button aria-label="分享帖子" class="share"></button></div>',
      '</article>',
      '<div data-testid="Dropdown">',
      '  <div role="menuitem"><div><svg></svg></div><span>复制链接</span></div>',
      '</div>',
    ].join('');

    const menu = createShareMenu({
      getLanguage: () => 'zh',
      loadTweetCard,
    });
    const dropdown = document.querySelector('[data-testid="Dropdown"]')!;
    const article = document.querySelector('article')!;
    menu.inject(dropdown, article);

    expect(loadTweetCard).not.toHaveBeenCalled();

    const cardItem = [...dropdown.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)].find(
      (node) => node.textContent?.trim() === '生成推文卡片图',
    );
    expect(cardItem).toBeDefined();
    cardItem!.click();
    await new Promise((r) => setTimeout(r, 0));

    expect(loadTweetCard).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
    menu.dispose();
  });

  it('profile-crm 渲染备注入口时不加载 lazy-note-editor，点击「+ 记备注」后才按需装载', async () => {
    document.body.innerHTML = [
      '<div data-testid="primaryColumn">',
      '  <div data-testid="UserName"><span>Alice</span><span>@alice</span></div>',
      '  <div data-testid="UserProfileHeader_Items"><span>Joined 2021</span></div>',
      '</div>',
    ].join('');

    const open = vi.fn(async () => undefined);
    const loadFactory = vi.fn(async () => () => ({
      open,
      close: vi.fn(),
      isOpen: () => true,
      dispose: vi.fn(),
    }));
    const lazyEditor = createLazyNoteEditor({
      getLanguage: () => 'zh',
      loadFactory,
    });
    const crm = createProfileCrm({
      getLanguage: () => 'zh',
      isEnabled: () => true,
      getSelfHandle: () => 'me',
      getNoteIndex: () => buildAccountNoteIndex({ notes: {}, tags: {} }),
      requestInteraction: async () => null,
      onEditRequest: (req) => {
        void lazyEditor.open(req);
      },
      getPath: () => '/alice',
    });

    crm.tick();
    expect(document.querySelector('.fs-profile-crm')).not.toBeNull();
    expect(loadFactory).not.toHaveBeenCalled();

    document.querySelector<HTMLButtonElement>('.fs-crm-note-btn')!.click();
    await new Promise((r) => setTimeout(r, 0));

    expect(loadFactory).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
    crm.stop();
    lazyEditor.dispose();
  });

  it('推文装饰渲染数据入口时不加载 lazy-post-insight，点击后才按需装载并打开', async () => {
    const store = createTweetStatsStore();
    const now = Date.UTC(2026, 11, 14, 12);
    store.recordTweet(
      { postId: '999', handle: 'alice', createdAt: now - 72 * 3600_000, views: 3_000 },
      now,
    );
    document.body.innerHTML = [
      '<article data-testid="tweet">',
      '  <div class="header">',
      '    <div data-testid="User-Name"><a href="/alice">@alice</a><a href="/alice/status/999">3d</a></div>',
      '    <div class="top-right"><div><button>grok</button></div><div><button data-testid="caret">…</button></div></div>',
      '  </div>',
      '  <div data-testid="tweetText">hello</div>',
      '  <div role="group"><button data-testid="like">like</button></div>',
      '</article>',
    ].join('');

    const open = vi.fn();
    let isOpen = false;
    const loadFactory = vi.fn(async () => () => ({
      open: () => {
        isOpen = true;
        open();
      },
      refresh: vi.fn(),
      close: () => {
        isOpen = false;
      },
      isOpen: () => isOpen,
      openPostId: () => (isOpen ? '999' : null),
      dispose: vi.fn(),
    }));
    const lazyPost = createLazyPostInsight({
      getLanguage: () => 'zh',
      getSnapshot: (postId) => {
        const insight = store.insight(postId, now);
        return insight ? { insight, isSelf: false } : null;
      },
      getAuthor: (h) => store.author(h),
      loadFactory,
    });
    const decorations = createInsightDecorations({
      store,
      getLanguage: () => 'zh',
      now: () => now,
      onOpenPostInsight: (req) => {
        void lazyPost.open(req);
      },
    });
    decorations.listenHover();
    decorations.refreshAll();

    const trigger = document.querySelector<HTMLButtonElement>('.fs-insight-trigger');
    expect(trigger).not.toBeNull();
    expect(loadFactory).not.toHaveBeenCalled();

    trigger!.click();
    await new Promise((r) => setTimeout(r, 0));

    expect(loadFactory).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
    expect(lazyPost.isOpen()).toBe(true);
    decorations.dispose();
    lazyPost.dispose();
  });
});
