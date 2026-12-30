// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatSourceUrlLabel, renderFramedTweetShot, resolveFramePalette } from './frame';
import { DEFAULT_TWEET_SHOT_PREFS } from './prefs';
import type { CapturedTweetShot, TweetShotPrefs } from './types';

interface RecordedCanvasOps {
  fillRects: Array<{ fillStyle: string; x: number; y: number; w: number; h: number }>;
  fillTexts: Array<{ text: string; fillStyle: string }>;
  drawImageCalls: number;
  strokeCalls: number;
  clipCalls: number;
}

function mockRecordingCanvas2d() {
  const opsByCanvas = new WeakMap<HTMLCanvasElement, RecordedCanvasOps>();

  const getOps = (canvas: HTMLCanvasElement): RecordedCanvasOps => {
    let ops = opsByCanvas.get(canvas);
    if (!ops) {
      ops = { fillRects: [], fillTexts: [], drawImageCalls: 0, strokeCalls: 0, clipCalls: 0 };
      opsByCanvas.set(canvas, ops);
    }
    return ops;
  };

  const createRecordingCtx = (canvas: HTMLCanvasElement): CanvasRenderingContext2D => {
    const ops = getOps(canvas);
    const ctx = {
      canvas,
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      font: '12px sans-serif',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      shadowColor: 'transparent',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
      save: vi.fn(),
      restore: vi.fn(),
      scale: vi.fn(),
      translate: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      clip: vi.fn(() => {
        ops.clipCalls++;
      }),
      fill: vi.fn(),
      stroke: vi.fn(() => {
        ops.strokeCalls++;
      }),
      fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
        ops.fillRects.push({ fillStyle: ctx.fillStyle, x, y, w, h });
      }),
      fillText: vi.fn((text: string) => {
        ops.fillTexts.push({ text, fillStyle: ctx.fillStyle });
      }),
      drawImage: vi.fn(() => {
        ops.drawImageCalls++;
      }),
      measureText: vi.fn((text: string) => ({ width: text.length * 6.5 }) as TextMetrics),
    };
    return ctx as unknown as CanvasRenderingContext2D;
  };

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return createRecordingCtx(this);
  });

  return { getOps };
}

function makeShot(overrides: Partial<CapturedTweetShot> = {}): CapturedTweetShot {
  const dpr = overrides.dpr ?? 2;
  const width = overrides.width ?? 600;
  const height = overrides.height ?? 360;
  const rawCanvas = document.createElement('canvas');
  rawCanvas.width = Math.round(width * dpr);
  rawCanvas.height = Math.round(height * dpr);
  return {
    rawCanvas,
    width,
    height,
    dpr,
    postUrl: 'https://x.com/feedsieve/status/1888888888888888888?s=20&t=abc',
    handle: 'feedsieve',
    postId: '1888888888888888888',
    pageTheme: 'light',
    articleBreaks: [
      {
        index: 0,
        postId: '1888888888888888888',
        top: 0,
        bottom: height,
        isFocal: true,
        isAuthor: true,
      },
    ],
    anonymizeZones: [],
    articleCount: 1,
    ...overrides,
  };
}

describe('frame 推文截图外框与路人打码渲染', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolveFramePalette 使 auto 精准跟随 light / dim / dark 页面主题', () => {
    expect(resolveFramePalette('auto', 'light')).toMatchObject({
      style: 'soft-gray',
      outerBg: '#f3f4f6',
      cardBg: '#ffffff',
    });
    expect(resolveFramePalette('auto', 'dim')).toMatchObject({
      style: 'slate',
      outerBg: '#10171f',
      cardBg: '#15202b',
    });
    expect(resolveFramePalette('auto', 'dark')).toMatchObject({
      style: 'dark',
      outerBg: '#0d0d0d',
      cardBg: '#000000',
    });
    expect(resolveFramePalette('pure-white', 'dark')).toMatchObject({
      style: 'pure-white',
      outerBg: '#ffffff',
      cardBg: '#ffffff',
    });
  });

  it('formatSourceUrlLabel 清理跟踪参数并支持无 URL 时按 handle/postId 兜底', () => {
    expect(
      formatSourceUrlLabel('https://x.com/dahuang/status/123456?s=20&t=track', 'dahuang', '123456'),
    ).toBe('x.com/dahuang/status/123456');
    expect(formatSourceUrlLabel('', '@dahuang', '999')).toBe('x.com/dahuang/status/999');
    expect(formatSourceUrlLabel('', 'dahuang')).toBe('x.com/dahuang');
  });

  it('默认浅灰外框包含外边距、圆角裁切、1px 细边与左下角去跟踪参数的溯源链接', () => {
    const { getOps } = mockRecordingCanvas2d();
    const shot = makeShot({ dpr: 2, width: 600, height: 360, pageTheme: 'light' });
    const result = renderFramedTweetShot(shot, DEFAULT_TWEET_SHOT_PREFS);
    const ops = getOps(result.canvas);

    // 600 + 28*2 = 656 CSS -> 1312px physical
    expect(result.width).toBe(1312);
    // 28 + 360 + 14 + 24 + 20 = 446 CSS -> 892px physical
    expect(result.height).toBe(892);
    expect(ops.fillRects[0]).toMatchObject({ fillStyle: '#f3f4f6', x: 0, y: 0 });
    expect(ops.clipCalls).toBeGreaterThanOrEqual(1);
    expect(ops.strokeCalls).toBeGreaterThanOrEqual(1);
    expect(ops.fillTexts.some((t) => t.text === 'x.com/feedsieve/status/1888888888888888888')).toBe(
      true,
    );
  });

  it('开启二维码时自动加高底栏并绘制矢量 QR 模块；关闭外框时保持原始尺寸无外边距', () => {
    const { getOps } = mockRecordingCanvas2d();
    const shot = makeShot({ dpr: 2, width: 600, height: 360, pageTheme: 'dark' });

    const withQr = renderFramedTweetShot(shot, {
      ...DEFAULT_TWEET_SHOT_PREFS,
      showQrCode: true,
    });
    const qrOps = getOps(withQr.canvas);
    // 28 + 360 + 14 + 48 + 20 = 470 CSS -> 940px physical
    expect(withQr.height).toBe(940);
    expect(qrOps.fillRects[0]?.fillStyle).toBe('#0d0d0d');
    // QR 暗色模块应绘制大量小方块
    const qrModules = qrOps.fillRects.filter((r) => r.fillStyle === '#0f1419');
    expect(qrModules.length).toBeGreaterThan(100);

    // 无外框模式严格等于原图物理像素，不加外边距，支持可选分页角标
    const frameless = renderFramedTweetShot(
      shot,
      { ...DEFAULT_TWEET_SHOT_PREFS, frame: 'none' },
      { pageBadge: '2/3' },
    );
    expect(frameless.width).toBe(1200);
    expect(frameless.height).toBe(720);
    expect(getOps(frameless.canvas).fillTexts.some((t) => t.text === '2/3')).toBe(true);
  });

  it('开启 anonymizeReplies 时对路人头像与身份行绘制柔化遮罩，关闭时跳过且不污染原图', () => {
    const { getOps } = mockRecordingCanvas2d();
    const shot = makeShot({
      anonymizeZones: [
        { x: 16, y: 200, width: 40, height: 40, kind: 'avatar' },
        { x: 68, y: 200, width: 220, height: 22, kind: 'identity' },
      ],
    });

    const prefsOff: TweetShotPrefs = { ...DEFAULT_TWEET_SHOT_PREFS, anonymizeReplies: false };
    const prefsOn: TweetShotPrefs = { ...DEFAULT_TWEET_SHOT_PREFS, anonymizeReplies: true };

    const withoutMask = renderFramedTweetShot(shot, prefsOff);
    const withMask = renderFramedTweetShot(shot, prefsOn);

    const offOps = getOps(withoutMask.canvas);
    const onOps = getOps(withMask.canvas);

    // 开启打码后多出 2 个裁剪区（头像 + 身份行）和对应的柔和遮罩绘制
    expect(onOps.clipCalls).toBe(offOps.clipCalls + 2);
    expect(onOps.drawImageCalls).toBeGreaterThan(offOps.drawImageCalls);
    expect(onOps.fillRects.some((r) => r.fillStyle === 'rgba(229, 231, 235, 0.55)')).toBe(true);
    expect(onOps.fillRects.some((r) => r.fillStyle === 'rgba(229, 231, 235, 0.94)')).toBe(true);
  });
});
