/**
 * 原生无损推文长截图装裱渲染器（0 重截，纯内存同步重绘）。
 *
 * 视觉规格：
 * - `auto` 跟随 `pageTheme`（light → soft-gray `#f3f4f6`/`#ffffff`；dim → slate `#10171f`/`#15202b`；dark → dark `#0d0d0d`/`#000000`）；
 * - 柔和外边距 + 16px 圆角卡片 + 双层接触/环境柔光阴影 + 1px 细边；
 * - 卡片下方左侧绘制极简矢量 `𝕏` 标志与溯源链接，右侧绘制可选矢量 QR 码与分页页码；
 * - 若开启 `anonymizeReplies`，在卡片裁切区域内对路人头像与身份行做模糊柔化遮罩。
 */

import { generateQrMatrix } from './qr-matrix';
import type {
  AnonymizeZone,
  CapturedTweetShot,
  FrameRenderOptions,
  FramedShotResult,
  QrMatrix,
  ShotFrameStyle,
  ShotPageTheme,
  TweetShotPrefs,
} from './types';

export type ResolvedFrameStyle = Exclude<ShotFrameStyle, 'auto'>;

export interface FramePalette {
  style: ResolvedFrameStyle;
  isDark: boolean;
  outerBg: string;
  cardBg: string;
  cardBorder: string;
  ambientShadow: string;
  contactShadow: string;
  footerText: string;
  logoColor: string;
  badgeBg: string;
  badgeText: string;
  avatarVeil: string;
  identityMask: string;
  identityHighlight: string;
}

const FRAME_PALETTES: Record<ResolvedFrameStyle, FramePalette> = {
  'soft-gray': {
    style: 'soft-gray',
    isDark: false,
    outerBg: '#f3f4f6',
    cardBg: '#ffffff',
    cardBorder: 'rgba(15, 20, 25, 0.08)',
    ambientShadow: 'rgba(15, 20, 25, 0.08)',
    contactShadow: 'rgba(15, 20, 25, 0.05)',
    footerText: '#536471',
    logoColor: '#0f1419',
    badgeBg: 'rgba(15, 20, 25, 0.07)',
    badgeText: '#374151',
    avatarVeil: 'rgba(229, 231, 235, 0.55)',
    identityMask: 'rgba(229, 231, 235, 0.94)',
    identityHighlight: 'rgba(209, 213, 219, 0.85)',
  },
  'pure-white': {
    style: 'pure-white',
    isDark: false,
    outerBg: '#ffffff',
    cardBg: '#ffffff',
    cardBorder: 'rgba(15, 20, 25, 0.10)',
    ambientShadow: 'rgba(15, 20, 25, 0.07)',
    contactShadow: 'rgba(15, 20, 25, 0.05)',
    footerText: '#536471',
    logoColor: '#0f1419',
    badgeBg: 'rgba(15, 20, 25, 0.06)',
    badgeText: '#374151',
    avatarVeil: 'rgba(229, 231, 235, 0.55)',
    identityMask: 'rgba(229, 231, 235, 0.94)',
    identityHighlight: 'rgba(209, 213, 219, 0.85)',
  },
  slate: {
    style: 'slate',
    isDark: true,
    outerBg: '#10171f',
    cardBg: '#15202b',
    cardBorder: 'rgba(255, 255, 255, 0.10)',
    ambientShadow: 'rgba(0, 0, 0, 0.36)',
    contactShadow: 'rgba(0, 0, 0, 0.24)',
    footerText: '#8b98a5',
    logoColor: '#f7f9f9',
    badgeBg: 'rgba(255, 255, 255, 0.10)',
    badgeText: '#d1d9e0',
    avatarVeil: 'rgba(39, 51, 64, 0.62)',
    identityMask: 'rgba(39, 51, 64, 0.94)',
    identityHighlight: 'rgba(56, 68, 77, 0.88)',
  },
  dark: {
    style: 'dark',
    isDark: true,
    outerBg: '#0d0d0d',
    cardBg: '#000000',
    cardBorder: 'rgba(255, 255, 255, 0.11)',
    ambientShadow: 'rgba(0, 0, 0, 0.52)',
    contactShadow: 'rgba(0, 0, 0, 0.34)',
    footerText: '#71767b',
    logoColor: '#e7e9ea',
    badgeBg: 'rgba(255, 255, 255, 0.11)',
    badgeText: '#d9d9d9',
    avatarVeil: 'rgba(32, 35, 39, 0.65)',
    identityMask: 'rgba(32, 35, 39, 0.94)',
    identityHighlight: 'rgba(47, 51, 54, 0.88)',
  },
  none: {
    style: 'none',
    isDark: false,
    outerBg: 'transparent',
    cardBg: 'transparent',
    cardBorder: 'transparent',
    ambientShadow: 'transparent',
    contactShadow: 'transparent',
    footerText: '#536471',
    logoColor: '#0f1419',
    badgeBg: 'rgba(15, 20, 25, 0.72)',
    badgeText: '#ffffff',
    avatarVeil: 'rgba(229, 231, 235, 0.55)',
    identityMask: 'rgba(229, 231, 235, 0.94)',
    identityHighlight: 'rgba(209, 213, 219, 0.85)',
  },
};

const FRAME_PAD_X = 28;
const FRAME_PAD_TOP = 28;
const FRAME_PAD_BOTTOM_NO_FOOTER = 28;
const FRAME_PAD_BOTTOM_WITH_FOOTER = 20;
const CARD_RADIUS = 16;
const FOOTER_GAP = 14;
const FOOTER_TEXT_HEIGHT = 24;
const FOOTER_QR_SIZE = 44;
const FOOTER_QR_HEIGHT = 48;
const FOOTER_FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

export function resolveFramePalette(frame: ShotFrameStyle, pageTheme: ShotPageTheme): FramePalette {
  if (frame === 'none') {
    const themeBase =
      pageTheme === 'dark'
        ? FRAME_PALETTES.dark
        : pageTheme === 'dim'
          ? FRAME_PALETTES.slate
          : FRAME_PALETTES['soft-gray'];
    return {
      ...FRAME_PALETTES.none,
      isDark: themeBase.isDark,
      avatarVeil: themeBase.avatarVeil,
      identityMask: themeBase.identityMask,
      identityHighlight: themeBase.identityHighlight,
    };
  }
  if (frame === 'auto') {
    if (pageTheme === 'dark') return FRAME_PALETTES.dark;
    if (pageTheme === 'dim') return FRAME_PALETTES.slate;
    return FRAME_PALETTES['soft-gray'];
  }
  return FRAME_PALETTES[frame];
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function stripTrackingParams(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'x.com' || host === 'twitter.com' || host === 'mobile.twitter.com') {
      const cleanPath = parsed.pathname.replace(/\/+$/, '');
      return `https://x.com${cleanPath}`;
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return trimmed;
  }
}

export function formatSourceUrlLabel(postUrl: string, handle: string, postId?: string): string {
  const clean = stripTrackingParams(postUrl);
  if (clean) {
    return clean.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/+$/, '');
  }
  const cleanHandle = handle.replace(/^@/, '').trim();
  if (cleanHandle && postId) return `x.com/${cleanHandle}/status/${postId}`;
  if (cleanHandle) return `x.com/${cleanHandle}`;
  return '';
}

function resolveQrUrl(postUrl: string, handle: string, postId?: string): string {
  const clean = stripTrackingParams(postUrl);
  if (clean) return clean;
  const label = formatSourceUrlLabel(postUrl, handle, postId);
  return label ? `https://${label}` : '';
}

function tryBuildQrMatrix(url: string): QrMatrix | null {
  if (!url) return null;
  try {
    return generateQrMatrix(url, 'M');
  } catch {
    try {
      return generateQrMatrix(url, 'L');
    } catch {
      return null;
    }
  }
}

function ellipsizeText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = `${text.slice(0, mid)}${ellipsis}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return low > 0 ? `${text.slice(0, low)}${ellipsis}` : ellipsis;
}

/** 在指定位置绘制 11×11 矢量 𝕏 标志（规避缺字或不同平台字形漂移）。 */
function drawXLogoMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
): void {
  const scale = size / 24;
  // 使用 evenodd 一次性填充 X 徽标轮廓，保证任意底色下中空通道干净透底
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(18.244, 2.25);
  ctx.lineTo(21.552, 2.25);
  ctx.lineTo(14.325, 10.51);
  ctx.lineTo(22.827, 21.75);
  ctx.lineTo(16.17, 21.75);
  ctx.lineTo(10.956, 14.933);
  ctx.lineTo(4.99, 21.75);
  ctx.lineTo(1.68, 21.75);
  ctx.lineTo(9.41, 12.915);
  ctx.lineTo(1.254, 2.25);
  ctx.lineTo(8.08, 2.25);
  ctx.lineTo(12.793, 8.481);
  ctx.closePath();

  ctx.moveTo(17.083, 19.77);
  ctx.lineTo(18.916, 19.77);
  ctx.lineTo(7.084, 4.126);
  ctx.lineTo(5.117, 4.126);
  ctx.closePath();
  ctx.fill('evenodd');
  ctx.restore();
}

function drawQrBadge(
  ctx: CanvasRenderingContext2D,
  qr: QrMatrix,
  x: number,
  y: number,
  boxSize: number,
): void {
  ctx.save();
  // 纯白圆角留白托盘，确保暗夜/深蓝外框下依然 100% 可扫码
  traceRoundedRect(ctx, x, y, boxSize, boxSize, 6);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = 'rgba(15, 20, 25, 0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const quietModules = 2;
  const totalModules = qr.size + quietModules * 2;
  const cell = boxSize / totalModules;
  const offset = quietModules * cell;

  ctx.fillStyle = '#0f1419';
  for (let row = 0; row < qr.size; row++) {
    for (let col = 0; col < qr.size; col++) {
      if (qr.modules[row * qr.size + col] === 1) {
        // 轻微重叠 0.06px 防止抗锯齿产生模块间发丝缝隙
        ctx.fillRect(x + offset + col * cell, y + offset + row * cell, cell + 0.06, cell + 0.06);
      }
    }
  }
  ctx.restore();
}

function drawPageBadgePill(
  ctx: CanvasRenderingContext2D,
  text: string,
  rightX: number,
  centerY: number,
  palette: FramePalette,
): number {
  ctx.save();
  ctx.font = `600 11px ${FOOTER_FONT_STACK}`;
  const textWidth = ctx.measureText(text).width;
  const pillW = Math.max(30, Math.ceil(textWidth + 14));
  const pillH = 20;
  const pillX = rightX - pillW;
  const pillY = centerY - pillH / 2;

  traceRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
  ctx.fillStyle = palette.badgeBg;
  ctx.fill();

  ctx.fillStyle = palette.badgeText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, pillX + pillW / 2, centerY + 0.5);
  ctx.restore();

  return pillW;
}

/**
 * 对路人回复的头像与身份区域执行柔化模糊/色块遮罩（调用方应已位于卡片裁剪区内）。
 */
export function applyAnonymizeZones(
  ctx: CanvasRenderingContext2D,
  rawCanvas: HTMLCanvasElement,
  zones: readonly AnonymizeZone[],
  layout: {
    cardX: number;
    cardY: number;
    shotWidth: number;
    shotHeight: number;
  },
  palette: Pick<FramePalette, 'avatarVeil' | 'identityMask' | 'identityHighlight'>,
): void {
  if (zones.length === 0 || layout.shotWidth <= 0 || layout.shotHeight <= 0) return;

  const scaleX = rawCanvas.width / layout.shotWidth;
  const scaleY = rawCanvas.height / layout.shotHeight;

  for (const zone of zones) {
    const x1 = Math.max(0, Math.min(layout.shotWidth, zone.x));
    const y1 = Math.max(0, Math.min(layout.shotHeight, zone.y));
    const x2 = Math.max(0, Math.min(layout.shotWidth, zone.x + zone.width));
    const y2 = Math.max(0, Math.min(layout.shotHeight, zone.y + zone.height));
    const w = x2 - x1;
    const h = y2 - y1;
    if (w < 2 || h < 2) continue;

    const dstX = layout.cardX + x1;
    const dstY = layout.cardY + y1;
    const srcX = Math.max(0, Math.floor(x1 * scaleX));
    const srcY = Math.max(0, Math.floor(y1 * scaleY));
    const srcW = Math.max(1, Math.min(rawCanvas.width - srcX, Math.ceil(w * scaleX)));
    const srcH = Math.max(1, Math.min(rawCanvas.height - srcY, Math.ceil(h * scaleY)));

    ctx.save();
    if (zone.kind === 'avatar') {
      const radius = Math.min(w, h) / 2;
      traceRoundedRect(ctx, dstX, dstY, w, h, radius);
      ctx.clip();

      // 先将头像极度降采样再平滑回放，确保跨浏览器一致的磨砂模糊效果
      const tiny = createCanvas(6, 6);
      const tinyCtx = tiny.getContext('2d');
      if (tinyCtx) {
        tinyCtx.imageSmoothingEnabled = true;
        tinyCtx.drawImage(rawCanvas, srcX, srcY, srcW, srcH, 0, 0, 6, 6);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(tiny, 0, 0, 6, 6, dstX, dstY, w, h);
      }

      ctx.fillStyle = palette.avatarVeil;
      ctx.fillRect(dstX, dstY, w, h);
    } else {
      const radius = Math.min(6, h / 2);
      traceRoundedRect(ctx, dstX, dstY, w, h, radius);
      ctx.clip();

      const tiny = createCanvas(8, 2);
      const tinyCtx = tiny.getContext('2d');
      if (tinyCtx) {
        tinyCtx.imageSmoothingEnabled = true;
        tinyCtx.drawImage(rawCanvas, srcX, srcY, srcW, srcH, 0, 0, 8, 2);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(tiny, 0, 0, 8, 2, dstX, dstY, w, h);
      }

      // 高不透明度柔和色块彻底隔绝原字迹，叠加极简占位胶囊保持自然视觉节奏
      ctx.fillStyle = palette.identityMask;
      ctx.fillRect(dstX, dstY, w, h);

      const barH = Math.max(4, Math.min(10, h * 0.42));
      const barY = dstY + (h - barH) / 2;
      const primaryW = Math.max(12, Math.min(w * 0.48, 86));
      traceRoundedRect(ctx, dstX + 2, barY, primaryW, barH, barH / 2);
      ctx.fillStyle = palette.identityHighlight;
      ctx.fill();

      const secondaryX = dstX + 2 + primaryW + 8;
      const remainingW = dstX + w - 4 - secondaryX;
      if (remainingW >= 18) {
        const secondaryW = Math.min(remainingW, Math.max(18, w * 0.28));
        traceRoundedRect(ctx, secondaryX, barY, secondaryW, barH, barH / 2);
        ctx.fillStyle = palette.identityHighlight;
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

/**
 * 将内存中的无损拼接长图实时装裱为成品画布（0 重截）。
 */
export function renderFramedTweetShot(
  shot: CapturedTweetShot,
  prefs: TweetShotPrefs,
  options?: FrameRenderOptions,
): FramedShotResult {
  const dpr = Number.isFinite(shot.dpr) && shot.dpr > 0 ? shot.dpr : 1;
  const shotWidth = Math.max(1, shot.width);
  const shotHeight = Math.max(1, shot.height);
  const palette = resolveFramePalette(prefs.frame, shot.pageTheme);
  const pageBadge = options?.pageBadge?.trim() || undefined;

  if (palette.style === 'none') {
    const outW = Math.max(1, Math.round(shotWidth * dpr));
    const outH = Math.max(1, Math.round(shotHeight * dpr));
    const canvas = createCanvas(outW, outH);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { canvas, width: canvas.width, height: canvas.height };
    }
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      shot.rawCanvas,
      0,
      0,
      shot.rawCanvas.width,
      shot.rawCanvas.height,
      0,
      0,
      shotWidth,
      shotHeight,
    );
    if (prefs.anonymizeReplies && shot.anonymizeZones.length > 0) {
      applyAnonymizeZones(
        ctx,
        shot.rawCanvas,
        shot.anonymizeZones,
        { cardX: 0, cardY: 0, shotWidth, shotHeight },
        palette,
      );
    }
    if (pageBadge) {
      drawPageBadgePill(ctx, pageBadge, shotWidth - 12, shotHeight - 18, palette);
    }
    return { canvas, width: canvas.width, height: canvas.height };
  }

  const sourceLabel = prefs.showSourceUrl
    ? formatSourceUrlLabel(shot.postUrl, shot.handle, shot.postId)
    : '';
  const qrMatrix = prefs.showQrCode
    ? tryBuildQrMatrix(resolveQrUrl(shot.postUrl, shot.handle, shot.postId))
    : null;
  const hasFooter = sourceLabel.length > 0 || qrMatrix !== null || Boolean(pageBadge);

  const footerGap = hasFooter ? FOOTER_GAP : 0;
  const footerHeight = qrMatrix ? FOOTER_QR_HEIGHT : hasFooter ? FOOTER_TEXT_HEIGHT : 0;
  const padBottom = hasFooter ? FRAME_PAD_BOTTOM_WITH_FOOTER : FRAME_PAD_BOTTOM_NO_FOOTER;

  const totalCssW = shotWidth + FRAME_PAD_X * 2;
  const totalCssH = FRAME_PAD_TOP + shotHeight + footerGap + footerHeight + padBottom;

  const canvas = createCanvas(totalCssW * dpr, totalCssH * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { canvas, width: canvas.width, height: canvas.height };
  }

  ctx.scale(dpr, dpr);

  // 1. 柔和外衬底色
  ctx.fillStyle = palette.outerBg;
  ctx.fillRect(0, 0, totalCssW, totalCssH);

  const cardX = FRAME_PAD_X;
  const cardY = FRAME_PAD_TOP;

  // 2. 双层柔光环境阴影 + 底部接触阴影
  ctx.save();
  traceRoundedRect(ctx, cardX, cardY, shotWidth, shotHeight, CARD_RADIUS);
  ctx.shadowColor = palette.ambientShadow;
  ctx.shadowBlur = 24 * dpr;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 8 * dpr;
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.restore();

  ctx.save();
  traceRoundedRect(ctx, cardX, cardY, shotWidth, shotHeight, CARD_RADIUS);
  ctx.shadowColor = palette.contactShadow;
  ctx.shadowBlur = 6 * dpr;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 2 * dpr;
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.restore();

  // 3. 裁切圆角卡片并绘制无损推文原图 + 可选路人打码
  ctx.save();
  traceRoundedRect(ctx, cardX, cardY, shotWidth, shotHeight, CARD_RADIUS);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    shot.rawCanvas,
    0,
    0,
    shot.rawCanvas.width,
    shot.rawCanvas.height,
    cardX,
    cardY,
    shotWidth,
    shotHeight,
  );
  if (prefs.anonymizeReplies && shot.anonymizeZones.length > 0) {
    applyAnonymizeZones(
      ctx,
      shot.rawCanvas,
      shot.anonymizeZones,
      { cardX, cardY, shotWidth, shotHeight },
      palette,
    );
  }
  ctx.restore();

  // 4. 1px 精致细边
  ctx.save();
  traceRoundedRect(ctx, cardX + 0.5, cardY + 0.5, shotWidth - 1, shotHeight - 1, CARD_RADIUS - 0.5);
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // 5. 极简底栏：左侧 𝕏 溯源链接，右侧分页页码 + 可选矢量二维码
  if (hasFooter) {
    const footerTop = cardY + shotHeight + footerGap;
    const footerCenterY = footerTop + footerHeight / 2;
    let rightCursor = cardX + shotWidth;

    if (qrMatrix) {
      const qrX = rightCursor - FOOTER_QR_SIZE;
      const qrY = footerTop + (footerHeight - FOOTER_QR_SIZE) / 2;
      drawQrBadge(ctx, qrMatrix, qrX, qrY, FOOTER_QR_SIZE);
      rightCursor = qrX - 10;
    }

    if (pageBadge) {
      const pillW = drawPageBadgePill(ctx, pageBadge, rightCursor, footerCenterY, palette);
      rightCursor -= pillW + 10;
    }

    if (sourceLabel) {
      const logoSize = 11;
      const logoGap = 6;
      const leftX = cardX + 4;
      const textX = leftX + logoSize + logoGap;
      const maxTextWidth = Math.max(0, rightCursor - textX - 4);

      if (maxTextWidth > 16) {
        drawXLogoMark(ctx, leftX, footerCenterY - logoSize / 2, logoSize, palette.logoColor);
        ctx.save();
        ctx.font = `500 12px ${FOOTER_FONT_STACK}`;
        ctx.fillStyle = palette.footerText;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const fitted = ellipsizeText(ctx, sourceLabel, maxTextWidth);
        ctx.fillText(fitted, textX, footerCenterY + 0.5);
        ctx.restore();
      }
    }
  }

  return {
    canvas,
    width: canvas.width,
    height: canvas.height,
  };
}
