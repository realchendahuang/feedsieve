/**
 * 4 合 1 分享卡片共享 Canvas 声明式基础内核与高 K 因子 PLG 页脚引擎。
 *
 * 服务于扩展内全部 4 套离线 Canvas 分享卡：
 * - 推文精美卡片图（`share/tweet-card.ts`）
 * - 365 天足迹 & 创作战报卡（`studio/studio-share-card.ts`）
 * - AI 味检测报告卡（`ai-check/share-card.ts`）
 * - 主页洞察分享卡（`insight/share-card.ts`）
 *
 * 统一封装高清 HiDPI 画布创建与导出、渐进色/光晕/网格/微噪点衬底、
 * 圆角描边卡片、抗锯齿圆形头像、中英混排折行截断、以及遵循隐私红线的 PLG 品牌页脚。
 */
import type { UiLanguage } from '../platform/i18n';
import {
  CARD_FONT,
  canvasToBlob,
  measureTextWithFont,
  roundRect,
  segmentGraphemes,
  wrapText,
} from './canvas-kit';

/** 默认 2× Retina 导出缩放比。 */
export const CARD_RETINA_SCALE = 2;

/** 品牌回流主域名（不带协议头，克制、可读、易手动输入）。 */
export const PLG_BASE_HOST = 'feedsieve.win';

const X_HANDLE_RE = /^[a-z0-9_]{1,15}$/;
const POST_ID_TAIL_RE = /[a-z0-9]{4,}$/i;

export interface HiDpiCanvas {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  logicalWidth: number;
  logicalHeight: number;
  scale: number;
}

/**
 * 创建按 DPR / Retina 缩放的离屏 2D 画布。
 * 物理像素尺寸为 `logicalWidth * scale × logicalHeight * scale`，
 * 并在 `scale !== 1` 时自动对 2D 上下文应用坐标缩放，调用方始终按逻辑坐标绘制。
 */
export function createHiDpiCanvas(
  logicalWidth: number,
  logicalHeight: number,
  scale = CARD_RETINA_SCALE,
): HiDpiCanvas {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const safeW = Math.max(1, logicalWidth);
  const safeH = Math.max(1, logicalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(safeW * safeScale));
  canvas.height = Math.max(1, Math.round(safeH * safeScale));
  const ctx = canvas.getContext('2d')!;
  if (safeScale !== 1) {
    ctx.scale?.(safeScale, safeScale);
  }
  return {
    canvas,
    ctx,
    logicalWidth: safeW,
    logicalHeight: safeH,
    scale: safeScale,
  };
}

/** 将 Canvas 导出为无损 PNG Blob。 */
export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return canvasToBlob(canvas);
}

/** 将 Canvas 或 PNG Blob 写入系统剪贴板；环境不支持或权限受限时返回 false。 */
export async function copyCanvasImageToClipboard(
  source: HTMLCanvasElement | Blob,
): Promise<boolean> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false;
  try {
    const blob = source instanceof Blob ? source : await canvasToPngBlob(source);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}

/** 触发浏览器直接下载 PNG Blob，并在延迟后自动回收临时 ObjectURL。 */
export function downloadPngBlob(blob: Blob, filename: string, revokeDelayMs = 1_000): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), revokeDelayMs);
}

/** 优先把 PNG 写入系统剪贴板，受浏览器权限限制时自动降级为直接下载 PNG。 */
export async function copyOrDownloadCanvasPng(
  canvas: HTMLCanvasElement,
  filename: string,
): Promise<'copied' | 'downloaded'> {
  const blob = await canvasToPngBlob(canvas);
  if (await copyCanvasImageToClipboard(blob)) return 'copied';
  downloadPngBlob(blob, filename);
  return 'downloaded';
}

export interface RoundedRectShadow {
  color: string;
  blur: number;
  offsetX?: number;
  offsetY?: number;
}

export interface RoundedRectStyle {
  fill?: string | CanvasGradient | CanvasPattern;
  stroke?: string;
  lineWidth?: number;
  /** 开启时将描边路径向内收缩 0.5px，适合 1px 高清细边框 */
  insetHalfPixel?: boolean;
  shadow?: RoundedRectShadow;
  alpha?: number;
}

/**
 * 声明式圆角矩形绘制原语：支持纯填充、描边卡片、双层阴影与局部透明度。
 * 不传 `style` 时仅构造圆角路径，方便配合 `ctx.clip()` 使用。
 */
export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  style?: RoundedRectStyle,
): void {
  if (!style) {
    roundRect(ctx, x, y, w, h, radius);
    return;
  }

  const needsSave = Boolean(style.shadow) || style.alpha !== undefined;
  if (needsSave) {
    ctx.save();
    if (style.alpha !== undefined) ctx.globalAlpha = style.alpha;
    if (style.shadow) {
      ctx.shadowColor = style.shadow.color;
      ctx.shadowBlur = style.shadow.blur;
      ctx.shadowOffsetX = style.shadow.offsetX ?? 0;
      ctx.shadowOffsetY = style.shadow.offsetY ?? 0;
    }
  }

  const hasStrokeOffset = Boolean(style.stroke && style.insetHalfPixel);
  if (style.fill) {
    roundRect(ctx, x, y, w, h, radius);
    ctx.fillStyle = style.fill;
    ctx.fill();
  }

  if (style.stroke) {
    if (!style.fill || hasStrokeOffset) {
      const inset = style.insetHalfPixel ? 0.5 : 0;
      roundRect(ctx, x + inset, y + inset, w - inset * 2, h - inset * 2, radius);
    }
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = style.lineWidth ?? 1;
    ctx.stroke();
  }

  if (needsSave) ctx.restore();
}

export interface CardBackdropGlow {
  x: number;
  y: number;
  r0?: number;
  r1: number;
  color: string;
  fadeTo?: string;
}

export interface CardBackdropOptions {
  /** 纯色底色（当 `stops` 未提供或不足 2 个色标时使用） */
  baseColor: string;
  /** 可选对角线线性渐变色标（0..1） */
  stops?: ReadonlyArray<readonly [number, string]>;
  /** 可选径向角辉 / 主题氛围光晕 */
  glows?: readonly CardBackdropGlow[];
  /** 可选精细检测仪网格线 */
  grid?: {
    step: number;
    color: string;
    lineWidth?: number;
  };
  /** 可选防 8-bit 渐变色带的微噪点透明度（例如 0.028） */
  noiseAlpha?: number;
}

let cachedNoiseCanvas: HTMLCanvasElement | null | undefined;

function getNoisePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (typeof ctx.createPattern !== 'function') return null;
  if (cachedNoiseCanvas === undefined) {
    try {
      const tile = document.createElement('canvas');
      tile.width = 128;
      tile.height = 128;
      const nctx = tile.getContext('2d');
      if (!nctx || typeof nctx.createImageData !== 'function') {
        cachedNoiseCanvas = null;
      } else {
        const img = nctx.createImageData(128, 128);
        let seed = 0x51a7c3d1;
        for (let i = 0; i < img.data.length; i += 4) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          const v = seed >>> 24;
          img.data[i] = v;
          img.data[i + 1] = v;
          img.data[i + 2] = v;
          img.data[i + 3] = 255;
        }
        nctx.putImageData(img, 0, 0);
        cachedNoiseCanvas = tile;
      }
    } catch {
      cachedNoiseCanvas = null;
    }
  }
  if (!cachedNoiseCanvas) return null;
  try {
    return ctx.createPattern(cachedNoiseCanvas, 'repeat');
  } catch {
    return null;
  }
}

/** 统一卡片衬底绘制：纯色/线性渐变 + 径向角辉 + 精细网格 + 抗色带微噪点。 */
export function drawCardBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: CardBackdropOptions,
): void {
  if (options.stops && options.stops.length >= 2) {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    for (const [offset, color] of options.stops) grad.addColorStop(offset, color);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = options.baseColor;
  }
  ctx.fillRect(0, 0, width, height);

  if (options.glows) {
    for (const item of options.glows) {
      const glow = ctx.createRadialGradient(item.x, item.y, item.r0 ?? 20, item.x, item.y, item.r1);
      glow.addColorStop(0, item.color);
      glow.addColorStop(1, item.fadeTo ?? 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);
    }
  }

  if (options.grid && options.grid.step > 0) {
    ctx.strokeStyle = options.grid.color;
    ctx.lineWidth = options.grid.lineWidth ?? 1;
    const step = options.grid.step;
    for (let x = 0; x <= width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y <= height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  }

  if (options.noiseAlpha && options.noiseAlpha > 0) {
    const pattern = getNoisePattern(ctx);
    if (pattern) {
      ctx.save();
      ctx.globalAlpha = options.noiseAlpha;
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }
}

export interface WrapTextLinesOptions {
  /** 可选指定字体；传入时自动保存并在测量完成后还原 `ctx.font` */
  font?: string;
}

/** 中英混排多行文本折行与截断（西文按词、中日韩与 Emoji 按字符簇、中文标点避行首）。 */
export function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
  options?: WrapTextLinesOptions,
): string[] {
  if (maxLines <= 0 || !text) return [];
  if (!options?.font) return wrapText(ctx, text, maxWidth, maxLines);
  const previous = ctx.font;
  ctx.font = options.font;
  try {
    return wrapText(ctx, text, maxWidth, maxLines);
  } finally {
    ctx.font = previous;
  }
}

/** 单行文本按指定字体宽度截断（字符簇安全，不会劈断 ZWJ Emoji）。 */
export function truncateTextLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: string,
  maxWidth: number,
): string {
  if (!text) return '';
  if (measureTextWithFont(ctx, text, font) <= maxWidth) return text;
  const chars = segmentGraphemes(text);
  while (chars.length > 1) {
    chars.pop();
    const candidate = `${chars.join('')}…`;
    if (measureTextWithFont(ctx, candidate, font) <= maxWidth) return candidate;
  }
  return `${chars[0] ?? ''}…`;
}

export interface AvatarRingSpec {
  color: string;
  width?: number;
  offset?: number;
}

export interface AvatarCircleOptions {
  avatar?: CanvasImageSource | null;
  x: number;
  y: number;
  size: number;
  /** 用于无头像时提取首字符的昵称或 @handle */
  label: string;
  fallbackBg?: string;
  fallbackInk?: string;
  ring?: string | AvatarRingSpec;
}

/** 抗锯齿圆形头像绘制：有位图时居中裁切绘制，无位图时绘首字符兜底圆，支持外圈描边环。 */
export function drawAvatarCircle(
  ctx: CanvasRenderingContext2D,
  options: AvatarCircleOptions,
): void {
  const {
    avatar,
    x,
    y,
    size,
    label,
    fallbackBg = '#1f2430',
    fallbackInk = '#ffffff',
    ring,
  } = options;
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
    const clean = label.trim().replace(/^@/, '');
    const initial = (segmentGraphemes(clean)[0] ?? '?').toUpperCase();
    ctx.fillStyle = fallbackBg;
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = fallbackInk;
    ctx.font = `800 ${Math.round(size * 0.45)}px ${CARD_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(initial, cx, cy + size * 0.16);
    ctx.textAlign = 'left';
  }
  ctx.restore();

  if (!ring) return;
  const spec: AvatarRingSpec = typeof ring === 'string' ? { color: ring } : ring;
  ctx.strokeStyle = spec.color;
  ctx.lineWidth = spec.width ?? 6;
  ctx.beginPath();
  ctx.arc(cx, cy, size / 2 + (spec.offset ?? 7), 0, Math.PI * 2);
  ctx.stroke();
}

export interface CardTopBarOptions {
  x: number;
  width: number;
  baselineY: number;
  title: string;
  titleFont: string;
  titleColor: string;
  meta?: string;
  metaFont?: string;
  metaColor?: string;
}

/** 卡片顶部统一抬头栏：左侧标题 + 右侧日期/时间范围。 */
export function drawCardTopBar(ctx: CanvasRenderingContext2D, options: CardTopBarOptions): void {
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = options.titleColor;
  ctx.font = options.titleFont;
  ctx.fillText(options.title, options.x, options.baselineY);

  if (options.meta) {
    ctx.textAlign = 'right';
    ctx.fillStyle = options.metaColor ?? options.titleColor;
    ctx.font = options.metaFont ?? options.titleFont;
    ctx.fillText(options.meta, options.x + options.width, options.baselineY);
    ctx.textAlign = 'left';
  }
}

export interface AccountIdentityOptions {
  avatar?: CanvasImageSource | null;
  x: number;
  y: number;
  width: number;
  avatarSize: number;
  gap?: number;
  handle: string;
  displayName?: string;
  fallbackBg?: string;
  fallbackInk?: string;
  ring?: string | AvatarRingSpec;
  nameFont: string;
  nameColor: string;
  nameOffsetY: number;
  handleFont: string;
  handleColor: string;
  handleOffsetY: number;
}

/** 统一绘制卡片账号头部：圆形头像 + 单行截断昵称 + `@handle`，返回文本起点与 handle 排版信息。 */
export function drawAccountIdentity(
  ctx: CanvasRenderingContext2D,
  options: AccountIdentityOptions,
): { textX: number; handleText: string; handleFont: string } {
  const cleanHandle = options.handle.replace(/^@+/, '');
  const displayName = options.displayName?.trim() || `@${cleanHandle}`;
  drawAvatarCircle(ctx, {
    avatar: options.avatar,
    x: options.x,
    y: options.y,
    size: options.avatarSize,
    label: options.displayName?.trim() || cleanHandle,
    ...(options.fallbackBg ? { fallbackBg: options.fallbackBg } : {}),
    ...(options.fallbackInk ? { fallbackInk: options.fallbackInk } : {}),
    ...(options.ring ? { ring: options.ring } : {}),
  });

  const textX = options.x + options.avatarSize + (options.gap ?? 32);
  const maxW = Math.max(40, options.x + options.width - textX);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = options.nameColor;
  ctx.font = options.nameFont;
  ctx.fillText(
    wrapTextLines(ctx, displayName, maxW, 1)[0] ?? displayName,
    textX,
    options.y + options.nameOffsetY,
  );

  const handleText = `@${cleanHandle}`;
  ctx.fillStyle = options.handleColor;
  ctx.font = options.handleFont;
  ctx.fillText(handleText, textX, options.y + options.handleOffsetY);

  return { textX, handleText, handleFont: options.handleFont };
}

export type PlgCardKind = 'ai-check' | 'studio-heatmap' | 'studio-report' | 'insight' | 'tweet';

export type PlgFooterVariant = 'public-verify' | 'human-viral' | 'creators' | 'brand';

export interface PlgFooterMetaInput {
  kind: PlgCardKind;
  lang: UiLanguage;
  /** X handle（可带或不带 `@`），仅用于已公开确认的 AI 账号精准查证短链 */
  handle?: string | null;
  /** AI 味卡片：该账号是否已在社区公开确认（为 true 时输出 `feedsieve.win/ai/@{handle}`） */
  publicConfirmed?: boolean;
  /** AI 味卡片：档位色阶，用于识别低 AI 味真人晒图场景 */
  flavorTone?: 'ai' | 'mixed' | 'human';
  /** AI 味卡片：AI 味百分比（0–100），用于兜底判断低 AI 味场景 */
  flavorPercent?: number;
  /** 推文卡片：原帖 ID（仅在 `includePostRef: true` 时提取紧凑短标识） */
  postId?: string | null;
  /** 推文卡片：开启水印时是否附带原帖短标识（如 `#123456`） */
  includePostRef?: boolean;
}

export interface PlgFooterMeta {
  /** 主品牌名或正向传播短语（加粗展示） */
  brand: string;
  /** 回流短链（不含协议头，如 `feedsieve.win/ai/@alice`） */
  url: string;
  /** 完整页脚签（品牌 · 短链 [· 原帖短标识]） */
  signature: string;
  /** 可选原帖短标识（如 `#000000`） */
  postRef?: string;
  /** 可选副文案 / 传播提示 / 免责声明 */
  cta?: string;
  /** 语义归类 */
  variant: PlgFooterVariant;
}

function normalizePlgHandle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^@+/, '').toLowerCase();
  return X_HANDLE_RE.test(cleaned) ? cleaned : null;
}

function formatShortPostRef(postId: string | null | undefined): string | undefined {
  if (!postId) return undefined;
  const trimmed = postId.trim();
  if (!POST_ID_TAIL_RE.test(trimmed)) return undefined;
  const suffix = trimmed.slice(-6);
  return `#${suffix}`;
}

/**
 * 统一构造 4 套卡片的高 K 因子 PLG 回流页脚元信息。
 *
 * - **AI 味报告卡**：
 *   1. 已公开确认账号 → `feedsieve.win/ai/@{handle}` 精准查证短链；
 *   2. 低 AI 味（明显真人/自测人味）→ 正向晒图话术 `测测你的人味 · feedsieve.win/ai`（不泄露 handle/隐私）；
 *   3. 未确认常规场景 → `福滤娃 FeedSieve · feedsieve.win/ai`（不泄露未确认查证链）。
 * - **365 天足迹 / 创作战报 / 主页洞察卡**：
 *   统一输出克制高质感的 `FeedSieve · feedsieve.win/creators`（绝不夹带私密收益信息）。
 * - **推文精美卡片图**：
 *   输出极简品牌签 `FeedSieve · feedsieve.win`（可选附带紧凑原帖短标识 `#xxxxxx`）。
 */
export function buildPlgFooterMeta(input: PlgFooterMetaInput): PlgFooterMeta {
  if (input.kind === 'ai-check') {
    const cleanHandle = normalizePlgHandle(input.handle);
    if (input.publicConfirmed && cleanHandle) {
      const url = `${PLG_BASE_HOST}/ai/@${cleanHandle}`;
      const brand = 'FeedSieve';
      return {
        brand,
        url,
        signature: `${brand} · ${url}`,
        cta: input.lang === 'zh' ? '公开查证 · 判定仅供娱乐参考' : 'Public lookup · For fun only',
        variant: 'public-verify',
      };
    }

    const isLowAiFlavor =
      input.flavorTone === 'human' ||
      (input.flavorTone === undefined &&
        input.flavorPercent !== undefined &&
        input.flavorPercent <= 35);
    if (isLowAiFlavor) {
      const url = `${PLG_BASE_HOST}/ai`;
      const brand = input.lang === 'zh' ? '测测你的人味' : 'Test your human vibe';
      return {
        brand,
        url,
        signature: `${brand} · ${url}`,
        cta: input.lang === 'zh' ? '福滤娃 FeedSieve · 仅供娱乐参考' : 'FeedSieve · For fun only',
        variant: 'human-viral',
      };
    }

    const url = `${PLG_BASE_HOST}/ai`;
    const brand = input.lang === 'zh' ? '福滤娃 FeedSieve' : 'FeedSieve';
    return {
      brand,
      url,
      signature: `${brand} · ${url}`,
      cta:
        input.lang === 'zh'
          ? '判定与锐评可能有误差 · 仅供娱乐参考'
          : 'Model-judged, may be wrong. For fun only.',
      variant: 'brand',
    };
  }

  if (
    input.kind === 'studio-heatmap' ||
    input.kind === 'studio-report' ||
    input.kind === 'insight'
  ) {
    const brand = 'FeedSieve';
    const url = `${PLG_BASE_HOST}/creators`;
    return {
      brand,
      url,
      signature: `${brand} · ${url}`,
      variant: 'creators',
    };
  }

  const brand = 'FeedSieve';
  const url = PLG_BASE_HOST;
  const postRef = input.includePostRef ? formatShortPostRef(input.postId) : undefined;
  const signature = postRef ? `${brand} · ${url} · ${postRef}` : `${brand} · ${url}`;
  return {
    brand,
    url,
    signature,
    ...(postRef ? { postRef } : {}),
    variant: 'brand',
  };
}

export interface DrawBrandFooterOptions {
  x: number;
  width: number;
  baselineY: number;
  meta: PlgFooterMeta;
  /** 品牌签对齐侧：`'left'` 品牌在左、副文案在右；`'right'` 副文案在左、品牌在右 */
  align?: 'left' | 'right';
  fontSize: number;
  brandColor: string;
  urlColor?: string;
  secondaryText?: string | null;
  secondaryFontSize?: number;
  secondaryColor?: string;
  dotColor?: string | null;
  dotSize?: number;
  divider?: {
    y: number;
    color: string;
    height?: number;
  };
  /** 仅作用于品牌签（点缀 + 品牌 + 短链）的透明度 */
  brandAlpha?: number;
  brandWeight?: number;
  urlWeight?: number;
  secondaryWeight?: number;
}

/**
 * 统一绘制卡片底部品牌签与 PLG 回流短链：
 * 品牌名与回流短链采用双字重层次（semibold 品牌 + regular/medium 短链），
 * 可选顶部细分隔线、钴蓝圆点点缀与另一侧副文案/免责提示。
 */
export function drawBrandFooter(
  ctx: CanvasRenderingContext2D,
  options: DrawBrandFooterOptions,
): void {
  const {
    x,
    width,
    baselineY,
    meta,
    align = 'left',
    fontSize,
    brandColor,
    urlColor = brandColor,
    secondaryText,
    secondaryFontSize = fontSize,
    secondaryColor = urlColor,
    dotColor,
    dotSize = Math.max(6, Math.round(fontSize * 0.38)),
    divider,
    brandAlpha,
    brandWeight = 600,
    urlWeight = 500,
    secondaryWeight = 500,
  } = options;

  if (divider) {
    ctx.fillStyle = divider.color;
    ctx.fillRect(x, divider.y, width, divider.height ?? 1);
  }

  ctx.textBaseline = 'alphabetic';

  // 先绘副文案（位于与品牌签相反的一侧），不受 brandAlpha 影响
  if (secondaryText) {
    ctx.fillStyle = secondaryColor;
    ctx.font = `${secondaryWeight} ${secondaryFontSize}px ${CARD_FONT}`;
    ctx.textAlign = align === 'left' ? 'right' : 'left';
    ctx.fillText(secondaryText, align === 'left' ? x + width : x, baselineY);
    ctx.textAlign = 'left';
  }

  const brandFont = `${brandWeight} ${fontSize}px ${CARD_FONT}`;
  const urlFont = `${urlWeight} ${fontSize}px ${CARD_FONT}`;
  const tailText = meta.postRef ? ` · ${meta.url} · ${meta.postRef}` : ` · ${meta.url}`;
  const brandW = measureTextWithFont(ctx, meta.brand, brandFont);
  const tailW = measureTextWithFont(ctx, tailText, urlFont);
  const dotGap = dotColor ? dotSize + Math.max(6, Math.round(fontSize * 0.35)) : 0;
  const totalBrandW = dotGap + brandW + tailW;

  const startX = align === 'left' ? x : x + width - totalBrandW;

  if (brandAlpha !== undefined) {
    ctx.save();
    ctx.globalAlpha = brandAlpha;
  }

  let cursorX = startX;
  if (dotColor) {
    const r = dotSize / 2;
    const dotCenterY = baselineY - Math.round(fontSize * 0.33);
    ctx.fillStyle = dotColor;
    ctx.beginPath();
    ctx.arc(cursorX + r, dotCenterY, r, 0, Math.PI * 2);
    ctx.fill();
    cursorX += dotGap;
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = brandColor;
  ctx.font = brandFont;
  ctx.fillText(meta.brand, cursorX, baselineY);
  cursorX += brandW;

  ctx.fillStyle = urlColor;
  ctx.font = urlFont;
  ctx.fillText(tailText, cursorX, baselineY);

  if (brandAlpha !== undefined) {
    ctx.restore();
  }
}
