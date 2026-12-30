// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REDESIGN_2026_12_FOCAL_DETAIL_HTML } from '../../../../../fixtures/x/timeline/redesign';
import { SHOT_UI_ATTR } from './dom-prep';
import { collectDetailThreadArticles, openTweetRangePicker } from './picker';

function mockRect(el: Element, top: number, height = 160) {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    x: 100,
    y: top,
    left: 100,
    top,
    width: 600,
    height,
    right: 700,
    bottom: top + height,
    toJSON: () => ({}),
  });
}

function makeTweet(handle: string, postId: string, top: number): HTMLElement {
  const article = document.createElement('article');
  article.setAttribute('data-testid', 'tweet');
  article.innerHTML = `
    <div data-testid="User-Name">
      <a href="/${handle}"><span>${handle}</span></a>
      <a href="/${handle}/status/${postId}"><time datetime="2026-12-30T00:00:00.000Z">1h</time></a>
    </div>
    <div data-testid="tweetText">Post ${postId}</div>
  `;
  mockRect(article, top);
  return article;
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('screenshot/picker', () => {
  it('collects focal article, replies below, and consecutive author thread', () => {
    const above = makeTweet('other', '100', 0);
    const focal = makeTweet('alice', '101', 160);
    const author2 = makeTweet('Alice', '102', 320);
    const bob = makeTweet('bob', '103', 480);
    const authorLater = makeTweet('alice', '104', 640);
    document.body.append(above, focal, author2, bob, authorLater);

    const { all, authorThread } = collectDetailThreadArticles(focal);
    expect(all).toEqual([focal, author2, bob, authorLater]);
    expect(authorThread).toEqual([focal, author2]);
  });

  it('highlights hovered range, lets user exclude junk reply, and resolves on toolbar confirm', async () => {
    const focal = makeTweet('alice', '201', 100);
    const junk = makeTweet('spammer', '202', 260);
    const good = makeTweet('bob', '203', 420);
    document.body.append(focal, junk, good);

    const promise = openTweetRangePicker({
      focalArticle: focal,
      lang: 'zh',
      pageTheme: 'light',
    });

    const host = document.querySelector(`[${SHOT_UI_ATTR}="picker"]`)!;
    expect(host).not.toBeNull();
    const shadow = host.shadowRoot!;

    // 默认仅高亮主帖
    expect(shadow.querySelectorAll('.fs-picker-box')).toHaveLength(1);
    expect(shadow.querySelector('[data-action="confirm"]')?.textContent).toBe('截选中 1 条');

    // 悬停到第 3 条回复 -> 实时高亮 3 条
    good.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    expect(shadow.querySelectorAll('.fs-picker-box')).toHaveLength(3);
    expect(shadow.querySelector('[data-action="confirm"]')?.textContent).toBe('截选中 3 条');

    // 踢除中间废楼（index=1）
    const excludeJunkBtn = shadow.querySelector<HTMLButtonElement>('[data-exclude-index="1"]')!;
    expect(excludeJunkBtn).not.toBeNull();
    excludeJunkBtn.click();
    expect(shadow.querySelector('[data-action="confirm"]')?.textContent).toBe('截选中 2 条');

    // 点顶栏「截选中 2 条」确认
    shadow.querySelector<HTMLButtonElement>('[data-action="confirm"]')!.click();
    const result = await promise;

    expect(result).toEqual({
      articles: [focal, good],
      excluded: [junk],
    });
    expect(document.querySelector(`[${SHOT_UI_ATTR}="picker"]`)).toBeNull();
  });

  it('supports clicking a reply directly to confirm range', async () => {
    const focal = makeTweet('alice', '301', 100);
    const reply1 = makeTweet('bob', '302', 260);
    const reply2 = makeTweet('carol', '303', 420);
    document.body.append(focal, reply1, reply2);

    const promise = openTweetRangePicker({
      focalArticle: focal,
      lang: 'en',
      pageTheme: 'dark',
    });

    reply1.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    const result = await promise;
    expect(result).toEqual({
      articles: [focal, reply1],
      excluded: [],
    });
  });

  it('supports focal-only, author-thread, and Escape cancellation', async () => {
    const focal = makeTweet('alice', '401', 100);
    const author2 = makeTweet('alice', '402', 260);
    const bob = makeTweet('bob', '403', 420);
    document.body.append(focal, author2, bob);

    // 1. 主帖 + 作者串推
    const p1 = openTweetRangePicker({ focalArticle: focal, lang: 'zh', pageTheme: 'dim' });
    document
      .querySelector(`[${SHOT_UI_ATTR}="picker"]`)!
      .shadowRoot!.querySelector<HTMLButtonElement>('[data-action="author-thread"]')!
      .click();
    expect(await p1).toEqual({ articles: [focal, author2], excluded: [] });

    // 2. 仅主帖
    const p2 = openTweetRangePicker({ focalArticle: focal, lang: 'zh', pageTheme: 'light' });
    bob.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    document
      .querySelector(`[${SHOT_UI_ATTR}="picker"]`)!
      .shadowRoot!.querySelector<HTMLButtonElement>('[data-action="focal-only"]')!
      .click();
    expect(await p2).toEqual({ articles: [focal], excluded: [] });

    // 3. Escape 取消
    const p3 = openTweetRangePicker({ focalArticle: focal, lang: 'en', pageTheme: 'dark' });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(await p3).toBeNull();
    expect(document.querySelector(`[${SHOT_UI_ATTR}="picker"]`)).toBeNull();
  });

  it('collects 2026-12 XDS reply[role=none], skips nested embedded-tweet-frame article, and resolves clicks inside quoted tweet to parent reply', async () => {
    vi.stubGlobal('location', new URL('https://x.com/focal_op/status/2137891227626614895'));
    document.body.innerHTML = REDESIGN_2026_12_FOCAL_DETAIL_HTML;

    const focal = document.getElementById('focal-post')!;
    const reply = document.getElementById('reply-bob')!;
    const quotedArticle = document.getElementById('quoted-inside-reply')!;
    mockRect(focal, 65, 300);
    mockRect(reply, 380, 180);

    try {
      const { all, authorThread } = collectDetailThreadArticles(focal);
      expect(all).toEqual([focal, reply]);
      expect(authorThread).toEqual([focal]);

      const promise = openTweetRangePicker({
        focalArticle: focal,
        lang: 'zh',
        pageTheme: 'dark',
      });

      // 在嵌套引用卡内部触发悬停与点击，应穿透回外层回复 reply-bob 而非失配
      quotedArticle.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      const host = document.querySelector(`[${SHOT_UI_ATTR}="picker"]`)!;
      expect(host.shadowRoot!.querySelectorAll('.fs-picker-box')).toHaveLength(2);

      // pointerdown 应被捕获层截停，防止触发底层 XDS 菜单
      const replyChild = reply.querySelector('button[aria-label="更多"]')!;
      const childPointerSpy = vi.fn();
      replyChild.addEventListener('pointerdown', childPointerSpy);
      replyChild.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
      expect(childPointerSpy).not.toHaveBeenCalled();

      quotedArticle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      expect(await promise).toEqual({
        articles: [focal, reply],
        excluded: [],
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
