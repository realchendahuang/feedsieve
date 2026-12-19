// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GRAPHQL_QUERY_FALLBACKS,
  GraphqlQueryRegistry,
  USER_BY_SCREEN_NAME_DEFAULT_QUERY_ID,
} from '../api/graphql-registry';
import { resolveUserIdByHandle } from './resolve-user-id';

afterEach(() => {
  document.cookie = 'ct0=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
});

describe('resolveUserIdByHandle', () => {
  it('resolves rest_id via UserByScreenName with the page session', async () => {
    document.cookie = 'ct0=csrf-token-123';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: { user: { result: { __typename: 'User', rest_id: '900000000000000001' } } },
      }),
    });

    const outcome = await resolveUserIdByHandle('spamking88', fetchMock);

    expect(outcome).toEqual({ ok: true, xUserId: '900000000000000001' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/i/api/graphql/32pL5BWe9WKeSK1MoPvFQQ/UserByScreenName');
    expect(url).toContain(`screen_name%22%3A%22spamking88%22`);
    const headers = init.headers as Record<string, string>;
    expect(headers['X-Csrf-Token']).toBe('csrf-token-123');
    expect(headers['X-Twitter-Auth-Type']).toBe('OAuth2Session');
  });

  it('also accepts 2026-12 x-web data.user_result_by_screen_name shape', async () => {
    document.cookie = 'ct0=csrf-token-123';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          user_result_by_screen_name: {
            result: { __typename: 'User', rest_id: '2606432720' },
          },
        },
      }),
    });
    expect(await resolveUserIdByHandle('design_lead', fetchMock)).toEqual({
      ok: true,
      xUserId: '2606432720',
    });
  });

  it('账号已注销/被封（UserUnavailable）-> no_user，与解析失败分开', async () => {
    document.cookie = 'ct0=csrf-token-123';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { user: { result: { __typename: 'UserUnavailable' } } } }),
    });
    expect(await resolveUserIdByHandle('ghost', fetchMock as unknown as typeof fetch)).toEqual({
      ok: false,
      code: 'no_user',
    });
  });

  it('200 但 data.user 缺失（X 对死账号的现行形状）-> no_user', async () => {
    document.cookie = 'ct0=csrf-token-123';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: {} }),
    });
    expect(await resolveUserIdByHandle('ghost', fetchMock as unknown as typeof fetch)).toEqual({
      ok: false,
      code: 'no_user',
    });
  });

  it('账号在但响应没有 rest_id（形状迁移）-> parse，绝不伪装成查无此人', async () => {
    document.cookie = 'ct0=csrf-token-123';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { user: { result: { __typename: 'User' } } } }),
    });
    expect(await resolveUserIdByHandle('alive', fetchMock as unknown as typeof fetch)).toEqual({
      ok: false,
      code: 'parse',
    });
  });

  it('200 + errors code 88（限流）-> rate_limited', async () => {
    document.cookie = 'ct0=csrf-token-123';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ errors: [{ code: 88, message: 'Rate limit exceeded' }] }),
    });
    expect(await resolveUserIdByHandle('x', fetchMock as unknown as typeof fetch)).toEqual({
      ok: false,
      code: 'rate_limited',
    });
  });

  it('200 + 其它 errors -> parse（契约异常）', async () => {
    document.cookie = 'ct0=csrf-token-123';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ errors: [{ code: 32, message: 'Could not authenticate' }] }),
    });
    expect(await resolveUserIdByHandle('x', fetchMock as unknown as typeof fetch)).toEqual({
      ok: false,
      code: 'parse',
    });
  });

  it('429 -> rate_limited（携带 statusCode）；500 -> http_error；403 -> no_csrf', async () => {
    document.cookie = 'ct0=csrf-token-123';
    const http429 = vi.fn().mockResolvedValue({ ok: false, status: 429 });
    expect(await resolveUserIdByHandle('x', http429 as unknown as typeof fetch)).toEqual({
      ok: false,
      code: 'rate_limited',
      statusCode: 429,
    });
    const http500 = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    expect(await resolveUserIdByHandle('x', http500 as unknown as typeof fetch)).toEqual({
      ok: false,
      code: 'http_error',
      statusCode: 500,
    });
    const http403 = vi.fn().mockResolvedValue({ ok: false, status: 403 });
    expect(await resolveUserIdByHandle('x', http403 as unknown as typeof fetch)).toEqual({
      ok: false,
      code: 'no_csrf',
      statusCode: 403,
    });
  });

  it('网络异常 -> network_error', async () => {
    document.cookie = 'ct0=csrf-token-123';
    const netFail = vi.fn().mockRejectedValue(new Error('offline'));
    expect(await resolveUserIdByHandle('x', netFail as unknown as typeof fetch)).toEqual({
      ok: false,
      code: 'network_error',
    });
  });

  it('csrf 缺失 -> no_csrf 且不发请求', async () => {
    const fetchMock = vi.fn();
    expect(await resolveUserIdByHandle('x', fetchMock as unknown as typeof fetch)).toEqual({
      ok: false,
      code: 'no_csrf',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('优先使用 GraphqlQueryRegistry 动态捕获的 queryId 与 features', async () => {
    document.cookie = 'ct0=csrf-token-123';
    const registry = new GraphqlQueryRegistry({ defaults: DEFAULT_GRAPHQL_QUERY_FALLBACKS });
    const capturedFeatures = '{"dynamic_feature_2026":true}';
    const capturedToggles = '{"withAuxiliaryUserLabels":true}';
    registry.observeUrl(
      `https://x.com/i/api/graphql/DynamicQid_9999/UserByScreenName?features=${encodeURIComponent(capturedFeatures)}&fieldToggles=${encodeURIComponent(capturedToggles)}`,
    );

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: { user: { result: { __typename: 'User', rest_id: '777777' } } },
      }),
    });

    const outcome = await resolveUserIdByHandle('fresh_handle', fetchMock, { registry });
    expect(outcome).toEqual({ ok: true, xUserId: '777777' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toContain('/i/api/graphql/DynamicQid_9999/UserByScreenName');
    expect(url).toContain(`features=${encodeURIComponent(capturedFeatures)}`);
    expect(url).toContain(`fieldToggles=${encodeURIComponent(capturedToggles)}`);
  });

  it('动态捕获的 queryId 返回 404 时清除缓存并优雅回退到内置默认参数重试成功', async () => {
    document.cookie = 'ct0=csrf-token-123';
    const onPersist = vi.fn();
    const registry = new GraphqlQueryRegistry({
      defaults: DEFAULT_GRAPHQL_QUERY_FALLBACKS,
      onPersist,
    });
    registry.register({
      operationName: 'UserByScreenName',
      queryId: 'StaleQid_404',
      features: '{"obsolete":true}',
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: { user: { result: { __typename: 'User', rest_id: '888888' } } },
        }),
      });

    const outcome = await resolveUserIdByHandle('target', fetchMock, {
      registry,
    });
    expect(outcome).toEqual({ ok: true, xUserId: '888888' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((fetchMock.mock.calls[0] as [string])[0]).toContain('/StaleQid_404/UserByScreenName');
    expect((fetchMock.mock.calls[1] as [string])[0]).toContain(
      `/${USER_BY_SCREEN_NAME_DEFAULT_QUERY_ID}/UserByScreenName`,
    );
    // 失效缓存已清除并持久化，下次不再打旧 queryId
    expect(registry.getCaptured('UserByScreenName')).toBeNull();
    expect(onPersist).toHaveBeenLastCalledWith({});
  });

  it('动态捕获条目返回非限流 GraphQL errors 时自动失效并回退重试', async () => {
    document.cookie = 'ct0=csrf-token-123';
    const registry = new GraphqlQueryRegistry({ defaults: DEFAULT_GRAPHQL_QUERY_FALLBACKS });
    registry.register({
      operationName: 'UserByScreenName',
      queryId: 'BadFeaturesQid',
      features: '{"missing_required_flag":false}',
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          errors: [{ message: 'The following features cannot be null: ...' }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: { user: { result: { __typename: 'User', rest_id: '555555' } } },
        }),
      });

    const outcome = await resolveUserIdByHandle('target', fetchMock, {
      registry,
    });
    expect(outcome).toEqual({ ok: true, xUserId: '555555' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(registry.getCaptured('UserByScreenName')).toBeNull();
  });

  it('动态捕获条目遇到 429 / 403 / 500 / no_user 时不清除缓存也不重复请求', async () => {
    document.cookie = 'ct0=csrf-token-123';
    const registry = new GraphqlQueryRegistry({ defaults: DEFAULT_GRAPHQL_QUERY_FALLBACKS });
    registry.register({ operationName: 'UserByScreenName', queryId: 'HealthyQid_2026' });

    const fetch429 = vi.fn().mockResolvedValue({ ok: false, status: 429 });
    expect(
      await resolveUserIdByHandle('a', fetch429 as unknown as typeof fetch, { registry }),
    ).toEqual({ ok: false, code: 'rate_limited', statusCode: 429 });
    expect(fetch429).toHaveBeenCalledTimes(1);
    expect(registry.getCaptured('UserByScreenName')?.queryId).toBe('HealthyQid_2026');

    const fetchUnavailable = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { user: { result: { __typename: 'UserUnavailable' } } } }),
    });
    expect(
      await resolveUserIdByHandle('ghost', fetchUnavailable as unknown as typeof fetch, {
        registry,
      }),
    ).toEqual({ ok: false, code: 'no_user' });
    expect(fetchUnavailable).toHaveBeenCalledTimes(1);
    expect(registry.getCaptured('UserByScreenName')?.queryId).toBe('HealthyQid_2026');
  });

  it('200 但非合法 JSON（如登录墙 HTML）-> parse，不误归 network_error 重试', async () => {
    document.cookie = 'ct0=csrf-token-123';
    const htmlFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => {
        throw new SyntaxError('Unexpected token < in JSON');
      },
    });
    expect(await resolveUserIdByHandle('target', htmlFetch as unknown as typeof fetch)).toEqual({
      ok: false,
      code: 'parse',
    });
  });
});
