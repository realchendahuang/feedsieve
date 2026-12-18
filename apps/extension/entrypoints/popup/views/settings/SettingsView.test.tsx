// @vitest-environment happy-dom
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_COMMUNITY_SETTINGS } from '../../../../src/lib/community/community-settings';
import { DEFAULT_SCHEDULE_SETTINGS } from '../../../../src/lib/compose/schedule-slots';
import { UI_COPY } from '../../../../src/lib/platform/i18n';
import { DEFAULT_MODULE_SETTINGS } from '../../../../src/lib/settings/module-settings';
import { getRolePresetModules } from '../../../../src/lib/settings/role-presets';
import { AllNotesDirectory } from '../ProfileCrmSection';
import AllowlistPage from './AllowlistPage';
import ArticleBackups from './ArticleBackups';
import CadencePage from './CadencePage';
import FollowingPage from './FollowingPage';
import { GeneralDetail } from './SettingsSections';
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

    const darkBtn = [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((btn) =>
      btn.textContent?.includes('深色'),
    );
    expect(darkBtn).toBeTruthy();

    await act(async () => {
      darkBtn!.click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.toneMode).toBe('dark');
    expect(document.documentElement.dataset.toneThemePref).toBe('dark');
    expect((localStore.uiSettingsV1 as { themeMode?: string } | undefined)?.themeMode).toBe('dark');

    const lightBtn = [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((btn) =>
      btn.textContent?.includes('浅色'),
    );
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
    expect(creatorBtn?.getAttribute('data-tone-glass-surface')).toBe('true');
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
        customEl
          .querySelector(`[data-testid="role-preset-${id}"]`)
          ?.getAttribute('data-tone-glass-surface'),
      ).toBeNull();
    }
  });
});
