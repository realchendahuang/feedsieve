/**
 * 内容脚本页面级共享 DOM Toast（复用 `.fs-toast` 样式，全局单实例防堆叠）：
 * 供文章编辑器、高级搜索助手与分享菜单共用，替代三处各自手搓的 Toast。
 */
export const PAGE_TOAST_CLASS = 'fs-toast';
export const DEFAULT_PAGE_TOAST_MS = 2_000;

export interface PageToastOptions {
  /** 自动消失时长（毫秒），默认 2000ms。 */
  durationMs?: number;
  /** 可选自定义元素 ID（便于既有定位与单测断言）。 */
  id?: string;
  /** 可选附加数据属性（如 `data-fs-search-toast`）。 */
  attr?: string;
}

let activeTimer: ReturnType<typeof setTimeout> | undefined;

/** 移除当前页面上所有共享 Toast 并取消自动消失定时器。 */
export function clearPageToast(): void {
  if (activeTimer !== undefined) {
    clearTimeout(activeTimer);
    activeTimer = undefined;
  }
  document.querySelectorAll(`.${PAGE_TOAST_CLASS}`).forEach((node) => node.remove());
}

/** 在页面底部居中展示单条瞬时状态提示，新提示自动替换旧提示不堆叠。 */
export function showPageToast(message: string, options: PageToastOptions = {}): HTMLElement {
  clearPageToast();
  const el = document.createElement('div');
  el.className = PAGE_TOAST_CLASS;
  if (options.id) el.id = options.id;
  if (options.attr) el.setAttribute(options.attr, '1');
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.setAttribute('aria-atomic', 'true');
  el.textContent = message;
  document.body.appendChild(el);
  const durationMs = options.durationMs ?? DEFAULT_PAGE_TOAST_MS;
  activeTimer = setTimeout(() => {
    activeTimer = undefined;
    el.remove();
  }, durationMs);
  return el;
}
