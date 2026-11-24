/**
 * 高级搜索「常驻频道（Saved Searches）」的本地存储与清洗。
 *
 * 与草稿 searchAssistPrefsV1 分键存放，所有写操作经 enqueueStorageWrite 串行化，
 * 避免多标签页或弹窗与内容脚本并发修改丢失条目。全部数据仅存 browser.storage.local，绝不上传。
 */
import type { UiLanguage } from '../platform/i18n';
import { enqueueStorageWrite } from '../platform/storage-mutex';
import {
  buildAdvancedQuery,
  cleanHandle,
  resolveChannelQuery,
  type SearchSort,
} from '../search/advanced';
import {
  DEFAULT_SEARCH_ASSIST_PREFS,
  normalizeSearchAssistPrefs,
  type SearchAssistPrefs,
} from './search-assist';

export const SAVED_SEARCHES_KEY = 'savedSearchesV1';
export const MAX_SAVED_CHANNELS = 50;
export const MAX_CHANNEL_NAME_LENGTH = 32;

export const CHANNEL_COLORS = [
  'slate',
  'blue',
  'emerald',
  'amber',
  'rose',
  'violet',
  'cyan',
  'indigo',
] as const;

export type ChannelColorId = (typeof CHANNEL_COLORS)[number];

/** 结构化查询快照：编辑时无损回填表单，点击时按当前时刻展开滚动时间窗。 */
export interface SavedSearchQuery extends SearchAssistPrefs {
  /** 明确保存下来的博主筛选；全网频道为空串。 */
  from: string;
}

export interface SavedSearchChannel {
  id: string;
  name: string;
  color: ChannelColorId;
  query: SavedSearchQuery;
  createdAt: number;
  updatedAt: number;
}

export interface SavedSearchStore {
  v: 1;
  channels: SavedSearchChannel[];
}

export interface SavedSearchTemplate {
  id: string;
  name: Record<UiLanguage, string>;
  color: ChannelColorId;
  query: SavedSearchQuery;
}

export const DEFAULT_SAVED_SEARCH_QUERY: SavedSearchQuery = {
  ...DEFAULT_SEARCH_ASSIST_PREFS,
  from: '',
};

/** 仅在高级搜索弹窗顶部、用户尚未保存任何频道时展示的 3 个一键示范模板（点击前不落盘）。 */
export const SAVED_SEARCH_TEMPLATES: readonly SavedSearchTemplate[] = [
  {
    id: 'zh-ai-top',
    name: { zh: '中文 AI 高赞', en: 'Chinese AI top posts' },
    color: 'blue',
    query: {
      ...DEFAULT_SAVED_SEARCH_QUERY,
      allWords: 'AI Agent',
      language: 'zh',
      minLikes: '500',
      replies: 'exclude',
      timeRange: '7d',
      sort: 'top',
    },
  },
  {
    id: 'following-picks',
    name: { zh: '关注圈精选', en: 'Following highlights' },
    color: 'emerald',
    query: {
      ...DEFAULT_SAVED_SEARCH_QUERY,
      followsOnly: true,
      minLikes: '50',
      replies: 'exclude',
      excludeRetweets: true,
      timeRange: '7d',
      sort: 'top',
    },
  },
  {
    id: 'media-inspiration',
    name: { zh: '媒体灵感库', en: 'Media inspiration' },
    color: 'violet',
    query: {
      ...DEFAULT_SAVED_SEARCH_QUERY,
      content: 'media',
      minRetweets: '100',
      replies: 'exclude',
      timeRange: '30d',
      sort: 'top',
    },
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeChannelColor(
  value: unknown,
  fallback: ChannelColorId = 'slate',
): ChannelColorId {
  return typeof value === 'string' && (CHANNEL_COLORS as readonly string[]).includes(value)
    ? (value as ChannelColorId)
    : fallback;
}

export function normalizeChannelName(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, MAX_CHANNEL_NAME_LENGTH);
}

export function normalizeSavedSearchQuery(raw: unknown): SavedSearchQuery {
  const value = isRecord(raw) ? raw : {};
  return {
    ...normalizeSearchAssistPrefs(value),
    from: cleanHandle(typeof value.from === 'string' ? value.from : ''),
  };
}

export function savedChannelQueryText(query: SavedSearchQuery, now: number = Date.now()): string {
  return buildAdvancedQuery(resolveChannelQuery(query, now)).trim();
}

/** 用于个人配置合并导入去重的稳定签名（不依赖当天时间戳，且非自定义日期时忽略残留起止日期）。 */
export function savedChannelSignature(channel: Pick<SavedSearchChannel, 'name' | 'query'>): string {
  const normalized = normalizeSavedSearchQuery(channel.query);
  const canonical: SavedSearchQuery =
    normalized.timeRange === 'custom' ? normalized : { ...normalized, since: '', until: '' };
  const sort: SearchSort = canonical.sort === 'live' ? 'live' : 'top';
  return `${normalizeChannelName(channel.name).toLowerCase()}\0${sort}\0${JSON.stringify(canonical)}`;
}

function normalizeTimestamp(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback;
}

export function normalizeSavedSearchChannel(raw: unknown): SavedSearchChannel | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim().slice(0, 80) : '';
  const name = normalizeChannelName(raw.name);
  if (!id || !name) return null;
  const query = normalizeSavedSearchQuery(raw.query);
  if (!savedChannelQueryText(query, 0)) return null;
  const createdAt = normalizeTimestamp(raw.createdAt, 0);
  const updatedAt = normalizeTimestamp(raw.updatedAt, createdAt);
  return {
    id,
    name,
    color: normalizeChannelColor(raw.color, 'slate'),
    query,
    createdAt,
    updatedAt,
  };
}

export function normalizeSavedSearchStore(raw: unknown): SavedSearchStore {
  const source = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.channels)
      ? raw.channels
      : [];
  const seen = new Set<string>();
  const channels: SavedSearchChannel[] = [];
  for (const item of source) {
    if (channels.length >= MAX_SAVED_CHANNELS) break;
    const channel = normalizeSavedSearchChannel(item);
    if (!channel || seen.has(channel.id)) continue;
    seen.add(channel.id);
    channels.push(channel);
  }
  return { v: 1, channels };
}

function generateChannelId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ch_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `ch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

async function readStore(): Promise<SavedSearchStore> {
  const stored = await browser.storage.local.get(SAVED_SEARCHES_KEY);
  return normalizeSavedSearchStore(stored[SAVED_SEARCHES_KEY]);
}

async function writeStore(channels: readonly SavedSearchChannel[]): Promise<SavedSearchChannel[]> {
  const store = normalizeSavedSearchStore({ v: 1, channels });
  await browser.storage.local.set({ [SAVED_SEARCHES_KEY]: store });
  return store.channels;
}

export async function getSavedSearchChannels(): Promise<SavedSearchChannel[]> {
  return (await readStore()).channels;
}

export async function replaceSavedSearchChannels(
  channels: readonly SavedSearchChannel[],
): Promise<SavedSearchChannel[]> {
  return enqueueStorageWrite(() => writeStore(channels));
}

export type CreateChannelResult =
  | { ok: true; channel: SavedSearchChannel; channels: SavedSearchChannel[] }
  | { ok: false; error: 'empty_name' | 'empty_query' | 'limit_reached' };

export async function createSavedSearchChannel(
  input: {
    name: string;
    color: ChannelColorId;
    query: SavedSearchQuery;
  },
  options: { now?: () => number; makeId?: () => string } = {},
): Promise<CreateChannelResult> {
  const name = normalizeChannelName(input.name);
  if (!name) return { ok: false, error: 'empty_name' };
  const query = normalizeSavedSearchQuery(input.query);
  if (!savedChannelQueryText(query, 0)) return { ok: false, error: 'empty_query' };
  const color = normalizeChannelColor(input.color, 'blue');
  const now = options.now ?? Date.now;
  const makeId = options.makeId ?? generateChannelId;

  return enqueueStorageWrite(async () => {
    const { channels } = await readStore();
    if (channels.length >= MAX_SAVED_CHANNELS) {
      return { ok: false, error: 'limit_reached' };
    }
    const timestamp = now();
    let id = makeId();
    const existingIds = new Set(channels.map((item) => item.id));
    while (!id || existingIds.has(id)) id = generateChannelId();
    const channel: SavedSearchChannel = {
      id,
      name,
      color,
      query,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const next = await writeStore([...channels, channel]);
    return { ok: true, channel, channels: next };
  });
}

export type UpdateChannelResult =
  | { ok: true; channel: SavedSearchChannel; channels: SavedSearchChannel[] }
  | { ok: false; error: 'not_found' | 'empty_name' | 'empty_query' };

export async function updateSavedSearchChannel(
  id: string,
  patch: {
    name?: string;
    color?: ChannelColorId;
    query?: SavedSearchQuery;
  },
  options: { now?: () => number } = {},
): Promise<UpdateChannelResult> {
  const now = options.now ?? Date.now;
  return enqueueStorageWrite(async () => {
    const { channels } = await readStore();
    const index = channels.findIndex((item) => item.id === id);
    if (index === -1) return { ok: false, error: 'not_found' };
    const current = channels[index]!;
    const name = patch.name !== undefined ? normalizeChannelName(patch.name) : current.name;
    if (!name) return { ok: false, error: 'empty_name' };
    const query =
      patch.query !== undefined ? normalizeSavedSearchQuery(patch.query) : current.query;
    if (!savedChannelQueryText(query, 0)) return { ok: false, error: 'empty_query' };
    const color =
      patch.color !== undefined ? normalizeChannelColor(patch.color, current.color) : current.color;
    const updated: SavedSearchChannel = {
      ...current,
      name,
      color,
      query,
      updatedAt: now(),
    };
    const nextList = [...channels];
    nextList[index] = updated;
    const next = await writeStore(nextList);
    return { ok: true, channel: updated, channels: next };
  });
}

export async function deleteSavedSearchChannel(id: string): Promise<SavedSearchChannel[]> {
  return enqueueStorageWrite(async () => {
    const { channels } = await readStore();
    const filtered = channels.filter((item) => item.id !== id);
    if (filtered.length === channels.length) return channels;
    return writeStore(filtered);
  });
}

export async function moveSavedSearchChannel(
  id: string,
  delta: -1 | 1,
): Promise<SavedSearchChannel[]> {
  return enqueueStorageWrite(async () => {
    const { channels } = await readStore();
    const index = channels.findIndex((item) => item.id === id);
    const target = index + delta;
    if (index === -1 || target < 0 || target >= channels.length) return channels;
    const nextList = [...channels];
    const [moved] = nextList.splice(index, 1);
    nextList.splice(target, 0, moved!);
    return writeStore(nextList);
  });
}

export function subscribeSavedSearchChannels(
  onChange: (channels: SavedSearchChannel[]) => void,
): () => void {
  const listener = (changes: Record<string, unknown>, areaName: string): void => {
    if (areaName !== 'local' || !changes[SAVED_SEARCHES_KEY]) return;
    onChange(
      normalizeSavedSearchStore((changes[SAVED_SEARCHES_KEY] as { newValue?: unknown }).newValue)
        .channels,
    );
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
