// @vitest-environment happy-dom
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPEN_SCHEDULED_MESSAGE } from '../../../src/lib/compose/compose-schedule';
import { WriteView } from './WriteView';

let sendToXPage: ReturnType<typeof vi.fn>;
let onAdjustCadence: () => void;
let sessionStored: Record<string, unknown>;
const mounted: Array<{ unmount: () => void }> = [];

function tomorrowAt(hour: number, minute: number): number {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(hour, minute, 0, 0);
  return date.getTime();
}

function scheduledPosts(count = 3): Record<string, unknown> {
  const base = tomorrowAt(10, 0);
  return {
    account: 'demo_creator',
    syncedAt: Date.now() - 60_000,
    posts: Array.from({ length: count }, (_, index) => ({
      id: `post-${index + 1}`,
      executeAt: base + index * 30 * 60_000,
      text: `第 ${index + 1} 条排期`,
      media: index === 0 ? 2 : 0,
    })),
  };
}

afterEach(async () => {
  await act(async () => {
    for (const root of mounted.splice(0)) root.unmount();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  document.body.replaceChildren();
});

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  sessionStored = {};
  sendToXPage = vi.fn().mockResolvedValue({ ok: true });
  onAdjustCadence = vi.fn();
  vi.stubGlobal('browser', {
    storage: {
      session: {
        get: vi.fn(async () => ({ ...sessionStored })),
        set: vi.fn(async (items: Record<string, unknown>) => Object.assign(sessionStored, items)),
      },
      local: {
        // 默认当成「引导已经走完」：其它用例测的是排期台，不是引导弹窗
        get: vi.fn(async (key: string) =>
          key === 'scheduleSetupV1' ? { scheduleSetupV1: true } : {},
        ),
        set: vi.fn().mockResolvedValue(undefined),
      },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
    tabs: {
      query: vi.fn().mockResolvedValue([]),
      update: vi.fn(),
      create: vi.fn(),
      sendMessage: vi.fn(),
    },
    runtime: { onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
  });
});

async function renderWriteView(): Promise<HTMLElement> {
  const rootEl = document.createElement('div');
  document.body.append(rootEl);
  const root = ReactDOM.createRoot(rootEl);
  mounted.push(root);
  await act(async () => {
    root.render(
      React.createElement(WriteView, {
        language: 'zh' as const,
        notify: vi.fn(),
        sendToXPage: sendToXPage as unknown as (message: { type: string }) => Promise<unknown>,
        onAdjustCadence,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  return rootEl;
}

describe('发帖页只读排期台', () => {
  it('第一次进来不强制弹全屏遮罩，点「定个节奏」后打开引导弹窗并保存', async () => {
    // 全新安装：没有设置、也没走完引导
    (browser.storage.local.get as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async () => ({}),
    );

    const rootEl = await renderWriteView();
    // 非阻塞：初次进入不弹全屏模态遮挡顶栏与 Dock
    expect(document.querySelector('.setup-dialog')).toBeNull();
    const openBtn = [...rootEl.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent === '定个节奏',
    );
    if (!openBtn) throw new Error('setup trigger button not found');
    await act(async () => {
      openBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const dialog = document.querySelector('.setup-dialog');
    expect(dialog).not.toBeNull();
    // 默认一天 10 条、9:00–22:00
    const preview = (): string | undefined =>
      document.querySelector('.setup-preview')?.textContent ?? undefined;
    expect(preview()).toBe('每天 10 条 · 09:00–22:00 · 每小时 1 条');

    // 20 条：13 个小时装 20 条，就有的小时 1 条、有的 2 条
    const twenty = [...document.querySelectorAll<HTMLButtonElement>('.setup-dialog .chip')].find(
      (button) => button.textContent === '20',
    );
    if (!twenty) throw new Error('per-day option not found');
    await act(async () => twenty.click());
    expect(preview()).toBe('每天 20 条 · 09:00–22:00 · 每小时 1–2 条');

    const apply = [...document.querySelectorAll<HTMLButtonElement>('.setup-dialog button')].find(
      (button) => button.textContent === '就这样定',
    );
    if (!apply) throw new Error('apply button not found');
    await act(async () => {
      apply.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const saved = (
      browser.storage.local.set as unknown as ReturnType<typeof vi.fn>
    ).mock.calls.find(([payload]) => payload && 'composeScheduleV1' in (payload as object));
    if (!saved) throw new Error('composeScheduleV1 not saved');
    const windows = (
      saved[0] as unknown as { composeScheduleV1: { windows: Array<{ perHour: number }> } }
    ).composeScheduleV1.windows;
    expect(windows.reduce((sum, window) => sum + window.perHour, 0)).toBe(20);
    expect(Math.max(...windows.map((window) => window.perHour))).toBe(2);
    expect(browser.storage.local.set).toHaveBeenCalledWith({ scheduleSetupV1: true });
    expect(document.querySelector('.setup-dialog')).toBeNull();
  });

  it('显示排期数量、条目和详情，不出现写帖/排队列按钮', async () => {
    (browser.storage.local.get as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (key: string) => {
        if (key === 'scheduledPostsV1') return { scheduledPostsV1: scheduledPosts(3) };
        if (key === 'scheduleSetupV1') return { scheduleSetupV1: true };
        return {};
      },
    );

    const rootEl = await renderWriteView();
    expect(rootEl.querySelector('.write-view .count')?.textContent).toBe('3');
    expect(rootEl.textContent).toContain('第 1 条排期');
    expect(rootEl.textContent).toContain('第 3 条排期');
    expect(rootEl.textContent).toContain('2');
    expect(rootEl.textContent).not.toContain('写新帖');
    expect(rootEl.textContent).not.toContain('排下一条');
    expect(rootEl.textContent).not.toContain('配图');
    expect(rootEl.textContent).not.toContain('文案队列');

    const item = rootEl.querySelector<HTMLButtonElement>('.write-item.is-post');
    if (!item) throw new Error('scheduled item not found');
    await act(async () => item.click());
    expect(rootEl.querySelector('.write-detail')?.textContent).toContain('已排期');
    expect(rootEl.querySelector('.write-detail')?.textContent).toContain('在 X 里改时间');
    expect(rootEl.querySelector('.write-detail')?.textContent).toContain('第 1 条排期');
  });

  it('同步按钮只让 X 打开预排期页', async () => {
    const rootEl = await renderWriteView();
    const button = rootEl.querySelector<HTMLButtonElement>('[aria-label="同步预排期列表"]');
    if (!button) throw new Error('sync button not found');
    await act(async () => {
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(sendToXPage).toHaveBeenCalledWith({ type: OPEN_SCHEDULED_MESSAGE });
  });

  it('视图内不再渲染重复设置齿轮，空态保留调整节奏按钮', async () => {
    (browser.storage.local.get as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (key: string) => {
        if (key === 'scheduleSetupV1') return { scheduleSetupV1: true };
        if (key === 'composeScheduleV1') return { composeScheduleV1: { windows: [] } };
        return {};
      },
    );
    const rootEl = await renderWriteView();
    expect(rootEl.querySelector('[aria-label="排期设置"]')).toBeNull();
    expect(
      rootEl.querySelector('[data-slot="empty-illustration"][data-kind="schedule"]'),
    ).not.toBeNull();
    const adjustBtn = [...rootEl.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === '调整节奏',
    );
    if (!adjustBtn) throw new Error('adjust cadence button not found');
    await act(async () => adjustBtn.click());
    expect(onAdjustCadence).toHaveBeenCalled();
  });

  it('未同步且当日无排期时展示 inbox 矢量图标并提供立即同步 CTA', async () => {
    const rootEl = await renderWriteView();
    expect(
      rootEl.querySelector('[data-slot="empty-illustration"][data-kind="inbox"]'),
    ).not.toBeNull();
    const syncCta = [
      ...rootEl.querySelectorAll<HTMLButtonElement>('[data-slot="empty-actions"] button'),
    ].find((b) => b.textContent?.trim() === '立即同步');
    expect(syncCta).toBeTruthy();
    await act(async () => {
      syncCta!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(sendToXPage).toHaveBeenCalledWith({ type: OPEN_SCHEDULED_MESSAGE });
  });

  it('可以翻到下一周并一键返回本周，且支持键盘切换与 Esc 关闭详情卡', async () => {
    (browser.storage.local.get as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (key: string) => {
        if (key === 'scheduledPostsV1') return { scheduledPostsV1: scheduledPosts(3) };
        if (key === 'scheduleSetupV1') return { scheduleSetupV1: true };
        return {};
      },
    );
    const rootEl = await renderWriteView();
    const before = rootEl.querySelector('.write-week-head')?.textContent;
    const next = rootEl.querySelector<HTMLButtonElement>('.write-week-arrow:not(.is-prev)');
    if (!next) throw new Error('next week button not found');
    await act(async () => next.click());
    const after = rootEl.querySelector('.write-week-head')?.textContent;
    expect(after).not.toBe(before);

    // 跨周后出现「本周」快捷返回按钮
    const backToday = [
      ...rootEl.querySelectorAll<HTMLButtonElement>('.write-week-arrows button'),
    ].find((b) => b.textContent === '本周');
    expect(backToday).toBeTruthy();
    await act(async () => backToday!.click());
    expect(rootEl.querySelector('.write-week-head')?.textContent).toBe(before);

    // 7 天 tablist 仅 1 个 roving tabstop，支持 ArrowRight 切换
    const tabs = [...rootEl.querySelectorAll<HTMLButtonElement>('.write-week [role="tab"]')];
    expect(tabs.filter((t) => t.tabIndex === 0).length).toBe(1);
    const selectedIdx = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
    await act(async () => {
      tabs[selectedIdx]!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
      );
    });
    expect(tabs[(selectedIdx + 1) % tabs.length]!.getAttribute('aria-selected')).toBe('true');

    // 打开详情卡后按 Escape 关闭
    await act(async () => tabs[selectedIdx]!.click());
    const item = rootEl.querySelector<HTMLButtonElement>('.write-item.is-post');
    await act(async () => item!.click());
    expect(rootEl.querySelector('.write-detail')).not.toBeNull();
    await act(async () => {
      rootEl
        .querySelector('.write-view')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(rootEl.querySelector('.write-detail')).toBeNull();
  });

  it('定节奏自定义条数允许清空重写并在超限时显示上限警告', async () => {
    (browser.storage.local.get as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async () => ({}),
    );
    const rootEl = await renderWriteView();
    const openBtn = [...rootEl.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent === '定个节奏',
    )!;
    await act(async () => {
      openBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const customBtn = [...document.querySelectorAll<HTMLButtonElement>('.setup-dialog .chip')].find(
      (button) => button.textContent === '自定义',
    )!;
    await act(async () => customBtn.click());

    const input = document.querySelector<HTMLInputElement>('.setup-count-input')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    // 清空输入不会强制弹回 1
    await act(async () => {
      setter.call(input, '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(input.value).toBe('');

    // 输入超过时段上限（13 小时 × 4 = 52）的值，触发警告徽章
    await act(async () => {
      setter.call(input, '99');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(document.querySelector('.setup-dialog')?.textContent).toContain('这段时长最多 52 条');
  });

  it('有创作者受众 7×24 数据时显示受众高峰并可一键套用', async () => {
    const hourly: Array<{ isoHour: string; count: number }> = [];
    for (let d = 0; d < 7; d++) {
      for (let h = 0; h < 24; h++) {
        const dt = new Date(2026, 11, 1 + d, h, 0, 0);
        hourly.push({
          isoHour: dt.toISOString(),
          count: h === 10 || h === 11 || h === 20 || h === 21 ? 900 : 80,
        });
      }
    }
    (browser.storage.local.get as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (key: string) => {
        if (key === 'scheduleSetupV1') return { scheduleSetupV1: true };
        if (key === 'creatorStudioIndexV1') {
          return {
            creatorStudioIndexV1: {
              lastHandle: 'alice',
              handles: ['alice'],
              updatedAt: Date.now(),
            },
          };
        }
        if (key === 'creatorStudioV1:alice') {
          return {
            'creatorStudioV1:alice': {
              handle: 'alice',
              updatedAt: Date.now(),
              followers: {},
              daily: [],
              contentItems: [],
              videoDaily: [],
              videoList: [],
              audience: {
                capturedAt: Date.now(),
                hourlyActivity: hourly,
                countries: [],
                inNetworkCount: 100,
                outOfNetworkCount: 50,
                devices: { ios: 50, android: 30, web: 20, other: 0 },
                ages: {},
                genders: {},
              },
            },
          };
        }
        return {};
      },
    );

    const rootEl = await renderWriteView();
    const bar = rootEl.querySelector('.studio-inline-bar');
    expect(bar?.textContent).toContain('受众高峰');
    expect(bar?.textContent).toContain('10:00');
    const applyBtn = bar?.querySelector<HTMLButtonElement>('button');
    if (!applyBtn) throw new Error('apply audience button not found');
    await act(async () => {
      applyBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const saved = (
      browser.storage.local.set as unknown as ReturnType<typeof vi.fn>
    ).mock.calls.find(([payload]) => payload && 'composeScheduleV1' in (payload as object));
    expect(saved).toBeTruthy();
  });
});

describe('发帖页滚动位置', () => {
  it('切走再回来回到原来的位置', async () => {
    (browser.storage.local.get as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (key: string) => {
        if (key === 'scheduledPostsV1') return { scheduledPostsV1: scheduledPosts(30) };
        if (key === 'scheduleSetupV1') return { scheduleSetupV1: true };
        return {};
      },
    );
    async function mount(): Promise<{ host: HTMLDivElement; root: ReactDOM.Root }> {
      const host = document.createElement('div');
      host.className = 'popup-content';
      document.body.append(host);
      const root = ReactDOM.createRoot(host);
      mounted.push(root);
      await act(async () => {
        root.render(
          React.createElement(WriteView, {
            language: 'zh' as const,
            notify: vi.fn(),
            sendToXPage: sendToXPage as unknown as (message: { type: string }) => Promise<unknown>,
            onAdjustCadence,
          }),
        );
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      return { host, root };
    }

    const first = await mount();
    first.host.scrollTop = 640;
    await act(async () => {
      first.host.dispatchEvent(new Event('scroll'));
    });
    await act(async () => first.root.unmount());
    first.host.remove();

    const second = await mount();
    expect(second.host.scrollTop).toBe(640);
  });
});
