/**
 * 在推文动作栏（回复 / 转发 / 点赞 / 收藏 / 分享那一排）里加一个和 X 原生按钮一模一样的格子。
 *
 * 做法：复制动作栏里最后一个原生按钮的外层结构（分享 / 收藏这类不带计数的），只把图标换成
 * 自己的。这样宽度、间距、垂直对齐都跟着 X 的布局走，不用自己猜尺寸。React 的事件处理不随
 * cloneNode 带过来，所以复制出来的格子是「死」的，点击由我们自己接管。
 * 找不到可复制的原生按钮时，退回一个独立的圆形按钮。
 */

export const ACTION_SLOT_ATTR = 'data-fs-action';
export const ACTION_GROUP_CLASS = 'fs-act-group';
const SVG_NS = 'http://www.w3.org/2000/svg';
/** X 动作栏图标的尺寸（1.25em @ 15px） */
const ICON_SIZE = '18.75';

export interface ActionSlot {
  root: HTMLElement;
  button: HTMLButtonElement;
  /** 换图标；传字符串时显示文字（失败提示） */
  setContent(content: SVGSVGElement | string): void;
}

export const ACTION_ICONS = {
  /** 机器人脸：AI 味检测 */
  robot: [
    'M12 4v3',
    'M6 7.5h12A2 2 0 0 1 20 9.5v7a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-7a2 2 0 0 1 2-2Z',
    'M9.5 12.5v1.5',
    'M14.5 12.5v1.5',
    'M1.75 12v3',
    'M22.25 12v3',
  ],
  /** 用户 + 叉：拉黑 */
  userX: [
    'M15 19.5v-1.25A3.75 3.75 0 0 0 11.25 14.5h-5A3.75 3.75 0 0 0 2.5 18.25v1.25',
    'M8.75 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z',
    'M17.5 8l4 4',
    'M21.5 8l-4 4',
  ],
  /** 下载：媒体一键保存 */
  download: ['M12 4v11', 'm7.5 10.5 4.5 4.5 4.5-4.5', 'M5 19h14'],
  /** 串推阅读：展开整串纯净阅读 */
  unroll: [
    'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
    'M8 9h8',
    'M8 13h8',
    'M8 17h5',
  ],
  /** 端侧翻译：A↔文 */
  translate: [
    'M4 5h8',
    'M8 3v2',
    'M10.5 5c-.6 3.2-2.6 6-5.5 7.5',
    'M6 8.5c1.1 1.6 2.8 3 4.8 4',
    'm13 20 3.5-9 3.5 9',
    'M14.2 17h4.6',
  ],
  check: ['M20 6 9 17l-5-5'],
} as const;

/** X 风格的线条图标（细线，和原生图标同粗细）。 */
export function actionIcon(name: keyof typeof ACTION_ICONS): SVGSVGElement {
  const paths: readonly string[] = ACTION_ICONS[name];
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', ICON_SIZE);
  svg.setAttribute('height', ICON_SIZE);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('data-fs-icon', name);
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

function singleButtonTemplate(candidate: Element): Element | null {
  if (/\d/.test(candidate.textContent ?? '')) return null;
  const buttons = candidate.matches('button')
    ? [candidate]
    : [...candidate.querySelectorAll('button')];
  if (buttons.length === 1) {
    return buttons[0]!.querySelector('svg') ? candidate : null;
  }
  if (buttons.length > 1) {
    for (const sub of [...candidate.children].toReversed()) {
      const hit = singleButtonTemplate(sub);
      if (hit) return hit;
    }
  }
  return null;
}

function isOwnActionChild(node: Element): boolean {
  return (
    node.hasAttribute(ACTION_SLOT_ATTR) ||
    node.classList.contains(ACTION_GROUP_CLASS) ||
    node.hasAttribute('data-fs-views') ||
    node.classList.contains('fs-views')
  );
}

/** 找到新版 X 动作栏右侧包住「书签 + 分享」的多按钮紧凑容器（存在时自家按钮并入其中，避免被 justify-between 拉开空隙）。 */
function trailingActionCluster(group: Element): HTMLElement | null {
  const lastNative = [...group.children].toReversed().find((c) => !isOwnActionChild(c));
  if (!(lastNative instanceof HTMLElement)) return null;
  if (lastNative.querySelectorAll('button').length >= 2) return lastNative;
  return null;
}

/**
 * 把自家动作格子放进统一的紧凑组 `.fs-act-group`：
 * - 新版 X 右侧已有「书签 + 分享」容器时，直接并入其末尾，彻底避免 `justify-between` 把图标拉开巨大空隙；
 * - 否则挂在动作栏末尾，所有自家按钮依然紧贴成一组。
 */
export function mountActionSlot(group: Element, slotRoot: HTMLElement): HTMLElement {
  const cluster = trailingActionCluster(group);
  const host = cluster ?? group;
  let ownGroup = host.querySelector<HTMLElement>(`:scope > .${ACTION_GROUP_CLASS}`);
  if (!ownGroup) {
    ownGroup = document.createElement('div');
    ownGroup.className = ACTION_GROUP_CLASS;
    host.appendChild(ownGroup);
  }
  ownGroup.appendChild(slotRoot);
  return ownGroup;
}

/** 删除单个自家动作节点；如果所属 `.fs-act-group` 已空，顺手清掉空壳容器。 */
export function removeActionSlotElement(el: Element): void {
  const parent = el.parentElement;
  el.remove();
  if (parent?.classList.contains(ACTION_GROUP_CLASS) && parent.childElementCount === 0) {
    parent.remove();
  }
}

function nativeTemplate(group: Element): Element | null {
  const children = [...group.children].filter((c) => !isOwnActionChild(c));
  for (const child of children.toReversed()) {
    // 不复制带数字的（回复 / 转发 / 点赞 / 浏览），复制分享 / 收藏这类单颗纯图标按钮；
    // 新版 X 把书签与分享包在同一个右侧 flex 容器里，需下钻取单颗按钮，不能整组复制出两颗按钮。
    const hit = singleButtonTemplate(child);
    if (hit) return hit;
  }
  return null;
}

export function createActionSlot(group: Element, kind: string, label: string): ActionSlot {
  const template = nativeTemplate(group);
  let root: HTMLElement;
  let button: HTMLButtonElement;
  let iconHost: HTMLElement;
  const holder = document.createElement('span');
  holder.className = 'fs-act-ico';

  const native = template?.cloneNode(true) as HTMLElement | undefined;
  const nativeButton =
    native instanceof HTMLButtonElement ? native : native?.querySelector('button');
  const nativeSvg = nativeButton?.querySelector('svg');
  if (native && nativeButton && nativeSvg) {
    if (native === nativeButton) {
      root = document.createElement('div');
      root.appendChild(native);
    } else {
      root = native;
    }
    button = nativeButton;
    for (const node of [root, ...root.querySelectorAll('*')]) {
      for (const attr of Array.from(node.attributes)) {
        if (attr.name === 'id' || attr.name === 'href' || attr.name.startsWith('aria-')) {
          node.removeAttribute(attr.name);
        }
        if (['data-testid', 'data-engagement-action', 'data-slot'].includes(attr.name))
          node.removeAttribute(attr.name);
      }
    }
    nativeSvg.replaceWith(holder);
    iconHost = holder;
  } else {
    root = document.createElement('div');
    button = document.createElement('button');
    button.className = 'fs-act-fallback';
    button.appendChild(holder);
    root.appendChild(button);
    iconHost = holder;
  }
  root.setAttribute(ACTION_SLOT_ATTR, kind);
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  return {
    root,
    button,
    setContent(content) {
      if (typeof content === 'string') {
        const text = document.createElement('span');
        text.className = 'fs-act-text';
        text.textContent = content;
        iconHost.replaceChildren(text);
      } else {
        iconHost.replaceChildren(content);
      }
    },
  };
}

/**
 * 插进动作栏之后调用：按原生「收藏 → 分享」之间的实际间距，给自家格子补左边距，
 * 让新图标和原生图标等距。量不到（节点还没布局）时保留样式里的默认间距。
 */
export function alignActionSlot(root: HTMLElement): void {
  const parent = root.parentElement;
  if (!parent || parent.classList.contains(ACTION_GROUP_CLASS)) {
    root.style.marginLeft = '';
    return;
  }
  const group = parent;
  const natives = [...group.children].filter(
    (c) => !isOwnActionChild(c) && c.getBoundingClientRect().width > 0,
  );
  // 若原生末尾是多按钮容器（如新版 X 的「书签 + 分享」），natives.slice(-2) 量到的是宽间隙，绝不能叠到 marginLeft 上
  const lastNative = natives.at(-1);
  if (lastNative && lastNative.querySelectorAll('button').length >= 2) {
    root.style.marginLeft = '';
    return;
  }
  const [a, b] = natives.slice(-2);
  const prev = root.previousElementSibling;
  if (!a || !b || !prev) return;
  const nativeGap = b.getBoundingClientRect().left - a.getBoundingClientRect().right;
  const currentMargin = parseFloat(getComputedStyle(root).marginLeft) || 0;
  const currentGap = root.getBoundingClientRect().left - prev.getBoundingClientRect().right;
  if (!(nativeGap > 0 && nativeGap < 40) || root.getBoundingClientRect().width === 0) return;
  root.style.marginLeft = `${Math.max(0, currentMargin + nativeGap - currentGap)}px`;
}

/** 动作栏格子的公共样式（ensureStyles 里拼进去）。 */
export const ACTION_SLOT_CSS = `
  .${ACTION_GROUP_CLASS} {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
    margin-left: 2px;
  }
  [${ACTION_SLOT_ATTR}] {
    margin-left: 4px;
    --fs-act-fg: var(--fs-tone-accent-ink, var(--fs-tone-accent));
    --fs-act-bg: var(--fs-tone-accent-soft, var(--fs-tone-hover));
  }
  .${ACTION_GROUP_CLASS} [${ACTION_SLOT_ATTR}] { margin-left: 0; }
  [${ACTION_SLOT_ATTR}] .fs-act-ico {
    position: relative; display: inline-grid; place-items: center;
    min-width: 18.75px; height: 18.75px; color: var(--fs-tone-ink-faint);
    transition: color var(--fs-tone-dur-control) var(--fs-tone-ease);
  }
  [${ACTION_SLOT_ATTR}] .fs-act-ico svg { display: block; position: relative; }
  /* 悬停圆底，和 X 原生按钮同尺寸（34.75px） */
  [${ACTION_SLOT_ATTR}] .fs-act-ico::before {
    content: ""; position: absolute; left: 50%; top: 50%; width: 34.75px; height: 34.75px;
    margin: -17.375px 0 0 -17.375px; border-radius: 9999px; background: transparent;
    transition: background-color var(--fs-tone-dur-control) var(--fs-tone-ease);
  }
  [${ACTION_SLOT_ATTR}] button { cursor: pointer; }
  [${ACTION_SLOT_ATTR}] button:hover .fs-act-ico { color: var(--fs-act-fg); }
  [${ACTION_SLOT_ATTR}] button:hover .fs-act-ico::before { background: var(--fs-act-bg); }
  [${ACTION_SLOT_ATTR}] button:focus-visible { outline: none; }
  [${ACTION_SLOT_ATTR}] button:focus-visible .fs-act-ico::before { box-shadow: var(--fs-tone-focus); }
  [${ACTION_SLOT_ATTR}] .fs-act-text { position: relative; font: 600 12px/1 var(--fs-tone-sans); white-space: nowrap; }
  [${ACTION_SLOT_ATTR}] .fs-act-fallback {
    display: inline-grid; place-items: center; width: 34.75px; height: 34.75px; padding: 0;
    border: 0; background: transparent;
  }
  [${ACTION_SLOT_ATTR}="ai"] { --fs-act-fg: var(--fs-tone-ai-ink); --fs-act-bg: var(--fs-tone-ai-soft); }
  [${ACTION_SLOT_ATTR}="block"] { --fs-act-fg: var(--fs-tone-warning-ink); --fs-act-bg: var(--fs-tone-warning-soft); }
  [${ACTION_SLOT_ATTR}="media-download"],
  [${ACTION_SLOT_ATTR}="thread-unroll"],
  [${ACTION_SLOT_ATTR}="inline-translate"] {
    --fs-act-fg: var(--fs-tone-accent-ink, var(--fs-tone-accent));
    --fs-act-bg: var(--fs-tone-accent-soft, var(--fs-tone-hover));
  }
  /* 拉黑：平时不显示（位置照占，布局不跳），悬停这条推文才出现；进行中 / 完成 / 失败时常显 */
  [${ACTION_SLOT_ATTR}="block"] { opacity: 0; transition: opacity var(--fs-tone-dur-control) var(--fs-tone-ease); }
  article:hover [${ACTION_SLOT_ATTR}="block"],
  [${ACTION_SLOT_ATTR}="block"]:focus-within,
  [${ACTION_SLOT_ATTR}="block"]:has(button:not([data-fs-state="idle"])) { opacity: 1; }
  [${ACTION_SLOT_ATTR}="block"] button[data-fs-state="busy"] svg { animation: fs-pulse 1s ease-in-out infinite; }
  [${ACTION_SLOT_ATTR}="block"] button[data-fs-state="done"] .fs-act-ico { color: var(--fs-tone-warning-ink); }
  [${ACTION_SLOT_ATTR}="block"] button[data-fs-state="failed"] .fs-act-ico { color: var(--fs-tone-danger-ink); }
  @media (prefers-reduced-motion: reduce) {
    [${ACTION_SLOT_ATTR}] .fs-act-ico,
    [${ACTION_SLOT_ATTR}] .fs-act-ico::before,
    [${ACTION_SLOT_ATTR}="block"] { transition-duration: 0ms; }
    [${ACTION_SLOT_ATTR}="block"] button[data-fs-state="busy"] svg { animation: none; }
  }
`;
