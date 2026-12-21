// @vitest-environment happy-dom
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_COMMUNITY_SETTINGS } from '../../../../src/lib/community/community-settings';
import { DEFAULT_SCHEDULE_SETTINGS } from '../../../../src/lib/compose/schedule-slots';
import { UI_COPY } from '../../../../src/lib/platform/i18n';
import { resetToastForTest } from '../../../../src/lib/platform/toast';
import { DEFAULT_MODULE_SETTINGS } from '../../../../src/lib/settings/module-settings';
import { getRolePresetModules } from '../../../../src/lib/settings/role-presets';
import { AllNotesDirectory } from '../ProfileCrmSection';
import ToastHost from '../ToastHost';
import AllowlistPage from './AllowlistPage';
import ArticleBackups from './ArticleBackups';
import BookmarksBridgeDetail from './BookmarksBridgeDetail';
import CadencePage from './CadencePage';
import CommunityPacksSection from './CommunityPacksSection';
import FollowingPage from './FollowingPage';
import { DataDetail, FilterDetail, GeneralDetail } from './SettingsSections';
import SettingsView from './SettingsView';

const mounted: Array<{ unmount: () => void }> = [];
let localStore: Record<string, unknown>;
let storageListeners: Array<
  (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, area: string) => void
>;
let tabsCreate: ReturnType<typeof vi.fn>;

function installBrowserMock(): void {
  localStore = {};
  storageListeners = [];
  tabsCreate = vi.fn().mockResolvedValue({ id: 10 });
  vi.stubGlobal('browser', {
    storage: {
      local: {
        get: vi.fn(async (key?: string | string[]) => {
          if (typeof key === 'string') {
            return key in localStore ? { [key]: localStore[key] } : {};
          }
          return { ...localStore };
        }),
        set: vi.fn(async (items: Record<string, unknown>) => {
          const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
          for (const [k, v] of Object.entries(items)) {
            changes[k] = { oldValue: localStore[k], newValue: v };
          }
          Object.assign(localStore, items);
          for (const fn of storageListeners) fn(changes, 'local');
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          const list = Array.isArray(keys) ? keys : [keys];
          for (const k of list) delete localStore[k];
        }),
      },
      onChanged: {
        addListener: (fn: (typeof storageListeners)[number]) => storageListeners.push(fn),
        removeListener: (fn: (typeof storageListeners)[number]) => {
          storageListeners = storageListeners.filter((item) => item !== fn);
        },
      },
    },
    tabs: {
      query: vi.fn().mockResolvedValue([]),
      update: vi.fn(),
      create: tabsCreate,
    },
    runtime: {
      sendMessage: vi.fn().mockResolvedValue(null),
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  });
}

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const el = document.createElement('div');
  document.body.append(el);
  const root = ReactDOM.createRoot(el);
  mounted.push(root);
  await act(async () => {
    root.render(node);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  return el;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  document.body.replaceChildren();
  document.documentElement.classList.remove('dark');
  delete document.documentElement.dataset.toneMode;
  delete document.documentElement.dataset.toneThemePref;
  installBrowserMock();
});

afterEach(async () => {
  await act(async () => {
    for (const root of mounted.splice(0)) root.unmount();
  });
  document.body.replaceChildren();
});

describe('Settings subpages Tone UI alignment & empty states', () => {
  it('switches theme mode via GeneralDetail segmented control and persists to uiSettingsV1', async () => {
    const el = await mount(
      React.createElement(GeneralDetail, {
        language: 'zh',
        notify: vi.fn(),
        modules: DEFAULT_MODULE_SETTINGS,
        onUpdateModule: vi.fn(),
        onLanguageChange: vi.fn(),
      }),
    );

    const darkBtn = [
      ...el.querySelectorAll<HTMLButtonElement>('[role="radio"], [role="tab"]'),
    ].find((btn) => btn.textContent?.includes('深色'));
    expect(darkBtn).toBeTruthy();

    await act(async () => {
      darkBtn!.click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.toneMode).toBe('dark');
    expect(document.documentElement.dataset.toneThemePref).toBe('dark');
    expect((localStore.uiSettingsV1 as { themeMode?: string } | undefined)?.themeMode).toBe('dark');

    const lightBtn = [
      ...el.querySelectorAll<HTMLButtonElement>('[role="radio"], [role="tab"]'),
    ].find((btn) => btn.textContent?.includes('浅色'));
    await act(async () => {
      lightBtn!.click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.dataset.toneMode).toBe('light');
    expect((localStore.uiSettingsV1 as { themeMode?: string } | undefined)?.themeMode).toBe(
      'light',
    );
  });

  it('renders AllowlistPage empty state illustration and wires focus + following sync CTAs', async () => {
    const onOpenFollowing = vi.fn();
    const el = await mount(
      React.createElement(AllowlistPage, {
        language: 'zh',
        notify: vi.fn(),
        recommendList: [],
        onOpenFollowing,
      }),
    );

    expect(el.querySelector('[data-slot="empty-illustration"][data-kind="shield"]')).not.toBeNull();
    const addCta = [
      ...el.querySelectorAll<HTMLButtonElement>('[data-slot="empty-actions"] button'),
    ].find((btn) => btn.textContent?.trim() === '添加');
    expect(addCta).toBeTruthy();
    await act(async () => {
      addCta!.click();
    });
    expect(document.activeElement).toBe(el.querySelector('#allowlist-handle'));

    const followingCta = [
      ...el.querySelectorAll<HTMLButtonElement>('[data-slot="empty-actions"] button'),
    ].find((btn) => btn.textContent?.includes('同步关注列表'));
    expect(followingCta).toBeTruthy();
    await act(async () => {
      followingCta!.click();
    });
    expect(onOpenFollowing).toHaveBeenCalledTimes(1);
  });

  it('renders FollowingPage never-synced empty state and triggers sync on CTA click', async () => {
    const sendToXPage = vi.fn().mockResolvedValue({ status: 'ok' });
    const el = await mount(
      React.createElement(FollowingPage, {
        language: 'zh',
        notify: vi.fn(),
        sendToXPage,
        count: 0,
      }),
    );

    expect(el.querySelector('[data-slot="empty-illustration"][data-kind="shield"]')).not.toBeNull();
    const syncBtn = el.querySelector<HTMLButtonElement>('[data-slot="empty-actions"] button')!;
    expect(syncBtn.textContent).toContain('同步关注列表');
    await act(async () => {
      syncBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(sendToXPage).toHaveBeenCalledWith({ type: 'feedsieve:following-sync-start' });
  });

  it('renders CadencePage empty state and applies default cadence on one click', async () => {
    const notify = vi.fn();
    const el = await mount(
      React.createElement(CadencePage, {
        language: 'zh',
        schedule: { ...DEFAULT_SCHEDULE_SETTINGS, windows: [] },
        notify,
      }),
    );

    expect(
      el.querySelector('[data-slot="empty-illustration"][data-kind="schedule"]'),
    ).not.toBeNull();
    const applyDefaultBtn = [
      ...el.querySelectorAll<HTMLButtonElement>('[data-slot="empty-actions"] button'),
    ].find((btn) => btn.textContent?.trim() === '套用默认节奏');
    expect(applyDefaultBtn).toBeTruthy();
    await act(async () => {
      applyDefaultBtn!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(notify).toHaveBeenCalledWith('已套用默认节奏');
    expect(
      (localStore.composeScheduleV1 as { windows?: unknown[] } | undefined)?.windows?.length,
    ).toBe(DEFAULT_SCHEDULE_SETTINGS.windows.length);
  });

  it('renders ArticleBackups empty state illustration and opens X Articles editor', async () => {
    const el = await mount(
      React.createElement(ArticleBackups, {
        language: 'zh',
        notify: vi.fn(),
      }),
    );

    expect(el.querySelector('[data-slot="empty-illustration"][data-kind="backup"]')).not.toBeNull();
    const openBtn = el.querySelector<HTMLButtonElement>('[data-slot="empty-actions"] button')!;
    expect(openBtn.textContent).toContain('打开 X 长文编辑器');
    await act(async () => {
      openBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(tabsCreate).toHaveBeenCalledWith({ url: 'https://x.com/compose/articles' });
  });

  it('renders AllNotesDirectory inbox empty state and supports inline note creation flow', async () => {
    const notify = vi.fn();
    const openTab = vi.fn().mockResolvedValue(undefined);
    const el = await mount(
      React.createElement(AllNotesDirectory, {
        language: 'zh',
        notify,
        openTab,
      }),
    );

    expect(el.querySelector('[data-slot="empty-illustration"][data-kind="inbox"]')).not.toBeNull();
    const addNoteBtn = [
      ...el.querySelectorAll<HTMLButtonElement>('[data-slot="empty-actions"] button'),
    ].find((btn) => btn.textContent?.trim() === UI_COPY.zh.crmAddNote);
    expect(addNoteBtn).toBeTruthy();
    await act(async () => {
      addNoteBtn!.click();
    });

    const handleInput = el.querySelector<HTMLInputElement>('input[type="text"]')!;
    expect(handleInput).not.toBeNull();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(handleInput, '@new_friend');
      handleInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      el.querySelector('form')!.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });
    expect(el.querySelector('.crm-editor')).not.toBeNull();
  });

  it('renders 3-tier role presets at top of SettingsView, applies batch module patches, and detects custom state', async () => {
    const notify = vi.fn();
    const onUpdateModule = vi.fn();
    const baseProps = {
      language: 'zh' as const,
      notify,
      section: null,
      listTab: 'blocked' as const,
      onSelectSection: vi.fn(),
      onSelectListTab: vi.fn(),
      community: DEFAULT_COMMUNITY_SETTINGS,
      onUpdateCommunity: vi.fn().mockResolvedValue(undefined),
      onLanguageChange: vi.fn(),
      onSyncCommunity: vi.fn().mockResolvedValue(undefined),
      modules: DEFAULT_MODULE_SETTINGS,
      onUpdateModule,
      sendToXPage: vi.fn().mockResolvedValue(null),
      refreshPageMarked: vi.fn().mockResolvedValue(undefined),
      pauseDestructive: false,
      counts: { blocked: 0, allowlist: 0, following: 0 },
      recommendList: [],
    };

    const el = await mount(React.createElement(SettingsView, baseProps));

    const readerBtn = el.querySelector<HTMLButtonElement>('[data-testid="role-preset-reader"]');
    const hunterBtn = el.querySelector<HTMLButtonElement>('[data-testid="role-preset-hunter"]');
    const creatorBtn = el.querySelector<HTMLButtonElement>('[data-testid="role-preset-creator"]');
    expect(readerBtn?.textContent).toContain('纯净阅读');
    expect(hunterBtn?.textContent).toContain('情报猎手');
    expect(creatorBtn?.textContent).toContain('创作者全能');
    expect(creatorBtn?.getAttribute('aria-checked')).toBe('true');
    expect(el.querySelector('[data-testid="preset-custom"]')).toBeNull();

    // 切换到「纯净阅读」：批量套用模块开关并弹出瞬时提示
    await act(async () => {
      readerBtn!.click();
    });
    expect(onUpdateModule).toHaveBeenCalledWith(getRolePresetModules('reader'));
    expect(notify).toHaveBeenCalledWith('已切换至「纯净阅读」');

    // 切换到「情报猎手」
    await act(async () => {
      hunterBtn!.click();
    });
    expect(onUpdateModule).toHaveBeenCalledWith(getRolePresetModules('hunter'));
    expect(notify).toHaveBeenCalledWith('已切换至「情报猎手」');

    // 自定义组合：展示「自定义」徽章且三档均不高亮
    const customEl = await mount(
      React.createElement(SettingsView, {
        ...baseProps,
        modules: { ...DEFAULT_MODULE_SETTINGS, studio: false, write: true },
      }),
    );
    expect(customEl.querySelector('[data-testid="preset-custom"]')?.textContent).toContain(
      '自定义',
    );
    for (const id of ['reader', 'hunter', 'creator']) {
      expect(
        customEl.querySelector(`[data-testid="role-preset-${id}"]`)?.getAttribute('aria-checked'),
      ).toBe('false');
    }
  });

  it('renders BookmarksBridgeDetail with bookmark count, Markdown export, and default-off Local Bridge controls', async () => {
    const notify = vi.fn();
    const runtimeMock = (
      browser.runtime as unknown as {
        sendMessage: ReturnType<typeof vi.fn>;
      }
    ).sendMessage;
    runtimeMock.mockImplementation(async (msg: { type?: string }) => {
      if (msg?.type === 'feedsieve:bookmarks-stats') {
        return {
          total: 5,
          activeCount: 5,
          deletedCount: 0,
          withMediaCount: 2,
          withThreadCount: 1,
          withQuoteCount: 0,
          withArticleCount: 0,
          withNoteCount: 0,
          uniqueAuthors: 3,
          folderCounts: {},
          tagCounts: {},
          topAuthors: [],
        };
      }
      if (msg?.type === 'feedsieve:bookmarks-export-markdown') {
        return {
          count: 5,
          exportedAt: Date.UTC(2026, 11, 18),
          files: [],
          bundleMarkdown:
            '---\ntweet_id: "1"\n---\n<!-- feedsieve:start -->\nhi\n<!-- feedsieve:end -->\n',
        };
      }
      return null;
    });

    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-md');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const el = await mount(
      React.createElement(BookmarksBridgeDetail, {
        language: 'zh',
        notify,
      }),
    );

    expect(el.querySelector('[data-testid="bookmarks-active-count"]')?.textContent).toBe('5 条');
    // 默认关闭：配对码与 5 项 Scope 勾选区默认隐藏
    expect(el.querySelector('[data-testid="bridge-pair-code"]')).toBeNull();
    expect(el.querySelector('[data-testid="bridge-scopes-list"]')).toBeNull();

    // 一键导出 Obsidian Markdown
    const exportBtn = el.querySelector<HTMLButtonElement>(
      '[data-testid="bookmarks-export-md-btn"]',
    )!;
    await act(async () => {
      exportBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(notify).toHaveBeenCalledWith('已导出 5 条书签（Markdown）');

    // 显式开启 Local Bridge -> 自动生成 6 位配对码并展示 5 个只读 Scope 勾选
    const enableSwitch = el.querySelector<HTMLElement>('[data-testid="bridge-enable-switch"]')!;
    await act(async () => {
      enableSwitch.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const codeText = el.querySelector('[data-testid="bridge-pair-code"]')?.textContent?.trim();
    expect(codeText).toMatch(/^\d{6}$/);
    expect(el.querySelectorAll('[data-testid^="bridge-scope-"]')).toHaveLength(5);

    // 勾选 bookmarks 域
    const bookmarksScope = el.querySelector<HTMLElement>('[data-testid="bridge-scope-bookmarks"]')!;
    await act(async () => {
      bookmarksScope.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect((localStore.localBridgeConfigV1 as { scopes?: string[] } | undefined)?.scopes).toEqual([
      'bookmarks',
    ]);

    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
  });

  it('renders CommunityPacksSection and refreshes official pack catalog from feedsieve.win', async () => {
    const notify = vi.fn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          schema_version: 1,
          generated_at: '2026-12-18T11:00:00.000Z',
          packs: [
            {
              id: 'zh_traffic_impersonation_shield',
              kind: 'filter',
              version: '2026.12.18.1',
              path: 'filters/zh-traffic-impersonation-shield.json',
              sha256: '76180d8364ab886d4304e3e2f00d65a5908d23ff5379f67d400ddac77b4998cd',
              name: { zh: '中文引流过滤增强包' },
              description: { zh: '仅标黄，绝不自动拉黑。' },
              category: 'traffic_impersonation',
              maintainer: { name: 'FeedSieve Community' },
              license: 'MIT',
              item_count: 8,
              default_action: 'mark',
              official: true,
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const el = await mount(
      React.createElement(CommunityPacksSection, {
        language: 'zh',
        notify,
      }),
    );

    const refreshBtn = el.querySelector<HTMLButtonElement>('[data-testid="packs-refresh-btn"]')!;
    await act(async () => {
      refreshBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(
      el.querySelector('[data-testid="pack-item-zh_traffic_impersonation_shield"]')?.textContent,
    ).toContain('中文引流过滤增强包');
    expect(notify).toHaveBeenCalledWith('目录已更新（1 个规则包）');

    fetchSpy.mockRestore();
  });

  it('CadencePage 支持在 23:00–23:59 时段修改星期而不被锁死', async () => {
    const notify = vi.fn();
    const el = await mount(
      React.createElement(CadencePage, {
        language: 'zh',
        schedule: {
          ...DEFAULT_SCHEDULE_SETTINGS,
          windows: [{ id: 'late', days: [1, 2, 3], start: '23:00', end: '23:59', perHour: 1 }],
        },
        notify,
      }),
    );

    const sunBtn = [...el.querySelectorAll<HTMLButtonElement>('.cadence-days button')][0]!;
    await act(async () => {
      sunBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(notify).not.toHaveBeenCalledWith('结束时间要晚于开始时间');
    const saved = (
      localStore.composeScheduleV1 as { windows?: Array<{ days: number[]; end: string }> }
    )?.windows?.[0];
    expect(saved?.days).toContain(0);
    expect(saved?.end).toBe('23:59');
  });

  it('FilterDetail 在界面净化关闭时隐藏 11 个子开关，且感叹号提示精简至 ≤4 个', async () => {
    localStore.uiSettingsV1 = { cleanUi: false };
    const el = await mount(
      React.createElement(FilterDetail, {
        language: 'zh',
        notify: vi.fn(),
        modules: DEFAULT_MODULE_SETTINGS,
        onUpdateModule: vi.fn(),
        community: DEFAULT_COMMUNITY_SETTINGS,
        onUpdateCommunity: vi.fn().mockResolvedValue(undefined),
      }),
    );

    expect(el.querySelectorAll('[data-slot="help-icon"]').length).toBeLessThanOrEqual(4);
    expect(el.querySelector('[role="switch"][aria-label="隐藏「为你推荐」"]')).toBeNull();

    const cleanSwitch = el.querySelector<HTMLElement>('[role="switch"][aria-label="界面净化"]')!;
    await act(async () => {
      cleanSwitch.click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(el.querySelector('[role="switch"][aria-label="隐藏「为你推荐」"]')).not.toBeNull();
  });

  it('DataDetail 清空创作数据需要二次确认', async () => {
    const notify = vi.fn();
    const el = await mount(
      React.createElement(DataDetail, {
        language: 'zh',
        notify,
        community: DEFAULT_COMMUNITY_SETTINGS,
        onUpdateCommunity: vi.fn().mockResolvedValue(undefined),
        onLanguageChange: vi.fn(),
        onSyncCommunity: vi.fn().mockResolvedValue(undefined),
        modules: DEFAULT_MODULE_SETTINGS,
        onUpdateModule: vi.fn(),
      }),
    );

    const findBtn = (label: string) =>
      [...el.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => !b.disabled && b.textContent?.trim() === label,
      );
    const clearBtn = findBtn(UI_COPY.zh.studioClearAction)!;
    expect(clearBtn).toBeTruthy();

    await act(async () => {
      clearBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(notify).not.toHaveBeenCalled();
    const confirmBtn = findBtn('确认清空')!;
    expect(confirmBtn).toBeTruthy();

    await act(async () => {
      confirmBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(notify).toHaveBeenCalledWith(UI_COPY.zh.studioCleared);
  });

  it('SettingsView 监听 aiCheckSettingsV1 变化实时更新摘要', async () => {
    localStore.aiCheckSettingsV1 = { mode: 'mark', scope: 'all', markFollowing: false };
    const el = await mount(
      React.createElement(SettingsView, {
        language: 'zh',
        notify: vi.fn(),
        section: null,
        listTab: 'blocked',
        onSelectSection: vi.fn(),
        onSelectListTab: vi.fn(),
        community: DEFAULT_COMMUNITY_SETTINGS,
        onUpdateCommunity: vi.fn().mockResolvedValue(undefined),
        onLanguageChange: vi.fn(),
        onSyncCommunity: vi.fn().mockResolvedValue(undefined),
        modules: DEFAULT_MODULE_SETTINGS,
        onUpdateModule: vi.fn(),
        sendToXPage: vi.fn().mockResolvedValue(null),
        refreshPageMarked: vi.fn().mockResolvedValue(undefined),
        pauseDestructive: false,
        counts: { blocked: 0, allowlist: 0, following: 0 },
        recommendList: [],
      }),
    );

    const aiCell = () =>
      [...el.querySelectorAll<HTMLButtonElement>('.settings-ios-cell')].find((b) =>
        b.textContent?.includes('AI 号检测'),
      )!;
    expect(aiCell().textContent).toContain('标记');

    await act(async () => {
      localStore.aiCheckSettingsV1 = { mode: 'fold', scope: 'all', markFollowing: false };
      for (const fn of storageListeners) {
        fn({ aiCheckSettingsV1: { newValue: localStore.aiCheckSettingsV1 } }, 'local');
      }
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
    expect(aiCell().textContent).toContain('折叠');
  });

  it('AllowlistPage 移除单项后弹出带「撤销」的瞬时 Toast，点撤销恢复账号', async () => {
    resetToastForTest();
    localStore.allowlist = [
      { handle: 'friend_one', displayName: 'Friend One', addedAt: Date.now() },
    ];
    const el = await mount(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(AllowlistPage, {
          language: 'zh',
          notify: vi.fn(),
          recommendList: [],
        }),
        React.createElement(ToastHost),
      ),
    );

    const removeBtn = el.querySelector<HTMLButtonElement>('button[aria-label$="@friend_one"]')!;
    expect(removeBtn).toBeTruthy();
    await act(async () => {
      removeBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 15));
    });

    expect((localStore.allowlist as Array<{ handle: string }>) ?? []).toEqual([]);
    const undoBtn = [...el.querySelectorAll<HTMLButtonElement>('.toast-notice button')].find(
      (b) => b.textContent?.trim() === '撤销',
    )!;
    expect(undoBtn).toBeTruthy();

    await act(async () => {
      undoBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
    expect(
      ((localStore.allowlist as Array<{ handle: string }>) ?? []).some(
        (item) => item.handle === 'friend_one',
      ),
    ).toBe(true);
  });
});
