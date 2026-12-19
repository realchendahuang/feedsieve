import type { ProfileBaseline } from '@feedsieve/metrics';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_MODULE_SETTINGS } from '../settings/module-settings';
import {
  createBaselineCache,
  createModuleGate,
  createMuteSlotCoordinator,
  MUTE_BUDGET_KEY,
  PROFILE_MEDIAN_VIEWS_KEY,
} from './sw-helpers';

afterEach(() => {
  vi.useRealTimers();
});

describe('createModuleGate', () => {
  it('waits for initial load during cold start and returns real disabled flags', async () => {
    let resolveLoad!: (value: typeof DEFAULT_MODULE_SETTINGS) => void;
    let notifyChange!: (value: typeof DEFAULT_MODULE_SETTINGS) => void;
    const gate = createModuleGate({
      load: () =>
        new Promise((resolve) => {
          resolveLoad = resolve;
        }),
      subscribe: (onChange) => {
        notifyChange = onChange;
      },
    });

    expect(gate.isReady()).toBe(false);
    const pending = gate.ensure();
    resolveLoad({ ...DEFAULT_MODULE_SETTINGS, hot: false, profile: false });
    const loaded = await pending;
    expect(gate.isReady()).toBe(true);
    expect(loaded.hot).toBe(false);
    expect(loaded.profile).toBe(false);
    expect(gate.getCached().hot).toBe(false);

    notifyChange({ ...DEFAULT_MODULE_SETTINGS, hot: true, profile: false });
    expect(gate.getCached().hot).toBe(true);
  });
});

describe('createBaselineCache', () => {
  it('persists medianViews to session storage and restores after restart', async () => {
    vi.useFakeTimers();
    const data: Record<string, unknown> = {};
    const storage = {
      get: vi.fn(async (key: string) => (key in data ? { [key]: data[key] } : {})),
      set: vi.fn(async (items: Record<string, unknown>) => {
        Object.assign(data, JSON.parse(JSON.stringify(items)));
      }),
    };
    const first = createBaselineCache({ storage, maxEntries: 2, persistDelayMs: 100 });
    first.set('alice', { medianViews: 12_345, sample: 10 } as ProfileBaseline);
    first.set('bob', { medianViews: 500, sample: 8 } as ProfileBaseline);
    await vi.advanceTimersByTimeAsync(100);
    expect(data[PROFILE_MEDIAN_VIEWS_KEY]).toEqual({ alice: 12_345, bob: 500 });

    const restarted = createBaselineCache({ storage, maxEntries: 2, persistDelayMs: 100 });
    await restarted.ensureWarmed();
    expect(restarted.has('alice')).toBe(false);
    expect(restarted.getMedianViews('alice')).toBe(12_345);
    expect(restarted.getMedianViews('bob')).toBe(500);

    restarted.invalidate('alice');
    await vi.advanceTimersByTimeAsync(100);
    expect(restarted.getMedianViews('alice')).toBeUndefined();
    expect(data[PROFILE_MEDIAN_VIEWS_KEY]).toEqual({ bob: 500 });

    restarted.clear();
    expect(restarted.getMedianViews('bob')).toBeUndefined();
    expect(data[PROFILE_MEDIAN_VIEWS_KEY]).toEqual({});
  });
});

describe('createMuteSlotCoordinator', () => {
  it('serializes concurrent reservations and enforces daily limit + interval', async () => {
    const data: Record<string, unknown> = {};
    const sleeps: number[] = [];
    let clock = Date.UTC(2026, 11, 19, 10, 0, 0);
    const coordinator = createMuteSlotCoordinator({
      storage: {
        get: vi.fn(async (key: string) => {
          // 故意制造异步交错，验证没有互斥时并发请求会互相覆盖预算
          await Promise.resolve();
          return key in data ? { [key]: data[key] } : {};
        }),
        set: vi.fn(async (items: Record<string, unknown>) => {
          await Promise.resolve();
          Object.assign(data, JSON.parse(JSON.stringify(items)));
        }),
      },
      isConsented: async () => true,
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      minIntervalMs: 2_000,
      dailyLimit: 2,
    });

    const results = await Promise.all([
      coordinator.reserve(),
      coordinator.reserve(),
      coordinator.reserve(),
    ]);

    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, code: 'daily_limit' });
    expect((data[MUTE_BUDGET_KEY] as { count: number }).count).toBe(2);
    expect(sleeps).toContain(2_000);

    const okFirst = results.find((r): r is { ok: true; date: string; count: number } => r.ok)!;
    await coordinator.refund(okFirst.date);
    expect((data[MUTE_BUDGET_KEY] as { count: number }).count).toBe(1);
    const retried = await coordinator.reserve();
    expect(retried.ok).toBe(true);
  });

  it('blocks reservation when consent is false', async () => {
    const coordinator = createMuteSlotCoordinator({
      storage: {
        get: vi.fn(async () => ({})),
        set: vi.fn(async () => {}),
      },
      isConsented: async () => false,
    });
    expect(await coordinator.reserve()).toEqual({ ok: false, code: 'consent_required' });
  });
});
