/**
 * 原生无损推文长截图通信桥（content <-> background）：
 * - background 侧调用 `browser.tabs.captureVisibleTab(windowId, { format: 'png' })` 输出无损 PNG；
 * - 内置动态限频保护（Chrome 上限 2 次/秒）：首帧 0 延迟，连续多片滚屏采样时仅补齐距上次捕获不足 520ms 的剩余间隔；
 * - content 侧请求抓屏并将 dataUrl 解码为 `ImageBitmap`（不可用时自动降级 `HTMLImageElement`）。
 */

import { resolveExtensionBrowser } from '../platform/extension-browser';

export const TWEET_SHOT_CAPTURE_TAB_MESSAGE = 'feedsieve:tweet-shot:capture-tab';
/** Chrome `MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND` 为 2（500ms/次），留 20ms 抖动余量。 */
export const CAPTURE_MIN_INTERVAL_MS = 520;

export interface CaptureTabRequest {
  type: typeof TWEET_SHOT_CAPTURE_TAB_MESSAGE;
}

export type CaptureTabErrorCode =
  | 'unavailable'
  | 'permission-denied'
  | 'rate-limited'
  | 'capture-failed'
  | 'invalid-response';

export type CaptureTabResponse =
  | { ok: true; dataUrl: string }
  | { ok: false; error: CaptureTabErrorCode; message?: string };

export interface TabsCaptureApiLike {
  captureVisibleTab(
    windowId?: number,
    options?: { format?: 'png' | 'jpeg'; quality?: number },
  ): Promise<string>;
}

export interface CaptureTabSenderLike {
  id?: string;
  tab?: {
    id?: number;
    windowId?: number;
  };
}

export interface CapturedViewportImage {
  dataUrl: string;
  image: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  close(): void;
}

export class TweetShotCaptureError extends Error {
  readonly code: CaptureTabErrorCode;

  constructor(code: CaptureTabErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'TweetShotCaptureError';
    this.code = code;
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, Math.max(0, ms));
  });
}

function errorMessageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return '';
}

function classifyCaptureError(error: unknown): { code: CaptureTabErrorCode; message: string } {
  const message = errorMessageOf(error);
  const lower = message.toLowerCase();
  if (
    lower.includes('max_capture_visible_tab_calls_per_second') ||
    lower.includes('quota') ||
    lower.includes('rate')
  ) {
    return { code: 'rate-limited', message: message || 'captureVisibleTab rate limited' };
  }
  if (
    lower.includes('permission') ||
    lower.includes('activetab') ||
    lower.includes('not allowed') ||
    lower.includes('cannot be scripted') ||
    lower.includes('cannot access')
  ) {
    return { code: 'permission-denied', message: message || 'captureVisibleTab permission denied' };
  }
  return { code: 'capture-failed', message: message || 'captureVisibleTab failed' };
}

function isValidImageDataUrl(value: unknown): value is string {
  return typeof value === 'string' && /^data:image\/[a-z0-9.+-]+;base64,/i.test(value);
}

export interface CaptureTabHandlerDeps {
  tabsApi?: TabsCaptureApiLike;
  runtimeId?: string;
  minIntervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * 创建带串行队列与动态限频保护的后台抓屏处理器：
 * - 单屏首帧或距上次抓屏已满 520ms 时 0 延迟直出；
 * - 连续抓屏仅补齐剩余毫秒数，遇 Chrome 瞬时限流时补等一次后自动重试 1 次。
 */
export function createCaptureTabHandler(deps?: CaptureTabHandlerDeps) {
  const minIntervalMs = deps?.minIntervalMs ?? CAPTURE_MIN_INTERVAL_MS;
  const now = deps?.now ?? (() => Date.now());
  const sleep = deps?.sleep ?? defaultSleep;

  let lastCaptureAt = 0;
  let hasCapturedBefore = false;
  let queue: Promise<unknown> = Promise.resolve();

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  return function handleCaptureTabMessage(
    message: unknown,
    sender?: CaptureTabSenderLike,
  ): Promise<CaptureTabResponse> | undefined {
    if (!message || typeof message !== 'object') return undefined;
    const msg = message as Partial<CaptureTabRequest>;
    if (msg.type !== TWEET_SHOT_CAPTURE_TAB_MESSAGE) return undefined;

    const runtimeBrowser = resolveExtensionBrowser<{
      runtime?: { id?: string };
      tabs?: TabsCaptureApiLike;
    }>();
    const expectedRuntimeId = deps?.runtimeId ?? runtimeBrowser?.runtime?.id;
    if (sender?.id && expectedRuntimeId && sender.id !== expectedRuntimeId) {
      return undefined;
    }

    const tabsApi = deps?.tabsApi ?? runtimeBrowser?.tabs;
    if (!tabsApi || typeof tabsApi.captureVisibleTab !== 'function') {
      return Promise.resolve({
        ok: false,
        error: 'unavailable',
        message: 'tabs.captureVisibleTab unavailable',
      });
    }

    const windowId = sender?.tab?.windowId;

    return enqueue(async (): Promise<CaptureTabResponse> => {
      if (hasCapturedBefore && minIntervalMs > 0) {
        const elapsed = now() - lastCaptureAt;
        if (elapsed < minIntervalMs) {
          await sleep(minIntervalMs - elapsed);
        }
      }

      const attemptCapture = async (): Promise<string> => {
        hasCapturedBefore = true;
        lastCaptureAt = now();
        return tabsApi.captureVisibleTab(windowId, { format: 'png' });
      };

      try {
        const dataUrl = await attemptCapture();
        if (!isValidImageDataUrl(dataUrl)) {
          return {
            ok: false,
            error: 'invalid-response',
            message: 'captureVisibleTab returned non-image dataUrl',
          };
        }
        return { ok: true, dataUrl };
      } catch (firstError) {
        const classified = classifyCaptureError(firstError);
        if (classified.code === 'rate-limited' && minIntervalMs > 0) {
          await sleep(minIntervalMs);
          try {
            const retried = await attemptCapture();
            if (!isValidImageDataUrl(retried)) {
              return {
                ok: false,
                error: 'invalid-response',
                message: 'captureVisibleTab returned non-image dataUrl',
              };
            }
            return { ok: true, dataUrl: retried };
          } catch (retryError) {
            const retryClassified = classifyCaptureError(retryError);
            return {
              ok: false,
              error: retryClassified.code,
              message: retryClassified.message,
            };
          }
        }
        return {
          ok: false,
          error: classified.code,
          message: classified.message,
        };
      }
    });
  };
}

export const handleTweetShotCaptureTabMessage = createCaptureTabHandler();

/** 纯本地将 `data:image/...;base64,...` 转为 Blob，避免 content script 受页面 CSP 影响。 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const commaIndex = dataUrl.indexOf(',');
  if (commaIndex === -1) {
    throw new TweetShotCaptureError('invalid-response', 'Malformed image data URL');
  }
  const header = dataUrl.slice(0, commaIndex);
  const base64 = dataUrl.slice(commaIndex + 1);
  const mimeMatch = /^data:(image\/[a-z0-9.+-]+);base64$/i.exec(header);
  if (!mimeMatch) {
    throw new TweetShotCaptureError('invalid-response', 'Unsupported image data URL header');
  }
  const binary = globalThis.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeMatch[1]!.toLowerCase() });
}

export interface DecodeViewportImageDeps {
  createImageBitmapImpl?: (blob: Blob) => Promise<ImageBitmap>;
  createImage?: () => HTMLImageElement;
}

/** 将 PNG dataUrl 解码为 `ImageBitmap`（首选）或 `HTMLImageElement`（兼容降级）。 */
export async function decodeViewportDataUrl(
  dataUrl: string,
  deps?: DecodeViewportImageDeps,
): Promise<CapturedViewportImage> {
  if (!isValidImageDataUrl(dataUrl)) {
    throw new TweetShotCaptureError('invalid-response', 'Invalid screenshot data URL');
  }

  const bitmapFn =
    deps?.createImageBitmapImpl ??
    (typeof globalThis.createImageBitmap === 'function'
      ? (blob: Blob) => globalThis.createImageBitmap(blob)
      : undefined);

  if (bitmapFn) {
    try {
      const blob = dataUrlToBlob(dataUrl);
      const bitmap = await bitmapFn(blob);
      const width = bitmap.width;
      const height = bitmap.height;
      if (width > 0 && height > 0) {
        return {
          dataUrl,
          image: bitmap,
          width,
          height,
          close() {
            if (typeof bitmap.close === 'function') {
              bitmap.close();
            }
          },
        };
      }
      if (typeof bitmap.close === 'function') bitmap.close();
    } catch {
      // 回退至 HTMLImageElement 解码路径
    }
  }

  const img = deps?.createImage ? deps.createImage() : new Image();
  await new Promise<void>((resolve, reject) => {
    const onLoad = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new TweetShotCaptureError('capture-failed', 'Failed to decode screenshot image'));
    };
    const cleanup = () => {
      img.removeEventListener('load', onLoad);
      img.removeEventListener('error', onError);
    };
    img.addEventListener('load', onLoad, { once: true });
    img.addEventListener('error', onError, { once: true });
    img.decoding = 'async';
    img.src = dataUrl;
    if (img.complete && img.naturalWidth > 0) {
      cleanup();
      resolve();
    }
  });

  if (typeof img.decode === 'function') {
    try {
      await img.decode();
    } catch {
      // 某些浏览器/测试环境在已 complete 时 decode 抛错，保留已加载图像
    }
  }

  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  if (width <= 0 || height <= 0) {
    throw new TweetShotCaptureError('invalid-response', 'Decoded screenshot has zero dimensions');
  }

  return {
    dataUrl,
    image: img,
    width,
    height,
    close() {
      // HTMLImageElement 无需显式释放显存句柄
    },
  };
}

export interface RequestViewportCaptureDeps extends DecodeViewportImageDeps {
  sendMessage?: (message: CaptureTabRequest) => Promise<unknown>;
}

/** content 侧请求当前标签页可视区无损 PNG 截图并完成解码。 */
export async function requestViewportCapture(
  deps?: RequestViewportCaptureDeps,
): Promise<CapturedViewportImage> {
  const sendMessage =
    deps?.sendMessage ??
    ((message: CaptureTabRequest) => {
      const extBrowser = resolveExtensionBrowser<{
        runtime?: { sendMessage?: (msg: unknown) => Promise<unknown> };
      }>();
      const runtime = extBrowser?.runtime;
      const fn = runtime?.sendMessage;
      if (!runtime || typeof fn !== 'function') {
        return Promise.reject(
          new TweetShotCaptureError('unavailable', 'runtime.sendMessage unavailable'),
        );
      }
      return fn.call(runtime, message);
    });

  let rawResponse: unknown;
  try {
    rawResponse = await sendMessage({ type: TWEET_SHOT_CAPTURE_TAB_MESSAGE });
  } catch (error) {
    if (error instanceof TweetShotCaptureError) throw error;
    const classified = classifyCaptureError(error);
    throw new TweetShotCaptureError(classified.code, classified.message);
  }

  if (!rawResponse || typeof rawResponse !== 'object') {
    throw new TweetShotCaptureError('invalid-response', 'Empty capture response');
  }
  const response = rawResponse as Partial<CaptureTabResponse>;
  if (response.ok !== true) {
    const code =
      response.ok === false && typeof response.error === 'string'
        ? response.error
        : 'capture-failed';
    const message =
      response.ok === false && typeof response.message === 'string' ? response.message : undefined;
    throw new TweetShotCaptureError(code, message);
  }
  if (!isValidImageDataUrl(response.dataUrl)) {
    throw new TweetShotCaptureError('invalid-response', 'Invalid dataUrl in capture response');
  }

  return decodeViewportDataUrl(response.dataUrl, deps);
}
