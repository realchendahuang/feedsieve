// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildPlgFooterMeta,
  CARD_RETINA_SCALE,
  copyCanvasImageToClipboard,
  copyOrDownloadCanvasPng,
  createHiDpiCanvas,
  drawAccountIdentity,
  drawAvatarCircle,
  drawBrandFooter,
  drawCardBackdrop,
  drawCardTopBar,
  drawRoundedRect,
  PLG_BASE_HOST,
  truncateTextLine,
  wrapTextLines,
} from './card-kernel';

interface RecordedText {
  text: string;
  x: number;
  y: number;
  font: string;
  fillStyle: string;
  textAlign: string;
  globalAlpha: number;
}

function createSpyContext() {
  const texts: RecordedText[] = [];
  const rects: Array<[number, number, number, number]> = [];
  const scaleCalls: Array<[number, number]> = [];
  const strokeCalls: number[] = [];
  const fillCalls: number[] = [];
  const drawImages: unknown[] = [];
  let linearGradCount = 0;
  let radialGradCount = 0;

  const fontSize = (font: string): number => Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16);
  const gradient = () => ({ addColorStop: vi.fn() });

  const ctx = {
    font: '16px sans-serif',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    scale(x: number, y: number) {
      scaleCalls.push([x, y]);
    },
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    arcTo: vi.fn(),
    clip: vi.fn(),
    fill() {
      fillCalls.push(1);
    },
    stroke() {
      strokeCalls.push(this.lineWidth);
    },
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push([x, y, w, h]);
    },
    drawImage(image: unknown) {
      drawImages.push(image);
    },
    measureText(text: string) {
      return { width: Array.from(text).length * fontSize(this.font) * 0.6 } as TextMetrics;
    },
    fillText(text: string, x: number, y: number) {
      texts.push({
        text,
        x,
        y,
        font: this.font,
        fillStyle: this.fillStyle,
        textAlign: this.textAlign,
        globalAlpha: this.globalAlpha,
      });
    },
    createLinearGradient() {
      linearGradCount += 1;
      return gradient();
    },
    createRadialGradient() {
      radialGradCount += 1;
      return gradient();
    },
  };

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    texts,
    rects,
    scaleCalls,
    strokeCalls,
    fillCalls,
    drawImages,
    getLinearGradCount: () => linearGradCount,
    getRadialGradCount: () => radialGradCount,
  };
}

const origGetContext = HTMLCanvasElement.prototype.getContext;
const origToBlob = HTMLCanvasElement.prototype.toBlob;

afterEach(() => {
  HTMLCanvasElement.prototype.getContext = origGetContext;
  HTMLCanvasElement.prototype.toBlob = origToBlob;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('card-kernel 画布与导出原语', () => {
  it('createHiDpiCanvas 默认按 2× Retina 建画布并缩放，scale=1 时不额外调用 ctx.scale', () => {
    const spy = createSpyContext();
    HTMLCanvasElement.prototype.getContext = function getContext() {
      return spy.ctx;
    } as unknown as typeof HTMLCanvasElement.prototype.getContext;

    const hi = createHiDpiCanvas(720, 900);
    expect(hi.scale).toBe(CARD_RETINA_SCALE);
    expect(hi.canvas.width).toBe(1440);
    expect(hi.canvas.height).toBe(1800);
    expect(spy.scaleCalls).toEqual([[2, 2]]);

    const plain = createHiDpiCanvas(1080, 1080, 1);
    expect(plain.canvas.width).toBe(1080);
    expect(plain.canvas.height).toBe(1080);
    expect(spy.scaleCalls).toHaveLength(1);
  });

  it('copyCanvasImageToClipboard 与 copyOrDownloadCanvasPng 在剪贴板可用与受限时正确分流', async () => {
    const pngBlob = new Blob(['png'], { type: 'image/png' });
    HTMLCanvasElement.prototype.toBlob = function toBlob(cb) {
      cb(pngBlob);
    };

    const write = vi.fn().mockResolvedValue(undefined);
    class FakeClipboardItem {
      constructor(public items: Record<string, Blob>) {}
    }
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    vi.stubGlobal('navigator', { clipboard: { write } });

    const canvas = document.createElement('canvas');
    expect(await copyCanvasImageToClipboard(canvas)).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    expect(await copyOrDownloadCanvasPng(canvas, 'card.png')).toBe('copied');

    // 剪贴板失败时自动降级为下载
    write.mockRejectedValueOnce(new Error('Permission denied'));
    const createObjectURL = vi.fn(() => 'blob:test');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    expect(await copyOrDownloadCanvasPng(canvas, 'fallback.png')).toBe('downloaded');
    expect(createObjectURL).toHaveBeenCalledWith(pngBlob);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});

describe('card-kernel 绘制与文本排版原语', () => {
  it('drawRoundedRect 支持填充、描边、0.5px 内缩与阴影/透明度状态保护', () => {
    const spy = createSpyContext();
    drawRoundedRect(spy.ctx, 10, 20, 200, 100, 16, {
      fill: '#ffffff',
      stroke: '#000000',
      lineWidth: 1.5,
      insetHalfPixel: true,
      shadow: { color: 'rgba(0,0,0,0.2)', blur: 12, offsetY: 4 },
      alpha: 0.9,
    });
    expect(spy.fillCalls).toHaveLength(1);
    expect(spy.strokeCalls).toEqual([1.5]);
    expect(spy.ctx.save).toHaveBeenCalledTimes(1);
    expect(spy.ctx.restore).toHaveBeenCalledTimes(1);
  });

  it('drawCardBackdrop 支持线性渐变、多路径向光晕与检测仪网格', () => {
    const spy = createSpyContext();
    drawCardBackdrop(spy.ctx, 1080, 1080, {
      baseColor: '#111110',
      stops: [
        [0, '#1e1b4b'],
        [1, '#172554'],
      ],
      glows: [
        { x: 800, y: 200, r1: 600, color: 'rgba(255,212,0,0.2)' },
        { x: 140, y: 900, r1: 500, color: 'rgba(24,86,206,0.16)' },
      ],
      grid: { step: 540, color: 'rgba(255,255,255,0.04)' },
    });
    expect(spy.getLinearGradCount()).toBe(1);
    expect(spy.getRadialGradCount()).toBe(2);
    expect(spy.rects).toHaveLength(3);
    expect(spy.strokeCalls.length).toBeGreaterThanOrEqual(6);
  });

  it('wrapTextLines 临时切换字体后自动还原且遵守中文避头尾；truncateTextLine 不拆散 Emoji', () => {
    const spy = createSpyContext();
    spy.ctx.font = '400 16px sans-serif';
    const lines = wrapTextLines(spy.ctx, '中文排版本地测试，不会在行首出现标点符号。', 140, 3, {
      font: '600 24px sans-serif',
    });
    expect(spy.ctx.font).toBe('400 16px sans-serif');
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(/^[，。、；：？！]/.test(line)).toBe(false);
    }

    const truncated = truncateTextLine(spy.ctx, '👨‍👩‍👧‍👦👨‍👩‍👧‍👦👨‍👩‍👧‍👦长昵称', '700 20px sans-serif', 40);
    expect(truncated.endsWith('…')).toBe(true);
    expect(truncated.includes('\uFFFD')).toBe(false);
  });

  it('drawAvatarCircle 无头像时画首字母并自动剥离 @，有头像时直接 drawImage', () => {
    const spy = createSpyContext();
    drawAvatarCircle(spy.ctx, {
      avatar: null,
      x: 20,
      y: 30,
      size: 64,
      label: '@alice',
      ring: { color: '#1856ce', width: 4, offset: 5 },
    });
    expect(spy.texts.some((t) => t.text === 'A')).toBe(true);
    expect(spy.strokeCalls).toEqual([4]);

    const fakeImg = { width: 100, height: 100 } as unknown as ImageBitmap;
    drawAvatarCircle(spy.ctx, { avatar: fakeImg, x: 20, y: 30, size: 64, label: 'Alice' });
    expect(spy.drawImages).toEqual([fakeImg]);
  });

  it('drawCardTopBar 与 drawAccountIdentity 正确绘制抬头与账号信息', () => {
    const spy = createSpyContext();
    drawCardTopBar(spy.ctx, {
      x: 80,
      width: 920,
      baselineY: 104,
      title: '主页洞察',
      titleFont: '700 34px sans-serif',
      titleColor: '#ffd400',
      meta: '2026-12-18',
    });
    const identity = drawAccountIdentity(spy.ctx, {
      avatar: null,
      x: 80,
      y: 146,
      width: 920,
      avatarSize: 100,
      handle: '@alice',
      displayName: 'Alice',
      nameFont: '800 48px sans-serif',
      nameColor: '#ffffff',
      nameOffsetY: 50,
      handleFont: '600 30px sans-serif',
      handleColor: '#cccccc',
      handleOffsetY: 92,
    });
    expect(identity.handleText).toBe('@alice');
    expect(spy.texts.some((t) => t.text === '主页洞察')).toBe(true);
    expect(spy.texts.some((t) => t.text === '2026-12-18')).toBe(true);
    expect(spy.texts.some((t) => t.text === 'Alice')).toBe(true);
    expect(spy.texts.some((t) => t.text === '@alice')).toBe(true);
  });
});

describe('buildPlgFooterMeta & drawBrandFooter PLG 回流规范', () => {
  it('AI 味报告卡：公开确认账号展示精准查证短链 feedsieve.win/ai/@{handle}', () => {
    const meta = buildPlgFooterMeta({
      kind: 'ai-check',
      lang: 'zh',
      handle: '@SpamBot_99',
      publicConfirmed: true,
      flavorTone: 'ai',
      flavorPercent: 95,
    });
    expect(meta.variant).toBe('public-verify');
    expect(meta.url).toBe(`${PLG_BASE_HOST}/ai/@spambot_99`);
    expect(meta.signature).toBe('FeedSieve · feedsieve.win/ai/@spambot_99');

    // 非法或空 handle 安全降级，不拼出残缺的 /ai/@
    const fallback = buildPlgFooterMeta({
      kind: 'ai-check',
      lang: 'en',
      handle: 'bad handle!!',
      publicConfirmed: true,
      flavorTone: 'ai',
    });
    expect(fallback.url).toBe(`${PLG_BASE_HOST}/ai`);
    expect(fallback.variant).toBe('brand');
  });

  it('AI 味报告卡：低 AI 味真人自测场景输出正向传播话术且绝不泄露 handle 隐私', () => {
    const zh = buildPlgFooterMeta({
      kind: 'ai-check',
      lang: 'zh',
      handle: 'private_human',
      publicConfirmed: false,
      flavorTone: 'human',
      flavorPercent: 15,
    });
    expect(zh.variant).toBe('human-viral');
    expect(zh.signature).toBe('测测你的人味 · feedsieve.win/ai');
    expect(zh.url).toBe('feedsieve.win/ai');
    expect(zh.signature).not.toContain('private_human');
    expect(zh.cta).not.toContain('private_human');

    const en = buildPlgFooterMeta({
      kind: 'ai-check',
      lang: 'en',
      handle: 'alice',
      flavorPercent: 20,
    });
    expect(en.variant).toBe('human-viral');
    expect(en.signature).toBe('Test your human vibe · feedsieve.win/ai');
  });

  it('AI 味报告卡：未确认的 AI/混合账号不泄露 /ai/@handle 查证链', () => {
    const meta = buildPlgFooterMeta({
      kind: 'ai-check',
      lang: 'zh',
      handle: 'unconfirmed_user',
      flavorTone: 'mixed',
      flavorPercent: 60,
    });
    expect(meta.variant).toBe('brand');
    expect(meta.url).toBe('feedsieve.win/ai');
    expect(meta.signature).toBe('福滤娃 FeedSieve · feedsieve.win/ai');
  });

  it('足迹卡 / 战报卡 / 主页洞察卡统一输出 feedsieve.win/creators', () => {
    for (const kind of ['studio-heatmap', 'studio-report', 'insight'] as const) {
      const meta = buildPlgFooterMeta({ kind, lang: 'zh' });
      expect(meta.variant).toBe('creators');
      expect(meta.signature).toBe('FeedSieve · feedsieve.win/creators');
    }
  });

  it('推文卡片输出 FeedSieve · feedsieve.win，且支持可选原帖紧凑短标识', () => {
    const plain = buildPlgFooterMeta({
      kind: 'tweet',
      lang: 'zh',
      postId: '2020111222334455',
    });
    expect(plain.signature).toBe('FeedSieve · feedsieve.win');
    expect(plain.postRef).toBeUndefined();

    const withRef = buildPlgFooterMeta({
      kind: 'tweet',
      lang: 'zh',
      postId: '2020111222334455',
      includePostRef: true,
    });
    expect(withRef.postRef).toBe('#334455');
    expect(withRef.signature).toBe('FeedSieve · feedsieve.win · #334455');
  });

  it('drawBrandFooter 正确区分左右对齐、双字重分段与独立 brandAlpha', () => {
    const spy = createSpyContext();
    const meta = buildPlgFooterMeta({ kind: 'tweet', lang: 'zh' });
    drawBrandFooter(spy.ctx, {
      x: 32,
      width: 560,
      baselineY: 400,
      meta,
      align: 'right',
      fontSize: 13,
      brandColor: '#536471',
      secondaryText: '2026-12-18 19:00',
      dotColor: '#2159c5',
      brandAlpha: 0.72,
      brandWeight: 600,
      urlWeight: 400,
    });

    const secondary = spy.texts.find((t) => t.text === '2026-12-18 19:00');
    const brand = spy.texts.find((t) => t.text === 'FeedSieve');
    const tail = spy.texts.find((t) => t.text === ' · feedsieve.win');
    expect(secondary?.globalAlpha).toBe(1);
    expect(brand?.globalAlpha).toBe(0.72);
    expect(brand?.font).toContain('600 13px');
    expect(tail?.font).toContain('400 13px');
    expect(tail!.x).toBeGreaterThan(brand!.x);
  });
});
