/**
 * x.com MAIN world 网络桥（只读）。
 *
 * 机制来自 PureTwitter：X 时间线的权威数据来自 GraphQL 请求（XHR + fetch 混用），
 * 在 MAIN world 把两者各包一层，就能只读地拿到结构化数据（handle + rest_id + bio），
 * 比 DOM 刮取稳定得多。这是规格 §3.1 允许的「最小化 main-world bridge」：
 * 只读响应，不触碰页面 JS runtime。
 *
 * 与页面唯一的通信方式是 CustomEvent（MAIN world 拿不到 chrome.*）：
 * 必须 dispatch 到 document（两个 world 共享 document；window 是各 world 独立的），
 * 且 detail 用 JSON 字符串 —— primitive 跨 world 传递在任何引擎语义下都安全。
 *
 * ## 2026-11 加固（排查用户反馈「开了扩展后 x.com 只剩 X 的兜底错误页」之后）
 *
 * 结论是那个错误页和本桥无关（X 的外壳脚本没加载成功才会出现），但桥是扩展在页面
 * 主线程里唯一改运行时的地方，按「即使桥自身有 bug 也绝不影响页面」重新实现：
 *
 * - 安装幂等：同一 world 只装一次；扩展热重载 / 二次注入不会叠加包裹。
 * - 全链路异常隔离：安装、取 URL、clone、解析、派发各自 try/catch，只记内部计数，
 *   不把异常抛进页面（包括 fetch 的 Promise 链）。
 * - 一次 clone：同一个响应最多 clone 一次，预排期与时间线两条解析链路共用一份 JSON。
 * - 只碰 JSON：content-type 明确非 JSON、无 body、体积超过上限、并发解析数超过上限的
 *   响应直接跳过 —— 不在页面主线程上搬大对象。
 * - detach()：能还原原始 fetch / XHR.send（扩展停用、排查现场用）。
 * - 诊断：window.__feedsieveMainBridge.state 可在控制台查看安装时间与跳过/异常计数。
 *
 * 桥挂掉只影响扩展自己的数据来源，不影响页面：所有异常都在桥这一侧消化。
 */

import {
  isBookmarkOperation,
  isStudioOperation,
  mayMatchEndpoint,
  parseBookmarkResponse,
  parseStudioResponse,
  parseXApiResponse,
} from '@feedsieve/x-adapter';
import {
  graphqlOperation,
  isScheduledListOperation,
  isScheduledOperation,
  parseScheduledList,
  parseScheduledMutation,
  requestVariables,
  type ScheduledEvent,
} from '../compose/scheduled-parse';
import { createParseThrottle, type ParseThrottle } from './xhr-bridge-guard';

/** MAIN world 解析结果事件（ISOLATED world 的 xhr-ingest 消费）。 */
export const XHR_ITEMS_EVENT = 'feedsieve:xhr-items';
/** 内容脚本启动后请求补发最近几次结果（直接打开帖子时首批数据比监听先到）。 */
export const XHR_REPLAY_EVENT = 'feedsieve:xhr-replay';
/** 预排期列表 / 新建 / 修改 / 删除（只读，供「落笔」模块记录）。 */
export const SCHEDULED_EVENT = 'feedsieve:scheduled';
/** 创作者工作室与数据分析后台响应（纯本地私密通道，绝不进入热榜与众包）。 */
export const STUDIO_DATA_EVENT = 'feedsieve:studio-data';
/** 书签时间线 / 收藏变更 / TweetDetail 串推响应（纯本地被动收割，零额外请求、零上传）。 */
export const BOOKMARK_DATA_EVENT = 'feedsieve:bookmark-data';
/** MAIN world 安装标记：同时是幂等键，也是排查现场用的全局对象名。 */
export const BRIDGE_MARKER = '__feedsieveMainBridge';

/** 响应体超过这个字节数就不解析：时间线单页远小于它，超过的多半是媒体 / 长线程。 */
export const MAX_BODY_BYTES = 8 * 1024 * 1024;
/** 同时解析的响应数上限；超过就跳过本次（重复数据下一轮轮询还会来）。 */
export const MAX_INFLIGHT_PARSES = 3;
/** 最近解析结果缓存条数。 */
export const RECENT_MAX = 8;

/** fetch 的类型（`typeof fetch` 在测试环境里不好伪造，这里用最小形状）。 */
export type BridgeFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** XHR.send 的最小形状（只关心透传，参数原样交回原生实现）。 */
export type BridgeSend = (this: XMLHttpRequest, ...args: unknown[]) => unknown;

export interface SsrScriptLike {
  nodeName?: string;
  tagName?: string;
  textContent?: string | null;
  hasAttribute?(name: string): boolean;
  querySelectorAll?(selector: string): ArrayLike<SsrScriptLike>;
}

export interface SsrMutationRecord {
  type?: string;
  addedNodes?: ArrayLike<unknown>;
  removedNodes?: ArrayLike<unknown>;
  target?: unknown;
}

export interface SsrMutationObserver {
  observe(target: unknown, options: MutationObserverInit): void;
  disconnect(): void;
}

export type SsrMutationObserverCtor = new (
  callback: (records: ReadonlyArray<SsrMutationRecord>) => void,
) => SsrMutationObserver;

export interface MainWorldBridgeWindow {
  fetch: BridgeFetch;
  XMLHttpRequest?: { prototype: { send: BridgeSend } };
  MutationObserver?: SsrMutationObserverCtor;
  __INITIAL_DATA__?: unknown;
  $_TSR?: unknown;
  setTimeout?: (fn: () => void, ms: number) => number;
  clearTimeout?: (id: number) => void;
  [key: string]: unknown;
}

export interface MainWorldBridgeDocument {
  readyState?: string;
  nodeType?: number;
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
  dispatchEvent(event: Event): boolean;
  querySelectorAll?(selector: string): ArrayLike<SsrScriptLike>;
}

export interface MainWorldBridgeState {
  /** 安装时刻（Unix 毫秒） */
  installedAt: number;
  /** 实际 clone + 解析的响应数 */
  parsed: number;
  /** 因非 JSON / 超大 / 无 body / 并发上限 / 非文本 XHR 跳过的响应数 */
  skipped: number;
  /** 桥自身吞掉的异常数（只影响扩展数据，不影响页面） */
  errors: number;
  /** 最近一次异常时刻；没有异常为 null */
  lastErrorAt: number | null;
}

export interface MainWorldBridge {
  readonly state: MainWorldBridgeState;
  /** 还原原始 fetch / XHR.send，并允许重新安装。 */
  detach(): void;
}

export interface MainWorldBridgeOptions {
  window: MainWorldBridgeWindow;
  document: MainWorldBridgeDocument;
  now?: () => number;
  maxBodyBytes?: number;
  maxInflightParses?: number;
}

const SSR_RESULT_OK_RE = /kind:(?:"Result\.Ok"|0),value:"((?:\\.|[^"\\])*)"/g;
const SSR_MAX_SCRIPTS = 40;
const SSR_MAX_OBSERVER_SCRIPTS = 120;
const SSR_MAX_PAYLOADS_PER_SCRIPT = 20;
const SSR_FOLLOWUP_DELAY_MS = 800;
const SSR_SYNTHETIC_URL = 'https://x.com/graphql';
const X_GRAPHQL_HOSTS = new Set(['x.com', 'api.x.com', 'twitter.com', 'api.twitter.com']);
const X_GRAPHQL_POST_PATH_RE = /^\/(?:i\/api\/)?graphql(?:\/|$)/;
const X_GRAPHQL_BARE_PATH_RE = /^\/(?:i\/api\/)?graphql\/?$/;
const TWEET_DETAIL_OPS = new Set([
  'TweetDetail',
  'CachedFocalTweetQuery',
  'TweetResultById',
  'TweetResultByRestId',
]);

interface PendingRequestBody {
  settled: boolean;
  value: string | null;
  promise: Promise<string | null>;
}

function isBareGraphqlUrl(url: string): boolean {
  try {
    const parsed = new URL(url, 'https://x.com');
    if (parsed.protocol !== 'https:') return false;
    if (!X_GRAPHQL_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    return X_GRAPHQL_BARE_PATH_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

function wantsBookmarkInspect(url: string, operation: string | null): boolean {
  if (isBookmarkOperation(operation)) return true;
  if (operation !== null && TWEET_DETAIL_OPS.has(operation)) return true;
  return operation === null && isBareGraphqlUrl(url);
}

function isGraphqlPostUrl(url: string): boolean {
  try {
    const parsed = new URL(url, 'https://x.com');
    if (parsed.protocol !== 'https:') return false;
    if (!X_GRAPHQL_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    return X_GRAPHQL_POST_PATH_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

function isScriptNode(node: unknown): node is SsrScriptLike {
  if (!node || typeof node !== 'object') return false;
  const candidate = node as SsrScriptLike;
  const name = (candidate.nodeName ?? candidate.tagName ?? '').toUpperCase();
  return name === 'SCRIPT';
}

function operationNameFromRequestBody(requestBody: unknown): string | null {
  if (typeof requestBody !== 'string' || !requestBody) return null;
  if (!requestBody.includes('operationName')) return null;
  try {
    const parsed = JSON.parse(requestBody) as { operationName?: unknown };
    return typeof parsed.operationName === 'string' &&
      /^[A-Za-z][A-Za-z0-9_]*$/.test(parsed.operationName)
      ? parsed.operationName
      : null;
  } catch {
    return null;
  }
}

function isJsonContentType(contentType: string): boolean {
  const lower = contentType.toLowerCase();
  return lower.includes('json') || lower.includes('text/plain');
}

function cancelResponseBody(response: Response | null | undefined): void {
  try {
    void response?.body?.cancel?.().catch(() => undefined);
  } catch {
    // 流已锁定或环境未实现 cancel 时静默
  }
}

/**
 * 安装只读网络桥。返回的 handle 可 detach；重复调用返回同一个 handle。
 *
 * 绝不抛异常：任何安装步骤失败都只记 state.errors，扩展其余功能照常工作。
 */
export function installMainWorldBridge(options: MainWorldBridgeOptions): MainWorldBridge {
  const win = options.window;
  const doc = options.document;
  const existing = win[BRIDGE_MARKER];
  if (isBridge(existing)) return existing;

  const now = options.now ?? (() => Date.now());
  const maxBodyBytes = options.maxBodyBytes ?? MAX_BODY_BYTES;
  const maxInflight = options.maxInflightParses ?? MAX_INFLIGHT_PARSES;
  const parseThrottle: ParseThrottle = createParseThrottle(options.now ? { now: options.now } : {});

  const state: MainWorldBridgeState = {
    installedAt: now(),
    parsed: 0,
    skipped: 0,
    errors: 0,
    lastErrorAt: null,
  };
  const recent: string[] = [];
  const recentStudio: string[] = [];
  const recentBookmarks: string[] = [];
  const pendingBeforeReplay: string[] = [];
  let replayRequested = false;
  let inflight = 0;
  let detached = false;

  const noteError = (): void => {
    state.errors += 1;
    state.lastErrorAt = now();
  };

  // ---------- 跨 world 派发 ----------

  const dispatch = (type: string, detail: string): void => {
    try {
      doc.dispatchEvent(new CustomEvent(type, { bubbles: true, detail }));
    } catch {
      noteError();
    }
  };

  const emit = (payload: Record<string, unknown>): void => {
    let detail: string;
    try {
      detail = JSON.stringify(payload);
      if (!replayRequested) {
        // 内容脚本在 document_idle 才挂载监听并触发首次 XHR_REPLAY_EVENT：
        // 在此之前到达的 SSR / fetch / XHR 首屏数据均未被内容脚本消费，先按首达事件暂存，
        // 避免首屏 HomeLatestTimelineQuery / HomeTimeline 被标成 replay:true 后被 xhr-ingest 丢弃。
        pendingBeforeReplay.push(detail);
        if (pendingBeforeReplay.length > RECENT_MAX) pendingBeforeReplay.shift();
      } else {
        recent.push(JSON.stringify({ ...payload, replay: true }));
        if (recent.length > RECENT_MAX) recent.shift();
      }
    } catch {
      noteError();
      return;
    }
    dispatch(XHR_ITEMS_EVENT, detail);
  };

  let harvestSsrPayloads: (() => void) | null = null;

  const replayListener: EventListener = () => {
    replayRequested = true;
    for (const detail of recent) dispatch(XHR_ITEMS_EVENT, detail);
    for (const detail of recentStudio) dispatch(STUDIO_DATA_EVENT, detail);
    for (const detail of recentBookmarks) dispatch(BOOKMARK_DATA_EVENT, detail);
    // 内容脚本首次挂上监听：把此前提前到达的 SSR / fetch / XHR 首屏数据
    // 以非 replay 的首达事件补交一次（只交一次，不重复计流速），并再扫一遍新流出的 Suspense 脚本块。
    while (pendingBeforeReplay.length > 0) {
      const detail = pendingBeforeReplay.shift()!;
      try {
        recent.push(
          JSON.stringify({ ...(JSON.parse(detail) as Record<string, unknown>), replay: true }),
        );
        if (recent.length > RECENT_MAX) recent.shift();
      } catch {
        noteError();
      }
      dispatch(XHR_ITEMS_EVENT, detail);
    }
    harvestSsrPayloads?.();
  };
  try {
    doc.addEventListener(XHR_REPLAY_EVENT, replayListener);
  } catch {
    noteError();
  }

  // ---------- 解析 ----------

  const inspectScheduled = (
    url: string,
    requestBody: unknown,
    body: unknown,
    resolvedOperation?: string | null,
  ): void => {
    try {
      const operation =
        resolvedOperation ?? graphqlOperation(url) ?? operationNameFromRequestBody(requestBody);
      if (!isScheduledOperation(operation)) return;
      let event: ScheduledEvent | null = null;
      if (isScheduledListOperation(operation)) {
        const posts = parseScheduledList(body);
        event = posts ? { kind: 'list', posts } : null;
      } else {
        event = parseScheduledMutation(
          operation as string,
          requestVariables(url, requestBody),
          body,
        );
      }
      if (event) dispatch(SCHEDULED_EVENT, JSON.stringify(event));
    } catch {
      noteError();
    }
  };

  const inspectStudio = (url: string, body: unknown, resolvedOperation?: string | null): void => {
    try {
      const operation = resolvedOperation ?? graphqlOperation(url);
      if (!isStudioOperation(operation)) return;
      const parsed = parseStudioResponse(operation, body, now());
      if (!parsed) return;
      const detail = JSON.stringify(parsed);
      recentStudio.push(detail);
      if (recentStudio.length > 4) recentStudio.shift();
      dispatch(STUDIO_DATA_EVENT, detail);
    } catch {
      noteError();
    }
  };

  const inspectBookmark = (
    url: string,
    requestBody: unknown,
    body: unknown,
    resolvedOperation?: string | null,
  ): void => {
    try {
      const parsed = parseBookmarkResponse(url, body, {
        operationName: resolvedOperation ?? null,
        requestBody,
        now: now(),
      });
      if (!parsed) return;
      const detail = JSON.stringify(parsed);
      recentBookmarks.push(detail);
      if (recentBookmarks.length > 4) recentBookmarks.shift();
      dispatch(BOOKMARK_DATA_EVENT, detail);
    } catch {
      noteError();
    }
  };

  const inspectTimeline = (
    url: string,
    body: unknown,
    fromSsr = false,
    operation?: string | null,
  ): void => {
    try {
      const parsed = parseXApiResponse(url, body, operation);
      if (parsed.matchedEndpoints.length === 0) return;
      // 只有真正解析过才 mark，否则节流窗口永不解除
      if (!fromSsr) parseThrottle.mark(url, operation);
      emit({ ...parsed, sourceUrl: url });
    } catch {
      noteError();
    }
  };

  /** 只读一次 body：两条解析链路共用同一个克隆；任何不满足条件的响应直接跳过（已预克隆的流必须 cancel 防止 tee 缓冲泄漏）。 */
  const readResponseJson = (
    response: Response,
    onBody: (body: unknown) => void,
    alreadyCloned = false,
  ): void => {
    let counted = false;
    const skip = (): void => {
      if (alreadyCloned) cancelResponseBody(response);
      state.skipped += 1;
    };
    try {
      if (!response) {
        skip();
        return;
      }
      if (response.type === 'opaque' || response.type === 'opaqueredirect') {
        skip();
        return;
      }
      if (!response.body) {
        skip();
        return;
      }
      let contentType = '';
      try {
        contentType = response.headers.get('content-type') ?? '';
      } catch {
        // 读不到 header（跨域 / 被冻结）时按 JSON 试一次
      }
      if (contentType && !isJsonContentType(contentType)) {
        skip();
        return;
      }
      let declared = Number.NaN;
      try {
        declared = Number(response.headers.get('content-length') ?? '');
      } catch {
        // 没有 content-length 时不做体积判断
      }
      if (Number.isFinite(declared) && declared > maxBodyBytes) {
        skip();
        return;
      }
      if (inflight >= maxInflight) {
        skip();
        return;
      }
      const clone = alreadyCloned ? response : response.clone();
      counted = true;
      inflight += 1;
      state.parsed += 1;
      void clone
        .json()
        .then((body: unknown) => {
          try {
            onBody(body);
          } catch {
            noteError();
          }
        })
        .catch(() => {
          // 非 JSON 响应（X 偶尔返回空 body / HTML 错误页）：静默
          state.skipped += 1;
        })
        .finally(() => {
          inflight = Math.max(0, inflight - 1);
        });
    } catch {
      if (counted) {
        inflight = Math.max(0, inflight - 1);
      } else if (alreadyCloned) {
        cancelResponseBody(response);
      }
      noteError();
    }
  };

  /** 解析链路共用入口：先判断要不要读 body，再读一次、分发给需要的链路。 */
  const inspectUrl = (
    url: string,
    requestBody: unknown,
    readBody: (onBody: (body: unknown) => void) => void,
  ): void => {
    if (!url) return;
    const operation = graphqlOperation(url) ?? operationNameFromRequestBody(requestBody);
    const wantsScheduled = isScheduledOperation(operation);
    const wantsStudio = isStudioOperation(operation);
    const wantsBookmark = wantsBookmarkInspect(url, operation);
    // 节流放在 clone 之前：被节流掉的时间线轮询连 body 都不读
    const wantsTimeline = mayMatchEndpoint(url) && parseThrottle.allow(url, operation);
    if (!wantsScheduled && !wantsStudio && !wantsBookmark && !wantsTimeline) return;
    readBody((body) => {
      if (wantsScheduled) inspectScheduled(url, requestBody, body, operation);
      if (wantsStudio) inspectStudio(url, body, operation);
      if (wantsBookmark) inspectBookmark(url, requestBody, body, operation);
      if (wantsTimeline) inspectTimeline(url, body, false, operation);
    });
  };

  // ---------- fetch 钩子（X 的部分 GraphQL 请求走 fetch） ----------

  let originalFetch: BridgeFetch | null = null;
  let patchedFetch: BridgeFetch | null = null;

  /** 在原生 fetch 消费 Request body 之前安全克隆并读取 POST /graphql 请求体。 */
  const captureFetchRequestBody = (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): string | PendingRequestBody | null => {
    if (typeof init?.body === 'string') return init.body;
    if (init?.body !== undefined && init.body !== null) return null;
    if (typeof Request === 'undefined' || !(input instanceof Request)) return null;
    try {
      const method = (init?.method ?? input.method ?? 'GET').toUpperCase();
      if (method !== 'POST') return null;
      if (!isGraphqlPostUrl(input.url) || input.bodyUsed) return null;
      const cloned = input.clone();
      const box: PendingRequestBody = {
        settled: false,
        value: null,
        promise: Promise.resolve(null),
      };
      box.promise = cloned
        .text()
        .then((text) => {
          const value = text.length <= maxBodyBytes ? text : null;
          box.settled = true;
          box.value = value;
          return value;
        })
        .catch(() => {
          box.settled = true;
          box.value = null;
          return null;
        });
      return box;
    } catch {
      noteError();
      return null;
    }
  };

  const inspectFetchResponse = (
    response: Response,
    args: Parameters<BridgeFetch>,
    capturedBody: string | PendingRequestBody | null,
  ): void => {
    try {
      const input = args[0];
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input instanceof Request
              ? input.url
              : (response?.url ?? '');
      if (capturedBody === null || typeof capturedBody === 'string') {
        inspectUrl(url, capturedBody, (onBody) => readResponseJson(response, onBody));
        return;
      }
      if (capturedBody.settled) {
        inspectUrl(url, capturedBody.value, (onBody) => readResponseJson(response, onBody));
        return;
      }
      if (
        !response ||
        response.type === 'opaque' ||
        response.type === 'opaqueredirect' ||
        !response.body
      ) {
        state.skipped += 1;
        return;
      }
      const preCloned = response.clone();
      void capturedBody.promise.then((requestBody) => {
        let handedOff = false;
        try {
          inspectUrl(url, requestBody, (onBody) => {
            handedOff = true;
            readResponseJson(preCloned, onBody, true);
          });
          if (!handedOff) {
            cancelResponseBody(preCloned);
          }
        } catch {
          if (!handedOff) cancelResponseBody(preCloned);
          noteError();
        }
      });
    } catch {
      noteError();
    }
  };

  try {
    const current = win.fetch;
    if (typeof current === 'function') {
      originalFetch = current;
      const wrapped: BridgeFetch = function wrapFetch(
        this: unknown,
        ...args: Parameters<BridgeFetch>
      ) {
        const capturedBody = captureFetchRequestBody(args[0], args[1]);
        const pending = current.apply(this ?? win, args);
        // 原生 fetch 恒为 Promise；页面/其它扩展换成 thenable 也按 Promise 语义处理
        if (!pending || typeof pending.then !== 'function') return pending;
        return pending.then((response: Response) => {
          inspectFetchResponse(response, args, capturedBody);
          return response;
        });
      };
      patchedFetch = wrapped;
      win.fetch = wrapped;
    }
  } catch {
    noteError();
  }

  // ---------- XHR 钩子（覆盖仍走 XHR 的端点） ----------

  let originalSend: BridgeSend | null = null;
  let patchedSend: BridgeSend | null = null;

  const inspectXhr = (xhr: XMLHttpRequest, requestBody: string | null): void => {
    try {
      const url = xhr.responseURL;
      if (!url) return;
      const responseType = xhr.responseType;
      // blob / arraybuffer / document 不是 JSON，直接跳过
      if (responseType !== '' && responseType !== 'text' && responseType !== 'json') {
        state.skipped += 1;
        return;
      }
      const operation = graphqlOperation(url) ?? operationNameFromRequestBody(requestBody);
      const wantsScheduled = isScheduledOperation(operation);
      const wantsStudio = isStudioOperation(operation);
      const wantsBookmark = wantsBookmarkInspect(url, operation);
      const wantsTimeline = mayMatchEndpoint(url) && parseThrottle.allow(url, operation);
      if (!wantsScheduled && !wantsStudio && !wantsBookmark && !wantsTimeline) return;
      let contentType = '';
      try {
        contentType = xhr.getResponseHeader('content-type') ?? '';
      } catch {
        // header 不可读时按 JSON 试一次
      }
      if (contentType && !isJsonContentType(contentType)) {
        state.skipped += 1;
        return;
      }
      let declared = Number.NaN;
      try {
        declared = Number(xhr.getResponseHeader('content-length') ?? '');
      } catch {
        // 忽略
      }
      if (Number.isFinite(declared) && declared > maxBodyBytes) {
        state.skipped += 1;
        return;
      }
      let body: unknown;
      try {
        body = responseType === 'json' ? xhr.response : JSON.parse(xhr.responseText);
      } catch {
        state.skipped += 1;
        return;
      }
      if (wantsScheduled) inspectScheduled(url, requestBody, body, operation);
      if (wantsStudio) inspectStudio(url, body, operation);
      if (wantsBookmark) inspectBookmark(url, requestBody, body, operation);
      if (wantsTimeline) inspectTimeline(url, body, false, operation);
    } catch {
      noteError();
    }
  };

  try {
    const proto = win.XMLHttpRequest?.prototype;
    const send = proto?.send;
    if (proto && typeof send === 'function') {
      originalSend = send;
      const wrapped: BridgeSend = function wrapSend(this: XMLHttpRequest, ...args: unknown[]) {
        try {
          const requestBody = typeof args[0] === 'string' ? args[0] : null;
          this.addEventListener('load', () => {
            inspectXhr(this, requestBody);
          });
        } catch {
          noteError();
        }
        return send.apply(this, args);
      };
      patchedSend = wrapped;
      proto.send = wrapped;
    }
  } catch {
    noteError();
  }

  // ---------- 2026-12 x-web 流式 SSR 首屏数据只读提取 ----------
  // 新版 x-web 首屏由 TanStack Router + Relay 经内联 <script> 流式送入
  // `kind:"Result.Ok",value:"{\"data\":...}"`（2026-12 初）或
  // `result:$R[...]={kind:0,value:"{\"data\":...}"}`（2026-12-20），
  // 并在脚本末尾同步执行 document.currentScript.remove()；
  // 必须从 document_start 挂载只读 MutationObserver 即时读取 addedNodes 中的无 src <script> 文本，
  // 严禁触碰 window.$_TSR / $R 运行时或修改 DOM，同时保留 DOMContentLoaded 兜底扫描并在延迟窗口后断开观察器。

  interface SsrScriptCursor {
    length: number;
    lastMatchEnd: number;
    payloads: number;
  }

  const seenSsrScripts = new WeakMap<object, SsrScriptCursor>();
  let ssrObserver: SsrMutationObserver | null = null;
  let ssrObserverScriptsScanned = 0;
  let ssrFollowupTimer: number | undefined;
  let domLoadedListener: EventListener | null = null;

  const disconnectSsrObserver = (): void => {
    if (!ssrObserver) return;
    try {
      ssrObserver.disconnect();
    } catch {
      noteError();
    }
    ssrObserver = null;
  };

  /**
   * 增量扫描内联 <script>：大脚本在 HTML 流式解析期会分片追加多个 Text 节点，
   * 按脚本维度记录已扫描长度与正则偏移，文本增长时续扫未闭合的后续分片，
   * 不重复派发已解析载荷，也不重复累加脚本扫描上限计数。
   */
  const scanSsrScript = (script: SsrScriptLike | null | undefined): 'new' | 'updated' | 'skip' => {
    if (!script || detached) return 'skip';
    if (script.hasAttribute?.('src')) return 'skip';
    const text = script.textContent;
    if (!text) return 'skip';
    let cursor = seenSsrScripts.get(script);
    const isNew = cursor === undefined;
    if (!cursor) {
      cursor = { length: 0, lastMatchEnd: 0, payloads: 0 };
      seenSsrScripts.set(script, cursor);
    }
    if (text.length <= cursor.length) return 'skip';
    cursor.length = text.length;
    if (cursor.payloads >= SSR_MAX_PAYLOADS_PER_SCRIPT || text.length > maxBodyBytes) {
      return isNew ? 'new' : 'updated';
    }
    if (
      text.indexOf('Result.Ok', cursor.lastMatchEnd) === -1 &&
      text.indexOf('kind:0,value:', cursor.lastMatchEnd) === -1
    ) {
      return isNew ? 'new' : 'updated';
    }
    const re = new RegExp(SSR_RESULT_OK_RE.source, 'g');
    re.lastIndex = cursor.lastMatchEnd;
    let match: RegExpExecArray | null;
    while (cursor.payloads < SSR_MAX_PAYLOADS_PER_SCRIPT && (match = re.exec(text)) !== null) {
      cursor.lastMatchEnd = re.lastIndex;
      const rawValue = match[1]!;
      // 仅解码 JSON 对象字符串（跳过普通文本的 kind:0,value:"..."，避免占满单脚本解析配额）
      if (!rawValue.startsWith('{\\"') && !rawValue.startsWith('{')) continue;
      cursor.payloads += 1;
      try {
        const decoded = JSON.parse(`"${rawValue}"`) as string;
        const body = JSON.parse(decoded) as unknown;
        state.parsed += 1;
        inspectTimeline(SSR_SYNTHETIC_URL, body, true);
        inspectBookmark(SSR_SYNTHETIC_URL, null, body, null);
      } catch {
        state.skipped += 1;
      }
    }
    return isNew ? 'new' : 'updated';
  };

  const inspectSsrNode = (node: unknown): void => {
    if (detached || !node || typeof node !== 'object') return;
    if (isScriptNode(node)) {
      if (!seenSsrScripts.has(node) && ssrObserverScriptsScanned >= SSR_MAX_OBSERVER_SCRIPTS) {
        return;
      }
      if (scanSsrScript(node) === 'new') ssrObserverScriptsScanned += 1;
      return;
    }
    if (ssrObserverScriptsScanned >= SSR_MAX_OBSERVER_SCRIPTS) return;
    const container = node as SsrScriptLike;
    if (typeof container.querySelectorAll !== 'function') return;
    const scripts = container.querySelectorAll('script');
    for (let i = 0; i < scripts.length; i += 1) {
      const script = scripts[i];
      if (!script) continue;
      if (!seenSsrScripts.has(script) && ssrObserverScriptsScanned >= SSR_MAX_OBSERVER_SCRIPTS) {
        break;
      }
      if (scanSsrScript(script) === 'new') ssrObserverScriptsScanned += 1;
    }
  };

  harvestSsrPayloads = (): void => {
    if (detached) return;
    try {
      if (typeof doc.querySelectorAll !== 'function') return;
      const scripts = doc.querySelectorAll('script');
      let scanned = 0;
      for (let i = 0; i < scripts.length && scanned < SSR_MAX_SCRIPTS; i += 1) {
        if (scanSsrScript(scripts[i]) === 'new') scanned += 1;
      }
    } catch {
      noteError();
    }
  };

  try {
    const ObserverCtor =
      win.MutationObserver ??
      (typeof globalThis.MutationObserver === 'function' ? globalThis.MutationObserver : undefined);
    const canObserveDoc =
      typeof ObserverCtor === 'function' &&
      (typeof win.MutationObserver === 'function' || typeof doc.nodeType === 'number');
    if (canObserveDoc) {
      const observer = new ObserverCtor((records) => {
        if (detached) return;
        try {
          for (let i = 0; i < records.length; i += 1) {
            const record = records[i];
            if (!record) continue;
            if (record.type === 'characterData') {
              const parent = (record.target as { parentNode?: unknown } | null)?.parentNode;
              if (parent && isScriptNode(parent)) {
                inspectSsrNode(parent);
              }
              continue;
            }
            const added = record.addedNodes;
            if (added) {
              for (let j = 0; j < added.length; j += 1) {
                inspectSsrNode(added[j]);
              }
            }
            const removed = record.removedNodes;
            if (removed) {
              for (let j = 0; j < removed.length; j += 1) {
                inspectSsrNode(removed[j]);
              }
            }
            if (record.target && isScriptNode(record.target)) {
              inspectSsrNode(record.target);
            }
          }
        } catch {
          noteError();
        }
      });
      observer.observe(doc, { childList: true, subtree: true, characterData: true });
      ssrObserver = observer;
    }
  } catch {
    noteError();
  }

  try {
    const scheduleSsr = (): void => {
      harvestSsrPayloads?.();
      const setTimer = win.setTimeout ?? globalThis.setTimeout;
      if (!detached && typeof setTimer === 'function') {
        ssrFollowupTimer = setTimer(() => {
          ssrFollowupTimer = undefined;
          harvestSsrPayloads?.();
          disconnectSsrObserver();
        }, SSR_FOLLOWUP_DELAY_MS);
      } else {
        disconnectSsrObserver();
      }
    };
    if (ssrObserver || typeof doc.querySelectorAll === 'function') {
      if (doc.readyState === 'loading') {
        domLoadedListener = () => {
          domLoadedListener = null;
          scheduleSsr();
        };
        doc.addEventListener('DOMContentLoaded', domLoadedListener);
      } else {
        scheduleSsr();
      }
    }
  } catch {
    noteError();
  }

  // ---------- 收尾 ----------

  const detach = (): void => {
    if (detached) return;
    detached = true;
    try {
      disconnectSsrObserver();
      if (ssrFollowupTimer !== undefined) {
        const clearTimer = win.clearTimeout ?? globalThis.clearTimeout;
        clearTimer?.(ssrFollowupTimer);
        ssrFollowupTimer = undefined;
      }
      if (domLoadedListener) {
        doc.removeEventListener('DOMContentLoaded', domLoadedListener);
        domLoadedListener = null;
      }
    } catch {
      noteError();
    }
    try {
      if (patchedFetch && originalFetch && win.fetch === patchedFetch) {
        win.fetch = originalFetch;
      }
    } catch {
      noteError();
    }
    try {
      const proto = win.XMLHttpRequest?.prototype;
      if (patchedSend && originalSend && proto && proto.send === patchedSend) {
        proto.send = originalSend;
      }
    } catch {
      noteError();
    }
    try {
      doc.removeEventListener(XHR_REPLAY_EVENT, replayListener);
    } catch {
      noteError();
    }
    try {
      delete win[BRIDGE_MARKER];
    } catch {
      // 页面冻结 window 时无法清理标记；detach 已尽量完成
    }
  };

  const bridge: MainWorldBridge = { state, detach };
  try {
    win[BRIDGE_MARKER] = bridge;
  } catch {
    // 页面冻结 window：桥仍可用，只是没有幂等标记
  }
  return bridge;
}

/** 判断全局标记是不是同一版本的桥（防止旧版本残留对象被当成 handle）。 */
function isBridge(value: unknown): value is MainWorldBridge {
  return (
    typeof value === 'object' &&
    value !== null &&
    'state' in value &&
    'detach' in value &&
    typeof (value as { detach?: unknown }).detach === 'function'
  );
}
