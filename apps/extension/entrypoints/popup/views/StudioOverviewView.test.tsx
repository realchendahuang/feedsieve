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

function buildStore(withPayouts: boolean) {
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
    contentItems: [],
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
  mountedRoot?.unmount();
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
      root.render(
        React.createElement(StudioOverviewView, { language: 'zh', onOpenSettings: vi.fn() }),
      );
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(el.textContent).toContain('收益与个人 RPM 校准');
    expect(el.textContent).toContain('$0.85–$0.95 / 1K 蓝V展');
    expect(el.textContent).toContain('累计实发 $600');
  });

  it('switches to eligibility sprint progress without guessing dollars when no payouts exist', async () => {
    buildStore(false);
    const el = document.createElement('div');
    document.body.append(el);
    const root = ReactDOM.createRoot(el);
    mountedRoot = root;

    await act(async () => {
      root.render(
        React.createElement(StudioOverviewView, { language: 'zh', onOpenSettings: vi.fn() }),
      );
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(el.textContent).toContain('原创内容奖励达标冲刺');
    expect(el.textContent).not.toContain('本期预估 $');
  });
});
