/**
 * 持久化队列 runner：唯一执行状态机。
 *
 * 状态迁移、失败分类、自适应节奏、恢复语义只有这一套（供扩展注入持久化适配器）。
 * runner 不关心 X 具体动作 —— perform 由宿主提供，结果按 failure.ts 分类。
 *
 * 特性：
 * - transient 失败按任务退避重试（指数退避 + Retry-After + 抖动）；串行执行，
 *   单个任务退避期间后续任务顺延（换并发前先确认 X 侧风控接受）
 * - pause 失败暂停队列（认证失效 / 官方暂停 / 安全额度用尽），等用户重登、开关解除或手动继续
 * - permanent / unsupported 单任务判死
 * - 成功后按注入节奏休眠（successPaceMs，默认 400ms），宿主可给「base + 抖动」防固定节拍
 * - 零高频轮询等待：使用可取消定时器（setTimeout/clearTimeout）+ 外部唤醒/中止钩子
 *   （`wakeSignal` / `subscribe` / `signal`）实现 pause/cancel/resume 即时响应且等待期零读盘；
 *   未接入事件订阅的旧宿主自动回退为长间隔兜底复核（默认 3000ms，较旧版 250ms 降低 12x+ 读盘），
 *   且末尾切片不再重复 load（由主循环顶部统一复核）
 * - 存储写入前复核队列仍 running：宿主在执行 / 等待期间暂停不会被旧数据覆盖
 * - 宿主动作 / 存储读写异常不逃逸：perform 抛错按瞬时失败分类，存储故障放弃本次写
 */

import { classifyFailure, maxAttemptsForClass, nextBackoffMs, PACE_FLOOR_MS } from './failure';

export interface TaskRunRecord {
  handle: string;
  status: 'pending' | 'running' | 'success' | 'failed' | 'cancelled';
  attempts?: number;
  lastErrorCode?: string;
  lastHttpStatus?: number;
  lastLatencyMs?: number;
  retryAt?: number;
  retryAfterMs?: number;
}

export interface QueueSession<T extends TaskRunRecord> {
  status: 'running' | 'paused' | 'completed' | 'cancelled';
  tasks: T[];
  /** 最近一次暂停原因（如 quota_exhausted / auth_required / user），host 侧可读 */
  pauseReason?: string;
}

export type QueueRunOutcome =
  | { ok: true; skipped?: boolean }
  | { ok: false; code: string; httpStatus?: number; retryAfterMs?: number };

/** 最小结构化 AbortSignal 契约（不引入 DOM / Node 类型依赖）。 */
export interface AbortSignalLike {
  readonly aborted: boolean;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

/** 队列外部唤醒信号（供宿主把 pause / cancel / storage.onChanged 推给正在休眠的 runner）。 */
export interface QueueWakeSignal {
  /** 注册唤醒回调，返回取消订阅函数。 */
  subscribe(listener: () => void): () => void;
  /** 可选快路径：为 true 时 runner 立刻取消定时器并退出。 */
  readonly aborted?: boolean;
}

export interface QueueWakeController extends QueueWakeSignal {
  /** 唤醒休眠中的 runner 立即复核队列状态（适用于 pause / cancel / resume / 外部变更）。 */
  wake(): void;
  /** 标记中止并立即唤醒所有等待中的 runner。 */
  abort(): void;
  /** 重置中止标记（便于同实例在队列恢复后复用）。 */
  reset(): void;
}

/**
 * 创建轻量级内存唤醒控制器：
 * 宿主可在 pause / cancel / resume 或 `chrome.storage.onChanged` 时调用 `wake()` / `abort()`，
 * 让等待中的 runner 毫秒级响应且休眠期间零 storage 轮询。
 */
export function createQueueWakeController(): QueueWakeController {
  const listeners = new Set<() => void>();
  let aborted = false;

  const notify = (): void => {
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        // 单个监听异常不影响其它监听者
      }
    }
  };

  return {
    get aborted() {
      return aborted;
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    wake(): void {
      notify();
    },
    abort(): void {
      aborted = true;
      notify();
    },
    reset(): void {
      aborted = false;
    },
  };
}

export interface QueueRunnerOptions<T extends TaskRunRecord> {
  load(): Promise<QueueSession<T> | null>;
  save(session: QueueSession<T>): Promise<void>;
  /** 实际执行一个任务（响应式动作由宿主实现）。 */
  perform(task: T): Promise<QueueRunOutcome>;
  /** 成功收尾（宿主侧页面副作用等），在任务标记 success 之后调用。 */
  onSuccess?(task: T): Promise<void> | void;
  /** 成功后相邻任务间隔（ms）——供宿主注入「base + 抖动」节奏；默认 PACE_FLOOR_MS。 */
  successPaceMs?: () => number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** 标准 AbortSignal：触发后立即取消休眠定时器并退出 runner。 */
  signal?: AbortSignalLike;
  /** 内存唤醒控制器 / 信号：触发后立即取消休眠定时器并复核状态，休眠期零定期读盘。 */
  wakeSignal?: QueueWakeSignal;
  /** 轻量订阅钩子（如封装 storage.onChanged）：返回退订函数；提供后休眠期默认零定期读盘。 */
  subscribe?: (onChange: () => void) => () => void;
  /**
   * 兜底校验间隔（ms）：
   * - 未提供 `wakeSignal` / `subscribe` 时默认 `DEFAULT_FALLBACK_CHECK_INTERVAL_MS`（3000ms）；
   * - 已提供 `wakeSignal` / `subscribe` 时默认 0（完全事件驱动、零定时读盘）；
   * - 显式传入 >0 值可作为长等待的安全网复核周期。
   */
  fallbackCheckIntervalMs?: number;
}

// 纯逻辑包不依赖 DOM/node 类型；运行时宿主（浏览器 SW / Node 测试）都提供 setTimeout / clearTimeout
declare function setTimeout(handler: () => void, timeout?: number): unknown;
declare function clearTimeout(id: unknown): void;

/** 未接入事件唤醒钩子时的兜底复核间隔（3s，对齐心跳周期，较旧版 250ms 轮询降 12x+ 读盘）。 */
export const DEFAULT_FALLBACK_CHECK_INTERVAL_MS = 3_000;

type SleepWakeReason = 'timeout' | 'woken' | 'aborted';

export async function runQueuedBlocks<T extends TaskRunRecord>(
  options: QueueRunnerOptions<T>,
): Promise<void> {
  const now = options.now ?? Date.now;
  const successPaceMs = options.successPaceMs ?? (() => PACE_FLOOR_MS);
  const hasStateSubscription = Boolean(options.wakeSignal || options.subscribe);
  const checkIntervalMs =
    options.fallbackCheckIntervalMs !== undefined
      ? Math.max(0, options.fallbackCheckIntervalMs)
      : hasStateSubscription
        ? 0
        : DEFAULT_FALLBACK_CHECK_INTERVAL_MS;

  const isAborted = (): boolean => Boolean(options.signal?.aborted || options.wakeSignal?.aborted);
  // 记录已完整等待完的 (handle -> retryAt)，防止注入了不推进时钟的 fake sleep 时死循环
  const completedBackoffs = new Map<string, number>();

  // perform 是主风险面：网络/会话失败已结构化，但 DOM / 页面异常仍可能裸抛。
  // 一律按瞬时网络失败走统一分类退避，任务不会卡死在 running。
  const perform = async (task: T): Promise<QueueRunOutcome> => {
    try {
      return await options.perform(task);
    } catch {
      return { ok: false, code: 'network_error' };
    }
  };
  const load = async (): Promise<QueueSession<T> | null> => {
    try {
      return await options.load();
    } catch {
      // storage 读故障：按「会话不可用」处理，本轮放弃
      return null;
    }
  };
  /** 写前复核：宿主可能在执行 / 等待期间暂停了队列（load 能感知到，
   *  但直接把内存里的旧 session 写回会覆盖宿主刚写下的 paused）。
   *  返回 false = 队列已非 running、存储不可读或保存失败，放弃继续执行。 */
  const save = async (session: QueueSession<T>): Promise<boolean> => {
    const fresh = await load();
    if (!fresh || fresh.status !== 'running') {
      return false;
    }
    try {
      await options.save(session);
      return true;
    } catch {
      // storage 写故障：不假装成功，返回 false 停止后续动作（任务保持 running，下次按 at-least-once 重做）
      return false;
    }
  };
  /** perform 已成功但宿主期间暂停/取消：保留宿主 status/pauseReason，同时把该任务落盘为 success 防恢复后重复拉黑。 */
  const saveSuccessWithoutResuming = async (
    fresh: QueueSession<T>,
    taskHandle: string,
    attempts: number,
    latency: number,
  ): Promise<void> => {
    const target = fresh.tasks.find((candidate) => candidate.handle === taskHandle);
    if (!target) return;
    target.status = 'success';
    target.attempts = attempts;
    target.lastLatencyMs = latency;
    delete target.lastErrorCode;
    delete target.lastHttpStatus;
    delete target.retryAt;
    delete target.retryAfterMs;
    try {
      await options.save(fresh);
    } catch {
      // 保存失败时维持原状，不抛错逃逸
    }
  };

  /** 可取消定时器等待：到期、外部唤醒或 abort 任一发生即立刻清理定时器与全部监听。 */
  const sleepCancellable = (ms: number): Promise<SleepWakeReason> => {
    if (isAborted()) return Promise.resolve('aborted');
    return new Promise<SleepWakeReason>((resolve) => {
      let settled = false;
      let timerId: unknown = undefined;
      const unsubs: Array<() => void> = [];

      const finish = (reason: SleepWakeReason): void => {
        if (settled) return;
        settled = true;
        if (timerId !== undefined) {
          clearTimeout(timerId);
          timerId = undefined;
        }
        for (const unsub of unsubs) {
          try {
            unsub();
          } catch {
            // 清理订阅失败不影响 runner
          }
        }
        resolve(reason);
      };

      const onWake = (): void => {
        finish(isAborted() ? 'aborted' : 'woken');
      };
      const onAbort = (): void => {
        finish('aborted');
      };

      if (options.signal) {
        options.signal.addEventListener('abort', onAbort, { once: true });
        unsubs.push(() => options.signal?.removeEventListener('abort', onAbort));
      }
      if (options.wakeSignal) {
        try {
          unsubs.push(options.wakeSignal.subscribe(onWake));
        } catch {
          // 宿主订阅异常时退化为定时到期
        }
      }
      if (options.subscribe) {
        try {
          unsubs.push(options.subscribe(onWake));
        } catch {
          // 宿主订阅异常时退化为定时到期
        }
      }

      if (isAborted()) {
        finish('aborted');
        return;
      }

      if (options.sleep) {
        void options.sleep(ms).then(
          () => finish('timeout'),
          () => finish('timeout'),
        );
      } else {
        timerId = setTimeout(() => finish('timeout'), ms);
      }
    });
  };

  /**
   * 节流 / 退避等待：
   * - 事件驱动模式（有 wakeSignal / subscribe）：整段挂单个可取消定时器，休眠期 0 次读盘，
   *   收到 pause / cancel / resume 唤醒信号立即取消定时器并复核。
   * - 兜底模式（无事件钩子）：按 `checkIntervalMs`（默认 3000ms）长片复核，
   *   且最后一片到期后由主循环顶部统一 load，不重复读盘。
   */
  const waitFor = async (totalMs: number, backoffHandle?: string): Promise<boolean> => {
    if (isAborted()) return false;
    const duration = Math.max(0, totalMs);
    if (duration <= 0) return true;

    const deadline = now() + duration;
    let remaining = duration;

    while (remaining > 0) {
      const sliceMs = checkIntervalMs > 0 ? Math.min(remaining, checkIntervalMs) : remaining;
      const reason = await sleepCancellable(sliceMs);

      if (reason === 'aborted' || isAborted()) {
        return false;
      }

      if (reason === 'woken') {
        const fresh = await load();
        if (!fresh || fresh.status !== 'running') {
          return false;
        }
        // 退避期间用户显式 resume（清除 retryAt）或移除当前任务：立刻结束等待进入下一轮
        if (backoffHandle !== undefined) {
          const pendingTask = fresh.tasks.find((candidate) => candidate.handle === backoffHandle);
          if (!pendingTask || pendingTask.retryAt === undefined || pendingTask.retryAt <= now()) {
            return true;
          }
        }
        remaining = Math.min(remaining, Math.max(0, deadline - now()));
        continue;
      }

      remaining = Math.max(0, remaining - sliceMs);
      if (remaining > 0) {
        const fresh = await load();
        if (!fresh || fresh.status !== 'running') {
          return false;
        }
      }
    }

    return !isAborted();
  };

  for (;;) {
    if (isAborted()) {
      return;
    }
    const session = await load();
    if (!session || session.status !== 'running') {
      return;
    }
    const activeTasks = session.tasks.filter(
      (candidate) => candidate.status === 'pending' || candidate.status === 'running',
    );
    if (activeTasks.length === 0) {
      session.status = 'completed';
      delete session.pauseReason;
      if (!(await save(session))) {
        return;
      }
      return;
    }

    const currentNow = now();
    const task = activeTasks.find(
      (candidate) =>
        candidate.retryAt === undefined ||
        candidate.retryAt <= currentNow ||
        completedBackoffs.get(candidate.handle) === candidate.retryAt,
    );
    if (!task) {
      // 剩余待办任务均处于退避窗口（例如 SW 重启后恢复）：等待最早到期的 retryAt，绝不提前执行
      let earliest = activeTasks[0]!;
      for (const candidate of activeTasks) {
        if ((candidate.retryAt ?? 0) < (earliest.retryAt ?? 0)) {
          earliest = candidate;
        }
      }
      const targetRetryAt = earliest.retryAt ?? currentNow;
      const waitMs = Math.max(0, targetRetryAt - currentNow);
      if (!(await waitFor(waitMs, earliest.handle))) {
        return;
      }
      completedBackoffs.set(earliest.handle, targetRetryAt);
      continue;
    }
    completedBackoffs.delete(task.handle);

    task.status = 'running';
    if (!(await save(session))) {
      return;
    }

    const startedAt = now();
    const outcome = await perform(task);
    const latency = Math.max(0, now() - startedAt);

    const reloaded = await load();
    if (!reloaded) {
      // 存储消失（用户清理数据等）：不把旧 session 写回复活任务，直接中止
      return;
    }
    const current = reloaded.tasks.find((candidate) => candidate.handle === task.handle);
    if (!current) {
      // 等待期间任务被移除/取消：直接进入下一轮，不重写状态
      continue;
    }

    current.attempts = (current.attempts ?? 0) + 1;
    current.lastLatencyMs = latency;
    if (outcome.ok) {
      current.status = 'success';
      delete current.lastErrorCode;
      delete current.lastHttpStatus;
      delete current.retryAt;
      delete current.retryAfterMs;
      delete reloaded.pauseReason;
      if (reloaded.status !== 'running') {
        await saveSuccessWithoutResuming(reloaded, task.handle, current.attempts, latency);
        return;
      }
      if (!(await save(reloaded))) {
        const latest = await load();
        if (latest && latest.status !== 'running') {
          await saveSuccessWithoutResuming(latest, task.handle, current.attempts, latency);
        }
        return;
      }
      if (!outcome.skipped && options.onSuccess) {
        try {
          await options.onSuccess(task);
        } catch {
          // 收尾副作用失败不影响已成功的任务状态
        }
      }
      if (!outcome.skipped && !(await waitFor(successPaceMs()))) {
        return;
      }
      continue;
    }

    current.lastErrorCode = outcome.code;
    if (outcome.httpStatus !== undefined) {
      current.lastHttpStatus = outcome.httpStatus;
    }
    if (outcome.retryAfterMs !== undefined) {
      current.retryAfterMs = outcome.retryAfterMs;
    }
    const failureClass = classifyFailure({ code: outcome.code, httpStatus: outcome.httpStatus });

    if (failureClass === 'pause') {
      // 认证失效 / 缺 CSRF / 官方暂停 / 安全额度用尽：整队列暂停，等重登、开关解除或手动继续
      current.status = 'pending';
      reloaded.status = 'paused';
      reloaded.pauseReason = outcome.code;
      if (!(await save(reloaded))) {
        return;
      }
      return;
    }

    if (
      failureClass === 'transient' &&
      (current.attempts ?? 0) < maxAttemptsForClass(failureClass)
    ) {
      current.status = 'pending';
      const targetRetryAt = now() + nextBackoffMs(current.attempts, outcome.retryAfterMs);
      current.retryAt = targetRetryAt;
      if (!(await save(reloaded))) {
        return;
      }
      // 可取消等待至 retryAt：有唤醒钩子时零定时读盘且即时响应 pause/cancel/resume
      if (!(await waitFor(targetRetryAt - now(), current.handle))) {
        return;
      }
      completedBackoffs.set(current.handle, targetRetryAt);
      continue;
    }

    // permanent / unsupported / transient 次数耗尽
    current.status = 'failed';
    if (!(await save(reloaded))) {
      return;
    }
    if (!(await waitFor(PACE_FLOOR_MS))) {
      return;
    }
  }
}
