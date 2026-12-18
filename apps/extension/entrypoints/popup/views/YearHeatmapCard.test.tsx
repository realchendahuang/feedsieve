// @vitest-environment happy-dom
import { DAY_MS } from '@feedsieve/metrics';
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import YearHeatmapCard from './YearHeatmapCard';

let mountedRoot: { unmount: () => void } | null = null;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mountedRoot?.unmount();
  document.body.replaceChildren();
});

describe('YearHeatmapCard', () => {
  it('renders 4 KPIs, 53-week grid, outlier highlight and coverage note', async () => {
    const now = Date.UTC(2026, 11, 14, 12, 0, 0);
    const posts = [
      ...Array.from({ length: 12 }, (_, i) => ({
        postId: String(100 + i),
        createdAt: now - (3 + i) * DAY_MS,
        views: 10_000,
        kind: 'original' as const,
      })),
      { postId: '999', createdAt: now - 2 * DAY_MS, views: 60_000, kind: 'original' as const },
      { postId: '1000', createdAt: now - DAY_MS, views: 11_000, kind: 'original' as const },
      { postId: '1001', createdAt: now, views: 9_500, kind: 'original' as const },
      { postId: '1002', createdAt: now, views: 999_999, kind: 'reply' as const },
    ];

    const el = document.createElement('div');
    document.body.append(el);
    const root = ReactDOM.createRoot(el);
    mountedRoot = root;

    await act(async () => {
      root.render(
        React.createElement(YearHeatmapCard, {
          posts,
          handle: 'alice',
          language: 'zh',
          now,
        }),
      );
    });

    expect(el.textContent).toContain('365 天创作足迹');
    // 15 条原创帖（reply 不计入）
    expect(el.querySelector('.year-heatmap-stat strong')?.textContent).toBe('15');
    expect(el.querySelectorAll('.year-heatmap-col').length).toBeGreaterThanOrEqual(52);
    const outlierCell = el.querySelector<HTMLElement>('.year-heatmap-cell.is-outlier');
    expect(outlierCell).not.toBeNull();
    expect(outlierCell?.getAttribute('tabindex')).toBe('0');
    expect(outlierCell?.getAttribute('aria-label')).toContain('条原创');
    expect(outlierCell?.hasAttribute('title')).toBe(false);
    // 底部常驻图例/脚注已收进标题旁 `!` 悬浮图标
    expect(el.querySelector('.year-heatmap-foot')).toBeNull();
    expect(el.textContent).toContain('16:9');
    expect(el.textContent).toContain('4:5');
  });

  it('returns null when there are no original/quote posts', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const root = ReactDOM.createRoot(el);
    mountedRoot = root;

    await act(async () => {
      root.render(
        React.createElement(YearHeatmapCard, {
          posts: [{ postId: '1', createdAt: Date.now(), views: 500, kind: 'reply' }],
          handle: 'alice',
          language: 'zh',
        }),
      );
    });

    expect(el.firstChild).toBeNull();
  });
});
