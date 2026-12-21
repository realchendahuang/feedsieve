import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { LOCAL_BRIDGE_HOST, LOCAL_BRIDGE_MAX_DRAFT_TEXT_LEN } from '@feedsieve/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { createLocalBridgeServer, type LocalBridgeServerHandle } from './server';
import { getTokenFilePath, getVaultScopePath } from './storage';

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown>;
}

function requestRaw(
  port: number,
  options: {
    method?: string;
    path: string;
    headers?: Record<string, string>;
    body?: unknown;
  },
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const payload =
      options.body !== undefined
        ? typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body)
        : undefined;

    const reqHeaders: Record<string, string> = {
      ...(payload !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    };

    const req = http.request(
      {
        hostname: LOCAL_BRIDGE_HOST,
        port,
        path: options.path,
        method: options.method ?? 'GET',
        headers: reqHeaders,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: parsed,
          });
        });
      },
    );
    req.on('error', reject);
    if (payload !== undefined) {
      req.write(payload);
    }
    req.end();
  });
}

describe('Local Bridge HTTP server (127.0.0.1)', () => {
  const handles: LocalBridgeServerHandle[] = [];
  const tempDirs: string[] = [];

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feedsieve-bridge-server-'));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir && fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('拒绝绑定任何非回环地址', async () => {
    const dataDir = makeTempDir();
    await expect(createLocalBridgeServer({ host: '0.0.0.0', port: 0, dataDir })).rejects.toThrow();
    await expect(
      createLocalBridgeServer({ host: '192.168.1.20', port: 0, dataDir }),
    ).rejects.toThrow();
  });

  it('拦截 DNS Rebinding 非法 Host 头与跨站网页 Origin，放行浏览器扩展 Origin', async () => {
    const dataDir = makeTempDir();
    const server = await createLocalBridgeServer({ port: 0, dataDir });
    handles.push(server);

    const healthOk = await requestRaw(server.port, { path: '/v1/health' });
    expect(healthOk.status).toBe(200);
    expect(healthOk.body.ok).toBe(true);
    expect(healthOk.body.paired).toBe(false);
    expect(healthOk.body.token).toBeUndefined();
    expect(healthOk.body.scopes).toBeUndefined();

    // DNS Rebinding 攻击：伪造 Host 头
    const badHost = await requestRaw(server.port, {
      path: '/v1/health',
      headers: { Host: `evil.com:${server.port}` },
    });
    expect(badHost.status).toBe(403);
    expect(badHost.body.error).toBe('forbidden_host');

    const badSubdomain = await requestRaw(server.port, {
      path: '/v1/health',
      headers: { Host: `127.0.0.1.evil.com:${server.port}` },
    });
    expect(badSubdomain.status).toBe(403);

    // 恶意网页跨域请求：必须拒绝
    const badOrigin = await requestRaw(server.port, {
      path: '/v1/health',
      headers: { Origin: 'https://evil.example' },
    });
    expect(badOrigin.status).toBe(403);
    expect(badOrigin.body.error).toBe('forbidden_origin');

    // 合法浏览器扩展 Origin：允许并返回 CORS 头
    const extOrigin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
    const extHealth = await requestRaw(server.port, {
      path: '/v1/health',
      headers: { Origin: extOrigin },
    });
    expect(extHealth.status).toBe(200);
    expect(extHealth.headers['access-control-allow-origin']).toBe(extOrigin);
  });

  it('一次性 6 位配对码校验、0600 落盘、401/403 越权拦截与 Snapshot 全链路', async () => {
    const dataDir = makeTempDir();
    const server = await createLocalBridgeServer({
      port: 0,
      dataDir,
      expectedPairCode: '654321',
    });
    handles.push(server);

    // 未配对时访问受保护接口 -> 401
    const unauth = await requestRaw(server.port, { path: '/v1/context/hot' });
    expect(unauth.status).toBe(401);

    // 错误配对码 -> 403
    const badPair = await requestRaw(server.port, {
      method: 'POST',
      path: '/v1/pair',
      body: { pairCode: '000000', scopes: ['hot'] },
    });
    expect(badPair.status).toBe(403);

    // 正确配对码（仅授权 hot + bookmarks，且不开启草稿通道）
    const pairOk = await requestRaw(server.port, {
      method: 'POST',
      path: '/v1/pair',
      body: { pairCode: '654321', scopes: ['hot', 'bookmarks'] },
    });
    expect(pairOk.status).toBe(200);
    expect(pairOk.body.ok).toBe(true);
    expect(pairOk.body.scopes).toEqual(['hot', 'bookmarks']);
    expect(pairOk.body.draftChannelEnabled).toBe(false);
    const token = String(pairOk.body.token);
    expect(token.length).toBeGreaterThanOrEqual(32);

    // 校验 bridge-token.json 权限严格为 0600
    const tokenStat = fs.statSync(getTokenFilePath(dataDir));
    expect(tokenStat.mode & 0o777).toBe(0o600);

    // 一次性配对码不可重放 -> 403
    const replayPair = await requestRaw(server.port, {
      method: 'POST',
      path: '/v1/pair',
      body: { pairCode: '654321', scopes: ['studio'] },
    });
    expect(replayPair.status).toBe(403);

    // 错误 Token -> 401
    const wrongBearer = await requestRaw(server.port, {
      method: 'POST',
      path: '/v1/snapshot',
      headers: { Authorization: 'Bearer wrong-token-value-1234567890' },
      body: { exportedAt: Date.now(), hot: [] },
    });
    expect(wrongBearer.status).toBe(401);

    // 尝试写入未授权的 studio scope -> 403 且绝不落盘
    const unauthScopePush = await requestRaw(server.port, {
      method: 'POST',
      path: '/v1/snapshot',
      headers: { Authorization: `Bearer ${token}` },
      body: {
        exportedAt: Date.now(),
        hot: [{ id: '1', authorHandle: 'alice', text: 'hello' }],
        studio: { funnel: [{ key: 'impressions', value: 999 }] },
      },
    });
    expect(unauthScopePush.status).toBe(403);
    expect(unauthScopePush.body.error).toBe('scope_not_authorized');
    expect(fs.existsSync(getVaultScopePath(dataDir, 'studio'))).toBe(false);
    expect(fs.existsSync(getVaultScopePath(dataDir, 'hot'))).toBe(false);

    // 推送已授权的 hot + bookmarks 快照 -> 200 且文件权限 0600
    const exportedAt = Date.UTC(2026, 3, 1, 10, 0, 0);
    const pushOk = await requestRaw(server.port, {
      method: 'POST',
      path: '/v1/snapshot',
      headers: { Authorization: `Bearer ${token}` },
      body: {
        exportedAt,
        hot: [{ id: 'h1', authorHandle: 'alice', text: 'Signal post', score: 92 }],
        bookmarks: [
          { tweetId: 'b1', authorHandle: 'bob', text: 'Saved note', bookmarkedAt: exportedAt },
        ],
      },
    });
    expect(pushOk.status).toBe(200);
    expect(pushOk.body.savedScopes).toEqual(['hot', 'bookmarks']);

    const hotStat = fs.statSync(getVaultScopePath(dataDir, 'hot'));
    expect(hotStat.mode & 0o777).toBe(0o600);

    // 读取已授权 hot -> 200
    const getHot = await requestRaw(server.port, {
      path: '/v1/context/hot',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(getHot.status).toBe(200);
    expect(getHot.body.scope).toBe('hot');
    expect(Array.isArray(getHot.body.data)).toBe(true);
    expect((getHot.body.data as unknown[]).length).toBe(1);

    // 读取未授权 studio -> 403；非法 cookies -> 400
    const getStudio = await requestRaw(server.port, {
      path: '/v1/context/studio',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(getStudio.status).toBe(403);

    const getCookies = await requestRaw(server.port, {
      path: '/v1/context/cookies',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(getCookies.status).toBe(400);

    // 草稿通道未开启时，写草稿被分权隔离拦截 -> 403
    const draftBlocked = await requestRaw(server.port, {
      method: 'POST',
      path: '/v1/draft',
      headers: { Authorization: `Bearer ${token}` },
      body: { kind: 'post', text: 'Should be blocked when draftChannelEnabled=false' },
    });
    expect(draftBlocked.status).toBe(403);
    expect(draftBlocked.body.error).toBe('draft_channel_disabled');
  });

  it('受控草稿通道全链路：入队校验、拉取待取草稿、确认消费与防越权操作', async () => {
    const dataDir = makeTempDir();
    const server = await createLocalBridgeServer({ port: 0, dataDir });
    handles.push(server);

    // 未提供正确一次性配对码必须拒绝（默认 fail-closed）
    const unauthPair = await requestRaw(server.port, {
      method: 'POST',
      path: '/v1/pair',
      body: { pairCode: '112233', scopes: ['hot'], draftChannelEnabled: true },
    });
    expect(unauthPair.status).toBe(403);

    const pair = await requestRaw(server.port, {
      method: 'POST',
      path: '/v1/pair',
      body: {
        pairCode: server.pairCode,
        scopes: ['hot'],
        draftChannelEnabled: true,
      },
    });
    expect(pair.status).toBe(200);
    const token = String(pair.body.token);

    // 空草稿 / 超长草稿 / 夹带自动发布字段 -> 400
    const emptyDraft = await requestRaw(server.port, {
      method: 'POST',
      path: '/v1/draft',
      headers: { Authorization: `Bearer ${token}` },
      body: { kind: 'post', text: '   ' },
    });
    expect(emptyDraft.status).toBe(400);

    const tooLong = await requestRaw(server.port, {
      method: 'POST',
      path: '/v1/draft',
      headers: { Authorization: `Bearer ${token}` },
      body: { kind: 'article', text: 'a'.repeat(LOCAL_BRIDGE_MAX_DRAFT_TEXT_LEN + 10) },
    });
    expect(tooLong.status).toBe(400);

    const forbiddenOp = await requestRaw(server.port, {
      method: 'POST',
      path: '/v1/draft',
      headers: { Authorization: `Bearer ${token}` },
      body: { kind: 'post', text: 'hello', action: 'auto_post' },
    });
    expect(forbiddenOp.status).toBe(400);

    // 正常写入草稿 -> 201
    const created = await requestRaw(server.port, {
      method: 'POST',
      path: '/v1/draft',
      headers: { Authorization: `Bearer ${token}` },
      body: {
        kind: 'article',
        title: 'Local-First Signal Pipeline',
        text: '# Overview\n\nHuman reviews before publishing.',
        source: 'agent',
      },
    });
    expect(created.status).toBe(201);
    const draft = created.body.draft as { id: string; kind: string; title: string };
    expect(draft.kind).toBe('article');
    expect(draft.title).toBe('Local-First Signal Pipeline');

    // 拉取待取草稿
    const pending1 = await requestRaw(server.port, {
      path: '/v1/draft/pending',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(pending1.status).toBe(200);
    expect((pending1.body.drafts as unknown[]).length).toBe(1);

    // 确认消费
    const ack1 = await requestRaw(server.port, {
      method: 'POST',
      path: `/v1/draft/${encodeURIComponent(draft.id)}/ack`,
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(ack1.status).toBe(200);
    expect(ack1.body.acknowledged).toBe(true);

    // 再次拉取为空，重复 ack 返回 404
    const pending2 = await requestRaw(server.port, {
      path: '/v1/draft/pending',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect((pending2.body.drafts as unknown[]).length).toBe(0);

    const ack2 = await requestRaw(server.port, {
      method: 'POST',
      path: `/v1/draft/${encodeURIComponent(draft.id)}/ack`,
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(ack2.status).toBe(404);

    // 畸形百分号编码必须安全返回 400（鉴权后）而不是抛出未捕获 URIError
    const malformedAck = await requestRaw(server.port, {
      method: 'POST',
      path: '/v1/draft/%E0%A4%A/ack',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(malformedAck.status).toBe(400);
    expect(malformedAck.body.error).toBe('invalid_draft_id');
  });

  it('POST /v1/pair 连续失败 5 次触发 429 锁定防爆破', async () => {
    const dataDir = makeTempDir();
    const server = await createLocalBridgeServer({
      port: 0,
      dataDir,
      expectedPairCode: '987654',
    });
    handles.push(server);

    for (let i = 0; i < 5; i++) {
      const fail = await requestRaw(server.port, {
        method: 'POST',
        path: '/v1/pair',
        body: { pairCode: '000000', scopes: ['hot'] },
      });
      expect(fail.status).toBe(403);
    }

    const locked = await requestRaw(server.port, {
      method: 'POST',
      path: '/v1/pair',
      body: { pairCode: '987654', scopes: ['hot'] },
    });
    expect(locked.status).toBe(429);
    expect(locked.body.error).toBe('too_many_pair_attempts');
  });

  it('OPTIONS 预检带 Access-Control-Request-Private-Network 时返回 PNA 允许头', async () => {
    const dataDir = makeTempDir();
    const server = await createLocalBridgeServer({ port: 0, dataDir });
    handles.push(server);

    const origin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
    const withPna = await requestRaw(server.port, {
      method: 'OPTIONS',
      path: '/v1/snapshot',
      headers: {
        Origin: origin,
        'Access-Control-Request-Private-Network': 'true',
      },
    });
    expect(withPna.status).toBe(204);
    expect(withPna.headers['access-control-allow-origin']).toBe(origin);
    expect(withPna.headers['access-control-allow-private-network']).toBe('true');
    expect(withPna.headers.vary).toContain('Access-Control-Request-Private-Network');
  });
});
