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
      '.fs-pi-tabs',
    );
    expect(document.getElementById('feedsieve-post-insight-styles')?.textContent).toContain(
      'superellipse(1.75)',
    );

    const panel = document.querySelector<HTMLElement>(`.${POST_INSIGHT_POPOVER_CLASS}`)!;
    expect(panel).not.toBeNull();
    expect(panel.querySelector('[data-fs-panel="overview"]')).not.toBeNull();
    expect(panel.querySelector('[data-fs-tab="overview"]')?.getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(panel.querySelector('[data-fs-tab="replies"]')).toBeNull();

    // 概览页：6 项精确计数 + SVG 热度分环形图 + 比平时标尺 + 推荐期
    expect(panel.querySelector('.fs-pi-tab-indicator')).not.toBeNull();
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
    expect(panel.querySelector('[data-fs-chart="viral-ring"] svg')).not.toBeNull();
    expect(panel.textContent).toContain('高于平时 4.5×');
    expect(panel.textContent).toContain('剩 44h');

    // 他人帖子：纯转发和引用可跳转原生页，点赞不可跳转（X 私有化限制）
    expect(
      panel.querySelector<HTMLAnchorElement>('[data-fs-metric="quotes"]')?.getAttribute('href'),
    ).toBe('/alice/status/1800000000000000101/quotes');
    expect(
      panel.querySelector<HTMLAnchorElement>('[data-fs-metric="retweets"]')?.getAttribute('href'),
    ).toBe('/alice/status/1800000000000000101/retweets');
    expect(panel.querySelector('[data-fs-metric="likes"]')?.tagName).toBe('DIV');
    expect(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(panel.textContent ?? '')).toBe(false);
    // 极简减法：Tab、6 项 KPI、Hero 事实与进度条零装饰图标，概览整卡仅保留功能/图表 SVG（关闭/热度环/下载/复制）
    expect(panel.querySelectorAll('.fs-pi-tab svg')).toHaveLength(0);
    expect(panel.querySelectorAll('.fs-pi-grid svg')).toHaveLength(0);
    expect(panel.querySelectorAll('.fs-pi-hero-facts svg')).toHaveLength(0);
    expect(panel.querySelectorAll('.fs-pi-meter svg')).toHaveLength(0);
    expect(panel.querySelectorAll('svg').length).toBeLessThanOrEqual(5);

    // 概览页点击「看明细」向右滑入「算分」Tab，SVG 环形占比图悬停可弹浮签并联动高亮图例
    panel.querySelector<HTMLButtonElement>('.fs-pi-section-link')!.click();
    const algoPanel = panel.querySelector('[data-fs-panel="algorithm"]')!;
    expect(algoPanel).not.toBeNull();
    expect(algoPanel.classList.contains('is-enter-right')).toBe(true);
    expect(panel.querySelector('[data-fs-chart="x-score-donut"] svg')).not.toBeNull();
    expect(panel.querySelectorAll('.fs-pi-seg')).toHaveLength(4);
    const replySlice = panel.querySelector('.fs-pi-donut-seg.fs-pi-seg-reply')!;
    replySlice.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(document.querySelector('.fs-pi-tip')?.textContent).toContain('140 × 5');
    replySlice.dispatchEvent(new MouseEvent('mouseenter'));
    expect(panel.querySelector('.fs-pi-donut-layout')?.getAttribute('data-fs-hover-kind')).toBe(
      'reply',
    );
    replySlice.dispatchEvent(new MouseEvent('mouseleave'));
    expect(
      panel.querySelector('.fs-pi-donut-layout')?.getAttribute('data-fs-hover-kind'),
    ).toBeNull();

    const xScore = panel.querySelector('[data-fs-section="x-score"]')!;
    expect(xScore.textContent).toContain('X 推流分');
    expect(xScore.textContent).toContain('/ 千阅');
    expect(xScore.querySelector('[data-fs-score-kind="like"]')?.textContent).toContain(
      '1,234 × 0.708',
    );
    expect(xScore.querySelector('[data-fs-score-kind="reply"]')?.textContent).toContain('140 × 5');
    expect(xScore.querySelector('[data-fs-score-kind="quote"]')?.textContent).toContain('58 × 5');
    expect(xScore.querySelector('[data-fs-score-kind="retweet"]')?.textContent).toContain(
      '210 × 1',
    );

    const viralSection = panel.querySelector('[data-fs-section="viral-score"]')!;
    expect(viralSection.querySelector('[data-fs-chart="viral-capacity"]')).not.toBeNull();
    expect(viralSection.textContent).toContain('热度分');
    expect(viralSection.querySelector('[data-fs-viral-part="views"]')?.textContent).toContain(
      '/ 45',
    );
    expect(viralSection.querySelector('[data-fs-viral-part="engagement"]')?.textContent).toContain(
      '/ 35',
    );
    expect(viralSection.querySelector('[data-fs-viral-part="breakout"]')?.textContent).toContain(
      '/ 20',
    );
    expect(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(panel.textContent ?? '')).toBe(false);

    // 键盘 ArrowRight 从「算分」切换至「互动」Tab：2×2 比率基准刻度尺 + 互动分布条
    panel
      .querySelector<HTMLButtonElement>('[data-fs-tab="algorithm"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(panel.querySelector('[data-fs-panel="engagement"]')).not.toBeNull();
    expect(panel.textContent).toContain('收藏 / 赞');
    expect(panel.textContent).toContain('转发 / 赞');
    expect(panel.textContent).toContain('回复 / 赞');
    expect(panel.textContent).toContain('引用占比');
    expect(panel.querySelector('[data-fs-section="action-mix"]')).not.toBeNull();
    expect(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(panel.textContent ?? '')).toBe(false);

    // 新 GraphQL 数据到来时静默原地更新（不重播入场动画），并保留当前所在 Tab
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
    const refreshedEng = panel.querySelector('[data-fs-panel="engagement"]')!;
    expect(refreshedEng).not.toBeNull();
    expect(refreshedEng.classList.contains('is-anim')).toBe(false);

    // 切回「概览」Tab：向左滑入且计数已实时更新
    panel.querySelector<HTMLButtonElement>('[data-fs-tab="overview"]')!.click();
    expect(
      panel.querySelector('[data-fs-panel="overview"]')?.classList.contains('is-enter-left'),
    ).toBe(true);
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

  it('links likes page only for self posts and copies/downloads OG insight image on click', async () => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    const originalToBlob = HTMLCanvasElement.prototype.toBlob;
    const drawnTexts: string[] = [];
    const fakeCtx = {
      font: '12px sans-serif',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      measureText(text: string) {
        return { width: Array.from(text).length * 8 } as TextMetrics;
      },
      fillText(text: string) {
        drawnTexts.push(text);
      },
      fillRect: () => undefined,
      clearRect: () => undefined,
      save: () => undefined,
      restore: () => undefined,
      scale: () => undefined,
      translate: () => undefined,
      clip: () => undefined,
      arc: () => undefined,
      arcTo: () => undefined,
      beginPath: () => undefined,
      closePath: () => undefined,
      moveTo: () => undefined,
      lineTo: () => undefined,
      fill: () => undefined,
      stroke: () => undefined,
      drawImage: () => undefined,
      createRadialGradient: () => ({ addColorStop: () => undefined }),
      createLinearGradient: () => ({ addColorStop: () => undefined }),
    } as unknown as CanvasRenderingContext2D;
    HTMLCanvasElement.prototype.getContext = (() =>
      fakeCtx) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.toBlob = function toBlob(cb) {
      cb(new Blob(['fake-png'], { type: 'image/png' }));
    };

    try {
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
      const copied: Array<{ blob: Blob; filename: string }> = [];
      const downloaded: Array<{ blob: Blob; filename: string }> = [];
      const popover = createPostInsightPopover({
        getLanguage: () => 'zh',
        getSnapshot: (postId) => {
          const insight = store.insight(postId, NOW);
          return insight ? { insight, author: store.author('me'), isSelf: true } : null;
        },
        getAuthor: (h) => store.author(h),
        now: () => NOW,
        copyImage: async (blobPromise, filename) => {
          const blob = await blobPromise;
          copied.push({ blob, filename });
          return 'copied';
        },
        downloadImage: (blob, filename) => {
          downloaded.push({ blob, filename });
        },
      });

      popover.open({ postId: '1800000000000000202' });
      const panel = document.querySelector<HTMLElement>(`.${POST_INSIGHT_POPOVER_CLASS}`)!;
      expect(panel.getAttribute('aria-label')).toBe('我的帖子');
      expect(panel.querySelector('.fs-pi-note')).toBeNull();
      expect(panel.querySelector('.fs-pi-foot-note')?.textContent).toContain('@me · 5000 粉 · 2h');
      expect(
        panel.querySelector<HTMLAnchorElement>('[data-fs-metric="likes"]')?.getAttribute('href'),
      ).toBe('/me/status/1800000000000000202/likes');
      // 回复数 60 > 点赞数 40：顶栏不再塞冗余诊断胶囊，在「互动」Tab 的回复/赞基准尺标出警示
      panel.querySelector<HTMLButtonElement>('[data-fs-tab="engagement"]')!.click();
      expect(
        panel.querySelector('[data-fs-ratio="reply-like"] .fs-pi-meter-val.is-warn')?.textContent,
      ).toBe('150%');

      const copyBtn = panel.querySelector<HTMLButtonElement>('[data-fs-action="copy-image"]')!;
      expect(copyBtn.textContent).toBe('复制长图');
      copyBtn.click();
      await new Promise((r) => setTimeout(r, 10));
      expect(copied).toHaveLength(1);
      expect(copied[0]!.blob.type).toBe('image/png');
      expect(copied[0]!.filename).toBe('feedsieve-insight-me-1800000000000000202.png');
      expect(drawnTexts).toContain('@me');
      expect(drawnTexts).toContain('3,000');
      expect(drawnTexts).toContain('概览');
      expect(drawnTexts).toContain('算分');
      expect(drawnTexts).toContain('互动');
      expect(copyBtn.textContent).toBe('已复制');

      const downloadBtn = panel.querySelector<HTMLButtonElement>(
        '[data-fs-action="download-image"]',
      )!;
      downloadBtn.click();
      await new Promise((r) => setTimeout(r, 10));
      expect(downloaded).toHaveLength(1);
      expect(downloaded[0]!.filename).toBe('feedsieve-insight-me-1800000000000000202.png');
      expect(copyBtn.textContent).toBe('已下载');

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
    } finally {
      HTMLCanvasElement.prototype.getContext = originalGetContext;
      HTMLCanvasElement.prototype.toBlob = originalToBlob;
    }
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
    const repliesTab = panel.querySelector<HTMLButtonElement>('[data-fs-tab="replies"]')!;
    expect(repliesTab).not.toBeNull();
    expect(repliesTab.textContent).toContain('4');

    // 切入「评论」Tab 查看健康度堆叠图与高粉回复
    repliesTab.click();
    expect(panel.querySelector('[data-fs-panel="replies"]')).not.toBeNull();
    expect(panel.querySelector('[data-fs-chart="reply-health"]')).not.toBeNull();
    expect(panel.textContent).toContain('已看 4 条 · 水军 1 · AI 2');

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
    expect(panel.querySelector('.fs-pi-note')).toBeNull();
    expect(panel.querySelector('.fs-pi-hero-verdict')?.textContent).toBe('已过 48h 推荐期');
    const windowMeter = panel.querySelector<HTMLElement>('.fs-pi-meter')!;
    expect(windowMeter.getAttribute('data-fs-tip')).toContain('48 小时');
    windowMeter.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(document.querySelector('.fs-pi-tip')?.textContent).toContain('48 小时');
    popover.dispose();
    expect(document.querySelector('.fs-pi-tip')).toBeNull();
  });

  it('aligns inner hero heat colors with outer hot velocity and keeps viral score consistent', () => {
    const store = createTweetStatsStore();
    store.recordAuthor({ handle: 'creator', followers: 22_000 });
    store.recordTweet(
      {
        postId: '1800000000000000606',
        handle: 'creator',
        createdAt: NOW - 6.2 * HOUR,
        views: 22_636,
        likes: 287,
        retweets: 25,
        quotes: 4,
        replies: 31,
        bookmarks: 327,
      },
      NOW,
    );
    const insight = store.insight('1800000000000000606', NOW)!;
    const popover = createPostInsightPopover({
      getLanguage: () => 'zh',
      getSnapshot: () => ({
        insight,
        author: store.author('creator'),
        multiple: { value: 7.9, estimated: true, medianViews: 6_000, sample: 30 },
        isSelf: true,
      }),
      getAuthor: (h) => store.author(h),
    });

    popover.open({ postId: '1800000000000000606' });
    const panel = document.querySelector<HTMLElement>(`.${POST_INSIGHT_POPOVER_CLASS}`)!;
    expect(panel.querySelector('.fs-pi-live-dot')).toBeNull();
    expect(
      panel.querySelector('[data-fs-section="overview-hero"]')?.getAttribute('data-fs-heat'),
    ).toBe('hot');
    expect(panel.querySelector('[data-fs-chart="viral-ring"]')?.getAttribute('data-fs-heat')).toBe(
      'hot',
    );
    expect(panel.querySelector('.fs-pi-ring-val')?.textContent).toBe(String(insight.viral));
    expect(Number(panel.querySelector('.fs-pi-ring-val')?.textContent)).toBe(73);
    expect(panel.querySelector('.fs-pi-ring-fg')?.getAttribute('stroke')).toBe(
      'var(--fs-pi-ring-hot)',
    );
    expect(panel.querySelector('.fs-pi-hero-verdict')?.classList.contains('is-accent')).toBe(true);
    expect(panel.querySelector('.fs-pi-fact.is-hot')).not.toBeNull();
    expect(panel.querySelector('.fs-pi-meter-fill.is-accent')).not.toBeNull();
    expect(panel.querySelector('.fs-pi-meter-val.is-accent')).not.toBeNull();

    // 切入算分 Tab：总分同样与热度分一致并带热色强调
    panel.querySelector<HTMLButtonElement>('[data-fs-tab="algorithm"]')!.click();
    expect(panel.querySelector('.fs-pi-score-total.is-hot')?.textContent).toContain('73');

    popover.dispose();
  });

  it('对话框与 Tab 具备完整 ARIA/焦点治理，帮助图标为可聚焦按钮，底栏不含自夸提示', () => {
    const store = createTweetStatsStore();
    store.recordAuthor({ handle: 'alice', followers: 10_000 });
    store.recordTweet(
      {
        postId: '1800000000000000707',
        handle: 'alice',
        createdAt: NOW - 3 * HOUR,
        views: 25_000,
        likes: 400,
        retweets: 50,
        quotes: 20,
        replies: 60,
        bookmarks: 120,
      },
      NOW,
    );
    const popover = createPostInsightPopover({
      getLanguage: () => 'zh',
      getSnapshot: () => ({
        insight: store.insight('1800000000000000707', NOW)!,
        author: store.author('alice'),
        isSelf: false,
      }),
      getAuthor: (h) => store.author(h),
    });

    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();

    popover.open({ postId: '1800000000000000707', anchor: trigger });
    const panel = document.querySelector<HTMLElement>(`.${POST_INSIGHT_POPOVER_CLASS}`)!;
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.getAttribute('aria-modal')).toBe('true');

    // 底栏无实测增量时，不挂「随页面数据自动刷新，不发额外请求」自夸提示
    const footNote = panel.querySelector('.fs-pi-foot-note')!;
    expect(footNote.hasAttribute('data-fs-tip')).toBe(false);

    // Tab 与 tabpanel 互相绑定 aria-controls / aria-labelledby
    const algoTab = panel.querySelector<HTMLButtonElement>('[data-fs-tab="algorithm"]')!;
    algoTab.click();
    const algoPanel = panel.querySelector<HTMLElement>('[data-fs-panel="algorithm"]')!;
    expect(algoTab.id).toBe('fs-pi-tab-algorithm');
    expect(algoTab.getAttribute('aria-controls')).toBe('fs-pi-panel-algorithm');
    expect(algoPanel.id).toBe('fs-pi-panel-algorithm');
    expect(algoPanel.getAttribute('aria-labelledby')).toBe('fs-pi-tab-algorithm');

    // 帮助图标为原生 <button>（使用统一 `!` 图标），键盘 focusin 即可弹出浮签
    const helpBtn = panel.querySelector<HTMLButtonElement>('button.fs-pi-help')!;
    expect(helpBtn).not.toBeNull();
    expect(helpBtn.innerHTML).toContain('M12 8v4');
    helpBtn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(document.querySelector('.fs-pi-tip')?.textContent).toContain('回复 5 分');

    // 互动图色相区分且条形图无 delayed-backwards 隐藏态
    const styleText = document.getElementById('feedsieve-post-insight-styles')?.textContent ?? '';
    expect(styleText).toContain('--fs-pi-chart-sky: var(--fs-tone-warning)');
    expect(styleText).toContain('--fs-pi-info: var(--fs-tone-accent)');
    expect(styleText).not.toContain('fs-pi-bar-grow 540ms');

    // Escape 关闭后焦点回到触发按钮
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(trigger);
    popover.dispose();
  });

  it('懒加载包装器在模块加载期间被 close/dispose 后不再把过期浮层挂到页面上', async () => {
    let resolveFactory!: (factory: typeof createPostInsightPopover) => void;
    const lazy = createLazyPostInsight({
      getLanguage: () => 'zh',
      getSnapshot: () => null,
      getAuthor: () => undefined,
      loadFactory: () =>
        new Promise((resolve) => {
          resolveFactory = resolve;
        }),
    });

    const openSpy = vi.fn();
    const disposeSpy = vi.fn();
    const pending = lazy.open({ postId: '1800000000000000999' });
    lazy.close();
    resolveFactory(() => ({
      open: openSpy,
      refresh: vi.fn(),
      close: vi.fn(),
      isOpen: () => false,
      openPostId: () => null,
      dispose: disposeSpy,
    }));
    await pending;
    expect(openSpy).not.toHaveBeenCalled();
    lazy.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
  });

  it('快照缺失或加载异常时展示 1.5px 矢量图标空态与重试 CTA，数据就绪后无缝切换为完整洞察卡', () => {
    const store = createTweetStatsStore();
    let mode: 'null' | 'throw' | 'ready' = 'null';
    const popover = createPostInsightPopover({
      getLanguage: () => 'zh',
      getSnapshot: (postId) => {
        if (mode === 'throw') throw new Error('snapshot boom');
        if (mode === 'null') return null;
        const insight = store.insight(postId, NOW);
        return insight ? { insight, isSelf: false } : null;
      },
      getAuthor: (h) => store.author(h),
    });

    popover.open({ postId: '1800000000000000808' });
    let panel = document.querySelector<HTMLElement>(`.${POST_INSIGHT_POPOVER_CLASS}`)!;
    expect(panel.getAttribute('data-fs-state')).toBe('empty');
    expect(panel.querySelector('.fs-pi-empty-icon svg')?.getAttribute('stroke-width')).toBe('1.5');
    expect(panel.textContent).toContain('暂未采到帖子数据');

    // 加载异常时切为错误空态
    mode = 'throw';
    panel.querySelector<HTMLButtonElement>('.fs-pi-empty-actions .fs-pi-btn-primary')!.click();
    panel = document.querySelector<HTMLElement>(`.${POST_INSIGHT_POPOVER_CLASS}`)!;
    expect(panel.getAttribute('data-fs-state')).toBe('error');
    expect(panel.querySelector('.fs-pi-empty-icon.is-error')).not.toBeNull();
    expect(panel.textContent).toContain('加载帖子数据失败');

    // 数据就绪后点重试无缝进入完整洞察卡，空算分/互动 Tab 带 1.5px 图标与「返回概览」衔接
    store.recordTweet(
      { postId: '1800000000000000808', handle: 'empty_post', createdAt: NOW - HOUR, views: 0 },
      NOW,
    );
    mode = 'ready';
    panel.querySelector<HTMLButtonElement>('.fs-pi-empty-actions .fs-pi-btn-primary')!.click();
    panel = document.querySelector<HTMLElement>(`.${POST_INSIGHT_POPOVER_CLASS}`)!;
    expect(panel.getAttribute('data-fs-state')).toBeNull();
    expect(panel.querySelector('.fs-pi-close svg')?.getAttribute('stroke-width')).toBe('1.5');

    panel.querySelector<HTMLButtonElement>('[data-fs-tab="algorithm"]')!.click();
    expect(panel.querySelector('.fs-pi-empty-icon svg')?.getAttribute('stroke-width')).toBe('1.5');
    panel.querySelector<HTMLButtonElement>('.fs-pi-empty-actions .fs-pi-btn-primary')!.click();
    expect(panel.querySelector('[data-fs-panel="overview"]')).not.toBeNull();
    popover.dispose();
  });

  it('顶部液态玻璃 Tab 复用 250Hz 双弹簧 WAAPI 物理、焦散扫光、按压浮起与 instant 降级', () => {
    const store = createTweetStatsStore();
    store.recordAuthor({ handle: 'glass', followers: 12_000 });
    store.recordTweet(
      {
        postId: '1800000000000000909',
        handle: 'glass',
        createdAt: NOW - 2 * HOUR,
        views: 8_500,
        likes: 220,
        retweets: 35,
        quotes: 8,
        replies: 19,
        bookmarks: 90,
      },
      NOW,
    );

    const popover = createPostInsightPopover({
      getLanguage: () => 'zh',
      getSnapshot: (postId) => {
        const insight = store.insight(postId, NOW);
        return insight ? { insight, author: store.author('glass'), isSelf: false } : null;
      },
      getAuthor: (h) => store.author(h),
    });

    popover.open({ postId: '1800000000000000909' });
    const styleText = document.getElementById('feedsieve-post-insight-styles')?.textContent ?? '';
    expect(styleText).toContain('corner-shape: superellipse(1.06)');
    expect(styleText).toContain('backdrop-filter: blur(var(--fs-pi-pill-blur))');
    expect(styleText).toContain('148deg');
    expect(styleText).toContain('108deg');
    expect(styleText).toContain('.fs-pi-tab-label::after');
    expect(styleText).not.toContain('will-change: transform, width');

    const panel = document.querySelector<HTMLElement>(`.${POST_INSIGHT_POPOVER_CLASS}`)!;
    const tabList = panel.querySelector<HTMLElement>('.fs-pi-tabs')!;
    const indicator = panel.querySelector<HTMLElement>('.fs-pi-tab-indicator')!;
    const overviewBtn = panel.querySelector<HTMLButtonElement>('[data-fs-tab="overview"]')!;
    const algoBtn = panel.querySelector<HTMLButtonElement>('[data-fs-tab="algorithm"]')!;
    const engageBtn = panel.querySelector<HTMLButtonElement>('[data-fs-tab="engagement"]')!;
    const algoLabel = algoBtn.querySelector<HTMLElement>('[data-tone-pill-label]')!;

    const makeRect = (left: number, top: number, width: number, height: number): DOMRect => ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
      toJSON: () => ({}),
    });

    vi.spyOn(tabList, 'getBoundingClientRect').mockReturnValue(makeRect(0, 0, 260, 36));
    vi.spyOn(overviewBtn, 'getBoundingClientRect').mockReturnValue(makeRect(2, 3, 60, 30));
    vi.spyOn(algoBtn, 'getBoundingClientRect').mockReturnValue(makeRect(66, 3, 60, 30));
    vi.spyOn(engageBtn, 'getBoundingClientRect').mockReturnValue(makeRect(130, 3, 60, 30));

    const pillCalls: Array<{ frames: Keyframe[]; opts: KeyframeAnimationOptions }> = [];
    const labelCalls: Array<{ frames: Keyframe[]; opts: KeyframeAnimationOptions }> = [];
    const fakeAnim = () => ({ cancel: vi.fn(), onfinish: null }) as unknown as Animation;
    indicator.animate = vi.fn((frames, opts) => {
      pillCalls.push({
        frames: frames as Keyframe[],
        opts: opts as KeyframeAnimationOptions,
      });
      return fakeAnim();
    });
    algoLabel.animate = vi.fn((frames, opts) => {
      labelCalls.push({
        frames: frames as Keyframe[],
        opts: opts as KeyframeAnimationOptions,
      });
      return fakeAnim();
    });

    // 触发一次 resize 让 controller 以真实几何锁定初始槽位
    window.dispatchEvent(new Event('resize'));
    expect(indicator.style.transform).toBe('translate3d(2px, 3px, 0)');

    // 1. 切换至「算分」：触发 37 帧双弹簧 WAAPI 飞行 + ::after 焦散扫光 + 落点文字脉冲
    algoBtn.click();
    const flightCall = pillCalls.find((c) => !c.opts.pseudoElement && c.frames.length === 37);
    expect(flightCall).toBeDefined();
    expect(String(flightCall!.frames[8]!.transform)).toContain('scale3d(');
    const causticCall = pillCalls.find((c) => c.opts.pseudoElement === '::after');
    expect(causticCall).toBeDefined();
    expect(labelCalls.length).toBeGreaterThanOrEqual(1);
    expect(indicator.style.transform).toBe('translate3d(66px, 3px, 0)');

    // 2. 在当前激活 Tab 上 pointerdown：触发原位液滴浮起（1.03×1.13）
    pillCalls.length = 0;
    algoBtn.dispatchEvent(
      new PointerEvent('pointerdown', {
        button: 0,
        pointerId: 1,
        clientX: 90,
        clientY: 18,
        bubbles: true,
      }),
    );
    const liftCall = pillCalls.find(
      (c) =>
        !c.opts.pseudoElement &&
        c.frames.length === 2 &&
        String(c.frames[1]!.transform).includes('scale3d(1.03, 1.13, 1)'),
    );
    expect(liftCall).toBeDefined();
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 90, clientY: 18 }));

    // 3. data-tone-motion="instant" 降级：跳过 WAAPI 直接瞬移
    document.documentElement.setAttribute('data-tone-motion', 'instant');
    pillCalls.length = 0;
    try {
      engageBtn.click();
      expect(pillCalls).toHaveLength(0);
      expect(indicator.style.transform).toBe('translate3d(130px, 3px, 0)');
    } finally {
      document.documentElement.removeAttribute('data-tone-motion');
    }

    popover.dispose();
  });
});
