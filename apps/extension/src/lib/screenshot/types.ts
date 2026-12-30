/**
 * 原生无损推文长截图 V1 统一类型契约。
 *
 * 坐标约定：
 * - `CapturedTweetShot.rawCanvas` 为物理像素画布（`rawCanvas.width × rawCanvas.height`）。
 * - `CapturedTweetShot.width` / `height`、`ArticleBreak.top` / `bottom`、`AnonymizeZone.x/y/width/height`
 *   均采用相对原始拼接图左上角的 CSS 逻辑像素坐标（映射物理像素时乘以 `dpr`）。
 * - `ViewportCaptureFrame.crop` 与 `expectedOverlapPx` 采用捕获位图的物理像素坐标。
 * - `FramedShotResult` 与 `SlicedShotPage` 的 `width` / `height` 为输出 `canvas` 的物理像素尺寸。
 */

export const SHOT_FRAME_STYLES = [
  'auto',
  'soft-gray',
  'pure-white',
  'dark',
  'slate',
  'none',
] as const;

export type ShotFrameStyle = (typeof SHOT_FRAME_STYLES)[number];

export type ShotPageTheme = 'light' | 'dim' | 'dark';

export interface TweetShotPrefs {
  frame: ShotFrameStyle;
  cleanMode: boolean;
  anonymizeReplies: boolean;
  showSourceUrl: boolean;
  showQrCode: boolean;
  autoExpandMore: boolean;
}

/** 需打码的路人评论敏感区域（相对原始拼接图左上角的 CSS 逻辑像素坐标）。 */
export interface AnonymizeZone {
  x: number;
  y: number;
  width: number;
  height: number;
  kind: 'avatar' | 'identity';
}

/** 每条推文在原始拼接图中的纵向区间（相对原始拼接图顶部的 CSS 逻辑像素坐标）。 */
export interface ArticleBreak {
  /** 从 0 开始的推文序号 */
  index: number;
  postId?: string;
  top: number;
  bottom: number;
  isFocal: boolean;
  isAuthor: boolean;
}

/** 无损截屏并拼接后的原始长图与元数据。 */
export interface CapturedTweetShot {
  /** 拼接后的物理像素原始画布 */
  rawCanvas: HTMLCanvasElement;
  /** CSS 逻辑宽度 */
  width: number;
  /** CSS 逻辑高度 */
  height: number;
  /** 采集时使用的设备像素比 */
  dpr: number;
  /** 规范化原帖链接，如 https://x.com/handle/status/123 */
  postUrl: string;
  /** 主帖作者 handle（不含 @） */
  handle: string;
  postId?: string;
  pageTheme: ShotPageTheme;
  articleBreaks: ArticleBreak[];
  anonymizeZones: AnonymizeZone[];
  articleCount: number;
}

/** 装裱渲染结果（`width` / `height` 与 `canvas` 物理像素尺寸一致）。 */
export interface FramedShotResult {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

/** 智能切片后的单页装裱结果（`index` 为从 1 开始的页码，`1..total`）。 */
export interface SlicedShotPage {
  index: number;
  total: number;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

/** 打开推文截图工作流的入口选项。 */
export interface TweetShotOpenOptions {
  lang: 'zh' | 'en';
  pageTheme: ShotPageTheme;
  silent?: boolean;
  isFocal?: boolean;
}

/** 单次视口截图切片，供 `stitchViewportFrames` 按物理像素裁剪与对齐拼接。 */
export interface ViewportCaptureFrame {
  source: ImageBitmap | HTMLCanvasElement | HTMLImageElement;
  /** 待从 `source` 裁取的物理像素矩形 */
  crop: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  /** 与上一帧理论重叠的物理像素高度（首帧省略或为 0） */
  expectedOverlapPx?: number;
}

export interface StitchViewportOptions {
  /** 允许的物理像素最大总高度（防 OOM），默认不裁剪 */
  maxHeightPx?: number;
  /** 重叠带行差分对齐微调容差（±px），默认 6 */
  maxOverlapJitterPx?: number;
}

export interface StitchViewportResult {
  canvas: HTMLCanvasElement;
  /** 物理像素宽 */
  width: number;
  /** 物理像素高 */
  height: number;
  /** 每一帧 `crop.y === 0` 在拼接后物理画布中的起始 Y 坐标 */
  frameOffsetsPx: number[];
}

/** 智能切片规划区间（CSS 逻辑像素，对应原始拼接图纵向区间）。 */
export interface SmartSliceRange {
  /** 从 1 开始的页码 */
  index: number;
  top: number;
  bottom: number;
}

export interface FrameRenderOptions {
  /** 右下角极简页码角标（如 "1/3"），不传则不绘制 */
  pageBadge?: string;
}

export interface SmartSliceRenderOptions {
  /** 单页目标高宽比（height / width），默认 4 / 3 */
  targetAspect?: number;
  /** 触发多页切片的最小高宽比（height / width），默认 2.2 */
  minAspectToSlice?: number;
  /** 是否在每页右下角绘制极简页码（1/N），默认 true */
  showPageNumber?: boolean;
}

export interface QrMatrix {
  size: number;
  /** 长度 `size * size`，行优先，1 表示深色模块，0 表示浅色模块 */
  modules: Uint8Array;
}

export interface TweetShotCaptureProgress {
  stage: 'preparing' | 'capturing' | 'stitching';
  current: number;
  total?: number;
}
