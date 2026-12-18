import { describe, expect, it } from 'vitest';
import {
  BOOKMARKS_STORE_NAME,
  type BookmarkRecord,
  FeedSieveIdb,
  KV_SNAPSHOTS_STORE_NAME,
  resetDefaultFeedSieveIdbForTests,
} from './idb-store';

function makeBookmark(id: string, overrides: Partial<BookmarkRecord> = {}): BookmarkRecord {
  const baseTime = 1_760_000_000_000;
  return {
    tweetId: id,
    authorHandle: 'alice',
    authorDisplayName: 'Alice',
    text: `Bookmark body ${id}`,
    bookmarkedAt: baseTime,
    updatedAt: baseTime,
    folderId: '',
    media: 'none',
    tags: [],
    ...overrides,
  };
}

type EventHandler = () => void;

function createFakeEventTarget() {
  const listeners = new Map<string, Set<EventHandler>>();
  return {
    addEventListener(type: string, fn: EventHandler, options?: { once?: boolean }) {
      const wrapped: EventHandler = options?.once
        ? () => {
            listeners.get(type)?.delete(wrapped);
            fn();
          }
        : fn;
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(wrapped);
    },
    emit(type: string) {
      const set = listeners.get(type);
      if (!set) return;
      for (const fn of Array.from(set)) {
        fn();
      }
    },
  };
}

/**
 * 轻量内存模拟 `IDBFactory`，用于单测真实 IndexedDB 分支（建表、索引、游标分页、事务与淘汰）。
 */
function createFakeIdbFactory(): {
  factory: IDBFactory;
  createdStores: Map<string, { keyPath: string; indexes: string[] }>;
} {
  const databases = new Map<
    string,
    {
      stores: Map<
        string,
        {
          keyPath: string;
          indexes: Map<string, string>;
          rows: Map<string, Record<string, unknown>>;
        }
      >;
    }
  >();
  const createdStores = new Map<string, { keyPath: string; indexes: string[] }>();

  const compareKeys = (a: unknown, b: unknown): number => {
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    const sa = typeof a === 'string' || typeof a === 'number' ? String(a) : '';
    const sb = typeof b === 'string' || typeof b === 'number' ? String(b) : '';
    return sa < sb ? -1 : sa > sb ? 1 : 0;
  };

  const factory = {
    open(dbName: string, _version?: number): IDBOpenDBRequest {
      const events = createFakeEventTarget();
      const req: Record<string, unknown> = {
        result: null,
        error: null,
        addEventListener: events.addEventListener,
      };

      let dbState = databases.get(dbName);
      const isNew = !dbState;
      if (!dbState) {
        dbState = { stores: new Map() };
        databases.set(dbName, dbState);
      }

      const activeDbState = dbState;
      const dbEvents = createFakeEventTarget();

      const fakeDb: Record<string, unknown> = {
        addEventListener: dbEvents.addEventListener,
        objectStoreNames: {
          contains: (storeName: string) => activeDbState.stores.has(storeName),
        },
        createObjectStore: (storeName: string, options?: { keyPath?: string }) => {
          const keyPath = options?.keyPath ?? 'id';
          const storeState = {
            keyPath,
            indexes: new Map<string, string>(),
            rows: new Map<string, Record<string, unknown>>(),
          };
          activeDbState.stores.set(storeName, storeState);
          createdStores.set(storeName, { keyPath, indexes: [] });
          return {
            createIndex: (indexName: string, indexKeyPath: string) => {
              storeState.indexes.set(indexName, indexKeyPath);
              createdStores.get(storeName)?.indexes.push(indexName);
            },
          };
        },
        transaction: (txStoreName: string, _mode?: IDBTransactionMode) => {
          const txEvents = createFakeEventTarget();
          let pendingOps = 0;
          let completeScheduled = false;
          let completed = false;

          const scheduleCompleteCheck = (): void => {
            if (completeScheduled || completed) return;
            completeScheduled = true;
            queueMicrotask(() => {
              completeScheduled = false;
              if (pendingOps === 0 && !completed) {
                completed = true;
                txEvents.emit('complete');
              }
            });
          };

          const makeCursorRequest = (
            storeState: {
              keyPath: string;
              rows: Map<string, Record<string, unknown>>;
            },
            indexKeyPath: string,
            direction: IDBCursorDirection = 'next',
          ): IDBRequest<IDBCursorWithValue | null> => {
            const cEvents = createFakeEventTarget();
            const cursorReq: Record<string, unknown> = {
              result: null,
              error: null,
              addEventListener: cEvents.addEventListener,
            };

            const entries = Array.from(storeState.rows.entries()).map(([pk, value]) => ({
              pk,
              key: value[indexKeyPath],
              value,
            }));
            entries.sort((a, b) => {
              const cmp = compareKeys(a.key, b.key);
              if (cmp !== 0) return direction === 'prev' ? -cmp : cmp;
              const pkCmp = compareKeys(a.pk, b.pk);
              return direction === 'prev' ? -pkCmp : pkCmp;
            });

            let idx = 0;
            const step = (): void => {
              pendingOps++;
              queueMicrotask(() => {
                if (idx >= entries.length) {
                  cursorReq['result'] = null;
                  cEvents.emit('success');
                  pendingOps--;
                  scheduleCompleteCheck();
                  return;
                }
                const current = entries[idx]!;
                cursorReq['result'] = {
                  key: current.key,
                  primaryKey: current.pk,
                  value: structuredClone(current.value),
                  delete: () => {
                    storeState.rows.delete(current.pk);
                  },
                  continue: () => {
                    idx++;
                    step();
                  },
                };
                cEvents.emit('success');
                pendingOps--;
                scheduleCompleteCheck();
              });
            };
            step();
            return cursorReq as unknown as IDBRequest<IDBCursorWithValue | null>;
          };

          const tx: Record<string, unknown> = {
            error: null,
            addEventListener: txEvents.addEventListener,
            objectStore: (targetStoreName: string) => {
              const st = activeDbState.stores.get(targetStoreName);
              if (!st) throw new Error(`Missing store: ${targetStoreName}`);

              const asyncReq = <T>(compute: () => T): IDBRequest<T> => {
                const rEvents = createFakeEventTarget();
                const r: Record<string, unknown> = {
                  result: undefined,
                  error: null,
                  addEventListener: rEvents.addEventListener,
                };
                pendingOps++;
                queueMicrotask(() => {
                  try {
                    r['result'] = compute();
                    rEvents.emit('success');
                  } catch (err) {
                    r['error'] = err;
                    rEvents.emit('error');
                  } finally {
                    pendingOps--;
                    scheduleCompleteCheck();
                  }
                });
                return r as unknown as IDBRequest<T>;
              };

              return {
                get: (key: string) =>
                  asyncReq(() => {
                    const hit = st.rows.get(key);
                    return hit ? structuredClone(hit) : undefined;
                  }),
                put: (value: Record<string, unknown>) => {
                  const pk = String(value[st.keyPath]);
                  st.rows.set(pk, structuredClone(value));
                  return asyncReq(() => pk);
                },
                delete: (key: string) => {
                  st.rows.delete(key);
                  return asyncReq(() => undefined);
                },
                clear: () => {
                  st.rows.clear();
                  return asyncReq(() => undefined);
                },
                count: () => asyncReq(() => st.rows.size),
                getAll: () =>
                  asyncReq(() => Array.from(st.rows.values(), (v) => structuredClone(v))),
                index: (indexName: string) => {
                  const indexKeyPath = st.indexes.get(indexName);
                  if (!indexKeyPath) throw new Error(`Missing index: ${indexName}`);
                  return {
                    openCursor: (_range?: IDBKeyRange, direction: IDBCursorDirection = 'next') =>
                      makeCursorRequest(st, indexKeyPath, direction),
                    getAll: () =>
                      asyncReq(() => Array.from(st.rows.values(), (v) => structuredClone(v))),
                  };
                },
              };
            },
          };

          void txStoreName;
          scheduleCompleteCheck();
          return tx as unknown as IDBTransaction;
        },
        close: () => {
          // no-op
        },
      };

      queueMicrotask(() => {
        req['result'] = fakeDb;
        if (isNew) {
          events.emit('upgradeneeded');
        }
        events.emit('success');
      });

      return req as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;

  return { factory, createdStores };
}

describe('FeedSieveIdb', () => {
  it('在无 indexedDB 的 Node 环境自动降级为内存 Map 后端', async () => {
    resetDefaultFeedSieveIdbForTests();
    const idb = new FeedSieveIdb({ indexedDB: null });
    expect(idb.backend).toBe('memory');
    expect(idb.degradationReason).toBe('indexedDB_unavailable');
    expect(await idb.ready()).toBe('memory');
  });

  it('在 indexedDB.open 抛错或触发 onerror 时优雅降级到内存后端且保持读写可用', async () => {
    const throwingFactory = {
      open: () => {
        throw new Error('SecurityError: private mode');
      },
    } as unknown as IDBFactory;

    const idbA = new FeedSieveIdb({ indexedDB: throwingFactory });
    expect(await idbA.ready()).toBe('memory');
    expect(idbA.degradationReason).toBe('SecurityError: private mode');
    await idbA.putBookmark(makeBookmark('1001'));
    expect((await idbA.getBookmark('1001'))?.tweetId).toBe('1001');

    const errorFactory = {
      open: () => {
        const events = createFakeEventTarget();
        const req: Record<string, unknown> = {
          error: new Error('InvalidStateError'),
          addEventListener: events.addEventListener,
        };
        queueMicrotask(() => events.emit('error'));
        return req as unknown as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory;

    const idbB = new FeedSieveIdb({ indexedDB: errorFactory });
    expect(await idbB.ready()).toBe('memory');
    expect(idbB.degradationReason).toBe('InvalidStateError');
  });

  it('bookmarks 支持批量 upsert、结构化拷贝隔离、索引分页与范围查询', async () => {
    const idb = new FeedSieveIdb({ forceMemory: true });
    const record = makeBookmark('1', {
      authorHandle: '@Alice',
      folderId: 'reading',
      bookmarkedAt: 1000,
      updatedAt: 1000,
      tags: ['ai'],
    });

    await idb.putBookmarks([
      record,
      makeBookmark('2', {
        authorHandle: 'bob',
        folderId: 'reading',
        bookmarkedAt: 2000,
        updatedAt: 2500,
      }),
      makeBookmark('3', {
        authorHandle: 'alice',
        folderId: 'tools',
        bookmarkedAt: 3000,
        updatedAt: 2200,
      }),
      makeBookmark('4', {
        authorHandle: 'alice',
        folderId: 'reading',
        bookmarkedAt: 4000,
        updatedAt: 4000,
        deletedAt: 4100,
      }),
    ]);

    // 验证结构化拷贝隔离：外部修改原对象不影响库中数据
    record.tags.push('mutated');
    const fetched = await idb.getBookmark('1');
    expect(fetched?.authorHandle).toBe('alice');
    expect(fetched?.tags).toEqual(['ai']);

    // 默认排除已软删除条目
    expect(await idb.countBookmarks()).toBe(3);
    expect(await idb.countBookmarks({ includeDeleted: true })).toBe(4);

    // 按 bookmarkedAt 降序分页
    const page1 = await idb.queryBookmarksByIndex({
      index: 'bookmarkedAt',
      direction: 'desc',
      offset: 0,
      limit: 2,
    });
    expect(page1.items.map((item) => item.tweetId)).toEqual(['3', '2']);
    expect(page1.total).toBe(3);
    expect(page1.hasMore).toBe(true);

    const page2 = await idb.queryBookmarksByIndex({
      index: 'bookmarkedAt',
      direction: 'desc',
      offset: 2,
      limit: 2,
    });
    expect(page2.items.map((item) => item.tweetId)).toEqual(['1']);
    expect(page2.hasMore).toBe(false);

    // 按 authorHandle 精确筛选
    const alicePage = await idb.queryBookmarksByIndex({
      index: 'authorHandle',
      equals: 'alice',
    });
    expect(alicePage.items.map((item) => item.tweetId)).toEqual(['3', '1']);

    // 按 folderId 精确筛选
    const readingPage = await idb.queryBookmarksByIndex({
      index: 'folderId',
      equals: 'reading',
    });
    expect(readingPage.items.map((item) => item.tweetId)).toEqual(['2', '1']);

    // 按 updatedAt 范围与升序查询
    const updatedRange = await idb.queryBookmarksByIndex({
      index: 'updatedAt',
      lowerBound: 1500,
      upperBound: 3000,
      direction: 'asc',
    });
    expect(updatedRange.items.map((item) => item.tweetId)).toEqual(['3', '2']);
  });

  it('bookmarks 达到软上限时自动按最旧 bookmarkedAt 淘汰，并支持清空', async () => {
    const idb = new FeedSieveIdb({ forceMemory: true, maxBookmarks: 3 });
    await idb.putBookmarks([
      makeBookmark('t1', { bookmarkedAt: 100 }),
      makeBookmark('t2', { bookmarkedAt: 200 }),
      makeBookmark('t3', { bookmarkedAt: 300 }),
      makeBookmark('t4', { bookmarkedAt: 400 }),
      makeBookmark('t5', { bookmarkedAt: 500 }),
    ]);

    const all = await idb.getAllBookmarks();
    expect(all.map((item) => item.tweetId)).toEqual(['t5', 't4', 't3']);

    const evicted = await idb.pruneBookmarks(2);
    expect(evicted).toBe(1);
    expect((await idb.getAllBookmarks()).map((item) => item.tweetId)).toEqual(['t5', 't4']);

    expect(await idb.deleteBookmark('t4')).toBe(true);
    expect(await idb.deleteBookmark('missing')).toBe(false);

    await idb.clearBookmarks();
    expect(await idb.countBookmarks({ includeDeleted: true })).toBe(0);
  });

  it('kvSnapshots 支持命名空间检索、TTL 过期过滤、软上限淘汰与按命名空间清空', async () => {
    const idb = new FeedSieveIdb({ forceMemory: true, maxKvSnapshots: 3 });
    await idb.putSnapshots(
      [
        { key: 'hot:1', namespace: 'hot', value: { v: 1 }, updatedAt: 1000 },
        { key: 'hot:2', namespace: 'hot', value: { v: 2 }, updatedAt: 2000, expiresAt: 2500 },
        { key: 'profile:1', namespace: 'profile', value: { v: 3 }, updatedAt: 3000 },
      ],
      { now: 2000 },
    );

    // 未过期时可见
    expect((await idb.getSnapshot<{ v: number }>('hot:2', { now: 2100 }))?.value).toEqual({
      v: 2,
    });
    // 过期后默认隐藏
    expect(await idb.getSnapshot('hot:2', { now: 3000 })).toBeUndefined();

    // 写入新快照并触发过期清理 + 软上限淘汰
    await idb.putSnapshot(
      { key: 'hot:3', namespace: 'hot', value: { v: 4 }, updatedAt: 4000 },
      { now: 3000 },
    );
    await idb.putSnapshot(
      { key: 'hot:4', namespace: 'hot', value: { v: 5 }, updatedAt: 5000 },
      { now: 3000 },
    );

    const remaining = await idb.listSnapshots({ now: 3000 });
    expect(remaining.map((item) => item.key)).toEqual(['hot:4', 'hot:3', 'profile:1']);

    const hotOnly = await idb.listSnapshots({ namespace: 'hot', now: 3000 });
    expect(hotOnly.map((item) => item.key)).toEqual(['hot:4', 'hot:3']);

    expect(await idb.clearSnapshots('hot')).toBe(2);
    expect((await idb.listSnapshots({ now: 3000 })).map((item) => item.key)).toEqual(['profile:1']);

    await idb.clearAll();
    expect(await idb.listSnapshots({ now: 3000 })).toEqual([]);
  });

  it('真实 IndexedDB 分支：正确建立 ObjectStores 与全部索引，并跑通分页、淘汰与清空', async () => {
    const { factory, createdStores } = createFakeIdbFactory();
    const idb = new FeedSieveIdb({
      dbName: 'feedsieve-test-db',
      indexedDB: factory,
      maxBookmarks: 3,
    });

    expect(await idb.ready()).toBe('indexeddb');
    expect(createdStores.get(BOOKMARKS_STORE_NAME)).toEqual({
      keyPath: 'tweetId',
      indexes: ['bookmarkedAt', 'authorHandle', 'folderId', 'updatedAt'],
    });
    expect(createdStores.get(KV_SNAPSHOTS_STORE_NAME)).toEqual({
      keyPath: 'key',
      indexes: ['namespace', 'updatedAt'],
    });

    await idb.putBookmarks([
      makeBookmark('10', { authorHandle: 'alice', folderId: 'f1', bookmarkedAt: 100 }),
      makeBookmark('20', { authorHandle: 'bob', folderId: 'f2', bookmarkedAt: 200 }),
      makeBookmark('30', { authorHandle: 'alice', folderId: 'f1', bookmarkedAt: 300 }),
      makeBookmark('40', { authorHandle: 'carol', folderId: 'f1', bookmarkedAt: 400 }),
    ]);

    // 软上限=3，最旧的 10 已被淘汰
    expect(await idb.getBookmark('10')).toBeUndefined();
    expect(await idb.countBookmarks()).toBe(3);

    const page = await idb.queryBookmarksByIndex({
      index: 'folderId',
      equals: 'f1',
      direction: 'desc',
      limit: 1,
      offset: 0,
    });
    expect(page.total).toBe(2);
    expect(page.hasMore).toBe(true);
    expect(page.items).toHaveLength(1);

    await idb.putSnapshot({ key: 'snap:a', namespace: 'ns1', value: [1, 2, 3], updatedAt: 500 });
    expect((await idb.getSnapshot<number[]>('snap:a'))?.value).toEqual([1, 2, 3]);
    expect(await idb.deleteSnapshot('snap:a')).toBe(true);

    await idb.clearAll();
    expect(await idb.countBookmarks({ includeDeleted: true })).toBe(0);
    idb.close();
  });
});
