/**
 * X 原生「复制链接」单次武装清洗桥（MAIN world）。
 *
 * 借鉴 Control Panel for Twitter v5 并去掉对 X 内部 React Router 的依赖：
 * - 平时绝不猴补 `navigator.clipboard`，也不常驻拦截 `copy` 事件；
 * - 仅当用户点击/键盘触发原生菜单项（排除自家 `data-fs-share-item`）的那一帧（0ms 窗口），
 *   同时武装：
 *   1. 旧版 `rweb`：捕获阶段一次性 `copy` 监听，清洗 `execCommand('copy')` 选区；
 *   2. 新版 `xweb` / XDS：临时 `Object.defineProperty(navigator.clipboard, 'writeText', ...)`，
 *      命中调用或下一宏任务（`setTimeout(0)`）立即恢复原描述符；
 * - 配置由 ISOLATED world 通过 CustomEvent JSON 下发，目标预览域名在 MAIN world 侧
 *   用硬编码白名单二次校验，防止页面脚本伪造事件把链接劫持到任意域名。
 */
import {
  ALLOWED_PREVIEW_HOSTS,
  isNativeLinkCleanMode,
  transformCopiedXUrl,
  type NativeLinkCleanMode,
} from '../insight/tweet-link';

export const LINK_CLEAN_CONFIG_EVENT = 'feedsieve:link-clean-config';
export const LINK_CLEAN_READY_EVENT = 'feedsieve:link-clean-ready';
export const LINK_CLEAN_BRIDGE_MARKER = '__feedsieveLinkCleanBridge';

const OWN_SHARE_ITEM_ATTR = 'data-fs-share-item';
const NATIVE_MENU_ITEM_SELECTOR =
  '[role="menuitem"], [data-slot="xds-menu-item"], [data-testid="sheetDialog"] button, [data-testid="sheetDialog"] [role="button"], [data-base-ui-portal] [role="dialog"] button, [data-base-ui-portal] [role="dialog"] [role="button"]';
const NATIVE_MENU_CONTAINER_SELECTOR =
  '[role="menu"], [data-testid="Dropdown"], [data-slot="xds-menu-content"], [data-testid="sheetDialog"], [data-base-ui-portal] [role="dialog"]';
/** 命中首次 copy/writeText 即刻撤防；未命中时 300ms 后自动撤防，兼容 React 异步过渡与 pointerup 触发。 */
const ARM_TIMEOUT_MS = 300;

export interface LinkCleanBridgeConfig {
  mode: NativeLinkCleanMode;
  previewHost: string | null;
}

export interface LinkCleanBridgeState {
  installedAt: number;
  cleaned: number;
  errors: number;
}

export interface LinkCleanBridge {
  readonly state: LinkCleanBridgeState;
  getConfig(): LinkCleanBridgeConfig;
  detach(): void;
}

export interface LinkCleanBridgeWindow {
  navigator?: {
    clipboard?: {
      writeText?: (text: string) => Promise<void>;
    };
  };
  getSelection?: () => { toString(): string } | null;
  setTimeout: (fn: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
  [key: string]: unknown;
}

const noop = (): void => {};

export interface LinkCleanBridgeOptions {
  window: LinkCleanBridgeWindow;
  document: Document;
  now?: () => number;
}

function isBridge(value: unknown): value is LinkCleanBridge {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as LinkCleanBridge).detach === 'function' &&
    typeof (value as LinkCleanBridge).getConfig === 'function'
  );
}

export function parseLinkCleanConfig(detail: unknown): LinkCleanBridgeConfig | null {
  let raw: unknown = detail;
  if (typeof detail === 'string') {
    try {
      raw = JSON.parse(detail);
    } catch {
      return null;
    }
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (!isNativeLinkCleanMode(record.mode)) return null;
  const previewHost =
    typeof record.previewHost === 'string' && ALLOWED_PREVIEW_HOSTS.has(record.previewHost)
      ? record.previewHost
      : null;
  return { mode: record.mode, previewHost };
}

function isNativeMenuActivation(event: Event): boolean {
  if (event.type === 'pointerdown' || event.type === 'pointerup') {
    const pe = event as PointerEvent;
    if (pe.button !== 0 && pe.pointerType === 'mouse') return false;
  } else if (event.type === 'click') {
    if ((event as MouseEvent).button !== 0) return false;
  } else if (event.type === 'keydown' || event.type === 'keyup') {
    const key = (event as KeyboardEvent).key;
    if (key !== 'Enter' && key !== ' ') return false;
  } else {
    return false;
  }
  const rawTarget = event.target as Partial<Element & Node> | null;
  const target =
    rawTarget && typeof rawTarget.closest === 'function'
      ? rawTarget
      : (rawTarget?.parentElement ?? null);
  if (!target || typeof target.closest !== 'function') return false;
  const item = target.closest(NATIVE_MENU_ITEM_SELECTOR);
  if (!item) return false;
  if (item.getAttribute('aria-disabled') === 'true' || item.hasAttribute('data-disabled')) {
    return false;
  }
  if (item.hasAttribute(OWN_SHARE_ITEM_ATTR)) return false;
  return Boolean(item.closest(NATIVE_MENU_CONTAINER_SELECTOR));
}

function readSelectedCopyText(win: LinkCleanBridgeWindow, doc: Document): string {
  const selection = win.getSelection?.()?.toString() ?? '';
  if (selection) return selection;
  const active = doc.activeElement;
  if (
    active &&
    (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT') &&
    'value' in active
  ) {
    const input = active as HTMLTextAreaElement | HTMLInputElement;
    const start = input.selectionStart ?? 0;
    const end = input.selectionEnd ?? input.value.length;
    return input.value.slice(start, end);
  }
  return '';
}

export function installLinkCleanBridge(options: LinkCleanBridgeOptions): LinkCleanBridge {
  const win = options.window;
  const doc = options.document;
  const existing = win[LINK_CLEAN_BRIDGE_MARKER];
  if (isBridge(existing)) return existing;

  const now = options.now ?? (() => Date.now());
  const state: LinkCleanBridgeState = {
    installedAt: now(),
    cleaned: 0,
    errors: 0,
  };
  let config: LinkCleanBridgeConfig = { mode: 'off', previewHost: null };
  let activeListeners = false;
  let disarmCurrent: () => void = noop;

  function armOnce(): void {
    disarmCurrent();
    const armedConfig: LinkCleanBridgeConfig = { ...config };
    if (armedConfig.mode === 'off') return;

    let armed = true;
    let timer: number | undefined;

    const clipboard = win.navigator?.clipboard;
    const originalWriteText =
      clipboard && typeof clipboard.writeText === 'function' ? clipboard.writeText : null;
    const originalDescriptor =
      clipboard && originalWriteText
        ? Object.getOwnPropertyDescriptor(clipboard, 'writeText')
        : undefined;
    let wrappedWriteText: ((text: string) => Promise<void>) | null = null;

    function disarm(): void {
      if (!armed) return;
      armed = false;
      if (timer !== undefined) {
        win.clearTimeout(timer);
        timer = undefined;
      }
      doc.removeEventListener('copy', onCopy, true);
      if (clipboard && wrappedWriteText && clipboard.writeText === wrappedWriteText) {
        try {
          if (originalDescriptor) {
            Object.defineProperty(clipboard, 'writeText', originalDescriptor);
          } else {
            delete clipboard.writeText;
          }
        } catch {
          state.errors += 1;
        }
      }
      if (disarmCurrent === disarm) disarmCurrent = noop;
    }

    function onCopy(copyEvent: Event): void {
      const wasArmed = armed;
      disarm();
      if (!wasArmed) return;
      try {
        const ce = copyEvent as ClipboardEvent;
        if (!ce.clipboardData) return;
        const selected = readSelectedCopyText(win, doc);
        if (!selected) return;
        const cleaned = transformCopiedXUrl(selected, armedConfig);
        if (cleaned === selected) return;
        ce.clipboardData.setData('text/plain', cleaned);
        ce.preventDefault();
        state.cleaned += 1;
      } catch {
        state.errors += 1;
      }
    }

    doc.addEventListener('copy', onCopy, true);

    if (clipboard && originalWriteText) {
      wrappedWriteText = function writeText(this: unknown, value: string): Promise<void> {
        const wasArmed = armed;
        disarm();
        let next = value;
        if (wasArmed && typeof value === 'string') {
          try {
            next = transformCopiedXUrl(value, armedConfig);
            if (next !== value) state.cleaned += 1;
          } catch {
            state.errors += 1;
            next = value;
          }
        }
        return originalWriteText.call(this, next);
      };
      try {
        Object.defineProperty(clipboard, 'writeText', {
          configurable: true,
          writable: true,
          value: wrappedWriteText,
        });
      } catch {
        wrappedWriteText = null;
      }
    }

    disarmCurrent = disarm;
    timer = win.setTimeout(disarm, ARM_TIMEOUT_MS);
  }

  function onMenuEvent(event: Event): void {
    if (config.mode === 'off') return;
    try {
      if (isNativeMenuActivation(event)) armOnce();
    } catch {
      state.errors += 1;
    }
  }

  function syncListeners(): void {
    const shouldListen = config.mode !== 'off';
    if (shouldListen === activeListeners) return;
    activeListeners = shouldListen;
    if (shouldListen) {
      doc.addEventListener('pointerdown', onMenuEvent, true);
      doc.addEventListener('pointerup', onMenuEvent, true);
      doc.addEventListener('click', onMenuEvent, true);
      doc.addEventListener('keydown', onMenuEvent, true);
      doc.addEventListener('keyup', onMenuEvent, true);
    } else {
      disarmCurrent();
      doc.removeEventListener('pointerdown', onMenuEvent, true);
      doc.removeEventListener('pointerup', onMenuEvent, true);
      doc.removeEventListener('click', onMenuEvent, true);
      doc.removeEventListener('keydown', onMenuEvent, true);
      doc.removeEventListener('keyup', onMenuEvent, true);
    }
  }

  function onConfigEvent(event: Event): void {
    const parsed = parseLinkCleanConfig((event as CustomEvent).detail);
    if (!parsed) return;
    config = parsed;
    syncListeners();
  }

  doc.addEventListener(LINK_CLEAN_CONFIG_EVENT, onConfigEvent);

  const handle: LinkCleanBridge = {
    get state() {
      return state;
    },
    getConfig() {
      return { ...config };
    },
    detach() {
      config = { mode: 'off', previewHost: null };
      syncListeners();
      doc.removeEventListener(LINK_CLEAN_CONFIG_EVENT, onConfigEvent);
      if (win[LINK_CLEAN_BRIDGE_MARKER] === handle) {
        delete win[LINK_CLEAN_BRIDGE_MARKER];
      }
    },
  };

  win[LINK_CLEAN_BRIDGE_MARKER] = handle;
  try {
    doc.dispatchEvent(new CustomEvent(LINK_CLEAN_READY_EVENT));
  } catch {
    // 非标准文档环境下静默忽略就绪广播
  }
  return handle;
}
