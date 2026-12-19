/**
 * 原生拉黑执行器 —— 经生产验证的标准路径。
 *
 * 两个成熟项目（PureTwitter 闭源 / Twitter-Block-With-Love MIT）独立收敛到同一实现：
 * 调用 X 网页端自己使用的 `1.1/blocks/create.json` 端点，用页面自身的登录会话
 * （公开 web client bearer + `ct0` CSRF）。这就是用户在页面点 Block 时浏览器发的同一个请求，
 * 不涉及 OAuth / Developer API。
 *
 * 必须在 x.com 页面上下文执行（content script ISOLATED world 即可）：
 * 需要 document.cookie 的 ct0 与页面会话凭证。
 *
 * 参考：third_party/tbwl/index.user.js（MIT）与 X 网页端公开实现。
 */

import { readCsrfToken, X_WEB_BEARER } from '../auth';
import { noteActionResult } from '../status';

export { readCsrfToken, X_WEB_BEARER };

export type NativeActionFailureCode =
  | 'auth_required'
  | 'challenge'
  | 'rate_limited'
  | 'http_error'
  | 'network_error'
  | 'missing_csrf';

export type NativeActionResult =
  | { ok: true; handle?: string }
  | {
      ok: false;
      code: NativeActionFailureCode;
      message?: string;
      /** HTTP 状态码（网络/缺 CSRF 类失败没有）——队列按它区分 5xx 重试与永久 4xx */
      statusCode?: number;
      /** 429 响应里的 Retry-After（秒→毫秒），队列自适应节奏尊重它 */
      retryAfterMs?: number;
    };

export type NativeActionType = 'block' | 'unblock';

const ENDPOINTS: Record<NativeActionType, string> = {
  block: 'https://x.com/i/api/1.1/blocks/create.json',
  unblock: 'https://x.com/i/api/1.1/blocks/destroy.json',
};

function parseRetryAfterMs(
  headers: Headers | undefined,
  now: number = Date.now(),
): number | undefined {
  const retryAfter = headers?.get?.('retry-after')?.trim();
  if (retryAfter) {
    const sec = Number(retryAfter);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.round(sec * 1000);
    }
    const asDate = Date.parse(retryAfter);
    if (Number.isFinite(asDate) && asDate > now) {
      return asDate - now;
    }
  }
  const reset = headers?.get?.('x-rate-limit-reset')?.trim();
  if (reset) {
    const epochSec = Number(reset);
    if (Number.isFinite(epochSec) && epochSec > 0) {
      const waitMs = Math.round(epochSec * 1000 - now);
      if (waitMs > 0) return waitMs;
    }
  }
  return undefined;
}

/**
 * 人机验证 / 登录墙的响应特征。
 *
 * X 对撞上风控的账号可能回 401/403 并在响应里带 arkose / challenge 线索，
 * 也可能把请求导到 /i/flow/login。只认这几种明确特征，认不出来仍按
 * auth_required 处理——宁可少判一类，也不把普通 403 误标成人机验证
 * （误判会把用户引去点一个根本不存在的验证码）。
 */
const CHALLENGE_MARKER = /arkose|challenge_id|verification_required|\/i\/flow\/login/i;

async function looksLikeChallenge(response: Response): Promise<boolean> {
  const clone = (response as { clone?: () => Response }).clone;
  if (typeof clone !== 'function') return false;
  try {
    const body = await response.clone().text();
    return CHALLENGE_MARKER.test(body.slice(0, 2_048));
  } catch {
    // 响应体读不出来（流被消费 / 环境不支持）：当作没有特征
    return false;
  }
}

/**
 * 拉黑 / 取消拉黑一个账号（按 x_user_id）。
 *
 * 结果必须如实：网络失败、认证过期、限流都返回结构化错误，绝不假装成功。
 * 每次结果同时回填能力快照（status.ts），供 popup 判断是否降级。
 */
export async function runNativeAction(
  type: NativeActionType,
  xUserId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<NativeActionResult> {
  const csrf = readCsrfToken();
  if (!csrf) {
    const result: NativeActionResult = {
      ok: false,
      code: 'missing_csrf',
      message: 'ct0 cookie 不可读（未登录或页面上下文错误）',
    };
    noteActionResult(type, { ok: false, code: 'missing_csrf' });
    return result;
  }

  try {
    const response = await fetchImpl(ENDPOINTS[type], {
      method: 'POST',
      credentials: 'include',
      // X 偶尔会挂住请求；没有超时会让整个拉黑队列卡在 running。
      signal: AbortSignal.timeout(15_000),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        Authorization: X_WEB_BEARER,
        'X-Twitter-Auth-Type': 'OAuth2Session',
        'X-Twitter-Active-User': 'yes',
        'X-Csrf-Token': csrf,
      },
      body: `user_id=${encodeURIComponent(xUserId)}`,
    });

    let result: NativeActionResult;
    if (response.ok) {
      result = { ok: true };
    } else if (response.status === 401 || response.status === 403) {
      // 401/403 先分「会话失效」和「人机验证」：两者都该停队列，但提示话术不同
      const challenge = await looksLikeChallenge(response);
      result = {
        ok: false,
        code: challenge ? 'challenge' : 'auth_required',
        message: `HTTP ${response.status}${challenge ? '（人机验证）' : ''}`,
        statusCode: response.status,
      };
    } else if (response.status === 429) {
      const retryAfterMs = parseRetryAfterMs(response.headers);
      result = {
        ok: false,
        code: 'rate_limited',
        message: 'HTTP 429',
        statusCode: 429,
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      };
    } else {
      result = {
        ok: false,
        code: 'http_error',
        message: `HTTP ${response.status}`,
        statusCode: response.status,
      };
    }
    noteActionResult(type, {
      ok: result.ok,
      code: result.ok ? undefined : result.code,
      statusCode: response.status,
    });
    return result;
  } catch (error) {
    const result: NativeActionResult = {
      ok: false,
      code: 'network_error',
      message: error instanceof Error ? error.message : String(error),
    };
    noteActionResult(type, { ok: false, code: 'network_error' });
    return result;
  }
}
