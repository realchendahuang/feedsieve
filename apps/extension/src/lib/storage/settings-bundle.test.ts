import { describe, expect, it } from 'vitest';
import {
  getSettingsSection,
  isSettingsBundleV1,
  LEGACY_SETTINGS_KEY_MAP,
  mergeSettingsBundles,
  migrateLegacySettingsToBundle,
  normalizeSettingsBundle,
  packLegacySettings,
  readSettingsBundle,
  restoreBundleToLegacyKeys,
  setSettingsSection,
  SETTINGS_BUNDLE_KEY,
  SETTINGS_BUNDLE_SCHEMA_VERSION,
  type StorageAreaLike,
  unpackBundleToLegacy,
  writeSettingsBundle,
} from './settings-bundle';

function createMemoryStorage(initial: Record<string, unknown> = {}): {
  storage: StorageAreaLike;
  raw: Record<string, unknown>;
} {
  const raw: Record<string, unknown> = structuredClone(initial);
  const storage: StorageAreaLike = {
    async get(keys?: string | string[] | null): Promise<Record<string, unknown>> {
      if (keys === undefined || keys === null) {
        return structuredClone(raw);
      }
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) {
        if (k in raw) {
          out[k] = structuredClone(raw[k]);
        }
      }
      return out;
    },
    async set(items: Record<string, unknown>): Promise<void> {
      for (const [k, v] of Object.entries(items)) {
        raw[k] = structuredClone(v);
      }
    },
  };
  return { storage, raw };
}

describe('settings-bundle', () => {
  it('packLegacySettings 与 unpackBundleToLegacy 可逆打包/解包并带 schemaVersion 标记', () => {
    const legacyRaw = {
      [LEGACY_SETTINGS_KEY_MAP.ui]: { cleanUi: true, themeMode: 'dark' },
      [LEGACY_SETTINGS_KEY_MAP.modules]: { hot: true, filter: true },
      [LEGACY_SETTINGS_KEY_MAP.language]: 'zh',
      unrelatedKey: 'should-be-ignored',
    };

    const packed = packLegacySettings(legacyRaw, { now: 1700000000000 });
    expect(isSettingsBundleV1(packed)).toBe(true);
    expect(packed.schemaVersion).toBe(SETTINGS_BUNDLE_SCHEMA_VERSION);
    expect(packed.updatedAt).toBe(1700000000000);
    expect(packed.sections).toEqual({
      ui: { cleanUi: true, themeMode: 'dark' },
      modules: { hot: true, filter: true },
      language: 'zh',
    });

    const unpacked = unpackBundleToLegacy(packed);
    expect(unpacked).toEqual({
      uiSettingsV1: { cleanUi: true, themeMode: 'dark' },
      moduleSettingsV1: { hot: true, filter: true },
      uiLanguage: 'zh',
    });

    const partialUnpack = unpackBundleToLegacy(packed, { sections: ['ui'] });
    expect(partialUnpack).toEqual({
      uiSettingsV1: { cleanUi: true, themeMode: 'dark' },
    });
  });

  it('normalizeSettingsBundle 会过滤未知分区并校验结构', () => {
    expect(isSettingsBundleV1(null)).toBe(false);
    expect(isSettingsBundleV1({ schemaVersion: 99, updatedAt: 1, sections: {} })).toBe(false);

    const normalized = normalizeSettingsBundle(
      {
        schemaVersion: 99,
        updatedAt: 'bad',
        sections: {
          ui: { cleanUi: true },
          unknownFutureKey: { foo: 'bar' },
        },
      },
      12345,
    );
    expect(normalized).toEqual({
      schemaVersion: 1,
      updatedAt: 12345,
      sections: { ui: { cleanUi: true } },
    });
  });

  it('mergeSettingsBundles 增量合并分区且忽略 undefined', () => {
    const base = packLegacySettings(
      { uiSettingsV1: { cleanUi: false }, uiLanguage: 'en' },
      { now: 100 },
    );
    const merged = mergeSettingsBundles(
      base,
      { ui: { cleanUi: true }, language: undefined, studio: { enabled: true } },
      200,
    );
    expect(merged.updatedAt).toBe(200);
    expect(merged.sections).toEqual({
      ui: { cleanUi: true },
      language: 'en',
      studio: { enabled: true },
    });
  });

  it('writeSettingsBundle 默认同时双写 settingsV1 与既有散落键，不破坏其它既有键', async () => {
    const { storage, raw } = createMemoryStorage({
      communitySettings: { enabled: true },
      customUnrelatedKey: 42,
    });

    const next = await writeSettingsBundle(
      {
        ui: { cleanUi: true, themeMode: 'light' },
        language: 'zh',
      },
      { storage, now: 5000 },
    );

    expect(next.schemaVersion).toBe(1);
    expect(next.updatedAt).toBe(5000);
    expect(raw[SETTINGS_BUNDLE_KEY]).toEqual(next);
    // 既有散落键同步更新
    expect(raw['uiSettingsV1']).toEqual({ cleanUi: true, themeMode: 'light' });
    expect(raw['uiLanguage']).toBe('zh');
    // 未改动键完整保留
    expect(raw['communitySettings']).toEqual({ enabled: true });
    expect(raw['customUnrelatedKey']).toBe(42);
  });

  it('readSettingsBundle 默认尊重既有散落键的最新直写，也支持 preferLegacy: false', async () => {
    const { storage, raw } = createMemoryStorage();
    await writeSettingsBundle({ ui: { cleanUi: false }, language: 'en' }, { storage, now: 1000 });

    // 模拟旧模块直接写散落键，未更新 settingsV1
    raw['uiSettingsV1'] = { cleanUi: true };

    const preferLegacyView = await readSettingsBundle({ storage });
    expect(preferLegacyView.sections.ui).toEqual({ cleanUi: true });
    expect(preferLegacyView.sections.language).toBe('en');

    const preferBundleView = await readSettingsBundle({ storage, preferLegacy: false });
    expect(preferBundleView.sections.ui).toEqual({ cleanUi: false });
  });

  it('migrateLegacySettingsToBundle 温和迁移：只写 settingsV1，不删除也不改写既有散落键', async () => {
    const { storage, raw } = createMemoryStorage({
      uiSettingsV1: { cleanUi: true },
      insightBadges: false,
      profileLine: true,
    });

    const { bundle, migratedSections } = await migrateLegacySettingsToBundle({
      storage,
      now: 9000,
    });

    expect(migratedSections).toEqual(['ui', 'insightBadges', 'profileLine']);
    expect(bundle.schemaVersion).toBe(1);
    expect(bundle.sections).toEqual({
      ui: { cleanUi: true },
      insightBadges: false,
      profileLine: true,
    });
    expect(raw['uiSettingsV1']).toEqual({ cleanUi: true });
    expect(raw['insightBadges']).toBe(false);
    expect(raw['profileLine']).toBe(true);
    expect(raw[SETTINGS_BUNDLE_KEY]).toEqual(bundle);
  });

  it('restoreBundleToLegacyKeys 与 getSettingsSection/setSettingsSection 正常工作', async () => {
    const { storage, raw } = createMemoryStorage();
    const bundle = packLegacySettings(
      {
        moduleSettingsV1: { hot: false, filter: true },
        crmSettingsV1: { showNote: true },
      },
      { now: 7000 },
    );

    const restored = await restoreBundleToLegacyKeys(bundle, { storage, now: 8000 });
    expect(restored).toEqual(['modules', 'crm']);
    expect(raw['moduleSettingsV1']).toEqual({ hot: false, filter: true });
    expect(raw['crmSettingsV1']).toEqual({ showNote: true });

    await setSettingsSection('timelineViews', false, { storage, now: 8500 });
    expect(await getSettingsSection<boolean>('timelineViews', { storage })).toBe(false);
    expect(raw['timelineViews']).toBe(false);
  });

  it('并发写入经 storage-mutex 串行化，不丢失任一分区更新', async () => {
    const { storage } = createMemoryStorage();
    await Promise.all([
      setSettingsSection('ui', { cleanUi: true }, { storage, now: 1 }),
      setSettingsSection('language', 'zh', { storage, now: 2 }),
      setSettingsSection('insightBadges', false, { storage, now: 3 }),
    ]);

    const final = await readSettingsBundle({ storage });
    expect(final.sections.ui).toEqual({ cleanUi: true });
    expect(final.sections.language).toBe('zh');
    expect(final.sections.insightBadges).toBe(false);
  });
});
