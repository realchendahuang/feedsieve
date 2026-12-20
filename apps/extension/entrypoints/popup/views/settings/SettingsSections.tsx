import { MARK_STRENGTHS, type MarkStrength, type WhitelistEntry } from '@feedsieve/community-lists';
import { useEffect, useState, type ReactNode } from 'react';
import {
  ToneButton,
  ToneCard,
  ToneHelpIcon,
  ToneInput,
  ToneSegmentedControl,
  ToneSwitch,
  ToneTabs,
} from '../../../../src/components/ui';
import type { CommunitySettings } from '../../../../src/lib/community/community-store';
import type { ScheduleSettings } from '../../../../src/lib/compose/schedule-slots';
import {
  getScheduleSettings,
  setScheduleSettings,
  subscribeScheduleSettings,
} from '../../../../src/lib/compose/schedule-store';
import {
  getCrmSettings,
  setCrmSettings,
  subscribeCrmSettings,
  type CrmSettings,
  type NoteDisplayMode,
} from '../../../../src/lib/crm/crm-settings';
import {
  BUNDLED_KEYWORD_PACK_CATALOG,
  getKeywordPackCatalog,
  type KeywordPackCatalog,
} from '../../../../src/lib/detection/keyword-packs';
import {
  getKeywordRuleSettings,
  type KeywordRuleSettings,
} from '../../../../src/lib/detection/keyword-rules';
import {
  getInsightBadgesEnabled,
  getProfileLineEnabled,
  getTimelineViewsEnabled,
  setInsightBadgesEnabled,
  setProfileLineEnabled,
  setTimelineViewsEnabled,
  subscribeInsightBadges,
  subscribeProfileLineEnabled,
  subscribeTimelineViews,
} from '../../../../src/lib/insight/insight-settings';
import {
  getShareSettings,
  setShareSettings,
  subscribeShareSettings,
  type ShareSettings,
} from '../../../../src/lib/insight/share-settings';
import {
  NATIVE_LINK_CLEAN_MODES,
  SHARE_PREVIEW_PROVIDERS,
  type NativeLinkCleanMode,
  type SharePreviewProvider,
} from '../../../../src/lib/insight/tweet-link';
import { setUiLanguage, UI_COPY, type UiLanguage } from '../../../../src/lib/platform/i18n';
import {
  DEFAULT_PRESET,
  getSafetyBudgetOverride,
  SAFETY_PRESETS,
  setSafetyBudgetOverride,
} from '../../../../src/lib/queue/block-safety';
import type { ModuleSettings } from '../../../../src/lib/settings/module-settings';
import {
  getSearchAssistEnabled,
  getSearchSidebarChannelsEnabled,
  setSearchAssistEnabled,
  setSearchSidebarChannelsEnabled,
  subscribeSearchAssistEnabled,
  subscribeSearchSidebarChannelsEnabled,
} from '../../../../src/lib/settings/search-assist';
import {
  applyThemeModeToDocument,
  getUiSettings,
  setUiSettings,
  setUiThemeMode,
  subscribeUiSettings,
  writeCachedUiThemeMode,
  type UiSettings,
  type UiThemeMode,
} from '../../../../src/lib/settings/ui-settings';
import {
  clearCreatorStudioData,
  getStudioSettings,
  setStudioSettings,
  subscribeStudioSettings,
  type StudioSettings,
} from '../../../../src/lib/studio/studio-store';
import KeywordsView from '../KeywordsView';
import { AllNotesDirectory, useAccountNotesIndex } from '../ProfileCrmSection';
import { STRENGTH_HINTS, STRENGTH_LABELS } from '../shared';
import AccountNotesBackupRow from './AccountNotesBackupRow';
import { AiDisplaySettings } from './AiDisplaySettings';
import AllowlistPage from './AllowlistPage';
import ArticleBackups from './ArticleBackups';
import BackupRow from './BackupRow';
import BlockedPage from './BlockedPage';
import CadencePage from './CadencePage';
import CommunityPacksSection from './CommunityPacksSection';
import FollowingPage from './FollowingPage';
import type { SettingsListTab } from './pages';
import { ClearProfilesButton, extensionVersion, Row } from './shared';
import type { SubpageSendToXPage } from './types';

/** iOS Inset Grouped 分组圆角白卡（对标 ToneListGroup variant="inset"）。 */
export function SettingsGroupCard({
  title,
  hint,
  padded = false,
  children,
}: {
  title?: ReactNode;
  hint?: string;
  padded?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="settings-ios-group">
      {title ? (
        <div className="settings-ios-group-head">
          <h3 className="settings-ios-group-title">{title}</h3>
          {hint ? <ToneHelpIcon text={hint} /> : null}
        </div>
      ) : null}
      <ToneCard className={`settings-ios-card${padded ? ' is-padded' : ''}`}>{children}</ToneCard>
    </section>
  );
}

async function openTab(url: string): Promise<void> {
  try {
    const [current] = await browser.tabs.query({ active: true, currentWindow: true });
    await browser.tabs.create({
      url,
      active: true,
      ...(current?.index !== undefined ? { index: current.index + 1 } : {}),
    });
  } catch {
    window.open(url, '_blank', 'noopener');
  }
}

const APPEARANCE_COPY = {
  zh: {
    group: '外观与语言',
    theme: '主题模式',
    modes: { system: '跟随系统', light: '浅色', dark: '深色' },
  },
  en: {
    group: 'Appearance',
    theme: 'Theme',
    modes: { system: 'System', light: 'Light', dark: 'Dark' },
  },
} as const;

type BooleanUiSettingKey = Exclude<keyof UiSettings, 'themeMode'>;

function applyThemeModeImmediate(mode: UiThemeMode): void {
  writeCachedUiThemeMode(mode);
  applyThemeModeToDocument(mode);
}

export function GeneralDetail({
  language,
  notify,
  modules,
  onUpdateModule,
  onLanguageChange,
}: {
  language: UiLanguage;
  notify: (message: string | null) => void;
  modules: ModuleSettings | null;
  onUpdateModule: (patch: Partial<ModuleSettings>) => void;
  onLanguageChange: (next: UiLanguage) => void;
}) {
  const t = UI_COPY[language];
  const appearance = APPEARANCE_COPY[language];
  const [themeMode, setThemeMode] = useState<UiThemeMode>('system');
  const [shareSettings, setShareSettingsState] = useState<ShareSettings | null>(null);
  const [searchAssist, setSearchAssist] = useState<boolean | null>(null);
  const [searchSidebarChannels, setSearchSidebarChannels] = useState<boolean | null>(null);
  const [savingShare, setSavingShare] = useState(false);

  useEffect(() => {
    let active = true;
    void getUiSettings()
      .then((value) => {
        if (active) setThemeMode(value.themeMode);
      })
      .catch(() => undefined);
    void getShareSettings().then((value) => {
      if (active) setShareSettingsState(value);
    });
    void getSearchAssistEnabled().then((value) => {
      if (active) setSearchAssist(value);
    });
    void getSearchSidebarChannelsEnabled().then((value) => {
      if (active) setSearchSidebarChannels(value);
    });
    const unsubs = [
      subscribeUiSettings((next) => {
        if (active) setThemeMode(next.themeMode);
      }),
      subscribeShareSettings((next) => {
        if (active) setShareSettingsState(next);
      }),
      subscribeSearchAssistEnabled((next) => {
        if (active) setSearchAssist(next);
      }),
      subscribeSearchSidebarChannelsEnabled((next) => {
        if (active) setSearchSidebarChannels(next);
      }),
    ];
    return () => {
      active = false;
      unsubs.forEach((unsub) => unsub());
    };
  }, []);

  async function selectThemeMode(next: UiThemeMode): Promise<void> {
    if (next === themeMode) return;
    setThemeMode(next);
    applyThemeModeImmediate(next);
    await setUiThemeMode(next);
  }

  async function selectLanguage(next: UiLanguage): Promise<void> {
    if (next === language) return;
    notify(null);
    onLanguageChange(next);
    await setUiLanguage(next);
  }

  async function updateShareNativeClean(mode: NativeLinkCleanMode): Promise<void> {
    if (!shareSettings || savingShare) return;
    setSavingShare(true);
    try {
      const nextPatch: Partial<ShareSettings> = {
        ...shareSettings,
        nativeLinkClean: mode,
        ...(mode === 'preview' && shareSettings.previewProvider === 'off'
          ? { previewProvider: 'fixupx' }
          : {}),
      };
      setShareSettingsState(await setShareSettings(nextPatch));
    } finally {
      setSavingShare(false);
    }
  }

  async function updateSharePreviewProvider(provider: SharePreviewProvider): Promise<void> {
    if (!shareSettings || savingShare) return;
    setSavingShare(true);
    try {
      const nextPatch: Partial<ShareSettings> = {
        ...shareSettings,
        previewProvider: provider,
        ...(provider === 'off' && shareSettings.nativeLinkClean === 'preview'
          ? { nativeLinkClean: 'strip' }
          : {}),
      };
      setShareSettingsState(await setShareSettings(nextPatch));
    } finally {
      setSavingShare(false);
    }
  }

  return (
    <div className="settings-ios-stack">
      <SettingsGroupCard title={appearance.group}>
        <Row label={appearance.theme}>
          <ToneSegmentedControl
            ariaLabel={appearance.theme}
            size="sm"
            value={themeMode}
            onChange={(next: UiThemeMode) => void selectThemeMode(next)}
            items={(['system', 'light', 'dark'] as const).map((mode) => ({
              value: mode,
              label: appearance.modes[mode],
            }))}
          />
        </Row>
        <Row label={t.languageSetting}>
          <ToneSegmentedControl
            ariaLabel={t.language}
            size="sm"
            value={language}
            onChange={(next) => void selectLanguage(next)}
            items={[
              { value: 'zh', label: '中文' },
              { value: 'en', label: 'EN' },
            ]}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsShareSection}>
        <Row label={t.moduleShare} hint={t.moduleShareHint}>
          <ToneSwitch
            checked={modules?.shareMenu ?? true}
            disabled={modules === null}
            label={t.moduleShare}
            onCheckedChange={(enabled) => onUpdateModule({ shareMenu: enabled })}
          />
        </Row>
        <Row label={t.shareNativeClean} hint={t.shareNativeCleanHint}>
          <ToneSegmentedControl
            ariaLabel={t.shareNativeClean}
            size="sm"
            value={shareSettings?.nativeLinkClean}
            onChange={(mode) => void updateShareNativeClean(mode)}
            items={NATIVE_LINK_CLEAN_MODES.map((mode) => ({
              value: mode,
              label: t.shareNativeModes[mode],
              disabled:
                modules === null || !modules.shareMenu || shareSettings === null || savingShare,
            }))}
          />
        </Row>
        <Row label={t.sharePreviewLink} hint={t.sharePreviewLinkHint}>
          <ToneSegmentedControl
            ariaLabel={t.sharePreviewLink}
            size="sm"
            value={shareSettings?.previewProvider}
            onChange={(provider) => void updateSharePreviewProvider(provider)}
            items={SHARE_PREVIEW_PROVIDERS.map((provider) => ({
              value: provider,
              label: provider === 'off' ? t.sharePreviewOff : provider,
              disabled:
                modules === null || !modules.shareMenu || shareSettings === null || savingShare,
            }))}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsSearchSection}>
        <Row label={t.searchAssist} hint={t.searchAssistHint}>
          <ToneSwitch
            checked={searchAssist ?? true}
            disabled={searchAssist === null}
            label={t.searchAssist}
            onCheckedChange={(enabled) => {
              setSearchAssist(enabled);
              void setSearchAssistEnabled(enabled);
            }}
          />
        </Row>
        <Row label={t.searchSidebarChannels} hint={t.searchSidebarChannelsHint}>
          <ToneSwitch
            checked={(searchAssist ?? true) && (searchSidebarChannels ?? true)}
            disabled={searchAssist === null || searchSidebarChannels === null || !searchAssist}
            label={t.searchSidebarChannels}
            onCheckedChange={(enabled) => {
              setSearchSidebarChannels(enabled);
              void setSearchSidebarChannelsEnabled(enabled);
            }}
          />
        </Row>
      </SettingsGroupCard>
    </div>
  );
}

export function HotDetail({
  language,
  modules,
  onUpdateModule,
}: {
  language: UiLanguage;
  modules: ModuleSettings | null;
  onUpdateModule: (patch: Partial<ModuleSettings>) => void;
}) {
  const t = UI_COPY[language];
  const [insightBadges, setInsightBadges] = useState<boolean | null>(null);
  const [timelineViews, setTimelineViews] = useState<boolean | null>(null);

  useEffect(() => {
    void getInsightBadgesEnabled().then(setInsightBadges);
    void getTimelineViewsEnabled().then(setTimelineViews);
    const unsubs = [
      subscribeInsightBadges(setInsightBadges),
      subscribeTimelineViews(setTimelineViews),
    ];
    return () => unsubs.forEach((unsub) => unsub());
  }, []);

  return (
    <div className="settings-ios-stack">
      <SettingsGroupCard>
        <Row label={t.hot} hint={t.moduleHotHint}>
          <ToneSwitch
            checked={modules?.hot ?? true}
            disabled={modules === null}
            label={t.hot}
            onCheckedChange={(enabled) => onUpdateModule({ hot: enabled })}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsDisplaySection}>
        <Row label={t.insightBadges} hint={t.insightBadgesHint}>
          <ToneSwitch
            checked={insightBadges ?? true}
            disabled={insightBadges === null}
            label={t.insightBadges}
            onCheckedChange={(enabled) => {
              setInsightBadges(enabled);
              void setInsightBadgesEnabled(enabled);
            }}
          />
        </Row>
        <Row label={t.timelineViews} hint={t.timelineViewsHint}>
          <ToneSwitch
            checked={timelineViews ?? true}
            disabled={timelineViews === null}
            label={t.timelineViews}
            onCheckedChange={(enabled) => {
              setTimelineViews(enabled);
              void setTimelineViewsEnabled(enabled);
            }}
          />
        </Row>
      </SettingsGroupCard>
    </div>
  );
}

export function ProfileDetail({
  language,
  notify,
  modules,
  onUpdateModule,
}: {
  language: UiLanguage;
  notify: (message: string | null) => void;
  modules: ModuleSettings | null;
  onUpdateModule: (patch: Partial<ModuleSettings>) => void;
}) {
  const t = UI_COPY[language];
  const [profileLine, setProfileLine] = useState<boolean | null>(null);
  const [crmSettings, setCrmSettingsState] = useState<CrmSettings | null>(null);
  const notesIndex = useAccountNotesIndex();

  useEffect(() => {
    void getProfileLineEnabled().then(setProfileLine);
    void getCrmSettings().then(setCrmSettingsState);
    const unsubs = [
      subscribeProfileLineEnabled(setProfileLine),
      subscribeCrmSettings(setCrmSettingsState),
    ];
    return () => unsubs.forEach((unsub) => unsub());
  }, []);

  return (
    <div className="settings-ios-stack">
      <SettingsGroupCard>
        <Row label={t.profileNav} hint={t.moduleProfileHint}>
          <ToneSwitch
            checked={modules?.profile ?? true}
            disabled={modules === null}
            label={t.profileNav}
            onCheckedChange={(enabled) => onUpdateModule({ profile: enabled })}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsDisplaySection}>
        <Row label={t.profileLine} hint={t.profileLineHint}>
          <ToneSwitch
            checked={profileLine ?? false}
            disabled={profileLine === null}
            label={t.profileLine}
            onCheckedChange={(enabled) => {
              setProfileLine(enabled);
              void setProfileLineEnabled(enabled);
            }}
          />
        </Row>
        <Row label={t.crmProfileBar} hint={t.crmProfileBarHint}>
          <ToneSwitch
            checked={crmSettings?.profileCrmBar ?? true}
            disabled={crmSettings === null}
            label={t.crmProfileBar}
            onCheckedChange={(profileCrmBar) => {
              setCrmSettingsState((prev) => (prev ? { ...prev, profileCrmBar } : prev));
              void setCrmSettings({ profileCrmBar });
            }}
          />
        </Row>
        <Row label={t.crmTimelineChips} hint={t.crmTimelineChipsHint}>
          <ToneSwitch
            checked={crmSettings?.timelineNoteChips ?? true}
            disabled={crmSettings === null}
            label={t.crmTimelineChips}
            onCheckedChange={(timelineNoteChips) => {
              setCrmSettingsState((prev) => (prev ? { ...prev, timelineNoteChips } : prev));
              void setCrmSettings({ timelineNoteChips });
            }}
          />
        </Row>
        <Row label={t.crmDisplayMode} hint={t.crmDisplayModeHint}>
          <ToneSegmentedControl
            ariaLabel={t.crmDisplayMode}
            size="sm"
            value={crmSettings?.noteDisplayMode}
            onChange={(mode: NoteDisplayMode) => {
              setCrmSettingsState((prev) => (prev ? { ...prev, noteDisplayMode: mode } : prev));
              void setCrmSettings({ noteDisplayMode: mode });
            }}
            items={(['alias_first', 'tag_first'] as const satisfies readonly NoteDisplayMode[]).map(
              (mode) => ({
                value: mode,
                label: t.crmDisplayModes[mode],
                disabled: crmSettings === null || !crmSettings.timelineNoteChips,
              }),
            )}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard
        title={`${t.crmAllNotes} · ${t.crmNotesCount(notesIndex.list.length)}`}
        padded
      >
        <AllNotesDirectory language={language} notify={notify} openTab={openTab} />
      </SettingsGroupCard>
    </div>
  );
}

export function StudioDetail({
  language,
  modules,
  onUpdateModule,
}: {
  language: UiLanguage;
  notify?: (message: string | null) => void;
  modules: ModuleSettings | null;
  onUpdateModule: (patch: Partial<ModuleSettings>) => void;
}) {
  const t = UI_COPY[language];
  const [studioSettings, setStudioSettingsState] = useState<StudioSettings | null>(null);

  useEffect(() => {
    void getStudioSettings().then(setStudioSettingsState);
    return subscribeStudioSettings(setStudioSettingsState);
  }, []);

  return (
    <div className="settings-ios-stack">
      <SettingsGroupCard>
        <Row label={t.studioNav} hint={t.moduleStudioHint}>
          <ToneSwitch
            checked={modules?.studio ?? true}
            disabled={modules === null}
            label={t.studioNav}
            onCheckedChange={(enabled) => onUpdateModule({ studio: enabled })}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsDisplaySection}>
        <Row label={t.studioPageEnhance} hint={t.studioPageEnhanceHint}>
          <ToneSwitch
            checked={studioSettings?.pageEnhancements ?? true}
            disabled={studioSettings === null}
            label={t.studioPageEnhance}
            onCheckedChange={(pageEnhancements) => {
              setStudioSettingsState((prev) => (prev ? { ...prev, pageEnhancements } : prev));
              void setStudioSettings({ pageEnhancements });
            }}
          />
        </Row>
        <Row label={t.studioSidebarCard} hint={t.studioSidebarCardHint}>
          <ToneSwitch
            checked={studioSettings?.homeSidebarCard ?? false}
            disabled={studioSettings === null}
            label={t.studioSidebarCard}
            onCheckedChange={(homeSidebarCard) => {
              setStudioSettingsState((prev) => (prev ? { ...prev, homeSidebarCard } : prev));
              void setStudioSettings({ homeSidebarCard });
            }}
          />
        </Row>
      </SettingsGroupCard>
    </div>
  );
}

export function WriteDetail({
  language,
  notify,
  modules,
  onUpdateModule,
}: {
  language: UiLanguage;
  notify: (message: string | null) => void;
  modules: ModuleSettings | null;
  onUpdateModule: (patch: Partial<ModuleSettings>) => void;
}) {
  const t = UI_COPY[language];
  const [schedule, setSchedule] = useState<ScheduleSettings | null>(null);

  useEffect(() => {
    void getScheduleSettings().then(setSchedule);
    return subscribeScheduleSettings(setSchedule);
  }, []);

  async function updateComposeAssist(enabled: boolean): Promise<void> {
    setSchedule((prev) =>
      prev ? { ...prev, composeHelper: enabled, articleHelper: enabled } : prev,
    );
    await setScheduleSettings({ composeHelper: enabled, articleHelper: enabled });
  }

  return (
    <div className="settings-ios-stack">
      <SettingsGroupCard>
        <Row label={t.writeNav} hint={t.moduleWriteHint}>
          <ToneSwitch
            checked={modules?.write ?? true}
            disabled={modules === null}
            label={t.writeNav}
            onCheckedChange={(enabled) => onUpdateModule({ write: enabled })}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsComposeAssistSection}>
        <Row label={t.moduleCompose} hint={t.moduleComposeHint}>
          <ToneSwitch
            checked={schedule ? schedule.composeHelper || schedule.articleHelper : true}
            disabled={schedule === null}
            label={t.moduleCompose}
            onCheckedChange={(enabled) => void updateComposeAssist(enabled)}
          />
        </Row>
        <Row label={t.composeHelper} hint={t.composeHelperHint}>
          <ToneSwitch
            checked={schedule?.composeHelper ?? true}
            disabled={schedule === null}
            label={t.composeHelper}
            onCheckedChange={(composeHelper) =>
              void setScheduleSettings({ composeHelper }).then(setSchedule)
            }
          />
        </Row>
        <Row label={t.articleHelper} hint={t.articleHelperHint}>
          <ToneSwitch
            checked={schedule?.articleHelper ?? true}
            disabled={schedule === null}
            label={t.articleHelper}
            onCheckedChange={(articleHelper) =>
              void setScheduleSettings({ articleHelper }).then(setSchedule)
            }
          />
        </Row>
      </SettingsGroupCard>

      {schedule ? (
        <SettingsGroupCard title={t.cadence} hint={t.cadenceHint} padded>
          <CadencePage language={language} schedule={schedule} notify={notify} />
        </SettingsGroupCard>
      ) : null}
    </div>
  );
}

export function FilterDetail({
  language,
  notify,
  modules,
  onUpdateModule,
  community,
  onUpdateCommunity,
}: {
  language: UiLanguage;
  notify: (message: string | null) => void;
  modules: ModuleSettings | null;
  onUpdateModule: (patch: Partial<ModuleSettings>) => void;
  community: CommunitySettings;
  onUpdateCommunity: (patch: { enabled?: boolean; strength?: MarkStrength }) => Promise<unknown>;
}) {
  const t = UI_COPY[language];
  const [budgetDraft, setBudgetDraft] = useState<string | null>(null);
  const [ui, setUi] = useState<UiSettings | null>(null);

  useEffect(() => {
    void getUiSettings().then(setUi);
    void getSafetyBudgetOverride().then((value) =>
      setBudgetDraft(String(value ?? SAFETY_PRESETS[DEFAULT_PRESET].dailyLimit)),
    );
    return subscribeUiSettings(setUi);
  }, []);

  async function updateUi(key: BooleanUiSettingKey, enabled: boolean): Promise<void> {
    setUi((prev) => (prev ? { ...prev, [key]: enabled } : prev));
    await setUiSettings({ [key]: enabled });
  }

  async function commitBudget(): Promise<void> {
    if (budgetDraft == null) return;
    const trimmed = budgetDraft.trim();
    if (trimmed.length === 0) {
      await setSafetyBudgetOverride(null);
      setBudgetDraft(String(SAFETY_PRESETS[DEFAULT_PRESET].dailyLimit));
      notify(t.budgetAdaptive);
      return;
    }
    const value = Math.round(Number(trimmed));
    if (!Number.isFinite(value) || value < 1) {
      notify(t.budgetInvalid);
      setBudgetDraft(
        String((await getSafetyBudgetOverride()) ?? SAFETY_PRESETS[DEFAULT_PRESET].dailyLimit),
      );
      return;
    }
    await setSafetyBudgetOverride(value);
    setBudgetDraft(String(value));
    notify(
      value > SAFETY_PRESETS.aggressive.dailyLimit
        ? t.budgetHighRisk(value)
        : t.budgetUpdated(value),
    );
  }

  const strengthHint = MARK_STRENGTHS.map(
    (strength) => `${STRENGTH_LABELS[language][strength]}：${STRENGTH_HINTS[language][strength]}`,
  ).join('\n');

  return (
    <div className="settings-ios-stack">
      <SettingsGroupCard>
        <Row label={t.filterNav} hint={t.moduleFilterHint}>
          <ToneSwitch
            checked={modules?.filter ?? true}
            disabled={modules === null}
            label={t.filterNav}
            onCheckedChange={(enabled) => onUpdateModule({ filter: enabled })}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.filterRules}>
        <Row label={t.autoMark} hint={t.autoMarkHint}>
          <ToneSwitch
            checked={community.enabled}
            label={t.autoMark}
            onCheckedChange={(enabled) => void onUpdateCommunity({ enabled })}
          />
        </Row>
        <Row label={t.strength} hint={strengthHint}>
          <ToneSegmentedControl
            ariaLabel={t.strength}
            size="sm"
            value={community.strength}
            onChange={(strength: MarkStrength) => void onUpdateCommunity({ strength })}
            items={MARK_STRENGTHS.map((strength: MarkStrength) => ({
              value: strength,
              label: STRENGTH_LABELS[language][strength],
            }))}
          />
        </Row>
        <Row label={t.dailyBudget} hint={t.dailyBudgetHint}>
          <ToneInput
            size="sm"
            type="number"
            min={1}
            inputMode="numeric"
            aria-label={t.dailyBudget}
            wrapperClassName="w-20"
            className="number-input tone-tabular"
            value={budgetDraft ?? ''}
            placeholder={budgetDraft == null ? '…' : undefined}
            onChange={(event) => setBudgetDraft(event.target.value)}
            onBlur={() => void commitBudget()}
            onEnter={() => void commitBudget()}
          />
        </Row>
      </SettingsGroupCard>

      <CommunityPacksSection language={language} notify={notify} />

      <SettingsGroupCard>
        <Row label={t.moduleClean} hint={t.moduleCleanHint}>
          <ToneSwitch
            checked={ui?.cleanUi ?? false}
            disabled={ui === null}
            label={t.moduleClean}
            onCheckedChange={(enabled) => void updateUi('cleanUi', enabled)}
          />
        </Row>
        <Row label={t.cleanForYou} hint={t.cleanForYouHint}>
          <ToneSwitch
            checked={ui?.hideForYou ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanForYou}
            onCheckedChange={(enabled) => void updateUi('hideForYou', enabled)}
          />
        </Row>
        <Row label={t.cleanSearchLatest} hint={t.cleanSearchLatestHint}>
          <ToneSwitch
            checked={ui?.searchDefaultLatest ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanSearchLatest}
            onCheckedChange={(enabled) => void updateUi('searchDefaultLatest', enabled)}
          />
        </Row>
        <Row label={t.cleanWideTimeline} hint={t.cleanWideTimelineHint}>
          <ToneSwitch
            checked={ui?.wideTimeline ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanWideTimeline}
            onCheckedChange={(enabled) => void updateUi('wideTimeline', enabled)}
          />
        </Row>
        <Row label={t.cleanTrends} hint={t.cleanTrendsHint}>
          <ToneSwitch
            checked={ui?.hideTrends ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanTrends}
            onCheckedChange={(enabled) => void updateUi('hideTrends', enabled)}
          />
        </Row>
        <Row label={t.cleanWhoToFollow} hint={t.cleanWhoToFollowHint}>
          <ToneSwitch
            checked={ui?.hideWhoToFollow ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanWhoToFollow}
            onCheckedChange={(enabled) => void updateUi('hideWhoToFollow', enabled)}
          />
        </Row>
        <Row label={t.cleanPromoted} hint={t.cleanPromotedHint}>
          <ToneSwitch
            checked={ui?.hidePromoted ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanPromoted}
            onCheckedChange={(enabled) => void updateUi('hidePromoted', enabled)}
          />
        </Row>
        <Row label={t.cleanPromoteButton} hint={t.cleanPromoteButtonHint}>
          <ToneSwitch
            checked={ui?.hidePromoteButton ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanPromoteButton}
            onCheckedChange={(enabled) => void updateUi('hidePromoteButton', enabled)}
          />
        </Row>
        <Row label={t.cleanGrok} hint={t.cleanGrokHint}>
          <ToneSwitch
            checked={ui?.hideGrok ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanGrok}
            onCheckedChange={(enabled) => void updateUi('hideGrok', enabled)}
          />
        </Row>
        <Row label={t.cleanPremiumReplies} hint={t.cleanPremiumRepliesHint}>
          <ToneSwitch
            checked={ui?.dimPremiumReplies ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanPremiumReplies}
            onCheckedChange={(enabled) => void updateUi('dimPremiumReplies', enabled)}
          />
        </Row>
        <Row label={t.cleanMetrics} hint={t.cleanMetricsHint}>
          <ToneSwitch
            checked={ui?.hideMetrics ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanMetrics}
            onCheckedChange={(enabled) => void updateUi('hideMetrics', enabled)}
          />
        </Row>
        <Row label={t.cleanFont} hint={t.cleanFontHint}>
          <ToneSwitch
            checked={ui?.systemFont ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanFont}
            onCheckedChange={(enabled) => void updateUi('systemFont', enabled)}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.postActionsTitle}>
        <Row label={t.actionMediaDownload} hint={t.actionMediaDownloadHint}>
          <ToneSwitch
            checked={ui?.actionMediaDownload ?? false}
            disabled={ui === null}
            label={t.actionMediaDownload}
            onCheckedChange={(enabled) => void updateUi('actionMediaDownload', enabled)}
          />
        </Row>
        <Row label={t.actionThreadUnroll} hint={t.actionThreadUnrollHint}>
          <ToneSwitch
            checked={ui?.actionThreadUnroll ?? false}
            disabled={ui === null}
            label={t.actionThreadUnroll}
            onCheckedChange={(enabled) => void updateUi('actionThreadUnroll', enabled)}
          />
        </Row>
        <Row label={t.actionInlineTranslate} hint={t.actionInlineTranslateHint}>
          <ToneSwitch
            checked={ui?.actionInlineTranslate ?? false}
            disabled={ui === null}
            label={t.actionInlineTranslate}
            onCheckedChange={(enabled) => void updateUi('actionInlineTranslate', enabled)}
          />
        </Row>
      </SettingsGroupCard>
    </div>
  );
}

export function AiDetail({
  language,
  modules,
  onUpdateModule,
}: {
  language: UiLanguage;
  modules: ModuleSettings | null;
  onUpdateModule: (patch: Partial<ModuleSettings>) => void;
}) {
  const t = UI_COPY[language];
  return (
    <div className="settings-ios-stack">
      <SettingsGroupCard>
        <Row label={t.moduleAi} hint={t.moduleAiHint}>
          <ToneSwitch
            checked={modules?.aiCheck ?? true}
            disabled={modules === null}
            label={t.moduleAi}
            onCheckedChange={(enabled) => onUpdateModule({ aiCheck: enabled })}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsAiDisplaySection}>
        <AiDisplaySettings language={language} />
      </SettingsGroupCard>
    </div>
  );
}

export function KeywordsDetail({
  language,
  notify,
}: {
  language: UiLanguage;
  notify: (message: string | null) => void;
}) {
  return (
    <div className="settings-ios-stack">
      <SettingsGroupCard padded>
        <KeywordsView language={language} notify={notify} />
      </SettingsGroupCard>
    </div>
  );
}

export function ListsDetail({
  language,
  notify,
  activeTab,
  onSelectTab,
  onOpenFilter,
  counts,
  recommendList,
  sendToXPage,
  refreshPageMarked,
  pauseDestructive,
}: {
  language: UiLanguage;
  notify: (message: string | null) => void;
  activeTab: SettingsListTab;
  onSelectTab: (tab: SettingsListTab) => void;
  onOpenFilter?: () => void;
  counts: { blocked: number | null; allowlist: number | null; following: number | null };
  recommendList: WhitelistEntry[];
  sendToXPage: SubpageSendToXPage;
  refreshPageMarked: () => Promise<void>;
  pauseDestructive: boolean;
}) {
  const t = UI_COPY[language];
  const tabs: Array<{ id: SettingsListTab; label: string; count: number | null }> = [
    { id: 'blocked', label: t.manageBlocked, count: counts.blocked },
    { id: 'allowlist', label: t.falsePositiveList, count: counts.allowlist },
    { id: 'following', label: t.followingTab, count: counts.following },
  ];

  return (
    <div className="settings-ios-stack">
      <ToneTabs
        ariaLabel={t.settingsNavLists}
        size="sm"
        fullWidth
        className="settings-lists-tabs"
        value={activeTab}
        onChange={onSelectTab}
        items={tabs.map((tab) => ({
          value: tab.id,
          label: tab.label,
          ...(tab.count !== null ? { count: tab.count } : {}),
        }))}
      />

      <SettingsGroupCard padded>
        {activeTab === 'blocked' ? (
          <BlockedPage
            language={language}
            notify={notify}
            sendToXPage={sendToXPage}
            refreshPageMarked={refreshPageMarked}
            pauseDestructive={pauseDestructive}
            onOpenFilter={onOpenFilter}
          />
        ) : null}
        {activeTab === 'allowlist' ? (
          <AllowlistPage
            language={language}
            notify={notify}
            recommendList={recommendList}
            onOpenFollowing={() => onSelectTab('following')}
          />
        ) : null}
        {activeTab === 'following' ? (
          <FollowingPage
            language={language}
            notify={notify}
            sendToXPage={sendToXPage}
            count={counts.following}
          />
        ) : null}
      </SettingsGroupCard>
    </div>
  );
}

export function DataDetail({
  language,
  notify,
  community,
  onUpdateCommunity,
  onLanguageChange,
  onSyncCommunity,
  modules,
  onUpdateModule,
}: {
  language: UiLanguage;
  notify: (message: string | null) => void;
  community: CommunitySettings;
  onUpdateCommunity: (patch: {
    enabled?: boolean;
    autoContribute?: boolean;
    hotContribute?: boolean;
    hitContribute?: boolean;
    strength?: MarkStrength;
  }) => Promise<unknown>;
  onLanguageChange: (next: UiLanguage) => void;
  onSyncCommunity: () => Promise<void>;
  modules: ModuleSettings | null;
  onUpdateModule: (patch: Partial<ModuleSettings>) => void;
}) {
  const t = UI_COPY[language];
  const [keywordRules, setKeywordRules] = useState<KeywordRuleSettings | null>(null);
  const [catalog, setCatalog] = useState<KeywordPackCatalog>(BUNDLED_KEYWORD_PACK_CATALOG);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    let active = true;
    void getKeywordRuleSettings().then((value) => {
      if (active) setKeywordRules(value);
    });
    void getKeywordPackCatalog()
      .then((value) => {
        if (active) setCatalog(value);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  async function setLocalOnly(localOnly: boolean): Promise<void> {
    await onUpdateCommunity({ autoContribute: !localOnly });
    if (!localOnly) {
      await browser.runtime.sendMessage({ type: 'feedsieve:labels-sync' }).catch(() => undefined);
    }
  }

  async function syncNow(): Promise<void> {
    setSyncing(true);
    try {
      const res: { outcome?: { status: string; version?: string; error?: string } } | undefined =
        await browser.runtime.sendMessage({
          type: 'feedsieve:community-sync',
          force: true,
        });
      const outcome = res?.outcome;
      if (outcome?.status === 'updated' || outcome?.status === 'unchanged') {
        await onSyncCommunity();
        notify(outcome.status === 'updated' ? t.synced(outcome.version) : t.upToDate);
      } else if (outcome?.status === 'error') {
        notify(`${t.syncFailed}: ${outcome.error ?? t.unavailable}`);
      } else {
        notify(t.backgroundUnavailable);
      }
    } catch {
      notify(t.backgroundUnavailable);
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="settings-ios-stack">
      <SettingsGroupCard title={t.settingsPrivacySection}>
        <Row label={t.localOnly} hint={t.localOnlyHint}>
          <ToneSwitch
            checked={!community.autoContribute}
            label={t.localOnly}
            onCheckedChange={(localOnly) => void setLocalOnly(localOnly)}
          />
        </Row>
        <Row label={t.hotContribute} hint={t.hotContributeHint}>
          <ToneSwitch
            checked={community.autoContribute && community.hotContribute}
            disabled={!community.autoContribute}
            label={t.hotContribute}
            onCheckedChange={(hotContribute) => void onUpdateCommunity({ hotContribute })}
          />
        </Row>
        <Row label={t.hitContribute} hint={t.hitContributeHint}>
          <ToneSwitch
            checked={community.autoContribute && community.hitContribute}
            disabled={!community.autoContribute}
            label={t.hitContribute}
            onCheckedChange={(hitContribute) => void onUpdateCommunity({ hitContribute })}
          />
        </Row>
        <Row label={t.manualSync} hint={t.manualSyncHint}>
          <ToneButton
            variant="ghost"
            size="xs"
            className="text-button"
            loading={syncing}
            onClick={() => void syncNow()}
          >
            {syncing ? t.processing : t.manualSyncAction}
          </ToneButton>
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsLocalCacheSection}>
        <Row label={t.profileClear} hint={t.profileClearHint}>
          <ClearProfilesButton language={language} notify={notify} />
        </Row>
        <Row label={t.studioClear} hint={t.studioClearHint}>
          <ToneButton
            variant="ghost"
            size="xs"
            className="text-button"
            onClick={() => {
              void clearCreatorStudioData().then(() => notify(t.studioCleared));
            }}
          >
            {t.studioClearAction}
          </ToneButton>
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsBackupSection}>
        <BackupRow
          language={language}
          keywordRules={keywordRules}
          setKeywordRules={setKeywordRules}
          catalog={catalog}
          community={community}
          onUpdateCommunity={onUpdateCommunity}
          onLanguageChange={onLanguageChange}
          modules={modules}
          onUpdateModule={onUpdateModule}
        />
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsNotesBackupSection}>
        <AccountNotesBackupRow language={language} notify={notify} />
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsArticleBackupsSection}>
        <ArticleBackups language={language} notify={notify} />
      </SettingsGroupCard>
    </div>
  );
}

export function AboutDetail({ language }: { language: UiLanguage }) {
  const t = UI_COPY[language];
  return (
    <div className="settings-ios-stack">
      <SettingsGroupCard>
        <Row label={t.officialSiteLink}>
          <ToneButton
            variant="link"
            size="xs"
            render={<a href="https://feedsieve.win" target="_blank" rel="noreferrer noopener" />}
          >
            feedsieve.win
          </ToneButton>
        </Row>
        <Row label={t.githubLink}>
          <ToneButton
            variant="link"
            size="xs"
            render={
              <a
                href="https://github.com/realchendahuang/feedsieve"
                target="_blank"
                rel="noreferrer noopener"
              />
            }
          >
            realchendahuang/feedsieve
          </ToneButton>
        </Row>
        <Row label={t.weekly}>
          <ToneButton
            variant="link"
            size="xs"
            render={
              <a href="https://feedsieve.win/weekly" target="_blank" rel="noreferrer noopener" />
            }
          >
            feedsieve.win/weekly
          </ToneButton>
        </Row>
        <Row label={t.versionLabel}>
          <span className="row-meta tone-tabular">{extensionVersion() || '—'}</span>
        </Row>
      </SettingsGroupCard>
    </div>
  );
}
