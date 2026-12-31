// @vitest-environment happy-dom
// popup 渲染冒烟测试：防止「渲染期崩溃 → 白屏」再犯（曾因三态分支写错崩在 null.map）
import { readFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showToast } from '../../src/lib/platform/toast';
import type { PersistentBlockQueueState } from '../../src/lib/queue/block-queue-store';
import { UI_THEME_CACHE_KEY } from '../../src/lib/settings/ui-settings';
import App, { fitPopupToScreen } from './App';

let storageSet: ReturnType<typeof vi.fn>;
let runtimeSendMessage: ReturnType<typeof vi.fn>;
let tabSendMessage: ReturnType<typeof vi.fn>;
const mountedRoots: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  for (const root of mountedRoots.splice(0)) root.unmount();
  document.body.replaceChildren();
  document.documentElement.classList.remove('dark');
  delete document.documentElement.dataset.toneMode;
  delete document.documentElement.dataset.toneThemePref;
  localStorage.removeItem(UI_THEME_CACHE_KEY);
  storageSet = vi.fn().mockResolvedValue(undefined);
  runtimeSendMessage = vi.fn().mockResolvedValue({ status: 'up_to_date' });
  tabSendMessage = vi.fn().mockResolvedValue({ blocked: [], failed: [] });
  vi.stubGlobal('browser', {
    storage: {
      local: {
        remove: vi.fn(),
        // 提供空社区快照：真实环境下无快照时 lib 会用内置名单兜底（99+ 条），
        // 会让名单 tab 徽章常驻 99、按钮文本带数字，干扰本套冒烟断言。
        get: vi
          .fn()
          .mockResolvedValue({ uiLanguage: 'zh', communitySnapshotV2: communitySnapshot([]) }),
        set: storageSet,
      },
      onChanged: {
        addListener: vi.fn(),
        removeListener: vi.fn(),
      },
    },
    tabs: {
      query: vi.fn().mockResolvedValue([{ id: 1, active: true, url: 'https://x.com/home' }]),
      sendMessage: tabSendMessage,
    },
    runtime: {
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
      sendMessage: runtimeSendMessage,
    },
  });
});

afterEach(async () => {
  const roots = mountedRoots.splice(0);
  if (roots.length > 0) {
    await act(async () => {
      for (const root of roots) root.unmount();
    });
  }
});

function renderApp(): HTMLElement {
  // jsdom 默认 innerHeight=768 会被判成侧边栏模式；固定成弹窗实际高度
  Object.defineProperty(window, 'innerHeight', { value: 600, configurable: true });
  // 默认栏目是「洞察」；这组冒烟测试从「清理」开始
  history.replaceState(null, '', '/?view=clean');
  const rootEl = document.createElement('div');
  document.body.append(rootEl);
  const root = ReactDOM.createRoot(rootEl);
  mountedRoots.push(root);
  root.render(React.createElement(App));
  return rootEl;
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 1200): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
}

/**
 * 视图是 React.lazy 的：点完栏目要等一次异步导入才挂上。
 * 真实定时器等宏任务；测试里开了假定时器时手动推进，不然导入永远排不上。
 */
async function waitForLazy(predicate: () => boolean, timeoutMs = 12_000): Promise<void> {
  const startedAt = Date.now();
  while (!predicate()) {
    if (Date.now() - startedAt > timeoutMs) throw new Error('lazy view did not render');
    if (vi.isFakeTimers()) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(16);
      });
    } else {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 16));
      });
    }
  }
}

function visibleButtonText(candidate: Element): string {
  const clone = candidate.cloneNode(true) as HTMLElement;
  // nav 徽章、计数与 ToneTabs 隐形防抖占位不进文本匹配
  clone
    .querySelectorAll(
      '.nav-badge, .settings-tab-count, .settings-ios-cell-value, [aria-hidden="true"]',
    )
    .forEach((badge) => badge.remove());
  return clone.textContent?.trim() ?? '';
}

function buttonWithText(root: HTMLElement, label: string): HTMLButtonElement {
  const button = [...root.querySelectorAll('button')].find(
    (candidate) => visibleButtonText(candidate) === label,
  );
  if (!button) throw new Error(`button not found: ${label}`);
  return button;
}

function findSwitch(root: HTMLElement, label: string, prefix = false): HTMLElement | null {
  const selector = prefix
    ? `[role="switch"][aria-label^="${label}"]`
    : `[role="switch"][aria-label="${label}"]`;
  return root.querySelector<HTMLElement>(selector);
}

function isSwitchChecked(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLInputElement) return el.checked;
  return el.getAttribute('aria-checked') === 'true';
}

function isSwitchDisabled(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLInputElement || el instanceof HTMLButtonElement) return el.disabled;
  return el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('data-disabled');
}

/** 点顶栏齿轮进入一级设置菜单（iOS 分组目录）。 */
async function openSettingsRoot(root: HTMLElement): Promise<void> {
  if (root.querySelector('.settings-ios-root') !== null) {
    if (root.querySelector('.settings-ios-list') === null) {
      // 已在二级设置页时，点左上角「< 设置」回一级目录
      await act(async () => root.querySelector<HTMLButtonElement>('.masthead-back')!.click());
    }
    await waitForLazy(() => root.querySelector('.settings-ios-list') !== null);
    return;
  }
  await waitForLazy(() => root.querySelector('.masthead .nav-settings') !== null, 400);
  const gear = root.querySelector<HTMLButtonElement>('.masthead .nav-settings')!;
  await act(async () => gear.click());
  await waitForLazy(() => root.querySelector('.settings-ios-list') !== null);
}

/** 一级目录点指定条目进入二级详情页。 */
async function openSettingsSection(root: HTMLElement, label: string): Promise<void> {
  await openSettingsRoot(root);
  const cell = [...root.querySelectorAll<HTMLButtonElement>('.settings-ios-cell')].find(
    (item) => item.querySelector('.settings-ios-cell-label')?.textContent?.trim() === label,
  );
  if (!cell) throw new Error(`settings cell not found: ${label}`);
  await act(async () => cell.click());
  await waitForLazy(() => root.querySelector('.settings-ios-list') === null);
}

function personalConfigFile(customPhrase = '迁移关键词'): File {
  return new File(
    [
      JSON.stringify({
        format: 'feedsieve-personal-config',
        schemaVersion: 1,
        exportedAt: '2026-09-02T00:00:00.000Z',
        keywordRules: {
          customPhrases: [customPhrase],
          knownCategoryIds: ['adult_gray_traffic'],
          subscribedCategoryIds: ['adult_gray_traffic'],
          disabledOfficialRuleIds: [],
        },
        preferences: { uiLanguage: 'zh', communityEnabled: true, markStrength: 'standard' },
      }),
    ],
    'feedsieve-personal-config.json',
    { type: 'application/json' },
  );
}

function whitelistSnapshot(entry: { handle: string; note: string }): {
  snapshot_version: string;
  synced_at: number;
  body: string;
} {
  return {
    snapshot_version: '2026.09.12.1',
    synced_at: Date.now(),
    body: JSON.stringify({
      schema_version: 2,
      snapshot_version: '2026.09.12.1',
      generated_at: '2026-09-12T00:00:00.000Z',
      entries: [],
      verified: [],
      whitelist: [
        {
          handle: entry.handle,
          x_user_id: null,
          note: entry.note,
          added_at: '2026-09-12T00:00:00.000Z',
        },
      ],
    }),
  };
}

async function chooseFile(input: HTMLInputElement, file: File): Promise<void> {
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));
  });
}

function communitySnapshot(
  handles: Array<{ handle: string; maintainer?: boolean }>,
  options: { killSwitch?: unknown } = {},
) {
  return {
    snapshot_version: '2026.09.02.7',
    synced_at: Date.now(),
    body: JSON.stringify({
      schema_version: 2,
      snapshot_version: '2026.09.02.7',
      generated_at: '2026-09-02T00:00:00.000Z',
      entries: handles.map(({ handle, maintainer }) => ({
        handle,
        x_user_id: null,
        aliases: [],
        category: 'bot_spam',
        sources: maintainer ? ['maintainer'] : ['community'],
        ...(maintainer ? { maintainer_note: '维护者确认的垃圾账号' } : {}),
        community_score: maintainer ? 0 : 0.5,
        report_count: maintainer ? 0 : 3,
        rescue_count: 0,
        net_votes: maintainer ? 0 : 3,
        first_seen_at: '2026-09-02T00:00:00.000Z',
        updated_at: '2026-09-02T00:00:00.000Z',
        evidence_post_ids: [],
      })),
      ...(options.killSwitch !== undefined ? { kill_switch: options.killSwitch } : {}),
    }),
  };
}

describe('popup App 渲染冒烟', { timeout: 15_000 }, () => {
  it('automatically clears transient notices', async () => {
    const rootEl = renderApp();
    await waitForLazy(() => rootEl.querySelector('.masthead') !== null);

    vi.useFakeTimers();
    try {
      await act(async () => {
        showToast('瞬时提示测试');
      });

      expect(rootEl.textContent).toContain('瞬时提示测试');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4_000);
      });
      expect(rootEl.textContent).not.toContain('瞬时提示测试');
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens on the profile view when the active tab is a creator profile', async () => {
    (browser.tabs.query as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 1, active: true, url: 'https://x.com/alice' },
    ]);
    // renderApp 固定带 ?view=clean（链接指定了视图就照旧）；这里模拟直接点开扩展图标
    Object.defineProperty(window, 'innerHeight', { value: 600, configurable: true });
    history.replaceState(null, '', '/');
    const rootEl = document.createElement('div');
    document.body.append(rootEl);
    const root = ReactDOM.createRoot(rootEl);
    mountedRoots.push(root);
    await act(async () => {
      root.render(React.createElement(App));
    });
    await waitForCondition(
      () => rootEl.querySelector('.section-subnav .is-active')?.textContent === '博主',
    );
    expect(rootEl.querySelector('.floating-dock .is-active')?.textContent).toBe('发现');
    expect(rootEl.querySelector('.section-subnav .is-active')?.textContent).toBe('博主');
    // 判断完之前不渲染热帖：热帖页的工具栏一次都没出现过
    expect(rootEl.querySelector('.hot-view')).toBeNull();
  });

  it('renders header and empty page-marked hint without throwing', async () => {
    const rootEl = renderApp();
    // 等 storage/tabs 异步 resolve 完成（加载态「…」过渡到空态提示）
    await waitForLazy(() => rootEl.textContent?.includes('本页没有标黄的账号') ?? false);

    // 顶部只有栏目，不放商标和名字
    expect(rootEl.querySelector('.masthead')?.textContent).not.toContain('福滤娃');
    expect(rootEl.querySelector('.masthead img')).toBeNull();
    expect(rootEl.textContent).toContain('本页标黄');
    expect(rootEl.textContent).toContain('本页没有标黄的账号');
    expect(rootEl.textContent).toContain('社区黑名单');
    const dock = [...rootEl.querySelectorAll('.floating-dock button')].map(
      (button) => button.textContent,
    );
    expect(dock).toEqual(['发现', '创作', '屏蔽']);
    // 全屏严格只有一颗设置齿轮（顶栏右上角），彻底消灭业务页重复齿轮
    expect(rootEl.querySelectorAll('button[aria-label="设置"]')).toHaveLength(1);
    expect(rootEl.querySelectorAll('button[aria-label$="设置"]')).toHaveLength(1);
    expect(rootEl.querySelector('.masthead-title')?.textContent).toBe('黑名单');

    // 点顶栏唯一齿轮先进入一级分组目录（iOS 设置页范式）
    await openSettingsRoot(rootEl);
    expect(rootEl.querySelector('.masthead-settings-title')?.textContent).toBe('设置');
    // 进入设置页后隐藏右上角冗余齿轮，避免重复入口
    expect(rootEl.querySelector('.masthead .nav-settings')).toBeNull();
    expect(rootEl.querySelector('.masthead-back')?.textContent).toBe('黑名单');
    expect(
      [...rootEl.querySelectorAll('.settings-ios-cell-label')].map((el) => el.textContent?.trim()),
    ).toEqual([
      '通用',
      '热帖与博主',
      '发帖与排期',
      '过滤与净化',
      '过滤规则',
      '名单管理',
      '数据与隐私',
      '关于',
    ]);

    // 二级页：通用（分享链接偏好 + 界面语言）
    await openSettingsSection(rootEl, '通用');
    expect(rootEl.querySelector('.masthead-settings-title')?.textContent).toBe('通用');
    expect(rootEl.querySelector('.masthead-back')?.textContent).toBe('设置');
    await waitForLazy(() => {
      const btn = rootEl.querySelector<HTMLButtonElement>('[aria-label="预览链接"] button');
      return btn !== null && !btn.disabled;
    });
    const fxBtn = [
      ...rootEl.querySelectorAll<HTMLButtonElement>('[aria-label="预览链接"] button'),
    ].find((b) => visibleButtonText(b) === 'fxtwitter')!;
    await act(async () => {
      fxBtn.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(storageSet).toHaveBeenCalledWith({
      shareSettingsV1: { nativeLinkClean: 'strip', previewProvider: 'fxtwitter' },
    });

    const previewModeBtn = [
      ...rootEl.querySelectorAll<HTMLButtonElement>('[aria-label="原生复制链接"] button'),
    ].find((b) => visibleButtonText(b) === '转预览')!;
    await act(async () => {
      previewModeBtn.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(storageSet).toHaveBeenCalledWith({
      shareSettingsV1: { nativeLinkClean: 'preview', previewProvider: 'fxtwitter' },
    });

    const previewOffBtn = [
      ...rootEl.querySelectorAll<HTMLButtonElement>('[aria-label="预览链接"] button'),
    ].find((b) => visibleButtonText(b) === '关')!;
    await act(async () => {
      previewOffBtn.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(storageSet).toHaveBeenCalledWith({
      shareSettingsV1: { nativeLinkClean: 'strip', previewProvider: 'off' },
    });

    const shareToggle = findSwitch(rootEl, '分享菜单')!;
    await act(async () => {
      shareToggle.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(previewOffBtn.disabled || previewOffBtn.getAttribute('aria-disabled') === 'true').toBe(
      true,
    );
    await act(async () => {
      shareToggle.click();
      await new Promise((r) => setTimeout(r, 0));
    });

    // 二级页：发帖与排期
    await openSettingsSection(rootEl, '发帖与排期');
    const composeToggle = findSwitch(rootEl, '发帖辅助');
    expect(isSwitchChecked(composeToggle)).toBe(true);
    await act(async () => {
      composeToggle?.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(storageSet).toHaveBeenCalledWith({
      composeScheduleV1: expect.objectContaining({ composeHelper: false, articleHelper: false }),
    });

    // 切英文并核验过滤与净化英文文案
    await openSettingsSection(rootEl, '通用');
    await act(async () => buttonWithText(rootEl, 'EN').click());
    await openSettingsSection(rootEl, 'Filter & cleaner UI');
    expect(rootEl.textContent).toContain('Detection level');
    expect(rootEl.textContent).toContain('Cleaner UI');
  });

  it('发现二级 tab：热帖 / 博主，切走再切回停在原处', async () => {
    const rootEl = renderApp();
    await waitForLazy(() => rootEl.querySelector('.floating-dock button') !== null);
    await act(async () => buttonWithText(rootEl, '发现').click());
    await waitForLazy(() => rootEl.querySelector('.section-subnav button') !== null);

    const subnavLabels = (): (string | null)[] =>
      [...rootEl.querySelectorAll('.section-subnav button')].map((button) => button.textContent);
    const activeSubtab = (): string | null | undefined =>
      rootEl.querySelector('.section-subnav .is-active')?.textContent;

    expect(subnavLabels()).toEqual(['热帖', '博主']);
    expect(activeSubtab()).toBe('热帖');

    // 切到博主：底部浮岛仍停在「发现」
    await act(async () => buttonWithText(rootEl, '博主').click());
    await waitForLazy(() => activeSubtab() === '博主');
    expect(rootEl.querySelector('.floating-dock .is-active')?.textContent).toBe('发现');

    // 切到别的栏目再回「发现」：停在刚才的博主
    await act(async () => buttonWithText(rootEl, '屏蔽').click());
    await waitForLazy(() => rootEl.querySelector('.masthead-title')?.textContent === '黑名单');
    await act(async () => buttonWithText(rootEl, '发现').click());
    await waitForLazy(() => activeSubtab() === '博主');
    expect(activeSubtab()).toBe('博主');
  });

  it('在二级设置页关闭模块后对应子 tab 立即消失，整组关闭时底部浮岛分组消失', async () => {
    const store: Record<string, unknown> = {
      uiLanguage: 'zh',
      communitySnapshotV2: communitySnapshot([]),
    };
    (browser.storage.local.get as ReturnType<typeof vi.fn>).mockImplementation(async () => ({
      ...store,
    }));
    storageSet.mockImplementation(async (patch: Record<string, unknown>) => {
      Object.assign(store, patch);
    });
    const rootEl = renderApp();

    await openSettingsSection(rootEl, '热帖与博主');
    const hotSwitch = findSwitch(rootEl, '热帖')!;
    await act(async () => {
      hotSwitch.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(rootEl.querySelector('.masthead .nav-settings')).toBeNull();

    const profileSwitch = findSwitch(rootEl, '博主')!;
    await act(async () => {
      profileSwitch.click();
      await new Promise((r) => setTimeout(r, 0));
    });

    // 设置页打开期间底部浮岛隐藏（避免遮挡底部设置项），退出设置后核验「发现」分组已消失
    expect(rootEl.querySelector('.floating-dock')).toBeNull();
    expect(rootEl.querySelector('.masthead .nav-settings')).toBeNull();
    await act(async () => rootEl.querySelector<HTMLButtonElement>('.masthead-back')!.click());
    await waitForLazy(() => rootEl.querySelector('.settings-ios-list') !== null);
    await act(async () => rootEl.querySelector<HTMLButtonElement>('.masthead-back')!.click());
    const dock = [...rootEl.querySelectorAll('.floating-dock button')].map((button) =>
      visibleButtonText(button),
    );
    expect(dock).not.toContain('发现');
  });

  it('发帖与排期二级页：修改每小时条数写回本机，并支持返回一级设置与原业务页', async () => {
    const rootEl = renderApp();
    await openSettingsSection(rootEl, '发帖与排期');
    await waitForLazy(() => rootEl.textContent?.includes('集中时段') ?? false);
    expect(rootEl.textContent).toContain('本周最多');

    const perHourNative = rootEl.querySelector<HTMLSelectElement>(
      'select[aria-label="每小时最多"]',
    );
    if (perHourNative) {
      await act(async () => {
        perHourNative.value = '2';
        perHourNative.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 0));
      });
    } else {
      const trigger = rootEl.querySelector<HTMLButtonElement>(
        '[data-slot="select-trigger"][aria-label*="每小时最多"]',
      );
      if (!trigger) throw new Error('per-hour select not found');
      await act(async () => {
        trigger.click();
        await new Promise((r) => setTimeout(r, 0));
      });
      const option = [...document.querySelectorAll<HTMLElement>('[data-slot="select-item"]')].find(
        (el) => el.textContent?.includes('2'),
      );
      if (!option) throw new Error('per-hour option 2 not found');
      await act(async () => {
        option.click();
        await new Promise((r) => setTimeout(r, 0));
      });
    }
    expect(storageSet).toHaveBeenCalledWith({
      composeScheduleV1: expect.objectContaining({
        windows: expect.arrayContaining([expect.objectContaining({ perHour: 2 })]),
      }),
    });

    // 左上角「< 设置」回一级目录，再点左上角退回业务页
    await act(async () => rootEl.querySelector<HTMLButtonElement>('.masthead-back')!.click());
    await waitForLazy(() => rootEl.querySelector('.settings-ios-list') !== null);
    await act(async () => rootEl.querySelector<HTMLButtonElement>('.masthead-back')!.click());
    expect(rootEl.querySelector('.settings-ios-root')).toBeNull();
  });

  it('过滤规则与名单管理二级页：支持词库开关、悬停说明、白名单添加与推荐白名单展开', async () => {
    (browser.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({
      uiLanguage: 'zh',
      communitySnapshotV2: whitelistSnapshot({
        handle: 'goodactor',
        note: '知名科普博主，多次被模板误标，复核为正常账号',
      }),
    });

    const rootEl = renderApp();
    await openSettingsSection(rootEl, '过滤规则');
    await waitForLazy(
      () => rootEl.querySelector('[data-testid="filter-rules-tab-packs"]') !== null,
    );
    await act(async () => {
      rootEl.querySelector<HTMLButtonElement>('[data-testid="filter-rules-tab-packs"]')!.click();
    });
    await waitForLazy(() => rootEl.textContent?.includes('官方预置词库') ?? false);
    expect(rootEl.textContent).toContain('黄推 / 成人引流');

    const helpIcon = rootEl.querySelector<HTMLElement>(
      '[aria-label="命中会标黄，是否拉黑由你决定。"]',
    );
    if (!helpIcon) throw new Error('community help icon not found');
    await act(async () => {
      helpIcon.focus();
      await new Promise((r) => setTimeout(r, 200));
    });
    expect(document.body.querySelector('[data-slot="tooltip-content"]')?.textContent).toContain(
      '命中会标黄',
    );
    await act(async () => {
      helpIcon.blur();
      await new Promise((r) => setTimeout(r, 150));
    });
    expect(document.body.querySelector('[data-slot="tooltip-content"]')).toBeNull();

    const adultToggle = findSwitch(rootEl, '黄推 / 成人引流', true);
    expect(isSwitchChecked(adultToggle)).toBe(true);
    await act(async () => adultToggle?.click());
    expect(isSwitchChecked(adultToggle)).toBe(false);

    // 进名单管理二级页，顶部液滴 Tab 切白名单（不再有第 3 层）
    await openSettingsSection(rootEl, '名单管理');
    await waitForLazy(() => rootEl.querySelector('.settings-lists-tabs') !== null);
    const allowlistTab = [
      ...rootEl.querySelectorAll<HTMLButtonElement>('.settings-lists-tabs [role="tab"]'),
    ].find((candidate) => visibleButtonText(candidate).startsWith('白名单'));
    if (!allowlistTab) throw new Error('tab not found: 白名单');
    await act(async () => allowlistTab.click());
    await waitForLazy(() => rootEl.querySelector('#allowlist-handle') !== null);

    const input = rootEl.querySelector<HTMLInputElement>('#allowlist-handle')!;
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      valueSetter?.call(input, '@MyHero88');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      buttonWithText(rootEl, '添加').click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(storageSet).toHaveBeenCalledWith({
      allowlist: [expect.objectContaining({ handle: 'myhero88' })],
    });
    expect(rootEl.textContent).toContain('已加入白名单 @myhero88');

    const toggle = rootEl.querySelector<HTMLButtonElement>('.disclosure');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(rootEl.textContent).not.toContain('知名科普博主');
    await act(async () => toggle?.click());
    expect(rootEl.querySelector('.account-note')?.textContent).toBe(
      '知名科普博主，多次被模板误标，复核为正常账号',
    );
  });

  it('数据与隐私二级页：仅本地运行锁定全站热榜，支持个人配置 v1/v2 预览导入与英文文案', async () => {
    const rootEl = renderApp();
    await openSettingsSection(rootEl, '数据与隐私');
    await waitForLazy(() => rootEl.textContent?.includes('备份与迁移') ?? false);

    const rowInput = (label: string) =>
      [...rootEl.querySelectorAll<HTMLElement>('.row')]
        .find((row) => row.textContent?.includes(label))
        ?.querySelector<HTMLElement>('[role="switch"], input[type="checkbox"]');

    expect(isSwitchChecked(rowInput('仅本地运行') ?? null)).toBe(false);
    expect(isSwitchChecked(rowInput('参与全站热榜') ?? null)).toBe(true);
    await act(async () => {
      rowInput('参与全站热榜')?.click();
      await Promise.resolve();
    });
    expect(storageSet).toHaveBeenCalledWith({
      communitySettings: expect.objectContaining({ hotContribute: false, autoContribute: true }),
    });
    await act(async () => {
      rowInput('仅本地运行')?.click();
      await Promise.resolve();
    });
    expect(isSwitchDisabled(rowInput('参与全站热榜') ?? null)).toBe(true);
    expect(isSwitchChecked(rowInput('参与全站热榜') ?? null)).toBe(false);

    const input = rootEl.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error('personal config input not found');
    await chooseFile(input, new File(['{'], 'broken.json', { type: 'application/json' }));
    expect(rootEl.textContent).toContain('这不是可导入的福滤娃个人配置');

    await chooseFile(input, personalConfigFile('替换关键词'));
    expect(rootEl.textContent).toContain('导入预览');
    await act(async () => {
      buttonWithText(rootEl, '替换导入').click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(storageSet).toHaveBeenCalledWith(
      expect.objectContaining({ keywordRulesV1: expect.anything() }),
    );
    expect(storageSet.mock.calls.filter(([value]) => 'installationId' in value).length).toBe(0);
    expect(rootEl.textContent).toContain('仅本地设置已更新');

    // v2 个人配置导入
    storageSet.mockClear();
    const v2File = new File(
      [
        JSON.stringify({
          format: 'feedsieve-personal-config',
          schemaVersion: 2,
          exportedAt: '2026-11-18T00:00:00.000Z',
          keywordRules: {
            customPhrases: ['迁移关键词'],
            knownCategoryIds: ['adult_gray_traffic'],
            subscribedCategoryIds: ['adult_gray_traffic'],
            disabledOfficialRuleIds: [],
          },
          preferences: { uiLanguage: 'zh', communityEnabled: true, markStrength: 'standard' },
          uiSettings: { cleanUi: true, hideForYou: true },
          modules: {
            hot: true,
            profile: false,
            write: true,
            filter: true,
            shareMenu: true,
          },
          insight: { badges: false, profileLine: true },
        }),
      ],
      'feedsieve-personal-config-v2.json',
      { type: 'application/json' },
    );
    await chooseFile(input, v2File);
    expect(rootEl.textContent).toContain('界面净化（2 项）');
    await act(async () => {
      buttonWithText(rootEl, '合并导入').click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(storageSet).toHaveBeenCalledWith(
      expect.objectContaining({
        uiSettingsV1: expect.objectContaining({ cleanUi: true, hideForYou: true, v: 2 }),
      }),
    );
    expect(storageSet).toHaveBeenCalledWith(
      expect.objectContaining({
        moduleSettingsV1: expect.objectContaining({ profile: false }),
      }),
    );
  });

  it('renders page-marked accounts after querying the active x.com tab', async () => {
    vi.stubGlobal('browser', {
      storage: {
        local: {
          remove: vi.fn(),
          get: vi.fn().mockResolvedValue({ uiLanguage: 'zh' }),
          set: vi.fn().mockResolvedValue(undefined),
        },
        onChanged: {
          addListener: vi.fn(),
          removeListener: vi.fn(),
        },
      },
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 1, active: true, url: 'https://x.com/home' }]),
        // 页面黄框清单：内容脚本实时查询返回（communityHitReason 新句式）
        sendMessage: vi
          .fn()
          .mockResolvedValue([
            { handle: 'spamking88', category: 'copy_paste', reason: '3 人标记 · 重复刷屏' },
          ]),
      },
      runtime: {
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        sendMessage: vi.fn().mockResolvedValue({ status: 'up_to_date' }),
      },
    });

    const rootEl = renderApp();
    await waitForCondition(() => rootEl.textContent?.includes('@spamking88') ?? false);

    expect(rootEl.textContent).toContain('@spamking88');
    // 理由里和类别标签重复的那一段去掉
    expect(rootEl.querySelector('.category-tag')?.textContent).toBe('重复刷屏');
    expect(rootEl.querySelector('.reason-text')?.textContent).toBe('3 人标记');
    expect(rootEl.querySelector('.primary-button')?.textContent).toBe('拉黑 1 个');
  });

  it('shows the community blocklist as one row and queues every eligible account', async () => {
    const snapshot = communitySnapshot([
      { handle: 'three_votes' },
      { handle: 'maintained', maintainer: true },
    ]);
    vi.stubGlobal('browser', {
      storage: {
        local: {
          remove: vi.fn(),
          get: vi.fn().mockResolvedValue({ uiLanguage: 'zh', communitySnapshotV2: snapshot }),
          set: vi.fn().mockResolvedValue(undefined),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 1, active: true, url: 'https://x.com/home' }]),
        sendMessage: tabSendMessage,
      },
      runtime: {
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        sendMessage: runtimeSendMessage,
      },
    });

    const rootEl = renderApp();
    await waitForLazy(() => rootEl.textContent?.includes('2 个未拉黑') ?? false);
    // 社区黑名单只占一行：数量 + 全部拉黑，不再逐条列出
    expect(rootEl.textContent).toContain('2 个未拉黑');
    expect(rootEl.textContent).not.toContain('@three_votes');

    await act(async () => {
      buttonWithText(rootEl, '全部拉黑').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      // 全部拉黑需要二次确认
      buttonWithText(rootEl, '再点一次：拉黑 2 个').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(tabSendMessage).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        type: 'feedsieve:community-block-start',
        items: [
          { handle: 'three_votes', category: 'bot_spam' },
          { handle: 'maintained', category: 'bot_spam' },
        ],
      }),
    );
  });

  it('never sends cleanup actions to a background X tab', async () => {
    const snapshot = communitySnapshot([{ handle: 'three_votes' }]);
    vi.stubGlobal('browser', {
      storage: {
        local: {
          remove: vi.fn(),
          get: vi.fn().mockResolvedValue({ uiLanguage: 'zh', communitySnapshotV2: snapshot }),
          set: storageSet,
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      tabs: {
        query: vi.fn().mockResolvedValue([
          { id: 1, active: true, url: 'https://example.com/' },
          { id: 2, active: false, url: 'https://x.com/home' },
        ]),
        sendMessage: tabSendMessage,
      },
      runtime: {
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        sendMessage: runtimeSendMessage,
      },
    });

    const rootEl = renderApp();
    await waitForLazy(() => rootEl.textContent?.includes('1 个未拉黑') ?? false);
    await act(async () => {
      buttonWithText(rootEl, '全部拉黑').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      buttonWithText(rootEl, '再点一次：拉黑 1 个').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(tabSendMessage).not.toHaveBeenCalled();
    expect(rootEl.textContent).toContain('请先打开或刷新 x.com');
  });

  it('官方暂停开关生效时禁用拉黑入口并显示理由', async () => {
    const snapshot = communitySnapshot([{ handle: 'three_votes' }], {
      killSwitch: {
        destructive_actions_disabled: true,
        reason: '接口排查中',
        disabled_since: '2026-09-07T00:00:00Z',
      },
    });
    vi.stubGlobal('browser', {
      storage: {
        local: {
          remove: vi.fn(),
          get: vi.fn().mockResolvedValue({ uiLanguage: 'zh', communitySnapshotV2: snapshot }),
          set: vi.fn().mockResolvedValue(undefined),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 1, active: true, url: 'https://x.com/home' }]),
        sendMessage: tabSendMessage,
      },
      runtime: {
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        sendMessage: runtimeSendMessage,
      },
    });

    const rootEl = renderApp();
    // Wait for observable async state, not machine-dependent fixed rendering latency.
    await vi.waitFor(() => {
      expect(rootEl.textContent).toContain('维护者已暂停拉黑：接口排查中');
    });
    // 社区批量入口本来可用（有合格条目），降级后必须禁用
    expect(buttonWithText(rootEl, '全部拉黑').disabled).toBe(true);
  });

  it('Block 接口能力失败时禁用拉黑入口并显示降级提示', async () => {
    const caps = {
      sessionUsable: true,
      csrfAvailable: true,
      block: 'failed',
      unblock: 'unknown',
      userIdResolution: 'unknown',
      timelineParsing: 'unknown',
      updatedAt: 0,
    };
    vi.stubGlobal('browser', {
      storage: {
        local: {
          remove: vi.fn(),
          get: vi.fn().mockResolvedValue({ uiLanguage: 'zh' }),
          set: vi.fn().mockResolvedValue(undefined),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 1, active: true, url: 'https://x.com/home' }]),
        sendMessage: vi.fn().mockResolvedValue(caps),
      },
      runtime: {
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        sendMessage: runtimeSendMessage,
      },
    });

    const rootEl = renderApp();
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(rootEl.textContent).toContain('拉黑接口暂不可用');
    expect(buttonWithText(rootEl, '全部拉黑').disabled).toBe(true);
  });

  it('能力快照正常时（working）不显示降级提示', async () => {
    vi.stubGlobal('browser', {
      storage: {
        local: {
          remove: vi.fn(),
          get: vi.fn().mockResolvedValue({ uiLanguage: 'zh' }),
          set: vi.fn().mockResolvedValue(undefined),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 1, active: true, url: 'https://x.com/home' }]),
        sendMessage: vi.fn().mockResolvedValue({
          sessionUsable: true,
          csrfAvailable: true,
          block: 'working',
          unblock: 'working',
          userIdResolution: 'working',
          timelineParsing: 'working',
          updatedAt: 0,
        }),
      },
      runtime: {
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        sendMessage: runtimeSendMessage,
      },
    });

    const rootEl = renderApp();
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(rootEl.textContent).not.toContain('拉黑接口暂不可用');
  });

  it('页面批量拉黑队列完成后重新拉取黄框，「一键拉黑全部」随真实剩余禁用', async () => {
    const snapshot = communitySnapshot([{ handle: 'three_votes' }]);
    // push 模式收集所有 addListener 注册的回调：popup 同时订阅队列与安全账本等多个 storage 通道，
    // 单槽位 holder 会让后注册的订阅顶掉队列回调（真实浏览器是 N 个监听器并存）
    const queueListeners: Array<(changes: Record<string, unknown>, areaName: string) => void> = [];
    const fireStorageChange = (changes: Record<string, unknown>): void => {
      for (const listener of queueListeners) listener(changes, 'local');
    };
    let storedQueue: PersistentBlockQueueState | null = null;
    vi.stubGlobal('browser', {
      storage: {
        local: {
          remove: vi.fn(),
          get: vi.fn(() => {
            const base: Record<string, unknown> = {
              uiLanguage: 'zh',
              communitySnapshotV2: snapshot,
            };
            if (storedQueue) base.persistentBlockQueueV1 = storedQueue;
            return Promise.resolve(base);
          }),
          set: vi.fn().mockResolvedValue(undefined),
        },
        onChanged: {
          addListener: vi.fn(
            (listener: (changes: Record<string, unknown>, areaName: string) => void) => {
              queueListeners.push(listener);
            },
          ),
          removeListener: vi.fn(),
        },
      },
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 1, active: true, url: 'https://x.com/home' }]),
        sendMessage: tabSendMessage,
      },
      runtime: {
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        sendMessage: runtimeSendMessage,
      },
    });

    // 首屏：页面有 3 个黄框 → 按钮可用并带计数
    tabSendMessage.mockResolvedValue([
      { handle: 'alpha', category: 'bot_spam', reason: 'r' },
      { handle: 'bravo', category: 'bot_spam', reason: 'r' },
      { handle: 'charlie', category: 'bot_spam', reason: 'r' },
    ]);
    const rootEl = renderApp();
    await waitForLazy(() => rootEl.querySelector('.primary-button')?.textContent === '拉黑 3 个');

    const blockAll = rootEl.querySelector<HTMLButtonElement>('.primary-button');
    expect(blockAll?.disabled).toBe(false);
    expect(blockAll?.textContent).toBe('拉黑 3 个');

    // 队列写入 running → 按钮仍禁用（进行中）；完成后重新拉黄框 → 已清空 → 放行并禁用
    storedQueue = {
      id: 'q1',
      source: 'page-batch',
      status: 'running',
      tasks: [],
      createdAt: 0,
      updatedAt: 0,
    };
    fireStorageChange({ persistentBlockQueueV1: {} });
    await new Promise((resolve) => setTimeout(resolve, 30));

    tabSendMessage.mockResolvedValueOnce([]);
    storedQueue = { ...storedQueue, status: 'completed', updatedAt: 1 };
    fireStorageChange({ persistentBlockQueueV1: {} });
    await waitForLazy(() => rootEl.textContent?.includes('本页没有标黄的账号') ?? false);

    const refreshCalls = tabSendMessage.mock.calls.filter(
      ([, message]) =>
        Object.prototype.hasOwnProperty.call(message, 'type') &&
        (message as { type: string }).type === 'feedsieve:page-marked-list',
    );
    expect(refreshCalls.length).toBeGreaterThanOrEqual(2);
    // 清空后主按钮随列表一起消失，显示空态
    expect(rootEl.querySelector('.primary-button')).toBeNull();
    expect(rootEl.textContent).toContain('本页没有标黄的账号');
  });

  it('社区清理队列收尾有失败项时，如实展示失败原因而不是让按钮无声重试', async () => {
    const snapshot = communitySnapshot([{ handle: 'cndon91', maintainer: true }]);
    const failedQueue: PersistentBlockQueueState = {
      id: 'q2',
      source: 'community-batch',
      status: 'completed',
      tasks: [
        {
          handle: 'cndon91',
          category: 'adult_gray_traffic',
          status: 'failed',
          failureCode: 'no-id',
          lastErrorCode: 'no-id',
        },
      ],
      createdAt: 0,
      updatedAt: 1,
    };
    vi.stubGlobal('browser', {
      storage: {
        local: {
          remove: vi.fn(),
          get: vi.fn().mockResolvedValue({
            uiLanguage: 'zh',
            communitySnapshotV2: snapshot,
            persistentBlockQueueV1: failedQueue,
          }),
          set: vi.fn().mockResolvedValue(undefined),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 1, active: true, url: 'https://x.com/home' }]),
        sendMessage: tabSendMessage,
      },
      runtime: {
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        sendMessage: runtimeSendMessage,
      },
    });

    const rootEl = renderApp();
    await new Promise((resolve) => setTimeout(resolve, 150));
    // 失败条目与原因如实展示，避免「怎么都清不掉」的无声死循环
    expect(rootEl.textContent).toContain('@cndon91');
    expect(rootEl.textContent).toContain('缺少用户 ID');
    // 剩余可清理条目仍在，可重试
    expect(buttonWithText(rootEl, '全部拉黑').disabled).toBe(false);
  });

  it('额度用尽暂停时给友情提醒，点「仍要继续」显式放行本轮', async () => {
    const pausedQueue: PersistentBlockQueueState = {
      id: 'q4',
      source: 'community-batch',
      status: 'paused',
      pauseReason: 'quota_exhausted',
      tasks: [
        { handle: 'cndon91', category: 'adult_gray_traffic', status: 'pending' },
        { handle: 'spamking88', category: 'bot_spam', status: 'success' },
      ],
      createdAt: 0,
      updatedAt: 1,
    };
    vi.stubGlobal('browser', {
      storage: {
        local: {
          remove: vi.fn(),
          get: vi.fn().mockResolvedValue({
            uiLanguage: 'zh',
            persistentBlockQueueV1: pausedQueue,
          }),
          set: vi.fn().mockResolvedValue(undefined),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 1, active: true, url: 'https://x.com/home' }]),
        sendMessage: tabSendMessage,
      },
      runtime: {
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        sendMessage: runtimeSendMessage,
      },
    });

    const rootEl = renderApp();
    // 等可观察的状态，不靠固定延迟：全量校验并发高时 150ms 不一定够
    await vi.waitFor(() => expect(rootEl.textContent).toContain('今日额度已用完'));
    // 友情提醒：额度到顶 + 风险提示；不再是「只能明天继续」的硬规定
    expect(rootEl.textContent).toContain('今日额度已用完（400/24 小时）');
    expect(rootEl.textContent).toContain('仍要继续可以，但被 X 临时限制的风险会变高');
    await act(async () => buttonWithText(rootEl, '仍要继续').click());
    expect(tabSendMessage).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ type: 'feedsieve:block-queue-resume' }),
    );
  });

  it('页面批量收尾有失败项时，在当前页面卡片如实展示原因（账号已消失与解析失败分开）', async () => {
    const failedQueue: PersistentBlockQueueState = {
      id: 'q3',
      source: 'page-batch',
      status: 'completed',
      tasks: [
        {
          handle: 'mtzntzvcuuvan5',
          category: 'adult_gray_traffic',
          status: 'failed',
          failureCode: 'no_user',
          lastErrorCode: 'no_user',
        },
        {
          handle: 'petersulli92sm',
          category: 'adult_gray_traffic',
          status: 'failed',
          failureCode: 'rate_limited',
          lastErrorCode: 'rate_limited',
        },
      ],
      createdAt: 0,
      updatedAt: 1,
    };
    vi.stubGlobal('browser', {
      storage: {
        local: {
          remove: vi.fn(),
          get: vi.fn().mockResolvedValue({
            uiLanguage: 'zh',
            persistentBlockQueueV1: failedQueue,
          }),
          set: vi.fn().mockResolvedValue(undefined),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 1, active: true, url: 'https://x.com/search' }]),
        sendMessage: tabSendMessage,
      },
      runtime: {
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        sendMessage: runtimeSendMessage,
      },
    });

    const rootEl = renderApp();
    await new Promise((resolve) => setTimeout(resolve, 150));

    // 死账号与瞬时失败语义分开：前者不用重试，后者等待重试
    expect(rootEl.textContent).toContain('@mtzntzvcuuvan5账号已不存在');
    expect(rootEl.textContent).toContain('@petersulli92sm请求过于频繁');
  });

  it('支持在当前页面卡片浏览帖子正文，并可移除误伤项后再一键拉黑', async () => {
    vi.stubGlobal('browser', {
      storage: {
        local: {
          remove: vi.fn(),
          get: vi.fn().mockResolvedValue({ uiLanguage: 'zh' }),
          set: vi.fn().mockResolvedValue(undefined),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 1, active: true, url: 'https://x.com/home' }]),
        sendMessage: tabSendMessage,
      },
      runtime: {
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        sendMessage: runtimeSendMessage,
      },
    });

    tabSendMessage.mockImplementation(async (_tabId, msg) => {
      if ((msg as { type: string }).type === 'feedsieve:page-marked-list') {
        return [
          {
            handle: 'spam_queen',
            displayName: '小甜甜 🌸',
            category: 'adult_gray_traffic',
            reason: '色情引流',
            snippet: '哥哥看我置顶私聊',
          },
          {
            handle: 'normal_user',
            displayName: '普通博主',
            category: 'other',
            reason: '可疑关键词',
            snippet: '这是一条正常的讨论',
          },
        ];
      }
      if ((msg as { type: string }).type === 'feedsieve:run-page-block') {
        return { status: 'started', count: 1 };
      }
      return undefined;
    });

    const rootEl = renderApp();
    await waitForCondition(() => rootEl.textContent?.includes('小甜甜 🌸') ?? false);

    // 帖子正文与昵称直接可见，供用户快速辨识
    expect(rootEl.textContent).toContain('小甜甜 🌸');
    expect(rootEl.textContent).toContain('哥哥看我置顶私聊');
    expect(rootEl.textContent).toContain('普通博主');
    expect(rootEl.textContent).toContain('这是一条正常的讨论');

    const primaryBtn = rootEl.querySelector<HTMLButtonElement>('.primary-button');
    expect(primaryBtn?.textContent).toBe('拉黑 2 个');

    // 用户快速移除误伤的 normal_user
    const excludeBtns = rootEl.querySelectorAll<HTMLButtonElement>('button[aria-label^="移除"]');
    expect(excludeBtns.length).toBe(2);
    await act(async () => {
      excludeBtns[1]?.click(); // 移除第 2 个（normal_user）
    });

    // 移除后整行离开清单，其余按钮文案联动为选中的 1 个
    const reviewedRows = [...rootEl.querySelectorAll('.marked-list li')];
    expect(reviewedRows.some((row) => row.textContent?.includes('normal_user'))).toBe(false);
    // 移除专属账号后没有另行勾选，按钮回到「全部 · 剩余数」
    expect(primaryBtn?.textContent).toBe('拉黑 1 个');

    // 点击一键拉黑，校验只发出了未移除的账号
    await act(async () => {
      primaryBtn?.click();
    });

    const blockCalls = tabSendMessage.mock.calls.filter(
      ([, msg]) => (msg as { type: string }).type === 'feedsieve:run-page-block',
    );
    expect(blockCalls.length).toBe(1);
    expect((blockCalls[0]?.[1] as { handles: string[] } | undefined)?.handles).toEqual([
      'spam_queen',
    ]);
  });
  it('旧链接参数直达二级页，左上角一次退回一级菜单；默认打开热帖且点齿轮先入一级菜单', async () => {
    Object.defineProperty(window, 'innerHeight', { value: 600, configurable: true });
    history.replaceState(null, '', '/?view=lists&list=blocked');
    const rootEl = document.createElement('div');
    document.body.append(rootEl);
    const root = ReactDOM.createRoot(rootEl);
    mountedRoots.push(root);
    await act(async () => root.render(React.createElement(App)));
    await waitForLazy(() => rootEl.querySelector('.settings-lists-tabs') !== null);
    expect(rootEl.querySelector('.masthead-settings-title')?.textContent).toBe('名单管理');
    expect(rootEl.querySelector('.masthead-back')?.textContent).toBe('设置');
    expect(rootEl.querySelector('.masthead .nav-settings')).toBeNull();

    // 只需一次返回即回到一级设置菜单，再一次返回回到业务页
    await act(async () => rootEl.querySelector<HTMLButtonElement>('.masthead-back')!.click());
    await waitForLazy(() => rootEl.querySelector('.settings-ios-list') !== null);
    expect(rootEl.querySelector('.masthead-settings-title')?.textContent).toBe('设置');
    await act(async () => rootEl.querySelector<HTMLButtonElement>('.masthead-back')!.click());
    expect(rootEl.querySelector('.settings-ios-root')).toBeNull();
    expect(rootEl.textContent).toContain('本页标黄');

    history.replaceState(null, '', '/');
    const second = document.createElement('div');
    document.body.append(second);
    const root2 = ReactDOM.createRoot(second);
    mountedRoots.push(root2);
    await act(async () => root2.render(React.createElement(App)));
    await waitForCondition(
      () => second.querySelector('.section-subnav .is-active')?.textContent === '热帖',
    );
    expect(second.querySelector('.floating-dock .is-active')?.textContent).toBe('发现');
    expect(second.querySelector('.section-subnav .is-active')?.textContent).toBe('热帖');
    expect(second.querySelectorAll('button[aria-label$="设置"]')).toHaveLength(1);
    await act(async () => {
      second.querySelector<HTMLButtonElement>('.masthead .nav-settings')!.click();
    });
    await waitForLazy(() => second.querySelector('.settings-ios-list') !== null);
    expect(second.querySelector('.masthead-settings-title')?.textContent).toBe('设置');
    expect(second.querySelector('.masthead-back')?.textContent).toBe('热帖');
  });

  it('设置页支持 Escape 逐级返回，且关键词页支持重复拦截、逗号批量导入与删除撤销', async () => {
    const store: Record<string, unknown> = {
      uiLanguage: 'zh',
      communitySnapshotV2: communitySnapshot([]),
    };
    const localStorage = (
      globalThis as unknown as {
        browser: {
          storage: {
            local: { get: ReturnType<typeof vi.fn>; set: ReturnType<typeof vi.fn> };
          };
        };
      }
    ).browser.storage.local;
    localStorage.get.mockImplementation(async (keys?: string | string[]) => {
      if (typeof keys === 'string') return { [keys]: store[keys] };
      return { ...store };
    });
    localStorage.set.mockImplementation(async (patch: Record<string, unknown>) => {
      Object.assign(store, patch);
    });

    history.replaceState(null, '', '/?view=keywords');
    const rootEl = document.createElement('div');
    document.body.append(rootEl);
    const root = ReactDOM.createRoot(rootEl);
    mountedRoots.push(root);
    await act(async () => root.render(React.createElement(App)));
    await waitForLazy(() => rootEl.querySelector('.inline-form input') !== null);

    const input = rootEl.querySelector<HTMLInputElement>('.inline-form input')!;
    const form = rootEl.querySelector<HTMLFormElement>('.inline-form')!;
    const setValue = (val: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, val);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };

    // 逗号批量导入（含重复大小写项）
    await act(async () => {
      setValue('兼职刷单，日入过万，兼职刷单');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await waitForCondition(() => rootEl.querySelectorAll('.keyword-chips li').length === 2);
    expect(rootEl.querySelector('.toast-notice')?.textContent).toContain('已添加 2 个关键词');

    // 重复输入应明确提示已存在，而非误报已添加
    await act(async () => {
      setValue('兼职刷单');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await waitForCondition(() =>
      Boolean(rootEl.querySelector('.toast-notice')?.textContent?.includes('已在列表里')),
    );

    // 移除关键词弹出撤销吐司，点击撤销恢复
    const removeBtn = rootEl.querySelector<HTMLButtonElement>(
      'button[aria-label="移除: 兼职刷单"]',
    )!;
    await act(async () => removeBtn.click());
    await waitForCondition(() => rootEl.querySelectorAll('.keyword-chips li').length === 1);
    const undoBtn = rootEl.querySelector<HTMLButtonElement>('.toast-notice button');
    expect(undoBtn?.textContent).toBe('撤销');
    await act(async () => undoBtn!.click());
    await waitForCondition(() => rootEl.querySelectorAll('.keyword-chips li').length === 2);

    // Escape 从二级设置页退回一级，再按一次回主业务页
    input.blur();
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await waitForLazy(() => rootEl.querySelector('.settings-ios-list') !== null);
    expect(rootEl.querySelector('.masthead-settings-title')?.textContent).toBe('设置');

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(rootEl.querySelector('.settings-ios-root')).toBeNull();
  });

  it('顶栏移除重复主题按钮，二级导航与底部 Dock 具备 WAI-ARIA tablist/roving tabIndex，且 openPopupRoute 走 SPA 跳转', async () => {
    const store: Record<string, unknown> = {
      uiLanguage: 'zh',
      uiSettingsV1: { v: 2, themeMode: 'dark' },
      communitySnapshotV2: communitySnapshot([]),
    };
    (browser.storage.local.get as ReturnType<typeof vi.fn>).mockImplementation(
      async (key?: string) => (typeof key === 'string' ? { [key]: store[key] } : { ...store }),
    );
    storageSet.mockImplementation(async (patch: Record<string, unknown>) => {
      Object.assign(store, patch);
    });

    const rootEl = renderApp();
    await waitForLazy(() => rootEl.querySelector('.floating-dock button') !== null);
    await act(async () => buttonWithText(rootEl, '发现').click());
    await waitForLazy(() => rootEl.querySelector('.section-subnav [role="tab"]') !== null);

    // 顶栏不再重复放置主题切换按钮（主题统一收纳于设置→通用），且同步读取存储中的 dark 主题
    expect(rootEl.querySelector('.masthead .nav-theme')).toBeNull();
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.toneMode).toBe('dark');
    expect(localStorage.getItem(UI_THEME_CACHE_KEY)).toBe('dark');

    // 顶栏二级导航与底部 Dock 均具备 role="tablist" / role="tab" / aria-selected / roving tabIndex
    const subnavList = rootEl.querySelector('.section-subnav');
    expect(subnavList?.getAttribute('role')).toBe('tablist');
    const subnavTabs = [
      ...rootEl.querySelectorAll<HTMLButtonElement>('.section-subnav [role="tab"]'),
    ];
    expect(subnavTabs.length).toBeGreaterThanOrEqual(2);
    expect(subnavTabs[0]?.getAttribute('aria-selected')).toBe('true');
    expect(subnavTabs[0]?.tabIndex).toBe(0);
    expect(subnavTabs[1]?.getAttribute('aria-selected')).toBe('false');
    expect(subnavTabs[1]?.tabIndex).toBe(-1);
    expect(
      rootEl
        .querySelector('.section-subnav .tone-pill-indicator')
        ?.getAttribute('data-tone-glass-overlay'),
    ).toBe('true');

    const dockList = rootEl.querySelector('.floating-dock [role="tablist"]');
    expect(dockList).not.toBeNull();
    const dockTabs = [...rootEl.querySelectorAll<HTMLButtonElement>('.floating-dock [role="tab"]')];
    expect(dockTabs.length).toBe(3);
    expect(dockTabs.filter((tab) => tab.tabIndex === 0)).toHaveLength(1);
    expect(dockTabs.filter((tab) => tab.getAttribute('aria-selected') === 'true')).toHaveLength(1);
    expect(
      rootEl
        .querySelector('.floating-dock .tone-pill-indicator')
        ?.getAttribute('data-tone-glass-overlay'),
    ).toBe('true');

    // openPopupRoute 直接走 SPA 回调切到设置→过滤规则（兼容旧 ?view=keywords 参数），零整页刷新
    const { openPopupRoute } = await import('./views/shared');
    await act(async () => {
      openPopupRoute('?view=keywords');
      await new Promise((r) => setTimeout(r, 0));
    });
    await waitForLazy(() => rootEl.querySelector('.masthead-settings-title') !== null);
    expect(rootEl.querySelector('.masthead-settings-title')?.textContent).toBe('过滤规则');
    expect(rootEl.querySelector('.floating-dock')).toBeNull();
  });

  it('popup 根节点宽度不使用 vw 防止 Chrome action popup 首帧坍缩，fitPopupToScreen 仅按屏幕宽收窄', () => {
    const cssPath = resolvePath(dirname(fileURLToPath(import.meta.url)), 'popup.css');
    const css = readFileSync(cssPath, 'utf8');
    const rootRule = /html,\s*body,\s*#root\s*\{([^}]*)\}/.exec(css);
    expect(rootRule).not.toBeNull();
    expect(rootRule?.[1]).not.toMatch(/\bvw\b/);
    expect(rootRule?.[1]).toContain('width: var(--popup-width, 420px)');

    const origScreen = window.screen;
    const origInnerWidth = window.innerWidth;
    try {
      Object.defineProperty(window, 'screen', {
        value: { availWidth: 1440, width: 1440, availHeight: 900, height: 900 },
        configurable: true,
      });
      Object.defineProperty(window, 'innerWidth', { value: 50, configurable: true });
      fitPopupToScreen();
      expect(document.documentElement.style.getPropertyValue('--popup-width')).toBe('420px');

      // 窄屏手机（screen.availWidth = 375）自动收窄到 375px
      Object.defineProperty(window, 'screen', {
        value: { availWidth: 375, width: 375, availHeight: 812, height: 812 },
        configurable: true,
      });
      fitPopupToScreen();
      expect(document.documentElement.style.getPropertyValue('--popup-width')).toBe('375px');
    } finally {
      Object.defineProperty(window, 'screen', { value: origScreen, configurable: true });
      Object.defineProperty(window, 'innerWidth', { value: origInnerWidth, configurable: true });
      fitPopupToScreen();
    }
  });
});
