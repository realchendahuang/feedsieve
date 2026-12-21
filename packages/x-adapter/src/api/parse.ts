/**
 * X GraphQL 响应解析器。
 *
 * 机制来源：PureTwitter 的 XHR 钩子方案，
 * 以 TypeScript 重写并类型化。网络 JSON 比 DOM 稳定一个数量级，
 * 且能拿到 DOM 拿不到的字段：rest_id（x_user_id）、bio、following。
 *
 * 纯函数：输入 URL + 已 JSON.parse 的响应体，输出结构化数据。
 * 响应形状变化时这里安全失败（返回空结果），绝不 throw。
 */

/**
 * 账号公开统计。X 在 2026-09 起把这些字段从 `legacy` 移到了
 * `relationship_counts` / `tweet_counts` / `core.created_at` / `privacy`，
 * 解析时两种形状都认（2026-10-29 真实抓包确认新形状，见 fixtures/x/graphql）。
 */
export interface ParsedUserStats {
  followers?: number;
  /** 该账号关注了多少人（不是「我是否关注他」，那个是 author.following）。 */
  followingCount?: number;
  tweets?: number;
  /** 注册时间，Unix 毫秒。 */
  createdAt?: number;
  isProtected?: boolean;
  isBlueVerified?: boolean;
}

export interface ParsedTweetAuthor {
  handle: string;
  /** X 内部数字用户 ID。拉黑 API 需要它，DOM 只能拿到 handle。 */
  xUserId?: string;
  displayName?: string;
  bio?: string;
  following?: boolean;
  /** 注意：历史原因这里放的是**推文**语言（legacy.lang），检测管线依赖它。 */
  lang?: string;
  stats?: ParsedUserStats;
  /** 头像地址（`avatar.image_url`，旧响应是 `legacy.profile_image_url_https`）。 */
  avatarUrl?: string;
}

/** 推文互动指标。字段缺失表示响应里没有，不等于 0。 */
export interface ParsedTweetMetrics {
  views?: number;
  likes?: number;
  retweets?: number;
  replies?: number;
  quotes?: number;
  bookmarks?: number;
}

export type ParsedMediaKind = 'none' | 'photo' | 'video' | 'gif' | 'mixed';

export interface ParsedMediaItem {
  kind: 'photo' | 'video' | 'gif';
  /** 高清直链：图片为 name=orig，视频/GIF 为最高码率 video/mp4。 */
  url: string;
  /** 缩略图 / 视频封面地址（pbs.twimg.com）。 */
  previewUrl?: string;
  ext: 'jpg' | 'png' | 'webp' | 'mp4';
  bitrate?: number;
  width?: number;
  height?: number;
}

export interface ParsedTweet {
  postId?: string;
  author: ParsedTweetAuthor;
  text: string;
  isRetweet: boolean;
  isPromoted: boolean;
  /** 发帖时间，Unix 毫秒。 */
  createdAt?: number;
  metrics: ParsedTweetMetrics;
  media: ParsedMediaKind;
  /** 第一张图片或视频封面的地址；没有媒体时缺省。 */
  mediaUrl?: string;
  /** 全部可下载媒体项（原图 / 最高码率 MP4 / GIF）。 */
  mediaItems?: ParsedMediaItem[];
  isReply: boolean;
  /** 回复的那条帖子的 ID（legacy.in_reply_to_status_id_str）；AI 味检测用来配对原帖。 */
  inReplyToId?: string;
  /** 回复的那个账号（legacy.in_reply_to_screen_name）。 */
  inReplyToHandle?: string;
  isQuote: boolean;
  /** X 标记的可能敏感内容（legacy.possibly_sensitive，多为成人图片/视频）：不进热榜。 */
  possiblySensitive?: boolean;
  /** 来自个人主页的置顶条目（TimelinePinEntry）。 */
  isPinned?: boolean;
  /** X 长文章（Article）元数据。 */
  isArticle?: boolean;
  articleTitle?: string;
  articlePreview?: string;
}

/** UserByScreenName 等资料端点解析出的账号。 */
export interface ParsedProfileUser {
  handle: string;
  xUserId?: string;
  displayName?: string;
  bio?: string;
  following?: boolean;
  blocking?: boolean;
  avatarUrl?: string;
  stats: ParsedUserStats;
}

export interface ParsedListMember {
  xUserId: string;
  handle: string;
  blocking?: boolean;
}

export interface ParsedFollowingAccount {
  handle: string;
  xUserId?: string;
}

/** X「关于此账号 / AboutAccountQuery」公开透明度元数据。 */
export interface ParsedAboutProfile {
  handle: string;
  xUserId?: string;
  accountBasedIn?: string;
  isLocationAccurate?: boolean;
  signupSource?: string;
  createdAt?: number;
  usernameChangesCount?: number;
}

export interface ParsedApiData {
  tweets: ParsedTweet[];
  promoted: ParsedTweet[];
  listMembers: ParsedListMember[];
  following: ParsedFollowingAccount[];
  /** Following 分页的底部 cursor；无 cursor 表示已到末页。 */
  followingCursor?: string;
  /** MAIN-world bridge 回填的原始请求 URL，用于用户显式启动全量同步后继续分页。 */
  sourceUrl?: string;
  /** 当前登录账号（来自 settings.json 响应）。 */
  selfHandle?: string;
  /** 资料端点（UserByScreenName）返回的账号。 */
  users: ParsedProfileUser[];
  /** AboutAccountQuery 或用户资料内联的账号属地/透明度数据。 */
  aboutProfiles?: ParsedAboutProfile[];
  /** 命中的端点类别，便于调试与统计。 */
  matchedEndpoints: string[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

/** 每次返回新数组：解析函数会 push 进这些数组，共享常量会把结果串到下一次调用。 */
function emptyData(): ParsedApiData {
  return {
    tweets: [],
    promoted: [],
    listMembers: [],
    following: [],
    users: [],
    matchedEndpoints: [],
  };
}

interface ParsedUserResult {
  handle: string;
  xUserId?: string;
  displayName?: string;
  bio?: string;
  following?: boolean;
  blocking?: boolean;
  avatarUrl?: string;
  stats: ParsedUserStats;
}

function toCount(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value);
  return undefined;
}

/**
 * X 的时间格式 `Thu Oct 29 15:34:15 +0000 2026` 或新版 x-web 的 Unix 毫秒数字 `created_at_ms` → Unix 毫秒。
 */
function toTimestamp(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.round(value < 1e12 ? value * 1000 : value);
  }
  if (typeof value !== 'string') return undefined;
  if (/^\d{10,16}$/.test(value)) {
    const num = Number(value);
    if (Number.isFinite(num) && num > 0) return Math.round(num < 1e12 ? num * 1000 : num);
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : undefined;
}

function parseUserStats(result: Json): ParsedUserStats {
  const legacy = result?.legacy;
  const followers = toCount(result?.relationship_counts?.followers ?? legacy?.followers_count);
  const followingCount = toCount(result?.relationship_counts?.following ?? legacy?.friends_count);
  const tweets = toCount(result?.tweet_counts?.tweets ?? legacy?.statuses_count);
  const createdAt = toTimestamp(
    result?.core?.created_at_ms ?? result?.core?.created_at ?? legacy?.created_at,
  );
  const isProtected = result?.privacy?.protected ?? legacy?.protected;
  const rawBlueVerified = result?.is_blue_verified ?? result?.verification?.is_blue_verified;
  const verifiedType = result?.verification?.verified_type ?? result?.verified_type;
  const hasVerifiedType =
    typeof verifiedType === 'string' &&
    verifiedType.trim().length > 0 &&
    verifiedType.trim().toLowerCase() !== 'none';
  const isBlueVerified =
    rawBlueVerified === true || hasVerifiedType
      ? true
      : typeof rawBlueVerified === 'boolean'
        ? rawBlueVerified
        : undefined;
  return {
    ...(followers !== undefined ? { followers } : {}),
    ...(followingCount !== undefined ? { followingCount } : {}),
    ...(tweets !== undefined ? { tweets } : {}),
    ...(createdAt !== undefined ? { createdAt } : {}),
    ...(typeof isProtected === 'boolean' ? { isProtected } : {}),
    ...(typeof isBlueVerified === 'boolean' ? { isBlueVerified } : {}),
  };
}

function mediaEntitiesOf(result: Json): Json[] {
  const legacyMedia = result?.legacy?.extended_entities?.media;
  if (Array.isArray(legacyMedia) && legacyMedia.length > 0) return legacyMedia;
  const xwebMedia = result?.media_entities2;
  if (Array.isArray(xwebMedia) && xwebMedia.length > 0) return xwebMedia;
  return [];
}

function parseMediaKind(result: Json): ParsedMediaKind {
  const media = mediaEntitiesOf(result);
  const kinds = new Set<ParsedMediaKind>();
  for (const item of media) {
    if (item?.type === 'photo') kinds.add('photo');
    else if (item?.type === 'video') kinds.add('video');
    else if (item?.type === 'animated_gif') kinds.add('gif');
  }
  if (kinds.size === 0) return 'none';
  if (kinds.size > 1) return 'mixed';
  return [...kinds][0] as ParsedMediaKind;
}

/** 第一个媒体的图片地址：照片是原图，视频 / GIF 是封面。 */
function firstMediaUrl(result: Json): string | undefined {
  const url = mediaEntitiesOf(result)[0]?.media_url_https;
  return typeof url === 'string' && url ? url : undefined;
}

const IMAGE_EXT_SET = new Set(['jpg', 'jpeg', 'png', 'webp']);
function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** 将 pbs.twimg.com/media/ 地址规范为 orig 原图直链，并识别扩展名。 */
export function toOriginalPhotoUrl(rawUrl: string): {
  url: string;
  ext: 'jpg' | 'png' | 'webp';
} | null {
  if (typeof rawUrl !== 'string' || !rawUrl || hasControlChar(rawUrl)) return null;
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'pbs.twimg.com' ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    if (!parsed.pathname || parsed.pathname === '/') return null;
    const formatParam = parsed.searchParams.get('format')?.toLowerCase() ?? '';
    const pathMatch = parsed.pathname.match(/\.([a-z0-9]+)$/i);
    const rawExt = IMAGE_EXT_SET.has(formatParam)
      ? formatParam
      : pathMatch?.[1] && IMAGE_EXT_SET.has(pathMatch[1].toLowerCase())
        ? pathMatch[1].toLowerCase()
        : 'jpg';
    const ext = rawExt === 'jpeg' ? 'jpg' : (rawExt as 'jpg' | 'png' | 'webp');
    if (pathMatch) {
      parsed.search = `format=${ext}&name=orig`;
      parsed.pathname = parsed.pathname.replace(/\.[a-z0-9]+$/i, '');
    } else {
      parsed.searchParams.set('format', ext);
      parsed.searchParams.set('name', 'orig');
    }
    return { url: parsed.toString(), ext };
  } catch {
    return null;
  }
}

function isAllowedPreviewUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string' || !rawUrl || hasControlChar(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'pbs.twimg.com' &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

function isAllowedVideoCdnUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string' || !rawUrl || hasControlChar(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'video.twimg.com' &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

function parseOriginalSize(item: Json): { width?: number; height?: number } {
  const w = item?.original_info?.width;
  const h = item?.original_info?.height;
  return {
    ...(typeof w === 'number' && Number.isFinite(w) && w > 0 ? { width: Math.round(w) } : {}),
    ...(typeof h === 'number' && Number.isFinite(h) && h > 0 ? { height: Math.round(h) } : {}),
  };
}

/** 提取全部可下载媒体项（照片 orig 原图 / 视频最高码率 mp4 / GIF mp4），按规范 URL 去重。 */
export function parseMediaItems(result: Json): ParsedMediaItem[] {
  const media = mediaEntitiesOf(result);
  const out: ParsedMediaItem[] = [];
  const seenUrls = new Set<string>();
  for (const item of media) {
    if (out.length >= 8) break;
    if (!item || typeof item !== 'object') continue;
    const type = item.type;
    const rawPreview = isAllowedPreviewUrl(item.media_url_https) ? item.media_url_https : undefined;
    const size = parseOriginalSize(item);
    if (type === 'photo' && rawPreview) {
      const normalized = toOriginalPhotoUrl(rawPreview);
      if (normalized && !seenUrls.has(normalized.url)) {
        seenUrls.add(normalized.url);
        out.push({
          kind: 'photo',
          url: normalized.url,
          previewUrl: rawPreview,
          ext: normalized.ext,
          ...size,
        });
      }
      continue;
    }
    if (type === 'video' || type === 'animated_gif') {
      const variants = Array.isArray(item.video_info?.variants) ? item.video_info.variants : [];
      let best: { url: string; bitrate?: number } | null = null;
      for (const variant of variants) {
        if (!variant || typeof variant !== 'object') continue;
        if (variant.content_type !== 'video/mp4') continue;
        if (!isAllowedVideoCdnUrl(variant.url)) continue;
        const bitrate =
          typeof variant.bitrate === 'number' &&
          Number.isFinite(variant.bitrate) &&
          variant.bitrate >= 0
            ? Math.round(variant.bitrate)
            : undefined;
        if (!best || (bitrate ?? -1) > (best.bitrate ?? -1)) {
          best = { url: variant.url, ...(bitrate !== undefined ? { bitrate } : {}) };
        }
      }
      if (best && !seenUrls.has(best.url)) {
        seenUrls.add(best.url);
        out.push({
          kind: type === 'animated_gif' ? 'gif' : 'video',
          url: best.url,
          ...(rawPreview ? { previewUrl: rawPreview } : {}),
          ext: 'mp4',
          ...(best.bitrate !== undefined ? { bitrate: best.bitrate } : {}),
          ...size,
        });
      }
    }
  }
  return out;
}

/** 长帖全文：`note_tweet.note_tweet_results.result.text`；不是长帖时返回 undefined。 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function noteTweetText(result: any): string | undefined {
  const text = result?.note_tweet?.note_tweet_results?.result?.text;
  return typeof text === 'string' && text.trim() ? text : undefined;
}

/** X 长文章元数据（article.article_results.result）：抽标题、摘要与封面图。 */
function parseArticleMeta(result: Json): {
  title?: string;
  preview?: string;
  coverUrl?: string;
} | null {
  const article = result?.article?.article_results?.result;
  if (!article || typeof article !== 'object') return null;
  const title =
    typeof article.title === 'string' && article.title.trim() ? article.title.trim() : undefined;
  const preview =
    typeof article.preview_text === 'string' && article.preview_text.trim()
      ? article.preview_text.trim()
      : undefined;
  const coverUrl =
    typeof article?.cover_media?.media_info?.original_img_url === 'string' &&
    article.cover_media.media_info.original_img_url.startsWith('https://')
      ? (article.cover_media.media_info.original_img_url as string)
      : undefined;
  if (!title && !preview && !coverUrl) return null;
  return { title, preview, coverUrl };
}

function parseTweetMetrics(result: Json): ParsedTweetMetrics {
  const legacy = result?.legacy;
  const counts = result?.counts;
  const entries: [keyof ParsedTweetMetrics, unknown][] = [
    ['views', result?.views?.count],
    ['likes', counts?.favorite_count ?? legacy?.favorite_count],
    ['retweets', counts?.retweet_count ?? legacy?.retweet_count],
    ['replies', counts?.reply_count ?? legacy?.reply_count],
    ['quotes', counts?.quote_count ?? legacy?.quote_count],
    ['bookmarks', counts?.bookmark_count ?? legacy?.bookmark_count],
  ];
  const metrics: ParsedTweetMetrics = {};
  for (const [key, raw] of entries) {
    const value = toCount(raw);
    if (value !== undefined) metrics[key] = value;
  }
  return metrics;
}

/**
 * X 在 2026-09 将 User 的 legacy 字段拆到了 core / profile_bio /
 * relationship_perspectives；一段迁移期内两种响应会并存。
 */
function parseUserResult(result: Json): ParsedUserResult | null {
  const legacy = result?.legacy;
  const core = result?.core;
  const relationship = result?.relationship_perspectives;
  const handle: string | undefined = legacy?.screen_name ?? core?.screen_name;
  if (!handle) return null;
  const xUserId = result?.rest_id;
  const displayName = legacy?.name ?? core?.name;
  const bio = legacy?.description ?? result?.profile_bio?.description;
  const following = legacy?.following ?? relationship?.following;
  const blocking = legacy?.blocking ?? relationship?.blocking;
  const avatarUrl = result?.avatar?.image_url ?? legacy?.profile_image_url_https;
  return {
    handle,
    ...(xUserId ? { xUserId: String(xUserId) } : {}),
    ...(displayName ? { displayName } : {}),
    ...(typeof bio === 'string' ? { bio } : {}),
    ...(typeof following === 'boolean' ? { following } : {}),
    ...(typeof blocking === 'boolean' ? { blocking } : {}),
    ...(typeof avatarUrl === 'string' && avatarUrl ? { avatarUrl } : {}),
    stats: parseUserStats(result),
  };
}

function emptyWith(matchedEndpoints: string[]): ParsedApiData {
  return { ...emptyData(), matchedEndpoints };
}

/** 单条 tweet result -> ParsedTweet。转推解包到内层（作者/文本取原推）。兼容旧版 legacy 与 2026-12 x-web Relay 结构。 */
export function parseTweetResult(result: Json, isPromoted = false): ParsedTweet | null {
  try {
    if (result?.__typename === 'TweetWithVisibilityResults') {
      result = result.tweet;
    }
    let isRetweet = false;
    const retweeted =
      result?.legacy?.retweeted_status_result?.result ??
      result?.legacy?.retweeted_status_results?.result ??
      result?.retweeted_status_results?.result;
    if (retweeted) {
      isRetweet = true;
      result = retweeted;
      if (result?.__typename === 'TweetWithVisibilityResults') {
        result = result.tweet;
      }
    }
    const legacy = result?.legacy;
    const details = result?.details;
    const user = parseUserResult(result?.core?.user_results?.result);
    if (!user) {
      return null;
    }
    const createdAt = toTimestamp(details?.created_at_ms ?? legacy?.created_at);
    const articleMeta = parseArticleMeta(result);
    const mediaUrl = firstMediaUrl(result) ?? articleMeta?.coverUrl;
    const mediaItems = parseMediaItems(result);
    const inReplyToId =
      typeof legacy?.in_reply_to_status_id_str === 'string' && legacy.in_reply_to_status_id_str
        ? (legacy.in_reply_to_status_id_str as string)
        : typeof result?.reply_to_results?.rest_id === 'string' && result.reply_to_results.rest_id
          ? (result.reply_to_results.rest_id as string)
          : undefined;
    const rawReplyHandle =
      typeof legacy?.in_reply_to_screen_name === 'string' && legacy.in_reply_to_screen_name
        ? legacy.in_reply_to_screen_name
        : (result?.reply_to_user_results?.result?.core?.screen_name ??
          result?.reply_to_user_results?.result?.legacy?.screen_name);
    const inReplyToHandle =
      typeof rawReplyHandle === 'string' && rawReplyHandle ? rawReplyHandle : undefined;
    const isReply =
      inReplyToId !== undefined ||
      inReplyToHandle !== undefined ||
      Boolean(result?.reply_to_user_results?.result || result?.reply_to_user_results?.rest_id) ||
      (typeof legacy?.in_reply_to_user_id_str === 'string' &&
        legacy.in_reply_to_user_id_str.length > 0);
    const isQuote =
      legacy?.is_quote_status === true ||
      Boolean(
        result?.quoted_tweet_results?.result ||
        result?.quoted_tweet_results?.rest_id ||
        result?.quoted_status_result?.result ||
        legacy?.quoted_status_permalink,
      );
    const possiblySensitive =
      legacy?.possibly_sensitive === true || result?.possibly_sensitive === true;
    return {
      postId: result?.rest_id,
      author: {
        handle: user.handle,
        ...(user.xUserId ? { xUserId: user.xUserId } : {}),
        ...(user.displayName ? { displayName: user.displayName } : {}),
        ...(typeof user.bio === 'string' ? { bio: user.bio } : {}),
        ...(typeof user.following === 'boolean' ? { following: user.following } : {}),
        lang: legacy?.lang,
        stats: user.stats,
        ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
      },
      // 长帖（Premium 的 note tweet）或 X 长文章：优先可读正文/标题摘要，避免只剩 t.co 短链
      text:
        noteTweetText(result) ??
        (articleMeta?.title
          ? articleMeta.preview
            ? `${articleMeta.title}\n${articleMeta.preview}`
            : articleMeta.title
          : undefined) ??
        details?.full_text ??
        legacy?.full_text ??
        '',
      isRetweet,
      isPromoted,
      ...(createdAt !== undefined ? { createdAt } : {}),
      metrics: parseTweetMetrics(result),
      media: parseMediaKind(result),
      ...(mediaUrl ? { mediaUrl } : {}),
      ...(mediaItems.length > 0 ? { mediaItems } : {}),
      isReply,
      ...(inReplyToId !== undefined ? { inReplyToId } : {}),
      ...(inReplyToHandle !== undefined ? { inReplyToHandle } : {}),
      isQuote,
      ...(possiblySensitive ? { possiblySensitive: true } : {}),
      ...(articleMeta ? { isArticle: true } : {}),
      ...(articleMeta?.title ? { articleTitle: articleMeta.title } : {}),
      ...(articleMeta?.preview ? { articlePreview: articleMeta.preview } : {}),
    };
  } catch {
    return null;
  }
}

function instructionType(instruction: Json): string {
  return String(instruction?.type ?? instruction?.__typename ?? '');
}

/**
 * 时间线的条目分散在多条 instruction 里：TweetDetail / UserOriginalsTimeline 的
 * 第一条是 TimelineClearCache，条目在后面的 TimelineAddEntries；个人主页置顶在
 * TimelinePinEntry.entry。只读 instructions[0] 会漏掉全部条目（2026-10-29 抓包确认；
 * 2026-12 x-web Relay 响应使用 __typename 代替 type）。
 */
function instructionEntries(instructions: Json): { entry: Json; pinned: boolean }[] {
  const out: { entry: Json; pinned: boolean }[] = [];
  for (const instruction of Array.isArray(instructions) ? instructions : []) {
    for (const entry of instruction?.entries ?? []) {
      out.push({ entry, pinned: false });
    }
    if (instructionType(instruction) === 'TimelinePinEntry' && instruction.entry) {
      out.push({ entry: instruction.entry, pinned: true });
    }
  }
  return out;
}

function isPromotedItem(entryId: string, itemContent: Json, container?: Json): boolean {
  return (
    entryId.startsWith('promoted-tweet') ||
    entryId.includes('promoted-tweet') ||
    Boolean(
      itemContent?.promotedMetadata ||
      itemContent?.promoted_metadata ||
      container?.promotedMetadata ||
      container?.promoted_metadata,
    )
  );
}

/** 所有带推文的时间线（详情、首页、列表、搜索、书签、个人主页）共用遍历。 */
function collectTimelineTweets(instructions: Json): ParsedTweet[] {
  const tweets: ParsedTweet[] = [];
  const push = (result: Json, isPromoted: boolean, isPinned: boolean): void => {
    const tweet = parseTweetResult(result, isPromoted);
    if (tweet) {
      tweets.push(isPinned ? { ...tweet, isPinned: true } : tweet);
    }
  };
  for (const { entry, pinned } of instructionEntries(instructions)) {
    const entryId: string = entry?.entryId ?? entry?.entry_id ?? '';
    const itemContent = entry?.content?.itemContent ?? entry?.content?.content;
    const result = itemContent?.tweet_results?.result;
    const items = entry?.content?.items;
    if (Array.isArray(items)) {
      // conversationthread-（详情页回复）、home-conversation-（首页对话）等模块条目；
      // who-to-follow 之类的用户模块没有 tweet_results，会在 parseTweetResult 里被跳过。
      for (const item of items) {
        const subEntryId = String(item?.entryId ?? item?.entry_id ?? '');
        const subContent = item?.item?.itemContent ?? item?.item?.content;
        const promoted =
          isPromotedItem(subEntryId, subContent, item?.item) ||
          isPromotedItem(entryId, itemContent, entry?.content);
        push(subContent?.tweet_results?.result, promoted, false);
      }
    } else if (result) {
      push(result, isPromotedItem(entryId, itemContent, entry?.content), pinned);
    }
  }
  return tweets;
}

function parseTweetDetail(body: Json): ParsedApiData {
  const instructions = body?.data?.threaded_conversation_with_injections_v2?.instructions;
  const data = emptyWith(['TweetDetail']);
  const all = collectTimelineTweets(instructions);
  data.tweets = all.filter((t) => !t.isPromoted);
  data.promoted = all.filter((t) => t.isPromoted);
  const focalResult =
    body?.data?.tweet_result_by_rest_id?.result ?? body?.data?.tweetResult?.result;
  if (focalResult) {
    const focal = parseTweetResult(focalResult, false);
    if (focal && (!focal.postId || !data.tweets.some((t) => t.postId === focal.postId))) {
      data.tweets.push(focal);
    }
  }
  return data;
}

function parseHomeTimeline(body: Json): ParsedApiData {
  const all = collectTimelineTweets(body?.data?.home?.home_timeline_urt?.instructions);
  const data = emptyWith(['HomeTimeline']);
  data.tweets = all.filter((t) => !t.isPromoted);
  data.promoted = all.filter((t) => t.isPromoted);
  return data;
}

function listFromBody(body: Json): Json {
  return body?.data?.list ?? body?.data?.list_by_rest_id_v2;
}

function parseListTimeline(body: Json): ParsedApiData {
  const all = collectTimelineTweets(listFromBody(body)?.tweets_timeline?.timeline?.instructions);
  const data = emptyWith(['ListLatestTweetsTimeline']);
  data.tweets = all.filter((t) => !t.isPromoted);
  data.promoted = all.filter((t) => t.isPromoted);
  return data;
}

function parseSearchTimeline(body: Json): ParsedApiData {
  const instructions = body?.data?.search_by_raw_query?.search_timeline?.timeline?.instructions;
  const all = collectTimelineTweets(instructions);
  const data = emptyWith(['SearchTimeline']);
  data.tweets = all.filter((t) => !t.isPromoted);
  data.promoted = all.filter((t) => t.isPromoted);
  return data;
}

function parseBookmarkTimeline(body: Json): ParsedApiData {
  const instructions =
    body?.data?.bookmark_timeline_v2?.timeline?.instructions ??
    body?.data?.bookmark_timeline_v2?.instructions ??
    body?.data?.bookmark_timeline?.timeline?.instructions ??
    body?.data?.bookmark_search_timeline?.timeline?.instructions ??
    body?.data?.bookmark_collection_timeline?.timeline?.instructions;
  const all = collectTimelineTweets(instructions);
  const data = emptyWith(['BookmarkTimeline']);
  data.tweets = all.filter((t) => !t.isPromoted);
  data.promoted = all.filter((t) => t.isPromoted);
  return data;
}

/**
 * 个人主页时间线，各 Tab 的响应形状相同（data.user.result.timeline.timeline 或 2026-12 x-web 的
 * user_result_by_screen_name / user_result_by_rest_id 下各 *_timeline / favorites_by_time_timeline_v2）。
 * 转帖 / 喜欢 Tab 里包含别人的帖子，解析时按原帖作者归属，不会算进主页主人的帖子。
 */
const TWEET_DETAIL_OPERATIONS = [
  'TweetDetail',
  'CachedFocalTweetQuery',
  'TweetResultById',
  'TweetResultByRestId',
] as const;

const HOME_TIMELINE_OPERATIONS = [
  'HomeTimeline',
  'HomeLatestTimeline',
  'HomeLatestTimelineQuery',
] as const;

const LIST_TIMELINE_OPERATIONS = ['ListLatestTweetsTimeline', 'ListTimeline'] as const;

const SEARCH_TIMELINE_OPERATIONS = ['SearchTimeline', 'SearchByRawQuery'] as const;

const USER_TIMELINE_OPERATIONS = [
  'UserOriginalsTimeline',
  'UserRepliesTimeline',
  'UserRepostsTimeline',
  'UserPhotoTimeline',
  'UserVideoTimeline',
  'UserArticlesTweets',
  'UserHighlightsTweets',
  'UserSuperFollowTweets',
  'UserTweetsAndReplies',
  'UserTweets',
  'UserMedia',
  'likesQuery',
] as const;

const USER_PROFILE_OPERATIONS = [
  'UserByScreenName',
  'userHoverCardBodyQuery',
  'userHoverCardCachedQuery',
] as const;

const LIST_MEMBERS_OPERATIONS = ['ListMembers', 'listMembersQuery'] as const;

const FOLLOWING_OPERATIONS = ['Following', 'followingQuery'] as const;

const BOOKMARK_TIMELINE_OPERATIONS = [
  'BookmarkTimeline',
  'Bookmarks',
  'BookmarkSearchTimeline',
  'BookmarkFolderTimeline',
] as const;

const BOOKMARK_URL_RE =
  /\/(?:BookmarkTimeline|Bookmarks|BookmarkSearchTimeline|BookmarkFolderTimeline)(?:[/?#]|$)/;

/** 用户列表类 timeline（非推文时间线）：禁止误入个人主页推文解析。 */
const USER_LIST_TIMELINE_KEYS = new Set([
  'following_timeline',
  'followers_timeline',
  'blue_verified_followers_timeline',
  'friends_following_timeline',
  'business_profile_team_timeline',
]);

function userResultFromBody(body: Json): Json {
  return (
    body?.data?.user?.result ??
    body?.data?.user_result_by_screen_name?.result ??
    body?.data?.user_result_by_rest_id?.result
  );
}

function parseProfileUser(result: Json): ParsedProfileUser | null {
  const user = parseUserResult(result);
  if (!user) return null;
  return {
    handle: user.handle,
    ...(user.xUserId ? { xUserId: user.xUserId } : {}),
    ...(user.displayName ? { displayName: user.displayName } : {}),
    ...(typeof user.bio === 'string' ? { bio: user.bio } : {}),
    ...(typeof user.following === 'boolean' ? { following: user.following } : {}),
    ...(typeof user.blocking === 'boolean' ? { blocking: user.blocking } : {}),
    ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
    stats: user.stats,
  };
}

function profileTimelineInstructions(result: Json): Json {
  const direct =
    result?.timeline?.timeline?.instructions ??
    result?.timeline_v2?.timeline?.instructions ??
    result?.favorites_by_time_timeline_v2?.timeline?.instructions;
  if (Array.isArray(direct)) return direct;
  if (result && typeof result === 'object') {
    for (const [key, value] of Object.entries(result as Record<string, Json>)) {
      if (
        USER_LIST_TIMELINE_KEYS.has(key) ||
        USER_LIST_TIMELINE_KEYS.has(key.replace(/_v2$/, ''))
      ) {
        continue;
      }
      if (
        (key.endsWith('_timeline') || key.endsWith('_timeline_v2')) &&
        Array.isArray(value?.timeline?.instructions)
      ) {
        return value.timeline.instructions;
      }
    }
  }
  return undefined;
}

function followingTimelineInstructions(result: Json): Json {
  const candidates = [
    result?.following_timeline?.timeline?.instructions,
    result?.timeline?.timeline?.instructions,
    result?.timeline_v2?.timeline?.instructions,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
  }
  return undefined;
}

/** 识别扁平用户列表型 instructions（如旧版裸 POST Following 的 user-* 条目，排除含推文的 timeline）。 */
function hasDirectUserEntries(instructions: Json): boolean {
  let hasUser = false;
  for (const { entry } of instructionEntries(instructions)) {
    const entryId = String(entry?.entryId ?? entry?.entry_id ?? '');
    const itemContent = entry?.content?.itemContent ?? entry?.content?.content;
    if (itemContent?.tweet_results?.result) return false;
    if (entryId.startsWith('user-') || itemContent?.user_results?.result) {
      hasUser = true;
    }
  }
  return hasUser;
}

function attachScreenNameUser(body: Json, parsed: ParsedApiData): ParsedApiData {
  if (parsed.users.length === 0 && body?.data?.user_result_by_screen_name?.result) {
    const profileUser = parseProfileUser(body.data.user_result_by_screen_name.result);
    if (profileUser) parsed.users.push(profileUser);
  }
  return parsed;
}

function parseUserTimeline(body: Json): ParsedApiData {
  const result = userResultFromBody(body);
  const instructions = profileTimelineInstructions(result);
  const all = collectTimelineTweets(instructions);
  const data = emptyWith(['UserTimeline']);
  data.tweets = all.filter((t) => !t.isPromoted);
  data.promoted = all.filter((t) => t.isPromoted);
  const profileUser = parseProfileUser(result);
  if (profileUser) {
    data.users.push(profileUser);
  }
  const aboutProfile = parseAboutProfileFromUserResult(result);
  if (aboutProfile) {
    data.aboutProfiles = [aboutProfile];
  }
  return data;
}

function parseUserByScreenName(body: Json): ParsedApiData {
  const data = emptyWith(['UserByScreenName']);
  const userResult = userResultFromBody(body);
  const profileUser = parseProfileUser(userResult);
  if (profileUser) {
    data.users.push(profileUser);
  }
  const aboutProfile = parseAboutProfileFromUserResult(userResult);
  if (aboutProfile) {
    data.aboutProfiles = [aboutProfile];
  }
  return data;
}

function parseListMembers(body: Json): ParsedApiData {
  const data = emptyWith(['ListMembers']);
  for (const instruction of listFromBody(body)?.members_timeline?.timeline?.instructions ?? []) {
    if (instructionType(instruction) !== 'TimelineAddEntries') {
      continue;
    }
    for (const entry of instruction?.entries ?? []) {
      const entryId = String(entry?.entryId ?? entry?.entry_id ?? '');
      if (!entryId.startsWith('user-')) {
        continue;
      }
      const itemContent = entry?.content?.itemContent ?? entry?.content?.content;
      const user = parseUserResult(itemContent?.user_results?.result);
      if (user?.xUserId) {
        data.listMembers.push({
          xUserId: user.xUserId,
          handle: user.handle,
          ...(typeof user.blocking === 'boolean' ? { blocking: user.blocking } : {}),
        });
      }
    }
  }
  return data;
}

function parseFollowing(body: Json): ParsedApiData {
  const data = emptyWith(['Following']);
  const userResult = userResultFromBody(body);
  const instructions = followingTimelineInstructions(userResult) ?? [];
  for (const instruction of instructions) {
    if (instructionType(instruction) !== 'TimelineAddEntries') {
      continue;
    }
    for (const entry of instruction?.entries ?? []) {
      const itemContent = entry?.content?.itemContent ?? entry?.content?.content;
      const user = parseUserResult(itemContent?.user_results?.result);
      if (user) {
        data.following.push({
          handle: user.handle,
          ...(user.xUserId ? { xUserId: user.xUserId } : {}),
        });
        continue;
      }
      const cursorType = String(
        entry?.content?.cursorType ?? entry?.content?.cursor_type ?? '',
      ).toLowerCase();
      const entryId = String(entry?.entryId ?? entry?.entry_id ?? '').toLowerCase();
      const cursor = entry?.content?.value;
      if (
        typeof cursor === 'string' &&
        cursor &&
        (cursorType === 'bottom' || entryId.startsWith('cursor-bottom'))
      ) {
        data.followingCursor = cursor;
      }
    }
  }
  return data;
}

function parseAccountSettings(body: Json): ParsedApiData {
  const handle: string | undefined = body?.screen_name;
  if (!handle) {
    return emptyWith(['AccountSettings']);
  }
  return { ...emptyWith(['AccountSettings']), selfHandle: handle };
}

/**
 * 新版 x-web Relay 可能直接请求无操作名后缀的 `/graphql` 或 `/i/api/graphql`（如 POST 持久化查询）；
 * 必须限定 X 官方域名并排除 `/1.1/graphql/*.json` 遥测上报，避免把非 X 或日志请求当业务响应克隆。
 */
const BARE_GRAPHQL_PATH_RE = /^\/(?:i\/api\/)?graphql\/?$/;
const X_GRAPHQL_HOSTS = new Set(['x.com', 'api.x.com', 'twitter.com', 'api.twitter.com']);

function isBareGraphqlUrl(url: string): boolean {
  try {
    const parsed = new URL(url, 'https://x.com');
    if (parsed.protocol !== 'https:') return false;
    if (!X_GRAPHQL_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    return BARE_GRAPHQL_PATH_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

/** 从 UserResult 节点抽 about_profile 透明度字段（不存在时返回 null）。 */
export function parseAboutProfileFromUserResult(result: Json): ParsedAboutProfile | null {
  try {
    const about = result?.about_profile;
    if (!about || typeof about !== 'object') return null;
    const rawHandle = result?.core?.screen_name ?? result?.legacy?.screen_name;
    const handle = typeof rawHandle === 'string' && rawHandle.trim() ? rawHandle.trim() : '';
    if (!handle) return null;
    const accountBasedIn =
      typeof about.account_based_in === 'string' && about.account_based_in.trim()
        ? about.account_based_in.trim().slice(0, 80)
        : undefined;
    const isLocationAccurate =
      typeof about.is_location_accurate === 'boolean' ? about.is_location_accurate : undefined;
    const rawSignupSource = about.signup_source ?? about.source;
    const signupSource =
      typeof rawSignupSource === 'string' && rawSignupSource.trim()
        ? rawSignupSource.trim().slice(0, 64)
        : undefined;
    const rawCreatedAt = toTimestamp(
      result?.core?.created_at_ms ?? result?.core?.created_at ?? result?.legacy?.created_at,
    );
    const createdAt =
      typeof rawCreatedAt === 'number' && Number.isFinite(rawCreatedAt) && rawCreatedAt >= 0
        ? rawCreatedAt
        : undefined;
    const changesRaw = about.username_changes?.count ?? about.username_changes_count;
    const usernameChangesCount =
      typeof changesRaw === 'number' && Number.isFinite(changesRaw) && changesRaw >= 0
        ? Math.round(changesRaw)
        : typeof changesRaw === 'string' && /^\d+$/.test(changesRaw)
          ? Number.parseInt(changesRaw, 10)
          : undefined;
    if (
      accountBasedIn === undefined &&
      isLocationAccurate === undefined &&
      signupSource === undefined &&
      usernameChangesCount === undefined
    ) {
      return null;
    }
    const xUserId =
      typeof result?.rest_id === 'string' && /^\d+$/.test(result.rest_id)
        ? (result.rest_id as string)
        : undefined;
    return {
      handle,
      ...(xUserId ? { xUserId } : {}),
      ...(accountBasedIn ? { accountBasedIn } : {}),
      ...(isLocationAccurate !== undefined ? { isLocationAccurate } : {}),
      ...(signupSource ? { signupSource } : {}),
      ...(createdAt !== undefined ? { createdAt } : {}),
      ...(usernameChangesCount !== undefined ? { usernameChangesCount } : {}),
    };
  } catch {
    return null;
  }
}

export function parseAboutAccountQuery(body: Json): ParsedApiData {
  const out = emptyData();
  const result = body?.data?.user_result_by_screen_name?.result ?? body?.data?.user?.result ?? null;
  const parsed = parseAboutProfileFromUserResult(result);
  if (parsed) {
    out.aboutProfiles = [parsed];
    out.matchedEndpoints.push('AboutAccountQuery');
  }
  return out;
}

function dispatchByOperation(operation: string, body: Json): ParsedApiData | null {
  if (operation === 'AboutAccountQuery' || operation.startsWith('AboutAccountQuery')) {
    return parseAboutAccountQuery(body);
  }
  if ((TWEET_DETAIL_OPERATIONS as readonly string[]).includes(operation)) {
    return parseTweetDetail(body);
  }
  if (
    (HOME_TIMELINE_OPERATIONS as readonly string[]).includes(operation) ||
    operation.startsWith('HomeLatestTimeline')
  ) {
    return parseHomeTimeline(body);
  }
  if ((LIST_TIMELINE_OPERATIONS as readonly string[]).includes(operation)) {
    return parseListTimeline(body);
  }
  if ((SEARCH_TIMELINE_OPERATIONS as readonly string[]).includes(operation)) {
    return parseSearchTimeline(body);
  }
  if ((USER_TIMELINE_OPERATIONS as readonly string[]).includes(operation)) {
    return parseUserTimeline(body);
  }
  if ((USER_PROFILE_OPERATIONS as readonly string[]).includes(operation)) {
    return parseUserByScreenName(body);
  }
  if ((LIST_MEMBERS_OPERATIONS as readonly string[]).includes(operation)) {
    return parseListMembers(body);
  }
  if ((FOLLOWING_OPERATIONS as readonly string[]).includes(operation)) {
    return parseFollowing(body);
  }
  if ((BOOKMARK_TIMELINE_OPERATIONS as readonly string[]).includes(operation)) {
    return parseBookmarkTimeline(body);
  }
  return null;
}

/**
 * 裸 `/graphql` 透传了明确的非 Following 操作名（如 `Followers` / `BlueVerifiedFollowers` /
 * `VerifiedFollowers` / `FollowersYouKnow` 等）时，禁止按通用 `user-*` 形状回落成 `Following`，
 * 避免粉丝列表污染关注保护白名单。
 */
const FOLLOWING_OP_FALLBACK_RE = /^(?:Following|followingQuery)(?:$|_|\d)/i;

function allowsFollowingByShape(operationName?: string | null): boolean {
  return !operationName || FOLLOWING_OP_FALLBACK_RE.test(operationName);
}

/**
 * 当请求 URL 不含操作名（如 Relay `POST /graphql` 或 SSR 流式预取 payload）时，按 `data` 顶层形状分发。
 */
function parseGraphqlByShape(body: Json, operationName?: string | null): ParsedApiData {
  const data = body?.data;
  if (typeof data !== 'object' || data === null) return emptyData();
  if (data.home?.home_timeline_urt?.instructions) {
    return attachScreenNameUser(body, parseHomeTimeline(body));
  }
  if (
    data.threaded_conversation_with_injections_v2?.instructions ||
    data.tweet_result_by_rest_id?.result ||
    data.tweetResult?.result
  ) {
    return attachScreenNameUser(body, parseTweetDetail(body));
  }
  if (data.search_by_raw_query?.search_timeline?.timeline?.instructions) {
    return attachScreenNameUser(body, parseSearchTimeline(body));
  }
  if (
    data.bookmark_timeline_v2?.timeline?.instructions ||
    data.bookmark_timeline_v2?.instructions ||
    data.bookmark_timeline?.timeline?.instructions ||
    data.bookmark_search_timeline?.timeline?.instructions ||
    data.bookmark_collection_timeline?.timeline?.instructions
  ) {
    return attachScreenNameUser(body, parseBookmarkTimeline(body));
  }
  const list = listFromBody(body);
  if (list?.tweets_timeline?.timeline?.instructions) {
    return attachScreenNameUser(body, parseListTimeline(body));
  }
  if (list?.members_timeline?.timeline?.instructions) {
    return attachScreenNameUser(body, parseListMembers(body));
  }
  const userResult = userResultFromBody(body);
  if (userResult) {
    const canBeFollowing = allowsFollowingByShape(operationName);
    // 先判 following_timeline / 扁平用户条目，避免 Following 载荷误派发给推文时间线；
    // 若已明确透传非 Following 操作名（如 Followers），严禁误归类为 Following。
    if (canBeFollowing && Array.isArray(userResult?.following_timeline?.timeline?.instructions)) {
      return attachScreenNameUser(body, parseFollowing(body));
    }
    const timelineInstructions = profileTimelineInstructions(userResult);
    if (timelineInstructions) {
      if (hasDirectUserEntries(timelineInstructions)) {
        if (canBeFollowing) {
          return attachScreenNameUser(body, parseFollowing(body));
        }
        return parseUserResult(userResult) ? parseUserByScreenName(body) : emptyData();
      }
      return parseUserTimeline(body);
    }
    if (userResult?.about_profile) {
      if (parseProfileUser(userResult)) {
        return parseUserByScreenName(body);
      }
      return parseAboutAccountQuery(body);
    }
    if (parseUserResult(userResult)) return parseUserByScreenName(body);
  }
  return emptyData();
}

/**
 * 网络桥的 URL 预过滤：与 parseXApiResponse 的分发特征保持一致。
 * 未命中的响应（私信/通知轮询等大体积 JSON）不值得 clone 后整包 JSON.parse。
 */
const ENDPOINT_URL_KEYS = [
  'TweetDetail',
  '/CachedFocalTweetQuery',
  '/TweetResultById',
  '/TweetResultByRestId',
  'HomeTimeline',
  'HomeLatestTimeline',
  'ListLatestTweetsTimeline',
  '/ListTimeline',
  'SearchTimeline',
  '/SearchByRawQuery',
  ...USER_TIMELINE_OPERATIONS.map((op) => `/${op}`),
  ...USER_PROFILE_OPERATIONS.map((op) => `/${op}`),
  ...LIST_MEMBERS_OPERATIONS.map((op) => `/${op}`),
  ...FOLLOWING_OPERATIONS.map((op) => `/${op}`),
  '/BookmarkTimeline',
  '/BookmarkSearchTimeline',
  '/BookmarkFolderTimeline',
  '/account/settings.json',
] as const;

export function mayMatchEndpoint(url: string): boolean {
  return (
    ENDPOINT_URL_KEYS.some((key) => url.includes(key)) ||
    BOOKMARK_URL_RE.test(url) ||
    isBareGraphqlUrl(url)
  );
}

/**
 * 主入口：按 URL 特征分发（与 PureTwitter hijackXHR 相同的端点特征集），
 * 并在新版 Relay 无操作名 `/graphql` 路径下优先按透传 `operationName`、否则回退到响应体顶层形状分发。
 * 未识别的 URL 返回 matchedEndpoints: [] 的空结果。
 */
export function parseXApiResponse(
  url: string,
  body: Json,
  operationName?: string | null,
): ParsedApiData {
  try {
    if (typeof body !== 'object' || body === null) {
      return emptyData();
    }
    if (
      url.includes('TweetDetail') ||
      url.includes('/CachedFocalTweetQuery') ||
      url.includes('/TweetResultById') ||
      url.includes('/TweetResultByRestId')
    ) {
      return parseTweetDetail(body);
    }
    if (url.includes('HomeTimeline') || url.includes('HomeLatestTimeline')) {
      return parseHomeTimeline(body);
    }
    if (url.includes('ListLatestTweetsTimeline') || url.includes('/ListTimeline')) {
      return parseListTimeline(body);
    }
    if (url.includes('SearchTimeline') || url.includes('/SearchByRawQuery')) {
      return parseSearchTimeline(body);
    }
    if (USER_TIMELINE_OPERATIONS.some((op) => url.includes(`/${op}`))) {
      return parseUserTimeline(body);
    }
    if (USER_PROFILE_OPERATIONS.some((op) => url.includes(`/${op}`))) {
      return parseUserByScreenName(body);
    }
    if (LIST_MEMBERS_OPERATIONS.some((op) => url.includes(`/${op}`))) {
      return parseListMembers(body);
    }
    if (FOLLOWING_OPERATIONS.some((op) => url.includes(`/${op}`))) {
      return parseFollowing(body);
    }
    if (BOOKMARK_URL_RE.test(url)) {
      return parseBookmarkTimeline(body);
    }
    if (url.includes('/account/settings.json')) {
      return parseAccountSettings(body);
    }
    if (url.includes('/AboutAccountQuery')) {
      return parseAboutAccountQuery(body);
    }
    if (isBareGraphqlUrl(url)) {
      if (typeof operationName === 'string' && operationName) {
        const byOperation = dispatchByOperation(operationName, body);
        if (byOperation) return attachScreenNameUser(body, byOperation);
      }
      return parseGraphqlByShape(body, operationName);
    }
  } catch {
    return emptyData();
  }
  return emptyData();
}
