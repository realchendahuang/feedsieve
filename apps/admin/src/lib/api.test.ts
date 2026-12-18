import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decideApplication, getCommunityCandidates, getDashboard } from './api';
import { ApiError, errorText, isAbortError, isAuthError } from './errors';

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

describe('管理端 API 错误处理与取消', () => {
  it('不会把 Access HTML 登录页当成 JSON 解析异常，并识别为未授权', async () => {
    fetchMock.mockResolvedValue(
      new Response('<!doctype html><title>Access login</title>', {
        status: 401,
        headers: { 'content-type': 'text/html' },
      }),
    );

    const error = await getDashboard().catch((value: unknown) => value);
    expect(error).toBeInstanceOf(ApiError);
    expect(isAuthError(error)).toBe(true);
    expect(errorText(error)).toBe('Access 身份未授权');
  });

  it('access_required 响应也能被 isAuthError 识别', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: 'access_required' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const error = await getDashboard().catch((value: unknown) => value);
    expect(isAuthError(error)).toBe(true);
    expect(errorText(error)).toBe('Access 身份未授权');
  });

  it('保留服务端结构化错误码', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: 'publish_failed' }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const error = await getDashboard().catch((value: unknown) => value);
    expect(isAuthError(error)).toBe(false);
    expect(errorText(error)).toBe('发布失败');
  });

  it('不会把 200 状态的 HTML fallback 当成成功 JSON', async () => {
    fetchMock.mockResolvedValue(
      new Response('<!doctype html><div id="root"></div>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
    );

    const error = await getDashboard().catch((value: unknown) => value);
    expect(errorText(error)).toBe('管理端暂时不可用，请刷新后重试');
  });

  it('200 但响应结构漂移时按 invalid_response 拒绝，不静默渲染空值', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ unexpected: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const error = await getDashboard().catch((value: unknown) => value);
    expect(errorText(error)).toBe('管理端暂时不可用，请刷新后重试');
  });

  it('网络中断（TypeError）映射为可读中文提示', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const error = await getDashboard().catch((value: unknown) => value);
    expect(error).toBeInstanceOf(ApiError);
    expect(errorText(error)).toBe('网络连接失败，请检查网络后重试');
  });

  it('超时（TimeoutError）映射为可读中文提示', async () => {
    fetchMock.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));

    const error = await getDashboard().catch((value: unknown) => value);
    expect(error).toBeInstanceOf(ApiError);
    expect(errorText(error)).toBe('请求超时，请检查网络后重试');
  });

  it('调用方 AbortSignal 取消时保留 AbortError 语义', async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        if (init?.signal?.aborted) {
          reject(new DOMException('aborted', 'AbortError'));
          return;
        }
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    });

    const promise = getDashboard(controller.signal);
    controller.abort();
    const error = await promise.catch((value: unknown) => value);
    expect(isAbortError(error)).toBe(true);
  });

  it('decideApplication 携带审计元数据并裁剪空白备注', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ changed: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await decideApplication(42, 'approved', '  核实通过  ', {
      handle: 'alice',
      kind: 'appeal',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/admin/applications/42/decide');
    expect(typeof init.body).toBe('string');
    expect(JSON.parse(init.body as string)).toEqual({
      decision: 'approved',
      note: '核实通过',
      handle: 'alice',
      kind: 'appeal',
    });
  });

  it('getCommunityCandidates 正确拼接查询参数', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ entries: [], next_cursor: null, categories: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await getCommunityCandidates({ net: '3+', q: 'spam', category: 'bot_spam', limit: 50 });
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toBe('/api/admin/community-accounts?net=3%2B&q=spam&category=bot_spam&limit=50');
  });
});
