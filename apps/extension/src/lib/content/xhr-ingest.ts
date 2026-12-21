/**
 * MAIN world XHR 桥（xhr-bridge.content.ts）数据的消费端：
 * GraphQL 权威数据经 CustomEvent 进 ISOLATED world —— rest_id 入库、bio 进内存
 * 缓存、following 增量入保护名单、selfHandle 同步、Following 分页转交同步器。
 */

import {
  observeGraphqlRequest,
  profileFromPath,
  type ParsedAboutProfile,
  type ParsedBookmarkEvent,
} from '@feedsieve/x-adapter';
import { sanitizeBookmarkEvent } from '../bookmarks/bookmark-ingest';
import { setSelfHandle, upsertFollowingAccounts } from '../community/following-allowlist';
import type { FollowingSync } from '../community/following-sync';
import { saveUserIds } from '../community/user-ids';
import { recordAboutProfiles } from '../content/account-origin';
import type { AccountIdentityObservation } from '../crm/account-notes';
import type { PageScanController } from '../detection/page-scan-controller';
import type { InsightDecorations } from '../insight/decorations';
import { isShareablePath, type InsightObservation } from '../insight/shared-insight';
import type { TweetStatsStore } from '../insight/tweet-stats';
import { BOOKMARK_DATA_EVENT } from '../platform/main-world-bridge';
import { sanitizeBridgePayload, type SanitizedBridgeData } from '../platform/xhr-bridge-guard';
import type { ContentState } from './page-state';
import type { StateSync } from './state-sync';

export function createXhrIngest(deps: {
  state: ContentState;
  controller: PageScanController;
  followingSync: FollowingSync;
  resetPageDecorationsForHandles: StateSync['resetPageDecorationsForHandles'];
  /** 流速 / 量级：指标进内存 store，再合并刷新屏幕上的装饰。 */
  insightStore?: TweetStatsStore;
  insight?: InsightDecorations;
  /** 每批观测同时交给跨标签页的共享热帖（后台汇总）。 */
  onInsightObserved?: (observation: InsightObservation) => void;
  /** X 接口返回的帖子（AI 味检测配对原帖、判断是不是回复用；只在本页内存里） */
  onTweets?: (tweets: SanitizedBridgeData['tweetStats']) => void;
  /** 账号身份观测（rest_id / 昵称 / 头像），用于同步本地私密备注的改名追踪与 ID 锚定。 */
  onIdentityObserved?: (entries: AccountIdentityObservation[]) => void;
  /** 被动观测到的 X GraphQL 请求 URL 回调；缺省直接喂给共享 defaultGraphqlQueryRegistry。 */
  onGraphqlUrl?: (url: string) => void;
  /** 被动观测到的书签 / 串推事件回调（经消毒后转交后台写入本地 IndexedDB，零上传）。 */
  onBookmarkEvent?: (event: ParsedBookmarkEvent) => void;
  /** 被动观测到 AboutAccountQuery 账号属地后回调（用于实时刷新属地微徽章与自定义过滤规则）。 */
  onAboutProfiles?: (profiles: readonly ParsedAboutProfile[]) => void;
  now?: () => number;
}) {
  const { state, controller, followingSync, resetPageDecorationsForHandles } = deps;
  const { insightStore, insight } = deps;
  const now = deps.now ?? (() => Date.now());
  const observeGraphqlUrl =
    deps.onGraphqlUrl ??
    ((url: string) => {
      observeGraphqlRequest(url);
    });

  const onItems = (event: Event): void => {
    try {
      // 事件通道可被页面内任意脚本伪造（review F1）：先过严格形态消毒，
      // 非法条目整条丢弃，只消费校验过的基本类型字段（见 xhr-bridge-guard.ts）。
      const sanitized = sanitizeBridgePayload(JSON.parse((event as CustomEvent<string>).detail));
      if (!sanitized) {
        return;
      }
      // 动态捕获 X GraphQL 持久化查询的 queryId / features（含首屏 replay，结构未变时不写盘）
      if (sanitized.sourceUrl) {
        observeGraphqlUrl(sanitized.sourceUrl);
      }
      if (sanitized.tweetStats.length > 0) deps.onTweets?.(sanitized.tweetStats);
      // 补发的旧数据（如扩展热重载后新内容脚本挂载）：
      // 若本标签页内存 store 尚缺对应作者/帖子，仍做只增不覆写的回填以恢复流速与量级显示，
      // 但不再重复上报后台热帖或改写关注/ID 缓存，避免重复计流速差分。
      if (sanitized.replay) {
        if (insightStore && (sanitized.tweetStats.length > 0 || sanitized.authorStats.length > 0)) {
          const at = now();
          let hydrated = false;
          for (const stat of sanitized.authorStats) {
            if (!insightStore.author(stat.handle)) {
              insightStore.recordAuthor(stat);
              hydrated = true;
            }
          }
          for (const stat of sanitized.tweetStats) {
            if (!insightStore.insight(stat.postId, at)) {
              insightStore.recordTweet(stat, at);
              hydrated = true;
            }
          }
          if (hydrated) insight?.scheduleRefresh();
        }
        return;
      }
      if (insightStore && (sanitized.tweetStats.length > 0 || sanitized.authorStats.length > 0)) {
        const at = now();
        for (const stat of sanitized.authorStats) insightStore.recordAuthor(stat);
        for (const stat of sanitized.tweetStats) insightStore.recordTweet(stat, at);
        insight?.scheduleRefresh();
        const profile = profileFromPath(location.pathname);
        deps.onInsightObserved?.({
          at,
          tweets: sanitized.tweetStats,
          authors: sanitized.authorStats,
          shareable: isShareablePath(location.pathname),
          ...(profile ? { profile: profile.handle } : {}),
        });
      }
      for (const { handle, bio } of sanitized.bios) {
        if (state.recordBio(handle, bio)) {
          state.dirtyHandles.add(handle);
        }
      }
      if (sanitized.selfHandle) {
        // 同步本地缓存（先于存储落盘，让后续扫描立即豁免自己的帖子）；
        // 切换账号时清理旧账号帖子的标注装饰。
        if (state.selfHandle !== sanitized.selfHandle) {
          state.selfHandle = sanitized.selfHandle;
          resetPageDecorationsForHandles(new Set([sanitized.selfHandle]));
        }
        void setSelfHandle(sanitized.selfHandle);
      }
      // Timeline 里明确带 following=true 的作者可即时加入保护；完整 Following
      // 分页必须只写 draft，直到所有 cursor 结束才原子替换，避免失败留下半截名单。
      if (sanitized.followedEntries.length > 0 && !sanitized.isFollowingPage) {
        void upsertFollowingAccounts(sanitized.followedEntries).catch(() => {
          // 本地关注保护写入失败不影响 X 页面
        });
      }
      if (sanitized.isFollowingPage) {
        void followingSync.onPage({
          tweets: [],
          promoted: [],
          listMembers: [],
          users: [],
          following: sanitized.following,
          ...(sanitized.followingCursor ? { followingCursor: sanitized.followingCursor } : {}),
          ...(sanitized.sourceUrl ? { sourceUrl: sanitized.sourceUrl } : {}),
          matchedEndpoints: ['Following'],
        });
      }
      if (sanitized.aboutProfiles && sanitized.aboutProfiles.length > 0) {
        recordAboutProfiles(sanitized.aboutProfiles);
        deps.onAboutProfiles?.(sanitized.aboutProfiles);
      }
      if (sanitized.idEntries.length > 0) {
        void saveUserIds(sanitized.idEntries).catch(() => {
          // 存储失败不阻塞浏览；下次同账号出现会重试
        });
      }
      if (
        deps.onIdentityObserved &&
        (sanitized.idEntries.length > 0 || sanitized.authorStats.length > 0)
      ) {
        const merged = new Map<string, AccountIdentityObservation>();
        for (const entry of sanitized.idEntries) {
          merged.set(entry.handle, { handle: entry.handle, xUserId: entry.xUserId });
        }
        for (const author of sanitized.authorStats) {
          const prev = merged.get(author.handle);
          merged.set(author.handle, {
            handle: author.handle,
            ...(prev?.xUserId ? { xUserId: prev.xUserId } : {}),
            ...(author.displayName ? { displayName: author.displayName } : {}),
            ...(author.avatarUrl ? { avatarUrl: author.avatarUrl } : {}),
          });
        }
        if (merged.size > 0) deps.onIdentityObserved([...merged.values()]);
      }
      // bio is authoritative data that often arrives after the first DOM
      // pass. Only invalidate cards for the handles whose bio changed.
      if (state.dirtyHandles.size > 0) {
        for (const handle of state.dirtyHandles) {
          controller.markDirtyForBio(handle);
        }
        state.dirtyHandles.clear();
      }
      controller.schedule();
    } catch {
      // detail 非法 JSON：静默
    }
  };

  const onBookmarkData = (event: Event): void => {
    if (!deps.onBookmarkEvent) return;
    try {
      const detail = (event as CustomEvent<string>).detail;
      if (typeof detail !== 'string') return;
      const sanitized = sanitizeBookmarkEvent(JSON.parse(detail));
      if (!sanitized) return;
      deps.onBookmarkEvent(sanitized);
    } catch {
      // detail 非法 JSON：静默，绝不影响 X 页面
    }
  };

  /**
   * 消费 MAIN world XHR 桥的数据：rest_id 入库（LRU 上限内），bio 进内存缓存。
   * `signal` 中止后不再消费（扩展更新后旧脚本失效，见 content.ts）。
   */
  function listenXhrBridge(signal?: AbortSignal): void {
    // 注意：桥 dispatch 在共享的 document 上；window 是各 world 独立的，监听 window 收不到
    document.addEventListener('feedsieve:xhr-items', onItems, signal ? { signal } : undefined);
    if (deps.onBookmarkEvent) {
      document.addEventListener(
        BOOKMARK_DATA_EVENT,
        onBookmarkData,
        signal ? { signal } : undefined,
      );
    }
    // 直接打开帖子链接时，X 的首批接口数据比本脚本的监听先到：请桥补发最近几次
    document.dispatchEvent(new CustomEvent('feedsieve:xhr-replay'));
  }

  return { listenXhrBridge };
}
