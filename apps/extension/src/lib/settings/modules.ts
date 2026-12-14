/**
 * 模块注册表：顶部 3 格场景分组、二级导航、模块齿轮页、模块总开关的唯一来源。
 *
 * 弹窗、内容脚本、后台都从这里读「有哪些模块、顺序、分组、开关字段」，
 * 避免 tab 顺序、设置入口、开关字段三处各写一份。
 */
import type { ModuleSettings } from './module-settings';

export type ModuleId = 'hot' | 'profile' | 'studio' | 'write' | 'filter' | 'ai';

export type ModuleGroupId = 'discover' | 'creator' | 'noise';

/** 齿轮页：每个模块自己的二级设置页（在模块视图内打开）。 */
export type ModuleSettingsPage =
  | 'hotSettings'
  | 'profileSettings'
  | 'studioSettings'
  | 'writeSettings'
  | 'filterSettings'
  | 'aiSettings';

export interface ModuleDef {
  id: ModuleId;
  /** 模块名（用于二级 tab 与全局模块开关列表） */
  labelKey: 'hot' | 'profileNav' | 'studioNav' | 'writeNav' | 'aiNav' | 'filterNav';
  /** 悬浮提示 */
  titleKey?: 'hotTabTitle' | 'profileTabTitle' | 'studioTabTitle' | 'writeTabTitle';
  /** 齿轮页标题的 i18n key */
  settingsKey:
    | 'hotSettings'
    | 'profileSettings'
    | 'studioSettings'
    | 'writeSettings'
    | 'filterSettings'
    | 'aiSettings';
  settingsPage: ModuleSettingsPage;
  /** 模块总开关在 ModuleSettings 里的字段名（ai 是 aiCheck，避免与 tab 名混用） */
  settingKey: keyof ModuleSettings;
  enabled: (settings: ModuleSettings) => boolean;
}

/** 固定顺序：热帖 → 博主 → 创作数据 → 排期 → 黑名单 → AI 号。
 *  顺序与 MODULE_GROUPS 三个场景分组一致，保证「设置 › 模块开关」与顶栏层次对齐。 */
export const MODULES: readonly ModuleDef[] = [
  {
    id: 'hot',
    settingKey: 'hot',
    labelKey: 'hot',
    titleKey: 'hotTabTitle',
    settingsKey: 'hotSettings',
    settingsPage: 'hotSettings',
    enabled: (settings) => settings.hot,
  },
  {
    id: 'profile',
    settingKey: 'profile',
    labelKey: 'profileNav',
    titleKey: 'profileTabTitle',
    settingsKey: 'profileSettings',
    settingsPage: 'profileSettings',
    enabled: (settings) => settings.profile,
  },
  {
    id: 'studio',
    settingKey: 'studio',
    labelKey: 'studioNav',
    titleKey: 'studioTabTitle',
    settingsKey: 'studioSettings',
    settingsPage: 'studioSettings',
    enabled: (settings) => settings.studio,
  },
  {
    id: 'write',
    settingKey: 'write',
    labelKey: 'writeNav',
    titleKey: 'writeTabTitle',
    settingsKey: 'writeSettings',
    settingsPage: 'writeSettings',
    enabled: (settings) => settings.write,
  },
  {
    id: 'filter',
    settingKey: 'filter',
    labelKey: 'filterNav',
    settingsKey: 'filterSettings',
    settingsPage: 'filterSettings',
    enabled: (settings) => settings.filter,
  },
  {
    id: 'ai',
    settingKey: 'aiCheck',
    labelKey: 'aiNav',
    settingsKey: 'aiSettings',
    settingsPage: 'aiSettings',
    enabled: (settings) => settings.aiCheck,
  },
];

/**
 * 顶栏 3 格场景分组：
 * - discover（发现）：热帖 + 博主
 * - creator（创作）：创作数据（概览/内容）+ 排期
 * - noise（屏蔽）：黑名单 + AI 号（外加常驻静音词）
 */
export interface ModuleGroupDef {
  id: ModuleGroupId;
  labelKey: 'discoverNav' | 'creatorNav' | 'noiseNav';
  titleKey: 'discoverTabTitle' | 'creatorTabTitle' | 'noiseTabTitle';
  moduleIds: readonly ModuleId[];
  /** 即使组内所有模块都被关掉，分组是否依然常驻（屏蔽组含常驻静音词）。 */
  alwaysVisible?: boolean;
}

export const MODULE_GROUPS: readonly ModuleGroupDef[] = [
  {
    id: 'discover',
    labelKey: 'discoverNav',
    titleKey: 'discoverTabTitle',
    moduleIds: ['hot', 'profile'],
  },
  {
    id: 'creator',
    labelKey: 'creatorNav',
    titleKey: 'creatorTabTitle',
    moduleIds: ['studio', 'write'],
  },
  {
    id: 'noise',
    labelKey: 'noiseNav',
    titleKey: 'noiseTabTitle',
    moduleIds: ['filter', 'ai'],
    alwaysVisible: true,
  },
];

/** 模块属于哪个顶栏分组。 */
export function groupOf(moduleId: ModuleId): ModuleGroupDef | undefined {
  return MODULE_GROUPS.find((group) => group.moduleIds.includes(moduleId));
}

export function groupById(id: ModuleGroupId): ModuleGroupDef {
  const found = MODULE_GROUPS.find((group) => group.id === id);
  if (!found) throw new Error(`unknown group: ${id}`);
  return found;
}

export function enabledModules(settings: ModuleSettings | null): ModuleDef[] {
  if (!settings) return [...MODULES];
  return MODULES.filter((module) => module.enabled(settings));
}

export function moduleById(id: ModuleId): ModuleDef {
  const found = MODULES.find((module) => module.id === id);
  if (!found) throw new Error(`unknown module: ${id}`);
  return found;
}

export function isModuleId(value: unknown): value is ModuleId {
  return typeof value === 'string' && MODULES.some((module) => module.id === value);
}
