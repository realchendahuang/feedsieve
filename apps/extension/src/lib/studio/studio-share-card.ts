/**
 * 创作者工作室 & 365 天足迹 Tone UI 2× 离线战报分享卡（纯前端 Canvas，绝不上传）。
 *
 * - 3 套克制 Tone UI 衬底：`paper`（宣纸白）/ `carbon`（碳黑）/ `obsidian-gold`（鎏金黑）
 * - 2 种画幅：`16:9`（1600×900，适合 X 单图横幅）/ `4:5`（1080×1350，适合竖版月报）
 * - 2 套版式：
 *   1. `drawYearHeatmapPoster`：365 天创作与爆款足迹热力图（4 档翠绿 + 3× 鎏金 + ≥10× 星标）
 *   2. `drawStudioReportPoster`：14 天 / 90 天创作战报（**默认隐藏一切美元金额**，仅用户勾选 `includeDollars` 时渲染）
 */
import type { YearHeatmapData } from '@feedsieve/metrics';
import { BRAND_COBALT } from '../content/tone-tokens';
import { formatCount } from '../insight/format';
import type { UiLanguage } from '../platform/i18n';
import {
  CARD_FONT,
  canvasToBlob,
  drawAvatar,
  loadAvatar,
  roundRect,
  wrapText,
} from '../share/canvas-kit';

export type StudioCardTheme = 'paper' | 'carbon' | 'obsidian-gold';
export type StudioCardRatio = '16:9' | '4:5';

interface ThemePalette {
  bg: string;
  cardBg: string;
  cardStroke: string;
  ink: string;
  sub: string;
  muted: string;
  accent: string;
  accentSoft: string;
  gridLine: string;
  glow: string | null;
  heatEmpty: string;
  heatLevels: readonly [string, string, string, string];
  heatOutlier: string;
  heatOutlierStroke: string;
  heatSuper: string;
  avatarRing: string;
}

const PALETTES: Record<StudioCardTheme, ThemePalette> = {
  paper: {
    bg: BRAND_COBALT.lightBg,
    cardBg: BRAND_COBALT.lightSurface,
    cardStroke: 'rgba(26, 26, 23, 0.09)',
    ink: BRAND_COBALT.lightPrimary,
    sub: '#504f4a',
    muted: '#63625d',
    accent: BRAND_COBALT.lightAccent,
    accentSoft: BRAND_COBALT.lightAccentSoft,
    gridLine: 'rgba(26, 26, 23, 0.04)',
    glow: null,
    heatEmpty: '#eeeeea',
    heatLevels: ['#cde8db', '#52b788', '#1a7e64', '#145a47'],
    heatOutlier: '#d99b18',
    heatOutlierStroke: 'rgba(138, 79, 0, 0.5)',
    heatSuper: '#ffc53d',
    avatarRing: BRAND_COBALT.lightAccentBorder,
  },
  carbon: {
    bg: BRAND_COBALT.darkBg,
    cardBg: BRAND_COBALT.darkSurface,
    cardStroke: 'rgba(240, 240, 236, 0.1)',
    ink: BRAND_COBALT.darkPrimary,
    sub: '#b3b1a9',
    muted: '#929088',
    accent: BRAND_COBALT.darkAccent,
    accentSoft: BRAND_COBALT.darkAccentSoft,
    gridLine: 'rgba(240, 240, 236, 0.04)',
    glow: 'rgba(24, 86, 206, 0.12)',
    heatEmpty: '#222220',
    heatLevels: ['#143326', '#17785e', '#29a383', '#1fd8a4'],
    heatOutlier: '#ffc53d',
    heatOutlierStroke: 'rgba(255, 202, 22, 0.65)',
    heatSuper: '#ffe07a',
    avatarRing: BRAND_COBALT.darkAccentBorder,
  },
  'obsidian-gold': {
    bg: '#111110',
    cardBg: '#191918',
    cardStroke: 'rgba(255, 197, 61, 0.2)',
    ink: '#f0f0ec',
    sub: '#d2d0c9',
    muted: '#929088',
    accent: '#ffc53d',
    accentSoft: 'rgba(255, 197, 61, 0.14)',
    gridLine: 'rgba(255, 197, 61, 0.04)',
    glow: 'rgba(255, 197, 61, 0.14)',
    heatEmpty: '#222220',
    heatLevels: ['#143326', '#17785e', '#29a383', '#1fd8a4'],
    heatOutlier: '#ffc53d',
    heatOutlierStroke: 'rgba(255, 224, 122, 0.72)',
    heatSuper: '#ffe07a',
    avatarRing: 'rgba(255, 197, 61, 0.58)',
  },
};

const COPY = {
  zh: {
    heatmapTitle: '365 天创作与爆款足迹',
    reportTitle: (days: number) => `${days} 天创作战报`,
    totalPosts: '原创发帖',
    currentStreak: '当前连更',
    longestStreak: '最长连更',
    outlierDays: '3× 爆款天',
    daysUnit: '天',
    postsUnit: '条',
    legendLess: '少',
    legendMore: '多',
    legendOutlier: '3× 爆款',
    legendSuper: '10× 超爆',
    coverageFrom: (date: string) => `本机已采集样本自 ${date} 起`,
    views: '总曝光',
    verifiedShare: (pct: string) => `蓝V占 ${pct}`,
    netFollows: '净涨粉',
    followersSub: (total: string) => `总粉 ${total}`,
    contentFollows: '内容涨粉',
    replyWater: (pct: string) => `回复占展 ${pct}`,
    activeFollowers: '24h 活跃粉',
    rpmLabel: '实发校准单价',
    cycleEstLabel: '本期区间参考',
    totalEarnedLabel: '累计实发',
    topPostsTitle: '代表内容',
    followsGain: (n: string) => `+${n} 涨粉`,
    bookmarksGain: (n: string) => `${n} 收藏`,
    articleBadge: '长文章',
    footer: '福滤娃 FeedSieve · feedsieve.win',
    months: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'],
  },
  en: {
    heatmapTitle: '365-Day Posting & Outlier Footprint',
    reportTitle: (days: number) => `${days}D Creator Report`,
    totalPosts: 'Original posts',
    currentStreak: 'Current streak',
    longestStreak: 'Longest streak',
    outlierDays: '3× outlier days',
    daysUnit: 'd',
    postsUnit: '',
    legendLess: 'Less',
    legendMore: 'More',
    legendOutlier: '3× outlier',
    legendSuper: '10× super',
    coverageFrom: (date: string) => `Local samples since ${date}`,
    views: 'Impressions',
    verifiedShare: (pct: string) => `Verified ${pct}`,
    netFollows: 'Net follows',
    followersSub: (total: string) => `${total} total`,
    contentFollows: 'Post follows',
    replyWater: (pct: string) => `Replies ${pct}`,
    activeFollowers: '24h active',
    rpmLabel: 'Calibrated RPM',
    cycleEstLabel: 'Cycle est.',
    totalEarnedLabel: 'Total paid',
    topPostsTitle: 'Top posts',
    followsGain: (n: string) => `+${n} follows`,
    bookmarksGain: (n: string) => `${n} saves`,
    articleBadge: 'Article',
    footer: 'FeedSieve · feedsieve.win',
    months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  },
} as const;

export function canvasDimensionsForRatio(ratio: StudioCardRatio): {
  width: number;
  height: number;
} {
  return ratio === '16:9' ? { width: 1600, height: 900 } : { width: 1080, height: 1350 };
}

function paintBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: ThemePalette,
): void {
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, w, h);

  if (palette.glow) {
    const glow = ctx.createRadialGradient(w * 0.82, 120, 30, w * 0.82, 120, Math.max(w, h) * 0.55);
    glow.addColorStop(0, palette.glow);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  }

  ctx.strokeStyle = palette.gridLine;
  ctx.lineWidth = 1;
  const step = 64;
  for (let x = 0; x <= w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
}

function drawHeader(
  ctx: CanvasRenderingContext2D,
  opts: {
    pad: number;
    w: number;
    title: string;
    dateLabel: string;
    handle: string;
    displayName?: string;
    avatar: ImageBitmap | null;
    palette: ThemePalette;
    compact: boolean;
  },
): number {
  const { pad, w, title, dateLabel, handle, displayName, avatar, palette, compact } = opts;
  const topY = compact ? 64 : 84;

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.accent;
  ctx.font = `600 ${compact ? 26 : 30}px ${CARD_FONT}`;
  ctx.fillText(title, pad, topY);

  ctx.textAlign = 'right';
  ctx.fillStyle = palette.muted;
  ctx.font = `500 ${compact ? 22 : 26}px ${CARD_FONT}`;
  ctx.fillText(dateLabel, w - pad, topY);
  ctx.textAlign = 'left';

  const avatarY = topY + (compact ? 26 : 36);
  const avatarSize = compact ? 76 : 92;
  const cleanHandle = handle.replace(/^@/, '');
  const initial = Array.from(displayName?.trim() || cleanHandle)[0]?.toUpperCase() ?? '?';
  drawAvatar(ctx, avatar, pad, avatarY, avatarSize, initial, palette.avatarRing);

  const nameX = pad + avatarSize + 24;
  const name = displayName?.trim() || `@${cleanHandle}`;
  ctx.fillStyle = palette.ink;
  ctx.font = `600 ${compact ? 38 : 46}px ${CARD_FONT}`;
  const nameText = wrapText(ctx, name, w - pad - nameX, 1)[0] ?? name;
  ctx.fillText(nameText, nameX, avatarY + (compact ? 36 : 44));

  ctx.fillStyle = palette.sub;
  ctx.font = `500 ${compact ? 24 : 28}px ${CARD_FONT}`;
  ctx.fillText(`@${cleanHandle}`, nameX, avatarY + (compact ? 68 : 80));

  return avatarY + avatarSize + (compact ? 32 : 42);
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pad: number,
  leftNote: string | null,
  footer: string,
  palette: ThemePalette,
): void {
  const y = h - Math.round(pad * 0.56);
  ctx.font = `500 24px ${CARD_FONT}`;
  ctx.fillStyle = palette.muted;
  ctx.textAlign = 'left';
  if (leftNote) ctx.fillText(leftNote, pad, y);
  ctx.textAlign = 'right';
  ctx.fillText(footer, w - pad, y);
  ctx.textAlign = 'left';
}

export interface YearHeatmapPosterInput {
  handle: string;
  displayName?: string;
  avatarUrl?: string;
  heatmap: YearHeatmapData;
  theme: StudioCardTheme;
  ratio: StudioCardRatio;
  lang: UiLanguage;
}

export async function drawYearHeatmapPoster(
  input: YearHeatmapPosterInput,
): Promise<HTMLCanvasElement> {
  const { width: W, height: H } = canvasDimensionsForRatio(input.ratio);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const palette = PALETTES[input.theme];
  const t = COPY[input.lang];
  const avatar = await loadAvatar(input.avatarUrl);
  const isWide = input.ratio === '16:9';
  const pad = isWide ? 72 : 68;

  paintBackdrop(ctx, W, H, palette);

  let y = drawHeader(ctx, {
    pad,
    w: W,
    title: t.heatmapTitle,
    dateLabel: `${input.heatmap.startDate} – ${input.heatmap.endDate}`,
    handle: input.handle,
    displayName: input.displayName,
    avatar,
    palette,
    compact: isWide,
  });

  // 4 格 KPI 卡片
  const kpis: Array<{ label: string; value: string; accent?: boolean }> = [
    {
      label: t.totalPosts,
      value: `${formatCount(input.heatmap.totalPosts, input.lang) || '0'}${t.postsUnit ? ` ${t.postsUnit}` : ''}`,
    },
    {
      label: t.currentStreak,
      value: `${input.heatmap.currentStreak} ${t.daysUnit}`,
    },
    {
      label: t.longestStreak,
      value: `${input.heatmap.longestStreak} ${t.daysUnit}`,
    },
    {
      label: t.outlierDays,
      value: `${input.heatmap.outlierDays} ${t.daysUnit}`,
      accent: input.heatmap.outlierDays > 0,
    },
  ];
  const kpiGap = 18;
  const kpiCols = isWide ? 4 : 2;
  const kpiRows = isWide ? 1 : 2;
  const kpiW = (W - pad * 2 - kpiGap * (kpiCols - 1)) / kpiCols;
  const kpiH = isWide ? 116 : 138;

  kpis.forEach((kpi, idx) => {
    const col = idx % kpiCols;
    const row = Math.floor(idx / kpiCols);
    const x = pad + col * (kpiW + kpiGap);
    const ky = y + row * (kpiH + kpiGap);
    roundRect(ctx, x, ky, kpiW, kpiH, 18);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = palette.cardStroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = palette.muted;
    ctx.font = `600 ${isWide ? 22 : 24}px ${CARD_FONT}`;
    ctx.fillText(kpi.label, x + 24, ky + (isWide ? 40 : 46));

    ctx.fillStyle = kpi.accent ? palette.heatOutlier : palette.ink;
    ctx.font = `600 ${isWide ? 42 : 50}px ${CARD_FONT}`;
    ctx.fillText(kpi.value, x + 24, ky + (isWide ? 94 : 112));
  });

  y += kpiRows * kpiH + (kpiRows - 1) * kpiGap + (isWide ? 28 : 42);

  // 53×7 热力图主容器
  const cardW = W - pad * 2;
  const cardH = isWide ? 344 : 520;
  roundRect(ctx, pad, y, cardW, cardH, 24);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.strokeStyle = palette.cardStroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const innerPadX = isWide ? 36 : 32;
  const weeks = input.heatmap.weeks;
  const weekCount = Math.max(1, weeks.length);
  const availW = cardW - innerPadX * 2;
  const gap = isWide ? 5 : 3;
  const cellSize = Math.max(
    isWide ? 14 : 10,
    Math.min(isWide ? 24 : 16, Math.floor((availW - (weekCount - 1) * gap) / weekCount)),
  );
  const gridTotalW = weekCount * cellSize + (weekCount - 1) * gap;
  const gridX = pad + Math.round((cardW - gridTotalW) / 2);
  const gridY = y + (isWide ? 72 : 124);

  // 月份刻度标注
  ctx.font = `600 22px ${CARD_FONT}`;
  ctx.fillStyle = palette.muted;
  let lastMonth = -1;
  let lastMonthX = -999;
  weeks.forEach((week, colIdx) => {
    const firstValid = week.find((cell) => !cell.future);
    if (!firstValid) return;
    const month = Number(firstValid.date.slice(5, 7)) - 1;
    const cx = gridX + colIdx * (cellSize + gap);
    if (month !== lastMonth && cx - lastMonthX >= 56) {
      ctx.fillText(t.months[month] ?? '', cx, gridY - 18);
      lastMonth = month;
      lastMonthX = cx;
    }
  });

  // 逐格绘制 53×7
  weeks.forEach((week, colIdx) => {
    const cx = gridX + colIdx * (cellSize + gap);
    week.forEach((cell, rowIdx) => {
      const cy = gridY + rowIdx * (cellSize + gap);
      ctx.save();
      if (cell.future) ctx.globalAlpha = 0.22;
      roundRect(ctx, cx, cy, cellSize, cellSize, Math.max(3, Math.round(cellSize * 0.22)));
      if (cell.hasSuperOutlier) {
        ctx.fillStyle = palette.heatSuper;
        ctx.fill();
        ctx.strokeStyle = palette.heatOutlierStroke;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        // ≥10× 中心微星点
        ctx.fillStyle = palette.bg;
        ctx.beginPath();
        ctx.arc(cx + cellSize / 2, cy + cellSize / 2, Math.max(2, cellSize * 0.16), 0, Math.PI * 2);
        ctx.fill();
      } else if (cell.hasOutlier) {
        ctx.fillStyle = palette.heatOutlier;
        ctx.fill();
        ctx.strokeStyle = palette.heatOutlierStroke;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else if (cell.level > 0) {
        ctx.fillStyle = palette.heatLevels[cell.level - 1]!;
        ctx.fill();
      } else {
        ctx.fillStyle = palette.heatEmpty;
        ctx.fill();
      }
      ctx.restore();
    });
  });

  // 图例行
  const legendY = gridY + 7 * cellSize + 6 * gap + (isWide ? 44 : 68);
  const swatch = isWide ? 16 : 14;
  ctx.font = `500 22px ${CARD_FONT}`;
  ctx.fillStyle = palette.muted;
  let lx = gridX;
  ctx.fillText(t.legendLess, lx, legendY + swatch - 2);
  lx += ctx.measureText(t.legendLess).width + 12;

  const swatches = [palette.heatEmpty, ...palette.heatLevels];
  for (const color of swatches) {
    roundRect(ctx, lx, legendY, swatch, swatch, 4);
    ctx.fillStyle = color;
    ctx.fill();
    lx += swatch + 6;
  }
  ctx.fillStyle = palette.muted;
  ctx.fillText(t.legendMore, lx + 6, legendY + swatch - 2);
  lx += ctx.measureText(t.legendMore).width + 32;

  // 爆款图例
  roundRect(ctx, lx, legendY, swatch, swatch, 4);
  ctx.fillStyle = palette.heatOutlier;
  ctx.fill();
  lx += swatch + 8;
  ctx.fillStyle = palette.sub;
  ctx.fillText(t.legendOutlier, lx, legendY + swatch - 2);
  lx += ctx.measureText(t.legendOutlier).width + 24;

  roundRect(ctx, lx, legendY, swatch, swatch, 4);
  ctx.fillStyle = palette.heatSuper;
  ctx.fill();
  ctx.fillStyle = palette.bg;
  ctx.beginPath();
  ctx.arc(lx + swatch / 2, legendY + swatch / 2, 2.5, 0, Math.PI * 2);
  ctx.fill();
  lx += swatch + 8;
  ctx.fillStyle = palette.sub;
  ctx.fillText(t.legendSuper, lx, legendY + swatch - 2);

  const coverageNote = input.heatmap.earliestPostDate
    ? t.coverageFrom(input.heatmap.earliestPostDate)
    : null;
  drawFooter(ctx, W, H, pad, coverageNote, t.footer, palette);

  return canvas;
}

export interface StudioReportTopPost {
  text: string;
  impressions: number;
  follows: number;
  bookmarks: number;
  isArticle?: boolean;
}

export interface StudioReportPosterInput {
  handle: string;
  displayName?: string;
  avatarUrl?: string;
  daysWindow: 14 | 90;
  impressions: number;
  verifiedShare: number | null;
  netFollows: number;
  totalFollowers?: number;
  contentFollows: number;
  replyImpressionShare: number | null;
  activeFollowers?: number;
  topPosts: readonly StudioReportTopPost[];
  /**
   * 隐私默认项：false 时绝不渲染任何美元金额、单价或收益条；
   * 仅在用户显式勾选「显示收益金额」后才为 true。
   */
  includeDollars?: boolean;
  rpmRange?: { low: number; high: number } | null;
  cycleEstimateUsd?: { low: number; high: number } | null;
  totalEarnedUsd?: number | null;
  theme: StudioCardTheme;
  ratio: StudioCardRatio;
  lang: UiLanguage;
  date?: Date;
}

export async function drawStudioReportPoster(
  input: StudioReportPosterInput,
): Promise<HTMLCanvasElement> {
  const { width: W, height: H } = canvasDimensionsForRatio(input.ratio);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const palette = PALETTES[input.theme];
  const t = COPY[input.lang];
  const avatar = await loadAvatar(input.avatarUrl);
  const isWide = input.ratio === '16:9';
  const pad = isWide ? 68 : 68;
  const dateStr = (input.date ?? new Date()).toISOString().slice(0, 10);

  paintBackdrop(ctx, W, H, palette);

  let y = drawHeader(ctx, {
    pad,
    w: W,
    title: t.reportTitle(input.daysWindow),
    dateLabel: dateStr,
    handle: input.handle,
    displayName: input.displayName,
    avatar,
    palette,
    compact: isWide,
  });

  // 4 格核心 KPI
  const kpis: Array<{ label: string; value: string; sub: string; accent?: boolean }> = [
    {
      label: t.views,
      value: formatCount(input.impressions, input.lang) || '0',
      sub:
        input.verifiedShare !== null
          ? t.verifiedShare(`${Math.round(input.verifiedShare * 100)}%`)
          : '—',
      accent: true,
    },
    {
      label: t.netFollows,
      value:
        input.netFollows >= 0
          ? `+${formatCount(input.netFollows, input.lang) || '0'}`
          : `-${formatCount(Math.abs(input.netFollows), input.lang)}`,
      sub:
        input.totalFollowers !== undefined
          ? t.followersSub(formatCount(input.totalFollowers, input.lang))
          : '—',
    },
    {
      label: t.contentFollows,
      value: `+${formatCount(input.contentFollows, input.lang) || '0'}`,
      sub:
        input.replyImpressionShare !== null
          ? t.replyWater(`${Math.round(input.replyImpressionShare * 100)}%`)
          : '—',
    },
    {
      label: t.activeFollowers,
      value:
        input.activeFollowers !== undefined ? formatCount(input.activeFollowers, input.lang) : '—',
      sub:
        input.activeFollowers !== undefined && input.totalFollowers && input.totalFollowers > 0
          ? `${Math.round((input.activeFollowers / input.totalFollowers) * 100)}%`
          : '—',
    },
  ];

  const kpiGap = 18;
  const kpiCols = isWide ? 4 : 2;
  const kpiRows = isWide ? 1 : 2;
  const kpiW = (W - pad * 2 - kpiGap * (kpiCols - 1)) / kpiCols;
  const kpiH = isWide ? 142 : 156;

  kpis.forEach((kpi, idx) => {
    const col = idx % kpiCols;
    const row = Math.floor(idx / kpiCols);
    const x = pad + col * (kpiW + kpiGap);
    const ky = y + row * (kpiH + kpiGap);
    roundRect(ctx, x, ky, kpiW, kpiH, 18);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = palette.cardStroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = palette.muted;
    ctx.font = `600 22px ${CARD_FONT}`;
    ctx.fillText(kpi.label, x + 24, ky + 38);

    ctx.fillStyle = kpi.accent ? palette.accent : palette.ink;
    ctx.font = `600 ${isWide ? 44 : 50}px ${CARD_FONT}`;
    ctx.fillText(kpi.value, x + 24, ky + (isWide ? 94 : 104));

    ctx.fillStyle = palette.sub;
    ctx.font = `500 22px ${CARD_FONT}`;
    ctx.fillText(kpi.sub, x + 24, ky + (isWide ? 124 : 138));
  });

  y += kpiRows * kpiH + (kpiRows - 1) * kpiGap + 22;

  // 可选收益条：严格受 includeDollars === true 控制，默认绝不渲染金额
  const showDollars =
    input.includeDollars === true &&
    Boolean(input.rpmRange || input.cycleEstimateUsd || input.totalEarnedUsd != null);

  if (showDollars) {
    const stripH = 66;
    roundRect(ctx, pad, y, W - pad * 2, stripH, 16);
    ctx.fillStyle = palette.accentSoft;
    ctx.fill();
    ctx.strokeStyle = palette.cardStroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const parts: string[] = [];
    if (input.rpmRange) {
      parts.push(
        `${t.rpmLabel} $${input.rpmRange.low.toFixed(2)}–$${input.rpmRange.high.toFixed(2)} / 1K`,
      );
    }
    if (input.cycleEstimateUsd) {
      parts.push(
        `${t.cycleEstLabel} $${input.cycleEstimateUsd.low.toFixed(0)}–$${input.cycleEstimateUsd.high.toFixed(0)}`,
      );
    }
    if (input.totalEarnedUsd != null) {
      parts.push(`${t.totalEarnedLabel} $${input.totalEarnedUsd.toLocaleString('en-US')}`);
    }
    ctx.fillStyle = palette.ink;
    ctx.font = `600 ${isWide ? 24 : 22}px ${CARD_FONT}`;
    ctx.fillText(
      wrapText(ctx, parts.join('   ·   '), W - pad * 2 - 48, 1)[0] ?? '',
      pad + 24,
      y + 42,
    );
    y += stripH + 22;
  }

  // Top 3 代表内容
  const posts = input.topPosts.slice(0, 3);
  if (posts.length > 0) {
    ctx.fillStyle = palette.muted;
    ctx.font = `600 24px ${CARD_FONT}`;
    ctx.fillText(t.topPostsTitle, pad, y + 20);
    y += 38;

    const listBottom = H - pad - 44;
    const availH = Math.max(180, listBottom - y);

    if (isWide) {
      // 16:9 横排 3 卡
      const colGap = 18;
      const colW = (W - pad * 2 - colGap * (posts.length - 1)) / posts.length;
      const cardH = Math.min(280, availH);
      posts.forEach((post, idx) => {
        const cx = pad + idx * (colW + colGap);
        roundRect(ctx, cx, y, colW, cardH, 18);
        ctx.fillStyle = palette.cardBg;
        ctx.fill();
        ctx.strokeStyle = palette.cardStroke;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = palette.accent;
        ctx.font = `600 32px ${CARD_FONT}`;
        ctx.fillText(formatCount(post.impressions, input.lang) || '0', cx + 22, y + 48);

        const metaText = [
          post.follows > 0 ? t.followsGain(formatCount(post.follows, input.lang)) : null,
          post.bookmarks > 0 ? t.bookmarksGain(formatCount(post.bookmarks, input.lang)) : null,
          post.isArticle ? t.articleBadge : null,
        ]
          .filter(Boolean)
          .join(' · ');
        ctx.fillStyle = palette.sub;
        ctx.font = `600 22px ${CARD_FONT}`;
        ctx.fillText(metaText, cx + 22, y + 80);

        ctx.fillStyle = palette.ink;
        ctx.font = `400 24px ${CARD_FONT}`;
        const lines = wrapText(ctx, post.text.replace(/\s+/g, ' ').trim() || '—', colW - 44, 4);
        lines.forEach((line, li) => {
          ctx.fillText(line, cx + 22, y + 126 + li * 34);
        });
      });
    } else {
      // 4:5 竖排 3 行
      const rowGap = 16;
      const rowH = Math.min(182, Math.floor((availH - rowGap * (posts.length - 1)) / posts.length));
      posts.forEach((post, idx) => {
        const ry = y + idx * (rowH + rowGap);
        roundRect(ctx, pad, ry, W - pad * 2, rowH, 18);
        ctx.fillStyle = palette.cardBg;
        ctx.fill();
        ctx.strokeStyle = palette.cardStroke;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = palette.accent;
        ctx.font = `600 36px ${CARD_FONT}`;
        ctx.fillText(formatCount(post.impressions, input.lang) || '0', pad + 26, ry + 56);

        ctx.fillStyle = palette.sub;
        ctx.font = `600 22px ${CARD_FONT}`;
        const subMetric =
          post.follows > 0
            ? t.followsGain(formatCount(post.follows, input.lang))
            : t.bookmarksGain(formatCount(post.bookmarks, input.lang));
        ctx.fillText(subMetric, pad + 26, ry + 94);
        if (post.isArticle) {
          ctx.fillStyle = palette.muted;
          ctx.font = `600 24px ${CARD_FONT}`;
          ctx.fillText(t.articleBadge, pad + 26, ry + 128);
        }

        const textX = pad + 240;
        ctx.fillStyle = palette.ink;
        ctx.font = `400 26px ${CARD_FONT}`;
        const lines = wrapText(
          ctx,
          post.text.replace(/\s+/g, ' ').trim() || '—',
          W - pad - 26 - textX,
          3,
        );
        lines.forEach((line, li) => {
          ctx.fillText(line, textX, ry + 54 + li * 38);
        });
      });
    }
  }

  drawFooter(ctx, W, H, pad, null, t.footer, palette);
  return canvas;
}

export function downloadCanvasPng(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** 优先把 PNG 写入系统剪贴板，受浏览器权限限制时自动降级为直接下载 PNG。 */
export async function copyOrDownloadCanvas(
  canvas: HTMLCanvasElement,
  filename: string,
): Promise<'copied' | 'downloaded'> {
  const blob = await canvasToBlob(canvas);
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return 'copied';
    }
  } catch {
    // 剪贴板权限或环境受限时回落下载
  }
  downloadCanvasPng(blob, filename);
  return 'downloaded';
}
