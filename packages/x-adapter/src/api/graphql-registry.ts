/**
 * X GraphQL 查询元数据动态注册表（纯 TypeScript，零网络请求）。
 *
 * 背景：X 网页端会不定期轮换 GraphQL 持久化查询的 `queryId` 与 `features` 标志位。
 * 把单个硬编码 `queryId` 写死在请求路径里会成为批量拉黑（UserByScreenName）的单点炸弹。
 *
 * 本模块提供：
 * - `extractGraphqlQueryMeta(url, requestBody?)`：从被动观测到的 X GraphQL 请求（GET URL 或 POST body）
 *   中提取 `operationName -> { queryId, features, fieldToggles, capturedAt }`。
 * - `GraphqlQueryRegistry`：轻量级内存注册表，支持过期淘汰、上限保护、持久化回调钩子 `onPersist`、
 *   快照恢复 `hydrate`、按 `queryId` 精准失效 `invalidate` 与内置安全默认回退。
 * - `defaultGraphqlQueryRegistry`：模块级共享实例（预置 `UserByScreenName` 安全回退），
 *   宿主可在启动时 `hydrate` 持久快照并绑定 `setPersistHandler`。
 */

/** TBWL 实测可用的默认 queryId（对应 web 客户端 UserByScreenName 查询，仅作兜底回退）。 */
export const USER_BY_SCREEN_NAME_DEFAULT_QUERY_ID = '32pL5BWe9WKeSK1MoPvFQQ';

/** TBWL 对用户类端点使用的默认 features JSON 串（未 URL 编码，作兜底回退）。 */
export const USER_BY_SCREEN_NAME_DEFAULT_FEATURES =
  '{"hidden_profile_subscriptions_enabled":true,"profile_label_improvements_pcf_label_in_post_enabled":true,"rweb_tipjar_consumption_enabled":true,"responsive_web_graphql_exclude_directive_enabled":true,"verified_phone_label_enabled":false,"subscriptions_verification_info_is_identity_verified_enabled":true,"subscriptions_verification_info_verified_since_enabled":true,"highlights_tweets_tab_ui_enabled":true,"responsive_web_twitter_article_notes_tab_enabled":true,"subscriptions_feature_can_gift_premium":true,"creator_subscriptions_tweet_preview_api_enabled":true,"responsive_web_graphql_skip_user_profile_image_extensions_enabled":false,"responsive_web_graphql_timeline_navigation_enabled":true,"longform_notetweets_inline_media_enabled":false,"longform_notetweets_rich_text_read_enabled":false,"communities_web_enable_tweet_community_results_fetch":false,"tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled":false,"responsive_web_grok_analyze_button_fetch_trends_enabled":false,"tweet_awards_web_tipping_enabled":false,"articles_preview_enabled":false,"responsive_web_jetfuel_frame":false,"responsive_web_enhance_cards_enabled":false,"graphql_is_translatable_rweb_tweet_is_translatable_enabled":false,"creator_subscriptions_quote_tweet_preview_enabled":false,"standardized_nudges_misinfo":false,"view_counts_everywhere_api_enabled":false,"rweb_video_timestamps_enabled":false,"responsive_web_grok_analyze_post_followups_enabled":false,"longform_notetweets_consumption_enabled":false,"freedom_of_speech_not_reach_fetch_enabled":false,"responsive_web_grok_share_attachment_enabled":false,"responsive_web_grok_image_annotation_enabled":false,"c9s_tweet_anatomy_moderator_badge_enabled":false,"responsive_web_grok_analysis_button_from_backend":false,"responsive_web_edit_tweet_api_enabled":false,"premium_content_api_read_enabled":false,"responsive_web_twitter_article_tweet_consumption_enabled":false}';

export const USER_BY_SCREEN_NAME_DEFAULT_FIELD_TOGGLES = '{"withAuxiliaryUserLabels":false}';

export const DEFAULT_GRAPHQL_QUERY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const DEFAULT_GRAPHQL_QUERY_MAX_ENTRIES = 128;

const X_GRAPHQL_HOST_RE = /^(?:(?:api|mobile|pro)\.)?(?:x|twitter)\.com$/i;
const GRAPHQL_OP_PATH_RE = /^\/(?:i\/api\/)?graphql\/([\w-]{1,128})\/([A-Za-z][A-Za-z0-9_]*)$/;
const GRAPHQL_BARE_PATH_RE = /^\/(?:i\/api\/)?graphql\/?$/;
const OPERATION_NAME_RE = /^[A-Za-z][A-Za-z0-9_]*$/;
const QUERY_ID_RE = /^[\w-]{1,128}$/;
const MAX_JSON_PARAM_CHARS = 32_768;

export interface GraphqlQueryFallback {
  queryId: string;
  /** 未 URL 编码的 JSON 对象字符串。 */
  features?: string;
  /** 未 URL 编码的 JSON 对象字符串。 */
  fieldToggles?: string;
}

export interface GraphqlQueryMeta extends GraphqlQueryFallback {
  operationName: string;
  /** 捕获时刻（Unix 毫秒）；内置回退条目为 0。 */
  capturedAt: number;
  /** 来源：captured = 运行期观测捕获；fallback = 内置安全回退。 */
  source?: 'captured' | 'fallback';
}

export type GraphqlQueryRegistrySnapshot = Record<string, GraphqlQueryMeta>;

export type GraphqlQueryPersistHandler = (
  snapshot: GraphqlQueryRegistrySnapshot,
) => void | Promise<void>;

export interface GraphqlQueryRegistryOptions {
  /** 内置安全默认回退（按 operationName 索引）。 */
  defaults?: Record<string, GraphqlQueryFallback>;
  /** 启动时注入的持久化快照。 */
  initial?: GraphqlQueryRegistrySnapshot;
  /** 动态条目更新 / 失效 / 清空时的持久化回调（失败会被吞掉，不影响调用方）。 */
  onPersist?: GraphqlQueryPersistHandler;
  /** 自定义时钟（测试用）。 */
  now?: () => number;
  /** 动态捕获条目的最大存活时长（ms），默认 30 天；<= 0 表示永不过期。 */
  maxAgeMs?: number;
  /** 内存中保留的最大动态条目数，超出时淘汰最旧条目；默认 128。 */
  maxEntries?: number;
}

export const DEFAULT_GRAPHQL_QUERY_FALLBACKS: Readonly<Record<string, GraphqlQueryFallback>> = {
  UserByScreenName: {
    queryId: USER_BY_SCREEN_NAME_DEFAULT_QUERY_ID,
    features: USER_BY_SCREEN_NAME_DEFAULT_FEATURES,
    fieldToggles: USER_BY_SCREEN_NAME_DEFAULT_FIELD_TOGGLES,
  },
};

function asPlainObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseJsonObjectString(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_JSON_PARAM_CHARS || !trimmed.startsWith('{')) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return asPlainObject(parsed) ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

function normalizeJsonObjectParam(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return parseJsonObjectString(value);
  }
  const obj = asPlainObject(value);
  if (!obj) return undefined;
  try {
    const serialized = JSON.stringify(obj);
    return serialized.length <= MAX_JSON_PARAM_CHARS ? serialized : undefined;
  } catch {
    return undefined;
  }
}

function parseRequestBody(requestBody: unknown): Record<string, unknown> | null {
  if (typeof requestBody === 'string') {
    if (!requestBody || requestBody.length > MAX_JSON_PARAM_CHARS * 4) return null;
    try {
      return asPlainObject(JSON.parse(requestBody));
    } catch {
      return null;
    }
  }
  return asPlainObject(requestBody);
}

/**
 * 从被动观测到的 X GraphQL 请求（GET URL 或 POST body）中提取查询元数据。
 *
 * - 仅接受 X 官方域名（x.com / api.x.com / twitter.com 等）及 https 协议（相对路径按 https://x.com 解析）。
 * - 兼容路径型 `/i/api/graphql/<queryId>/<OperationName>` 与裸 `/graphql` POST 载荷。
 * - 非 X GraphQL 请求或参数损坏时安全返回 null，绝不 throw。
 */
export function extractGraphqlQueryMeta(
  url: string,
  requestBody?: unknown,
  now: number = Date.now(),
): GraphqlQueryMeta | null {
  if (typeof url !== 'string' || !url) return null;
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url, 'https://x.com');
  } catch {
    return null;
  }
  if (parsedUrl.protocol !== 'https:' || !X_GRAPHQL_HOST_RE.test(parsedUrl.hostname)) {
    return null;
  }

  const body = parseRequestBody(requestBody);
  let queryId: string | undefined;
  let operationName: string | undefined;

  const pathMatch = GRAPHQL_OP_PATH_RE.exec(parsedUrl.pathname);
  if (pathMatch) {
    queryId = pathMatch[1];
    operationName = pathMatch[2];
  } else if (GRAPHQL_BARE_PATH_RE.test(parsedUrl.pathname) && body) {
    const rawQid = typeof body.queryId === 'string' ? body.queryId : undefined;
    const rawOp = typeof body.operationName === 'string' ? body.operationName : undefined;
    if (rawQid && QUERY_ID_RE.test(rawQid) && rawOp && OPERATION_NAME_RE.test(rawOp)) {
      queryId = rawQid;
      operationName = rawOp;
    }
  }

  if (!queryId || !operationName) return null;

  // 2026-12 x-web 的 api.x.com/graphql/<id>/UserByScreenName 使用 Relay 驼峰变量 `screenName`
  // 且不带 `features`，与 resolve-user-id.ts 所用的旧版 `screen_name` + `features` 契约不兼容；
  // 跳过此类观测，防止污染 UserByScreenName 缓存槽导致首跳 400。
  if (operationName === 'UserByScreenName') {
    const rawVars = parsedUrl.searchParams.get('variables');
    const varsObj = (rawVars ? parseRequestBody(rawVars) : null) ?? asPlainObject(body?.variables);
    if (varsObj && 'screenName' in varsObj && !('screen_name' in varsObj)) {
      return null;
    }
  }

  const features =
    normalizeJsonObjectParam(parsedUrl.searchParams.get('features')) ??
    normalizeJsonObjectParam(body?.features);
  const fieldToggles =
    normalizeJsonObjectParam(parsedUrl.searchParams.get('fieldToggles')) ??
    normalizeJsonObjectParam(body?.fieldToggles);

  return {
    operationName,
    queryId,
    ...(features !== undefined ? { features } : {}),
    ...(fieldToggles !== undefined ? { fieldToggles } : {}),
    capturedAt: Number.isFinite(now) && now > 0 ? Math.round(now) : Date.now(),
    source: 'captured',
  };
}

function cloneMeta(meta: GraphqlQueryMeta): GraphqlQueryMeta {
  return {
    operationName: meta.operationName,
    queryId: meta.queryId,
    ...(meta.features !== undefined ? { features: meta.features } : {}),
    ...(meta.fieldToggles !== undefined ? { fieldToggles: meta.fieldToggles } : {}),
    capturedAt: meta.capturedAt,
    ...(meta.source !== undefined ? { source: meta.source } : {}),
  };
}

function sanitizeStoredMeta(
  operationKey: string,
  raw: unknown,
): Omit<GraphqlQueryMeta, 'source'> | null {
  const obj = asPlainObject(raw);
  if (!obj) return null;
  const operationName =
    typeof obj.operationName === 'string' && OPERATION_NAME_RE.test(obj.operationName)
      ? obj.operationName
      : OPERATION_NAME_RE.test(operationKey)
        ? operationKey
        : null;
  const queryId =
    typeof obj.queryId === 'string' && QUERY_ID_RE.test(obj.queryId) ? obj.queryId : null;
  const capturedAt =
    typeof obj.capturedAt === 'number' && Number.isFinite(obj.capturedAt) && obj.capturedAt > 0
      ? Math.round(obj.capturedAt)
      : null;
  if (!operationName || !queryId || capturedAt === null) return null;
  const features = normalizeJsonObjectParam(obj.features);
  const fieldToggles = normalizeJsonObjectParam(obj.fieldToggles);
  return {
    operationName,
    queryId,
    ...(features !== undefined ? { features } : {}),
    ...(fieldToggles !== undefined ? { fieldToggles } : {}),
    capturedAt,
  };
}

export class GraphqlQueryRegistry {
  private readonly defaults = new Map<string, GraphqlQueryFallback>();
  private readonly captured = new Map<string, GraphqlQueryMeta>();
  private readonly now: () => number;
  private readonly maxAgeMs: number;
  private readonly maxEntries: number;
  private onPersist: GraphqlQueryPersistHandler | null;

  constructor(options: GraphqlQueryRegistryOptions = {}) {
    this.now = options.now ?? Date.now;
    this.maxAgeMs = options.maxAgeMs ?? DEFAULT_GRAPHQL_QUERY_MAX_AGE_MS;
    this.maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_GRAPHQL_QUERY_MAX_ENTRIES);
    this.onPersist = options.onPersist ?? null;

    if (options.defaults) {
      for (const [operationName, fallback] of Object.entries(options.defaults)) {
        if (!OPERATION_NAME_RE.test(operationName) || !QUERY_ID_RE.test(fallback.queryId)) {
          continue;
        }
        const features = normalizeJsonObjectParam(fallback.features);
        const fieldToggles = normalizeJsonObjectParam(fallback.fieldToggles);
        this.defaults.set(operationName, {
          queryId: fallback.queryId,
          ...(features !== undefined ? { features } : {}),
          ...(fieldToggles !== undefined ? { fieldToggles } : {}),
        });
      }
    }

    if (options.initial) {
      this.hydrate(options.initial);
    }
  }

  get size(): number {
    this.pruneExpired();
    return this.captured.size;
  }

  setPersistHandler(handler: GraphqlQueryPersistHandler | null): void {
    this.onPersist = handler;
  }

  /**
   * 被动观测 X GraphQL 请求并更新注册表。
   * 仅当结构变化（新 operation / queryId / features / fieldToggles 变更）时触发持久化，避免滚动写盘风暴。
   */
  observeUrl(url: string, requestBody?: unknown): GraphqlQueryMeta | null {
    const extracted = extractGraphqlQueryMeta(url, requestBody, this.now());
    if (!extracted) return null;
    return this.upsertCaptured(extracted);
  }

  /** 手动注册一条捕获记录（用于外部桥接或测试注入）。 */
  register(
    input: Omit<GraphqlQueryMeta, 'capturedAt' | 'source'> & { capturedAt?: number },
  ): GraphqlQueryMeta | null {
    if (!OPERATION_NAME_RE.test(input.operationName) || !QUERY_ID_RE.test(input.queryId)) {
      return null;
    }
    const features = normalizeJsonObjectParam(input.features);
    const fieldToggles = normalizeJsonObjectParam(input.fieldToggles);
    const capturedAt =
      typeof input.capturedAt === 'number' &&
      Number.isFinite(input.capturedAt) &&
      input.capturedAt > 0
        ? Math.round(input.capturedAt)
        : this.now();
    return this.upsertCaptured({
      operationName: input.operationName,
      queryId: input.queryId,
      ...(features !== undefined ? { features } : {}),
      ...(fieldToggles !== undefined ? { fieldToggles } : {}),
      capturedAt,
      source: 'captured',
    });
  }

  /** 读取当前可用元数据：优先返回未过期的动态捕获记录，否则回退到内置默认值。 */
  get(operationName: string): GraphqlQueryMeta | null {
    return this.getCaptured(operationName) ?? this.getFallback(operationName);
  }

  /** 仅读取未过期的动态捕获记录（不回退）。 */
  getCaptured(operationName: string): GraphqlQueryMeta | null {
    const entry = this.captured.get(operationName);
    if (!entry) return null;
    if (this.isExpired(entry)) {
      this.captured.delete(operationName);
      this.notifyPersist();
      return null;
    }
    return cloneMeta(entry);
  }

  /** 仅读取内置安全默认回退记录。 */
  getFallback(operationName: string): GraphqlQueryMeta | null {
    const fallback = this.defaults.get(operationName);
    if (!fallback) return null;
    return {
      operationName,
      queryId: fallback.queryId,
      ...(fallback.features !== undefined ? { features: fallback.features } : {}),
      ...(fallback.fieldToggles !== undefined ? { fieldToggles: fallback.fieldToggles } : {}),
      capturedAt: 0,
      source: 'fallback',
    };
  }

  /**
   * 失效某条动态捕获记录（如接口返回 404/400）。
   * 若指定 `queryId`，仅在当前缓存仍为该 queryId 时移除，防止误清并发刚捕获的新 ID。
   */
  invalidate(operationName: string, queryId?: string): boolean {
    const existing = this.captured.get(operationName);
    if (!existing) return false;
    if (queryId !== undefined && existing.queryId !== queryId) return false;
    this.captured.delete(operationName);
    this.notifyPersist();
    return true;
  }

  /** 从持久化快照恢复（忽略损坏与过期条目，若内存中已有更新的捕获记录则保留较新者）。 */
  hydrate(snapshot: unknown): number {
    const obj = asPlainObject(snapshot);
    if (!obj) return 0;
    let loaded = 0;
    for (const [key, value] of Object.entries(obj)) {
      const sanitized = sanitizeStoredMeta(key, value);
      if (!sanitized) continue;
      const entry: GraphqlQueryMeta = { ...sanitized, source: 'captured' };
      if (this.isExpired(entry)) continue;
      const existing = this.captured.get(entry.operationName);
      if (existing && !this.isExpired(existing) && existing.capturedAt >= entry.capturedAt) {
        continue;
      }
      this.captured.set(entry.operationName, entry);
      loaded += 1;
    }
    this.enforceMaxEntries();
    return loaded;
  }

  /** 导出可序列化的纯动态捕获快照（不含内置回退，便于持久化存储）。 */
  snapshot(): GraphqlQueryRegistrySnapshot {
    this.pruneExpired();
    const out: GraphqlQueryRegistrySnapshot = {};
    for (const [op, meta] of this.captured.entries()) {
      out[op] = {
        operationName: meta.operationName,
        queryId: meta.queryId,
        ...(meta.features !== undefined ? { features: meta.features } : {}),
        ...(meta.fieldToggles !== undefined ? { fieldToggles: meta.fieldToggles } : {}),
        capturedAt: meta.capturedAt,
      };
    }
    return out;
  }

  /** 清空全部动态捕获记录（保留内置安全默认回退）。 */
  clear(): void {
    if (this.captured.size === 0) return;
    this.captured.clear();
    this.notifyPersist();
  }

  private upsertCaptured(incoming: GraphqlQueryMeta): GraphqlQueryMeta {
    const prev = this.captured.get(incoming.operationName);
    const activePrev = prev && !this.isExpired(prev) ? prev : undefined;
    // 同一个 queryId 二次观测时，如果新请求未带 features/fieldToggles，不抹掉已有捕获值
    const sameQueryId = activePrev?.queryId === incoming.queryId;
    const merged: GraphqlQueryMeta = {
      operationName: incoming.operationName,
      queryId: incoming.queryId,
      ...(incoming.features !== undefined
        ? { features: incoming.features }
        : sameQueryId && activePrev?.features !== undefined
          ? { features: activePrev.features }
          : {}),
      ...(incoming.fieldToggles !== undefined
        ? { fieldToggles: incoming.fieldToggles }
        : sameQueryId && activePrev?.fieldToggles !== undefined
          ? { fieldToggles: activePrev.fieldToggles }
          : {}),
      capturedAt: incoming.capturedAt,
      source: 'captured',
    };

    const changed =
      !activePrev ||
      activePrev.queryId !== merged.queryId ||
      activePrev.features !== merged.features ||
      activePrev.fieldToggles !== merged.fieldToggles;

    this.captured.set(merged.operationName, merged);
    this.enforceMaxEntries();
    if (changed) {
      this.notifyPersist();
    }
    return cloneMeta(merged);
  }

  private isExpired(entry: GraphqlQueryMeta): boolean {
    if (this.maxAgeMs <= 0) return false;
    return this.now() - entry.capturedAt > this.maxAgeMs;
  }

  private pruneExpired(): void {
    for (const [op, entry] of this.captured.entries()) {
      if (this.isExpired(entry)) {
        this.captured.delete(op);
      }
    }
  }

  private enforceMaxEntries(): void {
    if (this.captured.size <= this.maxEntries) return;
    const ordered = [...this.captured.entries()].toSorted(
      (a, b) => a[1].capturedAt - b[1].capturedAt,
    );
    const overflow = this.captured.size - this.maxEntries;
    for (let i = 0; i < overflow; i += 1) {
      const target = ordered[i];
      if (target) this.captured.delete(target[0]);
    }
  }

  private notifyPersist(): void {
    const handler = this.onPersist;
    if (!handler) return;
    try {
      const result = handler(this.snapshot());
      if (result && typeof result.catch === 'function') {
        void result.catch(() => undefined);
      }
    } catch {
      // 持久化失败绝不影响内存注册表与请求执行
    }
  }
}

/** 共享默认注册表（预置 UserByScreenName 安全回退，可供内容脚本与桥接模块共用）。 */
export const defaultGraphqlQueryRegistry = new GraphqlQueryRegistry({
  defaults: DEFAULT_GRAPHQL_QUERY_FALLBACKS,
});

/** 快捷入口：向共享默认注册表喂入观测到的 X GraphQL 请求。 */
export function observeGraphqlRequest(url: string, requestBody?: unknown): GraphqlQueryMeta | null {
  return defaultGraphqlQueryRegistry.observeUrl(url, requestBody);
}
