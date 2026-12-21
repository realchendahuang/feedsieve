import { outlierMultiple } from '@feedsieve/metrics';
import { noteTimelineHealth, profileFromPath, tweetSelectors } from '@feedsieve/x-adapter';
import { createAiCheckCore } from '../src/lib/ai-check/ai-check-core';
import { BOOKMARK_INGEST_MESSAGE } from '../src/lib/bookmarks/bookmark-ingest';
import { subscribeCommunity } from '../src/lib/community/community-settings';
import { createFollowingSync } from '../src/lib/community/following-sync';
import { createRuleHitQueue, RULE_HIT_MESSAGE } from '../src/lib/community/rule-hit-uplink';
import { getUserIds } from '../src/lib/community/user-ids';
import type { createArticleHelper } from '../src/lib/compose/article-editor';
import { createComposePreFlight } from '../src/lib/compose/compose-preflight';
import { createComposeSchedule } from '../src/lib/compose/compose-schedule';
import { getScheduleSettings, subscribeScheduleSettings } from '../src/lib/compose/schedule-store';
import {
  clearProfileOriginChip,
  ensureProfileOriginChip,
  loadAccountOriginCache,
} from '../src/lib/content/account-origin';
import { createAuthorNotes, createLazyNoteEditor } from '../src/lib/content/author-notes';
import { createBadges } from '../src/lib/content/badges';
import { createBlockOne } from '../src/lib/content/block-core';
import { createBlockQueueRunner } from '../src/lib/content/block-queue';
import { createBlockedFold } from '../src/lib/content/blocked-fold';
import { createCleanUi } from '../src/lib/content/clean-ui';
import { createCustomFilterRunner } from '../src/lib/content/custom-filter-runner';
import { createGraphqlQueryBridge } from '../src/lib/content/graphql-query-store';
import { createInlineTranslateController } from '../src/lib/content/inline-translate';
import { loadLazyModule } from '../src/lib/content/lazy-chunk';
import { createManualActions } from '../src/lib/content/manual-actions';
import { createMediaDownloadController } from '../src/lib/content/media-download';
import { registerContentMessageHandlers } from '../src/lib/content/messages';
import { registerMuteMessageHandlers } from '../src/lib/content/mute-messages';
import { createContentState, MARK_ATTRIBUTE } from '../src/lib/content/page-state';
import { createPageTicker } from '../src/lib/content/page-ticker';
import { createProfileCrm } from '../src/lib/content/profile-crm';
import { createProfileFill, PROFILE_FILL_UPDATED_MESSAGE } from '../src/lib/content/profile-fill';
import { createScan } from '../src/lib/content/scan';
import { createSearchAssistTrigger } from '../src/lib/content/search-assist-trigger';
import { createStateSync } from '../src/lib/content/state-sync';
import { ensureStyles, unwatchPageTheme } from '../src/lib/content/styles';
import { createThreadUnrollController } from '../src/lib/content/thread-unroll';
import { detectContentTheme } from '../src/lib/content/tone-tokens';
import { createXhrIngest } from '../src/lib/content/xhr-ingest';
import {
  buildAccountNoteIndex,
  getAccountNotesStore,
  reconcileAccountNoteIdentities,
  subscribeAccountNotes,
  type AccountNoteIndex,
} from '../src/lib/crm/account-notes';
import {
  DEFAULT_CRM_SETTINGS,
  getCrmSettings,
  subscribeCrmSettings,
  type CrmSettings,
} from '../src/lib/crm/crm-settings';
import { INTERACTION_GET_MESSAGE, INTERACTION_MEMORY_KEY } from '../src/lib/crm/interaction-memory';
import {
  KEYWORD_PACK_SYNC_MAX_AGE_MS,
  subscribeKeywordPackCatalog,
} from '../src/lib/detection/keyword-packs';
import { createKeywordHeuristics, subscribeKeywordRules } from '../src/lib/detection/keyword-rules';
import { PageScanController, type ScanCallbacks } from '../src/lib/detection/page-scan-controller';
import { createInsightDecorations } from '../src/lib/insight/decorations';
import {
  getInsightBadgesEnabled,
  getProfileLineEnabled,
  getTimelineViewsEnabled,
  subscribeInsightBadges,
  subscribeProfileLineEnabled,
  subscribeTimelineViews,
} from '../src/lib/insight/insight-settings';
import {
  createHistorySync,
  createKnownBaselines,
  PROFILE_BASELINES_MESSAGE,
} from '../src/lib/insight/insight-sync';
import {
  createLazyPostInsight,
  type PostInsightMultiple,
  type PostInsightSnapshot,
} from '../src/lib/insight/post-insight-loader';
import { PROFILE_UPDATED_MESSAGE } from '../src/lib/insight/profile-catalog';
import { createProfileInsight } from '../src/lib/insight/profile-insight';
import {
  createReadTracker,
  INSIGHT_READ_MESSAGE,
  INSIGHT_SEEN_MESSAGE,
} from '../src/lib/insight/read-tracker';
import {
  createShareMenu,
  SHARE_MENU_ICONS,
  type ShareMenuExtraItem,
} from '../src/lib/insight/share-menu';
import {
  DEFAULT_SHARE_SETTINGS,
  getShareSettings,
  subscribeShareSettings,
  type ShareSettings,
} from '../src/lib/insight/share-settings';
import {
  createInsightUplink,
  INSIGHT_HISTORIES_MESSAGE,
  INSIGHT_OBSERVE_MESSAGE,
} from '../src/lib/insight/shared-insight';
import { previewHostOf } from '../src/lib/insight/tweet-link';
import { createTweetStatsStore } from '../src/lib/insight/tweet-stats';
import { getUiLanguage, subscribeUiLanguage } from '../src/lib/platform/i18n';
import {
  LINK_CLEAN_CONFIG_EVENT,
  LINK_CLEAN_READY_EVENT,
} from '../src/lib/platform/link-clean-bridge';
import { cancelPendingHides, HIDDEN_TWEET_CELL_ATTRIBUTE } from '../src/lib/platform/remove-tweets';
import {
  getPersistentBlockQueue,
  setPersistentBlockQueue,
} from '../src/lib/queue/block-queue-store';
import { createQueueSupervisor, QUEUE_HEARTBEAT_KEY } from '../src/lib/queue/queue-supervisor';
import {
  DEFAULT_MODULE_SETTINGS,
  getModuleSettings,
  subscribeModuleSettings,
  type ModuleSettings,
} from '../src/lib/settings/module-settings';
import {
  getSearchAssistEnabled,
  getSearchSidebarChannelsEnabled,
  subscribeSearchAssistEnabled,
  subscribeSearchSidebarChannelsEnabled,
} from '../src/lib/settings/search-assist';
import {
  DEFAULT_UI_SETTINGS,
  getUiSettings,
  subscribeUiSettings,
  type UiSettings,
} from '../src/lib/settings/ui-settings';
import { createStudioGuideUi } from '../src/lib/studio/studio-guide-ui';
import { createStudioIngest } from '../src/lib/studio/studio-ingest';
import { createStudioPageEnhance } from '../src/lib/studio/studio-page-enhance';
import { createStudioSidebarCard } from '../src/lib/studio/studio-sidebar-card';
import {
  DEFAULT_STUDIO_SETTINGS,
  getStudioData,
  getStudioSettings,
  subscribeStudioSettings,
  type StudioSettings,
} from '../src/lib/studio/studio-store';

/**
 * Phase 1 content script：黄框标注（带理由）。一键拉黑 = 当前页面全部黄框账号。
 *
 * - ISOLATED world（冻结决策）
 * - 标注绝不改动页面内容显示，也不破坏 X 布局。
 *   借鉴成熟方案（PureTwitter / TBWL）：
 *   1. 黄圈打在 article 的外层 cellInnerDiv 上 —— 纯 border，无背景色；
 *      绝不往 article（CSS grid 容器）里塞元素。
 *   2. 理由徽章作为 cellInnerDiv 的块级子元素排在推文下方，不覆盖任何内容。
 * - MutationObserver 只发现候选节点，WeakSet 去重，debounce 批量扫描
 * - XHR 桥（xhr-bridge.content.ts，MAIN world）通过 CustomEvent 送来
 *   GraphQL 权威数据：在这里缓存 rest_id（拉黑 API 必需）与 bio（检测增强）。
 * - 页面黄框集合 pageMarked 是会话内内存态：拉黑成功即移除，
 *   页面刷新后重新扫描重建（不需要跨页面持久化）。
 *
 * 本文件只做装配（状态 / 控制器 / 各模块的创建与接线）；实现分布在
 * src/lib/content/ 各内聚模块（page-state / scan / badges / manual-actions /
 * block-core / blocked-fold / block-queue / state-sync / xhr-ingest / messages / styles）。
 */
function runSafe(fn: () => void): void {
  try {
    fn();
  } catch {
    // 单个增强模块异常不得阻塞其余模块与属地徽章更新
  }
}

export default defineContentScript({
  matches: ['https://x.com/*'],
  main(ctx) {
    // 扩展更新 / 重载后，已打开的 X 页面里这一份脚本不会被浏览器停掉，但扩展 API 全部失效
    // （调用即抛 Extension context invalidated）。这里的定时器和监听都走 ctx：每次触发先查
    // 上下文，失效后 onInvalidated 停掉扫描、定时器并清掉页面上的装饰，页面回到原样，
    // 刷新后由新版本接手。发消息统一走 send，失效后直接返回空，不再抛错。
    const send = (message: unknown): Promise<unknown> =>
      ctx.isValid ? browser.runtime.sendMessage(message) : Promise.resolve(undefined);
    const disposers: Array<() => void> = [];
    const track = (disposer: () => void): void => {
      disposers.push(disposer);
    };
    const state = createContentState({ send });
    // 模块总开关（默认全开，设置页可关）：hot / profile / write / aiCheck / filter / shareMenu
    let modules: ModuleSettings = DEFAULT_MODULE_SETTINGS;
    // 扫描调度 / 节点索引 / revision 快照 / MutationObserver 全部收敛到 PageScanController；
    // 检测与标注通过 callbacks 注入。scanOne / flushPendingBadges 依赖 controller，
    // 先以占位绑定创建，模块装配完成后再回填（回调只在 observe / fullRescan 之后
    // 触发，回填必然先行完成）。
    const scanWiring: {
      processOne: ScanCallbacks['processOne'];
      flushBadges: ScanCallbacks['flushBadges'];
      scanDone: NonNullable<ScanCallbacks['scanDone']>;
      rebuildForEnrichment: (handles: ReadonlySet<string>) => void;
    } = {
      processOne: () => {},
      flushBadges: () => {},
      scanDone: () => {},
      rebuildForEnrichment: () => {},
    };
    const controller = new PageScanController({
      processOne: (article, context, pendingBadges) => {
        scanWiring.processOne(article, context, pendingBadges);
      },
      flushBadges: (pendingBadges) => {
        scanWiring.flushBadges(pendingBadges);
      },
      scanDone: (scanned) => {
        scanWiring.scanDone(scanned);
      },
      noteHealth: (ok, reason) => {
        noteTimelineHealth(ok, reason);
      },
    });
    const fold = createBlockedFold(controller);
    const { blockOne } = createBlockOne(state);
    const manual = createManualActions({ state, blockOne, fold });
    const badges = createBadges({ state, runBlockNow: manual.runBlockNow });
    // 流速 / 量级：GraphQL 指标进本标签页内存，装饰时间线（不上传）
    const insightStore = createTweetStatsStore();
    // 热帖「隐藏已读」：在 X 上停留看过的帖子、打开过的详情页，记成已读（只在本地）
    const readTracker = createReadTracker({
      send: (postIds) => send({ type: INSIGHT_READ_MESSAGE, postIds }),
      sendSeen: (posts) => send({ type: INSIGHT_SEEN_MESSAGE, posts }),
    });
    // 主页洞察：资料卡下一行概况，主人自己的帖子显示倍数（数据来自后台的本地帖子库）
    // 人气行单独开关（默认关闭），关掉「流速与量级」也不影响它
    let profileLineEnabled = false;
    const profileInsight = createProfileInsight({
      getLanguage: () => state.uiLanguage,
      isEnabled: () => modules.profile && profileLineEnabled,
      request: (handle) => send({ type: 'feedsieve:profile-summary', handle }),
      openPanel: () => {
        void send({ type: 'feedsieve:open-profile-panel' }).catch(() => {});
      },
      onBaselineChange: () => insight.scheduleRefresh(),
    });
    // 本地私密备注与关系记忆：仅存本机，按需懒加载编辑浮层 chunks/lazy-note-editor.js
    let noteIndex: AccountNoteIndex = buildAccountNoteIndex({ notes: {}, tags: {} });
    let crmSettings: CrmSettings = { ...DEFAULT_CRM_SETTINGS };
    const userIdMap = new Map<string, string>();
    const lazyNoteEditor = createLazyNoteEditor({
      getLanguage: () => state.uiLanguage,
      loadFactory: () => loadLazyModule('lazy-note-editor.js'),
    });
    const openNoteEditor = (request: Parameters<typeof lazyNoteEditor.open>[0]): void => {
      if (contentInvalidated) return;
      void lazyNoteEditor.open(request).catch((error) => {
        console.error('[FeedSieve] 备注编辑器加载失败:', error);
      });
    };
    const profileCrm = createProfileCrm({
      getLanguage: () => state.uiLanguage,
      isEnabled: () => modules.profile && crmSettings.profileCrmBar,
      getSelfHandle: () => state.selfHandle ?? null,
      getNoteIndex: () => noteIndex,
      getUserId: (handle) => userIdMap.get(handle),
      requestInteraction: (handle) => send({ type: INTERACTION_GET_MESSAGE, handle }),
      onEditRequest: openNoteEditor,
    });
    const authorNotes = createAuthorNotes({
      getLanguage: () => state.uiLanguage,
      isModuleEnabled: () => modules.profile,
      getNoteIndex: () => noteIndex,
      getInteraction: (handle) => profileCrm.getInteraction(handle),
      getUserId: (handle) => userIdMap.get(handle),
      onEditRequest: openNoteEditor,
    });
    authorNotes.listenHover();
    // 跨标签页实测观测轨迹复用 + 已建档博主常态基线查询（均只问后台本地库，零额外 X 请求）
    const knownBaselines = createKnownBaselines({
      request: (handles) => send({ type: PROFILE_BASELINES_MESSAGE, handles }),
    });
    const buildPostInsightSnapshot = (postId: string): PostInsightSnapshot | null => {
      const at = Date.now();
      const post = insightStore.insight(postId, at);
      if (!post) return null;
      const handle = post.handle.toLowerCase();
      const author = insightStore.author(handle);
      let multiple: PostInsightMultiple | null = null;
      if (post.kind !== 'reply') {
        const profile = profileInsight.baseline();
        const baseline =
          profile && profile.handle === handle ? profile.baseline : knownBaselines.get(handle);
        if (baseline) {
          const calc = outlierMultiple(
            { ...post, ...(post.observedAt !== undefined ? { updatedAt: post.observedAt } : {}) },
            baseline,
            at,
          );
          if (calc) {
            multiple = {
              value: calc.value,
              estimated: calc.estimated,
              medianViews: baseline.medianViews,
              sample: baseline.sample,
            };
          }
        }
      }
      const selfHandle = state.selfHandle?.toLowerCase();
      return {
        insight: post,
        ...(author ? { author } : {}),
        multiple,
        isSelf: Boolean(selfHandle && handle === selfHandle),
      };
    };
    const lazyPostInsight = createLazyPostInsight({
      getLanguage: () => state.uiLanguage,
      getSnapshot: buildPostInsightSnapshot,
      getAuthor: (handle) => insightStore.author(handle),
      loadFactory: () => loadLazyModule('lazy-post-insight.js'),
    });
    const insight = createInsightDecorations({
      store: insightStore,
      getLanguage: () => state.uiLanguage,
      getSelfHandle: () => state.selfHandle ?? undefined,
      onArticle: (article) => {
        if (modules.hot) readTracker.watch(article);
      },
      profileBaseline: () => profileInsight.baseline(),
      onOpenPostInsight: (request) => {
        if (contentInvalidated) return;
        void lazyPostInsight.open(request).catch((error) => {
          console.error('[FeedSieve] 单帖数据浮层加载失败:', error);
        });
      },
      onRefreshed: () => lazyPostInsight.refresh(),
    });
    const historySync = createHistorySync({
      store: insightStore,
      request: (postIds) => send({ type: INSIGHT_HISTORIES_MESSAGE, postIds }),
      onMerged: () => insight.scheduleRefresh(),
    });
    // 搜索框高级搜索与右侧栏常驻频道：独立于「阅人」模块（调校 › 通用 控制），
    // 常驻只挂轻触发器与右侧栏频道条，弹窗表单按需从 chunks/lazy-search-assist.js 加载
    let searchAssistEnabled = false;
    let searchSidebarChannelsEnabled = true;
    const searchAssist = createSearchAssistTrigger({
      getLanguage: () => state.uiLanguage,
      isEnabled: () => searchAssistEnabled,
      isSidebarChannelsEnabled: () => searchSidebarChannelsEnabled,
      getPath: () => location.pathname,
      getSearch: () => location.search,
      loadDialog: () => loadLazyModule('lazy-search-assist.js'),
    });
    // 主页洞察由页面巡检驱动（tick），模块关闭时巡检不再调用它
    // AI 味检测：详情页回复上的「AI?」按钮 + 回复页的检测卡（重面板与收集器按需加载）
    const aiCheck = createAiCheckCore({
      getLanguage: () => state.uiLanguage,
      getSelfHandle: () => state.selfHandle,
      isProtected: (handle) => state.allowCache.has(handle) || state.followingCache.has(handle),
      isAllowlisted: (handle) => state.allowCache.has(handle),
      isFollowing: (handle) => state.followingCache.has(handle),
      isEnabled: () => modules.aiCheck,
      send,
      loadRunner: () => loadLazyModule('lazy-ai-check.js'),
    });
    aiCheck.start();
    // 发帖：发帖框「下一个空档」、安排表快捷时间、预排期列表顺带记下（只在本机）
    // 等模块开关读取完成后，仅在 modules.write 开启时才挂载全页观察器与捕获监听
    let modulesReady = false;
    const composeSchedule = createComposeSchedule({
      getLanguage: () => state.uiLanguage,
      getAccount: () => state.selfHandle ?? null,
    });
    // 发帖前确定性 Pre-Flight 算法自检（零问题 0 像素隐藏，零网络请求）
    const composePreFlight = createComposePreFlight({
      getLanguage: () => state.uiLanguage,
      getAccount: () => state.selfHandle ?? null,
    });
    // 文章编辑器：仅在 /compose/articles* 路径按需加载 lazy-article-editor.js
    let articleHelper: ReturnType<typeof createArticleHelper> | null = null;
    let articleHelperPromise: Promise<void> | null = null;
    let articleHelperEnabled = true;
    let contentInvalidated = false;
    const syncArticleHelper = (): void => {
      if (contentInvalidated || !modules.write || !articleHelperEnabled) {
        articleHelper?.setEnabled(false);
        return;
      }
      if (articleHelper) {
        articleHelper.start();
        articleHelper.setEnabled(true);
        articleHelper.tick();
        return;
      }
      if (!location.pathname.startsWith('/compose/articles') || articleHelperPromise) return;
      articleHelperPromise = loadLazyModule<typeof createArticleHelper>('lazy-article-editor.js')
        .then((factory) => {
          if (contentInvalidated) return;
          articleHelper = factory({ getLanguage: () => state.uiLanguage });
          articleHelper.start();
          articleHelper.setEnabled(modules.write && articleHelperEnabled);
        })
        .catch((error) => {
          articleHelperPromise = null;
          console.error('[FeedSieve] 文章编辑器增强加载失败:', error);
        });
    };
    const applyArticleHelper = (): void => {
      if (!modulesReady) return;
      syncArticleHelper();
    };
    void getScheduleSettings().then((settings) => {
      if (contentInvalidated) return;
      articleHelperEnabled = settings.articleHelper;
      applyArticleHelper();
    });
    track(
      subscribeScheduleSettings((settings) => {
        if (contentInvalidated) return;
        articleHelperEnabled = settings.articleHelper;
        applyArticleHelper();
      }),
    );
    if (modules.hot) readTracker.visit(location.pathname);
    // SPA 路由切换：上一条路由的黄框账本必须作废，否则「一键拉黑本页」会把
    // 首页刷过、已经不在屏幕上的账号一起提交。清空后重扫当前 DOM 重建。
    const resetPageLedger = (): void => {
      manual.closeDialog();
      lazyPostInsight.close();
      lazyNoteEditor.close();
      authorNotes.hideHover();
      insight.hideHover();
      shareMenu.closeCard();
      if (state.pageMarked.size === 0) return;
      state.pageMarked.clear();
      state.notifyPageMarkedChanged();
      controller.reset();
    };
    // 全页统一巡检：地址轮询、AI 味面板巡检、主页洞察那一行、文章编辑器挂载检测
    // 共用一只每秒定时器；页面隐藏时整个停掉，切回来立即补一次（page-ticker.ts）。
    const ticker = createPageTicker();
    // X 是单页应用：地址变化没有事件，借巡检与 popstate/hashchange 共用同一处理函数
    let lastPath = location.pathname;
    const handleRouteChange = (pathname: string): void => {
      lastPath = pathname;
      if (modules.hot) readTracker.visit(pathname);
      resetPageLedger();
      studioIngest.onNavigate();
      studioPageEnhance.tick();
      studioSidebarCard.tick();
      studioGuideUi.tick();
      controller.fullRescan();
    };
    ticker.add(() => {
      if (location.pathname === lastPath) return;
      handleRouteChange(location.pathname);
    });
    ticker.add(() => {
      if (modules.aiCheck) aiCheck.tick();
    });
    ticker.add(() => {
      if (modules.profile) {
        profileInsight.tick();
        profileCrm.tick();
      }
    });
    ticker.add(() => {
      searchAssist.tick();
    });
    ticker.add(() => {
      if (modulesReady && modules.write) syncArticleHelper();
    });
    ticker.start();
    // 规则命中：本页去重、攒 5 秒交给后台，后台按节奏匿名上报（见 rule-hit-uplink.ts）
    const ruleHits = createRuleHitQueue({
      send: (hits) => send({ type: RULE_HIT_MESSAGE, hits }),
    });
    const scan = createScan({
      state,
      controller,
      fold,
      badges,
      manual,
      insight,
      authorNotes,
      authorFacts: (handle) => {
        const facts = insightStore.author(handle);
        if (!facts) return undefined;
        return {
          ...(facts.followers !== undefined ? { followers: facts.followers } : {}),
          ...(facts.followingCount !== undefined ? { following: facts.followingCount } : {}),
          ...(facts.tweets !== undefined ? { tweets: facts.tweets } : {}),
          ...(facts.createdAt !== undefined ? { createdAt: facts.createdAt } : {}),
        };
      },
      onRuleHit: (hit) => ruleHits.push(hit),
      isFilterEnabled: () => modules.filter,
    });
    let shareSettings: ShareSettings = DEFAULT_SHARE_SETTINGS;
    const pushLinkCleanConfig = (forceOff = false): void => {
      const mode = !forceOff && modules.shareMenu ? shareSettings.nativeLinkClean : 'off';
      const previewHost = mode === 'preview' ? previewHostOf(shareSettings.previewProvider) : null;
      document.dispatchEvent(
        new CustomEvent(LINK_CLEAN_CONFIG_EVENT, {
          detail: JSON.stringify({ mode, previewHost }),
        }),
      );
    };
    let uiSettings: UiSettings = DEFAULT_UI_SETTINGS;
    // 媒体下载 / 串推阅读 / 端侧翻译：默认关闭隐藏；开启后统一收进分享菜单，绝不往推文底部操作栏塞按钮
    const mediaDownload = createMediaDownloadController({
      isEnabled: () => uiSettings.actionMediaDownload,
      getLanguage: () => state.uiLanguage,
    });
    const threadUnroll = createThreadUnrollController({
      isEnabled: () => uiSettings.actionThreadUnroll,
      getLanguage: () => state.uiLanguage,
    });
    const inlineTranslate = createInlineTranslateController({
      isEnabled: () => uiSettings.actionInlineTranslate,
      getLanguage: () => state.uiLanguage,
    });
    const applyPostActionSettings = (next: UiSettings): void => {
      uiSettings = next;
      mediaDownload.setEnabled(next.actionMediaDownload);
      threadUnroll.setEnabled(next.actionThreadUnroll);
      inlineTranslate.setEnabled(next.actionInlineTranslate);
    };
    void getUiSettings()
      .then((next) => {
        if (!contentInvalidated) applyPostActionSettings(next);
      })
      .catch(() => {
        if (!contentInvalidated) applyPostActionSettings(DEFAULT_UI_SETTINGS);
      });
    track(
      subscribeUiSettings((next) => {
        if (!contentInvalidated) applyPostActionSettings(next);
      }),
    );
    const shareMenu = createShareMenu({
      getLanguage: () => state.uiLanguage,
      isEnabled: () => modules.shareMenu,
      getPreviewProvider: () => shareSettings.previewProvider,
      getTweetInsight: (postId) => insightStore.insight(postId, Date.now()),
      isCalmMetrics: () => document.documentElement.hasAttribute('data-fs-clean-metrics'),
      getPageTheme: detectContentTheme,
      loadTweetCard: () => loadLazyModule('lazy-tweet-card.js'),
      getExtraItems: (article) => {
        const el = article as HTMLElement;
        const zh = state.uiLanguage === 'zh';
        const extras: ShareMenuExtraItem[] = [];
        if (uiSettings.actionMediaDownload && mediaDownload.canDownload(el)) {
          extras.push({
            label: zh ? '下载媒体' : 'Download media',
            icon: SHARE_MENU_ICONS.download,
            onSelect: (target, anchor) => {
              void mediaDownload.downloadForArticle(target as HTMLElement, anchor);
            },
          });
        }
        if (uiSettings.actionThreadUnroll) {
          const count = threadUnroll.getThreadCount(el);
          if (count >= 2) {
            extras.push({
              label: zh ? `展开串推（${count} 条）` : `Read thread (${count})`,
              icon: SHARE_MENU_ICONS.unroll,
              onSelect: (target, anchor) => {
                void threadUnroll.openForArticle(target as HTMLElement, anchor);
              },
            });
          }
        }
        if (uiSettings.actionInlineTranslate && inlineTranslate.canTranslate(el)) {
          const showing = inlineTranslate.hasTranslation(el);
          extras.push({
            label: showing ? (zh ? '收起译文' : 'Hide translation') : zh ? '端侧翻译' : 'Translate',
            icon: SHARE_MENU_ICONS.translate,
            onSelect: (target) => {
              void inlineTranslate.translateArticle(target as HTMLElement);
            },
          });
        }
        return extras;
      },
    });
    shareMenu.listen();
    ctx.addEventListener(document, LINK_CLEAN_READY_EVENT, () => {
      pushLinkCleanConfig();
    });
    void getShareSettings()
      .then((next) => {
        if (contentInvalidated) return;
        shareSettings = next;
        pushLinkCleanConfig();
      })
      .catch(() => pushLinkCleanConfig());
    const unsubShareSettings = subscribeShareSettings((next) => {
      if (contentInvalidated) return;
      shareSettings = next;
      pushLinkCleanConfig();
    });
    // 界面净化（过滤 › 过滤设置 › 界面净化）：默认关闭，只改 X 自己的外观；等待 modulesReady 后按 modules.filter 启停
    const cleanUi = createCleanUi();
    // 账号属地本地缓存 + 自定义过滤规则 / 社区过滤包（仅标黄/温和折叠，绝不自动拉黑）
    void loadAccountOriginCache().then(() => {
      if (contentInvalidated) return;
      ensureProfileOriginChip(profileFromPath(location.pathname)?.handle ?? null, state.uiLanguage);
      if (modules.filter) customFilterRunner.scanAll();
    });
    const customFilterRunner = createCustomFilterRunner({
      state,
      insightStore,
      isEnabled: () => modules.filter,
    });
    // 主页补全：用户点工具条图标后才慢慢往下滚，模拟人滑动的节奏。
    // 状态广播给扩展页：面板关掉再打开也能看到进度和「停止」。
    const profileFill = createProfileFill({
      getLanguage: () => state.uiLanguage,
      onStatus: (status) => {
        void send({ type: PROFILE_FILL_UPDATED_MESSAGE, status }).catch(() => {});
      },
    });
    insight.listenHover();
    scanWiring.processOne = scan.scanOne;
    scanWiring.flushBadges = badges.flushPendingBadges;
    // AI 标签 / 折叠 / 入口按整页顺序判断，等这一轮脏节点扫完再画一次，并同步刷新已打开的单帖洞察浮层
    scanWiring.scanDone = () => {
      aiCheck.decorate();
      lazyPostInsight.refresh();
      const articles = [...document.querySelectorAll<HTMLElement>(tweetSelectors.article)];
      runSafe(() => customFilterRunner.scanAll(articles));
      runSafe(() =>
        ensureProfileOriginChip(
          profileFromPath(location.pathname)?.handle ?? null,
          state.uiLanguage,
        ),
      );
    };
    scanWiring.rebuildForEnrichment = scan.rebuildForEnrichment;
    const sync = createStateSync({
      state,
      controller,
      fold,
      send,
      onCommunityEnriched: (handles) => scanWiring.rebuildForEnrichment(handles),
      isFilterEnabled: () => modules.filter,
    });
    // Following 全量同步（分页循环 / draft 原子替换）收敛到 following-sync。
    const followingSync = createFollowingSync();
    // 热帖：本标签页的观测每 2 秒批量交给后台，和其他 X 标签页的合并（见 shared-insight.ts）
    const insightUplink = createInsightUplink({
      send: (observations) => send({ type: INSIGHT_OBSERVE_MESSAGE, observations }),
    });
    // X GraphQL queryId 动态自愈注册表：水合持久化快照 + 防抖落盘 + 跨标签页同步
    const graphqlQueryBridge = createGraphqlQueryBridge();
    void graphqlQueryBridge.start();
    track(() => graphqlQueryBridge.dispose());
    const xhrIngest = createXhrIngest({
      state,
      controller,
      followingSync,
      resetPageDecorationsForHandles: sync.resetPageDecorationsForHandles,
      insightStore,
      insight,
      // 关掉热帖和主页后不再把观测交给后台；AI 模块关闭后也不再喂检测材料
      onInsightObserved: (observation) => {
        if (modules.hot || modules.profile) insightUplink.push(observation);
        if (modules.hot && observation.tweets.length > 0) {
          historySync.observe(observation.tweets.map((tweet) => tweet.postId));
        }
        if (modules.profile) {
          const handles = observation.tweets.map((tweet) => tweet.handle);
          if (state.selfHandle) handles.push(state.selfHandle);
          if (handles.length > 0) knownBaselines.observe(handles);
        }
      },
      onTweets: (tweets) => {
        mediaDownload.recordTweets(tweets);
        customFilterRunner.recordTweets(tweets);
        threadUnroll.recordTweets(tweets);
        inlineTranslate.recordTweetLangs(tweets);
        if (!modules.aiCheck) return;
        aiCheck.ingest(
          tweets.map((tweet) => ({
            postId: tweet.postId,
            handle: tweet.handle,
            text: tweet.snippet,
            inReplyToId: tweet.inReplyToId,
            inReplyToHandle: tweet.inReplyToHandle,
          })),
        );
      },
      onIdentityObserved: (entries) => {
        for (const entry of entries) {
          if (entry.xUserId) userIdMap.set(entry.handle, entry.xUserId);
        }
        if (noteIndex.list.length > 0) {
          void reconcileAccountNoteIdentities(entries, noteIndex).catch(() => undefined);
        }
      },
      onBookmarkEvent: (event) => {
        // 100% 被动写入本机扩展 IndexedDB（零额外请求、零云端上传）
        void send({ type: BOOKMARK_INGEST_MESSAGE, event }).catch(() => undefined);
      },
      onAboutProfiles: () => {
        runSafe(() =>
          ensureProfileOriginChip(
            profileFromPath(location.pathname)?.handle ?? null,
            state.uiLanguage,
          ),
        );
        if (modules.filter) runSafe(() => customFilterRunner.scanAll());
      },
    });
    // 持久队列生命周期（心跳 / resume 双跑防御 / 孤儿降级）收敛到 queue-supervisor：
    // 状态机纯函数可单测，这里只注入存储适配与真实执行体。supervisor 与 runner
    // 互相引用（runQueue / runExecutor），经函数提升的端口解耦构造顺序。
    function runQueue(): void {
      void queueSupervisor.run();
    }
    const queueRunner = createBlockQueueRunner({ state, blockOne, fold, runQueue });
    const queueSupervisor = createQueueSupervisor({
      load: getPersistentBlockQueue,
      save: (session) => setPersistentBlockQueue(session),
      readHeartbeat: async () => {
        const result = await browser.storage.local.get(QUEUE_HEARTBEAT_KEY);
        return result[QUEUE_HEARTBEAT_KEY];
      },
      writeHeartbeat: (at) => {
        void browser.storage.local.set({ [QUEUE_HEARTBEAT_KEY]: at }).catch(() => {
          // 心跳写失败不打断队列
        });
      },
      runExecutor: () => queueRunner.executePersistentQueue(),
      // 心跳随上下文停：旧版本脚本不再写心跳，新版本按心跳过期把它留下的队列判成孤儿暂停
      timers: {
        setInterval: (fn, ms) => ctx.setInterval(fn, ms),
        clearInterval: (handle) => clearInterval(handle),
        setTimeout: (fn, ms) => ctx.setTimeout(fn, ms),
        clearTimeout: (handle) => clearTimeout(handle),
      },
    });

    /** 页面上的标注：黄框、理由徽章、手动标记、流速 / 量级 / 倍数（主页概况行由 profileInsight.stop 清）。 */
    const clearPageDecorations = (): void => {
      manual.closeDialog();
      for (const cell of document.querySelectorAll(`[${MARK_ATTRIBUTE}]`)) {
        cell.removeAttribute(MARK_ATTRIBUTE);
      }
      // 拉黑折叠：延迟定时器要取消，已经藏起来的格子要放出来，
      // 否则停用/重载扩展后这些推文会一直空着，只能刷新页面。
      cancelPendingHides();
      for (const cell of document.querySelectorAll(`[${HIDDEN_TWEET_CELL_ATTRIBUTE}]`)) {
        cell.removeAttribute(HIDDEN_TWEET_CELL_ATTRIBUTE);
      }
      for (const element of document.querySelectorAll(
        '.fs-badge, [data-fs-action], .fs-block-backdrop',
      )) {
        element.remove();
      }
      insight.clearAll();
      authorNotes.clearAll();
      lazyNoteEditor.close();
      lazyPostInsight.close();
    };
    const onInteractionStorageChange = (
      changes: Record<string, { newValue?: unknown }>,
      area: string,
    ): void => {
      if (area !== 'local' || !(INTERACTION_MEMORY_KEY in changes)) return;
      profileCrm.refreshInteractionFor();
    };
    const onRuntimeMessage = (message: unknown): void => {
      const msg = message as { type?: string; handles?: unknown } | null;
      if (msg?.type === PROFILE_UPDATED_MESSAGE && Array.isArray(msg.handles)) {
        const handles = msg.handles.filter((h): h is string => typeof h === 'string');
        if (handles.length > 0) {
          knownBaselines.invalidate(handles);
          if (modules.profile) knownBaselines.observe(handles);
        }
      }
    };
    browser.runtime.onMessage.addListener(onRuntimeMessage);
    browser.storage.onChanged.addListener(onInteractionStorageChange);
    let unsubAccountNotes: (() => void) | null = null;
    let unsubCrmSettings: (() => void) | null = null;
    let studioSettings: StudioSettings = DEFAULT_STUDIO_SETTINGS;
    const studioPageEnhance = createStudioPageEnhance({
      getLanguage: () => state.uiLanguage,
      isEnabled: () => modules.studio && studioSettings.pageEnhancements,
      getData: () => getStudioData(state.selfHandle),
      openStudioPanel: (view) => {
        void send({ type: 'feedsieve:open-studio-panel', view }).catch(() => undefined);
      },
    });
    const studioSidebarCard = createStudioSidebarCard({
      getLanguage: () => state.uiLanguage,
      getSelfHandle: () => state.selfHandle,
      isEnabled: () => modules.studio && studioSettings.homeSidebarCard,
      openStudioPanel: () => {
        void send({ type: 'feedsieve:open-studio-panel', view: 'studioOverview' }).catch(
          () => undefined,
        );
      },
    });
    const studioGuideUi = createStudioGuideUi({
      getLanguage: () => state.uiLanguage,
      getSelfHandle: () => state.selfHandle,
      isEnabled: () => modules.studio,
      openStudioPanel: (view) => {
        void send({ type: 'feedsieve:open-studio-panel', view }).catch(() => undefined);
      },
    });
    const unsubStudioSettings = subscribeStudioSettings((next) => {
      studioSettings = next;
      studioPageEnhance.tick();
      studioSidebarCard.tick();
    });
    const studioIngest = createStudioIngest({
      getSelfHandle: () => state.selfHandle,
      isEnabled: () => modules.studio,
      onUpdated: (updated) => {
        studioPageEnhance.tick(updated);
        studioSidebarCard.tick(updated);
      },
    });
    ctx.onInvalidated(() => {
      contentInvalidated = true;
      for (const dispose of disposers) {
        try {
          dispose();
        } catch {
          // 单个注销失败不阻断其余清理
        }
      }
      disposers.length = 0;
      ticker.stop();
      controller.dispose();
      sync.dispose();
      state.dispose();
      profileInsight.stop();
      profileCrm.stop();
      authorNotes.dispose();
      lazyNoteEditor.dispose();
      lazyPostInsight.dispose();
      historySync.stop();
      knownBaselines.stop();
      unsubAccountNotes?.();
      unsubCrmSettings?.();
      browser.runtime.onMessage.removeListener(onRuntimeMessage);
      browser.storage.onChanged.removeListener(onInteractionStorageChange);
      searchAssist.stop();
      aiCheck.stop();
      unsubShareSettings();
      unsubStudioSettings();
      studioPageEnhance.stop();
      studioSidebarCard.stop();
      studioGuideUi.stop();
      pushLinkCleanConfig(true);
      shareMenu.dispose();
      composeSchedule.stop();
      composePreFlight.stop();
      articleHelper?.stop();
      cleanUi.stop();
      mediaDownload.dispose();
      customFilterRunner.stop();
      threadUnroll.dispose();
      inlineTranslate.dispose();
      clearProfileOriginChip();
      // 扩展被重载/停用后别再继续滚页面
      profileFill.stop();
      insight.dispose();
      unwatchPageTheme();
      clearPageDecorations();
    });

    ensureStyles();
    // 开发时 WXT 重新注入脚本，上一份留下的装饰可能还挂着：先清掉「死标记」再开始扫描，
    // 否则残留装饰和弹窗会各说各话（用户看到的黄框查不到、弹窗显示 0）。
    // 正常首次加载的页面此刻没有任何 FeedSieve 装饰，清理不影响什么。
    clearPageDecorations();
    sync.refreshAllowCache();
    sync.refreshFollowingCache();
    sync.refreshBlockedCache();
    sync.refreshSelfCache();
    void getUserIds()
      .then((ids) => {
        if (contentInvalidated) return;
        for (const [handle, xUserId] of Object.entries(ids)) {
          userIdMap.set(handle, xUserId);
        }
        profileCrm.ensureBar();
        authorNotes.refreshAll();
      })
      .catch(() => undefined);
    void getAccountNotesStore()
      .then((store) => {
        if (contentInvalidated) return;
        noteIndex = buildAccountNoteIndex(store);
        profileCrm.ensureBar();
        authorNotes.refreshAll();
      })
      .catch(() => undefined);
    unsubAccountNotes = subscribeAccountNotes((store) => {
      if (contentInvalidated) return;
      noteIndex = buildAccountNoteIndex(store);
      profileCrm.ensureBar();
      authorNotes.refreshAll();
    });
    const applyCrmSettings = (next: CrmSettings): void => {
      if (contentInvalidated) return;
      crmSettings = next;
      authorNotes.setSettings(next);
      profileCrm.ensureBar();
    };
    void getCrmSettings()
      .then(applyCrmSettings)
      .catch(() => undefined);
    unsubCrmSettings = subscribeCrmSettings(applyCrmSettings);
    void sync
      .refreshCommunity()
      .catch((error) => console.error('[FeedSieve] 社区名单加载失败:', error));
    void sync.refreshKeywordHeuristics();
    void getUiLanguage().then((language) => {
      if (contentInvalidated) return;
      state.uiLanguage = language;
      profileCrm.ensureBar();
      ensureProfileOriginChip(profileFromPath(location.pathname)?.handle ?? null, language);
      customFilterRunner.scanAll();
    });
    track(
      subscribeUiLanguage((language) => {
        if (contentInvalidated) return;
        state.uiLanguage = language;
        sync.resetPageDecorations();
        insight.refreshAll();
        profileInsight.ensureLine();
        profileCrm.ensureBar();
        authorNotes.refreshAll();
        composePreFlight.scan();
        ensureProfileOriginChip(profileFromPath(location.pathname)?.handle ?? null, language);
        customFilterRunner.scanAll();
        controller.fullRescan();
      }),
    );
    // 「流速与量级」「时间线曝光量」各自独立控制；热帖模块关闭时整体不生效
    let badgesEnabled = true;
    let timelineViewsEnabled = true;
    const applyInsightEnabled = (): void => {
      const badgesActive = badgesEnabled && modules.hot;
      const viewsActive = timelineViewsEnabled && modules.hot;
      insight.setEnabled(badgesActive);
      insight.setViewsEnabled(viewsActive);
      if (!badgesActive && !viewsActive) lazyPostInsight.close();
    };
    const setBadgesEnabled = (enabled: boolean): void => {
      if (contentInvalidated) return;
      badgesEnabled = enabled;
      applyInsightEnabled();
    };
    const setTimelineViewsEnabled = (enabled: boolean): void => {
      if (contentInvalidated) return;
      timelineViewsEnabled = enabled;
      applyInsightEnabled();
    };
    void getInsightBadgesEnabled().then(setBadgesEnabled);
    track(subscribeInsightBadges(setBadgesEnabled));
    void getTimelineViewsEnabled().then(setTimelineViewsEnabled);
    track(subscribeTimelineViews(setTimelineViewsEnabled));
    // 「主页人气行」：资料卡下那一行，默认关闭
    const setProfileLineEnabled = (enabled: boolean): void => {
      if (contentInvalidated) return;
      profileLineEnabled = enabled;
      profileInsight.ensureLine();
      profileCrm.ensureBar();
    };
    void getProfileLineEnabled().then(setProfileLineEnabled);
    track(subscribeProfileLineEnabled(setProfileLineEnabled));
    void getSearchAssistEnabled().then((enabled) => {
      if (contentInvalidated) return;
      searchAssistEnabled = enabled;
      searchAssist.tick();
    });
    track(
      subscribeSearchAssistEnabled((enabled) => {
        if (contentInvalidated) return;
        searchAssistEnabled = enabled;
        searchAssist.tick();
      }),
    );
    void getSearchSidebarChannelsEnabled().then((enabled) => {
      if (contentInvalidated) return;
      searchSidebarChannelsEnabled = enabled;
      searchAssist.tick();
    });
    track(
      subscribeSearchSidebarChannelsEnabled((enabled) => {
        if (contentInvalidated) return;
        searchSidebarChannelsEnabled = enabled;
        searchAssist.tick();
      }),
    );
    // 模块总开关：关掉 = 停止采集 / 注入 / 监听，并把已注入的元素撤掉；数据保留。
    // 各模块仍读 modules 闭包做兜底；这里负责开关切换时的启动 / 停止。
    function applyModules(next: ModuleSettings): void {
      const firstLoad = !modulesReady;
      const previous = modules;
      modulesReady = true;
      modules = next;
      if (firstLoad || previous.hot !== next.hot) {
        applyInsightEnabled();
        if (next.hot && !firstLoad) controller.fullRescan();
        else if (!next.hot) insight.clearAll();
      }
      if (previous.profile !== next.profile) {
        if (next.profile) {
          profileInsight.tick();
          profileCrm.tick();
          authorNotes.refreshAll();
        } else {
          profileInsight.stop();
          profileCrm.stop();
          authorNotes.clearAll();
          lazyNoteEditor.close();
          profileFill.stop();
        }
      }
      if (previous.studio !== next.studio) {
        if (next.studio) {
          studioIngest.onNavigate();
          studioPageEnhance.tick();
          studioSidebarCard.tick();
          studioGuideUi.tick();
        } else {
          studioPageEnhance.stop();
          studioSidebarCard.stop();
          studioGuideUi.stop();
        }
      }
      if (firstLoad || previous.write !== next.write) {
        if (next.write) {
          composeSchedule.start();
          composePreFlight.start();
          applyArticleHelper();
        } else {
          composeSchedule.stop();
          composePreFlight.stop();
          articleHelper?.stop();
        }
      }
      if (firstLoad || previous.filter !== next.filter) {
        if (next.filter) {
          cleanUi.start();
          customFilterRunner.start();
          if (!firstLoad) void sync.refreshCommunity().catch(() => undefined);
        } else {
          state.detectionEnabled = false;
          manual.closeDialog();
          sync.resetPageDecorations();
          cancelPendingHides();
          for (const cell of document.querySelectorAll(`[${HIDDEN_TWEET_CELL_ATTRIBUTE}]`)) {
            cell.removeAttribute(HIDDEN_TWEET_CELL_ATTRIBUTE);
          }
          customFilterRunner.stop();
          cleanUi.stop();
        }
      }
      if (previous.aiCheck !== next.aiCheck) {
        // aiCheck.tick 内部按 isEnabled 决定补画还是清掉页面上的 AI 标签
        aiCheck.tick();
      }
      if (previous.shareMenu !== next.shareMenu && !next.shareMenu) {
        shareMenu.closeCard();
      }
      pushLinkCleanConfig();
    }
    void getModuleSettings()
      .then((next) => {
        if (!contentInvalidated) applyModules(next);
      })
      .catch(() => {
        if (!contentInvalidated) applyModules(DEFAULT_MODULE_SETTINGS);
      });
    track(
      subscribeModuleSettings((next) => {
        if (!contentInvalidated) applyModules(next);
      }),
    );
    // 只有一次观测的流速 = 浏览量 / 帖子年龄，会随时间下降；前台时每分钟重算一次
    ctx.setInterval(() => {
      if (modules.hot && document.visibilityState === 'visible') insight.refreshAll();
    }, 60_000);
    track(
      subscribeKeywordRules((settings) => {
        if (contentInvalidated) return;
        state.keywordHeuristics = createKeywordHeuristics(settings, state.keywordCatalog);
        sync.resetPageDecorations();
      }),
    );
    track(
      subscribeKeywordPackCatalog((catalog) => {
        if (contentInvalidated) return;
        state.keywordCatalog = catalog;
        void sync.refreshKeywordHeuristics().then(() => {
          if (!contentInvalidated) sync.resetPageDecorations();
        });
      }),
    );
    void getStudioSettings().then((next) => {
      if (contentInvalidated) return;
      studioSettings = next;
      studioPageEnhance.tick();
      studioSidebarCard.tick();
    });
    studioGuideUi.start();
    studioIngest.listen(ctx.signal);
    xhrIngest.listenXhrBridge(ctx.signal);
    // 请 background SW 同步社区快照（社区名单仍按自己的节流策略更新）。
    void send({ type: 'feedsieve:community-sync' }).catch(() => {
      // SW 暂不可达（开发热重载等）：下次页面加载再试
    });
    const requestKeywordPackSync = (): void => {
      void send({ type: 'feedsieve:keyword-packs-sync' }).catch(() => {
        // 词库远程同步失败时，继续用最后一次校验通过的版本或内置版本。
      });
    };
    requestKeywordPackSync();
    ctx.setInterval(requestKeywordPackSync, KEYWORD_PACK_SYNC_MAX_AGE_MS);
    ctx.addEventListener(document, 'visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        if (modules.hot) insight.refreshAll();
        requestKeywordPackSync();
        void sync.refreshKeywordHeuristics();
        void sync
          .refreshCommunity()
          .then(() => controller.fullRescan())
          .catch((error) => console.error('[FeedSieve] 社区名单刷新失败:', error));
      }
    });
    void queueSupervisor.pauseOrphaned(true);
    track(registerMuteMessageHandlers());
    track(
      registerContentMessageHandlers({
        state,
        queueSupervisor,
        followingSync,
        startPersistentQueue: queueRunner.startPersistentQueue,
        runManualSpamBlock: manual.runManualSpamBlock,
        profileFill,
        isFilterEnabled: () => modules.filter,
        isProfileEnabled: () => modules.profile,
        isAiCheckEnabled: () => modules.aiCheck,
      }),
    );
    // 快照/设置变化（同步、换强度档）实时生效到下一次扫描；只订阅一次
    track(
      subscribeCommunity(() => {
        if (contentInvalidated) return;
        void sync
          .refreshCommunity()
          .then(() => {
            if (!contentInvalidated) sync.resetPageDecorations();
          })
          .catch(() => {
            // 刷新失败保持旧索引
          });
      }),
    );

    // 页面变化监听 + 扫描调度：收敛在 PageScanController（有脏才调度，反馈环由
    // .fs-badge/.fs-manual-mark 过滤；无关 mutation 直接忽略）
    controller.observe(document.body);

    // SPA 路由变化：X 不触发页面加载，靠 History API 探测以刷新 context
    ctx.addEventListener(window, 'popstate', () => {
      handleRouteChange(location.pathname);
    });
    ctx.addEventListener(window, 'hashchange', () => {
      handleRouteChange(location.pathname);
    });

    controller.fullRescan();
  },
});
