// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REDESIGN_TWEET_HTML } from '../../../../../fixtures/x/timeline/redesign';
import { DEFAULT_UI_SETTINGS, type UiSettings } from '../settings/ui-settings';
import {
  createCleanUi,
  isFollowingTab,
  isForYouTab,
  isPromoteButton,
  isPromotedArticle,
  isThinPremiumReply,
  isWhoToFollowHeading,
  moduleRoot,
  PREMIUM_REPLY_MAX_CHARS,
  whoToFollowCard,
} from './clean-ui';

afterEach(() => {
  document.body.innerHTML = '';
  window.history.replaceState({}, '', '/');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/**
 * 界面净化全部打开：扫描类用例的基线。
 * 线上默认值是全部关闭（用户不勾选就不该有东西消失），这里显式打开来测各净化逻辑。
 */
const UI_ALL_ON: UiSettings = {
  ...DEFAULT_UI_SETTINGS,
  cleanUi: true,
  hideForYou: true,
  hideTrends: true,
  hideWhoToFollow: true,
  hidePromoted: true,
  hidePromoteButton: true,
  hideGrok: true,
  dimPremiumReplies: true,
  systemFont: true,
  hideMetrics: true,
};

/** 模拟设置已读完：界面净化全部打开（真实用户逐项勾选后的状态），并返回 storage 变更监听器。 */
function stubBrowser(
  overrides: Partial<UiSettings> = {},
): Array<(changes: Record<string, unknown>, area: string) => void> {
  const listeners: Array<(changes: Record<string, unknown>, area: string) => void> = [];
  vi.stubGlobal('browser', {
    storage: {
      local: {
        get: vi.fn(async () => ({
          uiSettingsV1: { ...UI_ALL_ON, v: 2, ...overrides },
        })),
        set: vi.fn(async () => undefined),
      },
      onChanged: {
        addListener: (fn: (typeof listeners)[number]) => listeners.push(fn),
        removeListener: vi.fn(),
      },
    },
  });
  return listeners;
}

/** 通过 storage.onChanged 把一份新设置推给页面，模拟用户在设置页改开关。 */
function pushSettings(
  listeners: Array<(changes: Record<string, unknown>, area: string) => void>,
  settings: Partial<UiSettings>,
): void {
  for (const listener of listeners) {
    listener({ uiSettingsV1: { newValue: { ...UI_ALL_ON, v: 2, ...settings } } }, 'local');
  }
}

/**
 * 可控的 MutationObserver 替身：记录 observe/disconnect 次数，并能手动喂一次 mutation。
 * clean-ui 的观察器行为（何时挂、何时断）在 happy-dom 里没法从外部断言，只能这样测。
 */
function fakeObserverClass() {
  class FakeMutationObserver {
    static all: FakeMutationObserver[] = [];
    observe = vi.fn();
    disconnect = vi.fn();
    takeRecords = vi.fn((): MutationRecord[] => []);
    constructor(readonly callback: MutationCallback) {
      FakeMutationObserver.all.push(this);
    }
  }
  return FakeMutationObserver;
}

function tab(text: string): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('role', 'tab');
  el.textContent = text;
  return el;
}

/** 按 X 的真实结构拼一条推文：作者名一行 + 元信息行（标签 / 时间 / 状态链接）+ 正文。 */
function tweet(options: {
  name?: string;
  text?: string;
  meta?: string;
  media?: boolean;
  verified?: boolean;
  /** 本推文的状态链接 id；详情页里主帖就是 URL 里那个 id 的那一条 */
  statusId?: string;
}): HTMLElement {
  const el = document.createElement('article');
  el.setAttribute('data-testid', 'tweet');
  const header = document.createElement('div');
  const name = document.createElement('div');
  name.setAttribute('data-testid', 'User-Name');
  name.innerHTML = `<a href="/someone"><span>${options.name ?? 'someone'}</span></a>`;
  if (options.verified) {
    name.insertAdjacentHTML('beforeend', '<span data-testid="icon-verified"></span>');
  }
  const meta = document.createElement('div');
  const stamp = options.statusId
    ? `<a href="/someone/status/${options.statusId}"><time datetime="2026-11-06T00:00:00.000Z">1小时</time></a>`
    : `<span>${options.meta ?? '· 1小时'}</span>`;
  meta.innerHTML = `<div>${stamp}</div>`;
  header.append(name, meta);
  const text = document.createElement('div');
  text.setAttribute('data-testid', 'tweetText');
  text.textContent = options.text ?? '一条正常的帖子';
  el.append(header, text);
  if (options.media) {
    el.insertAdjacentHTML(
      'beforeend',
      '<div data-testid="tweetPhoto"><div data-testid="placementTracking"><div data-testid="videoPlayer"><video></video></div></div></div>',
    );
  }
  return el;
}

/** X 给作者本人看的「推广」按钮：没有 data-testid / aria-label，只有 button 里的一行文案。 */
function promoteButton(label = '推广'): HTMLButtonElement {
  const button = document.createElement('button');
  button.setAttribute('role', 'button');
  button.innerHTML = `<div><span><span>${label}</span></span></div>`;
  return button;
}

describe('clean-ui 选择器', () => {
  it('认出首页的「为你推荐」和「正在关注」标签', () => {
    expect(isForYouTab(tab('为你推荐'))).toBe(true);
    expect(isForYouTab(tab('For you'))).toBe(true);
    expect(isForYouTab(tab('正在关注'))).toBe(false);
    expect(isFollowingTab(tab('正在关注'))).toBe(true);
    expect(isFollowingTab(tab('Following'))).toBe(true);
    expect(isFollowingTab(tab('AI'))).toBe(false);
    expect(isForYouTab(document.createElement('div'))).toBe(false);
  });

  it('认出「推荐关注」标题（中英）', () => {
    expect(isWhoToFollowHeading(tab('推荐关注'))).toBe(true);
    expect(isWhoToFollowHeading(tab('Who to follow'))).toBe(true);
    expect(isWhoToFollowHeading(tab('X 上的直播'))).toBe(false);
  });

  it('上溯到侧栏模块根，而不是整个侧栏', () => {
    document.body.innerHTML = `
      <div data-testid="sidebarColumn">
        <div id="module-a"><div><span data-testid="trend">趋势</span></div></div>
        <div id="module-b"><div>别的模块</div></div>
      </div>`;
    const trend = document.querySelector('[data-testid="trend"]')!;
    expect(moduleRoot(trend)?.id).toBe('module-a');
    expect(moduleRoot(document.body)).toBeNull();
  });

  it('推荐关注只隐藏自己的卡片，不连坐前面的模块', () => {
    document.body.innerHTML = `
      <div data-testid="sidebarColumn">
        <div id="wrap">
          <div id="nfl"><h2 role="heading">NFL</h2><span>Browns</span></div>
          <div id="card"><h2 role="heading">推荐关注</h2><span>Qwas</span></div>
        </div>
      </div>`;
    const heading = document.querySelector('#card h2')!;
    expect(whoToFollowCard(heading)?.id).toBe('card');
  });

  it('推荐关注卡片不把侧栏包裹层当成自己：跨到搜索框或别的模块就停', () => {
    document.body.innerHTML = `
      <div data-testid="sidebarColumn">
        <div id="wrap">
          <form role="search"><input placeholder="搜索"></form>
          <div id="card"><h2 role="heading">推荐关注</h2><span>Qwas</span></div>
        </div>
      </div>`;
    const heading = document.querySelector('#card h2')!;
    expect(whoToFollowCard(heading)?.id).toBe('card');
  });

  it('「为你推荐」当前选中时不隐藏，先切到「正在关注」', async () => {
    vi.useFakeTimers();
    stubBrowser();
    document.body.innerHTML = `
      <div role="tablist">
        <div role="tab" id="foryou" aria-selected="true">为你推荐</div>
        <div role="tab" id="following" aria-selected="false">正在关注</div>
      </div>`;
    const clicked = vi.fn();
    document.querySelector('#following')!.addEventListener('click', clicked);
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(document.querySelector('#foryou')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(clicked).toHaveBeenCalledTimes(1);
    } finally {
      clean.stop();
    }
  });

  it('「为你推荐」没被选中时照常隐藏', async () => {
    vi.useFakeTimers();
    stubBrowser();
    document.body.innerHTML = `
      <div role="tablist">
        <div role="tab" id="foryou" aria-selected="false">为你推荐</div>
        <div role="tab" id="following" aria-selected="true">正在关注</div>
      </div>`;
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(document.querySelector('#foryou')!.getAttribute('data-fs-clean')).toBe('foryou');
    } finally {
      clean.stop();
    }
  });

  it('只淡化评论区里蓝标作者的短回复，主帖和非推文 article 不动', () => {
    const short = tweet({ text: '同意', verified: true });
    const long = tweet({ text: '这是一条足够长的正常回复，用来验证不会被误伤', verified: true });
    const unverified = tweet({ text: '同意', verified: false });
    expect(isThinPremiumReply(short, null)).toBe(true);
    expect(isThinPremiumReply(long, null)).toBe(false);
    expect(isThinPremiumReply(unverified, null)).toBe(false);
    const border = 'x'.repeat(PREMIUM_REPLY_MAX_CHARS);
    expect(isThinPremiumReply(tweet({ text: border, verified: true }), null)).toBe(false);
    // 主帖（状态链接 id 等于 URL 里的 status id）绝不淡化：它是用户点进来的那条
    expect(
      isThinPremiumReply(tweet({ text: '同意', verified: true, statusId: '111' }), '111'),
    ).toBe(false);
    // 页面里不是推文的 <article>（长文卡片、模块容器）不淡化
    const notTweet = tweet({ text: '同意', verified: true });
    notTweet.removeAttribute('data-testid');
    expect(isThinPremiumReply(notTweet, null)).toBe(false);
  });

  it('只认推文头部的「推广」标签，昵称、正文、话题里的同名文字不算', () => {
    expect(isPromotedArticle(tweet({ meta: '推广' }))).toBe(true);
    expect(isPromotedArticle(tweet({ meta: 'Promoted' }))).toBe(true);
    expect(isPromotedArticle(tweet({ name: '推广' }))).toBe(false);
    expect(isPromotedArticle(tweet({ text: '推广' }))).toBe(false);
    const withTag = tweet({});
    withTag.querySelector('[data-testid="tweetText"]')!.innerHTML =
      '<a href="/hashtag/%E6%8E%A8%E5%B9%BF"><span>#推广</span></a>';
    expect(isPromotedArticle(withTag)).toBe(false);
    // 普通视频帖：X 一样用 placementTracking 包播放器，不能当成推广帖
    expect(isPromotedArticle(tweet({ media: true }))).toBe(false);
    // 下拉菜单里的「推广」是 X 的操作文案，不是这条帖子的推广标签
    const withMenu = tweet({});
    withMenu.insertAdjacentHTML('beforeend', '<div role="menu"><div><span>推广</span></div></div>');
    expect(isPromotedArticle(withMenu)).toBe(false);
    expect(isPromotedArticle(document.createElement('article'))).toBe(false);
  });

  it('认出帖子右上角的「推广」按钮，正文、菜单里的同名文字不算', () => {
    expect(isPromoteButton(promoteButton('推广'))).toBe(true);
    expect(isPromoteButton(promoteButton('Promote'))).toBe(true);
    // 正文里的「推广」是用户写的内容
    const article = tweet({ text: '推广' });
    expect(isPromoteButton(article.querySelector('[data-testid="tweetText"]')!)).toBe(false);
    // 下拉菜单里的同名按钮是 X 的操作项，不是帖子上的推广入口
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.append(promoteButton('推广'));
    expect(isPromoteButton(menu.querySelector('button')!)).toBe(false);
    // 不是按钮的同名文字（比如推广帖的标签）
    const label = document.createElement('span');
    label.textContent = '推广';
    expect(isPromoteButton(label)).toBe(false);
  });

  it('隐藏「推广」按钮只标记按钮本身，菜单里的同名项不动', async () => {
    vi.useFakeTimers();
    stubBrowser();
    window.history.pushState({}, '', '/someone/status/2119635077470777768');
    const article = tweet({ text: '一条正常的帖子', statusId: '2119635077470777768' });
    const promote = promoteButton();
    article.querySelector('[data-testid="User-Name"]')!.after(promote);
    article.insertAdjacentHTML('beforeend', '<div role="menu"></div>');
    article.querySelector('[role="menu"]')!.append(promoteButton());
    document.body.append(article);
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(promote.getAttribute('data-fs-clean')).toBe('promote-btn');
      const menuButton = article.querySelector('[role="menu"] button')!;
      expect(menuButton.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.documentElement.hasAttribute('data-fs-clean-promote-btn')).toBe(true);
      const css = document.getElementById('feedsieve-clean-ui-styles')?.textContent ?? '';
      expect(css).toContain('[data-fs-clean="promote-btn"]');
    } finally {
      clean.stop();
    }
  });

  it('关掉隐藏「推广」按钮后不再标记，页面属性也不留', async () => {
    vi.useFakeTimers();
    stubBrowser({ hidePromoteButton: false });
    const article = tweet({ text: '一条正常的帖子' });
    const promote = promoteButton();
    article.querySelector('[data-testid="User-Name"]')!.after(promote);
    document.body.append(article);
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(promote.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.documentElement.hasAttribute('data-fs-clean-promote-btn')).toBe(false);
    } finally {
      clean.stop();
    }
  });

  it('隐藏付费推广只藏整条推广帖，不碰视频/GIF 的容器标记', async () => {
    vi.useFakeTimers();
    stubBrowser();
    const ad = tweet({ meta: '推广' });
    const video = tweet({ media: true });
    document.body.append(ad, video);
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const css = document.getElementById('feedsieve-clean-ui-styles')?.textContent ?? '';
      expect(css).toContain('article[data-fs-clean="promoted"]');
      expect(css).not.toContain('[data-testid="placementTracking"]');
      expect(ad.getAttribute('data-fs-clean')).toBe('promoted');
      expect(video.hasAttribute('data-fs-clean')).toBe(false);
    } finally {
      clean.stop();
    }
  });

  it('趋势只藏右侧栏模块，探索页主栏的同一套结构不动', async () => {
    vi.useFakeTimers();
    stubBrowser();
    document.body.innerHTML = `
      <div data-testid="primaryColumn">
        <section role="region" id="explore"><div data-testid="trend">主栏趋势</div></section>
      </div>
      <div data-testid="sidebarColumn">
        <section role="region" id="side"><div data-testid="trend">侧栏趋势</div></section>
      </div>`;
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(document.querySelector('#side')!.getAttribute('data-fs-clean')).toBe('trends');
      expect(
        document
          .querySelector('[data-testid="primaryColumn"] section')!
          .hasAttribute('data-fs-clean'),
      ).toBe(false);
    } finally {
      clean.stop();
    }
  });

  it('详情页的主帖即使是推广帖也不藏，只藏时间线里的推广帖', async () => {
    vi.useFakeTimers();
    stubBrowser();
    window.history.pushState({}, '', '/someone/status/2118366625804202080');
    const focal = tweet({ meta: '推广' });
    const promotedReply = tweet({ meta: '推广' });
    document.body.append(focal, promotedReply);
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(focal.hasAttribute('data-fs-clean')).toBe(false);
      expect(promotedReply.getAttribute('data-fs-clean')).toBe('promoted');
    } finally {
      clean.stop();
    }
  });

  it('淡化纯回复：主帖按 URL 的 status id 认，不靠第一条 article', async () => {
    vi.useFakeTimers();
    stubBrowser();
    window.history.pushState({}, '', '/someone/status/111');
    // 详情页第一条不是主帖：老实现按 index===0 跳过第一条，反而把第二条真正的
    // 主帖当回复压暗（用户点进来的原帖变灰）
    const pinned = tweet({ text: '一条置顶的普通推文' });
    const focal = tweet({ text: '同意', verified: true, statusId: '111' });
    const reply = tweet({ text: '同意', verified: true, statusId: '222' });
    document.body.append(pinned, focal, reply);
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(focal.hasAttribute('data-fs-clean')).toBe(false);
      // 回复认自己的状态链接 id，不靠 DOM 顺序
      expect(reply.getAttribute('data-fs-clean')).toBe('premium');
      expect(pinned.hasAttribute('data-fs-clean')).toBe(false);
      // CSS 也限定在推文 article 上，页面里别的 <article> 不该被压暗
      const css = document.getElementById('feedsieve-clean-ui-styles')?.textContent ?? '';
      expect(css).toContain('article[data-testid="tweet"][data-fs-clean="premium"]');
      expect(css).not.toContain('article[data-fs-clean="premium"]');
    } finally {
      clean.stop();
    }
  });

  it('淡化纯回复：认不出主帖时整页不淡化，不用索引猜', async () => {
    vi.useFakeTimers();
    stubBrowser();
    window.history.pushState({}, '', '/someone/status/111');
    // 两条都没有状态链接（占位/渲染失败等），无法确认哪条是主帖：
    // 老实现会把第二条当回复压暗；新实现宁可不生效，也不能误伤主帖
    const first = tweet({ text: '同意', verified: true });
    const second = tweet({ text: '同意', verified: true });
    document.body.append(first, second);
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(first.hasAttribute('data-fs-clean')).toBe(false);
      expect(second.hasAttribute('data-fs-clean')).toBe(false);
    } finally {
      clean.stop();
    }
  });

  it('Grok 只藏左侧导航入口，推文/菜单里同 href 的链接不动', async () => {
    vi.useFakeTimers();
    stubBrowser();
    document.body.innerHTML = `
      <header><nav><a id="nav-grok" href="/i/grok">Grok</a></nav></header>
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/someone"><span>someone</span></a></div>
        <div data-testid="tweetText"><a id="tweet-grok" href="/i/grok">/i/grok</a></div>
      </article>
      <div role="menu" data-testid="Dropdown"><a id="menu-grok" href="/i/grok">Grok</a></div>`;
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(document.querySelector('#nav-grok')!.getAttribute('data-fs-clean')).toBe('grok');
      // 用户内容里指向同一路径的链接是正文，不是导航入口
      expect(document.querySelector('#tweet-grok')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.querySelector('#menu-grok')!.hasAttribute('data-fs-clean')).toBe(false);
    } finally {
      clean.stop();
    }
  });

  it('隐藏 Grok 也藏帖子头部的 Grok 操作按钮，正文和菜单里的同名内容不动', async () => {
    vi.useFakeTimers();
    stubBrowser();
    const article = tweet({ text: '一条正常的帖子' });
    article
      .querySelector('[data-testid="User-Name"]')!
      .insertAdjacentHTML(
        'afterend',
        '<button id="grok-btn" aria-label="Grok 操作"><svg></svg></button>' +
          '<button id="grok-btn-en" aria-label="Grok actions"><svg></svg></button>',
      );
    article.insertAdjacentHTML(
      'beforeend',
      '<div role="menu"><button id="menu-grok-btn" aria-label="Grok 操作"></button></div>',
    );
    document.body.append(article);
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      // 帖子头部的 Grok 按钮按 aria-label 认（中英文界面都覆盖），和导航入口同一个标记
      expect(document.querySelector('#grok-btn')!.getAttribute('data-fs-clean')).toBe('grok');
      expect(document.querySelector('#grok-btn-en')!.getAttribute('data-fs-clean')).toBe('grok');
      // 下拉菜单里的同名按钮是操作菜单，不跟着藏
      expect(document.querySelector('#menu-grok-btn')!.hasAttribute('data-fs-clean')).toBe(false);
    } finally {
      clean.stop();
    }
  });

  it('界面净化关着时不观察 DOM；打开才 observe，关掉和 stop 后 disconnect', async () => {
    vi.useFakeTimers();
    const FakeObserver = fakeObserverClass();
    vi.stubGlobal('MutationObserver', FakeObserver);
    const listeners = stubBrowser({ cleanUi: false });
    document.body.innerHTML = '<nav><a id="grok" href="/i/grok">Grok</a></nav>';
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      // 总开关关闭：不该常驻监听整页，也不该改页面
      expect(FakeObserver.all).toHaveLength(0);
      expect(document.getElementById('feedsieve-clean-ui-styles')).toBeNull();
      expect(document.querySelector('#grok')!.hasAttribute('data-fs-clean')).toBe(false);

      // 用户打开总开关：立刻开始观察并跑一轮
      pushSettings(listeners, { cleanUi: true });
      await vi.advanceTimersByTimeAsync(500);
      expect(FakeObserver.all).toHaveLength(1);
      const observer = FakeObserver.all[0]!;
      expect(observer.observe).toHaveBeenCalledTimes(1);
      expect(document.querySelector('#grok')!.getAttribute('data-fs-clean')).toBe('grok');

      // 再关掉：立刻断开，观察器不会继续吃 X 的 mutation
      pushSettings(listeners, { cleanUi: false });
      await vi.advanceTimersByTimeAsync(500);
      expect(observer.disconnect).toHaveBeenCalledTimes(1);
      expect(document.querySelector('#grok')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(FakeObserver.all).toHaveLength(1);

      // 再打开：同一个观察器重新挂上
      pushSettings(listeners, { cleanUi: true });
      await vi.advanceTimersByTimeAsync(500);
      expect(observer.observe).toHaveBeenCalledTimes(2);

      clean.stop();
      expect(observer.disconnect).toHaveBeenCalledTimes(2);
      // stop 之后迟到的设置不能把观察器又挂回去
      pushSettings(listeners, { cleanUi: true });
      await vi.advanceTimersByTimeAsync(500);
      expect(observer.observe).toHaveBeenCalledTimes(2);
      expect(document.getElementById('feedsieve-clean-ui-styles')).toBeNull();
    } finally {
      clean.stop();
    }
  });

  it('DOM 一直在变时扫描也按固定节奏跑，不会被无限顺延', async () => {
    vi.useFakeTimers();
    const FakeObserver = fakeObserverClass();
    vi.stubGlobal('MutationObserver', FakeObserver);
    stubBrowser();
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const observer = FakeObserver.all[0]!;
      expect(observer.observe).toHaveBeenCalledTimes(1);
      // 先删掉样式，用「下一轮扫描是否重建」来判断 scan 有没有执行
      document.getElementById('feedsieve-clean-ui-styles')!.remove();

      // 模拟 X 播放视频 / 输入：每 100ms 一次 DOM 变化。老实现每次都重置 400ms
      // 定时器，scan 永远等不到；新实现第一轮 400ms 一到就跑
      for (let i = 0; i < 8; i += 1) {
        observer.callback([], observer);
        await vi.advanceTimersByTimeAsync(100);
        if (i === 3) {
          expect(document.getElementById('feedsieve-clean-ui-styles')).toBeTruthy();
        }
      }
      expect(document.getElementById('feedsieve-clean-ui-styles')).toBeTruthy();
    } finally {
      clean.stop();
    }
  });

  it('stop 之后清干净，迟到的设置不会再改页面', async () => {
    vi.useFakeTimers();
    const listeners: Array<(changes: Record<string, unknown>, area: string) => void> = [];
    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async () => ({
            uiSettingsV1: { ...UI_ALL_ON, v: 2 },
          })),
          set: vi.fn(async () => undefined),
        },
        onChanged: {
          addListener: (fn: (typeof listeners)[number]) => listeners.push(fn),
          removeListener: vi.fn(),
        },
      },
    });
    document.body.innerHTML = '<nav><a href="/i/grok">Grok</a></nav>';
    const clean = createCleanUi();
    clean.start();
    // 让设置读完、首屏补扫跑完
    await vi.advanceTimersByTimeAsync(2_000);
    expect(document.getElementById('feedsieve-clean-ui-styles')).toBeTruthy();
    expect(document.querySelector('a')?.getAttribute('data-fs-clean')).toBe('grok');

    clean.stop();
    expect(document.getElementById('feedsieve-clean-ui-styles')).toBeNull();
    expect(document.querySelector('a')?.hasAttribute('data-fs-clean')).toBe(false);
    expect(document.documentElement.hasAttribute('data-fs-clean-grok')).toBe(false);

    // stop 之后才送达的 storage 变化（比如读设置有延迟）不能再把页面改回去
    for (const listener of listeners) {
      listener({ uiSettingsV1: { newValue: { ...UI_ALL_ON, v: 2 } } }, 'local');
    }
    await vi.advanceTimersByTimeAsync(2_000);
    expect(document.getElementById('feedsieve-clean-ui-styles')).toBeNull();
    expect(document.querySelector('a')?.hasAttribute('data-fs-clean')).toBe(false);
  });

  it('无 data-testid 的新版 X：蓝标短回复淡化、Grok「解释这个帖子」按钮隐藏、自己的推广按钮不误当推广帖', async () => {
    vi.useFakeTimers();
    stubBrowser({ hidePromoteButton: false });
    window.history.pushState({}, '', '/focal_op/status/1800000000000000000');
    const focalHtml = REDESIGN_TWEET_HTML.replaceAll('sample_user', 'focal_op').replaceAll(
      '1800000000000000001',
      '1800000000000000000',
    );
    const shortReplyHtml = REDESIGN_TWEET_HTML.replace('Sample post body.', '同意');
    const promotedAdHtml = REDESIGN_TWEET_HTML.replaceAll('sample_user', 'ad_user').replace(
      '<span><a class="x-link" href="/ad_user/status/1800000000000000001">1小时</a></span>',
      '<span>推广</span>',
    );
    document.body.innerHTML = `
      <div id="main">${focalHtml}${shortReplyHtml}${promotedAdHtml}</div>
      <aside role="complementary" id="wtf"><h2 role="heading">推荐关注</h2></aside>
      <aside><section role="region" id="trends-sec"><h2 role="heading">有什么新鲜事</h2></section></aside>`;
    const articles = [...document.querySelectorAll('article')];
    // 作者自己的帖子里带一个「推广」按钮，hidePromoted 不能把整条帖子当广告藏掉
    articles[0]!.querySelector('.flex.shrink-0.items-center.gap-1')!.append(promoteButton('推广'));

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(articles[0]!.hasAttribute('data-fs-clean')).toBe(false);
      expect(articles[1]!.getAttribute('data-fs-clean')).toBe('premium');
      expect(articles[2]!.getAttribute('data-fs-clean')).toBe('promoted');
      // 新版右上角 Grok 按钮（aria-label="解释这个帖子"）被识别并标记
      expect(
        articles[1]!
          .querySelector('button[aria-label="解释这个帖子"]')!
          .getAttribute('data-fs-clean'),
      ).toBe('grok');
      // 无 sidebarColumn 时侧栏推荐关注与趋势仍能按语义容器隐藏
      expect(document.getElementById('wtf')!.getAttribute('data-fs-clean')).toBe('follow');
      expect(document.getElementById('trends-sec')!.getAttribute('data-fs-clean')).toBe('trends');
    } finally {
      clean.stop();
    }
  });

  it('无 sidebarColumn 且右侧栏共用单个 aside 时：隐藏趋势/推荐关注只标各自卡片，不连坐搜索框与其它模块', async () => {
    vi.useFakeTimers();
    const listeners = stubBrowser({ hideTrends: true, hideWhoToFollow: false });
    document.body.innerHTML = `
      <aside role="complementary" id="shared-sidebar">
        <form role="search" id="search-form"><input type="search" aria-label="搜索" /></form>
        <div id="live-card"><h2 role="heading">X 上的直播</h2><div>某直播间</div></div>
        <div id="trends-card">
          <h1 role="heading">当前趋势</h1>
          <div><h2 role="heading">有什么新鲜事</h2><div>趋势条目</div></div>
        </div>
        <div id="wtf-card"><h2 role="heading">推荐关注</h2><div>@alice</div></div>
        <nav aria-label="页脚" id="sidebar-footer"><a href="/tos">服务条款</a></nav>
      </aside>`;

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      // 只开启 hideTrends：仅趋势卡片被标记，外层共用 aside、搜索框、直播卡片、推荐关注、页脚均保留
      expect(document.getElementById('trends-card')!.getAttribute('data-fs-clean')).toBe('trends');
      expect(document.getElementById('shared-sidebar')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('search-form')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('live-card')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('wtf-card')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('sidebar-footer')!.hasAttribute('data-fs-clean')).toBe(false);

      // 切换为只开启 hideWhoToFollow：仅推荐关注卡片被标记
      pushSettings(listeners, { hideTrends: false, hideWhoToFollow: true });
      await vi.advanceTimersByTimeAsync(500);
      expect(document.getElementById('wtf-card')!.getAttribute('data-fs-clean')).toBe('follow');
      expect(document.getElementById('trends-card')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('shared-sidebar')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('search-form')!.hasAttribute('data-fs-clean')).toBe(false);
    } finally {
      clean.stop();
    }
  });

  it('无 sidebarColumn 且共用 aside 仅含搜索框与单一模块时：仍只藏模块卡片，不吞掉搜索框', async () => {
    vi.useFakeTimers();
    stubBrowser({ hideTrends: false, hideWhoToFollow: true });
    document.body.innerHTML = `
      <aside role="complementary" id="shared-only-wtf">
        <form role="search" id="search-only"><input type="search" placeholder="搜索" /></form>
        <div id="wtf-only-card"><h2 role="heading">推荐关注</h2><div>@bob</div></div>
      </aside>`;

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(document.getElementById('wtf-only-card')!.getAttribute('data-fs-clean')).toBe(
        'follow',
      );
      expect(document.getElementById('shared-only-wtf')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('search-only')!.hasAttribute('data-fs-clean')).toBe(false);
    } finally {
      clean.stop();
    }
  });

  it('详情页主帖不排在首条 article 时：hidePromoted 按 isFocalTweet 豁免真主帖，前置广告与引用/正文提及主帖的推广回复照常隐藏', async () => {
    vi.useFakeTimers();
    stubBrowser();
    window.history.pushState({}, '', '/focal_op/status/1800000000000000222');

    const parentPost = tweet({ statusId: '1800000000000000111', text: '父帖正文' });
    // 新版推广主帖：去掉全部 /status/ 链接（含时间戳、配图、查看次数），仅底部动作栏回复链接带 in_reply_to=主帖id
    const promotedFocalHtml = REDESIGN_TWEET_HTML.replaceAll('sample_user', 'focal_op')
      .replace(
        '<span><a class="x-link" href="/focal_op/status/1800000000000000001">1小时</a></span>',
        '<span>推广</span>',
      )
      .replaceAll('/focal_op/status/1800000000000000001/photo/1', '#')
      .replaceAll('/focal_op/status/1800000000000000001/analytics', '#')
      .replaceAll('1800000000000000001', '1800000000000000222');
    // 引用了主帖状态链接的推广回复：不能因引用卡内含主帖链接而被误判为主帖豁免
    const quotingPromotedReply = tweet({
      meta: '推广',
      statusId: '1800000000000000333',
      text: '推广回复',
    });
    // 去掉自身时间戳，换上推广标签 + 引用主帖的卡片
    quotingPromotedReply
      .querySelector('a[href*="/status/"]')!
      .replaceWith(Object.assign(document.createElement('span'), { textContent: '推广' }));
    quotingPromotedReply.insertAdjacentHTML(
      'beforeend',
      '<div role="link"><a href="/focal_op/status/1800000000000000222">引用主帖</a></div>',
    );
    // 正文里直接贴了主帖 /status/ 链接的推广回复：同样不是主帖本身，必须照常隐藏
    const mentioningPromotedReply = tweet({
      meta: '推广',
      text: '正文贴主帖链接',
    });
    mentioningPromotedReply.querySelector('[data-testid="tweetText"]')!.innerHTML =
      '快看 <a href="/focal_op/status/1800000000000000222">原帖</a> 领福利';

    const container = document.createElement('div');
    container.innerHTML = promotedFocalHtml;
    const promotedFocal = container.firstElementChild as HTMLElement;
    expect(promotedFocal.querySelector('a[href*="/status/"]')).toBeNull();
    const leadingAd = tweet({ meta: '推广', text: '插在前面的推广广告' });

    document.body.append(
      leadingAd,
      parentPost,
      promotedFocal,
      quotingPromotedReply,
      mentioningPromotedReply,
    );

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(promotedFocal.hasAttribute('data-fs-clean')).toBe(false);
      expect(parentPost.hasAttribute('data-fs-clean')).toBe(false);
      expect(leadingAd.getAttribute('data-fs-clean')).toBe('promoted');
      expect(quotingPromotedReply.getAttribute('data-fs-clean')).toBe('promoted');
      expect(mentioningPromotedReply.getAttribute('data-fs-clean')).toBe('promoted');
    } finally {
      clean.stop();
    }
  });

  it('详情页旧版无任何状态 id 的推广主帖排在父帖与前置广告之后时：按已知 id 排除与 URL 作者匹配准确豁免真主帖', async () => {
    vi.useFakeTimers();
    stubBrowser();
    window.history.pushState({}, '', '/focal_op/status/1800000000000000222');

    const leadingAd = tweet({ meta: '推广', text: '前置广告' });
    leadingAd.querySelector('[data-testid="User-Name"] a')!.setAttribute('href', '/ad_vendor');
    const parentPost = tweet({ statusId: '1800000000000000111', text: '带已知父帖 id 的推文' });
    const legacyFocal = tweet({ meta: '推广', text: '完全无 status 链接与 in_reply_to 的主帖' });
    legacyFocal.querySelector('[data-testid="User-Name"] a')!.setAttribute('href', '/focal_op');
    const promotedReply = tweet({ meta: '推广', text: '评论区推广广告' });
    promotedReply.querySelector('[data-testid="User-Name"] a')!.setAttribute('href', '/spam_ad');

    document.body.append(leadingAd, parentPost, legacyFocal, promotedReply);

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(legacyFocal.hasAttribute('data-fs-clean')).toBe(false);
      expect(parentPost.hasAttribute('data-fs-clean')).toBe(false);
      expect(leadingAd.getAttribute('data-fs-clean')).toBe('promoted');
      expect(promotedReply.getAttribute('data-fs-clean')).toBe('promoted');
    } finally {
      clean.stop();
    }
  });

  it('无 sidebarColumn 搜索页侧栏：不误吞前置筛选框、无标题页脚与 combobox 搜索框，且正常隐藏右侧栏趋势', async () => {
    vi.useFakeTimers();
    stubBrowser({ hideTrends: true, hideWhoToFollow: true });
    window.history.pushState({}, '', '/search?q=feedsieve');

    document.body.innerHTML = `
      <main id="search-results"><article data-testid="tweet"><div data-testid="User-Name"><a href="/u">u</a></div><div data-testid="tweetText">结果</div></article></main>
      <aside role="complementary" id="flat-filter-aside">
        <div id="filter-group" role="radiogroup"><div>来自任何人</div><div>你关注的人</div></div>
        <h2 role="heading">推荐关注</h2>
        <div>@flat_user</div>
      </aside>
      <aside role="complementary" id="stack-aside">
        <div id="combobox-wrap"><input type="text" role="combobox" placeholder="搜索" /></div>
        <div id="cards-stack">
          <section role="region" id="search-trends"><h1 role="heading">当前趋势</h1><h2 role="heading">有什么新鲜事</h2><div>趋势 A</div></section>
          <div id="search-wtf"><h2 role="heading">推荐关注</h2><div>@card_user</div></div>
          <div id="plain-footer"><a href="/tos">服务条款</a><a href="/privacy">隐私政策</a></div>
        </div>
      </aside>`;

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      // 平铺在 radiogroup 之后的标题宁可退化不藏，也绝不把共用 aside 和搜索筛选一起藏掉
      expect(document.getElementById('flat-filter-aside')!.hasAttribute('data-fs-clean')).toBe(
        false,
      );
      expect(document.getElementById('filter-group')!.hasAttribute('data-fs-clean')).toBe(false);
      // 卡片包裹层下有普通 div 页脚链接时：只标各自模块卡片，不爬到 #cards-stack 或吞掉页脚与 combobox
      expect(document.getElementById('search-trends')!.getAttribute('data-fs-clean')).toBe(
        'trends',
      );
      expect(document.getElementById('search-wtf')!.getAttribute('data-fs-clean')).toBe('follow');
      expect(document.getElementById('cards-stack')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('plain-footer')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('combobox-wrap')!.hasAttribute('data-fs-clean')).toBe(false);
    } finally {
      clean.stop();
    }
  });

  it('静心模式：挂根属性、注入双代 CSS 并联动隐藏福滤娃流速/量级，保留筛选徽章与动作按钮，关闭后清干净', async () => {
    vi.useFakeTimers();
    const listeners = stubBrowser({ hideMetrics: true });
    document.body.innerHTML = REDESIGN_TWEET_HTML;
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(document.documentElement.hasAttribute('data-fs-clean-metrics')).toBe(true);
      const css = document.getElementById('feedsieve-clean-ui-styles')?.textContent ?? '';
      const cssRulesOnly = css.replace(/\/\*[\s\S]*?\*\//g, '');
      // rweb 与 xweb 双代动作栏规则（含避开红心图标、灯箱与空互动栏）
      expect(cssRulesOnly).toContain('[data-testid="app-text-transition-container"]');
      expect(cssRulesOnly).toContain('.x-engagement-pill > span:has(.x-animated-count-visual)');
      expect(cssRulesOnly).toContain('[aria-modal="true"]');
      expect(cssRulesOnly).toContain('a.x-engagement-button[href$="/analytics"]');
      // 关注/粉丝数空格修复与 xweb Base UI Portal 悬停卡
      expect(cssRulesOnly).toContain('white-space: pre-line');
      expect(cssRulesOnly).toContain('[data-base-ui-portal]');
      // 导航角标双代规则
      expect(cssRulesOnly).toContain('[data-testid="xchat-drawer-unread-badge"]');
      expect(cssRulesOnly).toContain('span.bg-btn-brand:is([aria-label], [aria-hidden="true"])');
      // 联动隐藏福滤娃流量数字装饰，绝不隐藏水军黄框/理由徽章与自家动作按钮
      expect(cssRulesOnly).toContain('html[data-fs-clean-metrics] .fs-velocity');
      expect(cssRulesOnly).toContain('html[data-fs-clean-metrics] .fs-multiple');
      expect(cssRulesOnly).toContain('html[data-fs-clean-metrics] .fs-tier');
      expect(cssRulesOnly).toContain('html[data-fs-clean-metrics] .fs-profile-line');
      expect(cssRulesOnly).toContain('html[data-fs-clean-metrics] .fs-hovercard');
      expect(cssRulesOnly).not.toContain('.fs-badge');
      expect(cssRulesOnly).not.toContain('[data-fs-action]');

      // 仅关掉 hideMetrics：根属性与 metric 标记立即清除，样式总开关仍保留
      pushSettings(listeners, { hideMetrics: false });
      await vi.advanceTimersByTimeAsync(500);
      expect(document.documentElement.hasAttribute('data-fs-clean-metrics')).toBe(false);
      expect(document.querySelector('[data-fs-clean="metric"]')).toBeNull();
    } finally {
      clean.stop();
    }
    expect(document.documentElement.hasAttribute('data-fs-clean-metrics')).toBe(false);
  });

  it('静心模式：隐藏新版与旧版推文浏览量/详情指标及灯箱槽位，保留时间戳、互动按钮与正文/引用卡里的链接', async () => {
    vi.useFakeTimers();
    stubBrowser({ hideMetrics: true });
    window.history.pushState({}, '', '/focal_author/status/1800000000000000777');
    document.body.innerHTML = `
      ${REDESIGN_TWEET_HTML}
      <article id="focal-xweb" class="flex flex-col gap-3">
        <div class="whitespace-pre-wrap wrap-anywhere">
          <span>看这条数据 <a id="body-analytics-link" href="/other/status/999/analytics">999 查看</a> 和 <a id="body-likes-link" href="/other/status/999/likes">88 赞</a></span>
        </div>
        <div role="link" id="quote-card">
          <a id="quote-analytics-link" href="/quoted/status/888/analytics">500 查看</a>
        </div>
        <div class="meta-row">
          <a id="focal-time" href="/focal_author/status/1800000000000000777">上午5:25 · 2026年11月15日</a>
          <span id="focal-dot" aria-hidden="true">·</span>
          <a id="focal-views" href="/focal_author/status/1800000000000000777/analytics">10K 查看</a>
        </div>
        <div class="stats-row">
          <a id="focal-retweets" href="/focal_author/status/1800000000000000777/retweets">12 转帖</a>
          <a id="focal-quotes" href="/focal_author/status/1800000000000000777/quotes">3 引用</a>
          <a id="focal-likes" href="/focal_author/status/1800000000000000777/likes">89 喜欢</a>
        </div>
        <div role="group">
          <div data-engagement-action="like"><button id="focal-like-btn"><span class="x-engagement-pill"><span><svg></svg></span><span><span class="x-animated-count-visual">89</span></span></span></button></div>
          <div data-fs-action="block"><button id="fs-block-btn"><span class="fs-act-ico"></span></button></div>
        </div>
      </article>
      <article id="focal-rweb" data-testid="tweet">
        <div data-testid="User-Name"><a href="/legacy_op">Legacy</a></div>
        <div data-testid="tweetText">旧版详情页正文</div>
        <div class="permalink-bar">
          <div><a id="rweb-time" href="/legacy_op/status/1800000000000000666"><time datetime="2026-11-15T00:00:00Z">1小时</time></a></div>
          <div id="rweb-dot"><span>·</span></div>
          <div id="rweb-views"><span>12.8K 查看</span></div>
        </div>
      </article>
      <div aria-modal="true" id="media-lightbox">
        <div role="group">
          <div id="modal-analytics-slot"><a href="/focal_author/status/1800000000000000777/analytics">10K</a></div>
        </div>
      </div>`;

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      // REDESIGN_TWEET_HTML 的浏览量外层槽位被标记，但点赞按钮与福滤娃拉黑按钮不被整体隐藏
      const redesignAnalyticsSlot = document.querySelector(
        'a[href="/sample_user/status/1800000000000000001/analytics"]',
      )!.parentElement!;
      expect(redesignAnalyticsSlot.getAttribute('data-fs-clean')).toBe('metric');
      expect(document.getElementById('focal-like-btn')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('fs-block-btn')!.hasAttribute('data-fs-clean')).toBe(false);

      // 详情页主帖：时间戳保留；查看数、前导 ·、转/引/赞统计全部隐藏
      expect(document.getElementById('focal-time')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('focal-dot')!.getAttribute('data-fs-clean')).toBe('metric');
      expect(document.getElementById('focal-views')!.getAttribute('data-fs-clean')).toBe('metric');
      expect(document.getElementById('focal-retweets')!.getAttribute('data-fs-clean')).toBe(
        'metric',
      );
      expect(document.getElementById('focal-quotes')!.getAttribute('data-fs-clean')).toBe('metric');
      expect(document.getElementById('focal-likes')!.getAttribute('data-fs-clean')).toBe('metric');

      // 旧版无 <a> 的纯文本「12.8K 查看」与前导 · 同样隐藏，时间戳保留
      expect(document.getElementById('rweb-time')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('rweb-dot')!.getAttribute('data-fs-clean')).toBe('metric');
      expect(document.getElementById('rweb-views')!.getAttribute('data-fs-clean')).toBe('metric');

      // 正文和引用卡里的用户链接绝不误伤
      expect(document.getElementById('body-analytics-link')!.hasAttribute('data-fs-clean')).toBe(
        false,
      );
      expect(document.getElementById('body-likes-link')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('quote-analytics-link')!.hasAttribute('data-fs-clean')).toBe(
        false,
      );

      // 图片灯箱内的浏览量槽位同样标记
      expect(document.getElementById('modal-analytics-slot')!.getAttribute('data-fs-clean')).toBe(
        'metric',
      );
    } finally {
      clean.stop();
    }
  });

  it('静心模式：主页与悬停卡只藏关注/粉丝数字保留链接可点击，藏吸顶帖数且不碰粉丝页 tab', async () => {
    vi.useFakeTimers();
    stubBrowser({ hideMetrics: true });
    document.body.innerHTML = `
      <main>
        <div>
          <div id="profile-sticky-header">
            <h2 id="profile-name">Alice</h2>
            <div id="profile-post-count">1,234 帖子</div>
          </div>
          <div id="profile-stats">
            <a id="following-link" href="/alice/following"><span id="following-num">321</span><span id="following-label">正在关注</span></a>
            <a id="followers-link" href="/alice/verified_followers"><span id="followers-num">12.8万</span><span id="followers-label">关注者</span></a>
            <a id="label-only-link" href="/alice/followers"><span id="label-only-text">关注者</span></a>
          </div>
          <div role="tablist">
            <a id="followers-tab" role="tab" href="/alice/followers"><span id="tab-text">关注者</span></a>
          </div>
        </div>
      </main>
      <div data-base-ui-portal>
        <a id="hover-followers" href="/bob/followers"><span id="hover-num" class="font-bold">5.6K</span><span id="hover-label">Followers</span></a>
      </div>`;

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(document.getElementById('profile-name')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('profile-post-count')!.getAttribute('data-fs-clean')).toBe(
        'metric',
      );
      // 链接与文案保留可点击，仅数字被隐藏
      expect(document.getElementById('following-link')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('following-num')!.getAttribute('data-fs-clean')).toBe(
        'metric',
      );
      expect(document.getElementById('following-label')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('followers-link')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('followers-num')!.getAttribute('data-fs-clean')).toBe(
        'metric',
      );
      expect(document.getElementById('followers-label')!.hasAttribute('data-fs-clean')).toBe(false);
      // 无数字的纯文案链接与 tab 不受影响
      expect(document.getElementById('label-only-text')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('tab-text')!.hasAttribute('data-fs-clean')).toBe(false);
      // 新版 Base UI Portal 悬停卡里的粉丝数字同样标记
      expect(document.getElementById('hover-num')!.getAttribute('data-fs-clean')).toBe('metric');
      expect(document.getElementById('hover-label')!.hasAttribute('data-fs-clean')).toBe(false);
    } finally {
      clean.stop();
    }
  });

  it('静心模式：导航红点与未读胶囊隐藏，不误伤图标、导航文字和普通空占位节点', async () => {
    vi.useFakeTimers();
    stubBrowser({ hideMetrics: true });
    document.body.innerHTML = `
      <header>
        <nav>
          <a id="nav-notif" href="/notifications" aria-label="3 条未读通知">
            <div>
              <div class="icon-wrap">
                <svg id="notif-svg"></svg>
                <div id="notif-badge" aria-live="polite" aria-label="3 条未读项目"><span>3</span></div>
                <div id="empty-spacer"></div>
              </div>
              <div id="notif-text-wrap"><span id="notif-text">通知</span></div>
            </div>
          </a>
          <a id="nav-home" href="/home">
            <div class="icon-wrap">
              <svg id="home-svg"></svg>
              <span id="home-dot" class="bg-btn-brand" aria-hidden="true"></span>
            </div>
            <span id="home-text">首页</span>
          </a>
          <a id="nav-chat" href="/i/chat">
            <svg id="chat-svg"></svg>
            <span id="chat-count">20+</span>
            <span id="chat-text">私信</span>
          </a>
        </nav>
      </header>`;

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(document.getElementById('nav-notif')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('notif-svg')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('notif-text')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('empty-spacer')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('notif-badge')!.getAttribute('data-fs-clean')).toBe(
        'metric-dot',
      );
      expect(document.getElementById('home-svg')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('home-text')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('home-dot')!.getAttribute('data-fs-clean')).toBe('metric-dot');
      expect(document.getElementById('chat-svg')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('chat-text')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('chat-count')!.getAttribute('data-fs-clean')).toBe(
        'metric-dot',
      );
    } finally {
      clean.stop();
    }
  });

  it('静心模式：隐藏投票百分比/总票数与趋势帖数，不误伤正文里的百分比、投票选项和趋势标题', async () => {
    vi.useFakeTimers();
    stubBrowser({ hideMetrics: true, hideTrends: false });
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div class="col">
          <div data-testid="tweetText"><span id="body-pct">100%</span> 支持这个方案</div>
          <div role="radiogroup">
            <div><span id="opt-a">方案 A</span><span id="pct-a">62.5%</span></div>
            <div><span id="opt-b">方案 B</span><span id="pct-b">37.5%</span></div>
          </div>
          <div class="poll-footer">
            <span id="poll-votes">1,234 票</span><span id="poll-dot">·</span><span id="poll-remain">剩余 5 小时</span>
          </div>
        </div>
      </article>
      <div data-testid="primaryColumn">
        <div data-testid="trend">
          <span id="trend-title">2026</span>
          <span id="trend-count">29.2K posts</span>
        </div>
      </div>`;

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      // 正文里的 100% 不误伤
      expect(document.getElementById('body-pct')!.hasAttribute('data-fs-clean')).toBe(false);
      // 投票选项与剩余时间保留；百分比、总票数与紧随中点隐藏
      expect(document.getElementById('opt-a')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('pct-a')!.getAttribute('data-fs-clean')).toBe('metric');
      expect(document.getElementById('pct-b')!.getAttribute('data-fs-clean')).toBe('metric');
      expect(document.getElementById('poll-votes')!.getAttribute('data-fs-clean')).toBe('metric');
      expect(document.getElementById('poll-dot')!.getAttribute('data-fs-clean')).toBe('metric');
      expect(document.getElementById('poll-remain')!.hasAttribute('data-fs-clean')).toBe(false);
      // 趋势话题名（哪怕是纯数字 2026）保留；热度帖数隐藏
      expect(document.getElementById('trend-title')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('trend-count')!.getAttribute('data-fs-clean')).toBe('metric');
    } finally {
      clean.stop();
    }
  });

  it('右侧栏常驻频道卡片（[data-fs-channels]）在隐藏趋势与推荐关注时绝不被误杀', async () => {
    vi.useFakeTimers();
    stubBrowser({ hideTrends: true, hideWhoToFollow: true });
    document.body.innerHTML = `
      <div data-testid="sidebarColumn">
        <div id="stack">
          <form role="search"><input type="search" /></form>
          <section class="fs-ch-card" data-fs-channels="1" id="channels-card">
            <h2 role="heading">常驻频道</h2>
            <a href="/search?q=AI">中文 AI</a>
          </section>
          <section role="region" id="trends-card"><div data-testid="trend">热搜</div></section>
          <div id="wtf-card"><h2 role="heading">推荐关注</h2><span>@alice</span></div>
        </div>
      </div>`;

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(document.getElementById('channels-card')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('trends-card')!.getAttribute('data-fs-clean')).toBe('trends');
      expect(document.getElementById('wtf-card')!.getAttribute('data-fs-clean')).toBe('follow');
    } finally {
      clean.stop();
    }

    // 新版无 sidebarColumn 的共用 aside 布局下同样豁免常驻频道卡片
    document.body.innerHTML = `
      <aside role="complementary" id="redesign-aside">
        <section class="fs-ch-card" data-fs-channels="1" id="channels-aside-card">
          <h2 role="heading">常驻频道</h2>
        </section>
        <div id="aside-wtf"><h2 role="heading">推荐关注</h2><span>@bob</span></div>
      </aside>`;
    const cleanAside = createCleanUi();
    cleanAside.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(document.getElementById('channels-aside-card')!.hasAttribute('data-fs-clean')).toBe(
        false,
      );
      expect(document.getElementById('aside-wtf')!.getAttribute('data-fs-clean')).toBe('follow');
      expect(document.getElementById('redesign-aside')!.hasAttribute('data-fs-clean')).toBe(false);
    } finally {
      cleanAside.stop();
    }
  });

  it('2026-12 x-web 改版适配：XVF 字体变量覆写、双 span Tab 识别、侧栏「你可能喜欢 / 今日新闻」、吸顶 Grok 与新版静心指标', async () => {
    vi.useFakeTimers();
    stubBrowser();
    window.history.pushState({}, '', '/benjitaylor/status/2130311619834237047');
    document.body.innerHTML = `
      <main>
        <div id="mobile-header"></div>
        <div class="sticky" id="desktop-sticky-header">
          <h2>Benji</h2>
          <div id="xweb-post-count">1,629 posts</div>
          <button id="sticky-grok" aria-label="Grok">Grok</button>
        </div>
        <div role="tablist">
          <button role="tab" id="xweb-foryou" data-active="">
            <span aria-hidden="true" class="invisible">For you</span>
            <span>For you</span>
            <span data-tab-underline=""></span>
          </button>
          <button role="tab" id="xweb-following">
            <span aria-hidden="true" class="invisible">Following</span>
            <span>Following</span>
            <span data-tab-underline=""></span>
          </button>
        </div>
        <article id="xweb-focal">
          <div class="meta">
            <a id="xweb-time" href="/benjitaylor/status/2130311619834237047"><time datetime="2026-12-08T10:00:00Z">10:00 AM</time></a>
            <span id="xweb-dot" aria-hidden="true">·</span>
            <a id="xweb-views" href="/benjitaylor/status/2130311619834237047">9,253 Views</a>
          </div>
          <div>
            <div data-engagement-action="generic">
              <button aria-label="9,253 views. View post analytics">
                <span class="x-animated-count-visual">9.2K</span>
              </button>
            </div>
          </div>
        </article>
      </main>
      <div role="complementary" id="xweb-rail">
        <form role="search" id="xweb-search"><input type="search" /></form>
        <div id="xweb-news"><h2 role="heading">Today’s News</h2><div>Top story</div></div>
        <div id="xweb-yml"><h2 role="heading">You might like</h2><div>@suggested</div></div>
        <div id="xweb-yml-zh"><h2 role="heading">你可能喜欢</h2><div>@cn_suggested</div></div>
        <div id="xweb-news-zh"><h2 role="heading">今日新闻</h2><div>热点</div></div>
      </div>`;

    const followingClicked = vi.fn(() => {
      document.getElementById('xweb-foryou')!.removeAttribute('data-active');
      document.getElementById('xweb-following')!.setAttribute('data-active', '');
    });
    document.getElementById('xweb-following')!.addEventListener('click', followingClicked);

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      // 1. XVF 字体变量覆写与 [data-engagement-action="generic"] 浏览量静心规则
      const css = document.getElementById('feedsieve-clean-ui-styles')?.textContent ?? '';
      expect(css).toContain('--x-font-brand');
      expect(css).toContain('--x-font-sans');
      expect(css).toContain('[data-engagement-action="generic"]');

      // 2. 双 span Tab 正确识别 For you / Following 并触发切换
      expect(isForYouTab(document.getElementById('xweb-foryou')!)).toBe(true);
      expect(isFollowingTab(document.getElementById('xweb-following')!)).toBe(true);
      expect(followingClicked).toHaveBeenCalledTimes(1);

      // 3. 侧栏 [role="complementary"] 下的 You might like / 你可能喜欢 / Today's News / 今日新闻精确隐藏，搜索框保留
      expect(document.getElementById('xweb-rail')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('xweb-search')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('xweb-news')!.getAttribute('data-fs-clean')).toBe('trends');
      expect(document.getElementById('xweb-news-zh')!.getAttribute('data-fs-clean')).toBe('trends');
      expect(document.getElementById('xweb-yml')!.getAttribute('data-fs-clean')).toBe('follow');
      expect(document.getElementById('xweb-yml-zh')!.getAttribute('data-fs-clean')).toBe('follow');

      // 4. 吸顶顶栏 Grok 按钮与第 2 个子容器内的帖数被隐藏
      expect(document.getElementById('sticky-grok')!.getAttribute('data-fs-clean')).toBe('grok');
      expect(document.getElementById('xweb-post-count')!.getAttribute('data-fs-clean')).toBe(
        'metric',
      );

      // 5. 详情页主帖复用原帖链接的 9,253 Views 与前导 · 隐藏，时间戳保留
      expect(document.getElementById('xweb-time')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('xweb-dot')!.getAttribute('data-fs-clean')).toBe('metric');
      expect(document.getElementById('xweb-views')!.getAttribute('data-fs-clean')).toBe('metric');
    } finally {
      clean.stop();
    }
  });

  it('静心模式：关注/粉丝数字 CSS 覆盖 span.font-semibold 且多语言浏览量纯 permalink 链接全部隐藏', async () => {
    vi.useFakeTimers();
    stubBrowser({ hideMetrics: true });
    document.body.innerHTML = `
      <main>
        <a id="semi-followers" href="/alice/followers">
          <span class="font-semibold">4.2K</span>
          <span>关注者</span>
        </a>
        <article id="multi-locale-views">
          <div class="meta">
            <a id="ml-time" href="/alice/status/2130311619834237048"><time datetime="2026-12-08T10:00:00Z">10:00</time></a>
            <span id="dot-1" aria-hidden="true">·</span>
            <a id="v-zh-times" href="/alice/status/2130311619834237048">1.2万 次查看</a>
            <a id="v-zh-watch" href="/alice/status/2130311619834237048">3.4K 观看</a>
            <a id="v-tw-watch" href="/alice/status/2130311619834237048">5.6萬 觀看</a>
            <a id="v-tw-times" href="/alice/status/2130311619834237048">7,890 次觀看</a>
            <a id="v-tw-browse" href="/alice/status/2130311619834237048">9.1K 瀏覽</a>
            <a id="v-ja-views" href="/alice/status/2130311619834237048">1.5万 表示回数</a>
          </div>
        </article>
      </main>`;

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const css = document.getElementById('feedsieve-clean-ui-styles')?.textContent ?? '';
      expect(css).toContain(':is(span.font-bold, span.font-semibold)');
      expect(document.getElementById('ml-time')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('dot-1')!.getAttribute('data-fs-clean')).toBe('metric');
      for (const id of [
        'v-zh-times',
        'v-zh-watch',
        'v-tw-watch',
        'v-tw-times',
        'v-tw-browse',
        'v-ja-views',
      ]) {
        expect(document.getElementById(id)!.getAttribute('data-fs-clean')).toBe('metric');
      }
      expect(css).toContain('html[data-fs-clean-metrics] .fs-views');
    } finally {
      clean.stop();
    }
  });

  it('隐藏 Grok 同步覆盖 2026-12 底部动作栏 Grok 槽位（不留空洞、不误伤同组书签/分享）与右下角 GrokDrawer', async () => {
    vi.useFakeTimers();
    stubBrowser({ hideGrok: true });
    document.body.innerHTML = `
      <div id="grok-drawer" data-testid="GrokDrawer"><button aria-label="Grok"></button></div>
      <div id="dm-drawer" data-testid="DMDrawer"><button aria-label="消息"></button></div>
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/alice">@alice</a></div>
        <div data-testid="tweetText">聊聊 Grok 的体验</div>
        <div role="group">
          <div id="slot-reply"><button data-testid="reply">1</button></div>
          <div id="slot-like"><button data-testid="like">3</button></div>
          <div id="slot-grok"><button id="bar-grok" aria-label="Grok 操作"></button></div>
          <div id="slot-shared">
            <button id="shared-grok" aria-label="Grok actions"></button>
            <button id="shared-bookmark" data-testid="bookmark"></button>
            <button id="shared-share" aria-label="分享帖子"></button>
          </div>
        </div>
      </article>`;

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      // 独生 Grok 槽位隐藏整个槽位容器，避免留白洞
      expect(document.getElementById('slot-grok')!.getAttribute('data-fs-clean')).toBe('grok');
      // 共享容器内只隐藏 Grok 按钮本身，不连坐书签和分享
      expect(document.getElementById('slot-shared')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('shared-grok')!.getAttribute('data-fs-clean')).toBe('grok');
      expect(document.getElementById('shared-bookmark')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('shared-share')!.hasAttribute('data-fs-clean')).toBe(false);
      // 右下角 GrokDrawer 隐藏，聊天抽屉 DMDrawer 不碰
      expect(document.getElementById('grok-drawer')!.getAttribute('data-fs-clean')).toBe('grok');
      expect(document.getElementById('dm-drawer')!.hasAttribute('data-fs-clean')).toBe(false);
    } finally {
      clean.stop();
    }
  });

  it('增量扫描：新增子树时只扫描新节点、绝不清空或重标页面已有标记；配置变更与路由切换才全量重评', async () => {
    vi.useFakeTimers();
    const FakeObserver = fakeObserverClass();
    vi.stubGlobal('MutationObserver', FakeObserver);
    const listeners = stubBrowser({
      hideGrok: true,
      hidePromoted: true,
      hideForYou: false,
      hideTrends: false,
      hideWhoToFollow: false,
      hidePromoteButton: false,
      dimPremiumReplies: false,
      hideMetrics: false,
    });

    const timeline = document.createElement('div');
    timeline.id = 'timeline';
    const existingAd = tweet({ name: 'old_ad', meta: '推广', text: '旧广告' });
    const nav = document.createElement('nav');
    nav.innerHTML = '<a id="nav-grok" href="/i/grok">Grok</a>';
    document.body.append(nav, timeline);
    timeline.append(existingAd);

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      const navGrok = document.getElementById('nav-grok')!;
      expect(existingAd.getAttribute('data-fs-clean')).toBe('promoted');
      expect(navGrok.getAttribute('data-fs-clean')).toBe('grok');

      const removeAdSpy = vi.spyOn(existingAd, 'removeAttribute');
      const setAdSpy = vi.spyOn(existingAd, 'setAttribute');
      const removeGrokSpy = vi.spyOn(navGrok, 'removeAttribute');

      // 滚动追加一条新的推广帖：仅走增量子树扫描，不触碰已有广告和导航标记
      const newAd = tweet({ name: 'new_ad', meta: 'Promoted', text: '新广告' });
      timeline.append(newAd);
      const observer = FakeObserver.all[0]!;
      observer.callback(
        [{ addedNodes: [newAd] as unknown as NodeList } as MutationRecord],
        observer,
      );
      await vi.advanceTimersByTimeAsync(500);

      expect(newAd.getAttribute('data-fs-clean')).toBe('promoted');
      expect(removeAdSpy).not.toHaveBeenCalled();
      expect(setAdSpy).not.toHaveBeenCalled();
      expect(removeGrokSpy).not.toHaveBeenCalled();

      // 开关变更：触发全量重评，关闭 hidePromoted 后清掉已有广告标记
      pushSettings(listeners, {
        hideGrok: true,
        hidePromoted: false,
        hideForYou: false,
        hideTrends: false,
        hideWhoToFollow: false,
        hidePromoteButton: false,
        dimPremiumReplies: false,
        hideMetrics: false,
      });
      await vi.advanceTimersByTimeAsync(500);
      expect(existingAd.hasAttribute('data-fs-clean')).toBe(false);
      expect(newAd.hasAttribute('data-fs-clean')).toBe(false);
      expect(navGrok.getAttribute('data-fs-clean')).toBe('grok');

      // 路由切换：重新打开 hidePromoted 并切到新路由时全量重评
      pushSettings(listeners, {
        hideGrok: true,
        hidePromoted: true,
        hideForYou: false,
        hideTrends: false,
        hideWhoToFollow: false,
        hidePromoteButton: false,
        dimPremiumReplies: false,
        hideMetrics: false,
      });
      await vi.advanceTimersByTimeAsync(500);
      expect(existingAd.getAttribute('data-fs-clean')).toBe('promoted');

      removeAdSpy.mockClear();
      window.history.pushState({}, '', '/explore');
      observer.callback([], observer);
      await vi.advanceTimersByTimeAsync(500);
      expect(removeAdSpy).toHaveBeenCalledWith('data-fs-clean');
      expect(existingAd.getAttribute('data-fs-clean')).toBe('promoted');
    } finally {
      clean.stop();
    }
  });

  it('2026-12-20 x-web 适配：识别 <a id="...-promoted">广告</a>、仅隐藏 dock 内 Grok 窗口、注入宽屏网格样式并清理 data-fs-clean-wide', async () => {
    vi.useFakeTimers();
    const listeners = stubBrowser({
      hideGrok: true,
      hidePromoted: true,
      wideTimeline: true,
      hideForYou: false,
      hideTrends: false,
      hideWhoToFollow: false,
      hidePromoteButton: false,
      dimPremiumReplies: false,
      hideMetrics: false,
    });
    document.body.innerHTML = `
      <div class="grid">
        <main>
          <article>
            <div class="x-middot-group"><a href="/googlecloud">Google Cloud</a><span>@googlecloud</span></div>
            <div class="flex"><a id="_r_i4_-promoted" href="/Google">广告</a><button aria-label="更多"></button></div>
            <div class="whitespace-pre-wrap wrap-anywhere">云服务</div>
            <div role="group"><div data-engagement-action="like"><button></button></div></div>
          </article>
          <article id="organic-ad-mention">
            <div class="x-middot-group"><a href="/alice">Alice</a><span>@alice</span><a href="/alice/status/2">2h</a></div>
            <div class="whitespace-pre-wrap wrap-anywhere"><a id="foo-promoted" href="/x">广告</a></div>
            <div role="group"><div data-engagement-action="like"><button></button></div></div>
          </article>
        </main>
        <aside></aside>
      </div>
      <div data-slot="xds-dock">
        <div data-slot="xds-dock-window" id="dock-grok"><button aria-label="展开 Grok"></button></div>
        <div data-slot="xds-dock-window" id="dock-chat"><button aria-label="聊天"></button></div>
      </div>`;
    const clean = createCleanUi();
    clean.start();
    await vi.advanceTimersByTimeAsync(500);
    try {
      const articles = [...document.querySelectorAll('article')];
      expect(articles[0]!.getAttribute('data-fs-clean')).toBe('promoted');
      expect(articles[1]!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('dock-grok')!.getAttribute('data-fs-clean')).toBe('grok');
      expect(document.getElementById('dock-chat')!.hasAttribute('data-fs-clean')).toBe(false);

      const css = document.getElementById('feedsieve-clean-ui-styles')?.textContent ?? '';
      expect(css).toContain('html[data-fs-clean-wide] div:has(> main):has(> aside)');
      expect(css).toContain('--x-main-column-width: 780px');
      expect(document.documentElement.hasAttribute('data-fs-clean-wide')).toBe(true);
    } finally {
      listeners.length = 0;
      clean.stop();
    }
    expect(document.documentElement.hasAttribute('data-fs-clean-wide')).toBe(false);
  });

  it('独立 <section> 含更深层级 h3 子 heading 时仍隐藏趋势卡且不误藏直播卡', async () => {
    vi.useFakeTimers();
    stubBrowser({ hideTrends: true, hideWhoToFollow: false });
    document.body.innerHTML = `
      <aside>
        <section id="trends-no-role">
          <h2>有什么新鲜事</h2>
          <div><h3>某热点子标题</h3></div>
        </section>
        <section id="live-card">
          <h2>X 上的直播</h2>
          <div>直播内容</div>
        </section>
      </aside>`;
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(document.getElementById('trends-no-role')!.getAttribute('data-fs-clean')).toBe(
        'trends',
      );
      expect(document.getElementById('live-card')!.hasAttribute('data-fs-clean')).toBe(false);
    } finally {
      clean.stop();
    }
  });

  it('cleanUi 关闭时移除搜索折叠条，路由切换时重置 lastSearchLatestKey', async () => {
    vi.useFakeTimers();
    history.replaceState(null, '', '/search?q=ai');
    const listeners = stubBrowser({ cleanUi: true, searchDefaultLatest: true });
    let latestClicks = 0;
    document.body.innerHTML = `
      <main>
        <div role="tablist">
          <button role="tab" aria-selected="true">热门</button>
          <button role="tab" id="latest-tab" aria-selected="false">最新</button>
        </div>
        <div data-fs-custom-fold="1"></div>
      </main>`;
    document.getElementById('latest-tab')!.addEventListener('click', () => {
      latestClicks += 1;
    });
    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(latestClicks).toBe(1);
      expect(document.getElementById('feedsieve-search-fold-bar')).not.toBeNull();

      // 切去 /home 并触发一次扫描，再切回同一搜索词应重新自动切到「最新」
      history.replaceState(null, '', '/home');
      pushSettings(listeners, { cleanUi: true, searchDefaultLatest: true });
      await vi.advanceTimersByTimeAsync(600);
      history.replaceState(null, '', '/search?q=ai');
      pushSettings(listeners, { cleanUi: true, searchDefaultLatest: true });
      await vi.advanceTimersByTimeAsync(600);
      expect(latestClicks).toBe(2);

      // 关掉 cleanUi 时清理搜索折叠条
      pushSettings(listeners, { cleanUi: false });
      await vi.advanceTimersByTimeAsync(600);
      expect(document.getElementById('feedsieve-search-fold-bar')).toBeNull();
    } finally {
      clean.stop();
      history.replaceState(null, '', '/');
    }
  });

  it('2026-12 x-web：搜索页 data-active 最新 Tab 不重复点击、吸顶 header/xds-dock-item Grok 与无 engagement-action 曝光按钮适配', async () => {
    vi.useFakeTimers();
    history.replaceState(null, '', '/search?q=xds');
    stubBrowser({
      cleanUi: true,
      searchDefaultLatest: true,
      hideGrok: true,
      hideMetrics: true,
      hidePromoted: true,
    });
    let latestClicks = 0;
    document.body.innerHTML = `
      <header class="x-page-header-surface sticky top-0">
        <button id="header-grok" aria-label="Grok"></button>
      </header>
      <main>
        <div role="tablist">
          <button role="tab" id="top-tab">
            <span aria-hidden="true" class="invisible">热门</span><span>热门</span>
          </button>
          <button role="tab" id="latest-xds" data-active="">
            <span aria-hidden="true" class="invisible">最新</span><span>最新</span>
          </button>
        </div>
        <article id="xds-ad">
          <div data-anchor-to-hovered-child="">
            <a href="/sponsor">Sponsor</a>
          </div>
          <a id="post-1-promoted" href="/i/ads">广告</a>
        </article>
      </main>
      <div data-slot="xds-dock">
        <div data-slot="xds-dock-item" id="dock-grok">
          <button aria-label="打开 Grok"></button>
        </div>
        <div data-slot="xds-dock-item" id="dock-chat">
          <button aria-label="私信"></button>
        </div>
      </div>`;
    document.getElementById('latest-xds')!.addEventListener('click', () => {
      latestClicks += 1;
    });

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      // data-active="" 表示已处于最新 Tab，不得误点
      expect(latestClicks).toBe(0);
      expect(document.getElementById('header-grok')!.getAttribute('data-fs-clean')).toBe('grok');
      expect(document.getElementById('dock-grok')!.getAttribute('data-fs-clean')).toBe('grok');
      expect(document.getElementById('dock-chat')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('xds-ad')!.getAttribute('data-fs-clean')).toBe('promoted');

      const css = document.getElementById('feedsieve-clean-ui-styles')?.textContent ?? '';
      expect(css).toContain('aria-label*="曝光"');
      expect(css).toContain('aria-label*="查看帖子数据"');
    } finally {
      clean.stop();
      history.replaceState(null, '', '/');
    }
  });

  it('2026-12-31 x-web：隐藏嵌套子 <section> 的「有什么新鲜事」整卡且不误伤直播/推荐关注/频道条，同时隐藏 <a> 形态的 quick_promote_web 推广入口', async () => {
    vi.useFakeTimers();
    stubBrowser({
      cleanUi: true,
      hideTrends: true,
      hideWhoToFollow: false,
      hidePromoteButton: true,
    });
    document.body.innerHTML = `
      <main>
        <article data-testid="tweet">
          <div data-testid="User-Name"><a href="/alice">Alice</a></div>
          <a id="own-promote-link" href="/alice/status/123/quick_promote_web/targeting">推广</a>
          <div data-testid="tweetText">
            聊聊 <a id="body-promote-link" href="/alice/status/123/quick_promote_web/targeting">推广</a> 机制
          </div>
          <div data-slot="embedded-tweet-frame">
            <a href="/bob/status/456">quoted</a>
            <a id="quoted-promote-link" href="/bob/status/456/quick_promote_web/targeting">推广</a>
          </div>
          <div role="group"><div data-engagement-action="like"></div></div>
        </article>
      </main>
      <aside>
        <div>
          <form role="search"><input /></form>
          <section id="fs-channels" data-fs-channels="1"><span>常驻频道</span></section>
          <section id="live-card">
            <div><h2>X 上的直播</h2></div>
          </section>
          <section id="whats-happening">
            <div><h2>有什么新鲜事</h2></div>
            <div>
              <section id="inner-trends">
                <div><h2>当前趋势</h2></div>
                <div>热点内容</div>
              </section>
            </div>
          </section>
          <section id="wtf-card">
            <div><h2>推荐关注</h2></div>
          </section>
        </div>
      </aside>`;

    const clean = createCleanUi();
    clean.start();
    try {
      await vi.advanceTimersByTimeAsync(2_000);
      expect(document.getElementById('whats-happening')!.getAttribute('data-fs-clean')).toBe(
        'trends',
      );
      expect(document.getElementById('live-card')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('wtf-card')!.hasAttribute('data-fs-clean')).toBe(false);
      expect(document.getElementById('fs-channels')!.hasAttribute('data-fs-clean')).toBe(false);

      expect(document.getElementById('own-promote-link')!.getAttribute('data-fs-clean')).toBe(
        'promote-btn',
      );
      expect(document.getElementById('body-promote-link')!.hasAttribute('data-fs-clean')).toBe(
        false,
      );
      expect(document.getElementById('quoted-promote-link')!.hasAttribute('data-fs-clean')).toBe(
        false,
      );
    } finally {
      clean.stop();
    }
  });
});
