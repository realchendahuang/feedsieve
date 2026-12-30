// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REDESIGN_2026_12_FOCAL_DETAIL_HTML } from '../../../../../fixtures/x/timeline/redesign';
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

  it('fully supports 2026-12 XDS DOM without data-testid (sticky in <main>, aside/nav/dock, plain Show more, aria-pressed, and precise anonymize zones)', async () => {
    vi.stubGlobal('location', new URL('https://x.com/focal_op/status/2137891227626614895'));
    document.body.innerHTML = REDESIGN_2026_12_FOCAL_DETAIL_HTML;

    const focal = document.getElementById('focal-post')!;
    const reply = document.getElementById('reply-bob')!;
    const stickyHeader = document.querySelector('main > div.sticky')!;
    const aside = document.querySelector('aside')!;
    const nav = document.querySelector('nav')!;
    const showMoreBtn = [...focal.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === '显示更多',
    )!;
    const showMoreSpy = vi.fn(() => {
      showMoreBtn.remove();
    });
    showMoreBtn.addEventListener('click', showMoreSpy);

    const prep = await prepareDomForCapture([focal, reply], {
      cleanMode: true,
      autoExpandMore: true,
      expandWaitMs: 50,
      imageWaitTimeoutMs: 20,
    });

    try {
      // 无 testid 的纯文本「显示更多」按钮已触发自动展开
      expect(showMoreSpy).toHaveBeenCalledTimes(1);
      expect(prep.expandedCount).toBe(1);

      // 无 primaryColumn 时，<main> 内吸顶条、右侧 <aside>、左侧 <nav> 均被隐藏
      expect(stickyHeader.getAttribute('data-fs-shot-hidden-chrome')).toBe('1');
      expect(aside.getAttribute('data-fs-shot-hidden-chrome')).toBe('1');
      expect(nav.getAttribute('data-fs-shot-hidden-chrome')).toBe('1');

      // 样式覆盖 XDS dock、portal 及 aria-pressed="true" 点赞/收藏柔化
      const css = document.getElementById(SHOT_PREP_STYLE_ID)?.textContent ?? '';
      expect(css).toContain('[data-slot="xds-dock"]');
      expect(css).toContain('[data-base-ui-portal]');
      expect(css).toContain('[data-engagement-action="like"] button[aria-pressed="true"]');
      expect(css).toContain('[data-engagement-action="bookmark"] button[aria-pressed="true"]');

      // 右上角 caret 被隐藏，但底部分享按钮完好
      const focalCaret = focal.querySelector('button[aria-label="更多"]')!;
      const focalShare = focal.querySelector('button[aria-label="分享"]')!;
      expect(focalCaret.getAttribute('data-fs-shot-clean-hidden')).toBe('1');
      expect(focalShare.hasAttribute('data-fs-shot-clean-hidden')).toBe(false);

      // 路人打码精准定位到回复者的 .x-avatar 与昵称/@handle 块（排除空占位与嵌套引用帖）
      mockRect(focal, { left: 365, top: 65, width: 566, height: 300 });
      mockRect(reply, { left: 365, top: 380, width: 566, height: 140 });
      const replyAvatar = reply.querySelector('.x-middot-group .x-avatar')!;
      const replyIdentity = reply.querySelector('[data-test-identity="bob"]')!;
      mockRect(replyAvatar, { left: 365, top: 380, width: 40, height: 40 });
      mockRect(replyIdentity, { left: 413, top: 380, width: 140, height: 20 });

      const { anonymizeZones } = collectCaptureMetadata([focal, reply], 'focal_op', 65, 2, {
        baseLeft: 365,
        focalArticle: focal,
        focalPostId: '2137891227626614895',
      });
      expect(anonymizeZones).toEqual([
        { x: 0, y: 315, width: 40, height: 40, kind: 'avatar' },
        { x: 48, y: 315, width: 140, height: 20, kind: 'identity' },
      ]);
    } finally {
      prep.restore();
      vi.unstubAllGlobals();
    }

    expect(stickyHeader.hasAttribute('data-fs-shot-hidden-chrome')).toBe(false);
    expect(aside.hasAttribute('data-fs-shot-hidden-chrome')).toBe(false);
    expect(nav.hasAttribute('data-fs-shot-hidden-chrome')).toBe(false);
  });
});
