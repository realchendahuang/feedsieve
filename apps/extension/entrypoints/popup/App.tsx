import {
  parseSnapshotBody,
  type CommunityEntry,
  type WhitelistEntry,
} from '@feedsieve/community-lists';
import { shouldPauseDestructive, type XAdapterCapabilities } from '@feedsieve/x-adapter';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ToneBadge, ToneButton, ToneTooltip, ToneTooltipProvider } from '../../src/components/ui';
import { AI_LIST_KEY, syncAiList, type AiListEntry } from '../../src/lib/ai-check/client';
import { getAllowlist, subscribeAllowlist } from '../../src/lib/community/allowlist';
import { getBlockedAccounts, subscribeBlocked } from '../../src/lib/community/blocked-accounts';
import {
  getCommunityKillSwitch,
  getCommunitySettings,
  getCommunitySnapshot,
  requestOfficialPauseCheck,
  setCommunitySettings,
  subscribeCommunity,
  type CommunitySettings,
} from '../../src/lib/community/community-store';
import {
  getFollowingAllowlist,
  subscribeFollowingAllowlist,
} from '../../src/lib/community/following-allowlist';
import { ensureVariantTables } from '../../src/lib/detection/keyword-rules';
import {
  defaultUiLanguage,
  getUiLanguage,
  subscribeUiLanguage,
  UI_COPY,
  type UiLanguage,
} from '../../src/lib/platform/i18n';
import { PANEL_VIEW_REQUEST_KEY, readPanelViewRequest } from '../../src/lib/platform/panel-route';
import { dismissToast, showToast } from '../../src/lib/platform/toast';
import {
  DEFAULT_MODULE_SETTINGS,
  getModuleSettings,
  setModuleSettings,
  subscribeModuleSettings,
  type ModuleSettings,
} from '../../src/lib/settings/module-settings';
import {
  enabledModules,
  MODULE_GROUPS,
  moduleById,
  type ModuleGroupId,
  type ModuleId,
} from '../../src/lib/settings/modules';
import {
  applyThemeModeToDocument,
  getUiSettings,
  readCachedUiThemeMode,
  subscribeUiSettings,
  writeCachedUiThemeMode,
  type UiThemeMode,
} from '../../src/lib/settings/ui-settings';
import HotView from './views/HotView';
import { isProfileUrl } from './views/profile-model';
import {
  settingsSectionTitle,
  type SettingsListTab,
  type SettingsRoute,
  type SettingsSection,
} from './views/settings/pages';
import {
  AppIcon,
  asPageMarkedList,
  getChromeSidePanel,
  registerPopupRouteHandler,
  SkeletonList,
  type AppIconName,
  type PageMarkedItem,
} from './views/shared';
import ToastHost from './views/ToastHost';
import { useToneLiquidPill } from './views/use-tone-glass-pill';

// 其余视图按需加载：打开弹窗只要热帖这一屏，没理由先把所有界面全部解析一遍。
const ProfileView = lazy(() => import('./views/ProfileView'));
const StudioOverviewView = lazy(() => import('./views/StudioOverviewView'));
const StudioContentView = lazy(() => import('./views/StudioContentView'));
const AiView = lazy(() => import('./views/AiView').then((module) => ({ default: module.AiView })));
const WriteView = lazy(() =>
  import('./views/WriteView').then((module) => ({ default: module.WriteView })),
);
const CleanView = lazy(() => import('./views/CleanView'));
const MuteView = lazy(() => import('./views/MuteView'));
const SettingsView = lazy(() => import('./views/settings/SettingsView'));

/**
 * 弹窗 / 侧边栏导航架构：
 * - 底部浮岛 Dock：3 格主场景（发现 / 创作 / 屏蔽）；
 * - 顶部单层栏：左侧当前场景二级液态胶囊，右侧唯一设置齿轮；
 * - 设置采用 iOS 设置页严格两层范式：点齿轮先进入一级分组目录，点某项进二级详情，左上角「< 设置」回一级目录。
 */
type PopupView =
  | 'hot'
  | 'profile'
  | 'studioOverview'
  | 'studioContent'
  | 'write'
  | 'filter'
  | 'ai'
  | 'mute';

function groupIcon(groupId: ModuleGroupId): AppIconName {
  switch (groupId) {
    case 'discover':
      return 'compass';
    case 'creator':
      return 'pen';
    case 'noise':
      return 'shield';
  }
}

function moduleOfView(view: PopupView): ModuleId | null {
  switch (view) {
    case 'hot':
    case 'profile':
    case 'write':
    case 'filter':
    case 'ai':
      return view;
    case 'studioOverview':
    case 'studioContent':
      return 'studio';
    case 'mute':
      return null;
  }
}

function groupOfView(view: PopupView): ModuleGroupId {
  switch (view) {
    case 'hot':
    case 'profile':
      return 'discover';
    case 'studioOverview':
    case 'studioContent':
    case 'write':
      return 'creator';
    case 'filter':
    case 'ai':
    case 'mute':
      return 'noise';
  }
}

function isViewEnabled(view: PopupView, settings: ModuleSettings | null): boolean {
  if (!settings) return true;
  const moduleId = moduleOfView(view);
  return moduleId === null ? true : moduleById(moduleId).enabled(settings);
}

function subViewsForGroup(groupId: ModuleGroupId, settings: ModuleSettings | null): PopupView[] {
  const isOn = (id: ModuleId): boolean => !settings || moduleById(id).enabled(settings);
  switch (groupId) {
    case 'discover':
      return [
        ...(isOn('hot') ? (['hot'] as const) : []),
        ...(isOn('profile') ? (['profile'] as const) : []),
      ];
    case 'creator':
      return [
        ...(isOn('studio') ? (['studioOverview', 'studioContent'] as const) : []),
        ...(isOn('write') ? (['write'] as const) : []),
      ];
    case 'noise':
      return [
        ...(isOn('filter') ? (['filter'] as const) : []),
        ...(isOn('ai') ? (['ai'] as const) : []),
        'mute',
      ];
  }
}

/** 当前视图所属模块被关掉后的落点：优先留在本组，其余跳到其它可用组，最后退到常驻静音词。 */
function fallbackViewFor(view: PopupView, settings: ModuleSettings | null): PopupView {
  const group = groupOfView(view);
  const sibling = subViewsForGroup(group, settings)[0];
  if (sibling) return sibling;
  for (const candidate of MODULE_GROUPS) {
    const first = subViewsForGroup(candidate.id, settings)[0];
    if (first && first !== 'mute') return first;
  }
  return 'mute';
}

function isStudioContentUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      (parsed.hostname === 'x.com' || parsed.hostname === 'www.x.com') &&
      /^\/i\/account_analytics\/content(\/|$)/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

function isStudioUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      (parsed.hostname === 'x.com' || parsed.hostname === 'www.x.com') &&
      /^\/i\/(account_analytics|jf\/creators)(\/|$)/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

function parsePanelViewRequest(value: string | null): PopupView | null {
  switch (value) {
    case 'profile':
    case 'studioOverview':
    case 'studioContent':
    case 'write':
    case 'hot':
      return value;
    default:
      return null;
  }
}

const PAGE_MARKED_MESSAGE = { type: 'feedsieve:page-marked-list' } as const;

interface InitialRoute {
  view: PopupView;
  settings: SettingsRoute | null;
}

/** 旧链接参数兼容：`?view=lists&list=blocked`、`?view=keywords`、`?view=studio`、`?view=settings` 等。 */
function parseRouteFromSearch(search: string): InitialRoute {
  const params = new URLSearchParams(search);
  const list = params.get('list');
  switch (params.get('view')) {
    case 'clean':
    case 'filter':
      return { view: 'filter', settings: null };
    case 'profile':
      return { view: 'profile', settings: null };
    case 'studio':
    case 'studioOverview':
      return { view: 'studioOverview', settings: null };
    case 'studioContent':
      return { view: 'studioContent', settings: null };
    case 'ai':
      return { view: 'ai', settings: null };
    case 'write':
      return { view: 'write', settings: null };
    case 'weekly':
      return { view: 'hot', settings: null };
    case 'mute':
      return { view: 'mute', settings: null };
    case 'lists':
    case 'overview':
      if (list === 'blocked' || list === 'allowlist' || list === 'following') {
        return { view: 'filter', settings: { section: 'lists', listTab: list } };
      }
      return { view: 'filter', settings: null };
    case 'keywords':
    case 'detection':
      return { view: 'filter', settings: { section: 'keywords', listTab: 'blocked' } };
    case 'settings':
      return { view: 'hot', settings: { section: null, listTab: 'blocked' } };
    default:
      return { view: 'hot', settings: null };
  }
}

function initialRoute(): InitialRoute {
  return parseRouteFromSearch(globalThis.location?.search ?? '');
}

/**
 * 同一个 popup.html 既做工具栏弹窗，也做侧边栏（manifest side_panel）。
 * 只有工具栏弹窗是固定 420×600；侧边栏和在标签页里打开时都撑满。
 */
function detectSidePanel(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.location.search.includes('panel') || window.location.hash.includes('sidepanel')) {
    return true;
  }
  const getViews = (
    globalThis as {
      chrome?: { extension?: { getViews?: (filter: { type: string }) => Window[] } };
    }
  ).chrome?.extension?.getViews;
  if (typeof getViews === 'function') {
    try {
      return !getViews({ type: 'popup' }).includes(window);
    } catch {
      // 拿不到登记信息时退回按高度判断
    }
  }
  return window.innerHeight > 650;
}

/** 手机或窄视口下的工具栏弹窗：按视口与屏幕宽度收窄，别让固定 420px 触发横向溢出。 */
function fitPopupToScreen(): void {
  if (typeof window === 'undefined') return;
  const viewportWidth = window.innerWidth >= 200 ? window.innerWidth : window.screen.width || 420;
  const width = Math.min(420, Math.round(viewportWidth));
  const height = Math.min(600, Math.round(window.screen.height || 600));
  document.documentElement.style.setProperty('--popup-width', `${width}px`);
  document.documentElement.style.setProperty('--popup-height', `${height}px`);
}

fitPopupToScreen();

export default function App() {
  const [language, setLanguage] = useState<UiLanguage>(defaultUiLanguage);
  const [themeMode, setThemeMode] = useState<UiThemeMode>(readCachedUiThemeMode);
  const [route] = useState(initialRoute);
  const [view, setView] = useState<PopupView>(route.view);
  const [settings, setSettings] = useState<SettingsRoute | null>(route.settings);
  const contentRef = useRef<HTMLDivElement>(null);

  // 每个分组各自记住最近停留的二级 tab，切去别的组再回来停在原处。
  const lastGroupView = useRef<Record<ModuleGroupId, PopupView>>({
    discover: groupOfView(route.view) === 'discover' ? route.view : 'hot',
    creator: groupOfView(route.view) === 'creator' ? route.view : 'studioOverview',
    noise: groupOfView(route.view) === 'noise' ? route.view : 'filter',
  });

  const showView = useCallback((next: PopupView): void => {
    lastGroupView.current[groupOfView(next)] = next;
    setView(next);
  }, []);

  const [modules, setModules] = useState<ModuleSettings | null>(null);
  const [pageMarked, setPageMarked] = useState<PageMarkedItem[] | null>(null);
  const [killSwitch, setKillSwitch] = useState<{
    destructive_actions_disabled: true;
    reason?: string;
    disabled_since?: string;
  } | null>(null);
  const [capabilities, setCapabilities] = useState<XAdapterCapabilities | null>(null);
  const [community, setCommunity] = useState<CommunitySettings | null>(null);
  const [communityEntries, setCommunityEntries] = useState<CommunityEntry[]>([]);
  const [communityEntriesLoading, setCommunityEntriesLoading] = useState(true);
  const [recommendList, setRecommendList] = useState<WhitelistEntry[]>([]);
  const snapshotRequestedRef = useRef(false);
  const [blocked, setBlocked] = useState<Array<{ handle: string }> | null>(null);
  const [allowlist, setAllowlist] = useState<Array<{ handle: string }> | null>(null);
  const [following, setFollowing] = useState<Array<{ handle: string }> | null>(null);
  const [aiEntries, setAiEntries] = useState<AiListEntry[]>([]);

  const t = UI_COPY[language];

  const notify = useCallback((message: string | null): void => {
    if (message) showToast(message);
    else dismissToast();
  }, []);

  useEffect(() => {
    let active = true;
    const apply = (value: ModuleSettings): void => {
      if (active) setModules(value);
    };
    void getModuleSettings()
      .then(apply)
      .catch(() => apply(DEFAULT_MODULE_SETTINGS));
    const unsubscribe = subscribeModuleSettings(apply);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const hasExplicitView = useMemo(
    () => new URLSearchParams(globalThis.location?.search ?? '').get('view') !== null,
    [],
  );
  const [viewReady, setViewReady] = useState(
    () => new URLSearchParams(globalThis.location?.search ?? '').get('view') !== null,
  );
  const modulesReady = modules !== null;

  useEffect(() => {
    if (!modules) return;
    let active = true;
    const enabled = enabledModules(modules);
    const enabledIds = new Set(enabled.map((module) => module.id));
    const apply = (tabUrl?: string): void => {
      if (!active) return;
      let next = route.view;
      if (!isViewEnabled(next, modules)) next = fallbackViewFor(next, modules);
      if (!hasExplicitView && route.view === 'hot') {
        if (isStudioContentUrl(tabUrl) && enabledIds.has('studio')) next = 'studioContent';
        else if (isStudioUrl(tabUrl) && enabledIds.has('studio')) next = 'studioOverview';
        else if (isProfileUrl(tabUrl) && enabledIds.has('profile')) next = 'profile';
        else if (enabledIds.has('hot')) next = 'hot';
        else next = fallbackViewFor('hot', modules);
      }
      showView(next);
      setViewReady(true);
    };
    if (hasExplicitView) {
      apply(undefined);
      return () => {
        active = false;
      };
    }
    const timer = setTimeout(() => apply(undefined), 400);
    void Promise.resolve()
      .then(() => browser.tabs.query({ active: true, currentWindow: true }))
      .then((tabs) => apply(tabs[0]?.url))
      .catch(() => apply(undefined))
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // route 是打开时固定的快照；只在模块开关第一次到达时决定落点
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modulesReady]);

  // 从主页洞察行或创作者工作室原位条打开侧边栏：落到对应视图并收起设置
  useEffect(() => {
    const session = (browser.storage as { session?: typeof browser.storage.local }).session;
    if (!session) return;
    const apply = (value: unknown): void => {
      const target = parsePanelViewRequest(readPanelViewRequest(value, Date.now()));
      if (target) {
        showView(target);
        setSettings(null);
      }
    };
    void session
      .get(PANEL_VIEW_REQUEST_KEY)
      .then((stored) => apply(stored[PANEL_VIEW_REQUEST_KEY]))
      .catch(() => undefined);
    const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string): void => {
      if (area === 'session' && changes[PANEL_VIEW_REQUEST_KEY]) {
        apply(changes[PANEL_VIEW_REQUEST_KEY].newValue);
      }
    };
    browser.storage.onChanged?.addListener(onChanged);
    return () => browser.storage.onChanged?.removeListener(onChanged);
  }, [showView]);

  const applyCommunitySnapshotState = useCallback(
    (snapshot: Awaited<ReturnType<typeof getCommunitySnapshot>>): void => {
      setCommunityEntriesLoading(false);
      const parsed = snapshot ? parseSnapshotBody(snapshot.body) : null;
      if (!parsed?.ok) {
        setCommunityEntries([]);
        setRecommendList([]);
        return;
      }
      const sorted = parsed.value.entries.toSorted(
        (a, b) => b.net_votes - a.net_votes || a.handle.localeCompare(b.handle),
      );
      setCommunityEntries(sorted);
      setRecommendList(
        (parsed.value.whitelist ?? []).toSorted((a, b) => a.handle.localeCompare(b.handle)),
      );
    },
    [],
  );

  const sendToXPage = useCallback(
    async (message: {
      type: string;
      handle?: string;
      handles?: string[];
      force?: boolean;
      items?: Array<{ handle: string; xUserId?: string; category: string }>;
      sort?: string;
      postId?: string;
      text?: string;
      at?: number;
      keyword?: string;
      ids?: string[];
      dataUrl?: string;
      filename?: string;
    }): Promise<unknown> => {
      // 只发给当前激活的 x.com 标签页：发给后台标签页可能拉黑错账号。
      const activeTabs = await browser.tabs.query({ active: true, currentWindow: true });
      const tab = activeTabs.find((candidate) => {
        const url = candidate.url ?? '';
        return candidate.active && /^https:\/\/(www\.)?x\.com\//.test(url) && Boolean(candidate.id);
      });
      if (!tab?.id) throw new Error('no x.com receiver');
      return browser.tabs.sendMessage(tab.id, { ...message, targetTabId: tab.id });
    },
    [],
  );

  const refreshPageMarked = useCallback(async (): Promise<void> => {
    try {
      const result = await sendToXPage(PAGE_MARKED_MESSAGE);
      setPageMarked(asPageMarkedList(result));
    } catch {
      setPageMarked([]);
    }
  }, [sendToXPage]);

  const refreshCommunitySnapshot = useCallback(async (): Promise<void> => {
    snapshotRequestedRef.current = true;
    await getCommunitySnapshot().then(applyCommunitySnapshotState);
  }, [applyCommunitySnapshotState]);

  const updateCommunity = useCallback(
    async (patch: Parameters<typeof setCommunitySettings>[0]): Promise<unknown> => {
      const next = await setCommunitySettings(patch);
      setCommunity(next);
      return next;
    },
    [],
  );

  useEffect(() => {
    let active = true;
    void ensureVariantTables();
    void getUiLanguage().then((value) => {
      if (active) setLanguage(value);
    });
    void getUiSettings()
      .then((value) => {
        if (active) setThemeMode(value.themeMode);
      })
      .catch(() => undefined);
    void getCommunitySettings().then((value) => {
      if (active) setCommunity(value);
    });
    void getBlockedAccounts().then((value) => {
      if (active) setBlocked(value);
    });
    void getAllowlist().then((value) => {
      if (active) setAllowlist(value);
    });
    void getFollowingAllowlist().then((value) => {
      if (active) setFollowing(value);
    });
    void getCommunityKillSwitch()
      .then((sw) => {
        if (active) setKillSwitch(sw ?? null);
      })
      .catch(() => {
        if (active) setKillSwitch(null);
      });
    void requestOfficialPauseCheck()
      .then((state) => {
        if (active) setKillSwitch(state.destructive_actions_disabled ? state : null);
      })
      .catch(() => undefined);
    void sendToXPage({ type: 'feedsieve:capabilities' })
      .then((result) => {
        if (!active) return;
        const caps = result as XAdapterCapabilities | null;
        if (
          caps &&
          typeof caps === 'object' &&
          typeof caps.block === 'string' &&
          typeof caps.csrfAvailable === 'boolean'
        ) {
          setCapabilities(caps);
        } else {
          setCapabilities(null);
        }
      })
      .catch(() => {
        if (active) setCapabilities(null);
      });
    void sendToXPage(PAGE_MARKED_MESSAGE)
      .then((result) => {
        if (active) setPageMarked(asPageMarkedList(result));
      })
      .catch(() => {
        if (active) setPageMarked([]);
      });
    const onPageMarkedUpdated = (message: unknown): void => {
      if ((message as { type?: string } | null)?.type === 'feedsieve:page-marked-updated') {
        void refreshPageMarked();
      }
    };
    browser.runtime.onMessage.addListener(onPageMarkedUpdated);
    void syncAiList(false)
      .then((state) => {
        if (active && state) setAiEntries(state.entries);
      })
      .catch(() => undefined);
    const onAiListChanged = (
      changes: Record<string, { newValue?: unknown }>,
      area: string,
    ): void => {
      if (!active || area !== 'local' || !changes[AI_LIST_KEY]) return;
      const next = changes[AI_LIST_KEY].newValue as { entries?: AiListEntry[] } | undefined;
      setAiEntries(Array.isArray(next?.entries) ? next.entries : []);
    };
    browser.storage.onChanged.addListener(onAiListChanged);
    let communityTimer: ReturnType<typeof setTimeout> | undefined;
    const unsubs = [
      subscribeUiLanguage((value) => {
        if (active) setLanguage(value);
      }),
      subscribeUiSettings((value) => {
        if (active) setThemeMode(value.themeMode);
      }),
      subscribeBlocked((value) => {
        if (active) setBlocked(value);
      }),
      subscribeAllowlist((value) => {
        if (active) setAllowlist(value);
      }),
      subscribeFollowingAllowlist((value) => {
        if (active) setFollowing(value);
      }),
      subscribeCommunity(() => {
        // 合并同一轮连续写入（如 snapshot + settings），避免重复解析 633KB 快照与连环请求
        if (communityTimer !== undefined) clearTimeout(communityTimer);
        communityTimer = setTimeout(() => {
          communityTimer = undefined;
          if (!active) return;
          void getCommunitySettings().then((value) => {
            if (active) setCommunity(value);
          });
          if (snapshotRequestedRef.current) {
            void getCommunitySnapshot().then((snapshot) => {
              if (active) applyCommunitySnapshotState(snapshot);
            });
          }
          void getCommunityKillSwitch()
            .then((sw) => {
              if (active) setKillSwitch(sw ?? null);
            })
            .catch(() => {
              if (active) setKillSwitch(null);
            });
          void requestOfficialPauseCheck()
            .then((state) => {
              if (active) setKillSwitch(state.destructive_actions_disabled ? state : null);
            })
            .catch(() => undefined);
        }, 0);
      }),
    ];
    return () => {
      active = false;
      if (communityTimer !== undefined) clearTimeout(communityTimer);
      browser.runtime.onMessage.removeListener(onPageMarkedUpdated);
      browser.storage.onChanged.removeListener(onAiListChanged);
      unsubs.forEach((unsub) => unsub());
    };
  }, [applyCommunitySnapshotState, refreshPageMarked, sendToXPage]);

  useEffect(() => {
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
  }, [language]);

  useEffect(() => {
    const media =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    const apply = (): void => {
      applyThemeModeToDocument(themeMode);
    };
    writeCachedUiThemeMode(themeMode);
    apply();
    if (themeMode !== 'system' || !media?.addEventListener) return;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [themeMode]);

  // 接管 openPopupRoute，实现视图与设置页零刷新 SPA 跳转
  useEffect(
    () =>
      registerPopupRouteHandler((query) => {
        const next = parseRouteFromSearch(query);
        showView(next.view);
        setSettings(next.settings);
      }),
    [showView],
  );

  const activeSettingsSection = settings?.section ?? null;
  const settingsOpen = settings !== null;

  const [isSidePanel] = useState(detectSidePanel);

  useEffect(() => {
    document.body.classList.toggle('mode-sidepanel', isSidePanel);
  }, [isSidePanel]);

  const canOpenSidePanel = Boolean(getChromeSidePanel()?.open);

  const handleOpenSidePanel = async () => {
    const api = getChromeSidePanel();
    if (!api?.open) return;
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab?.windowId) return;
      try {
        await api.setOptions?.({ enabled: true, path: 'popup.html' });
      } catch {
        // setOptions 兼容性差异不阻塞 open
      }
      await api.open({ windowId: tab.windowId });
      window.close();
    } catch (err) {
      notify(`${t.sidePanelOpenFailed}：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const killSwitchActive = Boolean(killSwitch?.destructive_actions_disabled);
  const pauseDestructive =
    killSwitchActive || (capabilities ? shouldPauseDestructive(capabilities) : false);
  const pageCount = pageMarked?.length ?? 0;

  const communityEligible = useMemo(() => {
    const blockedHandles = new Set((blocked ?? []).map((item) => item.handle.toLowerCase()));
    const allowedHandles = new Set((allowlist ?? []).map((item) => item.handle.toLowerCase()));
    const followingHandles = new Set((following ?? []).map((item) => item.handle.toLowerCase()));
    return communityEntries.filter((entry) => {
      const handle = entry.handle.toLowerCase();
      return (
        !blockedHandles.has(handle) && !allowedHandles.has(handle) && !followingHandles.has(handle)
      );
    });
  }, [communityEntries, blocked, allowlist, following]);

  const aiEligible = useMemo(() => {
    const protectedHandles = new Set([
      ...(allowlist ?? []).map((item) => item.handle.toLowerCase()),
      ...(following ?? []).map((item) => item.handle.toLowerCase()),
      ...(blocked ?? []).map((item) => item.handle.toLowerCase()),
    ]);
    return aiEntries
      .filter((entry) => entry[2] === 1)
      .map((entry) => ({ handle: entry[0], score: entry[1] }))
      .filter((entry) => !protectedHandles.has(entry.handle));
  }, [aiEntries, allowlist, following, blocked]);

  const updateModules = useCallback(
    async (patch: Partial<ModuleSettings>): Promise<void> => {
      setModules((prev) => (prev ? { ...prev, ...patch } : prev));
      const next = await setModuleSettings(patch);
      setModules(next);
      // 当前来源视图所属模块被关掉：自动把底层视图挪到可用项，设置页本身保持原位不动
      if (!isViewEnabled(view, next)) {
        showView(fallbackViewFor(view, next));
      }
    },
    [view, showView],
  );

  // 底部浮岛 Dock：仅展示组内仍有可用子项的场景分组。
  const groups: Array<{ id: ModuleGroupId; label: string; title: string }> = [];
  for (const group of MODULE_GROUPS) {
    if (group.alwaysVisible || subViewsForGroup(group.id, modules).length > 0) {
      groups.push({ id: group.id, label: t[group.labelKey], title: t[group.titleKey] });
    }
  }

  const effectiveView: PopupView =
    modules && !isViewEnabled(view, modules) ? fallbackViewFor(view, modules) : view;
  const activeGroup = groupOfView(effectiveView);

  // 全量社区快照（633KB）仅在过滤页或设置页按需加载解析，避免默认热帖首屏卡顿
  useEffect(() => {
    if (!viewReady || snapshotRequestedRef.current) return;
    if (!settingsOpen && effectiveView !== 'filter') return;
    snapshotRequestedRef.current = true;
    let active = true;
    void getCommunitySnapshot().then((snapshot) => {
      if (active) applyCommunitySnapshotState(snapshot);
    });
    return () => {
      active = false;
    };
  }, [viewReady, settingsOpen, effectiveView, applyCommunitySnapshotState]);

  // 切视图或切设置层级时在绘制前归零滚动位：旧视图卸载已保存位置，新视图异步恢复后不受干扰。
  useLayoutEffect(() => {
    if (contentRef.current) {
      contentRef.current.scrollTop = 0;
    }
  }, [effectiveView, settingsOpen, activeSettingsSection]);

  // 设置页支持按 Escape 逐级返回，避免遮挡输入或已展开的浮层。
  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName))
      ) {
        return;
      }
      if (
        document.querySelector(
          '[data-slot="dialog-content"], [data-slot="popover-content"], [data-slot="select-content"], [data-slot="dropdown-menu-content"]',
        )
      ) {
        return;
      }
      event.preventDefault();
      setSettings((prev) => {
        if (!prev) return null;
        if (prev.section !== null) return { ...prev, section: null };
        return null;
      });
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen]);

  const subTabLabel = (subView: PopupView): string => {
    switch (subView) {
      case 'hot':
        return t.hot;
      case 'profile':
        return t.profileNav;
      case 'studioOverview':
        return t.studioOverviewNav;
      case 'studioContent':
        return t.studioContentNav;
      case 'write':
        return t.writeNav;
      case 'filter':
        return t.filterNav;
      case 'ai':
        return t.aiNav;
      case 'mute':
        return t.muteNav;
    }
  };

  const activeSubTabs: Array<{ id: PopupView; label: string }> = subViewsForGroup(
    activeGroup,
    modules,
  ).map((id) => ({ id, label: subTabLabel(id) }));

  function selectGroup(groupId: ModuleGroupId): void {
    const candidates = subViewsForGroup(groupId, modules);
    const remembered = lastGroupView.current[groupId];
    const target = candidates.includes(remembered) ? remembered : candidates[0];
    if (!target) return;
    showView(target);
    setSettings(null);
  }

  function selectSubView(next: PopupView): void {
    showView(next);
    setSettings(null);
  }

  const subnavPill = useToneLiquidPill<PopupView>({
    activeValue: !settingsOpen && activeSubTabs.length >= 2 ? effectiveView : null,
    items: activeSubTabs.map((tab) => tab.id),
    onSelect: selectSubView,
  });

  const dockPill = useToneLiquidPill<ModuleGroupId>({
    activeValue: !settingsOpen && groups.length >= 2 ? activeGroup : null,
    items: groups.map((group) => group.id),
    onSelect: selectGroup,
  });

  /** 点顶栏唯一齿轮：打开一级设置菜单，或关闭设置回到当前业务页。 */
  function toggleSettings(): void {
    setSettings((prev) => (prev ? null : { section: null, listTab: 'blocked' }));
  }

  function openSettingsSection(section: SettingsSection, listTab?: SettingsListTab): void {
    setSettings((prev) => ({
      section,
      listTab: listTab ?? prev?.listTab ?? 'blocked',
    }));
  }

  function handleSettingsBack(): void {
    setSettings((prev) => {
      if (!prev) return null;
      // 二级退回一级；一级退回来源业务页
      if (prev.section !== null) return { ...prev, section: null };
      return null;
    });
  }

  const settingsBackLabel = settings?.section !== null ? t.globalNav : subTabLabel(effectiveView);
  const settingsHeaderTitle =
    settings?.section !== null && settings?.section !== undefined
      ? settingsSectionTitle(t, settings.section)
      : t.globalNav;

  // 进入设置页时隐藏底部浮岛 Dock，消除底部设置项遮挡并释出完整可视高度
  const showDock = !settingsOpen && groups.length >= 2;

  return (
    <ToneTooltipProvider delay={160} closeDelay={60}>
      <main className="popup">
        <header className="masthead tone-glass-bar">
          {settingsOpen ? (
            <div className="masthead-bar">
              <ToneButton
                variant="ghost"
                size="xs"
                className="masthead-back"
                aria-label={`${t.goBack} · ${settingsBackLabel}`}
                onClick={handleSettingsBack}
              >
                <AppIcon name="chevron" size={14} className="back-chevron" />
                <span>{settingsBackLabel}</span>
              </ToneButton>
              <span className="masthead-title masthead-settings-title">{settingsHeaderTitle}</span>
              <div className="masthead-tools">
                {canOpenSidePanel && !isSidePanel ? (
                  <ToneTooltip content={t.openSidePanel} side="bottom">
                    <ToneButton
                      variant="ghost"
                      size="icon-xs"
                      className="icon-button masthead-tool"
                      aria-label={t.openSidePanel}
                      onClick={() => void handleOpenSidePanel()}
                    >
                      <AppIcon name="sidepanel" size={16} />
                    </ToneButton>
                  </ToneTooltip>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="masthead-bar">
              {activeSubTabs.length >= 2 ? (
                <nav aria-label={t.secondaryNavigation} className="section-subnav-wrap">
                  <div
                    ref={subnavPill.setHostRef}
                    role="tablist"
                    aria-label={t.secondaryNavigation}
                    className="section-subnav"
                    {...subnavPill.hostProps}
                  >
                    <span
                      ref={subnavPill.pillRef}
                      className="tone-glass-pill-active tone-pill-indicator"
                      data-tone-glass-highlight=""
                      data-tone-glass-overlay="true"
                      aria-hidden="true"
                    />
                    {activeSubTabs.map((tab) => {
                      const isActive = effectiveView === tab.id;
                      return (
                        <button
                          key={tab.id}
                          ref={subnavPill.registerItem(tab.id)}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          tabIndex={isActive ? 0 : -1}
                          className={`subnav-pill tone-focus${isActive ? ' is-active' : ''}`}
                          data-state={isActive ? 'active' : 'inactive'}
                          aria-label={
                            tab.id === 'filter' && pageCount
                              ? language === 'zh'
                                ? `${tab.label}，本页 ${Math.min(pageCount, 99)} 条`
                                : `${tab.label}, ${Math.min(pageCount, 99)} on page`
                              : undefined
                          }
                          onPointerDown={(event) => subnavPill.onItemPointerDown(event, tab.id)}
                          onKeyDown={(event) => subnavPill.onItemKeyDown(event, tab.id)}
                          onClick={() => {
                            if (subnavPill.shouldSuppressClick()) return;
                            selectSubView(tab.id);
                          }}
                        >
                          {isActive && !subnavPill.ready ? (
                            <span
                              aria-hidden="true"
                              data-tone-glass-highlight=""
                              data-tone-glass-overlay="true"
                              className="tone-glass-pill-active tone-pill-fallback"
                            />
                          ) : null}
                          <span data-tone-pill-label="" className="tone-pill-label-wrap">
                            <span className="tone-pill-label" data-label={tab.label}>
                              {tab.label}
                            </span>
                            {tab.id === 'filter' && pageCount ? (
                              <ToneBadge
                                tone="accent"
                                size="sm"
                                icon={null}
                                className="nav-badge tone-tabular"
                                aria-hidden="true"
                              >
                                {Math.min(pageCount, 99)}
                              </ToneBadge>
                            ) : null}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </nav>
              ) : (
                <span className="masthead-title">{subTabLabel(effectiveView)}</span>
              )}
              <div className="masthead-tools">
                {canOpenSidePanel && !isSidePanel ? (
                  <ToneTooltip content={t.openSidePanel} side="bottom">
                    <ToneButton
                      variant="ghost"
                      size="icon-xs"
                      className="icon-button masthead-tool"
                      aria-label={t.openSidePanel}
                      onClick={() => void handleOpenSidePanel()}
                    >
                      <AppIcon name="sidepanel" size={16} />
                    </ToneButton>
                  </ToneTooltip>
                ) : null}
                <ToneTooltip content={t.globalTabTitle} side="bottom">
                  <ToneButton
                    variant="ghost"
                    size="icon-xs"
                    className="icon-button masthead-tool nav-settings"
                    aria-label={t.settings}
                    onClick={toggleSettings}
                  >
                    <AppIcon name="settings" size={16} />
                  </ToneButton>
                </ToneTooltip>
              </div>
            </div>
          )}
        </header>

        <div
          ref={contentRef}
          className={`popup-content tone-scrollbar${showDock ? ' has-dock' : ''}${settingsOpen ? ' is-settings-canvas' : ''}`}
        >
          <Suspense fallback={<SkeletonList />}>
            {viewReady && !settingsOpen && effectiveView === 'hot' ? (
              <HotView language={language} sendToXPage={sendToXPage} />
            ) : null}
            {viewReady && !settingsOpen && effectiveView === 'profile' ? (
              <ProfileView language={language} notify={notify} sendToXPage={sendToXPage} />
            ) : null}
            {viewReady && !settingsOpen && effectiveView === 'studioOverview' ? (
              <StudioOverviewView language={language} notify={notify} sendToXPage={sendToXPage} />
            ) : null}
            {viewReady && !settingsOpen && effectiveView === 'studioContent' ? (
              <StudioContentView language={language} notify={notify} />
            ) : null}
            {viewReady && !settingsOpen && effectiveView === 'write' ? (
              <WriteView
                language={language}
                notify={notify}
                sendToXPage={sendToXPage}
                onAdjustCadence={() => openSettingsSection('write')}
              />
            ) : null}
            {viewReady && !settingsOpen && effectiveView === 'ai' ? (
              <AiView
                language={language}
                notify={notify}
                sendToXPage={sendToXPage}
                aiEligible={aiEligible}
                aiListCount={aiEntries.length}
                pauseDestructive={pauseDestructive}
                killSwitchActive={killSwitchActive}
                killSwitchReason={killSwitch?.reason}
              />
            ) : null}
            {viewReady && !settingsOpen && effectiveView === 'filter' ? (
              <CleanView
                language={language}
                notify={notify}
                sendToXPage={sendToXPage}
                pageMarked={pageMarked}
                refreshPageMarked={refreshPageMarked}
                pauseDestructive={pauseDestructive}
                killSwitchActive={killSwitchActive}
                killSwitchReason={killSwitch?.reason}
                communityEligible={communityEligible}
                communityLoading={communityEntriesLoading}
              />
            ) : null}
            {viewReady && !settingsOpen && effectiveView === 'mute' ? (
              <MuteView language={language} notify={notify} sendToXPage={sendToXPage} />
            ) : null}
            {viewReady && settings ? (
              <SettingsView
                language={language}
                notify={notify}
                section={settings.section}
                listTab={settings.listTab}
                onSelectSection={(next) => openSettingsSection(next)}
                onSelectListTab={(tab) => openSettingsSection('lists', tab)}
                community={community}
                onUpdateCommunity={updateCommunity}
                onLanguageChange={setLanguage}
                onSyncCommunity={refreshCommunitySnapshot}
                modules={modules}
                onUpdateModule={(patch) => void updateModules(patch)}
                sendToXPage={sendToXPage}
                refreshPageMarked={refreshPageMarked}
                pauseDestructive={pauseDestructive}
                counts={{
                  blocked: blocked?.length ?? null,
                  allowlist: allowlist?.length ?? null,
                  following: following?.length ?? null,
                }}
                recommendList={recommendList}
              />
            ) : null}
          </Suspense>
        </div>

        {showDock ? (
          <div className="floating-dock-wrap">
            <div className="tone-edge-blur-bottom" aria-hidden="true" />
            <nav
              className="floating-dock tone-glass-floating"
              data-tone-glass-radius="pill"
              aria-label={t.primaryNavigation}
            >
              <div
                ref={dockPill.setHostRef}
                role="tablist"
                aria-label={t.primaryNavigation}
                className="floating-dock-list"
                {...dockPill.hostProps}
              >
                <span
                  ref={dockPill.pillRef}
                  className="tone-glass-pill-active tone-pill-indicator"
                  data-tone-glass-highlight=""
                  data-tone-glass-overlay="true"
                  aria-hidden="true"
                />
                {groups.map((group) => {
                  const isActive = !settingsOpen && activeGroup === group.id;
                  return (
                    <button
                      key={group.id}
                      ref={dockPill.registerItem(group.id)}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      tabIndex={isActive ? 0 : -1}
                      className={`dock-item tone-focus${isActive ? ' is-active' : ''}`}
                      data-state={isActive ? 'active' : 'inactive'}
                      aria-label={
                        group.id === 'noise' && !isActive && pageCount
                          ? language === 'zh'
                            ? `${group.label}，本页 ${Math.min(pageCount, 99)} 条`
                            : `${group.label}, ${Math.min(pageCount, 99)} on page`
                          : undefined
                      }
                      title={group.title}
                      onPointerDown={(event) => dockPill.onItemPointerDown(event, group.id)}
                      onKeyDown={(event) => dockPill.onItemKeyDown(event, group.id)}
                      onClick={() => {
                        if (dockPill.shouldSuppressClick()) return;
                        selectGroup(group.id);
                      }}
                    >
                      {isActive && !dockPill.ready ? (
                        <span
                          aria-hidden="true"
                          data-tone-glass-highlight=""
                          data-tone-glass-overlay="true"
                          className="tone-glass-pill-active tone-pill-fallback"
                        />
                      ) : null}
                      <span data-tone-pill-label="" className="tone-pill-label-wrap">
                        <AppIcon name={groupIcon(group.id)} size={15} />
                        <span className="tone-pill-label" data-label={group.label}>
                          {group.label}
                        </span>
                        {group.id === 'noise' && !isActive && pageCount ? (
                          <ToneBadge
                            tone="accent"
                            size="sm"
                            icon={null}
                            className="nav-badge tone-tabular"
                            aria-hidden="true"
                          >
                            {Math.min(pageCount, 99)}
                          </ToneBadge>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </nav>
          </div>
        ) : null}

        <ToastHost />
      </main>
    </ToneTooltipProvider>
  );
}
