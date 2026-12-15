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
import type { SettingsPage } from './views/settings/pages';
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
  type AppIconName,
  type PageMarkedItem,
} from './views/shared';
import ToastHost from './views/ToastHost';

/**
 * 方案 A 导航架构：
 * - 底部浮岛 Dock（ToneFloatingDock）：3 格主场景发现 / 创作 / 屏蔽；
 * - 顶部单层栏：左侧当前场景二级液态胶囊（热帖/博主 · 概览/内容/排期 · 黑名单/AI 号/静音词），
 *   右侧唯一设置齿轮（点击进统一设置页，并置顶当前页专属设置，彻底消除双齿轮）。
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

function moduleOfSettingsPage(page: SettingsPage): ModuleId | null {
  switch (page) {
    case 'hotSettings':
      return 'hot';
    case 'profileSettings':
    case 'accountNotes':
      return 'profile';
    case 'studioSettings':
      return 'studio';
    case 'writeSettings':
      return 'write';
    case 'aiSettings':
      return 'ai';
    case 'filterSettings':
    case 'filterRules':
    case 'cleanUi':
    case 'keywords':
    case 'blocked':
    case 'allowlist':
    case 'following':
      return 'filter';
    case 'global':
    case 'data':
    case 'about':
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
  settingsStack: SettingsPage[];
}

/** 旧链接参数兼容：`?view=lists&list=blocked`、`?view=keywords`、`?view=studio`、`?view=settings` 等。 */
function initialRoute(): InitialRoute {
  const params = new URLSearchParams(globalThis.location?.search ?? '');
  const list = params.get('list');
  switch (params.get('view')) {
    case 'clean':
    case 'filter':
      return { view: 'filter', settingsStack: [] };
    case 'profile':
      return { view: 'profile', settingsStack: [] };
    case 'studio':
    case 'studioOverview':
      return { view: 'studioOverview', settingsStack: [] };
    case 'studioContent':
      return { view: 'studioContent', settingsStack: [] };
    case 'ai':
      return { view: 'ai', settingsStack: [] };
    case 'write':
      return { view: 'write', settingsStack: [] };
    case 'weekly':
      return { view: 'hot', settingsStack: [] };
    case 'mute':
      return { view: 'mute', settingsStack: [] };
    case 'lists':
    case 'overview':
      if (list === 'blocked' || list === 'allowlist' || list === 'following') {
        return { view: 'filter', settingsStack: ['filterSettings', 'filterRules', list] };
      }
      return { view: 'filter', settingsStack: [] };
    case 'keywords':
    case 'detection':
      return { view: 'filter', settingsStack: ['filterSettings', 'filterRules', 'keywords'] };
    case 'settings':
      return { view: 'hot', settingsStack: ['global'] };
    default:
      // 旧链接里已下线的页面（insight / hot / hunting 等）都落到热帖
      return { view: 'hot', settingsStack: [] };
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
    lastGroupView.current[groupOfView(next)] = next;
    setView(next);
  }, []);
  const [settingsStack, setSettingsStack] = useState<SettingsPage[]>(route.settingsStack);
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
      if (route.settingsStack.length > 0) {
        const top = route.settingsStack[route.settingsStack.length - 1];
        const targetModule = top ? moduleOfSettingsPage(top) : null;
        if (targetModule && !enabledIds.has(targetModule)) {
          setSettingsStack(['global']);
        }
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
        setSettingsStack([]);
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
      // 当前来源视图所属模块被关掉：自动挪到同组或其它可用视图，设置首页保持不动
      if (!isViewEnabled(view, next)) {
        showView(fallbackViewFor(view, next));
      }
      setSettingsStack((prev) => {
        if (prev.length === 0) return prev;
        const top = prev[prev.length - 1];
        const mod = top ? moduleOfSettingsPage(top) : null;
        if (mod && !moduleById(mod).enabled(next)) {
          return ['global'];
        }
        return prev;
      });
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

  // 外部窗口关掉模块时也要立刻生效：直接派生当前可渲染的业务视图
  const effectiveView: PopupView =
    modules && !isViewEnabled(view, modules) ? fallbackViewFor(view, modules) : view;
  const activeGroup = groupOfView(effectiveView);

  const settingsOpen = settingsStack.length > 0;
  const rawSettingsPage: SettingsPage = settingsStack[settingsStack.length - 1] ?? 'global';
  const settingsPageModuleId = moduleOfSettingsPage(rawSettingsPage);
  const currentSettingsPage: SettingsPage =
    settingsPageModuleId && modules && !moduleById(settingsPageModuleId).enabled(modules)
      ? 'global'
      : rawSettingsPage;
  const settingsModuleId = moduleOfSettingsPage(currentSettingsPage);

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

  const settingsPageLabel = (page: SettingsPage): string => {
    switch (page) {
      case 'global':
        return t.globalNav;
      case 'data':
        return t.groupData;
      case 'about':
        return t.about;
      case 'hotSettings':
        return t.hotSettings;
      case 'profileSettings':
        return t.profileSettings;
      case 'accountNotes':
        return t.crmAllNotes;
      case 'studioSettings':
        return t.studioSettings;
      case 'writeSettings':
        return t.writeSettings;
      case 'aiSettings':
        return t.aiSettings;
      case 'filterSettings':
        return t.filterSettings;
      case 'filterRules':
        return t.filterRules;
      case 'cleanUi':
        return t.moduleClean;
      case 'keywords':
        return t.keywords;
      case 'blocked':
        return t.manageBlocked;
      case 'allowlist':
        return t.falsePositiveList;
      case 'following':
        return t.followingTab;
    }
  };

  const activeSubTabs: Array<{ id: PopupView; label: string }> = subViewsForGroup(
    activeGroup,
    modules,
  ).map((id) => ({ id, label: subTabLabel(id) }));

  const effectiveViewModuleId = moduleOfView(effectiveView);
  const contextModule = effectiveViewModuleId ? moduleById(effectiveViewModuleId) : null;

  function selectGroup(groupId: ModuleGroupId): void {
    const candidates = subViewsForGroup(groupId, modules);
    const remembered = lastGroupView.current[groupId];
    const target = candidates.includes(remembered) ? remembered : candidates[0];
    if (!target) return;
    showView(target);
    setSettingsStack([]);
  }

  function selectSubView(next: PopupView): void {
    showView(next);
    setSettingsStack([]);
  }

  function toggleSettings(): void {
    setSettingsStack((prev) => (prev.length > 0 ? [] : ['global']));
  }

  function pushSettingsPage(next: SettingsPage): void {
    setSettingsStack((prev) => {
      const base = prev.length > 0 ? prev : (['global'] as SettingsPage[]);
      if (base[base.length - 1] === next) return base;
      return [...base, next];
    });
  }

  function popSettingsPage(): void {
    setSettingsStack((prev) => prev.slice(0, -1));
  }

  const prevSettingsPage =
    settingsStack.length >= 2 ? settingsStack[settingsStack.length - 2] : undefined;
  const subpageBackLabel = prevSettingsPage
    ? settingsPageLabel(prevSettingsPage)
    : subTabLabel(effectiveView);
  const showDock = groups.length >= 2;

  return (
    <main className="popup">
      <header className="masthead tone-glass-bar">
        {settingsOpen ? (
          <div className="masthead-bar">
            <button
              type="button"
              className="masthead-back tone-focus tone-pressable"
              aria-label={`${t.goBack} · ${subTabLabel(effectiveView)}`}
              onClick={() => setSettingsStack([])}
            >
              <AppIcon name="chevron" size={14} className="back-chevron" />
              <span>{subTabLabel(effectiveView)}</span>
            </button>
            {currentSettingsPage === 'global' ? (
              <span className="masthead-title">{t.globalNav}</span>
            ) : null}
            <div className="masthead-tools">
              {canOpenSidePanel && !isSidePanel ? (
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
                className="icon-button masthead-tool nav-settings is-active tone-focus tone-pressable"
                title={t.globalTabTitle}
                aria-label={t.settings}
                aria-current="page"
                onClick={toggleSettings}
              >
                <AppIcon name="settings" size={16} />
              </button>
            </div>
          </div>
        ) : (
          <div className="masthead-bar">
            {activeSubTabs.length >= 2 ? (
              <nav
                className="section-subnav tone-tabs-list tone-no-scrollbar"
                aria-label={t.secondaryNavigation}
              >
                {activeSubTabs.map((tab) => {
                  const isActive = effectiveView === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      className={`subnav-pill tone-tabs-trigger tone-focus tone-pressable${isActive ? ' is-active' : ''}`}
                      data-state={isActive ? 'active' : 'inactive'}
                      aria-current={isActive ? 'page' : undefined}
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
                  );
                })}
              </nav>
            ) : (
              <span className="masthead-title">{subTabLabel(effectiveView)}</span>
            )}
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
                className="icon-button masthead-tool nav-settings tone-focus tone-pressable"
                title={t.globalTabTitle}
                aria-label={t.settings}
                onClick={toggleSettings}
              >
                <AppIcon name="settings" size={16} />
              </button>
            </div>
          </div>
        )}
      </header>

      <div className={`popup-content tone-scrollbar${showDock ? ' has-dock' : ''}`}>
        {/* 懒加载的视图读回来之前先占住位置，切换栏目时不闪空白 */}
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
              onAdjustCadence={() => setSettingsStack(['global'])}
            />
          ) : null}
          {viewReady && !settingsOpen && effectiveView === 'ai' ? (
            <AiView
              language={language}
              notify={notify}
              sendToXPage={sendToXPage}
              aiEligible={aiEligible}
              aiListCount={aiEntries.length}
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
          {viewReady && settingsOpen && settingsModuleId ? (
            <ModuleSettingsView
              module={moduleById(settingsModuleId)}
              page={currentSettingsPage}
              language={language}
              notify={notify}
              community={community}
              onUpdateCommunity={updateCommunity}
              modules={modules}
              onUpdateModule={(patch) => void updateModules(patch)}
              onNavigate={pushSettingsPage}
              onBack={popSettingsPage}
              backLabelOverride={subpageBackLabel}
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
          {viewReady && settingsOpen && isGlobalPage(currentSettingsPage) ? (
            <GlobalView
              language={language}
              notify={notify}
              page={currentSettingsPage}
              onNavigate={pushSettingsPage}
              onBack={popSettingsPage}
              contextModule={contextModule}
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

      {showDock ? (
        <div className="floating-dock-wrap">
          <nav
            className="floating-dock tone-glass-floating"
            data-tone-glass-radius="pill"
            aria-label={t.primaryNavigation}
          >
            {groups.map((group) => {
              const isActive = !settingsOpen && activeGroup === group.id;
              return (
                <button
                  key={group.id}
                  type="button"
                  className={`dock-item tone-focus tone-pressable${isActive ? ' is-active' : ''}`}
                  data-state={isActive ? 'active' : 'inactive'}
                  aria-current={isActive ? 'page' : undefined}
                  title={group.title}
                  onClick={() => selectGroup(group.id)}
                >
                  <AppIcon name={groupIcon(group.id)} size={15} />
                  <span>{group.label}</span>
                  {group.id === 'noise' && !isActive && pageCount ? (
                    <span className="nav-badge tone-tabular" aria-hidden="true">
                      {Math.min(pageCount, 99)}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>
      ) : null}

      <ToastHost />
    </main>
  );
}
