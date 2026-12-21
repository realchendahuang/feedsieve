import { describe, expect, it, vi } from 'vitest';
import {
  createQueueWakeController,
  DEFAULT_FALLBACK_CHECK_INTERVAL_MS,
  runQueuedBlocks,
  type QueueRunnerOptions,
  type QueueSession,
  type TaskRunRecord,
} from './runner';

interface FakeTask extends TaskRunRecord {
  category: string;
}

function task(handle: string, overrides: Partial<FakeTask> = {}): FakeTask {
  return { handle, category: 'other', status: 'pending', ...overrides };
}

interface Harness {
  session: QueueSession<FakeTask>;
  perform: ReturnType<typeof vi.fn>;
  onSuccess: ReturnType<typeof vi.fn>;
  saveCount: () => number;
  sleeps: number[];
  run: () => Promise<void>;
}

function makeHarness(
  initialTasks: FakeTask[],
  initialStatus: QueueSession<FakeTask>['status'] = 'running',
  overrides: Partial<QueueRunnerOptions<FakeTask>> = {},
): Harness {
  let session: QueueSession<FakeTask> = { status: initialStatus, tasks: [...initialTasks] };
  let saves = 0;
  let clock = 1_000_000;
  const sleeps: number[] = [];
  const perform = vi.fn(async () => {
    return { ok: true } as const;
  });
  const onSuccess = vi.fn(async () => undefined);
  const options: QueueRunnerOptions<FakeTask> = {
    load: async () => session,
    save: async (next) => {
      session = next;
      saves += 1;
    },
    perform,
    onSuccess,
    now: () => clock,
    sleep: async (ms) => {
      // 测试里瞬时推进时钟，避免真实等待；同时留档以便断言注入的节奏
      sleeps.push(ms);
      clock += ms;
    },
    ...overrides,
  };
  return {
    session: session,
    get perform() {
      return perform;
    },
    get onSuccess() {
      return onSuccess;
    },
    saveCount: () => saves,
    sleeps,
    run: () => runQueuedBlocks(options),
  };
}

describe('runQueuedBlocks（持久化队列 runner）', () => {
  it('全部成功：任务逐个执行并标记 success，队列 completed', async () => {
    const h = makeHarness([task('a'), task('b')]);
    h.perform.mockResolvedValue({ ok: true });
    await h.run();
    expect(h.perform).toHaveBeenCalledTimes(2);
    expect(h.session.status).toBe('completed');
    expect(h.session.tasks.map((t) => t.status)).toEqual(['success', 'success']);
    expect(h.onSuccess).toHaveBeenCalledTimes(2);
  });

  it('transient 失败按任务退避重试，不暂停队列；耗尽后判死', async () => {
    const h = makeHarness([task('flaky')]);
    h.perform
      .mockResolvedValueOnce({ ok: false, code: 'network_error' })
      .mockResolvedValueOnce({ ok: false, code: 'network_error' })
      .mockResolvedValueOnce({ ok: false, code: 'network_error' })
      .mockResolvedValueOnce({ ok: false, code: 'network_error' });
    await h.run();
    expect(h.perform).toHaveBeenCalledTimes(3); // 首试 + 2 次重试（MAX_TRANSIENT_ATTEMPTS=3）
    expect(h.session.tasks[0]).toMatchObject({
      status: 'failed',
      attempts: 3,
      lastErrorCode: 'network_error',
    });
    expect(h.session.status).toBe('completed');
  });

  it('transient 重试后成功：attempts 累计但最终 success，retryAt 清除', async () => {
    const h = makeHarness([task('recovers')]);
    h.perform
      .mockResolvedValueOnce({
        ok: false,
        code: 'rate_limited',
        httpStatus: 429,
        retryAfterMs: 1000,
      })
      .mockResolvedValueOnce({ ok: true });
    await h.run();
    const t = h.session.tasks[0]!;
    expect(t.status).toBe('success');
    expect(t.attempts).toBe(2);
    expect(t.retryAt).toBeUndefined();
    expect(t.lastErrorCode).toBeUndefined();
    // 429 的 Retry-After 被记录
    expect(h.perform).toHaveBeenCalledTimes(2);
  });

  it('pause 失败（auth_required / kill_switch）整队列暂停，等待 resume', async () => {
    const h = makeHarness([task('auth')]);
    h.perform.mockResolvedValue({ ok: false, code: 'auth_required', httpStatus: 403 });
    await h.run();
    expect(h.session.status).toBe('paused');
    expect(h.session.pauseReason).toBe('auth_required');
    expect(h.session.tasks[0]).toMatchObject({ status: 'pending', lastErrorCode: 'auth_required' });

    // 用户重登后 resume：同一 runner 继续执行，pauseReason 随成功清除
    h.session.status = 'running';
    h.perform.mockReset();
    h.perform.mockResolvedValue({ ok: true });
    await h.run();
    expect(h.session.tasks[0]?.status).toBe('success');
    expect(h.session.status).toBe('completed');
    expect(h.session.pauseReason).toBeUndefined();
  });

  it('quota_exhausted（安全额度用尽）整队列暂停并记录 pauseReason，任务保持 pending', async () => {
    const h = makeHarness([task('quota'), task('rest')]);
    h.perform.mockResolvedValue({ ok: false, code: 'quota_exhausted' });
    await h.run();
    expect(h.session.status).toBe('paused');
    expect(h.session.pauseReason).toBe('quota_exhausted');
    expect(h.session.tasks.map((t) => t.status)).toEqual(['pending', 'pending']);
    // 额度暂停不发第二路请求：quota 任务只试一次
    expect(h.perform).toHaveBeenCalledTimes(1);
  });

  it('successPaceMs 注入生效：整段等待不再按 250ms 切片轮询，默认仍为 PACE_FLOOR_MS', async () => {
    let injectedLoads = 0;
    const injected = makeHarness([task('a')], 'running', {
      successPaceMs: () => 1500,
      load: async () => {
        injectedLoads += 1;
        return injected.session;
      },
    });
    await injected.run();
    // 1500ms <= 3000ms 兜底间隔：整段一次休眠，休眠期间零额外 load 轮询
    expect(injected.sleeps).toEqual([1500]);
    // 仅主循环 + 写前复核 + 完成确认，不再出现 6 次 250ms 读盘
    expect(injectedLoads).toBeLessThanOrEqual(7);

    const defaulted = makeHarness([task('a')]);
    await defaulted.run();
    expect(defaulted.sleeps).toEqual([400]);
  });

  it('permanent / unsupported 单任务判死，队列继续其它任务', async () => {
    const h = makeHarness([task('dead'), task('alive')]);
    h.perform.mockImplementation(async (t) =>
      t.handle === 'dead' ? { ok: false, code: 'no-id' } : { ok: true },
    );
    await h.run();
    expect(h.perform).toHaveBeenCalledTimes(2);
    expect(h.session.tasks.map((t) => t.status)).toEqual(['failed', 'success']);
    expect(h.session.status).toBe('completed');
  });

  it('跑动中 pause/cancel 在分片 sleep 内生效', async () => {
    const h = makeHarness([task('a'), task('b')]);
    h.perform.mockImplementation(async (t) => {
      if (t.handle === 'a') {
        h.session.status = 'paused'; // 模拟用户手动暂停
      }
      return { ok: true };
    });
    await h.run();
    expect(h.perform).toHaveBeenCalledTimes(1);
    expect(h.session.status).toBe('paused');
  });

  it('非 running 状态（paused/cancelled）直接返回，不执行任何任务', async () => {
    const h = makeHarness([task('a')], 'paused');
    await h.run();
    expect(h.perform).not.toHaveBeenCalled();
  });

  it('perform 裸抛异常按瞬时网络失败处理：重试后判死，不卡死在 running', async () => {
    const h = makeHarness([task('boom')]);
    h.perform.mockRejectedValue(new Error('DOM broken'));
    await h.run();
    expect(h.perform).toHaveBeenCalledTimes(3); // MAX_TRANSIENT_ATTEMPTS
    expect(h.session.tasks[0]).toMatchObject({
      status: 'failed',
      attempts: 3,
      lastErrorCode: 'network_error',
    });
  });

  it('存储消失（load 返回 null）时中止，不把旧 session 写回复活任务', async () => {
    let loads = 0;
    const h = makeHarness([task('a')], 'running', {
      load: async () => {
        loads += 1;
        // 第 1/2 次：主循环读取 + 标记 running 的写前复核；第 3 次是 perform 后的重读
        if (loads >= 3) {
          return null; // perform 之后存储消失
        }
        return h.session;
      },
    });
    h.perform.mockResolvedValue({ ok: true });
    await h.run();
    expect(h.perform).toHaveBeenCalledTimes(1);
    // 只写了一次（标记 running）；perform 后的写入被「会话不可用」挡掉
    expect(h.saveCount()).toBe(1);
  });

  it('退避等待每片醒来复核队列状态：宿主暂停不等满整个退避', async () => {
    let wakes = 0;
    const h = makeHarness([task('flaky')], 'running', {
      sleep: async () => {
        wakes += 1;
        if (wakes === 1) {
          h.session.status = 'paused'; // 第一片睡眠期间宿主暂停
        }
      },
    });
    h.perform.mockResolvedValueOnce({ ok: false, code: 'network_error' });
    h.perform.mockResolvedValue({ ok: true });
    await h.run();
    // 只睡了一片就因 pause 退出，没有等到后续分片/重试
    expect(wakes).toBe(1);
    expect(h.perform).toHaveBeenCalledTimes(1);
    expect(h.session.status).toBe('paused');
  });

  it('成功时清除上次失败留下的 httpStatus', async () => {
    const h = makeHarness([task('a', { lastHttpStatus: 429 })]);
    h.perform.mockResolvedValue({ ok: true });
    await h.run();
    expect(h.session.tasks[0]?.lastHttpStatus).toBeUndefined();
    expect(h.session.tasks[0]?.status).toBe('success');
  });

  it('执行期间宿主暂停：成功结果不会把队列状态从 paused 覆盖回 running/completed', async () => {
    const h = makeHarness([task('a')]);
    let pausedByHost = false;
    h.perform.mockImplementation(async () => {
      if (!pausedByHost) {
        pausedByHost = true;
        h.session.status = 'paused'; // perform 期间用户手动暂停
      }
      return { ok: true };
    });
    await h.run();
    // runner 保留宿主 paused 不覆盖，同时把已完成动作的任务落盘为 success，防恢复后重复拉黑
    expect(h.session.status).toBe('paused');
    expect(h.session.tasks[0]?.status).toBe('success');
    expect(h.perform).toHaveBeenCalledTimes(1);
  });

  it('启动/恢复时尊重未到期的 task.retryAt，不会跳过退避立即执行', async () => {
    const h = makeHarness([task('backoff-task', { retryAt: 1_005_000 })]);
    h.perform.mockResolvedValue({ ok: true });
    await h.run();
    // 先等满未到期的 retryAt（3000 + 2000），再执行成功并走默认 PACE_FLOOR_MS（400）
    expect(h.sleeps).toEqual([3000, 2000, 400]);
    expect(h.perform).toHaveBeenCalledTimes(1);
    expect(h.session.tasks[0]?.status).toBe('success');
  });

  it('options.save 抛错时返回 false 并停止，不再继续执行 onSuccess 或后续任务', async () => {
    let saves = 0;
    const h = makeHarness([task('a'), task('b')], 'running', {
      save: async (next) => {
        saves += 1;
        if (saves >= 2) {
          throw new Error('storage quota exceeded');
        }
        h.session.status = next.status;
        h.session.tasks = next.tasks;
      },
    });
    h.perform.mockResolvedValue({ ok: true });
    await h.run();
    expect(h.perform).toHaveBeenCalledTimes(1);
    expect(h.onSuccess).not.toHaveBeenCalled();
  });

  it('长退避兜底模式（无事件订阅）相比旧版 250ms 轮询降低 10x 以上存储读取', async () => {
    let backoffWaitLoads = 0;
    let inBackoff = false;
    const h = makeHarness([task('rate-hit')], 'running', {
      load: async () => {
        if (inBackoff) backoffWaitLoads += 1;
        return h.session;
      },
      sleep: async (ms) => {
        h.sleeps.push(ms);
        if (ms >= DEFAULT_FALLBACK_CHECK_INTERVAL_MS) {
          inBackoff = true;
        }
      },
    });
    // 15s 退避（含至多 20% 抖动 -> 15s~18s）：旧版 250ms 切片会读盘 60~72 次；
    // 新兜底（3000ms）休眠期内仅读盘 4~5 次（>=12x 降幅）
    h.perform
      .mockImplementationOnce(async () => ({
        ok: false,
        code: 'rate_limited',
        httpStatus: 429,
        retryAfterMs: 15_000,
      }))
      .mockImplementationOnce(async () => {
        inBackoff = false;
        return { ok: true };
      });

    await h.run();
    expect(h.perform).toHaveBeenCalledTimes(2);
    expect(h.session.status).toBe('completed');
    // 休眠期内兜底读盘 + 重回主循环首读，总共 <= 7 次（旧版 60~72 次，降幅 >= 10x）
    expect(backoffWaitLoads).toBeLessThanOrEqual(7);
    expect(
      h.sleeps.filter((ms) => ms === DEFAULT_FALLBACK_CHECK_INTERVAL_MS).length,
    ).toBeGreaterThanOrEqual(4);
  });

  it('事件驱动模式（wakeSignal）：长退避期间零定期读盘，pause/cancel 毫秒级取消定时器退出', async () => {
    vi.useFakeTimers();
    try {
      const wakeController = createQueueWakeController();
      let loadsDuringSleep = 0;
      let sleeping = false;
      const session: QueueSession<FakeTask> = { status: 'running', tasks: [task('a'), task('b')] };
      const perform = vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          code: 'rate_limited',
          httpStatus: 429,
          retryAfterMs: 15_000,
        })
        .mockResolvedValue({ ok: true });

      const runPromise = runQueuedBlocks({
        load: async () => {
          if (sleeping) loadsDuringSleep += 1;
          return session;
        },
        save: async () => undefined,
        perform,
        wakeSignal: wakeController,
      });

      // 推进微任务，让 runner 进入 15s 退避定时器
      await vi.advanceTimersByTimeAsync(0);
      sleeping = true;

      // 推进 10 秒：事件驱动模式下休眠期 0 次读盘！
      await vi.advanceTimersByTimeAsync(10_000);
      expect(loadsDuringSleep).toBe(0);
      expect(perform).toHaveBeenCalledTimes(1);

      // 宿主在 10s 时刻暂停并通知 wake()：立即取消剩余定时器并退出（无需再等 5s+）
      session.status = 'paused';
      wakeController.wake();
      await runPromise;

      expect(loadsDuringSleep).toBe(1); // 仅唤醒时做 1 次状态确认
      expect(perform).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0); // 定时器已彻底清理，无泄漏
    } finally {
      vi.useRealTimers();
    }
  });

  it('事件驱动模式（subscribe + resume）：退避期间清除 retryAt 并唤醒时立即重试', async () => {
    vi.useFakeTimers();
    try {
      const subscribers = new Set<() => void>();
      const session: QueueSession<FakeTask> = { status: 'running', tasks: [task('a')] };
      const perform = vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          code: 'rate_limited',
          httpStatus: 429,
          retryAfterMs: 15_000,
        })
        .mockResolvedValueOnce({ ok: true });

      const runPromise = runQueuedBlocks({
        load: async () => session,
        save: async () => undefined,
        perform,
        successPaceMs: () => 0,
        subscribe: (onChange) => {
          subscribers.add(onChange);
          return () => {
            subscribers.delete(onChange);
          };
        },
      });

      await vi.advanceTimersByTimeAsync(0);
      expect(perform).toHaveBeenCalledTimes(1);
      expect(session.tasks[0]?.retryAt).toBeDefined();

      // 仅过 50ms，用户点 resume 清掉 retryAt 并触发 storage 变更通知
      await vi.advanceTimersByTimeAsync(50);
      delete session.tasks[0]?.retryAt;
      for (const notify of subscribers) notify();

      await runPromise;
      expect(perform).toHaveBeenCalledTimes(2);
      expect(session.status).toBe('completed');
      expect(session.tasks[0]?.status).toBe('success');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('AbortSignal 触发后立即取消休眠定时器并零额外读盘退出', async () => {
    vi.useFakeTimers();
    try {
      const abortListeners = new Set<() => void>();
      let aborted = false;
      const fakeSignal = {
        get aborted() {
          return aborted;
        },
        addEventListener(_type: 'abort', listener: () => void) {
          abortListeners.add(listener);
        },
        removeEventListener(_type: 'abort', listener: () => void) {
          abortListeners.delete(listener);
        },
      };
      const triggerAbort = (): void => {
        aborted = true;
        for (const listener of abortListeners) listener();
      };

      let loadsAfterSleep = 0;
      let sleeping = false;
      const session: QueueSession<FakeTask> = { status: 'running', tasks: [task('a'), task('b')] };
      const perform = vi.fn().mockResolvedValue({ ok: true });

      const runPromise = runQueuedBlocks({
        load: async () => {
          if (sleeping) loadsAfterSleep += 1;
          return session;
        },
        save: async () => undefined,
        perform,
        successPaceMs: () => 10_000,
        signal: fakeSignal,
      });

      await vi.advanceTimersByTimeAsync(0);
      expect(perform).toHaveBeenCalledTimes(1);
      sleeping = true;

      triggerAbort();
      await runPromise;

      expect(loadsAfterSleep).toBe(0);
      expect(perform).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('休眠期收到无关唤醒（队列仍 running 且未到 retryAt）会继续等待剩余时长，不提前重试', async () => {
    vi.useFakeTimers();
    try {
      const wakeController = createQueueWakeController();
      const session: QueueSession<FakeTask> = { status: 'running', tasks: [task('a')] };
      const perform = vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          code: 'rate_limited',
          httpStatus: 429,
          retryAfterMs: 10_000,
        })
        .mockResolvedValueOnce({ ok: true });

      const runPromise = runQueuedBlocks({
        load: async () => session,
        save: async () => undefined,
        perform,
        successPaceMs: () => 0,
        wakeSignal: wakeController,
      });

      await vi.advanceTimersByTimeAsync(0);
      expect(perform).toHaveBeenCalledTimes(1);

      // 2 秒后触发一次无关唤醒（status 仍为 running，retryAt 尚未到期）
      await vi.advanceTimersByTimeAsync(2_000);
      wakeController.wake();
      await vi.advanceTimersByTimeAsync(0);
      expect(perform).toHaveBeenCalledTimes(1);

      // 再推进 15 秒（覆盖剩余退避 + 抖动上限）：自然到期后重试成功
      await vi.advanceTimersByTimeAsync(15_000);
      await runPromise;
      expect(perform).toHaveBeenCalledTimes(2);
      expect(session.status).toBe('completed');
    } finally {
      vi.useRealTimers();
    }
  });

  it('perform 返回 skipped: true 时不触发 onSuccess 也不等待 successPaceMs', async () => {
    const session: QueueSession<FakeTask> = {
      status: 'running',
      tasks: [task('protected_friend'), task('spammer')],
    };
    const onSuccess = vi.fn();
    const successPaceMs = vi.fn(() => 100);
    const sleep = vi.fn(async () => undefined);
    const perform = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, skipped: true })
      .mockResolvedValueOnce({ ok: true });

    await runQueuedBlocks({
      load: async () => session,
      save: async () => undefined,
      perform,
      onSuccess,
      successPaceMs,
      sleep,
    });

    expect(session.status).toBe('completed');
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({ handle: 'spammer' }));
    expect(successPaceMs).toHaveBeenCalledTimes(1);
  });
});
