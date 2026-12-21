/**
 * 自定义过滤规则 + 社区过滤包执行器（时间线 / 评论区 / 搜索页）：
 * - 严格只做 `mark`（左琥珀警示条 + 规则名胶囊）或 `fold`（温和折叠 `data-fs-custom-fold="1"`，
 *   自动联动搜索页「已折叠 N 条 · 展开」），绝不自动拉黑、绝不计入社区举报票数。
 * - 自动豁免自己、已关注、个人白名单。
 */
import {
  extractTweetIdentity,
  findTweetOwnTextElements,
  profileFromPath,
  tweetSelectors,
} from '@feedsieve/x-adapter';
import type { TweetStatsStore } from '../insight/tweet-stats';
import {
  getPackSubscriptionsState,
  matchSubscribedPacks,
  subscribePackSubscriptions,
  type PackMatchPost,
  type SubscribedPackRecord,
} from '../packs/pack-subscriptions';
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
      font-size: 12px;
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

export function createCustomFilterRunner(deps: {
  state: ContentState;
  insightStore: TweetStatsStore;
  isEnabled?: () => boolean;
}) {
  const { state, insightStore } = deps;
  const isEnabled = deps.isEnabled ?? (() => true);
  let compiledRules: CompiledCustomFilterRule[] = [];
  let subscribedPacks: SubscribedPackRecord[] = [];
  let rulesVersion = 0;
  let packsVersion = 0;
  let unsub: (() => void) | null = null;
  let unsubPacks: (() => void) | null = null;
  let activeSeq = 0;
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

  const scanAll = (articles?: readonly HTMLElement[]): void => {
    if (!isEnabled() || (compiledRules.length === 0 && subscribedPacks.length === 0)) {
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
    const focalId = location.pathname.match(/\/status\/(\d+)/)?.[1] ?? null;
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
      const origin = isExempt ? undefined : getCachedAccountOrigin(handle);
      const bio = isExempt ? undefined : state.bioCache.get(handle);
      const tMeta = isExempt || !postId ? undefined : tweetMeta.get(postId);
      const evalKey = `${rulesVersion}|${packsVersion}|${lang}|${isSearch ? 1 : 0}|${isReply ? 1 : 0}|${isFocal ? 1 : 0}|${postId}|${handle}|${isExempt ? 1 : 0}|${author?.followers ?? ''}|${author?.followingCount ?? ''}|${author?.createdAt ?? ''}|${meta?.displayName ?? ''}|${meta?.verified ?? ''}|${origin?.accountBasedIn ?? ''}|${origin?.createdAt ?? ''}|${bio ?? ''}|${tMeta?.views ?? ''}|${tMeta?.likes ?? ''}`;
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
      let match: { ruleId: string; action: 'mark' | 'fold'; reason: string } | null =
        compiledRules.length > 0
          ? evaluateCompiledCustomFilterRules(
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
                isReply,
                isSearch,
                isExempt: false,
              },
              lang,
            )
          : null;

      if (!match && subscribedPacks.length > 0) {
        const text = extractArticleText(article) || tMeta?.text || '';
        const links = extractArticleLinks(article);
        const packHit = matchSubscribedPacks(
          {
            handle,
            displayName: meta?.displayName,
            text,
            bio,
            ...(links.length > 0 ? { links } : {}),
            context: resolvePackContext(location.pathname, isSearch, isReply),
            ...(tMeta?.lang ? { lang: tMeta.lang } : {}),
            isReply: isReply || Boolean(tMeta?.inReplyToId),
            ...(tMeta?.sensitive !== undefined ? { sensitive: tMeta.sensitive } : {}),
            ...(tMeta?.views !== undefined ? { views: tMeta.views } : {}),
            ...(tMeta?.likes !== undefined ? { likes: tMeta.likes } : {}),
            ...(tMeta?.replies !== undefined ? { replies: tMeta.replies } : {}),
            ...(tMeta?.retweets !== undefined ? { retweets: tMeta.retweets } : {}),
            author: {
              ...(author?.followers !== undefined ? { followers: author.followers } : {}),
              ...(author?.followingCount !== undefined ? { following: author.followingCount } : {}),
              ...(author?.tweets !== undefined ? { tweets: author.tweets } : {}),
              ...(accountAgeDays !== undefined ? { accountAgeDays } : {}),
              ...(meta?.verified !== undefined ? { verified: meta.verified } : {}),
              ...(origin?.accountBasedIn ? { basedIn: origin.accountBasedIn } : {}),
            },
            isSelf: false,
            isFollowing: false,
            isAllowlisted: false,
          },
          subscribedPacks,
          { now },
        );
        if (packHit) {
          match = {
            ruleId: `pack:${packHit.packId}:${packHit.ruleId}`,
            action: packHit.action,
            reason: formatPackMatchReason(packHit, lang),
          };
        }
      }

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
      if (unsub || unsubPacks) return;
      const seq = ++activeSeq;
      void getCustomFilterRules().then((loaded) => {
        if (seq !== activeSeq) return;
        compiledRules = precompileCustomFilterRules(loaded);
        rulesVersion++;
        scanAll();
      });
      void getPackSubscriptionsState()
        .then((packState) => {
          if (seq !== activeSeq) return;
          applyPacksState(packState.subscriptions);
          scanAll();
        })
        .catch(() => undefined);
      unsub = subscribeCustomFilterRules((next) => {
        compiledRules = precompileCustomFilterRules(next);
        rulesVersion++;
        scanAll();
      });
      unsubPacks = subscribePackSubscriptions((next) => {
        applyPacksState(next.subscriptions);
        scanAll();
      });
    },
    scanAll,
    stop(): void {
      activeSeq++;
      unsub?.();
      unsub = null;
      unsubPacks?.();
      unsubPacks = null;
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
