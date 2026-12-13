/**
 * 内容脚本与后台的轻量增量同步：
 * 1. `createHistorySync`：新标签页或刷新后，向后台 `shared-insight` 按需拉取当前页帖子
 *    最近 90 分钟的干净观测轨迹并合入本地 `insightStore`，避免刷新丢失实测差分基准；
 * 2. `createKnownBaselines`：向后台查询本地 `profile-catalog` 已建档博主的常态中位基线，
 *    让首页/详情页的悬停卡片也能展示「比 TA 平时高 N 倍」与自己的帖子诊断（零网络请求）。
 */
import type { ProfileBaseline, ViewObservation } from '@feedsieve/metrics';
import type { TweetStatsStore } from './tweet-stats';

export const PROFILE_BASELINES_MESSAGE = 'feedsieve:profile-baselines';

const POST_ID_RE = /^\d{1,20}$/;
const HANDLE_RE = /^[a-z0-9_]{1,15}$/;
const MAX_REQUESTED_POSTS = 3_000;
const MAX_KNOWN_BASELINES = 1_000;
const HISTORY_BATCH_LIMIT = 100;
const BASELINE_BATCH_LIMIT = 50;

function validHistoryRecord(
  value: unknown,
): value is { postId: string; history: ViewObservation[] } {
  if (!value || typeof value !== 'object') return false;
  const raw = value as { postId?: unknown; history?: unknown };
  return (
    typeof raw.postId === 'string' && POST_ID_RE.test(raw.postId) && Array.isArray(raw.history)
  );
}

function validBaselineEntry(
  value: unknown,
): value is { handle: string; baseline: ProfileBaseline } {
  if (!value || typeof value !== 'object') return false;
  const raw = value as { handle?: unknown; baseline?: Record<string, unknown> };
  if (typeof raw.handle !== 'string' || !HANDLE_RE.test(raw.handle)) return false;
  const b = raw.baseline;
  return Boolean(
    b &&
    typeof b === 'object' &&
    typeof b.medianViews === 'number' &&
    Number.isFinite(b.medianViews) &&
    b.medianViews > 0 &&
    typeof b.medianLikes === 'number' &&
    Number.isFinite(b.medianLikes) &&
    b.medianLikes >= 0 &&
    typeof b.sample === 'number' &&
    Number.isInteger(b.sample) &&
    b.sample > 0,
  );
}

function rememberCap<K, V>(map: Map<K, V>, key: K, value: V, max: number): void {
  map.delete(key);
  map.set(key, value);
  if (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

export function createHistorySync(deps: {
  store: Pick<TweetStatsStore, 'hasBaseline' | 'mergeHistories'>;
  request: (postIds: string[]) => Promise<unknown>;
  onMerged: () => void;
  delayMs?: number;
}) {
  const delayMs = deps.delayMs ?? 300;
  const requested = new Set<string>();
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  async function flush(): Promise<void> {
    timer = undefined;
    if (stopped || pending.size === 0) return;
    const batch = [...pending].slice(0, HISTORY_BATCH_LIMIT);
    for (const id of batch) pending.delete(id);
    if (pending.size > 0) timer = setTimeout(() => void flush(), delayMs);
    const raw = await deps.request(batch).catch(() => null);
    if (stopped || !Array.isArray(raw)) return;
    const valid = raw.filter(validHistoryRecord);
    if (valid.length === 0) return;
    if (deps.store.mergeHistories(valid) > 0) deps.onMerged();
  }

  function observe(postIds: readonly string[]): void {
    if (stopped) return;
    let added = false;
    for (const postId of postIds) {
      if (!POST_ID_RE.test(postId) || requested.has(postId) || deps.store.hasBaseline(postId)) {
        continue;
      }
      requested.add(postId);
      if (requested.size > MAX_REQUESTED_POSTS) {
        const oldest = requested.values().next().value;
        if (oldest !== undefined) requested.delete(oldest);
      }
      pending.add(postId);
      added = true;
    }
    if (added && timer === undefined) {
      timer = setTimeout(() => void flush(), delayMs);
    }
  }

  function stop(): void {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    pending.clear();
  }

  return { observe, flush, stop };
}

export function createKnownBaselines(deps: {
  request: (handles: string[]) => Promise<unknown>;
  onUpdated?: () => void;
  delayMs?: number;
}) {
  const delayMs = deps.delayMs ?? 400;
  const cache = new Map<string, ProfileBaseline | null>();
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  async function flush(): Promise<void> {
    timer = undefined;
    if (stopped || pending.size === 0) return;
    const batch = [...pending].slice(0, BASELINE_BATCH_LIMIT);
    for (const handle of batch) pending.delete(handle);
    if (pending.size > 0) timer = setTimeout(() => void flush(), delayMs);
    const raw = await deps.request(batch).catch(() => null);
    if (stopped || !Array.isArray(raw)) return;
    const found = new Map<string, ProfileBaseline>();
    for (const item of raw) {
      if (validBaselineEntry(item)) found.set(item.handle, item.baseline);
    }
    let changed = false;
    for (const handle of batch) {
      const next = found.get(handle) ?? null;
      const prev = cache.get(handle);
      if (
        prev?.medianViews !== next?.medianViews ||
        prev?.sample !== next?.sample ||
        (prev === undefined && next !== null)
      ) {
        changed = true;
      }
      rememberCap(cache, handle, next, MAX_KNOWN_BASELINES);
    }
    if (changed) deps.onUpdated?.();
  }

  function observe(handles: readonly string[]): void {
    if (stopped) return;
    let added = false;
    for (const raw of handles) {
      const handle = raw.toLowerCase();
      if (!HANDLE_RE.test(handle) || cache.has(handle) || pending.has(handle)) continue;
      pending.add(handle);
      added = true;
    }
    if (added && timer === undefined) {
      timer = setTimeout(() => void flush(), delayMs);
    }
  }

  function invalidate(handles: readonly string[]): void {
    for (const raw of handles) {
      const handle = raw.toLowerCase();
      cache.delete(handle);
    }
  }

  function get(handle: string): ProfileBaseline | null {
    return cache.get(handle.toLowerCase()) ?? null;
  }

  function stop(): void {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    pending.clear();
  }

  return { observe, invalidate, get, flush, stop };
}
