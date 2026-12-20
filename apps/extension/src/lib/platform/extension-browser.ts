/**
 * WebExtension 运行时兼容层（Chrome ≤146、Chrome 147+、Firefox 与 Vitest mock）：
 * 1. `resolveExtensionBrowser()`：避免直接读 `globalThis.browser`（Chrome 146 及更早版本中为 `undefined`），
 *    优先返回带 `runtime.id` 的 `browser` 或 `chrome`，测试环境下兼容无 `runtime.id` 的 mock。
 * 2. `wrapMessageListener()`：兼容不支持从 `runtime.onMessage` 直接返回 `Promise` 的 Chrome ≤146；
 *    传入 `sendResponse` 时在 Promise settle 后回调并返回 `true`，忽略消息时同步返回 `undefined`，
 *    无 `sendResponse`（单测直接调用监听器）时原样返回 Promise。
 */
export function resolveExtensionBrowser<T = typeof browser>(): T | undefined {
  const g = globalThis as {
    browser?: { runtime?: { id?: string } };
    chrome?: { runtime?: { id?: string } };
  };
  if (g.browser?.runtime?.id) return g.browser as T;
  if (g.chrome?.runtime?.id) return g.chrome as T;
  return (g.browser ?? g.chrome) as T | undefined;
}

type MessageHandler<TMessage, TSender> = (message: TMessage, sender: TSender) => unknown;

export interface WrappedMessageListener<TMessage, TSender> {
  (
    message: TMessage,
    sender: TSender,
    sendResponse?: (response?: unknown) => void,
  ): boolean | Promise<unknown> | undefined;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

export function wrapMessageListener<TMessage = unknown, TSender = unknown>(
  handler: MessageHandler<TMessage, TSender>,
): WrappedMessageListener<TMessage, TSender> {
  return (message, sender, sendResponse) => {
    const result = handler(message, sender);
    if (isPromiseLike(result)) {
      if (typeof sendResponse === 'function') {
        void Promise.resolve(result).then(
          (value) => sendResponse(value),
          () => sendResponse(undefined),
        );
        return true;
      }
      return result as Promise<unknown>;
    }
    if (result !== undefined && typeof sendResponse === 'function') {
      sendResponse(result);
      return false;
    }
    return result as undefined;
  };
}
