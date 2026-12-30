// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
  CAPTURE_MIN_INTERVAL_MS,
  createCaptureTabHandler,
  dataUrlToBlob,
  decodeViewportDataUrl,
  requestViewportCapture,
  TWEET_SHOT_CAPTURE_TAB_MESSAGE,
  TweetShotCaptureError,
} from './bridge';

// 1×1 透明 PNG
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('screenshot/bridge background handler', () => {
  it('ignores unrelated messages and foreign runtime senders', () => {
    const captureVisibleTab = vi.fn(async () => TINY_PNG_DATA_URL);
    const handle = createCaptureTabHandler({
      tabsApi: { captureVisibleTab },
      runtimeId: 'ext-self',
    });

    expect(handle({ type: 'other:message' }, { id: 'ext-self' })).toBeUndefined();
    expect(handle(null, { id: 'ext-self' })).toBeUndefined();
    expect(handle({ type: TWEET_SHOT_CAPTURE_TAB_MESSAGE }, { id: 'ext-foreign' })).toBeUndefined();
    expect(captureVisibleTab).not.toHaveBeenCalled();
  });

  it('captures first frame with zero delay and passes sender windowId + lossless png format', async () => {
    const sleep = vi.fn(async () => undefined);
    const captureVisibleTab = vi.fn(async () => TINY_PNG_DATA_URL);
    const handle = createCaptureTabHandler({
      tabsApi: { captureVisibleTab },
      runtimeId: 'ext-self',
      now: () => 1000,
      sleep,
    });

    const result = await handle(
      { type: TWEET_SHOT_CAPTURE_TAB_MESSAGE },
      { id: 'ext-self', tab: { id: 7, windowId: 42 } },
    );

    expect(result).toEqual({ ok: true, dataUrl: TINY_PNG_DATA_URL });
    expect(sleep).not.toHaveBeenCalled();
    expect(captureVisibleTab).toHaveBeenCalledWith(42, { format: 'png' });
  });

  it('dynamically pads only the remaining interval on consecutive captures', async () => {
    let clock = 10_000;
    const sleeps: number[] = [];
    const sleep = vi.fn(async (ms: number) => {
      sleeps.push(ms);
      clock += ms;
    });
    const captureVisibleTab = vi.fn(async () => {
      // 模拟抓屏本身耗时 120ms
      clock += 120;
      return TINY_PNG_DATA_URL;
    });
    const handle = createCaptureTabHandler({
      tabsApi: { captureVisibleTab },
      minIntervalMs: CAPTURE_MIN_INTERVAL_MS,
      now: () => clock,
      sleep,
    });

    await handle({ type: TWEET_SHOT_CAPTURE_TAB_MESSAGE }, { tab: { windowId: 1 } });
    // 第 1 次在 t=10000 发起，耗时 120ms -> 现在 t=10120，距上次发起 120ms，应补等 400ms
    await handle({ type: TWEET_SHOT_CAPTURE_TAB_MESSAGE }, { tab: { windowId: 1 } });
    // 隔了很久再截 -> 不等待
    clock += 2000;
    await handle({ type: TWEET_SHOT_CAPTURE_TAB_MESSAGE }, { tab: { windowId: 1 } });

    expect(sleeps).toEqual([CAPTURE_MIN_INTERVAL_MS - 120]);
    expect(captureVisibleTab).toHaveBeenCalledTimes(3);
  });

  it('retries once after rate-limit error from browser API', async () => {
    let calls = 0;
    const sleeps: number[] = [];
    const captureVisibleTab = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error('This request exceeds the MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND quota.');
      }
      return TINY_PNG_DATA_URL;
    });
    const handle = createCaptureTabHandler({
      tabsApi: { captureVisibleTab },
      minIntervalMs: 520,
      now: () => 5000,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    const result = await handle({ type: TWEET_SHOT_CAPTURE_TAB_MESSAGE });
    expect(result).toEqual({ ok: true, dataUrl: TINY_PNG_DATA_URL });
    expect(sleeps).toEqual([520]);
    expect(captureVisibleTab).toHaveBeenCalledTimes(2);
  });

  it('returns structured errors on permission failure, invalid response, or missing API', async () => {
    const permHandle = createCaptureTabHandler({
      tabsApi: {
        captureVisibleTab: async () => {
          throw new Error('Either the "<all_urls>" or "activeTab" permission is required.');
        },
      },
    });
    expect(await permHandle({ type: TWEET_SHOT_CAPTURE_TAB_MESSAGE })).toMatchObject({
      ok: false,
      error: 'permission-denied',
    });

    const invalidHandle = createCaptureTabHandler({
      tabsApi: { captureVisibleTab: async () => 'not-a-data-url' },
    });
    expect(await invalidHandle({ type: TWEET_SHOT_CAPTURE_TAB_MESSAGE })).toMatchObject({
      ok: false,
      error: 'invalid-response',
    });

    const unavailableHandle = createCaptureTabHandler({
      tabsApi: {} as never,
    });
    expect(await unavailableHandle({ type: TWEET_SHOT_CAPTURE_TAB_MESSAGE })).toMatchObject({
      ok: false,
      error: 'unavailable',
    });
  });
});

describe('screenshot/bridge content helpers', () => {
  it('converts base64 PNG dataUrl to Blob without fetch', () => {
    const blob = dataUrlToBlob(TINY_PNG_DATA_URL);
    expect(blob.type).toBe('image/png');
    expect(blob.size).toBeGreaterThan(20);
  });

  it('decodes viewport dataUrl via createImageBitmap when available', async () => {
    const closeSpy = vi.fn();
    const fakeBitmap = { width: 1280, height: 800, close: closeSpy } as unknown as ImageBitmap;

    const result = await decodeViewportDataUrl(TINY_PNG_DATA_URL, {
      createImageBitmapImpl: async () => fakeBitmap,
    });

    expect(result.image).toBe(fakeBitmap);
    expect(result.width).toBe(1280);
    expect(result.height).toBe(800);
    result.close();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('falls back to HTMLImageElement when createImageBitmap throws', async () => {
    const fakeImg = {
      width: 640,
      height: 480,
      naturalWidth: 640,
      naturalHeight: 480,
      complete: true,
      decoding: '',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      set src(_value: string) {
        // complete=true 同步就绪
      },
      decode: async () => undefined,
    } as unknown as HTMLImageElement;

    const result = await decodeViewportDataUrl(TINY_PNG_DATA_URL, {
      createImageBitmapImpl: async () => {
        throw new Error('unsupported');
      },
      createImage: () => fakeImg,
    });

    expect(result.image).toBe(fakeImg);
    expect(result.width).toBe(640);
    expect(result.height).toBe(480);
  });

  it('requests viewport capture and surfaces structured errors', async () => {
    const fakeBitmap = { width: 1000, height: 600, close: vi.fn() } as unknown as ImageBitmap;
    const sendMessage = vi.fn(async () => ({ ok: true, dataUrl: TINY_PNG_DATA_URL }));

    const shot = await requestViewportCapture({
      sendMessage,
      createImageBitmapImpl: async () => fakeBitmap,
    });

    expect(sendMessage).toHaveBeenCalledWith({ type: TWEET_SHOT_CAPTURE_TAB_MESSAGE });
    expect(shot.width).toBe(1000);

    await expect(
      requestViewportCapture({
        sendMessage: async () => ({
          ok: false,
          error: 'permission-denied',
          message: 'denied',
        }),
      }),
    ).rejects.toMatchObject({
      name: 'TweetShotCaptureError',
      code: 'permission-denied',
    });

    await expect(
      requestViewportCapture({
        sendMessage: async () => ({ ok: true, dataUrl: 'http://invalid' }),
      }),
    ).rejects.toBeInstanceOf(TweetShotCaptureError);
  });
});
