/**
 * FeedSieve Local Bridge 本机回环 HTTP 服务（零外部依赖，基于 `node:http`）。
 *
 * 安全防护矩阵：
 * - 强制仅绑定 `127.0.0.1`（拒绝任何非回环地址）；
 * - 强制校验 `Host` 请求头（防 DNS Rebinding）；
 * - 拒绝非浏览器扩展的跨站 `Origin`（防恶意网页 CSRF / 本地探测）；
 * - 写接口强制要求 `application/json`（阻止表单简单请求）；
 * - 所有数据与草稿路由均实施 Bearer Token 常量时间校验 + 严格读写分权隔离。
 */
import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  LOCAL_BRIDGE_DEFAULT_PORT,
  LOCAL_BRIDGE_HOST,
  LOCAL_BRIDGE_MAX_PAYLOAD_BYTES,
  LOCAL_BRIDGE_PROTOCOL_VERSION,
  LOCAL_BRIDGE_SCOPES,
  assertLoopbackAddress,
  findForbiddenBridgeKey,
  isAllowedBridgeScope,
  isLoopbackAddress,
  isValidLoopbackHostHeader,
  normalizeScopes,
  validateBridgePort,
  validateBridgeToken,
  validateDraftInput,
  validatePairCode,
  type BridgeHealthResponse,
  type BridgePairResponse,
  type BridgeScopeDataMap,
  type LocalBridgeScope,
} from '@feedsieve/shared';
import {
  CLI_VERSION,
  ackDraft,
  enqueueDraft,
  generatePairCode,
  generateSecureToken,
  readBridgeAuth,
  readDraftQueue,
  readVaultScope,
  resolveDataDir,
  timingSafeEqualString,
  writeBridgeAuth,
  writeVaultScope,
  type BridgeAuthRecord,
} from './storage';

export interface LocalBridgeServerOptions {
  host?: string;
  port?: number;
  dataDir?: string;
  /** 可选一次性 6 位配对码；设置后 `POST /v1/pair` 必须精确匹配且单次消费。 */
  expectedPairCode?: string;
  maxBodyBytes?: number;
}

export interface LocalBridgeServerHandle {
  server: Server;
  host: string;
  port: number;
  dataDir: string;
  url: string;
  /** 本次服务会话生效的一次性 6 位配对码（未显式传 expectedPairCode 时自动生成）。 */
  pairCode: string;
  close(): Promise<void>;
}

const MAX_PAIR_FAILURES = 5;
const PAIR_LOCKOUT_MS = 60_000;

class HttpBodyError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function isAllowedExtensionOrigin(origin: string): boolean {
  const lower = origin.trim().toLowerCase();
  return lower.startsWith('chrome-extension://') || lower.startsWith('moz-extension://');
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  allowedOrigin?: string,
): void {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
    headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers.Vary = 'Origin';
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

function extractBearerToken(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

function requireJsonContentType(req: IncomingMessage): boolean {
  const raw = req.headers['content-type'];
  if (typeof raw !== 'string') return false;
  const mime = raw.split(';')[0]?.trim().toLowerCase();
  return mime === 'application/json';
}

async function readJsonBody(
  req: IncomingMessage,
  maxBytes: number,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (err: HttpBodyError): void => {
      if (settled) return;
      settled = true;
      req.destroy();
      reject(err);
    };

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        fail(new HttpBodyError(413, 'payload_too_large'));
        return;
      }
      chunks.push(chunk);
    });

    req.on('error', () => {
      fail(new HttpBodyError(400, 'invalid_request_stream'));
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) {
        reject(new HttpBodyError(400, 'empty_body'));
        return;
      }
      try {
        const parsed = JSON.parse(text) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new HttpBodyError(400, 'json_object_required'));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new HttpBodyError(400, 'invalid_json'));
      }
    });
  });
}

function requireBearerAuth(
  req: IncomingMessage,
  dataDir: string,
): { ok: true; auth: BridgeAuthRecord } | { ok: false; status: number; error: string } {
  const auth = readBridgeAuth(dataDir);
  if (!auth) {
    return { ok: false, status: 401, error: 'bridge_not_paired' };
  }
  const token = extractBearerToken(req);
  if (!token || !timingSafeEqualString(token, auth.token)) {
    return { ok: false, status: 401, error: 'unauthorized' };
  }
  return { ok: true, auth };
}

function validateScopePayloadShape(scope: LocalBridgeScope, value: unknown): boolean {
  if (scope === 'studio') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const obj = value as Record<string, unknown>;
    return Array.isArray(obj.funnel);
  }
  return Array.isArray(value);
}

function parseStrictPairScopes(
  rawScopes: unknown,
): { ok: true; scopes: LocalBridgeScope[] } | { ok: false; invalid: string[] } {
  if (rawScopes === undefined) {
    return { ok: true, scopes: [] };
  }
  const items: unknown[] =
    typeof rawScopes === 'string'
      ? rawScopes
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : Array.isArray(rawScopes)
        ? rawScopes
        : ['<invalid>'];

  const invalid: string[] = [];
  for (const item of items) {
    if (typeof item !== 'string' || !isAllowedBridgeScope(item.trim().toLowerCase())) {
      invalid.push(String(item));
    }
  }
  if (invalid.length > 0) {
    return { ok: false, invalid };
  }
  return { ok: true, scopes: normalizeScopes(items) };
}

/**
 * 启动本机回环 Local Bridge HTTP 服务。
 * 若传入非回环 `host` 或非法端口，将在监听前同步抛出错误。
 */
export async function createLocalBridgeServer(
  options: LocalBridgeServerOptions = {},
): Promise<LocalBridgeServerHandle> {
  const host = options.host ?? LOCAL_BRIDGE_HOST;
  assertLoopbackAddress(host);
  if (host !== LOCAL_BRIDGE_HOST) {
    throw new Error(`Local Bridge binds strictly to ${LOCAL_BRIDGE_HOST}, got: ${host}`);
  }

  const requestedPort = validateBridgePort(options.port ?? LOCAL_BRIDGE_DEFAULT_PORT, {
    allowZero: true,
  });
  if (requestedPort === null) {
    throw new Error(`Invalid Local Bridge port: ${String(options.port)}`);
  }

  if (options.expectedPairCode !== undefined && !validatePairCode(options.expectedPairCode)) {
    throw new Error('expectedPairCode must be a 6-digit numeric string');
  }

  const dataDir = resolveDataDir(options.dataDir);
  const maxBodyBytes = options.maxBodyBytes ?? LOCAL_BRIDGE_MAX_PAYLOAD_BYTES;
  const startedAt = Date.now();
  const activePairCode = options.expectedPairCode ?? generatePairCode();
  let pairCodeConsumed = false;
  let pairFailures = 0;
  let pairLockedUntil = 0;
  let boundPort = requestedPort;

  const server = http.createServer((req, res) => {
    void handleRequest(req, res).catch(() => {
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: 'internal_error' });
      } else {
        res.end();
      }
    });
  });

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // 1. 严格校验来源 IP 为本机回环
    const remoteAddress = req.socket.remoteAddress;
    if (remoteAddress && !isLoopbackAddress(remoteAddress)) {
      sendJson(res, 403, { ok: false, error: 'loopback_only' });
      return;
    }

    // 2. 严格校验 Host 头，防 DNS Rebinding
    if (!isValidLoopbackHostHeader(req.headers.host, boundPort)) {
      sendJson(res, 403, { ok: false, error: 'forbidden_host' });
      return;
    }

    // 3. 严格校验 Origin 头：仅放行无 Origin（CLI/本地工具）或浏览器扩展 Origin
    const originHeader = req.headers.origin;
    let allowedOrigin: string | undefined;
    if (typeof originHeader === 'string' && originHeader.trim().length > 0) {
      if (!isAllowedExtensionOrigin(originHeader)) {
        sendJson(res, 403, { ok: false, error: 'forbidden_origin' });
        return;
      }
      allowedOrigin = originHeader;
    }

    const method = (req.method ?? 'GET').toUpperCase();
    if (method === 'OPTIONS') {
      if (!allowedOrigin) {
        sendJson(res, 403, { ok: false, error: 'forbidden_origin' });
        return;
      }
      const wantsPna =
        String(req.headers['access-control-request-private-network'] ?? '').toLowerCase() ===
        'true';
      res.writeHead(204, {
        'Access-Control-Allow-Origin': allowedOrigin,
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Max-Age': '600',
        ...(wantsPna ? { 'Access-Control-Allow-Private-Network': 'true' } : {}),
        Vary: wantsPna ? 'Origin, Access-Control-Request-Private-Network' : 'Origin',
      });
      res.end();
      return;
    }

    let pathname: string;
    try {
      const parsedUrl = new URL(req.url ?? '/', `http://${LOCAL_BRIDGE_HOST}:${boundPort}`);
      pathname = parsedUrl.pathname;
    } catch {
      sendJson(res, 400, { ok: false, error: 'invalid_url' }, allowedOrigin);
      return;
    }

    // GET /v1/health（无私密信息）
    if (method === 'GET' && pathname === '/v1/health') {
      const auth = readBridgeAuth(dataDir);
      const health: BridgeHealthResponse = {
        ok: true,
        service: 'feedsieve-local-bridge',
        version: CLI_VERSION,
        protocolVersion: LOCAL_BRIDGE_PROTOCOL_VERSION,
        host: LOCAL_BRIDGE_HOST,
        port: boundPort,
        paired: auth !== null,
        uptimeSec: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
      };
      sendJson(res, 200, health, allowedOrigin);
      return;
    }

    // POST /v1/pair
    if (method === 'POST' && pathname === '/v1/pair') {
      if (!requireJsonContentType(req)) {
        sendJson(res, 415, { ok: false, error: 'json_content_type_required' }, allowedOrigin);
        return;
      }
      let body: Record<string, unknown>;
      try {
        body = await readJsonBody(req, maxBodyBytes);
      } catch (err) {
        const bodyErr = err instanceof HttpBodyError ? err : new HttpBodyError(400, 'invalid_body');
        sendJson(res, bodyErr.status, { ok: false, error: bodyErr.code }, allowedOrigin);
        return;
      }

      const forbidden = findForbiddenBridgeKey(body);
      if (forbidden) {
        sendJson(
          res,
          400,
          { ok: false, error: `forbidden_bridge_field:${forbidden}` },
          allowedOrigin,
        );
        return;
      }

      if (!validatePairCode(body.pairCode)) {
        sendJson(res, 400, { ok: false, error: 'invalid_pair_code_format' }, allowedOrigin);
        return;
      }

      const nowMs = Date.now();
      if (pairLockedUntil > nowMs) {
        const retryAfterSec = Math.max(1, Math.ceil((pairLockedUntil - nowMs) / 1000));
        sendJson(
          res,
          429,
          { ok: false, error: 'too_many_pair_attempts', retryAfterSec },
          allowedOrigin,
        );
        return;
      }

      if (pairCodeConsumed || !timingSafeEqualString(body.pairCode, activePairCode)) {
        if (!pairCodeConsumed) {
          pairFailures += 1;
          if (pairFailures >= MAX_PAIR_FAILURES) {
            pairLockedUntil = nowMs + PAIR_LOCKOUT_MS;
            pairFailures = 0;
          }
        }
        sendJson(res, 403, { ok: false, error: 'pair_code_mismatch' }, allowedOrigin);
        return;
      }
      pairFailures = 0;

      const parsedScopes = parseStrictPairScopes(body.scopes);
      if (!parsedScopes.ok) {
        sendJson(
          res,
          400,
          { ok: false, error: 'invalid_scope', invalidScopes: parsedScopes.invalid },
          allowedOrigin,
        );
        return;
      }

      let token: string;
      if (body.token !== undefined) {
        if (!validateBridgeToken(body.token)) {
          sendJson(res, 400, { ok: false, error: 'invalid_token_format' }, allowedOrigin);
          return;
        }
        token = body.token;
      } else {
        token = generateSecureToken();
      }

      const draftChannelEnabled = body.draftChannelEnabled === true;
      const saved = writeBridgeAuth(dataDir, {
        token,
        scopes: parsedScopes.scopes,
        draftChannelEnabled,
        pairedAt: Date.now(),
        protocolVersion: LOCAL_BRIDGE_PROTOCOL_VERSION,
      });

      pairCodeConsumed = true;

      const response: BridgePairResponse = {
        ok: true,
        token: saved.token,
        scopes: saved.scopes,
        draftChannelEnabled: saved.draftChannelEnabled,
        pairedAt: saved.pairedAt,
        protocolVersion: saved.protocolVersion,
      };
      sendJson(res, 200, response, allowedOrigin);
      return;
    }

    // POST /v1/snapshot
    if (method === 'POST' && pathname === '/v1/snapshot') {
      if (!requireJsonContentType(req)) {
        sendJson(res, 415, { ok: false, error: 'json_content_type_required' }, allowedOrigin);
        return;
      }
      const authCheck = requireBearerAuth(req, dataDir);
      if (!authCheck.ok) {
        sendJson(res, authCheck.status, { ok: false, error: authCheck.error }, allowedOrigin);
        return;
      }

      let body: Record<string, unknown>;
      try {
        body = await readJsonBody(req, maxBodyBytes);
      } catch (err) {
        const bodyErr = err instanceof HttpBodyError ? err : new HttpBodyError(400, 'invalid_body');
        sendJson(res, bodyErr.status, { ok: false, error: bodyErr.code }, allowedOrigin);
        return;
      }

      const forbidden = findForbiddenBridgeKey(body);
      if (forbidden) {
        sendJson(
          res,
          400,
          { ok: false, error: `forbidden_bridge_field:${forbidden}` },
          allowedOrigin,
        );
        return;
      }

      const presentScopes = LOCAL_BRIDGE_SCOPES.filter((scope) => body[scope] !== undefined);
      if (presentScopes.length === 0) {
        sendJson(res, 400, { ok: false, error: 'empty_snapshot' }, allowedOrigin);
        return;
      }

      const authorizedSet = new Set(authCheck.auth.scopes);
      const unauthorizedScopes = presentScopes.filter((scope) => !authorizedSet.has(scope));
      if (unauthorizedScopes.length > 0) {
        sendJson(
          res,
          403,
          { ok: false, error: 'scope_not_authorized', unauthorizedScopes },
          allowedOrigin,
        );
        return;
      }

      for (const scope of presentScopes) {
        if (!validateScopePayloadShape(scope, body[scope])) {
          sendJson(res, 400, { ok: false, error: `invalid_scope_payload:${scope}` }, allowedOrigin);
          return;
        }
      }

      const updatedAt =
        typeof body.exportedAt === 'number' && Number.isFinite(body.exportedAt)
          ? body.exportedAt
          : typeof body.generatedAt === 'number' && Number.isFinite(body.generatedAt)
            ? body.generatedAt
            : Date.now();

      for (const scope of presentScopes) {
        writeVaultScope(dataDir, scope, body[scope] as BridgeScopeDataMap[typeof scope], updatedAt);
      }

      sendJson(res, 200, { ok: true, savedScopes: presentScopes, updatedAt }, allowedOrigin);
      return;
    }

    // GET /v1/context/:scope
    if (method === 'GET' && pathname.startsWith('/v1/context/')) {
      const rawScope = pathname.slice('/v1/context/'.length);
      if (!rawScope || rawScope.includes('/') || !isAllowedBridgeScope(rawScope)) {
        sendJson(res, 400, { ok: false, error: 'invalid_scope' }, allowedOrigin);
        return;
      }

      const authCheck = requireBearerAuth(req, dataDir);
      if (!authCheck.ok) {
        sendJson(res, authCheck.status, { ok: false, error: authCheck.error }, allowedOrigin);
        return;
      }

      if (!authCheck.auth.scopes.includes(rawScope)) {
        sendJson(
          res,
          403,
          { ok: false, error: 'scope_not_authorized', scope: rawScope },
          allowedOrigin,
        );
        return;
      }

      const snapshot = readVaultScope(dataDir, rawScope);
      if (!snapshot) {
        sendJson(
          res,
          404,
          { ok: false, error: 'snapshot_not_found', scope: rawScope },
          allowedOrigin,
        );
        return;
      }

      sendJson(
        res,
        200,
        {
          ok: true,
          scope: snapshot.scope,
          updatedAt: snapshot.updatedAt,
          data: snapshot.data,
        },
        allowedOrigin,
      );
      return;
    }

    // POST /v1/draft
    if (method === 'POST' && pathname === '/v1/draft') {
      if (!requireJsonContentType(req)) {
        sendJson(res, 415, { ok: false, error: 'json_content_type_required' }, allowedOrigin);
        return;
      }
      const authCheck = requireBearerAuth(req, dataDir);
      if (!authCheck.ok) {
        sendJson(res, authCheck.status, { ok: false, error: authCheck.error }, allowedOrigin);
        return;
      }
      if (!authCheck.auth.draftChannelEnabled) {
        sendJson(res, 403, { ok: false, error: 'draft_channel_disabled' }, allowedOrigin);
        return;
      }

      let body: Record<string, unknown>;
      try {
        body = await readJsonBody(req, maxBodyBytes);
      } catch (err) {
        const bodyErr = err instanceof HttpBodyError ? err : new HttpBodyError(400, 'invalid_body');
        sendJson(res, bodyErr.status, { ok: false, error: bodyErr.code }, allowedOrigin);
        return;
      }

      const validated = validateDraftInput(body);
      if (!validated.ok) {
        sendJson(res, 400, { ok: false, error: validated.error }, allowedOrigin);
        return;
      }

      const draft = enqueueDraft(dataDir, validated.draft);
      sendJson(
        res,
        201,
        {
          ok: true,
          draft,
          notice: 'Draft queued for manual review in X editor; never auto-published.',
        },
        allowedOrigin,
      );
      return;
    }

    // GET /v1/draft/pending
    if (method === 'GET' && pathname === '/v1/draft/pending') {
      const authCheck = requireBearerAuth(req, dataDir);
      if (!authCheck.ok) {
        sendJson(res, authCheck.status, { ok: false, error: authCheck.error }, allowedOrigin);
        return;
      }
      if (!authCheck.auth.draftChannelEnabled) {
        sendJson(res, 403, { ok: false, error: 'draft_channel_disabled' }, allowedOrigin);
        return;
      }

      const drafts = readDraftQueue(dataDir);
      sendJson(res, 200, { ok: true, drafts }, allowedOrigin);
      return;
    }

    // POST /v1/draft/:id/ack
    if (method === 'POST' && pathname.startsWith('/v1/draft/') && pathname.endsWith('/ack')) {
      const authCheck = requireBearerAuth(req, dataDir);
      if (!authCheck.ok) {
        sendJson(res, authCheck.status, { ok: false, error: authCheck.error }, allowedOrigin);
        return;
      }
      if (!authCheck.auth.draftChannelEnabled) {
        sendJson(res, 403, { ok: false, error: 'draft_channel_disabled' }, allowedOrigin);
        return;
      }

      let draftId: string;
      try {
        draftId = decodeURIComponent(
          pathname.slice('/v1/draft/'.length, pathname.length - '/ack'.length),
        );
      } catch {
        sendJson(res, 400, { ok: false, error: 'invalid_draft_id' }, allowedOrigin);
        return;
      }
      if (!draftId || draftId.includes('/')) {
        sendJson(res, 400, { ok: false, error: 'invalid_draft_id' }, allowedOrigin);
        return;
      }

      const acknowledged = ackDraft(dataDir, draftId);
      if (!acknowledged) {
        sendJson(res, 404, { ok: false, error: 'draft_not_found', id: draftId }, allowedOrigin);
        return;
      }

      sendJson(res, 200, { ok: true, id: draftId, acknowledged: true }, allowedOrigin);
      return;
    }

    sendJson(res, 404, { ok: false, error: 'not_found' }, allowedOrigin);
  }

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error): void => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = (): void => {
      server.off('error', onError);
      const addr = server.address() as AddressInfo | null;
      if (addr && typeof addr.port === 'number') {
        boundPort = addr.port;
      }
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(requestedPort, LOCAL_BRIDGE_HOST);
  });

  return {
    server,
    host: LOCAL_BRIDGE_HOST,
    port: boundPort,
    dataDir,
    url: `http://${LOCAL_BRIDGE_HOST}:${boundPort}`,
    pairCode: activePairCode,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      }),
  };
}
