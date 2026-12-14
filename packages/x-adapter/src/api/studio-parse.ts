/**
 * X 创作者工作室（Creator Studio）与数据分析后台的只读响应解析器。
 *
 * 覆盖 2026-12 实测的 5 类官方后台接口（零额外请求，纯被动消费页面已加载 JSON）
 * 以及原创内容奖励页的只读文本解析：
 * - accountOverviewDailyQuery（概览：按天×认证状态拆分的曝光/互动/涨粉与认证粉）
 * - contentPageQuery（内容：近 90 天最多 1,000 条帖子的 15 项私密转化指标）
 * - audienceOverviewDataQuery（受众：小时活跃度、国家/地区、关注者破圈比、设备/年龄/性别）
 * - mediaMetricsQuery / videoListProviderQuery（视频：完播漏斗与精准 postId 关联）
 * - /i/jf/creators/original_content_rewards 页面文本（实发历史、下次发放日、开通状态）
 *
 * 纯函数：输入 URL/operation + JSON，输出紧凑的脱敏结构；响应形态变动时安全返回 null，绝不 throw。
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

export const STUDIO_GRAPHQL_OPERATIONS = [
  'accountOverviewDailyQuery',
  'contentPageQuery',
  'audienceOverviewDataQuery',
  'mediaMetricsQuery',
  'videoListProviderQuery',
] as const;

export type StudioGraphqlOperation = (typeof STUDIO_GRAPHQL_OPERATIONS)[number];

const STUDIO_OP_SET: ReadonlySet<string> = new Set(STUDIO_GRAPHQL_OPERATIONS);

export function isStudioOperation(operation: string | null | undefined): boolean {
  return typeof operation === 'string' && STUDIO_OP_SET.has(operation);
}

/** 按 UTC 日聚合的账号单日核心指标（从 current_time_series + legacy_current_metrics 合并）。 */
export interface StudioDailyRow {
  /** UTC 日期 YYYY-MM-DD */
  date: string;
  impressions: number;
  verifiedImpressions: number;
  homeLinger: number;
  likes: number;
  replies: number;
  retweets: number;
  quotes: number;
  bookmarks: number;
  shares: number;
  profileVisits: number;
  follows: number;
  unfollows: number;
  postsCreated: number;
  repliesCreated: number;
  quotesCreated: number;
  notInterested: number;
  mutes: number;
  videoViews: number;
  mediaViews: number;
}

export interface StudioOverviewPayload {
  kind: 'overview';
  capturedAt: number;
  daily: StudioDailyRow[];
  followers: {
    total?: number;
    verified?: number;
    active?: number;
    activeVerified?: number;
    realtimeActive?: number;
  };
}

export interface StudioContentMetrics {
  impressions: number;
  likes: number;
  engagements: number;
  bookmarks: number;
  shares: number;
  follows: number;
  replies: number;
  retweets: number;
  profileVisits: number;
  detailExpands: number;
  urlClicks: number;
  hashtagClicks: number;
  permalinkClicks: number;
  mediaViews: number;
  videoViews: number;
}

export type StudioContentMediaKind = 'none' | 'photo' | 'video' | 'gif' | 'mixed';

export interface StudioContentItem {
  postId: string;
  createdAt: number;
  text: string;
  isReply: boolean;
  isArticle: boolean;
  articleTitle?: string;
  media: StudioContentMediaKind;
  hasUrl: boolean;
  metrics: StudioContentMetrics;
}

export interface StudioContentPayload {
  kind: 'content';
  capturedAt: number;
  selfHandle?: string;
  items: StudioContentItem[];
}

export interface StudioAudiencePayload {
  kind: 'audience';
  capturedAt: number;
  /** 按 UTC 小时桶汇总的受众互动数（isoHour 形如 2026-11-17T00:00:00Z） */
  hourlyActivity: Array<{ isoHour: string; count: number }>;
  countries: Array<{ code: string; count: number }>;
  inNetworkCount: number;
  outOfNetworkCount: number;
  devices: { ios: number; android: number; web: number; other: number };
  ages: Record<string, number>;
  genders: Record<string, number>;
}

export interface StudioVideoDailyRow {
  date: string;
  start: number;
  p25: number;
  p50: number;
  p75: number;
  complete: number;
  views: number;
  watchTimeMs: number;
}

export interface StudioVideoMetricsPayload {
  kind: 'videoMetrics';
  capturedAt: number;
  daily: StudioVideoDailyRow[];
}

export interface StudioVideoItem {
  mediaKey: string;
  postId?: string;
  durationMs?: number;
  previewUrl?: string;
  views: number;
  monetized?: boolean;
}

export interface StudioVideoListPayload {
  kind: 'videoList';
  capturedAt: number;
  items: StudioVideoItem[];
}

export interface StudioPayoutEntry {
  /** UTC 日期 YYYY-MM-DD（发放日期） */
  payoutDate: string;
  /** 实发金额（美元） */
  amountUsd: number;
}

export interface StudioRewardsSnapshot {
  capturedAt: number;
  /** 是否已开通原创内容奖励 */
  enrolled: boolean;
  totalEarnedUsd?: number;
  nextPayoutDate?: string;
  payouts: StudioPayoutEntry[];
}

export type ParsedStudioEvent =
  | StudioOverviewPayload
  | StudioContentPayload
  | StudioAudiencePayload
  | StudioVideoMetricsPayload
  | StudioVideoListPayload;

function toNonNegInt(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw));
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw.replace(/,/g, ''));
    if (Number.isFinite(n)) return Math.max(0, Math.round(n));
  }
  return 0;
}

function toOptionalCount(raw: unknown): number | undefined {
  if (typeof raw === 'number')
    return Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : undefined;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw.replace(/,/g, ''));
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
  }
  return undefined;
}

function utcDateKey(msOrIso: unknown): string | null {
  if (typeof msOrIso === 'number' && Number.isFinite(msOrIso) && msOrIso > 1_000_000_000_000) {
    return new Date(msOrIso).toISOString().slice(0, 10);
  }
  if (typeof msOrIso === 'string' && msOrIso.trim()) {
    const ms = Date.parse(msOrIso);
    if (Number.isFinite(ms)) return new Date(ms).toISOString().slice(0, 10);
  }
  return null;
}

function isTruthyFlag(value: unknown): boolean {
  return value === true || value === 'true' || value === 1;
}

function emptyDailyRow(date: string): StudioDailyRow {
  return {
    date,
    impressions: 0,
    verifiedImpressions: 0,
    homeLinger: 0,
    likes: 0,
    replies: 0,
    retweets: 0,
    quotes: 0,
    bookmarks: 0,
    shares: 0,
    profileVisits: 0,
    follows: 0,
    unfollows: 0,
    postsCreated: 0,
    repliesCreated: 0,
    quotesCreated: 0,
    notInterested: 0,
    mutes: 0,
    videoViews: 0,
    mediaViews: 0,
  };
}

function parseOverview(body: Json, now: number): StudioOverviewPayload | null {
  const result = body?.data?.viewer_v2?.user_results?.result;
  if (!result || typeof result !== 'object') return null;

  const byDate = new Map<string, StudioDailyRow>();
  const ensure = (date: string): StudioDailyRow => {
    let row = byDate.get(date);
    if (!row) {
      row = emptyDailyRow(date);
      byDate.set(date, row);
    }
    return row;
  };

  const series = Array.isArray(result.current_time_series) ? result.current_time_series : [];
  for (const point of series) {
    const date = utcDateKey(point?.timestamp);
    if (!date) continue;
    const count = toNonNegInt(point?.count);
    if (count === 0) continue;
    const verified = isTruthyFlag(point?.is_engaging_user_verified);
    const row = ensure(date);
    switch (point?.engagement_type) {
      case 'Displayed':
        row.impressions += count;
        if (verified) row.verifiedImpressions += count;
        break;
      case 'HomeLinger':
        row.homeLinger += count;
        break;
      case 'Fav':
      case 'ArchivalFavorite':
        row.likes += count;
        break;
      case 'Reply':
        row.replies += count;
        break;
      case 'Retweet':
      case 'ArchivalRetweet':
        row.retweets += count;
        break;
      case 'QuoteTweet':
        row.quotes += count;
        break;
      case 'Bookmark':
        row.bookmarks += count;
        break;
      case 'Share':
        row.shares += count;
        break;
      case 'ProfilePic':
        row.profileVisits += count;
        break;
      case 'Follow':
        row.follows += count;
        break;
      case 'Unfollow':
        row.unfollows += count;
        break;
      case 'TweetCreate':
        row.postsCreated += count;
        break;
      case 'ReplyCreate':
        row.repliesCreated += count;
        break;
      case 'QuoteCreate':
        row.quotesCreated += count;
        break;
      case 'NotInterested':
        row.notInterested += count;
        break;
      case 'Mute':
        row.mutes += count;
        break;
      default:
        break;
    }
  }

  // legacy_current_metrics 补全 VideoViews / MediaViews，并在 current_time_series 缺失 Follow/Unfollow 时兜底
  const legacy = Array.isArray(result.legacy_current_metrics) ? result.legacy_current_metrics : [];
  for (const day of legacy) {
    const date = utcDateKey(day?.timestamp?.iso8601_time ?? day?.timestamp);
    if (!date) continue;
    const row = ensure(date);
    const values = Array.isArray(day?.metric_values) ? day.metric_values : [];
    for (const metric of values) {
      const value = toNonNegInt(metric?.metric_value);
      if (metric?.metric_type === 'VideoViews') row.videoViews = Math.max(row.videoViews, value);
      if (metric?.metric_type === 'MediaViews') row.mediaViews = Math.max(row.mediaViews, value);
      if (metric?.metric_type === 'Follows' && row.follows === 0) row.follows = value;
      if (metric?.metric_type === 'Unfollows' && row.unfollows === 0) row.unfollows = value;
    }
  }

  const followers = {
    total: toOptionalCount(result?.relationship_counts?.followers),
    verified: toOptionalCount(result?.verified_follower_count),
    active: toOptionalCount(result?.author_follower_metrics?.active_followers),
    activeVerified: toOptionalCount(result?.author_follower_metrics?.active_verified_followers),
    realtimeActive: toOptionalCount(result?.realtime_active_followers?.active_count),
  };

  const daily = [...byDate.values()].toSorted((a, b) => a.date.localeCompare(b.date));
  if (daily.length === 0 && followers.total === undefined && followers.verified === undefined) {
    return null;
  }
  return { kind: 'overview', capturedAt: now, daily, followers };
}

function emptyContentMetrics(): StudioContentMetrics {
  return {
    impressions: 0,
    likes: 0,
    engagements: 0,
    bookmarks: 0,
    shares: 0,
    follows: 0,
    replies: 0,
    retweets: 0,
    profileVisits: 0,
    detailExpands: 0,
    urlClicks: 0,
    hashtagClicks: 0,
    permalinkClicks: 0,
    mediaViews: 0,
    videoViews: 0,
  };
}

function parseContentMediaKind(raw: unknown): StudioContentMediaKind {
  if (!Array.isArray(raw) || raw.length === 0) return 'none';
  const kinds = new Set<StudioContentMediaKind>();
  for (const item of raw) {
    const type = String(item?.type ?? item?.media_info?.__typename ?? '').toLowerCase();
    if (type.includes('photo') || type.includes('image')) kinds.add('photo');
    else if (type.includes('gif')) kinds.add('gif');
    else if (type.includes('video')) kinds.add('video');
    else kinds.add('photo');
  }
  if (kinds.size === 0) return 'none';
  if (kinds.size > 1) return 'mixed';
  return [...kinds][0]!;
}

function parseContent(body: Json, now: number): StudioContentPayload | null {
  const userResult = body?.data?.viewer_v2?.user_results?.result;
  const list = Array.isArray(userResult?.tweets_results) ? userResult.tweets_results : null;
  if (!list) return null;

  let selfHandle: string | undefined =
    typeof userResult?.core?.screen_name === 'string' && userResult.core.screen_name
      ? userResult.core.screen_name.toLowerCase()
      : undefined;

  const items: StudioContentItem[] = [];
  for (const entry of list) {
    const tweet = entry?.result ?? entry;
    if (!tweet || typeof tweet !== 'object') continue;
    const postId = typeof tweet.rest_id === 'string' ? tweet.rest_id : '';
    if (!/^\d{1,20}$/.test(postId)) continue;

    if (!selfHandle) {
      const handle = tweet?.core?.user_results?.result?.core?.screen_name;
      if (typeof handle === 'string' && handle) selfHandle = handle.toLowerCase();
    }

    const details = tweet.details ?? {};
    const createdAt = toOptionalCount(details.created_at_ms);
    if (!createdAt) continue;

    const fullText = typeof details.full_text === 'string' ? details.full_text : '';
    const displayRange = Array.isArray(details.display_text_range)
      ? details.display_text_range
      : null;
    const isReply =
      Boolean(tweet.reply_to_results) ||
      Boolean(tweet.legacy?.in_reply_to_status_id_str) ||
      (typeof displayRange?.[0] === 'number' && displayRange[0] > 0 && fullText.startsWith('@'));

    const articleResult = tweet?.article?.article_results?.result;
    const articleTitle =
      typeof articleResult?.title === 'string' && articleResult.title.trim()
        ? articleResult.title.trim().slice(0, 160)
        : undefined;
    const urlEntities = Array.isArray(tweet.url_entities) ? tweet.url_entities : [];
    const hasArticleUrl = urlEntities.some((u: Json) =>
      String(u?.expanded_url ?? u?.url ?? '').includes('/i/article/'),
    );
    const isArticle = Boolean(articleTitle || hasArticleUrl);

    const metrics = emptyContentMetrics();
    const rawMetrics = Array.isArray(tweet.organic_metrics_total)
      ? tweet.organic_metrics_total
      : [];
    for (const metric of rawMetrics) {
      const value = toNonNegInt(metric?.metric_value);
      switch (metric?.metric_type) {
        case 'Impressions':
          metrics.impressions = value;
          break;
        case 'Likes':
          metrics.likes = value;
          break;
        case 'Engagements':
          metrics.engagements = value;
          break;
        case 'Bookmark':
          metrics.bookmarks = value;
          break;
        case 'Share':
          metrics.shares = value;
          break;
        case 'Follows':
          metrics.follows = value;
          break;
        case 'Replies':
          metrics.replies = value;
          break;
        case 'Retweets':
          metrics.retweets = value;
          break;
        case 'ProfileVisits':
          metrics.profileVisits = value;
          break;
        case 'DetailExpands':
          metrics.detailExpands = value;
          break;
        case 'UrlClicks':
          metrics.urlClicks = value;
          break;
        case 'HashtagClicks':
          metrics.hashtagClicks = value;
          break;
        case 'PermalinkClicks':
          metrics.permalinkClicks = value;
          break;
        case 'MediaViews':
          metrics.mediaViews = value;
          break;
        case 'VideoViews':
          metrics.videoViews = value;
          break;
        default:
          break;
      }
    }

    const media = parseContentMediaKind(tweet.media_entities2);
    items.push({
      postId,
      createdAt,
      text: (articleTitle ?? fullText).trim().slice(0, 400),
      isReply,
      isArticle,
      ...(articleTitle ? { articleTitle } : {}),
      media,
      hasUrl: urlEntities.length > 0 || metrics.urlClicks > 0,
      metrics,
    });
  }

  if (items.length === 0) return null;
  return {
    kind: 'content',
    capturedAt: now,
    ...(selfHandle ? { selfHandle } : {}),
    items,
  };
}

/** X 客户端 App ID 映射（实测 + 公开常见官方客户端 ID）。 */
function deviceBucket(clientAppId: unknown): 'ios' | 'android' | 'web' | 'other' {
  const id =
    typeof clientAppId === 'string' || typeof clientAppId === 'number' ? String(clientAppId) : '';
  if (id === '129032' || id === '191841' || id === '311689') return 'ios';
  if (id === '258901' || id === '258902') return 'android';
  if (id === '3033300' || id === '3033301' || id === '268278') return 'web';
  return 'other';
}

function parseAudience(body: Json, now: number): StudioAudiencePayload | null {
  const result = body?.data?.viewer_v2?.user_results?.result;
  if (!result || typeof result !== 'object') return null;

  const hourlyMap = new Map<string, number>();
  const organic = Array.isArray(result.organic_metrics_time_series)
    ? result.organic_metrics_time_series
    : [];
  for (const point of organic) {
    const iso = point?.timestamp?.iso8601_time;
    if (typeof iso !== 'string' || !iso) continue;
    const values = Array.isArray(point?.metric_values) ? point.metric_values : [];
    let sum = 0;
    for (const mv of values) sum += toNonNegInt(mv?.metric_value);
    if (sum > 0) hourlyMap.set(iso, (hourlyMap.get(iso) ?? 0) + sum);
  }

  const countryMap = new Map<string, number>();
  const countrySeries = Array.isArray(result.uec_country_metrics_daily_time_series_count)
    ? result.uec_country_metrics_daily_time_series_count
    : [];
  for (const point of countrySeries) {
    const code = typeof point?.country === 'string' ? point.country.trim().toUpperCase() : '';
    const count = toNonNegInt(point?.count);
    if (code && count > 0) countryMap.set(code, (countryMap.get(code) ?? 0) + count);
  }

  let inNetworkCount = 0;
  let outOfNetworkCount = 0;
  const devices = { ios: 0, android: 0, web: 0, other: 0 };
  const ages: Record<string, number> = {};
  const genders: Record<string, number> = {};

  const uec = Array.isArray(result.uec_metrics_daily_time_series_count)
    ? result.uec_metrics_daily_time_series_count
    : [];
  for (const point of uec) {
    const count = toNonNegInt(point?.count);
    if (count === 0) continue;
    if (point?.is_in_network !== undefined) {
      if (isTruthyFlag(point.is_in_network)) inNetworkCount += count;
      else outOfNetworkCount += count;
    }
    if (point?.client_app_id !== undefined) {
      devices[deviceBucket(point.client_app_id)] += count;
    }
    if (typeof point?.age === 'string' && point.age) {
      ages[point.age] = (ages[point.age] ?? 0) + count;
    }
    if (typeof point?.gender === 'string' && point.gender) {
      genders[point.gender] = (genders[point.gender] ?? 0) + count;
    }
  }

  const hourlyActivity = [...hourlyMap.entries()]
    .map(([isoHour, count]) => ({ isoHour, count }))
    .toSorted((a, b) => a.isoHour.localeCompare(b.isoHour));
  const countries = [...countryMap.entries()]
    .map(([code, count]) => ({ code, count }))
    .toSorted((a, b) => b.count - a.count)
    .slice(0, 20);

  if (
    hourlyActivity.length === 0 &&
    countries.length === 0 &&
    inNetworkCount + outOfNetworkCount === 0
  ) {
    return null;
  }

  return {
    kind: 'audience',
    capturedAt: now,
    hourlyActivity,
    countries,
    inNetworkCount,
    outOfNetworkCount,
    devices,
    ages,
    genders,
  };
}

function parseVideoMetrics(body: Json, now: number): StudioVideoMetricsPayload | null {
  const result = body?.data?.viewer_v2?.user_results?.result;
  const rows = result?.media_metrics_time_series_for_publisher?.metric_values;
  if (!Array.isArray(rows)) return null;

  const daily: StudioVideoDailyRow[] = [];
  for (const entry of rows) {
    const date = utcDateKey(entry?.timestamp);
    if (!date) continue;
    const row: StudioVideoDailyRow = {
      date,
      start: 0,
      p25: 0,
      p50: 0,
      p75: 0,
      complete: 0,
      views: 0,
      watchTimeMs: 0,
    };
    const values = Array.isArray(entry?.metric_values) ? entry.metric_values : [];
    for (const metric of values) {
      const value = toNonNegInt(metric?.metric_value);
      switch (metric?.metric_type) {
        case 'PlaybackStart':
          row.start = value;
          break;
        case 'Playback25':
          row.p25 = value;
          break;
        case 'Playback50':
          row.p50 = value;
          break;
        case 'Playback75':
          row.p75 = value;
          break;
        case 'PlaybackComplete':
          row.complete = value;
          break;
        case 'VideoView':
          row.views = value;
          break;
        case 'WatchTime':
          row.watchTimeMs = value;
          break;
        default:
          break;
      }
    }
    daily.push(row);
  }
  if (daily.length === 0) return null;
  return {
    kind: 'videoMetrics',
    capturedAt: now,
    daily: daily.toSorted((a, b) => a.date.localeCompare(b.date)),
  };
}

function parseVideoList(body: Json, now: number): StudioVideoListPayload | null {
  const mediaResults =
    body?.data?.viewer_v2?.user_results?.result?.get_media_filtered?.media_results;
  if (!Array.isArray(mediaResults)) return null;

  const items: StudioVideoItem[] = [];
  for (const entry of mediaResults) {
    const result = entry?.result ?? entry;
    const mediaKey = typeof result?.media_key === 'string' ? result.media_key : '';
    if (!mediaKey) continue;
    const postId = result?.get_media_posts_results?.[0]?.rest_id;
    const durationMs = toOptionalCount(result?.media_info?.duration_millis);
    const previewUrl = result?.media_info?.preview_image?.original_img_url;
    items.push({
      mediaKey,
      ...(typeof postId === 'string' && /^\d{1,20}$/.test(postId) ? { postId } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
      ...(typeof previewUrl === 'string' && previewUrl.startsWith('https://')
        ? { previewUrl }
        : {}),
      views: toNonNegInt(result?.public_video_view_count),
      ...(typeof result?.monetized === 'boolean' ? { monetized: result.monetized } : {}),
    });
  }
  if (items.length === 0) return null;
  return { kind: 'videoList', capturedAt: now, items };
}

/** 统一分发入口：按 GraphQL operationName 解析创作者工作室后台接口。 */
export function parseStudioResponse(
  operation: string | null | undefined,
  body: unknown,
  now = Date.now(),
): ParsedStudioEvent | null {
  if (!operation || !body || typeof body !== 'object') return null;
  try {
    switch (operation) {
      case 'accountOverviewDailyQuery':
        return parseOverview(body, now);
      case 'contentPageQuery':
        return parseContent(body, now);
      case 'audienceOverviewDataQuery':
        return parseAudience(body, now);
      case 'mediaMetricsQuery':
        return parseVideoMetrics(body, now);
      case 'videoListProviderQuery':
        return parseVideoList(body, now);
      default:
        return null;
    }
  } catch {
    return null;
  }
}

const USD_AMOUNT_RE = /^\$([\d,]+(?:\.\d{1,2})?)$/;
const EN_DATE_RE = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2}),\s*(\d{4})$/i;
const ZH_DATE_RE = /^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const MONTH_INDEX: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function parseUsd(line: string): number | null {
  const match = USD_AMOUNT_RE.exec(line.trim());
  if (!match?.[1]) return null;
  const value = Number(match[1].replace(/,/g, ''));
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : null;
}

function parseDisplayDate(line: string): string | null {
  const trimmed = line.trim();
  const iso = ISO_DATE_RE.exec(trimmed);
  if (iso) return trimmed;
  const en = EN_DATE_RE.exec(trimmed);
  if (en) {
    const month = MONTH_INDEX[en[1]!.toLowerCase()];
    const day = Number(en[2]);
    const year = Number(en[3]);
    if (month && day >= 1 && day <= 31 && year >= 2020 && year <= 2100) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const zh = ZH_DATE_RE.exec(trimmed);
  if (zh) {
    const year = Number(zh[1]);
    const month = Number(zh[2]);
    const day = Number(zh[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 2020 && year <= 2100) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return null;
}

const TOTAL_LABEL_RE = /^(累计收益发放|total\s+payouts?|lifetime\s+payouts?|total\s+earned)$/i;
const NEXT_DATE_LABEL_RE = /^(下次发放日期|next\s+payout\s+date)$/i;
const NOT_ELIGIBLE_RE = /(not\s+eligible|不符合条件|尚未符合|开通|join\s+now|get\s+verified)/i;

/**
 * 解析 `/i/jf/creators/original_content_rewards` 主列提取的文本行。
 * 兼容中英文界面，识别总实发金额、下次发放日、每期 `(amountUsd, payoutDate)` 与未开通态。
 */
export function parseRewardsDomLines(
  lines: readonly string[],
  now = Date.now(),
): StudioRewardsSnapshot | null {
  const cleaned = lines.map((l) => l.trim()).filter(Boolean);
  if (cleaned.length === 0) return null;

  let totalEarnedUsd: number | undefined;
  let nextPayoutDate: string | undefined;
  const payouts: StudioPayoutEntry[] = [];
  const seenDates = new Set<string>();

  for (let i = 0; i < cleaned.length; i += 1) {
    const line = cleaned[i]!;
    if (TOTAL_LABEL_RE.test(line)) {
      const prevUsd = i > 0 ? parseUsd(cleaned[i - 1]!) : null;
      const nextUsd = i + 1 < cleaned.length ? parseUsd(cleaned[i + 1]!) : null;
      if (prevUsd !== null) totalEarnedUsd = prevUsd;
      else if (nextUsd !== null) totalEarnedUsd = nextUsd;
      continue;
    }
    if (NEXT_DATE_LABEL_RE.test(line) && i + 1 < cleaned.length) {
      const date = parseDisplayDate(cleaned[i + 1]!);
      if (date) nextPayoutDate = date;
      continue;
    }
    const usd = parseUsd(line);
    if (usd !== null && i + 1 < cleaned.length) {
      const nextLine = cleaned[i + 1]!;
      // 跳过累计金额（它后面紧跟「累计收益发放」而不是具体发放日期）
      if (TOTAL_LABEL_RE.test(nextLine)) continue;
      const date = parseDisplayDate(nextLine);
      if (date && !seenDates.has(date)) {
        seenDates.add(date);
        payouts.push({ payoutDate: date, amountUsd: usd });
      }
    }
  }

  const enrolled =
    totalEarnedUsd !== undefined || payouts.length > 0 || nextPayoutDate !== undefined;
  const mentionsNotEligible = cleaned.some((l) => NOT_ELIGIBLE_RE.test(l));
  if (!enrolled && !mentionsNotEligible) return null;

  return {
    capturedAt: now,
    enrolled,
    ...(totalEarnedUsd !== undefined ? { totalEarnedUsd } : {}),
    ...(nextPayoutDate ? { nextPayoutDate } : {}),
    payouts: payouts.toSorted((a, b) => b.payoutDate.localeCompare(a.payoutDate)),
  };
}
