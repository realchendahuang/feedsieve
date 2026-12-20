import { DAY_MS } from '@feedsieve/metrics';
// @vitest-environment happy-dom
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CREATOR_STUDIO_INDEX_KEY,
  CREATOR_STUDIO_PREFIX,
} from '../../../src/lib/studio/studio-store';
import StudioOverviewView from './StudioOverviewView';

let mountedRoot: { unmount: () => void } | null = null;

function buildStore(withPayouts: boolean, contentItems: unknown[] = []) {
  const start = Date.parse('2026-11-01T00:00:00Z');
  const daily = Array.from({ length: 44 }, (_, i) => ({
    date: new Date(start + i * DAY_MS).toISOString().slice(0, 10),
    impressions: 40_000,
    verifiedImpressions: 10_000,
    homeLinger: 0,
    likes: 100,
    replies: 20,
    retweets: 10,
    quotes: 5,
    bookmarks: 30,
    shares: 8,
    profileVisits: 50,
    follows: 15,
    unfollows: 3,
    postsCreated: 2,
    repliesCreated: 4,
    quotesCreated: 0,
    notInterested: 0,
    mutes: 0,
    videoViews: 0,
    mediaViews: 0,
  }));
  const now = Date.UTC(2026, 11, 14, 12, 0, 0);
  const data = {
    handle: 'alice',
    updatedAt: now,
    overviewUpdatedAt: now - 60_000,
    contentUpdatedAt: now - 60_000,
    rewardsUpdatedAt: withPayouts ? now - 60_000 : undefined,
    followers: { total: 10_000, verified: 3_000, realtimeActive: 6_500 },
    daily,
    contentItems,
    videoDaily: [],
    videoList: [],
    ...(withPayouts
      ? {
          rewards: {
            capturedAt: now,
            enrolled: true,
            totalEarnedUsd: 600,
            nextPayoutDate: '2026-12-18',
            payouts: [
              { payoutDate: '2026-12-04', amountUsd: 140 },
              { payoutDate: '2026-11-20', amountUsd: 112 },
            ],
          },
        }
      : {}),
  };
  const store: Record<string, unknown> = {
    [CREATOR_STUDIO_INDEX_KEY]: { lastHandle: 'alice', handles: ['alice'], updatedAt: now },
    [`${CREATOR_STUDIO_PREFIX}alice`]: data,
  };
  vi.stubGlobal('browser', {
    storage: {
      local: {
        get: vi.fn(async (key: string) => (key in store ? { [key]: store[key] } : {})),
        set: vi.fn(),
        remove: vi.fn(),
      },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
    tabs: { query: vi.fn().mockResolvedValue([]), create: vi.fn() },
  });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  act(() => {
    mountedRoot?.unmount();
  });
  mountedRoot = null;
  document.body.replaceChildren();
});

describe('StudioOverviewView', () => {
  it('renders calibrated personal RPM range when payout history is available', async () => {
    buildStore(true);
    const el = document.createElement('div');
    document.body.append(el);
    const root = ReactDOM.createRoot(el);
    mountedRoot = root;

    await act(async () => {
      root.render(React.createElement(StudioOverviewView, { language: 'zh' }));
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(el.textContent).toContain('收益与个人 RPM 校准');
    expect(el.textContent).toContain('$0.85–$0.95 / 1K 蓝V展');
    expect(el.textContent).toContain('累计实发 $600');
    // 数字格式统一：低于 1 万补千分位，与 1.4万 并排更易读
    expect(el.textContent).toContain('6,500');
    expect(el.textContent).toContain('3,000');
    // 过期发放日期不显示误导性的「剩 0 天」
    expect(el.textContent).toContain('已到期，待更新');
    expect(el.textContent).not.toContain('剩 0 天');
    // 收益汇总无孤立中点
    expect(el.querySelector('.studio-diag-strip')?.textContent).not.toContain('·');
    // 柱状图具备独立基准轨道与底部日期标签
    expect(el.querySelectorAll('.studio-bar-track').length).toBeGreaterThanOrEqual(2);
    expect(el.querySelectorAll('.studio-bar-date').length).toBeGreaterThanOrEqual(2);
    // 相对时间不再出现「前前」重复拼接
    expect(el.querySelector('.view-meta')?.textContent).not.toContain('前前');
    // 受众与视频均未同步时不渲染空的 diag-strip
    const audienceCard = [...el.querySelectorAll('.studio-card')].find((c) =>
      c.textContent?.includes('受众与视频'),
    );
    expect(audienceCard?.querySelector('.studio-diag-strip')).toBeNull();
  });

  it('switches to eligibility sprint progress without guessing dollars when no payouts exist', async () => {
    buildStore(false);
    const el = document.createElement('div');
    document.body.append(el);
    const root = ReactDOM.createRoot(el);
    mountedRoot = root;

    await act(async () => {
      root.render(React.createElement(StudioOverviewView, { language: 'zh' }));
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(el.textContent).toContain('原创内容奖励达标冲刺');
    expect(el.textContent).not.toContain('本期预估 $');
  });

  it('opens share card drawer with dollar checkbox unchecked by default and renders 365-day heatmap', async () => {
    const now = Date.UTC(2026, 11, 14, 12, 0, 0);
    buildStore(true, [
      {
        postId: '2026121401',
        createdAt: now - DAY_MS,
        text: '一条原创热帖',
        isReply: false,
        isArticle: false,
        media: 'none',
        hasUrl: false,
        metrics: {
          impressions: 18_000,
          likes: 300,
          engagements: 500,
          bookmarks: 120,
          shares: 20,
          follows: 35,
          replies: 10,
          retweets: 15,
          profileVisits: 90,
          detailExpands: 250,
          urlClicks: 0,
          hashtagClicks: 0,
          permalinkClicks: 0,
          mediaViews: 0,
          videoViews: 0,
        },
      },
    ]);

    const el = document.createElement('div');
    document.body.append(el);
    const root = ReactDOM.createRoot(el);
    mountedRoot = root;

    await act(async () => {
      root.render(React.createElement(StudioOverviewView, { language: 'zh' }));
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(el.textContent).toContain('365 天创作足迹');
    const shareBtn = el.querySelector<HTMLButtonElement>('button[aria-label="生成战报图"]');
    expect(shareBtn).not.toBeNull();
    await act(async () => {
      shareBtn?.click();
    });
    const checkbox = el.querySelector<HTMLInputElement>('.studio-share-opt input[type="checkbox"]');
    expect(checkbox).not.toBeNull();
    expect(checkbox?.checked).toBe(false);
    expect(el.textContent).toContain('宣纸白');
    expect(el.textContent).toContain('碳黑');
    expect(el.textContent).toContain('鎏金黑');
    expect(el.textContent).toContain('填入 X 发帖框');

    // 按 Escape 关闭战报设置面板
    await act(async () => {
      el.querySelector('.studio-view')?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(el.querySelector('.studio-share-panel')).toBeNull();
  });

  it('renders studio empty illustration and primary sync CTA when no studio data exists yet', async () => {
    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          set: vi.fn(),
          remove: vi.fn(),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      tabs: { query: vi.fn().mockResolvedValue([]), create: vi.fn() },
    });

    const el = document.createElement('div');
    document.body.append(el);
    const root = ReactDOM.createRoot(el);
    mountedRoot = root;

    await act(async () => {
      root.render(React.createElement(StudioOverviewView, { language: 'zh' }));
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(el.querySelector('[data-slot="empty-illustration"][data-kind="studio"]')).not.toBeNull();
    const startBtns = [...el.querySelectorAll<HTMLButtonElement>('button')].filter((b) =>
      b.textContent?.includes('开始 3 步同步引导'),
    );
    expect(startBtns.length).toBe(1);
  });
});
