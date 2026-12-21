/**
 * 扩展侧安全分权 Local Bridge 管理器（零新增权限，严格回环 `127.0.0.1` + 离线导出回退）。
 *
 * 安全红线：
 * 1. 默认全部关闭（`enabled: false`, `scopes: []`, `draftBridgeEnabled: false`）；
 * 2. 显式开启后仅生成本地加密随机 6 位配对码（`pairCode`）与 32 字节十六进制 `token`，
 *    持久化至 `localBridgeConfigV1`；**永不读取、永不传输任何 `ct0` / Cookie / X 登录凭证**；
 * 3. 5 个只读 Scope（`hot` / `bookmarks` / `profile` / `crm` / `studio`）严格独立勾选，
 *    快照构造与推送前双重裁剪，未勾选域绝不读取、绝不包含在载荷内；
 * 4. 不修改 `wxt.config.ts` 新增任何权限：若本机守护未启动或回环请求受限，优雅降级并引导
 *    使用一键离线导出 Vault JSON / Obsidian Markdown。
 */
import type { BookmarkRecord } from '../bookmarks/bookmark-store';
import {
  buildObsidianFilename,
  renderObsidianBookmarkNote,
  type RenderObsidianOptions,
} from '../bookmarks/markdown-export';
import { enqueueStorageWrite } from '../platform/storage-mutex';

export const LOCAL_BRIDGE_HOST = '127.0.0.1';
export const LOCAL_BRIDGE_DEFAULT_PORT = 41973;
export const LOCAL_BRIDGE_MIN_PORT = 1024;
export const LOCAL_BRIDGE_MAX_PORT = 65535;
export const LOCAL_BRIDGE_CONFIG_KEY = 'localBridgeConfigV1';

export const LOCAL_BRIDGE_SCOPES = ['hot', 'bookmarks', 'profile', 'crm', 'studio'] as const;
export type LocalBridgeScope = (typeof LOCAL_BRIDGE_SCOPES)[number];

const SCOPE_SET: ReadonlySet<string> = new Set(LOCAL_BRIDGE_SCOPES);
const PAIR_CODE_RE = /^\d{6}$/;
const TOKEN_RE = /^[0-9a-f]{64}$/i;
const BRIDGE_TIMEOUT_MS = 8_000;

/** 深度净化时强制剔除的敏感凭证键名（纵深防御，确保任何登录态都绝不外泄）。 */
const FORBIDDEN_CREDENTIAL_KEYS: ReadonlySet<string> = new Set([
  'ct0',
  'cookie',
  'cookies',
  'auth_token',
  'authtoken',
  'authorization',
  'x-csrf-token',
  'csrftoken',
  'csrf_token',
  'sessiontoken',
  'session_token',
]);

export interface LocalBridgeStorageArea {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export interface LocalBridgeConfig {
  version: 1;
  enabled: boolean;
  port: number;
  scopes: LocalBridgeScope[];
  draftBridgeEnabled: boolean;
  pairCode: string | null;
  token: string | null;
  pairedAt: number | null;
  lastSyncAt: number | null;
}

export const DEFAULT_LOCAL_BRIDGE_CONFIG: LocalBridgeConfig = {
  version: 1,
  enabled: false,
  port: LOCAL_BRIDGE_DEFAULT_PORT,
  scopes: [],
  draftBridgeEnabled: false,
  pairCode: null,
  token: null,
  pairedAt: null,
  lastSyncAt: null,
};

export interface BridgeSnapshotSources {
  hot?: unknown;
  bookmarks?: readonly BookmarkRecord[];
  profile?: unknown;
  crm?: unknown;
  studio?: unknown;
}

export interface BridgeSnapshotLoaders {
  hot?: () => unknown;
  bookmarks?: () => Promise<readonly BookmarkRecord[]> | readonly BookmarkRecord[];
  profile?: () => unknown;
  crm?: () => unknown;
  studio?: () => unknown;
}

export interface BridgeSnapshotPayload {
  schemaVersion: 1;
  generatedAt: number;
  scopes: LocalBridgeScope[];
  hot?: unknown;
  bookmarks?: BookmarkRecord[];
  profile?: unknown;
  crm?: unknown;
  studio?: unknown;
}

export type BridgeErrorCode =
  | 'disabled'
  | 'no_scopes'
  | 'missing_credentials'
  | 'unreachable'
  | 'unauthorized'
  | 'forbidden'
  | 'http_error';

export interface BridgeCallResult {
  ok: boolean;
  code?: BridgeErrorCode;
  status?: number;
  message?: string;
  offlineFallbackRecommended?: boolean;
  syncedScopes?: LocalBridgeScope[];
  syncedAt?: number;
}

export interface OfflineVaultExport {
  filename: string;
  json: string;
  payload: BridgeSnapshotPayload;
}

export interface OfflineObsidianExport {
  filename: string;
  markdown: string;
  files: Array<{ filename: string; tweetId: string; markdown: string }>;
  count: number;
}

export type RandomValuesFn = <T extends ArrayBufferView<ArrayBuffer>>(array: T) => T;

export interface LocalBridgeClientDeps {
  storage?: LocalBridgeStorageArea;
  fetchImpl?: typeof fetch;
  now?: () => number;
  getRandomValues?: RandomValuesFn;
}

function getDefaultStorage(): LocalBridgeStorageArea {
  return {
    get: (key) => browser.storage.local.get(key),
    set: (items) => browser.storage.local.set(items),
  };
}

function fillRandomBytes<T extends ArrayBufferView<ArrayBuffer>>(
  array: T,
  custom?: RandomValuesFn,
): T {
  if (custom) return custom(array);
  return crypto.getRandomValues(array);
}

/** 生成密码学安全的 6 位数字配对码（拒绝采样消除取模偏差，绝不用 Math.random）。 */
export function generatePairCode(getRandomValues?: RandomValuesFn): string {
  const range = 1_000_000;
  const maxUnbiased = Math.floor(0x1_0000_0000 / range) * range;
  const buf = new Uint32Array(1);
  for (;;) {
    fillRandomBytes(buf, getRandomValues);
    const val = buf[0]!;
    if (val < maxUnbiased) {
      return String(val % range).padStart(6, '0');
    }
  }
}

/** 生成 32 字节（256 bit）高熵十六进制 Bearer Token（64 位小写 hex）。 */
export function generateBridgeToken(getRandomValues?: RandomValuesFn): string {
  const bytes = new Uint8Array(32);
  fillRandomBytes(bytes, getRandomValues);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

export function isValidPairCode(value: unknown): value is string {
  return typeof value === 'string' && PAIR_CODE_RE.test(value);
}

export function isValidBridgeToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_RE.test(value);
}

export function isLocalBridgeScope(value: unknown): value is LocalBridgeScope {
  return typeof value === 'string' && SCOPE_SET.has(value);
}

export function normalizeBridgePort(raw: unknown): number {
  const n =
    typeof raw === 'string' ? Number(raw.trim()) : typeof raw === 'number' ? raw : Number.NaN;
  if (!Number.isInteger(n) || n < LOCAL_BRIDGE_MIN_PORT || n > LOCAL_BRIDGE_MAX_PORT) {
    return LOCAL_BRIDGE_DEFAULT_PORT;
  }
  return n;
}

export function normalizeBridgeScopes(raw: unknown): LocalBridgeScope[] {
  if (!Array.isArray(raw)) return [];
  const chosen = new Set<LocalBridgeScope>();
  for (const item of raw) {
    if (isLocalBridgeScope(item)) chosen.add(item);
  }
  return LOCAL_BRIDGE_SCOPES.filter((scope) => chosen.has(scope));
}

/** 严格构造回环地址，绝不拼装非 `127.0.0.1` 主机。 */
export function buildLoopbackBridgeUrl(port: number, path: `/v1/${string}`): string {
  const safePort = normalizeBridgePort(port);
  return `http://${LOCAL_BRIDGE_HOST}:${safePort}${path}`;
}

function normalizeStoredConfig(raw: unknown): LocalBridgeConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_LOCAL_BRIDGE_CONFIG, scopes: [] };
  }
  const obj = raw as Record<string, unknown>;
  const enabled = obj.enabled === true;
  const pairCode = isValidPairCode(obj.pairCode) ? obj.pairCode : null;
  const token = isValidBridgeToken(obj.token) ? obj.token.toLowerCase() : null;
  const pairedAt =
    typeof obj.pairedAt === 'number' && Number.isFinite(obj.pairedAt) ? obj.pairedAt : null;
  const lastSyncAt =
    typeof obj.lastSyncAt === 'number' && Number.isFinite(obj.lastSyncAt) ? obj.lastSyncAt : null;

  return {
    version: 1,
    enabled,
    port: normalizeBridgePort(obj.port),
    scopes: normalizeBridgeScopes(obj.scopes),
    draftBridgeEnabled: obj.draftBridgeEnabled === true,
    pairCode,
    token,
    pairedAt,
    lastSyncAt,
  };
}

export async function getLocalBridgeConfig(
  deps: Pick<LocalBridgeClientDeps, 'storage'> = {},
): Promise<LocalBridgeConfig> {
  const storage = deps.storage ?? getDefaultStorage();
  const data = await storage.get(LOCAL_BRIDGE_CONFIG_KEY);
  return normalizeStoredConfig(data[LOCAL_BRIDGE_CONFIG_KEY]);
}

async function applyLocalBridgeConfigPatch(
  patch: Partial<Omit<LocalBridgeConfig, 'version'>>,
  deps: Pick<LocalBridgeClientDeps, 'storage' | 'getRandomValues'> = {},
): Promise<LocalBridgeConfig> {
  const storage = deps.storage ?? getDefaultStorage();
  const current = await getLocalBridgeConfig({ storage });
  const nextEnabled = patch.enabled ?? current.enabled;

  let nextPairCode =
    patch.pairCode !== undefined
      ? isValidPairCode(patch.pairCode)
        ? patch.pairCode
        : null
      : current.pairCode;
  let nextToken =
    patch.token !== undefined
      ? isValidBridgeToken(patch.token)
        ? patch.token.toLowerCase()
        : null
      : current.token;

  // 显式开启时自动签发加密随机 6 位配对码与 32-byte hex Token
  if (nextEnabled) {
    if (!nextPairCode) nextPairCode = generatePairCode(deps.getRandomValues);
    if (!nextToken) nextToken = generateBridgeToken(deps.getRandomValues);
  }

  const next: LocalBridgeConfig = {
    version: 1,
    enabled: nextEnabled,
    port: patch.port !== undefined ? normalizeBridgePort(patch.port) : current.port,
    scopes: patch.scopes !== undefined ? normalizeBridgeScopes(patch.scopes) : current.scopes,
    draftBridgeEnabled: patch.draftBridgeEnabled ?? current.draftBridgeEnabled,
    pairCode: nextPairCode,
    token: nextToken,
    pairedAt: patch.pairedAt !== undefined ? patch.pairedAt : current.pairedAt,
    lastSyncAt: patch.lastSyncAt !== undefined ? patch.lastSyncAt : current.lastSyncAt,
  };

  await storage.set({ [LOCAL_BRIDGE_CONFIG_KEY]: next });
  return next;
}

export async function setLocalBridgeConfig(
  patch: Partial<Omit<LocalBridgeConfig, 'version'>>,
  deps: Pick<LocalBridgeClientDeps, 'storage' | 'getRandomValues'> = {},
): Promise<LocalBridgeConfig> {
  return enqueueStorageWrite(() => applyLocalBridgeConfigPatch(patch, deps));
}

export async function rotateLocalBridgeCredentials(
  deps: Pick<LocalBridgeClientDeps, 'storage' | 'getRandomValues'> = {},
): Promise<LocalBridgeConfig> {
  return enqueueStorageWrite(() =>
    applyLocalBridgeConfigPatch(
      {
        pairCode: generatePairCode(deps.getRandomValues),
        token: generateBridgeToken(deps.getRandomValues),
        pairedAt: null,
      },
      deps,
    ),
  );
}

export async function setLocalBridgeScope(
  scope: LocalBridgeScope,
  checked: boolean,
  deps: Pick<LocalBridgeClientDeps, 'storage'> = {},
): Promise<LocalBridgeConfig> {
  return enqueueStorageWrite(async () => {
    const current = await getLocalBridgeConfig(deps);
    const nextSet = new Set(current.scopes);
    if (checked) nextSet.add(scope);
    else nextSet.delete(scope);
    return applyLocalBridgeConfigPatch({ scopes: [...nextSet] }, deps);
  });
}

export function subscribeLocalBridgeConfig(
  listener: (config: LocalBridgeConfig) => void,
): () => void {
  const handler = (changes: Record<string, { newValue?: unknown }>, area: string): void => {
    if (area !== 'local' || !(LOCAL_BRIDGE_CONFIG_KEY in changes)) return;
    listener(normalizeStoredConfig(changes[LOCAL_BRIDGE_CONFIG_KEY]?.newValue));
  };
  browser.storage.onChanged.addListener(handler);
  return () => browser.storage.onChanged.removeListener(handler);
}

/** 深度剔除任何可能的敏感凭证键，防止登录态意外混入快照。 */
function stripForbiddenSecrets(value: unknown, depth = 0): unknown {
  if (depth > 12 || value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripForbiddenSecrets(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_CREDENTIAL_KEYS.has(key.toLowerCase())) continue;
    out[key] = stripForbiddenSecrets(val, depth + 1);
  }
  return out;
}

/** 将 CRM 原始数据统一归一化为 Local Bridge 协议的数组形态（BridgeCrmItem[]）。 */
function normalizeCrmPayload(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object') {
    const obj = raw as { notes?: unknown; tags?: unknown };
    if (obj.notes && typeof obj.notes === 'object' && !Array.isArray(obj.notes)) {
      const tagMap =
        obj.tags && typeof obj.tags === 'object' && !Array.isArray(obj.tags)
          ? (obj.tags as Record<string, { label?: unknown }>)
          : {};
      const items: Record<string, unknown>[] = [];
      for (const entry of Object.values(obj.notes as Record<string, unknown>)) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
        const note = entry as Record<string, unknown>;
        if (typeof note.deletedAt === 'number') continue;
        if (typeof note.handle !== 'string' || !note.handle.trim()) continue;
        const tagLabels = Array.isArray(note.tagIds)
          ? note.tagIds
              .map((id) => (typeof id === 'string' ? tagMap[id]?.label : undefined))
              .filter((label): label is string => typeof label === 'string' && label.length > 0)
          : [];
        const parts: string[] = [];
        if (typeof note.alias === 'string' && note.alias.trim()) parts.push(note.alias.trim());
        if (typeof note.note === 'string' && note.note.trim()) parts.push(note.note.trim());
        items.push({
          handle: note.handle.trim().toLowerCase(),
          ...(typeof note.displayName === 'string' ? { displayName: note.displayName } : {}),
          ...(parts.length > 0 ? { note: parts.join(' — ') } : {}),
          ...(tagLabels.length > 0 ? { tags: tagLabels } : {}),
          ...(typeof note.updatedAt === 'number' ? { updatedAt: note.updatedAt } : {}),
        });
      }
      return items;
    }
  }
  return [];
}

/** 将 Studio 原始数据归一化为 Local Bridge 协议要求的 `{ funnel: [...] }` 形态。 */
function normalizeStudioPayload(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.funnel)) return obj;
    return { ...obj, funnel: [] };
  }
  return { funnel: [] };
}

/**
 * 严格按用户已勾选的 Scope 构造裁剪后快照：
 * 未勾选域绝不写入载荷键，并深度剥离任何敏感凭证字段。
 */
export function buildScopedSnapshot(
  scopes: readonly LocalBridgeScope[],
  sources: BridgeSnapshotSources,
  now: number = Date.now(),
): BridgeSnapshotPayload {
  const allowed = normalizeBridgeScopes(scopes);
  const payload: BridgeSnapshotPayload = {
    schemaVersion: 1,
    generatedAt: now,
    scopes: allowed,
  };

  for (const scope of allowed) {
    if (scope === 'bookmarks') {
      const records = Array.isArray(sources.bookmarks)
        ? sources.bookmarks.filter((item) => item.deletedAt === undefined)
        : [];
      payload.bookmarks = stripForbiddenSecrets(records) as BookmarkRecord[];
    } else if (scope === 'hot') {
      payload.hot = stripForbiddenSecrets(sources.hot ?? []);
    } else if (scope === 'profile') {
      payload.profile = stripForbiddenSecrets(sources.profile ?? []);
    } else if (scope === 'crm') {
      payload.crm = stripForbiddenSecrets(normalizeCrmPayload(sources.crm));
    } else if (scope === 'studio') {
      payload.studio = stripForbiddenSecrets(normalizeStudioPayload(sources.studio));
    }
  }

  return payload;
}

/**
 * 按需采集：只调用用户已勾选 Scope 对应的本地加载器，未勾选域连读取都不会发生。
 */
export async function collectScopedSnapshot(
  scopes: readonly LocalBridgeScope[],
  loaders: BridgeSnapshotLoaders,
  now: number = Date.now(),
): Promise<BridgeSnapshotPayload> {
  const allowed = normalizeBridgeScopes(scopes);
  const sources: BridgeSnapshotSources = {};

  await Promise.all(
    allowed.map(async (scope) => {
      if (scope === 'hot' && loaders.hot) {
        sources.hot = await loaders.hot();
      } else if (scope === 'bookmarks' && loaders.bookmarks) {
        sources.bookmarks = await loaders.bookmarks();
      } else if (scope === 'profile' && loaders.profile) {
        sources.profile = await loaders.profile();
      } else if (scope === 'crm' && loaders.crm) {
        sources.crm = await loaders.crm();
      } else if (scope === 'studio' && loaders.studio) {
        sources.studio = await loaders.studio();
      }
    }),
  );

  return buildScopedSnapshot(allowed, sources, now);
}

/** 检查本机回环 Bridge 健康状态（GET /v1/health）。 */
export async function checkBridgeHealth(
  config: Pick<LocalBridgeConfig, 'port'>,
  deps: Pick<LocalBridgeClientDeps, 'fetchImpl'> = {},
): Promise<{ ok: boolean; version?: string; error?: string }> {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  try {
    const res = await fetchImpl(buildLoopbackBridgeUrl(config.port, '/v1/health'), {
      method: 'GET',
      credentials: 'omit',
      signal: AbortSignal.timeout(BRIDGE_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, error: `http_${res.status}` };
    const body = (await res.json().catch(() => ({}))) as { version?: unknown };
    return {
      ok: true,
      ...(typeof body.version === 'string' ? { version: body.version } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'unreachable',
    };
  }
}

/**
 * 与本机回环 Bridge 完成安全分权配对握手（POST http://127.0.0.1:{port}/v1/pair）。
 * 仅发送 `pairCode`、`token` 与已授权 `scopes`，绝不附带任何 Cookie 或 X 凭证。
 */
export async function pairLocalBridge(
  config: LocalBridgeConfig,
  deps: Pick<LocalBridgeClientDeps, 'fetchImpl' | 'storage' | 'now'> = {},
): Promise<BridgeCallResult> {
  if (!config.enabled) {
    return {
      ok: false,
      code: 'disabled',
      message: 'Local Bridge is disabled',
      offlineFallbackRecommended: true,
    };
  }
  if (!isValidPairCode(config.pairCode) || !isValidBridgeToken(config.token)) {
    return {
      ok: false,
      code: 'missing_credentials',
      message: 'Pair code or token missing',
      offlineFallbackRecommended: true,
    };
  }

  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const now = deps.now ?? (() => Date.now());
  const scopes = normalizeBridgeScopes(config.scopes);

  try {
    const res = await fetchImpl(buildLoopbackBridgeUrl(config.port, '/v1/pair'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'omit',
      body: JSON.stringify({
        pairCode: config.pairCode,
        token: config.token,
        scopes,
        draftChannelEnabled: config.draftBridgeEnabled,
      }),
      signal: AbortSignal.timeout(BRIDGE_TIMEOUT_MS),
    });

    if (!res.ok) {
      return {
        ok: false,
        code: res.status === 401 ? 'unauthorized' : res.status === 403 ? 'forbidden' : 'http_error',
        status: res.status,
        message: `Pair rejected (HTTP ${res.status})`,
        offlineFallbackRecommended: true,
      };
    }

    const pairedAt = now();
    if (deps.storage) {
      await setLocalBridgeConfig({ pairedAt }, { storage: deps.storage });
    }
    return {
      ok: true,
      syncedScopes: scopes,
      syncedAt: pairedAt,
    };
  } catch (err) {
    return {
      ok: false,
      code: 'unreachable',
      message: err instanceof Error ? err.message : 'Local bridge unreachable',
      offlineFallbackRecommended: true,
    };
  }
}

/**
 * 将严格按 Scope 裁剪的快照推送至本机回环服务（POST http://127.0.0.1:{port}/v1/snapshot）。
 * 携带 `Authorization: Bearer <token>`，推送前再次按 `config.scopes` 裁剪防越界。
 */
export async function pushBridgeSnapshot(
  config: LocalBridgeConfig,
  snapshot: BridgeSnapshotPayload,
  deps: Pick<LocalBridgeClientDeps, 'fetchImpl' | 'storage' | 'now'> = {},
): Promise<BridgeCallResult> {
  if (!config.enabled) {
    return {
      ok: false,
      code: 'disabled',
      message: 'Local Bridge is disabled',
      offlineFallbackRecommended: true,
    };
  }
  const scopes = normalizeBridgeScopes(config.scopes);
  if (scopes.length === 0) {
    return {
      ok: false,
      code: 'no_scopes',
      message: 'No scopes selected',
      offlineFallbackRecommended: false,
    };
  }
  if (!isValidBridgeToken(config.token)) {
    return {
      ok: false,
      code: 'missing_credentials',
      message: 'Bridge token missing',
      offlineFallbackRecommended: true,
    };
  }

  // 二次防御性裁剪：绝不允许未勾选域混入发包体
  const pruned = buildScopedSnapshot(
    scopes,
    {
      hot: snapshot.hot,
      bookmarks: snapshot.bookmarks,
      profile: snapshot.profile,
      crm: snapshot.crm,
      studio: snapshot.studio,
    },
    snapshot.generatedAt,
  );

  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const now = deps.now ?? (() => Date.now());

  try {
    const res = await fetchImpl(buildLoopbackBridgeUrl(config.port, '/v1/snapshot'), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.token}`,
      },
      credentials: 'omit',
      body: JSON.stringify(pruned),
      signal: AbortSignal.timeout(BRIDGE_TIMEOUT_MS),
    });

    if (!res.ok) {
      return {
        ok: false,
        code: res.status === 401 ? 'unauthorized' : res.status === 403 ? 'forbidden' : 'http_error',
        status: res.status,
        message: `Snapshot push failed (HTTP ${res.status})`,
        offlineFallbackRecommended: true,
      };
    }

    const syncedAt = now();
    if (deps.storage) {
      await setLocalBridgeConfig({ lastSyncAt: syncedAt }, { storage: deps.storage });
    }
    return {
      ok: true,
      syncedScopes: scopes,
      syncedAt,
    };
  } catch (err) {
    return {
      ok: false,
      code: 'unreachable',
      message: err instanceof Error ? err.message : 'Local bridge unreachable',
      offlineFallbackRecommended: true,
    };
  }
}

function dateSlug(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** 零权限离线回退：导出严格按勾选 Scope 裁剪的 Vault JSON。 */
export function buildOfflineVaultExport(
  scopes: readonly LocalBridgeScope[],
  sources: BridgeSnapshotSources,
  now: number = Date.now(),
): OfflineVaultExport {
  const payload = buildScopedSnapshot(scopes, sources, now);
  return {
    filename: `feedsieve-vault-${dateSlug(now)}.json`,
    json: `${JSON.stringify(payload, null, 2)}\n`,
    payload,
  };
}

/** 零权限离线回退：将本地活体书签渲染为 Obsidian Markdown 导出包。 */
export function buildOfflineObsidianExport(
  bookmarks: readonly BookmarkRecord[],
  options: RenderObsidianOptions = {},
  now: number = Date.now(),
): OfflineObsidianExport {
  const active = bookmarks.filter((item) => item.deletedAt === undefined);
  const files = active.map((record) => ({
    filename: buildObsidianFilename(record),
    tweetId: record.tweetId,
    markdown: renderObsidianBookmarkNote(record, options),
  }));
  const combined = files.map((file) => file.markdown.trimEnd()).join('\n\n');
  return {
    filename: `feedsieve-bookmarks-${dateSlug(now)}.md`,
    markdown: combined ? `${combined}\n` : '',
    files,
    count: files.length,
  };
}
