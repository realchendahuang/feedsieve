/**
 * 统一内容过滤引擎（#17 收口层）：
 * 将原本割裂的 3 套内容过滤能力收敛为单一状态快照与单一内容脚本控制器，
 * 100% 沿用既有存储键（keywordRulesV1 / keywordPacksSnapshotV2 / customFilterRulesV1 /
 * communityPackSubscriptionsV1），不迁移、不丢失用户已存规则：
 * 1. 关键词与官方词库包（keyword-rules + keyword-packs）→ 驱动黄框检测管线；
 * 2. 本地自定义条件规则（custom-filter-rules）→ 仅 mark / fold，绝不自动拉黑；
 * 3. 社区订阅过滤包（pack-subscriptions）→ 仅 mark / fold，绝不自动拉黑、不计社区票数。
 */

import {
  extractTweetIdentity,
  findTweetOwnTextElements,
  profileFromPath,
  tweetSelectors,
} from '@feedsieve/x-adapter';
import type { ContentState } from '../content/page-state';
import { updateSearchFoldBar } from '../content/search-fold-bar';
import type { TweetStatsStore } from '../insight/tweet-stats';
import {
  getPackSubscriptionsState,
  matchSubscribedPacks,
  subscribePackSubscriptions,
  type PackMatchPost,
  type PackSubscriptionsState,
  type SubscribedPackRecord,
} from '../packs/pack-subscriptions';
import type { SanitizedTweetStat } from '../platform/xhr-bridge-guard';
import {
  evaluateCompiledCustomFilterRules,
  getCustomFilterRules,
  precompileCustomFilterRules,
  subscribeCustomFilterRules,
  type CompiledCustomFilterRule,
  type CustomFilterRule,
} from '../settings/custom-filter-rules';
import {
  getKeywordPackCatalog,
  subscribeKeywordPackCatalog,
  type KeywordPackCatalog,
} from './keyword-packs';
import {
  activeKeywordRules,
  createKeywordHeuristics,
  getKeywordRuleSettings,
  subscribeKeywordRules,
  type KeywordRuleSettings,
} from './keyword-rules';

export const CUSTOM_FOLD_ATTR = 'data-fs-custom-fold';
export const CUSTOM_MARK_ATTR = 'data-fs-custom-mark';
const CUSTOM_TAG_CLASS = 'fs-custom-rule-tag';
const STYLE_ID = 'feedsieve-custom-filter-styles';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface UnifiedFilterCounts {
  /** 个人关键词条数 */
  customKeywords: number;
  /** 已启用的官方词条数 */
  officialKeywordRules: number;
  /** 已启用的自定义条件规则数 */
  enabledCustomRules: number;
  /** 全部自定义条件规则数 */
  totalCustomRules: number;
  /** 「我的规则」激活数 = 个人关键词 + 已启用自定义条件规则 */
  myRulesActive: number;
  /** 已订阅官方词库包数 */
  subscribedKeywordPacks: number;
  /** 已启用的社区订阅过滤包数 */
  enabledCommunityPacks: number;
  /** 「词库与订阅包」激活数 = 官方已订阅词库包 + 已启用社区过滤包 */
  packsActive: number;
  /** 全部生效中的过滤规则/词条/订阅包总计 */
  totalActive: number;
}

export interface UnifiedFilterSnapshot {
  keywordSettings: KeywordRuleSettings;
  keywordCatalog: KeywordPackCatalog;
  customRules: CustomFilterRule[];
  packState: PackSubscriptionsState;
  counts: UnifiedFilterCounts;
}

export interface SecondaryFilterMatch {
  ruleId: string;
  source: 'custom-rule' | 'community-pack';
  action: 'mark' | 'fold';
  reason: string;
}

export interface SecondaryFilterEvalInput {
  handle: string;
  displayName?: string;
  bio?: string;
  text: string;
  links?: readonly string[];
  pathname: string;
  isSearch: boolean;
  isReply: boolean;
  isExempt: boolean;
  followers?: number;
  followingCount?: number;
  tweets?: number;
  accountAgeDays?: number;
  isBlueVerified?: boolean;
  tweetMeta?: {
    lang?: string;
    views?: number;
    likes?: number;
    replies?: number;
    retweets?: number;
    inReplyToId?: string;
    sensitive?: boolean;
  };
  lang: 'zh' | 'en';
  now: number;
}

/** 计算三套过滤源合并后的统计摘要，供 Popup 统一过滤页与设置入口直接展示。 */
export function computeUnifiedFilterCounts(
  input: Omit<UnifiedFilterSnapshot, 'counts'>,
): UnifiedFilterCounts {
  const activeKeywords = activeKeywordRules(input.keywordSettings, input.keywordCatalog);
  const customKeywords = input.keywordSettings.customRules.length;
  const officialKeywordRules = activeKeywords.filter((rule) => rule.source === 'official').length;
  const totalCustomRules = input.customRules.length;
  const enabledCustomRules = input.customRules.filter((rule) => rule.enabled).length;
  const catalogPackIds = new Set(input.keywordCatalog.packs.map((pack) => pack.id));
  const subscribedKeywordPacks = input.keywordSettings.subscribedCategoryIds.filter((id) =>
    catalogPackIds.has(id),
  ).length;
  const enabledCommunityPacks = Object.values(input.packState.subscriptions).filter(
    (sub) => sub.enabled && sub.pack.kind === 'filter',
  ).length;
  const myRulesActive = customKeywords + enabledCustomRules;
  const packsActive = subscribedKeywordPacks + enabledCommunityPacks;
  const totalActive =
    officialKeywordRules + customKeywords + enabledCustomRules + enabledCommunityPacks;

  return {
    customKeywords,
    officialKeywordRules,
    enabledCustomRules,
    totalCustomRules,
    myRulesActive,
    subscribedKeywordPacks,
    enabledCommunityPacks,
    packsActive,
    totalActive,
  };
}

/** 一次性读取三套过滤源（关键词 + 官方词库包 + 自定义条件规则 + 社区订阅包）的统一快照。 */
export async function loadUnifiedFilterSnapshot(): Promise<UnifiedFilterSnapshot> {
  const [keywordSettings, keywordCatalog, customRules, packState] = await Promise.all([
    getKeywordRuleSettings(),
    getKeywordPackCatalog(),
    getCustomFilterRules(),
    getPackSubscriptionsState(),
  ]);
  const base = { keywordSettings, keywordCatalog, customRules, packState };
  return {
    ...base,
    counts: computeUnifiedFilterCounts(base),
  };
}

/** 统一订阅三套过滤存储的变化，任一过滤源更新即推送最新 UnifiedFilterSnapshot。 */
export function subscribeUnifiedFilterSnapshot(
  listener: (snapshot: UnifiedFilterSnapshot) => void,
): () => void {
  let disposed = false;
  let seq = 0;
  const emitLatest = (): void => {
    const currentSeq = ++seq;
    void loadUnifiedFilterSnapshot()
      .then((snapshot) => {
        if (!disposed && currentSeq === seq) listener(snapshot);
      })
      .catch(() => undefined);
  };
  const unsubs = [
    subscribeKeywordRules(emitLatest),
    subscribeKeywordPackCatalog(emitLatest),
    subscribeCustomFilterRules(emitLatest),
    subscribePackSubscriptions(emitLatest),
  ];
  return () => {
    disposed = true;
    for (const unsub of unsubs) unsub();
  };
}

function ensureSecondaryStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    [${CUSTOM_FOLD_ATTR}="1"] { display: none !important; }
    [${CUSTOM_MARK_ATTR}] { box-shadow: inset 3px 0 0 var(--fs-tone-warning, #d97706); }
    .${CUSTOM_TAG_CLASS} {
      display: inline-flex;
      align-items: center;
      margin: 0 16px 6px 64px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 12px;
      font-family: var(--fs-tone-sans, system-ui, sans-serif);
      color: var(--fs-tone-warning-ink, #b45309);
      background: var(--fs-tone-warning-soft, rgba(217,119,6,0.12));
    }
  `;
  (document.head ?? document.documentElement).appendChild(style);
}

function clearSecondaryCell(cell: HTMLElement): void {
  cell.removeAttribute(CUSTOM_FOLD_ATTR);
  cell.removeAttribute(CUSTOM_MARK_ATTR);
  cell.querySelector(`.${CUSTOM_TAG_CLASS}`)?.remove();
}

function extractArticleText(article: HTMLElement): string {
  const nodes = findTweetOwnTextElements(article);
  if (nodes.length === 0) return '';
  return nodes
    .map((node) => (node.textContent ?? '').trim())
    .filter(Boolean)
    .join('\n');
}

function extractArticleLinks(article: HTMLElement): string[] {
  const out: string[] = [];
  for (const anchor of article.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const closestArticle = anchor.closest('article');
    if (closestArticle && closestArticle !== article) continue;
    const href = anchor.getAttribute('href') ?? '';
    if (!href || href.startsWith('/') || href.startsWith('#')) continue;
    if (/^https?:\/\//i.test(href) && !out.includes(href)) {
      out.push(href);
    }
  }
  return out;
}

function resolvePackContext(
  pathname: string,
  isSearch: boolean,
  isReply: boolean,
): PackMatchPost['context'] {
  if (isSearch) return 'search';
  if (isReply) return 'reply';
  if (profileFromPath(pathname)) return 'profile';
  return 'timeline';
}

function formatPackMatchReason(
  match: NonNullable<ReturnType<typeof matchSubscribedPacks>>,
  lang: 'zh' | 'en',
): string {
  const packLabel = match.packName[lang] ?? match.packName.zh;
  const ruleLabel = match.ruleName[lang] ?? match.ruleName.zh;
  if (!ruleLabel || ruleLabel === packLabel) return packLabel;
  return `${packLabel} · ${ruleLabel}`;
}

/**
 * 纯函数评估二级内容过滤（自定义条件规则优先，其次社区订阅过滤包）：
 * - 自己 / 已关注 / 个人白名单一票豁免；
 * - 仅返回 `mark` 或 `fold`，绝不允许自动拉黑。
 */
export function evaluateSecondaryFilterMatch(
  compiledRules: readonly CompiledCustomFilterRule[],
  subscribedPacks: readonly SubscribedPackRecord[],
  input: SecondaryFilterEvalInput,
): SecondaryFilterMatch | null {
  if (input.isExempt) return null;

  if (compiledRules.length > 0) {
    const ruleHit = evaluateCompiledCustomFilterRules(
      compiledRules,
      {
        handle: input.handle,
        displayName: input.displayName,
        bio: input.bio,
        followers: input.followers,
        followingCount: input.followingCount,
        accountAgeDays: input.accountAgeDays,
        isBlueVerified: input.isBlueVerified,
        isReply: input.isReply,
        isSearch: input.isSearch,
        isExempt: false,
      },
      input.lang,
    );
    if (ruleHit) {
      return {
        ruleId: ruleHit.ruleId,
        source: 'custom-rule',
        action: ruleHit.action,
        reason: ruleHit.reason,
      };
    }
  }

  if (subscribedPacks.length > 0) {
    const tMeta = input.tweetMeta;
    const packHit = matchSubscribedPacks(
      {
        handle: input.handle,
        displayName: input.displayName,
        text: input.text,
        bio: input.bio,
        ...(input.links && input.links.length > 0 ? { links: input.links } : {}),
        context: resolvePackContext(input.pathname, input.isSearch, input.isReply),
        ...(tMeta?.lang ? { lang: tMeta.lang } : {}),
        isReply: input.isReply || Boolean(tMeta?.inReplyToId),
        ...(tMeta?.sensitive !== undefined ? { sensitive: tMeta.sensitive } : {}),
        ...(tMeta?.views !== undefined ? { views: tMeta.views } : {}),
        ...(tMeta?.likes !== undefined ? { likes: tMeta.likes } : {}),
        ...(tMeta?.replies !== undefined ? { replies: tMeta.replies } : {}),
        ...(tMeta?.retweets !== undefined ? { retweets: tMeta.retweets } : {}),
        author: {
          ...(input.followers !== undefined ? { followers: input.followers } : {}),
          ...(input.followingCount !== undefined ? { following: input.followingCount } : {}),
          ...(input.tweets !== undefined ? { tweets: input.tweets } : {}),
          ...(input.accountAgeDays !== undefined ? { accountAgeDays: input.accountAgeDays } : {}),
          ...(input.isBlueVerified !== undefined ? { verified: input.isBlueVerified } : {}),
        },
        isSelf: false,
        isFollowing: false,
        isAllowlisted: false,
      },
      subscribedPacks,
      { now: input.now },
    );
    if (packHit) {
      return {
        ruleId: `pack:${packHit.packId}:${packHit.ruleId}`,
        source: 'community-pack',
        action: packHit.action,
        reason: formatPackMatchReason(packHit, input.lang),
      };
    }
  }

  return null;
}

export interface UnifiedFilterControllerDeps {
  state: ContentState;
  insightStore: TweetStatsStore;
  /** 关键词或官方词库包更新时重置黄框并重扫页面；缺省仅执行二级过滤 */
  resetPageDecorations?: () => void;
  /** 重新装载官方词库与变体表 */
  refreshKeywordHeuristics?: () => Promise<void>;
  /** 向 background 请求远端同步（关键词包 + 社区订阅包） */
  requestRemoteSync?: () => void;
  /** 过滤模块总开关 */
  isEnabled?: () => boolean;
}

/**
 * content script 单一内容过滤控制器：
 * 统一承载关键词/词库包、自定义条件规则与社区订阅包的订阅监听、状态同步、
 * DOM 二级标黄/折叠与远端刷新，消除多套平行监听与扫描器割裂。
 */
export function createUnifiedFilterController(deps: UnifiedFilterControllerDeps) {
  const { state, insightStore } = deps;
  const isEnabled = deps.isEnabled ?? (() => true);
  let compiledRules: CompiledCustomFilterRule[] = [];
  let subscribedPacks: SubscribedPackRecord[] = [];
  let rulesVersion = 0;
  let packsVersion = 0;
  let started = false;
  let disposed = false;
  let activeSeq = 0;
  let unsubCustomRules: (() => void) | null = null;
  let unsubPacks: (() => void) | null = null;
  let unsubKeywordRules: (() => void) | null = null;
  let unsubKeywordCatalog: (() => void) | null = null;

  const authorMeta = new Map<string, { displayName?: string; verified?: boolean }>();
  const tweetMeta = new Map<
    string,
    {
      text?: string;
      lang?: string;
      views?: number;
      likes?: number;
      replies?: number;
      retweets?: number;
      inReplyToId?: string;
      sensitive?: boolean;
    }
  >();
  const lastEvalKey = new WeakMap<HTMLElement, string>();

  const applyPacksState = (subscriptions: Record<string, SubscribedPackRecord>): void => {
    subscribedPacks = Object.values(subscriptions).filter(
      (sub) => sub.enabled && sub.pack.kind === 'filter',
    );
    packsVersion++;
  };

  const clearAllSecondaryMarks = (): void => {
    for (const el of document.querySelectorAll<HTMLElement>(
      `[${CUSTOM_FOLD_ATTR}], [${CUSTOM_MARK_ATTR}]`,
    )) {
      clearSecondaryCell(el);
    }
    updateSearchFoldBar(state.uiLanguage);
  };

  const scanSecondary = (articles?: readonly HTMLElement[]): void => {
    if (!isEnabled() || (compiledRules.length === 0 && subscribedPacks.length === 0)) {
      clearAllSecondaryMarks();
      return;
    }
    ensureSecondaryStyles();
    const pathname = location.pathname;
    const isSearch = pathname === '/search';
    const focalId = pathname.match(/\/status\/(\d+)/)?.[1] ?? null;
    const now = Date.now();
    const lang = state.uiLanguage;
    const list = articles ?? document.querySelectorAll<HTMLElement>(tweetSelectors.article);

    for (const article of list) {
      const cell = article.closest<HTMLElement>(tweetSelectors.timelineCell) ?? article;
      const identity = extractTweetIdentity(article);
      if (!identity?.author.handle) continue;
      const handle = identity.author.handle.toLowerCase();
      const postId = identity.postId ?? '';
      const isFocal = Boolean(focalId && postId === focalId);
      const isReply = Boolean(focalId && !isFocal);
      const isExempt =
        (state.selfHandle !== null && state.selfHandle === handle) ||
        state.followingCache.has(handle) ||
        state.allowCache.has(handle);
      const author = isExempt ? undefined : insightStore.author(handle);
      const meta = isExempt ? undefined : authorMeta.get(handle);
      const bio = isExempt ? undefined : state.bioCache.get(handle);
      const tMeta = isExempt || !postId ? undefined : tweetMeta.get(postId);
      const evalKey = `${rulesVersion}|${packsVersion}|${lang}|${isSearch ? 1 : 0}|${isReply ? 1 : 0}|${isFocal ? 1 : 0}|${postId}|${handle}|${isExempt ? 1 : 0}|${author?.followers ?? ''}|${author?.followingCount ?? ''}|${author?.createdAt ?? ''}|${meta?.displayName ?? ''}|${meta?.verified ?? ''}|${bio ?? ''}|${tMeta?.views ?? ''}|${tMeta?.likes ?? ''}`;
      if (lastEvalKey.get(article) === evalKey) continue;
      lastEvalKey.set(article, evalKey);

      if (isExempt) {
        clearSecondaryCell(cell);
        continue;
      }

      const createdAt = author?.createdAt;
      const accountAgeDays =
        createdAt && Number.isFinite(createdAt)
          ? Math.max(0, (now - createdAt) / DAY_MS)
          : undefined;
      const text =
        subscribedPacks.length > 0 ? extractArticleText(article) || tMeta?.text || '' : '';
      const links = subscribedPacks.length > 0 ? extractArticleLinks(article) : undefined;

      const match = evaluateSecondaryFilterMatch(compiledRules, subscribedPacks, {
        handle,
        displayName: meta?.displayName,
        bio,
        text,
        links,
        pathname,
        isSearch,
        isReply,
        isExempt: false,
        followers: author?.followers,
        followingCount: author?.followingCount,
        tweets: author?.tweets,
        accountAgeDays,
        isBlueVerified: meta?.verified,
        tweetMeta: tMeta,
        lang,
        now,
      });

      if (!match) {
        clearSecondaryCell(cell);
        continue;
      }
      if (match.action === 'fold') {
        cell.removeAttribute(CUSTOM_MARK_ATTR);
        cell.querySelector(`.${CUSTOM_TAG_CLASS}`)?.remove();
        cell.setAttribute(CUSTOM_FOLD_ATTR, '1');
      } else {
        cell.removeAttribute(CUSTOM_FOLD_ATTR);
        cell.setAttribute(CUSTOM_MARK_ATTR, match.ruleId);
        const existingTag = cell.querySelector(`.${CUSTOM_TAG_CLASS}`);
        if (existingTag) {
          if (existingTag.textContent !== match.reason) existingTag.textContent = match.reason;
        } else {
          const tag = document.createElement('div');
          tag.className = CUSTOM_TAG_CLASS;
          tag.textContent = match.reason;
          cell.appendChild(tag);
        }
      }
    }
    updateSearchFoldBar(lang);
  };

  const detachListeners = (): void => {
    unsubCustomRules?.();
    unsubCustomRules = null;
    unsubPacks?.();
    unsubPacks = null;
    unsubKeywordRules?.();
    unsubKeywordRules = null;
    unsubKeywordCatalog?.();
    unsubKeywordCatalog = null;
  };

  return {
    recordTweets(tweets: readonly SanitizedTweetStat[]): void {
      for (const tweet of tweets) {
        if (tweet.postId) {
          tweetMeta.set(tweet.postId, {
            ...(tweet.snippet ? { text: tweet.snippet } : {}),
            ...(tweet.lang ? { lang: tweet.lang } : {}),
            ...(tweet.views !== undefined ? { views: tweet.views } : {}),
            ...(tweet.likes !== undefined ? { likes: tweet.likes } : {}),
            ...(tweet.replies !== undefined ? { replies: tweet.replies } : {}),
            ...(tweet.retweets !== undefined ? { retweets: tweet.retweets } : {}),
            ...(tweet.inReplyToId ? { inReplyToId: tweet.inReplyToId } : {}),
            ...(tweet.sensitive !== undefined ? { sensitive: tweet.sensitive } : {}),
          });
          if (tweetMeta.size > 3000) {
            const oldestPost = tweetMeta.keys().next().value;
            if (oldestPost) tweetMeta.delete(oldestPost);
          }
        }
        if (!tweet.displayName && tweet.verified === undefined) continue;
        const key = tweet.handle.toLowerCase();
        const prev = authorMeta.get(key) ?? {};
        authorMeta.set(key, {
          displayName: tweet.displayName ?? prev.displayName,
          verified: tweet.verified ?? prev.verified,
        });
        if (authorMeta.size > 3000) {
          const oldest = authorMeta.keys().next().value;
          if (oldest) authorMeta.delete(oldest);
        }
      }
    },

    start(): void {
      if (disposed || started) return;
      started = true;
      const seq = ++activeSeq;
      if (deps.refreshKeywordHeuristics) {
        void deps.refreshKeywordHeuristics().catch(() => undefined);
      }
      void getCustomFilterRules()
        .then((loaded) => {
          if (disposed || seq !== activeSeq) return;
          compiledRules = precompileCustomFilterRules(loaded);
          rulesVersion++;
          scanSecondary();
        })
        .catch(() => undefined);
      void getPackSubscriptionsState()
        .then((packState) => {
          if (disposed || seq !== activeSeq) return;
          applyPacksState(packState.subscriptions);
          scanSecondary();
        })
        .catch(() => undefined);

      unsubCustomRules = subscribeCustomFilterRules((next) => {
        if (disposed) return;
        compiledRules = precompileCustomFilterRules(next);
        rulesVersion++;
        scanSecondary();
      });
      unsubPacks = subscribePackSubscriptions((next) => {
        if (disposed) return;
        applyPacksState(next.subscriptions);
        scanSecondary();
      });
      if (deps.resetPageDecorations) {
        const resetPageDecorations = deps.resetPageDecorations;
        unsubKeywordRules = subscribeKeywordRules((settings) => {
          if (disposed) return;
          state.keywordHeuristics = createKeywordHeuristics(settings, state.keywordCatalog);
          resetPageDecorations();
        });
        unsubKeywordCatalog = subscribeKeywordPackCatalog((catalog) => {
          if (disposed) return;
          state.keywordCatalog = catalog;
          if (deps.refreshKeywordHeuristics) {
            void deps.refreshKeywordHeuristics().then(() => {
              if (!disposed) resetPageDecorations();
            });
          } else {
            resetPageDecorations();
          }
        });
      }
    },

    scanSecondary,

    syncOnVisible(): void {
      if (disposed) return;
      deps.requestRemoteSync?.();
      if (deps.refreshKeywordHeuristics) {
        void deps.refreshKeywordHeuristics().catch(() => undefined);
      }
    },

    onLanguageChange(): void {
      if (disposed) return;
      scanSecondary();
    },

    stop(): void {
      started = false;
      activeSeq++;
      detachListeners();
      clearAllSecondaryMarks();
      document.getElementById(STYLE_ID)?.remove();
    },

    dispose(): void {
      disposed = true;
      started = false;
      activeSeq++;
      detachListeners();
      clearAllSecondaryMarks();
      document.getElementById(STYLE_ID)?.remove();
    },
  };
}

export type UnifiedFilterController = ReturnType<typeof createUnifiedFilterController>;
