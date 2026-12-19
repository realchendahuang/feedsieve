/**
 * Local Bridge 本地安全持久化层（零外部依赖）。
 *
 * 目录布局（默认 `~/.feedsieve`，支持 `--data-dir` / `FEEDSIEVE_DATA_DIR` 隔离）：
 * - `bridge-token.json` (`0600`)：配对 Bearer Token、已授权只读 Scope 与受控草稿通道状态
 * - `vault/<scope>.json` (`0600`)：按授权 Scope 隔离存放的本地只读快照（原子落盘）
 * - `drafts/queue.json` (`0600`)：待扩展拉取并交由人工在 X 编辑器审核发布的草稿队列
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  LOCAL_BRIDGE_PROTOCOL_VERSION,
  LOCAL_BRIDGE_SCOPES,
  isAllowedBridgeScope,
  normalizeScopes,
  validateBridgeToken,
  type BridgeDraftInput,
  type BridgeDraftItem,
  type BridgeScopeDataMap,
  type BridgeVaultScopeFile,
  type LocalBridgeScope,
} from '@feedsieve/shared';

export const CLI_VERSION = '0.6.1';

export interface BridgeAuthRecord {
  token: string;
  scopes: LocalBridgeScope[];
  draftChannelEnabled: boolean;
  pairedAt: number;
  protocolVersion: number;
}

export interface VaultScopeSummary {
  scope: LocalBridgeScope;
  authorized: boolean;
  exists: boolean;
  count: number;
  updatedAt?: number;
}

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
const LOCK_STALE_MS = 10_000;
const LOCK_WAIT_MS = 2_000;

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * 轻量跨进程文件锁（`O_EXCL`）：保护草稿队列读-改-写，避免并发写入丢更新。
 * 保持 `enqueueDraft` / `ackDraft` 同步签名向后兼容。
 */
function withFileLock<T>(targetPath: string, fn: () => T): T {
  const parentDir = path.dirname(targetPath);
  ensureSecureDir(parentDir);
  const lockPath = `${targetPath}.lock`;
  const deadline = Date.now() + LOCK_WAIT_MS;

  let acquired = false;
  while (!acquired) {
    try {
      const fd = fs.openSync(lockPath, 'wx', FILE_MODE);
      fs.writeSync(fd, `${process.pid}\n`);
      fs.closeSync(fd);
      acquired = true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST') throw error;
      try {
        const stat = fs.statSync(lockPath);
        if (Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
          fs.unlinkSync(lockPath);
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error(`Timed out waiting for lock: ${lockPath}`, { cause: error });
      }
      sleepSync(10);
    }
  }

  try {
    return fn();
  } finally {
    try {
      fs.unlinkSync(lockPath);
    } catch {
      // ignore cleanup error
    }
  }
}

export function resolveDataDir(explicitDir?: string): string {
  if (explicitDir && explicitDir.trim().length > 0) {
    return path.resolve(explicitDir.trim());
  }
  const fromEnv = process.env.FEEDSIEVE_DATA_DIR?.trim();
  if (fromEnv) {
    return path.resolve(fromEnv);
  }
  return path.join(os.homedir(), '.feedsieve');
}

export function getTokenFilePath(dataDir: string): string {
  return path.join(dataDir, 'bridge-token.json');
}

export function getVaultDirPath(dataDir: string): string {
  return path.join(dataDir, 'vault');
}

export function getVaultScopePath(dataDir: string, scope: LocalBridgeScope): string {
  if (!isAllowedBridgeScope(scope)) {
    throw new Error(`Invalid bridge scope: ${String(scope)}`);
  }
  return path.join(getVaultDirPath(dataDir), `${scope}.json`);
}

export function getDraftQueuePath(dataDir: string): string {
  return path.join(dataDir, 'drafts', 'queue.json');
}

export function generateSecureToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function generatePairCode(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
}

/** 常量时间字符串比对（通过固定长度 SHA-256 摘要规避长度泄漏与时序侧信道）。 */
export function timingSafeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function ensureSecureDir(dirPath: string): void {
  fs.mkdirSync(dirPath, { recursive: true, mode: DIR_MODE });
  try {
    fs.chmodSync(dirPath, DIR_MODE);
  } catch {
    // 非 POSIX 文件系统忽略 chmod 失败
  }
}

/** 原子写入敏感 JSON 文件并强制收敛权限为 `0600`。 */
export function writeJsonAtomicSecure(filePath: string, payload: unknown): void {
  const parentDir = path.dirname(filePath);
  ensureSecureDir(parentDir);

  const tmpName = `${path.basename(filePath)}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const tmpPath = path.join(parentDir, tmpName);
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;

  try {
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: FILE_MODE });
    try {
      fs.chmodSync(tmpPath, FILE_MODE);
    } catch {
      // ignore on non-POSIX
    }
    fs.renameSync(tmpPath, filePath);
    try {
      fs.chmodSync(filePath, FILE_MODE);
    } catch {
      // ignore on non-POSIX
    }
  } catch (error) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // ignore cleanup error
    }
    throw error;
  }
}

function readJsonSafe(filePath: string): unknown {
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw) as unknown;
}

export function readBridgeAuth(dataDir: string): BridgeAuthRecord | null {
  try {
    const parsed = readJsonSafe(getTokenFilePath(dataDir));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    if (!validateBridgeToken(obj.token)) return null;
    const scopes = normalizeScopes(obj.scopes);
    const pairedAt =
      typeof obj.pairedAt === 'number' && Number.isFinite(obj.pairedAt) ? obj.pairedAt : 0;
    const protocolVersion =
      typeof obj.protocolVersion === 'number' && Number.isFinite(obj.protocolVersion)
        ? obj.protocolVersion
        : LOCAL_BRIDGE_PROTOCOL_VERSION;
    return {
      token: obj.token,
      scopes,
      draftChannelEnabled: obj.draftChannelEnabled === true,
      pairedAt,
      protocolVersion,
    };
  } catch {
    return null;
  }
}

export function writeBridgeAuth(dataDir: string, auth: BridgeAuthRecord): BridgeAuthRecord {
  if (!validateBridgeToken(auth.token)) {
    throw new Error('Invalid bridge token format');
  }
  const normalized: BridgeAuthRecord = {
    token: auth.token,
    scopes: normalizeScopes(auth.scopes),
    draftChannelEnabled: auth.draftChannelEnabled,
    pairedAt: Number.isFinite(auth.pairedAt) ? auth.pairedAt : Date.now(),
    protocolVersion: LOCAL_BRIDGE_PROTOCOL_VERSION,
  };
  writeJsonAtomicSecure(getTokenFilePath(dataDir), normalized);
  return normalized;
}

export function writeVaultScope<S extends LocalBridgeScope>(
  dataDir: string,
  scope: S,
  data: BridgeScopeDataMap[S],
  updatedAt: number = Date.now(),
): BridgeVaultScopeFile<S> {
  const filePath = getVaultScopePath(dataDir, scope);
  const record: BridgeVaultScopeFile<S> = {
    scope,
    updatedAt,
    data,
  };
  writeJsonAtomicSecure(filePath, record);
  return record;
}

export function readVaultScope<S extends LocalBridgeScope>(
  dataDir: string,
  scope: S,
): BridgeVaultScopeFile<S> | null {
  try {
    const parsed = readJsonSafe(getVaultScopePath(dataDir, scope));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    if (obj.scope !== scope || obj.data === undefined) return null;
    const updatedAt =
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0;
    return {
      scope,
      updatedAt,
      data: obj.data as BridgeScopeDataMap[S],
    };
  } catch {
    return null;
  }
}

function countScopeItems<S extends LocalBridgeScope>(
  scope: S,
  data: BridgeScopeDataMap[S],
): number {
  if (scope === 'studio') {
    const studio = data as BridgeScopeDataMap['studio'];
    return Array.isArray(studio?.funnel) ? studio.funnel.length : 0;
  }
  if (Array.isArray(data)) {
    if (scope === 'bookmarks') {
      return (data as BridgeScopeDataMap['bookmarks']).filter(
        (item) => item.deletedAt === undefined,
      ).length;
    }
    return data.length;
  }
  return 0;
}

export function summarizeVault(
  dataDir: string,
  authorizedScopes: readonly LocalBridgeScope[],
): VaultScopeSummary[] {
  const allowedSet = new Set(authorizedScopes);
  return LOCAL_BRIDGE_SCOPES.map((scope) => {
    const file = readVaultScope(dataDir, scope);
    if (!file) {
      return {
        scope,
        authorized: allowedSet.has(scope),
        exists: false,
        count: 0,
      };
    }
    return {
      scope,
      authorized: allowedSet.has(scope),
      exists: true,
      count: countScopeItems(scope, file.data),
      updatedAt: file.updatedAt,
    };
  });
}

export function readDraftQueue(dataDir: string): BridgeDraftItem[] {
  try {
    const parsed = readJsonSafe(getDraftQueuePath(dataDir));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    const obj = parsed as Record<string, unknown>;
    if (!Array.isArray(obj.items)) return [];
    return obj.items.filter(
      (item): item is BridgeDraftItem =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as BridgeDraftItem).id === 'string' &&
        typeof (item as BridgeDraftItem).text === 'string' &&
        ((item as BridgeDraftItem).kind === 'post' || (item as BridgeDraftItem).kind === 'article'),
    );
  } catch {
    return [];
  }
}

export function enqueueDraft(
  dataDir: string,
  input: BridgeDraftInput,
  now: number = Date.now(),
): BridgeDraftItem {
  const queuePath = getDraftQueuePath(dataDir);
  return withFileLock(queuePath, () => {
    const existing = readDraftQueue(dataDir);
    const item: BridgeDraftItem = {
      id: `draft_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      kind: input.kind,
      ...(input.title !== undefined ? { title: input.title } : {}),
      text: input.text,
      createdAt: now,
      ...(input.source !== undefined ? { source: input.source } : {}),
    };
    writeJsonAtomicSecure(queuePath, { items: [...existing, item] });
    return item;
  });
}

export function ackDraft(dataDir: string, draftId: string): boolean {
  const cleanId = draftId.trim();
  if (!cleanId) return false;
  const queuePath = getDraftQueuePath(dataDir);
  return withFileLock(queuePath, () => {
    const existing = readDraftQueue(dataDir);
    const next = existing.filter((item) => item.id !== cleanId);
    if (next.length === existing.length) return false;
    writeJsonAtomicSecure(queuePath, { items: next });
    return true;
  });
}
