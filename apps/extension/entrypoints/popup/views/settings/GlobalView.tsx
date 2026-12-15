import type { MarkStrength } from '@feedsieve/community-lists';
import { useEffect, useState } from 'react';
import type { CommunitySettings } from '../../../../src/lib/community/community-store';
import {
  BUNDLED_KEYWORD_PACK_CATALOG,
  getKeywordPackCatalog,
  type KeywordPackCatalog,
} from '../../../../src/lib/detection/keyword-packs';
import type { KeywordRuleSettings } from '../../../../src/lib/detection/keyword-rules';
import { getKeywordRuleSettings } from '../../../../src/lib/detection/keyword-rules';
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
import type { ModuleSettings } from '../../../../src/lib/settings/module-settings';
import { MODULES, type ModuleDef } from '../../../../src/lib/settings/modules';
import {
  getSearchAssistEnabled,
  getSearchSidebarChannelsEnabled,
  setSearchAssistEnabled,
  setSearchSidebarChannelsEnabled,
  subscribeSearchAssistEnabled,
  subscribeSearchSidebarChannelsEnabled,
} from '../../../../src/lib/settings/search-assist';
import { clearCreatorStudioData } from '../../../../src/lib/studio/studio-store';
import { SkeletonList, SubpageHeader, Toggle } from '../shared';
import AccountNotesBackupRow from './AccountNotesBackupRow';
import ArticleBackups from './ArticleBackups';
import BackupRow from './BackupRow';
import { ModuleSettingsSection } from './ModuleSettingsView';
import type { GlobalPage, SettingsPage } from './pages';
import { ClearProfilesButton, extensionVersion, NavRow, Row } from './shared';

interface GlobalViewProps {
  language: UiLanguage;
  notify: (message: string | null) => void;
  page: GlobalPage;
  onNavigate: (page: SettingsPage) => void;
  onBack: () => void;
  /** 来源业务页对应的模块：在统一设置首页顶部置顶直达，避免界面出现两颗设置齿轮。 */
  contextModule: ModuleDef | null;
  community: CommunitySettings | null;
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
}

/** 模块开关的说明：不跟着 tab 名走，单独给每个模块一句「关了会怎样」。 */
function moduleHint(t: (typeof UI_COPY)[UiLanguage], module: ModuleDef): string {
  switch (module.id) {
    case 'hot':
      return t.moduleHotHint;
    case 'profile':
      return t.moduleProfileHint;
    case 'studio':
      return t.moduleStudioHint;
    case 'write':
      return t.moduleWriteHint;
    case 'ai':
      return t.moduleAiModuleHint;
    case 'filter':
      return t.moduleFilterHint;
  }
}

export default function GlobalView({
  language,
  notify,
  page,
  onNavigate,
  onBack,
  contextModule,
  community,
  onUpdateCommunity,
  onLanguageChange,
  onSyncCommunity,
  modules,
  onUpdateModule,
}: GlobalViewProps) {
  const t = UI_COPY[language];
  const [keywordRules, setKeywordRules] = useState<KeywordRuleSettings | null>(null);
  const [catalog, setCatalog] = useState<KeywordPackCatalog>(BUNDLED_KEYWORD_PACK_CATALOG);
  const [shareSettings, setShareSettingsState] = useState<ShareSettings | null>(null);
  const [searchAssist, setSearchAssist] = useState<boolean | null>(null);
  const [searchSidebarChannels, setSearchSidebarChannels] = useState<boolean | null>(null);
  const [savingShare, setSavingShare] = useState(false);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    let active = true;
    void getKeywordRuleSettings().then((value) => {
      if (active) setKeywordRules(value);
    });
    void getKeywordPackCatalog().then((value) => {
      if (active) setCatalog(value);
    });
    void getShareSettings().then((value) => {
      if (active) setShareSettingsState(value);
    });
    void getSearchAssistEnabled().then((value) => {
      if (active) setSearchAssist(value);
    });
    void getSearchSidebarChannelsEnabled().then((value) => {
      if (active) setSearchSidebarChannels(value);
    });
    const unsubShare = subscribeShareSettings((next) => {
      if (active) setShareSettingsState(next);
    });
    const unsubSearchAssist = subscribeSearchAssistEnabled((next) => {
      if (active) setSearchAssist(next);
    });
    const unsubSidebarChannels = subscribeSearchSidebarChannelsEnabled((next) => {
      if (active) setSearchSidebarChannels(next);
    });
    return () => {
      active = false;
      unsubShare();
      unsubSearchAssist();
      unsubSidebarChannels();
    };
  }, []);

  if (!community) {
    return (
      <div className="view settings-view">
        <SkeletonList />
      </div>
    );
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

  if (page === 'data' || page === 'about') {
    return (
      <div className="view settings-view">
        <SubpageHeader
          language={language}
          title={page === 'data' ? t.groupData : t.about}
          backLabel={t.globalNav}
          onBack={onBack}
        />

        {page === 'data' ? (
          <>
            <section className="group">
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
            </section>
            <AccountNotesBackupRow language={language} notify={notify} />
            <ArticleBackups language={language} notify={notify} />
          </>
        ) : (
          <section className="group">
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
          </section>
        )}
      </div>
    );
  }

  const activeContextModule =
    contextModule && (!modules || contextModule.enabled(modules)) ? contextModule : null;
  const otherEnabledModules = MODULES.filter(
    (module) =>
      module.id !== activeContextModule?.id && (!modules || module.enabled(modules)),
  );

  return (
    <div className="view settings-view">
      {activeContextModule ? (
        <ModuleSettingsSection
          page={activeContextModule.settingsPage}
          language={language}
          notify={notify}
          community={community}
          onUpdateCommunity={onUpdateCommunity}
          modules={modules}
          onUpdateModule={onUpdateModule}
          onNavigate={onNavigate}
          contextTitle={t.currentPageSettings(t[activeContextModule.settingsKey])}
        />
      ) : null}

      <section className="group">
        <h3 className="group-title">{t.moduleSwitches}</h3>
        {MODULES.map((module) => {
          const label = t[module.labelKey];
          return (
            <Row key={module.id} label={label} hint={moduleHint(t, module)}>
              <Toggle
                checked={modules ? module.enabled(modules) : true}
                disabled={modules === null}
                label={label}
                onChange={(enabled) => onUpdateModule({ [module.settingKey]: enabled })}
              />
            </Row>
          );
        })}
      </section>

      {otherEnabledModules.length > 0 ? (
        <section className="group">
          <h3 className="group-title">{t.moduleSettingsGroup}</h3>
          {otherEnabledModules.map((module) => (
            <NavRow
              key={module.id}
              label={t[module.settingsKey]}
              onOpen={() => onNavigate(module.settingsPage)}
            />
          ))}
        </section>
      ) : null}

      <section className="group">
        <h3 className="group-title">{t.general}</h3>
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
      </section>

      <section className="group">
        <NavRow label={t.groupData} onOpen={() => onNavigate('data')} />
        <NavRow label={t.about} onOpen={() => onNavigate('about')} />
      </section>
    </div>
  );
}
