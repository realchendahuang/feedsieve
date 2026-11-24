/**
 * 本地账号备注与资料卡关系条的纯显示偏好（browser.storage.local）。
 *
 * 只存布尔开关与展示风格，不含任何关系或备注内容，因此可安全纳入 personal-config.ts v2。
 */
import { enqueueStorageWrite } from '../platform/storage-mutex';

export type NoteDisplayMode = 'alias_first' | 'tag_first';

export interface CrmSettings {
  /** 在博主主页资料卡下方显示「历史对话 + 本地备注」轻量操作条。 */
  profileCrmBar: boolean;
  /** 在 X 时间线/评论区对「已写备注的账号」显示紧凑胶囊（未备注账号始终零注入）。 */
  timelineNoteChips: boolean;
  /** 时间线胶囊优先展示微信式备注名还是首个标签。 */
  noteDisplayMode: NoteDisplayMode;
}

export const CRM_SETTINGS_KEY = 'crmSettingsV1';

export const DEFAULT_CRM_SETTINGS: CrmSettings = {
  profileCrmBar: true,
  timelineNoteChips: true,
  noteDisplayMode: 'alias_first',
};

export function isNoteDisplayMode(value: unknown): value is NoteDisplayMode {
  return value === 'alias_first' || value === 'tag_first';
}

export function normalizeCrmSettings(value: unknown): CrmSettings {
  if (!value || typeof value !== 'object') return { ...DEFAULT_CRM_SETTINGS };
  const raw = value as Record<string, unknown>;
  return {
    profileCrmBar:
      typeof raw.profileCrmBar === 'boolean'
        ? raw.profileCrmBar
        : DEFAULT_CRM_SETTINGS.profileCrmBar,
    timelineNoteChips:
      typeof raw.timelineNoteChips === 'boolean'
        ? raw.timelineNoteChips
        : DEFAULT_CRM_SETTINGS.timelineNoteChips,
    noteDisplayMode: isNoteDisplayMode(raw.noteDisplayMode)
      ? raw.noteDisplayMode
      : DEFAULT_CRM_SETTINGS.noteDisplayMode,
  };
}

export async function getCrmSettings(): Promise<CrmSettings> {
  try {
    const stored = await browser.storage.local.get(CRM_SETTINGS_KEY);
    return normalizeCrmSettings(stored[CRM_SETTINGS_KEY]);
  } catch {
    return { ...DEFAULT_CRM_SETTINGS };
  }
}

export async function setCrmSettings(patch: Partial<CrmSettings>): Promise<CrmSettings> {
  return enqueueStorageWrite(async () => {
    const current = await getCrmSettings();
    const next = normalizeCrmSettings({ ...current, ...patch });
    await browser.storage.local.set({ [CRM_SETTINGS_KEY]: next });
    return next;
  });
}

export async function replaceCrmSettings(next: CrmSettings): Promise<CrmSettings> {
  return enqueueStorageWrite(async () => {
    const normalized = normalizeCrmSettings(next);
    await browser.storage.local.set({ [CRM_SETTINGS_KEY]: normalized });
    return normalized;
  });
}

export function subscribeCrmSettings(onChange: (settings: CrmSettings) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, areaName: string): void => {
    if (areaName !== 'local' || !changes[CRM_SETTINGS_KEY]) return;
    onChange(normalizeCrmSettings(changes[CRM_SETTINGS_KEY].newValue));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
