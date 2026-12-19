/**
 * 内容脚本按需加载 ESM 懒加载块（由 WXT 打包在 chunks/lazy-*.js）。
 * 仅允许固定 6 个随包本地块（零远程代码），严格拒绝未知路径；
 * 同名文件全局只发起一次 dynamic import，失败时不缓存以便后续重试。
 */
export const ALLOWED_LAZY_CHUNKS = [
  'lazy-ai-check.js',
  'lazy-article-editor.js',
  'lazy-media-download.js',
  'lazy-note-editor.js',
  'lazy-post-insight.js',
  'lazy-search-assist.js',
  'lazy-thread-reader.js',
  'lazy-tweet-card.js',
] as const;

export type LazyChunkFileName = (typeof ALLOWED_LAZY_CHUNKS)[number];

const CHUNK_PATHS = new Map<LazyChunkFileName, `/chunks/${LazyChunkFileName}`>([
  ['lazy-ai-check.js', '/chunks/lazy-ai-check.js'],
  ['lazy-article-editor.js', '/chunks/lazy-article-editor.js'],
  ['lazy-media-download.js', '/chunks/lazy-media-download.js'],
  ['lazy-note-editor.js', '/chunks/lazy-note-editor.js'],
  ['lazy-post-insight.js', '/chunks/lazy-post-insight.js'],
  ['lazy-search-assist.js', '/chunks/lazy-search-assist.js'],
  ['lazy-thread-reader.js', '/chunks/lazy-thread-reader.js'],
  ['lazy-tweet-card.js', '/chunks/lazy-tweet-card.js'],
]);

const pendingModules = new Map<LazyChunkFileName, Promise<unknown>>();

export function isAllowedLazyChunk(chunkFileName: string): chunkFileName is LazyChunkFileName {
  return CHUNK_PATHS.has(chunkFileName as LazyChunkFileName);
}

export function resolveLazyChunkUrl(chunkFileName: LazyChunkFileName): string {
  const path = CHUNK_PATHS.get(chunkFileName);
  if (!path) {
    throw new Error(`Disallowed lazy chunk: ${chunkFileName}`);
  }
  return browser.runtime.getURL(path as never);
}

export function loadLazyModule<T>(chunkFileName: LazyChunkFileName): Promise<T> {
  const path = CHUNK_PATHS.get(chunkFileName);
  if (!path) {
    return Promise.reject(new Error(`Disallowed lazy chunk: ${chunkFileName}`));
  }
  const existing = pendingModules.get(chunkFileName);
  if (existing) return existing as Promise<T>;
  const url = browser.runtime.getURL(path as never);
  const promise = import(/* @vite-ignore */ url)
    .then((mod) => (mod as { default: T }).default)
    .catch((error) => {
      pendingModules.delete(chunkFileName);
      throw error;
    });
  pendingModules.set(chunkFileName, promise);
  return promise;
}
