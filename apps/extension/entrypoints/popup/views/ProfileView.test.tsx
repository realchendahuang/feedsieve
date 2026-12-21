import { analyzeProfile } from '@feedsieve/metrics';
// @vitest-environment happy-dom
// 主页洞察：跟随标签页、账号卡与基线、排序筛选、搜高赞帖、导出。
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asCatalogEntry,
  asProfileLeaderboard,
  filterAndSortCreators,
  googleSearchUrl,
  handleFromUrl,
  isProfileUrl,
  outliersMarkdown,
  postsCsv,
  profileReportMarkdown,
  remoteProfileToCatalogEntry,
} from './profile-model';
import ProfileView from './ProfileView';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();

const mounted: Array<{ unmount: () => void }> = [];
let tabUrl: string;
let entry: unknown;
let localCreators: unknown[];
let fetchMock: ReturnType<typeof vi.fn>;
let tabsCreate: ReturnType<typeof vi.fn>;
let updatedListeners: Array<
  (id: number, change: { url?: string }, tab: { active?: boolean }) => void
>;
let clipboard: string | null;
let sessionStored: Record<string, unknown>;
let localStored: Record<string, unknown>;
let storageListeners: Array<
  (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, area: string) => void
>;
/** 面板注册的 runtime 消息监听：补全的状态广播靠它们送达。 */
let runtimeListeners: Array<(message: unknown) => void>;

function post(id: string, views: number, extra: Record<string, unknown> = {}) {
  return {
    postId: id,
    createdAt: NOW - 3 * DAY,
    views,
    likes: Math.round(views / 100),
    bookmarks: Math.round(views / 1_000),
    replies: 3,
    kind: 'original',
    media: 'none',
    snippet: `帖子 ${id}`,
    firstSeenAt: NOW,
    updatedAt: NOW,
    ...extra,
  };
}

function catalog(posts: ReturnType<typeof post>[]) {
  return {
    account: {
      handle: 'alice',
      displayName: 'Alice',
      followers: 32_000,
      followingCount: 1_600,
      tweets: 8_200,
      createdAt: NOW - 6.5 * 365 * DAY,
    },
    posts: Object.fromEntries(posts.map((p) => [p.postId, p])),
    firstVisitAt: NOW - 10 * DAY,
    lastVisitAt: NOW,
  };
}

/** 12 条普通帖子（浏览 1 万左右）+ 一条 8 倍的爆款 + 一条回复。 */
function typical() {
  return catalog([
    ...Array.from({ length: 12 }, (_, i) =>
      post(`18500000000000001${String(i).padStart(2, '0')}`, 10_000 + i * 100),
    ),
    post('1850000000000000900', 82_000, { bookmarks: 4_000 }),
    post('1850000000000000901', 500_000, { kind: 'reply' }),
  ]);
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  document.body.replaceChildren();
  tabUrl = 'https://x.com/alice';
  entry = typical();
  localCreators = [];
  clipboard = null;
  updatedListeners = [];
  runtimeListeners = [];
  sessionStored = {};
  localStored = {};
  storageListeners = [];
  tabsCreate = vi.fn().mockResolvedValue({ id: 9 });
  fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/v1/profile-leaderboard')) {
      return new Response(
        JSON.stringify({ generated_at: NOW, window_days: 90, min_sample: 10, creators: [] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('browser', {
    storage: {
      session: {
        get: vi.fn(async () => ({ ...sessionStored })),
        set: vi.fn(async (items: Record<string, unknown>) => Object.assign(sessionStored, items)),
      },
      local: {
        get: vi.fn(async () => ({ ...localStored })),
        set: vi.fn(async (items: Record<string, unknown>) => {
          const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
          for (const [k, v] of Object.entries(items)) {
            changes[k] = { oldValue: localStored[k], newValue: v };
          }
          Object.assign(localStored, items);
          for (const fn of storageListeners) fn(changes, 'local');
        }),
      },
      onChanged: {
        addListener: (fn: (typeof storageListeners)[number]) => storageListeners.push(fn),
        removeListener: (fn: (typeof storageListeners)[number]) => {
          storageListeners = storageListeners.filter((item) => item !== fn);
        },
      },
    },
    tabs: {
      query: vi.fn(async () => [{ id: 3, index: 4, active: true, url: tabUrl }]),
      create: tabsCreate,
      onActivated: { addListener: vi.fn(), removeListener: vi.fn() },
      onUpdated: {
        addListener: (fn: (typeof updatedListeners)[number]) => updatedListeners.push(fn),
        removeListener: vi.fn(),
      },
    },
    runtime: {
      sendMessage: vi.fn(async (message: { type: string; handle?: string }) =>
        message.type === 'feedsieve:profile-get' && message.handle === 'alice'
          ? entry
          : message.type === 'feedsieve:profile-list'
            ? localCreators
            : message.type === 'feedsieve:profile-fill'
              ? { ok: true, added: 3, stopped: 'limit' }
              : null,
      ),
      onMessage: {
        addListener: (fn: (typeof runtimeListeners)[number]) => runtimeListeners.push(fn),
        removeListener: vi.fn(),
      },
    },
  });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn(async (text: string) => void (clipboard = text)) },
  });
});

afterEach(() => {
  for (const root of mounted.splice(0)) act(() => root.unmount());
});

async function render(options: { fillStatus?: unknown } = {}) {
  const el = document.createElement('div');
  el.className = 'popup-content';
  document.body.append(el);
  const root = ReactDOM.createRoot(el);
  mounted.push(root);
  const notify = vi.fn();
  const sendToXPage = vi.fn(async (message: { type: string }): Promise<unknown> =>
    // 面板打开时会先对账一次补全状态；默认没有在跑的轮次
    message.type === 'feedsieve:profile-fill-status'
      ? (options.fillStatus ?? null)
      : { ok: true, added: 3, stopped: 'limit' },
  );
  await act(async () => {
    root.render(
      React.createElement(ProfileView, {
        language: 'zh' as const,
        notify,
        sendToXPage,
      }),
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return { el, root, notify, sendToXPage };
}

const texts = (el: HTMLElement) =>
  [...el.querySelectorAll('.profile-post .post-text')].map((node) => node.textContent);

describe('ProfileView', () => {
  it('starts scrolling fill from the tool row when asked', async () => {
    const base = typical();
    entry = base;
    const { el, notify, sendToXPage } = await render();
    // 模拟滚动后本地库多了 3 条（引用/转推里别人的帖子不算）
    entry = {
      ...base,
      posts: {
        ...base.posts,
        ...Object.fromEntries(
          Array.from({ length: 3 }, (_, i) => {
            const extra = post(`18500000000000019${i}`, 9_000);
            return [extra.postId, extra];
          }),
        ),
      },
    };
    const button = el.querySelector<HTMLButtonElement>('button[aria-label="补全这个博主"]');
    expect(button).toBeTruthy();
    await act(async () => {
      button!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(sendToXPage).toHaveBeenCalledWith({
      type: 'feedsieve:profile-fill',
      handle: 'alice',
    });
    expect(notify).toHaveBeenCalledWith('补全了 3 条');
  });

  it('says how long to wait when the same profile was just completed', async () => {
    const { el, notify, sendToXPage } = await render();
    sendToXPage.mockResolvedValueOnce({
      ok: false,
      added: 0,
      stopped: 'cooldown',
      retryAfterMs: 120_000,
    });
    await act(async () => {
      el.querySelector<HTMLButtonElement>('button[aria-label="补全这个博主"]')!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(notify).toHaveBeenCalledWith('刚补过，2 分钟后再试');
  });

  it('does not claim there was nothing to load when stopped by hand', async () => {
    const { el, notify, sendToXPage } = await render();
    sendToXPage.mockResolvedValueOnce({ ok: true, added: 0, stopped: 'user' });
    await act(async () => {
      el.querySelector<HTMLButtonElement>('button[aria-label="补全这个博主"]')!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(notify).toHaveBeenCalledWith('已停止补全');
  });

  it('recovers the stop button when the panel reopens during a running fill', async () => {
    const { el, sendToXPage } = await render({
      fillStatus: { running: true, handle: 'alice', added: 6, last: null },
    });
    const stop = el.querySelector<HTMLButtonElement>('button[aria-label="停止补全"]');
    expect(stop).not.toBeNull();
    await act(async () => {
      stop!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(sendToXPage).toHaveBeenCalledWith({ type: 'feedsieve:profile-fill-stop' });
  });

  it('reports the outcome of a fill that finished after the panel reopened', async () => {
    const { el, notify } = await render({
      fillStatus: { running: true, handle: 'alice', added: 6, last: null },
    });
    expect(el.querySelector('button[aria-label="停止补全"]')).not.toBeNull();
    // 面板开着时这一轮滚到底了：内容脚本广播结束 + 上一轮结果
    await act(async () => {
      for (const listener of runtimeListeners) {
        listener({
          type: 'feedsieve:profile-fill-updated',
          status: {
            running: false,
            handle: 'alice',
            added: 6,
            last: { ok: true, added: 6, stopped: 'stagnant' },
          },
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(el.querySelector('button[aria-label="停止补全"]')).toBeNull();
    expect(notify).toHaveBeenCalledWith('补全了 6 条');
  });

  it('shows the account, the baseline and outliers first', async () => {
    const { el } = await render();
    expect(el.querySelector('.profile-card .post-name')?.textContent).toBe('Alice');
    expect(el.querySelector('.profile-card .post-meta')?.textContent).toBe('注册 6 年');
    const kpis = [...el.querySelectorAll('.kpi-card dd')].map((n) => n.textContent);
    // 中位浏览 10600、爆款率（13 条里 1 条）、已收 14 条
    expect(kpis).toEqual(['1万', '8%', '14条']);
    // 账号资料一行写完；量级是文字标签，不再重复粉丝数
    expect(el.querySelector('.profile-stats')?.textContent).toBe(
      '3.2万 粉丝1600 关注关注比 0.058200 发帖',
    );
    expect(el.querySelector('.profile-card .tier-tag')?.textContent).toBe('达人');
    // 默认按倍数，回复默认不显示
    expect(texts(el)[0]).toBe('帖子 1850000000000000900');
    expect(texts(el)).not.toContain('帖子 1850000000000000901');
    const first = el.querySelector('.profile-post .multiple-tag')!;
    expect(first.textContent).toBe('7.7×');
    expect(first.classList.contains('is-outlier')).toBe(true);
  });

  async function chooseToneSelect(
    container: ParentNode,
    ariaLabel: string,
    optionLabel: string,
  ): Promise<void> {
    const trigger = container.querySelector<HTMLButtonElement>(
      `[data-slot="select-trigger"][aria-label="${ariaLabel}"]`,
    );
    if (!trigger) throw new Error(`select trigger not found: ${ariaLabel}`);
    await act(async () => {
      trigger.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    const item = [...document.querySelectorAll<HTMLElement>('[data-slot="select-item"]')].find(
      (el) => el.textContent?.trim() === optionLabel,
    );
    if (!item) throw new Error(`select option not found: ${optionLabel}`);
    await act(async () => {
      item.click();
      await new Promise((r) => setTimeout(r, 0));
    });
  }

  it('sorts, includes replies on request and remembers the choices', async () => {
    const { el } = await render();
    await chooseToneSelect(el, '排序', '最新');
    expect(browser.storage.local.set).toHaveBeenCalledWith({ profileSortV1: 'recent' });
    const chip = [...el.querySelectorAll<HTMLButtonElement>('.chip')].find(
      (b) => b.textContent === '含回复',
    )!;
    await act(async () => chip.click());
    expect(texts(el)).toContain('帖子 1850000000000000901');
    expect(el.querySelector('.kind-tag')?.textContent).toBe('回复');
  });

  it('follows the active tab, and keeps the last creator on other pages', async () => {
    const { el } = await render();
    entry = { ...catalog([]), account: { handle: 'bob' } };
    // 收到地址变化时面板重新查本窗口的激活标签页，所以先改激活标签页的地址再发事件
    const navigate = async (url: string) => {
      tabUrl = url;
      await act(async () => {
        for (const listener of updatedListeners) listener(3, { url }, { active: true });
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    };
    await navigate('https://x.com/alice/status/1');
    // 帖子详情页：还是 alice
    expect(el.querySelector('.profile-card .post-name')?.textContent).toBe('Alice');
    await navigate('https://x.com/bob');
    // bob 还没有帖子库
    expect(el.textContent).toContain('往下滚动主页');
  });

  it('opens an X search for their most-liked posts', async () => {
    const { el } = await render();
    const button = el.querySelector<HTMLButtonElement>('button[aria-label="在 X 搜高赞帖"]')!;
    await act(async () => button.click());
    const url = new URL(tabsCreate.mock.calls[0]![0].url as string);
    expect(url.pathname).toBe('/search');
    // 中位点赞约 106 → 5 倍取整 500
    expect(url.searchParams.get('q')).toBe('from:alice min_faves:500');
    expect(tabsCreate.mock.calls[0]![0]).toMatchObject({ active: true, index: 5 });
  });

  it('copies the top outliers as Markdown for AI', async () => {
    const { el, notify } = await render();
    const button = el.querySelector<HTMLButtonElement>('button[aria-label="复制 Top 20 给 AI"]')!;
    await act(async () => button.click());
    expect(clipboard).toContain('# @alice 的爆款帖');
    expect(clipboard).toContain('## 1. 7.7×');
    expect(clipboard).toContain('https://x.com/alice/status/1850000000000000900');
    // 回复不进 Top
    expect(clipboard).not.toContain('1850000000000000901');
    expect(notify).toHaveBeenCalledWith('已复制');
  });

  it('explains the multiple on hover', async () => {
    const { el } = await render();
    const badge = el.querySelector<HTMLElement>('.profile-post .multiple-tag')!;
    await act(async () => {
      badge.focus();
      await new Promise((r) => setTimeout(r, 200));
    });
    const tip = document.querySelector('[data-slot="tooltip-content"]')!;
    expect(tip.textContent).toBe('浏览 8.2万，是中位浏览 1万 的 7.7 倍\n3 倍以上算爆款');
  });

  it('searches their posts on Google with keywords and a date range', async () => {
    const { el } = await render();
    await act(async () =>
      el.querySelector<HTMLButtonElement>('button[aria-label="用 Google 搜他的帖子"]')!.click(),
    );
    const form = el.querySelector<HTMLFormElement>('.google-search')!;
    const input = form.querySelector('input')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'Claude 插件');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await chooseToneSelect(form, '时间范围', '一年内');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const url = new URL(tabsCreate.mock.calls[0]![0].url as string);
    expect(url.hostname).toBe('www.google.com');
    expect(url.searchParams.get('q')).toBe(
      '(site:x.com/alice/status OR site:twitter.com/alice/status) Claude 插件',
    );
    expect(url.searchParams.get('tbs')).toBe('qdr:y');
    expect(el.querySelector('.google-search')).toBeNull();
  });

  it('keeps the tool row to icons when nothing is collected yet', async () => {
    entry = catalog([]);
    const { el } = await render();
    expect(el.textContent).toContain('往下滚动主页');
    const labels = [...el.querySelectorAll('.profile-tools button')].map((b) =>
      b.getAttribute('aria-label'),
    );
    // 没数据时更需要「补全」：滚动加载是这里唯一的自救入口；设置统一收敛到顶栏唯一齿轮
    expect(labels).toEqual(['补全这个博主', '在 X 搜高赞帖', '用 Google 搜他的帖子']);
    // 没有赤裸裸的大按钮
    expect(el.querySelector('.secondary-button')).toBeNull();
  });

  it('does not render a duplicate settings gear inside profile tools', async () => {
    const { el } = await render();
    expect(el.querySelector('button[aria-label="博主设置"]')).toBeNull();
  });

  it('asks to open a profile when the tab is not one', async () => {
    tabUrl = 'https://x.com/home';
    const { el } = await render();
    expect(el.textContent).toContain('打开一个博主的主页');
  });

  it('主板「主页人气行」默认关闭时在阅人面板给出轻量一键开启开关，打开后持久化并自动收起', async () => {
    const { el, notify } = await render();
    const toggle = el.querySelector<HTMLInputElement>(
      '.profile-line-prompt input[type="checkbox"]',
    );
    expect(toggle).not.toBeNull();
    expect(toggle?.checked).toBe(false);

    await act(async () => {
      toggle!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(browser.storage.local.set).toHaveBeenCalledWith({ profileLine: true });
    expect(notify).toHaveBeenCalledWith('已开启主页人气行');
    expect(el.querySelector('.profile-line-prompt')).toBeNull();
  });
});

describe('profile-model', () => {
  it('builds a Google site search and tells profile pages apart', () => {
    expect(googleSearchUrl('alice', '  ', 'any')).toBe(
      'https://www.google.com/search?q=%28site%3Ax.com%2Falice%2Fstatus+OR+site%3Atwitter.com%2Falice%2Fstatus%29',
    );
    expect(isProfileUrl('https://x.com/alice')).toBe(true);
    expect(isProfileUrl('https://x.com/search?q=from%3Aalice')).toBe(false);
    expect(isProfileUrl('https://x.com/home')).toBe(false);
  });

  it('finds the creator from profile and from:handle search urls', () => {
    expect(handleFromUrl('https://x.com/Alice/with_replies')).toBe('alice');
    expect(handleFromUrl('https://x.com/search?q=from%3AAlice%20min_faves%3A500&f=top')).toBe(
      'alice',
    );
    expect(handleFromUrl('https://x.com/search?q=hello')).toBeNull();
    expect(handleFromUrl('https://x.com/alice/status/1')).toBeNull();
    expect(handleFromUrl('https://evil.example/alice')).toBeNull();
    expect(handleFromUrl(undefined)).toBeNull();
  });

  it('rejects a catalog for a different creator and drops bad posts', () => {
    expect(asCatalogEntry(typical(), 'bob')).toBeNull();
    const cleaned = asCatalogEntry(
      { ...catalog([post('1', 10), { ...post('x', 10), postId: 'evil' }]) },
      'alice',
    )!;
    expect(Object.keys(cleaned.posts)).toEqual(['1']);
  });

  it('escapes CSV cells and neutralises formulas', () => {
    const data = catalog([
      post('1', 10, { snippet: '=HYPERLINK("http://evil")' }),
      post('2', 20, { snippet: 'a,"b"\nc' }),
    ]);
    const clean = asCatalogEntry(data, 'alice')!;
    const posts = Object.values(clean.posts);
    const csv = postsCsv('alice', posts, analyzeProfile(posts, NOW));
    expect(csv.startsWith('\uFEFFpost_id,url,')).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(csv).toContain('"a,""b""\nc"');
  });

  it('validates leaderboard payloads, filters/sorts creators, converts remote previews, and exports Markdown reports', () => {
    const board = asProfileLeaderboard({
      generated_at: NOW,
      window_days: 90,
      min_sample: 10,
      creators: [
        {
          handle: 'Alpha',
          displayName: 'Alpha',
          followers: 5_000,
          lang: 'zh',
          sample: 15,
          medianViews: 20_000,
          medianLikes: 400,
          outlierRate: 0.2,
          breakout: 4.0,
          saveRate: 0.04,
        },
        {
          handle: 'Beta',
          displayName: 'Beta',
          followers: 50_000,
          lang: 'en',
          sample: 20,
          medianViews: 60_000,
          medianLikes: 800,
          outlierRate: 0.1,
          breakout: 1.2,
          saveRate: 0.01,
        },
        { handle: 'bad handle!' },
      ],
    })!;
    expect(board.creators).toHaveLength(2);
    expect(
      filterAndSortCreators(board.creators, { sort: 'breakout', lang: 'all' }).map((c) => c.handle),
    ).toEqual(['alpha', 'beta']);
    expect(
      filterAndSortCreators(board.creators, { sort: 'medianViews', lang: 'zh' }).map(
        (c) => c.handle,
      ),
    ).toEqual(['alpha']);

    const preview = remoteProfileToCatalogEntry(
      'alpha',
      [
        {
          handle: 'alpha',
          account: { display_name: 'Alpha', followers: 5_000, updated_at: NOW },
          posts: [
            {
              post_id: '1850000000000009001',
              created_at: NOW - 3 * DAY,
              updated_at: NOW,
              kind: 'original',
              views: 25_000,
              likes: 500,
              bookmarks: 120,
              snippet: '干货总结',
            },
          ],
          cursor: `${NOW}_1`,
          complete: true,
        },
      ],
      NOW,
    )!;
    expect(preview.account.displayName).toBe('Alpha');
    expect(Object.keys(preview.posts)).toEqual(['1850000000000009001']);

    const posts = Object.values(preview.posts);
    const md = profileReportMarkdown(
      preview,
      analyzeProfile(posts, NOW),
      posts,
      {
        title: (name, h) => `# ${name} (@${h})`,
        exportedAt: (d) => `Date: ${d}`,
        profileSection: 'Overview',
        followers: 'Followers',
        following: 'Following',
        postsCount: 'Posts',
        medianViews: 'Median',
        outlierRate: 'Outliers',
        collected: 'Collected',
        formatsSection: 'Formats',
        formatNames: { text: 'Text', photo: 'Photo', video: 'Video', quote: 'Quote' },
        postsSection: (n) => `Posts (${n})`,
        item: (r, m, v) => `## ${r}. ${m} · ${v}`,
      },
      { now: NOW, formatNumber: String },
    );
    expect(md).toContain('# Alpha (@alpha)');
    expect(md).toContain('Followers: 5000');
    expect(md).toContain('干货总结');
  });

  it('writes a header and an empty list when there are no outliers yet', () => {
    const md = outliersMarkdown(
      'alice',
      [],
      analyzeProfile([], NOW),
      {
        header: (h) => `# ${h}`,
        meta: () => 'meta',
        ask: 'ask',
        item: () => 'item',
      },
      { now: NOW, formatNumber: String },
    );
    expect(md).toBe('# alice\n\nask\n');
  });

  it('restores the list position after the view is unmounted', async () => {
    entry = catalog(
      Array.from({ length: 40 }, (_, i) =>
        post(`1850000000000002${String(i).padStart(2, '0')}`, 10_000 + i * 100),
      ),
    );
    const first = await render();
    first.el.scrollTop = 640;
    await act(async () => {
      first.el.dispatchEvent(new Event('scroll'));
    });
    // 立刻切走：此时 DOM 已经换掉、scrollTop 归零，保存要靠滚动时记下的值
    await act(async () => first.root.unmount());
    first.el.remove();

    const second = await render();
    expect(second.el.scrollTop).toBe(640);
    expect(sessionStored.profilePositionV1).toMatchObject({
      key: 'alice|multiple|all|false',
      top: 640,
      count: 20,
    });
  });

  it('shows conversations & private note bar even when catalog entry is null, saves notes, and lists them on empty view', async () => {
    entry = null;
    localStored.xSelfHandleV1 = 'me_user';
    const { el, notify } = await render();

    // 即使还没采集到帖子，也展示 @alice 顶栏和关系备注条
    expect(el.textContent).toContain('@alice');
    const convBtn = [...el.querySelectorAll<HTMLButtonElement>('.crm-chip-btn')].find((btn) =>
      btn.textContent?.includes('历史对话'),
    );
    expect(convBtn).toBeDefined();
    await act(async () => {
      convBtn!.click();
    });
    expect(tabsCreate).toHaveBeenCalledTimes(1);
    const convUrl = new URL(tabsCreate.mock.calls[0]![0].url as string);
    expect(convUrl.pathname).toBe('/search');
    expect(convUrl.searchParams.get('f')).toBe('live');
    expect(convUrl.searchParams.get('q')).toBe(
      '(from:me_user to:alice) OR (from:alice to:me_user)',
    );

    // 打开内联备注编辑器并保存一条备注
    const noteTrigger = el.querySelector<HTMLButtonElement>('.crm-note-trigger')!;
    await act(async () => {
      noteTrigger.click();
    });
    const aliasInput = el.querySelector<HTMLInputElement>('.crm-editor input[type="text"]')!;
    const noteArea = el.querySelector<HTMLTextAreaElement>('.crm-editor textarea')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(aliasInput, '王总·出海');
      aliasInput.dispatchEvent(new Event('input', { bubbles: true }));
      const taSetter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!;
      taSetter.call(noteArea, '深圳见过一面');
      noteArea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const saveBtn = el.querySelector<HTMLButtonElement>('.crm-editor .primary-button')!;
    await act(async () => {
      saveBtn.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(notify).toHaveBeenCalledWith('备注已保存');
    expect(el.querySelector('.crm-note-trigger')?.textContent).toContain('王总·出海');

    // 切到非主页空态：下方自动展示「全部备注」可检索目录
    tabUrl = 'https://x.com/home';
    const emptyView = await render();
    expect(emptyView.el.textContent).toContain('全部备注');
    expect(emptyView.el.textContent).toContain('王总·出海');
    expect(emptyView.el.textContent).toContain('深圳见过一面');
  });

  it('shows the global creator leaderboard on non-profile pages, opens remote preview on click, and navigates back', async () => {
    tabUrl = 'https://x.com/home';
    fetchMock.mockImplementation(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/v1/profile-leaderboard')) {
        return new Response(
          JSON.stringify({
            generated_at: NOW,
            window_days: 90,
            min_sample: 10,
            creators: [
              {
                handle: 'dave',
                displayName: 'Dave',
                verified: true,
                followers: 8_000,
                lang: 'zh',
                sample: 24,
                medianViews: 28_000,
                medianLikes: 520,
                outlierRate: 0.25,
                breakout: 3.5,
                saveRate: 0.032,
                lastPostAt: NOW - 2 * DAY,
              },
              {
                handle: 'erin',
                displayName: 'Erin',
                followers: 120_000,
                lang: 'en',
                sample: 30,
                medianViews: 90_000,
                medianLikes: 1_200,
                outlierRate: 0.1,
                breakout: 0.75,
                saveRate: 0.015,
                lastPostAt: NOW - 2 * DAY,
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/v1/profiles/dave')) {
        return new Response(
          JSON.stringify({
            handle: 'dave',
            account: {
              display_name: 'Dave',
              verified: true,
              followers: 8_000,
              following_count: 200,
              tweets: 1_200,
              updated_at: NOW,
            },
            posts: Array.from({ length: 12 }, (_, i) => ({
              post_id: `1850000000000003${String(i).padStart(2, '0')}`,
              created_at: NOW - (3 + i) * DAY,
              updated_at: NOW,
              kind: 'original',
              media: 'none',
              snippet: `Dave 帖子 ${i}`,
              views: i === 0 ? 120_000 : 28_000,
              likes: i === 0 ? 2_400 : 520,
              bookmarks: i === 0 ? 900 : 200,
            })),
            cursor: `${NOW}_1`,
            complete: true,
            generated_at: NOW,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(null, { status: 404 });
    });

    const { el } = await render();
    // 默认按中位浏览排，Erin (9万) 在前、Dave (2.8万) 在后
    const names = [...el.querySelectorAll('.creator-item .post-name')].map((n) => n.textContent);
    expect(names).toEqual(['Erin', 'Dave']);

    // 切「仅中文」只保留 Dave
    const zhBtn = [...el.querySelectorAll<HTMLButtonElement>('.chip')].find(
      (b) => b.textContent === '仅中文',
    )!;
    await act(async () => {
      zhBtn.click();
    });
    expect([...el.querySelectorAll('.creator-item .post-name')].map((n) => n.textContent)).toEqual([
      'Dave',
    ]);

    // 点击 Dave：直接在侧边栏拉取服务端只读预览并展示他的洞察与导出菜单
    const daveRow = el.querySelector<HTMLButtonElement>('.creator-item')!;
    await act(async () => {
      daveRow.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(el.querySelector('.profile-card .post-name')?.textContent).toBe('Dave');
    expect(el.querySelector('.profile-open-x-btn')?.textContent).toContain('打开主页');
    expect(el.textContent).toContain('Dave 帖子 0');

    // 点导出图标展开 CSV / Markdown 菜单
    const exportBtn = el.querySelector<HTMLButtonElement>('button[aria-label="导出"]')!;
    await act(async () => {
      exportBtn.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    const menuItems = [...document.querySelectorAll('[data-slot="dropdown-menu-item"]')].map((n) =>
      n.textContent?.trim(),
    );
    expect(menuItems).toEqual(['导出 CSV', '导出 Markdown']);

    // 点「榜单」返回排行榜
    const backBtn = el.querySelector<HTMLButtonElement>('.profile-back-btn')!;
    await act(async () => {
      backBtn.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(el.querySelector('.creator-board')).not.toBeNull();
  });

  it('shows a dedicated hint and retry button when the global creator leaderboard is unavailable', async () => {
    tabUrl = 'https://x.com/home';
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    const { el } = await render();
    expect(el.textContent).toContain('全站博主榜暂时不可用');
    const helpBtn = el.querySelector<HTMLButtonElement>('.empty-state .help-icon')!;
    await act(async () => {
      helpBtn.focus();
      await new Promise((r) => setTimeout(r, 200));
    });
    expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).toContain(
      '我看过的',
    );
    expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).not.toContain(
      '只存在本机，不上传',
    );

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          generated_at: NOW,
          window_days: 90,
          min_sample: 10,
          creators: [
            {
              handle: 'frank',
              displayName: 'Frank',
              followers: 10_000,
              sample: 12,
              medianViews: 15_000,
              medianLikes: 200,
              outlierRate: 0.1,
              breakout: 1.5,
              saveRate: 0.02,
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    const retryBtn = el.querySelector<HTMLButtonElement>('button[aria-label="重试"]')!;
    await act(async () => {
      retryBtn.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(el.querySelector('.creator-item .post-name')?.textContent).toBe('Frank');
  });

  it('defaults to local visited creators and makes zero network calls in local-only mode', async () => {
    tabUrl = 'https://x.com/home';
    localStored.communitySettings = { autoContribute: false };
    localCreators = [
      {
        handle: 'local_alice',
        displayName: 'Local Alice',
        followers: 15_000,
        sample: 14,
        postCount: 20,
        medianViews: 12_000,
        medianLikes: 200,
        outlierRate: 0.14,
        breakout: 0.8,
        saveRate: 0.02,
        lastVisitAt: NOW - 60_000,
      },
    ];
    const { el } = await render();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(el.querySelector('.creator-item .post-name')?.textContent).toBe('Local Alice');
  });

  it('notifies when selfHandle is unknown and hides conversations button on own profile', async () => {
    entry = typical();
    const first = await render();
    const convBtn = [...first.el.querySelectorAll<HTMLButtonElement>('.crm-chip-btn')].find((btn) =>
      btn.textContent?.includes('历史对话'),
    );
    expect(convBtn).toBeDefined();
    await act(async () => {
      convBtn!.click();
    });
    expect(first.notify).toHaveBeenCalledWith('请先在 X 登录并浏览任意页面以识别当前账号');
    expect(tabsCreate).not.toHaveBeenCalled();

    // 自己的主页不显示历史对话按钮
    localStored.xSelfHandleV1 = 'alice';
    const ownView = await render();
    const ownConvBtn = [...ownView.el.querySelectorAll<HTMLButtonElement>('.crm-chip-btn')].find(
      (btn) => btn.textContent?.includes('历史对话'),
    );
    expect(ownConvBtn).toBeUndefined();
  });

  it('rolls back profile-line toggle and notifies when storage write fails', async () => {
    localStored.insightProfileLineV1 = false;
    const { el, notify } = await render();
    const toggle = el.querySelector<HTMLButtonElement>('.profile-line-prompt [role="switch"]')!;
    expect(toggle).not.toBeNull();
    (browser.storage.local.set as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error('quota'),
    );
    await act(async () => {
      toggle.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(notify).toHaveBeenCalledWith('操作失败，请重试');
    expect(el.querySelector('.profile-line-prompt')).not.toBeNull();
  });

  it('shows filtered match ratio and one-click reset in AllNotesDirectory', async () => {
    tabUrl = 'https://x.com/home';
    localStored.accountNotesV1 = {
      'h:bob': {
        id: 'h:bob',
        handle: 'bob',
        alias: '老张',
        tagIds: [],
        note: '上海见过',
        createdAt: NOW,
        updatedAt: NOW,
      },
    };
    const { el } = await render();
    const search = el.querySelector<HTMLInputElement>('.notes-search input')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(search, '不存在的备注');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(el.querySelector('.notes-dir-count')?.textContent).toBe('0/1');
    expect(
      el.querySelector('.notes-directory [data-slot="empty-illustration"][data-kind="search"]'),
    ).not.toBeNull();
    const resetBtn = [...el.querySelectorAll<HTMLButtonElement>('.notes-directory button')].find(
      (b) => b.textContent === '重置筛选',
    )!;
    expect(resetBtn).toBeTruthy();
    await act(async () => {
      resetBtn.click();
    });
    expect(el.textContent).toContain('老张');
  });

  it('renders profile illustration and open-X + notes-directory CTAs on empty non-profile view', async () => {
    tabUrl = 'https://x.com/home';
    localStored.accountNotesV1 = {
      'h:bob': {
        id: 'h:bob',
        handle: 'bob',
        alias: '老张',
        tagIds: [],
        note: '上海见过',
        createdAt: NOW,
        updatedAt: NOW,
      },
    };
    const { el } = await render();

    expect(
      el.querySelector('.creator-board [data-slot="empty-illustration"][data-kind="profile"]'),
    ).not.toBeNull();
    const openXBtn = [
      ...el.querySelectorAll<HTMLButtonElement>(
        '.creator-board [data-slot="empty-actions"] button',
      ),
    ].find((b) => b.textContent?.includes('打开 X 主页'));
    expect(openXBtn).toBeTruthy();
    await act(async () => {
      openXBtn!.click();
    });
    expect(tabsCreate).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://x.com/home' }));

    // 作用域分段 Tab 顺序与热帖一致：我看过的在前，全站在后
    const tabLabels = [
      ...el.querySelectorAll<HTMLButtonElement>(
        '.creator-board [role="radio"], .creator-board [role="tab"]',
      ),
    ].map((b) => {
      const clone = b.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove());
      return clone.textContent?.trim();
    });
    expect(tabLabels).toEqual(['我看过的', '全站']);

    // 空态不再重复渲染「全部备注」按钮（紧贴其下即为全部备注目录）
    const allNotesBtn = [
      ...el.querySelectorAll<HTMLButtonElement>(
        '.creator-board [data-slot="empty-actions"] button',
      ),
    ].find((b) => b.textContent?.trim() === '全部备注');
    expect(allNotesBtn).toBeUndefined();
    expect(el.querySelector('.notes-search input')).not.toBeNull();
  });
});
