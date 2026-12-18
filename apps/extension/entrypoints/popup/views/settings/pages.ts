/**
 * 弹窗 / 侧边栏设置页的严格两层状态模型（仿 iOS 设置页：一级目录 → 二级详情）。
 * 彻底消除 3–4 层返回栈：任何设置项最多点一次进入二级详情，左上角「< 设置」一键回一级目录。
 */
import type { UI_COPY, UiLanguage } from '../../../../src/lib/platform/i18n';

export type SettingsSection =
  | 'general'
  | 'hot'
  | 'profile'
  | 'studio'
  | 'write'
  | 'filter'
  | 'ai'
  | 'keywords'
  | 'lists'
  | 'bridge'
  | 'data'
  | 'about';

export type SettingsListTab = 'blocked' | 'allowlist' | 'following';

export interface SettingsRoute {
  /** null 表示一级菜单目录；非空表示对应的二级详情页。 */
  section: SettingsSection | null;
  listTab: SettingsListTab;
}

export function settingsSectionTitle(
  t: (typeof UI_COPY)[UiLanguage],
  section: SettingsSection,
): string {
  switch (section) {
    case 'general':
      return t.general;
    case 'hot':
      return t.hot;
    case 'profile':
      return t.settingsNavProfile;
    case 'studio':
      return t.studioNav;
    case 'write':
      return t.settingsNavWrite;
    case 'filter':
      return t.settingsNavFilter;
    case 'ai':
      return t.settingsNavAi;
    case 'keywords':
      return t.keywords;
    case 'lists':
      return t.settingsNavLists;
    case 'bridge':
      return t.settingsNavBridge;
    case 'data':
      return t.groupData;
    case 'about':
      return t.about;
  }
}
