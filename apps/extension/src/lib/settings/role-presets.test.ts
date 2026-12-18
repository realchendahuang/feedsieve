import { describe, expect, it } from 'vitest';
import { DEFAULT_MODULE_SETTINGS } from './module-settings';
import {
  detectRolePreset,
  getRolePresetModules,
  ROLE_PRESET_IDS,
  ROLE_PRESET_MODULES,
} from './role-presets';

describe('role-presets (3 档角色预设映射)', () => {
  it('默认全开模块配置对应创作者全能预设', () => {
    expect(detectRolePreset(DEFAULT_MODULE_SETTINGS)).toBe('creator');
  });

  it('3 档预设互不重叠且可双向精确识别', () => {
    for (const id of ROLE_PRESET_IDS) {
      const copy = getRolePresetModules(id);
      expect(copy).toEqual(ROLE_PRESET_MODULES[id]);
      expect(copy).not.toBe(ROLE_PRESET_MODULES[id]);
      expect(detectRolePreset(copy)).toBe(id);
    }
  });

  it('纯净阅读仅开启屏蔽/AI/分享增强，情报猎手叠加发现模块', () => {
    expect(getRolePresetModules('reader')).toEqual({
      hot: false,
      profile: false,
      studio: false,
      write: false,
      aiCheck: true,
      filter: true,
      shareMenu: true,
    });
    expect(getRolePresetModules('hunter')).toEqual({
      hot: true,
      profile: true,
      studio: false,
      write: false,
      aiCheck: true,
      filter: true,
      shareMenu: true,
    });
  });

  it('手动偏离任一既有开关时自动识别为 custom', () => {
    expect(detectRolePreset({ ...getRolePresetModules('reader'), write: true })).toBe('custom');
    expect(detectRolePreset({ ...getRolePresetModules('hunter'), shareMenu: false })).toBe(
      'custom',
    );
    expect(detectRolePreset({ ...getRolePresetModules('creator'), filter: false })).toBe('custom');
  });
});
