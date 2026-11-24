/**
 * 被动本地互动记忆引擎（后台 Service Worker 常驻）。
 *
 * 零额外 X 请求、零解析改动：直接消费后台在 INSIGHT_OBSERVE_MESSAGE 里已收到的
 * SanitizedTweetStat（含 inReplyToHandle / inReplyToId）。
 * - 严格按 selfHandle 分区存储（切大小号不串交集）；
 * - 按 postId 去重（同一条回复滑过屏幕不会重复累加）；
 * - 5 秒防抖攒批写盘（同 profile-catalog.ts），绝不触发 storage.local 写频控；
 * - 用户点击「历史对话」打开 X /search 后，SearchTimeline 响应自然流经本引擎，
 *   从此在资料卡与「阅人」里直接显示「互动过 N 次 · 上次 M 天前」与最近摘录。
 */
import { normalizeStrictHandle, sanitizeXUserId } from '../platform/xhr-bridge-guard';

export const INTERACTION_MEMORY_KEY = 'interactionMemoryV1';
export const INTERACTION_GET_MESSAGE = 'feedsieve:interaction-get';
export const INTERACTION_CLEAR_MESSAGE = 'feedsieve:interaction-clear';
export const INTERACTION_UPDATED_MESSAGE = 'feedsieve:interaction-updated';

const MAX_RECENT_SAMPLES = 5;
const MAX_SEEN_POST_IDS = 200;
const MAX_SNIPPET_LEN = 120;
const PERSIST_DELAY_MS = 5_000;
const BROADCAST_DELAY_MS = 1_000;
const TWITTER_EPOCH = 1288834974657;

export interface InteractionSample {
  postId: string;
  /** 'me' = 我回复了 TA；'them' = TA 回复了我 */
  dir: 'me' | 'them';
  at: number;
  snippet?: string;
}

export interface InteractionSummary {
  handle: string;
  meToThem: number;
  themToMe: number;
  firstAt: number;
  lastAt: number;
  recent: InteractionSample[];
  seenPostIds: string[];
}

export interface InteractionStorage {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

type PartitionedStore = Record<string, Record<string, InteractionSummary>>;

function snowflakeTime(postId: string): number | undefined {
  try {
    const ms = Number((BigInt(postId) >> 22n) + BigInt(TWITTER_EPOCH));
    return Number.isFinite(ms) && ms > TWITTER_EPOCH ? ms : undefined;
  } catch {
    return undefined;
  }
}

function cleanSnippet(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, MAX_SNIPPET_LEN) : undefined;
}

function normalizeSample(raw: unknown): InteractionSample | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const postId = sanitizeXUserId(r.postId);
  if (!postId) return null;
  const dir = r.dir === 'me' || r.dir === 'them' ? r.dir : null;
  if (!dir) return null;
  const at =
    typeof r.at === 'number' && Number.isFinite(r.at) && r.at > 0
      ? Math.floor(r.at)
      : (snowflakeTime(postId) ?? 0);
  const snippet = cleanSnippet(r.snippet);
  return {
    postId,
    dir,
    at,
    ...(snippet ? { snippet } : {}),
  };
}

function nonNegativeInt(v: unknown): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : 0;
}

/** 跨消息边界 / 存储边界的严格形状校验。 */
export function asInteractionSummary(value: unknown): InteractionSummary | null {
  if (!value || typeof value !== 'object') return null;
  const r = value as Record<string, unknown>;
  const handle = normalizeStrictHandle(r.handle);
  if (!handle) return null;
  const meToThem = nonNegativeInt(r.meToThem);
  const themToMe = nonNegativeInt(r.themToMe);
  const firstAt =
    typeof r.firstAt === 'number' && Number.isFinite(r.firstAt) && r.firstAt >= 0
      ? Math.floor(r.firstAt)
      : 0;
  const lastAt =
    typeof r.lastAt === 'number' && Number.isFinite(r.lastAt) && r.lastAt >= 0
      ? Math.floor(r.lastAt)
      : firstAt;
  const recent: InteractionSample[] = [];
  const seenRecent = new Set<string>();
  if (Array.isArray(r.recent)) {
    for (const item of r.recent) {
      const sample = normalizeSample(item);
      if (!sample || seenRecent.has(sample.postId)) continue;
      seenRecent.add(sample.postId);
      recent.push(sample);
    }
  }
  recent.sort((a, b) => b.at - a.at || b.postId.localeCompare(a.postId));
  const seenPostIds: string[] = [];
  const seenSet = new Set<string>();
  if (Array.isArray(r.seenPostIds)) {
    for (const rawId of r.seenPostIds) {
      const id = sanitizeXUserId(rawId);
      if (!id || seenSet.has(id)) continue;
      seenSet.add(id);
      seenPostIds.push(id);
    }
  }
  return {
    handle,
    meToThem,
    themToMe,
    firstAt,
    lastAt,
    recent: recent.slice(0, MAX_RECENT_SAMPLES),
    seenPostIds: seenPostIds.slice(-MAX_SEEN_POST_IDS),
  };
}

function normalizePartitionedStore(raw: unknown): PartitionedStore {
  const out: PartitionedStore = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [rawSelf, rawByOther] of Object.entries(raw as Record<string, unknown>)) {
    const self = normalizeStrictHandle(rawSelf);
    if (!self || !rawByOther || typeof rawByOther !== 'object') continue;
    const bucket: Record<string, InteractionSummary> = {};
    for (const item of Object.values(rawByOther as Record<string, unknown>)) {
      const summary = asInteractionSummary(item);
      if (summary && summary.handle !== self) bucket[summary.handle] = summary;
    }
    if (Object.keys(bucket).length > 0) out[self] = bucket;
  }
  return out;
}

export function createInteractionMemory(deps: {
  storage: InteractionStorage;
  getSelfHandle: () => Promise<string | null>;
  broadcast?: (selfHandle: string, handles: string[]) => void;
  now?: () => number;
  persistDelayMs?: number;
  broadcastDelayMs?: number;
}) {
  const now = deps.now ?? (() => Date.now());
  const persistDelayMs = deps.persistDelayMs ?? PERSIST_DELAY_MS;
  const broadcastDelayMs = deps.broadcastDelayMs ?? BROADCAST_DELAY_MS;

  let store: PartitionedStore | null = null;
  let loadPromise: Promise<PartitionedStore> | null = null;
  let dirty = false;
  let persistTimer: ReturnType<typeof setTimeout> | undefined;
  let broadcastTimer: ReturnType<typeof setTimeout> | undefined;
  const changedBySelf = new Map<string, Set<string>>();

  function load(): Promise<PartitionedStore> {
    if (store) return Promise.resolve(store);
    loadPromise ??= deps.storage
      .get(INTERACTION_MEMORY_KEY)
      .catch((): Record<string, unknown> => ({}))
      .then((stored) => {
        store = normalizePartitionedStore(stored[INTERACTION_MEMORY_KEY]);
        return store;
      });
    return loadPromise;
  }

  async function persist(): Promise<void> {
    if (!dirty || !store) return;
    dirty = false;
    await deps.storage.set({ [INTERACTION_MEMORY_KEY]: store }).catch(() => undefined);
  }

  function schedule(): void {
    persistTimer ??= setTimeout(() => {
      persistTimer = undefined;
      void persist();
    }, persistDelayMs);
    broadcastTimer ??= setTimeout(() => {
      broadcastTimer = undefined;
      for (const [selfHandle, handles] of changedBySelf) {
        if (handles.size > 0) deps.broadcast?.(selfHandle, [...handles]);
      }
      changedBySelf.clear();
    }, broadcastDelayMs);
  }

  async function ingest(observations: unknown): Promise<number> {
    if (!Array.isArray(observations) || observations.length === 0) return 0;
    const rawSelf = await deps.getSelfHandle().catch(() => null);
    const self = normalizeStrictHandle(rawSelf);
    if (!self) return 0;

    const data = await load();
    let recorded = 0;

    for (const observation of observations) {
      if (!observation || typeof observation !== 'object') continue;
      const tweets = (observation as { tweets?: unknown }).tweets;
      if (!Array.isArray(tweets)) continue;

      for (const rawTweet of tweets) {
        if (!rawTweet || typeof rawTweet !== 'object') continue;
        const t = rawTweet as Record<string, unknown>;
        const postId = sanitizeXUserId(t.postId);
        const author = normalizeStrictHandle(t.handle);
        const replyTo = normalizeStrictHandle(t.inReplyToHandle);
        if (!postId || !author || !replyTo || author === replyTo) continue;

        let other: string | null = null;
        let dir: 'me' | 'them' | null = null;
        if (author === self) {
          other = replyTo;
          dir = 'me';
        } else if (replyTo === self) {
          other = author;
          dir = 'them';
        }
        if (!other || !dir) continue;

        const partition = (data[self] ??= {});
        let entry = partition[other];
        if (entry?.seenPostIds.includes(postId)) continue;

        const at =
          typeof t.createdAt === 'number' && Number.isFinite(t.createdAt) && t.createdAt > 0
            ? Math.floor(t.createdAt)
            : (snowflakeTime(postId) ?? now());
        const snippet = cleanSnippet(t.snippet);

        if (!entry) {
          entry = {
            handle: other,
            meToThem: 0,
            themToMe: 0,
            firstAt: at,
            lastAt: at,
            recent: [],
            seenPostIds: [],
          };
          partition[other] = entry;
        }

        if (dir === 'me') entry.meToThem += 1;
        else entry.themToMe += 1;
        entry.firstAt = entry.firstAt > 0 ? Math.min(entry.firstAt, at) : at;
        entry.lastAt = Math.max(entry.lastAt, at);
        entry.seenPostIds.push(postId);
        if (entry.seenPostIds.length > MAX_SEEN_POST_IDS) {
          entry.seenPostIds = entry.seenPostIds.slice(-MAX_SEEN_POST_IDS);
        }
        entry.recent.push({ postId, dir, at, ...(snippet ? { snippet } : {}) });
        entry.recent.sort((a, b) => b.at - a.at || b.postId.localeCompare(a.postId));
        if (entry.recent.length > MAX_RECENT_SAMPLES) {
          entry.recent = entry.recent.slice(0, MAX_RECENT_SAMPLES);
        }

        recorded += 1;
        dirty = true;
        let set = changedBySelf.get(self);
        if (!set) {
          set = new Set();
          changedBySelf.set(self, set);
        }
        set.add(other);
      }
    }

    if (recorded > 0) schedule();
    return recorded;
  }

  async function get(
    targetHandle: string,
    selfHandleOverride?: string | null,
  ): Promise<InteractionSummary | null> {
    const target = normalizeStrictHandle(targetHandle);
    if (!target) return null;
    const rawSelf = selfHandleOverride ?? (await deps.getSelfHandle().catch(() => null));
    const self = normalizeStrictHandle(rawSelf);
    if (!self || self === target) return null;
    const data = await load();
    const summary = data[self]?.[target];
    return summary
      ? { ...summary, recent: [...summary.recent], seenPostIds: [...summary.seenPostIds] }
      : null;
  }

  async function clear(): Promise<void> {
    if (persistTimer !== undefined) clearTimeout(persistTimer);
    persistTimer = undefined;
    store = {};
    dirty = false;
    changedBySelf.clear();
    await deps.storage.remove(INTERACTION_MEMORY_KEY).catch(() => undefined);
  }

  async function flush(): Promise<void> {
    if (persistTimer !== undefined) clearTimeout(persistTimer);
    persistTimer = undefined;
    await persist();
  }

  return { ingest, get, clear, flush };
}

export type InteractionMemory = ReturnType<typeof createInteractionMemory>;
