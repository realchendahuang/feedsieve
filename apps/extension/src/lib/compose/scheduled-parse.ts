/**
 * 解析 X 网页版自己的预排期接口（纯函数，MAIN world 网络桥和测试共用）。
 *
 * - 列表：`FetchScheduledTweets`（旧版 GET）、`scheduledPostsQuery` / `scheduledTweetComposerQuery`（2026-12 x-web），
 *   读取 `data.viewer.scheduled_tweet_list` 或 `data.viewer_v2.scheduled_tweet_list`，
 *   媒体兼容 `media_entities`、`media_entities2` 与 `media_entities_results`。
 * - 写操作：`CreateScheduledTweet` / `scheduleTweetCreateMutation`、
 *   `EditScheduledTweet` / `scheduleTweetUpdateMutation`、
 *   `DeleteScheduledTweet` / `deleteScheduledTweetMutation`（POST），
 *   从请求体读时间和正文，新建 ID 从响应读取。
 *
 * 扩展不自己调这些接口，只读 X 已经发出、已经收到的数据。
 */

export interface ScheduledPost {
  /** X 的预排期帖子 ID（rest_id） */
  id: string;
  /** 发布时刻，Unix 毫秒 */
  executeAt: number;
  /** 正文前 280 字 */
  text: string;
  /** 图片 / 视频数 */
  media: number;
  /** 图片缩略图（最多 4 张）；接口不给 URL 时省略 */
  mediaUrls?: string[];
}

export type ScheduledEvent =
  | { kind: 'list'; posts: ScheduledPost[] }
  | { kind: 'upsert'; post: ScheduledPost }
  | { kind: 'delete'; id: string };

const TEXT_MAX = 280;
const ID_RE = /^\d{1,25}$/;
/** 2026-11 起 X 将单条帖子媒体附件上限由 4 提升至 20；缩略图预览仍最多保留 4 张以保持列表紧凑。 */
const MAX_MEDIA_COUNT = 20;
const MAX_MEDIA_PREVIEW_URLS = 4;

const X_GRAPHQL_HOST_RE = /^(?:(?:api|mobile|pro)\.)?(?:x|twitter)\.com$/i;
const GRAPHQL_PATH_RE = /^\/(?:i\/api\/)?graphql\/[\w-]+\/([A-Za-z][A-Za-z0-9_]*)$/;

const SCHEDULED_LIST_OPS = new Set([
  'FetchScheduledTweets',
  'scheduledPostsQuery',
  'scheduledTweetComposerQuery',
]);
const SCHEDULED_CREATE_OPS = new Set(['CreateScheduledTweet', 'scheduleTweetCreateMutation']);
const SCHEDULED_EDIT_OPS = new Set(['EditScheduledTweet', 'scheduleTweetUpdateMutation']);
const SCHEDULED_DELETE_OPS = new Set(['DeleteScheduledTweet', 'deleteScheduledTweetMutation']);

/** `/i/api/graphql/<queryId>/<Operation>` 或 `https://api.x.com/graphql/<queryId>/<Operation>` → Operation */
export function graphqlOperation(url: string): string | null {
  try {
    const parsed = new URL(url, 'https://x.com');
    if (!X_GRAPHQL_HOST_RE.test(parsed.hostname)) return null;
    const match = GRAPHQL_PATH_RE.exec(parsed.pathname);
    return match ? match[1]! : null;
  } catch {
    return null;
  }
}

export function isScheduledListOperation(operation: string | null): boolean {
  return operation !== null && SCHEDULED_LIST_OPS.has(operation);
}

export function isScheduledOperation(operation: string | null): boolean {
  return (
    operation !== null &&
    (SCHEDULED_LIST_OPS.has(operation) ||
      SCHEDULED_CREATE_OPS.has(operation) ||
      SCHEDULED_EDIT_OPS.has(operation) ||
      SCHEDULED_DELETE_OPS.has(operation))
  );
}

/** 秒或毫秒都收：小于 1e12 的当秒。 */
export function toMs(value: unknown): number | null {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return null;
  return Math.round(n < 1e12 ? n * 1000 : n);
}

function obj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asId(value: unknown): string | null {
  const text = typeof value === 'number' ? String(value) : value;
  return typeof text === 'string' && ID_RE.test(text) ? text : null;
}

function cleanText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.split('\u0000').join('').slice(0, TEXT_MAX);
}

function mediaCount(...sources: unknown[]): number {
  for (const source of sources) {
    if (Array.isArray(source) && source.length > 0) return Math.min(source.length, MAX_MEDIA_COUNT);
  }
  return 0;
}

/** 只收 X 自己的图片 CDN，避免把页面传来的任意地址塞进 <img src>。 */
export function isMediaUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    if (url.hostname !== 'pbs.twimg.com' && url.hostname !== 'video.twimg.com') return null;
    return url.toString();
  } catch {
    return null;
  }
}

function extractEntityMediaUrl(entity: unknown): string | null {
  const raw = obj(entity);
  if (!raw) return null;
  const target = obj(raw.result) ?? raw;
  const info = obj(target.media_info) ?? obj(raw.media_info);
  const preview = obj(info?.preview_image);
  return (
    isMediaUrl(target.media_url_https) ??
    isMediaUrl(target.media_url) ??
    isMediaUrl(target.url) ??
    isMediaUrl(info?.original_img_url) ??
    isMediaUrl(preview?.original_img_url) ??
    isMediaUrl(info?.media_url_https) ??
    isMediaUrl(info?.media_url) ??
    isMediaUrl(raw.media_url_https) ??
    isMediaUrl(raw.media_url) ??
    isMediaUrl(raw.url)
  );
}

/** `media_entities` / `media_entities2` / `media_entities_results` 里的缩略图；形状随版本变，认不出就只留数量。 */
function mediaUrls(...sources: unknown[]): string[] | undefined {
  const out: string[] = [];
  for (const source of sources) {
    if (!Array.isArray(source)) continue;
    for (const entity of source) {
      const url = extractEntityMediaUrl(entity);
      if (url && !out.includes(url)) out.push(url);
      if (out.length >= MAX_MEDIA_PREVIEW_URLS) return out;
    }
  }
  return out.length ? out : undefined;
}

function parseListItem(value: unknown): ScheduledPost | null {
  const item = obj(value);
  if (!item) return null;
  const id = asId(item.rest_id);
  const executeAt = toMs(obj(item.scheduling_info)?.execute_at);
  if (!id || executeAt === null) return null;
  const request =
    obj(item.tweet_create_request) ?? obj(item.post_tweet_request) ?? obj(item.tweet_request);
  const urls = mediaUrls(item.media_entities, item.media_entities2, item.media_entities_results);
  return {
    id,
    executeAt,
    text: cleanText(request?.status),
    media: mediaCount(
      item.media_entities,
      item.media_entities2,
      item.media_entities_results,
      request?.media_ids,
    ),
    ...(urls ? { mediaUrls: urls } : {}),
  };
}

/** 预排期列表响应 → 列表；兼容 viewer 与 viewer_v2；形状对不上返回 null（不要把缓存清空）。 */
export function parseScheduledList(body: unknown): ScheduledPost[] | null {
  const data = obj(obj(body)?.data);
  const list =
    obj(data?.viewer)?.scheduled_tweet_list ?? obj(data?.viewer_v2)?.scheduled_tweet_list;
  if (!Array.isArray(list)) return null;
  return list
    .map(parseListItem)
    .filter((post): post is ScheduledPost => post !== null)
    .toSorted((a, b) => a.executeAt - b.executeAt);
}

/** 请求体 → variables（POST JSON 或 GET 查询串都认）。 */
export function requestVariables(url: string, body: unknown): Record<string, unknown> | null {
  let parsed: unknown = body;
  if (typeof body === 'string') {
    try {
      parsed = JSON.parse(body);
    } catch {
      parsed = null;
    }
  }
  const fromBody = obj(obj(parsed)?.variables);
  if (fromBody) return fromBody;
  try {
    const raw = new URL(url, 'https://x.com').searchParams.get('variables');
    return raw ? obj(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** 在响应里找新建出来的 ID（字段名随版本变，按 rest_id / scheduled_tweet_id 找第一个）。 */
function findResponseId(body: unknown, depth = 0): string | null {
  const node = obj(body);
  if (!node || depth > 5) return null;
  for (const key of ['rest_id', 'scheduled_tweet_id', 'id_str']) {
    const id = asId(node[key]);
    if (id) return id;
  }
  for (const value of Object.values(node)) {
    const id = findResponseId(value, depth + 1);
    if (id) return id;
  }
  return null;
}

/**
 * 写操作 → 事件。
 * - Create：时间和正文来自请求体，ID 来自响应
 * - Edit：ID 来自请求体
 * - Delete：只要 ID
 */
export function parseScheduledMutation(
  operation: string,
  variables: Record<string, unknown> | null,
  response: unknown,
): ScheduledEvent | null {
  if (!variables) return null;
  const res = obj(response);
  const data = obj(res?.data);
  if (res?.errors && !data) return null;

  if (SCHEDULED_DELETE_OPS.has(operation)) {
    if (res?.errors && data && data.scheduledtweet_delete === null) return null;
    const id =
      asId(variables.scheduled_tweet_id) ?? asId(obj(data?.scheduledtweet_delete)?.rest_id);
    return id ? { kind: 'delete', id } : null;
  }

  const isCreate = SCHEDULED_CREATE_OPS.has(operation);
  const isEdit = SCHEDULED_EDIT_OPS.has(operation);
  if (!isCreate && !isEdit) return null;
  if (isEdit && res?.errors && data && data.scheduledtweet_put === null) return null;

  const executeAt = toMs(variables.execute_at);
  const id = isEdit
    ? (asId(variables.scheduled_tweet_id) ??
      asId(obj(data?.scheduledtweet_put)?.rest_id) ??
      findResponseId(data))
    : (asId(obj(data?.tweet)?.rest_id) ??
      asId(obj(data?.scheduledtweet_v2_insert)?.rest_id) ??
      asId(data?.scheduledtweet_v2_insert) ??
      findResponseId(data));
  if (!id || executeAt === null) return null;
  const request = obj(variables.post_tweet_request) ?? obj(variables.tweet_request);
  return {
    kind: 'upsert',
    post: {
      id,
      executeAt,
      text: cleanText(request?.status),
      media: mediaCount(request?.media_ids, obj(request?.media)?.media_entities),
    },
  };
}

/** 网络桥收到的原始数据形状校验（内容脚本那边再验一遍，不信任页面传来的东西）。 */
export function asScheduledEvent(value: unknown): ScheduledEvent | null {
  const event = obj(value);
  if (!event) return null;
  if (event.kind === 'delete') {
    const id = asId(event.id);
    return id ? { kind: 'delete', id } : null;
  }
  const check = (post: unknown): ScheduledPost | null => {
    const p = obj(post);
    if (!p) return null;
    const id = asId(p.id);
    const executeAt = toMs(p.executeAt);
    if (!id || executeAt === null) return null;
    const media = Number(p.media);
    const urls = Array.isArray(p.mediaUrls)
      ? p.mediaUrls
          .map(isMediaUrl)
          .filter((url): url is string => url !== null)
          .slice(0, MAX_MEDIA_PREVIEW_URLS)
      : [];
    return {
      id,
      executeAt,
      text: cleanText(p.text),
      media: Number.isInteger(media) && media >= 0 && media <= MAX_MEDIA_COUNT ? media : 0,
      ...(urls.length ? { mediaUrls: urls } : {}),
    };
  };
  if (event.kind === 'upsert') {
    const post = check(event.post);
    return post ? { kind: 'upsert', post } : null;
  }
  if (event.kind === 'list' && Array.isArray(event.posts)) {
    return {
      kind: 'list',
      posts: event.posts
        .slice(0, 500)
        .map(check)
        .filter((p): p is ScheduledPost => p !== null)
        .toSorted((a, b) => a.executeAt - b.executeAt),
    };
  }
  return null;
}
