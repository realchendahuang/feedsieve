import type { ProfileBaseline } from '@feedsieve/metrics';
import { enqueueStorageWrite } from '../platform/storage-mutex';
import { DEFAULT_MODULE_SETTINGS, type ModuleSettings } from '../settings/module-settings';

export const PROFILE_MEDIAN_VIEWS_KEY = 'profileMedianViewsV1';
export const MUTE_BUDGET_KEY = 'muteWriteBudgetV1';
export const MUTE_RESERVE_MESSAGE = 'feedsieve:mute-reserve-slot';
export const MUTE_REFUND_MESSAGE = 'feedsieve:mute-refund-slot';
export const MUTE_WAIT_SLOT_MESSAGE = 'feedsieve:mute-wait-slot';
export const MUTE_MIN_INTERVAL_MS = 2_000;
export const MUTE_DAILY_LIMIT = 30;

/**
 * MV3 Service Worker 模块开关冷启动门控：
 * - 热路径（loaded === true）同步返回最新内存快照，避免 await 破坏 sidePanel.open 等用户手势。
 * - 冷启动（loaded === false）复用同一个 Promise，杜绝首批消息按默认全开误放行。
 */
export function createModuleGate(deps: {
  load: () => Promise<ModuleSettings>;
  subscribe: (onChange: (next: ModuleSettings) => void) => void;
}) {
  let current: ModuleSettings = DEFAULT_MODULE_SETTINGS;
  let loaded = false;
  const ready: Promise<ModuleSettings> = deps
    .load()
    .then((value) => {
      current = value;
      loaded = true;
      return current;
    })
    .catch(() => {
      loaded = true;
      return current;
    });
  deps.subscribe((value) => {
    current = value;
    loaded = true;
  });

  return {
    isReady: () => loaded,
    getCached: () => current,
    ensure: (): Promise<ModuleSettings> => (loaded ? Promise.resolve(current) : ready),
  };
}

export interface BaselineSessionStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

/**
 * 已建档博主基线缓存（bounded LRU）+ `medianViews` 的 `storage.session` 轻量镜像：
 * SW 休眠重启后无需全盘重扫所有博主分片，即可立即恢复热帖离群倍数所需的 medianViews。
 */
export function createBaselineCache(deps: {
  storage: BaselineSessionStorage;
  maxEntries?: number;
  persistDelayMs?: number;
}) {
  const maxEntries = deps.maxEntries ?? 500;
  const persistDelayMs = deps.persistDelayMs ?? 1_000;
  const baselines = new Map<string, ProfileBaseline | null>();
  const medianViews = new Map<string, number>();
  let persistTimer: ReturnType<typeof setTimeout> | undefined;
  let warmed = false;
  let warmPromise: Promise<void> | null = null;

  function trim<V>(cache: Map<string, V>): void {
    while (cache.size > maxEntries) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }

  function schedulePersist(): void {
    if (persistTimer !== undefined) return;
    persistTimer = setTimeout(() => {
      persistTimer = undefined;
      const snapshot: Record<string, number> = {};
      for (const [handle, value] of medianViews.entries()) {
        snapshot[handle] = value;
      }
      void deps.storage.set({ [PROFILE_MEDIAN_VIEWS_KEY]: snapshot }).catch(() => undefined);
    }, persistDelayMs);
  }

  function ensureWarmed(): Promise<void> {
    if (warmed) return Promise.resolve();
    warmPromise ??= deps.storage
      .get(PROFILE_MEDIAN_VIEWS_KEY)
      .then((stored) => {
        const raw = stored[PROFILE_MEDIAN_VIEWS_KEY];
        if (raw && typeof raw === 'object') {
          for (const [handle, value] of Object.entries(raw as Record<string, unknown>)) {
            if (
              !medianViews.has(handle) &&
              typeof value === 'number' &&
              Number.isFinite(value) &&
              value > 0
            ) {
              medianViews.set(handle, value);
            }
          }
          trim(medianViews);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        warmed = true;
      });
    return warmPromise;
  }

  function set(handle: string, baseline: ProfileBaseline | null): void {
    baselines.delete(handle);
    baselines.set(handle, baseline);
    trim(baselines);
    const nextMedian = baseline?.medianViews;
    if (typeof nextMedian === 'number' && Number.isFinite(nextMedian) && nextMedian > 0) {
      if (medianViews.get(handle) !== nextMedian) {
        medianViews.delete(handle);
        medianViews.set(handle, nextMedian);
        trim(medianViews);
        schedulePersist();
      }
    } else if (medianViews.delete(handle)) {
      schedulePersist();
    }
  }

  function invalidate(handle: string): void {
    baselines.delete(handle);
    if (medianViews.delete(handle)) schedulePersist();
  }

  function clear(): void {
    baselines.clear();
    medianViews.clear();
    if (persistTimer !== undefined) {
      clearTimeout(persistTimer);
      persistTimer = undefined;
    }
    void deps.storage.set({ [PROFILE_MEDIAN_VIEWS_KEY]: {} }).catch(() => undefined);
  }

  return {
    ensureWarmed,
    has: (handle: string) => baselines.has(handle),
    get: (handle: string) => baselines.get(handle),
    getMedianViews: (handle: string) =>
      baselines.get(handle)?.medianViews ?? medianViews.get(handle),
    set,
    invalidate,
    clear,
  };
}

export interface MuteBudgetRecord {
  date: string;
  count: number;
}

export function localDateString(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate(),
  ).padStart(2, '0')}`;
}

export interface MuteSlotStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export type MuteReserveResult =
  | { ok: true; date: string; count: number }
  | { ok: false; code: 'consent_required' | 'daily_limit' };

/**
 * 跨标签页静音词写入串行协调器（运行于单实例 Background SW）：
 * 统一把关 consented、每日 30 次预算与 2s 间隔，消除多 X 标签页并发穿透。
 */
export function createMuteSlotCoordinator(deps: {
  storage: MuteSlotStorage;
  isConsented: () => Promise<boolean>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  minIntervalMs?: number;
  dailyLimit?: number;
}) {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const minIntervalMs = deps.minIntervalMs ?? MUTE_MIN_INTERVAL_MS;
  const dailyLimit = deps.dailyLimit ?? MUTE_DAILY_LIMIT;
  let lastWriteAt = 0;

  async function readBudgetLocked(): Promise<MuteBudgetRecord> {
    const today = localDateString(new Date(now()));
    const stored = await deps.storage.get(MUTE_BUDGET_KEY);
    const value = stored[MUTE_BUDGET_KEY] as Partial<MuteBudgetRecord> | undefined;
    return value?.date === today
      ? { date: today, count: Math.max(0, Math.floor(Number(value.count) || 0)) }
      : { date: today, count: 0 };
  }

  async function waitSlotLocked(): Promise<void> {
    const wait = Math.max(0, minIntervalMs - (now() - lastWriteAt));
    if (wait > 0) await sleep(wait);
    lastWriteAt = now();
  }

  function reserve(): Promise<MuteReserveResult> {
    return enqueueStorageWrite(async () => {
      if (!(await deps.isConsented())) {
        return { ok: false, code: 'consent_required' };
      }
      const budget = await readBudgetLocked();
      if (budget.count >= dailyLimit) {
        return { ok: false, code: 'daily_limit' };
      }
      const nextCount = budget.count + 1;
      await deps.storage.set({
        [MUTE_BUDGET_KEY]: { date: budget.date, count: nextCount },
      });
      await waitSlotLocked();
      return { ok: true, date: budget.date, count: nextCount };
    });
  }

  function refund(date: string): Promise<void> {
    return enqueueStorageWrite(async () => {
      const stored = await deps.storage.get(MUTE_BUDGET_KEY);
      const value = stored[MUTE_BUDGET_KEY] as Partial<MuteBudgetRecord> | undefined;
      if (value?.date !== date) return;
      const count = Math.max(0, Math.floor(Number(value.count) || 0) - 1);
      await deps.storage.set({ [MUTE_BUDGET_KEY]: { date, count } });
    });
  }

  function waitSlot(): Promise<{ ok: true }> {
    return enqueueStorageWrite(async () => {
      await waitSlotLocked();
      return { ok: true };
    });
  }

  return { reserve, refund, waitSlot };
}
