/**
 * handle -> rest_id 按需解析：UserByScreenName GraphQL（照抄 TBWL，MIT）。
 *
 * 时间线桥（XHR/fetch 拦截）只能缓存「已经出现在当前页响应里」的账号；
 * 缓存 miss 时（如某条推文来自未解析的端点），点拉黑不该让用户等刷新——
 * 用页面自身登录会话当场查一次 rest_id，再走 blocks/create.json。
 *
 * 自愈策略：
 * - 优先使用 `GraphqlQueryRegistry` 动态捕获到的 `UserByScreenName` queryId 与 features；
 * - 未捕获时自动使用内置安全默认回退（TBWL 实测参数）；
 * - 若动态捕获条目返回 404/400/410/422 或非限流 GraphQL errors（queryId/features 轮换失效），
 *   精准失效该缓存条目并用安全回退重试一次，避免单点硬编码炸弹。
 */

import {
  defaultGraphqlQueryRegistry,
  USER_BY_SCREEN_NAME_DEFAULT_FEATURES,
  USER_BY_SCREEN_NAME_DEFAULT_FIELD_TOGGLES,
  USER_BY_SCREEN_NAME_DEFAULT_QUERY_ID,
  type GraphqlQueryFallback,
  type GraphqlQueryRegistry,
} from '../api/graphql-registry';
import { readCsrfToken, X_WEB_BEARER } from '../auth';
import { noteResolveTrace } from '../status';

const OPERATION_NAME = 'UserByScreenName';

const DEFAULT_FALLBACK: GraphqlQueryFallback = {
  queryId: USER_BY_SCREEN_NAME_DEFAULT_QUERY_ID,
  features: USER_BY_SCREEN_NAME_DEFAULT_FEATURES,
  fieldToggles: USER_BY_SCREEN_NAME_DEFAULT_FIELD_TOGGLES,
};

/**
 * 解析失败码（不再把所有失败静默压成 null）：
 * - no_user      —— 查无此人（注销/被封/UserUnavailable）：确定结论，重试无意义
 * - rate_limited —— 429 / 200+errors(88)：瞬时，调用方应重试
 * - http_error   —— 其余非 200：携带 statusCode 供分类
 * - network_error—— fetch 抛错：瞬时
 * - no_csrf      —— cookie 不可读或 401/403：会话失效，上层暂停队列等重登
 * - parse        —— 200 但形状不符（如 User 在而 rest_id 缺失）：X 契约变化，
 *                   绝不能伪装成「查无此人」
 */
export type ResolveUserIdFailureCode =
  | 'no_user'
  | 'rate_limited'
  | 'http_error'
  | 'network_error'
  | 'no_csrf'
  | 'parse';

export type ResolveUserIdOutcome =
  | { ok: true; xUserId: string }
  | { ok: false; code: ResolveUserIdFailureCode; statusCode?: number };

export interface ResolveUserIdOptions {
  /** 可选自定义 GraphQL 查询注册表；缺省使用共享 defaultGraphqlQueryRegistry。 */
  registry?: GraphqlQueryRegistry;
}

type ResolveTraceReason =
  | 'ok'
  | 'no_csrf'
  | 'http'
  | 'network'
  | 'unavailable'
  | 'parse'
  | 'rate_limited';

interface ResolveAttempt {
  outcome: ResolveUserIdOutcome;
  trace: ResolveTraceReason;
  /** 响应中是否存在非限流 GraphQL errors（可能是 features/queryId 契约不匹配）。 */
  fromGraphqlErrors?: boolean;
}

const STALE_QUERY_HTTP_STATUSES = new Set([400, 404, 410, 422]);

function buildUserByScreenNameUrl(
  handle: string,
  query: GraphqlQueryFallback,
  fallback: GraphqlQueryFallback,
): string {
  const variables = encodeURIComponent(
    JSON.stringify({ screen_name: handle, withSafetyModeUserFields: true }),
  );
  const features = encodeURIComponent(
    query.features ?? fallback.features ?? USER_BY_SCREEN_NAME_DEFAULT_FEATURES,
  );
  const fieldTogglesRaw = query.fieldToggles ?? fallback.fieldToggles;
  const fieldTogglesSuffix = fieldTogglesRaw
    ? `&fieldToggles=${encodeURIComponent(fieldTogglesRaw)}`
    : '';
  return (
    `https://x.com/i/api/graphql/${query.queryId}/${OPERATION_NAME}` +
    `?variables=${variables}&features=${features}${fieldTogglesSuffix}`
  );
}

function isSameQueryConfig(a: GraphqlQueryFallback, b: GraphqlQueryFallback): boolean {
  return (
    a.queryId === b.queryId &&
    (a.features ?? DEFAULT_FALLBACK.features) === (b.features ?? DEFAULT_FALLBACK.features) &&
    (a.fieldToggles ?? DEFAULT_FALLBACK.fieldToggles) ===
      (b.fieldToggles ?? DEFAULT_FALLBACK.fieldToggles)
  );
}

function isStaleQueryAttempt(attempt: ResolveAttempt): boolean {
  if (attempt.outcome.ok) return false;
  if (
    attempt.outcome.code === 'http_error' &&
    attempt.outcome.statusCode !== undefined &&
    STALE_QUERY_HTTP_STATUSES.has(attempt.outcome.statusCode)
  ) {
    return true;
  }
  return attempt.outcome.code === 'parse' && attempt.fromGraphqlErrors === true;
}

async function executeResolveRequest(
  handle: string,
  csrf: string,
  query: GraphqlQueryFallback,
  fallback: GraphqlQueryFallback,
  fetchImpl: typeof fetch,
): Promise<ResolveAttempt> {
  const url = buildUserByScreenNameUrl(handle, query, fallback);

  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      credentials: 'include',
      // 与拉黑请求同样的超时保护：弱网下不能把队列卡死在 resolve 阶段。
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: X_WEB_BEARER,
        'X-Twitter-Auth-Type': 'OAuth2Session',
        'X-Csrf-Token': csrf,
      },
    });
    if (!response.ok) {
      if (response.status === 429) {
        return {
          outcome: { ok: false, code: 'rate_limited', statusCode: response.status },
          trace: 'rate_limited',
        };
      }
      // 401/403 = 会话失效；其余 = 端点契约变化或服务端错误
      if (response.status === 401 || response.status === 403) {
        return {
          outcome: { ok: false, code: 'no_csrf', statusCode: response.status },
          trace: 'no_csrf',
        };
      }
      return {
        outcome: { ok: false, code: 'http_error', statusCode: response.status },
        trace: 'http',
      };
    }
    let body: {
      errors?: Array<{ code?: number; message?: string }>;
      data?: {
        user?: { result?: { __typename?: string; rest_id?: string } };
        user_result_by_screen_name?: { result?: { __typename?: string; rest_id?: string } };
      };
    };
    try {
      body = (await response.json()) as typeof body;
    } catch {
      // 200 但非合法 JSON（常见于登录墙 HTML / 反爬拦截页）：归为 parse，避免误当网络抖动盲目重试
      return { outcome: { ok: false, code: 'parse' }, trace: 'parse' };
    }
    // X 偶尔用 200 承载失败（限流 errors code 88 等）；其余 errors 按契约异常处理
    if (Array.isArray(body.errors) && body.errors.length > 0) {
      const rateLimited = body.errors.some(
        (error) => error?.code === 88 || /rate limit/i.test(error?.message ?? ''),
      );
      if (rateLimited) {
        return { outcome: { ok: false, code: 'rate_limited' }, trace: 'rate_limited' };
      }
      return {
        outcome: { ok: false, code: 'parse' },
        trace: 'parse',
        fromGraphqlErrors: true,
      };
    }
    const user = body.data?.user ?? body.data?.user_result_by_screen_name;
    if (!user || user.result?.__typename === 'UserUnavailable') {
      // 查无此人 = 解析流程正常工作的确定结论（不算失败）
      return { outcome: { ok: false, code: 'no_user' }, trace: 'unavailable' };
    }
    if (!user.result?.rest_id) {
      // 账号存在但响应里没有 rest_id：形状迁移期，如实上报，别让用户以为账号没了
      return { outcome: { ok: false, code: 'parse' }, trace: 'parse' };
    }
    return { outcome: { ok: true, xUserId: user.result.rest_id }, trace: 'ok' };
  } catch {
    return { outcome: { ok: false, code: 'network_error' }, trace: 'network' };
  }
}

/**
 * 用页面登录会话按 handle 查 rest_id。
 *
 * 必须在 x.com 页面上下文执行（content script）：需要 ct0 与页面会话凭证。
 * 失败不 throw，返回结构化原因——「查无此人」与「解析失败」必须可区分，
 * 否则队列只能给用户一个没法行动的「缺少用户 ID」。
 */
export async function resolveUserIdByHandle(
  handle: string,
  fetchImpl: typeof fetch = fetch,
  options?: ResolveUserIdOptions,
): Promise<ResolveUserIdOutcome> {
  const csrf = readCsrfToken();
  if (!csrf) {
    noteResolveTrace('no_csrf');
    return { ok: false, code: 'no_csrf' };
  }

  const registry = options?.registry ?? defaultGraphqlQueryRegistry;
  const captured = registry.getCaptured(OPERATION_NAME);
  const fallback = registry.getFallback(OPERATION_NAME) ?? DEFAULT_FALLBACK;

  if (captured) {
    const primaryAttempt = await executeResolveRequest(handle, csrf, captured, fallback, fetchImpl);
    if (isStaleQueryAttempt(primaryAttempt)) {
      registry.invalidate(OPERATION_NAME, captured.queryId);
      if (!isSameQueryConfig(captured, fallback)) {
        const fallbackAttempt = await executeResolveRequest(
          handle,
          csrf,
          fallback,
          fallback,
          fetchImpl,
        );
        noteResolveTrace(fallbackAttempt.trace);
        return fallbackAttempt.outcome;
      }
    }
    noteResolveTrace(primaryAttempt.trace);
    return primaryAttempt.outcome;
  }

  const attempt = await executeResolveRequest(handle, csrf, fallback, fallback, fetchImpl);
  noteResolveTrace(attempt.trace);
  return attempt.outcome;
}
