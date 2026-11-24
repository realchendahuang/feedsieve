/**
 * 搜索框高级搜索（页面弹窗）与右侧栏常驻频道的开关与草稿偏好。
 *
 * 从 0.16 起默认开启；独立于「阅人」模块，不想用的人可以在「调校 › 通用」里关掉
 * （见 i18n 的 searchAssistHint）。偏好存 browser.storage.local，只在本机；
 * 关掉开关不会清掉已填的条件与已保存的常驻频道。
 */
import {
  normalizeChannelTimeRange,
  normalizeDistanceUnit,
  normalizeRepliesMode,
  normalizeSearchContent,
  normalizeSearchSort,
  validDate,
  type ChannelTimeRange,
  type DistanceUnit,
  type RepliesMode,
  type SearchContent,
  type SearchSort,
} from '../search/advanced';

const ENABLED_KEY = 'searchAssist';
const SIDEBAR_CHANNELS_KEY = 'searchAssistSidebarChannels';
const PREFS_KEY = 'searchAssistPrefsV1';

/** 默认开启；显式存过 false 才关闭。 */
const enabledOn = (value: unknown): boolean => value !== false;

function subscribeFlag(
  key: string,
  read: (value: unknown) => boolean,
  onChange: (enabled: boolean) => void,
): () => void {
  const listener = (changes: Record<string, unknown>, areaName: string): void => {
    if (areaName !== 'local' || !changes[key]) return;
    onChange(read((changes[key] as { newValue?: unknown }).newValue));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

export async function getSearchAssistEnabled(): Promise<boolean> {
  const stored = await browser.storage.local.get(ENABLED_KEY);
  return enabledOn(stored[ENABLED_KEY]);
}

export async function setSearchAssistEnabled(enabled: boolean): Promise<void> {
  await browser.storage.local.set({ [ENABLED_KEY]: enabled });
}

export function subscribeSearchAssistEnabled(onChange: (enabled: boolean) => void): () => void {
  return subscribeFlag(ENABLED_KEY, enabledOn, onChange);
}

export async function getSearchSidebarChannelsEnabled(): Promise<boolean> {
  const stored = await browser.storage.local.get(SIDEBAR_CHANNELS_KEY);
  return enabledOn(stored[SIDEBAR_CHANNELS_KEY]);
}

export async function setSearchSidebarChannelsEnabled(enabled: boolean): Promise<void> {
  await browser.storage.local.set({ [SIDEBAR_CHANNELS_KEY]: enabled });
}

export function subscribeSearchSidebarChannelsEnabled(
  onChange: (enabled: boolean) => void,
): () => void {
  return subscribeFlag(SIDEBAR_CHANNELS_KEY, enabledOn, onChange);
}

export interface SearchAssistPrefs {
  /** 包含全部词。 */
  allWords: string;
  /** 精确短语。 */
  exactPhrase: string;
  /** 任意一个词。 */
  anyWords: string;
  /** 排除词。 */
  noneWords: string;
  /** 话题标签。 */
  hashtags: string;
  /** 语言代码；空 = 不限。 */
  language: string;
  /** 发给这些账号。 */
  to: string;
  /** 提到这些账号。 */
  mention: string;
  /** 时间范围：any / 1d / 7d / 30d / 1y / custom。 */
  timeRange: ChannelTimeRange;
  since: string;
  until: string;
  minReplies: string;
  minRetweets: string;
  minLikes: string;
  content: SearchContent;
  replies: RepliesMode;
  excludeRetweets: boolean;
  verifiedOnly: boolean;
  /** 仅看我关注的人（filter:follows）。 */
  followsOnly: boolean;
  near: string;
  within: string;
  unit: DistanceUnit;
  sort: SearchSort;
  /** 没做控件的运算符，原样拼进查询。 */
  raw: string;
}

export const DEFAULT_SEARCH_ASSIST_PREFS: SearchAssistPrefs = {
  allWords: '',
  exactPhrase: '',
  anyWords: '',
  noneWords: '',
  hashtags: '',
  language: '',
  to: '',
  mention: '',
  timeRange: 'any',
  since: '',
  until: '',
  minReplies: '',
  minRetweets: '',
  minLikes: '',
  content: 'any',
  replies: 'any',
  excludeRetweets: false,
  verifiedOnly: false,
  followsOnly: false,
  near: '',
  within: '',
  unit: 'km',
  sort: 'top',
  raw: '',
};

const text = (value: unknown, max = 400): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').slice(0, max) : '';

export function normalizeSearchAssistPrefs(raw: unknown): SearchAssistPrefs {
  const value = (raw ?? {}) as Record<string, unknown>;
  const since = validDate(typeof value.since === 'string' ? value.since : '');
  const until = validDate(typeof value.until === 'string' ? value.until : '');
  return {
    allWords: text(value.allWords),
    exactPhrase: text(value.exactPhrase, 200),
    anyWords: text(value.anyWords),
    noneWords: text(value.noneWords),
    hashtags: text(value.hashtags),
    language: text(value.language, 10).toLowerCase(),
    to: text(value.to, 20),
    mention: text(value.mention, 20),
    timeRange: normalizeChannelTimeRange(value.timeRange, Boolean(since || until)),
    since,
    until,
    minReplies: text(value.minReplies, 20),
    minRetweets: text(value.minRetweets, 20),
    minLikes: text(value.minLikes, 20),
    content: normalizeSearchContent(value.content),
    replies: normalizeRepliesMode(value.replies),
    excludeRetweets: value.excludeRetweets === true,
    verifiedOnly: value.verifiedOnly === true,
    followsOnly: value.followsOnly === true,
    near: text(value.near, 100),
    within: text(value.within, 10),
    unit: normalizeDistanceUnit(value.unit),
    sort: normalizeSearchSort(value.sort),
    raw: text(value.raw, 400),
  };
}

export async function getSearchAssistPrefs(): Promise<SearchAssistPrefs> {
  const stored = await browser.storage.local.get(PREFS_KEY);
  return normalizeSearchAssistPrefs(stored[PREFS_KEY]);
}

export async function setSearchAssistPrefs(patch: Partial<SearchAssistPrefs>): Promise<void> {
  const next = normalizeSearchAssistPrefs({ ...(await getSearchAssistPrefs()), ...patch });
  await browser.storage.local.set({ [PREFS_KEY]: next });
}
