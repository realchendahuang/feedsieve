import type { MarkStrength, WhitelistEntry } from '@feedsieve/community-lists';
import { useEffect, useState } from 'react';
import { getAiSettings, type AiCheckSettings } from '../../../../src/lib/ai-check/client';
import type { CommunitySettings } from '../../../../src/lib/community/community-store';
import {
  getScheduleSettings,
  subscribeScheduleSettings,
} from '../../../../src/lib/compose/schedule-store';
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
import { UI_COPY, type UiLanguage } from '../../../../src/lib/platform/i18n';
import type { ModuleSettings } from '../../../../src/lib/settings/module-settings';
import {
  getUiSettings,
  subscribeUiSettings,
  type UiThemeMode,
} from '../../../../src/lib/settings/ui-settings';
import { useAccountNotesIndex } from '../ProfileCrmSection';
import { AppIcon, SkeletonList, STRENGTH_LABELS, type AppIconName } from '../shared';
import type { SettingsListTab, SettingsSection } from './pages';
import {
  AboutDetail,
  AiDetail,
  DataDetail,
  FilterDetail,
  GeneralDetail,
  HotDetail,
  KeywordsDetail,
  ListsDetail,
  ProfileDetail,
  SettingsGroupCard,
  StudioDetail,
  WriteDetail,
} from './SettingsSections';
import { extensionVersion } from './shared';
import type { SubpageSendToXPage } from './types';

interface SettingsViewProps {
  language: UiLanguage;
  notify: (message: string | null) => void;
  section: SettingsSection | null;
  listTab: SettingsListTab;
  onSelectSection: (section: SettingsSection) => void;
  onSelectListTab: (tab: SettingsListTab) => void;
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
  sendToXPage: SubpageSendToXPage;
  refreshPageMarked: () => Promise<void>;
  pauseDestructive: boolean;
  counts: { blocked: number | null; allowlist: number | null; following: number | null };
  recommendList: WhitelistEntry[];
}

interface MenuCellDef {
  id: SettingsSection;
  label: string;
  icon: AppIconName;
  value?: string | number | null;
  dimmed?: boolean;
}

interface MenuGroupDef {
  id: string;
  title?: string;
  items: MenuCellDef[];
}

const AI_MODE_LABELS = {
  zh: { off: '不处理', mark: '标记', fold: '折叠' },
  en: { off: 'Ignore', mark: 'Mark', fold: 'Fold' },
} as const;

const THEME_MODE_LABELS = {
  zh: { system: '跟随系统', light: '浅色', dark: '深色' },
  en: { system: 'System', light: 'Light', dark: 'Dark' },
} as const;

/** 对标 Tone UI ToneListCell（iOS Inset Grouped 单行目录项）。 */
function SettingsMenuCell({
  icon,
  label,
  value,
  dimmed = false,
  onClick,
}: {
  icon: AppIconName;
  label: string;
  value?: string | number | null;
  dimmed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`settings-ios-cell tone-list-cell tone-focus tone-pressable${dimmed ? ' is-dimmed' : ''}`}
      data-interactive="true"
      onClick={onClick}
    >
      <span className="settings-ios-cell-leading" aria-hidden="true">
        <AppIcon name={icon} size={15} />
      </span>
      <span className="settings-ios-cell-label">{label}</span>
      {value !== null && value !== undefined && value !== '' ? (
        <span className="settings-ios-cell-value tone-tabular">{value}</span>
      ) : null}
      <span className="settings-ios-cell-chevron" aria-hidden="true">
        <AppIcon name="chevron" size={14} />
      </span>
    </button>
  );
}

/**
 * 弹窗 / 侧边栏统一设置视图（iOS 设置页范式：一级分组目录 → 二级详情页）。
 */
export default function SettingsView({
  language,
  notify,
  section,
  listTab,
  onSelectSection,
  onSelectListTab,
  community,
  onUpdateCommunity,
  onLanguageChange,
  onSyncCommunity,
  modules,
  onUpdateModule,
  sendToXPage,
  refreshPageMarked,
  pauseDestructive,
  counts,
  recommendList,
}: SettingsViewProps) {
  const t = UI_COPY[language];
  const notesIndex = useAccountNotesIndex();
  const [windowCount, setWindowCount] = useState<number | null>(null);
  const [aiMode, setAiMode] = useState<AiCheckSettings['mode'] | null>(null);
  const [keywordRules, setKeywordRules] = useState<KeywordRuleSettings | null>(null);
  const [catalog, setCatalog] = useState<KeywordPackCatalog>(BUNDLED_KEYWORD_PACK_CATALOG);
  const [themeMode, setThemeMode] = useState<UiThemeMode>('system');

  useEffect(() => {
    let active = true;
    void getUiSettings()
      .then((s) => {
        if (active) setThemeMode(s.themeMode);
      })
      .catch(() => undefined);
    void getScheduleSettings().then((s) => {
      if (active) setWindowCount(s.windows.length);
    });
    void getAiSettings()
      .then((s) => {
        if (active) setAiMode(s.mode);
      })
      .catch(() => undefined);
    void getKeywordRuleSettings().then((rules) => {
      if (active) setKeywordRules(rules);
    });
    void getKeywordPackCatalog()
      .then((next) => {
        if (active) setCatalog(next);
      })
      .catch(() => undefined);

    const unsubs = [
      subscribeUiSettings((s) => {
        if (active) setThemeMode(s.themeMode);
      }),
      subscribeScheduleSettings((s) => {
        if (active) setWindowCount(s.windows.length);
      }),
      subscribeKeywordRules((rules) => {
        if (active) setKeywordRules(rules);
      }),
      subscribeKeywordPackCatalog((next) => {
        if (active) setCatalog(next);
      }),
    ];
    return () => {
      active = false;
      unsubs.forEach((unsub) => unsub());
    };
  }, [section]);

  if (!community) {
    return (
      <div className="view settings-view settings-ios-root">
        <SkeletonList />
      </div>
    );
  }

  // 一级目录：4 组 Inset Grouped 圆角卡片，每行展示当前状态摘要
  if (section === null) {
    const onLabel = t.settingsStateOn;
    const offLabel = t.settingsStateOff;
    const isOn = (key: keyof ModuleSettings): boolean => (modules ? modules[key] : true);

    const keywordSummary = keywordRules
      ? t.settingsKeywordsShort(
          keywordRules.customRules.length,
          catalog.packs.filter((pack) => isOfficialKeywordCategorySubscribed(keywordRules, pack.id))
            .length,
        )
      : null;

    const listsTotal =
      counts.blocked !== null || counts.allowlist !== null
        ? (counts.blocked ?? 0) + (counts.allowlist ?? 0)
        : null;

    const groups: MenuGroupDef[] = [
      {
        id: 'base',
        title: t.settingsGroupBase,
        items: [
          {
            id: 'general',
            label: t.general,
            icon: 'sliders',
            value: `${language === 'zh' ? '中文' : 'EN'} · ${THEME_MODE_LABELS[language][themeMode]}`,
          },
        ],
      },
      {
        id: 'discover-create',
        title: t.settingsGroupDiscover,
        items: [
          {
            id: 'hot',
            label: t.hot,
            icon: 'flame',
            value: isOn('hot') ? onLabel : offLabel,
            dimmed: !isOn('hot'),
          },
          {
            id: 'profile',
            label: t.settingsNavProfile,
            icon: 'user',
            value: !isOn('profile')
              ? offLabel
              : notesIndex.list.length > 0
                ? t.crmNotesCount(notesIndex.list.length)
                : onLabel,
            dimmed: !isOn('profile'),
          },
          {
            id: 'studio',
            label: t.studioNav,
            icon: 'trending',
            value: isOn('studio') ? onLabel : offLabel,
            dimmed: !isOn('studio'),
          },
          {
            id: 'write',
            label: t.settingsNavWrite,
            icon: 'calendar',
            value: !isOn('write')
              ? offLabel
              : windowCount !== null
                ? t.settingsWindowsShort(windowCount)
                : onLabel,
            dimmed: !isOn('write'),
          },
        ],
      },
      {
        id: 'shield',
        title: t.settingsGroupShield,
        items: [
          {
            id: 'filter',
            label: t.settingsNavFilter,
            icon: 'shield',
            value: isOn('filter') ? STRENGTH_LABELS[language][community.strength] : offLabel,
            dimmed: !isOn('filter'),
          },
          {
            id: 'ai',
            label: t.settingsNavAi,
            icon: 'cpu',
            value: !isOn('aiCheck')
              ? offLabel
              : aiMode
                ? AI_MODE_LABELS[language][aiMode]
                : onLabel,
            dimmed: !isOn('aiCheck'),
          },
          {
            id: 'keywords',
            label: t.keywords,
            icon: 'tag',
            value: keywordSummary,
          },
          {
            id: 'lists',
            label: t.settingsNavLists,
            icon: 'lists',
            value: listsTotal !== null && listsTotal > 0 ? listsTotal : null,
          },
        ],
      },
      {
        id: 'system',
        title: t.settingsGroupSystem,
        items: [
          {
            id: 'data',
            label: t.groupData,
            icon: 'database',
            value: community.autoContribute ? t.settingsStateCloud : t.settingsStateLocal,
          },
          {
            id: 'about',
            label: t.about,
            icon: 'info',
            value: extensionVersion() || null,
          },
        ],
      },
    ];

    return (
      <div className="view settings-view settings-ios-root">
        <div className="settings-ios-stack">
          {groups.map((group) => (
            <SettingsGroupCard key={group.id} title={group.title}>
              <ul className="settings-ios-list">
                {group.items.map((item) => (
                  <li key={item.id}>
                    <SettingsMenuCell
                      icon={item.icon}
                      label={item.label}
                      value={item.value}
                      dimmed={item.dimmed}
                      onClick={() => onSelectSection(item.id)}
                    />
                  </li>
                ))}
              </ul>
            </SettingsGroupCard>
          ))}
        </div>
      </div>
    );
  }

  // 二级详情页：顶栏由 App.tsx 统一展示「< 设置 | 二级标题 | ⚙」
  return (
    <div className="view settings-view settings-ios-root">
      {section === 'general' ? (
        <GeneralDetail
          language={language}
          notify={notify}
          modules={modules}
          onUpdateModule={onUpdateModule}
          onLanguageChange={onLanguageChange}
        />
      ) : null}
      {section === 'hot' ? (
        <HotDetail language={language} modules={modules} onUpdateModule={onUpdateModule} />
      ) : null}
      {section === 'profile' ? (
        <ProfileDetail
          language={language}
          notify={notify}
          modules={modules}
          onUpdateModule={onUpdateModule}
        />
      ) : null}
      {section === 'studio' ? (
        <StudioDetail
          language={language}
          notify={notify}
          modules={modules}
          onUpdateModule={onUpdateModule}
        />
      ) : null}
      {section === 'write' ? (
        <WriteDetail
          language={language}
          notify={notify}
          modules={modules}
          onUpdateModule={onUpdateModule}
        />
      ) : null}
      {section === 'filter' ? (
        <FilterDetail
          language={language}
          notify={notify}
          modules={modules}
          onUpdateModule={onUpdateModule}
          community={community}
          onUpdateCommunity={onUpdateCommunity}
        />
      ) : null}
      {section === 'ai' ? (
        <AiDetail language={language} modules={modules} onUpdateModule={onUpdateModule} />
      ) : null}
      {section === 'keywords' ? <KeywordsDetail language={language} notify={notify} /> : null}
      {section === 'lists' ? (
        <ListsDetail
          language={language}
          notify={notify}
          activeTab={listTab}
          onSelectTab={onSelectListTab}
          onOpenFilter={() => onSelectSection('filter')}
          counts={counts}
          recommendList={recommendList}
          sendToXPage={sendToXPage}
          refreshPageMarked={refreshPageMarked}
          pauseDestructive={pauseDestructive}
        />
      ) : null}
      {section === 'data' ? (
        <DataDetail
          language={language}
          notify={notify}
          community={community}
          onUpdateCommunity={onUpdateCommunity}
          onLanguageChange={onLanguageChange}
          onSyncCommunity={onSyncCommunity}
          modules={modules}
          onUpdateModule={onUpdateModule}
        />
      ) : null}
      {section === 'about' ? <AboutDetail language={language} /> : null}
    </div>
  );
}
