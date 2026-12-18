/**
 * 官网迁移后的路由守卫（site host）：
 * - 公示页面 → TanStack Start SSR（src/server.ts），纯 Hono 测试入口无法渲染，
 *   页面内容断言迁移到 test/site-components.test.tsx（组件级 renderToString）；
 * - Hono 侧只保留机器路由：/lists.html 301 归一、未知路径 404（绝不落入
 *   管理端 SPA 兜底）。
 * 排行榜功能已整体移除：/leaderboard 观看页与 /v1/leaderboard 数据端点均返回 404。
 */

import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { handleWorkerRoutes } from '../src/api';
import worker from '../src/index';

const SITE_ORIGIN = 'https://feedsieve.test';
const API_ORIGIN = 'https://feedsieve-api.chendahuang.com';

function siteRequest(path: string): Parameters<typeof worker.fetch>[0] {
  return new Request(SITE_ORIGIN + path);
}

describe('site host 公开页（Hono 侧守卫）', () => {
  it('无限未知路径 404，不落入管理端 SPA 兜底', async () => {
    const res = await worker.fetch(siteRequest('/lists'), env);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });

  it('/leaderboard 观看页已下线，任意 host 404', async () => {
    const res = await worker.fetch(siteRequest('/leaderboard'), env);
    expect(res.status).toBe(404);
  });
});

describe('API host 不变', () => {
  it('/ 不回退静态资产', async () => {
    const res = await worker.fetch(new Request(API_ORIGIN + '/'), env);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });

  it('/leaderboard 观看页已下线', async () => {
    const res = await worker.fetch(new Request(API_ORIGIN + '/leaderboard'), env);
    expect(res.status).toBe(404);
  });

  it('/v1/leaderboard 数据端点已移除', async () => {
    const res = await worker.fetch(new Request(API_ORIGIN + '/v1/leaderboard?scope=week'), env);
    expect(res.status).toBe(404);
    const posted = await worker.fetch(
      new Request(API_ORIGIN + '/v1/leaderboard', { method: 'POST', body: '{}' }),
      env,
    );
    expect(posted.status).toBe(404);
  });
  it('/v1/player/* 接口已移除', async () => {
    for (const path of ['bind-email', 'verify', 'profile', 'me']) {
      const res = await worker.fetch(
        new Request(`${API_ORIGIN}/v1/player/${path}`, { method: 'POST', body: '{}' }),
        env,
      );
      expect(res.status).toBe(404);
    }
  });
});

describe('正向 SEO：sitemap.xml 与 robots.txt 红线守卫', () => {
  it('sitemap.xml 包含 /hot 与 /creators 等正向公共页面，且绝不包含个案或内部路径', async () => {
    const res = await handleWorkerRoutes(new Request(`${SITE_ORIGIN}/sitemap.xml`), env);
    expect(res).not.toBeNull();
    expect(res!.status).toBe(200);
    expect(res!.headers.get('content-type')).toContain('application/xml');
    const xml = await res!.text();

    // 正向公共页面入榜
    expect(xml).toContain('<loc>https://feedsieve.win/</loc>');
    expect(xml).toContain('<loc>https://feedsieve.win/hot</loc>');
    expect(xml).toContain('<loc>https://feedsieve.win/creators</loc>');
    expect(xml).toContain('<loc>https://feedsieve.win/packs</loc>');
    expect(xml).toContain('<loc>https://feedsieve.win/guide</loc>');
    expect(xml).toContain('<loc>https://feedsieve.win/ai</loc>');
    expect(xml).toContain('<loc>https://feedsieve.win/lists/whitelist</loc>');

    // 严守红线：不收录个案账号页、未确认 AI 详情、管理后台或 API 端点
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
    expect(locs.every((loc) => !/\/ai\/[^/]+/.test(loc))).toBe(true);
    expect(locs.every((loc) => !/\/lists\/blacklist\/.+/.test(loc))).toBe(true);
    expect(locs.every((loc) => !/\/(api|v1|admin|maintainer)(\/|$)/.test(loc))).toBe(true);
  });

  it('robots.txt 屏蔽 /v1/ 与 /api/，允许公开页面抓取', async () => {
    const res = await handleWorkerRoutes(new Request(`${SITE_ORIGIN}/robots.txt`), env);
    expect(res).not.toBeNull();
    expect(res!.status).toBe(200);
    const body = await res!.text();
    expect(body).toContain('Allow: /');
    expect(body).toContain('Disallow: /v1/');
    expect(body).toContain('Disallow: /api/');
  });
});

describe('社区规则包只读 API（/v1/packs/*）', () => {
  it('返回有效 index.json、单包 JSON、ETag 304 与未知包 404', async () => {
    const idxRes = await handleWorkerRoutes(new Request(`${SITE_ORIGIN}/v1/packs/index.json`), env);
    expect(idxRes).not.toBeNull();
    expect(idxRes!.status).toBe(200);
    const etag = idxRes!.headers.get('etag');
    expect(etag).toBeTruthy();
    const index = await idxRes!.json<{ packs: Array<{ id: string; kind: string }> }>();
    expect(index.packs.map((p) => p.id)).toContain('zh_traffic_impersonation_shield');
    expect(index.packs.map((p) => p.id)).toContain('ai_indie_builders_zh');

    const notModified = await handleWorkerRoutes(
      new Request(`${SITE_ORIGIN}/v1/packs/index.json`, {
        headers: { 'if-none-match': etag! },
      }),
      env,
    );
    expect(notModified!.status).toBe(304);

    const packRes = await handleWorkerRoutes(
      new Request(`${SITE_ORIGIN}/v1/packs/ai_indie_builders_zh.json`),
      env,
    );
    expect(packRes!.status).toBe(200);
    const pack = await packRes!.json<{
      kind: string;
      pledge: { no_paid_placement: boolean };
    }>();
    expect(pack.kind).toBe('starter');
    expect(pack.pledge.no_paid_placement).toBe(true);

    const missingRes = await handleWorkerRoutes(
      new Request(`${SITE_ORIGIN}/v1/packs/nonexistent_pack.json`),
      env,
    );
    expect(missingRes!.status).toBe(404);
  });
});
