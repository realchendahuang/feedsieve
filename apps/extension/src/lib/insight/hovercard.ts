/**
 * 徽标悬停卡片：替代浏览器原生 title 小黄条，可以分行、对齐、跟随亮暗主题。
 *
 * 内容在悬停的那一刻才生成（resolve 回调），所以总是最新数据。
 * 全部文本走 textContent；卡片挂在 body 上、pointer-events: none，不影响页面交互。
 */
export const HOVERCARD_CLASS = 'fs-hovercard';
const SHOW_DELAY_MS = 120;
/** 存在可交互浮层、截图弹层或展开的 XDS 菜单时静默悬停卡，避免悬停小卡与浮层重叠抢焦点。 */
const ACTIVE_POPOVER_SELECTOR =
  '.fs-post-insight, .fs-note-popover, [data-fs-tweet-shot], [data-fs-shot-ui], [data-slot="xds-menu-content"]:not([data-closed]):not([data-state="closed"])';

function hasBlockingPopover(): boolean {
  return document.querySelector(ACTIVE_POPOVER_SELECTOR) !== null;
}

export interface HoverContent {
  title: string;
  rows: Array<[label: string, value: string]>;
  notes?: string[];
  footer?: string;
}

function place(element: HTMLElement, anchor: Element): void {
  const rect = anchor.getBoundingClientRect();
  const vw = Math.max(window.innerWidth, 240);
  const vh = Math.max(window.innerHeight, 240);
  const width = element.offsetWidth;
  const height = element.offsetHeight;
  const gap = 8;
  let top = rect.bottom + gap;
  if (top + height > vh - 8) top = rect.top - height - gap;
  top = Math.max(8, Math.min(top, vh - height - 8));
  const left = Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, vw - width - 8));
  element.style.top = `${Math.round(top)}px`;
  element.style.left = `${Math.round(left)}px`;
  element.setAttribute('data-open', '');
}

export function createHovercard(options: {
  /** 返回悬停目标对应的内容；不是我们的徽标时返回 null。 */
  resolve: (target: Element) => { anchor: Element; content: HoverContent } | null;
}) {
  let card: HTMLElement | null = null;
  let current: Element | null = null;
  let timer: number | undefined;

  function ensureCard(): HTMLElement {
    if (card?.isConnected) return card;
    card = document.createElement('div');
    card.className = HOVERCARD_CLASS;
    card.setAttribute('role', 'tooltip');
    document.body.appendChild(card);
    return card;
  }

  function render(content: HoverContent): HTMLElement {
    const element = ensureCard();
    element.replaceChildren();
    const title = document.createElement('div');
    title.className = 'fs-hc-title';
    title.textContent = content.title;
    element.appendChild(title);
    if (content.rows.length > 0) {
      const grid = document.createElement('div');
      grid.className = 'fs-hc-rows';
      for (const [label, value] of content.rows) {
        const l = document.createElement('span');
        l.className = 'fs-hc-label';
        l.textContent = label;
        const v = document.createElement('span');
        v.className = 'fs-hc-value';
        v.textContent = value;
        grid.append(l, v);
      }
      element.appendChild(grid);
    }
    for (const note of content.notes ?? []) {
      const n = document.createElement('div');
      n.className = 'fs-hc-note';
      n.textContent = note;
      element.appendChild(n);
    }
    if (content.footer) {
      const f = document.createElement('div');
      f.className = 'fs-hc-foot';
      f.textContent = content.footer;
      element.appendChild(f);
    }
    return element;
  }

  function hide(): void {
    window.clearTimeout(timer);
    current = null;
    card?.removeAttribute('data-open');
  }

  function activateTarget(target: Element | null, immediate = false): void {
    if (hasBlockingPopover()) {
      if (current) hide();
      return;
    }
    const hit = target ? options.resolve(target) : null;
    if (!hit) {
      if (current) hide();
      return;
    }
    if (hit.anchor === current) return;
    current = hit.anchor;
    window.clearTimeout(timer);
    const show = () => {
      if (current !== hit.anchor || !hit.anchor.isConnected || hasBlockingPopover()) return;
      // 悬停或聚焦那一刻再取一次，拿最新数据
      const fresh = options.resolve(hit.anchor) ?? hit;
      place(render(fresh.content), hit.anchor);
    };
    if (immediate) {
      show();
    } else {
      timer = window.setTimeout(show, SHOW_DELAY_MS);
    }
  }

  function onOver(event: MouseEvent): void {
    activateTarget(event.target instanceof Element ? event.target : null, false);
  }

  function onFocusIn(event: FocusEvent): void {
    activateTarget(event.target instanceof Element ? event.target : null, true);
  }

  function onFocusOut(event: FocusEvent): void {
    if (!current) return;
    const next = event.relatedTarget instanceof Element ? event.relatedTarget : null;
    if (next && current.contains(next)) return;
    hide();
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && current) hide();
  }

  let listening = false;

  function listen(): void {
    if (listening) return;
    listening = true;
    document.addEventListener('mouseover', onOver, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    window.addEventListener('blur', hide);
  }

  /** 扩展停用/重载时摘掉监听并撤掉节点：否则旧脚本会继续响应或在 DOM 留空壳。 */
  function unlisten(): void {
    if (!listening) return;
    listening = false;
    document.removeEventListener('mouseover', onOver, true);
    document.removeEventListener('focusin', onFocusIn, true);
    document.removeEventListener('focusout', onFocusOut, true);
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('scroll', hide, true);
    window.removeEventListener('resize', hide);
    window.removeEventListener('blur', hide);
    window.clearTimeout(timer);
    hide();
    card?.remove();
    card = null;
  }

  return { listen, unlisten, hide, render };
}
