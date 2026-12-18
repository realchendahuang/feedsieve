// @vitest-environment happy-dom
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CREATOR_STUDIO_INDEX_KEY,
  CREATOR_STUDIO_PREFIX,
} from '../../../src/lib/studio/studio-store';
import StudioContentView from './StudioContentView';

let mountedRoot: { unmount: () => void } | null = null;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  act(() => {
    mountedRoot?.unmount();
  });
  mountedRoot = null;
  document.body.replaceChildren();
  const now = Date.now();
  const data = {
    handle: 'alice',
    updatedAt: now,
    contentUpdatedAt: now - 60_000,
    followers: {},
    daily: [],
    videoDaily: [],
    videoList: [],
    contentItems: [
      {
        postId: '101',
        createdAt: now - 2 * 86_400_000,
        text: '我的爆款涨粉帖',
        isReply: false,
        isArticle: false,
        media: 'photo',
        hasUrl: true,
        metrics: {
          impressions: 20_000,
          likes: 400,
          engagements: 900,
          bookmarks: 120,
          shares: 50,
          follows: 60,
          replies: 30,
          retweets: 40,
          profileVisits: 400,
          detailExpands: 1000,
          urlClicks: 220,
          hashtagClicks: 0,
          permalinkClicks: 0,
          mediaViews: 0,
          videoViews: 0,
        },
      },
      {
        postId: '102',
        createdAt: now - 3 * 86_400_000,
        text: '@bob 水了一条回复',
        isReply: true,
        isArticle: false,
        media: 'none',
        hasUrl: false,
        metrics: {
          impressions: 5_000,
          likes: 10,
          engagements: 20,
          bookmarks: 0,
          shares: 0,
          follows: 0,
          replies: 2,
          retweets: 0,
          profileVisits: 5,
          detailExpands: 10,
          urlClicks: 0,
          hashtagClicks: 0,
          permalinkClicks: 0,
          mediaViews: 0,
          videoViews: 0,
        },
      },
    ],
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
});

describe('StudioContentView', () => {
  it('renders 4-step funnel KPIs, reply share warning, and sorts posts by follows', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const root = ReactDOM.createRoot(el);
    mountedRoot = root;
    const notify = vi.fn();

    await act(async () => {
      root.render(
        React.createElement(StudioContentView, {
          language: 'zh',
          notify,
        }),
      );
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(el.textContent).toContain('+60');
    expect(el.textContent).toContain('回复占总曝光 20%');
    expect(el.textContent).toContain('我的爆款涨粉帖');
    expect(el.textContent).toContain('外链 220');
    // 相对时间不出现「前前」重复后缀
    expect(el.querySelector('.view-meta')?.textContent).not.toContain('前前');
  });

  it('supports keyword search, disables exports on zero match, and resets filters in one click', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const root = ReactDOM.createRoot(el);
    mountedRoot = root;
    const notify = vi.fn();

    await act(async () => {
      root.render(
        React.createElement(StudioContentView, {
          language: 'zh',
          notify,
        }),
      );
      await new Promise((r) => setTimeout(r, 20));
    });

    const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(search).not.toBeNull();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(search, '不存在的关键词xyz');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(el.textContent).toContain('当前筛选下没有帖子');
    expect(el.querySelector('[data-slot="empty-illustration"][data-kind="search"]')).not.toBeNull();
    expect(
      el.querySelector<HTMLButtonElement>('button[aria-label="导出 15 项 CSV"]')?.disabled,
    ).toBe(true);

    const resetBtn = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === '重置筛选',
    )!;
    expect(resetBtn).toBeTruthy();
    await act(async () => {
      resetBtn.click();
    });
    expect(el.textContent).toContain('我的爆款涨粉帖');
    expect(
      el.querySelector<HTMLButtonElement>('button[aria-label="导出 15 项 CSV"]')?.disabled,
    ).toBe(false);
  });

  it('renders studio illustration and open-X CTA when no content data has been synced', async () => {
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
      root.render(
        React.createElement(StudioContentView, {
          language: 'zh',
          notify: vi.fn(),
        }),
      );
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(el.querySelector('[data-slot="empty-illustration"][data-kind="studio"]')).not.toBeNull();
    expect(el.textContent).toContain('打开 X 内容分析（90 天）');
  });
});
