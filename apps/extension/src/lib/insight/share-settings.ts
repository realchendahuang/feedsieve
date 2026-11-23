/**
 * 分享菜单与原生复制链接的本地偏好（browser.storage.local，不上传）。
 *
 * 与 `moduleSettingsV1.shareMenu`（总开关）解耦：总开关关掉时停用一切行为但不清偏好，
 * 重新打开即按这里的设置恢复。
 */
import {
  isNativeLinkCleanMode,
  isSharePreviewProvider,
  type NativeLinkCleanMode,
  type SharePreviewProvider,
} from './tweet-link';

export const SHARE_SETTINGS_KEY = 'shareSettingsV1';

export interface ShareSettings {
  /** 原生「复制链接」处理方式：strip（默认去追踪参）| preview（转预览域名）| off（不处理） */
  nativeLinkClean: NativeLinkCleanMode;
  /** 分享菜单预览项与 preview 模式使用的代理域；'off' 时不注入预览菜单项 */
  previewProvider: SharePreviewProvider;
}

export const DEFAULT_SHARE_SETTINGS: ShareSettings = {
  nativeLinkClean: 'strip',
  previewProvider: 'fixupx',
};

export function normalizeShareSettings(raw: unknown): ShareSettings {
  const value = (raw ?? {}) as Partial<ShareSettings>;
  return {
    nativeLinkClean: isNativeLinkCleanMode(value.nativeLinkClean)
      ? value.nativeLinkClean
      : DEFAULT_SHARE_SETTINGS.nativeLinkClean,
    previewProvider: isSharePreviewProvider(value.previewProvider)
      ? value.previewProvider
      : DEFAULT_SHARE_SETTINGS.previewProvider,
  };
}

export async function getShareSettings(): Promise<ShareSettings> {
  const stored = await browser.storage.local.get(SHARE_SETTINGS_KEY);
  return normalizeShareSettings(stored[SHARE_SETTINGS_KEY]);
}

export async function setShareSettings(patch: Partial<ShareSettings>): Promise<ShareSettings> {
  const next = normalizeShareSettings({ ...(await getShareSettings()), ...patch });
  await browser.storage.local.set({ [SHARE_SETTINGS_KEY]: next });
  return next;
}

export function subscribeShareSettings(onChange: (settings: ShareSettings) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, areaName: string): void => {
    if (areaName !== 'local' || !changes[SHARE_SETTINGS_KEY]) return;
    onChange(normalizeShareSettings(changes[SHARE_SETTINGS_KEY].newValue));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
