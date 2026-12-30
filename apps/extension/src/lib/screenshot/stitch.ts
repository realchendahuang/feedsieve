/**
 * 视口多帧无损拼接（含重叠带像素行差分对齐微调）与长图智能切片引擎。
 */

import { renderFramedTweetShot } from './frame';
import type {
  AnonymizeZone,
  ArticleBreak,
  CapturedTweetShot,
  SlicedShotPage,
  SmartSliceRange,
  SmartSliceRenderOptions,
  StitchViewportOptions,
  StitchViewportResult,
  TweetShotPrefs,
  ViewportCaptureFrame,
} from './types';

export const DEFAULT_SLICE_TARGET_ASPECT = 4 / 3;
export const DEFAULT_MIN_ASPECT_TO_SLICE = 2.2;
export const DEFAULT_OVERLAP_JITTER_PX = 6;

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function getSourceDimensions(source: ImageBitmap | HTMLCanvasElement | HTMLImageElement): {
  width: number;
  height: number;
} {
  if ('naturalWidth' in source && source.naturalWidth > 0) {
    return { width: source.naturalWidth, height: source.naturalHeight };
  }
  return { width: source.width, height: source.height };
}

/**
 * 按物理像素矩形从单张视口截图中 1:1 无损裁切出目标区域。
 */
export function cropCaptureFrame(
  source: ImageBitmap | HTMLCanvasElement | HTMLImageElement,
  crop: ViewportCaptureFrame['crop'],
): HTMLCanvasElement {
  const { width: srcMaxW, height: srcMaxH } = getSourceDimensions(source);
  const sx = Math.max(0, Math.min(Math.max(0, srcMaxW - 1), Math.round(crop.x)));
  const sy = Math.max(0, Math.min(Math.max(0, srcMaxH - 1), Math.round(crop.y)));
  const sw = Math.max(1, Math.min(srcMaxW - sx, Math.round(crop.width)));
  const sh = Math.max(1, Math.min(srcMaxH - sy, Math.round(crop.height)));

  const canvas = createCanvas(sw, sh);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
  }
  return canvas;
}

/**
 * 重叠带像素行差分对齐微调：
 * 在 `expectedOverlapPx ± maxJitterPx` 范围内搜索最小 RGB 平均绝对误差的重叠高度，
 * 消除滚动亚像素舍入造成的接缝错位或重影；在纯色空白区平局时自动保持 `expectedOverlapPx` 防漂移。
 */
export function findOverlapOffset(
  prevRgba: Uint8ClampedArray,
  nextRgba: Uint8ClampedArray,
  width: number,
  prevHeight: number,
  nextHeight: number,
  expectedOverlapPx: number,
  maxJitterPx: number = DEFAULT_OVERLAP_JITTER_PX,
): number {
  const maxPossible = Math.min(prevHeight, nextHeight);
  const expected = Math.round(expectedOverlapPx);
  if (width <= 0 || maxPossible <= 0 || expected <= 0) {
    return 0;
  }

  const clampedExpected = Math.max(1, Math.min(maxPossible, expected));
  const jitter = Math.max(0, Math.round(maxJitterPx));
  const minCand = Math.max(1, clampedExpected - jitter);
  const maxCand = Math.min(maxPossible, clampedExpected + jitter);

  const colStep = Math.max(1, Math.floor(width / 120));
  const rowStride = width * 4;

  let bestOverlap = clampedExpected;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let cand = minCand; cand <= maxCand; cand++) {
    const stripRows = Math.min(cand, 32);
    const prevStartRow = prevHeight - cand;
    let totalDiff = 0;
    let samples = 0;

    for (let r = 0; r < stripRows; r++) {
      const prevRowOffset = (prevStartRow + r) * rowStride;
      const nextRowOffset = r * rowStride;
      for (let x = 0; x < width; x += colStep) {
        const pIdx = prevRowOffset + x * 4;
        const nIdx = nextRowOffset + x * 4;
        const dr = Math.abs((prevRgba[pIdx] ?? 0) - (nextRgba[nIdx] ?? 0));
        const dg = Math.abs((prevRgba[pIdx + 1] ?? 0) - (nextRgba[nIdx + 1] ?? 0));
        const db = Math.abs((prevRgba[pIdx + 2] ?? 0) - (nextRgba[nIdx + 2] ?? 0));
        totalDiff += dr + dg + db;
        samples += 3;
      }
    }

    const mad = samples > 0 ? totalDiff / samples : 0;
    // 微小距离偏置保证纯色空白区平局时优先保留理论重叠值，不产生随机偏移
    const score = mad + Math.abs(cand - clampedExpected) * 0.01;
    if (score < bestScore) {
      bestScore = score;
      bestOverlap = cand;
    }
  }

  return bestOverlap;
}

function readCanvasStripRgba(
  canvas: HTMLCanvasElement,
  y: number,
  height: number,
): Uint8ClampedArray | null {
  if (height <= 0 || canvas.width <= 0 || canvas.height <= 0) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  try {
    const safeY = Math.max(0, Math.min(canvas.height - 1, Math.round(y)));
    const safeH = Math.max(1, Math.min(canvas.height - safeY, Math.round(height)));
    return ctx.getImageData(0, safeY, canvas.width, safeH).data;
  } catch {
    return null;
  }
}

/**
 * 将多帧视口截图按物理像素精准裁剪、重叠微调并纵向无缝拼接为完整长图画布。
 */
export function stitchViewportFrames(
  frames: readonly ViewportCaptureFrame[],
  options?: StitchViewportOptions,
): StitchViewportResult {
  if (frames.length === 0) {
    throw new Error('stitchViewportFrames requires at least one frame');
  }

  const maxJitterPx = options?.maxOverlapJitterPx ?? DEFAULT_OVERLAP_JITTER_PX;
  const maxHeightPx =
    options?.maxHeightPx && options.maxHeightPx > 0
      ? Math.round(options.maxHeightPx)
      : Number.POSITIVE_INFINITY;

  const cropped = frames.map((frame) => cropCaptureFrame(frame.source, frame.crop));
  const first = cropped[0]!;
  const targetWidth = first.width;

  if (cropped.length === 1) {
    if (first.height <= maxHeightPx) {
      return {
        canvas: first,
        width: first.width,
        height: first.height,
        frameOffsetsPx: [0],
      };
    }
    const capped = createCanvas(targetWidth, maxHeightPx);
    const ctx = capped.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(first, 0, 0, targetWidth, maxHeightPx, 0, 0, targetWidth, maxHeightPx);
    }
    return {
      canvas: capped,
      width: capped.width,
      height: capped.height,
      frameOffsetsPx: [0],
    };
  }

  const placements: Array<{
    canvas: HTMLCanvasElement;
    actualOverlapPx: number;
    dstY: number;
    drawHeight: number;
  }> = [];
  const frameOffsetsPx: number[] = [];

  let currentHeight = Math.min(first.height, maxHeightPx);
  placements.push({
    canvas: first,
    actualOverlapPx: 0,
    dstY: 0,
    drawHeight: currentHeight,
  });
  frameOffsetsPx.push(0);

  for (let i = 1; i < cropped.length; i++) {
    const prevCanvas = cropped[i - 1]!;
    const curCanvas = cropped[i]!;
    const expectedOverlap = Math.max(0, Math.round(frames[i]?.expectedOverlapPx ?? 0));

    let actualOverlap = Math.min(prevCanvas.height, curCanvas.height, expectedOverlap);
    if (expectedOverlap > 0 && prevCanvas.width === curCanvas.width) {
      const stripLimit = Math.min(
        prevCanvas.height,
        curCanvas.height,
        expectedOverlap + maxJitterPx + 4,
      );
      const prevStrip = readCanvasStripRgba(prevCanvas, prevCanvas.height - stripLimit, stripLimit);
      const nextStrip = readCanvasStripRgba(curCanvas, 0, stripLimit);
      if (prevStrip && nextStrip) {
        actualOverlap = findOverlapOffset(
          prevStrip,
          nextStrip,
          prevCanvas.width,
          stripLimit,
          stripLimit,
          expectedOverlap,
          maxJitterPx,
        );
      }
    }

    const offsetY = currentHeight - actualOverlap;
    frameOffsetsPx.push(offsetY);

    const remainingBudget = Math.max(0, maxHeightPx - currentHeight);
    const availableNewHeight = Math.max(0, curCanvas.height - actualOverlap);
    const drawHeight = Math.min(availableNewHeight, remainingBudget);

    if (drawHeight > 0) {
      placements.push({
        canvas: curCanvas,
        actualOverlapPx: actualOverlap,
        dstY: currentHeight,
        drawHeight,
      });
      currentHeight += drawHeight;
    }
  }

  const finalCanvas = createCanvas(targetWidth, Math.max(1, currentHeight));
  const ctx = finalCanvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    for (const part of placements) {
      const drawWidth = Math.min(targetWidth, part.canvas.width);
      ctx.drawImage(
        part.canvas,
        0,
        part.actualOverlapPx,
        drawWidth,
        part.drawHeight,
        0,
        part.dstY,
        drawWidth,
        part.drawHeight,
      );
    }
  }

  return {
    canvas: finalCanvas,
    width: finalCanvas.width,
    height: finalCanvas.height,
    frameOffsetsPx,
  };
}

/**
 * 判断长图是否超过智能切片阈值（默认高宽比 > 2.2）。
 */
export function shouldSmartSlice(
  width: number,
  height: number,
  minAspect: number = DEFAULT_MIN_ASPECT_TO_SLICE,
): boolean {
  return width > 0 && height / width > minAspect;
}

/**
 * 在物理像素画布的 `[minY, maxY]` 区间内优先寻找靠近 `idealY` 的空白行（像素色差极小的水平行），
 * 用于单条超高推文分块时避开腰斩文字行。
 */
export function findBlankRowInCanvas(
  canvas: HTMLCanvasElement,
  idealY: number,
  minY: number,
  maxY: number,
): number | null {
  const safeMin = Math.max(0, Math.floor(minY));
  const safeMax = Math.min(canvas.height - 1, Math.ceil(maxY));
  if (safeMax <= safeMin || canvas.width <= 0) return null;

  const bandHeight = safeMax - safeMin + 1;
  const rgba = readCanvasStripRgba(canvas, safeMin, bandHeight);
  if (!rgba) return null;

  const marginX = Math.floor(canvas.width * 0.06);
  const startX = Math.max(0, marginX);
  const endX = Math.max(startX + 1, canvas.width - marginX);
  const colStep = Math.max(1, Math.floor((endX - startX) / 96));
  const rowStride = canvas.width * 4;

  const rowSpread = new Float32Array(bandHeight);
  const isBlank = new Uint8Array(bandHeight);

  for (let r = 0; r < bandHeight; r++) {
    const base = r * rowStride;
    const refIdx = base + startX * 4;
    const r0 = rgba[refIdx] ?? 0;
    const g0 = rgba[refIdx + 1] ?? 0;
    const b0 = rgba[refIdx + 2] ?? 0;

    let maxDelta = 0;
    let sumDelta = 0;
    let count = 0;
    for (let x = startX; x < endX; x += colStep) {
      const idx = base + x * 4;
      const delta =
        Math.abs((rgba[idx] ?? 0) - r0) +
        Math.abs((rgba[idx + 1] ?? 0) - g0) +
        Math.abs((rgba[idx + 2] ?? 0) - b0);
      if (delta > maxDelta) maxDelta = delta;
      sumDelta += delta;
      count++;
    }
    rowSpread[r] = count > 0 ? sumDelta / count : 0;
    // RGB 三通道总最大偏差 <= 18（平均每通道 <= 6）即判定为纯底色空白行
    isBlank[r] = maxDelta <= 18 ? 1 : 0;
  }

  // 优先选择连续空白带（>= 3 行）的中点，且最靠近 idealY
  let bestBlankY: number | null = null;
  let bestBlankDist = Number.POSITIVE_INFINITY;
  let runStart = -1;
  for (let r = 0; r <= bandHeight; r++) {
    const blank = r < bandHeight && isBlank[r] === 1;
    if (blank && runStart === -1) {
      runStart = r;
    } else if (!blank && runStart !== -1) {
      const runLen = r - runStart;
      if (runLen >= 3) {
        const midY = safeMin + Math.floor((runStart + r - 1) / 2);
        const dist = Math.abs(midY - idealY);
        if (dist < bestBlankDist) {
          bestBlankDist = dist;
          bestBlankY = midY;
        }
      }
      runStart = -1;
    }
  }
  if (bestBlankY !== null) {
    return bestBlankY;
  }

  // 次选：单行空白或像素方差最小行
  let bestY = Math.round(Math.max(safeMin, Math.min(safeMax, idealY)));
  let bestCost = Number.POSITIVE_INFINITY;
  for (let r = 0; r < bandHeight; r++) {
    const y = safeMin + r;
    const cost = (rowSpread[r] ?? 0) + Math.abs(y - idealY) * 0.05;
    if (cost < bestCost) {
      bestCost = cost;
      bestY = y;
    }
  }
  return bestY;
}

/**
 * 规划智能切片纵向区间：
 * - 高宽比 `<= minAspectToSlice`（默认 2.2）时保持整图单页；
 * - 超过阈值时优先沿 `articleBreaks` 推文边界切页，绝不腰斩正常推文文字；
 * - 遇到单条超高推文时，使用可选 `findSafeCutY`（空白行扫描）或安全高度分块。
 */
export function planSmartSlices(
  totalHeight: number,
  width: number,
  articleBreaks: readonly ArticleBreak[],
  targetAspect: number = DEFAULT_SLICE_TARGET_ASPECT,
  minAspectToSlice: number = DEFAULT_MIN_ASPECT_TO_SLICE,
  findSafeCutY?: (idealY: number, minY: number, maxY: number) => number | null,
): SmartSliceRange[] {
  if (totalHeight <= 0 || width <= 0) return [];
  if (!shouldSmartSlice(width, totalHeight, minAspectToSlice)) {
    return [{ index: 1, top: 0, bottom: totalHeight }];
  }

  const safeAspect = targetAspect > 0 ? targetAspect : DEFAULT_SLICE_TARGET_ASPECT;
  const targetHeight = Math.max(1, Math.round(width * safeAspect));
  const maxPageHeight = Math.round(targetHeight * 1.35);
  const minPageHeight = Math.round(targetHeight * 0.45);

  // 收集去重排序后的推文分界点（CSS 逻辑纵坐标）
  const boundarySet = new Set<number>();
  for (const br of articleBreaks) {
    if (br.top > 0 && br.top < totalHeight) boundarySet.add(br.top);
    if (br.bottom > 0 && br.bottom < totalHeight) boundarySet.add(br.bottom);
  }
  const boundaries = Array.from(boundarySet).toSorted((a, b) => a - b);

  const ranges: SmartSliceRange[] = [];
  let cursor = 0;

  while (cursor < totalHeight) {
    const remaining = totalHeight - cursor;
    if (remaining <= maxPageHeight) {
      ranges.push({ index: ranges.length + 1, top: cursor, bottom: totalHeight });
      break;
    }

    const idealCut = cursor + targetHeight;
    const minCut = cursor + minPageHeight;
    const maxCut = Math.min(totalHeight, cursor + maxPageHeight);

    let bestBoundary: number | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const bp of boundaries) {
      if (bp < minCut) continue;
      if (bp > maxCut) break;
      const tail = totalHeight - bp;
      // 避免把极短的尾巴孤立到最后一页
      const orphanPenalty = tail > 0 && tail < minPageHeight * 0.7 ? minPageHeight : 0;
      const score = Math.abs(bp - idealCut) + orphanPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestBoundary = bp;
      }
    }

    let nextCut: number;
    if (bestBoundary !== null) {
      nextCut = bestBoundary;
    } else {
      // 单条超高推文：优先尝试在理想切点附近找空白行，找不到则按安全目标高度分块
      const searchMin = Math.max(minCut, idealCut - Math.round(targetHeight * 0.2));
      const searchMax = Math.min(maxCut, idealCut + Math.round(targetHeight * 0.15));
      const blankCut = findSafeCutY?.(idealCut, searchMin, searchMax);
      if (
        blankCut !== null &&
        blankCut !== undefined &&
        blankCut > cursor &&
        blankCut < totalHeight
      ) {
        nextCut = blankCut;
      } else {
        nextCut = Math.min(totalHeight, idealCut);
      }
    }

    // 防止极端退化死循环
    if (nextCut <= cursor) {
      nextCut = Math.min(totalHeight, cursor + targetHeight);
    }

    ranges.push({ index: ranges.length + 1, top: cursor, bottom: nextCut });
    cursor = nextCut;
  }

  return ranges;
}

function projectAnonymizeZones(
  zones: readonly AnonymizeZone[],
  sliceTop: number,
  sliceBottom: number,
): AnonymizeZone[] {
  const projected: AnonymizeZone[] = [];
  for (const zone of zones) {
    const zTop = Math.max(sliceTop, zone.y);
    const zBottom = Math.min(sliceBottom, zone.y + zone.height);
    if (zBottom - zTop < 2) continue;
    projected.push({
      ...zone,
      y: zTop - sliceTop,
      height: zBottom - zTop,
    });
  }
  return projected;
}

function projectArticleBreaks(
  breaks: readonly ArticleBreak[],
  sliceTop: number,
  sliceBottom: number,
): ArticleBreak[] {
  const projected: ArticleBreak[] = [];
  for (const br of breaks) {
    const bTop = Math.max(sliceTop, br.top);
    const bBottom = Math.min(sliceBottom, br.bottom);
    if (bBottom <= bTop) continue;
    projected.push({
      ...br,
      top: bTop - sliceTop,
      bottom: bBottom - sliceTop,
    });
  }
  return projected;
}

/**
 * 将超长推文截图按智能切片规划拆分为多张带统一外框与可选页码 `1/N` 的分页成品画布。
 */
export function renderSmartSlices(
  shot: CapturedTweetShot,
  prefs: TweetShotPrefs,
  options?: SmartSliceRenderOptions,
): SlicedShotPage[] {
  const targetAspect = options?.targetAspect ?? DEFAULT_SLICE_TARGET_ASPECT;
  const minAspectToSlice = options?.minAspectToSlice ?? DEFAULT_MIN_ASPECT_TO_SLICE;
  const showPageNumber = options?.showPageNumber ?? true;

  const scaleY = shot.height > 0 ? shot.rawCanvas.height / shot.height : shot.dpr || 1;

  const ranges = planSmartSlices(
    shot.height,
    shot.width,
    shot.articleBreaks,
    targetAspect,
    minAspectToSlice,
    (idealY, minY, maxY) => {
      const physY = findBlankRowInCanvas(
        shot.rawCanvas,
        idealY * scaleY,
        minY * scaleY,
        maxY * scaleY,
      );
      return physY === null ? null : physY / scaleY;
    },
  );

  if (ranges.length === 0) return [];
  const total = ranges.length;

  return ranges.map((range) => {
    const sliceCssHeight = Math.max(1, range.bottom - range.top);
    const srcY = Math.max(0, Math.min(shot.rawCanvas.height - 1, Math.round(range.top * scaleY)));
    const srcBottom = Math.max(
      srcY + 1,
      Math.min(shot.rawCanvas.height, Math.round(range.bottom * scaleY)),
    );
    const srcH = Math.max(1, srcBottom - srcY);

    const sliceRaw = createCanvas(shot.rawCanvas.width, srcH);
    const sliceCtx = sliceRaw.getContext('2d');
    if (sliceCtx) {
      sliceCtx.imageSmoothingEnabled = false;
      sliceCtx.drawImage(
        shot.rawCanvas,
        0,
        srcY,
        shot.rawCanvas.width,
        srcH,
        0,
        0,
        shot.rawCanvas.width,
        srcH,
      );
    }

    const sliceShot: CapturedTweetShot = {
      ...shot,
      rawCanvas: sliceRaw,
      height: sliceCssHeight,
      articleBreaks: projectArticleBreaks(shot.articleBreaks, range.top, range.bottom),
      anonymizeZones: projectAnonymizeZones(shot.anonymizeZones, range.top, range.bottom),
    };

    const framed = renderFramedTweetShot(sliceShot, prefs, {
      pageBadge: showPageNumber && total > 1 ? `${range.index}/${total}` : undefined,
    });

    return {
      index: range.index,
      total,
      canvas: framed.canvas,
      width: framed.width,
      height: framed.height,
    };
  });
}
