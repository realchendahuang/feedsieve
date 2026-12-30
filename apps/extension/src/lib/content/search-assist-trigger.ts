/**
 * X 搜索框的高级搜索轻入口与右侧栏常驻频道协调器（常驻内容脚本）：
 * 只负责把小按钮挂进搜索胶囊、渲染极轻量的右侧栏常驻频道条、处理悬停说明和地址变化；
 * 用户点击按钮或「+」后才通过 loadDialog 按需加载完整的 20KB+ 高级搜索表单弹窗。
 */
import { createHovercard } from '../insight/hovercard';
import type { UiLanguage } from '../platform/i18n';
import {
  createSavedSearchChannel,
  deleteSavedSearchChannel,
  getSavedSearchChannels,
  moveSavedSearchChannel,
  savedChannelQueryText,
  subscribeSavedSearchChannels,
  updateSavedSearchChannel,
  type ChannelColorId,
  type CreateChannelResult,
  type SavedSearchChannel,
  type SavedSearchQuery,
  type UpdateChannelResult,
} from '../settings/saved-searches';
import type { SearchAssistPrefs } from '../settings/search-assist';
import type { SearchAssistDialogController, SearchAssistDialogDeps } from './search-assist-dialog';
import {
  navigateXUrl,
  SEARCH_ASSIST_SHARED_COPY,
  SEARCH_ASSIST_TRIGGER_CLASS,
  type SearchDialogOpenOptions,
} from './search-assist-shared';
import { createSearchChannelsBar } from './search-channels-bar';

const SEARCH_FORM_SELECTORS = [
  '[data-testid="sidebarColumn"] form[role="search"]',
  'aside form[role="search"]',
  '[role="complementary"] form[role="search"]',
  'aside [role="search"]',
  'aside [data-slot="xds-combobox-input-group"]',
  'form[role="search"]',
  '[role="search"]',
  '[data-slot="xds-combobox-input-group"]',
] as const;

const XDS_COMBOBOX_GROUP_SELECTOR = '[data-slot="xds-combobox-input-group"]';
const SEARCH_LABEL_SELECTOR = '[data-testid="SearchBox_Search_Input_label"]';

export type SearchAssistDialogFactory = (
  deps: SearchAssistDialogDeps,
) => SearchAssistDialogController;

export interface SearchChannelsStoreAdapter {
  load?: () => Promise<SavedSearchChannel[]>;
  subscribe?: (onChange: (channels: SavedSearchChannel[]) => void) => () => void;
  create?: (input: {
    name: string;
    color: ChannelColorId;
    query: SavedSearchQuery;
  }) => Promise<CreateChannelResult>;
  update?: (
    id: string,
    patch: { name?: string; color?: ChannelColorId; query?: SavedSearchQuery },
  ) => Promise<UpdateChannelResult>;
  remove?: (id: string) => Promise<SavedSearchChannel[]>;
  move?: (id: string, delta: -1 | 1) => Promise<SavedSearchChannel[]>;
}

export interface SearchAssistTriggerDeps {
  getLanguage: () => UiLanguage;
  isEnabled: () => boolean;
  isSidebarChannelsEnabled?: () => boolean;
  getPath?: () => string;
  getSearch?: () => string;
  openUrl?: (url: string) => void;
  openTab?: (url: string) => void;
  loadPrefs?: () => Promise<SearchAssistPrefs>;
  savePrefs?: (prefs: SearchAssistPrefs) => Promise<void>;
  channelsStore?: SearchChannelsStoreAdapter;
  loadDialog: () => SearchAssistDialogFactory | Promise<SearchAssistDialogFactory>;
}

export interface SearchAssist {
  tick(): void;
  stop(): void;
  /** 测试用：搜索胶囊入口是否还在页面上。 */
  mounted(): boolean;
  /** 测试用：右侧栏常驻频道卡片是否还在页面上。 */
  channelsMounted(): boolean;
  /** 测试用：弹窗是否打开。 */
  isOpen(): boolean;
}

function findSearchForm(): HTMLElement | null {
  for (const selector of SEARCH_FORM_SELECTORS) {
    for (const host of document.querySelectorAll<HTMLElement>(selector)) {
      if (host.querySelector('input')) return host;
    }
  }
  return null;
}

function findSearchSlot(host: HTMLElement): HTMLElement | null {
  if (host.matches(XDS_COMBOBOX_GROUP_SELECTOR)) return host;
  return (
    host.querySelector<HTMLElement>(XDS_COMBOBOX_GROUP_SELECTOR) ??
    host.querySelector<HTMLElement>(SEARCH_LABEL_SELECTOR) ??
    host.querySelector<HTMLElement>('label') ??
    host.querySelector<HTMLInputElement>('input')?.parentElement ??
    null
  );
}

function slidersIcon(): SVGSVGElement {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M4 7h10', 'M18 7h2', 'M4 17h4', 'M12 17h8', 'M16 5v4', 'M10 15v4']) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

export function createSearchAssistTrigger(deps: SearchAssistTriggerDeps): SearchAssist {
  const getPath = deps.getPath ?? (() => location.pathname);
  const getSearch = deps.getSearch ?? (() => location.search);
  const isSidebarChannelsEnabled = deps.isSidebarChannelsEnabled ?? (() => true);
  const openUrl = (url: string): void => navigateXUrl(url, deps.openUrl);
  const openTab: (url: string) => void =
    deps.openTab ??
    ((url: string) => {
      window.open(url, '_blank', 'noopener');
    });

  const loadChannels = deps.channelsStore?.load ?? getSavedSearchChannels;
  const subscribeChannels = deps.channelsStore?.subscribe ?? subscribeSavedSearchChannels;

  let channels: SavedSearchChannel[] = [];
  let trigger: HTMLButtonElement | null = null;
  let renderedLanguage: UiLanguage | null = null;
  let lastLocation = '';
  let destroyed = false;
  let dialog: SearchAssistDialogController | null = null;
  let dialogPromise: Promise<SearchAssistDialogController> | null = null;
  let unsubscribeChannels: (() => void) | null = null;

  const copy = () => SEARCH_ASSIST_SHARED_COPY[deps.getLanguage()];

  const tips = createHovercard({
    resolve: (target) => {
      const channelChip = target.closest<HTMLElement>('[data-fs-channel-id]');
      const channelId = channelChip?.getAttribute('data-fs-channel-id');
      if (channelChip && channelId) {
        const channel = channels.find((item) => item.id === channelId);
        if (!channel) return null;
        const c = copy();
        const rows: Array<[string, string]> = [
          [c.hoverSortLabel, c.sortLabels[channel.query.sort]],
        ];
        if (channel.query.timeRange !== 'any') {
          rows.push([c.hoverTimeLabel, c.timeRangeLabels[channel.query.timeRange]]);
        }
        return {
          anchor: channelChip,
          content: {
            title: channel.name,
            rows,
            notes: [savedChannelQueryText(channel.query)],
            footer: c.channelsToggleFooter,
          },
        };
      }

      const el = target.closest<HTMLElement>('[data-fs-tip]');
      const note = el?.getAttribute('data-fs-tip');
      if (!el || !note) return null;
      return {
        anchor: el,
        content: {
          title: el.getAttribute('data-fs-tip-title') ?? copy().helpTitle,
          rows: [],
          notes: [note],
          footer: el.getAttribute('data-fs-tip-footer') ?? copy().toggleFooter,
        },
      };
    },
  });
  tips.listen();

  function applyChannels(next: SavedSearchChannel[]): void {
    channels = next;
    if (destroyed) return;
    channelsBar.sync();
    dialog?.syncChannels(channels);
  }

  const channelsBar = createSearchChannelsBar({
    getLanguage: deps.getLanguage,
    isVisible: () => !destroyed && deps.isEnabled() && isSidebarChannelsEnabled(),
    getPath,
    getSearch,
    getChannels: () => channels,
    navigate: (url) => {
      tips.hide();
      openUrl(url);
      syncLocation();
      channelsBar.sync();
    },
    onOpenDialog: () => openDialog(),
  });

  const dialogDeps = (): SearchAssistDialogDeps => ({
    getLanguage: deps.getLanguage,
    isEnabled: deps.isEnabled,
    getPath,
    getSearch,
    openUrl,
    openTab,
    loadPrefs: deps.loadPrefs,
    savePrefs: deps.savePrefs,
    getChannels: () => channels,
    createChannel: deps.channelsStore?.create ?? createSavedSearchChannel,
    updateChannel: deps.channelsStore?.update ?? updateSavedSearchChannel,
    deleteChannel: deps.channelsStore?.remove ?? deleteSavedSearchChannel,
    moveChannel: deps.channelsStore?.move ?? moveSavedSearchChannel,
    onChannelsChanged: applyChannels,
    onExpandedChange: (expanded) => trigger?.setAttribute('aria-expanded', String(expanded)),
    hideTips: () => tips.hide(),
  });

  function createDialog(factory: SearchAssistDialogFactory): SearchAssistDialogController {
    dialog = factory(dialogDeps());
    return dialog;
  }

  function openDialog(options?: SearchDialogOpenOptions): void {
    if (destroyed || !deps.isEnabled()) return;
    if (dialog) {
      dialog.open(options);
      return;
    }
    const result = deps.loadDialog();
    if (typeof result === 'function') {
      createDialog(result).open(options);
      return;
    }
    dialogPromise ??= result
      .then(async (factory) => {
        const instance = createDialog(factory);
        await instance.ready();
        return instance;
      })
      .catch((error) => {
        dialogPromise = null;
        throw error;
      });
    void dialogPromise
      .then((instance) => {
        if (!destroyed && deps.isEnabled()) instance.open(options);
      })
      .catch((error) => {
        console.error('[FeedSieve] 高级搜索弹窗加载失败:', error);
      });
  }

  function buildTrigger(): HTMLButtonElement {
    const c = copy();
    const button = document.createElement('button');
    button.type = 'button';
    button.className = SEARCH_ASSIST_TRIGGER_CLASS;
    button.setAttribute('aria-label', c.trigger);
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('data-fs-tip', c.triggerHelp);
    button.setAttribute('data-fs-tip-title', c.helpTitle);
    button.appendChild(slidersIcon());
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openDialog();
    });
    return button;
  }

  function ensureMounted(): void {
    if (destroyed || !deps.isEnabled()) {
      dialog?.close();
      trigger?.remove();
      trigger = null;
      channelsBar.stop();
      renderedLanguage = null;
      return;
    }
    const form = findSearchForm();
    const slot = form ? findSearchSlot(form) : null;
    if (!form || !slot) {
      trigger?.remove();
      trigger = null;
    } else {
      if (!trigger) trigger = buildTrigger();
      if (
        trigger.parentElement !== slot ||
        (slot.matches(XDS_COMBOBOX_GROUP_SELECTOR) && slot.lastElementChild !== trigger)
      ) {
        slot.appendChild(trigger);
      }
      if (renderedLanguage !== deps.getLanguage()) {
        const c = copy();
        trigger.setAttribute('aria-label', c.trigger);
        trigger.setAttribute('data-fs-tip', c.triggerHelp);
        trigger.setAttribute('data-fs-tip-title', c.helpTitle);
        renderedLanguage = deps.getLanguage();
        dialog?.reopenForLanguage();
      }
    }
    channelsBar.sync();
  }

  function syncLocation(): void {
    const locationKey = `${getPath()}${getSearch()}`;
    if (locationKey !== lastLocation) {
      if (lastLocation) dialog?.close();
      lastLocation = locationKey;
    }
    dialog?.syncLocation();
  }

  function tick(): void {
    if (destroyed) return;
    dialog?.syncBackdrop();
    syncLocation();
    ensureMounted();
  }

  function stop(): void {
    destroyed = true;
    unsubscribeChannels?.();
    unsubscribeChannels = null;
    tips.unlisten();
    dialog?.stop();
    channelsBar.stop();
    trigger?.remove();
    trigger = null;
    renderedLanguage = null;
  }

  try {
    unsubscribeChannels = subscribeChannels(applyChannels);
  } catch {
    unsubscribeChannels = null;
  }
  void loadChannels()
    .then(applyChannels)
    .catch(() => undefined);

  tick();

  return {
    tick,
    stop,
    mounted: () => Boolean(trigger?.isConnected),
    channelsMounted: () => channelsBar.mounted(),
    isOpen: () => Boolean(dialog?.isOpen()),
  };
}
