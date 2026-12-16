// @vitest-environment happy-dom
/**
 * 单帖全维度 OG 长图生成器回归测试（概览 / 算分 / 互动 / 评论四区整合 + 剪贴板写入与降级）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildInsightCardFilename,
  copyInsightCardImage,
  drawPostInsightCard,
  OG_EXPORT_SCALE,
  OG_LOGICAL_WIDTH,
} from './post-insight-card';
import type { DetailReplyAudit, PostInsightSnapshot } from './post-insight-loader';
import { createTweetStatsStore } from './tweet-stats';

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 16, 11, 29);

interface FillCall {
  text: string;
  x: number;
  y: number;
  font: string;
  align: string;
}

function createFakeContext() {
  const fillCalls: FillCall[] = [];
  const arcs: Array<{ x: number; y: number; r: number }> = [];
  const fontSize = (font: string): number => Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 14);
  const widthOf = (text: string, font: string): number =>
    Array.from(text).length * fontSize(font) * 0.58;

  const ctx = {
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
      return { width: widthOf(text, this.font) } as TextMetrics;
    },
    fillText(text: string, x: number, y: number) {
      fillCalls.push({ text, x, y, font: this.font, align: this.textAlign });
    },
    fillRect: () => undefined,
    clearRect: () => undefined,
    save: () => undefined,
    restore: () => undefined,
    scale: () => undefined,
    translate: () => undefined,
    clip: () => undefined,
    arc(x: number, y: number, r: number) {
      arcs.push({ x, y, r });
    },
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
  };

  return { ctx: ctx as unknown as CanvasRenderingContext2D, fillCalls, arcs };
}

const originalGetContext = HTMLCanvasElement.prototype.getContext;

function installFakeCanvas() {
  const fake = createFakeContext();
  HTMLCanvasElement.prototype.getContext = function getContext() {
    return fake.ctx;
  } as unknown as typeof HTMLCanvasElement.prototype.getContext;
  return fake;
}

afterEach(() => {
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  vi.unstubAllGlobals();
});

function buildFullSnapshot(): PostInsightSnapshot {
  const store = createTweetStatsStore();
  store.recordAuthor({ handle: 'realchendahuang', followers: 22_700 });
  store.recordTweet(
    {
      postId: '1890000000000000001',
      handle: 'realchendahuang',
      displayName: '陈大黄',
      verified: true,
      snippet:
        '一条真实爆款帖子正文，包含足够内容来验证多行折行、情绪节奏以及 OG 长图卡片的顶部排版。',
      createdAt: NOW - 5 * HOUR,
      views: 57_036,
      likes: 150,
      retweets: 4,
      quotes: 6,
      replies: 65,
      bookmarks: 38,
    },
    NOW - 47 * 60_000,
  );
  store.recordTweet(
    {
      postId: '1890000000000000001',
      handle: 'realchendahuang',
      displayName: '陈大黄',
      verified: true,
      snippet:
        '一条真实爆款帖子正文，包含足够内容来验证多行折行、情绪节奏以及 OG 长图卡片的顶部排版。',
      createdAt: NOW - 5 * HOUR,
      views: 72_036,
      likes: 190,
      retweets: 5,
      quotes: 8,
      replies: 83,
      bookmarks: 48,
    },
    NOW,
  );
  return {
    insight: store.insight('1890000000000000001', NOW)!,
    author: store.author('realchendahuang'),
    multiple: { value: 25, estimated: true, medianViews: 2_900, sample: 25 },
    isSelf: false,
  };
}

const SAMPLE_AUDIT: DetailReplyAudit = {
  loadedReplies: 20,
  spamCount: 1,
  aiCount: 2,
  topRepliers: [
    { handle: 'vip_big', postId: '1', followers: 250_000, tier: 5 },
    { handle: 'vip_mid', postId: '2', followers: 18_000, tier: 3 },
  ],
};

describe('drawPostInsightCard', () => {
  it('整合全部 4 个 Tab 的核心数据并按 2× Retina 导出', async () => {
    const fake = installFakeCanvas();
    const result = await drawPostInsightCard({
      snapshot: buildFullSnapshot(),
      language: 'zh',
      audit: SAMPLE_AUDIT,
      theme: 'dark',
      now: NOW,
      avatar: null,
    });

    expect(result.logicalWidth).toBe(OG_LOGICAL_WIDTH);
    expect(result.canvas.width).toBe(OG_LOGICAL_WIDTH * OG_EXPORT_SCALE);
    expect(result.canvas.height).toBe(result.logicalHeight * OG_EXPORT_SCALE);
    expect(result.sections).toEqual({
      overview: true,
      algorithm: true,
      engagement: true,
      replies: true,
    });

    const texts = fake.fillCalls.map((c) => c.text);
    // 顶部作者与正文
    expect(texts).toContain('陈大黄');
    expect(texts).toContain('@realchendahuang');
    expect(texts.some((t) => t.includes('一条真实爆款帖子正文'))).toBe(true);
    // Tab 1: 概览
    expect(texts).toContain('概览');
    expect(texts).toContain('高于平时 ~25×');
    expect(texts).toContain('72,036');
    expect(texts).toContain('190');
    expect(texts).toContain('83');
    expect(texts).toContain('48');
    // Tab 2: 算分
    expect(texts).toContain('算分');
    expect(texts).toContain('X 推流分（每千次浏览）');
    expect(texts).toContain('83 × 5');
    expect(texts).toContain('热度分');
    expect(texts).toContain('24h 浏览');
    expect(texts).toContain('互动质量');
    expect(texts).toContain('出圈程度');
    // Tab 3: 互动
    expect(texts).toContain('互动');
    expect(texts).toContain('互动率');
    expect(texts).toContain('互动含金量');
    expect(texts).toContain('收藏 / 赞');
    expect(texts).toContain('转发 / 赞');
    expect(texts).toContain('回复 / 赞');
    expect(texts).toContain('引用占比');
    expect(texts).toContain('互动分布');
    // Tab 4: 评论
    expect(texts).toContain('评论');
    expect(texts).toContain('已看 20 条 · 水军 1 · AI 2');
    expect(texts).toContain('@vip_big');
    expect(texts).toContain('@vip_mid');
    // 页脚与原帖路径
    expect(texts).toContain('x.com/realchendahuang/status/1890000000000000001');
    expect(texts).toContain('福滤娃 FeedSieve · feedsieve.win');

    // 不得出现 NaN / undefined
    expect(texts.some((t) => /NaN|undefined/.test(t))).toBe(false);
  });

  it('无评论审计时自动收起评论区并缩短画布高度，英文与亮色模式均正常输出', async () => {
    installFakeCanvas();
    const withReplies = await drawPostInsightCard({
      snapshot: buildFullSnapshot(),
      language: 'en',
      audit: SAMPLE_AUDIT,
      theme: 'light',
      now: NOW,
      avatar: null,
    });

    const fakeNoReplies = installFakeCanvas();
    const withoutReplies = await drawPostInsightCard({
      snapshot: buildFullSnapshot(),
      language: 'en',
      audit: null,
      theme: 'light',
      now: NOW,
      avatar: null,
    });

    expect(withoutReplies.sections.replies).toBe(false);
    expect(withoutReplies.logicalHeight).toBeLessThan(withReplies.logicalHeight);
    const texts = fakeNoReplies.fillCalls.map((c) => c.text);
    expect(texts).toContain('Overview');
    expect(texts).toContain('Score');
    expect(texts).toContain('Quality');
    expect(texts).not.toContain('Big accounts');
    expect(texts).toContain('FeedSieve · feedsieve.win');
  });

  it('极简帖子（无浏览无互动无基线）不报错且自动省略空模块', async () => {
    const fake = installFakeCanvas();
    const store = createTweetStatsStore();
    store.recordTweet(
      {
        postId: '1890000000000000099',
        handle: 'minimal_user',
        createdAt: NOW - 72 * HOUR,
      },
      NOW,
    );
    const result = await drawPostInsightCard({
      snapshot: {
        insight: store.insight('1890000000000000099', NOW)!,
        isSelf: true,
      },
      language: 'zh',
      theme: 'dark',
      now: NOW,
      avatar: null,
    });

    expect(result.sections).toEqual({
      overview: true,
      algorithm: false,
      engagement: false,
      replies: false,
    });
    const texts = fake.fillCalls.map((c) => c.text);
    expect(texts).toContain('我的帖子洞察');
    expect(texts).toContain('已过 48h 推荐期');
    expect(texts).not.toContain('算分');
    expect(texts).not.toContain('互动分布');
    expect(texts.some((t) => /NaN|undefined/.test(t))).toBe(false);
  });
});

describe('copyInsightCardImage & filename', () => {
  it('生成安全的文件名', () => {
    expect(buildInsightCardFilename('real_user', '12345')).toBe(
      'feedsieve-insight-real_user-12345.png',
    );
  });

  it('优先同步注册 Promise<Blob> 到剪贴板，受限时回落下载', async () => {
    const written: unknown[] = [];
    class MockClipboardItem {
      data: Record<string, unknown>;
      constructor(data: Record<string, unknown>) {
        this.data = data;
      }
    }
    vi.stubGlobal('ClipboardItem', MockClipboardItem);
    vi.stubGlobal('navigator', {
      clipboard: {
        write: vi.fn(async (items: unknown[]) => {
          written.push(...items);
        }),
      },
    });

    const blob = new Blob(['png'], { type: 'image/png' });
    const download = vi.fn();
    const res1 = await copyInsightCardImage(Promise.resolve(blob), 'test.png', download);
    expect(res1).toBe('copied');
    expect(written).toHaveLength(1);
    expect(download).not.toHaveBeenCalled();

    // 剪贴板写入被拒时自动回落为下载 PNG
    vi.stubGlobal('navigator', {
      clipboard: {
        write: vi.fn(async () => {
          throw new Error('NotAllowedError');
        }),
      },
    });
    const res2 = await copyInsightCardImage(Promise.resolve(blob), 'fallback.png', download);
    expect(res2).toBe('downloaded');
    expect(download).toHaveBeenCalledWith(blob, 'fallback.png');
  });
});
