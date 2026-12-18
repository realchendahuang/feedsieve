/**
 * 创作者工作室本地分桶存储（100% 仅存 browser.storage.local，绝不上传、不进众包）。
 *
 * 键布局：
 * - `creatorStudioV1:<handle>`：单个登录账号的完整创作者后台快照（日线、内容 15 项指标、受众、视频、收益）
 * - `creatorStudioIndexV1`：最近同步过的账号 handle 列表与最后同步时刻（便于在非 X 标签页打开弹窗时定位当前账号）
 * - `studioSettingsV1`：创作者模块显示偏好（首页右侧栏 3 行速览卡默认关闭、后台原位增强默认开启）
 * - `studioGuideStateV1`：用户主动发起的 3 步同步引导状态机（idle -> active -> ready_pending -> completed / dismissed）
 */
import type {
  ParsedStudioEvent,
  StudioAudiencePayload,
  StudioContentItem,
  StudioDailyRow,
  StudioPayoutEntry,
  StudioRewardsSnapshot,
  StudioVideoDailyRow,
  StudioVideoItem,
} from '@feedsieve/x-adapter';
import { enqueueStorageWrite } from '../platform/storage-mutex';

export const CREATOR_STUDIO_PREFIX = 'creatorStudioV1:';
export const CREATOR_STUDIO_INDEX_KEY = 'creatorStudioIndexV1';
export const STUDIO_SETTINGS_KEY = 'studioSettingsV1';
export const STUDIO_GUIDE_KEY = 'studioGuideStateV1';
export const STUDIO_DEFAULT_BUCKET = '_default';

const MAX_CONTENT_ITEMS = 2_500;
const MAX_DAILY_ROWS = 420;
const MAX_VIDEO_DAILY_ROWS = 180;
const HANDLE_RE = /^[a-z0-9_]{1,15}$/;

export interface StudioAccountData {
  handle: string;
  updatedAt: number;
  overviewUpdatedAt?: number;
  contentUpdatedAt?: number;
  audienceUpdatedAt?: number;
  videoUpdatedAt?: number;
  rewardsUpdatedAt?: number;
  followers: {
    total?: number;
    verified?: number;
    active?: number;
    activeVerified?: number;
    realtimeActive?: number;
  };
  daily: StudioDailyRow[];
  contentItems: StudioContentItem[];
  audience?: Omit<StudioAudiencePayload, 'kind'>;
  videoDaily: StudioVideoDailyRow[];
  videoList: StudioVideoItem[];
  rewards?: StudioRewardsSnapshot;
}

export interface StudioIndex {
  lastHandle: string | null;
  handles: string[];
  updatedAt: number;
}

export interface StudioSettings {
  /** X 首页右侧栏极简 3 行创作速览小卡（默认关闭，按需开启） */
  homeSidebarCard: boolean;
  /** X 创作者工作室后台页轻原位增强（内容导出条、视频标题修复、收益校准条；默认开启） */
  pageEnhancements: boolean;
}

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  homeSidebarCard: false,
  pageEnhancements: true,
};

export type StudioGuideStatus = 'idle' | 'active' | 'ready_pending' | 'completed' | 'dismissed';

export interface StudioGuideState {
  status: StudioGuideStatus;
  startedAt?: number;
  completedAt?: number;
  /** 用户头像地址（用于仪式就绪卡展示） */
  avatarUrl?: string;
  displayName?: string;
}

export const DEFAULT_STUDIO_GUIDE_STATE: StudioGuideState = {
  status: 'idle',
};

export function normalizeStudioHandle(raw: string | null | undefined): string {
  const clean = (raw ?? '').trim().replace(/^@/, '').toLowerCase();
  return HANDLE_RE.test(clean) ? clean : STUDIO_DEFAULT_BUCKET;
}

export function studioStorageKey(handle: string): string {
  return `${CREATOR_STUDIO_PREFIX}${normalizeStudioHandle(handle)}`;
}

export function emptyStudioAccountData(handle: string, now = Date.now()): StudioAccountData {
  return {
    handle: normalizeStudioHandle(handle),
    updatedAt: now,
    followers: {},
    daily: [],
    contentItems: [],
    videoDaily: [],
    videoList: [],
  };
}

export function normalizeStudioSettings(raw: unknown): StudioSettings {
  const v = (raw ?? {}) as Partial<StudioSettings>;
  return {
    homeSidebarCard: v.homeSidebarCard === true,
    pageEnhancements: v.pageEnhancements !== false,
  };
}

export function normalizeStudioGuideState(raw: unknown): StudioGuideState {
  const v = (raw ?? {}) as Record<string, unknown>;
  const valid: ReadonlySet<string> = new Set([
    'idle',
    'active',
    'ready_pending',
    'completed',
    'dismissed',
  ]);
  const status: StudioGuideStatus =
    typeof v.status === 'string' && valid.has(v.status) ? (v.status as StudioGuideStatus) : 'idle';
  return {
    status,
    ...(typeof v.startedAt === 'number' ? { startedAt: v.startedAt } : {}),
    ...(typeof v.completedAt === 'number' ? { completedAt: v.completedAt } : {}),
    ...(typeof v.avatarUrl === 'string' && v.avatarUrl.startsWith('https://')
      ? { avatarUrl: v.avatarUrl }
      : {}),
    ...(typeof v.displayName === 'string' && v.displayName ? { displayName: v.displayName } : {}),
  };
}

function asStudioAccountData(raw: unknown, handle: string): StudioAccountData {
  if (!raw || typeof raw !== 'object') return emptyStudioAccountData(handle, 0);
  const v = raw as Partial<StudioAccountData>;
  return {
    handle: normalizeStudioHandle(v.handle ?? handle),
    updatedAt: typeof v.updatedAt === 'number' ? v.updatedAt : 0,
    ...(typeof v.overviewUpdatedAt === 'number' ? { overviewUpdatedAt: v.overviewUpdatedAt } : {}),
    ...(typeof v.contentUpdatedAt === 'number' ? { contentUpdatedAt: v.contentUpdatedAt } : {}),
    ...(typeof v.audienceUpdatedAt === 'number' ? { audienceUpdatedAt: v.audienceUpdatedAt } : {}),
    ...(typeof v.videoUpdatedAt === 'number' ? { videoUpdatedAt: v.videoUpdatedAt } : {}),
    ...(typeof v.rewardsUpdatedAt === 'number' ? { rewardsUpdatedAt: v.rewardsUpdatedAt } : {}),
    followers: v.followers && typeof v.followers === 'object' ? { ...v.followers } : {},
    daily: Array.isArray(v.daily) ? v.daily : [],
    contentItems: Array.isArray(v.contentItems) ? v.contentItems : [],
    ...(v.audience && typeof v.audience === 'object' ? { audience: v.audience } : {}),
    videoDaily: Array.isArray(v.videoDaily) ? v.videoDaily : [],
    videoList: Array.isArray(v.videoList) ? v.videoList : [],
    ...(v.rewards && typeof v.rewards === 'object' ? { rewards: v.rewards } : {}),
  };
}

function asStudioIndex(raw: unknown): StudioIndex {
  const v = (raw ?? {}) as Partial<StudioIndex>;
  const handles = Array.isArray(v.handles)
    ? v.handles.filter((h): h is string => typeof h === 'string' && h.length > 0)
    : [];
  return {
    lastHandle: typeof v.lastHandle === 'string' && v.lastHandle ? v.lastHandle : null,
    handles,
    updatedAt: typeof v.updatedAt === 'number' ? v.updatedAt : 0,
  };
}

function mergeDailyRows(
  prev: readonly StudioDailyRow[],
  incoming: readonly StudioDailyRow[],
): StudioDailyRow[] {
  const byDate = new Map<string, StudioDailyRow>();
  for (const row of prev) byDate.set(row.date, row);
  for (const row of incoming) {
    const existing = byDate.get(row.date);
    if (!existing) {
      byDate.set(row.date, row);
    } else {
      byDate.set(row.date, {
        ...existing,
        ...row,
        // 保留更高的非零视频/媒体视图计数，避免不同时间范围覆盖成 0
        videoViews: Math.max(existing.videoViews, row.videoViews),
        mediaViews: Math.max(existing.mediaViews, row.mediaViews),
      });
    }
  }
  return [...byDate.values()]
    .toSorted((a, b) => a.date.localeCompare(b.date))
    .slice(-MAX_DAILY_ROWS);
}

function mergeContentItems(
  prev: readonly StudioContentItem[],
  incoming: readonly StudioContentItem[],
): StudioContentItem[] {
  const byId = new Map<string, StudioContentItem>();
  for (const item of prev) byId.set(item.postId, item);
  for (const item of incoming) {
    const existing = byId.get(item.postId);
    if (!existing) {
      byId.set(item.postId, item);
    } else {
      byId.set(item.postId, {
        ...existing,
        ...item,
        isArticle: existing.isArticle || item.isArticle,
        ...(item.articleTitle || existing.articleTitle
          ? { articleTitle: item.articleTitle ?? existing.articleTitle }
          : {}),
        // 同一条帖子指标取最新快照（仅当新快照无某项但旧快照有长文标题时保留）
        metrics: { ...item.metrics },
      });
    }
  }
  return [...byId.values()]
    .toSorted((a, b) => b.createdAt - a.createdAt)
    .slice(0, MAX_CONTENT_ITEMS);
}

function mergeVideoDaily(
  prev: readonly StudioVideoDailyRow[],
  incoming: readonly StudioVideoDailyRow[],
): StudioVideoDailyRow[] {
  const byDate = new Map<string, StudioVideoDailyRow>();
  for (const row of prev) byDate.set(row.date, row);
  for (const row of incoming) byDate.set(row.date, row);
  return [...byDate.values()]
    .toSorted((a, b) => a.date.localeCompare(b.date))
    .slice(-MAX_VIDEO_DAILY_ROWS);
}

function mergeVideoList(
  prev: readonly StudioVideoItem[],
  incoming: readonly StudioVideoItem[],
): StudioVideoItem[] {
  const byKey = new Map<string, StudioVideoItem>();
  for (const item of prev) byKey.set(item.mediaKey, item);
  for (const item of incoming) {
    const existing = byKey.get(item.mediaKey);
    byKey.set(item.mediaKey, existing ? { ...existing, ...item } : item);
  }
  return [...byKey.values()].slice(0, 300);
}

function mergePayouts(
  prev: readonly StudioPayoutEntry[],
  incoming: readonly StudioPayoutEntry[],
): StudioPayoutEntry[] {
  const byDate = new Map<string, StudioPayoutEntry>();
  for (const p of prev) byDate.set(p.payoutDate, p);
  for (const p of incoming) byDate.set(p.payoutDate, p);
  return [...byDate.values()].toSorted((a, b) => b.payoutDate.localeCompare(a.payoutDate));
}

async function maybeAdvanceGuide(data: StudioAccountData, now: number): Promise<void> {
  const stored = await browser.storage.local.get(STUDIO_GUIDE_KEY);
  const guide = normalizeStudioGuideState(stored[STUDIO_GUIDE_KEY]);
  if (guide.status !== 'active') return;
  const hasOverview = Boolean(data.overviewUpdatedAt && data.daily.length > 0);
  const hasContent = Boolean(data.contentUpdatedAt && data.contentItems.length > 0);
  const hasRewards = Boolean(data.rewardsUpdatedAt && data.rewards);
  if (hasOverview && hasContent && hasRewards) {
    await browser.storage.local.set({
      [STUDIO_GUIDE_KEY]: {
        ...guide,
        status: 'ready_pending',
        completedAt: now,
      } satisfies StudioGuideState,
    });
  }
}

async function updateStudioBucket(
  rawHandle: string | null | undefined,
  mutate: (current: StudioAccountData) => StudioAccountData,
  now = Date.now(),
): Promise<StudioAccountData> {
  return enqueueStorageWrite(async () => {
    const storedIdx = await browser.storage.local.get(CREATOR_STUDIO_INDEX_KEY);
    const index = asStudioIndex(storedIdx[CREATOR_STUDIO_INDEX_KEY]);
    let bucket = normalizeStudioHandle(rawHandle);
    // 如果本次事件未带 handle（例如 overview 页先到），优先写入已记录的最近实名 handle，避免写散
    if (
      bucket === STUDIO_DEFAULT_BUCKET &&
      index.lastHandle &&
      index.lastHandle !== STUDIO_DEFAULT_BUCKET
    ) {
      bucket = index.lastHandle;
    }

    const key = studioStorageKey(bucket);
    const stored = await browser.storage.local.get([key, studioStorageKey(STUDIO_DEFAULT_BUCKET)]);
    let base = asStudioAccountData(stored[key], bucket);

    // 若实名 handle 首次落盘，而此前曾有数据暂存在 _default 桶，顺手并入实名桶并清理 _default
    let migratedDefault = false;
    if (bucket !== STUDIO_DEFAULT_BUCKET && stored[studioStorageKey(STUDIO_DEFAULT_BUCKET)]) {
      const def = asStudioAccountData(stored[studioStorageKey(STUDIO_DEFAULT_BUCKET)], bucket);
      base = {
        ...base,
        overviewUpdatedAt: base.overviewUpdatedAt ?? def.overviewUpdatedAt,
        contentUpdatedAt: base.contentUpdatedAt ?? def.contentUpdatedAt,
        audienceUpdatedAt: base.audienceUpdatedAt ?? def.audienceUpdatedAt,
        videoUpdatedAt: base.videoUpdatedAt ?? def.videoUpdatedAt,
        rewardsUpdatedAt: base.rewardsUpdatedAt ?? def.rewardsUpdatedAt,
        followers: { ...def.followers, ...base.followers },
        daily: mergeDailyRows(def.daily, base.daily),
        contentItems: mergeContentItems(def.contentItems, base.contentItems),
        audience: base.audience ?? def.audience,
        videoDaily: mergeVideoDaily(def.videoDaily, base.videoDaily),
        videoList: mergeVideoList(def.videoList, base.videoList),
        rewards: base.rewards ?? def.rewards,
      };
      migratedDefault = true;
    }

    const next = mutate({ ...base, handle: bucket, updatedAt: now });
    const handles = index.handles.filter((h) => h !== bucket && h !== STUDIO_DEFAULT_BUCKET);
    handles.unshift(bucket);

    await browser.storage.local.set({
      [key]: next,
      [CREATOR_STUDIO_INDEX_KEY]: {
        lastHandle: bucket,
        handles: handles.slice(0, 10),
        updatedAt: now,
      } satisfies StudioIndex,
    });
    if (migratedDefault) {
      await browser.storage.local.remove(studioStorageKey(STUDIO_DEFAULT_BUCKET));
    }

    await maybeAdvanceGuide(next, now);
    return next;
  });
}

export async function mergeStudioEvent(
  handle: string | null | undefined,
  event: ParsedStudioEvent,
): Promise<StudioAccountData> {
  const effectiveHandle = event.kind === 'content' && event.selfHandle ? event.selfHandle : handle;
  return updateStudioBucket(
    effectiveHandle,
    (current) => {
      switch (event.kind) {
        case 'overview':
          return {
            ...current,
            overviewUpdatedAt: event.capturedAt,
            followers: {
              ...current.followers,
              ...(event.followers.total !== undefined ? { total: event.followers.total } : {}),
              ...(event.followers.verified !== undefined
                ? { verified: event.followers.verified }
                : {}),
              ...(event.followers.active !== undefined ? { active: event.followers.active } : {}),
              ...(event.followers.activeVerified !== undefined
                ? { activeVerified: event.followers.activeVerified }
                : {}),
              ...(event.followers.realtimeActive !== undefined
                ? { realtimeActive: event.followers.realtimeActive }
                : {}),
            },
            daily: mergeDailyRows(current.daily, event.daily),
          };
        case 'content':
          return {
            ...current,
            contentUpdatedAt: event.capturedAt,
            contentItems: mergeContentItems(current.contentItems, event.items),
          };
        case 'audience':
          return {
            ...current,
            audienceUpdatedAt: event.capturedAt,
            audience: {
              capturedAt: event.capturedAt,
              hourlyActivity: event.hourlyActivity,
              countries: event.countries,
              inNetworkCount: event.inNetworkCount,
              outOfNetworkCount: event.outOfNetworkCount,
              devices: event.devices,
              ages: event.ages,
              genders: event.genders,
            },
          };
        case 'videoMetrics':
          return {
            ...current,
            videoUpdatedAt: event.capturedAt,
            videoDaily: mergeVideoDaily(current.videoDaily, event.daily),
          };
        case 'videoList':
          return {
            ...current,
            videoUpdatedAt: event.capturedAt,
            videoList: mergeVideoList(current.videoList, event.items),
          };
      }
    },
    event.capturedAt,
  );
}

export async function mergeStudioRewards(
  handle: string | null | undefined,
  rewards: StudioRewardsSnapshot,
): Promise<StudioAccountData> {
  return updateStudioBucket(
    handle,
    (current) => ({
      ...current,
      rewardsUpdatedAt: rewards.capturedAt,
      rewards: {
        capturedAt: rewards.capturedAt,
        enrolled: rewards.enrolled,
        ...(rewards.totalEarnedUsd !== undefined
          ? { totalEarnedUsd: rewards.totalEarnedUsd }
          : current.rewards?.totalEarnedUsd !== undefined
            ? { totalEarnedUsd: current.rewards.totalEarnedUsd }
            : {}),
        ...(rewards.nextPayoutDate ? { nextPayoutDate: rewards.nextPayoutDate } : {}),
        payouts: mergePayouts(current.rewards?.payouts ?? [], rewards.payouts),
      },
    }),
    rewards.capturedAt,
  );
}

/** 补全内容条目中的 X 长文章标题（来自 UserArticlesTweets 响应）。 */
export async function enrichStudioArticles(
  handle: string | null | undefined,
  articles: readonly { postId: string; title: string }[],
): Promise<void> {
  if (articles.length === 0) return;
  const byId = new Map(articles.map((a) => [a.postId, a.title]));
  await updateStudioBucket(handle, (current) => {
    let changed = false;
    const nextItems = current.contentItems.map((item) => {
      const title = byId.get(item.postId);
      if (!title) return item;
      changed = true;
      return { ...item, isArticle: true, articleTitle: title, text: title };
    });
    return changed ? { ...current, contentItems: nextItems } : current;
  });
}

export async function getStudioData(
  preferredHandle?: string | null,
): Promise<StudioAccountData | null> {
  const idxStored = await browser.storage.local.get(CREATOR_STUDIO_INDEX_KEY);
  const index = asStudioIndex(idxStored[CREATOR_STUDIO_INDEX_KEY]);
  const target =
    preferredHandle && normalizeStudioHandle(preferredHandle) !== STUDIO_DEFAULT_BUCKET
      ? normalizeStudioHandle(preferredHandle)
      : index.lastHandle;
  if (!target) return null;
  const key = studioStorageKey(target);
  const stored = await browser.storage.local.get(key);
  if (!stored[key]) return null;
  return asStudioAccountData(stored[key], target);
}

export async function getStudioIndex(): Promise<StudioIndex> {
  const stored = await browser.storage.local.get(CREATOR_STUDIO_INDEX_KEY);
  return asStudioIndex(stored[CREATOR_STUDIO_INDEX_KEY]);
}

export function subscribeStudioData(
  onChange: (data: StudioAccountData | null) => void,
  preferredHandle?: string | null,
): () => void {
  const listener = (changes: Record<string, unknown>, areaName: string): void => {
    if (areaName !== 'local') return;
    const touched = Object.keys(changes).some(
      (k) => k.startsWith(CREATOR_STUDIO_PREFIX) || k === CREATOR_STUDIO_INDEX_KEY,
    );
    if (!touched) return;
    void getStudioData(preferredHandle)
      .then(onChange)
      .catch(() => undefined);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

export async function clearCreatorStudioData(handle?: string): Promise<void> {
  await enqueueStorageWrite(async () => {
    const idxStored = await browser.storage.local.get(CREATOR_STUDIO_INDEX_KEY);
    const index = asStudioIndex(idxStored[CREATOR_STUDIO_INDEX_KEY]);
    if (handle) {
      const bucket = normalizeStudioHandle(handle);
      const handles = index.handles.filter((h) => h !== bucket);
      await browser.storage.local.remove(studioStorageKey(bucket));
      await browser.storage.local.set({
        [CREATOR_STUDIO_INDEX_KEY]: {
          lastHandle: handles[0] ?? null,
          handles,
          updatedAt: Date.now(),
        } satisfies StudioIndex,
      });
      return;
    }
    const keysToRemove = [
      CREATOR_STUDIO_INDEX_KEY,
      studioStorageKey(STUDIO_DEFAULT_BUCKET),
      ...index.handles.map((h) => studioStorageKey(h)),
    ];
    await browser.storage.local.remove([...new Set(keysToRemove)]);
  });
}

export async function getStudioSettings(): Promise<StudioSettings> {
  const stored = await browser.storage.local.get(STUDIO_SETTINGS_KEY);
  return normalizeStudioSettings(stored[STUDIO_SETTINGS_KEY]);
}

export async function setStudioSettings(patch: Partial<StudioSettings>): Promise<StudioSettings> {
  return enqueueStorageWrite(async () => {
    const next = normalizeStudioSettings({ ...(await getStudioSettings()), ...patch });
    await browser.storage.local.set({ [STUDIO_SETTINGS_KEY]: next });
    return next;
  });
}

export function subscribeStudioSettings(onChange: (settings: StudioSettings) => void): () => void {
  const listener = (changes: Record<string, unknown>, areaName: string): void => {
    if (areaName !== 'local' || !changes[STUDIO_SETTINGS_KEY]) return;
    onChange(
      normalizeStudioSettings((changes[STUDIO_SETTINGS_KEY] as { newValue?: unknown }).newValue),
    );
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

export async function getStudioGuideState(): Promise<StudioGuideState> {
  const stored = await browser.storage.local.get(STUDIO_GUIDE_KEY);
  return normalizeStudioGuideState(stored[STUDIO_GUIDE_KEY]);
}

export async function setStudioGuideState(
  patch: Partial<StudioGuideState>,
): Promise<StudioGuideState> {
  return enqueueStorageWrite(async () => {
    const next = normalizeStudioGuideState({ ...(await getStudioGuideState()), ...patch });
    await browser.storage.local.set({ [STUDIO_GUIDE_KEY]: next });
    return next;
  });
}

export function subscribeStudioGuideState(onChange: (state: StudioGuideState) => void): () => void {
  const listener = (changes: Record<string, unknown>, areaName: string): void => {
    if (areaName !== 'local' || !changes[STUDIO_GUIDE_KEY]) return;
    onChange(
      normalizeStudioGuideState((changes[STUDIO_GUIDE_KEY] as { newValue?: unknown }).newValue),
    );
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

/** ISOLATED world 消毒：防止页面内任意脚本伪造 CustomEvent 注入脏结构。 */
export function sanitizeStudioEvent(raw: unknown): ParsedStudioEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const capturedAt =
    typeof obj.capturedAt === 'number' && Number.isFinite(obj.capturedAt)
      ? obj.capturedAt
      : Date.now();
  switch (obj.kind) {
    case 'overview':
      if (!Array.isArray(obj.daily)) return null;
      return {
        kind: 'overview',
        capturedAt,
        daily: obj.daily
          .filter((d): d is StudioDailyRow =>
            Boolean(d && typeof (d as StudioDailyRow).date === 'string'),
          )
          .slice(0, MAX_DAILY_ROWS),
        followers:
          obj.followers && typeof obj.followers === 'object'
            ? { ...(obj.followers as Record<string, number | undefined>) }
            : {},
      };
    case 'content':
      if (!Array.isArray(obj.items)) return null;
      return {
        kind: 'content',
        capturedAt,
        ...(typeof obj.selfHandle === 'string' && HANDLE_RE.test(obj.selfHandle.toLowerCase())
          ? { selfHandle: obj.selfHandle.toLowerCase() }
          : {}),
        items: obj.items
          .filter((it): it is StudioContentItem =>
            Boolean(
              it &&
              typeof (it as StudioContentItem).postId === 'string' &&
              /^\d{1,20}$/.test((it as StudioContentItem).postId) &&
              (it as StudioContentItem).metrics,
            ),
          )
          .slice(0, MAX_CONTENT_ITEMS),
      };
    case 'audience':
      if (!Array.isArray(obj.hourlyActivity) || !Array.isArray(obj.countries)) return null;
      return {
        kind: 'audience',
        capturedAt,
        hourlyActivity: obj.hourlyActivity.slice(
          0,
          1200,
        ) as StudioAudiencePayload['hourlyActivity'],
        countries: obj.countries.slice(0, 30) as StudioAudiencePayload['countries'],
        inNetworkCount:
          typeof obj.inNetworkCount === 'number' ? Math.max(0, obj.inNetworkCount) : 0,
        outOfNetworkCount:
          typeof obj.outOfNetworkCount === 'number' ? Math.max(0, obj.outOfNetworkCount) : 0,
        devices:
          obj.devices && typeof obj.devices === 'object'
            ? (obj.devices as StudioAudiencePayload['devices'])
            : { ios: 0, android: 0, web: 0, other: 0 },
        ages: obj.ages && typeof obj.ages === 'object' ? (obj.ages as Record<string, number>) : {},
        genders:
          obj.genders && typeof obj.genders === 'object'
            ? (obj.genders as Record<string, number>)
            : {},
      };
    case 'videoMetrics':
      if (!Array.isArray(obj.daily)) return null;
      return {
        kind: 'videoMetrics',
        capturedAt,
        daily: obj.daily.slice(0, MAX_VIDEO_DAILY_ROWS) as StudioVideoDailyRow[],
      };
    case 'videoList':
      if (!Array.isArray(obj.items)) return null;
      return {
        kind: 'videoList',
        capturedAt,
        items: obj.items.slice(0, 300) as StudioVideoItem[],
      };
    default:
      return null;
  }
}
