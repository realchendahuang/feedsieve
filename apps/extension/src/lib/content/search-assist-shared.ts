import type { UiLanguage } from '../platform/i18n';
import type { ChannelTimeRange, SearchSort } from '../search/advanced';

export const SEARCH_ASSIST_TRIGGER_CLASS = 'fs-search-trigger';
export const SEARCH_ASSIST_BACKDROP_CLASS = 'fs-adv-backdrop';
export const SEARCH_CHANNELS_CARD_CLASS = 'fs-ch-card';
export const SEARCH_CHANNELS_ATTR = 'data-fs-channels';

export interface SearchDialogOpenOptions {
  /** 从右侧栏或其他入口直接进入某个频道的编辑态。 */
  editChannelId?: string;
}

/**
 * 同源 X 页面走 SPA 无刷导航（history.pushState + popstate），避免白屏重载与丢失内存态；
 * 外部测试注入 openFallback 或跨域 URL 时回退对应回调 / location.assign。
 */
export function navigateXUrl(url: string, openFallback?: (url: string) => void): void {
  if (openFallback) {
    openFallback(url);
    return;
  }
  try {
    const target = new URL(url, location.origin);
    if (target.origin !== location.origin) {
      location.assign(url);
      return;
    }
    const nextRel = `${target.pathname}${target.search}${target.hash}`;
    if (`${location.pathname}${location.search}${location.hash}` === nextRel) return;
    history.pushState(history.state, '', nextRel);
    window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  } catch {
    location.assign(url);
  }
}

const SEARCH_TOAST_ATTR = 'data-fs-search-toast';
let toastTimer: number | undefined;

/** 复用 .fs-toast 的 2 秒瞬时反馈，不堆叠、不遮挡界面。 */
export function showSearchToast(message: string): void {
  window.clearTimeout(toastTimer);
  document
    .querySelectorAll(`.fs-toast, [${SEARCH_TOAST_ATTR}], #feedsieve-article-toast`)
    .forEach((node) => node.remove());
  const toast = document.createElement('div');
  toast.className = 'fs-toast';
  toast.setAttribute(SEARCH_TOAST_ATTR, '1');
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  toast.setAttribute('aria-atomic', 'true');
  toast.textContent = message;
  document.body.appendChild(toast);
  toastTimer = window.setTimeout(() => {
    toast.remove();
  }, 2_000);
}

export const SEARCH_ASSIST_SHARED_COPY = {
  zh: {
    trigger: '高级搜索',
    helpTitle: '福滤娃 · 高级搜索',
    toggleFooter: '福滤娃功能 · 可在 设置 › 通用 › 搜索框高级搜索 关闭',
    triggerHelp:
      '把 X 的搜索运算符做成表单：搜索词、博主、时间、互动、筛选、位置都能单独填，也可以保存为常驻频道一键切换。',
    channelsTitle: '常驻频道',
    channelsHelpTitle: '福滤娃 · 常驻频道',
    channelsHelp:
      '把常用的高级搜索条件保存成自定义垂直频道：左键无刷切换，中键或 ⌘/Ctrl+点击在新标签页打开，仅保存在本机、不后台轮询。',
    channelsToggleFooter: '福滤娃功能 · 可在 设置 › 通用 › 右侧栏常驻频道 关闭',
    channelsAdd: '新建或管理常驻频道',
    hoverSortLabel: '排序',
    hoverTimeLabel: '时间',
    sortLabels: { top: '最热', live: '最新' } satisfies Record<SearchSort, string>,
    timeRangeLabels: {
      any: '不限',
      '1d': '最近 24 小时（滚动）',
      '7d': '最近 7 天（滚动）',
      '30d': '最近 30 天（滚动）',
      '1y': '最近 1 年（动态）',
      custom: '指定日期',
    } satisfies Record<ChannelTimeRange, string>,
  },
  en: {
    trigger: 'Advanced search',
    helpTitle: 'FeedSieve · Advanced search',
    toggleFooter:
      'A FeedSieve feature · turn it off in Settings › General › Advanced search under the search box',
    triggerHelp:
      'Turns X search operators into a form for keywords, people, dates, engagement, filters and location, and lets you save recurring channels.',
    channelsTitle: 'Saved channels',
    channelsHelpTitle: 'FeedSieve · Saved channels',
    channelsHelp:
      'Saved advanced searches as one-click vertical channels: click to switch in place, middle-click or Cmd/Ctrl+click for a new tab. Stored locally only, no background polling.',
    channelsToggleFooter:
      'A FeedSieve feature · turn it off in Settings › General › Saved channels in sidebar',
    channelsAdd: 'Create or manage saved channels',
    hoverSortLabel: 'Sort',
    hoverTimeLabel: 'Window',
    sortLabels: { top: 'Top', live: 'Latest' } satisfies Record<SearchSort, string>,
    timeRangeLabels: {
      any: 'Any time',
      '1d': 'Last 24 hours (rolling)',
      '7d': 'Last 7 days (rolling)',
      '30d': 'Last 30 days (rolling)',
      '1y': 'Last 1 year (dynamic)',
      custom: 'Custom dates',
    } satisfies Record<ChannelTimeRange, string>,
  },
} as const satisfies Record<
  UiLanguage,
  {
    trigger: string;
    helpTitle: string;
    toggleFooter: string;
    triggerHelp: string;
    channelsTitle: string;
    channelsHelpTitle: string;
    channelsHelp: string;
    channelsToggleFooter: string;
    channelsAdd: string;
    hoverSortLabel: string;
    hoverTimeLabel: string;
    sortLabels: Record<SearchSort, string>;
    timeRangeLabels: Record<ChannelTimeRange, string>;
  }
>;
