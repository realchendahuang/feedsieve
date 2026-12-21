// @vitest-environment happy-dom
// 清理清单两按钮回归：误标=加白名单且整行即离清单；移除=整行移除不碰名单。
// 兜底旧坑：白名单删除曾走内容脚本储库回调链路，条目残留直到全量重置。
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CleanView from './CleanView';
import type { PageMarkedItem } from './shared';

let storageSet: ReturnType<typeof vi.fn>;
let sessionStored: Record<string, unknown>;
const mountedRoots: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.replaceChildren();
  storageSet = vi.fn().mockResolvedValue(undefined);
  sessionStored = {};
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}')));
  vi.stubGlobal('browser', {
    runtime: {
      getManifest: () => ({ version: '0.9.4' }),
      sendMessage: vi.fn().mockResolvedValue(undefined),
    },
    storage: {
      session: {
        get: vi.fn(async () => ({ ...sessionStored })),
        set: vi.fn(async (items: Record<string, unknown>) => Object.assign(sessionStored, items)),
      },
      local: {
        get: vi.fn().mockResolvedValue({ uiLanguage: 'zh' }),
        set: storageSet,
      },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  });
});

function renderCleanView(
  pageMarked: PageMarkedItem[],
  refreshPageMarked = vi.fn().mockResolvedValue(undefined),
  sendToXPage = vi.fn().mockResolvedValue({}),
): HTMLElement {
  const rootEl = document.createElement('div');
  document.body.append(rootEl);
  const root = ReactDOM.createRoot(rootEl);
  mountedRoots.push(root);
  act(() => {
    root.render(
      React.createElement(CleanView, {
        language: 'zh' as const,
        notify: vi.fn(),
        sendToXPage,
        pageMarked,
        refreshPageMarked,
        pauseDestructive: false,
        killSwitchActive: false,
        communityEligible: [],
        communityLoading: false,
      }),
    );
  });
  return rootEl;
}

function buttonInRow(row: HTMLElement, label: string): HTMLButtonElement {
  const button = [...row.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!button) throw new Error(`button not found in row: ${label}`);
  return button;
}

function removeButton(row: HTMLElement): HTMLButtonElement {
  const button = row.querySelector<HTMLButtonElement>('button[aria-label^="移除"]');
  if (!button) throw new Error('remove button not found');
  return button;
}

function rowOf(rootEl: HTMLElement, handle: string): HTMLElement {
  const row = [...rootEl.querySelectorAll<HTMLElement>('.marked-list li')].find((el) =>
    el.textContent?.includes(handle),
  );
  if (!row) throw new Error(`row not found: ${handle}`);
  return row;
}

function hasRow(rootEl: HTMLElement, handle: string): boolean {
  return [...rootEl.querySelectorAll('.marked-handle')].some((el) =>
    el.textContent?.includes(handle),
  );
}

const ITEMS: PageMarkedItem[] = [
  { handle: 'misfavored', category: 'bot_spam', reason: '关键词命中', snippet: '推文正文' },
  { handle: 'spampeye', category: 'bot_spam', reason: '关键词命中', snippet: '推文正文' },
];

describe('CleanView 误标', () => {
  it('写入个人白名单并触发清单刷新', async () => {
    const refreshPageMarked = vi.fn().mockResolvedValue(undefined);
    const rootEl = renderCleanView(ITEMS, refreshPageMarked);
    expect(hasRow(rootEl, 'misfavored')).toBe(true);
    await act(async () => buttonInRow(rowOf(rootEl, 'misfavored'), '误标').click());
    expect(storageSet).toHaveBeenCalledWith(
      expect.objectContaining({
        allowlist: expect.arrayContaining([expect.objectContaining({ handle: 'misfavored' })]),
      }),
    );
    const patch = storageSet.mock.calls.find(([value]) => value.allowlist)?.[0];
    expect(
      Object.entries(patch).find(([key]) => key.startsWith('trainingSamplePending:'))?.[1],
    ).toMatchObject({ action: 'false-positive', handle: 'misfavored', text: '推文正文' });
    expect(refreshPageMarked).toHaveBeenCalled();
  });

  it('误标后整行立即离开清理列表', async () => {
    const rootEl = renderCleanView(ITEMS);
    await act(async () => {
      buttonInRow(rowOf(rootEl, 'misfavored'), '误标').click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(hasRow(rootEl, 'misfavored')).toBe(false);
    expect(hasRow(rootEl, 'spampeye')).toBe(true);
  });

  it('剩全部移除后列表归零且批量拉黑按钮禁用', async () => {
    const rootEl = renderCleanView(ITEMS);
    await act(async () => {
      buttonInRow(rowOf(rootEl, 'misfavored'), '误标').click();
      await new Promise((r) => setTimeout(r, 0));
      removeButton(rowOf(rootEl, 'spampeye')).click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(rootEl.textContent).toContain('已全部移除');
    expect(rootEl.querySelector<HTMLButtonElement>('.primary-button')).toBeNull();
  });
});

describe('CleanView 移除', () => {
  it('整行移除、不写白名单、不触发刷新', async () => {
    const refreshPageMarked = vi.fn().mockResolvedValue(undefined);
    const rootEl = renderCleanView(ITEMS, refreshPageMarked);
    expect(hasRow(rootEl, 'spampeye')).toBe(true);
    await act(async () => removeButton(rowOf(rootEl, 'spampeye')).click());
    expect(hasRow(rootEl, 'spampeye')).toBe(false);
    expect(refreshPageMarked).not.toHaveBeenCalled();
    expect(storageSet).not.toHaveBeenCalledWith(
      expect.objectContaining({ allowlist: expect.anything() }),
    );
  });

  it('全部移除后批量拉黑按钮禁用', async () => {
    const rootEl = renderCleanView(ITEMS, vi.fn().mockResolvedValue(undefined));
    await act(async () => {
      removeButton(rowOf(rootEl, 'misfavored')).click();
      await new Promise((r) => setTimeout(r, 0));
      removeButton(rowOf(rootEl, 'spampeye')).click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(rootEl.querySelector<HTMLButtonElement>('.primary-button')).toBeNull();
  });

  it('移除后批量拉黑只发剩下列表中的账号', async () => {
    const sendToXPage = vi.fn().mockResolvedValue({ status: 'started', count: 1 });
    const rootEl = renderCleanView(ITEMS, vi.fn().mockResolvedValue(undefined), sendToXPage);
    await act(async () => removeButton(rowOf(rootEl, 'spampeye')).click());
    const primary = rootEl.querySelector<HTMLButtonElement>('.primary-button');
    await act(async () => primary?.click());
    const msg = sendToXPage.mock.calls
      .map((call) => call[0])
      .find(
        (m) =>
          typeof m === 'object' &&
          m !== null &&
          (m as { type?: string }).type === 'feedsieve:run-page-block',
      ) as { handles?: string[] } | undefined;
    expect(msg?.handles).toEqual(['misfavored']);
  });
});

describe('CleanView 滚动位置', () => {
  it('切走再回来回到列表原来的位置', async () => {
    const many: PageMarkedItem[] = Array.from({ length: 40 }, (_, i) => ({
      handle: `spam_${i}`,
      category: 'bot_spam',
      reason: '关键词命中',
      snippet: '推文正文',
    }));
    async function mount(): Promise<{ host: HTMLDivElement; root: ReactDOM.Root }> {
      const host = document.createElement('div');
      host.className = 'popup-content';
      document.body.append(host);
      const root = ReactDOM.createRoot(host);
      mountedRoots.push(root);
      await act(async () => {
        root.render(
          React.createElement(CleanView, {
            language: 'zh' as const,
            notify: vi.fn(),
            sendToXPage: vi.fn().mockResolvedValue({}),
            pageMarked: many,
            refreshPageMarked: vi.fn().mockResolvedValue(undefined),
            pauseDestructive: false,
            killSwitchActive: false,
            communityEligible: [],
            communityLoading: false,
          }),
        );
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      return { host, root };
    }

    const first = await mount();
    first.host.scrollTop = 640;
    await act(async () => {
      first.host.dispatchEvent(new Event('scroll'));
    });
    // 立刻切走：此时 DOM 已经换掉、scrollTop 归零，保存要靠滚动时记下的值
    await act(async () => first.root.unmount());
    first.host.remove();

    const second = await mount();
    expect(second.host.scrollTop).toBe(640);
  });
});

describe('CleanView 恢复与边界状态', () => {
  it('全部移除后可一键恢复清单，避免空态死胡同', async () => {
    const rootEl = renderCleanView(ITEMS);
    await act(async () => {
      removeButton(rowOf(rootEl, 'misfavored')).click();
      removeButton(rowOf(rootEl, 'spampeye')).click();
    });
    expect(rootEl.textContent).toContain('已全部移除');
    const restoreBtn = [...rootEl.querySelectorAll<HTMLButtonElement>('button')].find(
      (btn) => btn.textContent?.trim() === '恢复',
    );
    expect(restoreBtn).toBeDefined();
    await act(async () => restoreBtn!.click());
    expect(hasRow(rootEl, 'misfavored')).toBe(true);
    expect(hasRow(rootEl, 'spampeye')).toBe(true);
  });

  it('取消勾选并移除该行后，全选/全不选按钮随真实选中态准确切换', async () => {
    const rootEl = renderCleanView(ITEMS);
    const checkbox = rowOf(rootEl, 'misfavored').querySelector<HTMLElement>('[role="checkbox"]')!;
    await act(async () => checkbox.click());
    const toggleBtn = () =>
      [...rootEl.querySelectorAll<HTMLButtonElement>('.action-bar button')][0]!;
    expect(toggleBtn().textContent?.trim()).toBe('全选');

    // 移除未勾选的 misfavored 后，仅剩的 spampeye 已全选，按钮应立即切回「全不选」
    await act(async () => removeButton(rowOf(rootEl, 'misfavored')).click());
    expect(toggleBtn().textContent?.trim()).toBe('全不选');
  });

  it('暂停且有失败项的队列展示失败计数徽章与 paused 状态属性', async () => {
    const pausedQueue = {
      id: 'q-1',
      source: 'page-batch',
      status: 'paused',
      pauseReason: 'rate_limit_storm',
      createdAt: 1,
      updatedAt: 2,
      tasks: [
        { handle: 'a', category: 'bot_spam', status: 'success' },
        { handle: 'b', category: 'bot_spam', status: 'failed', failureCode: 'rate_limited' },
        { handle: 'c', category: 'bot_spam', status: 'pending' },
      ],
    };
    const browserMock = (
      globalThis as unknown as {
        browser: { storage: { local: { get: ReturnType<typeof vi.fn> } } };
      }
    ).browser;
    browserMock.storage.local.get.mockResolvedValue({
      uiLanguage: 'zh',
      persistentBlockQueueV1: pausedQueue,
    });
    const rootEl = renderCleanView(ITEMS);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const panel = rootEl.querySelector<HTMLElement>('.queue-panel');
    expect(panel?.dataset.status).toBe('paused');
    expect(panel?.querySelector('.queue-failed-badge')?.textContent).toContain('1');
    expect(panel?.querySelector<HTMLElement>('.queue-fill')?.dataset.status).toBe('paused');
  });

  it('区分三种空态：不在 X 页（offline）、本页干净（shield）、全部移除（inbox）', async () => {
    const tabsCreate = vi.fn().mockResolvedValue({ id: 2 });
    const browserMock = (
      globalThis as unknown as {
        browser: Record<string, unknown>;
      }
    ).browser;

    // 1. 不在 X 页
    browserMock.tabs = {
      query: vi.fn().mockResolvedValue([{ id: 1, url: 'https://example.com', active: true }]),
      create: tabsCreate,
      onActivated: { addListener: vi.fn(), removeListener: vi.fn() },
      onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
    };
    const offEl = renderCleanView([]);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(
      offEl.querySelector('[data-slot="empty-illustration"][data-kind="offline"]'),
    ).not.toBeNull();
    const openXBtn = [...offEl.querySelectorAll<HTMLButtonElement>('button')].find(
      (btn) => btn.textContent?.trim() === '打开 X',
    );
    expect(openXBtn).toBeDefined();
    await act(async () => openXBtn!.click());
    expect(tabsCreate).toHaveBeenCalledWith({ url: 'https://x.com/home', active: true });

    // 2. 在 X 页且本页干净
    browserMock.tabs = {
      query: vi.fn().mockResolvedValue([{ id: 1, url: 'https://x.com/home', active: true }]),
      create: tabsCreate,
      onActivated: { addListener: vi.fn(), removeListener: vi.fn() },
      onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
    };
    const cleanEl = renderCleanView([]);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(
      cleanEl.querySelector('[data-slot="empty-illustration"][data-kind="shield"]'),
    ).not.toBeNull();
    expect(cleanEl.textContent).toContain('调整规则');
    expect(cleanEl.textContent).toContain('已屏蔽记录');

    // 3. 已全部移除
    const inboxEl = renderCleanView(ITEMS);
    await act(async () => {
      removeButton(rowOf(inboxEl, 'misfavored')).click();
      removeButton(rowOf(inboxEl, 'spampeye')).click();
    });
    expect(
      inboxEl.querySelector('[data-slot="empty-illustration"][data-kind="inbox"]'),
    ).not.toBeNull();
  });
});

describe('CleanView 社区贡献正反馈', () => {
  it('有非零贡献时展示极简数字行，全 0 或仅本地模式时静默隐藏且仅本地零请求', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ reports: 9, adopted: 4, rescues: 2 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const browserMock = (
      globalThis as unknown as {
        browser: { storage: { local: { get: ReturnType<typeof vi.fn> } } };
      }
    ).browser;

    // 1. 有非零贡献
    browserMock.storage.local.get.mockResolvedValue({
      uiLanguage: 'zh',
      installationId: 'install-uuid-12345678',
      communitySettings: { enabled: true, strength: 'standard', autoContribute: true },
    });
    const activeEl = renderCleanView([]);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    const bar = activeEl.querySelector('[data-testid="contribution-stats"]');
    expect(bar?.textContent).toContain('已上报 9 · 采纳 4 · 抢救 2');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 2. 全 0 时静默隐藏不占空间
    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ reports: 0, adopted: 0, rescues: 0 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const zeroEl = renderCleanView([]);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(zeroEl.querySelector('[data-testid="contribution-stats"]')).toBeNull();

    // 3. 仅本地模式（autoContribute=false）：静默隐藏且零请求
    fetchMock.mockClear();
    browserMock.storage.local.get.mockResolvedValue({
      uiLanguage: 'zh',
      installationId: 'install-uuid-12345678',
      communitySettings: { enabled: true, strength: 'standard', autoContribute: false },
    });
    const localEl = renderCleanView([]);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(localEl.querySelector('[data-testid="contribution-stats"]')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('CleanView 错误透出与误标刷新隔离', () => {
  it('社区批量拉黑透出 module-disabled 与 kill_switch 错误', async () => {
    const notify = vi.fn();
    const sendToXPage = vi
      .fn()
      .mockResolvedValueOnce({ status: 'error', error: 'module-disabled' })
      .mockResolvedValueOnce({ status: 'error', error: 'kill_switch' });

    const rootEl = document.createElement('div');
    document.body.append(rootEl);
    const root = ReactDOM.createRoot(rootEl);
    mountedRoots.push(root);
    act(() => {
      root.render(
        React.createElement(CleanView, {
          language: 'zh' as const,
          notify,
          sendToXPage,
          pageMarked: [],
          refreshPageMarked: vi.fn().mockResolvedValue(undefined),
          pauseDestructive: false,
          killSwitchActive: false,
          killSwitchReason: '维护中',
          communityEligible: [{ handle: 'bad_actor', category: 'bot_spam', net_votes: 5 } as never],
          communityLoading: false,
        }),
      );
    });

    const trigger = () =>
      [...rootEl.querySelectorAll<HTMLButtonElement>('section[aria-label="社区黑名单"] button')].at(
        -1,
      )!;
    // 二次确认后触发第一次（module-disabled）
    await act(async () => trigger().click());
    await act(async () => trigger().click());
    expect(notify).toHaveBeenCalledWith('过滤模块已关闭');

    // 二次确认后触发第二次（kill_switch）
    await act(async () => trigger().click());
    await act(async () => trigger().click());
    expect(notify).toHaveBeenCalledWith('维护者已暂停拉黑：维护中');
  });

  it('误标写入白名单成功后，页面刷新失败不误弹未打开 X 提示', async () => {
    const notify = vi.fn();
    const refreshPageMarked = vi.fn().mockRejectedValue(new Error('tab gone'));
    const rootEl = document.createElement('div');
    document.body.append(rootEl);
    const root = ReactDOM.createRoot(rootEl);
    mountedRoots.push(root);
    act(() => {
      root.render(
        React.createElement(CleanView, {
          language: 'zh' as const,
          notify,
          sendToXPage: vi.fn().mockResolvedValue({}),
          pageMarked: ITEMS,
          refreshPageMarked,
          pauseDestructive: false,
          killSwitchActive: false,
          communityEligible: [],
          communityLoading: false,
        }),
      );
    });

    await act(async () => {
      buttonInRow(rowOf(rootEl, 'misfavored'), '误标').click();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(notify).toHaveBeenCalledWith('已加入白名单 @misfavored');
    expect(notify).not.toHaveBeenCalledWith('请先打开或刷新 x.com');
  });

  it('首屏顶部前置自动标黄开关、灵敏度快捷切换与拉黑记录入口', async () => {
    const browserMock = (
      globalThis as unknown as {
        browser: { storage: { local: { get: ReturnType<typeof vi.fn> } } };
      }
    ).browser;
    browserMock.storage.local.get.mockResolvedValue({
      uiLanguage: 'zh',
      communitySettings: { enabled: true, strength: 'standard', autoContribute: true },
      blockedAccounts: [
        { handle: 'a', blockedAt: 1 },
        { handle: 'b', blockedAt: 2 },
      ],
    });
    const rootEl = renderCleanView([]);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });

    const quickBar = rootEl.querySelector('[data-testid="clean-quick-bar"]');
    expect(quickBar).not.toBeNull();
    expect(rootEl.querySelector('[data-testid="clean-blocked-link"]')?.textContent).toContain('2');

    const autoMarkSwitch = quickBar!.querySelector<HTMLElement>(
      '[role="switch"][aria-label="自动标黄"]',
    )!;
    expect(autoMarkSwitch.getAttribute('aria-checked')).toBe('true');
    await act(async () => {
      autoMarkSwitch.click();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(storageSet).toHaveBeenCalledWith(
      expect.objectContaining({
        communitySettings: expect.objectContaining({ enabled: false }),
      }),
    );
  });
});
