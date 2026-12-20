/**
 * `settingsV1` 收敛读写辅助层。
 *
 * 定位：
 * - 将分散在 `browser.storage.local` 的各模块偏好设置键收敛打包成带 schema 版本号的 `settingsV1`；
 * - 完全向后兼容：不删除也不破坏任何既有散落键；默认写入时双向同步至对应散落键，读取时尊重既有模块的直写更新；
 * - 所有写入经 `enqueueStorageWrite` 串行化，避免并发读改写互相覆盖。
 */
import { resolveExtensionBrowser } from '../platform/extension-browser';
import { enqueueStorageWrite } from '../platform/storage-mutex';

export const SETTINGS_BUNDLE_KEY = 'settingsV1';
export const SETTINGS_BUNDLE_SCHEMA_VERSION = 1 as const;

/**
 * 现有散落 `browser.storage.local` 设置键映射表。
 * 仅覆盖轻量配置/偏好项，不包含大体量缓存快照或推文库数据。
 */
export const LEGACY_SETTINGS_KEY_MAP = {
  ui: 'uiSettingsV1',
  modules: 'moduleSettingsV1',
  community: 'communitySettings',
  aiCheck: 'aiCheckSettingsV1',
  crm: 'crmSettingsV1',
  schedule: 'composeScheduleV1',
  share: 'shareSettingsV1',
  shareCard: 'shareCardPrefsV1',
  keywordRules: 'keywordRulesV1',
  keywordMutes: 'keywordMutesV1',
  savedSearches: 'savedSearchesV1',
  searchAssist: 'searchAssist',
  searchAssistSidebarChannels: 'searchAssistSidebarChannels',
  searchAssistPrefs: 'searchAssistPrefsV1',
  studio: 'studioSettingsV1',
  language: 'uiLanguage',
  insightBadges: 'insightBadges',
  timelineViews: 'timelineViews',
  profileLine: 'profileLine',
} as const;

export type SettingsSectionKey = keyof typeof LEGACY_SETTINGS_KEY_MAP;

export const SETTINGS_SECTION_KEYS: readonly SettingsSectionKey[] = Object.keys(
  LEGACY_SETTINGS_KEY_MAP,
) as SettingsSectionKey[];

const SECTION_KEY_SET: ReadonlySet<string> = new Set(SETTINGS_SECTION_KEYS);

export type SettingsSectionsMap = Partial<Record<SettingsSectionKey, unknown>>;

export interface SettingsBundleV1 {
  schemaVersion: typeof SETTINGS_BUNDLE_SCHEMA_VERSION;
  updatedAt: number;
  sections: SettingsSectionsMap;
}

export interface StorageAreaLike {
  get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export interface ReadSettingsBundleOptions {
  storage?: StorageAreaLike;
  /** 若为 true（默认），既有散落键有值时优先覆盖 bundle 同名分区，确保旧模块直写不被陈旧 bundle 掩盖。 */
  preferLegacy?: boolean;
  now?: number;
}

export interface WriteSettingsBundleOptions {
  storage?: StorageAreaLike;
  /** 若为 true（默认），写入 `settingsV1` 时同步写回对应既有散落键，保证旧读取路径完全兼容。 */
  syncLegacyKeys?: boolean;
  now?: number;
}

export interface RestoreBundleOptions {
  storage?: StorageAreaLike;
  /** 是否同时把 bundle 自身写入 `settingsV1`，默认 `true`。 */
  writeBundle?: boolean;
  /** 仅解包指定分区；缺省解包 bundle 内全部有效分区。 */
  sections?: readonly SettingsSectionKey[];
  now?: number;
}

function cloneValue<T>(value: T): T {
  if (value === undefined || value === null || typeof value !== 'object') {
    return value;
  }
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function resolveStorageArea(custom?: StorageAreaLike): StorageAreaLike {
  if (custom) return custom;
  const globalBrowser = resolveExtensionBrowser<{ storage?: { local?: StorageAreaLike } }>();
  if (globalBrowser?.storage?.local) {
    return globalBrowser.storage.local;
  }
  throw new Error('browser.storage.local is not available');
}

export function isSettingsSectionKey(key: string): key is SettingsSectionKey {
  return SECTION_KEY_SET.has(key);
}

export function isSettingsBundleV1(raw: unknown): raw is SettingsBundleV1 {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  if (obj['schemaVersion'] !== SETTINGS_BUNDLE_SCHEMA_VERSION) return false;
  if (typeof obj['updatedAt'] !== 'number' || !Number.isFinite(obj['updatedAt'])) return false;
  if (!obj['sections'] || typeof obj['sections'] !== 'object' || Array.isArray(obj['sections'])) {
    return false;
  }
  return true;
}

export function createEmptySettingsBundle(now: number = Date.now()): SettingsBundleV1 {
  return {
    schemaVersion: SETTINGS_BUNDLE_SCHEMA_VERSION,
    updatedAt: now,
    sections: {},
  };
}

/**
 * 归一化任意输入为合法的 `SettingsBundleV1`（过滤未知分区键并深拷贝值）。
 */
export function normalizeSettingsBundle(raw: unknown, now: number = Date.now()): SettingsBundleV1 {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptySettingsBundle(now);
  }
  const obj = raw as Record<string, unknown>;
  const updatedAt =
    typeof obj['updatedAt'] === 'number' && Number.isFinite(obj['updatedAt'])
      ? obj['updatedAt']
      : now;
  const rawSections =
    obj['sections'] && typeof obj['sections'] === 'object' && !Array.isArray(obj['sections'])
      ? (obj['sections'] as Record<string, unknown>)
      : {};

  const sections: SettingsSectionsMap = {};
  for (const key of SETTINGS_SECTION_KEYS) {
    const val = rawSections[key];
    if (val !== undefined) {
      sections[key] = cloneValue(val);
    }
  }

  return {
    schemaVersion: SETTINGS_BUNDLE_SCHEMA_VERSION,
    updatedAt,
    sections,
  };
}

/**
 * 将散落在 storage 里的旧键打包为 `SettingsBundleV1`（纯函数，不修改源对象）。
 */
export function packLegacySettings(
  rawStorage: Record<string, unknown>,
  options: { now?: number; sections?: readonly SettingsSectionKey[] } = {},
): SettingsBundleV1 {
  const targetSections = options.sections ?? SETTINGS_SECTION_KEYS;
  const sections: SettingsSectionsMap = {};
  for (const section of targetSections) {
    if (!isSettingsSectionKey(section)) continue;
    const legacyKey = LEGACY_SETTINGS_KEY_MAP[section];
    const value = rawStorage[legacyKey];
    if (value !== undefined) {
      sections[section] = cloneValue(value);
    }
  }
  return {
    schemaVersion: SETTINGS_BUNDLE_SCHEMA_VERSION,
    updatedAt: options.now ?? Date.now(),
    sections,
  };
}

/**
 * 将 `SettingsBundleV1` 解包回散落旧键映射（纯函数），用于向后兼容写回或备份恢复。
 */
export function unpackBundleToLegacy(
  bundle: SettingsBundleV1,
  options: { sections?: readonly SettingsSectionKey[] } = {},
): Record<string, unknown> {
  const normalized = normalizeSettingsBundle(bundle);
  const targetSections = options.sections ?? SETTINGS_SECTION_KEYS;
  const output: Record<string, unknown> = {};
  for (const section of targetSections) {
    if (!isSettingsSectionKey(section)) continue;
    const value = normalized.sections[section];
    if (value !== undefined) {
      output[LEGACY_SETTINGS_KEY_MAP[section]] = cloneValue(value);
    }
  }
  return output;
}

/**
 * 合并分区补丁到既有 bundle（纯函数；patch 中值为 `undefined` 的键跳过）。
 */
export function mergeSettingsBundles(
  base: SettingsBundleV1,
  patch: SettingsSectionsMap,
  now: number = Date.now(),
): SettingsBundleV1 {
  const next = normalizeSettingsBundle(base, now);
  for (const section of SETTINGS_SECTION_KEYS) {
    const incoming = patch[section];
    if (incoming !== undefined) {
      next.sections[section] = cloneValue(incoming);
    }
  }
  next.updatedAt = now;
  return next;
}

/**
 * 读取收敛后的 `settingsV1` 视图（自动融合现有散落键，不改动底层存储）。
 */
export async function readSettingsBundle(
  options: ReadSettingsBundleOptions = {},
): Promise<SettingsBundleV1> {
  const storage = resolveStorageArea(options.storage);
  const preferLegacy = options.preferLegacy !== false;
  const now = options.now ?? Date.now();

  const keysToFetch: string[] = [
    SETTINGS_BUNDLE_KEY,
    ...SETTINGS_SECTION_KEYS.map((section) => LEGACY_SETTINGS_KEY_MAP[section]),
  ];
  const raw = await storage.get(keysToFetch);

  const hasStoredBundle = isSettingsBundleV1(raw[SETTINGS_BUNDLE_KEY]);
  const storedBundle = hasStoredBundle
    ? normalizeSettingsBundle(raw[SETTINGS_BUNDLE_KEY], now)
    : createEmptySettingsBundle(now);
  const legacyPacked = packLegacySettings(raw, { now: storedBundle.updatedAt });

  const mergedSections: SettingsSectionsMap = {};
  for (const section of SETTINGS_SECTION_KEYS) {
    const bundleVal = storedBundle.sections[section];
    const legacyVal = legacyPacked.sections[section];
    if (preferLegacy) {
      if (legacyVal !== undefined) {
        mergedSections[section] = legacyVal;
      } else if (bundleVal !== undefined) {
        mergedSections[section] = bundleVal;
      }
    } else if (bundleVal !== undefined) {
      mergedSections[section] = bundleVal;
    } else if (legacyVal !== undefined) {
      mergedSections[section] = legacyVal;
    }
  }

  return {
    schemaVersion: SETTINGS_BUNDLE_SCHEMA_VERSION,
    updatedAt: hasStoredBundle ? storedBundle.updatedAt : now,
    sections: mergedSections,
  };
}

/**
 * 写入一个或多个设置分区到 `settingsV1`，默认同时双写对应既有散落键。
 */
export async function writeSettingsBundle(
  patch: SettingsSectionsMap,
  options: WriteSettingsBundleOptions = {},
): Promise<SettingsBundleV1> {
  const storage = resolveStorageArea(options.storage);
  const syncLegacyKeys = options.syncLegacyKeys !== false;
  const now = options.now ?? Date.now();

  return enqueueStorageWrite(async () => {
    const current = await readSettingsBundle({ storage, now });
    const next = mergeSettingsBundles(current, patch, now);

    const itemsToWrite: Record<string, unknown> = {
      [SETTINGS_BUNDLE_KEY]: next,
    };

    if (syncLegacyKeys) {
      for (const section of SETTINGS_SECTION_KEYS) {
        const value = patch[section];
        if (value !== undefined) {
          itemsToWrite[LEGACY_SETTINGS_KEY_MAP[section]] = cloneValue(value);
        }
      }
    }

    await storage.set(itemsToWrite);
    return next;
  });
}

/**
 * 温和迁移：把当前已存在的散落旧键打包写入 `settingsV1`，绝不删除或改写任何既有散落键。
 */
export async function migrateLegacySettingsToBundle(
  options: { storage?: StorageAreaLike; now?: number } = {},
): Promise<{ bundle: SettingsBundleV1; migratedSections: SettingsSectionKey[] }> {
  const storage = resolveStorageArea(options.storage);
  const now = options.now ?? Date.now();

  return enqueueStorageWrite(async () => {
    const legacyKeys = SETTINGS_SECTION_KEYS.map((section) => LEGACY_SETTINGS_KEY_MAP[section]);
    const raw = await storage.get([SETTINGS_BUNDLE_KEY, ...legacyKeys]);
    const existing = isSettingsBundleV1(raw[SETTINGS_BUNDLE_KEY])
      ? normalizeSettingsBundle(raw[SETTINGS_BUNDLE_KEY], now)
      : createEmptySettingsBundle(now);
    const legacyPacked = packLegacySettings(raw, { now });

    const migratedSections: SettingsSectionKey[] = [];
    const nextSections: SettingsSectionsMap = { ...existing.sections };
    for (const section of SETTINGS_SECTION_KEYS) {
      const val = legacyPacked.sections[section];
      if (val !== undefined) {
        nextSections[section] = val;
        migratedSections.push(section);
      }
    }

    const bundle: SettingsBundleV1 = {
      schemaVersion: SETTINGS_BUNDLE_SCHEMA_VERSION,
      updatedAt: now,
      sections: nextSections,
    };
    await storage.set({ [SETTINGS_BUNDLE_KEY]: bundle });
    return { bundle, migratedSections };
  });
}

/**
 * 将 `SettingsBundleV1` 解包回既有散落键（可选同时更新 `settingsV1`）。
 */
export async function restoreBundleToLegacyKeys(
  bundle: SettingsBundleV1,
  options: RestoreBundleOptions = {},
): Promise<SettingsSectionKey[]> {
  const storage = resolveStorageArea(options.storage);
  const writeBundle = options.writeBundle !== false;
  const now = options.now ?? Date.now();

  return enqueueStorageWrite(async () => {
    const normalized = normalizeSettingsBundle(bundle, now);
    const targetSections = options.sections ?? SETTINGS_SECTION_KEYS;
    const legacyItems = unpackBundleToLegacy(normalized, { sections: targetSections });
    const restored: SettingsSectionKey[] = [];
    for (const section of targetSections) {
      if (isSettingsSectionKey(section) && normalized.sections[section] !== undefined) {
        restored.push(section);
      }
    }

    const payload: Record<string, unknown> = { ...legacyItems };
    if (writeBundle) {
      payload[SETTINGS_BUNDLE_KEY] = {
        ...normalized,
        updatedAt: now,
      };
    }

    if (Object.keys(payload).length > 0) {
      await storage.set(payload);
    }
    return restored;
  });
}

export async function getSettingsSection<T = unknown>(
  section: SettingsSectionKey,
  options: ReadSettingsBundleOptions = {},
): Promise<T | undefined> {
  const bundle = await readSettingsBundle(options);
  return bundle.sections[section] as T | undefined;
}

export async function setSettingsSection<T = unknown>(
  section: SettingsSectionKey,
  value: T,
  options: WriteSettingsBundleOptions = {},
): Promise<SettingsBundleV1> {
  return writeSettingsBundle({ [section]: value }, options);
}
