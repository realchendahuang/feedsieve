/**
 * 设置首页 3 档角色预设（纯净阅读 / 情报猎手 / 创作者全能）。
 *
 * 纯映射层：直接读写既有 ModuleSettings（moduleSettingsV1），不引入新存储键、不删改既有单开关；
 * 用户在二级页手动改动任意开关偏离预设后，自动识别为 'custom'。
 */
import type { ModuleSettings } from './module-settings';

export type RolePresetId = 'reader' | 'hunter' | 'creator';

export type DetectedRolePreset = RolePresetId | 'custom';

export const ROLE_PRESET_IDS: readonly RolePresetId[] = ['reader', 'hunter', 'creator'];

const MODULE_KEYS: readonly (keyof ModuleSettings)[] = [
  'hot',
  'profile',
  'studio',
  'write',
  'aiCheck',
  'filter',
  'shareMenu',
];

export const ROLE_PRESET_MODULES: Readonly<Record<RolePresetId, Readonly<ModuleSettings>>> = {
  /** 纯净阅读：专注屏蔽水军与 AI 味，保留分享链接净化；关闭热帖、博主与创作工具。 */
  reader: {
    hot: false,
    profile: false,
    studio: false,
    write: false,
    aiCheck: true,
    filter: true,
    shareMenu: true,
  },
  /** 情报猎手：开启发现（热帖 + 博主）与屏蔽 + 分享增强；关闭创作数据与发帖排期。 */
  hunter: {
    hot: true,
    profile: true,
    studio: false,
    write: false,
    aiCheck: true,
    filter: true,
    shareMenu: true,
  },
  /** 创作者全能：全部模块开启（与默认全开一致）。 */
  creator: {
    hot: true,
    profile: true,
    studio: true,
    write: true,
    aiCheck: true,
    filter: true,
    shareMenu: true,
  },
};

export function getRolePresetModules(preset: RolePresetId): ModuleSettings {
  return { ...ROLE_PRESET_MODULES[preset] };
}

export function detectRolePreset(settings: ModuleSettings): DetectedRolePreset {
  for (const id of ROLE_PRESET_IDS) {
    const target = ROLE_PRESET_MODULES[id];
    if (MODULE_KEYS.every((key) => settings[key] === target[key])) {
      return id;
    }
  }
  return 'custom';
}
