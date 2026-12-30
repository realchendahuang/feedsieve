/**
 * Agent 维护通道路由（原 index.ts 内联，按需加载）：
 * 仅用于脚本/运维（X-Agent-Key 鉴权，AGENT_API_KEYS，见 agent-admin.ts）。
 * 覆盖维护者名单、词库分类与规则、发布与回滚、审计与资产清单；不暴露社区票原始数据或安装数据。
 */

import { Hono } from 'hono';
import { publishAdminAccountDrafts } from './admin-accounts';
import {
  agentKeyIdentity,
  agentStatus,
  importAgentKeywordCatalog,
  listAgentAssets,
  listAgentAudit,
  listAgentKeywords,
  listAgentMaintainerEntries,
  listAgentReleases,
  publishAgentKeywords,
  readAgentKeywordDetectorConfig,
  recomputeAllAccountCategories,
  removeAgentKeyword,
  removeAgentMaintainerEntry,
  rollbackAgentRelease,
  upsertAgentKeywordPack,
  upsertAgentKeywordRule,
  upsertAgentMaintainerEntry,
  writeAgentKeywordDetectorConfig,
} from './agent-admin';
import { publicErrorCode } from './lib/public-error';

/** Agent 通道 Hono 子应用；由 index.ts 按需加载。 */
export function createAdminApp() {
  const app = new Hono<{
    Bindings: Cloudflare.Env;
    Variables: { agentIdentity: string };
  }>();

  // 统一中间件守卫：新增路由时不再依赖逐个手挂 guard，防漏防护。
  app.use('/api/agent/*', async (c, next) => {
    const identity = await agentKeyIdentity(c.env, c.req.header('x-agent-key'));
    if (!identity) return c.json({ error: 'invalid_agent_key' }, 401);
    c.set('agentIdentity', identity);
    await next();
  });

  app.get('/api/agent/entries', async (c) => {
    return c.json({ entries: await listAgentMaintainerEntries(c.env) });
  });

  app.put('/api/agent/entries/:handle', async (c) => {
    const guard = c.get('agentIdentity');
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return c.json({ error: 'invalid_body' }, 400);
    }
    // 路径 handle 与 body.handle 必须一致，防止传错账号
    const pathHandle = (c.req.param('handle') ?? '').trim().toLowerCase();
    if (body.handle !== pathHandle) {
      return c.json({ error: 'handle_mismatch' }, 400);
    }
    const result = await upsertAgentMaintainerEntry(c.env, `agent:${guard}`, body);
    return result.ok ? c.json(result) : c.json({ error: result.error }, 400);
  });

  app.delete('/api/agent/entries/:handle', async (c) => {
    const guard = c.get('agentIdentity');
    const result = await removeAgentMaintainerEntry(c.env, `agent:${guard}`, c.req.param('handle'));
    return result.ok ? c.json(result) : c.json({ error: result.error }, 400);
  });

  // 全量重算 accounts 计票与分类（与快照推理口径对齐；幂等维护操作）
  app.post('/api/agent/recompute-categories', async (c) => {
    const guard = c.get('agentIdentity');
    return c.json(await recomputeAllAccountCategories(c.env, `agent:${guard}`));
  });

  // 维护者数据（名单草稿 / 白名单）经脚本改动后触发快照即时发布：
  // 走人工发布通道（bypassDailyOnce），不落当日一版守卫，运营零额外步骤。
  app.post('/api/agent/accounts/publish', async (c) => {
    const guard = c.get('agentIdentity');
    try {
      return c.json(await publishAdminAccountDrafts(c.env, `agent:${guard}`));
    } catch (error) {
      return c.json({ error: publicErrorCode(error, 'publish_failed') }, 400);
    }
  });

  // --- 词库（关键词名单）---
  app.get('/api/agent/keywords', async (c) => {
    return c.json(await listAgentKeywords(c.env));
  });

  app.put('/api/agent/keywords/packs/:id', async (c) => {
    const guard = c.get('agentIdentity');
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') return c.json({ error: 'invalid_body' }, 400);
    if (body.id !== c.req.param('id')) return c.json({ error: 'handle_mismatch' }, 400);
    const result = await upsertAgentKeywordPack(c.env, `agent:${guard}`, body);
    return result.ok ? c.json(result) : c.json({ error: result.error }, 400);
  });

  app.delete('/api/agent/keywords/packs/:id', async (c) => {
    const guard = c.get('agentIdentity');
    const result = await removeAgentKeyword(c.env, `agent:${guard}`, 'packs', c.req.param('id'));
    return result.ok ? c.json(result) : c.json({ error: result.error }, 400);
  });

  app.put('/api/agent/keywords/rules/:id', async (c) => {
    const guard = c.get('agentIdentity');
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') return c.json({ error: 'invalid_body' }, 400);
    if (body.id !== c.req.param('id')) return c.json({ error: 'handle_mismatch' }, 400);
    const result = await upsertAgentKeywordRule(c.env, `agent:${guard}`, body);
    return result.ok ? c.json(result) : c.json({ error: result.error }, 400);
  });

  app.delete('/api/agent/keywords/rules/:id', async (c) => {
    const guard = c.get('agentIdentity');
    const result = await removeAgentKeyword(c.env, `agent:${guard}`, 'rules', c.req.param('id'));
    return result.ok ? c.json(result) : c.json({ error: result.error }, 400);
  });

  app.post('/api/agent/keywords/publish', async (c) => {
    const guard = c.get('agentIdentity');
    try {
      return c.json(await publishAgentKeywords(c.env, `agent:${guard}`));
    } catch (error) {
      return c.json({ error: publicErrorCode(error, 'publish_failed') }, 400);
    }
  });

  // 天级判定参数读写（PUT body 直接是配置本体或 null）
  app.get('/api/agent/keywords/detector-config', async (c) => {
    return c.json(await readAgentKeywordDetectorConfig(c.env));
  });
  app.put('/api/agent/keywords/detector-config', async (c) => {
    const guard = c.get('agentIdentity');
    // 畸形 body 直接拒绝：静默等价清除会让一次手滑把参数打回内置
    const result = await c.req.json().then(
      (raw: unknown) => writeAgentKeywordDetectorConfig(c.env, raw ?? null, `agent:${guard}`),
      () => ({ ok: false as const, error: 'invalid_body' }),
    );
    return result.ok ? c.json(result) : c.json({ error: result.error }, 400);
  });

  app.post('/api/agent/keywords/import', async (c) => {
    return c.json(await importAgentKeywordCatalog(c.env));
  });

  // --- 发布记录 / 回滚 / 审计 / 状态 / 资产 ---
  app.get('/api/agent/releases', async (c) => {
    return c.json({ releases: await listAgentReleases(c.env) });
  });

  app.post('/api/agent/releases/:id/rollback', async (c) => {
    const guard = c.get('agentIdentity');
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id)) return c.json({ error: 'invalid_release_id' }, 400);
    const result = await rollbackAgentRelease(c.env, `agent:${guard}`, id);
    return result.ok ? c.json(result) : c.json({ error: result.error }, 400);
  });

  app.get('/api/agent/audit', async (c) => {
    const limit = Number(c.req.query('limit') ?? 50);
    return c.json({ audit: await listAgentAudit(c.env, Number.isFinite(limit) ? limit : 50) });
  });

  app.get('/api/agent/status', async (c) => {
    return c.json(await agentStatus(c.env));
  });

  app.get('/api/agent/assets', async (c) => {
    const prefix = c.req.query('prefix') || null;
    return c.json(await listAgentAssets(c.env, prefix));
  });

  return app;
}
