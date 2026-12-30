import { extractFeedItem } from '@feedsieve/x-adapter';
// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REDESIGN_TWEET_HTML } from '../../../../../fixtures/x/timeline/redesign';
import { createInsightDecorations } from './decorations';
import { createTweetStatsStore } from './tweet-stats';

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 9, 29, 12);

// 结构仿 2026-10-30 真机：右上角是 [Grok 按钮, ... 按钮] 一组；User-Name 下第二行是 @handle
function tweetArticle(handle: string, postId: string, options: { caret?: boolean } = {}) {
  const article = document.createElement('article');
  article.setAttribute('data-testid', 'tweet');
  const caret =
    options.caret === false
      ? ''
      : `<div class="top-right"><div class="grok"><button>grok</button></div>
         <div><div><button data-testid="caret">…</button></div></div></div>`;
  article.innerHTML = `
    <div class="header">
      <div data-testid="User-Name">
        <div class="name-row"><a href="/${handle}">Name</a></div>
        <div class="handle-row"><div style="color: rgb(83, 100, 113);"><a href="/${handle}">@${handle}</a></div><a href="/${handle}/status/${postId}">1h</a></div>
      </div>
      ${caret}
    </div>
    <div data-testid="tweetText">text</div>
    <div role="group"><button data-testid="like">like</button></div>`;
  document.body.appendChild(article);
  return article;
}

function setup() {
  const store = createTweetStatsStore();
  const decorations = createInsightDecorations({ store, getLanguage: () => 'zh', now: () => NOW });
  return { store, decorations };
}

describe('createInsightDecorations', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    history.replaceState(null, '', '/');
  });

  it('renders velocity and author tier on the captured redesign without testids', () => {
    const { store, decorations } = setup();
    document.body.innerHTML = REDESIGN_TWEET_HTML;
    const article = document.querySelector('article')!;
    store.recordAuthor({ handle: 'sample_user', followers: 32_000 });
    store.recordTweet(
      { postId: '1800000000000000001', handle: 'sample_user', createdAt: NOW - HOUR, views: 5_000 },
      NOW,
    );
    const item = extractFeedItem(article);
    expect(item).not.toBeNull();
    decorations.decorate(article, item!);
    expect(article.querySelector('.fs-velocity')?.getAttribute('data-fs-place')).toBe('top');
    expect(article.querySelector('.fs-tier')?.textContent).toBe('32K');
    decorations.decorate(article, item!);
    expect(article.querySelectorAll('.fs-velocity')).toHaveLength(1);
    // Re-reading decorated headers must not include the tier as part of the author name/body.
    expect(extractFeedItem(article)?.author.displayName).toBe('Sample Author');
    expect(extractFeedItem(article)?.text).toBe('Sample post body.');
    decorations.dispose();
  });

  it('puts the velocity pill left of the top-right buttons and the tier at the end of the handle row', () => {
    const { store, decorations } = setup();
    store.recordAuthor({ handle: 'alice', followers: 32_000, followingCount: 210 });
    store.recordTweet(
      { postId: '1', handle: 'alice', createdAt: NOW - 2 * HOUR, views: 500_000 },
      NOW,
    );
    const article = tweetArticle('alice', '1');
    decorations.decorate(article, { postId: '1', author: { handle: 'alice' } });

    const topRight = article.querySelector('.top-right')!;
    const pill = topRight.firstElementChild as HTMLElement;
    expect(pill.className).toBe('fs-velocity');
    // 页面上不出现汉字：图标 + 英文紧凑数字 + 破圈倍数
    // 只有图标和流速：破圈倍数、档位名都只在悬停卡片里
    expect(pill.textContent).toMatch(/^\d+(\.\d)?K\/h$/);
    expect(pill.querySelector('svg')?.getAttribute('data-fs-icon')).toBe('flame');
    expect(pill.getAttribute('data-fs-level')).toBe('rocket');
    expect(pill.getAttribute('data-fs-place')).toBe('top');
    expect(pill.hasAttribute('title')).toBe(false);

    const tier = article.querySelector('.handle-row > .fs-tier') as HTMLElement;
    expect(tier.getAttribute('data-fs-tier-level')).toBe('6');
    expect(tier.querySelector('svg')?.getAttribute('data-fs-icon')).toBe('award');
    expect(tier.textContent).toBe('32K');
    // 不上色：用这一行 X 自己的次要文字色
    expect(tier.style.color).toBe('rgb(83, 100, 113)');
  });

  it('keeps velocity at the top right on the post detail page too', () => {
    const { store, decorations } = setup();
    store.recordTweet({ postId: '9', handle: 'alice', createdAt: NOW - HOUR, views: 5_000 }, NOW);
    const article = tweetArticle('alice', '9');
    // 详情页的浏览数在时间那一行；流速不跟过去，仍在右上角
    article.insertAdjacentHTML(
      'beforeend',
      `<div class="meta"><a href="/alice/status/9/analytics">6,456 Views</a></div>`,
    );
    decorations.decorate(article, { postId: '9', author: { handle: 'alice' } });
    expect(article.querySelector('.top-right > .fs-velocity')).not.toBeNull();
    expect(article.querySelector('.meta .fs-velocity')).toBeNull();
    decorations.decorate(article, { postId: '9', author: { handle: 'alice' } });
    expect(article.querySelectorAll('.fs-velocity')).toHaveLength(1);
  });

  it('gives each tier its own icon and swaps it when the tier changes', () => {
    const { store, decorations } = setup();
    store.recordAuthor({ handle: 'alice', followers: 500 });
    const article = tweetArticle('alice', '1');
    decorations.decorate(article, { postId: '1', author: { handle: 'alice' } });
    expect(article.querySelector('.fs-tier svg')?.getAttribute('data-fs-icon')).toBe('sparkle');
    store.recordAuthor({ handle: 'alice', followers: 2_000_000 });
    decorations.decorate(article, { postId: '1', author: { handle: 'alice' } });
    expect(article.querySelectorAll('.fs-tier svg')).toHaveLength(1);
    expect(article.querySelector('.fs-tier svg')?.getAttribute('data-fs-icon')).toBe('crown');
    expect(article.querySelector('.fs-tier')?.getAttribute('data-fs-tier-level')).toBe('9');
  });

  it('buckets tweet widths for the narrow-screen styles', async () => {
    const { sizeBucket } = await import('./decorations');
    expect(sizeBucket(598)).toBe('wide');
    expect(sizeBucket(500)).toBe('mid');
    expect(sizeBucket(450)).toBe('narrow');
  });

  it('falls back to the action bar when there is no caret button', () => {
    const { store, decorations } = setup();
    store.recordTweet({ postId: '1', handle: 'alice', createdAt: NOW - HOUR, views: 5_000 }, NOW);
    const article = tweetArticle('alice', '1', { caret: false });
    decorations.decorate(article, { postId: '1', author: { handle: 'alice' } });
    const pill = article.querySelector('[role="group"] > .fs-velocity');
    expect(pill?.getAttribute('data-fs-level')).toBe('hot');
    expect(pill?.querySelector('.fs-v-rate')?.textContent).toMatch(/K\/h$/);
  });

  it('is idempotent and follows node recycling', () => {
    const { store, decorations } = setup();
    store.recordTweet({ postId: '1', handle: 'alice', createdAt: NOW - HOUR, views: 5_000 }, NOW);
    const article = tweetArticle('alice', '1');
    decorations.decorate(article, { postId: '1', author: { handle: 'alice' } });
    decorations.decorate(article, { postId: '1', author: { handle: 'alice' } });
    expect(article.querySelectorAll('.fs-velocity')).toHaveLength(1);

    // X 复用节点显示一条没有指标的推文：装饰撤掉，而不是留着上一条的数字
    decorations.decorate(article, { postId: '2', author: { handle: 'bob' } });
    expect(article.querySelector('.fs-velocity')).toBeNull();
    expect(article.querySelector('.fs-tier')).toBeNull();
  });

  it('shows modest velocity and hides only below the display threshold', () => {
    const { store, decorations } = setup();
    store.recordTweet(
      { postId: '1', handle: 'alice', createdAt: NOW - 10 * HOUR, views: 500 },
      NOW,
    );
    store.recordTweet({ postId: '2', handle: 'bob', createdAt: NOW - 50 * HOUR, views: 100 }, NOW);
    const a = tweetArticle('alice', '1');
    const b = tweetArticle('bob', '2');
    decorations.decorate(a, { postId: '1', author: { handle: 'alice' } });
    decorations.decorate(b, { postId: '2', author: { handle: 'bob' } });
    // 10 小时、500 浏览：此刻约 27/h，绿色趋势图标
    expect(a.querySelector('.fs-v-rate')?.textContent).toMatch(/^\d+\/h$/);
    expect(a.querySelector('.fs-velocity svg')?.getAttribute('data-fs-icon')).toBe('trending');
    expect(a.querySelector('.fs-insight-trigger')).toBeNull();
    expect(b.querySelector('.fs-velocity')).toBeNull();
    // 超过 48h 的帖子不挂流速胶囊，但保留右上角轻量数据图标入口
    expect(b.querySelector('.fs-insight-trigger')?.getAttribute('data-fs-post-insight')).toBe('2');
  });

  it('opens live post insight popover when clicking either velocity pill or insight icon', () => {
    const store = createTweetStatsStore();
    const opened: Array<{ postId: string; className: string }> = [];
    let refreshed = 0;
    const decorations = createInsightDecorations({
      store,
      getLanguage: () => 'zh',
      now: () => NOW,
      onOpenPostInsight: ({ postId, anchor }) => {
        opened.push({ postId, className: anchor.className });
      },
      onRefreshed: () => {
        refreshed += 1;
      },
    });
    decorations.listenHover();
    store.recordTweet({ postId: '1', handle: 'alice', createdAt: NOW - HOUR, views: 5_000 }, NOW);
    store.recordTweet(
      { postId: '2', handle: 'bob', createdAt: NOW - 72 * HOUR, views: 8_000 },
      NOW,
    );
    const hotArticle = tweetArticle('alice', '1');
    const oldArticle = tweetArticle('bob', '2');
    decorations.refreshAll();
    expect(refreshed).toBe(1);

    const outerClick = () => {
      throw new Error('click should not bubble to tweet card');
    };
    hotArticle.addEventListener('click', outerClick);
    oldArticle.addEventListener('click', outerClick);

    hotArticle.querySelector<HTMLElement>('.fs-velocity')!.click();
    oldArticle.querySelector<HTMLElement>('.fs-insight-trigger')!.click();

    expect(opened).toEqual([
      { postId: '1', className: 'fs-velocity' },
      { postId: '2', className: 'fs-insight-trigger' },
    ]);
    decorations.dispose();
  });

  it('clears everything when disabled and restores on enable', () => {
    const { store, decorations } = setup();
    store.recordAuthor({ handle: 'alice', followers: 50 });
    store.recordTweet({ postId: '1', handle: 'alice', createdAt: NOW - HOUR, views: 5_000 }, NOW);
    tweetArticle('alice', '1');
    decorations.refreshAll();
    expect(document.querySelectorAll('.fs-velocity, .fs-tier')).toHaveLength(2);

    decorations.setEnabled(false);
    expect(document.querySelectorAll('.fs-velocity, .fs-tier')).toHaveLength(0);
    decorations.refreshAll();
    expect(document.querySelectorAll('.fs-velocity, .fs-tier')).toHaveLength(0);

    decorations.setEnabled(true);
    expect(document.querySelectorAll('.fs-velocity, .fs-tier')).toHaveLength(2);
  });

  it('shows the profile multiple on the owner’s posts but not on their replies', () => {
    const store = createTweetStatsStore();
    const decorations = createInsightDecorations({
      store,
      getLanguage: () => 'zh',
      now: () => NOW,
      profileBaseline: () => ({
        handle: 'alice',
        baseline: { medianViews: 10_000, medianLikes: 100, sample: 12 },
        sample: 12,
      }),
    });
    const old = NOW - 48 * HOUR;
    store.recordTweet(
      { postId: '1', handle: 'alice', createdAt: old, views: 34_000, kind: 'original' },
      NOW,
    );
    store.recordTweet(
      { postId: '2', handle: 'alice', createdAt: old, views: 300, kind: 'reply' },
      NOW,
    );
    store.recordTweet(
      { postId: '3', handle: 'alice', createdAt: old, views: 400, kind: 'quote' },
      NOW,
    );
    store.recordTweet(
      { postId: '4', handle: 'alice', createdAt: old, views: 16_000, kind: 'original' },
      NOW,
    );
    const post = tweetArticle('alice', '1');
    const reply = tweetArticle('alice', '2');
    const quiet = tweetArticle('alice', '3');
    const slight = tweetArticle('alice', '4');
    decorations.decorate(post, { postId: '1', author: { handle: 'alice' } });
    decorations.decorate(reply, { postId: '2', author: { handle: 'alice' } });
    decorations.decorate(quiet, { postId: '3', author: { handle: 'alice' } });
    decorations.decorate(slight, { postId: '4', author: { handle: 'alice' } });

    expect(post.querySelector('.fs-multiple')?.textContent).toBe('3.4×');
    expect(reply.querySelector('.fs-multiple')).toBeNull();
    // 低于门槛的倍数不占地方：正常和扑街都只留流速
    expect(quiet.querySelector('.fs-multiple')).toBeNull();
    expect(slight.querySelector('.fs-multiple')?.textContent).toBe('1.6×');
  });

  it('does not repeat the tier chip on the owner’s profile page', () => {
    const { store, decorations } = setup();
    store.recordAuthor({ handle: 'alice', followers: 32_000 });
    store.recordTweet({ postId: '1', handle: 'alice', createdAt: NOW - HOUR, views: 5_000 }, NOW);
    const article = tweetArticle('alice', '1');
    history.replaceState(null, '', '/alice');
    decorations.decorate(article, { postId: '1', author: { handle: 'alice' } });
    // 资料卡已经写着粉丝数，帖子行不再重复
    expect(article.querySelector('.fs-tier')).toBeNull();

    history.replaceState(null, '', '/');
    decorations.decorate(article, { postId: '1', author: { handle: 'alice' } });
    expect(article.querySelector('.fs-tier')).not.toBeNull();
  });

  it('writes the multiple once in the hover text', async () => {
    const { multipleHover } = await import('./decorations');
    const profile = {
      handle: 'alice',
      baseline: { medianViews: 10_000, medianLikes: 100, sample: 12 },
      sample: 12,
    };
    expect(multipleHover({ value: 3.4, estimated: false }, profile, 'zh').rows[0]?.[1]).toBe(
      '浏览是 @alice 平时中位数的 3.4 倍',
    );
    expect(multipleHover({ value: 3.4, estimated: false }, profile, 'en').rows[0]?.[1]).toBe(
      "3.4× @alice's typical median",
    );
  });

  it('hides the multiple pill for brand-new posts under 30 minutes old', () => {
    const store = createTweetStatsStore();
    const decorations = createInsightDecorations({
      store,
      getLanguage: () => 'zh',
      now: () => NOW,
      profileBaseline: () => ({
        handle: 'alice',
        baseline: { medianViews: 1_000, medianLikes: 10, sample: 12 },
        sample: 12,
      }),
    });
    store.recordTweet(
      {
        postId: '1',
        handle: 'alice',
        createdAt: NOW - 15 * 60_000,
        views: 5_000,
        kind: 'original',
      },
      NOW,
    );
    const article = tweetArticle('alice', '1');
    decorations.decorate(article, { postId: '1', author: { handle: 'alice' } });
    expect(article.querySelector('.fs-multiple')).toBeNull();
    decorations.dispose();
  });

  it('calibrates timeline velocity pill level by author followers and breakout engagement', () => {
    const { store, decorations } = setup();
    // 百万粉大号 1.2K/h 未破圈：不标红（保留绿色趋势图标）
    store.recordAuthor({ handle: 'mega', followers: 1_000_000 });
    store.recordTweet({ postId: '1', handle: 'mega', createdAt: NOW - HOUR, views: 1_300 }, NOW);
    // 小博主 650/h 已破圈 4× 且高互动：提前标红升温
    store.recordAuthor({ handle: 'small', followers: 1_000 });
    store.recordTweet(
      {
        postId: '2',
        handle: 'small',
        createdAt: NOW - 5 * HOUR,
        views: 4_500,
        likes: 60,
        replies: 10,
      },
      NOW,
    );
    const a = tweetArticle('mega', '1');
    const b = tweetArticle('small', '2');
    decorations.decorate(a, { postId: '1', author: { handle: 'mega' } });
    decorations.decorate(b, { postId: '2', author: { handle: 'small' } });
    expect(a.querySelector('.fs-velocity')?.getAttribute('data-fs-level')).toBe('none');
    expect(b.querySelector('.fs-velocity')?.getAttribute('data-fs-level')).toBe('hot');
    decorations.dispose();
  });
});

describe('hover content', () => {
  it('keeps the relative multiple in the velocity hovercard', async () => {
    const { velocityHover } = await import('./decorations');
    const store = createTweetStatsStore();
    store.recordTweet(
      { postId: '1', handle: 'alice', createdAt: NOW - 2 * HOUR, views: 5_000 },
      NOW,
    );
    const hover = velocityHover(store.insight('1', NOW)!, 'zh', { value: 1.2, estimated: true });
    expect(hover.rows).toContainEqual(['相对常态', '~1.2×']);
  });

  it('explains velocity, cold-start progress, and estimated footer in the UI language', async () => {
    const { velocityHover, tierHover } = await import('./decorations');
    const store = createTweetStatsStore();
    store.recordAuthor({ handle: 'alice', followers: 3_000, followingCount: 3_100 });
    store.recordTweet(
      { postId: '1', handle: 'alice', createdAt: NOW - 0.5 * HOUR, views: 150, replies: 2 },
      NOW,
    );
    const zh = velocityHover(store.insight('1', NOW)!, 'zh');
    expect(zh.title).toBe('当前流速');
    expect(zh.rows.map(([label]) => label)).toEqual(
      expect.arrayContaining(['当前流速', '预计 24 小时浏览', '浏览', '加权互动率']),
    );
    expect(zh.notes?.[0]).toContain('150/200');
    expect(zh.notes?.[0]).toContain('1 小时 30 分');
    expect(zh.footer).toContain('单次观测估算');
    const en = velocityHover(store.insight('1', NOW)!, 'en');
    expect(en.rows[0]?.[0]).toBe('Velocity');
    expect(en.footer).toContain('Single-snapshot estimate');

    const tier = tierHover({ followers: 3_000, followingCount: 3_100 }, 2, 'zh', NOW);
    expect(tier.title).toBe('SPROUT · 新芽博主 · 100–1 千粉');
    expect(tier.notes).toEqual(expect.arrayContaining([expect.stringContaining('互关号')]));
  });

  it('shows measured trend, projected breakout, reply opportunity, and creator diagnosis', async () => {
    const { velocityHover } = await import('./decorations');
    const MIN = 60_000;
    const store = createTweetStatsStore();
    store.recordAuthor({ handle: 'alice', followers: 10_000 });
    // 实测加速 + 预计破圈 + 高回复机会
    store.recordTweet(
      {
        postId: '1',
        handle: 'alice',
        createdAt: NOW - 2 * HOUR,
        views: 8_000,
        likes: 200,
        replies: 12,
      },
      NOW - 30 * MIN,
    );
    store.recordTweet(
      {
        postId: '1',
        handle: 'alice',
        createdAt: NOW - 2 * HOUR,
        views: 15_000,
        likes: 400,
        replies: 18,
        retweets: 50,
      },
      NOW,
    );
    const reader = velocityHover(store.insight('1', NOW)!, 'zh');
    expect(reader.rows[0]?.[1]).toContain('加速 ↑');
    expect(reader.rows.some(([k, v]) => k === '破圈倍数' && v.includes('预计'))).toBe(true);
    expect(reader.rows.some(([k]) => k === '回复机会')).toBe(true);
    expect(reader.notes?.some((n) => n.includes('回复窗口'))).toBe(true);
    expect(reader.footer).toContain('近 30 分钟实测');

    // 创作者诊断视角（自己的帖子）：标题切换、显示讨论拉分强、不显示他人视角的回复机会
    const creator = velocityHover(store.insight('1', NOW)!, 'zh', { isSelf: true });
    expect(creator.title).toBe('我的帖子诊断');
    expect(creator.rows.some(([k]) => k === '回复机会')).toBe(false);

    // 降温 + 低互动提示
    store.recordTweet(
      { postId: '2', handle: 'alice', createdAt: NOW - 4 * HOUR, views: 5_000, likes: 5 },
      NOW - 30 * MIN,
    );
    store.recordTweet(
      { postId: '2', handle: 'alice', createdAt: NOW - 4 * HOUR, views: 5_050, likes: 5 },
      NOW,
    );
    const cooling = velocityHover(store.insight('2', NOW)!, 'zh');
    expect(cooling.rows[0]?.[1]).toContain('回落 ↓');
    expect(cooling.notes?.some((n) => n.includes('回落'))).toBe(true);
  });

  it('does not pop a hovercard on velocity pills so click-to-open post insights never overlaps', async () => {
    const store = createTweetStatsStore();
    store.recordAuthor({ handle: 'alice', followers: 12_000 });
    store.recordTweet(
      { postId: '77', handle: 'alice', createdAt: NOW - 3 * HOUR, views: 12_000, kind: 'original' },
      NOW,
    );
    const decorations = createInsightDecorations({
      store,
      getLanguage: () => 'zh',
      now: () => NOW,
    });
    const article = tweetArticle('alice', '77');
    decorations.decorate(article, { postId: '77', author: { handle: 'alice' } });
    decorations.listenHover();

    const pill = article.querySelector<HTMLElement>('.fs-velocity')!;
    pill.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));
    expect(document.querySelector('.fs-hovercard')?.hasAttribute('data-open') ?? false).toBe(false);

    // 量级标签继续支持悬停看博主概况
    const tier = article.querySelector<HTMLElement>('.fs-tier')!;
    tier.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));
    expect(document.querySelector('.fs-hovercard')?.textContent).toContain('粉丝');
    decorations.dispose();
  });
});

describe('hover number format', () => {
  it('uses the popup 万 / K compact style for counts, and 1.2K/h for velocity', async () => {
    const { formatCount, formatVelocity } = await import('./format');
    // 弹窗 formatCount 的写法：中文到 1 万才进位成「万」，英文用 K；流速一律紧凑英文 + /h。
    expect(formatCount(50_000, 'zh')).toBe('5万');
    expect(formatCount(50_000, 'en')).toBe('50K');
    expect(formatCount(12_345, 'zh')).toBe('1.2万');
    expect(formatVelocity(1_234)).toBe('1.2K/h');

    const { velocityHover, tierHover } = await import('./decorations');
    const store = createTweetStatsStore();
    store.recordAuthor({ handle: 'alice', followers: 50_000, followingCount: 1_234 });
    store.recordTweet(
      { postId: '1', handle: 'alice', createdAt: NOW - 2 * HOUR, views: 50_000, likes: 12_345 },
      NOW,
    );
    const insight = store.insight('1', NOW)!;

    const zh = velocityHover(insight, 'zh');
    expect(zh.rows).toContainEqual(['浏览', '5万']);
    expect(zh.rows).toContainEqual(['加权互动率', '17%']);
    // 流速和页面胶囊、弹窗一样写 1.2K/h，不是「每小时 1,234 次浏览」
    const zhVelocity = zh.rows.find(([label]) => label === '当前流速')?.[1];
    expect(zhVelocity).toBe(formatVelocity(insight.velocity!));
    expect(zhVelocity).toMatch(/\/h$/);

    const en = velocityHover(insight, 'en');
    expect(en.rows).toContainEqual(['Views', '50K']);
    expect(en.rows).toContainEqual(['Weighted engagement', '17%']);

    const tier = tierHover({ followers: 50_000, followingCount: 1_234 }, 6, 'zh', NOW);
    expect(tier.rows).toContainEqual(['粉丝', '5万']);
    expect(tier.rows).toContainEqual(['关注', '1234']);
    expect(tier.rows).toContainEqual(['关注比', '0.02']);
    expect(tier.notes).toEqual(expect.arrayContaining([expect.stringContaining('冷启动')]));

    const aboveCap = tierHover({ followers: 60_000, followingCount: 1_234 }, 6, 'zh', NOW);
    expect(aboveCap.notes).toEqual([]);
  });
});

describe('reply page layout guards', () => {
  it('ignores empty third-party shadow hosts next to caret and puts velocity at the front of the button group', () => {
    const { store, decorations } = setup();
    store.recordTweet({ postId: '9', handle: 'alice', createdAt: NOW - HOUR, views: 5_000 }, NOW);
    const article = document.createElement('article');
    article.setAttribute('data-testid', 'tweet');
    article.innerHTML = `
      <div class="header-row">
        <div data-testid="User-Name"><div><a href="/alice">Alice</a></div><div><a href="/alice">@alice</a></div></div>
        <div class="top-right-group">
          <button>推广</button>
          <div class="grok"><button>grok</button></div>
          <div class="caret-wrap">
            <div data-plasmo-shadow-container="true" class="notranslate"></div>
            <button data-testid="caret">…</button>
          </div>
        </div>
      </div>
      <div data-testid="tweetText">text</div>
      <div role="group"><button data-testid="like">like</button></div>`;
    document.body.appendChild(article);
    decorations.decorate(article, { postId: '9', author: { handle: 'alice' } });
    const topRight = article.querySelector('.top-right-group')!;
    expect(topRight.firstElementChild?.className).toBe('fs-velocity');
    expect(article.querySelector('.caret-wrap .fs-velocity')).toBeNull();
    decorations.dispose();
  });

  it('keeps velocity on the right side instead of before User-Name when a post only has caret', () => {
    const { store, decorations } = setup();
    store.recordTweet({ postId: '10', handle: 'alice', createdAt: NOW - HOUR, views: 5_000 }, NOW);
    const article = document.createElement('article');
    article.setAttribute('data-testid', 'tweet');
    article.innerHTML = `
      <div class="header-row">
        <div data-testid="User-Name"><div><a href="/alice">Alice</a></div><div><a href="/alice">@alice</a></div></div>
        <div class="only-caret"><button data-testid="caret">…</button></div>
      </div>
      <div data-testid="tweetText">text</div>
      <div role="group"><button data-testid="like">like</button></div>`;
    document.body.appendChild(article);
    decorations.decorate(article, { postId: '10', author: { handle: 'alice' } });
    const headerRow = article.querySelector('.header-row')!;
    expect(headerRow.firstElementChild?.getAttribute('data-testid')).toBe('User-Name');
    expect(article.querySelector('.only-caret')?.firstElementChild?.className).toBe('fs-velocity');
    decorations.dispose();
  });

  it('keeps fs-tier before fs-ai-mark even when ai-check mounts first', () => {
    const { store, decorations } = setup();
    store.recordAuthor({ handle: 'alice', followers: 900 });
    const article = tweetArticle('alice', '11');
    const row2 = article.querySelector('.handle-row')!;
    const mark = document.createElement('button');
    mark.className = 'fs-ai-mark';
    mark.textContent = 'AI 味 92%';
    row2.appendChild(mark);

    decorations.decorate(article, { postId: '11', author: { handle: 'alice' } });
    const tier = row2.querySelector('.fs-tier')!;
    expect(tier.nextElementSibling).toBe(mark);
    decorations.dispose();
  });

  it('does not append fs-tier inside the leaf promoted label span in .x-middot-group', () => {
    const { store, decorations } = setup();
    document.body.innerHTML = REDESIGN_TWEET_HTML.replace(
      '<span><a class="x-link" href="/sample_user/status/1800000000000000001">1小时</a></span>',
      '<span id="promo-span">推广</span>',
    );
    const article = document.querySelector('article')!;
    store.recordAuthor({ handle: 'sample_user', followers: 32_000 });
    const item = extractFeedItem(article)!;
    decorations.decorate(article, item);
    const promo = document.getElementById('promo-span')!;
    expect(promo.childElementCount).toBe(0);
    expect(promo.textContent).toBe('推广');
    expect(article.querySelector('.x-middot-group > .fs-tier')?.textContent).toBe('32K');
    decorations.dispose();
  });

  it('restores timeline view counts right after like when X hides analytics, and never duplicates native views', () => {
    const { store, decorations } = setup();
    store.recordAuthor({ handle: 'alice', followers: 10_000 });
    store.recordTweet(
      { postId: '101', handle: 'alice', createdAt: NOW - 4 * HOUR, views: 15_031, likes: 120 },
      NOW,
    );

    const article = document.createElement('article');
    article.setAttribute('data-testid', 'tweet');
    article.innerHTML = `
      <div data-testid="User-Name"><a href="/alice">@alice</a><a href="/alice/status/101">4h</a></div>
      <div role="group">
        <div class="slot-reply"><button data-testid="reply">1</button></div>
        <div class="slot-like"><button data-testid="like">120</button></div>
        <div class="slot-grok"><button aria-label="Grok 操作"></button></div>
        <div class="slot-right"><button data-testid="bookmark"></button></div>
      </div>`;
    document.body.appendChild(article);

    decorations.decorate(article, { postId: '101', author: { handle: 'alice' } });
    const views = article.querySelector<HTMLElement>('.fs-views');
    expect(views).not.toBeNull();
    expect(views?.getAttribute('data-fs-views')).toBe('101');
    expect(views?.getAttribute('data-fs-layout')).toBe('rweb');
    expect(views?.querySelector('.fs-views-count')?.textContent).toBe('15K');
    // 紧跟 like 槽位之后，位于 Grok 之前
    expect(views?.previousElementSibling?.className).toBe('slot-like');
    expect(views?.nextElementSibling?.className).toBe('slot-grok');
    // 重复装饰不产生副本
    decorations.decorate(article, { postId: '101', author: { handle: 'alice' } });
    expect(article.querySelectorAll('.fs-views')).toHaveLength(1);

    // 同一帖子曝光量上涨时走 Web Animations API 微刷新，绝不读取 offsetWidth 触发强制同步回流
    const countEl = views!.querySelector<HTMLElement>('.fs-views-count')!;
    const cancelSpy = vi.fn();
    const animateSpy = vi.fn(() => ({ cancel: cancelSpy }) as unknown as Animation);
    countEl.animate = animateSpy;
    const offsetWidthGetter = vi.fn(() => 42);
    Object.defineProperty(countEl, 'offsetWidth', {
      configurable: true,
      get: offsetWidthGetter,
    });
    store.recordTweet(
      { postId: '101', handle: 'alice', createdAt: NOW - 4 * HOUR, views: 15_500, likes: 125 },
      NOW + 60_000,
    );
    decorations.decorate(article, { postId: '101', author: { handle: 'alice' } });
    expect(countEl.textContent).toBe('15.5K');
    expect(offsetWidthGetter).not.toHaveBeenCalled();
    expect(animateSpy).toHaveBeenCalledTimes(1);

    // 再次上涨时先 cancel 旧动画再重播，同样零强制回流
    store.recordTweet(
      { postId: '101', handle: 'alice', createdAt: NOW - 4 * HOUR, views: 16_000, likes: 130 },
      NOW + 120_000,
    );
    decorations.decorate(article, { postId: '101', author: { handle: 'alice' } });
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(animateSpy).toHaveBeenCalledTimes(2);
    expect(offsetWidthGetter).not.toHaveBeenCalled();

    // prefers-reduced-motion: reduce 下跳过动画
    const origMatchMedia = window.matchMedia;
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    try {
      store.recordTweet(
        { postId: '101', handle: 'alice', createdAt: NOW - 4 * HOUR, views: 16_500, likes: 135 },
        NOW + 180_000,
      );
      decorations.decorate(article, { postId: '101', author: { handle: 'alice' } });
      expect(animateSpy).toHaveBeenCalledTimes(2);
    } finally {
      vi.stubGlobal('matchMedia', origMatchMedia);
    }

    // 已有原生 /analytics 的推文不重复注入
    document.body.innerHTML = REDESIGN_TWEET_HTML;
    const redesignArticle = document.querySelector('article')!;
    store.recordTweet(
      { postId: '1800000000000000001', handle: 'sample_user', createdAt: NOW - HOUR, views: 440 },
      NOW,
    );
    decorations.decorate(redesignArticle, extractFeedItem(redesignArticle)!);
    expect(redesignArticle.querySelector('.fs-views')).toBeNull();

    // 详情页主帖不重复注入，但下方回复列表照常注入
    history.replaceState(null, '', '/alice/status/101');
    const focal = tweetArticle('alice', '101');
    const reply = tweetArticle('bob', '102');
    store.recordTweet({ postId: '102', handle: 'bob', createdAt: NOW - HOUR, views: 256 }, NOW);
    decorations.decorate(focal, { postId: '101', author: { handle: 'alice' } });
    decorations.decorate(reply, { postId: '102', author: { handle: 'bob' } });
    expect(focal.querySelector('.fs-views')).toBeNull();
    expect(reply.querySelector('.fs-views .fs-views-count')?.textContent).toBe('256');
    decorations.dispose();
  });

  it('classifies timeline views tier by reach scale (normal / notable / high / mega) and breakout boost, and builds viewsHover', async () => {
    const { viewsHover, viewsTierOf } = await import('./decorations');
    const { store, decorations } = setup();
    store.recordAuthor({ handle: 'quiet', followers: 50_000 });
    store.recordAuthor({ handle: 'small', followers: 1_000 });
    store.recordAuthor({ handle: 'super_small', followers: 1_500 });
    store.recordAuthor({ handle: 'mid', followers: 80_000 });
    store.recordAuthor({ handle: 'viral', followers: 150_000 });

    // normal: <10K 且未破圈
    store.recordTweet(
      { postId: '201', handle: 'quiet', createdAt: NOW - 10 * HOUR, views: 3_200 },
      NOW,
    );
    // notable: 小号破圈 ≥3× 且 ≥3K（即便不足 10K 也提档至 notable）
    store.recordTweet(
      { postId: '202', handle: 'small', createdAt: NOW - 50 * HOUR, views: 6_000, likes: 80 },
      NOW,
    );
    // high: 超级破圈 ≥10× 且 ≥20K（即便不足 50K 也提档至 high）
    store.recordTweet(
      {
        postId: '203',
        handle: 'super_small',
        createdAt: NOW - 30 * HOUR,
        views: 25_000,
        likes: 300,
      },
      NOW,
    );
    // high: ≥50K 常规热曝
    store.recordTweet(
      { postId: '204', handle: 'mid', createdAt: NOW - 60 * HOUR, views: 68_000, likes: 520 },
      NOW,
    );
    // mega: ≥500K 现象级爆曝
    store.recordTweet(
      { postId: '205', handle: 'viral', createdAt: NOW - 60 * HOUR, views: 680_000, likes: 8_200 },
      NOW,
    );

    const articles = [
      ['quiet', '201', 'normal'],
      ['small', '202', 'notable'],
      ['super_small', '203', 'high'],
      ['mid', '204', 'high'],
      ['viral', '205', 'mega'],
    ] as const;
    for (const [handle, postId, expectedTier] of articles) {
      const article = tweetArticle(handle, postId);
      decorations.decorate(article, { postId, author: { handle } });
      expect(article.querySelector('.fs-views')?.getAttribute('data-fs-views-tier')).toBe(
        expectedTier,
      );
    }

    const statSmall = store.insight('202', NOW)!;
    expect(viewsTierOf(statSmall)).toBe('notable');
    const hoverZh = viewsHover(statSmall, 'zh')!;
    expect(hoverZh.title).toContain('6,000 次曝光');
    expect(hoverZh.title).toContain('破圈');
    expect(hoverZh.rows.some(([label]) => label === '浏览')).toBe(false);
    expect(hoverZh.footer).toContain('点击查看完整单帖洞察');

    const statMega = store.insight('205', NOW)!;
    expect(viewsTierOf(statMega)).toBe('mega');
    expect(viewsHover(statMega, 'zh')!.title).toContain('现象级曝光');
    expect(viewsHover(statMega, 'en')!.title).toContain('Mega reach');
    expect(viewsHover(statMega, 'en')!.footer).toContain('Click for full post insights');
    decorations.dispose();
  });

  it('opens post insight popover on .fs-views click and supports independent setViewsEnabled toggle', () => {
    const store = createTweetStatsStore();
    const opened: string[] = [];
    const decorations = createInsightDecorations({
      store,
      getLanguage: () => 'zh',
      now: () => NOW,
      onOpenPostInsight: (req) => opened.push(req.postId),
    });
    decorations.listenHover();
    store.recordAuthor({ handle: 'alice', followers: 5_000 });
    store.recordTweet({ postId: '301', handle: 'alice', createdAt: NOW - HOUR, views: 5_000 }, NOW);
    const article = tweetArticle('alice', '301');
    decorations.decorate(article, { postId: '301', author: { handle: 'alice' } });

    article.querySelector<HTMLButtonElement>('.fs-views-btn')!.click();
    expect(opened).toEqual(['301']);

    // 关闭时间线曝光量，不影响右上角流速和量级
    decorations.setViewsEnabled(false);
    expect(article.querySelector('.fs-views')).toBeNull();
    expect(article.querySelector('.fs-velocity')).not.toBeNull();
    expect(article.querySelector('.fs-tier')).not.toBeNull();

    // 恢复时间线曝光量，再单独关掉流速与量级，不影响底部曝光量
    decorations.setViewsEnabled(true);
    expect(article.querySelector('.fs-views')).not.toBeNull();
    decorations.setEnabled(false);
    expect(article.querySelector('.fs-velocity')).toBeNull();
    expect(article.querySelector('.fs-views')).not.toBeNull();
    decorations.dispose();
  });

  it('2026-12 XDS 扁平 <button data-engagement-action="generic" aria-label="1.2K views"> 识别为原生曝光，不重复注入 .fs-views', () => {
    const store = createTweetStatsStore();
    const decorations = createInsightDecorations({
      store,
      getLanguage: () => 'zh',
      now: () => NOW,
    });
    store.recordTweet({ postId: '302', handle: 'alice', createdAt: NOW - HOUR, views: 1_200 }, NOW);
    const article = document.createElement('article');
    article.innerHTML = `
      <div class="x-middot-group">
        <a href="/alice">Alice</a>
        <a href="/alice/status/302">1h</a>
      </div>
      <div role="group">
        <button data-engagement-action="like" aria-label="Like"></button>
        <button data-engagement-action="generic" aria-label="1.2K views">1.2K</button>
        <button data-engagement-action="share" aria-label="Share"></button>
      </div>`;
    document.body.appendChild(article);

    decorations.decorate(article, { postId: '302', author: { handle: 'alice' } });
    expect(article.querySelector('.fs-views')).toBeNull();

    // 2026-12 真机无 data-engagement-action / 无 href="/analytics" 的裸原生曝光按钮也必须识别并跳过
    const bareArticle = document.createElement('article');
    bareArticle.innerHTML = `
      <div class="x-middot-group">
        <a href="/alice">Alice</a>
        <a href="/alice/status/302">1h</a>
      </div>
      <div role="group">
        <button data-engagement-action="like" aria-label="喜欢"></button>
        <button aria-label="34,696 次曝光，查看帖子数据">3.4万</button>
        <button data-engagement-action="share" aria-label="分享"></button>
      </div>`;
    document.body.appendChild(bareArticle);
    decorations.decorate(bareArticle, { postId: '302', author: { handle: 'alice' } });
    expect(bareArticle.querySelector('.fs-views')).toBeNull();
    decorations.dispose();
  });
});
