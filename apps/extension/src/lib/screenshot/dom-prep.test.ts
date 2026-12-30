// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  collectCaptureMetadata,
  prepareDomForCapture,
  SHOT_PREP_STYLE_ID,
  waitForTargetImages,
} from './dom-prep';

function mockRect(el: Element, rect: { left: number; top: number; width: number; height: number }) {
  const domRect = {
    x: rect.left,
    y: rect.top,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    toJSON: () => rect,
  } as DOMRect;
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(domRect);
}

function buildTweetArticle(opts: {
  handle: string;
  postId: string;
  text: string;
  hasShowMore?: boolean;
  hasTranslationNoise?: boolean;
  hasQuote?: boolean;
}): HTMLElement {
  const article = document.createElement('article');
  article.setAttribute('data-testid', 'tweet');
  article.innerHTML = `
    <div data-testid="Tweet-User-Avatar"><img src="https://pbs.twimg.com/profile/a.jpg" /></div>
    <div data-testid="User-Name">
      <a href="/${opts.handle}"><span>${opts.handle}</span></a>
      <a href="/${opts.handle}/status/${opts.postId}"><time datetime="2026-12-30T00:00:00.000Z">1h</time></a>
    </div>
    <button data-testid="caret" aria-label="More">...</button>
    <button aria-label="Explain this post with Grok">Grok</button>
    <div data-testid="tweetText">${opts.text}</div>
    ${opts.hasShowMore ? '<button data-testid="tweet-text-show-more-link">Show more</button>' : ''}
    ${opts.hasTranslationNoise ? '<button class="trans-row">评价此翻译</button>' : ''}
    ${
      opts.hasQuote
        ? `<div data-slot="embedded-tweet-frame">
             <div data-testid="Tweet-User-Avatar"><img src="https://pbs.twimg.com/profile/q.jpg" /></div>
             <div data-testid="User-Name"><a href="/quoted"><span>quoted</span></a></div>
           </div>`
        : ''
    }
    <div role="group">
      <button data-testid="unlike" aria-label="Liked">♥</button>
      <button data-testid="removeBookmark" aria-label="Bookmarked">🔖</button>
      <div data-fs-action="ai-check">AI</div>
      <span class="fs-views">1.2K</span>
    </div>
  `;
  return article;
}

afterEach(() => {
  document.body.innerHTML = '';
  document.head.innerHTML = '';
  vi.restoreAllMocks();
});

describe('screenshot/dom-prep', () => {
  it('injects temporary styles, hides excluded replies & clean-mode noise, and restores 100% idempotently', async () => {
    const primary = document.createElement('div');
    primary.setAttribute('data-testid', 'primaryColumn');

    const stickyHeader = document.createElement('div');
    stickyHeader.style.position = 'sticky';
    stickyHeader.textContent = 'Post';
    primary.appendChild(stickyHeader);

    const cell1 = document.createElement('div');
    cell1.setAttribute('data-testid', 'cellInnerDiv');
    const main = buildTweetArticle({
      handle: 'alice',
      postId: '1001',
      text: 'Main tweet',
      hasTranslationNoise: true,
    });
    cell1.appendChild(main);
    primary.appendChild(cell1);

    const cell2 = document.createElement('div');
    cell2.setAttribute('data-testid', 'cellInnerDiv');
    const junk = buildTweetArticle({ handle: 'spam', postId: '1002', text: 'Junk reply' });
    cell2.appendChild(junk);
    primary.appendChild(cell2);

    const cell3 = document.createElement('div');
    cell3.setAttribute('data-testid', 'cellInnerDiv');
    const keptReply = buildTweetArticle({ handle: 'bob', postId: '1003', text: 'Good reply' });
    cell3.appendChild(keptReply);
    primary.appendChild(cell3);

    document.body.appendChild(primary);

    const prep = await prepareDomForCapture([main, keptReply], {
      excludedArticles: [junk],
      cleanMode: true,
      autoExpandMore: false,
      imageWaitTimeoutMs: 50,
    });

    const styleEl = document.getElementById(SHOT_PREP_STYLE_ID);
    expect(styleEl).not.toBeNull();
    expect(styleEl!.textContent).toContain('[data-fs-action]');
    expect(styleEl!.textContent).toContain('.fs-views');
    expect(styleEl!.textContent).toContain('[data-testid="caret"]');
    expect(styleEl!.textContent).toContain('[data-testid="unlike"]');
    expect(styleEl!.textContent).toContain('header[role="banner"]');

    // 吸顶条被标记隐藏
    expect(stickyHeader.getAttribute('data-fs-shot-hidden-chrome')).toBe('1');
    // 排除评论所在 cell 被标记 display:none
    expect(cell2.getAttribute('data-fs-shot-excluded')).toBe('1');
    // 翻译评价行被标记隐藏
    expect(main.querySelector('.trans-row')?.getAttribute('data-fs-shot-clean-hidden')).toBe('1');

    // 幂等还原
    prep.restore();
    prep.restore();

    expect(document.getElementById(SHOT_PREP_STYLE_ID)).toBeNull();
    expect(stickyHeader.hasAttribute('data-fs-shot-hidden-chrome')).toBe(false);
    expect(cell2.hasAttribute('data-fs-shot-excluded')).toBe(false);
    expect(main.querySelector('.trans-row')?.hasAttribute('data-fs-shot-clean-hidden')).toBe(false);
    expect(main.hasAttribute('data-fs-shot-target')).toBe(false);
  });

  it('clicks show-more links when autoExpandMore is enabled', async () => {
    const main = buildTweetArticle({
      handle: 'alice',
      postId: '2001',
      text: 'Long tweet...',
      hasShowMore: true,
    });
    document.body.appendChild(main);

    const btn = main.querySelector<HTMLButtonElement>('[data-testid="tweet-text-show-more-link"]')!;
    const clickSpy = vi.fn(() => {
      btn.remove();
    });
    btn.addEventListener('click', clickSpy);

    const prep = await prepareDomForCapture([main], {
      cleanMode: false,
      autoExpandMore: true,
      expandWaitMs: 50,
      imageWaitTimeoutMs: 20,
    });
    try {
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(prep.expandedCount).toBe(1);
    } finally {
      prep.restore();
    }
  });

  it('waits for images with timeout safeguard so broken images never hang', async () => {
    const main = document.createElement('article');
    const img = document.createElement('img');
    img.setAttribute('src', 'https://pbs.twimg.com/media/slow.jpg');
    Object.defineProperty(img, 'complete', { value: false, configurable: true });
    main.appendChild(img);
    document.body.appendChild(main);

    const start = Date.now();
    await waitForTargetImages([main], 35);
    expect(Date.now() - start).toBeLessThan(300);
  });

  it('collects ArticleBreaks and AnonymizeZones only for non-focal-author replies (excluding quotes)', () => {
    const main = buildTweetArticle({
      handle: 'alice',
      postId: '3001',
      text: 'Focal post',
      hasQuote: true,
    });
    const authorSelfReply = buildTweetArticle({
      handle: 'Alice',
      postId: '3002',
      text: 'Author thread #2',
    });
    const strangerReply = buildTweetArticle({
      handle: 'bob_dev',
      postId: '3003',
      text: 'Stranger comment',
      hasQuote: true,
    });
    document.body.append(main, authorSelfReply, strangerReply);

    mockRect(main, { left: 100, top: 200, width: 600, height: 180 });
    mockRect(authorSelfReply, { left: 100, top: 380, width: 600, height: 120 });
    mockRect(strangerReply, { left: 100, top: 500, width: 600, height: 140 });

    const strangerAvatar = strangerReply.querySelector('[data-testid="Tweet-User-Avatar"]')!;
    const strangerName = strangerReply.querySelector('[data-testid="User-Name"]')!;
    mockRect(strangerAvatar, { left: 116, top: 512, width: 40, height: 40 });
    mockRect(strangerName, { left: 168, top: 512, width: 220, height: 22 });

    const { articleBreaks, anonymizeZones } = collectCaptureMetadata(
      [main, authorSelfReply, strangerReply],
      '@alice',
      200,
      2,
      { baseLeft: 100, focalArticle: main, focalPostId: '3001' },
    );

    expect(articleBreaks).toEqual([
      { index: 0, postId: '3001', top: 0, bottom: 180, isFocal: true, isAuthor: true },
      { index: 1, postId: '3002', top: 180, bottom: 300, isFocal: false, isAuthor: true },
      { index: 2, postId: '3003', top: 300, bottom: 440, isFocal: false, isAuthor: false },
    ]);

    // 仅路人 bob_dev 生成 avatar + identity 两个打码区；主帖与作者自回复不打码，引用卡内头像不误伤
    expect(anonymizeZones).toEqual([
      { x: 16, y: 312, width: 40, height: 40, kind: 'avatar' },
      { x: 68, y: 312, width: 220, height: 22, kind: 'identity' },
    ]);
  });
});
