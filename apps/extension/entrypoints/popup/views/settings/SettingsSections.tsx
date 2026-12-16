import { MARK_STRENGTHS, type MarkStrength, type WhitelistEntry } from '@feedsieve/community-lists';
import { useEffect, useState, type ReactNode } from 'react';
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
  getUiSettings,
  setUiSettings,
  subscribeUiSettings,
  type UiSettings,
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
import { HelpIcon, STRENGTH_HINTS, STRENGTH_LABELS, Toggle } from '../shared';
import { useToneGlassPill } from '../use-tone-glass-pill';
import AccountNotesBackupRow from './AccountNotesBackupRow';
import { AiDisplaySettings } from './AiDisplaySettings';
import AllowlistPage from './AllowlistPage';
import ArticleBackups from './ArticleBackups';
import BackupRow from './BackupRow';
import BlockedPage from './BlockedPage';
import CadencePage from './CadencePage';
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
          {hint ? <HelpIcon text={hint} /> : null}
        </div>
      ) : null}
      <div className={`settings-ios-card tone-card${padded ? ' is-padded' : ''}`}>{children}</div>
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
  const [shareSettings, setShareSettingsState] = useState<ShareSettings | null>(null);
  const [searchAssist, setSearchAssist] = useState<boolean | null>(null);
  const [searchSidebarChannels, setSearchSidebarChannels] = useState<boolean | null>(null);
  const [savingShare, setSavingShare] = useState(false);

  useEffect(() => {
    let active = true;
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
      <SettingsGroupCard>
        <Row label={t.languageSetting}>
          <div className="segmented" role="group" aria-label={t.language}>
            <button
              type="button"
              className={`tone-focus${language === 'zh' ? ' is-selected' : ''}`}
              aria-pressed={language === 'zh'}
              onClick={() => void selectLanguage('zh')}
            >
              中文
            </button>
            <button
              type="button"
              className={`tone-focus${language === 'en' ? ' is-selected' : ''}`}
              aria-pressed={language === 'en'}
              onClick={() => void selectLanguage('en')}
            >
              EN
            </button>
          </div>
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsShareSection}>
        <Row label={t.moduleShare} hint={t.moduleShareHint}>
          <Toggle
            checked={modules?.shareMenu ?? true}
            disabled={modules === null}
            label={t.moduleShare}
            onChange={(enabled) => onUpdateModule({ shareMenu: enabled })}
          />
        </Row>
        <Row label={t.shareNativeClean} hint={t.shareNativeCleanHint}>
          <div className="segmented" role="group" aria-label={t.shareNativeClean}>
            {NATIVE_LINK_CLEAN_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                disabled={
                  modules === null || !modules.shareMenu || shareSettings === null || savingShare
                }
                className={`tone-focus${shareSettings?.nativeLinkClean === mode ? ' is-selected' : ''}`}
                aria-pressed={shareSettings?.nativeLinkClean === mode}
                onClick={() => void updateShareNativeClean(mode)}
              >
                {t.shareNativeModes[mode]}
              </button>
            ))}
          </div>
        </Row>
        <Row label={t.sharePreviewLink} hint={t.sharePreviewLinkHint}>
          <div className="segmented" role="group" aria-label={t.sharePreviewLink}>
            {SHARE_PREVIEW_PROVIDERS.map((provider) => (
              <button
                key={provider}
                type="button"
                disabled={
                  modules === null || !modules.shareMenu || shareSettings === null || savingShare
                }
                className={`tone-focus${shareSettings?.previewProvider === provider ? ' is-selected' : ''}`}
                aria-pressed={shareSettings?.previewProvider === provider}
                onClick={() => void updateSharePreviewProvider(provider)}
              >
                {provider === 'off' ? t.sharePreviewOff : provider}
              </button>
            ))}
          </div>
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsSearchSection}>
        <Row label={t.searchAssist} hint={t.searchAssistHint}>
          <Toggle
            checked={searchAssist ?? true}
            disabled={searchAssist === null}
            label={t.searchAssist}
            onChange={(enabled) => {
              setSearchAssist(enabled);
              void setSearchAssistEnabled(enabled);
            }}
          />
        </Row>
        <Row label={t.searchSidebarChannels} hint={t.searchSidebarChannelsHint}>
          <Toggle
            checked={(searchAssist ?? true) && (searchSidebarChannels ?? true)}
            disabled={searchAssist === null || searchSidebarChannels === null || !searchAssist}
            label={t.searchSidebarChannels}
            onChange={(enabled) => {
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
          <Toggle
            checked={modules?.hot ?? true}
            disabled={modules === null}
            label={t.hot}
            onChange={(enabled) => onUpdateModule({ hot: enabled })}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsDisplaySection}>
        <Row label={t.insightBadges} hint={t.insightBadgesHint}>
          <Toggle
            checked={insightBadges ?? true}
            disabled={insightBadges === null}
            label={t.insightBadges}
            onChange={(enabled) => {
              setInsightBadges(enabled);
              void setInsightBadgesEnabled(enabled);
            }}
          />
        </Row>
        <Row label={t.timelineViews} hint={t.timelineViewsHint}>
          <Toggle
            checked={timelineViews ?? true}
            disabled={timelineViews === null}
            label={t.timelineViews}
            onChange={(enabled) => {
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
          <Toggle
            checked={modules?.profile ?? true}
            disabled={modules === null}
            label={t.profileNav}
            onChange={(enabled) => onUpdateModule({ profile: enabled })}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsDisplaySection}>
        <Row label={t.profileLine} hint={t.profileLineHint}>
          <Toggle
            checked={profileLine ?? false}
            disabled={profileLine === null}
            label={t.profileLine}
            onChange={(enabled) => {
              setProfileLine(enabled);
              void setProfileLineEnabled(enabled);
            }}
          />
        </Row>
        <Row label={t.crmProfileBar} hint={t.crmProfileBarHint}>
          <Toggle
            checked={crmSettings?.profileCrmBar ?? true}
            disabled={crmSettings === null}
            label={t.crmProfileBar}
            onChange={(profileCrmBar) => {
              setCrmSettingsState((prev) => (prev ? { ...prev, profileCrmBar } : prev));
              void setCrmSettings({ profileCrmBar });
            }}
          />
        </Row>
        <Row label={t.crmTimelineChips} hint={t.crmTimelineChipsHint}>
          <Toggle
            checked={crmSettings?.timelineNoteChips ?? true}
            disabled={crmSettings === null}
            label={t.crmTimelineChips}
            onChange={(timelineNoteChips) => {
              setCrmSettingsState((prev) => (prev ? { ...prev, timelineNoteChips } : prev));
              void setCrmSettings({ timelineNoteChips });
            }}
          />
        </Row>
        <Row label={t.crmDisplayMode} hint={t.crmDisplayModeHint}>
          <div className="segmented" role="group" aria-label={t.crmDisplayMode}>
            {(['alias_first', 'tag_first'] as const satisfies readonly NoteDisplayMode[]).map(
              (mode) => (
                <button
                  key={mode}
                  type="button"
                  disabled={crmSettings === null || !crmSettings.timelineNoteChips}
                  className={`tone-focus${crmSettings?.noteDisplayMode === mode ? ' is-selected' : ''}`}
                  aria-pressed={crmSettings?.noteDisplayMode === mode}
                  onClick={() => {
                    setCrmSettingsState((prev) =>
                      prev ? { ...prev, noteDisplayMode: mode } : prev,
                    );
                    void setCrmSettings({ noteDisplayMode: mode });
                  }}
                >
                  {t.crmDisplayModes[mode]}
                </button>
              ),
            )}
          </div>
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
  const [studioSettings, setStudioSettingsState] = useState<StudioSettings | null>(null);

  useEffect(() => {
    void getStudioSettings().then(setStudioSettingsState);
    return subscribeStudioSettings(setStudioSettingsState);
  }, []);

  return (
    <div className="settings-ios-stack">
      <SettingsGroupCard>
        <Row label={t.studioNav} hint={t.moduleStudioHint}>
          <Toggle
            checked={modules?.studio ?? true}
            disabled={modules === null}
            label={t.studioNav}
            onChange={(enabled) => onUpdateModule({ studio: enabled })}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsDisplaySection}>
        <Row label={t.studioPageEnhance} hint={t.studioPageEnhanceHint}>
          <Toggle
            checked={studioSettings?.pageEnhancements ?? true}
            disabled={studioSettings === null}
            label={t.studioPageEnhance}
            onChange={(pageEnhancements) => {
              setStudioSettingsState((prev) => (prev ? { ...prev, pageEnhancements } : prev));
              void setStudioSettings({ pageEnhancements });
            }}
          />
        </Row>
        <Row label={t.studioSidebarCard} hint={t.studioSidebarCardHint}>
          <Toggle
            checked={studioSettings?.homeSidebarCard ?? false}
            disabled={studioSettings === null}
            label={t.studioSidebarCard}
            onChange={(homeSidebarCard) => {
              setStudioSettingsState((prev) => (prev ? { ...prev, homeSidebarCard } : prev));
              void setStudioSettings({ homeSidebarCard });
            }}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsLocalCacheSection}>
        <Row label={t.studioClear} hint={t.studioClearHint}>
          <button
            type="button"
            className="text-button tone-btn tone-focus"
            onClick={() => {
              void clearCreatorStudioData().then(() => notify(t.studioCleared));
            }}
          >
            {t.studioClearAction}
          </button>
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
          <Toggle
            checked={modules?.write ?? true}
            disabled={modules === null}
            label={t.writeNav}
            onChange={(enabled) => onUpdateModule({ write: enabled })}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsComposeAssistSection}>
        <Row label={t.moduleCompose} hint={t.moduleComposeHint}>
          <Toggle
            checked={schedule ? schedule.composeHelper || schedule.articleHelper : true}
            disabled={schedule === null}
            label={t.moduleCompose}
            onChange={(enabled) => void updateComposeAssist(enabled)}
          />
        </Row>
        <Row label={t.composeHelper} hint={t.composeHelperHint}>
          <Toggle
            checked={schedule?.composeHelper ?? true}
            disabled={schedule === null}
            label={t.composeHelper}
            onChange={(composeHelper) =>
              void setScheduleSettings({ composeHelper }).then(setSchedule)
            }
          />
        </Row>
        <Row label={t.articleHelper} hint={t.articleHelperHint}>
          <Toggle
            checked={schedule?.articleHelper ?? true}
            disabled={schedule === null}
            label={t.articleHelper}
            onChange={(articleHelper) =>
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

  async function updateUi(key: keyof UiSettings, enabled: boolean): Promise<void> {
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
          <Toggle
            checked={modules?.filter ?? true}
            disabled={modules === null}
            label={t.filterNav}
            onChange={(enabled) => onUpdateModule({ filter: enabled })}
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.filterRules}>
        <Row label={t.autoMark} hint={t.autoMarkHint}>
          <Toggle
            checked={community.enabled}
            label={t.autoMark}
            onChange={(enabled) => void onUpdateCommunity({ enabled })}
          />
        </Row>
        <Row label={t.strength} hint={strengthHint}>
          <div className="segmented" role="group" aria-label={t.strength}>
            {MARK_STRENGTHS.map((strength: MarkStrength) => (
              <button
                key={strength}
                type="button"
                className={`tone-focus${community.strength === strength ? ' is-selected' : ''}`}
                aria-pressed={community.strength === strength}
                onClick={() => void onUpdateCommunity({ strength })}
              >
                {STRENGTH_LABELS[language][strength]}
              </button>
            ))}
          </div>
        </Row>
        <Row label={t.dailyBudget} hint={t.dailyBudgetHint}>
          <input
            type="number"
            min={1}
            inputMode="numeric"
            aria-label={t.dailyBudget}
            value={budgetDraft ?? ''}
            placeholder={budgetDraft == null ? '…' : undefined}
            onChange={(event) => setBudgetDraft(event.target.value)}
            onBlur={() => void commitBudget()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
            className="number-input tone-input tone-tabular"
          />
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard>
        <Row label={t.moduleClean} hint={t.moduleCleanHint}>
          <Toggle
            checked={ui?.cleanUi ?? false}
            disabled={ui === null}
            label={t.moduleClean}
            onChange={(enabled) => void updateUi('cleanUi', enabled)}
          />
        </Row>
        <Row label={t.cleanForYou} hint={t.cleanForYouHint}>
          <Toggle
            checked={ui?.hideForYou ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanForYou}
            onChange={(enabled) => void updateUi('hideForYou', enabled)}
          />
        </Row>
        <Row label={t.cleanTrends} hint={t.cleanTrendsHint}>
          <Toggle
            checked={ui?.hideTrends ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanTrends}
            onChange={(enabled) => void updateUi('hideTrends', enabled)}
          />
        </Row>
        <Row label={t.cleanWhoToFollow} hint={t.cleanWhoToFollowHint}>
          <Toggle
            checked={ui?.hideWhoToFollow ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanWhoToFollow}
            onChange={(enabled) => void updateUi('hideWhoToFollow', enabled)}
          />
        </Row>
        <Row label={t.cleanPromoted} hint={t.cleanPromotedHint}>
          <Toggle
            checked={ui?.hidePromoted ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanPromoted}
            onChange={(enabled) => void updateUi('hidePromoted', enabled)}
          />
        </Row>
        <Row label={t.cleanPromoteButton} hint={t.cleanPromoteButtonHint}>
          <Toggle
            checked={ui?.hidePromoteButton ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanPromoteButton}
            onChange={(enabled) => void updateUi('hidePromoteButton', enabled)}
          />
        </Row>
        <Row label={t.cleanGrok} hint={t.cleanGrokHint}>
          <Toggle
            checked={ui?.hideGrok ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanGrok}
            onChange={(enabled) => void updateUi('hideGrok', enabled)}
          />
        </Row>
        <Row label={t.cleanPremiumReplies} hint={t.cleanPremiumRepliesHint}>
          <Toggle
            checked={ui?.dimPremiumReplies ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanPremiumReplies}
            onChange={(enabled) => void updateUi('dimPremiumReplies', enabled)}
          />
        </Row>
        <Row label={t.cleanMetrics} hint={t.cleanMetricsHint}>
          <Toggle
            checked={ui?.hideMetrics ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanMetrics}
            onChange={(enabled) => void updateUi('hideMetrics', enabled)}
          />
        </Row>
        <Row label={t.cleanFont} hint={t.cleanFontHint}>
          <Toggle
            checked={ui?.systemFont ?? false}
            disabled={!ui?.cleanUi}
            label={t.cleanFont}
            onChange={(enabled) => void updateUi('systemFont', enabled)}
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
          <Toggle
            checked={modules?.aiCheck ?? true}
            disabled={modules === null}
            label={t.moduleAi}
            onChange={(enabled) => onUpdateModule({ aiCheck: enabled })}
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
  const tabIds: readonly SettingsListTab[] = ['blocked', 'allowlist', 'following'];
  const listTabsPill = useToneGlassPill<SettingsListTab>({
    activeValue: activeTab,
    items: tabIds,
    onSelect: onSelectTab,
  });

  return (
    <div className="settings-ios-stack">
      <div
        ref={listTabsPill.setHostRef}
        className="settings-lists-tabs tone-tabs-list"
        role="tablist"
        aria-label={t.settingsNavLists}
        {...listTabsPill.hostProps}
      >
        <span
          ref={listTabsPill.pillRef}
          className="tone-glass-pill-active tone-pill-indicator"
          data-tone-glass-highlight=""
          aria-hidden="true"
        />
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={listTabsPill.registerItem(tab.id)}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-state={isActive ? 'active' : 'inactive'}
              className={`subnav-pill tone-tabs-trigger tone-focus tone-pressable${isActive ? ' is-active' : ''}`}
              onPointerDown={(event) => listTabsPill.onItemPointerDown(event, tab.id)}
              onClick={() => {
                if (listTabsPill.shouldSuppressClick()) return;
                onSelectTab(tab.id);
              }}
            >
              <span className="tone-pill-label" data-label={tab.label}>
                {tab.label}
              </span>
              {tab.count !== null ? (
                <span className="settings-tab-count tone-tabular">{tab.count}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <SettingsGroupCard padded>
        {activeTab === 'blocked' ? (
          <BlockedPage
            language={language}
            notify={notify}
            sendToXPage={sendToXPage}
            refreshPageMarked={refreshPageMarked}
            pauseDestructive={pauseDestructive}
          />
        ) : null}
        {activeTab === 'allowlist' ? (
          <AllowlistPage language={language} notify={notify} recommendList={recommendList} />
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
          <Toggle
            checked={!community.autoContribute}
            label={t.localOnly}
            onChange={(localOnly) => void setLocalOnly(localOnly)}
          />
        </Row>
        <Row label={t.hotContribute} hint={t.hotContributeHint}>
          <Toggle
            checked={community.autoContribute && community.hotContribute}
            disabled={!community.autoContribute}
            label={t.hotContribute}
            onChange={(hotContribute) => void onUpdateCommunity({ hotContribute })}
          />
        </Row>
        <Row label={t.hitContribute} hint={t.hitContributeHint}>
          <Toggle
            checked={community.autoContribute && community.hitContribute}
            disabled={!community.autoContribute}
            label={t.hitContribute}
            onChange={(hitContribute) => void onUpdateCommunity({ hitContribute })}
          />
        </Row>
        <Row label={t.manualSync} hint={t.manualSyncHint}>
          <button
            type="button"
            className="text-button tone-btn tone-focus"
            disabled={syncing}
            onClick={() => void syncNow()}
          >
            {syncing ? t.processing : t.manualSyncAction}
          </button>
        </Row>
      </SettingsGroupCard>

      <SettingsGroupCard title={t.settingsLocalCacheSection}>
        <Row label={t.profileClear} hint={t.profileClearHint}>
          <ClearProfilesButton language={language} notify={notify} />
        </Row>
        <Row label={t.studioClear} hint={t.studioClearHint}>
          <button
            type="button"
            className="text-button tone-btn tone-focus"
            onClick={() => {
              void clearCreatorStudioData().then(() => notify(t.studioCleared));
            }}
          >
            {t.studioClearAction}
          </button>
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

      <SettingsGroupCard title={t.settingsNotesBackupSection} padded>
        <AccountNotesBackupRow language={language} notify={notify} />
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
          <a
            className="text-button tone-btn tone-focus"
            href="https://feedsieve.win"
            target="_blank"
            rel="noreferrer noopener"
          >
            feedsieve.win
          </a>
        </Row>
        <Row label={t.githubLink}>
          <a
            className="text-button tone-btn tone-focus"
            href="https://github.com/realchendahuang/feedsieve"
            target="_blank"
            rel="noreferrer noopener"
          >
            realchendahuang/feedsieve
          </a>
        </Row>
        <Row label={t.weekly}>
          <a
            className="text-button tone-btn tone-focus"
            href="https://feedsieve.win/weekly"
            target="_blank"
            rel="noreferrer noopener"
          >
            feedsieve.win/weekly
          </a>
        </Row>
        <Row label={t.versionLabel}>
          <span className="row-meta tone-tabular">{extensionVersion() || '—'}</span>
        </Row>
      </SettingsGroupCard>
    </div>
  );
}
