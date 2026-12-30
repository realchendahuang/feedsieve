// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  REDESIGN_2026_12_FOCAL_DETAIL_HTML,
  REDESIGN_TWEET_HTML,
} from '../../../fixtures/x/timeline/redesign';
import {
  extractRichTweet,
  normalizeCardMediaUrl,
  parseDomMetrics,
  textToInlineRuns,
  toTwemojiPngUrl,
} from './rich-reader';

describe('rich-reader helpers', () => {
  it('将 Twemoji SVG 规整为 abs-0.twimg.com 72x72 PNG 并拒绝非白名单域名', () => {
    expect(toTwemojiPngUrl('https://abs-0.twimg.com/emoji/v2/svg/1f525.svg')).toBe(
      'https://abs-0.twimg.com/emoji/v2/72x72/1f525.png',
    );
    expect(toTwemojiPngUrl('https://abs.twimg.com/emoji/v2/svg/1f1e8-1f1f3.svg')).toBe(
      'https://abs-0.twimg.com/emoji/v2/72x72/1f1e8-1f1f3.png',
    );
    expect(toTwemojiPngUrl('https://evil.example/emoji/v2/svg/1f525.svg')).toBeUndefined();
    expect(toTwemojiPngUrl('http://abs-0.twimg.com/emoji/v2/svg/1f525.svg')).toBeUndefined();
  });

  it('规整 pbs.twimg.com 媒体地址并排除头像和第三方域', () => {
    expect(normalizeCardMediaUrl('https://pbs.twimg.com/media/ABC123?format=jpg&name=small')).toBe(
      'https://pbs.twimg.com/media/ABC123?format=jpg&name=medium',
    );
    expect(normalizeCardMediaUrl('https://pbs.twimg.com/media/ABC123.jpg:small', 'orig')).toBe(
      'https://pbs.twimg.com/media/ABC123.jpg?name=orig',
    );
    expect(normalizeCardMediaUrl('https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg')).toBe(
      'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg',
    );
    expect(
      normalizeCardMediaUrl('https://pbs.twimg.com/profile_images/1/a_normal.jpg'),
    ).toBeUndefined();
    expect(normalizeCardMediaUrl('https://evil.example/media/a.jpg')).toBeUndefined();
  });

  it('textToInlineRuns 保留换行并高亮 @mention、#tag 与外链', () => {
    const runs = textToInlineRuns('第一段 @alice 看 #AI\n\n第二段 https://feedsieve.win');
    expect(runs).toEqual([
      { kind: 'text', text: '第一段 ' },
      { kind: 'text', text: '@alice', accent: true },
      { kind: 'text', text: ' 看 ' },
      { kind: 'text', text: '#AI', accent: true },
      { kind: 'newline' },
      { kind: 'newline' },
      { kind: 'text', text: '第二段 ' },
      { kind: 'text', text: 'https://feedsieve.win', accent: true },
    ]);
  });
});

describe('extractRichTweet', () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it('保留段落换行、过滤视觉隐藏的链接前缀、还原 Twemoji 与粗斜体', () => {
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="Tweet-User-Avatar"><img src="https://pbs.twimg.com/profile_images/1/u_normal.jpg" /></div>
        <div data-testid="User-Name">
          <a href="/alice"><span>Alice</span></a>
          <svg data-testid="icon-verified" aria-label="Verified account"></svg>
          <a href="/alice"><span>@alice</span></a>
        </div>
        <a href="/alice/status/1800000000000000001"><time datetime="2026-11-24T01:02:00.000Z">1h</time></a>
        <div data-testid="tweetText"><span>第一段 </span><strong>加粗词</strong><img src="https://abs-0.twimg.com/emoji/v2/svg/1f525.svg" alt="🔥" /><br /><br /><a href="https://t.co/abc"><span style="font-size: 0px;">https://</span><span>feedsieve.win/docs</span><span style="display: none;">/hidden</span></a></div>
        <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/P1?format=jpg&name=small" alt="架构图" /></div>
        <div role="group" aria-label="12 replies, 3 reposts, 40 likes, 5 bookmarks, 1.2K views">
          <button data-testid="like"></button>
        </div>
      </article>
    `;
    const article = document.querySelector('article')!;
    const rich = extractRichTweet(article);
    expect(rich).not.toBeNull();
    expect(rich!.handle).toBe('alice');
    expect(rich!.displayName).toBe('Alice');
    expect(rich!.verifiedKind).toBe('blue');
    expect(rich!.avatarUrl).toBe('https://pbs.twimg.com/profile_images/1/u_normal.jpg');
    expect(rich!.plainText).toBe('第一段 加粗词🔥\n\nfeedsieve.win/docs');
    expect(rich!.runs).toContainEqual({
      kind: 'emoji',
      alt: '🔥',
      url: 'https://abs-0.twimg.com/emoji/v2/72x72/1f525.png',
    });
    expect(rich!.runs).toContainEqual({ kind: 'text', text: '加粗词', bold: true });
    expect(rich!.runs).toContainEqual({ kind: 'text', text: 'feedsieve.win/docs', accent: true });
    expect(rich!.media).toEqual([
      { url: 'https://pbs.twimg.com/media/P1?format=jpg&name=medium', alt: '架构图' },
    ]);
    expect(rich!.metrics).toEqual({
      replies: 12,
      retweets: 3,
      likes: 40,
      bookmarks: 5,
      views: 1200,
    });
  });

  it('兼容 2026-11 新版无 data-testid / 无 <time> 推文并解析中文互动数与 Snowflake 时间', () => {
    document.body.innerHTML = REDESIGN_TWEET_HTML;
    const article = document.querySelector('article')!;
    const rich = extractRichTweet(article);
    expect(rich).not.toBeNull();
    expect(rich!.handle).toBe('sample_user');
    expect(rich!.displayName).toBe('Sample Author');
    expect(rich!.verifiedKind).toBe('blue');
    expect(rich!.plainText).toBe('Sample post body.');
    expect(rich!.createdAt).toBeDefined();
    expect(rich!.metrics).toEqual({
      replies: 0,
      retweets: 0,
      likes: 3,
      bookmarks: 1,
      views: 440,
    });
  });

  it('正确隔离引用帖正文与配图，且检测「显示更多」折叠态', () => {
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/alice"><span>Alice</span></a><a href="/alice"><span>@alice</span></a></div>
        <a href="/alice/status/1800000000000000010"><time datetime="2026-11-24T01:00:00.000Z">1h</time></a>
        <div data-testid="tweetText"><span>点评一下原帖 https://t.co/xyz123</span></div>
        <button data-testid="tweet-text-show-more-link">显示更多</button>
        <div role="link" tabindex="0">
          <img src="https://pbs.twimg.com/profile_images/2/bob_normal.jpg" />
          <div data-testid="User-Name"><span>Bob</span><span>@bob</span></div>
          <a href="/bob/status/1800000000000000002"><time datetime="2026-11-23T10:00:00.000Z">1d</time></a>
          <div data-testid="tweetText"><span>被引用帖的正文</span></div>
          <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/Q1?format=jpg&name=small" /></div>
        </div>
        <div role="group" aria-label="1.5万 次点赞、200 次转帖、3.2万 次观看">
          <button data-testid="like"></button>
        </div>
      </article>
    `;
    const article = document.querySelector('article')!;
    const rich = extractRichTweet(article);
    expect(rich).not.toBeNull();
    expect(rich!.plainText).toBe('点评一下原帖');
    expect(rich!.media).toEqual([]);
    expect(rich!.isTruncated).toBe(true);
    expect(rich!.quote).toEqual({
      postId: '1800000000000000002',
      handle: 'bob',
      displayName: 'Bob',
      avatarUrl: 'https://pbs.twimg.com/profile_images/2/bob_normal.jpg',
      createdAt: Date.parse('2026-11-23T10:00:00.000Z'),
      text: '被引用帖的正文',
      media: [{ url: 'https://pbs.twimg.com/media/Q1?format=jpg&name=medium' }],
    });
    expect(parseDomMetrics(article)).toEqual({ likes: 15000, retweets: 200, views: 32000 });
  });

  it('无 status 链接的引用帖正文也不会串入主推文正文', () => {
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/alice"><span>Alice</span></a><a href="/alice"><span>@alice</span></a></div>
        <a href="/alice/status/1800000000000000011"><time datetime="2026-11-24T01:00:00.000Z">1h</time></a>
        <div data-testid="tweetText"><span>主推文正文</span></div>
        <div role="link" tabindex="0">
          <div data-testid="User-Name"><span>Bob</span><span>@bob</span></div>
          <div data-testid="tweetText"><span>纯引用正文不可串入主文</span></div>
        </div>
        <div role="group"><button data-testid="like"></button></div>
      </article>
    `;
    const rich = extractRichTweet(document.querySelector('article')!);
    expect(rich?.plainText).toBe('主推文正文');
    expect(rich?.quote?.text).toBe('纯引用正文不可串入主文');
  });

  it('提取外链预览卡与视频封面标记', () => {
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/alice"><span>Alice</span></a></div>
        <a href="/alice/status/1800000000000000020"><time datetime="2026-11-24T01:00:00.000Z">1h</time></a>
        <div data-testid="tweetText"><span>看看这篇文章</span></div>
        <div data-testid="card.wrapper">
          <img src="https://pbs.twimg.com/card_img/99/cover?format=jpg&name=medium" />
          <div>feedsieve.win\nFeedSieve 发布说明\n零风控 X 中文副驾驶</div>
        </div>
        <div role="group"><button data-testid="like"></button></div>
      </article>
    `;
    const rich = extractRichTweet(document.querySelector('article')!);
    expect(rich?.linkCard).toEqual({
      domain: 'feedsieve.win',
      title: 'FeedSieve 发布说明',
      description: '零风控 X 中文副驾驶',
      imageUrl: 'https://pbs.twimg.com/card_img/99/cover?format=jpg&name=medium',
    });

    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/alice"><span>Alice</span></a></div>
        <a href="/alice/status/1800000000000000021"><time datetime="2026-11-24T01:00:00.000Z">1h</time></a>
        <div data-testid="tweetText"><span>一段演示视频</span></div>
        <div data-testid="videoPlayer"><video poster="https://pbs.twimg.com/ext_tw_video_thumb/9/pu/img/thumb.jpg"></video></div>
        <div role="group"><button data-testid="like"></button></div>
      </article>
    `;
    const videoRich = extractRichTweet(document.querySelector('article')!);
    expect(videoRich?.media).toEqual([
      { url: 'https://pbs.twimg.com/ext_tw_video_thumb/9/pu/img/thumb.jpg', isVideo: true },
    ]);
  });

  it('兼容 2026-12 x-web 的 SVG symbol 金标/灰标与 generic 浏览量按钮兜底', () => {
    document.body.innerHTML = `
      <article class="flex flex-col gap-1">
        <div class="flex flex-col gap-0.5">
          <div class="x-middot-group">
            <div>
              <a href="/biz_org"><div class="x-avatar"><img alt="@biz_org" src="https://pbs.twimg.com/profile_images/1/biz.jpg" /></div></a>
              <a href="/biz_org"><div class="font-semibold">Biz Org</div></a>
              <span aria-label="Verified account" role="button"><svg><use href="#icon-verified-business-color"></use></svg></span>
              <a href="/biz_org"><span>@biz_org</span></a>
            </div>
            <span><a href="/biz_org/status/2130298670801178770">11h</a></span>
          </div>
          <div class="whitespace-pre-wrap letterforms-chirp wrap-anywhere"><span>Gold badge x-web post</span></div>
        </div>
        <div role="group">
          <div data-engagement-action="reply"><button aria-label="8 Replies. Reply"></button></div>
          <div data-engagement-action="like"><button aria-label="116 Likes. Like"></button></div>
          <div data-engagement-action="generic">
            <button aria-label="View count"><span class="x-engagement-pill"><span class="x-animated-count-visual">16K</span></span></button>
          </div>
        </div>
      </article>`;
    const rich = extractRichTweet(document.querySelector('article')!);
    expect(rich?.verifiedKind).toBe('gold');
    expect(rich?.avatarUrl).toBe('https://pbs.twimg.com/profile_images/1/biz.jpg');
    expect(rich?.metrics).toEqual({ replies: 8, likes: 116, views: 16000 });
  });

  it('支持日文「表示回数」浏览量解析与无 aria-label 的 SVG sprite 灰标识别', () => {
    document.body.innerHTML = `
      <article class="flex flex-col gap-1">
        <div class="flex flex-col gap-0.5">
          <div class="x-middot-group">
            <a href="/jp_gov"><div class="font-semibold">JP Gov</div></a>
            <svg><use href="#icon-verified-government-color"></use></svg>
            <a href="/jp_gov"><span>@jp_gov</span></a>
            <a href="/jp_gov/status/2130298670801178770">3時間</a>
          </div>
          <div class="whitespace-pre-wrap wrap-anywhere"><span>日本語ポスト</span></div>
        </div>
        <div role="group" aria-label="12 件の返信、1.2万 表示回数">
          <div data-engagement-action="like"><button aria-label="10 Likes"></button></div>
        </div>
      </article>`;
    const rich = extractRichTweet(document.querySelector('article')!);
    expect(rich?.verifiedKind).toBe('gray');
    expect(rich?.metrics).toEqual({ likes: 10, views: 12000 });

    // 2026-12 x-web generic 浏览量按钮日文 aria-label="表示回数"
    document.body.innerHTML = `
      <article class="flex flex-col gap-1">
        <div class="x-middot-group">
          <a href="/jp_user"><span>JP User</span></a>
          <a href="/jp_user"><span>@jp_user</span></a>
          <a href="/jp_user/status/2130298670801178771">1時間</a>
        </div>
        <div role="group">
          <div data-engagement-action="like"><button aria-label="5 Likes"></button></div>
          <div data-engagement-action="generic">
            <button aria-label="表示回数"><span class="x-animated-count-visual">3.4万</span></button>
          </div>
        </div>
      </article>`;
    expect(parseDomMetrics(document.querySelector('article')!)).toEqual({
      likes: 5,
      views: 34000,
    });
  });

  it('从 2026-12 x-web [data-slot="embedded-tweet-frame"] 嵌套引用 <article> 正确隔离主文与引用卡', () => {
    document.body.innerHTML = `
      <article class="flex flex-col gap-1">
        <div class="flex flex-col gap-0.5">
          <div class="x-middot-group">
            <a href="/outer_op"><span>Outer OP</span></a>
            <a href="/outer_op"><span>@outer_op</span></a>
            <a href="/outer_op/status/2130300000000000001">2h</a>
          </div>
          <div class="whitespace-pre-wrap wrap-anywhere"><span>外层评论正文</span></div>
        </div>
        <div role="link" data-slot="embedded-tweet-frame">
          <a aria-hidden="true" href="/quoted_op/status/2130100000000000002"></a>
          <article>
            <div class="x-middot-group">
              <a href="/quoted_op"><span>Quoted OP</span></a>
              <a href="/quoted_op"><span>@quoted_op</span></a>
            </div>
            <div class="whitespace-pre-wrap wrap-anywhere"><span>被引用帖内容</span></div>
          </article>
        </div>
        <div role="group">
          <div data-engagement-action="like"><button aria-label="10 Likes"></button></div>
        </div>
      </article>`;
    const rich = extractRichTweet(document.querySelector('article')!);
    expect(rich?.handle).toBe('outer_op');
    expect(rich?.plainText).toBe('外层评论正文');
    expect(rich?.quote).toMatchObject({
      postId: '2130100000000000002',
      handle: 'quoted_op',
      displayName: 'Quoted OP',
      text: '被引用帖内容',
    });
  });

  it('parseDomMetrics 跳过扩展自家注入的 [data-fs-views] 等节点以免污染 DOM 指标兜底', () => {
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div role="group" aria-label="2 回复、10 喜欢">
          <button data-testid="reply" aria-label="2 回复。回复"></button>
          <button data-testid="like" aria-label="10 喜欢次数。喜欢"></button>
          <div class="fs-views" data-fs-views="1">
            <button class="fs-views-btn" aria-label="99,999 views. View post insights"></button>
          </div>
        </div>
      </article>`;
    expect(parseDomMetrics(document.querySelector('article')!)).toEqual({
      replies: 2,
      likes: 10,
    });
  });

  it('parseDomMetrics 支持 2026-12 中文「次曝光」与「次加入书签」真实 aria-label', () => {
    document.body.innerHTML = REDESIGN_2026_12_FOCAL_DETAIL_HTML;
    const focal = document.getElementById('focal-post')!;
    expect(parseDomMetrics(focal)).toEqual({
      replies: 27,
      retweets: 17,
      likes: 176,
      bookmarks: 139,
      views: 34696,
    });
  });
});
