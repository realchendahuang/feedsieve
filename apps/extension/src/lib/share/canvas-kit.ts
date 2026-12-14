/**
 * 分享图共用的 Canvas 工具：字体栈、折行、圆角矩形、头像/媒体跨域读取与 PNG 导出。
 *
 * AI 味报告卡（ai-check/share-card）、主页洞察卡（insight/share-card）与推文卡片
 * （share/tweet-card）共用这一套，跨域缓存重试、字符簇切分与中文避头尾都在这里统一处理。
 */
import type { RichInlineRun } from '@feedsieve/x-adapter';

/** 中英文及彩色 Emoji 都要能排：对齐 Tone UI 现代双语字体栈，回退各平台自带中文字体与 Emoji 字体。 */
export const CARD_FONT =
  '"InterVariable", "Inter", "MiSans VF", "MiSans", "HarmonyOS Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, -apple-system, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"';

/** 不能出现在行首的标点：断到它们前面时，把上一行最后一个字一起带下来。 */
const NO_LINE_START = /^[,.;:!?，。、；：？！）」』】》〉…—”’%]+$/;

/** 拉丁字母、数字与西文标点：整词不拆，避免把 time 断成 t / ime。 */
const LATIN = /^[A-Za-z0-9@#_'"()[\]{}<>.,:;!?/\\&%$+=*~`^|-]$/;

const IMAGE_FETCH_TIMEOUT_MS = 6_000;

let cachedSegmenter: Intl.Segmenter | null | undefined;

/** 按用户感知字符簇切分（保证 ZWJ 组合 Emoji 如 👨‍👩‍👧‍👦、🇨🇳 不被拆散）。 */
export function segmentGraphemes(text: string): string[] {
  if (!text) return [];
  if (cachedSegmenter === undefined) {
    cachedSegmenter =
      typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
        ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
        : null;
  }
  if (!cachedSegmenter) return Array.from(text);
  const out: string[] = [];
  for (const part of cachedSegmenter.segment(text)) out.push(part.segment);
  return out;
}

/**
 * 切成折行单位：西文按词（空格并进前一个词），中日韩与 Emoji 按字符簇。
 * 空格跟着前一个词走，换行时被丢掉，不会在行首留空。
 */
function tokenize(text: string): string[] {
  const tokens: string[] = [];
  let word = '';
  for (const ch of segmentGraphemes(text)) {
    if (LATIN.test(ch)) {
      word += ch;
    } else if (ch === ' ') {
      tokens.push(word ? `${word} ` : ' ');
      word = '';
    } else {
      if (word) {
        tokens.push(word);
        word = '';
      }
      tokens.push(ch);
    }
  }
  if (word) tokens.push(word);
  return tokens;
}

/**
 * 用指定字体量文本宽度，量完把 ctx.font 还原成原来的值。
 *
 * 分享图里同一块经常混排不同字号（名字 54px、@handle 32px、量级徽章 26px），
 * 直接改 ctx.font 再 measureText 很容易拿错字号量——2026-11 主页洞察卡的
 * 「人气」徽章就是这样压到 @handle 尾巴上的。量谁就传谁的 font。
 */
export function measureTextWithFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: string,
): number {
  const previous = ctx.font;
  ctx.font = font;
  const width = ctx.measureText(text).width;
  ctx.font = previous;
  return width;
}

/** 折行：西文按词、中文按字；中文标点不落行首；最多 maxLines 行，超出加省略号。 */
export function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  width: number,
  maxLines: number,
): string[] {
  const lines: string[] = [];
  let line: string[] = [];
  for (const token of tokenize(text)) {
    if (ctx.measureText(line.join('') + token).width > width && line.length > 0) {
      // 中文标点不能落在行首：把它前面那个单位也挤到下一行
      if (NO_LINE_START.test(token) && line.length > 1) {
        const carry = line.pop()!;
        lines.push(line.join(''));
        line = [carry, token];
      } else {
        lines.push(line.join(''));
        line = [token.trimStart()];
      }
      if (lines.length === maxLines) break;
    } else {
      line.push(token);
    }
  }
  if (lines.length < maxLines && line.length > 0) lines.push(line.join(''));
  else if (lines.length === maxLines && line.length > 0) {
    const chars = segmentGraphemes(lines[maxLines - 1]!);
    lines[maxLines - 1] = `${chars.slice(0, -1).join('')}…`;
  }
  return lines;
}

export type RichLineSegment =
  | {
      kind: 'text';
      text: string;
      font: string;
      accent?: boolean;
      width: number;
    }
  | {
      kind: 'emoji';
      alt: string;
      url?: string;
      font: string;
      width: number;
    };

export interface RichWrappedLine {
  segments: RichLineSegment[];
  isEmpty: boolean;
}

export interface WrapRichOptions {
  maxWidth: number;
  maxLines: number;
  fontSize: number;
  fontFamily?: string;
  baseWeight?: number;
  boldWeight?: number;
}

function richFont(
  size: number,
  family: string,
  baseWeight: number,
  boldWeight: number,
  bold?: boolean,
  italic?: boolean,
): string {
  const weight = bold ? boldWeight : baseWeight;
  return `${italic ? 'italic ' : ''}${weight} ${size}px ${family}`;
}

interface RichAtom {
  kind: 'text' | 'emoji';
  text: string;
  url?: string;
  font: string;
  accent?: boolean;
  width: number;
  noLineStart: boolean;
}

function mergeLineSegments(atoms: RichAtom[]): RichLineSegment[] {
  const out: RichLineSegment[] = [];
  for (const atom of atoms) {
    if (atom.kind === 'emoji') {
      out.push({
        kind: 'emoji',
        alt: atom.text,
        ...(atom.url ? { url: atom.url } : {}),
        font: atom.font,
        width: atom.width,
      });
      continue;
    }
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.kind === 'text' &&
      prev.font === atom.font &&
      Boolean(prev.accent) === Boolean(atom.accent)
    ) {
      prev.text += atom.text;
      prev.width += atom.width;
    } else {
      out.push({
        kind: 'text',
        text: atom.text,
        font: atom.font,
        ...(atom.accent ? { accent: true } : {}),
        width: atom.width,
      });
    }
  }
  // 去掉行尾纯空白宽度，视觉更齐
  const last = out[out.length - 1];
  if (last?.kind === 'text') {
    const trimmed = last.text.trimEnd();
    if (!trimmed) {
      out.pop();
    } else if (trimmed !== last.text) {
      last.text = trimmed;
    }
  }
  return out;
}

function breakOversizedToken(
  ctx: CanvasRenderingContext2D,
  token: string,
  font: string,
  maxWidth: number,
): string[] {
  const parts: string[] = [];
  let chunk = '';
  for (const ch of segmentGraphemes(token)) {
    const candidate = chunk + ch;
    if (chunk && measureTextWithFont(ctx, candidate, font) > maxWidth) {
      parts.push(chunk);
      chunk = ch;
    } else {
      chunk = candidate;
    }
  }
  if (chunk) parts.push(chunk);
  return parts;
}

/**
 * 富文本多段折行：保留 `\n` 换行与空行、支持粗/斜/蓝链/内联 Twemoji、
 * 中文避头尾标点、超长 URL 按字断行、以及 `maxLines` 末尾省略号截断。
 */
export function wrapRichParagraphs(
  ctx: CanvasRenderingContext2D,
  runs: readonly RichInlineRun[],
  options: WrapRichOptions,
): { lines: RichWrappedLine[]; truncated: boolean } {
  const family = options.fontFamily ?? CARD_FONT;
  const baseWeight = options.baseWeight ?? 400;
  const boldWeight = options.boldWeight ?? 700;
  const emojiWidth = Math.round(options.fontSize * 1.08);

  // 先按 newline 切成段落（保留空段，空段渲染为半行呼吸间距）
  const paragraphs: RichInlineRun[][] = [[]];
  for (const run of runs) {
    if (run.kind === 'newline') {
      paragraphs.push([]);
    } else {
      paragraphs[paragraphs.length - 1]!.push(run);
    }
  }

  const lines: RichWrappedLine[] = [];
  let truncated = false;

  const pushWrappedParagraph = (para: RichInlineRun[]): boolean => {
    if (para.length === 0) {
      if (lines.length === 0) return true;
      if (lines.length >= options.maxLines) {
        truncated = true;
        return false;
      }
      lines.push({ segments: [], isEmpty: true });
      return true;
    }

    const atoms: RichAtom[] = [];
    for (const run of para) {
      if (run.kind === 'emoji') {
        const font = richFont(options.fontSize, family, baseWeight, boldWeight);
        atoms.push({
          kind: 'emoji',
          text: run.alt,
          ...(run.url ? { url: run.url } : {}),
          font,
          width: emojiWidth,
          noLineStart: false,
        });
        continue;
      }
      if (run.kind !== 'text') continue;
      const font = richFont(options.fontSize, family, baseWeight, boldWeight, run.bold, run.italic);
      for (const token of tokenize(run.text)) {
        const width = measureTextWithFont(ctx, token, font);
        if (width > options.maxWidth) {
          for (const piece of breakOversizedToken(ctx, token, font, options.maxWidth)) {
            atoms.push({
              kind: 'text',
              text: piece,
              font,
              ...(run.accent ? { accent: true } : {}),
              width: measureTextWithFont(ctx, piece, font),
              noLineStart: NO_LINE_START.test(piece),
            });
          }
        } else {
          atoms.push({
            kind: 'text',
            text: token,
            font,
            ...(run.accent ? { accent: true } : {}),
            width,
            noLineStart: NO_LINE_START.test(token),
          });
        }
      }
    }

    let current: RichAtom[] = [];
    let currentWidth = 0;

    for (let i = 0; i < atoms.length; i += 1) {
      const atom = atoms[i]!;
      if (current.length === 0 && atom.kind === 'text' && !atom.text.trim()) {
        continue;
      }
      if (currentWidth + atom.width > options.maxWidth && current.length > 0) {
        if (atom.noLineStart && current.length > 1) {
          const carry = current.pop()!;
          lines.push({ segments: mergeLineSegments(current), isEmpty: false });
          current = [carry, atom];
          currentWidth = carry.width + atom.width;
        } else {
          lines.push({ segments: mergeLineSegments(current), isEmpty: false });
          if (atom.kind === 'text') {
            const trimmed = atom.text.trimStart();
            if (trimmed) {
              const w =
                trimmed === atom.text ? atom.width : measureTextWithFont(ctx, trimmed, atom.font);
              current = [{ ...atom, text: trimmed, width: w }];
              currentWidth = w;
            } else {
              current = [];
              currentWidth = 0;
            }
          } else {
            current = [atom];
            currentWidth = atom.width;
          }
        }
        if (lines.length >= options.maxLines) {
          if (current.length > 0 || i < atoms.length - 1) {
            truncated = true;
            appendEllipsisToLastLine(ctx, lines, options.maxWidth);
          }
          return false;
        }
      } else {
        current.push(atom);
        currentWidth += atom.width;
      }
    }

    if (current.length > 0) {
      if (lines.length >= options.maxLines) {
        truncated = true;
        appendEllipsisToLastLine(ctx, lines, options.maxWidth);
        return false;
      }
      lines.push({ segments: mergeLineSegments(current), isEmpty: false });
    }
    return true;
  };

  for (let p = 0; p < paragraphs.length; p += 1) {
    if (!pushWrappedParagraph(paragraphs[p]!)) {
      if (p < paragraphs.length - 1) truncated = true;
      break;
    }
  }

  while (lines.length > 0 && lines[lines.length - 1]!.isEmpty) lines.pop();
  return { lines, truncated };
}

function appendEllipsisToLastLine(
  ctx: CanvasRenderingContext2D,
  lines: RichWrappedLine[],
  maxWidth: number,
): void {
  const lastLine = lines[lines.length - 1];
  if (!lastLine || lastLine.isEmpty || lastLine.segments.length === 0) return;
  const lastSeg = lastLine.segments[lastLine.segments.length - 1]!;
  if (lastSeg.kind === 'emoji') {
    lastLine.segments.push({
      kind: 'text',
      text: '…',
      font: lastSeg.font,
      width: measureTextWithFont(ctx, '…', lastSeg.font),
    });
    return;
  }
  const chars = segmentGraphemes(lastSeg.text);
  const usedBefore = lastLine.segments.slice(0, -1).reduce((sum, s) => sum + s.width, 0);
  while (chars.length > 0) {
    const candidate = `${chars.join('')}…`;
    const w = measureTextWithFont(ctx, candidate, lastSeg.font);
    if (usedBefore + w <= maxWidth || chars.length === 1) {
      lastSeg.text = candidate;
      lastSeg.width = w;
      return;
    }
    chars.pop();
  }
  lastSeg.text = '…';
  lastSeg.width = measureTextWithFont(ctx, '…', lastSeg.font);
}

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/** 仅允许 X 官方静态图床（头像、配图、视频封面、卡片图、Twemoji），不向任意外站发请求。 */
export function isAllowedTwimgUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.hostname === 'pbs.twimg.com') return true;
  if (
    parsed.hostname === 'abs.twimg.com' &&
    (parsed.pathname.startsWith('/sticky/default_profile_images/') ||
      parsed.pathname.startsWith('/emoji/'))
  ) {
    return true;
  }
  if (parsed.hostname === 'abs-0.twimg.com' && parsed.pathname.startsWith('/emoji/')) {
    return true;
  }
  return false;
}

/**
 * 跨域无污染位图读取：
 * X 页面自身渲染 <img> 不带 crossorigin，可能留下无 CORS 头的缓存副本；
 * 先尝试 force-cache 省流量，失败后立刻改用 reload 绕过旧缓存重拉带 CORS 头的副本。
 */
export async function loadCorsImage(
  url: string | null | undefined,
  options?: { timeoutMs?: number },
): Promise<ImageBitmap | null> {
  if (!url || !isAllowedTwimgUrl(url)) return null;
  const timeoutMs = options?.timeoutMs ?? IMAGE_FETCH_TIMEOUT_MS;
  for (const cache of ['force-cache', 'reload'] as const) {
    try {
      const init: RequestInit = {
        mode: 'cors',
        credentials: 'omit',
        cache,
        ...(typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? { signal: AbortSignal.timeout(timeoutMs) }
          : {}),
      };
      const response = await fetch(url, init);
      if (!response.ok) continue;
      const blob = await response.blob();
      if (!blob.size) continue;
      if (typeof createImageBitmap === 'function') {
        return await createImageBitmap(blob);
      }
      return null;
    } catch {
      // 首次命中无 CORS 头缓存或瞬时失败时，下一轮用 reload 重试
    }
  }
  return null;
}

/**
 * X 头像 → 位图。pbs.twimg.com / abs.twimg.com 允许跨域读取（不带 cookie 也能取），
 * 顺手把 `_normal` 之类的小图换成 400×400，省得放大发虚。读不到就返回 null，由调用方画首字母。
 */
export async function loadAvatar(url: string | null | undefined): Promise<ImageBitmap | null> {
  if (!url || !isAllowedTwimgUrl(url)) return null;
  const large = url.replace(/_(normal|bigger|mini|x96|200x200)(\.[a-z]+)(\?.*)?$/i, '_400x400$2');
  return loadCorsImage(large);
}

/** 居中裁切绘制圆角图片（类似 CSS object-fit: cover），避免拉变形。 */
export function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource & { width: number; height: number },
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const iw = image.width;
  const ih = image.height;
  if (!iw || !ih || !w || !h) return;
  const scale = Math.max(w / iw, h / ih);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (iw - sw) / 2;
  const sy = (ih - sh) / 2;
  ctx.save();
  roundRect(ctx, x, y, w, h, radius);
  ctx.clip();
  ctx.drawImage(image, sx, sy, sw, sh, x, y, w, h);
  ctx.restore();
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('toBlob failed'))),
      'image/png',
    ),
  );
}

/** 画一个圆形头像；没有位图就画首字母。描边用调用方给的颜色。 */
export function drawAvatar(
  ctx: CanvasRenderingContext2D,
  avatar: CanvasImageSource | null,
  x: number,
  y: number,
  size: number,
  initial: string,
  ring?: string,
): void {
  const cx = x + size / 2;
  const cy = y + size / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (avatar) {
    ctx.drawImage(avatar, x, y, size, size);
  } else {
    ctx.fillStyle = '#1f2430';
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(size * 0.45)}px ${CARD_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(initial, cx, cy + size * 0.16);
    ctx.textAlign = 'left';
  }
  ctx.restore();
  if (!ring) return;
  ctx.strokeStyle = ring;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, size / 2 + 7, 0, Math.PI * 2);
  ctx.stroke();
}
