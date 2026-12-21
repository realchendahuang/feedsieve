// @vitest-environment happy-dom
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openOfficialPage } from '../../../src/lib/platform/site-links';
import { accountFromUrl, AiView } from './AiView';
import { AiDisplaySettings } from './settings/AiDisplaySettings';

// 「查看全部 AI 号」只验证跳转目标，不真开标签页
vi.mock('../../../src/lib/platform/site-links', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/lib/platform/site-links')>();
  return { ...actual, openOfficialPage: vi.fn(async () => undefined) };
});

const tabUrl = 'https://x.com/Alice';
let lookup: unknown;
let records: unknown[];
let sessionStored: Record<string, unknown>;
let localStored: Record<string, unknown>;
const mounted: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  vi.clearAllMocks();
  lookup = { remote: null, myVote: null, mine: null };
  records = [];
  sessionStored = {};
  localStored = {};
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as unknown as { browser: unknown }).browser = {
    tabs: {
      query: vi.fn(async () => [{ id: 1, url: tabUrl, active: true }]),
      update: vi.fn(async () => undefined),
      create: vi.fn(async () => undefined),
      onActivated: { addListener: vi.fn(), removeListener: vi.fn() },
      onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
    },
    runtime: {
      sendMessage: vi.fn(async (msg: { type: string }) =>
        msg.type === 'feedsieve:ai-lookup'
          ? lookup
          : msg.type === 'feedsieve:ai-checks'
            ? records
            : null,
      ),
    },
    storage: {
      session: {
        get: vi.fn(async () => ({ ...sessionStored })),
        set: vi.fn(async (items: Record<string, unknown>) => Object.assign(sessionStored, items)),
      },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      local: {
        // 持久化拉黑队列（persistentBlockQueueV1）、安全账本（数组键）等按 key 读取
        get: vi.fn(async (key?: string | string[]) => {
          if (Array.isArray(key)) {
            const out: Record<string, unknown> = {};
            for (const k of key) {
              if (k in localStored) out[k] = localStored[k];
            }
            return out;
          }
          if (typeof key === 'string') return { [key]: localStored[key] };
          return { ...localStored };
        }),
        set: vi.fn(async (items: Record<string, unknown>) => Object.assign(localStored, items)),
      },
    },
  };
});

afterEach(() => {
  for (const root of mounted.splice(0)) act(() => root.unmount());
  document.body.innerHTML = '';
});

async function render(
  sendToXPage: Parameters<typeof AiView>[0]['sendToXPage'] = vi.fn(async () => ({ ok: true })),
  options: {
    aiEligible?: Array<{ handle: string; score: number | null }>;
    aiListCount?: number;
    notify?: (message: string | null) => void;
    pauseDestructive?: boolean;
    killSwitchActive?: boolean;
    killSwitchReason?: string;
  } = {},
) {
  const host = document.createElement('div');
  host.className = 'popup-content';
  document.body.appendChild(host);
  const root = ReactDOM.createRoot(host);
  mounted.push(root);
  await act(async () => {
    root.render(
      <AiView
        language="zh"
        notify={options.notify ?? (() => undefined)}
        sendToXPage={sendToXPage}
        aiEligible={options.aiEligible ?? []}
        aiListCount={options.aiListCount ?? 1}
        pauseDestructive={options.pauseDestructive}
        killSwitchActive={options.killSwitchActive}
        killSwitchReason={options.killSwitchReason}
      />,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return { host, root, sendToXPage };
}

/** 按键名/文案找「社区 AI 名单」区块里的按钮（官方跳转图标靠 aria-label 区分） */
function aiListSection(host: HTMLElement): HTMLElement {
  const section = host.querySelector<HTMLElement>('section[aria-label="社区 AI 名单"]');
  if (!section) throw new Error('community ai list section not found');
  return section;
}

function aiBlockButton(host: HTMLElement): HTMLButtonElement {
  const button = [...aiListSection(host).querySelectorAll<HTMLButtonElement>('button')].find(
    (candidate) =>
      candidate.dataset.slot !== 'help-icon' &&
      !candidate.getAttribute('aria-label')?.startsWith('查看全部'),
  );
  if (!button) throw new Error('ai block button not found');
  return button;
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

function aiQueueFixture(source: 'ai-batch' | 'community-batch'): Record<string, unknown> {
  return {
    id: 'queue-1',
    source,
    status: 'running',
    createdAt: 1,
    updatedAt: 2,
    tasks: [
      { handle: 'aislop_one', category: 'ai_slop', status: 'success' },
      { handle: 'aislop_two', category: 'ai_slop', status: 'failed', failureCode: 'no-id' },
      { handle: 'aislop_three', category: 'ai_slop', status: 'pending' },
    ],
  };
}

const AI_ELIGIBLE = [
  { handle: 'aislop_one', score: 0.91 },
  { handle: 'aislop_two', score: null },
];

describe('AiView', () => {
  it('从主页、帖子详情取当前账号', () => {
    expect(accountFromUrl('https://x.com/Alice/with_replies')).toBe('alice');
    expect(accountFromUrl('https://x.com/bob/status/123')).toBe('bob');
    expect(accountFromUrl('https://x.com/home')).toBeNull();
    expect(accountFromUrl('https://example.com/alice')).toBeNull();
  });

  it('有结论：显示百分比、档位、票数；我测过的列表', async () => {
    lookup = {
      remote: {
        handle: 'alice',
        verdict: 'ai',
        score: 0.92,
        reply_count: 14,
        rhythm: { fast: 0.1, short: 0, cv: 0.5, median_gap: 300 },
        judged_at: 1,
        expires_at: 2,
        expired: false,
        votes: { ai_count: 3, human_count: 1, listed: true },
      },
      myVote: 'ai',
    };
    records = [{ handle: 'alice', verdict: 'ai', score: 0.92, judgedAt: 1, vote: 'ai' }];
    const { host } = await render();
    expect(host.querySelector('.ai-pct')?.textContent).toBe('90%');
    expect(host.querySelector('.ai-level')?.textContent).toBe('AI 感爆棚');
    expect(host.textContent).toContain('3 人认为是 AI · 1 人认为是真人 · 已进社区 AI 名单');
    expect(host.querySelector('.ai-votes .is-selected')?.textContent).toBe('是 AI');
    // 「我测过的」默认折叠：标题行显示数量，展开后才渲染记录行
    const historyToggle = host.querySelector<HTMLButtonElement>('.block-head-toggle');
    expect(historyToggle?.getAttribute('aria-expanded')).toBe('false');
    expect(historyToggle?.textContent).toContain('1');
    expect(host.querySelector('.ai-row')).toBeNull();
    await act(async () => historyToggle?.click());
    expect(host.querySelector('.ai-row')?.textContent).toContain('@alice');
  });

  it('社区票数决出真人：显示社区结论，不再出现复核中', async () => {
    lookup = {
      remote: {
        handle: 'alice',
        verdict: 'human',
        score: null,
        reply_count: 0,
        rhythm: null,
        judged_at: 1,
        expires_at: 2,
        expired: false,
        public: true,
        pending: false,
        contested: false,
        votes: { ai_count: 1, human_count: 4, listed: false },
      },
      myVote: 'human',
    };
    const { host } = await render();
    expect(host.textContent).toContain('社区结论：真人（AI 1 · 真人 4）');
    expect(host.textContent).not.toContain('复核中');
    expect(host.querySelector('.ai-votes .is-selected')?.textContent).toBe('是真人');
  });

  it('社区票数持平：显示社区争议中，并允许继续投票', async () => {
    lookup = {
      remote: {
        handle: 'alice',
        verdict: null,
        score: null,
        reply_count: 0,
        rhythm: null,
        judged_at: 1,
        expires_at: 2,
        expired: false,
        public: false,
        pending: false,
        contested: true,
        votes: { ai_count: 3, human_count: 3, listed: false },
      },
      myVote: null,
    };
    const { host } = await render();
    expect(host.textContent).toContain('社区争议中：AI 3 · 真人 3');
    expect(host.querySelectorAll('.ai-votes button')).toHaveLength(2);
  });

  it('服务端没公开时显示自己测的结果，并标明只有本人能看到', async () => {
    lookup = {
      remote: {
        handle: 'alice',
        verdict: null,
        score: null,
        reply_count: 0,
        rhythm: null,
        judged_at: 1,
        expires_at: 2,
        expired: false,
        public: false,
        pending: true,
        votes: { ai_count: 0, human_count: 0, listed: false },
      },
      myVote: null,
      mine: {
        handle: 'alice',
        verdict: 'suspect',
        score: 0.55,
        judgedAt: 1,
        replyCount: 10,
        confirmed: false,
      },
    };
    const { host } = await render();
    expect(host.querySelector('.ai-pct')?.textContent).toBe('55%');
    expect(host.textContent).toContain('只有你能看到');
  });

  it('没测过：开始检测发给 X 页面', async () => {
    const { host, sendToXPage } = await render();
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent === '开始检测')!;
    await act(async () => button.click());
    expect(sendToXPage).toHaveBeenCalledWith({
      type: 'feedsieve:ai-start',
      handle: 'alice',
      force: false,
    });
  });

  it('显示设置收进齿轮页：AI 味页不再有识别范围，开关改完写本机', async () => {
    const { host } = await render();
    expect(host.textContent).not.toContain('识别范围');

    const settingsHost = document.createElement('div');
    settingsHost.className = 'popup-content';
    document.body.appendChild(settingsHost);
    const settingsRoot = ReactDOM.createRoot(settingsHost);
    mounted.push(settingsRoot);
    await act(async () => {
      settingsRoot.render(<AiDisplaySettings language="zh" />);
      await new Promise((r) => setTimeout(r, 0));
    });

    const switchEl = settingsHost.querySelector<HTMLElement>(
      '[role="switch"][aria-label="标记已关注账号"]',
    )!;
    expect(switchEl.getAttribute('aria-checked')).toBe('false');
    await act(async () => {
      switchEl.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(switchEl.getAttribute('aria-checked')).toBe('true');
    const browserMock = (
      globalThis as unknown as {
        browser: { storage: { local: { set: ReturnType<typeof vi.fn> } } };
      }
    ).browser;
    expect(browserMock.storage.local.set).toHaveBeenCalledWith({
      aiCheckSettingsV1: { mode: 'mark', scope: 'all', markFollowing: true },
    });
  });

  it('切走再回来回到记录列表原来的位置', async () => {
    records = Array.from({ length: 40 }, (_, i) => ({
      handle: `user${i}`,
      verdict: 'ai',
      score: 0.9,
      judgedAt: i,
      vote: 'ai',
    }));
    const first = await render();
    first.host.scrollTop = 640;
    await act(async () => {
      first.host.dispatchEvent(new Event('scroll'));
    });
    // 立刻切走：此时 DOM 已经换掉、scrollTop 归零，保存要靠滚动时记下的值
    await act(async () => first.root.unmount());
    first.host.remove();

    const second = await render();
    expect(second.host.scrollTop).toBe(640);
  });
});

describe('AiView › 社区 AI 名单', () => {
  it('显示名单总数与可屏蔽数，按钮可用', async () => {
    const { host } = await render(undefined, {
      aiEligible: AI_ELIGIBLE,
      aiListCount: 128,
    });
    const section = aiListSection(host);
    expect(section.textContent).toContain('社区 AI 名单');
    expect(section.textContent).toContain('已收录 128 个 · 可屏蔽 2 个');
    expect(aiBlockButton(host).textContent).toBe('一键屏蔽');
    expect(aiBlockButton(host).disabled).toBe(false);
  });

  it('没有可屏蔽账号：隐藏冗余禁用按钮，由空态提示并让帮助图标紧贴标题', async () => {
    const { host } = await render(undefined, { aiEligible: [], aiListCount: 128 });
    const section = aiListSection(host);
    expect(section.textContent).not.toContain('暂无可屏蔽账号');
    expect(section.querySelector('.row-label [data-slot="help-icon"]')).not.toBeNull();
    expect(section.querySelector('[data-slot="empty-state"]')?.textContent).toContain(
      '暂无高风险待屏蔽账号',
    );
  });

  it('点「查看全部 AI 号」打开官网 AI 号广场', async () => {
    const { host } = await render(undefined, {
      aiEligible: AI_ELIGIBLE,
      aiListCount: 128,
    });
    const link = aiListSection(host).querySelector<HTMLButtonElement>(
      'button[aria-label="查看全部 AI 号"]',
    );
    expect(link).not.toBeNull();
    await act(async () => link!.click());
    expect(openOfficialPage).toHaveBeenCalledWith('https://feedsieve.win/ai');
  });

  it('点一键屏蔽先展开预览：列出账号与分数，不发消息', async () => {
    const sendToXPage = vi.fn(async () => ({ status: 'started', id: 'queue-1', count: 2 }));
    const { host } = await render(sendToXPage, { aiEligible: AI_ELIGIBLE, aiListCount: 128 });
    await act(async () => aiBlockButton(host).click());
    await flush();
    expect(sendToXPage).not.toHaveBeenCalled();
    const preview = host.querySelector<HTMLElement>('.ai-preview');
    expect(preview).not.toBeNull();
    expect(preview?.textContent).toContain('将屏蔽 2 个账号');
    expect(preview?.textContent).toContain('@aislop_one');
    expect(preview?.textContent).toContain('AI 味 90%');
    expect(preview?.textContent).toContain('@aislop_two');
    expect(preview?.textContent).toContain('无模型分数');
  });

  it('预览里点确认才入队，成功后收起预览并提示', async () => {
    const notify = vi.fn();
    const sendToXPage = vi.fn(async () => ({ status: 'started', id: 'queue-1', count: 2 }));
    const { host } = await render(sendToXPage, {
      aiEligible: AI_ELIGIBLE,
      aiListCount: 128,
      notify,
    });
    await act(async () => aiBlockButton(host).click());
    await flush();
    const confirm = [
      ...host.querySelectorAll<HTMLButtonElement>('.ai-preview-actions button'),
    ].find((candidate) => candidate.textContent === '确认屏蔽 2 个');
    expect(confirm).not.toBeUndefined();
    await act(async () => confirm!.click());
    await flush();
    expect(sendToXPage).toHaveBeenCalledTimes(1);
    expect(sendToXPage).toHaveBeenCalledWith({
      type: 'feedsieve:ai-block-start',
      items: [
        { handle: 'aislop_one', category: 'ai_slop' },
        { handle: 'aislop_two', category: 'ai_slop' },
      ],
    });
    expect(notify).toHaveBeenCalledWith('已加入拉黑队列（2 个）');
    expect(host.querySelector('.ai-preview')).toBeNull();
  });

  it('预览里点取消收起面板，不发消息', async () => {
    const sendToXPage = vi.fn(async () => ({ status: 'started', id: 'queue-1', count: 2 }));
    const { host } = await render(sendToXPage, { aiEligible: AI_ELIGIBLE, aiListCount: 128 });
    await act(async () => aiBlockButton(host).click());
    await flush();
    const cancel = [...host.querySelectorAll<HTMLButtonElement>('.ai-preview-actions button')].find(
      (candidate) => candidate.textContent === '取消',
    );
    await act(async () => cancel!.click());
    await flush();
    expect(sendToXPage).not.toHaveBeenCalled();
    expect(host.querySelector('.ai-preview')).toBeNull();
  });

  it('本月已屏蔽计数只统计 origin=ai-batch 且在本月的记录', async () => {
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    localStored.blockedAccounts = [
      { handle: 'a', blockedAt: monthStart + 3_600_000, origin: 'ai-batch' },
      { handle: 'b', blockedAt: monthStart + 3_600_000, origin: 'community-batch' },
      { handle: 'c', blockedAt: monthStart - 3_600_000, origin: 'ai-batch' },
    ];
    const { host } = await render(undefined, { aiEligible: AI_ELIGIBLE, aiListCount: 128 });
    await flush();
    expect(host.textContent).toContain('本月已屏蔽 1 个 AI 号');
  });

  it('队列进度只显示 source=ai-batch 的队列', async () => {
    // 社区黑名单批量队列正在跑：伪人页不应该把它的进度画到自己头上
    localStored.persistentBlockQueueV1 = aiQueueFixture('community-batch');
    const community = await render(undefined, {
      aiEligible: AI_ELIGIBLE,
      aiListCount: 128,
    });
    await flush();
    expect(community.host.querySelector('.queue-panel')).toBeNull();

    // 同样是 running 队列，换成 ai-batch 才显示进度（3 条：1 成功 1 失败 1 待执行）
    localStored.persistentBlockQueueV1 = aiQueueFixture('ai-batch');
    const ai = await render(undefined, { aiEligible: AI_ELIGIBLE, aiListCount: 128 });
    await flush();
    const panel = ai.host.querySelector('.queue-panel');
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain('进度 2 / 3');
    expect(panel?.querySelector('.queue-failed-badge')?.textContent).toContain('1');
  });

  it('预览面板按 Escape 关闭，并随可屏蔽列表归零自动隐藏', async () => {
    const { host, root, sendToXPage } = await render(undefined, {
      aiEligible: AI_ELIGIBLE,
      aiListCount: 128,
    });
    await act(async () => aiBlockButton(host).click());
    await flush();
    expect(host.querySelector('.ai-preview')).not.toBeNull();

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(host.querySelector('.ai-preview')).toBeNull();

    // 重新打开后若 aiEligible 归零，预览自动不展示
    await act(async () => aiBlockButton(host).click());
    await flush();
    expect(host.querySelector('.ai-preview')).not.toBeNull();
    await act(async () => {
      root.render(
        <AiView
          language="zh"
          notify={() => undefined}
          sendToXPage={sendToXPage}
          aiEligible={[]}
          aiListCount={128}
        />,
      );
    });
    expect(host.querySelector('.ai-preview')).toBeNull();
  });

  it('档位标签携带 data-tone 语义属性且进度点夹在 [2%, 98%] 轨道内', async () => {
    lookup = {
      remote: {
        handle: 'alice',
        verdict: 'ai',
        score: 1,
        reply_count: 10,
        rhythm: null,
        judged_at: 1,
        expires_at: 2,
        expired: false,
        votes: { ai_count: 2, human_count: 0, listed: false },
      },
      myVote: null,
    };
    const { host } = await render();
    const badge = host.querySelector<HTMLElement>('.ai-level');
    expect(badge?.dataset.tone).toBe('ai');
    const dot = host.querySelector<HTMLElement>('.ai-meter span');
    expect(dot?.style.left).toBe('98%');
  });

  it('空态衔接：不在个人主页（profile）、无检测记录（shield）与无待屏蔽项（filter）均提供下一步 CTA', async () => {
    const browserMock = (
      globalThis as unknown as {
        browser: { tabs: { query: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> } };
      }
    ).browser;
    browserMock.tabs.query.mockResolvedValue([{ id: 1, url: 'https://x.com/home', active: true }]);

    const { host } = await render(undefined, { aiEligible: [], aiListCount: 12 });
    expect(
      host.querySelector('[data-slot="empty-illustration"][data-kind="profile"]'),
    ).not.toBeNull();
    expect(
      host.querySelector('[data-slot="empty-illustration"][data-kind="filter"]'),
    ).not.toBeNull();
    expect(
      host.querySelector('[data-slot="empty-illustration"][data-kind="shield"]'),
    ).not.toBeNull();

    const checkSelfButtons = [...host.querySelectorAll<HTMLButtonElement>('button')].filter(
      (btn) => btn.textContent?.trim() === '测测我自己',
    );
    expect(checkSelfButtons).toHaveLength(1);

    const browseBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (btn) => btn.textContent?.trim() === '去 X 浏览',
    );
    expect(browseBtn).toBeDefined();
    await act(async () => browseBtn!.click());
    expect(browserMock.tabs.update).toHaveBeenCalledWith(1, { url: 'https://x.com/home' });
  });

  it('区分 kill_switch 与 module-disabled 错误并响应 pauseDestructive 禁用拉黑', async () => {
    const notify = vi.fn();
    const sendToXPage = vi
      .fn()
      .mockResolvedValueOnce({ status: 'error', error: 'module-disabled' })
      .mockResolvedValueOnce({ status: 'error', error: 'kill_switch' });

    const { host } = await render(sendToXPage, {
      aiEligible: AI_ELIGIBLE,
      aiListCount: 128,
      notify,
      killSwitchReason: '维护暂停',
    });

    // 第一次触发 module-disabled
    await act(async () => aiBlockButton(host).click());
    await flush();
    await act(async () => {
      [...host.querySelectorAll<HTMLButtonElement>('.ai-preview-actions button')]
        .find((b) => b.textContent === '确认屏蔽 2 个')!
        .click();
    });
    await flush();
    expect(notify).toHaveBeenCalledWith('AI 检测模块已关闭');

    // 第二次触发 kill_switch
    await act(async () => aiBlockButton(host).click());
    await flush();
    await act(async () => {
      [...host.querySelectorAll<HTMLButtonElement>('.ai-preview-actions button')]
        .find((b) => b.textContent === '确认屏蔽 2 个')!
        .click();
    });
    await flush();
    expect(notify).toHaveBeenCalledWith('维护者已暂停拉黑：维护暂停');

    // pauseDestructive=true 时直接禁用一键屏蔽按钮并展示告警
    const paused = await render(undefined, {
      aiEligible: AI_ELIGIBLE,
      aiListCount: 128,
      pauseDestructive: true,
      killSwitchActive: true,
      killSwitchReason: '维护暂停',
    });
    expect(aiBlockButton(paused.host).disabled).toBe(true);
    expect(paused.host.querySelector('.alert')?.textContent).toContain('维护暂停');
  });

  it('队列因额度用尽暂停时读取真实 safety.budget 而非硬编码 400', async () => {
    localStored.blockSafetyBudgetV1 = { dailyLimit: 150 };
    localStored.persistentBlockQueueV1 = {
      ...aiQueueFixture('ai-batch'),
      status: 'paused',
      pauseReason: 'quota_exhausted',
    };
    const { host } = await render(undefined, { aiEligible: AI_ELIGIBLE, aiListCount: 128 });
    await flush();
    await flush();
    expect(host.querySelector('.queue-panel')?.textContent).toContain('150');
  });

  it('AiDisplaySettings 监听 aiCheckSettingsV1 变化实时同步 UI', async () => {
    let storageListener:
      | ((changes: Record<string, { newValue?: unknown }>, area: string) => void)
      | null = null;
    const browserMock = (
      globalThis as unknown as {
        browser: {
          storage: {
            onChanged: {
              addListener: ReturnType<typeof vi.fn>;
              removeListener: ReturnType<typeof vi.fn>;
            };
          };
        };
      }
    ).browser;
    browserMock.storage.onChanged.addListener = vi.fn((fn) => {
      storageListener = fn;
    });
    localStored.aiCheckSettingsV1 = { mode: 'mark', scope: 'all', markFollowing: false };

    const settingsHost = document.createElement('div');
    document.body.appendChild(settingsHost);
    const settingsRoot = ReactDOM.createRoot(settingsHost);
    mounted.push(settingsRoot);
    await act(async () => {
      settingsRoot.render(<AiDisplaySettings language="zh" />);
      await new Promise((r) => setTimeout(r, 10));
    });

    const switchEl = () =>
      settingsHost.querySelector<HTMLElement>('[role="switch"][aria-label="标记已关注账号"]')!;
    expect(switchEl().getAttribute('aria-checked')).toBe('false');

    await act(async () => {
      localStored.aiCheckSettingsV1 = { mode: 'fold', scope: 'blue', markFollowing: true };
      storageListener?.(
        { aiCheckSettingsV1: { newValue: localStored.aiCheckSettingsV1 } },
        'local',
      );
      await new Promise((r) => setTimeout(r, 15));
    });
    expect(switchEl().getAttribute('aria-checked')).toBe('true');
  });
});
