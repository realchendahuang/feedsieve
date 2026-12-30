// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TWEET_SHOT_PREFS } from './prefs';
import {
  cropCaptureFrame,
  findBlankRowInCanvas,
  findOverlapOffset,
  planSmartSlices,
  renderSmartSlices,
  shouldSmartSlice,
  stitchViewportFrames,
} from './stitch';
import type { ArticleBreak, CapturedTweetShot } from './types';

interface PixelSurface {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/**
 * 为 happy-dom 下的 HTMLCanvasElement 挂载真实 RGBA 像素缓冲 mock，
 * 让裁切、行差分对齐、空白行扫描与智能切片都能在真实像素数据上闭环验证。
 */
function installPixelCanvasMock() {
  const surfaces = new WeakMap<HTMLCanvasElement, PixelSurface>();
  const drawnTexts: Array<{ canvas: HTMLCanvasElement; text: string }> = [];

  const ensureSurface = (canvas: HTMLCanvasElement): PixelSurface => {
    const width = Math.max(1, canvas.width || 1);
    const height = Math.max(1, canvas.height || 1);
    const existing = surfaces.get(canvas);
    if (existing && existing.width === width && existing.height === height) {
      return existing;
    }
    const next: PixelSurface = {
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    };
    surfaces.set(canvas, next);
    return next;
  };

  const createPixelCtx = (canvas: HTMLCanvasElement): CanvasRenderingContext2D => {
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
      clip: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn((text: string) => {
        drawnTexts.push({ canvas, text });
      }),
      measureText: vi.fn((text: string) => ({ width: text.length * 7 }) as TextMetrics),
      drawImage: vi.fn(
        (
          src: HTMLCanvasElement,
          sx: number,
          sy: number,
          sw?: number,
          sh?: number,
          dx?: number,
          dy?: number,
          dw?: number,
          dh?: number,
        ) => {
          const dstSurface = ensureSurface(canvas);
          const srcSurface = surfaces.get(src);
          if (!srcSurface) return;

          const srcX = sw !== undefined ? Math.round(sx) : 0;
          const srcY = sw !== undefined ? Math.round(sy) : 0;
          const srcW = sw !== undefined ? Math.round(sw) : srcSurface.width;
          const srcH = sh !== undefined ? Math.round(sh) : srcSurface.height;
          const dstX = dx !== undefined ? Math.round(dx) : Math.round(sx);
          const dstY = dy !== undefined ? Math.round(dy) : Math.round(sy);
          const dstW = dw !== undefined ? Math.round(dw) : srcW;
          const dstH = dh !== undefined ? Math.round(dh) : srcH;

          const copyW = Math.min(srcW, dstW);
          const copyH = Math.min(srcH, dstH);
          for (let y = 0; y < copyH; y++) {
            const syRow = srcY + y;
            const dyRow = dstY + y;
            if (
              syRow < 0 ||
              syRow >= srcSurface.height ||
              dyRow < 0 ||
              dyRow >= dstSurface.height
            ) {
              continue;
            }
            for (let x = 0; x < copyW; x++) {
              const sxCol = srcX + x;
              const dxCol = dstX + x;
              if (
                sxCol < 0 ||
                sxCol >= srcSurface.width ||
                dxCol < 0 ||
                dxCol >= dstSurface.width
              ) {
                continue;
              }
              const sIdx = (syRow * srcSurface.width + sxCol) * 4;
              const dIdx = (dyRow * dstSurface.width + dxCol) * 4;
              dstSurface.data[dIdx] = srcSurface.data[sIdx] ?? 0;
              dstSurface.data[dIdx + 1] = srcSurface.data[sIdx + 1] ?? 0;
              dstSurface.data[dIdx + 2] = srcSurface.data[sIdx + 2] ?? 0;
              dstSurface.data[dIdx + 3] = srcSurface.data[sIdx + 3] ?? 255;
            }
          }
        },
      ),
      getImageData: vi.fn((x: number, y: number, w: number, h: number) => {
        const surf = ensureSurface(canvas);
        const out = new Uint8ClampedArray(w * h * 4);
        for (let row = 0; row < h; row++) {
          const sy = y + row;
          if (sy < 0 || sy >= surf.height) continue;
          for (let col = 0; col < w; col++) {
            const sx = x + col;
            if (sx < 0 || sx >= surf.width) continue;
            const sIdx = (sy * surf.width + sx) * 4;
            const dIdx = (row * w + col) * 4;
            out[dIdx] = surf.data[sIdx] ?? 0;
            out[dIdx + 1] = surf.data[sIdx + 1] ?? 0;
            out[dIdx + 2] = surf.data[sIdx + 2] ?? 0;
            out[dIdx + 3] = surf.data[sIdx + 3] ?? 255;
          }
        }
        return { data: out, width: w, height: h } as ImageData;
      }),
    };
    return ctx as unknown as CanvasRenderingContext2D;
  };

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return createPixelCtx(this);
  });

  const makePatternCanvas = (
    width: number,
    height: number,
    pixelFn: (x: number, y: number) => [number, number, number],
  ): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const surf = ensureSurface(canvas);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const [r, g, b] = pixelFn(x, y);
        const idx = (y * width + x) * 4;
        surf.data[idx] = r;
        surf.data[idx + 1] = g;
        surf.data[idx + 2] = b;
        surf.data[idx + 3] = 255;
      }
    }
    return canvas;
  };

  return { surfaces, drawnTexts, makePatternCanvas };
}

describe('stitch 重叠对齐、无损拼接与智能切片', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('findOverlapOffset 在 ±6px 亚像素抖动下精准锁定真实重叠高度，纯色区不漂移', () => {
    const width = 40;
    const totalH = 120;
    const rowColor = (x: number, y: number): [number, number, number] => [
      (y * 17 + x * 3) % 256,
      (y * 31 + x * 5) % 256,
      (y * 7 + x * 11) % 256,
    ];

    const makeSlice = (startY: number, h: number) => {
      const buf = new Uint8ClampedArray(width * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < width; x++) {
          const [r, g, b] = rowColor(x, startY + y);
          const idx = (y * width + x) * 4;
          buf[idx] = r;
          buf[idx + 1] = g;
          buf[idx + 2] = b;
          buf[idx + 3] = 255;
        }
      }
      return buf;
    };

    // 真实重叠 24px（前帧 [0..60)，后帧 [36..96)），但调用方估计值偏移了 -4px（20px）
    const prev = makeSlice(0, 60);
    const next = makeSlice(36, 60);
    expect(findOverlapOffset(prev, next, width, 60, 60, 20, 6)).toBe(24);
    // 估计值偏大 +5px（29px）也能纠回 24px
    expect(findOverlapOffset(prev, next, width, 60, 60, 29, 6)).toBe(24);

    // 纯白无纹理区域平局时保持理论重叠值，不漂移
    const solidA = new Uint8ClampedArray(width * 50 * 4).fill(255);
    const solidB = new Uint8ClampedArray(width * 50 * 4).fill(255);
    expect(findOverlapOffset(solidA, solidB, width, 50, 50, 20, 6)).toBe(20);
    expect(findOverlapOffset(solidA, solidB, width, 50, 50, 0, 6)).toBe(0);
    expect(totalH).toBe(120);
  });

  it('stitchViewportFrames 1:1 裁切并无缝还原多帧重叠长图（含抖动纠偏与高度上限）', () => {
    const { surfaces, makePatternCanvas } = installPixelCanvasMock();
    const fullW = 60;
    const fullH = 140;
    const pixelAt = (x: number, y: number): [number, number, number] => [
      (y * 13 + x) % 256,
      (y * 29 + x * 2) % 256,
      (y * 5 + x * 7) % 256,
    ];

    // 模拟 3 帧视口截图，每帧带左右 padding 10px 与上边距 8px，真实重叠分别为 22px 与 18px
    const makeViewport = (scrollY: number, cropH: number) =>
      makePatternCanvas(fullW + 20, cropH + 16, (vx, vy) => {
        const x = vx - 10;
        const y = vy - 8;
        if (x < 0 || x >= fullW || y < 0 || y >= cropH) return [240, 240, 240];
        return pixelAt(x, scrollY + y);
      });

    const f0 = makeViewport(0, 60); // 覆盖 [0..60)
    const f1 = makeViewport(38, 60); // 覆盖 [38..98)，真实重叠 22px
    const f2 = makeViewport(80, 60); // 覆盖 [80..140)，真实重叠 18px

    const single = cropCaptureFrame(f0, { x: 10, y: 8, width: fullW, height: 60 });
    expect(single.width).toBe(fullW);
    expect(single.height).toBe(60);

    const stitched = stitchViewportFrames([
      { source: f0, crop: { x: 10, y: 8, width: fullW, height: 60 }, expectedOverlapPx: 0 },
      { source: f1, crop: { x: 10, y: 8, width: fullW, height: 60 }, expectedOverlapPx: 20 },
      { source: f2, crop: { x: 10, y: 8, width: fullW, height: 60 }, expectedOverlapPx: 20 },
    ]);

    expect(stitched.width).toBe(fullW);
    expect(stitched.height).toBe(fullH);
    expect(stitched.frameOffsetsPx).toEqual([0, 38, 80]);

    // 逐行逐像素核验拼接结果与原图 100% 一致（接缝零重影）
    const outData = surfaces.get(stitched.canvas)!.data;
    for (let y = 0; y < fullH; y++) {
      for (let x = 0; x < fullW; x++) {
        const [er, eg, eb] = pixelAt(x, y);
        const idx = (y * fullW + x) * 4;
        expect(outData[idx]).toBe(er);
        expect(outData[idx + 1]).toBe(eg);
        expect(outData[idx + 2]).toBe(eb);
      }
    }

    // maxHeightPx 截断保护
    const capped = stitchViewportFrames(
      [
        { source: f0, crop: { x: 10, y: 8, width: fullW, height: 60 } },
        { source: f1, crop: { x: 10, y: 8, width: fullW, height: 60 }, expectedOverlapPx: 20 },
      ],
      { maxHeightPx: 75 },
    );
    expect(capped.height).toBe(75);
    expect(() => stitchViewportFrames([])).toThrow();
  });

  it('planSmartSlices 在高宽比 <= 2.2 时不切片，超过阈值时精准沿推文分界切页不腰斩', () => {
    expect(shouldSmartSlice(600, 1200)).toBe(false);
    expect(shouldSmartSlice(600, 1320)).toBe(false);
    expect(shouldSmartSlice(600, 1321)).toBe(true);

    const breaks: ArticleBreak[] = [
      { index: 0, postId: '1', top: 0, bottom: 520, isFocal: true, isAuthor: true },
      { index: 1, postId: '2', top: 520, bottom: 860, isFocal: false, isAuthor: true },
      { index: 2, postId: '3', top: 860, bottom: 1380, isFocal: false, isAuthor: false },
      { index: 3, postId: '4', top: 1380, bottom: 1840, isFocal: false, isAuthor: false },
      { index: 4, postId: '5', top: 1840, bottom: 2300, isFocal: false, isAuthor: false },
    ];

    // 短图不切片
    expect(planSmartSlices(1100, 600, breaks.slice(0, 2))).toEqual([
      { index: 1, top: 0, bottom: 1100 },
    ]);

    // 2300 / 600 = 3.83 > 2.2 → 沿推文边界切页
    const slices = planSmartSlices(2300, 600, breaks, 4 / 3);
    expect(slices.length).toBeGreaterThanOrEqual(3);
    expect(slices[0]!.top).toBe(0);
    expect(slices[slices.length - 1]!.bottom).toBe(2300);

    const validBoundaries = new Set([0, 520, 860, 1380, 1840, 2300]);
    for (let i = 0; i < slices.length; i++) {
      const s = slices[i]!;
      expect(s.index).toBe(i + 1);
      expect(validBoundaries.has(s.top)).toBe(true);
      expect(validBoundaries.has(s.bottom)).toBe(true);
      if (i > 0) {
        expect(s.top).toBe(slices[i - 1]!.bottom);
      }
    }
  });

  it('findBlankRowInCanvas 与 renderSmartSlices 对单条超高推文沿空白行分块并渲染 1/N 页码', () => {
    const { drawnTexts, makePatternCanvas } = installPixelCanvasMock();
    const width = 400;
    const height = 1400; // 高宽比 3.5 > 2.2，且仅 1 条超高推文

    // 在 y = 520..536 留一条纯白段落空白带，其余行绘制文字像素
    const rawCanvas = makePatternCanvas(width, height, (x, y) => {
      if (y >= 520 && y <= 536) return [255, 255, 255];
      if (y >= 1040 && y <= 1056) return [255, 255, 255];
      return x % 9 === 0 ? [20, 24, 28] : [255, 255, 255];
    });

    const blankY = findBlankRowInCanvas(rawCanvas, 533, 450, 600);
    expect(blankY).toBeGreaterThanOrEqual(520);
    expect(blankY).toBeLessThanOrEqual(536);

    const shot: CapturedTweetShot = {
      rawCanvas,
      width,
      height,
      dpr: 1,
      postUrl: 'https://x.com/dahuang/status/1900000000000000001',
      handle: 'dahuang',
      postId: '1900000000000000001',
      pageTheme: 'light',
      articleBreaks: [
        {
          index: 0,
          postId: '1900000000000000001',
          top: 0,
          bottom: height,
          isFocal: true,
          isAuthor: true,
        },
      ],
      anonymizeZones: [{ x: 16, y: 1200, width: 40, height: 40, kind: 'avatar' }],
      articleCount: 1,
    };

    const pages = renderSmartSlices(shot, { ...DEFAULT_TWEET_SHOT_PREFS, anonymizeReplies: true });
    expect(pages.length).toBe(3);
    expect(pages.map((p) => `${p.index}/${p.total}`)).toEqual(['1/3', '2/3', '3/3']);

    const badgeTexts = drawnTexts.map((t) => t.text).filter((t) => /^\d+\/\d+$/.test(t));
    expect(badgeTexts).toEqual(['1/3', '2/3', '3/3']);
  });
});
