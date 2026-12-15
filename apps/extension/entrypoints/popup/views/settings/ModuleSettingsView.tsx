import { MARK_STRENGTHS, type MarkStrength, type WhitelistEntry } from '@feedsieve/community-lists';
import { useEffect, useState } from 'react';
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
  subscribeKeywordPackCatalog,
  type KeywordPackCatalog,
} from '../../../../src/lib/detection/keyword-packs';
import {
  getKeywordRuleSettings,
  isOfficialKeywordCategorySubscribed,
  subscribeKeywordRules,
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
import { UI_COPY, type UiLanguage } from '../../../../src/lib/platform/i18n';
import {
  DEFAULT_PRESET,
  getSafetyBudgetOverride,
  SAFETY_PRESETS,
  setSafetyBudgetOverride,
} from '../../../../src/lib/queue/block-safety';
import type { ModuleSettings } from '../../../../src/lib/settings/module-settings';
import type { ModuleDef } from '../../../../src/lib/settings/modules';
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
import { SkeletonList, STRENGTH_HINTS, STRENGTH_LABELS, SubpageHeader, Toggle } from '../shared';
import { AiDisplaySettings } from './AiDisplaySettings';
import AllowlistPage from './AllowlistPage';
import BlockedPage from './BlockedPage';
import CadencePage from './CadencePage';
import FollowingPage from './FollowingPage';
import type { SettingsPage } from './pages';
import { NavRow, Row } from './shared';
import type { SubpageSendToXPage } from './types';

export interface ModuleSettingsSectionProps {
  page:
    | 'hotSettings'
    | 'profileSettings'
    | 'studioSettings'
    | 'writeSettings'
    | 'aiSettings'
    | 'filterSettings';
  language: UiLanguage;
  notify: (message: string | null) => void;
  community: CommunitySettings;
  onUpdateCommunity: (patch: { enabled?: boolean; strength?: MarkStrength }) => Promise<unknown>;
  modules: ModuleSettings | null;
  onUpdateModule: (patch: Partial<ModuleSettings>) => void;
  onNavigate: (page: SettingsPage) => void;
  /** 作为设置首页「当前页」置顶卡片渲染时传入标题与高亮样式，避免嵌套卡片。 */
  contextTitle?: string;
}

interface ModuleSettingsViewProps {
  module: ModuleDef;
  page: SettingsPage;
  language: UiLanguage;
  notify: (message: string | null) => void;
  community: CommunitySettings | null;
  onUpdateCommunity: (patch: { enabled?: boolean; strength?: MarkStrength }) => Promise<unknown>;
  modules: ModuleSettings | null;
  onUpdateModule: (patch: Partial<ModuleSettings>) => void;
  onNavigate: (page: SettingsPage) => void;
  /** 返回上一层设置页，或退回业务视图。 */
  onBack: () => void;
  /** 由上层设置栈提供的返回标签；缺省时按子页语义推导。 */
  backLabelOverride?: string;
  sendToXPage: SubpageSendToXPage;
  refreshPageMarked: () => Promise<void>;
  pauseDestructive: boolean;
  counts: { blocked: number | null; allowlist: number | null; following: number | null };
  recommendList: WhitelistEntry[];
}

const FILTER_SUBPAGES: ReadonlySet<SettingsPage> = new Set([
  'keywords',
  'blocked',
  'allowlist',
  'following',
]);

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

export function ModuleSettingsSection({
  page,
  language,
  notify,
  community,
  onUpdateCommunity,
  modules,
  onUpdateModule,
  onNavigate,
  contextTitle,
}: ModuleSettingsSectionProps) {
  const t = UI_COPY[language];
  const [insightBadges, setInsightBadges] = useState<boolean | null>(null);
  const [timelineViews, setTimelineViews] = useState<boolean | null>(null);
  const [profileLine, setProfileLine] = useState<boolean | null>(null);
  const [crmSettings, setCrmSettingsState] = useState<CrmSettings | null>(null);
  const notesIndex = useAccountNotesIndex();
  const [studioSettings, setStudioSettingsState] = useState<StudioSettings | null>(null);
  const [schedule, setSchedule] = useState<ScheduleSettings | null>(null);

  useEffect(() => {
    void getInsightBadgesEnabled().then(setInsightBadges);
    void getTimelineViewsEnabled().then(setTimelineViews);
    void getProfileLineEnabled().then(setProfileLine);
    void getCrmSettings().then(setCrmSettingsState);
    void getStudioSettings().then(setStudioSettingsState);
    void getScheduleSettings().then(setSchedule);
    const unsubs = [
      subscribeInsightBadges(setInsightBadges),
      subscribeTimelineViews(setTimelineViews),
      subscribeProfileLineEnabled(setProfileLine),
      subscribeCrmSettings(setCrmSettingsState),
      subscribeStudioSettings(setStudioSettingsState),
      subscribeScheduleSettings(setSchedule),
    ];
    return () => {
      for (const unsubscribe of unsubs) unsubscribe();
    };
  }, []);

  async function updateComposeAssist(enabled: boolean): Promise<void> {
    setSchedule((prev) =>
      prev ? { ...prev, composeHelper: enabled, articleHelper: enabled } : prev,
    );
    await setScheduleSettings({ composeHelper: enabled, articleHelper: enabled });
  }

  const groupClass = contextTitle ? 'group settings-context-group' : 'group';
  const groupHeading = contextTitle ? <h3 className="group-title">{contextTitle}</h3> : null;

  if (page === 'hotSettings') {
    return (
      <section className={groupClass}>
        {groupHeading}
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
      </section>
    );
  }

  if (page === 'profileSettings') {
    return (
      <section className={groupClass}>
        {groupHeading}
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
        <NavRow
          label={t.crmAllNotes}
          meta={t.crmNotesCount(notesIndex.list.length)}
          onOpen={() => onNavigate('accountNotes')}
        />
      </section>
    );
  }

  if (page === 'studioSettings') {
    return (
      <section className={groupClass}>
        {groupHeading}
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
      </section>
    );
  }

  if (page === 'writeSettings') {
    return (
      <>
        <section className={groupClass}>
          {groupHeading}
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
        </section>
        {schedule ? (
          <CadencePage language={language} schedule={schedule} notify={notify} />
        ) : null}
      </>
    );
  }

  if (page === 'aiSettings') {
    return (
      <>
        <section className={groupClass}>
          {groupHeading}
          <Row label={t.moduleAi} hint={t.moduleAiHint}>
            <Toggle
              checked={modules?.aiCheck ?? true}
              disabled={modules === null}
              label={t.moduleAi}
              onChange={(enabled) => onUpdateModule({ aiCheck: enabled })}
            />
          </Row>
        </section>
        <AiDisplaySettings language={language} />
      </>
    );
  }

  return (
    <section className={groupClass}>
      {groupHeading}
      <Row label={t.autoMark} hint={t.autoMarkHint}>
        <Toggle
          checked={community.enabled}
          label={t.autoMark}
          onChange={(enabled) => void onUpdateCommunity({ enabled })}
        />
      </Row>
      <NavRow label={t.moduleClean} onOpen={() => onNavigate('cleanUi')} />
      <NavRow label={t.filterRules} onOpen={() => onNavigate('filterRules')} />
    </section>
  );
}

export default function ModuleSettingsView({
  module,
  page,
  language,
  notify,
  community,
  onUpdateCommunity,
  modules,
  onUpdateModule,
  onNavigate,
  onBack,
  backLabelOverride,
  sendToXPage,
  refreshPageMarked,
  pauseDestructive,
  counts,
  recommendList,
}: ModuleSettingsViewProps) {
  const t = UI_COPY[language];
  const [keywordRules, setKeywordRules] = useState<KeywordRuleSettings | null>(null);
  const [catalog, setCatalog] = useState<KeywordPackCatalog>(BUNDLED_KEYWORD_PACK_CATALOG);
  const [budgetDraft, setBudgetDraft] = useState<string | null>(null);
  const [ui, setUi] = useState<UiSettings | null>(null);

  useEffect(() => {
    void getUiSettings().then(setUi);
    void getSafetyBudgetOverride().then((value) =>
      setBudgetDraft(String(value ?? SAFETY_PRESETS[DEFAULT_PRESET].dailyLimit)),
    );
    void getKeywordRuleSettings().then(setKeywordRules);
    void getKeywordPackCatalog().then(setCatalog);
    const unsubs = [
      subscribeUiSettings(setUi),
      subscribeKeywordRules(setKeywordRules),
      subscribeKeywordPackCatalog(setCatalog),
    ];
    return () => {
      for (const unsubscribe of unsubs) unsubscribe();
    };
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

  if (!community) {
    return (
      <div className="view settings-view">
        <SkeletonList />
      </div>
    );
  }

  const title = (() => {
    switch (page) {
      case 'hotSettings':
        return t.hotSettings;
      case 'profileSettings':
        return t.profileSettings;
      case 'accountNotes':
        return t.crmAllNotes;
      case 'studioSettings':
        return t.studioSettings;
      case 'writeSettings':
        return t.writeSettings;
      case 'aiSettings':
        return t.aiSettings;
      case 'filterSettings':
        return t.filterSettings;
      case 'filterRules':
        return t.filterRules;
      case 'cleanUi':
        return t.moduleClean;
      case 'keywords':
        return t.keywords;
      case 'blocked':
        return t.manageBlocked;
      case 'allowlist':
        return t.falsePositiveList;
      case 'following':
        return t.followingTab;
      default:
        return t.settings;
    }
  })();

  const backLabel =
    backLabelOverride ??
    (() => {
      if (page === module.settingsPage) return t[module.labelKey];
      if (page === 'accountNotes') return t.profileSettings;
      if (FILTER_SUBPAGES.has(page)) return t.filterRules;
      return t.filterSettings;
    })();

  const isRootModulePage =
    page === 'hotSettings' ||
    page === 'profileSettings' ||
    page === 'studioSettings' ||
    page === 'writeSettings' ||
    page === 'aiSettings' ||
    page === 'filterSettings';

  const keywordMeta = keywordRules
    ? t.keywordSummary(
        keywordRules.customRules.length,
        catalog.packs.filter((pack) => isOfficialKeywordCategorySubscribed(keywordRules, pack.id))
          .length,
      )
    : null;
  const strengthHint = MARK_STRENGTHS.map(
    (strength) => `${STRENGTH_LABELS[language][strength]}：${STRENGTH_HINTS[language][strength]}`,
  ).join('\n');

  return (
    <div className="view settings-view">
      <SubpageHeader language={language} title={title} backLabel={backLabel} onBack={onBack} />

      {isRootModulePage ? (
        <ModuleSettingsSection
          page={page}
          language={language}
          notify={notify}
          community={community}
          onUpdateCommunity={onUpdateCommunity}
          modules={modules}
          onUpdateModule={onUpdateModule}
          onNavigate={onNavigate}
        />
      ) : null}

      {page === 'accountNotes' ? (
        <AllNotesDirectory language={language} notify={notify} openTab={openTab} />
      ) : null}

      {page === 'filterRules' ? (
        <section className="group">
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
          <NavRow label={t.keywords} meta={keywordMeta} onOpen={() => onNavigate('keywords')} />
          <NavRow
            label={t.manageBlocked}
            meta={counts.blocked ?? '…'}
            onOpen={() => onNavigate('blocked')}
          />
          <NavRow
            label={t.falsePositiveList}
            meta={counts.allowlist ?? '…'}
            onOpen={() => onNavigate('allowlist')}
          />
          <NavRow
            label={t.followingTab}
            meta={counts.following ?? '…'}
            onOpen={() => onNavigate('following')}
          />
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
        </section>
      ) : null}

      {page === 'cleanUi' ? (
        <>
          <section className="group">
            <Row label={t.moduleClean} hint={t.moduleCleanHint}>
              <Toggle
                checked={ui?.cleanUi ?? false}
                disabled={ui === null}
                label={t.moduleClean}
                onChange={(enabled) => void updateUi('cleanUi', enabled)}
              />
            </Row>
          </section>
          <section className="group">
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
          </section>
        </>
      ) : null}

      {page === 'keywords' ? <KeywordsView language={language} notify={notify} /> : null}
      {page === 'blocked' ? (
        <BlockedPage
          language={language}
          notify={notify}
          sendToXPage={sendToXPage}
          refreshPageMarked={refreshPageMarked}
          pauseDestructive={pauseDestructive}
        />
      ) : null}
      {page === 'allowlist' ? (
        <AllowlistPage language={language} notify={notify} recommendList={recommendList} />
      ) : null}
      {page === 'following' ? (
        <FollowingPage
          language={language}
          notify={notify}
          sendToXPage={sendToXPage}
          count={counts.following}
        />
      ) : null}
    </div>
  );
}
