/**
 * X GraphQL `queryId` 动态自愈注册表的浏览器持久化桥（内容脚本侧）。
 *
 * - 启动时从 `browser.storage.local` 水合已捕获的 `queryId` / `features` / `fieldToggles`；
 * - 注册防抖持久化回调，把运行期被动观测到的更新与 404/400 失效变更温和落盘；
 * - 监听 `browser.storage.onChanged`，跨标签页同步其他 X 页面刚捕获到的新 `queryId`；
 * - 全程零额外网络请求、零新增权限，异常静默降级至内置安全默认回退。
 */
import {
  defaultGraphqlQueryRegistry,
  type GraphqlQueryMeta,
  type GraphqlQueryRegistry,
  type GraphqlQueryRegistrySnapshot,
} from '@feedsieve/x-adapter';
import { resolveExtensionBrowser } from '../platform/extension-browser';

export const GRAPHQL_QUERY_REGISTRY_KEY = 'graphqlQueryRegistryV1';
export const GRAPHQL_QUERY_PERSIST_DEBOUNCE_MS = 1_500;

export interface GraphqlQueryStorageLike {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export interface GraphqlQueryStorageChangeEventLike {
  addListener(
    listener: (changes: Record<string, { newValue?: unknown }>, area: string) => void,
  ): void;
  removeListener(
    listener: (changes: Record<string, { newValue?: unknown }>, area: string) => void,
  ): void;
}

export interface GraphqlQueryBridgeOptions {
  /** 目标注册表，缺省为 `@feedsieve/x-adapter` 共享 `defaultGraphqlQueryRegistry`。 */
  registry?: GraphqlQueryRegistry;
  /** 存储实现，缺省为 `browser.storage.local`。 */
  storage?: GraphqlQueryStorageLike;
  /** 跨标签页同步监听源，缺省为 `browser.storage.onChanged`。 */
  onChanged?: GraphqlQueryStorageChangeEventLike | null;
  /** 防抖写盘延迟（毫秒），默认 1500ms。 */
  persistDelayMs?: number;
}

export interface GraphqlQueryBridge {
  /** 水合持久化快照并挂载防抖写盘与跨标签页同步。 */
  start(): Promise<number>;
  /** 被动喂入观测到的 X GraphQL 请求 URL 与可选请求体。 */
  observe(url: string, requestBody?: unknown): GraphqlQueryMeta | null;
  /** 立即把尚未落盘的快照写入存储（主要用于测试与优雅卸载）。 */
  flush(): Promise<void>;
  /** 释放定时器、存储监听与持久化钩子。 */
  dispose(): void;
}

function defaultStorage(): GraphqlQueryStorageLike | null {
  try {
    const local = resolveExtensionBrowser<{ storage?: { local?: GraphqlQueryStorageLike } }>()
      ?.storage?.local;
    return local && typeof local.get === 'function' && typeof local.set === 'function'
      ? local
      : null;
  } catch {
    return null;
  }
}

function defaultOnChanged(): GraphqlQueryStorageChangeEventLike | null {
  try {
    const onChanged = resolveExtensionBrowser<{
      storage?: { onChanged?: GraphqlQueryStorageChangeEventLike };
    }>()?.storage?.onChanged;
    return onChanged &&
      typeof onChanged.addListener === 'function' &&
      typeof onChanged.removeListener === 'function'
      ? onChanged
      : null;
  } catch {
    return null;
  }
}

export function createGraphqlQueryBridge(
  options: GraphqlQueryBridgeOptions = {},
): GraphqlQueryBridge {
  const registry = options.registry ?? defaultGraphqlQueryRegistry;
  const persistDelayMs = Math.max(0, options.persistDelayMs ?? GRAPHQL_QUERY_PERSIST_DEBOUNCE_MS);
  const storage = options.storage ?? defaultStorage();
  const onChanged = options.onChanged === undefined ? defaultOnChanged() : options.onChanged;

  let disposed = false;
  let started = false;
  let persistTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingSnapshot: GraphqlQueryRegistrySnapshot | null = null;

  const writeSnapshot = async (snapshot: GraphqlQueryRegistrySnapshot): Promise<void> => {
    if (!storage) return;
    try {
      await storage.set({ [GRAPHQL_QUERY_REGISTRY_KEY]: snapshot });
    } catch {
      // 存储不可用或扩展上下文失效时静默降级，不影响当前会话内存注册表
    }
  };

  const schedulePersist = (snapshot: GraphqlQueryRegistrySnapshot): void => {
    if (disposed || !storage) return;
    pendingSnapshot = snapshot;
    if (persistTimer !== null) clearTimeout(persistTimer);
    if (persistDelayMs === 0) {
      const next = pendingSnapshot;
      pendingSnapshot = null;
      void writeSnapshot(next);
      return;
    }
    persistTimer = setTimeout(() => {
      persistTimer = null;
      const next = pendingSnapshot;
      pendingSnapshot = null;
      if (!disposed && next) {
        void writeSnapshot(next);
      }
    }, persistDelayMs);
  };

  const handleStorageChange = (
    changes: Record<string, { newValue?: unknown }>,
    area: string,
  ): void => {
    if (disposed || area !== 'local' || !(GRAPHQL_QUERY_REGISTRY_KEY in changes)) return;
    const nextValue = changes[GRAPHQL_QUERY_REGISTRY_KEY]?.newValue;
    if (nextValue) {
      registry.hydrate(nextValue);
    }
  };

  async function start(): Promise<number> {
    if (disposed) return 0;
    if (!started) {
      started = true;
      registry.setPersistHandler(schedulePersist);
      onChanged?.addListener(handleStorageChange);
    }
    if (!storage) return 0;
    try {
      const stored = await storage.get(GRAPHQL_QUERY_REGISTRY_KEY);
      if (disposed) return 0;
      return registry.hydrate(stored[GRAPHQL_QUERY_REGISTRY_KEY]);
    } catch {
      return 0;
    }
  }

  function observe(url: string, requestBody?: unknown): GraphqlQueryMeta | null {
    if (disposed) return null;
    return registry.observeUrl(url, requestBody);
  }

  async function flush(): Promise<void> {
    if (persistTimer !== null) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    const next = pendingSnapshot;
    pendingSnapshot = null;
    if (next) {
      await writeSnapshot(next);
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    if (persistTimer !== null) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    pendingSnapshot = null;
    if (started) {
      registry.setPersistHandler(null);
      try {
        onChanged?.removeListener(handleStorageChange);
      } catch {
        // 上下文失效时安全忽略
      }
    }
  }

  return { start, observe, flush, dispose };
}
