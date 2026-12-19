import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALLOWED_LAZY_CHUNKS,
  isAllowedLazyChunk,
  loadLazyModule,
  resolveLazyChunkUrl,
  type LazyChunkFileName,
} from './lazy-chunk';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('lazy-chunk 闭集白名单校验', () => {
  it('仅放行固定 8 个随包 lazy chunk', () => {
    expect(ALLOWED_LAZY_CHUNKS).toEqual([
      'lazy-ai-check.js',
      'lazy-article-editor.js',
      'lazy-media-download.js',
      'lazy-note-editor.js',
      'lazy-post-insight.js',
      'lazy-search-assist.js',
      'lazy-thread-reader.js',
      'lazy-tweet-card.js',
    ]);
    for (const file of ALLOWED_LAZY_CHUNKS) {
      expect(isAllowedLazyChunk(file)).toBe(true);
    }
    for (const bad of [
      '',
      'lazy-unknown.js',
      'popup.js',
      '../background.js',
      '/chunks/lazy-ai-check.js',
      'lazy-ai-check.js?v=1',
      'https://evil.example/lazy-ai-check.js',
      '__proto__',
      'toString',
    ]) {
      expect(isAllowedLazyChunk(bad)).toBe(false);
    }
  });

  it('resolveLazyChunkUrl 拒绝未知路径且不调用 browser.runtime.getURL', () => {
    const getURL = vi.fn((path: string) => `chrome-extension://ext${path}`);
    vi.stubGlobal('browser', { runtime: { getURL } });

    expect(resolveLazyChunkUrl('lazy-tweet-card.js')).toBe(
      'chrome-extension://ext/chunks/lazy-tweet-card.js',
    );
    expect(getURL).toHaveBeenCalledTimes(1);
    expect(getURL).toHaveBeenCalledWith('/chunks/lazy-tweet-card.js');

    expect(() => resolveLazyChunkUrl('../popup.js' as LazyChunkFileName)).toThrow(
      /Disallowed lazy chunk/,
    );
    expect(getURL).toHaveBeenCalledTimes(1);
  });

  it('loadLazyModule 严格拒绝白名单外路径，且对合法块去重、失败不缓存', async () => {
    const getURL = vi.fn((path: string) => {
      if (path === '/chunks/lazy-note-editor.js') {
        return 'data:text/javascript;charset=utf-8,export default "note-factory"';
      }
      if (path === '/chunks/lazy-search-assist.js') {
        return 'data:text/javascript;charset=utf-8,throw new Error("boom")';
      }
      return `chrome-extension://ext${path}`;
    });
    vi.stubGlobal('browser', { runtime: { getURL } });

    await expect(loadLazyModule('https://evil.example/x.js' as LazyChunkFileName)).rejects.toThrow(
      /Disallowed lazy chunk/,
    );
    await expect(loadLazyModule('../background.js' as LazyChunkFileName)).rejects.toThrow(
      /Disallowed lazy chunk/,
    );
    expect(getURL).not.toHaveBeenCalled();

    // 合法白名单块：只发起一次 import 并复用 Promise
    const first = loadLazyModule<string>('lazy-note-editor.js');
    const second = loadLazyModule<string>('lazy-note-editor.js');
    expect(second).toBe(first);
    await expect(first).resolves.toBe('note-factory');
    expect(getURL).toHaveBeenCalledTimes(1);

    // 加载失败时不缓存，后续可重试
    await expect(loadLazyModule<string>('lazy-search-assist.js')).rejects.toThrow(/boom/);
    getURL.mockImplementationOnce(
      () => 'data:text/javascript;charset=utf-8,export default "search-factory"',
    );
    await expect(loadLazyModule<string>('lazy-search-assist.js')).resolves.toBe('search-factory');
  });
});
