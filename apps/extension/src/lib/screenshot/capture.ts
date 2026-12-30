/**
 * 原生无损推文长截图主采集编排器：
 * - 单屏可完整容纳目标时走极速路径：最多滚一次对齐 → 等 2 帧 rAF → 仅调 1 次 `captureVisibleTab` 精准裁剪；
 * - 超出一屏的长推或主帖 + 评论串推走分步滚屏采样：保留 ~48px 重叠带供 `stitchViewportFrames` 对齐校验，
 *   兼顾 X 虚拟滚动（边滚边采已可见推文的 `ArticleBreak` 与 `AnonymizeZone`），并设 12000px / 18 片硬上限防 OOM；
 * - 无论成功或失败，`finally` 100% 瞬间还原原滚动位置、临时 DOM 样式与 GPU `ImageBitmap` 句柄。
 */

import { extractTweetIdentity, tweetSelectors } from '@feedsieve/x-adapter';
import { detectContentTheme } from '../content/tone-tokens';
import {
  requestViewportCapture,
  TweetShotCaptureError,
  type CapturedViewportImage,
} from './bridge';
import {
  collectCaptureMetadata,
  collectSingleArticleMetadata,
  prepareDomForCapture,
  waitForTargetImages,
} from './dom-prep';
import { stitchViewportFrames } from './stitch';
import type {
  AnonymizeZone,
  ArticleBreak,
  CapturedTweetShot,
  ShotPageTheme,
  StitchViewportOptions,
  StitchViewportResult,
  TweetShotCaptureProgress,
  ViewportCaptureFrame,
} from './types';

export const MAX_CAPTURE_HEIGHT_CSS = 12_000;
export const MAX_CAPTURE_SLICES = 18;
export const CAPTURE_OVERLAP_CSS_PX = 48;
const VIEWPORT_EDGE_MARGIN_CSS = 8;
const VIRTUAL_GAP_THRESHOLD_CSS = 16;

export interface CaptureTweetShotOptions {
  articles: readonly Element[];
  excludedArticles?: readonly Element[];
  focalArticle?: Element | null;
  cleanMode?: boolean;
  autoExpandMore?: boolean;
  onProgress?: (progress: TweetShotCaptureProgress) => void;
  pageTheme?: ShotPageTheme;
  /** 最大逻辑高度上限（CSS px），默认 12000 */
  maxHeightCss?: number;
  /** 最大分片上限，默认 18 */
  maxSlices?: number;
  /** 相邻分片重叠带（CSS px），默认 48 */
  overlapCssPx?: number;
  /** 仅用于单测注入或自定义桥接 */
  captureViewport?: () => Promise<CapturedViewportImage>;
  stitchFrames?: (
    frames: readonly ViewportCaptureFrame[],
    options?: StitchViewportOptions,
  ) => StitchViewportResult;
  waitForPaint?: () => Promise<void>;
  scrollTo?: (x: number, y: number) => void;
  getScroll?: () => { x: number; y: number };
  getViewport?: () => { width: number; height: number; dpr: number };
  doc?: Document;
}

interface VerticalBand {
  top: number;
  bottom: number;
}

interface RecordedArticleSnapshot {
  frameIndex: number;
  articleBreak: ArticleBreak;
  anonymizeZones: AnonymizeZone[];
}

function defaultWaitForPaint(win: Window | null | undefined): Promise<void> {
  if (!win || typeof win.requestAnimationFrame !== 'function') {
    return new Promise((resolve) => {
      globalThis.setTimeout(resolve, 16);
    });
  }
  return new Promise((resolve) => {
    win.requestAnimationFrame(() => {
      win.requestAnimationFrame(() => resolve());
    });
  });
}

function defaultScrollTo(win: Window | null | undefined, x: number, y: number): void {
  if (!win || typeof win.scrollTo !== 'function') return;
  try {
    win.scrollTo({ left: x, top: y, behavior: 'instant' as ScrollBehavior });
  } catch {
    win.scrollTo(x, y);
  }
}

function defaultGetScroll(win: Window | null | undefined): { x: number; y: number } {
  return {
    x: win?.scrollX ?? win?.pageXOffset ?? 0,
    y: win?.scrollY ?? win?.pageYOffset ?? 0,
  };
}

function defaultGetViewport(
  doc: Document,
  win: Window | null | undefined,
): { width: number; height: number; dpr: number } {
  const width = win?.innerWidth || doc.documentElement?.clientWidth || 1280;
  const height = win?.innerHeight || doc.documentElement?.clientHeight || 800;
  const rawDpr = win?.devicePixelRatio;
  const dpr = typeof rawDpr === 'number' && Number.isFinite(rawDpr) && rawDpr > 0 ? rawDpr : 1;
  return { width, height, dpr };
}

function extractFocalMetadata(
  focal: Element,
  win: Window | null | undefined,
): { handle: string; postId?: string; postUrl: string } {
  const identity = extractTweetIdentity(focal);
  let handle = (identity?.author.handle ?? '').trim().replace(/^@+/, '');
  let postId = identity?.postId;

  const pathname = win?.location?.pathname ?? globalThis.location?.pathname ?? '';
  const pathMatch = /^\/([a-z0-9_]{1,15})\/status\/(\d+)/i.exec(pathname);
  if (pathMatch) {
    if (!postId) postId = pathMatch[2];
    if (!handle && postId === pathMatch[2]) handle = pathMatch[1]!;
  }

  const postUrl =
    handle && postId
      ? `https://x.com/${handle}/status/${postId}`
      : postId
        ? `https://x.com/i/status/${postId}`
        : (win?.location?.href ?? globalThis.location?.href ?? 'https://x.com');

  return {
    handle,
    ...(postId ? { postId } : {}),
    postUrl,
  };
}

function computeUnionBoundsDoc(
  targets: readonly Element[],
  scrollX: number,
  scrollY: number,
): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
  let minLeft = Number.POSITIVE_INFINITY;
  let minTop = Number.POSITIVE_INFINITY;
  let maxRight = Number.NEGATIVE_INFINITY;
  let maxBottom = Number.NEGATIVE_INFINITY;

  for (const el of targets) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    minLeft = Math.min(minLeft, r.left + scrollX);
    minTop = Math.min(minTop, r.top + scrollY);
    maxRight = Math.max(maxRight, r.right + scrollX);
    maxBottom = Math.max(maxBottom, r.bottom + scrollY);
  }

  if (!Number.isFinite(minLeft) || !Number.isFinite(minTop)) {
    throw new TweetShotCaptureError('capture-failed', 'Target tweet has empty bounding box');
  }

  return {
    left: minLeft,
    top: minTop,
    right: maxRight,
    bottom: maxBottom,
    width: Math.max(1, maxRight - minLeft),
    height: Math.max(1, maxBottom - minTop),
  };
}

/**
 * 构建待采样的纵向区间列表：
 * - 无排除评论时永远保持单一连续区间，保留推文间串推连接线与分隔线；
 * - 若有排除评论且 X 虚拟列表的绝对定位在排除处留下大空洞（> 16px），则自动拆分为多个紧凑连续带无缝拼接。
 */
function buildCaptureBands(
  targets: readonly Element[],
  excludedCount: number,
  scrollY: number,
  unionTop: number,
  unionBottom: number,
  maxHeightCss: number,
): VerticalBand[] {
  const cappedEnd = Math.min(unionBottom, unionTop + maxHeightCss);
  if (excludedCount === 0 || targets.length <= 1) {
    return [{ top: unionTop, bottom: cappedEnd }];
  }

  const intervals = targets
    .map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top + scrollY, bottom: r.bottom + scrollY, height: r.height };
    })
    .filter((item) => item.height > 0)
    .toSorted((a, b) => a.top - b.top);

  if (intervals.length <= 1) {
    return [{ top: unionTop, bottom: cappedEnd }];
  }

  const bands: VerticalBand[] = [];
  let remainingBudget = maxHeightCss;
  let current: VerticalBand = {
    top: intervals[0]!.top,
    bottom: Math.min(intervals[0]!.bottom, intervals[0]!.top + remainingBudget),
  };

  for (let i = 1; i < intervals.length; i += 1) {
    const next = intervals[i]!;
    const gap = next.top - current.bottom;
    if (gap > VIRTUAL_GAP_THRESHOLD_CSS) {
      bands.push(current);
      remainingBudget -= current.bottom - current.top;
      if (remainingBudget <= 1) break;
      current = {
        top: next.top,
        bottom: Math.min(next.bottom, next.top + remainingBudget),
      };
    } else {
      const maxBottom = current.top + remainingBudget;
      current.bottom = Math.min(Math.max(current.bottom, next.bottom), maxBottom);
    }
  }

  const last = bands[bands.length - 1];
  if (!last || last !== current) {
    if (current.bottom > current.top + 0.5) {
      bands.push(current);
    }
  }

  return bands.length > 0 ? bands : [{ top: unionTop, bottom: cappedEnd }];
}

function resolveScale(
  shot: CapturedViewportImage,
  viewportW: number,
  viewportH: number,
  fallbackDpr: number,
): { scaleX: number; scaleY: number; effectiveDpr: number } {
  const scaleX = viewportW > 0 && shot.width > 0 ? shot.width / viewportW : fallbackDpr;
  const scaleY = viewportH > 0 && shot.height > 0 ? shot.height / viewportH : fallbackDpr;
  const effectiveDpr = Number.isFinite(scaleX) && scaleX > 0 ? scaleX : fallbackDpr;
  return {
    scaleX: Number.isFinite(scaleX) && scaleX > 0 ? scaleX : fallbackDpr,
    scaleY: Number.isFinite(scaleY) && scaleY > 0 ? scaleY : fallbackDpr,
    effectiveDpr,
  };
}

function buildCropRect(
  shot: CapturedViewportImage,
  leftCss: number,
  topCss: number,
  widthCss: number,
  heightCss: number,
  scaleX: number,
  scaleY: number,
): ViewportCaptureFrame['crop'] {
  const x = Math.max(0, Math.min(Math.max(0, shot.width - 1), Math.round(leftCss * scaleX)));
  const y = Math.max(0, Math.min(Math.max(0, shot.height - 1), Math.round(topCss * scaleY)));
  const width = Math.max(1, Math.min(shot.width - x, Math.round(widthCss * scaleX)));
  const height = Math.max(1, Math.min(shot.height - y, Math.round(heightCss * scaleY)));
  return { x, y, width, height };
}

function clampArticleBreaks(breaks: readonly ArticleBreak[], maxHeightCss: number): ArticleBreak[] {
  return breaks
    .toSorted((a, b) => a.index - b.index)
    .map((item) => {
      const top = Math.max(0, Math.min(maxHeightCss, item.top));
      const bottom = Math.max(top, Math.min(maxHeightCss, item.bottom));
      return { ...item, top, bottom };
    });
}

function clampAnonymizeZones(
  zones: readonly AnonymizeZone[],
  maxWidthCss: number,
  maxHeightCss: number,
): AnonymizeZone[] {
  const out: AnonymizeZone[] = [];
  for (const zone of zones) {
    const x = Math.max(0, Math.min(maxWidthCss, zone.x));
    const y = Math.max(0, Math.min(maxHeightCss, zone.y));
    const width = Math.min(maxWidthCss - x, zone.width);
    const height = Math.min(maxHeightCss - y, zone.height);
    if (width > 0.5 && height > 0.5) {
      out.push({ x, y, width, height, kind: zone.kind });
    }
  }
  return out;
}

/**
 * 采集单条或多条推文的无损原生截图，自动处理单屏极速路径、长图滚屏拼接、
 * X 虚拟滚动元数据追踪以及 100% DOM / 滚动位置还原。
 */
export async function captureTweetShot(
  options: CaptureTweetShotOptions,
): Promise<CapturedTweetShot> {
  const doc = options.doc ?? document;
  const win = doc.defaultView ?? globalThis.window;
  const targets = options.articles.filter((el) => el.isConnected || doc.contains(el));
  if (targets.length === 0) {
    throw new TweetShotCaptureError('capture-failed', 'No connected target articles to capture');
  }

  const focal = options.focalArticle ?? targets[0]!;
  const excludedArticles = options.excludedArticles ?? [];
  const cleanMode = options.cleanMode ?? true;
  const autoExpandMore = options.autoExpandMore ?? true;
  const maxHeightCss = Math.max(200, options.maxHeightCss ?? MAX_CAPTURE_HEIGHT_CSS);
  const maxSlices = Math.max(1, options.maxSlices ?? MAX_CAPTURE_SLICES);
  const overlapCssPref = Math.max(0, options.overlapCssPx ?? CAPTURE_OVERLAP_CSS_PX);

  const captureViewport = options.captureViewport ?? (() => requestViewportCapture());
  const stitchFrames = options.stitchFrames ?? stitchViewportFrames;
  const waitForPaint = options.waitForPaint ?? (() => defaultWaitForPaint(win));
  const scrollTo = options.scrollTo ?? ((x: number, y: number) => defaultScrollTo(win, x, y));
  const getScroll = options.getScroll ?? (() => defaultGetScroll(win));
  const getViewport = options.getViewport ?? (() => defaultGetViewport(doc, win));

  const focalMeta = extractFocalMetadata(focal, win);
  const pageTheme = options.pageTheme ?? detectContentTheme(doc);
  const originalScroll = getScroll();
  const capturedBitmaps: CapturedViewportImage[] = [];

  // 记录目标列表的 postId 映射，兼容 X 虚拟滚动回收/重建 DOM 节点时按 postId 复查
  const targetPostIds = targets.map((el) => extractTweetIdentity(el)?.postId);

  options.onProgress?.({ stage: 'preparing', current: 0 });
  const prep = await prepareDomForCapture(targets, {
    excludedArticles,
    cleanMode,
    autoExpandMore,
    doc,
  });

  try {
    await waitForPaint();

    const viewport = getViewport();
    const startScroll = getScroll();
    const union = computeUnionBoundsDoc(targets, startScroll.x, startScroll.y);
    const bands = buildCaptureBands(
      targets,
      excludedArticles.length,
      startScroll.y,
      union.top,
      union.bottom,
      maxHeightCss,
    );

    const isSingleScreen =
      bands.length === 1 && bands[0]!.bottom - bands[0]!.top <= viewport.height - 2;

    if (isSingleScreen) {
      const band = bands[0]!;
      const bandHeight = band.bottom - band.top;
      const curScroll = getScroll();
      const visTop = band.top - curScroll.y;
      const visBottom = band.bottom - curScroll.y;

      // 仅当目标未完整落入当前视口时才滚动一次居中对齐
      if (visTop < 0 || visBottom > viewport.height) {
        const topPad = Math.min(24, Math.max(0, Math.floor((viewport.height - bandHeight) / 2)));
        scrollTo(originalScroll.x, Math.max(0, Math.floor(band.top - topPad)));
        await waitForPaint();
      }

      const liveScroll = getScroll();
      const liveUnion = computeUnionBoundsDoc(targets, liveScroll.x, liveScroll.y);
      const cropLeftCss = Math.max(0, liveUnion.left - liveScroll.x);
      const cropTopCss = Math.max(0, liveUnion.top - liveScroll.y);
      const cropWidthCss = Math.min(viewport.width - cropLeftCss, liveUnion.width);
      const cropHeightCss = Math.min(viewport.height - cropTopCss, liveUnion.height, maxHeightCss);

      options.onProgress?.({ stage: 'capturing', current: 1, total: 1 });
      const shot = await captureViewport();
      capturedBitmaps.push(shot);

      const { scaleX, scaleY, effectiveDpr } = resolveScale(
        shot,
        viewport.width,
        viewport.height,
        viewport.dpr,
      );
      const crop = buildCropRect(
        shot,
        cropLeftCss,
        cropTopCss,
        cropWidthCss,
        cropHeightCss,
        scaleX,
        scaleY,
      );

      const { articleBreaks, anonymizeZones } = collectCaptureMetadata(
        targets,
        focalMeta.handle,
        cropTopCss,
        effectiveDpr,
        {
          baseLeft: cropLeftCss,
          focalArticle: focal,
          focalPostId: focalMeta.postId,
        },
      );

      options.onProgress?.({ stage: 'stitching', current: 1, total: 1 });
      const stitched = stitchFrames([{ source: shot.image, crop }], {
        maxHeightPx: Math.round(maxHeightCss * effectiveDpr),
      });

      const finalWidthCss = stitched.width / effectiveDpr;
      const finalHeightCss = stitched.height / effectiveDpr;

      return {
        rawCanvas: stitched.canvas,
        width: finalWidthCss,
        height: finalHeightCss,
        dpr: effectiveDpr,
        postUrl: focalMeta.postUrl,
        handle: focalMeta.handle,
        ...(focalMeta.postId ? { postId: focalMeta.postId } : {}),
        pageTheme,
        articleBreaks: clampArticleBreaks(articleBreaks, finalHeightCss),
        anonymizeZones: clampAnonymizeZones(anonymizeZones, finalWidthCss, finalHeightCss),
        articleCount: targets.length,
      };
    }

    // 多屏长推 / 主帖 + 评论串推：分步滚屏采样 + 重叠带像素对齐拼接
    const overlapCss = Math.min(overlapCssPref, Math.floor(viewport.height * 0.25));
    const usableH = Math.max(120, viewport.height - VIEWPORT_EDGE_MARGIN_CSS * 2);
    const stepCss = Math.max(80, usableH - overlapCss);
    const totalBandsCss = bands.reduce((acc, b) => acc + Math.max(0, b.bottom - b.top), 0);
    const estimatedSlices = Math.min(maxSlices, Math.max(1, Math.ceil(totalBandsCss / stepCss)));

    const frames: ViewportCaptureFrame[] = [];
    const recordedSnapshots = new Map<number, RecordedArticleSnapshot>();
    let effectiveDpr = viewport.dpr;
    let totalCapturedCssH = 0;

    const findLiveTargetElement = (idx: number): Element | null => {
      const original = targets[idx]!;
      if (original.isConnected && doc.contains(original)) return original;
      const wantedId = targetPostIds[idx];
      if (!wantedId) return null;
      for (const candidate of doc.querySelectorAll(tweetSelectors.article)) {
        if (extractTweetIdentity(candidate)?.postId === wantedId) return candidate;
      }
      return null;
    };

    for (let bandIdx = 0; bandIdx < bands.length; bandIdx += 1) {
      const band = bands[bandIdx]!;
      let prevSliceDocBottom = band.top;
      let isFirstSliceOfBand = true;

      while (
        prevSliceDocBottom < band.bottom - 0.5 &&
        frames.length < maxSlices &&
        totalCapturedCssH < maxHeightCss - 0.5
      ) {
        const sliceDocTop = isFirstSliceOfBand
          ? band.top
          : Math.max(band.top, prevSliceDocBottom - overlapCss);
        const desiredScrollY = Math.max(0, Math.floor(sliceDocTop - VIEWPORT_EDGE_MARGIN_CSS));
        scrollTo(originalScroll.x, desiredScrollY);
        await waitForPaint();

        const liveScroll = getScroll();
        const liveViewport = getViewport();
        const visDocTop = Math.max(sliceDocTop, liveScroll.y);
        const visDocBottom = Math.min(band.bottom, liveScroll.y + liveViewport.height);
        if (visDocBottom <= visDocTop + 0.5) break;

        // 滚到新片段时，若可见推文内有懒加载图片，短等解码避免白块
        const visibleTargets: Element[] = [];
        for (let i = 0; i < targets.length; i += 1) {
          const el = findLiveTargetElement(i);
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (r.bottom > 0 && r.top < liveViewport.height) {
            visibleTargets.push(el);
          }
        }
        if (visibleTargets.length > 0) {
          await waitForTargetImages(visibleTargets, 1_200);
        }

        const expectedOverlapCss = isFirstSliceOfBand
          ? 0
          : Math.max(0, prevSliceDocBottom - visDocTop);
        const remainingCssBudget = Math.max(0, maxHeightCss - totalCapturedCssH);
        const cropLeftCss = Math.max(0, union.left - liveScroll.x);
        const cropTopCss = Math.max(0, visDocTop - liveScroll.y);
        const maxSliceCssH = Math.min(
          liveViewport.height - cropTopCss,
          visDocBottom - visDocTop,
          remainingCssBudget + expectedOverlapCss,
        );
        if (maxSliceCssH <= 0.5) break;

        const nextFrameIndex = frames.length;
        options.onProgress?.({
          stage: 'capturing',
          current: nextFrameIndex + 1,
          total: Math.max(estimatedSlices, nextFrameIndex + 1),
        });
        const shot = await captureViewport();
        capturedBitmaps.push(shot);

        const {
          scaleX,
          scaleY,
          effectiveDpr: frameDpr,
        } = resolveScale(shot, liveViewport.width, liveViewport.height, liveViewport.dpr);
        if (nextFrameIndex === 0) effectiveDpr = frameDpr;

        const cropWidthCss = Math.min(liveViewport.width - cropLeftCss, union.width);
        const crop = buildCropRect(
          shot,
          cropLeftCss,
          cropTopCss,
          cropWidthCss,
          maxSliceCssH,
          scaleX,
          scaleY,
        );
        const expectedOverlapPx = Math.round(expectedOverlapCss * scaleY);

        frames.push({
          source: shot.image,
          crop,
          expectedOverlapPx,
        });

        // 记录当前帧内所有可见目标推文的相对坐标（相对本帧 crop 顶部，拼完后叠加 frameOffsetsPx 精准归位）
        for (let i = 0; i < targets.length; i += 1) {
          if (recordedSnapshots.has(i)) continue;
          const el = findLiveTargetElement(i);
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (r.height <= 0) continue;
          // 当推文顶部落在本帧裁剪区范围内（或本帧覆盖了它的主体）即锁定采集
          const intersectsCrop = r.bottom > cropTopCss && r.top < cropTopCss + maxSliceCssH;
          if (!intersectsCrop) continue;

          const meta = collectSingleArticleMetadata({
            article: el,
            index: i,
            focalHandle: focalMeta.handle,
            baseTop: cropTopCss,
            baseLeft: cropLeftCss,
            dpr: effectiveDpr,
            focalArticle: focal,
            focalPostId: focalMeta.postId,
            clampToZero: false,
          });
          recordedSnapshots.set(i, {
            frameIndex: nextFrameIndex,
            articleBreak: meta.articleBreak,
            anonymizeZones: meta.anonymizeZones,
          });
        }

        const nextBottom = visDocTop + maxSliceCssH;
        const netAddedCss = Math.max(0, maxSliceCssH - expectedOverlapCss);
        totalCapturedCssH += netAddedCss;

        if (!isFirstSliceOfBand && nextBottom <= prevSliceDocBottom + 0.5) {
          // 页面已滚到底无法继续前进，跳出防止死循环
          break;
        }
        prevSliceDocBottom = nextBottom;
        isFirstSliceOfBand = false;
      }
    }

    if (frames.length === 0) {
      throw new TweetShotCaptureError('capture-failed', 'No viewport frames captured');
    }

    options.onProgress?.({
      stage: 'stitching',
      current: frames.length,
      total: frames.length,
    });
    const stitched = stitchFrames(frames, {
      maxHeightPx: Math.round(maxHeightCss * effectiveDpr),
    });

    const finalWidthCss = stitched.width / effectiveDpr;
    const finalHeightCss = stitched.height / effectiveDpr;

    const finalBreaks: ArticleBreak[] = [];
    const finalZones: AnonymizeZone[] = [];

    for (const snap of recordedSnapshots.values()) {
      const frameOffsetCss = (stitched.frameOffsetsPx[snap.frameIndex] ?? 0) / effectiveDpr;
      finalBreaks.push({
        ...snap.articleBreak,
        top: snap.articleBreak.top + frameOffsetCss,
        bottom: snap.articleBreak.bottom + frameOffsetCss,
      });
      for (const zone of snap.anonymizeZones) {
        finalZones.push({
          ...zone,
          y: zone.y + frameOffsetCss,
        });
      }
    }

    return {
      rawCanvas: stitched.canvas,
      width: finalWidthCss,
      height: finalHeightCss,
      dpr: effectiveDpr,
      postUrl: focalMeta.postUrl,
      handle: focalMeta.handle,
      ...(focalMeta.postId ? { postId: focalMeta.postId } : {}),
      pageTheme,
      articleBreaks: clampArticleBreaks(finalBreaks, finalHeightCss),
      anonymizeZones: clampAnonymizeZones(finalZones, finalWidthCss, finalHeightCss),
      articleCount: targets.length,
    };
  } finally {
    for (const shot of capturedBitmaps) {
      shot.close();
    }
    prep.restore();
    scrollTo(originalScroll.x, originalScroll.y);
  }
}
