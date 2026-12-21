/**
 * 扩展侧社区规则包零权限订阅管理器（仅走既有 `https://feedsieve.win/v1/packs/*` 只读 CORS 接口）。
 *
 * 安全红线：
 * 1. 零新增浏览器权限，所有目录与单包响应均经 `@feedsieve/community-lists` 封闭 Schema + ReDoS 门禁校验；
 * 2. 订阅包仅允许本地 `mark`（标黄）或 `fold`（折叠）动作，**绝不允许自动拉黑、绝不计入社区举报票数**；
 * 3. `matchSubscribedPacks(post)` 纯函数本地执行，自动跳过本人、已关注与个人白名单账号；
 * 4. 支持 ETag（If-None-Match / 304）与 TTL 缓存，避免频繁请求。
 */
import {
  checkSafeRegex,
  validateCommunityPack,
  validatePacksIndex,
  type CommunityFilterPack,
  type CommunityPack,
  type FilterMatchField,
  type FilterPackAction,
  type FilterPackRule,
  type FilterWhenLeaf,
  type FilterWhenNode,
  type LocalizedText,
  type PacksIndex,
} from '@feedsieve/community-lists';
import { normalizeKeywordPhrase } from '../detection/keyword-rules';
import { enqueueStorageWrite } from '../platform/storage-mutex';

export const COMMUNITY_PACKS_STORAGE_KEY = 'communityPackSubscriptionsV1';
export const OFFICIAL_PACKS_BASE_URL = 'https://feedsieve.win/v1/packs';
export const OFFICIAL_PACKS_INDEX_URL = `${OFFICIAL_PACKS_BASE_URL}/index.json`;

export const PACK_INDEX_TTL_MS = 15 * 60 * 1000;
export const MIN_PACK_TTL_MS = 60 * 60 * 1000;
export const MAX_PACK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const DEFAULT_PACK_TTL_MS = 12 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 12_000;
const PACK_ID_RE = /^[a-z][a-z0-9_-]{1,63}$/;

export interface PackStorageArea {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export interface PacksIndexCache {
  index: PacksIndex;
  etag?: string;
  fetchedAt: number;
  ttlMs: number;
}

export interface SubscribedPackRecord {
  id: string;
  kind: CommunityPack['kind'];
  enabled: boolean;
  /** 仅允许 `'mark' | 'fold'`；缺省沿用规则或包的 `default_action`。 */
  actionOverride?: FilterPackAction;
  pack: CommunityPack;
  etag?: string;
  sha256?: string;
  subscribedAt: number;
  fetchedAt: number;
  sourceUrl: string;
}

export interface PackSubscriptionsState {
  version: 1;
  indexCache: PacksIndexCache | null;
  subscriptions: Record<string, SubscribedPackRecord>;
}

export interface PackClientDeps {
  storage?: PackStorageArea;
  fetchImpl?: typeof fetch;
  now?: () => number;
  baseUrl?: string;
}

export interface FetchPacksIndexResult {
  status: 'updated' | 'unchanged' | 'cached' | 'error';
  index: PacksIndex | null;
  etag?: string;
  error?: string;
}

export interface SubscribePackResult {
  ok: boolean;
  record?: SubscribedPackRecord;
  error?: string;
}

export interface RefreshSubscribedPacksResult {
  checked: number;
  updated: number;
  unchanged: number;
  skipped: number;
  errors: Array<{ id: string; error: string }>;
}

export interface PackMatchAuthor {
  followers?: number;
  following?: number;
  tweets?: number;
  accountAgeDays?: number;
  verified?: boolean;
  defaultAvatar?: boolean;
  basedIn?: string;
}

export interface PackMatchPost {
  handle: string;
  displayName?: string;
  text: string;
  bio?: string;
  links?: readonly string[];
  context?: 'timeline' | 'reply' | 'search' | 'profile';
  lang?: string;
  media?: 'none' | 'photo' | 'video' | 'gif' | 'card';
  isReply?: boolean;
  isRepost?: boolean;
  isQuote?: boolean;
  sensitive?: boolean;
  views?: number;
  likes?: number;
  replies?: number;
  retweets?: number;
  author?: PackMatchAuthor;
  /** 是否为当前登录账号本人；为 true 时无条件跳过。 */
  isSelf?: boolean;
  /** 是否在个人关注名单内；为 true 时自动跳过。 */
  isFollowing?: boolean;
  /** 是否在个人白名单内；为 true 时自动跳过。 */
  isAllowlisted?: boolean;
}

export interface PackMatchResult {
  packId: string;
  packName: LocalizedText;
  ruleId: string;
  ruleName: LocalizedText;
  /** 严格限定为 `'mark'` 或 `'fold'`，绝不允许自动拉黑。 */
  action: FilterPackAction;
  /** 第三方社区包命中绝不计入社区举报票数或规则误伤上报。 */
  reportable: false;
  /** 第三方社区包绝不允许触发自动拉黑。 */
  autoBlockAllowed: false;
}

const DEFAULT_STATE: PackSubscriptionsState = {
  version: 1,
  indexCache: null,
  subscriptions: {},
};

const COMPILED_REGEX_CACHE_MAX = 256;
const compiledRegexCache = new Map<string, RegExp | null>();

function getDefaultStorage(): PackStorageArea {
  return {
    get: (key) => browser.storage.local.get(key),
    set: (items) => browser.storage.local.set(items),
  };
}

function normalizeHandle(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function normalizePackAction(value: unknown): FilterPackAction | null {
  return value === 'mark' || value === 'fold' ? value : null;
}

function resolvePackTtlMs(pack: CommunityPack): number {
  if (pack.kind !== 'filter') return DEFAULT_PACK_TTL_MS;
  const hours = pack.update_interval_hours;
  if (typeof hours !== 'number' || !Number.isFinite(hours)) return DEFAULT_PACK_TTL_MS;
  const ms = Math.round(hours * 60 * 60 * 1000);
  return Math.max(MIN_PACK_TTL_MS, Math.min(MAX_PACK_TTL_MS, ms));
}

function normalizeStoredState(raw: unknown): PackSubscriptionsState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_STATE, subscriptions: {} };
  }
  const obj = raw as Record<string, unknown>;

  let indexCache: PacksIndexCache | null = null;
  if (obj.indexCache && typeof obj.indexCache === 'object' && !Array.isArray(obj.indexCache)) {
    const rawCache = obj.indexCache as Record<string, unknown>;
    const parsedIndex = validatePacksIndex(rawCache.index);
    const fetchedAt =
      typeof rawCache.fetchedAt === 'number' && Number.isFinite(rawCache.fetchedAt)
        ? rawCache.fetchedAt
        : 0;
    const ttlMs =
      typeof rawCache.ttlMs === 'number' && Number.isFinite(rawCache.ttlMs) && rawCache.ttlMs > 0
        ? rawCache.ttlMs
        : PACK_INDEX_TTL_MS;
    if (parsedIndex.ok) {
      indexCache = {
        index: parsedIndex.value,
        ...(typeof rawCache.etag === 'string' && rawCache.etag ? { etag: rawCache.etag } : {}),
        fetchedAt,
        ttlMs,
      };
    }
  }

  const subscriptions: Record<string, SubscribedPackRecord> = {};
  if (
    obj.subscriptions &&
    typeof obj.subscriptions === 'object' &&
    !Array.isArray(obj.subscriptions)
  ) {
    for (const [id, entry] of Object.entries(obj.subscriptions as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const item = entry as Record<string, unknown>;
      const parsedPack = validateCommunityPack(item.pack);
      if (!parsedPack.ok || parsedPack.value.id !== id) continue;
      const actionOverride = normalizePackAction(item.actionOverride) ?? undefined;
      subscriptions[id] = {
        id,
        kind: parsedPack.value.kind,
        enabled: item.enabled !== false,
        ...(actionOverride ? { actionOverride } : {}),
        pack: parsedPack.value,
        ...(typeof item.etag === 'string' && item.etag ? { etag: item.etag } : {}),
        ...(typeof item.sha256 === 'string' && item.sha256 ? { sha256: item.sha256 } : {}),
        subscribedAt:
          typeof item.subscribedAt === 'number' && Number.isFinite(item.subscribedAt)
            ? item.subscribedAt
            : 0,
        fetchedAt:
          typeof item.fetchedAt === 'number' && Number.isFinite(item.fetchedAt)
            ? item.fetchedAt
            : 0,
        sourceUrl:
          typeof item.sourceUrl === 'string' && item.sourceUrl
            ? item.sourceUrl
            : `${OFFICIAL_PACKS_BASE_URL}/${encodeURIComponent(id)}.json`,
      };
    }
  }

  return {
    version: 1,
    indexCache,
    subscriptions,
  };
}

export async function getPackSubscriptionsState(
  deps: Pick<PackClientDeps, 'storage'> = {},
): Promise<PackSubscriptionsState> {
  const storage = deps.storage ?? getDefaultStorage();
  const data = await storage.get(COMMUNITY_PACKS_STORAGE_KEY);
  return normalizeStoredState(data[COMMUNITY_PACKS_STORAGE_KEY]);
}

async function savePackSubscriptionsState(
  state: PackSubscriptionsState,
  storage: PackStorageArea,
): Promise<void> {
  await storage.set({ [COMMUNITY_PACKS_STORAGE_KEY]: state });
}

async function mutatePackSubscriptionsState<T>(
  storage: PackStorageArea,
  mutator: (current: PackSubscriptionsState) => { next?: PackSubscriptionsState; result: T },
): Promise<T> {
  return enqueueStorageWrite(async () => {
    const current = await getPackSubscriptionsState({ storage });
    const { next, result } = mutator(current);
    if (next) {
      await savePackSubscriptionsState(next, storage);
    }
    return result;
  });
}

export function subscribePackSubscriptions(
  listener: (state: PackSubscriptionsState) => void,
): () => void {
  const handler = (changes: Record<string, { newValue?: unknown }>, area: string): void => {
    if (area !== 'local' || !(COMMUNITY_PACKS_STORAGE_KEY in changes)) return;
    listener(normalizeStoredState(changes[COMMUNITY_PACKS_STORAGE_KEY]?.newValue));
  };
  browser.storage.onChanged.addListener(handler);
  return () => browser.storage.onChanged.removeListener(handler);
}

/**
 * 拉取官方社区规则包目录（`https://feedsieve.win/v1/packs/index.json`）。
 * 自动带 TTL 节流与 `If-None-Match` ETag 协商，校验失败绝不污染本地缓存。
 */
export async function fetchPacksIndex(
  options: PackClientDeps & { force?: boolean; ttlMs?: number } = {},
): Promise<FetchPacksIndexResult> {
  const storage = options.storage ?? getDefaultStorage();
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? (() => Date.now());
  const baseUrl = (options.baseUrl ?? OFFICIAL_PACKS_BASE_URL).replace(/\/+$/, '');
  const ttlMs = options.ttlMs ?? PACK_INDEX_TTL_MS;

  const state = await getPackSubscriptionsState({ storage });
  const cache = state.indexCache;
  const ts = now();

  if (!options.force && cache && ts - cache.fetchedAt < cache.ttlMs) {
    return {
      status: 'cached',
      index: cache.index,
      ...(cache.etag ? { etag: cache.etag } : {}),
    };
  }

  const headers: Record<string, string> = { accept: 'application/json' };
  if (cache?.etag) {
    headers['if-none-match'] = cache.etag;
  }

  try {
    const response = await fetchImpl(`${baseUrl}/index.json`, {
      method: 'GET',
      headers,
      credentials: 'omit',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (response.status === 304 && cache) {
      const refreshed: PacksIndexCache = {
        ...cache,
        fetchedAt: ts,
        ttlMs,
      };
      await mutatePackSubscriptionsState(storage, (latest) => ({
        next: { ...latest, indexCache: refreshed },
        result: undefined,
      }));
      return {
        status: 'unchanged',
        index: cache.index,
        ...(cache.etag ? { etag: cache.etag } : {}),
      };
    }

    if (!response.ok) {
      return {
        status: 'error',
        index: cache?.index ?? null,
        error: `http_${response.status}`,
      };
    }

    const body: unknown = await response.json();
    const parsed = validatePacksIndex(body);
    if (!parsed.ok) {
      return {
        status: 'error',
        index: cache?.index ?? null,
        error: `invalid_index:${parsed.error}`,
      };
    }

    const etag = response.headers.get('etag')?.trim() || undefined;
    const nextCache: PacksIndexCache = {
      index: parsed.value,
      ...(etag ? { etag } : {}),
      fetchedAt: ts,
      ttlMs,
    };
    await mutatePackSubscriptionsState(storage, (latest) => ({
      next: { ...latest, indexCache: nextCache },
      result: undefined,
    }));
    return {
      status: 'updated',
      index: parsed.value,
      ...(etag ? { etag } : {}),
    };
  } catch (err) {
    return {
      status: 'error',
      index: cache?.index ?? null,
      error: err instanceof Error ? err.message : 'network_error',
    };
  }
}

/**
 * 订阅指定 ID 的社区规则包：只读拉取 JSON、严格通过 `validateCommunityPack` 门禁校验后本地持久化。
 * 绝不允许 `auto_block` 或越权动作。
 */
export async function subscribeCommunityPack(
  packId: string,
  options: PackClientDeps & { actionOverride?: FilterPackAction } = {},
): Promise<SubscribePackResult> {
  if (!PACK_ID_RE.test(packId)) {
    return { ok: false, error: 'invalid_pack_id' };
  }
  const actionOverride =
    options.actionOverride !== undefined ? normalizePackAction(options.actionOverride) : undefined;
  if (options.actionOverride !== undefined && !actionOverride) {
    return { ok: false, error: 'invalid_pack_action' };
  }

  const storage = options.storage ?? getDefaultStorage();
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? (() => Date.now());
  const baseUrl = (options.baseUrl ?? OFFICIAL_PACKS_BASE_URL).replace(/\/+$/, '');
  const sourceUrl = `${baseUrl}/${encodeURIComponent(packId)}.json`;

  const state = await getPackSubscriptionsState({ storage });
  const existing = state.subscriptions[packId];
  const ts = now();

  const headers: Record<string, string> = { accept: 'application/json' };
  if (existing?.etag) {
    headers['if-none-match'] = existing.etag;
  }

  try {
    const response = await fetchImpl(sourceUrl, {
      method: 'GET',
      headers,
      credentials: 'omit',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (response.status === 304 && existing) {
      const updatedRecord = await mutatePackSubscriptionsState(storage, (latest) => {
        const base = latest.subscriptions[packId] ?? existing;
        const updated: SubscribedPackRecord = {
          ...base,
          enabled: true,
          ...(actionOverride ? { actionOverride } : {}),
          fetchedAt: ts,
        };
        return {
          next: {
            ...latest,
            subscriptions: { ...latest.subscriptions, [packId]: updated },
          },
          result: updated,
        };
      });
      return { ok: true, record: updatedRecord };
    }

    if (!response.ok) {
      return { ok: false, error: `http_${response.status}` };
    }

    const body: unknown = await response.json();
    const parsed = validateCommunityPack(body);
    if (!parsed.ok) {
      return { ok: false, error: `invalid_pack:${parsed.error}` };
    }
    if (parsed.value.id !== packId) {
      return { ok: false, error: 'pack_id_mismatch' };
    }

    const etag = response.headers.get('etag')?.trim() || undefined;
    const record = await mutatePackSubscriptionsState(storage, (latest) => {
      const prev = latest.subscriptions[packId] ?? existing;
      const indexMeta = latest.indexCache?.index.packs.find((item) => item.id === packId);
      const nextRecord: SubscribedPackRecord = {
        id: parsed.value.id,
        kind: parsed.value.kind,
        enabled: true,
        ...(actionOverride
          ? { actionOverride }
          : prev?.actionOverride
            ? { actionOverride: prev.actionOverride }
            : {}),
        pack: parsed.value,
        ...(etag ? { etag } : {}),
        ...(indexMeta?.sha256 ? { sha256: indexMeta.sha256 } : {}),
        subscribedAt: prev?.subscribedAt ?? ts,
        fetchedAt: ts,
        sourceUrl,
      };
      return {
        next: {
          ...latest,
          subscriptions: { ...latest.subscriptions, [packId]: nextRecord },
        },
        result: nextRecord,
      };
    });
    return { ok: true, record };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'network_error',
    };
  }
}

export async function unsubscribeCommunityPack(
  packId: string,
  deps: Pick<PackClientDeps, 'storage'> = {},
): Promise<boolean> {
  const storage = deps.storage ?? getDefaultStorage();
  return mutatePackSubscriptionsState(storage, (state) => {
    if (!(packId in state.subscriptions)) return { result: false };
    const nextSubs = { ...state.subscriptions };
    delete nextSubs[packId];
    return { next: { ...state, subscriptions: nextSubs }, result: true };
  });
}

export async function setCommunityPackEnabled(
  packId: string,
  enabled: boolean,
  deps: Pick<PackClientDeps, 'storage'> = {},
): Promise<SubscribedPackRecord | null> {
  const storage = deps.storage ?? getDefaultStorage();
  return mutatePackSubscriptionsState(storage, (state) => {
    const existing = state.subscriptions[packId];
    if (!existing) return { result: null };
    const next: SubscribedPackRecord = { ...existing, enabled };
    return {
      next: { ...state, subscriptions: { ...state.subscriptions, [packId]: next } },
      result: next,
    };
  });
}

export async function setCommunityPackAction(
  packId: string,
  action: FilterPackAction,
  deps: Pick<PackClientDeps, 'storage'> = {},
): Promise<SubscribedPackRecord | null> {
  const safeAction = normalizePackAction(action);
  if (!safeAction) return null;
  const storage = deps.storage ?? getDefaultStorage();
  return mutatePackSubscriptionsState(storage, (state) => {
    const existing = state.subscriptions[packId];
    if (!existing || existing.kind !== 'filter') return { result: null };
    const next: SubscribedPackRecord = { ...existing, actionOverride: safeAction };
    return {
      next: { ...state, subscriptions: { ...state.subscriptions, [packId]: next } },
      result: next,
    };
  });
}

/**
 * 按各包 `update_interval_hours` TTL 与 ETag 刷新已启用的订阅包。
 */
export async function refreshSubscribedPacks(
  options: PackClientDeps & { force?: boolean } = {},
): Promise<RefreshSubscribedPacksResult> {
  const storage = options.storage ?? getDefaultStorage();
  const now = options.now ?? (() => Date.now());
  const state = await getPackSubscriptionsState({ storage });
  const ts = now();

  const result: RefreshSubscribedPacksResult = {
    checked: 0,
    updated: 0,
    unchanged: 0,
    skipped: 0,
    errors: [],
  };

  for (const record of Object.values(state.subscriptions)) {
    if (!record.enabled) {
      result.skipped += 1;
      continue;
    }
    const ttlMs = resolvePackTtlMs(record.pack);
    if (!options.force && ts - record.fetchedAt < ttlMs) {
      result.skipped += 1;
      continue;
    }
    result.checked += 1;
    const prevVersion = record.pack.version;
    const prevEtag = record.etag;
    const outcome = await subscribeCommunityPack(record.id, {
      storage,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      now,
      ...(options.baseUrl ? { baseUrl: options.baseUrl } : {}),
    });
    if (!outcome.ok) {
      result.errors.push({ id: record.id, error: outcome.error ?? 'refresh_failed' });
    } else if (
      outcome.record &&
      (outcome.record.pack.version !== prevVersion || outcome.record.etag !== prevEtag)
    ) {
      result.updated += 1;
    } else {
      result.unchanged += 1;
    }
  }

  return result;
}

// ---------- 纯本地规则包匹配引擎（只读、零网络、自动跳过关注与白名单） ----------

function getCompiledSafeRegex(pattern: string, flags?: string): RegExp | null {
  const key = `${flags ?? ''}\0${pattern}`;
  if (compiledRegexCache.has(key)) {
    return compiledRegexCache.get(key) ?? null;
  }
  const checked = checkSafeRegex(pattern, flags);
  let compiled: RegExp | null = null;
  if (checked.ok) {
    try {
      compiled = new RegExp(checked.value.pattern, checked.value.flags ?? '');
    } catch {
      compiled = null;
    }
  }
  if (compiledRegexCache.size >= COMPILED_REGEX_CACHE_MAX) {
    const first = compiledRegexCache.keys().next().value;
    if (first !== undefined) compiledRegexCache.delete(first);
  }
  compiledRegexCache.set(key, compiled);
  return compiled;
}

function getPostFieldText(post: PackMatchPost, field: FilterMatchField): string {
  switch (field) {
    case 'text':
      return post.text ?? '';
    case 'bio':
      return post.bio ?? '';
    case 'display_name':
      return post.displayName ?? '';
    case 'handle':
      return normalizeHandle(post.handle);
  }
}

function normalizeForMode(text: string, mode: 'strict' | 'exact'): string {
  return mode === 'exact' ? text.toLowerCase() : normalizeKeywordPhrase(text);
}

function matchesTermsSequence(
  haystack: string,
  terms: readonly string[],
  maxGap?: number,
): boolean {
  if (terms.length === 0) return false;
  let searchFrom = 0;
  for (let i = 0; i < terms.length; i++) {
    const term = terms[i]!;
    if (!term) return false;
    const idx = haystack.indexOf(term, searchFrom);
    if (idx === -1) return false;
    if (i > 0 && maxGap !== undefined && idx - searchFrom > maxGap) {
      // 当前起点后超过 max_gap：从首个词的下一次出现位置重试
      const firstTerm = terms[0]!;
      const nextStart = haystack.indexOf(firstTerm, haystack.indexOf(firstTerm) + 1);
      if (nextStart === -1) return false;
      return matchesTermsSequence(haystack.slice(nextStart), terms, maxGap);
    }
    searchFrom = idx + term.length;
  }
  return true;
}

function extractLinkHosts(links: readonly string[] | undefined): string[] {
  if (!links || links.length === 0) return [];
  const out: string[] = [];
  for (const raw of links) {
    try {
      const host = new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
      if (host && !out.includes(host)) out.push(host);
    } catch {
      const cleaned = raw
        .trim()
        .toLowerCase()
        .replace(/^www\./, '');
      if (cleaned && !cleaned.includes(' ') && !out.includes(cleaned)) out.push(cleaned);
    }
  }
  return out;
}

function readNumberField(post: PackMatchPost, field: string): number | undefined {
  switch (field) {
    case 'text_length':
      return (post.text ?? '').length;
    case 'bio_length':
      return (post.bio ?? '').length;
    case 'views':
      return post.views;
    case 'likes':
      return post.likes;
    case 'replies':
      return post.replies;
    case 'retweets':
      return post.retweets;
    case 'author.followers':
      return post.author?.followers;
    case 'author.following':
      return post.author?.following;
    case 'author.tweets':
      return post.author?.tweets;
    case 'author.account_age_days':
      return post.author?.accountAgeDays;
    case 'author.following_ratio': {
      const followers = post.author?.followers;
      const following = post.author?.following;
      if (typeof following !== 'number' || typeof followers !== 'number') return undefined;
      return following / Math.max(1, followers);
    }
    default:
      return undefined;
  }
}

function readBooleanField(post: PackMatchPost, field: string): boolean | undefined {
  switch (field) {
    case 'is_reply':
      return post.isReply;
    case 'is_repost':
      return post.isRepost;
    case 'is_quote':
      return post.isQuote;
    case 'sensitive':
      return post.sensitive;
    case 'author.verified':
      return post.author?.verified;
    case 'author.default_avatar':
      return post.author?.defaultAvatar;
    default:
      return undefined;
  }
}

function readEnumField(post: PackMatchPost, field: string): string | undefined {
  switch (field) {
    case 'context':
      return post.context;
    case 'lang':
      return post.lang?.toLowerCase();
    case 'media':
      return post.media;
    case 'author.based_in':
      return post.author?.basedIn?.toLowerCase();
    default:
      return undefined;
  }
}

function evaluateWhenLeaf(
  post: PackMatchPost,
  leaf: FilterWhenLeaf,
  normalizeMode: 'strict' | 'exact',
): boolean {
  if (leaf.field === 'link_hosts') {
    const hosts = extractLinkHosts(post.links);
    if (hosts.length === 0) return false;
    const targets = leaf.value.map((v) => v.toLowerCase());
    if (leaf.op === 'eq_any') {
      return hosts.some((host) => targets.includes(host));
    }
    return hosts.some((host) =>
      targets.some((target) => host === target || host.endsWith(`.${target}`)),
    );
  }

  if (
    leaf.field === 'text' ||
    leaf.field === 'bio' ||
    leaf.field === 'display_name' ||
    leaf.field === 'handle'
  ) {
    const raw = getPostFieldText(post, leaf.field);
    if (leaf.op === 'regex') {
      const re = getCompiledSafeRegex(leaf.value, leaf.flags);
      return re ? re.test(raw) : false;
    }
    const normalizedText = normalizeForMode(raw, normalizeMode);
    if (leaf.op === 'contains_any') {
      return leaf.value.some((needle) => {
        const clean = normalizeForMode(needle, normalizeMode);
        return clean.length > 0 && normalizedText.includes(clean);
      });
    }
    const cleanNeedle = normalizeForMode(leaf.value, normalizeMode);
    if (!cleanNeedle) return false;
    switch (leaf.op) {
      case 'contains':
        return normalizedText.includes(cleanNeedle);
      case 'not_contains':
        return !normalizedText.includes(cleanNeedle);
      case 'starts_with':
        return normalizedText.startsWith(cleanNeedle);
      case 'eq':
        return normalizedText === cleanNeedle;
      default:
        return false;
    }
  }

  if (
    leaf.field === 'context' ||
    leaf.field === 'lang' ||
    leaf.field === 'media' ||
    leaf.field === 'author.based_in'
  ) {
    const actual = readEnumField(post, leaf.field);
    if (actual === undefined) return false;
    const set = new Set(leaf.value.map((v) => v.toLowerCase()));
    return leaf.op === 'in' ? set.has(actual) : !set.has(actual);
  }

  if (
    leaf.field === 'is_reply' ||
    leaf.field === 'is_repost' ||
    leaf.field === 'is_quote' ||
    leaf.field === 'sensitive' ||
    leaf.field === 'author.verified' ||
    leaf.field === 'author.default_avatar'
  ) {
    const actual = readBooleanField(post, leaf.field);
    return actual !== undefined && actual === leaf.value;
  }

  const num = readNumberField(post, leaf.field);
  if (num === undefined || !Number.isFinite(num)) return false;
  switch (leaf.op) {
    case 'lt':
      return num < leaf.value;
    case 'lte':
      return num <= leaf.value;
    case 'gt':
      return num > leaf.value;
    case 'gte':
      return num >= leaf.value;
    case 'eq':
      return num === leaf.value;
    default:
      return false;
  }
}

function evaluateWhenNode(
  post: PackMatchPost,
  node: FilterWhenNode,
  normalizeMode: 'strict' | 'exact',
): boolean {
  if ('all' in node) {
    return node.all.every((child) => evaluateWhenNode(post, child, normalizeMode));
  }
  if ('any' in node) {
    return node.any.some((child) => evaluateWhenNode(post, child, normalizeMode));
  }
  if ('not' in node) {
    return !evaluateWhenNode(post, node.not, normalizeMode);
  }
  return evaluateWhenLeaf(post, node, normalizeMode);
}

function matchesFilterRule(post: PackMatchPost, rule: FilterPackRule): boolean {
  const mode = rule.normalize ?? 'strict';
  const fields: readonly FilterMatchField[] =
    rule.fields && rule.fields.length > 0 ? rule.fields : ['text'];

  let hasCondition = false;

  if (rule.phrase) {
    hasCondition = true;
    const needle = normalizeForMode(rule.phrase, mode);
    if (!needle) return false;
    const hit = fields.some((field) =>
      normalizeForMode(getPostFieldText(post, field), mode).includes(needle),
    );
    if (!hit) return false;
  }

  if (rule.terms && rule.terms.length > 0) {
    hasCondition = true;
    const normalizedTerms = rule.terms.map((t) => normalizeForMode(t, mode)).filter(Boolean);
    if (normalizedTerms.length !== rule.terms.length) return false;
    const hit = fields.some((field) =>
      matchesTermsSequence(
        normalizeForMode(getPostFieldText(post, field), mode),
        normalizedTerms,
        rule.max_gap,
      ),
    );
    if (!hit) return false;
  }

  if (rule.regex) {
    hasCondition = true;
    const re = getCompiledSafeRegex(rule.regex.pattern, rule.regex.flags);
    if (!re) return false;
    const hit = fields.some((field) => re.test(getPostFieldText(post, field)));
    if (!hit) return false;
  }

  if (rule.when) {
    hasCondition = true;
    if (!evaluateWhenNode(post, rule.when, mode)) return false;
  }

  return hasCondition;
}

function isPackExpired(pack: CommunityFilterPack, now: number): boolean {
  if (!pack.expires_at) return false;
  const expiresMs = Date.parse(pack.expires_at);
  return Number.isFinite(expiresMs) && expiresMs <= now;
}

/**
 * 纯本地安全匹配已启用的订阅过滤包。
 *
 * 硬保障：
 * - 自动跳过本人（`isSelf`）、个人白名单（`isAllowlisted`）与已关注账号（`isFollowing`）；
 * - 仅评估已启用且未过期的 `kind === 'filter'` 规则包；
 * - 返回动作严格限定在 `'mark' | 'fold'`，并显式标明 `reportable: false, autoBlockAllowed: false`。
 */
export function matchSubscribedPacks(
  post: PackMatchPost,
  subscriptions: readonly SubscribedPackRecord[],
  options: { now?: number } = {},
): PackMatchResult | null {
  // 自动跳过本人、个人白名单与关注账号
  if (post.isSelf || post.isAllowlisted || post.isFollowing) {
    return null;
  }
  const handle = normalizeHandle(post.handle);
  if (!handle) return null;
  const now = options.now ?? Date.now();

  for (const sub of subscriptions) {
    if (!sub.enabled || sub.pack.kind !== 'filter') continue;
    const pack = sub.pack;
    if (isPackExpired(pack, now)) continue;
    if (pack.exempt_handles?.includes(handle)) continue;

    if (pack.blocked_handles?.includes(handle)) {
      const action = normalizePackAction(sub.actionOverride ?? pack.default_action) ?? 'mark';
      return {
        packId: pack.id,
        packName: pack.name,
        ruleId: `${pack.id}:handle`,
        ruleName: pack.name,
        action,
        reportable: false,
        autoBlockAllowed: false,
      };
    }

    for (const rule of pack.rules) {
      if (!matchesFilterRule(post, rule)) continue;
      const action =
        normalizePackAction(sub.actionOverride ?? rule.action ?? pack.default_action) ?? 'mark';
      return {
        packId: pack.id,
        packName: pack.name,
        ruleId: rule.id,
        ruleName: rule.name,
        action,
        reportable: false,
        autoBlockAllowed: false,
      };
    }
  }

  return null;
}
