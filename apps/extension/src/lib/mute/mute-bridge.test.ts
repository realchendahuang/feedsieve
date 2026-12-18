// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
  installMuteBridge,
  MUTE_BRIDGE_STATE_ATTR,
  MUTE_BRIDGE_UNSUPPORTED,
  MUTE_TID_REQUEST_EVENT,
  MUTE_TID_RESULT_EVENT,
  type MuteBridgeWindow,
} from './mute-bridge';
import { listNativeMutes } from './native-mutes';

function createMockRuntime(options: {
  cached?: Record<string, { exports?: Record<string, unknown> }>;
  factories?: Record<string, (mod: { exports: Record<string, unknown> }) => void>;
}) {
  const cache: Record<string, { exports?: Record<string, unknown> }> = { ...options.cached };
  const factories = options.factories ?? {};
  const req = ((id: number | string) => {
    const key = String(id);
    if (cache[key]?.exports) return cache[key].exports;
    const fn = factories[key];
    if (!fn) throw new TypeError('missing webpack module');
    const mod = { exports: {} as Record<string, unknown> };
    fn(mod);
    cache[key] = mod;
    return mod.exports;
  }) as unknown as {
    (id: number | string): unknown;
    c: Record<string, { exports?: Record<string, unknown> }>;
    m: Record<string, (...args: unknown[]) => unknown>;
  };
  req.c = cache;
  req.m = factories as unknown as Record<string, (...args: unknown[]) => unknown>;

  const chunks: Array<[unknown, unknown, (r: unknown) => void]> = [];
  chunks.push = (...items: Array<[unknown, unknown, (r: unknown) => void]>) => {
    for (const item of items) item[2]?.(req);
    return Array.prototype.push.apply(chunks, items);
  };
  return { chunks, cache };
}

function sendBridgeRequest(doc: Document, id: string, path: string, method: string) {
  return new Promise<{ id: string; tid?: string; error?: string }>((resolve) => {
    const handler = (event: Event) => {
      const payload = JSON.parse((event as CustomEvent<string>).detail) as {
        id: string;
        tid?: string;
        error?: string;
      };
      if (payload.id !== id) return;
      doc.removeEventListener(MUTE_TID_RESULT_EVENT, handler);
      resolve(payload);
    };
    doc.addEventListener(MUTE_TID_RESULT_EVENT, handler);
    doc.dispatchEvent(
      new CustomEvent(MUTE_TID_REQUEST_EVENT, {
        bubbles: true,
        detail: JSON.stringify({ id, path, method }),
      }),
    );
  });
}

describe('mute-bridge (MAIN world transaction signer)', () => {
  it('resolves signer from req.c when already cached and blocks unsupported paths', async () => {
    const doc = document.implementation.createHTMLDocument('t1');
    const { chunks } = createMockRuntime({
      cached: {
        '265390': {
          exports: {
            _E: (host: string) => host.endsWith('x.com'),
            kc: async (_site: string, path: string, method: string) => `tid:${method}:${path}`,
          },
        },
      },
    });
    const win: MuteBridgeWindow = { webpackChunk_twitter_responsive_web: chunks };
    installMuteBridge({ window: win, document: doc, retryDelayMs: 5, maxRetries: 2 });

    const ok = await sendBridgeRequest(doc, 'r1', '/1.1/mutes/keywords/list.json', 'GET');
    expect(ok).toEqual({ id: 'r1', tid: 'tid:GET:/1.1/mutes/keywords/list.json' });

    const blocked = await sendBridgeRequest(doc, 'r2', '/1.1/statuses/update.json', 'POST');
    expect(blocked).toEqual({ id: 'r2', error: 'unsupported_path' });

    const wrongMethod = await sendBridgeRequest(doc, 'r3', '/1.1/mutes/keywords/list.json', 'POST');
    expect(wrongMethod).toEqual({ id: 'r3', error: 'unsupported_path' });
  });

  it('instantiates un-cached signer module from req.m even when export keys are mangled', async () => {
    const doc = document.implementation.createHTMLDocument('t2');
    const factory265390 = function (mod: { exports: Record<string, unknown> }) {
      const header = 'x-client-transaction-id';
      const flag = 'rweb_client_transaction_id_enabled';
      void header;
      void flag;
      mod.exports = {
        mangledHost: (h: string) => /^https:\/\/x\.com$/.test(h),
        mangledMiddleware: (flags: unknown) => () => flags,
        mangledSigner: async (site: string, path: string, method: string) =>
          `mangled:${site}:${method}:${path}`,
      };
    };
    const { chunks, cache } = createMockRuntime({
      factories: {
        '100001': (mod) => {
          mod.exports = { unrelated: true };
        },
        '265390': factory265390,
      },
    });
    expect(cache['265390']).toBeUndefined();

    const win: MuteBridgeWindow = { webpackChunk_twitter_responsive_web: chunks };
    installMuteBridge({ window: win, document: doc, retryDelayMs: 5, maxRetries: 2 });

    const res = await sendBridgeRequest(doc, 'm1', '/1.1/mutes/keywords/create.json', 'POST');
    expect(res).toEqual({
      id: 'm1',
      tid: 'mangled:https://x.com:POST:/1.1/mutes/keywords/create.json',
    });
    expect(cache['265390']).toBeDefined();
  });

  it('retries briefly during cold start before webpack runtime finishes mounting and rejects e: error tokens', async () => {
    const doc = document.implementation.createHTMLDocument('t3');
    const win: MuteBridgeWindow = {};
    installMuteBridge({ window: win, document: doc, retryDelayMs: 15, maxRetries: 6 });

    let failMode = false;
    setTimeout(() => {
      const { chunks } = createMockRuntime({
        cached: {
          '265390': {
            exports: {
              _E: (host: string) => host.includes('x.com'),
              kc: async () => (failMode ? btoa('e:TypeError') : btoa('ok-tid-token')),
            },
          },
        },
      });
      win.webpackChunk_twitter_responsive_web = chunks;
    }, 25);

    const coldOk = await sendBridgeRequest(doc, 'c1', '/1.1/mutes/keywords/list.json', 'GET');
    expect(coldOk).toEqual({ id: 'c1', tid: btoa('ok-tid-token') });

    failMode = true;
    const errToken = await sendBridgeRequest(doc, 'c2', '/1.1/mutes/keywords/destroy.json', 'POST');
    expect(errToken).toEqual({ id: 'c2', error: 'signer_failed' });
  });

  it('short-circuits immediately on Vite/Rolldown x-web with zero persistent listeners and instant native-mutes fallback', async () => {
    const doc = document.implementation.createHTMLDocument('t4');
    const addSpy = vi.spyOn(doc, 'addEventListener');
    const win: MuteBridgeWindow = { __INITIAL_DATA__: {} };

    const installed = installMuteBridge({
      window: win,
      document: doc,
      retryDelayMs: 500,
      maxRetries: 6,
    });

    expect(installed).toBe(false);
    expect(addSpy).not.toHaveBeenCalled();
    expect(doc.documentElement.getAttribute(MUTE_BRIDGE_STATE_ATTR)).toBe(MUTE_BRIDGE_UNSUPPORTED);

    // 隔离世界 native-mutes 读到 unsupported 标记后 0ms 直接回退 signer_unavailable，不等 6s 超时
    const prevAttr = document.documentElement.getAttribute(MUTE_BRIDGE_STATE_ATTR);
    const prevCookie = document.cookie;
    document.documentElement.setAttribute(MUTE_BRIDGE_STATE_ATTR, MUTE_BRIDGE_UNSUPPORTED);
    document.cookie = 'ct0=test_csrf_token';
    const dispatchSpy = vi.spyOn(document, 'dispatchEvent');
    try {
      const start = Date.now();
      const res = await listNativeMutes();
      expect(res).toEqual({ ok: false, code: 'signer_unavailable' });
      expect(Date.now() - start).toBeLessThan(200);
      expect(dispatchSpy).not.toHaveBeenCalled();
    } finally {
      dispatchSpy.mockRestore();
      if (prevAttr === null) document.documentElement.removeAttribute(MUTE_BRIDGE_STATE_ATTR);
      else document.documentElement.setAttribute(MUTE_BRIDGE_STATE_ATTR, prevAttr);
      document.cookie = prevCookie;
    }
  });

  it('tears down listener and stops probing when __INITIAL_DATA__ arrives after cold-start install', async () => {
    const doc = document.implementation.createHTMLDocument('t4b');
    const removeSpy = vi.spyOn(doc, 'removeEventListener');
    const win: MuteBridgeWindow = {};

    const installed = installMuteBridge({
      window: win,
      document: doc,
      retryDelayMs: 500,
      maxRetries: 6,
    });
    expect(installed).toBe(true);

    // 页面随后水合为新版 x-web
    win.__INITIAL_DATA__ = {};
    const start = Date.now();
    const res = await sendBridgeRequest(doc, 'xweb1', '/1.1/mutes/keywords/list.json', 'GET');
    expect(res).toEqual({ id: 'xweb1', error: 'signer_unavailable' });
    expect(Date.now() - start).toBeLessThan(200);
    expect(doc.documentElement.getAttribute(MUTE_BRIDGE_STATE_ATTR)).toBe(MUTE_BRIDGE_UNSUPPORTED);
    expect(removeSpy).toHaveBeenCalledWith(MUTE_TID_REQUEST_EVENT, expect.any(Function));
  });

  it('does not invoke unrelated 1-arg exports in req.c when resolving signer', async () => {
    const doc = document.implementation.createHTMLDocument('t5');
    let unrelatedCalled = 0;
    const { chunks } = createMockRuntime({
      cached: {
        '100001': {
          exports: {
            dangerousEvalHelper: (_code: string) => {
              unrelatedCalled += 1;
              return false;
            },
          },
        },
        '265390': {
          exports: {
            _E: (host: string) => host.endsWith('x.com'),
            kc: async (_site: string, path: string, method: string) => `clean:${method}:${path}`,
          },
        },
      },
    });
    const win: MuteBridgeWindow = { webpackChunk_twitter_responsive_web: chunks };
    installMuteBridge({ window: win, document: doc, retryDelayMs: 5, maxRetries: 2 });

    const res = await sendBridgeRequest(doc, 'csp1', '/1.1/mutes/keywords/list.json', 'GET');
    expect(res).toEqual({ id: 'csp1', tid: 'clean:GET:/1.1/mutes/keywords/list.json' });
    expect(unrelatedCalled).toBe(0);
  });
});
