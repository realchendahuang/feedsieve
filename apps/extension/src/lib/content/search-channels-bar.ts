/**
 * X 右侧栏「常驻频道（Saved Searches）」轻渲染模块（常驻内容脚本，绝不导入重弹窗块）。
 *
 * 挂载采用双路径策略（经 2026-11-23 真机 x.com 实测验证）：
 * - 路径 A（/home、/<profile>、详情页等侧栏含搜索框）：插在 position: fixed 搜索壳之后的常规流卡片栈顶部，
 *   跳过隐藏占位与第三方 data-plasmo-shadow-container，必要时补足吸顶顶距，绝不把搜索栏顶出视口。
 * - 路径 B（/search 页搜索框移入 primaryColumn，侧栏无 form[role="search"]）：直接定位侧栏「搜索过滤」或
 *   趋势/推荐关注所属卡片栈，插在最顶部，让用户在频道结果页一键无缝切到下一个频道。
 */
import type { UiLanguage } from '../platform/i18n';
import { isChannelSearchActive, xSearchUrl } from '../search/advanced';
import { savedChannelQueryText, type SavedSearchChannel } from '../settings/saved-searches';
import {
  SEARCH_ASSIST_SHARED_COPY,
  SEARCH_CHANNELS_ATTR,
  SEARCH_CHANNELS_CARD_CLASS,
} from './search-assist-shared';

const PRIMARY_OR_CHROME_SELECTOR = 'main, [data-testid="primaryColumn"], header, [role="dialog"]';
const THIRD_PARTY_PLACEHOLDER_SELECTOR = '[data-plasmo-shadow-container]';
const SIDEBAR_ANCHOR_SELECTORS = [
  '[role="radiogroup"]',
  'a[href*="/search-advanced"]',
  'section[role="region"]',
  'h1, h2, h3, [role="heading"]',
  'a[href*="/tos"]',
] as const;

export interface SidebarCardMountTarget {
  parent: HTMLElement;
  before: Element | null;
  fixedSearchShell: HTMLElement | null;
}

function isHiddenElement(el: Element): boolean {
  if (el.hasAttribute('hidden')) return true;
  if (el instanceof HTMLElement && el.style.display === 'none') return true;
  return getComputedStyle(el).display === 'none';
}

function isFixedPosition(el: Element): boolean {
  if (el instanceof HTMLElement && el.style.position === 'fixed') return true;
  return getComputedStyle(el).position === 'fixed';
}

function hasFixedAncestor(el: Element, stopAt: Element | null): boolean {
  let node: Element | null = el;
  while (node && node !== stopAt && node !== document.body) {
    if (isFixedPosition(node)) return true;
    node = node.parentElement;
  }
  return false;
}

function isThirdPartyPlaceholder(el: Element): boolean {
  return el.matches(THIRD_PARTY_PLACEHOLDER_SELECTOR);
}

function isEmptyPlaceholder(el: Element): boolean {
  return el.childElementCount === 0 && (el.textContent ?? '').trim().length === 0;
}

function findSidebarRoot(): HTMLElement | null {
  const legacy = document.querySelector<HTMLElement>('[data-testid="sidebarColumn"]');
  if (legacy && !isHiddenElement(legacy)) return legacy;

  const asides = [
    ...document.querySelectorAll<HTMLElement>('aside, [role="complementary"]'),
  ].filter((aside) => !aside.closest(PRIMARY_OR_CHROME_SELECTOR) && !isHiddenElement(aside));
  if (asides.length === 0) return null;
  return (
    asides.find((aside) =>
      Boolean(
        aside.querySelector(
          'form[role="search"], section[role="region"], [role="radiogroup"], a[href*="/search-advanced"], a[href*="/tos"]',
        ),
      ),
    ) ?? asides[0]!
  );
}

function visibleFlowChildren(container: HTMLElement): Element[] {
  return [...container.children].filter(
    (child) =>
      !child.hasAttribute(SEARCH_CHANNELS_ATTR) &&
      !isHiddenElement(child) &&
      !isFixedPosition(child) &&
      !isThirdPartyPlaceholder(child) &&
      !isEmptyPlaceholder(child),
  );
}

/** 定位 X 右侧栏常规流卡片栈与插入点（兼容旧版 sidebarColumn、新版 <aside>、/home 与 /search）。 */
export function findSidebarCardMount(): SidebarCardMountTarget | null {
  const root = findSidebarRoot();
  if (!root) return null;

  // 路径 A：侧栏内含搜索表单或 XDS combobox 搜索壳（/home、/<profile>、详情页等）
  const form =
    root.querySelector<HTMLElement>('form[role="search"]') ??
    root.querySelector<HTMLElement>('[role="search"]:has(input)') ??
    root.querySelector<HTMLElement>('[data-slot="xds-combobox-input-group"]:has(input)');
  if (form) {
    let fixedShell: HTMLElement | null = null;
    let cursor: HTMLElement | null = form;
    while (cursor && cursor !== root) {
      if (isFixedPosition(cursor)) fixedShell = cursor;
      cursor = cursor.parentElement;
    }

    if (fixedShell && fixedShell.parentElement && root.contains(fixedShell.parentElement)) {
      const stack = fixedShell.parentElement;
      if (!hasFixedAncestor(stack, root)) {
        let sibling = fixedShell.nextElementSibling;
        while (
          sibling &&
          (sibling.hasAttribute(SEARCH_CHANNELS_ATTR) ||
            isHiddenElement(sibling) ||
            isFixedPosition(sibling) ||
            isThirdPartyPlaceholder(sibling) ||
            isEmptyPlaceholder(sibling))
        ) {
          sibling = sibling.nextElementSibling;
        }
        return { parent: stack, before: sibling, fixedSearchShell: fixedShell };
      }
    }

    // 新版无 fixed 壳的右侧 <aside>：插在搜索表单所属块后面
    let searchBlock: HTMLElement = form;
    while (
      searchBlock.parentElement &&
      searchBlock.parentElement !== root &&
      searchBlock.parentElement.children.length === 1
    ) {
      searchBlock = searchBlock.parentElement;
    }
    const stack = searchBlock.parentElement;
    if (stack && !hasFixedAncestor(stack, root)) {
      let sibling = searchBlock.nextElementSibling;
      while (sibling && sibling.hasAttribute(SEARCH_CHANNELS_ATTR)) {
        sibling = sibling.nextElementSibling;
      }
      return { parent: stack, before: sibling, fixedSearchShell: null };
    }
  }

  // 路径 B：侧栏内无搜索表单（典型为 /search 页，搜索框移去了 primaryColumn）
  let anchor: Element | null = null;
  for (const selector of SIDEBAR_ANCHOR_SELECTORS) {
    for (const candidate of root.querySelectorAll(selector)) {
      if (
        candidate.closest(`[${SEARCH_CHANNELS_ATTR}], ${THIRD_PARTY_PLACEHOLDER_SELECTOR}`) ||
        isHiddenElement(candidate)
      ) {
        continue;
      }
      anchor = candidate;
      break;
    }
    if (anchor) break;
  }

  if (anchor) {
    let node: HTMLElement | null = anchor.parentElement;
    let fallbackStack: HTMLElement | null = null;
    while (node && root.contains(node)) {
      if (!hasFixedAncestor(node, root)) {
        const flow = visibleFlowChildren(node);
        if (!fallbackStack && flow.length >= 1) fallbackStack = node;
        if (flow.length >= 2) {
          return { parent: node, before: flow[0] ?? null, fixedSearchShell: null };
        }
      }
      if (node === root) break;
      node = node.parentElement;
    }
    if (fallbackStack) {
      const flow = visibleFlowChildren(fallbackStack);
      return { parent: fallbackStack, before: flow[0] ?? null, fixedSearchShell: null };
    }
  }

  if (!isFixedPosition(root)) {
    const flow = visibleFlowChildren(root);
    return { parent: root, before: flow[0] ?? null, fixedSearchShell: null };
  }
  return null;
}

function plusIcon(): SVGSVGElement {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.1');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M12 5v14', 'M5 12h14']) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

export interface SearchChannelsBarDeps {
  getLanguage: () => UiLanguage;
  isVisible: () => boolean;
  getPath: () => string;
  getSearch: () => string;
  getChannels: () => readonly SavedSearchChannel[];
  navigate: (url: string) => void;
  onOpenDialog: () => void;
}

export interface SearchChannelsBar {
  sync(): void;
  invalidate(): void;
  stop(): void;
  mounted(): boolean;
}

function channelUrl(channel: SavedSearchChannel): string {
  return xSearchUrl(savedChannelQueryText(channel.query), channel.query.sort);
}

export function createSearchChannelsBar(deps: SearchChannelsBarDeps): SearchChannelsBar {
  let card: HTMLElement | null = null;
  let renderedSignature = '';

  function removeCard(): void {
    card?.remove();
    card = null;
    renderedSignature = '';
  }

  function buildCard(channels: readonly SavedSearchChannel[], language: UiLanguage): HTMLElement {
    const c = SEARCH_ASSIST_SHARED_COPY[language];
    const section = document.createElement('section');
    section.className = SEARCH_CHANNELS_CARD_CLASS;
    section.setAttribute(SEARCH_CHANNELS_ATTR, '1');
    section.setAttribute('aria-label', c.channelsTitle);

    const head = document.createElement('div');
    head.className = 'fs-ch-head';
    const title = document.createElement('span');
    title.className = 'fs-ch-title';
    title.textContent = c.channelsTitle;

    const actions = document.createElement('div');
    actions.className = 'fs-ch-actions';

    const help = document.createElement('span');
    help.className = 'fs-adv-help';
    help.textContent = '!';
    help.setAttribute('role', 'img');
    help.setAttribute('tabindex', '0');
    help.setAttribute('aria-label', c.channelsHelp);
    help.setAttribute('data-fs-tip', c.channelsHelp);
    help.setAttribute('data-fs-tip-title', c.channelsHelpTitle);
    help.setAttribute('data-fs-tip-footer', c.channelsToggleFooter);

    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'fs-ch-add';
    add.setAttribute('aria-label', c.channelsAdd);
    add.setAttribute('title', c.channelsAdd);
    add.appendChild(plusIcon());
    add.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      deps.onOpenDialog();
    });

    actions.append(help, add);
    head.append(title, actions);

    const list = document.createElement('div');
    list.className = 'fs-ch-list';
    for (const channel of channels) {
      const chip = document.createElement('a');
      chip.className = 'fs-ch-chip';
      chip.href = channelUrl(channel);
      chip.setAttribute('data-fs-color', channel.color);
      chip.setAttribute('data-fs-channel-id', channel.id);

      const dot = document.createElement('span');
      dot.className = 'fs-ch-dot';
      dot.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.className = 'fs-ch-name';
      name.textContent = channel.name;
      chip.append(dot, name);

      chip.addEventListener('click', (event) => {
        const freshUrl = channelUrl(channel);
        chip.href = freshUrl;
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        event.preventDefault();
        deps.navigate(freshUrl);
      });
      list.appendChild(chip);
    }

    section.append(head, list);
    return section;
  }

  function updateActiveState(channels: readonly SavedSearchChannel[]): void {
    if (!card) return;
    const pathname = deps.getPath();
    const search = deps.getSearch();
    const now = Date.now();
    const byId = new Map(channels.map((channel) => [channel.id, channel]));
    for (const chip of card.querySelectorAll<HTMLAnchorElement>('.fs-ch-chip')) {
      const id = chip.getAttribute('data-fs-channel-id');
      const channel = id ? byId.get(id) : undefined;
      if (!channel) continue;
      const active = isChannelSearchActive(channel.query, pathname, search, now);
      chip.setAttribute('data-active', active ? 'true' : 'false');
      if (active) chip.setAttribute('aria-current', 'page');
      else chip.removeAttribute('aria-current');
      chip.href = channelUrl(channel);
    }
  }

  function syncOffset(fixedSearchShell: HTMLElement | null): void {
    if (!card) return;
    if (!fixedSearchShell) {
      card.removeAttribute('data-fs-ch-offset');
      return;
    }
    const fixedRect = fixedSearchShell.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    if (fixedRect.height > 0 && cardRect.height > 0 && cardRect.top < fixedRect.bottom + 4) {
      card.setAttribute('data-fs-ch-offset', '1');
    } else if (cardRect.height > 0 && cardRect.top >= fixedRect.bottom + 52) {
      card.removeAttribute('data-fs-ch-offset');
    }
  }

  function sync(): void {
    const channels = deps.getChannels();
    if (!deps.isVisible() || channels.length === 0) {
      removeCard();
      return;
    }
    const target = findSidebarCardMount();
    if (!target) {
      removeCard();
      return;
    }
    const language = deps.getLanguage();
    const signature = `${language}|${channels.map((ch) => `${ch.id}:${ch.updatedAt}:${ch.name}:${ch.color}`).join(',')}`;
    if (!card || renderedSignature !== signature) {
      const nextCard = buildCard(channels, language);
      if (card?.isConnected) card.replaceWith(nextCard);
      card = nextCard;
      renderedSignature = signature;
    }
    if (card.parentElement !== target.parent) {
      if (target.before && target.before.parentElement === target.parent) {
        target.parent.insertBefore(card, target.before);
      } else {
        target.parent.appendChild(card);
      }
    }
    updateActiveState(channels);
    syncOffset(target.fixedSearchShell);
  }

  return {
    sync,
    invalidate() {
      renderedSignature = '';
      sync();
    },
    stop() {
      removeCard();
    },
    mounted: () => Boolean(card?.isConnected),
  };
}
