/**
 * 自定义过滤规则执行器（时间线 / 评论区 / 搜索页）：
 * - 严格只做 `mark`（左琥珀警示条 + 规则名胶囊）或 `fold`（温和折叠 `data-fs-custom-fold="1"`，
 *   自动联动搜索页「已折叠 N 条 · 展开」），绝不自动拉黑。
 * - 自动豁免自己、已关注、个人白名单。
 */
import { extractTweetIdentity, tweetSelectors } from '@feedsieve/x-adapter';
import type { TweetStatsStore } from '../insight/tweet-stats';
import type { SanitizedTweetStat } from '../platform/xhr-bridge-guard';
import {
  evaluateCompiledCustomFilterRules,
  getCustomFilterRules,
  precompileCustomFilterRules,
  subscribeCustomFilterRules,
  type CompiledCustomFilterRule,
} from '../settings/custom-filter-rules';
import { getCachedAccountOrigin } from './account-origin';
import type { ContentState } from './page-state';
import { updateSearchFoldBar } from './search-fold-bar';

export const CUSTOM_FOLD_ATTR = 'data-fs-custom-fold';
export const CUSTOM_MARK_ATTR = 'data-fs-custom-mark';
const CUSTOM_TAG_CLASS = 'fs-custom-rule-tag';
const STYLE_ID = 'feedsieve-custom-filter-styles';
const DAY_MS = 24 * 60 * 60 * 1000;

function ensureStyles(): void {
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
      font-size: 11px;
      font-family: var(--fs-tone-sans, system-ui, sans-serif);
      color: var(--fs-tone-warning-ink, #b45309);
      background: var(--fs-tone-warning-soft, rgba(217,119,6,0.12));
    }
  `;
  (document.head ?? document.documentElement).appendChild(style);
}

function clearCell(cell: HTMLElement): void {
  cell.removeAttribute(CUSTOM_FOLD_ATTR);
  cell.removeAttribute(CUSTOM_MARK_ATTR);
  cell.querySelector(`.${CUSTOM_TAG_CLASS}`)?.remove();
}

export function createCustomFilterRunner(deps: {
  state: ContentState;
  insightStore: TweetStatsStore;
  isEnabled?: () => boolean;
}) {
  const { state, insightStore } = deps;
  const isEnabled = deps.isEnabled ?? (() => true);
  let compiledRules: CompiledCustomFilterRule[] = [];
  let rulesVersion = 0;
  let unsub: (() => void) | null = null;
  let activeSeq = 0;
  const authorMeta = new Map<string, { displayName?: string; verified?: boolean }>();
  const lastEvalKey = new WeakMap<HTMLElement, string>();

  const scanAll = (articles?: readonly HTMLElement[]): void => {
    if (!isEnabled() || compiledRules.length === 0) {
      for (const el of document.querySelectorAll<HTMLElement>(
        `[${CUSTOM_FOLD_ATTR}], [${CUSTOM_MARK_ATTR}]`,
      )) {
        clearCell(el);
      }
      updateSearchFoldBar(state.uiLanguage);
      return;
    }
    ensureStyles();
    const isSearch = location.pathname === '/search';
    const isDetail = /\/status\/\d+/.test(location.pathname);
    const now = Date.now();
    const lang = state.uiLanguage;
    const list = articles ?? document.querySelectorAll<HTMLElement>(tweetSelectors.article);

    for (const article of list) {
      const cell = article.closest<HTMLElement>('[data-testid="cellInnerDiv"]') ?? article;
      const identity = extractTweetIdentity(article);
      if (!identity?.author.handle) continue;
      const handle = identity.author.handle.toLowerCase();
      const isExempt =
        (state.selfHandle !== null && state.selfHandle === handle) ||
        state.followingCache.has(handle) ||
        state.allowCache.has(handle);
      const author = isExempt ? undefined : insightStore.author(handle);
      const meta = isExempt ? undefined : authorMeta.get(handle);
      const origin = isExempt ? undefined : getCachedAccountOrigin(handle);
      const bio = isExempt ? undefined : state.bioCache.get(handle);
      const evalKey = `${rulesVersion}|${lang}|${isSearch ? 1 : 0}|${isDetail ? 1 : 0}|${handle}|${isExempt ? 1 : 0}|${author?.followers ?? ''}|${author?.followingCount ?? ''}|${author?.createdAt ?? ''}|${meta?.displayName ?? ''}|${meta?.verified ?? ''}|${origin?.accountBasedIn ?? ''}|${origin?.createdAt ?? ''}|${bio ?? ''}`;
      if (lastEvalKey.get(article) === evalKey) continue;
      lastEvalKey.set(article, evalKey);

      if (isExempt) {
        clearCell(cell);
        continue;
      }
      const createdAt = author?.createdAt ?? origin?.createdAt;
      const accountAgeDays =
        createdAt && Number.isFinite(createdAt)
          ? Math.max(0, (now - createdAt) / DAY_MS)
          : undefined;
      const match = evaluateCompiledCustomFilterRules(
        compiledRules,
        {
          handle,
          displayName: meta?.displayName,
          bio,
          followers: author?.followers,
          followingCount: author?.followingCount,
          accountAgeDays,
          isBlueVerified: meta?.verified,
          country: origin?.accountBasedIn,
          isReply: isDetail,
          isSearch,
          isExempt: false,
        },
        lang,
      );

      if (!match) {
        clearCell(cell);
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

  return {
    recordTweets(tweets: readonly SanitizedTweetStat[]): void {
      for (const tweet of tweets) {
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
      if (unsub) return;
      const seq = ++activeSeq;
      void getCustomFilterRules().then((loaded) => {
        if (seq !== activeSeq) return;
        compiledRules = precompileCustomFilterRules(loaded);
        rulesVersion++;
        scanAll();
      });
      unsub = subscribeCustomFilterRules((next) => {
        compiledRules = precompileCustomFilterRules(next);
        rulesVersion++;
        scanAll();
      });
    },
    scanAll,
    stop(): void {
      activeSeq++;
      unsub?.();
      unsub = null;
      for (const el of document.querySelectorAll<HTMLElement>(
        `[${CUSTOM_FOLD_ATTR}], [${CUSTOM_MARK_ATTR}]`,
      )) {
        clearCell(el);
      }
      document.getElementById(STYLE_ID)?.remove();
      updateSearchFoldBar(state.uiLanguage);
    },
  };
}
