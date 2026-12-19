/**
 * X 网页端公开会话凭证读取（独立叶子模块，避免 actions/block ↔ status 循环依赖）。
 */

export const X_WEB_BEARER =
  'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';

export function readCsrfToken(): string | null {
  if (typeof document === 'undefined') return null;
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith('ct0=')) {
      return trimmed.substring('ct0='.length) || null;
    }
  }
  return null;
}
