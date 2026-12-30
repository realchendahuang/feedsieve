import { syncCommunitySnapshot } from '@feedsieve/community-lists';
import { profileBaseline, type ProfileBaseline } from '@feedsieve/metrics';
import { handleAiCheckMessage } from '../src/lib/ai-check/client';
import {
  createBaselineCache,
  createModuleGate,
  createMuteSlotCoordinator,
  MUTE_REFUND_MESSAGE,
  MUTE_RESERVE_MESSAGE,
  MUTE_WAIT_SLOT_MESSAGE,
} from '../src/lib/background/sw-helpers';
import {
  BOOKMARK_UPDATED_MESSAGE,
  createBookmarkWorker,
} from '../src/lib/bookmarks/bookmark-ingest';
import { upgradeBlockedCategories } from '../src/lib/community/category-upgrade';
import {
  COMMUNITY_API_BASE,
  COMMUNITY_SYNC_SOURCES,
  getCommunityKillSwitch,
  snapshotStore,
  type OfficialPauseState,
} from '../src/lib/community/community-store';
import { getCommunitySettings } from '../src/lib/community/community-store';
import { createCommunityWorker } from '../src/lib/community/community-worker';
import { flushContributions } from '../src/lib/community/contribute';
import { getSelfHandle } from '../src/lib/community/following-allowlist';
import { createRuleHitUplink, RULE_HIT_MESSAGE } from '../src/lib/community/rule-hit-uplink';
import { flushTrainingSamples } from '../src/lib/community/training-samples';
import {
  createInteractionMemory,
  INTERACTION_CLEAR_MESSAGE,
  INTERACTION_GET_MESSAGE,
  INTERACTION_UPDATED_MESSAGE,
} from '../src/lib/crm/interaction-memory';
import { syncKeywordPackCatalog } from '../src/lib/detection/keyword-packs';
import { loadCrmReplyLookup } from '../src/lib/insight/crm-reply-context';
import { createHotUplink } from '../src/lib/insight/hot-uplink';
import { PROFILE_BASELINES_MESSAGE } from '../src/lib/insight/insight-sync';
import { createProfileCatalog, PROFILE_UPDATED_MESSAGE } from '../src/lib/insight/profile-catalog';
import {
  summarizeCreatorListItem,
  summarizeProfile,
  type CreatorListItem,
} from '../src/lib/insight/profile-summary';
import { createProfileSync } from '../src/lib/insight/profile-sync';
import { INSIGHT_READ_MESSAGE, INSIGHT_SEEN_MESSAGE } from '../src/lib/insight/read-tracker';
import {
  createSharedInsight,
  INSIGHT_HISTORIES_MESSAGE,
  INSIGHT_OBSERVE_MESSAGE,
  INSIGHT_UPDATED_MESSAGE,
} from '../src/lib/insight/shared-insight';
import { isHotSort } from '../src/lib/insight/tweet-stats';
import { getMuteSettings } from '../src/lib/mute/mute-store';
import { refreshSubscribedPacks } from '../src/lib/packs/pack-subscriptions';
import { wrapMessageListener } from '../src/lib/platform/extension-browser';
import { handleMediaDownloadMessage } from '../src/lib/platform/media-download-bridge';
import { PANEL_VIEW_REQUEST_KEY } from '../src/lib/platform/panel-route';
import { openProfilePanel, profileHandleFromUrl } from '../src/lib/platform/profile-panel';
import { registerRuntimeDataWorker } from '../src/lib/platform/runtime-data';
import { getChromeSidePanel } from '../src/lib/platform/sidepanel';
import { createCaptureTabHandler } from '../src/lib/screenshot/bridge';
import {
  getModuleSettings,
  subscribeModuleSettings,
  type ModuleSettings,
} from '../src/lib/settings/module-settings';

function sync(force: boolean) {
  return syncCommunitySnapshot({
    sources: COMMUNITY_SYNC_SOURCES,
    fetchImpl: (url) => fetch(url),
    store: snapshotStore,
    force,
  });
}

function syncKeywordPacks(force: boolean) {
  return syncKeywordPackCatalog({ force });
}

function flushContributionsWithUpgrade(): Promise<void> {
  return upgradeBlockedCategories()
    .catch(() => 0)
    .then(() => flushContributions());
}

export default defineBackground(() => {
  registerRuntimeDataWorker();
  const handleTweetShotCaptureTab = createCaptureTabHandler();
  const communityWorker = createCommunityWorker();
  communityWorker.register();
  // 本地活体书签与串推库（IndexedDB）：100% 纯本地被动存储，零额外请求、零上传
  const bookmarkWorker = createBookmarkWorker({
    broadcast: (detail) => {
      void browser.runtime.sendMessage({ type: BOOKMARK_UPDATED_MESSAGE, ...detail }).catch(() => {
        // 没有打开的弹窗 / 侧边栏
      });
    },
  });

  // 模块总开关：冷启动时先 await 真实存储值再处理首批消息，避免按默认全开误放行；
  // 热路径（loaded === true）同步读取，避免破坏 sidePanel.open 的用户手势。
  const moduleGate = createModuleGate({
    load: getModuleSettings,
    subscribe: subscribeModuleSettings,
  });
  const withModules = <T>(fn: (modules: ModuleSettings) => T | Promise<T>): Promise<T> => {
    if (!moduleGate.isReady()) return moduleGate.ensure().then(fn);
    const result = fn(moduleGate.getCached());
    return result instanceof Promise ? result : Promise.resolve(result);
  };
  const muteCoordinator = createMuteSlotCoordinator({
    storage: {
      get: (key) => browser.storage.local.get(key),
      set: (items) => browser.storage.local.set(items),
    },
    isConsented: async () => (await getMuteSettings()).consented,
  });

  // 热帖：所有 X 标签页的观测在这里合并，存在 storage.session（浏览器关闭即清空、不上传）。
  // 有新数据时广播一次，开着的弹窗 / 侧边栏自己重新取，不需要用户手动刷新。
  const sharedInsight = createSharedInsight({
    storage: {
      get: (key) => browser.storage.session.get(key),
      set: (items) => browser.storage.session.set(items),
    },
    broadcast: () => {
      void browser.runtime.sendMessage({ type: INSIGHT_UPDATED_MESSAGE }).catch(() => {
        // 没有打开的弹窗 / 侧边栏：没人接收是正常的
      });
    },
  });
  // 已建档博主的常态基线与目录行内存缓存：medianViews 镜像到 storage.session，SW 休眠重启后仍可用于热榜离群倍数
  const PROFILE_CACHE_MAX = 500;
  const baselineCache = createBaselineCache({
    storage: {
      get: (key) => browser.storage.session.get(key),
      set: (items) => browser.storage.session.set(items),
    },
    maxEntries: PROFILE_CACHE_MAX,
  });
  void baselineCache.ensureWarmed();
  const profileListCache = new Map<string, CreatorListItem>();
  function setBoundedCache<V>(cache: Map<string, V>, key: string, value: V): void {
    cache.delete(key);
    cache.set(key, value);
    if (cache.size > PROFILE_CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
  }
  // 主页洞察：打开过的博主主页各建一份本地帖子库（storage.local），和服务端的众包帖子库双向增量同步
  const profileCatalog = createProfileCatalog({
    storage: {
      get: (keys) => browser.storage.local.get(keys),
      set: (items) => browser.storage.local.set(items),
      remove: (keys) => browser.storage.local.remove(keys),
    },
    broadcast: (handles) => {
      for (const h of handles) {
        baselineCache.invalidate(h);
        profileListCache.delete(h);
      }
      void browser.runtime.sendMessage({ type: PROFILE_UPDATED_MESSAGE, handles }).catch(() => {
        // 没有打开的弹窗 / 侧边栏
      });
    },
  });
  // 被动互动记忆：只消费 X 已返回的回复字段（按当前登录账号严格分桶），仅存本机绝不上传
  const interactionMemory = createInteractionMemory({
    storage: {
      get: (keys) => browser.storage.local.get(keys),
      set: (items) => browser.storage.local.set(items),
      remove: (keys) => browser.storage.local.remove(keys),
    },
    getSelfHandle: () => getSelfHandle(),
    broadcast: (selfHandle, handles) => {
      void browser.runtime
        .sendMessage({ type: INTERACTION_UPDATED_MESSAGE, selfHandle, handles })
        .catch(() => {
          // 没有打开的弹窗 / 侧边栏 / 标签页监听
        });
    },
  });

  // 全站热榜上报：只用 X 已经返回的数据，直接从后台发往福滤娃服务器，不经过 x.com 页面
  const hotUplink = createHotUplink({
    isAllowed: async () => {
      const settings = await getCommunitySettings();
      return settings.autoContribute && settings.hotContribute;
    },
    getSelfHandle: () => getSelfHandle(),
    velocityOf: (postId) => sharedInsight.velocityOf(postId),
    post: (body) =>
      fetch(`${COMMUNITY_API_BASE}/v1/observations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        credentials: 'omit',
        signal: AbortSignal.timeout(15_000),
      }),
    storage: {
      get: (key) => browser.storage.local.get(key),
      set: (items) => browser.storage.local.set(items),
    },
    stateStorage: {
      get: (key) => browser.storage.session.get(key),
      set: (items) => browser.storage.session.set(items),
    },
  });
  // 规则命中：所有标签页的黄框命中在这里合并，按节奏匿名上报（不是票，见 rule-hit-uplink.ts）
  const ruleHitUplink = createRuleHitUplink({
    isAllowed: async () => {
      const settings = await getCommunitySettings();
      return settings.autoContribute && settings.hitContribute;
    },
    post: (body) =>
      fetch(`${COMMUNITY_API_BASE}/v1/rule-hits`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        credentials: 'omit',
        signal: AbortSignal.timeout(15_000),
      }),
    storage: {
      get: (key) => browser.storage.local.get(key),
      set: (items) => browser.storage.local.set(items),
    },
    stateStorage: {
      get: (key) => browser.storage.session.get(key),
      set: (items) => browser.storage.session.set(items),
    },
  });
  // 主页洞察众包：一个人看过的博主帖子，其他人打开同一个主页直接拿到（见 profile-sync.ts）。
  // 「仅本地运行」时不拉也不报
  const profileSync = createProfileSync({
    catalog: profileCatalog,
    isAllowed: async () => (await getCommunitySettings()).autoContribute,
    getSelfHandle: () => getSelfHandle(),
    post: (body) =>
      fetch(`${COMMUNITY_API_BASE}/v1/profile-observations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        credentials: 'omit',
        signal: AbortSignal.timeout(15_000),
      }),
    fetchProfile: (handle, cursor) =>
      fetch(
        `${COMMUNITY_API_BASE}/v1/profiles/${encodeURIComponent(handle)}${
          cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''
        }`,
        { credentials: 'omit', signal: AbortSignal.timeout(15_000) },
      ),
    storage: {
      get: (key) => browser.storage.local.get(key),
      set: (items) => browser.storage.local.set(items),
    },
    stateStorage: {
      get: (key) => browser.storage.session.get(key),
      set: (items) => browser.storage.session.set(items),
    },
  });
  browser.runtime.onMessage.addListener(
    wrapMessageListener((message: unknown, sender) => {
      // 只接收本扩展自己的内容脚本和页面
      if (sender.id !== browser.runtime.id) return undefined;
      const communityReply = communityWorker.handleMessage(message);
      if (communityReply) return communityReply;
      const bookmarkReply = bookmarkWorker.handleMessage(message);
      if (bookmarkReply) return bookmarkReply;
      const downloadReply = handleMediaDownloadMessage(message, sender);
      if (downloadReply) return downloadReply;
      const captureTabReply = handleTweetShotCaptureTab(message, sender);
      if (captureTabReply) return captureTabReply;
      const msg = message as { type?: string; observations?: unknown; sort?: unknown } | null;
      if (msg?.type === MUTE_RESERVE_MESSAGE) {
        return muteCoordinator.reserve();
      }
      if (msg?.type === MUTE_REFUND_MESSAGE) {
        const date = (message as { date?: unknown }).date;
        if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          return Promise.resolve({ ok: false });
        }
        return muteCoordinator.refund(date).then(() => ({ ok: true }));
      }
      if (msg?.type === MUTE_WAIT_SLOT_MESSAGE) {
        return muteCoordinator.waitSlot();
      }
      if (msg?.type === RULE_HIT_MESSAGE) {
        return withModules((modules) => {
          if (!modules.filter) return { ok: true };
          return ruleHitUplink.observe((msg as { hits?: unknown }).hits).then(() => ({ ok: true }));
        });
      }
      if (msg?.type === INSIGHT_OBSERVE_MESSAGE) {
        return withModules((modules) => {
          // 热帖 / 主页都关掉时不再收观测；只剩其中一个时只跑对应的链路
          if (!modules.hot && !modules.profile) return { recorded: 0 };
          const recorded = modules.hot
            ? sharedInsight.ingest(msg.observations)
            : Promise.resolve(0);
          return recorded.then((count) => {
            if (modules.hot) {
              void hotUplink.observe(msg.observations).catch(() => undefined);
              // 用户在刷 X：顺手看看规则命中是不是到了该上报的时候
              if (modules.filter) void ruleHitUplink.observe([]).catch(() => undefined);
            }
            if (modules.profile) {
              // 先进本机帖子库（打开主页时在这里建档），再拉服务端的、报新的
              void profileCatalog
                .ingest(msg.observations)
                .then(() => profileSync.observe(msg.observations))
                .catch(() => undefined);
              // 仅本机被动沉淀「我 ↔ TA」回复交集，绝不随 profileSync 上传
              void interactionMemory.ingest(msg.observations).catch(() => undefined);
            }
            return { recorded: count };
          });
        });
      }
      const handle = (message as { handle?: unknown }).handle;
      if (msg?.type === 'feedsieve:profile-get') {
        if (typeof handle !== 'string') return null;
        return withModules((modules) => {
          if (!modules.profile) return null;
          // 侧边栏打开时也拉一次（10 分钟内拉过的不重复拉），拉到后经 PROFILE_UPDATED 刷新
          void profileSync.pull(handle.toLowerCase());
          return profileCatalog.get(handle.toLowerCase());
        });
      }
      if (msg?.type === 'feedsieve:profile-summary') {
        if (typeof handle !== 'string') return null;
        return withModules((modules) => {
          if (!modules.profile) return null;
          return profileCatalog
            .get(handle.toLowerCase())
            .then((entry) => (entry ? summarizeProfile(entry, Date.now()) : null));
        });
      }
      if (msg?.type === 'feedsieve:profile-clear') {
        baselineCache.clear();
        profileListCache.clear();
        return profileCatalog.clear().then(() => ({ cleared: true }));
      }
      if (msg?.type === 'feedsieve:profile-list') {
        return withModules((modules) => {
          if (!modules.profile) return [];
          return profileCatalog.listHandles(100).then(async (items) => {
            const now = Date.now();
            const rows = await Promise.all(
              items.map(
                async ({ handle: itemHandle, lastVisitAt }): Promise<CreatorListItem | null> => {
                  const cached = profileListCache.get(itemHandle);
                  if (cached) {
                    return cached.lastVisitAt === lastVisitAt ? cached : { ...cached, lastVisitAt };
                  }
                  const entry = await profileCatalog.get(itemHandle);
                  if (!entry) return null;
                  const row = summarizeCreatorListItem(entry, now, lastVisitAt);
                  setBoundedCache(profileListCache, itemHandle, row);
                  return row;
                },
              ),
            );
            return rows.filter((row): row is CreatorListItem => row !== null);
          });
        });
      }
      if (msg?.type === PROFILE_BASELINES_MESSAGE) {
        const rawHandles = (message as { handles?: unknown }).handles;
        if (!Array.isArray(rawHandles)) return Promise.resolve([]);
        return withModules((modules) => {
          if (!modules.profile) return [];
          const unique = [
            ...new Set(
              rawHandles
                .slice(0, 50)
                .filter((h): h is string => typeof h === 'string' && /^[a-z0-9_]{1,15}$/i.test(h))
                .map((h) => h.toLowerCase()),
            ),
          ];
          return Promise.all(
            unique.map(async (h): Promise<{ handle: string; baseline: ProfileBaseline } | null> => {
              if (baselineCache.has(h)) {
                const cached = baselineCache.get(h);
                return cached ? { handle: h, baseline: cached } : null;
              }
              if (!(await profileCatalog.has(h))) return null;
              const entry = await profileCatalog.get(h);
              const baseline = entry
                ? profileBaseline(Object.values(entry.posts), Date.now())
                : null;
              baselineCache.set(h, baseline);
              return baseline ? { handle: h, baseline } : null;
            }),
          ).then((items) =>
            items.filter(
              (item): item is { handle: string; baseline: ProfileBaseline } => item !== null,
            ),
          );
        });
      }
      if (msg?.type === 'feedsieve:profile-count') {
        return profileCatalog.size();
      }
      if (msg?.type === INTERACTION_GET_MESSAGE) {
        if (typeof handle !== 'string') return Promise.resolve(null);
        const selfOverride = (message as { selfHandle?: unknown }).selfHandle;
        return withModules((modules) => {
          if (!modules.profile) return null;
          return interactionMemory.get(
            handle.toLowerCase(),
            typeof selfOverride === 'string' ? selfOverride : undefined,
          );
        });
      }
      if (msg?.type === INTERACTION_CLEAR_MESSAGE) {
        return interactionMemory.clear().then(() => ({ cleared: true }));
      }
      if (msg?.type === 'feedsieve:open-profile-panel') {
        return withModules((modules) => {
          if (!modules.profile) return { opened: false, via: null };
          // 主页资料卡下的那一行被点击：打开侧边栏并落到「主页」视图。
          // 先发起写入、不等它：await 之后再 open 会丢掉用户手势。侧边栏启动时读它，已开着的侧边栏监听变化
          void browser.storage.session
            .set({ [PANEL_VIEW_REQUEST_KEY]: { view: 'profile', at: Date.now() } })
            .catch(() => undefined);
          // sidePanel.open 要求用户手势；内容脚本转发过来时部分浏览器不认。
          // 打不开就退回独立小窗口；手机上连 windows API 都没有，最后退回标签页，
          // 不能静默失败（见 profile-panel.ts）
          const profileHandle = profileHandleFromUrl(sender.tab?.url);
          return openProfilePanel({
            sidePanel: getChromeSidePanel(),
            windowId: sender.tab?.windowId,
            popupUrl: browser.runtime.getURL(
              `/popup.html?view=profile&panel=1${profileHandle ? `&handle=${encodeURIComponent(profileHandle)}` : ''}`,
            ),
            openWindow: (url) =>
              browser.windows.create({ url, type: 'popup', width: 420, height: 680 }),
            openTab: (url) => browser.tabs.create({ url }),
          });
        });
      }
      if (msg?.type === 'feedsieve:open-studio-panel') {
        const requested = (message as { view?: unknown }).view;
        const targetView =
          requested === 'studioContent' || requested === 'write' ? requested : 'studioOverview';
        return withModules((modules) => {
          if (targetView === 'write' ? !modules.write : !modules.studio) {
            return { opened: false, via: null };
          }
          void browser.storage.session
            .set({ [PANEL_VIEW_REQUEST_KEY]: { view: targetView, at: Date.now() } })
            .catch(() => undefined);
          return openProfilePanel({
            sidePanel: getChromeSidePanel(),
            windowId: sender.tab?.windowId,
            popupUrl: browser.runtime.getURL(`/popup.html?view=${targetView}&panel=1`),
            openWindow: (url) =>
              browser.windows.create({ url, type: 'popup', width: 420, height: 680 }),
            openTab: (url) => browser.tabs.create({ url }),
          });
        });
      }
      if (msg?.type === 'feedsieve:open-tab') {
        // 内容脚本请求新开标签（例如 AI 味检测去回复页，不跳走当前页）。
        // 只允许 x.com 的回复页，避免变成任意 URL 跳板。
        const url = (msg as { url?: unknown }).url;
        if (
          typeof url !== 'string' ||
          !/^https:\/\/x\.com\/[a-z0-9_]+\/with_replies(?:\?[^#]*)?$/i.test(url)
        ) {
          return Promise.resolve({ ok: false });
        }
        return browser.tabs.create({ url, active: true }).then(
          () => ({ ok: true }),
          () => ({ ok: false }),
        );
      }
      if (msg?.type === 'feedsieve:hot-posts') {
        const sort = isHotSort(msg.sort) ? msg.sort : 'heat';
        return withModules((modules) => {
          if (!modules.hot) return [];
          return Promise.all([loadCrmReplyLookup(), baselineCache.ensureWarmed()]).then(
            ([getCrmContext]) =>
              sharedInsight.hotList(sort, {
                getCrmContext,
                getAuthorMedianViews: (authorHandle) => baselineCache.getMedianViews(authorHandle),
              }),
          );
        });
      }
      if (msg?.type === 'feedsieve:hot-brief') {
        return withModules((modules) => (modules.hot ? sharedInsight.brief() : null));
      }
      if (msg?.type === INSIGHT_READ_MESSAGE) {
        return withModules((modules) => {
          if (!modules.hot) return { added: 0 };
          return sharedInsight
            .markRead((message as { postIds?: unknown }).postIds)
            .then((added) => ({ added }));
        });
      }
      if (msg?.type === INSIGHT_SEEN_MESSAGE) {
        return withModules((modules) => {
          if (!modules.hot) return { recorded: 0 };
          return sharedInsight
            .markSeen((message as { posts?: unknown }).posts)
            .then((recorded) => ({ recorded }));
        });
      }
      if (msg?.type === INSIGHT_HISTORIES_MESSAGE) {
        return withModules((modules) => {
          if (!modules.hot) return [];
          return sharedInsight.historiesFor((message as { postIds?: unknown }).postIds);
        });
      }
      if (msg?.type === 'feedsieve:hot-read-ids') {
        return withModules((modules) => (modules.hot ? sharedInsight.readIds() : []));
      }
      // AI 味检测：判定 / 投票转发到福滤娃服务器（见 ai-check/client.ts）
      return handleAiCheckMessage(message);
    }),
  );
  // MV3 service worker 随时可能被回收：这里只做事件入口。
  // 名单/词库同步不做定时 alarm：数据只在 X 页面打开时才被消费，
  // content script 启动、每 15 分钟、回到前台与 popup 打开都会触发同步，
  // 无需浏览器级定时唤醒（也避免 CWS 多解释一个 alarms 权限）。

  /**
   * 官方暂停开关实时检查，带 30s 内存 TTL 与并发合并：批量队列突发（每任务一问）
   * 只产生一次请求；网络失败回退本地验签快照（只会更保守）。
   */
  let officialPauseCheck: { at: number; state: OfficialPauseState } | null = null;
  let officialPauseInflight: Promise<OfficialPauseState> | null = null;
  const OFFICIAL_PAUSE_CHECK_TTL_MS = 30_000;

  async function checkOfficialPauseNow(): Promise<OfficialPauseState> {
    const now = Date.now();
    if (officialPauseCheck && now - officialPauseCheck.at < OFFICIAL_PAUSE_CHECK_TTL_MS) {
      return officialPauseCheck.state;
    }
    if (officialPauseInflight) return officialPauseInflight;
    officialPauseCheck = null;
    officialPauseInflight = (async () => {
      try {
        const res = await fetch(`${COMMUNITY_API_BASE}/v1/kill-switch`, {
          cache: 'no-store',
          signal: AbortSignal.timeout(5_000),
        });
        if (res.ok) {
          const body = (await res.json()) as {
            destructive_actions_disabled?: unknown;
            reason?: string;
            disabled_since?: string;
          };
          const state: OfficialPauseState =
            body?.destructive_actions_disabled === true
              ? {
                  destructive_actions_disabled: true,
                  reason: body.reason,
                  disabled_since: body.disabled_since,
                }
              : { destructive_actions_disabled: false };
          officialPauseCheck = { at: Date.now(), state };
          return state;
        }
      } catch {
        // 网络不可达：回退本地快照
      }
      const state: OfficialPauseState = (await getCommunityKillSwitch()) ?? {
        destructive_actions_disabled: false,
      };
      officialPauseCheck = { at: Date.now(), state };
      return state;
    })().finally(() => {
      officialPauseInflight = null;
    });
    return officialPauseInflight;
  }

  browser.runtime.onInstalled.addListener((details) => {
    console.info(`[FeedSieve] installed (${details.reason})`);
    // 安装/更新后立即拉一次社区快照、关键词包与已订阅过滤包（遵循单包 TTL / ETag）。
    void sync(true);
    void syncKeywordPacks(true);
    void refreshSubscribedPacks().catch(() => undefined);
    // 升级后补传历史黑名单/白名单；同步状态会防止重复上传。
    void flushContributionsWithUpgrade();
    void flushTrainingSamples();
    // 默认点击图标打开浮层（popup），支持用户在浮层内一键切换为侧边栏
    const sidePanel = getChromeSidePanel();
    if (sidePanel?.setPanelBehavior) {
      sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
    }
  });

  browser.runtime.onStartup.addListener(() => {
    // 社区名单与关键词包各自控制节流；关键词包当前每 15 分钟可检查一次 manifest。
    void sync(false);
    void syncKeywordPacks(false);
    void refreshSubscribedPacks().catch(() => undefined);
    // 补交上次网络失败时积压的社区贡献
    void flushContributionsWithUpgrade();
    void flushTrainingSamples();
  });

  // 内容脚本启动/每 15 分钟/重新回到前台时请求关键词同步；popup 手动同步带 force。
  browser.runtime.onMessage.addListener(
    wrapMessageListener((message: unknown, sender) => {
      if (sender.id !== browser.runtime.id) return undefined;
      const msg = message as { type?: string; force?: boolean } | null;
      if (msg?.type === 'feedsieve:samples-flush')
        return flushTrainingSamples().then(() => ({ ok: true }));
      if (msg?.type === 'feedsieve:community-sync') {
        void flushTrainingSamples();
        void refreshSubscribedPacks().catch(() => undefined);
        return sync(msg.force === true).then((outcome) => ({
          type: 'feedsieve:community-sync',
          outcome,
        }));
      }
      if (msg?.type === 'feedsieve:keyword-packs-sync') {
        return syncKeywordPacks(msg.force === true).then((outcome) => ({
          type: 'feedsieve:keyword-packs-sync',
          outcome,
        }));
      }
      if (msg?.type === 'feedsieve:official-pause-check') {
        // 破坏性操作前的官方暂停实时门控（popup 打开与 content 执行前都会问）。
        return checkOfficialPauseNow().then((state) => ({
          type: 'feedsieve:official-pause-check',
          paused: state.destructive_actions_disabled,
          reason: state.destructive_actions_disabled ? state.reason : undefined,
          disabledSince: state.destructive_actions_disabled ? state.disabled_since : undefined,
        }));
      }
      if (msg?.type === 'feedsieve:labels-sync') {
        return flushContributionsWithUpgrade().then(() => ({
          type: 'feedsieve:labels-sync',
          ok: true,
        }));
      }
      return undefined;
    }),
  );
});
