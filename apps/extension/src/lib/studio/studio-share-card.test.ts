// @vitest-environment happy-dom
import { buildYearHeatmap } from '@feedsieve/metrics';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canvasDimensionsForRatio,
  drawStudioReportPoster,
  drawYearHeatmapPoster,
} from './studio-share-card';

function mockCanvasContext(): { drawnTexts: string[] } {
  const drawnTexts: string[] = [];
  const fakeCtx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    arcTo: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    measureText: vi.fn((text: string) => ({ width: text.length * 14 })),
    fillText: vi.fn((text: string) => {
      drawnTexts.push(text);
    }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    fakeCtx as unknown as CanvasRenderingContext2D,
  );
  return { drawnTexts };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('studio-share-card', () => {
  it('draws 365-day heatmap poster in 16:9 and 4:5 dimensions with key stats', async () => {
    const { drawnTexts } = mockCanvasContext();
    const now = Date.UTC(2026, 11, 14, 12, 0, 0);
    const heatmap = buildYearHeatmap(
      [
        { postId: '1', createdAt: now - 86_400_000, views: 5000, kind: 'original' },
        { postId: '2', createdAt: now, views: 8000, kind: 'original' },
      ],
      { now },
    );

    const wide = await drawYearHeatmapPoster({
      handle: 'alice',
      displayName: 'Alice',
      heatmap,
      theme: 'paper',
      ratio: '16:9',
      lang: 'zh',
    });
    expect(wide.width).toBe(1600);
    expect(wide.height).toBe(900);
    expect(drawnTexts.some((t) => t.includes('365 天创作与爆款足迹'))).toBe(true);
    expect(drawnTexts.some((t) => t.includes('@alice'))).toBe(true);
    expect(drawnTexts.some((t) => t.includes('feedsieve.win/creators'))).toBe(true);

    const tall = await drawYearHeatmapPoster({
      handle: 'alice',
      heatmap,
      theme: 'obsidian-gold',
      ratio: '4:5',
      lang: 'en',
    });
    expect(tall.width).toBe(1080);
    expect(tall.height).toBe(1350);
    expect(canvasDimensionsForRatio('4:5')).toEqual({ width: 1080, height: 1350 });
  });

  it('hides all dollar amounts by default and only renders them when includeDollars is true', async () => {
    const first = mockCanvasContext();
    await drawStudioReportPoster({
      handle: 'alice',
      daysWindow: 14,
      impressions: 320_000,
      verifiedShare: 0.42,
      netFollows: 185,
      totalFollowers: 12_000,
      contentFollows: 96,
      replyImpressionShare: 0.12,
      activeFollowers: 4_800,
      topPosts: [{ text: '一篇爆款分享', impressions: 80_000, follows: 42, bookmarks: 310 }],
      rpmRange: { low: 0.85, high: 0.95 },
      cycleEstimateUsd: { low: 120, high: 150 },
      totalEarnedUsd: 640,
      theme: 'carbon',
      ratio: '16:9',
      lang: 'zh',
    });
    expect(first.drawnTexts.some((t) => t.includes('$'))).toBe(false);
    expect(first.drawnTexts.some((t) => t.includes('feedsieve.win/creators'))).toBe(true);

    const second = mockCanvasContext();
    await drawStudioReportPoster({
      handle: 'alice',
      daysWindow: 14,
      impressions: 320_000,
      verifiedShare: 0.42,
      netFollows: 185,
      totalFollowers: 12_000,
      contentFollows: 96,
      replyImpressionShare: 0.12,
      activeFollowers: 4_800,
      topPosts: [{ text: '一篇爆款分享', impressions: 80_000, follows: 42, bookmarks: 310 }],
      includeDollars: true,
      rpmRange: { low: 0.85, high: 0.95 },
      cycleEstimateUsd: { low: 120, high: 150 },
      totalEarnedUsd: 640,
      theme: 'obsidian-gold',
      ratio: '4:5',
      lang: 'zh',
    });
    expect(second.drawnTexts.some((t) => t.includes('$0.85–$0.95'))).toBe(true);
    expect(second.drawnTexts.some((t) => t.includes('$640'))).toBe(true);
  });
});
