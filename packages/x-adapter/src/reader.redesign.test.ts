// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  REDESIGN_2026_12_FOCAL_DETAIL_HTML,
  REDESIGN_2026_12_ZERO_ENGAGEMENT_TWEET_HTML,
  REDESIGN_TWEET_HTML,
} from '../../../fixtures/x/timeline/redesign';
import {
  extractFeedItem,
  extractTweetIdentity,
  extractTweetTime,
  findTweetActionGroup,
  findTweetAvatarContainer,
  findTweetAvatarImg,
  findTweetIdentityBlock,
  findTweetMenuButton,
} from './reader';
import { menuSelectors, tweetSelectors } from './selectors/selectors';

function render(): Element {
  document.body.innerHTML = REDESIGN_TWEET_HTML;
  return document.querySelector('article')!;
}

beforeEach(() => vi.stubGlobal('location', new URL('https://x.com/home')));
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('2026-11 X redesign without data-testid', () => {
  it('discovers the captured post but not unrelated article elements', () => {
    const article = render();
    document.body.insertAdjacentHTML('beforeend', '<article><p>Unrelated content</p></article>');
    expect(article.querySelector('[data-testid]')).toBeNull();
    expect([...document.querySelectorAll(tweetSelectors.article)]).toEqual([article]);
  });

  it('extracts identity, display name and body from the captured structure', () => {
    const article = render();
    expect(extractFeedItem(article, 'timeline')).toEqual({
      source: 'x',
      postId: '1800000000000000001',
      author: { handle: 'sample_user', displayName: 'Sample Author' },
      text: 'Sample post body.',
      links: [],
      context: 'timeline',
    });
    expect(extractTweetIdentity(article)).toEqual({
      postId: '1800000000000000001',
      author: { handle: 'sample_user' },
    });
    // 无 <time datetime> 时按本帖 postId 用 Twitter Snowflake 公式反推毫秒时间戳
    expect(extractTweetTime(article)).toBe(
      Number((BigInt('1800000000000000001') >> 22n) + 1288834974657n),
    );
  });

  it('keeps the parent author/body/links when a quoted post occurs first', () => {
    const article = render();
    const quote = document.createElement('div');
    quote.setAttribute('role', 'link');
    quote.setAttribute('data-href', '/quoted_user/status/1800000000000000002');
    quote.innerHTML = REDESIGN_TWEET_HTML.replaceAll('sample_user', 'quoted_user')
      .replaceAll('1800000000000000001', '1800000000000000002')
      .replaceAll('Sample post body.', 'Quoted giveaway. <a href="https://t.co/quoted">quoted</a>');
    article.prepend(quote);
    const body = article.querySelectorAll('.whitespace-pre-wrap')[1]!;
    body.insertAdjacentHTML('beforeend', '<img alt="🌸"><a href="https://t.co/own"> own link</a>');
    const item = extractFeedItem(article);
    expect(item?.postId).toBe('1800000000000000001');
    expect(item?.author.handle).toBe('sample_user');
    expect(item?.text).toBe('Sample post body.🌸 own link');
    expect(item?.links.map((link) => link.href)).toEqual(['https://t.co/own']);
  });

  it('does not treat a clickable outer timeline wrapper as a quoted post', () => {
    const article = render();
    const wrapper = document.createElement('div');
    wrapper.setAttribute('role', 'link');
    article.replaceWith(wrapper);
    wrapper.append(article);
    article.querySelector('a[href$="/1800000000000000001"]')!.innerHTML =
      '<time datetime="2026-11-16T08:00:00Z">1小时</time>';
    expect(extractTweetTime(article)).toBe(Date.parse('2026-11-16T08:00:00Z'));
    expect(extractFeedItem(article)?.text).toBe('Sample post body.');
  });

  it('fails closed when a redesign header does not match its post author', () => {
    const article = render();
    article
      .querySelector('a[href$="/1800000000000000001"]')!
      .setAttribute('href', '/different_user/status/1800000000000000001');
    expect(extractFeedItem(article)).toBeNull();
    expect(extractTweetIdentity(article)).toBeNull();
  });

  it('excludes X Article read-view <article> even when it embeds tweets with like actions', () => {
    document.body.innerHTML = `
      <article data-testid="tweet" id="outer">
        <div data-testid="User-Name"><a href="/author">Author</a></div>
        <a href="/author/status/1900000000000000001"><time datetime="2026-11-17T00:00:00Z">1h</time></a>
        <article data-testid="twitterArticleReadView" id="readview">
          ${REDESIGN_TWEET_HTML}
        </article>
        <div role="group"><button data-testid="like">1</button></div>
      </article>`;
    const matched = [...document.querySelectorAll(tweetSelectors.article)].map(
      (n) => n.id || 'embedded',
    );
    expect(matched).toEqual(['outer', 'embedded']);
  });

  it('finds own author avatar on redesign without Tweet-User-Avatar and ignores quote/emoji imgs', () => {
    const article = render();
    article
      .querySelector('.x-avatar')!
      .insertAdjacentHTML(
        'beforeend',
        '<img src="https://abs.twimg.com/sticky/default_profile_images/default_profile_normal.png" />',
      );
    article
      .querySelector('.whitespace-pre-wrap')!
      .insertAdjacentHTML(
        'beforeend',
        '<img alt="🌸" src="https://abs-0.twimg.com/emoji/v2/svg/1f338.svg" />',
      );
    const quote = document.createElement('div');
    quote.setAttribute('role', 'link');
    quote.innerHTML = `
      <a href="/other"><img src="https://pbs.twimg.com/profile_images/1/quoted.jpg" /></a>
      <a href="/other/status/1800000000000000009">1h</a>`;
    article.prepend(quote);
    expect(findTweetAvatarImg(article)?.getAttribute('src')).toContain('default_profile_images');
  });

  it('matches XDS and semantic role=menu dropdowns without data-testid="Dropdown"', () => {
    document.body.innerHTML = `
      <div data-slot="xds-menu-content" id="xds"><div role="menuitem">Share</div></div>
      <div role="menu" id="aria"><div role="menuitem">Copy</div></div>`;
    const matched = [...document.querySelectorAll(menuSelectors.dropdown)].map((n) => n.id);
    expect(matched).toEqual(['xds', 'aria']);
  });

  it('recognizes redesigned detail-page focal tweet where permalink sits below body and header is stacked', () => {
    document.body.innerHTML = `
      <article class="flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <a href="/focal_author"><div class="x-avatar"><img src="https://pbs.twimg.com/profile_images/1/focal.jpg" /></div></a>
            <div class="flex flex-col">
              <div><a href="/focal_author"><div class="font-bold">Focal Name</div></a></div>
              <div><a href="/focal_author"><span>@focal_author</span></a></div>
            </div>
          </div>
          <div class="flex items-center gap-1">
            <button data-slot="xds-menu-trigger" aria-label="更多"></button>
          </div>
        </div>
        <div class="text-body whitespace-pre-wrap wrap-anywhere"><span>Main focal post body.</span></div>
        <div role="link">
          <a href="/quoted_user/status/1800000000000000002">2h</a>
          <div class="whitespace-pre-wrap wrap-anywhere"><span>Quoted text should not leak</span></div>
        </div>
        <div class="meta-row">
          <a href="/focal_author/status/1800000000000000777">上午5:25 · 2026年11月15日</a>
          <a href="/focal_author/status/1800000000000000777/analytics">10K 查看</a>
        </div>
        <div role="group">
          <div data-engagement-action="unlike"><button aria-label="取消点赞"></button></div>
        </div>
      </article>`;
    const article = document.querySelector(tweetSelectors.article)!;
    expect(article).not.toBeNull();
    expect(extractFeedItem(article, 'reply')).toEqual({
      source: 'x',
      postId: '1800000000000000777',
      author: { handle: 'focal_author', displayName: 'Focal Name' },
      text: 'Main focal post body.',
      links: [],
      context: 'reply',
    });
    expect(findTweetAvatarImg(article)?.getAttribute('src')).toContain('focal.jpg');
  });

  it('recognizes redesigned focal tweet when author displayName has Twemoji/affiliate imgs and excludes polls or post-permalink notes', () => {
    document.body.innerHTML = `
      <article class="flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <a href="/emoji_op"><div class="x-avatar"><img src="https://pbs.twimg.com/profile_images/1/op.jpg" /></div></a>
            <div class="flex flex-col">
              <div class="flex items-center gap-1">
                <a href="/emoji_op"><div class="font-bold">🌸甜心<img alt="🚀" src="https://abs-0.twimg.com/emoji/v2/svg/1f680.svg" /></div></a>
                <a href="/org_hq"><img src="https://pbs.twimg.com/profile_images/2/org.jpg" alt="Org" /></a>
              </div>
              <div><a href="/emoji_op"><span>@emoji_op</span></a></div>
            </div>
          </div>
        </div>
        <div class="text-body whitespace-pre-wrap wrap-anywhere"><span>Focal body text only.</span></div>
        <div role="radiogroup">
          <button type="button"><div class="whitespace-pre-wrap wrap-anywhere"><span>Poll option A</span></div></button>
        </div>
        <div class="meta-row">
          <a href="/emoji_op/status/1800000000000000888">上午9:10 · 2026年11月18日</a>
        </div>
        <div class="community-note">
          <div class="whitespace-pre-wrap wrap-anywhere"><span>Community note warning: giveaway scam</span></div>
        </div>
        <div role="group">
          <div data-engagement-action="like"><button aria-label="点赞"></button></div>
        </div>
      </article>`;
    const article = document.querySelector(tweetSelectors.article)!;
    expect(extractFeedItem(article, 'reply')).toEqual({
      source: 'x',
      postId: '1800000000000000888',
      author: { handle: 'emoji_op', displayName: '🌸甜心🚀' },
      text: 'Focal body text only.',
      links: [],
      context: 'reply',
    });
    expect(findTweetAvatarImg(article)?.getAttribute('src')).toContain('op.jpg');
  });

  it('extracts redesigned promoted posts that replace the timestamp permalink with a Promoted label', () => {
    document.body.innerHTML = REDESIGN_TWEET_HTML.replace(
      '<span><a class="x-link" href="/sample_user/status/1800000000000000001">1小时</a></span>',
      '<span>推广</span>',
    )
      .replaceAll('/sample_user/status/1800000000000000001/photo/1', '#')
      .replaceAll('/sample_user/status/1800000000000000001/analytics', '#');
    const article = document.querySelector(tweetSelectors.article)!;
    expect(extractFeedItem(article, 'timeline')).toEqual({
      source: 'x',
      postId: '1800000000000000001',
      author: { handle: 'sample_user', displayName: 'Sample Author' },
      text: 'Sample post body.',
      links: [],
      context: 'timeline',
    });

    // 若连回复动作里的 in_reply_to 也缺失，仍能提取作者与正文
    article.querySelector('[data-engagement-action="reply"] a')!.setAttribute('href', '#');
    expect(extractFeedItem(article, 'timeline')).toEqual({
      source: 'x',
      postId: undefined,
      author: { handle: 'sample_user', displayName: 'Sample Author' },
      text: 'Sample post body.',
      links: [],
      context: 'timeline',
    });
  });

  it('ignores /status/ links inside body text on redesigned focal and promoted posts', () => {
    vi.stubGlobal('location', new URL('https://x.com/focal_author/status/1800000000000000777'));
    document.body.innerHTML = `
      <article class="flex flex-col gap-3">
        <div class="flex items-center gap-2">
          <a href="/focal_author"><div class="x-avatar"><img src="https://pbs.twimg.com/profile_images/1/f.jpg" /></div></a>
          <div class="flex flex-col">
            <div><a href="/focal_author"><div class="font-bold">Focal Name</div></a></div>
            <div><a href="/focal_author"><span>@focal_author</span></a></div>
          </div>
        </div>
        <div class="text-body whitespace-pre-wrap wrap-anywhere">
          <span>See <a href="/other_user/status/1800000000000000555">previous post</a></span>
        </div>
        <div class="meta-row">
          <a href="/focal_author/status/1800000000000000777">上午5:25 · 2026年11月15日</a>
        </div>
        <div role="group"><div data-engagement-action="like"><button aria-label="点赞"></button></div></div>
      </article>`;
    const focal = document.querySelector(tweetSelectors.article)!;
    expect(extractFeedItem(focal, 'reply')).toEqual({
      source: 'x',
      postId: '1800000000000000777',
      author: { handle: 'focal_author', displayName: 'Focal Name' },
      text: 'See previous post',
      links: [],
      context: 'reply',
    });

    // 详情页推广主帖无 /status/ 时间戳链接，仅带 in_reply_to 且正文提及他人状态链接
    vi.stubGlobal('location', new URL('https://x.com/focal_ad/status/1800000000000000999'));
    document.body.innerHTML = `
      <article class="flex flex-col gap-3">
        <div class="flex items-center gap-2">
          <a href="/focal_ad"><div class="x-avatar"><img src="https://pbs.twimg.com/profile_images/1/ad.jpg" /></div></a>
          <div class="flex flex-col">
            <div><a href="/focal_ad"><div class="font-bold">Promoted OP</div></a></div>
            <div><a href="/focal_ad"><span>@focal_ad</span></a></div>
          </div>
        </div>
        <div class="text-body whitespace-pre-wrap wrap-anywhere">
          <span>Promo body <a href="/other_user/status/1800000000000000555">ref</a></span>
        </div>
        <div class="meta-row"><span>推广</span></div>
        <div role="group">
          <div data-engagement-action="reply"><a href="/compose/post?in_reply_to=1800000000000000999"></a></div>
          <div data-engagement-action="like"><button aria-label="点赞"></button></div>
        </div>
      </article>`;
    const promotedFocal = document.querySelector(tweetSelectors.article)!;
    expect(extractFeedItem(promotedFocal, 'reply')).toEqual({
      source: 'x',
      postId: '1800000000000000999',
      author: { handle: 'focal_ad', displayName: 'Promoted OP' },
      text: 'Promo body ref',
      links: [],
      context: 'reply',
    });
  });

  it('finds author avatar when 2026-12 x-web nests .x-avatar inside .x-middot-group and falls back when role=group is omitted', () => {
    document.body.innerHTML = `
      <article class="flex flex-col gap-1">
        <div class="flex gap-2">
          <div class="w-10"><div data-post-avatar="true"><div class="size-10"></div></div></div>
          <div class="flex flex-1 flex-col gap-3">
            <div class="flex flex-col gap-0.5">
              <div class="@container/post flex items-start justify-between gap-2">
                <div class="x-middot-group min-w-0">
                  <div class="-ms-12 -mb-5 flex items-start gap-2" data-anchor-to-hovered-child="">
                    <div>
                      <a class="x-link" href="/nested_user">
                        <div class="x-avatar"><img alt="@nested_user" src="https://pbs.twimg.com/profile_images/206/nested_normal.jpg" /></div>
                      </a>
                    </div>
                    <div class="flex items-center gap-1">
                      <span><a class="x-link" href="/nested_user"><div class="font-semibold">Nested User</div></a></span>
                      <span><a class="x-link" href="/nested_user"><span>@nested_user</span></a></span>
                    </div>
                  </div>
                  <span><a class="x-link" href="/nested_user/status/2130298670801178770">11h</a></span>
                </div>
                <div><button data-slot="xds-menu-trigger" aria-label="More"></button></div>
              </div>
              <div class="whitespace-pre-wrap letterforms-chirp wrap-anywhere" dir="auto"><span>Dec 2026 x-web body</span></div>
            </div>
            <div class="no-role-group-bar">
              <div data-engagement-action="reply"><button aria-label="Reply"></button></div>
              <div data-engagement-action="like"><button aria-label="Like"></button></div>
              <button data-engagement-action="share" data-slot="xds-menu-trigger" aria-label="Share"></button>
            </div>
          </div>
        </div>
      </article>`;
    const article = document.querySelector(tweetSelectors.article)!;
    expect(article).not.toBeNull();
    expect(extractFeedItem(article, 'timeline')).toEqual({
      source: 'x',
      postId: '2130298670801178770',
      author: { handle: 'nested_user', displayName: 'Nested User' },
      text: 'Dec 2026 x-web body',
      links: [],
      context: 'timeline',
    });
    expect(findTweetAvatarImg(article)?.getAttribute('src')).toContain('nested_normal.jpg');
    expect(findTweetActionGroup(article)?.className).toBe('no-role-group-bar');
    expect(findTweetMenuButton(article)?.getAttribute('aria-label')).toBe('More');
  });

  it('excludes engagement-bar xds-menu-trigger buttons when caret is missing and role=group is omitted', () => {
    document.body.innerHTML = `
      <article>
        <div class="x-middot-group">
          <a href="/alice"><span>Alice</span></a>
          <a href="/alice"><span>@alice</span></a>
          <a href="/alice/status/2130298670801178770">1h</a>
        </div>
        <div class="bar-without-role-group">
          <div data-engagement-action="retweet">
            <button data-slot="xds-menu-trigger" aria-label="Repost"></button>
          </div>
          <div data-engagement-action="like"><button aria-label="Like"></button></div>
          <button data-engagement-action="share" data-slot="xds-menu-trigger" aria-label="Share"></button>
        </div>
      </article>`;
    const article = document.querySelector(tweetSelectors.article)!;
    expect(findTweetMenuButton(article)).toBeNull();
  });

  it('matches 2026-12 verified badge sprite SVG without aria-label, timelineCell data-navigation-stop, and isolates embedded-tweet-frame quotes', () => {
    document.body.innerHTML = `
      <div id="outer-cell" data-navigation-stop="">
        <a aria-hidden="true" href="/outer_author/status/2130300000000000001"></a>
        <article id="outer-article">
          <div class="flex flex-col">
            <div class="x-middot-group">
              <a href="/outer_author"><span>Outer Author</span></a>
              <svg id="sprite-badge"><use href="#icon-verified-business-color"></use></svg>
              <a href="/outer_author"><span>@outer_author</span></a>
              <a href="/outer_author/status/2130300000000000001">2h</a>
            </div>
            <div class="whitespace-pre-wrap wrap-anywhere"><span>Outer body text</span></div>
          </div>
          <div id="quote-frame" role="link" data-slot="embedded-tweet-frame" data-navigation-stop="">
            <a aria-hidden="true" href="/quoted_spam/status/2130100000000000002"></a>
            <article id="nested-quoted-article">
              <div class="flex flex-col">
                <div class="x-middot-group">
                  <a href="/quoted_spam"><span>Quoted Spam</span></a>
                  <a href="/quoted_spam"><span>@quoted_spam</span></a>
                  <a href="/quoted_spam/status/2130100000000000002">5h</a>
                </div>
                <div class="whitespace-pre-wrap wrap-anywhere"><span>Quoted giveaway spam</span></div>
              </div>
            </article>
          </div>
          <div role="group">
            <div data-engagement-action="like"><button aria-label="Like"></button></div>
          </div>
        </article>
      </div>`;

    // 仅命中外层推文，嵌套在 [data-slot="embedded-tweet-frame"] 内的引用 <article> 不被重复扫描/打标
    const matchedArticles = [...document.querySelectorAll(tweetSelectors.article)].map(
      (el) => el.id,
    );
    expect(matchedArticles).toEqual(['outer-article']);

    const outer = document.getElementById('outer-article')!;
    const quoteFrame = document.getElementById('quote-frame')!;
    const nested = document.getElementById('nested-quoted-article')!;
    expect(outer.closest(tweetSelectors.timelineCell)?.id).toBe('outer-cell');
    expect(quoteFrame.matches(tweetSelectors.timelineCell)).toBe(false);
    // 即使直接对嵌套引用 <article> 调用提取器，也绝不产出独立推文身份（防重复打标）
    expect(extractFeedItem(nested, 'timeline')).toBeNull();
    expect(extractTweetIdentity(nested)).toBeNull();

    // 语言无关认证徽标
    expect(outer.querySelector(tweetSelectors.verifiedBadge)?.id).toBe('sprite-badge');

    // 外层身份、正文、时间戳均不被引用帖污染
    expect(extractFeedItem(outer, 'timeline')).toEqual({
      source: 'x',
      postId: '2130300000000000001',
      author: { handle: 'outer_author', displayName: 'Outer Author' },
      text: 'Outer body text',
      links: [],
      context: 'timeline',
    });
    expect(extractTweetTime(outer)).toBe(
      Number((BigInt('2130300000000000001') >> 22n) + 1288834974657n),
    );
  });

  it('extracts 2026-12 detail focal tweet, reply[role=none], avatar container, identity block, and avoids zero-engagement share button as caret', () => {
    vi.stubGlobal('location', new URL('https://x.com/focal_op/status/2137891227626614895'));
    document.body.innerHTML = REDESIGN_2026_12_FOCAL_DETAIL_HTML;

    const matched = [...document.querySelectorAll(tweetSelectors.article)];
    expect(matched.map((el) => el.id)).toEqual(['focal-post', 'reply-bob']);

    const focal = document.getElementById('focal-post')!;
    const reply = document.getElementById('reply-bob')!;

    expect(extractFeedItem(focal, 'reply')).toMatchObject({
      postId: '2137891227626614895',
      author: { handle: 'focal_op', displayName: 'Focal OP' },
      text: 'Main focal post body.',
    });
    expect(extractFeedItem(reply, 'reply')).toMatchObject({
      postId: '2137891227626614901',
      author: { handle: 'reply_bob', displayName: 'Reply Bob' },
      text: 'Stranger reply with quote.',
    });

    // 头像容器精确命中 .x-avatar，绝不命中空占位 [data-post-avatar="true"] 或引用卡头像
    const replyAvatar = findTweetAvatarContainer(reply);
    expect(replyAvatar?.classList.contains('x-avatar')).toBe(true);
    expect(replyAvatar?.querySelector('img')?.getAttribute('src')).toContain('bob_normal.jpg');

    // 身份块精确命中昵称+@handle子块，不包含 .x-avatar 也不覆盖回复时间戳
    const replyIdentity = findTweetIdentityBlock(reply);
    expect(replyIdentity?.getAttribute('data-test-identity')).toBe('bob');
    expect(replyIdentity?.querySelector('.x-avatar')).toBeNull();

    // 2026-12 零互动推文无 role="group" 且分享按钮无 data-engagement-action，移除 caret 后不得误认分享按钮为 caret
    document.body.innerHTML = REDESIGN_2026_12_ZERO_ENGAGEMENT_TWEET_HTML;
    const zeroArticle = document.querySelector(tweetSelectors.article)!;
    expect(findTweetMenuButton(zeroArticle)?.getAttribute('aria-label')).toBe('更多');
    findTweetMenuButton(zeroArticle)?.remove();
    expect(findTweetMenuButton(zeroArticle)).toBeNull();
  });
});
