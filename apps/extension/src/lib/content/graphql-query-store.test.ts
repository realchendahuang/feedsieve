// @vitest-environment happy-dom
import {
  DEFAULT_GRAPHQL_QUERY_FALLBACKS,
  GraphqlQueryRegistry,
  resolveUserIdByHandle,
} from '@feedsieve/x-adapter';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGraphqlQueryBridge,
  GRAPHQL_QUERY_REGISTRY_KEY,
  type GraphqlQueryStorageChangeEventLike,
  type GraphqlQueryStorageLike,
} from './graphql-query-store';
import { createXhrIngest } from './xhr-ingest';

function createMemoryStorage(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initial };
  const listeners = new Set<
    (changes: Record<string, { newValue?: unknown }>, area: string) => void
  >();
  const storage: GraphqlQueryStorageLike = {
    get: vi.fn(async (key: string) => (key in data ? { [key]: data[key] } : {})),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(data, JSON.parse(JSON.stringify(items)));
    }),
  };
  const onChanged: GraphqlQueryStorageChangeEventLike = {
    addListener: (fn) => listeners.add(fn),
    removeListener: (fn) => listeners.delete(fn),
  };
  const emitChange = (newValue: unknown, area = 'local') => {
    for (const listener of listeners) {
      listener({ [GRAPHQL_QUERY_REGISTRY_KEY]: { newValue } }, area);
    }
  };
  return { data, storage, onChanged, emitChange };
}

afterEach(() => {
  vi.useRealTimers();
  document.cookie = 'ct0=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
});

describe('createGraphqlQueryBridge', () => {
  it('启动时水合存储快照并按防抖策略持久化新捕获的 queryId', async () => {
    vi.useFakeTimers();
    const now = Date.UTC(2026, 11, 18, 10, 0, 0);
    const registry = new GraphqlQueryRegistry({
      defaults: DEFAULT_GRAPHQL_QUERY_FALLBACKS,
      now: () => now,
    });
    const { data, storage, onChanged } = createMemoryStorage({
      [GRAPHQL_QUERY_REGISTRY_KEY]: {
        UserByScreenName: {
          operationName: 'UserByScreenName',
          queryId: 'HydratedId_001',
          features: '{"responsive_web_graphql_exclude_directive_enabled":true}',
          capturedAt: now - 60_000,
        },
      },
    });

    const bridge = createGraphqlQueryBridge({
      registry,
      storage,
      onChanged,
      persistDelayMs: 500,
    });
    const hydratedCount = await bridge.start();
    expect(hydratedCount).toBe(1);
    expect(registry.get('UserByScreenName')?.queryId).toBe('HydratedId_001');
    expect(storage.set).not.toHaveBeenCalled();

    // 连续观测两次新 queryId：防抖合并为一次落盘
    bridge.observe(
      'https://x.com/i/api/graphql/RotatedId_002/UserByScreenName?variables=%7B%7D&features=%7B%22a%22%3Atrue%7D',
    );
    bridge.observe(
      'https://x.com/i/api/graphql/HomeId_009/HomeTimeline?variables=%7B%7D&features=%7B%22b%22%3Afalse%7D',
    );
    expect(storage.set).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);

    expect(storage.set).toHaveBeenCalledTimes(1);
    const persisted = data[GRAPHQL_QUERY_REGISTRY_KEY] as Record<string, { queryId: string }>;
    expect(persisted.UserByScreenName?.queryId).toBe('RotatedId_002');
    expect(persisted.HomeTimeline?.queryId).toBe('HomeId_009');

    // 再次观测相同结构：不触发重复写盘
    bridge.observe(
      'https://x.com/i/api/graphql/RotatedId_002/UserByScreenName?variables=%7B%22screen_name%22%3A%22alice%22%7D&features=%7B%22a%22%3Atrue%7D',
    );
    await vi.advanceTimersByTimeAsync(600);
    expect(storage.set).toHaveBeenCalledTimes(1);

    bridge.dispose();
  });

  it('跨标签页 storage.onChanged 同步更新本地注册表，并驱动 resolveUserIdByHandle 使用动态 queryId', async () => {
    const now = Date.UTC(2026, 11, 18, 12, 0, 0);
    const registry = new GraphqlQueryRegistry({
      defaults: DEFAULT_GRAPHQL_QUERY_FALLBACKS,
      now: () => now,
    });
    const { storage, onChanged, emitChange } = createMemoryStorage();
    const bridge = createGraphqlQueryBridge({
      registry,
      storage,
      onChanged,
      persistDelayMs: 0,
    });
    await bridge.start();

    emitChange({
      UserByScreenName: {
        operationName: 'UserByScreenName',
        queryId: 'CrossTabFreshQid999',
        features: '{"flag":true}',
        capturedAt: now,
      },
    });
    expect(registry.get('UserByScreenName')?.queryId).toBe('CrossTabFreshQid999');

    document.cookie = 'ct0=test-csrf-token; path=/';
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json({ data: { user: { result: { __typename: 'User', rest_id: '123456' } } } }),
    );
    const outcome = await resolveUserIdByHandle('alice', fetchMock, {
      registry,
    });
    expect(outcome).toEqual({ ok: true, xUserId: '123456' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const firstArg = fetchMock.mock.calls[0]?.[0];
    const requestedUrl = typeof firstArg === 'string' ? firstArg : '';
    expect(requestedUrl).toContain('/graphql/CrossTabFreshQid999/UserByScreenName');

    bridge.dispose();
  });

  it('xhr-ingest 消费 feedsieve:xhr-items 时自动把 sourceUrl（含首屏 replay）喂给 queryId 捕获回调', () => {
    const observedUrls: string[] = [];
    const controller = {
      markDirtyForBio: vi.fn(),
      schedule: vi.fn(),
    };
    const ingest = createXhrIngest({
      state: {
        recordBio: vi.fn(() => false),
        dirtyHandles: new Set(),
        selfHandle: null,
      } as never,
      controller: controller as never,
      followingSync: { onPage: vi.fn() } as never,
      resetPageDecorationsForHandles: vi.fn(),
      onGraphqlUrl: (url) => observedUrls.push(url),
    });

    const ac = new AbortController();
    ingest.listenXhrBridge(ac.signal);

    const url =
      'https://x.com/i/api/graphql/LiveCapturedQid77/UserByScreenName?variables=%7B%7D&features=%7B%22x%22%3Atrue%7D';
    document.dispatchEvent(
      new CustomEvent('feedsieve:xhr-items', {
        detail: JSON.stringify({
          replay: true,
          matchedEndpoints: ['UserByScreenName'],
          sourceUrl: url,
          tweets: [],
          users: [],
          listMembers: [],
          following: [],
        }),
      }),
    );

    expect(observedUrls).toEqual([url]);
    ac.abort();
  });
});
