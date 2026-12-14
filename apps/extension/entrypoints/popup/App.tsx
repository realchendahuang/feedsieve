import {
  parseSnapshotBody,
  type CommunityEntry,
  type WhitelistEntry,
} from '@feedsieve/community-lists';
import { shouldPauseDestructive, type XAdapterCapabilities } from '@feedsieve/x-adapter';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import HotView from './views/HotView';
import type { GlobalPage, SettingsPage } from './views/settings/pages';
import { isGlobalPage } from './views/settings/pages';
// 其余视图按需加载：打开弹窗只要热帖这一屏，没理由先把所有界面全部解析一遍。
// 首屏多出的那次 chunk 读取在扩展本地几乎察觉不到，省下的是每次打开都要付的解析时间。
const ProfileView = lazy(() => import('./views/ProfileView'));
const StudioOverviewView = lazy(() => import('./views/StudioOverviewView'));
const StudioContentView = lazy(() => import('./views/StudioContentView'));
const AiView = lazy(() => import('./views/AiView').then((module) => ({ default: module.AiView })));
const WriteView = lazy(() =>
  import('./views/WriteView').then((module) => ({ default: module.WriteView })),
);
const CleanView = lazy(() => import('./views/CleanView'));
const MuteView = lazy(() => import('./views/MuteView'));
const GlobalView = lazy(() => import('./views/settings/GlobalView'));
const ModuleSettingsView = lazy(() => import('./views/settings/ModuleSettingsView'));
import { PANEL_VIEW_REQUEST_KEY, readPanelViewRequest } from '../../src/lib/platform/panel-route';
import { dismissToast, showToast } from '../../src/lib/platform/toast';
import { isProfileUrl } from './views/profile-model';
import {
  AppIcon,
  asPageMarkedList,
  getChromeSidePanel,
  SkeletonList,
  type PageMarkedItem,
} from './views/shared';
import ToastHost from './views/ToastHost';

/**
 * 顶栏 3 格场景分组：发现（热帖/博主）· 创作（概览/内容/排期）· 屏蔽（黑名单/AI 号/静音词），
 * 设置收进顶栏最右侧齿轮图标。分组是否出现由组内模块开关决定，顺序由 MODULE_GROUPS 注册表决定。
 */
type PopupView =
  | 'hot'
  | 'profile'
  | 'studioOverview'
  | 'studioContent'
  | 'write'
  | 'filter'
  | 'ai'
  | 'mute'
  | 'global';
/** 顶栏激活态：三个场景分组之一，或右上角设置齿轮。 */
type TopTabId = ModuleGroupId | 'global';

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
    case 'global':
      return null;
  }
}

function groupOfView(view: PopupView): ModuleGroupId | null {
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
    case 'global':
      return null;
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

/** 当前视图所属模块被关掉后的落点：优先留在本组，其余跳到其它可用组，最后退到设置。 */
function fallbackViewFor(view: PopupView, settings: ModuleSettings | null): PopupView {
  const group = groupOfView(view);
  if (group) {
    const sibling = subViewsForGroup(group, settings)[0];
    if (sibling) return sibling;
  }
  for (const candidate of MODULE_GROUPS) {
    const first = subViewsForGroup(candidate.id, settings)[0];
    if (first && first !== 'mute') return first;
  }
  return 'global';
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
  page: SettingsPage;
  moduleSettingsOpen: ModuleId | null;
}

/** 旧链接参数兼容：`?view=lists&list=blocked`、`?view=keywords`、`?view=studio` 等。 */
function initialRoute(): InitialRoute {
  const params = new URLSearchParams(globalThis.location?.search ?? '');
  const list = params.get('list');
  switch (params.get('view')) {
    case 'clean':
    case 'filter':
      return { view: 'filter', page: 'global', moduleSettingsOpen: null };
    case 'profile':
      return { view: 'profile', page: 'global', moduleSettingsOpen: null };
    case 'studio':
    case 'studioOverview':
      return { view: 'studioOverview', page: 'global', moduleSettingsOpen: null };
    case 'studioContent':
      return { view: 'studioContent', page: 'global', moduleSettingsOpen: null };
    case 'ai':
      return { view: 'ai', page: 'global', moduleSettingsOpen: null };
    case 'write':
      return { view: 'write', page: 'global', moduleSettingsOpen: null };
    case 'weekly':
      return { view: 'hot', page: 'global', moduleSettingsOpen: null };
    case 'mute':
      return { view: 'mute', page: 'global', moduleSettingsOpen: null };
    case 'lists':
    case 'overview':
      if (list === 'blocked' || list === 'allowlist' || list === 'following') {
        return { view: 'filter', page: list, moduleSettingsOpen: 'filter' };
      }
      return { view: 'filter', page: 'global', moduleSettingsOpen: null };
    case 'keywords':
    case 'detection':
      return { view: 'filter', page: 'keywords', moduleSettingsOpen: 'filter' };
    case 'settings':
      return { view: 'global', page: 'global', moduleSettingsOpen: null };
    default:
      // 旧链接里已下线的页面（insight / hot / hunting 等）都落到热帖
      return { view: 'hot', page: 'global', moduleSettingsOpen: null };
  }
}

/**
 * 同一个 popup.html 既做工具栏弹窗，也做侧边栏（manifest side_panel）。
 * 只有工具栏弹窗是固定 420×600；侧边栏和在标签页里打开时都撑满。
 * 按扩展登记的视图判断：工具栏弹窗出现在 getViews({ type: 'popup' }) 里。
 * 原先按窗口高度猜（> 650 算侧边栏），窗口矮时侧边栏会被当成弹窗。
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

/**
 * 手机上的工具栏弹窗：按屏幕宽度收窄，别让固定 420px 超出屏幕。
 * 不能用 vw/vh——action popup 按内容测尺寸，视口单位会自引用把弹窗塌缩；
 * screen.width 是设备宽度，不受弹窗测量影响。
 */
function fitPopupToScreen(): void {
  if (typeof window === 'undefined') return;
  const width = Math.min(420, Math.round(window.screen.width || 420));
  const height = Math.min(600, Math.round(window.screen.height || 600));
  document.documentElement.style.setProperty('--popup-width', `${width}px`);
  document.documentElement.style.setProperty('--popup-height', `${height}px`);
}

fitPopupToScreen();

export default function App() {
  const [language, setLanguage] = useState<UiLanguage>(defaultUiLanguage);
  const [route] = useState(initialRoute);
  const [view, setView] = useState<PopupView>(route.view);
  // 每个顶栏分组各自记住最近停留的二级 tab，切去别的组再回来停在原处。
  const lastGroupView = useRef<Record<ModuleGroupId, PopupView>>({
    discover: groupOfView(route.view) === 'discover' ? route.view : 'hot',
    creator: groupOfView(route.view) === 'creator' ? route.view : 'studioOverview',
    noise: groupOfView(route.view) === 'noise' ? route.view : 'filter',
  });

  /** 切视图；落在任意分组里时顺手记住该组最近的二级 tab。 */
  const showView = useCallback((next: PopupView): void => {
    const group = groupOfView(next);
    if (group) lastGroupView.current[group] = next;
    setView(next);
  }, []);
  const [settingsPage, setSettingsPage] = useState<SettingsPage>(route.page);
  const [moduleSettingsOpen, setModuleSettingsOpen] = useState<ModuleId | null>(
    route.moduleSettingsOpen,
  );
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
  // 社区快照在拉取中：清理页先不显示数量，不闪「0」
  const [communityEntriesLoading, setCommunityEntriesLoading] = useState(true);
  // 推荐白名单：快照 whitelist 段随名单一起下发，只读展示
  const [recommendList, setRecommendList] = useState<WhitelistEntry[]>([]);
  const [blocked, setBlocked] = useState<Array<{ handle: string }> | null>(null);
  const [allowlist, setAllowlist] = useState<Array<{ handle: string }> | null>(null);
  const [following, setFollowing] = useState<Array<{ handle: string }> | null>(null);
  /** 社区伪人名单（aiListV1）：[handle, score|null, listed 0|1]，伪人页的一键屏蔽从这里取 */
  const [aiEntries, setAiEntries] = useState<AiListEntry[]>([]);

  const t = UI_COPY[language];

  // 所有瞬时提示都走同一个通道，App 只渲染一条吐司（见 ToastHost）
  const notify = useCallback((message: string | null): void => {
    if (message) showToast(message);
    else dismissToast();
  }, []);

  // 模块总开关：tab 去留、齿轮页、默认落点都读这一份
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

  // 默认落点：链接指定的视图 → 当前在创作者工作室/分析页则落创作 → 在博主主页则落博主 → 热帖 → 首个可用模块 → 设置。
  // 只在模块开关第一次加载时判断一次；之后切 tab 或开关模块都不再重置当前视图。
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
      const nextModule = moduleOfView(next);
      if (next === 'global') {
        setSettingsPage(isGlobalPage(route.page) ? route.page : 'global');
        setModuleSettingsOpen(null);
      } else if (
        nextModule &&
        route.moduleSettingsOpen === nextModule &&
        enabledIds.has(nextModule)
      ) {
        setModuleSettingsOpen(nextModule);
        setSettingsPage(route.page);
      }
      setViewReady(true);
    };
    if (hasExplicitView) {
      apply(undefined);
      return () => {
        active = false;
      };
    }
    // 兜底：个别环境里 tabs.query 迟迟不 settle 时，不能一直空着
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

  // 从主页洞察行或创作者工作室原位条打开侧边栏：落到对应视图；侧边栏已打开时跟着切过去
  useEffect(() => {
    const session = (browser.storage as { session?: typeof browser.storage.local }).session;
    if (!session) return;
    const apply = (value: unknown): void => {
      const target = parsePanelViewRequest(readPanelViewRequest(value, Date.now()));
      if (target) {
        showView(target);
        setModuleSettingsOpen(null);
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
      // 批量拉黑按这个顺序：净票高的先处理，同票按 handle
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
    }): Promise<unknown> => {
      // 只发给当前激活的 x.com 标签页：发给后台标签页可能拉黑错账号。
      // 必须是弹窗 / 侧边栏所在窗口的（currentWindow），多窗口时 lastFocusedWindow 会指到别的窗口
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
    // 变体映射是随包资源：弹窗内自定义词去重/校验依赖它，进弹窗先预热
    void ensureVariantTables();
    void getUiLanguage().then(setLanguage);
    void getCommunitySettings().then(setCommunity);
    void getCommunitySnapshot().then(applyCommunitySnapshotState);
    void getBlockedAccounts().then(setBlocked);
    void getAllowlist().then(setAllowlist);
    void getFollowingAllowlist().then(setFollowing);
    // 降级态：官方暂停开关（本地快照）+ X 能力快照（活动 x.com tab 实探）
    void getCommunityKillSwitch()
      .then((sw) => setKillSwitch(sw ?? null))
      .catch(() => setKillSwitch(null));
    // 实时门控：官方暂停以 /v1/kill-switch 为准（请求失败时刚读的本地快照值兜底）
    void requestOfficialPauseCheck()
      .then((state) => setKillSwitch(state.destructive_actions_disabled ? state : null))
      .catch(() => undefined);
    void sendToXPage({ type: 'feedsieve:capabilities' })
      .then((result) => {
        const caps = result as XAdapterCapabilities | null;
        // 形状校验：旧版 content script / 其他消息回复不会误触发降级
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
      .catch(() => setCapabilities(null));
    void sendToXPage(PAGE_MARKED_MESSAGE)
      .then((result) => setPageMarked(asPageMarkedList(result)))
      .catch(() => setPageMarked([]));
    // content script 在黄框集合变化时广播；popup 开着就自动跟进
    const onPageMarkedUpdated = (message: unknown): void => {
      if ((message as { type?: string } | null)?.type === 'feedsieve:page-marked-updated') {
        void refreshPageMarked();
      }
    };
    browser.runtime.onMessage.addListener(onPageMarkedUpdated);
    // 伪人页的一键屏蔽要用社区 AI 号名单：进弹窗强制同步一次（失败保留旧值），
    // 名单变化（后台同步 / 另一处触发）时跟着刷新
    void syncAiList(true)
      .then((state) => {
        if (state) setAiEntries(state.entries);
      })
      .catch(() => undefined);
    const onAiListChanged = (
      changes: Record<string, { newValue?: unknown }>,
      area: string,
    ): void => {
      if (area !== 'local' || !changes[AI_LIST_KEY]) return;
      const next = changes[AI_LIST_KEY].newValue as { entries?: AiListEntry[] } | undefined;
      setAiEntries(Array.isArray(next?.entries) ? next.entries : []);
    };
    browser.storage.onChanged.addListener(onAiListChanged);
    const unsubs = [
      subscribeUiLanguage(setLanguage),
      subscribeBlocked(setBlocked),
      subscribeAllowlist(setAllowlist),
      subscribeFollowingAllowlist(setFollowing),
      subscribeCommunity(() => {
        void getCommunitySettings().then(setCommunity);
        void getCommunitySnapshot().then(applyCommunitySnapshotState);
        void getCommunityKillSwitch()
          .then((sw) => setKillSwitch(sw ?? null))
          .catch(() => setKillSwitch(null));
        void requestOfficialPauseCheck()
          .then((state) => setKillSwitch(state.destructive_actions_disabled ? state : null))
          .catch(() => undefined);
      }),
    ];
    return () => {
      browser.runtime.onMessage.removeListener(onPageMarkedUpdated);
      browser.storage.onChanged.removeListener(onAiListChanged);
      unsubs.forEach((unsub) => unsub());
    };
  }, [applyCommunitySnapshotState, refreshPageMarked, sendToXPage]);

  useEffect(() => {
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
  }, [language]);

  const [isSidePanel] = useState(detectSidePanel);

  useEffect(() => {
    document.body.classList.toggle('mode-sidepanel', isSidePanel);
  }, [isSidePanel]);

  const canOpenSidePanel = Boolean(getChromeSidePanel()?.open);

  // 弹窗 → 侧边栏。Chrome 152 实测：setOptions 不支持 windowId（同步 TypeError，
  // 会拦死后续代码），只允许全局 {enabled, path}；setOptions 独立捕获，绝不让它拦住 open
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

  // 破坏性操作降级：官方暂停开关优先，其次 X 能力快照（会话/Block 接口异常）
  const killSwitchActive = Boolean(killSwitch?.destructive_actions_disabled);
  const pauseDestructive =
    killSwitchActive || (capabilities ? shouldPauseDestructive(capabilities) : false);
  const pageCount = pageMarked?.length ?? null;
  // 名单数千条时的 Set 构建/过滤别跟 toast、计时器等无关渲染一起跑
  const communityEligible = useMemo(() => {
    const protectedHandles = new Set([
      ...(allowlist ?? []).map((item) => item.handle),
      ...(following ?? []).map((item) => item.handle),
      ...(blocked ?? []).map((item) => item.handle),
    ]);
    return communityEntries.filter((entry) => !protectedHandles.has(entry.handle.toLowerCase()));
  }, [communityEntries, allowlist, following, blocked]);

  /**
   * 伪人页「一键屏蔽」的候选：只取已进社区公共名单（listed=1）的账号，
   * 再排掉个人白名单 / 关注中 / 本机已拉黑的——和白名单保护口径一致，
   * 疑似号（listed=0）不进批量，避免误伤。
   */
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
      // 当前正在看的模块被关掉：立即挪到同组或其它可用视图，不留在已不存在的视图上
      if (!isViewEnabled(view, next)) {
        showView(fallbackViewFor(view, next));
        setSettingsPage('global');
        setModuleSettingsOpen(null);
        return;
      }
      if (moduleSettingsOpen && !moduleById(moduleSettingsOpen).enabled(next)) {
        setModuleSettingsOpen(null);
        setSettingsPage('global');
      }
    },
    [view, moduleSettingsOpen, showView],
  );

  // 顶栏 3 格分组：仅展示组内仍有可用子项的分组；设置收进最右侧齿轮图标。
  const tabs: Array<{ id: ModuleGroupId; label: string; title: string }> = [];
  for (const group of MODULE_GROUPS) {
    if (group.alwaysVisible || subViewsForGroup(group.id, modules).length > 0) {
      tabs.push({ id: group.id, label: t[group.labelKey], title: t[group.titleKey] });
    }
  }

  // 外部窗口关掉模块时也要立刻生效：不依赖 effect 里的 setState，直接派生当前可渲染的视图
  const effectiveView: PopupView =
    modules && !isViewEnabled(view, modules) ? fallbackViewFor(view, modules) : view;
  const activeGroup = groupOfView(effectiveView);
  const activeTab: TopTabId = activeGroup ?? 'global';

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
      case 'global':
        return t.globalNav;
    }
  };

  const activeSubTabs: Array<{ id: PopupView; label: string }> = activeGroup
    ? subViewsForGroup(activeGroup, modules).map((id) => ({ id, label: subTabLabel(id) }))
    : [];

  const effectiveViewModule = moduleOfView(effectiveView);
  const effectiveModuleSettingsOpen =
    moduleSettingsOpen &&
    modules &&
    effectiveViewModule === moduleSettingsOpen &&
    moduleById(moduleSettingsOpen).enabled(modules)
      ? moduleSettingsOpen
      : null;

  function selectTopTab(section: TopTabId): void {
    if (section === 'global') {
      showView('global');
      setModuleSettingsOpen(null);
      setSettingsPage('global');
      return;
    }
    const candidates = subViewsForGroup(section, modules);
    const remembered = lastGroupView.current[section];
    const target = candidates.includes(remembered) ? remembered : candidates[0];
    if (!target) return;
    showView(target);
    setModuleSettingsOpen(null);
    setSettingsPage('global');
  }

  function selectSubView(next: PopupView): void {
    showView(next);
    setModuleSettingsOpen(null);
    setSettingsPage('global');
  }

  function openModuleSettings(module: ModuleId): void {
    setModuleSettingsOpen(module);
    setSettingsPage(moduleById(module).settingsPage);
  }

  return (
    <main className="popup">
      <header className="masthead">
        {/* 顶栏 3 格场景导航 + 右上角工具图标（侧边栏 / 全局设置齿轮） */}
        <nav className="section-nav" aria-label={t.primaryNavigation}>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`tone-focus${activeTab === tab.id ? ' is-active' : ''}`}
              aria-current={activeTab === tab.id ? 'page' : undefined}
              title={tab.title}
              onClick={() => selectTopTab(tab.id)}
            >
              <span>{tab.label}</span>
              {tab.id === 'noise' && activeTab !== 'noise' && pageCount ? (
                <span className="nav-badge tone-tabular">{Math.min(pageCount, 99)}</span>
              ) : null}
            </button>
          ))}
          <div className="masthead-tools">
            {canOpenSidePanel && !isSidePanel ? (
              // 侧边栏模式不提供切回弹窗的按钮：关闭面板会连带杀掉刚打开的 action popup
              <button
                type="button"
                className="icon-button masthead-tool tone-focus tone-pressable"
                title={t.openSidePanel}
                aria-label={t.openSidePanel}
                onClick={() => void handleOpenSidePanel()}
              >
                <AppIcon name="sidepanel" size={16} />
              </button>
            ) : null}
            <button
              type="button"
              className={`icon-button masthead-tool nav-settings tone-focus tone-pressable${activeTab === 'global' ? ' is-active' : ''}`}
              title={t.globalTabTitle}
              aria-label={t.settings}
              aria-current={activeTab === 'global' ? 'page' : undefined}
              onClick={() => selectTopTab('global')}
            >
              <AppIcon name="settings" size={16} />
            </button>
          </div>
        </nav>
        {/* 当前分组有 ≥2 个可用子项时渲染二级导航；仅剩 1 项时不占多余行高 */}
        {activeGroup && activeSubTabs.length >= 2 ? (
          <nav className="section-subnav" aria-label={t.secondaryNavigation}>
            {activeSubTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`tone-focus${effectiveView === tab.id ? ' is-active' : ''}`}
                aria-current={effectiveView === tab.id ? 'page' : undefined}
                /* 徽章里的数字不进可读名称：读屏念「黑名单，本页 5 条」而不是「黑名单5」 */
                aria-label={
                  tab.id === 'filter' && pageCount
                    ? `${tab.label}，本页 ${Math.min(pageCount, 99)} 条`
                    : undefined
                }
                onClick={() => selectSubView(tab.id)}
              >
                <span>{tab.label}</span>
                {tab.id === 'filter' && pageCount ? (
                  <span className="nav-badge tone-tabular" aria-hidden="true">
                    {Math.min(pageCount, 99)}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>
        ) : null}
      </header>

      <div className="popup-content tone-scrollbar">
        {/* 懒加载的视图读回来之前先占住位置，切换栏目时不闪空白 */}
        <Suspense fallback={<SkeletonList />}>
          {viewReady && effectiveView === 'hot' && !effectiveModuleSettingsOpen ? (
            <HotView
              language={language}
              sendToXPage={sendToXPage}
              onOpenSettings={() => openModuleSettings('hot')}
            />
          ) : null}
          {viewReady && effectiveView === 'profile' && !effectiveModuleSettingsOpen ? (
            <ProfileView
              language={language}
              notify={notify}
              sendToXPage={sendToXPage}
              onOpenSettings={() => openModuleSettings('profile')}
            />
          ) : null}
          {viewReady && effectiveView === 'studioOverview' && !effectiveModuleSettingsOpen ? (
            <StudioOverviewView
              language={language}
              notify={notify}
              sendToXPage={sendToXPage}
              onOpenSettings={() => openModuleSettings('studio')}
            />
          ) : null}
          {viewReady && effectiveView === 'studioContent' && !effectiveModuleSettingsOpen ? (
            <StudioContentView
              language={language}
              notify={notify}
              onOpenSettings={() => openModuleSettings('studio')}
            />
          ) : null}
          {viewReady && effectiveView === 'write' && !effectiveModuleSettingsOpen ? (
            <WriteView
              language={language}
              notify={notify}
              sendToXPage={sendToXPage}
              onOpenSettings={() => openModuleSettings('write')}
            />
          ) : null}
          {viewReady && effectiveView === 'ai' && !effectiveModuleSettingsOpen ? (
            <AiView
              language={language}
              notify={notify}
              sendToXPage={sendToXPage}
              onOpenSettings={() => openModuleSettings('ai')}
              aiEligible={aiEligible}
              aiListCount={aiEntries.length}
            />
          ) : null}
          {viewReady && effectiveView === 'filter' && !effectiveModuleSettingsOpen ? (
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
              onOpenSettings={() => openModuleSettings('filter')}
            />
          ) : null}
          {viewReady && effectiveView === 'mute' ? (
            <MuteView language={language} notify={notify} sendToXPage={sendToXPage} />
          ) : null}
          {viewReady &&
          effectiveModuleSettingsOpen &&
          effectiveViewModule === effectiveModuleSettingsOpen ? (
            <ModuleSettingsView
              module={moduleById(effectiveModuleSettingsOpen)}
              page={settingsPage}
              language={language}
              notify={notify}
              community={community}
              onUpdateCommunity={updateCommunity}
              modules={modules}
              onUpdateModule={(patch) => void updateModules(patch)}
              onNavigate={setSettingsPage}
              onClose={() => setModuleSettingsOpen(null)}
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
          {viewReady && effectiveView === 'global' ? (
            <GlobalView
              language={language}
              notify={notify}
              page={isGlobalPage(settingsPage) ? settingsPage : 'global'}
              onNavigate={(page: GlobalPage) => setSettingsPage(page)}
              community={community}
              onUpdateCommunity={updateCommunity}
              onLanguageChange={setLanguage}
              onSyncCommunity={refreshCommunitySnapshot}
              modules={modules}
              onUpdateModule={(patch) => void updateModules(patch)}
            />
          ) : null}
        </Suspense>
      </div>

      <ToastHost />
    </main>
  );
}
