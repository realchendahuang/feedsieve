import { describe, expect, it, vi } from 'vitest';
import {
  BRIDGE_MARKER,
  MAX_BODY_BYTES,
  SCHEDULED_EVENT,
  XHR_ITEMS_EVENT,
  XHR_REPLAY_EVENT,
  installMainWorldBridge,
  type BridgeFetch,
  type MainWorldBridgeDocument,
  type MainWorldBridgeWindow,
} from './main-world-bridge';

const TIMELINE_URL = 'https://x.com/i/api/graphql/abc123/HomeTimeline?variables=%7B%7D';
const SCHEDULED_URL = 'https://x.com/i/api/graphql/def456/FetchScheduledTweets?variables=%7B%7D';
const OTHER_URL = 'https://x.com/i/api/graphql/ghi789/NoSuchOperation?variables=%7B%7D';

/** 一个最小的 XHR 替身：只为验证「透传 send + load 时读响应」。 */
function createXhrClass() {
  class FakeXhr extends EventTarget {
    responseURL = '';
    responseType: '' | 'text' | 'json' | 'blob' = '';
    response: unknown = null;
    responseText = '';
    headers = new Map<string, string>();
    /** 原生 send 收到的参数（验证透传） */
    sent: unknown[][] = [];

    getResponseHeader(name: string): string | null {
      return this.headers.get(name.toLowerCase()) ?? null;
    }

    send(...args: unknown[]): void {
      this.sent.push(args);
    }
  }
  return FakeXhr;
}

function createWindow(
  fetchImpl: BridgeFetch,
  XhrClass: ReturnType<typeof createXhrClass>,
): MainWorldBridgeWindow {
  return { fetch: fetchImpl, XMLHttpRequest: XhrClass };
}

function createDocument(): { document: MainWorldBridgeDocument; target: EventTarget } {
  const target = new EventTarget();
  return { document: target, target };
}

function jsonResponse(
  body: unknown,
  init: { contentType?: string | null; contentLength?: string } = {},
): Response {
  const headers = new Headers();
  if (init.contentType !== null) {
    headers.set('content-type', init.contentType ?? 'application/json; charset=utf-8');
  }
  if (init.contentLength) headers.set('content-length', init.contentLength);
  return new Response(JSON.stringify(body), { status: 200, headers });
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** 记录 document 上派发的 CustomEvent detail。 */
function collect(target: EventTarget, type: string): string[] {
  const details: string[] = [];
  target.addEventListener(type, (event) => {
    details.push((event as CustomEvent<string>).detail);
  });
  return details;
}

function install(
  overrides: {
    fetchImpl?: BridgeFetch;
    XhrClass?: ReturnType<typeof createXhrClass>;
    now?: () => number;
    document?: MainWorldBridgeDocument;
    maxBodyBytes?: number;
    maxInflightParses?: number;
  } = {},
) {
  const fetchImpl = overrides.fetchImpl ?? (async () => jsonResponse({}));
  const XhrClass = overrides.XhrClass ?? createXhrClass();
  const win = createWindow(fetchImpl, XhrClass);
  const { document, target } = createDocument();
  const bridge = installMainWorldBridge({
    window: win,
    document: overrides.document ?? document,
    ...(overrides.now ? { now: overrides.now } : {}),
    ...(overrides.maxBodyBytes !== undefined ? { maxBodyBytes: overrides.maxBodyBytes } : {}),
    ...(overrides.maxInflightParses !== undefined
      ? { maxInflightParses: overrides.maxInflightParses }
      : {}),
  });
  return { bridge, win, XhrClass, document, target };
}

describe('installMainWorldBridge', () => {
  it('重复安装返回同一个 handle，不会叠加包裹 fetch', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({}));
    const XhrClass = createXhrClass();
    const win = createWindow(fetchImpl, XhrClass);
    const { document } = createDocument();

    const first = installMainWorldBridge({ window: win, document });
    const second = installMainWorldBridge({ window: win, document });

    expect(second).toBe(first);
    expect(win[BRIDGE_MARKER]).toBe(first);
    expect(win.fetch).not.toBe(fetchImpl);

    await win.fetch(OTHER_URL);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(first.state.errors).toBe(0);
  });

  it('匹配端点：原样返回页面拿到的 Response，并派发一次解析结果', async () => {
    const response = jsonResponse({});
    const fetchImpl = vi.fn(async () => response);
    const { bridge, win, target } = install({
      fetchImpl: fetchImpl as unknown as BridgeFetch,
    });
    const details = collect(target, XHR_ITEMS_EVENT);

    const returned = await win.fetch(TIMELINE_URL);
    await flush();

    expect(returned).toBe(response);
    expect(bridge.state.parsed).toBe(1);
    expect(details).toHaveLength(1);
    const payload = JSON.parse(details[0]!) as {
      matchedEndpoints: string[];
      sourceUrl: string;
    };
    expect(payload.matchedEndpoints).toEqual(['HomeTimeline']);
    expect(payload.sourceUrl).toBe(TIMELINE_URL);
  });

  it('不匹配的 URL 不 clone、不解析', async () => {
    const response = jsonResponse({});
    const clone = vi.spyOn(response, 'clone');
    const { bridge, win } = install({
      fetchImpl: (async () => response) as unknown as BridgeFetch,
    });

    await win.fetch(OTHER_URL);
    await flush();

    expect(clone).not.toHaveBeenCalled();
    expect(bridge.state.parsed).toBe(0);
    expect(bridge.state.skipped).toBe(0);
  });

  it('content-type 明确不是 JSON 时跳过（不 clone）', async () => {
    const response = new Response('<!doctype html>', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
    const clone = vi.spyOn(response, 'clone');
    const { bridge, win, target } = install({
      fetchImpl: (async () => response) as unknown as BridgeFetch,
    });
    const details = collect(target, XHR_ITEMS_EVENT);

    const returned = await win.fetch(TIMELINE_URL);
    await flush();

    expect(returned).toBe(response);
    expect(clone).not.toHaveBeenCalled();
    expect(details).toHaveLength(0);
    expect(bridge.state.skipped).toBe(1);
  });

  it('content-length 超过上限时跳过', async () => {
    const response = jsonResponse({}, { contentLength: String(MAX_BODY_BYTES + 1) });
    const clone = vi.spyOn(response, 'clone');
    const { bridge, win } = install({
      fetchImpl: (async () => response) as unknown as BridgeFetch,
    });

    await win.fetch(TIMELINE_URL);
    await flush();

    expect(clone).not.toHaveBeenCalled();
    expect(bridge.state.skipped).toBe(1);
  });

  it('opaque 响应（读不到 header / body）直接跳过', async () => {
    const opaque = {
      type: 'opaque',
      body: null,
      headers: new Headers(),
      clone: () => {
        throw new Error('opaque 不该被 clone');
      },
      url: TIMELINE_URL,
    } as unknown as Response;
    const { bridge, win } = install({
      fetchImpl: (async () => opaque) as unknown as BridgeFetch,
    });

    await win.fetch(TIMELINE_URL);
    await flush();

    expect(bridge.state.skipped).toBe(1);
    expect(bridge.state.errors).toBe(0);
  });

  it('时间线节流：窗口内的重复轮询不 clone，窗口过后恢复', async () => {
    let at = 1_000_000;
    const response = jsonResponse({});
    const clone = vi.spyOn(response, 'clone');
    const { bridge, win } = install({
      fetchImpl: (async () => response) as unknown as BridgeFetch,
      now: () => at,
    });

    await win.fetch(TIMELINE_URL);
    await flush();
    expect(clone).toHaveBeenCalledTimes(1);

    at += 200;
    await win.fetch(TIMELINE_URL);
    await flush();
    expect(clone).toHaveBeenCalledTimes(1);

    at += 1000;
    await win.fetch(TIMELINE_URL);
    await flush();
    expect(clone).toHaveBeenCalledTimes(2);
    expect(bridge.state.parsed).toBe(2);
  });

  it('并发解析超过上限时跳过新的响应（避免主线程同时搬多个大对象）', async () => {
    let clones = 0;
    const neverEnding = {
      type: 'basic',
      body: {},
      headers: new Headers({ 'content-type': 'application/json' }),
      clone: () => {
        clones += 1;
        return { json: () => new Promise(() => undefined) };
      },
      url: TIMELINE_URL,
    } as unknown as Response;
    const { bridge, win } = install({
      fetchImpl: (async () => neverEnding) as unknown as BridgeFetch,
      maxInflightParses: 1,
    });

    await win.fetch(TIMELINE_URL);
    await win.fetch(TIMELINE_URL);
    await flush();

    expect(clones).toBe(1);
    expect(bridge.state.skipped).toBe(1);
  });

  it('fetch 自身的异常原样透传（不吃掉、不改变错误）', async () => {
    const boom = new Error('network down');
    const { win } = install({
      fetchImpl: (async () => {
        throw boom;
      }) as unknown as BridgeFetch,
    });

    await expect(win.fetch(TIMELINE_URL)).rejects.toBe(boom);
  });

  it('clone 抛错只记内部计数：页面仍拿到原响应', async () => {
    const response = {
      type: 'basic',
      body: {},
      headers: new Headers({ 'content-type': 'application/json' }),
      clone: () => {
        throw new Error('clone failed');
      },
      url: TIMELINE_URL,
    } as unknown as Response;
    const { bridge, win } = install({
      fetchImpl: (async () => response) as unknown as BridgeFetch,
    });

    const returned = await win.fetch(TIMELINE_URL);
    await flush();

    expect(returned).toBe(response);
    expect(bridge.state.errors).toBe(1);
  });

  it('document.dispatchEvent 被页面冻结时也不影响 fetch 返回', async () => {
    const response = jsonResponse({});
    const frozenDocument = {
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => {
        throw new Error('frozen');
      },
    } as unknown as MainWorldBridgeDocument;
    const { bridge, win } = install({
      fetchImpl: (async () => response) as unknown as BridgeFetch,
      document: frozenDocument,
    });

    const returned = await win.fetch(TIMELINE_URL);
    await flush();

    expect(returned).toBe(response);
    expect(bridge.state.errors).toBeGreaterThan(0);
  });

  it('内容脚本启动后请求补发：首次补发以非 replay 交付首屏 fetch，二次补发转为 replay', async () => {
    const { win, target } = install();
    const details = collect(target, XHR_ITEMS_EVENT);

    await win.fetch(TIMELINE_URL);
    await flush();
    expect(details).toHaveLength(1);

    // 模拟内容脚本晚于首屏 fetch 挂载后发出的首次 XHR_REPLAY_EVENT：必须按首达交付，避免被 xhr-ingest 丢弃
    target.dispatchEvent(new CustomEvent(XHR_REPLAY_EVENT));
    expect(details).toHaveLength(2);
    expect(JSON.parse(details[1]!).replay).toBeUndefined();

    // 再次请求补发（如扩展热重载）：变为 replay: true
    target.dispatchEvent(new CustomEvent(XHR_REPLAY_EVENT));
    expect(details).toHaveLength(3);
    expect(JSON.parse(details[2]!).replay).toBe(true);
  });

  it('预排期接口走 SCHEDULED_EVENT，且只 clone 一次', async () => {
    const response = jsonResponse({ data: { viewer: { scheduled_tweet_list: [] } } });
    const clone = vi.spyOn(response, 'clone');
    const { win, target } = install({
      fetchImpl: (async () => response) as unknown as BridgeFetch,
    });
    const scheduled = collect(target, SCHEDULED_EVENT);

    await win.fetch(SCHEDULED_URL);
    await flush();

    expect(clone).toHaveBeenCalledTimes(1);
    expect(scheduled).toHaveLength(1);
    expect((JSON.parse(scheduled[0]!) as { kind: string }).kind).toBe('list');
  });

  it('XHR：send 原样透传，load 时解析并派发；blob 响应跳过', async () => {
    const { XhrClass, target } = install();
    const details = collect(target, XHR_ITEMS_EVENT);

    const xhr = new XhrClass();
    xhr.responseURL = TIMELINE_URL;
    xhr.responseText = '{}';
    xhr.headers.set('content-type', 'application/json');
    xhr.send('{"variables":{}}');
    expect(xhr.sent).toEqual([['{"variables":{}}']]);

    xhr.dispatchEvent(new Event('load'));
    await flush();
    expect(details).toHaveLength(1);

    const blobXhr = new XhrClass();
    blobXhr.responseURL = TIMELINE_URL;
    blobXhr.responseType = 'blob';
    blobXhr.send();
    blobXhr.dispatchEvent(new Event('load'));
    await flush();
    expect(details).toHaveLength(1);
  });

  it('detach 还原原始 fetch / XHR.send，之后可重新安装', async () => {
    const fetchImpl = (async () => jsonResponse({})) as unknown as BridgeFetch;
    const XhrClass = createXhrClass();
    const originalSend = XhrClass.prototype.send;
    const { bridge, win, document } = install({ fetchImpl, XhrClass });

    expect(win.fetch).not.toBe(fetchImpl);
    expect(XhrClass.prototype.send).not.toBe(originalSend);

    bridge.detach();

    expect(win.fetch).toBe(fetchImpl);
    expect(XhrClass.prototype.send).toBe(originalSend);
    expect(win[BRIDGE_MARKER]).toBeUndefined();

    const reinstalled = installMainWorldBridge({ window: win, document });
    expect(reinstalled).not.toBe(bridge);
    expect(win.fetch).not.toBe(fetchImpl);
  });

  it('2026-12 x-web 裸 /graphql POST：按请求体 operationName 识别预排期，按响应结构识别资料与推文', async () => {
    const scheduledRes = jsonResponse({ data: { viewer: { scheduled_tweet_list: [] } } });
    const profileRes = jsonResponse({
      data: {
        user_result_by_screen_name: {
          result: {
            rest_id: '777',
            core: { screen_name: 'benjitaylor', name: 'Benji', created_at_ms: 1700000000000 },
            relationship_counts: { followers: 1200, following: 50 },
            tweet_counts: { tweets: 30 },
            verification: { is_blue_verified: true },
          },
        },
      },
    });
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : '';
      return body.includes('FetchScheduledTweets') ? scheduledRes : profileRes;
    });
    const { win, target } = install({
      fetchImpl: fetchImpl as unknown as BridgeFetch,
    });
    const scheduled = collect(target, SCHEDULED_EVENT);
    const items = collect(target, XHR_ITEMS_EVENT);

    await win.fetch('https://api.x.com/graphql', {
      method: 'POST',
      body: JSON.stringify({ operationName: 'FetchScheduledTweets', variables: {} }),
    });
    await win.fetch('https://x.com/graphql', {
      method: 'POST',
      body: JSON.stringify({
        operationName: 'UserByScreenName',
        variables: { screen_name: 'benjitaylor' },
      }),
    });
    await flush();

    expect(scheduled).toHaveLength(1);
    expect((JSON.parse(scheduled[0]!) as { kind: string }).kind).toBe('list');
    expect(items).toHaveLength(1);
    const parsed = JSON.parse(items[0]!) as {
      matchedEndpoints: string[];
      users: Array<{ handle: string }>;
    };
    expect(parsed.matchedEndpoints).toEqual(['UserByScreenName']);
    expect(parsed.users[0]?.handle).toBe('benjitaylor');
  });

  it('2026-12 x-web 流式 SSR：只读提取内联 script 的 Result.Ok，首达补发为非 replay 且二次补发转 replay', () => {
    const target = new EventTarget();
    const ssrJson = JSON.stringify({
      data: {
        tweet_result_by_rest_id: {
          result: {
            __typename: 'Tweet',
            rest_id: '2130311619834237047',
            core: {
              user_results: {
                result: {
                  rest_id: '42',
                  core: { screen_name: 'benjitaylor', name: 'Benji' },
                  verification: { is_blue_verified: true },
                },
              },
            },
            details: { full_text: 'x-web streaming SSR payload', created_at_ms: 1796800000000 },
            counts: { favorite_count: 123, reply_count: 4, retweet_count: 5, quote_count: 2 },
            views: { count: '9876' },
          },
        },
      },
    });
    const encoded = JSON.stringify(ssrJson); // 带引号与转义，模拟内联 JS 字符串字面量
    const inlineScript = {
      textContent: `self.$R=$R;({kind:"Result.Ok",value:${encoded}})`,
      hasAttribute: () => false,
    };
    const externalScript = {
      textContent: `({kind:"Result.Ok",value:${encoded}})`,
      hasAttribute: (name: string) => name === 'src',
    };
    const doc: MainWorldBridgeDocument = {
      readyState: 'loading',
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
      querySelectorAll: (selector: string) =>
        selector === 'script' ? [externalScript, inlineScript] : [],
    };
    const fetchImpl = (async () => jsonResponse({})) as unknown as BridgeFetch;
    const XhrClass = createXhrClass();
    const win = createWindow(fetchImpl, XhrClass);
    const bridge = installMainWorldBridge({ window: win, document: doc });

    try {
      // 内容脚本尚未挂载监听前，DOMContentLoaded 已完成 SSR 提取并暂存到 ssrPending
      target.dispatchEvent(new Event('DOMContentLoaded'));
      const details = collect(target, XHR_ITEMS_EVENT);
      expect(details).toHaveLength(0);

      // 内容脚本挂上监听后发出首次 XHR_REPLAY_EVENT：以非 replay 首达事件补交一次
      target.dispatchEvent(new CustomEvent(XHR_REPLAY_EVENT));
      expect(details).toHaveLength(1);
      const first = JSON.parse(details[0]!) as {
        replay?: boolean;
        matchedEndpoints: string[];
        tweets: Array<{ postId: string; author: { handle: string }; metrics: { likes?: number } }>;
      };
      expect(first.replay).toBeUndefined();
      expect(first.matchedEndpoints).toEqual(['TweetDetail']);
      expect(first.tweets[0]?.postId).toBe('2130311619834237047');
      expect(first.tweets[0]?.author.handle).toBe('benjitaylor');
      expect(first.tweets[0]?.metrics.likes).toBe(123);

      // 二次补发变为 replay: true，不再重复作为首达事件
      target.dispatchEvent(new CustomEvent(XHR_REPLAY_EVENT));
      expect(details).toHaveLength(2);
      expect((JSON.parse(details[1]!) as { replay?: boolean }).replay).toBe(true);
    } finally {
      bridge.detach();
    }
  });

  it('2026-12 x-web 流式 SSR：内联 script 自删后 DOMContentLoaded 为空，靠 document_start MutationObserver 即时捕获并在延迟窗口后断开', () => {
    const target = new EventTarget();
    const ssrJson = JSON.stringify({
      data: {
        user_result_by_screen_name: {
          result: {
            __typename: 'User',
            rest_id: '9001',
            core: { screen_name: 'stream_ssr_user', name: 'Stream SSR' },
            profile_bio: { description: 'self-removing script payload' },
          },
        },
      },
    });
    const encoded = JSON.stringify(ssrJson);
    const observerCallbacks: Array<
      (records: ReadonlyArray<{ addedNodes?: ArrayLike<unknown> }>) => void
    > = [];
    let observedTarget: unknown = null;
    let observedOptions: MutationObserverInit | null = null;
    let disconnected = 0;

    class FakeMutationObserver {
      constructor(cb: (records: ReadonlyArray<{ addedNodes?: ArrayLike<unknown> }>) => void) {
        observerCallbacks.push(cb);
      }
      observe(node: unknown, opts: MutationObserverInit): void {
        observedTarget = node;
        observedOptions = opts;
      }
      disconnect(): void {
        disconnected += 1;
      }
    }

    const scheduledTimers: Array<() => void> = [];
    const doc: MainWorldBridgeDocument = {
      readyState: 'loading',
      nodeType: 9,
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
      // 模拟真实 Chromium：所有内联 script 末尾已执行 document.currentScript.remove()
      querySelectorAll: () => [],
    };
    const win: MainWorldBridgeWindow = {
      fetch: async () => jsonResponse({}),
      XMLHttpRequest: createXhrClass(),
      MutationObserver: FakeMutationObserver,
      setTimeout: (fn) => {
        scheduledTimers.push(fn);
        return scheduledTimers.length;
      },
      clearTimeout: () => undefined,
    };

    const bridge = installMainWorldBridge({ window: win, document: doc });
    try {
      expect(observedTarget).toBe(doc);
      expect(observedOptions).toEqual({ childList: true, subtree: true, characterData: true });
      expect(disconnected).toBe(0);

      // 模拟 HTML 解析期插入带 src 的外部脚本（忽略）与自删内联脚本（捕获）
      const extScript = {
        nodeName: 'SCRIPT',
        textContent: `({kind:"Result.Ok",value:${encoded}})`,
        hasAttribute: (name: string) => name === 'src',
      };
      const selfRemovingScript = {
        nodeName: 'SCRIPT',
        textContent: `self.$R=$R;({kind:"Result.Ok",value:${encoded}});document.currentScript.remove()`,
        hasAttribute: () => false,
      };
      expect(observerCallbacks).toHaveLength(1);
      observerCallbacks[0]!([{ addedNodes: [extScript, selfRemovingScript] }]);

      // DOMContentLoaded 触发兜底扫描（此时 DOM 已无脚本）并安排延迟断开观察器
      target.dispatchEvent(new Event('DOMContentLoaded'));
      expect(disconnected).toBe(0);
      expect(scheduledTimers).toHaveLength(1);
      scheduledTimers[0]!();
      expect(disconnected).toBe(1);

      // 内容脚本挂上监听后请求补发：能收到此前通过 MutationObserver 捕获的首屏数据
      const details = collect(target, XHR_ITEMS_EVENT);
      target.dispatchEvent(new CustomEvent(XHR_REPLAY_EVENT));
      expect(details).toHaveLength(1);
      const first = JSON.parse(details[0]!) as {
        replay?: boolean;
        matchedEndpoints: string[];
        users: Array<{ handle: string; xUserId?: string; bio?: string }>;
      };
      expect(first.replay).toBeUndefined();
      expect(first.matchedEndpoints).toEqual(['UserByScreenName']);
      expect(first.users).toEqual([
        {
          handle: 'stream_ssr_user',
          xUserId: '9001',
          displayName: 'Stream SSR',
          bio: 'self-removing script payload',
          stats: {},
        },
      ]);
      expect(bridge.state.errors).toBe(0);
    } finally {
      bridge.detach();
    }
  });

  it('detach() 会立即断开仍在监听的 SSR MutationObserver', () => {
    const target = new EventTarget();
    let disconnected = 0;
    class FakeMutationObserver {
      observe(): void {}
      disconnect(): void {
        disconnected += 1;
      }
    }
    const doc: MainWorldBridgeDocument = {
      readyState: 'loading',
      nodeType: 9,
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
      querySelectorAll: () => [],
    };
    const win: MainWorldBridgeWindow = {
      fetch: async () => jsonResponse({}),
      XMLHttpRequest: createXhrClass(),
      MutationObserver: FakeMutationObserver,
    };
    const bridge = installMainWorldBridge({ window: win, document: doc });
    expect(disconnected).toBe(0);
    bridge.detach();
    expect(disconnected).toBe(1);
  });

  it('fetch(new Request) POST /graphql 无 init.body 时安全 clone().text() 提取 operationName 并透传解析与节流', async () => {
    let clock = 5_000_000;
    const emptyFollowingRes = () =>
      jsonResponse({
        data: {
          user: {
            result: {
              timeline: {
                timeline: { instructions: [{ type: 'TimelineAddEntries', entries: [] }] },
              },
            },
          },
        },
      });
    const homeRes = () =>
      jsonResponse({
        data: { home: { home_timeline_urt: { instructions: [] } } },
      });

    const receivedBodies: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const reqText = input instanceof Request ? await input.text() : '';
      receivedBodies.push(reqText);
      return reqText.includes('Following') ? emptyFollowingRes() : homeRes();
    });

    const { bridge, win, target } = install({
      fetchImpl: fetchImpl as unknown as BridgeFetch,
      now: () => clock,
    });
    const items = collect(target, XHR_ITEMS_EVENT);

    // 1. fetch(new Request(...)) 裸 POST /graphql + operationName=Following（空末页也靠透传 operationName 命中）
    const followingReq = new Request('https://api.x.com/graphql', {
      method: 'POST',
      body: JSON.stringify({ operationName: 'Following', variables: {} }),
    });
    await win.fetch(followingReq);
    await flush();
    expect(receivedBodies[0]).toContain('Following');
    expect(items).toHaveLength(1);
    expect((JSON.parse(items[0]!) as { matchedEndpoints: string[] }).matchedEndpoints).toEqual([
      'Following',
    ]);

    // 2. 裸 POST /graphql + operationName=HomeTimeline 受 1000ms 节流（窗口内不重复解析）
    const homeReq1 = new Request('https://api.x.com/graphql', {
      method: 'POST',
      body: JSON.stringify({ operationName: 'HomeTimeline', variables: {} }),
    });
    await win.fetch(homeReq1);
    await flush();
    expect(items).toHaveLength(2);

    clock += 200;
    const homeReq2 = new Request('https://api.x.com/graphql', {
      method: 'POST',
      body: JSON.stringify({ operationName: 'HomeTimeline', variables: {} }),
    });
    await win.fetch(homeReq2);
    await flush();
    expect(items).toHaveLength(2);

    clock += 1000;
    await win.fetch('https://api.x.com/graphql', {
      method: 'POST',
      body: JSON.stringify({ operationName: 'HomeTimeline', variables: {} }),
    });
    await flush();
    expect(items).toHaveLength(3);

    // 3. 含数字/下划线的 operationName（如 HomeLatestTimeline_2）不会因正则被拒
    await win.fetch('https://api.x.com/graphql', {
      method: 'POST',
      body: JSON.stringify({ operationName: 'HomeLatestTimeline_2', variables: {} }),
    });
    await flush();
    expect(items).toHaveLength(4);
    expect(bridge.state.errors).toBe(0);
  });

  it('2026-12 x-web 预排期列表操作名 scheduledPostsQuery / scheduledTweetComposerQuery 走 list 分支', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        data: {
          viewer_v2: {
            scheduled_tweet_list: [
              {
                rest_id: '42001',
                scheduling_info: { execute_at: 1800000000 },
                tweet_create_request: { status: 'x-web scheduled draft' },
              },
            ],
          },
        },
      }),
    );
    const { win, target } = install({
      fetchImpl: fetchImpl as unknown as BridgeFetch,
    });
    const scheduled = collect(target, SCHEDULED_EVENT);

    await win.fetch('https://api.x.com/graphql/qid1/scheduledPostsQuery?variables=%7B%7D');
    await win.fetch('https://api.x.com/graphql/qid2/scheduledTweetComposerQuery?variables=%7B%7D');
    await flush();

    expect(scheduled).toHaveLength(2);
    for (const raw of scheduled) {
      expect(JSON.parse(raw)).toEqual({
        kind: 'list',
        posts: [
          {
            id: '42001',
            executeAt: 1800000000000,
            text: 'x-web scheduled draft',
            media: 0,
          },
        ],
      });
    }
  });

  it('2026-12 x-web 流式大 <script> 分片追加多个 Text 节点：增量续扫不丢包且不重复派发', () => {
    const target = new EventTarget();
    const payload1 = JSON.stringify({
      data: {
        user_result_by_screen_name: {
          result: {
            rest_id: '1001',
            core: { screen_name: 'chunk_user_1', name: 'Chunk 1' },
          },
        },
      },
    });
    const payload2 = JSON.stringify({
      data: {
        user_result_by_screen_name: {
          result: {
            rest_id: '1002',
            core: { screen_name: 'chunk_user_2', name: 'Chunk 2' },
          },
        },
      },
    });
    const partA = `self.$R=$R;({kind:"Result.Ok",value:${JSON.stringify(payload1)}})`;
    const partB = `;({kind:"Result.Ok",value:${JSON.stringify(payload2)}});document.currentScript.remove()`;
    const full = partA + partB;
    // 人为在 payload1 内部和 "Result.Ok" 关键字中间切分，模拟 Chromium 多分片 Text 追加
    const cut1 = Math.floor(partA.length / 2);
    const cut2 = partA.length + 12; // 落在 "Result.Ok" 中间

    const observerCallbacks: Array<
      (records: ReadonlyArray<{ addedNodes?: ArrayLike<unknown>; target?: unknown }>) => void
    > = [];
    class FakeMutationObserver {
      constructor(
        cb: (records: ReadonlyArray<{ addedNodes?: ArrayLike<unknown>; target?: unknown }>) => void,
      ) {
        observerCallbacks.push(cb);
      }
      observe(): void {}
      disconnect(): void {}
    }

    const chunkedScript = {
      nodeName: 'SCRIPT',
      textContent: full.slice(0, cut1),
      hasAttribute: () => false,
    };
    const doc: MainWorldBridgeDocument = {
      readyState: 'loading',
      nodeType: 9,
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
      querySelectorAll: () => [chunkedScript],
    };
    const win: MainWorldBridgeWindow = {
      fetch: async () => jsonResponse({}),
      XMLHttpRequest: createXhrClass(),
      MutationObserver: FakeMutationObserver,
    };

    const bridge = installMainWorldBridge({ window: win, document: doc });
    try {
      const details = collect(target, XHR_ITEMS_EVENT);
      // 先触发首次 replay，便于直接观测实时增量派发条数
      target.dispatchEvent(new CustomEvent(XHR_REPLAY_EVENT));
      expect(details).toHaveLength(0);

      // 分片 1：payload1 尚未闭合，不应丢失后续分片
      observerCallbacks[0]!([{ addedNodes: [chunkedScript] }]);
      expect(details).toHaveLength(0);

      // 分片 2：payload1 闭合、payload2 在 "Result.Ok" 中间截断
      chunkedScript.textContent = full.slice(0, cut2);
      observerCallbacks[0]!([{ target: chunkedScript }]);
      expect(details).toHaveLength(1);
      expect(
        (JSON.parse(details[0]!) as { users: Array<{ handle: string }> }).users[0]?.handle,
      ).toBe('chunk_user_1');

      // 分片 3：payload2 闭合；仅派发 payload2，不重复派发 payload1
      chunkedScript.textContent = full;
      observerCallbacks[0]!([{ target: chunkedScript }]);
      expect(details).toHaveLength(2);
      expect(
        (JSON.parse(details[1]!) as { users: Array<{ handle: string }> }).users[0]?.handle,
      ).toBe('chunk_user_2');

      // DOMContentLoaded 兜底扫描长度未变，绝不重复派发
      target.dispatchEvent(new Event('DOMContentLoaded'));
      expect(details).toHaveLength(2);
      expect(bridge.state.errors).toBe(0);
    } finally {
      bridge.detach();
    }
  });

  it('fetch(new Request) 预克隆响应在 readResponseJson 提前跳过（非 JSON / 超大）时会 cancel 流避免泄漏', async () => {
    const cancel = vi.fn(async () => undefined);
    const clonedFake = {
      type: 'basic',
      body: { cancel },
      headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
      json: vi.fn(async () => ({})),
    } as unknown as Response;
    const response = {
      type: 'basic',
      body: {},
      headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
      clone: () => clonedFake,
      url: 'https://api.x.com/graphql',
    } as unknown as Response;

    const { bridge, win } = install({
      fetchImpl: (async () => response) as unknown as BridgeFetch,
    });
    const req = new Request('https://api.x.com/graphql', {
      method: 'POST',
      body: JSON.stringify({ operationName: 'HomeTimeline', variables: {} }),
    });
    await win.fetch(req);
    await flush();

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(bridge.state.skipped).toBe(1);
    expect(bridge.state.errors).toBe(0);
  });

  it('2026-12-20 x-web 新版流式 SSR：提取 kind:0,value:"..." 并跳过非 JSON 普通值且支持分片续扫', () => {
    const target = new EventTarget();
    const profileJson = JSON.stringify({
      data: {
        user_result_by_screen_name: {
          result: {
            __typename: 'User',
            rest_id: '147786784',
            core: { screen_name: 'xweb_2026_user', name: 'XWeb 2026' },
            relationship_counts: { followers: 12345, following: 42 },
            relationship_perspectives: { following: true },
          },
        },
      },
    });
    const bookmarkJson = JSON.stringify({
      data: {
        bookmark_timeline_v2: {
          timeline: {
            instructions: [
              {
                __typename: 'TimelineAddEntries',
                entries: [
                  {
                    entry_id: 'tweet-2133184476565901431',
                    sort_index: '100',
                    content: {
                      __typename: 'TimelineTimelineItem',
                      itemContent: {
                        tweet_results: {
                          result: {
                            __typename: 'Tweet',
                            rest_id: '2133184476565901431',
                            core: {
                              user_results: {
                                result: {
                                  rest_id: '1132837992',
                                  core: { screen_name: 'bm_author', name: 'BM' },
                                },
                              },
                            },
                            details: { full_text: 'saved post', created_at_ms: 1797425786000 },
                            counts: { favorite_count: 1 },
                            views: { count: '8' },
                          },
                        },
                      },
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    });

    const noise = Array.from({ length: 25 }, (_, idx) => `{kind:0,value:"plain-${idx}"}`).join(',');
    const partA = `($R=>$R[45].next($R[46]={kind:1,requestId:4,key:"GKel4CWaF_QgTXfO5guBEA{}",result:$R[47]={kind:0,value:${JSON.stringify(profileJson)}}}))`;
    const partB = `;${noise};($R=>$R[33].next($R[36]={kind:1,requestId:5,key:"zdOCBXQfwDyy6ZJ0aTtvQw{}",result:$R[37]={kind:0,value:${JSON.stringify(bookmarkJson)}}}));document.currentScript.remove()`;
    const full = partA + partB;
    const cutMid = partA.length + noise.length + 10;

    const observerCallbacks: Array<
      (records: ReadonlyArray<{ addedNodes?: ArrayLike<unknown>; target?: unknown }>) => void
    > = [];
    class FakeMutationObserver {
      constructor(
        cb: (records: ReadonlyArray<{ addedNodes?: ArrayLike<unknown>; target?: unknown }>) => void,
      ) {
        observerCallbacks.push(cb);
      }
      observe(): void {}
      disconnect(): void {}
    }
    const scriptNode = {
      nodeName: 'SCRIPT',
      textContent: full.slice(0, cutMid),
      hasAttribute: () => false,
    };
    const doc: MainWorldBridgeDocument = {
      readyState: 'loading',
      nodeType: 9,
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
      querySelectorAll: () => [scriptNode],
    };
    const win: MainWorldBridgeWindow = {
      fetch: async () => jsonResponse({}),
      XMLHttpRequest: createXhrClass(),
      MutationObserver: FakeMutationObserver,
    };
    const bridge = installMainWorldBridge({ window: win, document: doc });
    try {
      const items = collect(target, XHR_ITEMS_EVENT);
      target.dispatchEvent(new CustomEvent(XHR_REPLAY_EVENT));

      observerCallbacks[0]!([{ addedNodes: [scriptNode] }]);
      expect(items).toHaveLength(1);
      expect(JSON.parse(items[0]!)).toMatchObject({
        matchedEndpoints: ['UserByScreenName'],
        users: [{ handle: 'xweb_2026_user', xUserId: '147786784', following: true }],
      });

      scriptNode.textContent = full;
      observerCallbacks[0]!([{ target: scriptNode }]);
      expect(items).toHaveLength(2);
      expect(JSON.parse(items[1]!)).toMatchObject({
        matchedEndpoints: ['BookmarkTimeline'],
        tweets: [{ postId: '2133184476565901431', author: { handle: 'bm_author' } }],
      });
      expect(bridge.state.errors).toBe(0);
    } finally {
      bridge.detach();
    }
  });

  it('2026-12 x-web 流式大 <script> 走 characterData 续写与 removedNodes 自删：不丢个人主页/搜索/详情首屏推文', () => {
    const target = new EventTarget();
    const timelineJson = JSON.stringify({
      data: {
        user_result_by_screen_name: {
          result: {
            __typename: 'User',
            rest_id: '1003108045851770881',
            profile_user_originals_timeline: {
              timeline: {
                instructions: [
                  {
                    __typename: 'TimelineAddEntries',
                    entries: [
                      {
                        entry_id: 'tweet-2134840785338302554',
                        content: {
                          __typename: 'TimelineTimelineItem',
                          itemContent: {
                            tweet_results: {
                              result: {
                                __typename: 'Tweet',
                                rest_id: '2134840785338302554',
                                core: {
                                  user_results: {
                                    result: {
                                      rest_id: '1003108045851770881',
                                      core: { screen_name: 'edison_aware', name: 'Edison' },
                                    },
                                  },
                                },
                                details: {
                                  full_text: 'streamed profile tweet',
                                  created_at_ms: 1797820000000,
                                },
                                counts: { favorite_count: 15 },
                                views: { count: '569' },
                              },
                            },
                          },
                        },
                      },
                    ],
                  },
                ],
              },
            },
          },
        },
      },
    });
    const detailJson = JSON.stringify({
      data: {
        tweet_result_by_rest_id: {
          result: {
            __typename: 'Tweet',
            rest_id: '2134778081307173318',
            core: {
              user_results: {
                result: {
                  rest_id: '3178231',
                  core: { screen_name: 'dotey', name: '宝玉' },
                },
              },
            },
            details: { full_text: 'removed script fallback tweet', created_at_ms: 1797820000000 },
            counts: { favorite_count: 42 },
            views: { count: '1200' },
          },
        },
      },
    });
    const fullA = `($R=>$R[45].next($R[46]={kind:1,result:$R[47]={kind:0,value:${JSON.stringify(timelineJson)}}}));document.currentScript.remove()`;
    const fullB = `($R=>$R[50].next($R[51]={kind:1,result:$R[52]={kind:0,value:${JSON.stringify(detailJson)}}}));document.currentScript.remove()`;

    const observerCallbacks: Array<
      (
        records: ReadonlyArray<{
          type?: string;
          addedNodes?: ArrayLike<unknown>;
          removedNodes?: ArrayLike<unknown>;
          target?: unknown;
        }>,
      ) => void
    > = [];
    class FakeMutationObserver {
      constructor(
        cb: (
          records: ReadonlyArray<{
            type?: string;
            addedNodes?: ArrayLike<unknown>;
            removedNodes?: ArrayLike<unknown>;
            target?: unknown;
          }>,
        ) => void,
      ) {
        observerCallbacks.push(cb);
      }
      observe(): void {}
      disconnect(): void {}
    }

    const scriptA = {
      nodeName: 'SCRIPT',
      textContent: fullA.slice(0, 120),
      hasAttribute: () => false,
    };
    const textNodeA = { nodeType: 3, parentNode: scriptA };
    const scriptB = {
      nodeName: 'SCRIPT',
      textContent: fullB.slice(0, 80),
      hasAttribute: () => false,
    };

    const doc: MainWorldBridgeDocument = {
      readyState: 'loading',
      nodeType: 9,
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
      querySelectorAll: () => [],
    };
    const win: MainWorldBridgeWindow = {
      fetch: async () => jsonResponse({}),
      XMLHttpRequest: createXhrClass(),
      MutationObserver: FakeMutationObserver,
    };

    const bridge = installMainWorldBridge({ window: win, document: doc });
    try {
      // 场景 1：首片 addedNodes 未闭合，第二片通过 characterData 追加到同一 Text 节点后闭合
      observerCallbacks[0]!([{ type: 'childList', addedNodes: [scriptA] }]);
      scriptA.textContent = fullA;
      observerCallbacks[0]!([{ type: 'characterData', target: textNodeA }]);
      observerCallbacks[0]!([{ type: 'childList', removedNodes: [scriptA] }]);

      // 场景 2：即使跳过中间事件、仅在 document.currentScript.remove() 时通过 removedNodes 见到完整文本也能捕获
      observerCallbacks[0]!([{ type: 'childList', addedNodes: [scriptB] }]);
      scriptB.textContent = fullB;
      observerCallbacks[0]!([{ type: 'childList', removedNodes: [scriptB] }]);

      const items = collect(target, XHR_ITEMS_EVENT);
      target.dispatchEvent(new CustomEvent(XHR_REPLAY_EVENT));
      expect(items).toHaveLength(2);
      expect(JSON.parse(items[0]!)).toMatchObject({
        matchedEndpoints: ['UserTimeline'],
        tweets: [{ postId: '2134840785338302554', metrics: { views: 569 } }],
      });
      expect(JSON.parse(items[0]!).replay).toBeUndefined();
      expect(JSON.parse(items[1]!)).toMatchObject({
        matchedEndpoints: ['TweetDetail'],
        tweets: [{ postId: '2134778081307173318', metrics: { views: 1200 } }],
      });
      expect(JSON.parse(items[1]!).replay).toBeUndefined();
      expect(bridge.state.errors).toBe(0);
    } finally {
      bridge.detach();
    }
  });

  it('2026-12-31 x-web 纯 JSON 流式 SSR (<script type="application/json" data-graphql-request-stream>) 跨脚本关联 requestId 并支持分片续扫', () => {
    const target = new EventTarget();
    const chunk1Json = JSON.stringify([
      { kind: 0, requestId: 0, key: 'k0', name: 'viewerQuery' },
      { kind: 0, requestId: 2, key: 'k2', name: 'UserByScreenName' },
      { kind: 0, requestId: 3, key: 'k3', name: 'UserOriginalsTimeline' },
      {
        kind: 1,
        requestId: 0,
        key: 'k0',
        result: {
          kind: 0,
          value: {
            data: {
              viewer: {
                user_results: {
                  result: {
                    __typename: 'User',
                    rest_id: '1779691567546269696',
                    core: { screen_name: 'realchendahuang', name: '陈大黄' },
                    relationship_counts: { followers: 23666, following: 3445 },
                  },
                },
              },
            },
          },
        },
      },
      {
        kind: 1,
        requestId: 2,
        key: 'k2',
        result: {
          kind: 0,
          value: {
            data: {
              user_result_by_screen_name: {
                result: {
                  __typename: 'User',
                  rest_id: '90001',
                  core: { screen_name: 'profile_owner', name: 'Owner' },
                  relationship_counts: { followers: 8800, following: 120 },
                },
              },
            },
          },
        },
      },
    ]);
    const chunk2Json = JSON.stringify([
      {
        kind: 1,
        requestId: 3,
        key: 'k3',
        result: {
          kind: 0,
          value: {
            data: {
              user_result_by_screen_name: {
                result: {
                  __typename: 'User',
                  rest_id: '90001',
                  profile_user_originals_timeline: {
                    timeline: {
                      instructions: [
                        {
                          __typename: 'TimelineAddEntries',
                          entries: [
                            {
                              entry_id: 'tweet-2138502672244502868',
                              content: {
                                __typename: 'TimelineTimelineItem',
                                itemContent: {
                                  tweet_results: {
                                    result: {
                                      __typename: 'Tweet',
                                      rest_id: '2138502672244502868',
                                      core: {
                                        user_results: {
                                          result: {
                                            rest_id: '90001',
                                            core: { screen_name: 'profile_owner', name: 'Owner' },
                                          },
                                        },
                                      },
                                      details: {
                                        full_text: 'json stream profile post',
                                        created_at_ms: 1798700000000,
                                      },
                                      counts: { favorite_count: 17 },
                                      views: { count: '18038' },
                                    },
                                  },
                                },
                              },
                            },
                          ],
                        },
                      ],
                    },
                  },
                },
              },
            },
          },
        },
      },
    ]);

    const observerCallbacks: Array<
      (
        records: ReadonlyArray<{
          type?: string;
          addedNodes?: ArrayLike<unknown>;
          removedNodes?: ArrayLike<unknown>;
          target?: unknown;
        }>,
      ) => void
    > = [];
    class FakeMutationObserver {
      constructor(
        cb: (
          records: ReadonlyArray<{
            type?: string;
            addedNodes?: ArrayLike<unknown>;
            removedNodes?: ArrayLike<unknown>;
            target?: unknown;
          }>,
        ) => void,
      ) {
        observerCallbacks.push(cb);
      }
      observe(): void {}
      disconnect(): void {}
    }

    const script1 = {
      nodeName: 'SCRIPT',
      textContent: chunk1Json,
      hasAttribute: (name: string) => name === 'data-graphql-request-stream',
      getAttribute: (name: string) => (name === 'type' ? 'application/json' : null),
    };
    const script2 = {
      nodeName: 'SCRIPT',
      textContent: chunk2Json.slice(0, 120),
      hasAttribute: (name: string) => name === 'data-graphql-request-stream',
      getAttribute: (name: string) => (name === 'type' ? 'application/json' : null),
    };

    const doc: MainWorldBridgeDocument = {
      readyState: 'loading',
      nodeType: 9,
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
      querySelectorAll: () => [script1, script2],
    };
    const win: MainWorldBridgeWindow = {
      fetch: async () => jsonResponse({}),
      XMLHttpRequest: createXhrClass(),
      MutationObserver: FakeMutationObserver,
    };

    const bridge = installMainWorldBridge({ window: win, document: doc });
    try {
      const items = collect(target, XHR_ITEMS_EVENT);
      target.dispatchEvent(new CustomEvent(XHR_REPLAY_EVENT));

      // 第一个 JSON 流脚本完整到达：解析 viewerQuery + UserByScreenName，并记录 requestId 3 -> UserOriginalsTimeline
      observerCallbacks[0]!([{ type: 'childList', addedNodes: [script1] }]);
      // 第二个 JSON 流脚本尚未闭合，暂不派发
      observerCallbacks[0]!([{ type: 'childList', addedNodes: [script2] }]);
      expect(items).toHaveLength(2);
      expect(JSON.parse(items[0]!)).toMatchObject({
        matchedEndpoints: ['Viewer'],
        selfHandle: 'realchendahuang',
      });
      expect(JSON.parse(items[1]!)).toMatchObject({
        matchedEndpoints: ['UserByScreenName'],
        users: [{ handle: 'profile_owner', xUserId: '90001' }],
      });

      // 第二个 JSON 流脚本闭合：成功跨脚本关联 requestId=3 并解析个人主页推文
      script2.textContent = chunk2Json;
      observerCallbacks[0]!([{ type: 'childList', target: script2 }]);
      expect(items).toHaveLength(3);
      expect(JSON.parse(items[2]!)).toMatchObject({
        matchedEndpoints: ['UserTimeline'],
        tweets: [{ postId: '2138502672244502868', metrics: { views: 18038 } }],
      });

      // DOMContentLoaded 兜底扫描绝不重复派发已解析完成的 JSON 流脚本
      target.dispatchEvent(new Event('DOMContentLoaded'));
      expect(items).toHaveLength(3);
      expect(bridge.state.errors).toBe(0);
    } finally {
      bridge.detach();
    }
  });
});
