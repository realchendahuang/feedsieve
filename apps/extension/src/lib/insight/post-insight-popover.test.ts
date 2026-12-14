// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MARK_ATTRIBUTE } from '../content/page-state';
import { createLazyPostInsight, type PostInsightSnapshot } from './post-insight-loader';
import {
  collectDetailReplyAudit,
  createPostInsightPopover,
  formatPostInsightMarkdown,
  POST_INSIGHT_POPOVER_CLASS,
} from './post-insight-popover';
import { createTweetStatsStore } from './tweet-stats';

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 14, 12);

function makeArticle(
  handle: string,
  postId: string,
  options: { spam?: boolean; aiMark?: boolean; aiFold?: boolean } = {},
): HTMLElement {
  const cell = document.createElement('div');
  cell.setAttribute('data-testid', 'cellInnerDiv');
  if (options.spam) cell.setAttribute(MARK_ATTRIBUTE, 'community-list|' + postId);
  if (options.aiFold) {
    const fold = document.createElement('div');
    fold.className = 'fs-ai-foldbar';
    cell.appendChild(fold);
  }
  const article = document.createElement('article');
  article.setAttribute('data-testid', 'tweet');
  article.innerHTML = `
    <div data-testid="User-Name">
      <a href="/${handle}">@${handle}</a>
      <a href="/${handle}/status/${postId}">1h</a>
    </div>
    <div data-testid="tweetText">reply text</div>`;
  if (options.aiMark) {
    const mark = document.createElement('button');
    mark.className = 'fs-ai-mark';
    mark.textContent = 'AI 味 90%';
    article.appendChild(mark);
  }
  cell.appendChild(article);
  document.body.appendChild(cell);
  return article;
}

describe('createPostInsightPopover', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    history.replaceState(null, '', '/home');
  });

  afterEach(() => {
    document.body.innerHTML = '';
    document.getElementById('feedsieve-post-insight-styles')?.remove();
  });

  it('renders 6 exact counts, clickable quotes/retweets links, ratios, weight bar and updates live', () => {
    const store = createTweetStatsStore();
    store.recordAuthor({ handle: 'alice', followers: 10_000 });
    store.recordTweet(
      {
        postId: '1800000000000000101',
        handle: 'alice',
        snippet: '一条干货爆帖正文',
        createdAt: NOW - 4 * HOUR,
        views: 45_210,
        likes: 1_234,
        retweets: 210,
        quotes: 58,
        replies: 140,
        bookmarks: 520,
      },
      NOW,
    );

    const buildSnapshot = (postId: string): PostInsightSnapshot | null => {
      const insight = store.insight(postId, NOW);
      if (!insight) return null;
      return {
        insight,
        author: store.author(insight.handle),
        multiple: { value: 4.5, estimated: false, medianViews: 10_000, sample: 25 },
        isSelf: false,
      };
    };

    const popover = createPostInsightPopover({
      getLanguage: () => 'zh',
      getSnapshot: buildSnapshot,
      getAuthor: (h) => store.author(h),
    });

    const stale = document.createElement('style');
    stale.id = 'feedsieve-post-insight-styles';
    stale.textContent = '/* stale */';
    document.documentElement.appendChild(stale);

    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    popover.open({ postId: '1800000000000000101', anchor });

    // 打开时自动刷新独立样式表，避免重载扩展后残留旧样式导致布局错乱
    expect(document.getElementById('feedsieve-post-insight-styles')?.textContent).toContain(
      '.fs-pi-score-item',
    );
    expect(document.getElementById('feedsieve-post-insight-styles')?.textContent).toContain(
      'superellipse(1.75)',
    );

    const panel = document.querySelector<HTMLElement>(`.${POST_INSIGHT_POPOVER_CLASS}`)!;
    expect(panel).not.toBeNull();
    expect(panel.querySelector('[data-fs-metric="views"] .fs-pi-cell-val')?.textContent).toBe(
      '45,210',
    );
    expect(panel.querySelector('[data-fs-metric="likes"] .fs-pi-cell-val')?.textContent).toBe(
      '1,234',
    );
    expect(panel.querySelector('[data-fs-metric="retweets"] .fs-pi-cell-val')?.textContent).toBe(
      '210',
    );
    expect(panel.querySelector('[data-fs-metric="quotes"] .fs-pi-cell-val')?.textContent).toBe(
      '58',
    );
    expect(panel.querySelector('[data-fs-metric="bookmarks"] .fs-pi-cell-val')?.textContent).toBe(
      '520',
    );

    // 他人帖子：纯转发和引用可跳转原生页，点赞不可跳转（X 私有化限制）
    expect(
      panel.querySelector<HTMLAnchorElement>('[data-fs-metric="quotes"]')?.getAttribute('href'),
    ).toBe('/alice/status/1800000000000000101/quotes');
    expect(
      panel.querySelector<HTMLAnchorElement>('[data-fs-metric="retweets"]')?.getAttribute('href'),
    ).toBe('/alice/status/1800000000000000101/retweets');
    expect(panel.querySelector('[data-fs-metric="likes"]')?.tagName).toBe('DIV');

    // 包含比率、相对常态、X 公开互动分千展明细与传播指数三项加分明细
    expect(panel.textContent).toContain('藏赞比');
    expect(panel.textContent).toContain('转赞比');
    expect(panel.textContent).toContain('评赞比');
    expect(panel.textContent).toContain('引用占比');
    expect(panel.textContent).toContain('4.5×');
    expect(panel.querySelectorAll('.fs-pi-seg')).toHaveLength(4);

    const xScore = panel.querySelector('[data-fs-section="x-score"]')!;
    expect(xScore.textContent).toContain('X 互动分');
    expect(xScore.textContent).toContain('/ 千展');
    expect(xScore.querySelector('[data-fs-score-kind="like"]')?.textContent).toContain(
      '1,234 × 0.708',
    );
    expect(xScore.querySelector('[data-fs-score-kind="reply"]')?.textContent).toContain('140 × 5');
    expect(xScore.querySelector('[data-fs-score-kind="quote"]')?.textContent).toContain('58 × 5');
    expect(xScore.querySelector('[data-fs-score-kind="retweet"]')?.textContent).toContain(
      '210 × 1',
    );
    // 零系统彩色 emoji，全部以精炼标签 + SVG 图标渲染
    expect(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(panel.textContent ?? '')).toBe(false);
    expect(panel.querySelectorAll('svg').length).toBeGreaterThanOrEqual(10);

    const viralSection = panel.querySelector('[data-fs-section="viral-score"]')!;
    expect(viralSection.textContent).toContain('传播指数');
    expect(viralSection.querySelector('[data-fs-viral-part="views"]')?.textContent).toContain(
      '/ 45',
    );
    expect(viralSection.querySelector('[data-fs-viral-part="engagement"]')?.textContent).toContain(
      '/ 35',
    );
    expect(viralSection.querySelector('[data-fs-viral-part="breakout"]')?.textContent).toContain(
      '/ 20',
    );

    // 新 GraphQL 数据到来时原地实时更新，弹窗保持打开
    store.recordTweet(
      {
        postId: '1800000000000000101',
        handle: 'alice',
        createdAt: NOW - 4 * HOUR,
        views: 52_000,
        likes: 1_500,
        retweets: 240,
        quotes: 70,
        replies: 160,
        bookmarks: 600,
      },
      NOW + 60_000,
    );
    popover.refresh();
    expect(popover.isOpen()).toBe(true);
    expect(panel.querySelector('[data-fs-metric="views"] .fs-pi-cell-val')?.textContent).toBe(
      '52,000',
    );
    expect(panel.querySelector('[data-fs-metric="quotes"] .fs-pi-cell-val')?.textContent).toBe(
      '70',
    );

    // 按 Escape 关闭
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(popover.isOpen()).toBe(false);
    expect(document.querySelector(`.${POST_INSIGHT_POPOVER_CLASS}`)).toBeNull();
    popover.dispose();
  });

  it('links likes page only for self posts and copies Markdown summary on click', async () => {
    const store = createTweetStatsStore();
    store.recordAuthor({ handle: 'me', followers: 5_000 });
    store.recordTweet(
      {
        postId: '1800000000000000202',
        handle: 'me',
        snippet: '我自己发的一条帖子',
        createdAt: NOW - 2 * HOUR,
        views: 3_000,
        likes: 40,
        retweets: 10,
        quotes: 5,
        replies: 60,
        bookmarks: 20,
      },
      NOW,
    );
    const copied: string[] = [];
    const popover = createPostInsightPopover({
      getLanguage: () => 'zh',
      getSnapshot: (postId) => {
        const insight = store.insight(postId, NOW);
        return insight ? { insight, author: store.author('me'), isSelf: true } : null;
      },
      getAuthor: (h) => store.author(h),
      copyText: async (text) => {
        copied.push(text);
      },
    });

    popover.open({ postId: '1800000000000000202' });
    const panel = document.querySelector<HTMLElement>(`.${POST_INSIGHT_POPOVER_CLASS}`)!;
    expect(panel.querySelector('.fs-pi-title')?.textContent).toBe('我的帖子数据');
    expect(
      panel.querySelector<HTMLAnchorElement>('[data-fs-metric="likes"]')?.getAttribute('href'),
    ).toBe('/me/status/1800000000000000202/likes');
    // 回复数 60 > 点赞数 40：显示精炼短标签，完整解释收进 hover 提示
    expect(panel.textContent).toContain('争议较高');
    const debateChip = [...panel.querySelectorAll<HTMLElement>('.fs-pi-note')].find((n) =>
      n.textContent?.includes('争议较高'),
    )!;
    expect(debateChip.getAttribute('data-fs-tip')).toContain('讨论争议度较高');

    const copyBtn = panel.querySelector<HTMLButtonElement>('.fs-pi-btn-primary')!;
    copyBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(copied).toHaveLength(1);
    expect(copied[0]).toContain('@me');
    expect(copied[0]).toContain('3,000');
    expect(copied[0]).toContain('纯转发: 10');
    expect(copied[0]).toContain('引用: 5');
    expect(copied[0]).toContain('X 公开互动分（千展）');
    expect(copied[0]).toContain('/45');
    expect(copyBtn.textContent).toBe('已复制');

    const md = formatPostInsightMarkdown(
      {
        insight: store.insight('1800000000000000202', NOW)!,
        author: store.author('me'),
        isSelf: true,
      },
      'en',
    );
    expect(md).toContain('Reposts: 10');
    expect(md).toContain('Quotes: 5');
    popover.dispose();
  });

  it('audits loaded replies on detail pages and scrolls to VIP replies on chip click', () => {
    const store = createTweetStatsStore();
    store.recordAuthor({ handle: 'author', followers: 20_000 });
    store.recordAuthor({ handle: 'vip_big', followers: 250_000 });
    store.recordAuthor({ handle: 'vip_mid', followers: 18_000 });
    store.recordAuthor({ handle: 'spam_bot', followers: 20 });
    store.recordTweet(
      {
        postId: '1800000000000000303',
        handle: 'author',
        createdAt: NOW - 3 * HOUR,
        views: 15_000,
        likes: 300,
        replies: 12,
      },
      NOW,
    );

    history.replaceState(null, '', '/author/status/1800000000000000303');
    makeArticle('author', '1800000000000000303');
    makeArticle('spam_bot', '1800000000000000304', { spam: true });
    makeArticle('vip_mid', '1800000000000000305', { aiMark: true });
    makeArticle('vip_big', '1800000000000000306');
    makeArticle('ai_folded', '1800000000000000307', { aiFold: true });

    const audit = collectDetailReplyAudit('1800000000000000303', (h) => store.author(h));
    expect(audit).not.toBeNull();
    expect(audit!.loadedReplies).toBe(4);
    expect(audit!.spamCount).toBe(1);
    expect(audit!.aiCount).toBe(2);
    expect(audit!.topRepliers.map((v) => v.handle)).toEqual(['vip_big', 'vip_mid']);

    const locatePost = vi.fn(() => true);
    const popover = createPostInsightPopover({
      getLanguage: () => 'zh',
      getSnapshot: (postId) => {
        const insight = store.insight(postId, NOW);
        return insight ? { insight, author: store.author('author'), isSelf: false } : null;
      },
      getAuthor: (h) => store.author(h),
      locatePost,
    });

    popover.open({ postId: '1800000000000000303' });
    const panel = document.querySelector<HTMLElement>(`.${POST_INSIGHT_POPOVER_CLASS}`)!;
    expect(panel.textContent).toContain('已加载 4 条 · 水军 1 · AI 号 2');

    const firstVip = panel.querySelector<HTMLButtonElement>('.fs-pi-vip-chip')!;
    expect(firstVip.textContent).toContain('@vip_big');
    firstVip.click();
    expect(locatePost).toHaveBeenCalledWith('1800000000000000306');
    expect(popover.isOpen()).toBe(false);
    popover.dispose();
  });

  it('lazy loader loads on demand and toggles closed when clicking the same post again', async () => {
    const store = createTweetStatsStore();
    store.recordTweet(
      { postId: '1800000000000000404', handle: 'alice', createdAt: NOW - HOUR, views: 500 },
      NOW,
    );
    const loadFactory = vi.fn(async () => createPostInsightPopover);
    const lazy = createLazyPostInsight({
      getLanguage: () => 'zh',
      getSnapshot: (postId) => {
        const insight = store.insight(postId, NOW);
        return insight ? { insight, isSelf: false } : null;
      },
      getAuthor: (h) => store.author(h),
      loadFactory,
    });

    expect(lazy.isLoaded()).toBe(false);
    expect(loadFactory).not.toHaveBeenCalled();

    await lazy.open({ postId: '1800000000000000404' });
    expect(loadFactory).toHaveBeenCalledTimes(1);
    expect(lazy.isOpen()).toBe(true);
    expect(lazy.openPostId()).toBe('1800000000000000404');

    // 再次点击同一帖子：收起浮层，不再重复加载
    await lazy.open({ postId: '1800000000000000404' });
    expect(loadFactory).toHaveBeenCalledTimes(1);
    expect(lazy.isOpen()).toBe(false);
    lazy.dispose();
  });

  it('shows AgeFilter notice for posts older than 48 hours', () => {
    const store = createTweetStatsStore();
    store.recordTweet(
      {
        postId: '1800000000000000505',
        handle: 'alice',
        createdAt: NOW - 72 * HOUR,
        views: 10_000,
        likes: 100,
      },
      NOW,
    );
    const popover = createPostInsightPopover({
      getLanguage: () => 'zh',
      getSnapshot: (postId) => {
        const insight = store.insight(postId, NOW);
        return insight ? { insight, isSelf: false } : null;
      },
      getAuthor: (h) => store.author(h),
    });
    popover.open({ postId: '1800000000000000505' });
    const panel = document.querySelector<HTMLElement>(`.${POST_INSIGHT_POPOVER_CLASS}`)!;
    expect(panel.textContent).toContain('超 48h');
    const chip = panel.querySelector<HTMLElement>('.fs-pi-note')!;
    expect(chip.getAttribute('data-fs-tip')).toContain('AgeFilter');
    chip.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(document.querySelector('.fs-pi-tip')?.textContent).toContain('AgeFilter');
    popover.dispose();
    expect(document.querySelector('.fs-pi-tip')).toBeNull();
  });
});
