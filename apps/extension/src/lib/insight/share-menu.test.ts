// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REDESIGN_TWEET_HTML } from '../../../../../fixtures/x/timeline/redesign';
import type { TweetShotController } from '../screenshot/preview-ui';
import { scrollToPost } from './locate';
import { createShareMenu, isShareButton, SHARE_ITEM_ATTRIBUTE, TOAST_CLASS } from './share-menu';

describe('redesign action classification', () => {
  it('recognizes only share, not like/repost/bookmark or analytics, without testids', () => {
    document.body.innerHTML = REDESIGN_TWEET_HTML;
    const article = document.querySelector('article')!;
    for (const button of article.querySelectorAll('[role="group"] button, [role="group"] a')) {
      expect(isShareButton(button)).toBe(button.getAttribute('data-engagement-action') === 'share');
    }
    document.body.replaceChildren();
  });
});

// 结构仿 2026-10-30 真机：动作栏里分享按钮没有 data-testid；菜单是 Dropdown 里的 menuitem
function renderTweet(handle: string, postId?: string, text?: string): HTMLElement {
  const cell = document.createElement('div');
  cell.setAttribute('data-testid', 'cellInnerDiv');
  const statusLink = postId
    ? `<a href="/${handle}/status/${postId}"><time datetime="2026-10-29T15:04:00.000Z">1h</time></a>`
    : '';
  const body = text === undefined ? `text of ${postId ?? 'none'}` : text;
  cell.innerHTML = `
    <article data-testid="tweet">
      <div data-testid="User-Name"><a href="/${handle}">Name ${handle}</a></div>
      ${statusLink}
      ${body ? `<div data-testid="tweetText">${body}</div>` : ''}
      <div role="group">
        <button data-testid="reply"></button>
        <button data-testid="like"></button>
        <button aria-label="分享帖子" class="share"></button>
      </div>
    </article>`;
  document.body.appendChild(cell);
  return cell.querySelector('article')!;
}

function renderMenu(): HTMLElement {
  const menu = document.createElement('div');
  menu.setAttribute('role', 'menu');
  menu.innerHTML = `
    <div data-testid="Dropdown">
      <div role="menuitem" class="x-item"><div><svg><path d="native"></path></svg></div>
        <div><span><span>复制链接</span></span></div></div>
    </div>`;
  document.body.appendChild(menu);
  return menu.querySelector('[data-testid="Dropdown"]')!;
}

describe('isShareButton', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('accepts only the action-bar button without a known test id', () => {
    const article = renderTweet('alice', '1');
    expect(isShareButton(article.querySelector('.share')!)).toBe(true);
    expect(isShareButton(article.querySelector('[data-testid="like"]')!)).toBe(false);
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    expect(isShareButton(outside)).toBe(false);
  });

  it('不把自己注入的动作按钮当成分享按钮', () => {
    const article = renderTweet('alice', '1');
    const group = article.querySelector('[role="group"]')!;
    // AI 检测格子：外层带 data-fs-action，克隆出来的按钮本身也可能就带这个属性
    const ai = document.createElement('button');
    ai.setAttribute('data-fs-action', 'ai');
    group.appendChild(ai);
    // 手动拉黑按钮
    const manual = document.createElement('button');
    manual.setAttribute('data-fs-manual-action', 'true');
    manual.setAttribute('data-fs-action', 'block');
    group.appendChild(manual);
    // 热帖速度胶囊
    const velocity = document.createElement('div');
    velocity.className = 'fs-velocity';
    group.appendChild(velocity);

    expect(isShareButton(ai)).toBe(false);
    expect(isShareButton(manual)).toBe(false);
    expect(isShareButton(velocity)).toBe(false);
    // 原生分享按钮仍然认得出来（回归：别一起排除了）
    expect(isShareButton(article.querySelector('.share')!)).toBe(true);
  });

  it('2026-12 x-web 省略 role="group" 或省略 data-engagement-action="share" 时仍能准确识别分享按钮', () => {
    document.body.innerHTML = `
      <article>
        <div class="flex items-center justify-between">
          <div data-engagement-action="reply"><button id="r-btn" aria-label="Reply"></button></div>
          <div data-engagement-action="like"><button id="l-btn" aria-label="Like"></button></div>
          <div data-engagement-action="share"><button id="s-btn" aria-label="Share"></button></div>
        </div>
      </article>
      <article>
        <div role="group">
          <div data-engagement-action="reply"><button id="r2-btn" aria-label="Reply"></button></div>
          <button id="xds-share" data-slot="xds-menu-trigger" aria-label="Share post"></button>
          <button id="xds-other" data-slot="xds-menu-trigger" aria-label="More"></button>
        </div>
      </article>`;
    expect(isShareButton(document.getElementById('s-btn')!)).toBe(true);
    expect(isShareButton(document.getElementById('r-btn')!)).toBe(false);
    expect(isShareButton(document.getElementById('l-btn')!)).toBe(false);
    expect(isShareButton(document.getElementById('xds-share')!)).toBe(true);
    expect(isShareButton(document.getElementById('xds-other')!)).toBe(false);
  });

  it('不把 2026-12 动作栏里的 Grok 按钮、analytics 链接或自家 .fs-views 误判为分享按钮', () => {
    const article = renderTweet('alice', '1');
    const group = article.querySelector('[role="group"]')!;
    group.insertAdjacentHTML(
      'beforeend',
      `
      <div><button id="grok-zh" aria-label="Grok 操作"></button></div>
      <div><button id="grok-en" aria-label="Grok actions"></button></div>
      <div><button id="grok-explain" aria-label="解释这个帖子"></button></div>
      <div><a id="analytics-link" href="/alice/status/1/analytics">120</a></div>
      <div class="fs-views" data-fs-views="1"><button id="fs-views-btn" class="fs-views-btn" aria-label="150 次曝光，查看帖子数据"></button></div>
    `,
    );
    expect(isShareButton(document.getElementById('grok-zh')!)).toBe(false);
    expect(isShareButton(document.getElementById('grok-en')!)).toBe(false);
    expect(isShareButton(document.getElementById('grok-explain')!)).toBe(false);
    expect(isShareButton(document.getElementById('analytics-link')!)).toBe(false);
    expect(isShareButton(document.getElementById('fs-views-btn')!)).toBe(false);
    expect(isShareButton(article.querySelector('.share')!)).toBe(true);
  });
});

describe('createShareMenu', () => {
  let writeText: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    document.body.innerHTML = '';
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('默认注入 fixupx 预览链接与 Markdown 两项，且幂等', async () => {
    const article = renderTweet('alice', '111');
    const dropdown = renderMenu();
    const menu = createShareMenu({ getLanguage: () => 'zh' });
    menu.inject(dropdown, article);
    menu.inject(dropdown, article); // 幂等

    const items = [...dropdown.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)];
    expect(items).toHaveLength(2); // 不是详情页：没有「复制帖子与评论」
    expect(items[0]!.className).toBe('x-item');
    expect(items[0]!.textContent?.trim()).toBe('复制 fixupx 链接');
    expect(items[1]!.textContent?.trim()).toBe('复制为 Markdown');
    expect(items[0]!.querySelector('path')?.getAttribute('d')).not.toBe('native');
    expect(dropdown.firstElementChild).toBe(items[0]);

    items[1]!.click();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining('text of 111\n\n[原帖](https://x.com/alice/status/111)'),
    );
  });

  it('点击预览链接复制对应代理域，按住 Alt 在 FxEmbed 下追加翻译后缀', async () => {
    const article = renderTweet('alice', '1850000000000000001', ''); // 纯媒体无正文也可提取
    const dropdown = renderMenu();
    const menu = createShareMenu({
      getLanguage: () => 'zh',
      getPreviewProvider: () => 'fxtwitter',
    });
    menu.inject(dropdown, article);
    const previewItem = dropdown.querySelector<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)!;
    expect(previewItem.textContent?.trim()).toBe('复制 fxtwitter 链接');

    previewItem.click();
    await Promise.resolve();
    expect(writeText).toHaveBeenLastCalledWith(
      'https://fxtwitter.com/alice/status/1850000000000000001',
    );
    expect(document.querySelector(`.${TOAST_CLASS}`)?.textContent).toBe('已复制 fxtwitter 链接');

    // Alt + 点击：追加 /zh
    menu.inject(dropdown, article);
    const altItem = dropdown.querySelector<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)!;
    altItem.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true }),
    );
    await Promise.resolve();
    expect(writeText).toHaveBeenLastCalledWith(
      'https://fxtwitter.com/alice/status/1850000000000000001/zh',
    );
    expect(document.querySelector(`.${TOAST_CLASS}`)?.textContent).toBe(
      '已复制 fxtwitter 翻译链接（/zh）',
    );

    // vxtwitter 不追加翻译后缀
    menu.dispose();
    expect(document.querySelector(`.${TOAST_CLASS}`)).toBeNull();
    const vxMenu = createShareMenu({
      getLanguage: () => 'en',
      getPreviewProvider: () => 'vxtwitter',
    });
    vxMenu.inject(dropdown, article);
    const vxItem = dropdown.querySelector<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)!;
    expect(vxItem.textContent?.trim()).toBe('Copy vxtwitter link');
    vxItem.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true }),
    );
    await Promise.resolve();
    expect(writeText).toHaveBeenLastCalledWith(
      'https://vxtwitter.com/alice/status/1850000000000000001',
    );
  });

  it('预览设为 off 或推文缺少 postId 时不注入预览链接项', () => {
    const article = renderTweet('alice', '111');
    const dropdown = renderMenu();
    createShareMenu({ getLanguage: () => 'zh', getPreviewProvider: () => 'off' }).inject(
      dropdown,
      article,
    );
    expect(dropdown.querySelectorAll(`[${SHARE_ITEM_ATTRIBUTE}]`)).toHaveLength(1);
    expect(dropdown.querySelector(`[${SHARE_ITEM_ATTRIBUTE}]`)?.textContent?.trim()).toBe(
      '复制为 Markdown',
    );

    const noIdArticle = renderTweet('alice', undefined, 'promoted card');
    const dropdown2 = renderMenu();
    createShareMenu({ getLanguage: () => 'zh', getPreviewProvider: () => 'fixupx' }).inject(
      dropdown2,
      noIdArticle,
    );
    expect(dropdown2.querySelectorAll(`[${SHARE_ITEM_ATTRIBUTE}]`)).toHaveLength(1);
    expect(dropdown2.querySelector(`[${SHARE_ITEM_ATTRIBUTE}]`)?.textContent?.trim()).toBe(
      '复制为 Markdown',
    );
  });

  it('点击我们的菜单项只撤掉自己插入的项，不合成 Escape 去关 X 的其它浮层', async () => {
    const article = renderTweet('alice', '111');
    const dropdown = renderMenu();
    const menu = createShareMenu({ getLanguage: () => 'zh' });
    menu.inject(dropdown, article);
    const onKeyDown = vi.fn();
    document.addEventListener('keydown', onKeyDown);
    try {
      dropdown.querySelector<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)!.click();
      await Promise.resolve();
      expect(onKeyDown).not.toHaveBeenCalled();
      expect(dropdown.querySelector(`[${SHARE_ITEM_ATTRIBUTE}]`)).toBeNull();
      // X 自己的原生项还在，菜单不会被我们弄坏
      expect(dropdown.querySelector('[role="menuitem"]')).not.toBeNull();
    } finally {
      document.removeEventListener('keydown', onKeyDown);
    }
  });

  it('adds the thread item on the focal tweet and includes replies below it', async () => {
    history.replaceState(null, '', '/alice/status/111');
    const main = renderTweet('alice', '111');
    renderTweet('bob', '222');
    const dropdown = renderMenu();
    createShareMenu({ getLanguage: () => 'zh' }).inject(dropdown, main);
    const items = dropdown.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`);
    expect(items).toHaveLength(3);
    items[2]!.click();
    await Promise.resolve();
    expect(writeText.mock.calls[0]![0]).toContain('## 评论（1）');
    expect(writeText.mock.calls[0]![0]).toContain('@bob');
    history.replaceState(null, '', '/');
  });

  it('only injects into a menu opened right after a share click', async () => {
    const article = renderTweet('alice', '111');
    const menu = createShareMenu({ getLanguage: () => 'zh' });
    menu.listen();
    // 点「喜欢」后出现的菜单不注入
    (article.querySelector('[data-testid="like"]') as HTMLElement).click();
    const first = renderMenu();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(first.querySelector(`[${SHARE_ITEM_ATTRIBUTE}]`)).toBeNull();
    first.parentElement!.remove();

    (article.querySelector('.share') as HTMLElement).click();
    const second = renderMenu();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(second.querySelector(`[${SHARE_ITEM_ATTRIBUTE}]`)).not.toBeNull();
    menu.dispose();
  });

  it('模块关掉后不接管分享按钮', async () => {
    const article = renderTweet('alice', '333');
    const menu = createShareMenu({ getLanguage: () => 'zh', isEnabled: () => false });
    menu.listen();
    (article.querySelector('.share') as HTMLElement).click();
    const dropdown = renderMenu();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(dropdown.querySelector(`[${SHARE_ITEM_ATTRIBUTE}]`)).toBeNull();
    menu.dispose();
  });

  it('新版无 data-testid 与无 time 元素时：支持 XDS 菜单注入、去重 id 并从 Snowflake 还原日期', async () => {
    document.body.innerHTML = REDESIGN_TWEET_HTML;
    const menu = createShareMenu({ getLanguage: () => 'zh' });
    menu.listen();
    const shareBtn = document.querySelector<HTMLElement>('[data-engagement-action="share"]')!;
    shareBtn.click();

    const xdsMenu = document.createElement('div');
    xdsMenu.setAttribute('data-slot', 'xds-menu-content');
    xdsMenu.innerHTML = `
      <div role="menuitem" id="radix-item-1" class="xds-item">
        <svg id="radix-icon-1"><path d="native"></path></svg>
        <span id="radix-label-1">复制链接</span>
      </div>`;
    document.body.appendChild(xdsMenu);
    await new Promise((resolve) => setTimeout(resolve, 0));

    const injected = [...xdsMenu.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)];
    expect(injected).toHaveLength(2);
    for (const node of injected) {
      expect(node.hasAttribute('id')).toBe(false);
      expect(node.querySelector('[id]')).toBeNull();
    }
    injected[1]!.click();
    await Promise.resolve();

    const md = writeText.mock.calls[0]![0] as string;
    expect(md).toContain('**Sample Author** (@sample_user)');
    expect(md).toContain('Sample post body.');
    // 1800000000000000001 的 Snowflake 时间是 2024-06-10
    expect(md).toContain('2024-06-10');
    menu.dispose();
  });

  it('忽略页面上第三方扩展预挂载的隐藏 [role="menu"]，等待 X 真正弹出的分享菜单再注入', async () => {
    const article = renderTweet('alice', '111');
    // 模拟第三方字幕扩展预先挂在 body 里的隐藏菜单
    const thirdPartyMenu = document.createElement('div');
    thirdPartyMenu.setAttribute('role', 'menu');
    thirdPartyMenu.style.display = 'none';
    thirdPartyMenu.innerHTML = '<div role="menuitem">字幕选项</div>';
    document.body.appendChild(thirdPartyMenu);

    const menu = createShareMenu({ getLanguage: () => 'zh' });
    menu.listen();
    (article.querySelector('.share') as HTMLElement).click();
    // 同步阶段绝不误注到隐藏菜单里
    expect(thirdPartyMenu.querySelector(`[${SHARE_ITEM_ATTRIBUTE}]`)).toBeNull();

    // 随后 X 渲染出真正的 Dropdown
    const xDropdown = renderMenu();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(thirdPartyMenu.querySelector(`[${SHARE_ITEM_ATTRIBUTE}]`)).toBeNull();
    expect(xDropdown.querySelectorAll(`[${SHARE_ITEM_ATTRIBUTE}]`)).toHaveLength(2);
    menu.dispose();
  });

  it('配置 loadTweetShot 时在「复制为 Markdown」旁注入「推文截图」，点击按需加载并透传 altKey 与 isFocal', async () => {
    history.replaceState(null, '', '/alice/status/1850000000000000001');
    const article = renderTweet('alice', '1850000000000000001', '原生推文截图测试');
    const dropdown = renderMenu();

    const run = vi.fn<TweetShotController['run']>(async () => undefined);
    const closeShot = vi.fn();
    const disposeShot = vi.fn();
    const loadTweetShot = vi.fn(async () => () => ({
      run,
      close: closeShot,
      dispose: disposeShot,
    }));

    try {
      const menu = createShareMenu({
        getLanguage: () => 'zh',
        getPageTheme: () => 'dark',
        loadTweetShot,
      });
      menu.inject(dropdown, article);

      const items = [...dropdown.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)];
      expect(items.map((n) => n.textContent?.trim())).toEqual([
        '复制 fixupx 链接',
        '复制为 Markdown',
        '推文截图',
        '复制帖子与评论',
      ]);
      // 打开菜单时绝不预加载懒加载块
      expect(loadTweetShot).not.toHaveBeenCalled();

      // 普通点击：按需加载并透传 silent: false, isFocal: true
      items[2]!.click();
      expect(loadTweetShot).toHaveBeenCalledTimes(1);

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(run).toHaveBeenCalledTimes(1);
      expect(run.mock.calls[0]![0]).toBe(article);
      expect(run.mock.calls[0]![1]).toEqual({
        lang: 'zh',
        pageTheme: 'dark',
        silent: false,
        isFocal: true,
      });

      // Alt/Option + 点击：触发极速静默模式 silent: true
      const dropdown2 = renderMenu();
      menu.inject(dropdown2, article);
      const shotItem2 = [
        ...dropdown2.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`),
      ][2]!;
      shotItem2.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(loadTweetShot).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledTimes(2);
      expect(run.mock.calls[1]![1]).toEqual({
        lang: 'zh',
        pageTheme: 'dark',
        silent: true,
        isFocal: true,
      });

      menu.closeShot();
      expect(closeShot).toHaveBeenCalledTimes(1);

      menu.dispose();
      expect(disposeShot).toHaveBeenCalledTimes(1);
    } finally {
      history.replaceState(null, '', '/');
    }
  });

  it('英文界面注入 Screenshot tweet 且非详情页透传 isFocal: false', async () => {
    history.replaceState(null, '', '/home');
    const article = renderTweet('alice', '1850000000000000002', 'english shot');
    const dropdown = renderMenu();
    const run = vi.fn<TweetShotController['run']>(async () => undefined);
    const loadTweetShot = vi.fn(async () => () => ({
      run,
      close: vi.fn(),
      dispose: vi.fn(),
    }));
    const menu = createShareMenu({
      getLanguage: () => 'en',
      loadTweetShot,
    });
    menu.inject(dropdown, article);
    const items = [...dropdown.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)];
    expect(items.map((n) => n.textContent?.trim())).toEqual([
      'Copy fixupx link',
      'Copy as Markdown',
      'Screenshot tweet',
    ]);
    items[2]!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(run).toHaveBeenCalledWith(article, {
      lang: 'en',
      pageTheme: 'light',
      silent: false,
      isFocal: false,
    });
    menu.dispose();
    history.replaceState(null, '', '/');
  });

  it('2026-12 x-web Sprite 菜单 SVG 带 fill="none" 时重置 viewBox/fill 并移除 stroke，4 个注入图标均可见', () => {
    history.replaceState(null, '', '/sample_user/status/1800000000000000001');
    try {
      document.body.innerHTML = REDESIGN_TWEET_HTML;
      const article = document.querySelector('article')!;
      const xdsMenu = document.createElement('div');
      xdsMenu.setAttribute('data-slot', 'xds-menu-content');
      xdsMenu.innerHTML = `
        <div role="menuitem" class="xds-item">
          <svg fill="none" stroke="currentColor" viewBox="0 0 20 20"><use href="#icon-link"></use></svg>
          <span>Copy link</span>
        </div>`;
      document.body.appendChild(xdsMenu);

      const loadTweetShot = vi.fn(async () => () => ({
        run: vi.fn(async () => undefined),
        close: vi.fn(),
        dispose: vi.fn(),
      }));
      const menu = createShareMenu({ getLanguage: () => 'zh', loadTweetShot });
      menu.inject(xdsMenu, article);

      const injected = [...xdsMenu.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)];
      expect(injected).toHaveLength(4);
      for (const item of injected) {
        const svg = item.querySelector('svg');
        expect(svg).not.toBeNull();
        expect(svg!.getAttribute('viewBox')).toBe('0 0 24 24');
        expect(svg!.getAttribute('fill')).toBe('currentColor');
        expect(svg!.hasAttribute('stroke')).toBe(false);
        expect(svg!.querySelector('use')).toBeNull();
        expect(svg!.querySelector('path')?.getAttribute('d')).toBeTruthy();
      }
      menu.dispose();
    } finally {
      history.replaceState(null, '', '/');
    }
  });

  it('2026-12-20 x-web xds-menu-item（span 包 SVG + div 放文字）：保留图标且不拼接原生文案', () => {
    const article = renderTweet('alice', '111');
    const xdsMenu = document.createElement('div');
    xdsMenu.setAttribute('data-slot', 'xds-menu-content');
    xdsMenu.innerHTML = `
      <div>
        <div role="menuitem" tabindex="-1" data-slot="xds-menu-item" class="xds-item">
          <span class="relative shrink-0"><svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><use href="#icon-chat"></use></svg></span>
          <div class="relative min-w-0 flex-1">通过聊天发送</div>
        </div>
      </div>`;
    document.body.appendChild(xdsMenu);

    const loadTweetShot = vi.fn(async () => () => ({
      run: vi.fn(async () => undefined),
      close: vi.fn(),
      dispose: vi.fn(),
    }));
    const menu = createShareMenu({ getLanguage: () => 'zh', loadTweetShot });
    menu.inject(xdsMenu, article);

    const injected = [...xdsMenu.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)];
    expect(injected.map((el) => el.textContent?.trim())).toEqual([
      '复制 fixupx 链接',
      '复制为 Markdown',
      '推文截图',
    ]);
    for (const item of injected) {
      expect(item.textContent).not.toContain('通过聊天发送');
      const svg = item.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg!.getAttribute('fill')).toBe('currentColor');
      expect(svg!.querySelector('path')?.getAttribute('d')).toBeTruthy();
    }
    menu.dispose();
  });

  it('剥离克隆菜单项的原生 aria-label/data-testid，清除 SVG 旁裸文本残余，并在推文不可读时弹 toast', async () => {
    const article = renderTweet('alice', '111');
    const xdsMenu = document.createElement('div');
    xdsMenu.setAttribute('data-slot', 'xds-menu-content');
    xdsMenu.innerHTML = `
      <div role="menuitem" aria-label="通过聊天发送" data-testid="native-share" data-slot="xds-menu-item">
        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-label="icon"><use href="#icon-chat"></use></svg>
        通过聊天发送
        <span data-testid="native-sub" aria-label="sub"></span>
      </div>`;
    document.body.appendChild(xdsMenu);

    const menu = createShareMenu({ getLanguage: () => 'zh' });
    menu.inject(xdsMenu, article);
    const injected = [...xdsMenu.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)];
    expect(injected).toHaveLength(2);
    for (const item of injected) {
      expect(item.hasAttribute('aria-label')).toBe(false);
      expect(item.hasAttribute('data-testid')).toBe(false);
      expect(item.querySelector('[aria-label]')).toBeNull();
      expect(item.querySelector('[data-testid]')).toBeNull();
      expect(item.textContent).not.toContain('通过聊天发送');
    }

    // 推文内容不可读时弹出 toast 而不是静默无响应
    const brokenArticle = document.createElement('article');
    document.body.appendChild(brokenArticle);
    const brokenMenu = renderMenu();
    menu.inject(brokenMenu, brokenArticle);
    const mdItem = brokenMenu.querySelector<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`);
    expect(mdItem?.textContent?.trim()).toBe('复制为 Markdown');
    mdItem!.click();
    expect(document.querySelector(`.${TOAST_CLASS}`)?.textContent).toBe('未识别到推文内容');
    menu.dispose();
  });

  it('supports injecting dynamic extra items into share menu instead of tweet action bar', () => {
    const onSelect = vi.fn();
    const article = renderTweet('alice', '888');
    const dropdown = renderMenu();
    const menu = createShareMenu({
      getLanguage: () => 'zh',
      getExtraItems: () => [
        {
          label: '下载媒体',
          icon: 'M12 4v10',
          onSelect,
        },
      ],
    });
    menu.inject(dropdown, article);
    const items = [...dropdown.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)];
    const dlItem = items.find((el) => el.textContent?.trim() === '下载媒体');
    expect(dlItem).toBeTruthy();
    dlItem!.click();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]?.[0]).toBe(article);
    menu.dispose();
  });

  it('真机 @base-ui/react 时序：pointerdown 同步挂载可见 XDS 菜单后再触发 click，100% 注入且不重复', async () => {
    history.replaceState(null, '', '/sample_user/status/1800000000000000001');
    try {
      document.body.innerHTML = REDESIGN_TWEET_HTML;
      const loadTweetShot = vi.fn(async () => () => ({
        run: vi.fn(async () => undefined),
        close: vi.fn(),
        dispose: vi.fn(),
      }));
      const menu = createShareMenu({ getLanguage: () => 'zh', loadTweetShot });
      menu.listen();

      const shareBtn = document.querySelector<HTMLElement>('[data-engagement-action="share"]')!;
      // 模拟 @base-ui/react 在 pointerdown 冒泡阶段立即挂载并显示 [data-slot="xds-menu-content"]
      shareBtn.addEventListener('pointerdown', () => {
        const xdsMenu = document.createElement('div');
        xdsMenu.setAttribute('data-slot', 'xds-menu-content');
        xdsMenu.setAttribute('data-open', '');
        xdsMenu.innerHTML = `
          <div data-slot="xds-menu-item" tabindex="-1">
            <span><svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><use href="#icon-chat"></use></svg></span>
            <div>通过聊天发送</div>
          </div>`;
        document.body.appendChild(xdsMenu);
      });

      // 1) pointerdown 先触发，XDS 菜单在 click 之前就已经在 DOM 中可见
      shareBtn.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          pointerType: 'mouse',
        }),
      );
      // 2) 紧接着浏览器派发 click（此时新菜单已在 DOM 中可见，绝不能被 preExistingVisible 误杀）
      shareBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));

      const xdsMenu = document.querySelector('[data-slot="xds-menu-content"]')!;
      const injected = [...xdsMenu.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)];
      expect(injected.map((el) => el.textContent?.trim())).toEqual([
        '复制 fixupx 链接',
        '复制为 Markdown',
        '推文截图',
        '复制帖子与评论',
      ]);
      // 点击同一按钮的 click 不会导致重复注入
      expect(injected).toHaveLength(4);
      menu.dispose();
    } finally {
      history.replaceState(null, '', '/');
    }
  });

  it('兼容 aria-controls 精准定位、仅带 data-slot="xds-menu-item" 的菜单项，以及 data-state 切换可见', async () => {
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/alice">Alice</a></div>
        <a href="/alice/status/1850000000000000099"><time datetime="2026-12-30T08:00:00.000Z">1h</time></a>
        <div data-testid="tweetText">XDS state toggle test</div>
        <div role="group">
          <div data-engagement-action="like"><button aria-label="喜欢"></button></div>
          <button id="xds-share-btn" aria-haspopup="menu" aria-label="分享此帖子" aria-controls="xds-share-menu"></button>
        </div>
      </article>
      <div id="xds-share-menu" data-slot="xds-menu-content" data-state="closed">
        <div data-slot="xds-menu-item">
          <span><svg fill="none" viewBox="0 0 24 24"><use href="#icon-link"></use></svg></span>
          <div>复制链接</div>
        </div>
      </div>`;

    const shareBtn = document.getElementById('xds-share-btn')!;
    expect(isShareButton(shareBtn)).toBe(true);

    const loadTweetShot = vi.fn(async () => () => ({
      run: vi.fn(async () => undefined),
      close: vi.fn(),
      dispose: vi.fn(),
    }));
    const menu = createShareMenu({ getLanguage: () => 'zh', loadTweetShot });
    menu.listen();

    // 点击分享按钮（菜单此时处于 data-state="closed"，不在 preExistingVisible 中）
    shareBtn.click();
    const xdsMenu = document.getElementById('xds-share-menu')!;
    expect(xdsMenu.querySelector(`[${SHARE_ITEM_ATTRIBUTE}]`)).toBeNull();

    // 随后 XDS 仅切换 data-state="open" + data-open 使预挂载菜单可见
    xdsMenu.setAttribute('data-state', 'open');
    xdsMenu.setAttribute('data-open', '');
    await new Promise((resolve) => setTimeout(resolve, 0));

    const injected = [...xdsMenu.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)];
    expect(injected.map((el) => el.textContent?.trim())).toEqual([
      '复制 fixupx 链接',
      '复制为 Markdown',
      '推文截图',
    ]);
    menu.dispose();
  });

  it('无 pointerdown 时若按钮已 aria-expanded="true" 且 aria-controls 指向已开 XDS 菜单，仍可直接注入', () => {
    document.body.innerHTML = REDESIGN_TWEET_HTML;
    const shareBtn = document.querySelector<HTMLElement>('[data-engagement-action="share"]')!;
    shareBtn.setAttribute('aria-expanded', 'true');
    shareBtn.setAttribute('aria-controls', 'xds-controlled-menu');

    const xdsMenu = document.createElement('div');
    xdsMenu.id = 'xds-controlled-menu';
    xdsMenu.setAttribute('data-slot', 'xds-menu-content');
    xdsMenu.innerHTML = `
      <div data-slot="xds-menu-item">
        <svg viewBox="0 0 24 24"><path d="native"></path></svg>
        <div>复制链接</div>
      </div>`;
    document.body.appendChild(xdsMenu);

    const loadTweetShot = vi.fn(async () => () => ({
      run: vi.fn(async () => undefined),
      close: vi.fn(),
      dispose: vi.fn(),
    }));
    const menu = createShareMenu({ getLanguage: () => 'zh', loadTweetShot });
    menu.listen();

    // 菜单在 click 前已可见，通过 aria-controls 精准命中并注入
    shareBtn.click();
    const injected = [...xdsMenu.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)];
    expect(injected.map((el) => el.textContent?.trim())).toEqual([
      '复制 fixupx 链接',
      '复制为 Markdown',
      '推文截图',
    ]);
    menu.dispose();
  });

  it('2026-12 真机 @base-ui/react 反向关联：菜单带 aria-labelledby="<trigger.id>" 与 data-share-menu="" 时精准注入', () => {
    document.body.innerHTML = REDESIGN_TWEET_HTML;
    const shareBtn = document.querySelector<HTMLElement>('[data-engagement-action="share"]')!;
    shareBtn.id = 'xds-trigger-share-42';

    const portal = document.createElement('div');
    portal.setAttribute('data-base-ui-portal', '');
    portal.innerHTML = `
      <div role="menu" data-slot="xds-menu-content" data-share-menu="" data-open="" aria-labelledby="xds-trigger-share-42">
        <div role="menuitem" data-slot="xds-menu-item">
          <span><svg fill="none" viewBox="0 0 24 24"><use href="#icon-link"></use></svg></span>
          <div>复制链接</div>
        </div>
      </div>`;
    document.body.appendChild(portal);

    const loadTweetShot = vi.fn(async () => () => ({
      run: vi.fn(async () => undefined),
      close: vi.fn(),
      dispose: vi.fn(),
    }));
    const menu = createShareMenu({ getLanguage: () => 'zh', loadTweetShot });
    menu.listen();

    shareBtn.click();
    const xdsMenu = portal.querySelector('[data-slot="xds-menu-content"]')!;
    const injected = [...xdsMenu.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)];
    expect(injected.map((el) => el.textContent?.trim())).toEqual([
      '复制 fixupx 链接',
      '复制为 Markdown',
      '推文截图',
    ]);
    menu.dispose();
  });

  it('2026-12 真机媒体灯箱（/status/<id>/photo/1）：[role="dialog"] 底部脱离 <article> 的分享按钮仍可匹配主帖并注入', async () => {
    history.replaceState(null, '', '/Baidaidai_GFWD/status/2138217919926657277/photo/1');
    try {
      document.body.innerHTML = `
        <div role="dialog" aria-label="媒体浏览器">
          <div class="media-stage">
            <div role="group">
              <div data-engagement-action="like"><button type="button" aria-label="喜欢">2</button></div>
              <div>
                <button id="lightbox-share-btn" data-engagement-action="share" type="button" aria-haspopup="menu" aria-expanded="false" data-slot="xds-menu-trigger" aria-label="分享">
                  <span><svg viewBox="0 0 24 24"><use href="#icon-share-ios"></use></svg></span>
                </button>
              </div>
            </div>
          </div>
          <aside>
            <article class="flex flex-col gap-1">
              <div class="x-middot-group">
                <a href="/Baidaidai_GFWD"><span>白呆呆</span></a>
                <a href="/Baidaidai_GFWD"><span>@Baidaidai_GFWD</span></a>
              </div>
              <div class="whitespace-pre-wrap wrap-anywhere">这张图片拍摄于一款2020年发布的手机</div>
              <a href="/Baidaidai_GFWD/status/2138217919926657277"><time datetime="2026-12-30T10:00:00.000Z">18:00</time></a>
              <div role="group">
                <div data-engagement-action="like"><button type="button" aria-label="喜欢">2</button></div>
                <button data-engagement-action="share" type="button" aria-label="分享"></button>
              </div>
            </article>
          </aside>
        </div>`;

      const shareBtn = document.getElementById('lightbox-share-btn')!;
      const useTarget = shareBtn.querySelector('use')!;
      expect(isShareButton(shareBtn)).toBe(true);

      const loadTweetShot = vi.fn(async () => () => ({
        run: vi.fn(async () => undefined),
        close: vi.fn(),
        dispose: vi.fn(),
      }));
      const menu = createShareMenu({ getLanguage: () => 'zh', loadTweetShot });
      menu.listen();

      // 模拟真机慢点击：pointerdown 打在 <use> 上，@base-ui/react 随即在 portal 挂载 5 项原生菜单（含「帖子照片」）
      useTarget.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }),
      );
      shareBtn.setAttribute('aria-expanded', 'true');
      shareBtn.setAttribute('aria-controls', 'lightbox-share-menu');

      const portal = document.createElement('div');
      portal.setAttribute('data-base-ui-portal', '');
      portal.innerHTML = `
        <div id="lightbox-share-menu" role="menu" aria-labelledby="lightbox-share-btn" data-slot="xds-menu-content" data-share-menu="" data-starting-style="" data-open="">
          <div class="min-h-0 overflow-y-auto p-1">
            <div>
              <div role="menuitem" data-slot="xds-menu-item"><span><svg viewBox="0 0 24 24"><use href="#icon-chat"></use></svg></span><div>通过聊天发送</div></div>
              <div role="menuitem" data-slot="xds-menu-item"><span><svg viewBox="0 0 24 24"><use href="#icon-link"></use></svg></span><div>复制链接</div></div>
              <div role="menuitem" data-slot="xds-menu-item"><span><svg viewBox="0 0 24 24"><use href="#icon-share"></use></svg></span><div>帖子分享途径…</div></div>
              <div role="menuitem" data-slot="xds-menu-item"><span><svg viewBox="0 0 24 24"><use href="#icon-bm"></use></svg></span><div>添加到书签文件夹</div></div>
              <div role="menuitem" data-slot="xds-menu-item"><span><svg viewBox="0 0 24 24"><use href="#icon-photo"></use></svg></span><div>帖子照片</div></div>
            </div>
          </div>
        </div>`;
      document.body.appendChild(portal);
      await new Promise((resolve) => setTimeout(resolve, 0));

      // 150ms 后 click 到达，不重复注入
      useTarget.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      const xdsMenu = document.getElementById('lightbox-share-menu')!;
      const injected = [...xdsMenu.querySelectorAll<HTMLElement>(`[${SHARE_ITEM_ATTRIBUTE}]`)];
      expect(injected.map((el) => el.textContent?.trim())).toEqual([
        '复制 fixupx 链接',
        '复制为 Markdown',
        '推文截图',
        '复制帖子与评论',
      ]);
      menu.dispose();
    } finally {
      history.replaceState(null, '', '/');
    }
  });
});

describe('scrollToPost', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('scrolls and flashes the cell when the post is on the page', () => {
    const article = renderTweet('alice', '111');
    const cell = article.parentElement!;
    const scroll = vi.fn();
    cell.scrollIntoView = scroll;
    expect(scrollToPost('111')).toBe(true);
    expect(scroll).toHaveBeenCalled();
    expect(cell.hasAttribute('data-fs-flash')).toBe(true);
    expect(scrollToPost('999')).toBe(false);
  });
});
