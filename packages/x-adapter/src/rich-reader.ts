/**
 * 富推文 DOM 提取器（面向推文卡片图与富媒体导出）。
 *
 * 与 `reader.ts` 的 `extractFeedItem` 解耦：不改动检测管线原有的空白折叠与引用隔离语义；
 * 这里保留原文段落换行、过滤 X 视觉隐藏的链接碎片、还原行内粗斜体 / 蓝链 / Twemoji，
 * 并提取配图集、视频封面、外链预览卡、引用帖与 DOM 兜底互动计数。
 */
import { extractHandleFromPath } from './handle';
import {
  extractFeedItem,
  extractTweetTime,
  findTweetActionGroup,
  findTweetAuthorArea,
  findTweetAvatarImg,
  findTweetOwnTextElements,
} from './reader';
import { QUOTE_CARD_SELECTOR, tweetSelectors } from './selectors/selectors';

export type VerifiedKind = 'blue' | 'gold' | 'gray';

export type RichInlineRun =
  | { kind: 'text'; text: string; bold?: boolean; italic?: boolean; accent?: boolean }
  | { kind: 'emoji'; alt: string; url?: string }
  | { kind: 'newline' };

export interface RichTweetMedia {
  url: string;
  isVideo?: boolean;
  alt?: string;
}

export interface RichLinkCard {
  domain: string;
  title?: string;
  description?: string;
  imageUrl?: string;
}

export interface RichQuotedTweet {
  postId?: string;
  handle: string;
  displayName?: string;
  avatarUrl?: string;
  createdAt?: number;
  text: string;
  media: RichTweetMedia[];
}

export interface RichTweetMetrics {
  replies?: number;
  retweets?: number;
  likes?: number;
  views?: number;
  bookmarks?: number;
}

export interface RichTweetSnapshot {
  postId?: string;
  handle: string;
  displayName?: string;
  avatarUrl?: string;
  verifiedKind?: VerifiedKind;
  createdAt?: number;
  runs: RichInlineRun[];
  plainText: string;
  isTruncated: boolean;
  media: RichTweetMedia[];
  linkCard?: RichLinkCard;
  quote?: RichQuotedTweet;
  metrics: RichTweetMetrics;
}

const TWITTER_EPOCH = 1288834974657n;
const POST_ID_RE = /\/status\/(\d+)/;
const TWEMOJI_PATH_RE = /^\/emoji\/v2\/(?:svg|72x72)\/([0-9a-f-]+)\.(?:svg|png)$/i;
const SHOW_MORE_RE = /^(?:show more|显示更多|顯示更多|もっと見る)$/i;
const LINK_DOMAIN_RE = /^(?:from\s+|来自\s*|來自\s*)?((?:[a-z0-9-]+\.)+[a-z]{2,})$/i;
const GENERIC_MEDIA_ALT_RE = /^(?:image|图像|圖像|图片|圖片|photo|embedded video|视频|影片)$/i;
const SHORT_DATE_LINE_RE =
  /^(?:\d+[smhd]|[A-Z][a-z]{2}\s+\d{1,2}(?:,\s*\d{4})?|\d{1,2}月\d{1,2}日|\d{4}年\d{1,2}月\d{1,2}日|\d+\s*(?:秒|分钟|小时|天)前?)$/;
/** 正文内 @handle / #话题 / $代码 / http(s) 链接自动高亮。 */
const ACCENT_TOKEN_RE =
  /(https?:\/\/[^\s<>()]+|@[A-Za-z0-9_]{1,15}\b|(?<![A-Za-z0-9_])#[\p{L}\p{N}_]+|\$[A-Za-z][A-Za-z0-9_]{0,14}\b)/gu;

/** 从 64 位 Snowflake 帖子 ID 还原发帖毫秒时间戳。 */
export function snowflakeTimeOf(postId: string | undefined): number | undefined {
  if (!postId || !/^\d{1,20}$/.test(postId)) return undefined;
  const ms = Number((BigInt(postId) >> 22n) + TWITTER_EPOCH);
  return ms > Number(TWITTER_EPOCH) ? ms : undefined;
}

/**
 * 将 X 页面里的 Twemoji SVG/PNG 地址规整为 abs-0.twimg.com 的 72×72 PNG 地址。
 * PNG 位图走 createImageBitmap 更稳定，且避开 Firefox 对 SVG Canvas 缩放的尺寸坑。
 */
export function toTwemojiPngUrl(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== 'https:') return undefined;
  if (parsed.hostname !== 'abs-0.twimg.com' && parsed.hostname !== 'abs.twimg.com') {
    return undefined;
  }
  const match = TWEMOJI_PATH_RE.exec(parsed.pathname);
  if (!match) return undefined;
  return `https://abs-0.twimg.com/emoji/v2/72x72/${match[1]!.toLowerCase()}.png`;
}

/** 校验并规整 pbs.twimg.com 媒体地址（排除头像与表情）。 */
export function normalizeCardMediaUrl(
  raw: string | null | undefined,
  size: 'medium' | 'orig' = 'medium',
): string | undefined {
  if (!raw) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'pbs.twimg.com') return undefined;
  if (parsed.pathname.startsWith('/profile_images/') || parsed.pathname.includes('/emoji/')) {
    return undefined;
  }
  // 传统 path 尾部 `:small` / `:large` 规范化
  parsed.pathname = parsed.pathname.replace(/:(?:small|medium|large|orig|thumb)$/i, '');
  if (parsed.pathname.startsWith('/media/')) {
    parsed.searchParams.set('name', size);
  }
  return parsed.toString();
}

function normalizeAvatarUrl(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== 'https:') return undefined;
  if (parsed.hostname === 'pbs.twimg.com') return parsed.toString();
  if (
    parsed.hostname === 'abs.twimg.com' &&
    parsed.pathname.startsWith('/sticky/default_profile_images/')
  ) {
    return parsed.toString();
  }
  return undefined;
}

function resolveImgSrc(img: HTMLImageElement | null | undefined): string {
  if (!img) return '';
  return img.currentSrc || img.getAttribute('src') || img.src || '';
}

function isInsideQuotedBox(element: Element, article: Element): boolean {
  for (let node: Element | null = element; node && node !== article; node = node.parentElement) {
    if (node.tagName === 'ARTICLE') return true;
    if (node.matches('[data-slot="embedded-tweet-frame"]')) return true;
    if (node.matches(QUOTE_CARD_SELECTOR) && node.querySelector(tweetSelectors.statusLink)) {
      return true;
    }
  }
  return false;
}

function isVisuallyHidden(el: Element): boolean {
  if (el.hasAttribute('hidden')) return true;
  if (typeof getComputedStyle !== 'function') return false;
  const style = getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return true;
  }
  if (style.fontSize) {
    const fs = Number.parseFloat(style.fontSize);
    if (Number.isFinite(fs) && fs < 1) return true;
  }
  if (
    style.position === 'absolute' &&
    el.getClientRects().length > 0 &&
    el.getBoundingClientRect().width <= 1
  ) {
    return true;
  }
  return false;
}

function pushTextWithAccent(
  runs: RichInlineRun[],
  text: string,
  style: { bold?: boolean; italic?: boolean; accent?: boolean },
): void {
  if (!text) return;
  const parts = text.split('\n');
  parts.forEach((segment, idx) => {
    if (idx > 0) runs.push({ kind: 'newline' });
    if (!segment) return;
    if (style.accent) {
      runs.push({
        kind: 'text',
        text: segment,
        ...(style.bold ? { bold: true } : {}),
        ...(style.italic ? { italic: true } : {}),
        accent: true,
      });
      return;
    }
    let last = 0;
    ACCENT_TOKEN_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = ACCENT_TOKEN_RE.exec(segment)) !== null) {
      if (match.index > last) {
        runs.push({
          kind: 'text',
          text: segment.slice(last, match.index),
          ...(style.bold ? { bold: true } : {}),
          ...(style.italic ? { italic: true } : {}),
        });
      }
      runs.push({
        kind: 'text',
        text: match[0],
        ...(style.bold ? { bold: true } : {}),
        ...(style.italic ? { italic: true } : {}),
        accent: true,
      });
      last = match.index + match[0].length;
    }
    if (last < segment.length) {
      runs.push({
        kind: 'text',
        text: segment.slice(last),
        ...(style.bold ? { bold: true } : {}),
        ...(style.italic ? { italic: true } : {}),
      });
    }
  });
}

function compactRuns(rawRuns: RichInlineRun[]): RichInlineRun[] {
  const out: RichInlineRun[] = [];
  let consecutiveNewlines = 0;
  for (const run of rawRuns) {
    if (run.kind === 'newline') {
      if (out.length === 0) continue;
      // 换行前的行尾空格去掉，避免行尾留多余空白
      const prev = out[out.length - 1];
      if (prev?.kind === 'text') {
        prev.text = prev.text.trimEnd();
        if (!prev.text) out.pop();
      }
      if (out.length === 0) continue;
      if (consecutiveNewlines < 2) {
        out.push(run);
        consecutiveNewlines += 1;
      }
      continue;
    }
    if (run.kind === 'text') {
      let normalized = run.text.replace(/\r/g, '').replace(/[ \t]+/g, ' ');
      if (!normalized) continue;
      const atLineStart = out.length === 0 || out[out.length - 1]?.kind === 'newline';
      if (atLineStart) {
        normalized = normalized.trimStart();
        if (!normalized) continue;
      }
      consecutiveNewlines = 0;
      const prev = out[out.length - 1];
      if (
        prev &&
        prev.kind === 'text' &&
        Boolean(prev.bold) === Boolean(run.bold) &&
        Boolean(prev.italic) === Boolean(run.italic) &&
        Boolean(prev.accent) === Boolean(run.accent)
      ) {
        prev.text += normalized;
      } else {
        out.push({ ...run, text: normalized });
      }
      continue;
    }
    consecutiveNewlines = 0;
    out.push(run);
  }
  while (out.length > 0) {
    const last = out[out.length - 1]!;
    if (last.kind === 'newline') {
      out.pop();
    } else if (last.kind === 'text' && !last.text.trim()) {
      out.pop();
    } else {
      if (last.kind === 'text') last.text = last.text.trimEnd();
      break;
    }
  }
  return out;
}

/** 将纯文本（如 GraphQL note_tweet）转成带换行与 @/#/链接高亮的 RichInlineRun[]。 */
export function textToInlineRuns(text: string): RichInlineRun[] {
  const runs: RichInlineRun[] = [];
  pushTextWithAccent(runs, text.replace(/\r\n?/g, '\n'), {});
  return compactRuns(runs);
}

export function runsToPlainText(runs: readonly RichInlineRun[]): string {
  return runs
    .map((run) => {
      if (run.kind === 'newline') return '\n';
      if (run.kind === 'emoji') return run.alt;
      return run.text;
    })
    .join('')
    .trim();
}

function stripTrailingTco(runs: RichInlineRun[]): RichInlineRun[] {
  const copy = runs.map((run) => (run.kind === 'text' ? { ...run } : run));
  while (copy.length > 0) {
    const last = copy[copy.length - 1]!;
    if (last.kind === 'newline') {
      copy.pop();
      continue;
    }
    if (last.kind === 'text') {
      const stripped = last.text.replace(/(?:\s*https?:\/\/t\.co\/\w+)+\s*$/iu, '');
      if (stripped !== last.text) {
        if (stripped.trim()) {
          last.text = stripped.trimEnd();
          break;
        }
        copy.pop();
        continue;
      }
    }
    break;
  }
  return compactRuns(copy);
}

function isBoldElement(el: Element): boolean {
  if (el.tagName === 'STRONG' || el.tagName === 'B') return true;
  if (typeof getComputedStyle === 'function') {
    const fw = getComputedStyle(el).fontWeight;
    if (fw === 'bold' || fw === 'bolder') return true;
    const num = Number.parseInt(fw, 10);
    if (Number.isFinite(num) && num >= 600) return true;
  }
  const cls = el.getAttribute('class') ?? '';
  return /\bfont-(?:bold|semibold|extrabold)\b/.test(cls);
}

function isItalicElement(el: Element): boolean {
  if (el.tagName === 'EM' || el.tagName === 'I') return true;
  if (typeof getComputedStyle === 'function' && getComputedStyle(el).fontStyle === 'italic') {
    return true;
  }
  return /\bitalic\b/.test(el.getAttribute('class') ?? '');
}

function extractRunsFromElement(root: Element): RichInlineRun[] {
  const runs: RichInlineRun[] = [];

  const walk = (node: Node, style: { bold?: boolean; italic?: boolean; accent?: boolean }) => {
    if (node.nodeType === Node.TEXT_NODE) {
      pushTextWithAccent(runs, node.nodeValue ?? '', style);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (el !== root && isVisuallyHidden(el)) return;
    if (el.tagName === 'BR') {
      runs.push({ kind: 'newline' });
      return;
    }
    if (el.tagName === 'IMG') {
      const alt = el.getAttribute('alt') ?? '';
      if (!alt) return;
      const pngUrl = toTwemojiPngUrl(resolveImgSrc(el as HTMLImageElement));
      runs.push(pngUrl ? { kind: 'emoji', alt, url: pngUrl } : { kind: 'emoji', alt });
      return;
    }
    const nextStyle = {
      bold: style.bold || (el !== root && isBoldElement(el)),
      italic: style.italic || (el !== root && isItalicElement(el)),
      accent: style.accent || el.tagName === 'A',
    };
    const isBlock =
      el !== root && (el.tagName === 'DIV' || el.tagName === 'P' || el.tagName === 'LI');
    if (isBlock && runs.length > 0 && runs[runs.length - 1]?.kind !== 'newline') {
      runs.push({ kind: 'newline' });
    }
    for (const child of el.childNodes) {
      walk(child, nextStyle);
    }
    if (isBlock && runs.length > 0 && runs[runs.length - 1]?.kind !== 'newline') {
      runs.push({ kind: 'newline' });
    }
  };

  walk(root, {});
  return compactRuns(runs);
}

function detectVerifiedKind(article: Element): VerifiedKind | undefined {
  const area = findTweetAuthorArea(article);
  if (!area) return undefined;
  const badge = area.querySelector(tweetSelectors.verifiedBadge);
  if (!badge) return undefined;
  const label = (badge.getAttribute('aria-label') ?? '').toLowerCase();
  const markup = badge.outerHTML.toLowerCase();
  if (
    label.includes('business') ||
    label.includes('企业') ||
    markup.includes('verified-business') ||
    markup.includes('lineargradient') ||
    markup.includes('#e8a800') ||
    markup.includes('#f4af00') ||
    markup.includes('rgb(232') ||
    markup.includes('rgb(244')
  ) {
    return 'gold';
  }
  if (
    label.includes('government') ||
    label.includes('政府') ||
    markup.includes('verified-government') ||
    markup.includes('#829aab') ||
    markup.includes('rgb(130')
  ) {
    return 'gray';
  }
  return 'blue';
}

function detectTruncated(article: Element): boolean {
  for (const node of article.querySelectorAll(
    '[data-testid="tweet-text-show-more-link"], button, a',
  )) {
    if (isInsideQuotedBox(node, article)) continue;
    if (node.matches('[data-testid="tweet-text-show-more-link"]')) return true;
    if (SHOW_MORE_RE.test((node.textContent ?? '').trim())) return true;
  }
  return false;
}

function extractMediaList(root: Element, ownOnly: (el: Element) => boolean): RichTweetMedia[] {
  const nodes = [
    ...root.querySelectorAll(
      '[data-testid="tweetPhoto"] img, [data-engagement-action="media"] img, a[href*="/photo/"] img, img[src*="pbs.twimg.com/media/"], img[src*="video_thumb"], video[poster]',
    ),
  ];
  const seen = new Set<string>();
  const items: RichTweetMedia[] = [];
  for (const node of nodes) {
    if (!ownOnly(node)) continue;
    if (node.closest('[data-testid="card.wrapper"]')) continue;
    const isVideo =
      node.tagName === 'VIDEO' ||
      /video_thumb/.test(node.getAttribute('src') ?? '') ||
      Boolean(node.closest('[data-testid="videoPlayer"], [data-testid="videoComponent"]'));
    const rawUrl =
      node.tagName === 'VIDEO'
        ? node.getAttribute('poster')
        : resolveImgSrc(node as HTMLImageElement);
    if (!rawUrl || rawUrl.includes('/card_img/')) continue;
    const url = normalizeCardMediaUrl(rawUrl, 'medium');
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const rawAlt = (node.getAttribute('alt') ?? '').trim();
    const alt = rawAlt && !GENERIC_MEDIA_ALT_RE.test(rawAlt) ? rawAlt : undefined;
    items.push({ url, ...(isVideo ? { isVideo: true } : {}), ...(alt ? { alt } : {}) });
    if (items.length >= 4) break;
  }
  return items;
}

function domainOfLine(line: string): string {
  return LINK_DOMAIN_RE.exec(line)?.[1] ?? '';
}

function extractLinkCard(
  article: Element,
  ownOnly: (el: Element) => boolean,
): RichLinkCard | undefined {
  const cardImg = [...article.querySelectorAll<HTMLImageElement>('img[src*="/card_img/"]')].find(
    ownOnly,
  );
  const card =
    [...article.querySelectorAll('[data-testid="card.wrapper"]')].find(ownOnly) ??
    cardImg?.closest('a') ??
    null;
  if (!card) return undefined;

  const lines = (card.textContent ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const fromEl = [...article.querySelectorAll('a, div, span')].find(
    (node) =>
      ownOnly(node) &&
      !card.contains(node) &&
      node.childElementCount === 0 &&
      /^(?:from|来自|來自)\s+\S+$/i.test((node.textContent ?? '').trim()),
  );
  const domain =
    lines.map(domainOfLine).find(Boolean) || domainOfLine((fromEl?.textContent ?? '').trim()) || '';
  const textLines = lines.filter((line) => !domainOfLine(line));
  const rawImg = resolveImgSrc(
    card.querySelector<HTMLImageElement>('img[src*="/card_img/"]') ??
      card.querySelector<HTMLImageElement>('img'),
  );
  const imageUrl = normalizeCardMediaUrl(rawImg, 'medium');
  if (!domain && !imageUrl) return undefined;
  return {
    domain: domain.replace(/^www\./i, ''),
    ...(textLines[0] ? { title: textLines[0] } : {}),
    ...(textLines.length > 1 ? { description: textLines.slice(1).join(' ') } : {}),
    ...(imageUrl ? { imageUrl } : {}),
  };
}

function findQuoteContainer(article: Element): Element | null {
  const mainName = findTweetAuthorArea(article);
  const actionGroup = findTweetActionGroup(article);
  for (const box of article.querySelectorAll(`${QUOTE_CARD_SELECTOR}, article`)) {
    if (box === article) continue;
    if (mainName && box.contains(mainName)) continue;
    if (actionGroup && box.contains(actionGroup)) continue;
    if (box.closest('[data-testid="card.wrapper"]')) continue;
    const hasQuoteSignal =
      Boolean(box.querySelector(tweetSelectors.statusLink)) ||
      Boolean(box.querySelector('[data-testid="User-Name"], [data-testid="tweetText"]')) ||
      [...box.querySelectorAll('span')].some((s) =>
        /^@[a-z0-9_]{1,15}$/i.test(s.textContent?.trim() ?? ''),
      );
    if (hasQuoteSignal) return box;
  }
  return null;
}

function extractQuotedTweet(box: Element): RichQuotedTweet | undefined {
  const statusAnchor = box.querySelector<HTMLAnchorElement>(tweetSelectors.statusLink);
  const postId = statusAnchor
    ? POST_ID_RE.exec(statusAnchor.getAttribute('href') ?? '')?.[1]
    : undefined;

  const spans = [...box.querySelectorAll('span')]
    .map((s) => (s.textContent ?? '').trim())
    .filter(Boolean);
  const atSpan = spans.find((s) => /^@[a-z0-9_]{1,15}$/i.test(s));
  const handleFromLink = statusAnchor
    ? extractHandleFromPath(statusAnchor.getAttribute('href') ?? '')
    : null;
  const handle = (atSpan ? atSpan.slice(1) : handleFromLink)?.toLowerCase();
  if (!handle) return undefined;

  const displayName = spans.find(
    (s) => !s.startsWith('@') && s !== '·' && !SHORT_DATE_LINE_RE.test(s),
  );
  const avatarImg = box.querySelector<HTMLImageElement>(
    'img[src*="profile_images"], img[src*="default_profile_images"]',
  );
  const avatarUrl = normalizeAvatarUrl(resolveImgSrc(avatarImg));
  const timeEl = box.querySelector('time[datetime]');
  const parsedTime = timeEl ? Date.parse(timeEl.getAttribute('datetime') ?? '') : Number.NaN;
  const createdAt = Number.isFinite(parsedTime) ? parsedTime : snowflakeTimeOf(postId);

  const textEls = [...box.querySelectorAll(tweetSelectors.text)];
  let text = '';
  if (textEls.length > 0) {
    text = textEls
      .map((el) => runsToPlainText(extractRunsFromElement(el)))
      .filter(Boolean)
      .join('\n');
  } else {
    const rawLines = (box.textContent ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const startIdx = atSpan ? rawLines.indexOf(atSpan) + 1 : 0;
    let cursor = startIdx;
    while (
      cursor < rawLines.length &&
      (rawLines[cursor] === '·' || SHORT_DATE_LINE_RE.test(rawLines[cursor]!))
    ) {
      cursor += 1;
    }
    text = rawLines.slice(cursor).join('\n');
  }
  const media = extractMediaList(box, () => true);
  if (!text && media.length === 0) return undefined;

  return {
    ...(postId ? { postId } : {}),
    handle,
    ...(displayName ? { displayName } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(createdAt !== undefined ? { createdAt } : {}),
    text,
    media,
  };
}

function parseCompactCount(raw: string): number | undefined {
  const cleaned = raw.replace(/,/g, '').trim();
  const match = /^(\d+(?:\.\d+)?)\s*([kmb]|万|億|亿)?$/i.exec(cleaned);
  if (!match) return undefined;
  const num = Number.parseFloat(match[1]!);
  if (!Number.isFinite(num) || num < 0) return undefined;
  const unit = (match[2] ?? '').toLowerCase();
  const mult =
    unit === 'k'
      ? 1_000
      : unit === 'm'
        ? 1_000_000
        : unit === 'b'
          ? 1_000_000_000
          : unit === '万'
            ? 10_000
            : unit === '亿' || unit === '億'
              ? 100_000_000
              : 1;
  return Math.round(num * mult);
}

/** 从动作栏 `aria-label` 与计数节点解析互动数作为 GraphQL 缺失时的 DOM 兜底。 */
export function parseDomMetrics(article: Element): RichTweetMetrics {
  const group = findTweetActionGroup(article);
  if (!group) return {};
  const metrics: RichTweetMetrics = {};

  const labels = [
    group.getAttribute('aria-label') ?? '',
    ...[...group.querySelectorAll('[aria-label]')]
      .filter(
        (node) =>
          !node.closest(
            '[data-fs-views], [data-fs-action], .fs-views, .fs-velocity, .fs-insight-trigger',
          ),
      )
      .map((node) => (node.getAttribute('aria-label') ?? '').split(/[。.]/)[0] ?? ''),
  ];

  const patterns: Array<[keyof RichTweetMetrics, RegExp]> = [
    ['replies', /(\d[\d,.]*(?:\s*[kmb万亿億])?)\s*(?:repl(?:y|ies)|条?回复|則回覆)/i],
    [
      'retweets',
      /(\d[\d,.]*(?:\s*[kmb万亿億])?)\s*(?:repost(?:s)?|retweet(?:s)?|次?转帖|次?转发|次?轉發)/i,
    ],
    ['likes', /(\d[\d,.]*(?:\s*[kmb万亿億])?)\s*(?:like(?:s)?|次?点赞|次?喜欢|個喜歡|个喜欢)/i],
    [
      'bookmarks',
      /(\d[\d,.]*(?:\s*[kmb万亿億])?)\s*(?:bookmark(?:s)?|次?(?:加入)?[书書][签籤]|次?收藏|個書籤)/i,
    ],
    [
      'views',
      /(\d[\d,.]*(?:\s*[kmb万亿億])?)\s*(?:view(?:s)?|次?曝光|次?观看|次?查看|次?浏览|次?觀看|次?瀏覽|件の?表示|表示回数)/i,
    ],
  ];

  for (const label of labels) {
    if (!label) continue;
    for (const [key, regex] of patterns) {
      if (metrics[key] !== undefined) continue;
      const m = regex.exec(label);
      if (m?.[1]) {
        const value = parseCompactCount(m[1]);
        if (value !== undefined) metrics[key] = value;
      }
    }
  }

  // 兜底：新版 analytics 链接、2026-12 x-web data-engagement-action="generic" 或裸露曝光按钮内可见数字
  if (metrics.views === undefined) {
    const analytics = group.querySelector('a[href*="/analytics"]');
    const genericView = group.querySelector(
      '[data-engagement-action="generic"] button[aria-label*="view" i], [data-engagement-action="generic"] button[aria-label*="曝光"], [data-engagement-action="generic"] button[aria-label*="查看"], [data-engagement-action="generic"] button[aria-label*="观看"], [data-engagement-action="generic"] button[aria-label*="觀看"], [data-engagement-action="generic"] button[aria-label*="浏览"], [data-engagement-action="generic"] button[aria-label*="瀏覽"], [data-engagement-action="generic"] button[aria-label*="表示回数"], button[aria-label*="曝光"]',
    );
    const numText =
      analytics?.textContent?.trim() ??
      genericView?.querySelector('.x-animated-count-visual')?.textContent?.trim() ??
      genericView?.textContent?.trim();
    if (numText) {
      const value = parseCompactCount(numText);
      if (value !== undefined) metrics.views = value;
    }
  }

  return metrics;
}

/** 提取用于推文精美卡片的完整 DOM 快照；找不到作者 handle 时返回 null。 */
export function extractRichTweet(article: Element): RichTweetSnapshot | null {
  const base = extractFeedItem(article);
  if (!base) return null;

  const postId = base.postId;
  const quoteBox = findQuoteContainer(article);
  const ownOnly = (node: Element): boolean =>
    (!quoteBox || !quoteBox.contains(node)) && !isInsideQuotedBox(node, article);

  const textElements = findTweetOwnTextElements(article, postId).filter(ownOnly);
  const rawRuns: RichInlineRun[] = [];
  textElements.forEach((el, idx) => {
    if (idx > 0 && rawRuns.length > 0 && rawRuns[rawRuns.length - 1]?.kind !== 'newline') {
      rawRuns.push({ kind: 'newline' });
    }
    rawRuns.push(...extractRunsFromElement(el));
  });

  const media = extractMediaList(article, ownOnly);
  const quote = quoteBox ? extractQuotedTweet(quoteBox) : undefined;
  const linkCard = media.length === 0 ? extractLinkCard(article, ownOnly) : undefined;
  const cleanedRuns =
    media.length > 0 || quote || linkCard
      ? stripTrailingTco(compactRuns(rawRuns))
      : compactRuns(rawRuns);
  const plainText = runsToPlainText(cleanedRuns);

  const avatarUrl = normalizeAvatarUrl(resolveImgSrc(findTweetAvatarImg(article)));
  const verifiedKind = detectVerifiedKind(article);
  const createdAt = extractTweetTime(article) ?? snowflakeTimeOf(postId);
  const isTruncated = detectTruncated(article);
  const metrics = parseDomMetrics(article);

  return {
    ...(postId ? { postId } : {}),
    handle: base.author.handle,
    ...(base.author.displayName ? { displayName: base.author.displayName } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(verifiedKind ? { verifiedKind } : {}),
    ...(createdAt !== undefined ? { createdAt } : {}),
    runs: cleanedRuns,
    plainText,
    isTruncated,
    media,
    ...(linkCard ? { linkCard } : {}),
    ...(quote ? { quote } : {}),
    metrics,
  };
}
