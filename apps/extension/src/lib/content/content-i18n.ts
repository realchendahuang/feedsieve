/**
 * 内容脚本轻量中英文辅助（不修改 src/lib/platform/i18n.ts）。
 */
import type { UiLanguage } from '../platform/i18n';

export function resolveContentLang(lang?: UiLanguage): UiLanguage {
  if (lang === 'zh' || lang === 'en') return lang;
  return globalThis.navigator?.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

export function isZhLang(lang?: UiLanguage): boolean {
  return resolveContentLang(lang) === 'zh';
}
