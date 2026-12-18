// @vitest-environment happy-dom
/**
 * 推文精美卡片 Canvas 2D 引擎的布局与绘制回归测试（用假 ctx 记录绘制指令）。
 */
import type { RichTweetSnapshot } from '@feedsieve/x-adapter';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CARD_BACKDROPS,
  CARD_EXPORT_SCALE,
  CARD_LOGICAL_WIDTH,
  createEmptyCardAssets,
  drawTweetCard,
  mergeInsightWithRichTweet,
  type HydratedCardAssets,
  type TweetCardInput,
} from './tweet-card';
import {
  CARD_BACKDROP_IDS,
  DEFAULT_SHARE_CARD_PREFS,
  type ShareCardPrefs,
} from './tweet-card-prefs';

interface FillTextCall {
  text: string;
  x: number;
  y: number;
  font: string;
  fillStyle: string;
}

interface DrawImageCall {
  image: unknown;
  args: number[];
}

function createFakeContext() {
  const fillCalls: FillTextCall[] = [];
  const drawImages: DrawImageCall[] = [];
  const fontSize = (font: string): number => Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16);
  const widthOf = (text: string, font: string): number =>
    Array.from(text).length * fontSize(font) * 0.6;
  const gradient = () => ({ addColorStop: () => undefined });

  const ctx = {
    font: '16px sans-serif',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    measureText(text: string) {
      return { width: widthOf(text, this.font) } as TextMetrics;
    },
    fillText(text: string, x: number, y: number) {
      fillCalls.push({
        text,
        x,
        y,
        font: this.font,
        fillStyle: this.fillStyle,
      });
    },
    drawImage(image: unknown, ...args: number[]) {
      drawImages.push({ image, args });
    },
    fillRect: () => undefined,
    clearRect: () => undefined,
    save: () => undefined,
    restore: () => undefined,
    scale: () => undefined,
    translate: () => undefined,
    clip: () => undefined,
    arc: () => undefined,
    fill: () => undefined,
    stroke: () => undefined,
    beginPath: () => undefined,
    closePath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    arcTo: () => undefined,
    createLinearGradient: gradient,
    createRadialGradient: gradient,
  };

  return { ctx: ctx as unknown as CanvasRenderingContext2D, fillCalls, drawImages };
}

const originalGetContext = HTMLCanvasElement.prototype.getContext;

function installFakeCanvas() {
  const fake = createFakeContext();
  HTMLCanvasElement.prototype.getContext = function getContext() {
    return fake.ctx;
  } as unknown as typeof HTMLCanvasElement.prototype.getContext;
  return fake;
}

function fakeBitmap(width = 800, height = 600): ImageBitmap {
  return { width, height, close: vi.fn() };
}

function sampleInput(overrides: Partial<TweetCardInput> = {}): TweetCardInput {
  return {
    postId: '2020000000000000000',
    handle: 'feedsieve',
    displayName: 'FeedSieve',
    verifiedKind: 'blue',
    createdAt: Date.UTC(2026, 10, 23, 8, 30, 0),
    runs: [
      { kind: 'text', text: '纯本地生成 ' },
      { kind: 'text', text: '精美推文卡片', bold: true },
      { kind: 'emoji', alt: '🔥', url: 'https://abs-0.twimg.com/emoji/v2/72x72/1f525.png' },
      { kind: 'newline' },
      { kind: 'text', text: '#FeedSieve', accent: true },
    ],
    media: [],
    quote: {
      handle: 'quoted_user',
      displayName: '被引用者',
      text: '这是被引用的原推正文。',
      media: [],
    },
    metrics: {
      replies: 42,
      retweets: 0,
      likes: 1280,
      views: 35600,
    },
    lang: 'zh',
    ...overrides,
  };
}

function samplePrefs(overrides: Partial<ShareCardPrefs> = {}): ShareCardPrefs {
  return { ...DEFAULT_SHARE_CARD_PREFS, ...overrides };
}

afterEach(() => {
  HTMLCanvasElement.prototype.getContext = originalGetContext;
});

describe('drawTweetCard', () => {
  it('6 套衬底均按 2× Retina（1440px 宽）输出且绘制昵称与 @handle', () => {
    for (const backdrop of CARD_BACKDROP_IDS) {
      const fake = installFakeCanvas();
      const res = drawTweetCard(sampleInput(), samplePrefs({ backdrop }), createEmptyCardAssets());
      expect(res.canvas.width).toBe(CARD_LOGICAL_WIDTH * CARD_EXPORT_SCALE);
      expect(res.canvas.height).toBeGreaterThanOrEqual(520);
      expect(fake.fillCalls.some((c) => c.text === 'FeedSieve')).toBe(true);
      expect(fake.fillCalls.some((c) => c.text === '@feedsieve')).toBe(true);
    }
  });

  it('hideMetrics 控制互动数字显隐，且非零项存在时自动跳过 0', () => {
    const shown = installFakeCanvas();
    drawTweetCard(sampleInput(), samplePrefs({ hideMetrics: false }), createEmptyCardAssets());
    const textsShown = shown.fillCalls.map((c) => c.text);
    expect(textsShown).toContain('42');
    expect(textsShown).toContain('1280');
    expect(textsShown).toContain('3.5万');
    // retweets=0 在存在正数指标时被自动跳过
    expect(textsShown).not.toContain('0');

    const hidden = installFakeCanvas();
    drawTweetCard(sampleInput(), samplePrefs({ hideMetrics: true }), createEmptyCardAssets());
    const textsHidden = hidden.fillCalls.map((c) => c.text);
    expect(textsHidden).not.toContain('42');
    expect(textsHidden).not.toContain('1280');
    expect(textsHidden).not.toContain('3.5万');
  });

  it('hideMedia / hideQuote / showWatermark 开关生效', () => {
    const bitmap = fakeBitmap(1200, 800);
    const assets: HydratedCardAssets = {
      ...createEmptyCardAssets(),
      media: [{ bitmap, isVideo: true }],
    };

    const withAll = installFakeCanvas();
    drawTweetCard(
      sampleInput(),
      samplePrefs({ hideMedia: false, hideQuote: false, showWatermark: true }),
      assets,
    );
    expect(withAll.drawImages.some((d) => d.image === bitmap)).toBe(true);
    expect(withAll.fillCalls.some((c) => c.text.includes('被引用的原推正文'))).toBe(true);
    expect(withAll.fillCalls.filter((c) => c.text === 'FeedSieve').length).toBe(2); // 昵称 + 角标

    const withoutAll = installFakeCanvas();
    drawTweetCard(
      sampleInput({ displayName: '作者甲' }),
      samplePrefs({ hideMedia: true, hideQuote: true, showWatermark: false }),
      assets,
    );
    expect(withoutAll.drawImages.some((d) => d.image === bitmap)).toBe(false);
    expect(withoutAll.fillCalls.some((c) => c.text.includes('被引用的原推正文'))).toBe(false);
    expect(withoutAll.fillCalls.some((c) => c.text === 'FeedSieve')).toBe(false);
    expect(withoutAll.fillCalls.some((c) => c.text.includes('feedsieve.win'))).toBe(false);
  });

  it('开启水印时绘制高质感品牌签 FeedSieve · feedsieve.win，并支持可选原帖短标识', () => {
    const plain = installFakeCanvas();
    drawTweetCard(sampleInput(), samplePrefs({ showWatermark: true }), createEmptyCardAssets());
    expect(plain.fillCalls.some((c) => c.text === ' · feedsieve.win')).toBe(true);

    const withRef = installFakeCanvas();
    drawTweetCard(
      sampleInput({ postId: '2020000000000123456', watermarkPostRef: true }),
      samplePrefs({ showWatermark: true }),
      createEmptyCardAssets(),
    );
    expect(withRef.fillCalls.some((c) => c.text === ' · feedsieve.win · #123456')).toBe(true);
  });

  it('3:4 / 4:5 / 1:1 定比精确输出尺寸，超长帖强选 1:1 触发防蚂蚁字截断', () => {
    installFakeCanvas();
    expect(
      drawTweetCard(sampleInput(), samplePrefs({ ratio: '3:4' }), createEmptyCardAssets()).canvas
        .height,
    ).toBe(1920);
    expect(
      drawTweetCard(sampleInput(), samplePrefs({ ratio: '4:5' }), createEmptyCardAssets()).canvas
        .height,
    ).toBe(1800);
    expect(
      drawTweetCard(sampleInput(), samplePrefs({ ratio: '1:1' }), createEmptyCardAssets()).canvas
        .height,
    ).toBe(1440);

    const longFake = installFakeCanvas();
    const longRuns = Array.from({ length: 30 }, (_, idx) => [
      {
        kind: 'text' as const,
        text: `第 ${idx + 1} 段超长测试观点内容，用于验证一比一画幅下的防蚂蚁字裁剪策略。`,
      },
      { kind: 'newline' as const },
    ]).flat();
    const res = drawTweetCard(
      sampleInput({ runs: longRuns, quote: null }),
      samplePrefs({ ratio: '1:1' }),
      createEmptyCardAssets(),
    );
    expect(res.canvas.width).toBe(1440);
    expect(res.canvas.height).toBe(1440);
    expect(res.truncated).toBe(true);
    expect(longFake.fillCalls.some((c) => c.text.endsWith('…'))).toBe(true);
  });

  it('正文粗体、链接高亮色与内联 Twemoji 位图 / 文本回退正确绘制', () => {
    const emojiBitmap = fakeBitmap(72, 72);
    const emojiUrl = 'https://abs-0.twimg.com/emoji/v2/72x72/1f525.png';

    const withEmoji = installFakeCanvas();
    drawTweetCard(sampleInput(), samplePrefs({ backdrop: 'grad-sky' }), {
      ...createEmptyCardAssets(),
      emojis: new Map([[emojiUrl, emojiBitmap]]),
    });
    const boldCall = withEmoji.fillCalls.find((c) => c.text.includes('精美推文卡片'));
    expect(boldCall?.font).toContain('700 20px');
    const accentCall = withEmoji.fillCalls.find((c) => c.text === '#FeedSieve');
    expect(accentCall?.fillStyle).toBe(CARD_BACKDROPS['grad-sky'].accent);
    expect(withEmoji.drawImages.some((d) => d.image === emojiBitmap)).toBe(true);

    // 未水合到 Twemoji 位图时无缝退回系统 Unicode Emoji 字符
    const fallback = installFakeCanvas();
    drawTweetCard(sampleInput(), samplePrefs(), createEmptyCardAssets());
    expect(fallback.fillCalls.some((c) => c.text === '🔥')).toBe(true);
  });

  it('2/3/4 图网格与无图外链预览卡均可正常排版绘制', () => {
    for (const count of [2, 3, 4]) {
      const fake = installFakeCanvas();
      const media = Array.from({ length: count }, () => ({ bitmap: fakeBitmap(800, 600) }));
      drawTweetCard(sampleInput({ quote: null }), samplePrefs(), {
        ...createEmptyCardAssets(),
        media,
      });
      expect(fake.drawImages).toHaveLength(count);
    }

    const linkFake = installFakeCanvas();
    const linkBitmap = fakeBitmap(1200, 630);
    drawTweetCard(
      sampleInput({
        quote: null,
        linkCard: {
          domain: 'feedsieve.win',
          title: 'FeedSieve 推文卡片文档',
          description: '纯本地离线生成精美推文卡片。',
          imageUrl: 'https://pbs.twimg.com/card_img/1/cover?format=jpg',
        },
      }),
      samplePrefs(),
      { ...createEmptyCardAssets(), linkImage: linkBitmap },
    );
    expect(linkFake.drawImages.some((d) => d.image === linkBitmap)).toBe(true);
    expect(linkFake.fillCalls.some((c) => c.text === 'feedsieve.win')).toBe(true);
    expect(linkFake.fillCalls.some((c) => c.text.includes('FeedSieve 推文卡片文档'))).toBe(true);
  });
});

describe('mergeInsightWithRichTweet', () => {
  it('DOM 被「显示更多」截断且缓存持有更长正文时补全全文并剥离末尾 t.co', () => {
    const snapshot: RichTweetSnapshot = {
      postId: '12345',
      handle: 'alice',
      displayName: 'Alice',
      runs: [{ kind: 'text', text: '前面一小段…' }],
      plainText: '前面一小段…',
      isTruncated: true,
      media: [],
      metrics: { likes: 100 },
    };
    const merged = mergeInsightWithRichTweet(
      snapshot,
      {
        postId: '12345',
        handle: 'alice',
        snippet: '这是完整长推文正文，包含完整结论与链接 https://t.co/abc123',
        likes: 1234,
        views: 98765,
        verified: true,
      },
      'zh',
    );
    expect(merged.runs.map((r) => (r.kind === 'text' ? r.text : '')).join('')).toBe(
      '这是完整长推文正文，包含完整结论与链接',
    );
    expect(merged.metrics?.likes).toBe(1234);
    expect(merged.metrics?.views).toBe(98765);
    expect(merged.verifiedKind).toBe('blue');
  });

  it('DOM 未截断时保留富文本粗体与 Twemoji，不被纯文本 snippet 覆盖', () => {
    const snapshot: RichTweetSnapshot = {
      postId: '12345',
      handle: 'alice',
      runs: [
        { kind: 'text', text: '加粗', bold: true },
        { kind: 'emoji', alt: '🚀', url: 'https://abs-0.twimg.com/emoji/v2/72x72/1f680.png' },
      ],
      plainText: '加粗🚀',
      isTruncated: false,
      media: [],
      metrics: {},
    };
    const merged = mergeInsightWithRichTweet(
      snapshot,
      { postId: '12345', handle: 'alice', snippet: '加粗🚀 后面一点冗余' },
      'zh',
    );
    expect(merged.runs).toEqual(snapshot.runs);
  });
});
