/**
 * 推文媒体原生下载桥（background `browser.downloads.download`）：
 * - 零新增 host_permissions：浏览器原生下载器直拉 pbs.twimg.com / video.twimg.com，
 *   无 CORS 限制、无大视频内存膨胀、支持进度与冲突自动重命名（uniquify）。
 * - 严格白名单校验域名与文件名，防止内容脚本伪造消息下载任意站点或路径穿越。
 */

import { resolveExtensionBrowser } from './extension-browser';

export const MEDIA_DOWNLOAD_MESSAGE = 'feedsieve:media-download';

export type MediaDownloadKind = 'photo' | 'video' | 'gif';
export type MediaDownloadExt = 'jpg' | 'png' | 'webp' | 'mp4';

const ALLOWED_MEDIA_HOSTS = new Set(['pbs.twimg.com', 'video.twimg.com']);
const ALLOWED_EXTS = new Set<MediaDownloadExt>(['jpg', 'png', 'webp', 'mp4']);
const MAX_URL_LEN = 1024;
const MAX_STEM_LEN = 96;
const SAFE_SEGMENT_RE = /[^a-zA-Z0-9_-]+/g;
function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}
const RESERVED_NAME_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

export interface MediaDownloadRequest {
  type: typeof MEDIA_DOWNLOAD_MESSAGE;
  url: string;
  filename: string;
}

export type MediaDownloadResponse =
  | { ok: true; id: number }
  | { ok: false; error: 'invalid-url' | 'invalid-filename' | 'unavailable' | 'download-failed' };

/** 严格校验媒体直链：仅允许无凭证 HTTPS pbs.twimg.com / video.twimg.com。 */
export function sanitizeMediaDownloadUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw || raw.length > MAX_URL_LEN) return null;
  if (hasControlChar(raw)) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_MEDIA_HOSTS.has(parsed.hostname)) return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/** 清理文件名并强制收纳在 `FeedSieve/` 子目录下，杜绝路径穿越、控制字符、保留名与非法字符。 */
export function sanitizeDownloadFilename(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  if (hasControlChar(raw)) return null;
  const trimmed = raw.trim().replaceAll('\\', '/');
  const base = (trimmed.split('/').pop() ?? '').replace(/[\s.]+$/g, '');
  if (!base || base === '.' || base === '..') return null;
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return null;
  const rawExt = base.slice(dot + 1).toLowerCase() as MediaDownloadExt;
  if (!ALLOWED_EXTS.has(rawExt)) return null;
  const stem = base
    .slice(0, dot)
    .replace(/\.{2,}/g, '_')
    .replace(SAFE_SEGMENT_RE, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, MAX_STEM_LEN)
    .replace(/_+$/g, '');
  if (!stem) return null;
  const safeStem = RESERVED_NAME_RE.test(stem) ? `_${stem}` : stem;
  const result = `FeedSieve/${safeStem}.${rawExt}`;
  return result.startsWith('FeedSieve/') && !hasControlChar(result) ? result : null;
}

export function buildMediaFilename(input: {
  handle: string;
  postId: string;
  createdAt?: number;
  index: number;
  total: number;
  ext: MediaDownloadExt;
}): string {
  const cleanHandle =
    input.handle
      .trim()
      .replace(/^@+/, '')
      .replace(SAFE_SEGMENT_RE, '')
      .toLowerCase()
      .slice(0, 20) || 'x';
  const cleanId = input.postId.replace(/\D+/g, '').slice(0, 24) || 'post';
  const d =
    input.createdAt && Number.isFinite(input.createdAt) ? new Date(input.createdAt) : new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const suffix = input.total > 1 ? `_${Math.max(1, Math.round(input.index) + 1)}` : '';
  const ext = ALLOWED_EXTS.has(input.ext) ? input.ext : 'jpg';
  return `FeedSieve/${cleanHandle}_${ymd}_${cleanId}${suffix}.${ext}`;
}

export interface DownloadsApiLike {
  download(options: {
    url: string;
    filename: string;
    conflictAction: 'uniquify';
    saveAs: boolean;
  }): Promise<number>;
}

/** 后台消息处理器：同步忽略无关消息（返回 undefined），命中时严格校验来源、URL 白名单与文件名。 */
export function handleMediaDownloadMessage(
  message: unknown,
  sender?: { id?: string },
  downloadsApi?: DownloadsApiLike,
): Promise<MediaDownloadResponse> | undefined {
  if (!message || typeof message !== 'object') return undefined;
  const msg = message as Partial<MediaDownloadRequest>;
  if (msg.type !== MEDIA_DOWNLOAD_MESSAGE) return undefined;
  const runtimeBrowser = resolveExtensionBrowser<{
    runtime?: { id?: string };
    downloads?: DownloadsApiLike;
  }>();
  const runtimeId = runtimeBrowser?.runtime?.id;
  if (sender?.id && runtimeId && sender.id !== runtimeId) return undefined;

  const url = sanitizeMediaDownloadUrl(msg.url);
  if (!url) return Promise.resolve({ ok: false, error: 'invalid-url' });
  const filename = sanitizeDownloadFilename(msg.filename);
  if (!filename) return Promise.resolve({ ok: false, error: 'invalid-filename' });

  const api = downloadsApi ?? runtimeBrowser?.downloads;
  if (!api || typeof api.download !== 'function') {
    return Promise.resolve({ ok: false, error: 'unavailable' });
  }
  return api
    .download({
      url,
      filename,
      conflictAction: 'uniquify',
      saveAs: false,
    })
    .then(
      (id): MediaDownloadResponse => ({ ok: true, id }),
      (): MediaDownloadResponse => ({ ok: false, error: 'download-failed' }),
    );
}
