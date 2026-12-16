/**
 * 主页洞察的概况（资料卡下的那一行、推文上的倍数标签用）：只带算倍数需要的基线和几个数，
 * 不把整份帖子库传给内容脚本。
 */
import {
  accountTier,
  analyzeProfile,
  followRatio,
  median,
  TIER_MAX,
  type ProfileBaseline,
} from '@feedsieve/metrics';
import type { CatalogEntry, CatalogPost } from './profile-catalog';

export interface ProfileSummary {
  handle: string;
  followers?: number;
  followingCount?: number;
  tier: number | null;
  /** 关注数 ÷ 粉丝数。 */
  ratio: number | null;
  baseline: ProfileBaseline | null;
  outlierRate: number | null;
  /** 帖子库里的帖子数。 */
  postCount: number;
}

export function summarizeProfile(entry: CatalogEntry, now: number): ProfileSummary {
  const posts = Object.values(entry.posts);
  const analysis = analyzeProfile(posts, now);
  const { account } = entry;
  return {
    handle: account.handle,
    ...(account.followers !== undefined ? { followers: account.followers } : {}),
    ...(account.followingCount !== undefined ? { followingCount: account.followingCount } : {}),
    tier: accountTier(account.followers),
    ratio:
      account.followers !== undefined && account.followingCount !== undefined
        ? followRatio(account.followingCount, account.followers)
        : null,
    baseline: analysis.baseline,
    outlierRate: analysis.outlierRate,
    postCount: posts.length,
  };
}

const nonNegativeFinite = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;

/** 内容脚本收到的概况：跨消息边界再按形状校验一遍。 */
export function asProfileSummary(value: unknown): ProfileSummary | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.handle !== 'string' || typeof raw.postCount !== 'number') return null;
  const b = raw.baseline as Record<string, unknown> | null | undefined;
  const medianViews = nonNegativeFinite(b?.medianViews);
  const baseline =
    b && medianViews !== undefined && medianViews > 0
      ? {
          medianViews,
          medianLikes: nonNegativeFinite(b.medianLikes) ?? 0,
          sample: nonNegativeFinite(b.sample) ?? 0,
        }
      : null;
  const tier = nonNegativeFinite(raw.tier);
  return {
    handle: raw.handle,
    ...(nonNegativeFinite(raw.followers) !== undefined
      ? { followers: nonNegativeFinite(raw.followers)! }
      : {}),
    ...(nonNegativeFinite(raw.followingCount) !== undefined
      ? { followingCount: nonNegativeFinite(raw.followingCount)! }
      : {}),
    tier:
      tier !== undefined && Number.isInteger(tier) && tier >= 1 && tier <= TIER_MAX ? tier : null,
    ratio: nonNegativeFinite(raw.ratio) ?? null,
    baseline,
    outlierRate: nonNegativeFinite(raw.outlierRate) ?? null,
    postCount: raw.postCount,
  };
}

/** 排行榜 / 本地「我看过的」共用的单条博主摘要。 */
export interface CreatorListItem {
  handle: string;
  displayName?: string;
  avatarUrl?: string;
  verified?: boolean;
  followers?: number;
  followingCount?: number;
  tweets?: number;
  joinedAt?: number;
  lang?: string;
  /** 基线成熟样本数（无基线时为 0） */
  sample: number;
  /** 本地收录总帖数（全站榜可缺省） */
  postCount?: number;
  medianViews: number | null;
  medianLikes: number | null;
  outlierRate: number | null;
  /** 破圈力 = medianViews / max(followers, 500) */
  breakout: number | null;
  /** 中位收藏率 = bookmarks / views */
  saveRate: number | null;
  lastPostAt?: number;
  lastVisitAt?: number;
}

const NO_LANGUAGE = new Set(['und', 'zxx', 'qme', 'qam', 'qct', 'qht', 'qst']);
const BREAKOUT_MIN_FOLLOWERS = 100;
const BREAKOUT_FOLLOWER_FLOOR = 500;
const SAVE_RATE_MIN_VIEWS = 100;
const SAVE_RATE_MIN_SAMPLE = 5;
const ZH_SHARE_THRESHOLD = 0.35;

function roundDigits(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function inferPrimaryLang(posts: readonly CatalogPost[]): string | undefined {
  const counts = new Map<string, number>();
  let total = 0;
  let zh = 0;
  for (const post of posts) {
    if (post.kind === 'reply' || !post.lang) continue;
    const lower = post.lang.toLowerCase();
    if (NO_LANGUAGE.has(lower)) continue;
    total += 1;
    if (lower.startsWith('zh')) {
      zh += 1;
      counts.set('zh', (counts.get('zh') ?? 0) + 1);
    } else {
      counts.set(lower, (counts.get(lower) ?? 0) + 1);
    }
  }
  if (total === 0) return undefined;
  if (zh / total >= ZH_SHARE_THRESHOLD) return 'zh';
  let best: string | undefined;
  let bestCount = -1;
  for (const [lang, cnt] of counts) {
    if (cnt > bestCount || (cnt === bestCount && best !== undefined && lang < best)) {
      best = lang;
      bestCount = cnt;
    }
  }
  return best;
}

/** 把本机 CatalogEntry 浓缩成列表行（与服务端 /v1/profile-leaderboard 同口径）。 */
export function summarizeCreatorListItem(
  entry: CatalogEntry,
  now: number,
  lastVisitAt?: number,
): CreatorListItem {
  const posts = Object.values(entry.posts);
  const analysis = analyzeProfile(posts, now);
  const { account } = entry;
  const medianViews = analysis.baseline ? Math.round(analysis.baseline.medianViews) : null;
  const medianLikes = analysis.baseline ? Math.round(analysis.baseline.medianLikes) : null;
  const breakout =
    medianViews !== null &&
    account.followers !== undefined &&
    account.followers >= BREAKOUT_MIN_FOLLOWERS
      ? roundDigits(
          analysis.baseline!.medianViews / Math.max(account.followers, BREAKOUT_FOLLOWER_FLOOR),
          2,
        )
      : null;

  const saveRates: number[] = [];
  let lastPostAt = 0;
  for (const post of posts) {
    if (post.kind !== 'reply' && post.createdAt !== undefined && post.createdAt > lastPostAt) {
      lastPostAt = post.createdAt;
    }
    if (
      post.kind !== 'reply' &&
      post.pinned !== true &&
      post.views !== undefined &&
      post.views >= SAVE_RATE_MIN_VIEWS &&
      post.bookmarks !== undefined
    ) {
      saveRates.push(Math.min(1, Math.max(0, post.bookmarks / post.views)));
    }
  }
  const rawSaveRate = saveRates.length >= SAVE_RATE_MIN_SAMPLE ? median(saveRates) : null;
  const lang = inferPrimaryLang(posts);

  const item: CreatorListItem = {
    handle: account.handle,
    sample: analysis.baseline?.sample ?? 0,
    postCount: posts.length,
    medianViews,
    medianLikes,
    outlierRate: analysis.outlierRate !== null ? roundDigits(analysis.outlierRate, 4) : null,
    breakout,
    saveRate: rawSaveRate !== null ? roundDigits(rawSaveRate, 4) : null,
    lastVisitAt: lastVisitAt ?? entry.lastVisitAt,
  };
  if (account.displayName) item.displayName = account.displayName;
  if (account.avatarUrl) item.avatarUrl = account.avatarUrl;
  if (account.verified !== undefined) item.verified = account.verified;
  if (account.followers !== undefined) item.followers = account.followers;
  if (account.followingCount !== undefined) item.followingCount = account.followingCount;
  if (account.tweets !== undefined) item.tweets = account.tweets;
  if (account.createdAt !== undefined) item.joinedAt = account.createdAt;
  if (lang) item.lang = lang;
  if (lastPostAt > 0) item.lastPostAt = lastPostAt;
  return item;
}
