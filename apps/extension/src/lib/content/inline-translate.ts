/**
 * 端侧内联翻译控制器（Chrome 138+ / Edge 148+ 原生 `Translator` + `LanguageDetector` API）：
 * - 零上传、零账单成本：纯本机 Gemini Nano 语言包翻译；
 * - 严格在用户点击手势内调用 `Translator.create()`（含首次语言包下载进度回调）；
 * - Firefox 或不支持的浏览器优雅降级：提示打开预览代理译文（如 `fixupx.com/.../zh`），绝不报错。
 */
import {
  extractTweetIdentity,
  findTweetActionGroup,
  findTweetOwnTextElements,
  tweetSelectors,
} from '@feedsieve/x-adapter';
import type { UiLanguage } from '../platform/i18n';
import {
  actionIcon,
  alignActionSlot,
  createActionSlot,
  mountActionSlot,
  removeActionSlotElement,
  type ActionSlot,
} from './action-slot';
import { isZhLang, resolveContentLang } from './content-i18n';

export const TRANSLATE_SLOT_ID = 'inline-translate';
const TRANSLATION_BLOCK_ATTR = 'data-fs-translation';
const MAX_CACHE = 500;

interface TranslatorSessionLike {
  translate(input: string): Promise<string>;
}

interface TranslatorGlobalLike {
  availability(options: {
    sourceLanguage: string;
    targetLanguage: string;
  }): Promise<'readily' | 'available' | 'downloadable' | 'downloading' | 'no' | 'unavailable'>;
  create(options: {
    sourceLanguage: string;
    targetLanguage: string;
    monitor?: (m: EventTarget) => void;
  }): Promise<TranslatorSessionLike>;
}

interface LanguageDetectorInstanceLike {
  detect(text: string): Promise<Array<{ detectedLanguage?: string; confidence?: number }>>;
}

interface LanguageDetectorGlobalLike {
  create(): Promise<LanguageDetectorInstanceLike>;
}

const SKIP_LANGS = new Set(['zxx', 'qme', 'qam', 'qht', 'und', 'art', '']);

export function resolveDefaultTargetLang(uiLang?: string): string {
  const raw = (uiLang ?? globalThis.navigator?.language ?? 'zh').toLowerCase();
  if (raw.startsWith('zh')) return 'zh';
  if (raw.startsWith('ja')) return 'ja';
  if (raw.startsWith('ko')) return 'ko';
  return 'en';
}

export function shouldOfferInlineTranslate(
  sourceLang: string | undefined,
  targetLang: string,
): boolean {
  if (!sourceLang) return false;
  const src = sourceLang.toLowerCase().split('-')[0] ?? '';
  const tgt = targetLang.toLowerCase().split('-')[0] ?? '';
  if (SKIP_LANGS.has(src)) return false;
  return src !== tgt;
}

export function hasOnDeviceTranslator(): boolean {
  return (
    (typeof (globalThis as { Translator?: unknown }).Translator === 'object' &&
      (globalThis as { Translator?: unknown }).Translator !== null) ||
    typeof (globalThis as { Translator?: unknown }).Translator === 'function'
  );
}

export function buildTranslateFallbackUrl(
  handle: string,
  postId: string,
  targetLang: string,
): string {
  const cleanHandle = handle.trim().replace(/^@+/, '') || 'i';
  const lang = targetLang.startsWith('zh') ? 'zh' : 'en';
  return `https://fixupx.com/${cleanHandle}/status/${postId}/${lang}`;
}

export type TranslateResult =
  | { ok: true; text: string; sourceLang: string }
  | {
      ok: false;
      reason: 'unsupported' | 'unavailable' | 'same-lang' | 'failed';
      fallbackUrl?: string;
    };

const resultCache = new Map<string, string>();
const sessionCache = new Map<string, TranslatorSessionLike>();
let cachedDetectorGlobal: LanguageDetectorGlobalLike | undefined;
let cachedDetectorPromise: Promise<LanguageDetectorInstanceLike | null> | null = null;

function getLanguageDetector(
  Detector: LanguageDetectorGlobalLike,
): Promise<LanguageDetectorInstanceLike | null> {
  if (cachedDetectorGlobal === Detector && cachedDetectorPromise) {
    return cachedDetectorPromise;
  }
  cachedDetectorGlobal = Detector;
  const pending = Detector.create().catch(() => {
    if (cachedDetectorPromise === pending) {
      cachedDetectorPromise = null;
    }
    return null;
  });
  cachedDetectorPromise = pending;
  return pending;
}

function setCache(key: string, value: string): void {
  if (resultCache.has(key)) resultCache.delete(key);
  resultCache.set(key, value);
  while (resultCache.size > MAX_CACHE) {
    const oldest = resultCache.keys().next().value;
    if (!oldest) break;
    resultCache.delete(oldest);
  }
}

/** 轻量启发式语种判断（用于 DOM 无 lang 字段时的预判与兜底）。 */
export function detectTextLangHeuristic(text: string): string | null {
  const sample = text
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/@[a-zA-Z0-9_]+/g, ' ')
    .replace(/#[a-zA-Z0-9_\u4e00-\u9fff]+/g, ' ')
    .trim();
  if (!sample) return null;
  if (/[\u3040-\u30ff]/.test(sample)) return 'ja';
  if (/[\uac00-\ud7af]/.test(sample)) return 'ko';
  const cjk = (sample.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latin = (sample.match(/[a-zA-Z]/g) ?? []).length;
  if (cjk > 0 && latin <= cjk * 2) return 'zh';
  if (latin >= 6 && latin > cjk * 2) return 'en';
  if (cjk > 0) return 'zh';
  return null;
}

function readOwnTweetText(article: HTMLElement): {
  text: string;
  anchorEl: HTMLElement | null;
} {
  const nodes = findTweetOwnTextElements(article) as HTMLElement[];
  if (nodes.length === 0) return { text: '', anchorEl: null };
  const parts: string[] = [];
  for (const node of nodes) {
    const t = node.innerText?.trim() ?? node.textContent?.trim() ?? '';
    if (t) parts.push(t);
  }
  return {
    text: parts.join('\n\n'),
    anchorEl: nodes.at(-1) ?? null,
  };
}

async function detectSourceLang(text: string, hint?: string): Promise<string | null> {
  if (hint && !SKIP_LANGS.has(hint.toLowerCase())) {
    return hint.toLowerCase().split('-')[0] ?? null;
  }
  const Detector = (globalThis as { LanguageDetector?: LanguageDetectorGlobalLike })
    .LanguageDetector;
  if (Detector && typeof Detector.create === 'function') {
    try {
      const detector = await getLanguageDetector(Detector);
      if (detector) {
        const detected = await detector.detect(text.slice(0, 400));
        const top = detected[0]?.detectedLanguage;
        if (top && !SKIP_LANGS.has(top.toLowerCase())) {
          return top.toLowerCase().split('-')[0] ?? null;
        }
      }
    } catch {
      cachedDetectorPromise = null;
      // 忽略探测异常，走启发式
    }
  }
  return detectTextLangHeuristic(text);
}

/** 执行一次端侧翻译（纯函数可复用在时间线与串推纯净阅读器）。 */
export async function translateTextOnDevice(input: {
  text: string;
  cacheKey?: string;
  sourceLangHint?: string;
  targetLang?: string;
  handle?: string;
  postId?: string;
  onProgress?: (pct: number) => void;
}): Promise<TranslateResult> {
  const cleanText = input.text.trim();
  const targetLang = input.targetLang ?? resolveDefaultTargetLang();
  if (!cleanText) return { ok: false, reason: 'unavailable' };

  const cacheKey = input.cacheKey ? `${input.cacheKey}|${targetLang}` : undefined;
  if (cacheKey) {
    const hit = resultCache.get(cacheKey);
    if (hit) return { ok: true, text: hit, sourceLang: input.sourceLangHint ?? 'auto' };
  }

  const TranslatorApi = (globalThis as { Translator?: TranslatorGlobalLike }).Translator;
  if (!TranslatorApi || typeof TranslatorApi.create !== 'function') {
    return {
      ok: false,
      reason: 'unsupported',
      ...(input.postId
        ? { fallbackUrl: buildTranslateFallbackUrl(input.handle ?? 'i', input.postId, targetLang) }
        : {}),
    };
  }

  const sourceLang = await detectSourceLang(cleanText, input.sourceLangHint);
  if (!sourceLang) return { ok: false, reason: 'unavailable' };
  if (sourceLang === targetLang.toLowerCase().split('-')[0]) {
    return { ok: false, reason: 'same-lang' };
  }

  const pairKey = `${sourceLang}->${targetLang}`;
  try {
    let session = sessionCache.get(pairKey);
    if (!session) {
      if (typeof TranslatorApi.availability === 'function') {
        const avail = await TranslatorApi.availability({
          sourceLanguage: sourceLang,
          targetLanguage: targetLang,
        });
        if (avail === 'no' || avail === 'unavailable') {
          return {
            ok: false,
            reason: 'unavailable',
            ...(input.postId
              ? {
                  fallbackUrl: buildTranslateFallbackUrl(
                    input.handle ?? 'i',
                    input.postId,
                    targetLang,
                  ),
                }
              : {}),
          };
        }
      }
      session = await TranslatorApi.create({
        sourceLanguage: sourceLang,
        targetLanguage: targetLang,
        monitor(m) {
          m.addEventListener('downloadprogress', (event) => {
            const e = event as unknown as { loaded?: number; total?: number };
            if (typeof e.loaded === 'number' && typeof e.total === 'number' && e.total > 0) {
              input.onProgress?.(Math.min(100, Math.round((e.loaded / e.total) * 100)));
            } else if (typeof e.loaded === 'number' && e.loaded <= 1) {
              input.onProgress?.(Math.round(e.loaded * 100));
            }
          });
        },
      });
      sessionCache.set(pairKey, session);
    }
    const translated = (await session.translate(cleanText)).trim();
    if (!translated) return { ok: false, reason: 'failed' };
    if (cacheKey) setCache(cacheKey, translated);
    return { ok: true, text: translated, sourceLang };
  } catch {
    sessionCache.delete(pairKey);
    return { ok: false, reason: 'failed' };
  }
}

function toggleTranslationBlock(
  article: HTMLElement,
  textEl: HTMLElement,
  translated: string,
): void {
  const existing = article.querySelector<HTMLElement>(`[${TRANSLATION_BLOCK_ATTR}]`);
  if (existing) {
    existing.textContent = translated;
    return;
  }
  const block = document.createElement('div');
  block.setAttribute(TRANSLATION_BLOCK_ATTR, '1');
  block.textContent = translated;
  Object.assign(block.style, {
    marginTop: '6px',
    paddingLeft: '10px',
    borderLeft: '2px solid var(--fs-tone-accent, #0ea5e9)',
    color: 'var(--fs-tone-ink, inherit)',
    opacity: '0.92',
    fontSize: '0.95em',
    lineHeight: '1.5',
    whiteSpace: 'pre-wrap',
    fontFamily: 'var(--fs-tone-sans, system-ui, sans-serif)',
  });
  textEl.insertAdjacentElement('afterend', block);
}

function showFallbackTranslateHint(
  article: HTMLElement,
  textEl: HTMLElement,
  fallbackUrl: string,
  reason: 'unsupported' | 'unavailable',
  lang?: UiLanguage,
): void {
  const zh = isZhLang(lang);
  article.querySelector<HTMLElement>(`[${TRANSLATION_BLOCK_ATTR}]`)?.remove();
  const block = document.createElement('div');
  block.setAttribute(TRANSLATION_BLOCK_ATTR, '1');
  Object.assign(block.style, {
    marginTop: '6px',
    paddingLeft: '10px',
    borderLeft: '2px solid var(--fs-tone-border, rgba(128,128,128,0.4))',
    color: 'var(--fs-tone-ink-muted, inherit)',
    fontSize: '12px',
    lineHeight: '1.5',
    fontFamily: 'var(--fs-tone-sans, system-ui, sans-serif)',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  });
  const tip = document.createElement('span');
  tip.textContent =
    reason === 'unsupported'
      ? zh
        ? '浏览器不支持端侧翻译'
        : 'On-device translation is unsupported'
      : zh
        ? '该语言暂不支持端侧翻译'
        : 'On-device translation is unavailable for this language';
  const link = document.createElement('a');
  link.href = fallbackUrl;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = zh ? '打开 fixupx 译文 →' : 'Open fixupx translation →';
  Object.assign(link.style, {
    color: 'var(--fs-tone-accent-ink, var(--fs-tone-accent))',
    textDecoration: 'none',
    fontWeight: '600',
  });
  link.addEventListener('click', (e) => e.stopPropagation());
  block.append(tip, link);
  textEl.insertAdjacentElement('afterend', block);
}

function showTransientTranslateNotice(
  article: HTMLElement,
  anchorEl: HTMLElement,
  message: string,
): void {
  article.querySelector<HTMLElement>(`[${TRANSLATION_BLOCK_ATTR}]`)?.remove();
  const block = document.createElement('div');
  block.setAttribute(TRANSLATION_BLOCK_ATTR, '1');
  block.textContent = message;
  Object.assign(block.style, {
    marginTop: '6px',
    paddingLeft: '10px',
    borderLeft: '2px solid var(--fs-tone-border, rgba(128,128,128,0.4))',
    color: 'var(--fs-tone-ink-muted, inherit)',
    fontSize: '12px',
    lineHeight: '1.5',
    fontFamily: 'var(--fs-tone-sans, system-ui, sans-serif)',
  });
  anchorEl.insertAdjacentElement('afterend', block);
  window.setTimeout(() => {
    if (block.isConnected) block.remove();
  }, 2400);
}

export function createInlineTranslateController(deps?: {
  getLanguage?: () => UiLanguage;
  getTargetLang?: () => string;
  isEnabled?: () => boolean;
}) {
  const isEnabledDep = deps?.isEnabled ?? (() => true);
  let enabledOverride: boolean | null = null;
  const isEnabled = () => enabledOverride ?? isEnabledDep();
  const getLang = () => resolveContentLang(deps?.getLanguage?.());
  const getTargetLang = deps?.getTargetLang ?? (() => resolveDefaultTargetLang(getLang()));
  let slots = new WeakMap<HTMLElement, ActionSlot>();
  const langMap = new Map<string, string>();

  const onTranslateClick = async (
    article: HTMLElement,
    slot: ActionSlot,
    event: MouseEvent,
  ): Promise<void> => {
    event.preventDefault();
    event.stopPropagation();
    const existing = article.querySelector<HTMLElement>(`[${TRANSLATION_BLOCK_ATTR}]`);
    if (existing) {
      existing.remove();
      slot.setContent(actionIcon('translate'));
      return;
    }
    const { text: rawText, anchorEl } = readOwnTweetText(article);
    if (!anchorEl || !rawText) return;
    const identity = extractTweetIdentity(article);
    const postId = identity?.postId;
    const uiLang = getLang();
    const zh = isZhLang(uiLang);
    const targetLang = getTargetLang();

    slot.button.disabled = true;
    slot.setContent('…');
    const result = await translateTextOnDevice({
      text: rawText,
      cacheKey: postId,
      sourceLangHint: postId ? langMap.get(postId) : undefined,
      targetLang,
      handle: identity?.author.handle,
      postId,
      onProgress: (pct) => slot.setContent(`${pct}%`),
    });
    slot.button.disabled = false;

    if (result.ok) {
      toggleTranslationBlock(article, anchorEl, result.text);
      slot.setContent(actionIcon('translate'));
      return;
    }
    if (
      (result.reason === 'unsupported' || result.reason === 'unavailable') &&
      result.fallbackUrl
    ) {
      showFallbackTranslateHint(article, anchorEl, result.fallbackUrl, result.reason, uiLang);
      slot.setContent(actionIcon('translate'));
      return;
    }
    slot.setContent(actionIcon('translate'));
    showTransientTranslateNotice(
      article,
      anchorEl,
      result.reason === 'same-lang'
        ? zh
          ? '与当前界面语种相同，无需翻译'
          : 'Already in target language'
        : zh
          ? '端侧翻译失败，请稍后重试'
          : 'Translation failed, please retry',
    );
  };

  const clearDom = (): void => {
    for (const el of document.querySelectorAll(`[data-fs-action="${TRANSLATE_SLOT_ID}"]`)) {
      removeActionSlotElement(el);
    }
    for (const el of document.querySelectorAll(`[${TRANSLATION_BLOCK_ATTR}]`)) {
      el.remove();
    }
    slots = new WeakMap<HTMLElement, ActionSlot>();
  };

  const scanAll = (root: ParentNode = document, articles?: readonly HTMLElement[]): void => {
    if (!isEnabled()) return;
    const targetLang = getTargetLang();
    const list = articles ?? root.querySelectorAll<HTMLElement>(tweetSelectors.article);
    for (const article of list) {
      if (slots.has(article)) continue;
      const { text: ownText, anchorEl } = readOwnTweetText(article);
      if (!anchorEl || !ownText) continue;
      const identity = extractTweetIdentity(article);
      const mappedLang = identity?.postId ? langMap.get(identity.postId) : undefined;
      const resolvedLang = mappedLang ?? detectTextLangHeuristic(ownText) ?? undefined;
      // 克制注入：时间线与详情页统一按语种过滤，同语种（如中文看中文）绝不挂翻译按钮
      if (!shouldOfferInlineTranslate(resolvedLang, targetLang)) continue;
      const group = findTweetActionGroup(article);
      if (!group || group.querySelector(`[data-fs-action="${TRANSLATE_SLOT_ID}"]`)) continue;
      const label = isZhLang(getLang()) ? '端侧翻译' : 'Translate';
      const slot = createActionSlot(group, TRANSLATE_SLOT_ID, label);
      slot.setContent(actionIcon('translate'));
      slot.button.addEventListener('click', (event) => {
        void onTranslateClick(article, slot, event);
      });
      mountActionSlot(group, slot.root);
      alignActionSlot(slot.root);
      slots.set(article, slot);
    }
  };

  return {
    recordTweetLangs(tweets: ReadonlyArray<{ postId: string; lang?: string }>): void {
      for (const t of tweets) {
        if (!t.lang) continue;
        langMap.set(t.postId, t.lang);
        if (langMap.size > 3000) {
          const oldest = langMap.keys().next().value;
          if (oldest) langMap.delete(oldest);
        }
      }
    },
    scanAll,
    setEnabled(next: boolean): void {
      enabledOverride = next;
      if (!next) clearDom();
    },
    refreshLanguage(): void {
      clearDom();
      scanAll();
    },
    dispose(): void {
      clearDom();
    },
  };
}
