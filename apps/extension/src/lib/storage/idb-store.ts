/**
 * 轻量、强类型、零依赖 IndexedDB 底座（`FeedSieveIdb`）。
 *
 * 设计目标：
 * - 零第三方依赖，直接封装浏览器原生 `indexedDB`；
 * - 在无 `indexedDB` 的 Node / Vitest 环境，或浏览器受限（如隐私模式抛错）时自动优雅降级为内存 Map 实现；
 * - 提供 `bookmarks`（主键 `tweetId`，索引 `bookmarkedAt` / `authorHandle` / `folderId` / `updatedAt`）
 *   与 `kvSnapshots`（主键 `key`，索引 `namespace` / `updatedAt`）两个核心 ObjectStore；
 * - 支持按索引分页查询、范围过滤、批量 upsert、清空与 LRU / 条数软上限淘汰。
 */
import type { ParsedMediaKind, ParsedTweetMetrics } from '@feedsieve/x-adapter';

export const FEEDSIEVE_IDB_NAME = 'feedsieve-local-v1';
export const FEEDSIEVE_IDB_VERSION = 1;
export const BOOKMARKS_STORE_NAME = 'bookmarks';
export const KV_SNAPSHOTS_STORE_NAME = 'kvSnapshots';

export const DEFAULT_MAX_BOOKMARKS = 10_000;
export const DEFAULT_MAX_KV_SNAPSHOTS = 200;

export type IdbBackendKind = 'indexeddb' | 'memory';
export type BookmarkIndexName = 'bookmarkedAt' | 'authorHandle' | 'folderId' | 'updatedAt';
export type SortDirection = 'asc' | 'desc';

/** 引用原帖的轻量持久化快照。 */
export interface BookmarkQuotedTweet {
  postId?: string;
  authorHandle: string;
  authorDisplayName?: string;
  text: string;
  createdAt?: number;
  media?: ParsedMediaKind;
  mediaUrl?: string;
}

/** 串推中的单条节点快照。 */
export interface BookmarkThreadTweet {
  tweetId: string;
  text: string;
  createdAt?: number;
  media?: ParsedMediaKind;
  mediaUrl?: string;
  mediaUrls?: string[];
  urls?: string[];
}

export type BookmarkRecordSource = 'timeline' | 'create' | 'thread' | 'manual';

/** `bookmarks` ObjectStore 的强类型记录结构。 */
export interface BookmarkRecord {
  /** 主键：X 推文 rest_id。 */
  tweetId: string;
  /** 索引字段：小写归一化后的作者 handle（不含 `@`；占位记录可为空字符串）。 */
  authorHandle: string;
  authorDisplayName?: string;
  authorUserId?: string;
  authorAvatarUrl?: string;
  authorBlueVerified?: boolean;
  text: string;
  /** 发帖时间（Unix 毫秒）。 */
  createdAt?: number;
  /** 索引字段：收藏时间（Unix 毫秒），用于时间序排序与软上限淘汰。 */
  bookmarkedAt: number;
  /** 索引字段：本地最近更新时间（Unix 毫秒）。 */
  updatedAt: number;
  /** 索引字段：书签文件夹 ID（未分类用空字符串 `''`，确保始终可被 IDB 索引）。 */
  folderId: string;
  /** X 时间线 sortIndex，保留原始书签排序线索。 */
  sortIndex?: string;
  conversationId?: string;
  media: ParsedMediaKind;
  mediaUrl?: string;
  mediaUrls?: string[];
  urls?: string[];
  metrics?: ParsedTweetMetrics;
  isQuote?: boolean;
  quotedTweet?: BookmarkQuotedTweet;
  isArticle?: boolean;
  articleTitle?: string;
  articlePreview?: string;
  /** 同一作者连续串推节点（按根到尾排序）。 */
  threadTweets?: BookmarkThreadTweet[];
  /** 拼接后的串推全文，便于本地极速检索。 */
  threadCombinedText?: string;
  threadHasMore?: boolean;
  /** 本地用户自定义标签。 */
  tags: string[];
  /** 本地用户手写备注。 */
  note?: string;
  /** 软删除时间戳（Unix 毫秒）；缺省表示有效书签。 */
  deletedAt?: number;
  source?: BookmarkRecordSource;
}

/** `kvSnapshots` ObjectStore 的强类型记录结构，用于未来重型本地快照分片迁移。 */
export interface KvSnapshotRecord<T = unknown> {
  key: string;
  namespace: string;
  value: T;
  updatedAt: number;
  expiresAt?: number;
  byteSize?: number;
}

export interface BookmarkIndexQuery {
  index?: BookmarkIndexName;
  /** 精确匹配某索引键（如 `authorHandle` 或 `folderId`）。 */
  equals?: string | number;
  /** 范围下界（含）。 */
  lowerBound?: string | number;
  /** 范围上界（含）。 */
  upperBound?: string | number;
  /** 排序方向，默认 `'desc'`。 */
  direction?: SortDirection;
  /** 跳过条数，默认 `0`。 */
  offset?: number;
  /** 单页条数，默认 `50`。 */
  limit?: number;
  /** 是否包含已软删除的记录，默认 `false`。 */
  includeDeleted?: boolean;
}

export interface BookmarkPageResult {
  items: BookmarkRecord[];
  total: number;
  hasMore: boolean;
  offset: number;
  limit: number;
}

export interface SnapshotQueryOptions {
  namespace?: string;
  direction?: SortDirection;
  offset?: number;
  limit?: number;
  includeExpired?: boolean;
  now?: number;
}

export interface PutBookmarksOptions {
  /** 批量写入后是否执行条数软上限淘汰，默认 `true`。 */
  enforceCap?: boolean;
  /** 自定义上限（缺省使用实例默认 `maxBookmarks`）。 */
  maxBookmarks?: number;
}

export interface FeedSieveIdbOptions {
  dbName?: string;
  version?: number;
  /** 强制使用内存 Map 后端（适合单测或受限环境显式降级）。 */
  forceMemory?: boolean;
  /** 自定义 IDBFactory（默认读取 `globalThis.indexedDB`）。 */
  indexedDB?: IDBFactory | null;
  /** bookmarks 条数软上限（默认 10,000）。 */
  maxBookmarks?: number;
  /** kvSnapshots 条数软上限（默认 200）。 */
  maxKvSnapshots?: number;
}

function cloneRecord<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizeBookmarkForStorage(record: BookmarkRecord): BookmarkRecord {
  const cloned = cloneRecord(record);
  cloned.tweetId = cloned.tweetId.trim();
  cloned.authorHandle = cloned.authorHandle.trim().replace(/^@+/, '').toLowerCase();
  cloned.folderId = typeof cloned.folderId === 'string' ? cloned.folderId.trim() : '';
  cloned.bookmarkedAt = Number.isFinite(cloned.bookmarkedAt) ? cloned.bookmarkedAt : Date.now();
  cloned.updatedAt = Number.isFinite(cloned.updatedAt) ? cloned.updatedAt : cloned.bookmarkedAt;
  cloned.tags = Array.isArray(cloned.tags) ? cloned.tags : [];
  return cloned;
}

function compareIndexValue(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  const sa = String(a);
  const sb = String(b);
  if (sa < sb) return -1;
  if (sa > sb) return 1;
  return 0;
}

function getBookmarkIndexValue(record: BookmarkRecord, index: BookmarkIndexName): string | number {
  switch (index) {
    case 'bookmarkedAt':
      return record.bookmarkedAt;
    case 'authorHandle':
      return record.authorHandle;
    case 'folderId':
      return record.folderId;
    case 'updatedAt':
      return record.updatedAt;
  }
}

function compareBookmarkRecencyDesc(a: BookmarkRecord, b: BookmarkRecord): number {
  if (b.bookmarkedAt !== a.bookmarkedAt) return b.bookmarkedAt - a.bookmarkedAt;
  if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
  if (b.tweetId > a.tweetId) return 1;
  if (b.tweetId < a.tweetId) return -1;
  return 0;
}

function buildKeyRange(query: BookmarkIndexQuery): IDBKeyRange | undefined {
  if (typeof IDBKeyRange === 'undefined') return undefined;
  if (query.equals !== undefined) {
    return IDBKeyRange.only(query.equals);
  }
  if (query.lowerBound !== undefined && query.upperBound !== undefined) {
    return IDBKeyRange.bound(query.lowerBound, query.upperBound, false, false);
  }
  if (query.lowerBound !== undefined) {
    return IDBKeyRange.lowerBound(query.lowerBound, false);
  }
  if (query.upperBound !== undefined) {
    return IDBKeyRange.upperBound(query.upperBound, false);
  }
  return undefined;
}

function matchesBounds(value: string | number, query: BookmarkIndexQuery): boolean {
  if (query.equals !== undefined) {
    return compareIndexValue(value, query.equals) === 0;
  }
  if (query.lowerBound !== undefined && compareIndexValue(value, query.lowerBound) < 0) {
    return false;
  }
  if (query.upperBound !== undefined && compareIndexValue(value, query.upperBound) > 0) {
    return false;
  }
  return true;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result), { once: true });
    request.addEventListener(
      'error',
      () => reject(request.error ?? new Error('IndexedDB request failed')),
      { once: true },
    );
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.addEventListener('complete', () => resolve(), { once: true });
    tx.addEventListener(
      'error',
      () => reject(tx.error ?? new Error('IndexedDB transaction failed')),
      { once: true },
    );
    tx.addEventListener(
      'abort',
      () => reject(tx.error ?? new Error('IndexedDB transaction aborted')),
      { once: true },
    );
  });
}

function ensureSchema(db: IDBDatabase): void {
  let bookmarksStore: IDBObjectStore;
  if (db.objectStoreNames.contains(BOOKMARKS_STORE_NAME)) {
    // 升级路径中若已有 store，不做破坏性重建
    return;
  }
  bookmarksStore = db.createObjectStore(BOOKMARKS_STORE_NAME, { keyPath: 'tweetId' });
  bookmarksStore.createIndex('bookmarkedAt', 'bookmarkedAt', { unique: false });
  bookmarksStore.createIndex('authorHandle', 'authorHandle', { unique: false });
  bookmarksStore.createIndex('folderId', 'folderId', { unique: false });
  bookmarksStore.createIndex('updatedAt', 'updatedAt', { unique: false });

  if (!db.objectStoreNames.contains(KV_SNAPSHOTS_STORE_NAME)) {
    const kvStore = db.createObjectStore(KV_SNAPSHOTS_STORE_NAME, { keyPath: 'key' });
    kvStore.createIndex('namespace', 'namespace', { unique: false });
    kvStore.createIndex('updatedAt', 'updatedAt', { unique: false });
  }
}

export class FeedSieveIdb {
  readonly dbName: string;
  readonly version: number;
  readonly maxBookmarks: number;
  readonly maxKvSnapshots: number;

  private readonly forceMemory: boolean;
  private readonly idbFactory: IDBFactory | null;

  private db: IDBDatabase | null = null;
  private openPromise: Promise<IDBDatabase | null> | null = null;
  private activeBackend: IdbBackendKind;
  private fallbackReason: string | undefined;

  private readonly memBookmarks = new Map<string, BookmarkRecord>();
  private readonly memSnapshots = new Map<string, KvSnapshotRecord>();

  constructor(options: FeedSieveIdbOptions = {}) {
    this.dbName = options.dbName ?? FEEDSIEVE_IDB_NAME;
    this.version = options.version ?? FEEDSIEVE_IDB_VERSION;
    this.maxBookmarks = Math.max(1, Math.floor(options.maxBookmarks ?? DEFAULT_MAX_BOOKMARKS));
    this.maxKvSnapshots = Math.max(
      1,
      Math.floor(options.maxKvSnapshots ?? DEFAULT_MAX_KV_SNAPSHOTS),
    );
    this.forceMemory = options.forceMemory === true;
    this.idbFactory =
      options.indexedDB !== undefined
        ? options.indexedDB
        : typeof globalThis.indexedDB !== 'undefined'
          ? globalThis.indexedDB
          : null;

    if (this.forceMemory || !this.idbFactory) {
      this.activeBackend = 'memory';
      this.fallbackReason = this.forceMemory ? 'forced' : 'indexedDB_unavailable';
    } else {
      this.activeBackend = 'indexeddb';
    }
  }

  /** 当前生效后端（若打开 IDB 失败会自动降级为 `'memory'`）。 */
  get backend(): IdbBackendKind {
    return this.activeBackend;
  }

  /** 降级到内存后端的原因（若正在使用 IndexedDB 则为 `undefined`）。 */
  get degradationReason(): string | undefined {
    return this.fallbackReason;
  }

  /** 初始化连接并返回实际生效的后端类型。 */
  async ready(): Promise<IdbBackendKind> {
    await this.getDb();
    return this.activeBackend;
  }

  /** 关闭底层 IndexedDB 连接（内存数据保留，便于重开或清理）。 */
  close(): void {
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // 忽略关闭时的环境异常
      }
      this.db = null;
    }
    this.openPromise = null;
  }

  private async getDb(): Promise<IDBDatabase | null> {
    if (this.activeBackend === 'memory' || !this.idbFactory) {
      return null;
    }
    if (this.db) return this.db;
    if (!this.openPromise) {
      this.openPromise = this.openIndexedDb();
    }
    return this.openPromise;
  }

  private openIndexedDb(): Promise<IDBDatabase | null> {
    const factory = this.idbFactory;
    if (!factory) {
      this.degradeToMemory('indexedDB_unavailable');
      return Promise.resolve(null);
    }

    return new Promise<IDBDatabase | null>((resolve) => {
      let request: IDBOpenDBRequest;
      try {
        request = factory.open(this.dbName, this.version);
      } catch (err) {
        this.degradeToMemory(err instanceof Error ? err.message : 'indexedDB_open_threw');
        resolve(null);
        return;
      }

      request.addEventListener('upgradeneeded', () => {
        try {
          ensureSchema(request.result);
        } catch (err) {
          this.degradeToMemory(err instanceof Error ? err.message : 'indexedDB_upgrade_failed');
        }
      });

      request.addEventListener(
        'success',
        () => {
          if (this.activeBackend === 'memory') {
            try {
              request.result.close();
            } catch {
              // ignore
            }
            resolve(null);
            return;
          }
          const database = request.result;
          database.addEventListener('versionchange', () => {
            database.close();
            if (this.db === database) {
              this.db = null;
              this.openPromise = null;
            }
          });
          this.db = database;
          resolve(database);
        },
        { once: true },
      );

      request.addEventListener(
        'error',
        () => {
          const message = request.error?.message ?? 'indexedDB_open_failed';
          this.degradeToMemory(message);
          resolve(null);
        },
        { once: true },
      );

      request.addEventListener(
        'blocked',
        () => {
          this.degradeToMemory('indexedDB_blocked');
          resolve(null);
        },
        { once: true },
      );
    });
  }

  private degradeToMemory(reason: string): void {
    this.activeBackend = 'memory';
    this.fallbackReason = reason;
    this.db = null;
    this.openPromise = null;
  }

  // ---------------------------------------------------------------------------
  // Bookmarks ObjectStore
  // ---------------------------------------------------------------------------

  async getBookmark(tweetId: string): Promise<BookmarkRecord | undefined> {
    const id = tweetId.trim();
    if (!id) return undefined;
    const db = await this.getDb();
    if (!db) {
      const hit = this.memBookmarks.get(id);
      return hit ? cloneRecord(hit) : undefined;
    }
    const tx = db.transaction(BOOKMARKS_STORE_NAME, 'readonly');
    const store = tx.objectStore(BOOKMARKS_STORE_NAME);
    const result = await requestToPromise(store.get(id) as IDBRequest<BookmarkRecord | undefined>);
    return result ? cloneRecord(result) : undefined;
  }

  async putBookmark(record: BookmarkRecord, options: PutBookmarksOptions = {}): Promise<void> {
    await this.putBookmarks([record], options);
  }

  async putBookmarks(
    records: readonly BookmarkRecord[],
    options: PutBookmarksOptions = {},
  ): Promise<number> {
    if (records.length === 0) return 0;
    const normalized: BookmarkRecord[] = [];
    for (const record of records) {
      const clean = normalizeBookmarkForStorage(record);
      if (clean.tweetId) {
        normalized.push(clean);
      }
    }
    if (normalized.length === 0) return 0;

    const db = await this.getDb();
    if (!db) {
      for (const item of normalized) {
        this.memBookmarks.set(item.tweetId, item);
      }
    } else {
      const tx = db.transaction(BOOKMARKS_STORE_NAME, 'readwrite');
      const done = transactionDone(tx);
      const store = tx.objectStore(BOOKMARKS_STORE_NAME);
      for (const item of normalized) {
        store.put(item);
      }
      await done;
    }

    if (options.enforceCap !== false) {
      await this.pruneBookmarks(options.maxBookmarks ?? this.maxBookmarks);
    }
    return normalized.length;
  }

  async deleteBookmark(tweetId: string): Promise<boolean> {
    const id = tweetId.trim();
    if (!id) return false;
    const db = await this.getDb();
    if (!db) {
      return this.memBookmarks.delete(id);
    }
    const tx = db.transaction(BOOKMARKS_STORE_NAME, 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore(BOOKMARKS_STORE_NAME);
    const existing = await requestToPromise(
      store.get(id) as IDBRequest<BookmarkRecord | undefined>,
    );
    if (!existing) {
      await done;
      return false;
    }
    store.delete(id);
    await done;
    return true;
  }

  async clearBookmarks(): Promise<void> {
    const db = await this.getDb();
    if (!db) {
      this.memBookmarks.clear();
      return;
    }
    const tx = db.transaction(BOOKMARKS_STORE_NAME, 'readwrite');
    const done = transactionDone(tx);
    tx.objectStore(BOOKMARKS_STORE_NAME).clear();
    await done;
  }

  async countBookmarks(options: { includeDeleted?: boolean } = {}): Promise<number> {
    const includeDeleted = options.includeDeleted === true;
    const db = await this.getDb();
    if (!db) {
      if (includeDeleted) return this.memBookmarks.size;
      let count = 0;
      for (const item of this.memBookmarks.values()) {
        if (item.deletedAt === undefined) count++;
      }
      return count;
    }
    if (includeDeleted) {
      const tx = db.transaction(BOOKMARKS_STORE_NAME, 'readonly');
      return requestToPromise(tx.objectStore(BOOKMARKS_STORE_NAME).count());
    }
    const all = await this.getAllBookmarks({ includeDeleted: false });
    return all.length;
  }

  async getAllBookmarks(options: { includeDeleted?: boolean } = {}): Promise<BookmarkRecord[]> {
    const includeDeleted = options.includeDeleted === true;
    const db = await this.getDb();
    let rows: BookmarkRecord[];
    if (!db) {
      rows = Array.from(this.memBookmarks.values(), (item) => cloneRecord(item));
    } else {
      const tx = db.transaction(BOOKMARKS_STORE_NAME, 'readonly');
      const raw = await requestToPromise(
        tx.objectStore(BOOKMARKS_STORE_NAME).getAll() as IDBRequest<BookmarkRecord[]>,
      );
      rows = raw.map((item) => cloneRecord(item));
    }
    if (!includeDeleted) {
      rows = rows.filter((item) => item.deletedAt === undefined);
    }
    rows.sort(compareBookmarkRecencyDesc);
    return rows;
  }

  async queryBookmarksByIndex(query: BookmarkIndexQuery = {}): Promise<BookmarkPageResult> {
    const indexName: BookmarkIndexName = query.index ?? 'bookmarkedAt';
    const direction: SortDirection = query.direction ?? 'desc';
    const offset = Math.max(0, Math.floor(query.offset ?? 0));
    const limit = Math.max(0, Math.floor(query.limit ?? 50));
    const includeDeleted = query.includeDeleted === true;

    const db = await this.getDb();
    if (!db) {
      return this.queryMemoryBookmarks(indexName, direction, offset, limit, includeDeleted, query);
    }

    return this.queryIdbBookmarks(db, indexName, direction, offset, limit, includeDeleted, query);
  }

  private queryMemoryBookmarks(
    indexName: BookmarkIndexName,
    direction: SortDirection,
    offset: number,
    limit: number,
    includeDeleted: boolean,
    query: BookmarkIndexQuery,
  ): BookmarkPageResult {
    const filtered: BookmarkRecord[] = [];
    for (const record of this.memBookmarks.values()) {
      if (!includeDeleted && record.deletedAt !== undefined) continue;
      const keyVal = getBookmarkIndexValue(record, indexName);
      if (!matchesBounds(keyVal, query)) continue;
      filtered.push(record);
    }

    filtered.sort((a, b) => {
      const cmp = compareIndexValue(
        getBookmarkIndexValue(a, indexName),
        getBookmarkIndexValue(b, indexName),
      );
      if (cmp !== 0) return direction === 'asc' ? cmp : -cmp;
      return compareBookmarkRecencyDesc(a, b);
    });

    const total = filtered.length;
    const items = filtered.slice(offset, offset + limit).map((item) => cloneRecord(item));
    return {
      items,
      total,
      hasMore: offset + items.length < total,
      offset,
      limit,
    };
  }

  private queryIdbBookmarks(
    db: IDBDatabase,
    indexName: BookmarkIndexName,
    direction: SortDirection,
    offset: number,
    limit: number,
    includeDeleted: boolean,
    query: BookmarkIndexQuery,
  ): Promise<BookmarkPageResult> {
    return new Promise<BookmarkPageResult>((resolve, reject) => {
      const tx = db.transaction(BOOKMARKS_STORE_NAME, 'readonly');
      const index = tx.objectStore(BOOKMARKS_STORE_NAME).index(indexName);
      const range = buildKeyRange(query);
      const cursorDirection: IDBCursorDirection = direction === 'asc' ? 'next' : 'prev';

      const collected: BookmarkRecord[] = [];
      let total = 0;

      const req = index.openCursor(range, cursorDirection);
      req.addEventListener('success', () => {
        const cursor = req.result;
        if (!cursor) {
          resolve({
            items: collected,
            total,
            hasMore: offset + collected.length < total,
            offset,
            limit,
          });
          return;
        }
        const value = cursor.value as BookmarkRecord;
        const keyVal = getBookmarkIndexValue(value, indexName);
        if ((includeDeleted || value.deletedAt === undefined) && matchesBounds(keyVal, query)) {
          if (total >= offset && collected.length < limit) {
            collected.push(cloneRecord(value));
          }
          total++;
        }
        cursor.continue();
      });
      req.addEventListener(
        'error',
        () => {
          reject(req.error ?? new Error('IndexedDB cursor query failed'));
        },
        { once: true },
      );
    });
  }

  /**
   * 软上限淘汰（LRU / 最旧收藏优先淘汰）。
   * 保留最近 `maxCount` 条记录，返回被淘汰条数。
   */
  async pruneBookmarks(maxCount: number = this.maxBookmarks): Promise<number> {
    const cap = Math.max(0, Math.floor(maxCount));
    const db = await this.getDb();

    if (!db) {
      if (this.memBookmarks.size <= cap) return 0;
      const ordered = Array.from(this.memBookmarks.values()).toSorted(compareBookmarkRecencyDesc);
      const victims = ordered.slice(cap);
      for (const victim of victims) {
        this.memBookmarks.delete(victim.tweetId);
      }
      return victims.length;
    }

    const total = await this.countBookmarks({ includeDeleted: true });
    if (total <= cap) return 0;

    const excess = total - cap;
    const tx = db.transaction(BOOKMARKS_STORE_NAME, 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore(BOOKMARKS_STORE_NAME);
    const index = store.index('bookmarkedAt');

    const evicted = await new Promise<number>((resolve, reject) => {
      let deleted = 0;
      const req = index.openCursor(undefined, 'next');
      req.addEventListener('success', () => {
        const cursor = req.result;
        if (!cursor || deleted >= excess) {
          resolve(deleted);
          return;
        }
        cursor.delete();
        deleted++;
        cursor.continue();
      });
      req.addEventListener(
        'error',
        () => reject(req.error ?? new Error('IndexedDB prune cursor failed')),
        { once: true },
      );
    });

    await done;
    return evicted;
  }

  // ---------------------------------------------------------------------------
  // KV Snapshots ObjectStore
  // ---------------------------------------------------------------------------

  async getSnapshot<T = unknown>(
    key: string,
    options: { now?: number; includeExpired?: boolean } = {},
  ): Promise<KvSnapshotRecord<T> | undefined> {
    const id = key.trim();
    if (!id) return undefined;
    const now = options.now ?? Date.now();
    const includeExpired = options.includeExpired === true;

    const db = await this.getDb();
    let record: KvSnapshotRecord | undefined;
    if (!db) {
      const hit = this.memSnapshots.get(id);
      record = hit ? cloneRecord(hit) : undefined;
    } else {
      const tx = db.transaction(KV_SNAPSHOTS_STORE_NAME, 'readonly');
      const raw = await requestToPromise(
        tx.objectStore(KV_SNAPSHOTS_STORE_NAME).get(id) as IDBRequest<KvSnapshotRecord | undefined>,
      );
      record = raw ? cloneRecord(raw) : undefined;
    }

    if (!record) return undefined;
    if (!includeExpired && record.expiresAt !== undefined && record.expiresAt <= now) {
      return undefined;
    }
    return record as KvSnapshotRecord<T>;
  }

  async putSnapshot<T = unknown>(
    record: Omit<KvSnapshotRecord<T>, 'updatedAt'> & { updatedAt?: number },
    options: { enforceCap?: boolean; maxKvSnapshots?: number; now?: number } = {},
  ): Promise<KvSnapshotRecord<T>> {
    const now = options.now ?? Date.now();
    const normalized: KvSnapshotRecord<T> = cloneRecord({
      ...record,
      key: record.key.trim(),
      namespace: record.namespace.trim() || 'default',
      updatedAt: record.updatedAt ?? now,
    });
    if (!normalized.key) {
      throw new Error('kvSnapshots key must not be empty');
    }

    const db = await this.getDb();
    if (!db) {
      this.memSnapshots.set(normalized.key, normalized);
    } else {
      const tx = db.transaction(KV_SNAPSHOTS_STORE_NAME, 'readwrite');
      const done = transactionDone(tx);
      tx.objectStore(KV_SNAPSHOTS_STORE_NAME).put(normalized);
      await done;
    }

    if (options.enforceCap !== false) {
      await this.pruneSnapshots(options.maxKvSnapshots ?? this.maxKvSnapshots, now);
    }
    return cloneRecord(normalized);
  }

  async putSnapshots(
    records: readonly (Omit<KvSnapshotRecord, 'updatedAt'> & { updatedAt?: number })[],
    options: { enforceCap?: boolean; maxKvSnapshots?: number; now?: number } = {},
  ): Promise<number> {
    if (records.length === 0) return 0;
    const now = options.now ?? Date.now();
    const normalized: KvSnapshotRecord[] = [];
    for (const item of records) {
      const key = item.key.trim();
      if (!key) continue;
      normalized.push(
        cloneRecord({
          ...item,
          key,
          namespace: item.namespace.trim() || 'default',
          updatedAt: item.updatedAt ?? now,
        }),
      );
    }
    if (normalized.length === 0) return 0;

    const db = await this.getDb();
    if (!db) {
      for (const item of normalized) {
        this.memSnapshots.set(item.key, item);
      }
    } else {
      const tx = db.transaction(KV_SNAPSHOTS_STORE_NAME, 'readwrite');
      const done = transactionDone(tx);
      const store = tx.objectStore(KV_SNAPSHOTS_STORE_NAME);
      for (const item of normalized) {
        store.put(item);
      }
      await done;
    }

    if (options.enforceCap !== false) {
      await this.pruneSnapshots(options.maxKvSnapshots ?? this.maxKvSnapshots, now);
    }
    return normalized.length;
  }

  async deleteSnapshot(key: string): Promise<boolean> {
    const id = key.trim();
    if (!id) return false;
    const db = await this.getDb();
    if (!db) {
      return this.memSnapshots.delete(id);
    }
    const tx = db.transaction(KV_SNAPSHOTS_STORE_NAME, 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore(KV_SNAPSHOTS_STORE_NAME);
    const existing = await requestToPromise(
      store.get(id) as IDBRequest<KvSnapshotRecord | undefined>,
    );
    if (!existing) {
      await done;
      return false;
    }
    store.delete(id);
    await done;
    return true;
  }

  async listSnapshots(options: SnapshotQueryOptions = {}): Promise<KvSnapshotRecord[]> {
    const now = options.now ?? Date.now();
    const includeExpired = options.includeExpired === true;
    const direction: SortDirection = options.direction ?? 'desc';
    const offset = Math.max(0, Math.floor(options.offset ?? 0));
    const limit = Math.max(0, Math.floor(options.limit ?? 100));

    const db = await this.getDb();
    let rows: KvSnapshotRecord[];
    if (!db) {
      rows = Array.from(this.memSnapshots.values(), (item) => cloneRecord(item));
    } else {
      const tx = db.transaction(KV_SNAPSHOTS_STORE_NAME, 'readonly');
      const store = tx.objectStore(KV_SNAPSHOTS_STORE_NAME);
      if (options.namespace !== undefined) {
        const range =
          typeof IDBKeyRange !== 'undefined' ? IDBKeyRange.only(options.namespace) : undefined;
        const raw = await requestToPromise(
          store.index('namespace').getAll(range) as IDBRequest<KvSnapshotRecord[]>,
        );
        rows = raw.map((item) => cloneRecord(item));
      } else {
        const raw = await requestToPromise(store.getAll() as IDBRequest<KvSnapshotRecord[]>);
        rows = raw.map((item) => cloneRecord(item));
      }
    }

    if (options.namespace !== undefined) {
      rows = rows.filter((item) => item.namespace === options.namespace);
    }
    if (!includeExpired) {
      rows = rows.filter((item) => item.expiresAt === undefined || item.expiresAt > now);
    }
    rows.sort((a, b) => {
      const cmp = a.updatedAt - b.updatedAt;
      if (cmp !== 0) return direction === 'asc' ? cmp : -cmp;
      return a.key.localeCompare(b.key);
    });
    return rows.slice(offset, offset + limit);
  }

  async clearSnapshots(namespace?: string): Promise<number> {
    const db = await this.getDb();
    if (namespace === undefined) {
      if (!db) {
        const count = this.memSnapshots.size;
        this.memSnapshots.clear();
        return count;
      }
      const tx = db.transaction(KV_SNAPSHOTS_STORE_NAME, 'readwrite');
      const done = transactionDone(tx);
      const store = tx.objectStore(KV_SNAPSHOTS_STORE_NAME);
      const count = await requestToPromise(store.count());
      store.clear();
      await done;
      return count;
    }

    if (!db) {
      let removed = 0;
      for (const [key, value] of this.memSnapshots.entries()) {
        if (value.namespace === namespace) {
          this.memSnapshots.delete(key);
          removed++;
        }
      }
      return removed;
    }

    const targets = await this.listSnapshots({
      namespace,
      includeExpired: true,
      limit: Number.MAX_SAFE_INTEGER,
    });
    if (targets.length === 0) return 0;
    const tx = db.transaction(KV_SNAPSHOTS_STORE_NAME, 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore(KV_SNAPSHOTS_STORE_NAME);
    for (const item of targets) {
      store.delete(item.key);
    }
    await done;
    return targets.length;
  }

  async pruneSnapshots(
    maxCount: number = this.maxKvSnapshots,
    now: number = Date.now(),
  ): Promise<number> {
    const cap = Math.max(0, Math.floor(maxCount));
    const all = await this.listSnapshots({
      includeExpired: true,
      direction: 'desc',
      limit: Number.MAX_SAFE_INTEGER,
    });

    const victimKeys: string[] = [];
    const active: KvSnapshotRecord[] = [];
    for (const item of all) {
      if (item.expiresAt !== undefined && item.expiresAt <= now) {
        victimKeys.push(item.key);
      } else {
        active.push(item);
      }
    }
    if (active.length > cap) {
      for (const item of active.slice(cap)) {
        victimKeys.push(item.key);
      }
    }
    if (victimKeys.length === 0) return 0;

    const db = await this.getDb();
    if (!db) {
      for (const key of victimKeys) {
        this.memSnapshots.delete(key);
      }
      return victimKeys.length;
    }

    const tx = db.transaction(KV_SNAPSHOTS_STORE_NAME, 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore(KV_SNAPSHOTS_STORE_NAME);
    for (const key of victimKeys) {
      store.delete(key);
    }
    await done;
    return victimKeys.length;
  }

  async clearAll(): Promise<void> {
    await this.clearBookmarks();
    await this.clearSnapshots();
  }
}

let defaultIdb: FeedSieveIdb | null = null;

export function getDefaultFeedSieveIdb(): FeedSieveIdb {
  if (!defaultIdb) {
    defaultIdb = new FeedSieveIdb();
  }
  return defaultIdb;
}

export function resetDefaultFeedSieveIdbForTests(): void {
  defaultIdb?.close();
  defaultIdb = null;
}
