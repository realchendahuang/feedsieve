// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CapturedViewportImage } from './bridge';
import { captureTweetShot } from './capture';
import { SHOT_PREP_STYLE_ID } from './dom-prep';
import type { StitchViewportResult, ViewportCaptureFrame } from './types';

function makeFakeViewportImage(widthPx: number, heightPx: number) {
  const close = vi.fn();
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  return {
    shot: {
      dataUrl: 'data:image/png;base64,AAAA',
      image: canvas as unknown as ImageBitmap,
      width: widthPx,
      height: heightPx,
      close,
    } satisfies CapturedViewportImage,
    close,
  };
}

function makeScrollAwareTweet(opts: {
  handle: string;
  postId: string;
  docLeft: number;
  docTop: number;
  width: number;
  height: number;
  getScrollY: () => number;
  avatarOffset?: { x: number; y: number; w: number; h: number };
  nameOffset?: { x: number; y: number; w: number; h: number };
}): HTMLElement {
  const article = document.createElement('article');
  article.setAttribute('data-testid', 'tweet');
  article.innerHTML = `
    <div data-testid="Tweet-User-Avatar"></div>
    <div data-testid="User-Name">
      <a href="/${opts.handle}"><span>${opts.handle}</span></a>
      <a href="/${opts.handle}/status/${opts.postId}"><time datetime="2026-12-30T00:00:00.000Z">1h</time></a>
    </div>
    <div data-testid="tweetText">Body ${opts.postId}</div>
  `;

  vi.spyOn(article, 'getBoundingClientRect').mockImplementation(() => {
    const top = opts.docTop - opts.getScrollY();
    return {
      x: opts.docLeft,
      y: top,
      left: opts.docLeft,
      top,
      width: opts.width,
      height: opts.height,
      right: opts.docLeft + opts.width,
      bottom: top + opts.height,
      toJSON: () => ({}),
    };
  });

  if (opts.avatarOffset) {
    const avatar = article.querySelector('[data-testid="Tweet-User-Avatar"]')!;
    const a = opts.avatarOffset;
    vi.spyOn(avatar, 'getBoundingClientRect').mockImplementation(() => {
      const top = opts.docTop + a.y - opts.getScrollY();
      const left = opts.docLeft + a.x;
      return {
        x: left,
        y: top,
        left,
        top,
        width: a.w,
        height: a.h,
        right: left + a.w,
        bottom: top + a.h,
        toJSON: () => ({}),
      };
    });
  }

  if (opts.nameOffset) {
    const name = article.querySelector('[data-testid="User-Name"]')!;
    const n = opts.nameOffset;
    vi.spyOn(name, 'getBoundingClientRect').mockImplementation(() => {
      const top = opts.docTop + n.y - opts.getScrollY();
      const left = opts.docLeft + n.x;
      return {
        x: left,
        y: top,
        left,
        top,
        width: n.w,
        height: n.h,
        right: left + n.w,
        bottom: top + n.h,
        toJSON: () => ({}),
      };
    });
  }

  return article;
}

function makeMockStitcher() {
  const calls: ViewportCaptureFrame[][] = [];
  const stitchFrames = vi.fn((frames: readonly ViewportCaptureFrame[]): StitchViewportResult => {
    calls.push([...frames]);
    const width = frames[0]!.crop.width;
    const frameOffsetsPx: number[] = [];
    let currentH = 0;
    for (let i = 0; i < frames.length; i += 1) {
      const f = frames[i]!;
      const overlap = i === 0 ? 0 : Math.min(currentH, f.expectedOverlapPx ?? 0);
      const offsetY = currentH - overlap;
      frameOffsetsPx.push(offsetY);
      currentH += Math.max(0, f.crop.height - overlap);
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = Math.max(1, currentH);
    return {
      canvas,
      width: canvas.width,
      height: canvas.height,
      frameOffsetsPx,
    };
  });
  return { stitchFrames, calls };
}

afterEach(() => {
  document.body.innerHTML = '';
  document.head.innerHTML = '';
  vi.restoreAllMocks();
});

describe('screenshot/capture', () => {
  it('takes single-screen fast path with 1 capture, accurate DPR crop, and restores scroll & DOM', async () => {
    let scrollY = 300;
    const scrollHistory: Array<[number, number]> = [];
    const tweet = makeScrollAwareTweet({
      handle: 'alice',
      postId: '9001',
      docLeft: 120,
      docTop: 360,
      width: 600,
      height: 240,
      getScrollY: () => scrollY,
    });
    document.body.appendChild(tweet);

    const { shot, close } = makeFakeViewportImage(2560, 1600);
    const captureViewport = vi.fn(async () => shot);
    const { stitchFrames, calls } = makeMockStitcher();
    const progressStages: string[] = [];

    const result = await captureTweetShot({
      articles: [tweet],
      focalArticle: tweet,
      cleanMode: true,
      autoExpandMore: false,
      pageTheme: 'light',
      onProgress: (p) => progressStages.push(`${p.stage}:${p.current}`),
      captureViewport,
      stitchFrames,
      waitForPaint: async () => undefined,
      getScroll: () => ({ x: 0, y: scrollY }),
      scrollTo: (x, y) => {
        scrollHistory.push([x, y]);
        scrollY = y;
      },
      getViewport: () => ({ width: 1280, height: 800, dpr: 2 }),
    });

    // 单屏目标已在视口内（visTop=60, visBottom=300）：仅抓 1 次图
    expect(captureViewport).toHaveBeenCalledTimes(1);
    expect(calls[0]).toHaveLength(1);
    expect(calls[0]![0]!.crop).toEqual({
      x: 240, // 120 * 2
      y: 120, // (360 - 300) * 2
      width: 1200, // 600 * 2
      height: 480, // 240 * 2
    });
    expect(result.width).toBe(600);
    expect(result.height).toBe(240);
    expect(result.dpr).toBe(2);
    expect(result.handle).toBe('alice');
    expect(result.postId).toBe('9001');
    expect(result.postUrl).toBe('https://x.com/alice/status/9001');
    expect(result.articleBreaks).toEqual([
      { index: 0, postId: '9001', top: 0, bottom: 240, isFocal: true, isAuthor: true },
    ]);
    expect(result.anonymizeZones).toEqual([]);
    expect(progressStages).toEqual(['preparing:0', 'capturing:1', 'stitching:1']);

    // 资源与页面 100% 还原
    expect(close).toHaveBeenCalledTimes(1);
    expect(document.getElementById(SHOT_PREP_STYLE_ID)).toBeNull();
    expect(scrollY).toBe(300);
    expect(scrollHistory.at(-1)).toEqual([0, 300]);
  });

  it('scrolls and stitches multi-screen thread with overlap, anonymize zones, and restores original scroll', async () => {
    let scrollY = 50;
    const maxScrollY = 2000;
    const focal = makeScrollAwareTweet({
      handle: 'alice',
      postId: '10001',
      docLeft: 100,
      docTop: 100,
      width: 600,
      height: 700,
      getScrollY: () => scrollY,
    });
    const reply = makeScrollAwareTweet({
      handle: 'bob',
      postId: '10002',
      docLeft: 100,
      docTop: 800,
      width: 600,
      height: 700,
      getScrollY: () => scrollY,
      avatarOffset: { x: 16, y: 12, w: 40, h: 40 },
      nameOffset: { x: 68, y: 12, w: 180, h: 20 },
    });
    document.body.append(focal, reply);

    const closes: ReturnType<typeof vi.fn>[] = [];
    const captureViewport = vi.fn(async () => {
      const { shot, close } = makeFakeViewportImage(2000, 1200); // 1000×600 @ dpr=2
      closes.push(close);
      return shot;
    });
    const { stitchFrames, calls } = makeMockStitcher();

    const result = await captureTweetShot({
      articles: [focal, reply],
      focalArticle: focal,
      cleanMode: true,
      autoExpandMore: false,
      pageTheme: 'dark',
      overlapCssPx: 48,
      captureViewport,
      stitchFrames,
      waitForPaint: async () => undefined,
      getScroll: () => ({ x: 0, y: scrollY }),
      scrollTo: (_x, y) => {
        scrollY = Math.max(0, Math.min(maxScrollY, y));
      },
      getViewport: () => ({ width: 1000, height: 600, dpr: 2 }),
    });

    // 总高 1400px > 600px 视口 -> 至少 3 片，且第 2/3 片携带 >0 的重叠带
    expect(captureViewport.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(calls[0]![0]!.expectedOverlapPx).toBe(0);
    expect(calls[0]![1]!.expectedOverlapPx).toBeGreaterThan(0);

    expect(result.width).toBe(600);
    expect(result.height).toBeCloseTo(1400, 0);
    expect(result.articleCount).toBe(2);
    expect(result.articleBreaks).toHaveLength(2);
    expect(result.articleBreaks[0]).toMatchObject({
      index: 0,
      postId: '10001',
      top: 0,
      bottom: 700,
      isFocal: true,
      isAuthor: true,
    });
    expect(result.articleBreaks[1]).toMatchObject({
      index: 1,
      postId: '10002',
      top: 700,
      bottom: 1400,
      isFocal: false,
      isAuthor: false,
    });
    // 路人 bob 的头像与身份行坐标相对拼接后顶部精确落在 y=712
    expect(result.anonymizeZones).toEqual([
      { x: 16, y: 712, width: 40, height: 40, kind: 'avatar' },
      { x: 68, y: 712, width: 180, height: 20, kind: 'identity' },
    ]);

    // 所有 ImageBitmap 均被释放，滚动位置与 DOM 100% 还原
    expect(closes.every((fn) => fn.mock.calls.length === 1)).toBe(true);
    expect(scrollY).toBe(50);
    expect(document.getElementById(SHOT_PREP_STYLE_ID)).toBeNull();
  });

  it('enforces maxSlices and restores DOM & scroll even when captureViewport throws', async () => {
    let scrollY = 123;
    const huge = makeScrollAwareTweet({
      handle: 'alice',
      postId: '11001',
      docLeft: 100,
      docTop: 200,
      width: 600,
      height: 25_000,
      getScrollY: () => scrollY,
    });
    document.body.appendChild(huge);

    // 1. 验证 maxSlices 防 OOM 硬上限
    const { stitchFrames } = makeMockStitcher();
    const captureViewport = vi.fn(async () => makeFakeViewportImage(1000, 600).shot);
    const capped = await captureTweetShot({
      articles: [huge],
      focalArticle: huge,
      maxSlices: 4,
      maxHeightCss: 12_000,
      autoExpandMore: false,
      captureViewport,
      stitchFrames,
      waitForPaint: async () => undefined,
      getScroll: () => ({ x: 0, y: scrollY }),
      scrollTo: (_x, y) => {
        scrollY = y;
      },
      getViewport: () => ({ width: 1000, height: 600, dpr: 1 }),
    });
    expect(captureViewport).toHaveBeenCalledTimes(4);
    expect(capped.height).toBeLessThanOrEqual(12_000);
    expect(scrollY).toBe(123);

    // 2. 验证异常时 100% 还原 DOM 与滚动位置
    await expect(
      captureTweetShot({
        articles: [huge],
        focalArticle: huge,
        autoExpandMore: false,
        captureViewport: async () => {
          throw new Error('tab closed');
        },
        waitForPaint: async () => undefined,
        getScroll: () => ({ x: 0, y: scrollY }),
        scrollTo: (_x, y) => {
          scrollY = y;
        },
        getViewport: () => ({ width: 1000, height: 600, dpr: 1 }),
      }),
    ).rejects.toThrow('tab closed');

    expect(scrollY).toBe(123);
    expect(document.getElementById(SHOT_PREP_STYLE_ID)).toBeNull();
  });
});
