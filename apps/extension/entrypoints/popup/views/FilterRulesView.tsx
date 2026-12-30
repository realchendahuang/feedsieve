import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react';
import {
  ToneBadge,
  ToneButton,
  ToneCheckbox,
  ToneEmptyState,
  ToneHelpIcon,
  ToneInput,
  ToneSegmentedControl,
  ToneSwitch,
  ToneTooltip,
} from '../../../src/components/ui';
import { getCommunitySettings } from '../../../src/lib/community/community-store';
import { contributeKeywordPhrases } from '../../../src/lib/community/contribute';
import {
  BUNDLED_KEYWORD_PACK_CATALOG,
  getKeywordPackCatalog,
  subscribeKeywordPackCatalog,
  type KeywordPackCatalog,
} from '../../../src/lib/detection/keyword-packs';
import {
  addCustomKeywordRule,
  getKeywordRuleSettings,
  isOfficialKeywordCategorySubscribed,
  MAX_CUSTOM_KEYWORD_RULES,
  normalizeKeywordPhrase,
  removeCustomKeywordRule,
  setOfficialKeywordCategorySubscribed,
  setOfficialKeywordRuleEnabled,
  subscribeKeywordRules,
  type CustomKeywordRule,
  type KeywordRuleSettings,
} from '../../../src/lib/detection/keyword-rules';
import { UI_COPY, type UiLanguage } from '../../../src/lib/platform/i18n';
import { showToast } from '../../../src/lib/platform/toast';
import { CustomRulesSection } from './CustomRulesSection';
import CommunityPacksSection from './settings/CommunityPacksSection';
import { AppIcon, OfficialLinkIcon, SkeletonList } from './shared';

export type FilterRulesTab = 'mine' | 'packs';

interface FilterRulesViewProps {
  language: UiLanguage;
  notify: (message: string | null) => void;
  initialTab?: FilterRulesTab;
}

const STARTER_KEYWORDS: Record<UiLanguage, readonly string[]> = {
  zh: ['加微信', '免费空投', '兼职日结', '同城约'],
  en: ['free airdrop', 'crypto giveaway', 'link in bio', 'join my telegram'],
};

const FILTER_RULES_COPY: Record<
  UiLanguage,
  {
    tabsAria: string;
    tabMine: string;
    tabPacks: string;
    duplicate: string;
    clear: string;
    clearSearch: string;
    searchPlaceholder: string;
    noMatch: string;
    noPacks: string;
    removed: (phrase: string) => string;
    batchResult: (added: number, skipped: number, limitHit: boolean) => string;
    batchAllDuplicate: string;
    actionFailed: string;
  }
> = {
  zh: {
    tabsAria: '过滤规则分类',
    tabMine: '我的规则',
    tabPacks: '词库与订阅包',
    duplicate: '这个关键词已在列表里',
    clear: '清空',
    clearSearch: '清空搜索',
    searchPlaceholder: '筛选我的关键词',
    noMatch: '没有匹配的关键词',
    noPacks: '暂未同步官方词库',
    removed: (phrase) => `已移除「${phrase}」`,
    batchResult: (added, skipped, limitHit) => {
      const parts = [`已添加 ${added} 个关键词`];
      if (skipped > 0) parts.push(`跳过 ${skipped} 个重复或无效`);
      if (limitHit) parts.push(`已达 ${MAX_CUSTOM_KEYWORD_RULES} 个上限`);
      return parts.join(' · ');
    },
    batchAllDuplicate: '这些关键词都已在列表里',
    actionFailed: '保存失败，请重试',
  },
  en: {
    tabsAria: 'Filter rule sections',
    tabMine: 'My rules',
    tabPacks: 'Packs & lists',
    duplicate: 'Keyword already exists',
    clear: 'Clear',
    clearSearch: 'Clear search',
    searchPlaceholder: 'Filter my keywords',
    noMatch: 'No matching keywords',
    noPacks: 'Official keyword packs not synced yet',
    removed: (phrase) => `Removed “${phrase}”`,
    batchResult: (added, skipped, limitHit) => {
      const parts = [`Added ${added} keyword${added === 1 ? '' : 's'}`];
      if (skipped > 0) parts.push(`${skipped} duplicate/invalid skipped`);
      if (limitHit) parts.push(`limit of ${MAX_CUSTOM_KEYWORD_RULES} reached`);
      return parts.join(' · ');
    },
    batchAllDuplicate: 'All pasted keywords already exist',
    actionFailed: 'Could not save changes',
  },
};

/**
 * 拆解单条或批量粘贴的关键词：
 * - 多行始终按行拆分；
 * - 单行若含中英文逗号/分号且每段均为 ≥2 字符的有效词条，拆成多条批量导入；
 * - 否则保留完整短语（支持含空格的英文短语如 "adult content"）。
 */
function parseKeywordCandidates(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (/[\r\n]/.test(trimmed)) {
    return trimmed
      .split(/[\r\n,，;；]+/)
      .map((part) => part.trim())
      .filter(Boolean);
  }
  if (/[,，;；]/.test(trimmed)) {
    const parts = trimmed
      .split(/[,，;；]+/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length >= 2 && parts.every((part) => part.length >= 2)) {
      return parts;
    }
  }
  return [trimmed];
}

/**
 * 统一「过滤规则」页：
 * - 「我的规则」：个人关键词 + 自定义条件过滤规则
 * - 「词库与订阅包」：官方词库包 + 社区订阅包
 */
export default function FilterRulesView({
  language,
  notify,
  initialTab = 'mine',
}: FilterRulesViewProps) {
  const t = UI_COPY[language];
  const copy = FILTER_RULES_COPY[language];
  const [tab, setTab] = useState<FilterRulesTab>(initialTab);
  const [rules, setRules] = useState<KeywordRuleSettings | null>(null);
  const [catalog, setCatalog] = useState<KeywordPackCatalog>(BUNDLED_KEYWORD_PACK_CATALOG);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [phrase, setPhrase] = useState('');
  const [customQuery, setCustomQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [contributingIds, setContributingIds] = useState<Set<string>>(new Set());
  const [contributedIds, setContributedIds] = useState<Set<string>>(new Set());
  const [contributionsOn, setContributionsOn] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    void getKeywordRuleSettings().then((value) => {
      if (active) setRules(value);
    });
    void getKeywordPackCatalog().then((value) => {
      if (active) setCatalog(value);
    });
    void getCommunitySettings().then((settings) => {
      if (active) setContributionsOn(settings.enabled && settings.autoContribute);
    });
    void browser.runtime
      .sendMessage({ type: 'feedsieve:keyword-packs-sync' })
      .catch(() => undefined);
    const unsubs = [
      subscribeKeywordRules((value) => {
        if (active) setRules(value);
      }),
      subscribeKeywordPackCatalog((value) => {
        if (active) setCatalog(value);
      }),
    ];
    return () => {
      active = false;
      unsubs.forEach((unsub) => unsub());
    };
  }, []);

  async function addKeywords(raw: string): Promise<void> {
    if (adding) return;
    const candidates = parseKeywordCandidates(raw);
    if (candidates.length === 0) return;

    const existingKeys = new Set(
      (rules?.customRules ?? []).map((rule) => normalizeKeywordPhrase(rule.phrase)),
    );

    if (candidates.length === 1) {
      const value = candidates[0]!;
      const normalized = normalizeKeywordPhrase(value);
      if (normalized && existingKeys.has(normalized)) {
        notify(copy.duplicate);
        return;
      }
      setAdding(true);
      try {
        const prevCount = rules?.customRules.length ?? 0;
        const next = await addCustomKeywordRule(value);
        setRules(next);
        if (next.customRules.length === prevCount) {
          notify(copy.duplicate);
          return;
        }
        setPhrase('');
        notify(t.keywordAdded);
      } catch (error) {
        const code = error instanceof Error ? error.message : '';
        notify(code === 'keyword_rule_limit' ? t.keywordLimit : t.keywordInvalid);
      } finally {
        setAdding(false);
      }
      return;
    }

    setAdding(true);
    let latest = rules;
    let added = 0;
    let skipped = 0;
    let limitHit = false;
    const seen = new Set(existingKeys);

    try {
      for (const candidate of candidates) {
        const key = normalizeKeywordPhrase(candidate);
        if (!key || seen.has(key)) {
          skipped += 1;
          continue;
        }
        try {
          const before = latest?.customRules.length ?? 0;
          const next = await addCustomKeywordRule(candidate);
          latest = next;
          if (next.customRules.length > before) {
            added += 1;
            seen.add(key);
          } else {
            skipped += 1;
          }
        } catch (error) {
          const code = error instanceof Error ? error.message : '';
          if (code === 'keyword_rule_limit') {
            limitHit = true;
            break;
          }
          skipped += 1;
        }
      }
      if (latest) setRules(latest);
      if (added > 0) {
        setPhrase('');
        notify(copy.batchResult(added, skipped, limitHit));
      } else if (limitHit) {
        notify(t.keywordLimit);
      } else {
        notify(copy.batchAllDuplicate);
      }
    } finally {
      setAdding(false);
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLInputElement>): void {
    const pasted = event.clipboardData?.getData('text') ?? '';
    if (!/[\r\n]/.test(pasted)) return;
    const candidates = parseKeywordCandidates(pasted);
    if (candidates.length >= 2) {
      event.preventDefault();
      void addKeywords(pasted);
    }
  }

  async function removeKeyword(rule: CustomKeywordRule): Promise<void> {
    try {
      const next = await removeCustomKeywordRule(rule.id);
      setRules(next);
      showToast(copy.removed(rule.phrase), {
        actions: [
          {
            label: t.hotUndo,
            run: () => {
              void addCustomKeywordRule(rule.phrase)
                .then(setRules)
                .catch(() => notify(copy.actionFailed));
            },
          },
        ],
      });
    } catch {
      notify(copy.actionFailed);
    }
  }

  async function contribute(id: string, value: string): Promise<void> {
    if (contributingIds.has(id)) return;
    setContributingIds((prev) => new Set(prev).add(id));
    try {
      const outcome = await contributeKeywordPhrases([value]);
      if (outcome.status === 'recorded' || outcome.status === 'duplicate') {
        setContributedIds((prev) => new Set(prev).add(id));
        notify(t.keywordContributed);
      } else if (outcome.status === 'community_disabled') {
        notify(t.localOnlyHint);
      } else {
        notify(t.syncFailed);
      }
    } catch {
      notify(t.syncFailed);
    } finally {
      setContributingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  async function syncPacks(): Promise<void> {
    if (syncing) return;
    setSyncing(true);
    try {
      const result: { outcome?: { status?: string; version?: string } } | undefined =
        await browser.runtime.sendMessage({
          type: 'feedsieve:keyword-packs-sync',
          force: true,
        });
      await getKeywordPackCatalog().then(setCatalog);
      notify(
        result?.outcome?.status === 'error'
          ? t.syncFailed
          : t.keywordPacksSynced(result?.outcome?.version),
      );
    } catch {
      notify(t.backgroundUnavailable);
    } finally {
      setSyncing(false);
    }
  }

  const customRules = useMemo(() => rules?.customRules ?? [], [rules]);
  const customCount = customRules.length;
  const atLimit = customCount >= MAX_CUSTOM_KEYWORD_RULES;
  const normalizedQuery = normalizeKeywordPhrase(customQuery);
  const visibleCustomRules = useMemo(
    () =>
      !normalizedQuery
        ? customRules
        : customRules.filter((rule) =>
            normalizeKeywordPhrase(rule.phrase).includes(normalizedQuery),
          ),
    [customRules, normalizedQuery],
  );

  return (
    <div className="flex flex-col gap-3" data-testid="filter-rules-view">
      <ToneSegmentedControl<FilterRulesTab>
        ariaLabel={copy.tabsAria}
        size="sm"
        fullWidth
        value={tab}
        onChange={setTab}
        items={[
          { value: 'mine', label: copy.tabMine, testId: 'filter-rules-tab-mine' },
          { value: 'packs', label: copy.tabPacks, testId: 'filter-rules-tab-packs' },
        ]}
      />

      {tab === 'mine' ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5">
              <h3 className="text-[12px] font-semibold text-[var(--tone-ink)]">{t.myKeywords}</h3>
              {customCount > 0 ? (
                <ToneBadge tone="neutral" size="sm" icon={null} className="tone-tabular">
                  {customCount}
                </ToneBadge>
              ) : null}
            </div>

            <form
              className="inline-form !mb-0"
              onSubmit={(event) => {
                event.preventDefault();
                void addKeywords(phrase);
              }}
            >
              <ToneInput
                ref={inputRef}
                size="sm"
                wrapperClassName="flex-1"
                value={phrase}
                maxLength={80}
                clearable
                clearLabel={copy.clear}
                onClear={() => setPhrase('')}
                disabled={adding || atLimit}
                placeholder={t.keywordPlaceholder}
                aria-label={t.keywordPlaceholder}
                onPaste={handlePaste}
                onChange={(event) => setPhrase(event.target.value)}
              />
              <ToneButton
                type="submit"
                variant="secondary"
                size="sm"
                className="secondary-button"
                loading={adding}
                disabled={adding || atLimit || !phrase.trim()}
              >
                {t.addKeyword}
              </ToneButton>
            </form>

            {atLimit ? (
              <ToneBadge tone="warning" className="self-start">
                {t.keywordLimit}
              </ToneBadge>
            ) : null}

            {customCount > 6 || normalizedQuery ? (
              <ToneInput
                size="sm"
                leadingIcon={<AppIcon name="search" size={14} />}
                value={customQuery}
                clearable
                clearLabel={copy.clear}
                onClear={() => setCustomQuery('')}
                placeholder={copy.searchPlaceholder}
                aria-label={copy.searchPlaceholder}
                onChange={(event) => setCustomQuery(event.target.value)}
              />
            ) : null}

            {rules === null ? (
              <SkeletonList />
            ) : customCount === 0 ? (
              <ToneEmptyState
                illustration="keywords"
                title={t.noCustomKeywords}
                className="!border-0 !bg-transparent !py-3 !shadow-none"
              >
                <div className="mt-1 grid grid-cols-2 gap-1.5">
                  {STARTER_KEYWORDS[language].map((word) => (
                    <ToneButton
                      key={word}
                      variant="ghost"
                      size="xs"
                      pill
                      disabled={adding}
                      className="justify-center border border-[var(--tone-border)] bg-[var(--tone-bg-card)] text-[var(--tone-ink-secondary)] hover:text-[var(--tone-ink)]"
                      onClick={() => void addKeywords(word)}
                    >
                      <AppIcon name="plus" size={12} />
                      <span>{word}</span>
                    </ToneButton>
                  ))}
                </div>
              </ToneEmptyState>
            ) : visibleCustomRules.length === 0 ? (
              <ToneEmptyState
                illustration="search"
                title={copy.noMatch}
                className="!border-0 !bg-transparent !py-3 !shadow-none"
                action={
                  <ToneButton variant="secondary" size="xs" onClick={() => setCustomQuery('')}>
                    {copy.clearSearch}
                  </ToneButton>
                }
              />
            ) : (
              <ul className="keyword-chips" aria-label={t.myKeywords}>
                {visibleCustomRules.map((rule) => {
                  const isContributing = contributingIds.has(rule.id);
                  return (
                    <li key={rule.id}>
                      <ToneTooltip content={rule.phrase}>
                        <span tabIndex={0}>{rule.phrase}</span>
                      </ToneTooltip>
                      {contributionsOn && !contributedIds.has(rule.id) ? (
                        <ToneTooltip content={t.contributeKeyword}>
                          <button
                            type="button"
                            className="tone-focus"
                            disabled={isContributing}
                            aria-label={`${t.contributeKeyword}: ${rule.phrase}`}
                            onClick={() => void contribute(rule.id, rule.phrase)}
                          >
                            <AppIcon name="contribute" size={12} />
                          </button>
                        </ToneTooltip>
                      ) : contributedIds.has(rule.id) ? (
                        <span className="chip-done" aria-hidden="true">
                          <AppIcon name="check" size={12} />
                        </span>
                      ) : null}
                      <ToneTooltip content={t.removeKeyword}>
                        <button
                          type="button"
                          className="tone-focus"
                          aria-label={`${t.removeKeyword}: ${rule.phrase}`}
                          onClick={() => void removeKeyword(rule)}
                        >
                          <AppIcon name="x" size={12} />
                        </button>
                      </ToneTooltip>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <CustomRulesSection language={language} />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <section className="group">
            <div className="group-head">
              <h3 className="group-title">{t.officialKeywords}</h3>
              <ToneHelpIcon text={t.keywordRulesHint} />
              <span className="toolbar-end inline-flex items-center gap-1">
                <OfficialLinkIcon target="keywords" label={t.siteKeywords} />
                <ToneTooltip content={t.syncKeywordPacks}>
                  <ToneButton
                    variant="ghost"
                    size="icon-xs"
                    className={`icon-button${syncing ? ' is-spinning' : ''}`}
                    aria-label={t.syncKeywordPacks}
                    disabled={syncing}
                    onClick={() => void syncPacks()}
                  >
                    <AppIcon name="refresh" size={14} />
                  </ToneButton>
                </ToneTooltip>
              </span>
            </div>
            {rules ? (
              catalog.packs.length === 0 ? (
                <ToneEmptyState
                  illustration="keywords"
                  title={copy.noPacks}
                  action={
                    <ToneButton
                      variant="secondary"
                      size="xs"
                      loading={syncing}
                      onClick={() => void syncPacks()}
                    >
                      {t.manualSyncAction}
                    </ToneButton>
                  }
                />
              ) : (
                catalog.packs.map((pack) => {
                  const subscribed = isOfficialKeywordCategorySubscribed(rules, pack.id);
                  const enabledCount = subscribed
                    ? pack.rules.filter((rule) => !rules.disabledOfficialRuleIds.includes(rule.id))
                        .length
                    : 0;
                  const open = expanded === pack.id;
                  return (
                    <div key={pack.id} className="pack">
                      <div className="row flex-nowrap">
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <button
                            type="button"
                            className="disclosure tone-focus inline-flex min-w-0 items-center gap-1.5"
                            aria-expanded={open}
                            onClick={() => setExpanded(open ? null : pack.id)}
                          >
                            <span className="truncate">{pack.name[language]}</span>
                            <span className="row-meta tone-tabular shrink-0">
                              {enabledCount}/{pack.rules.length}
                            </span>
                            <span
                              className={`chevron shrink-0${open ? ' is-open' : ''}`}
                              aria-hidden="true"
                            >
                              <AppIcon name="chevron" size={14} />
                            </span>
                          </button>
                          <ToneHelpIcon text={pack.description[language]} />
                        </div>
                        <ToneSwitch
                          checked={subscribed}
                          label={`${pack.name[language]} · ${
                            subscribed ? t.unsubscribeKeywordPack : t.subscribeKeywordPack
                          }`}
                          onCheckedChange={(next) =>
                            void setOfficialKeywordCategorySubscribed(pack.id, next)
                              .then(setRules)
                              .catch(() => notify(copy.actionFailed))
                          }
                        />
                      </div>
                      {open ? (
                        <ul className="rule-list">
                          {pack.rules.map((rule) => {
                            const enabled =
                              subscribed && !rules.disabledOfficialRuleIds.includes(rule.id);
                            return (
                              <li key={rule.id} className={enabled ? '' : 'is-disabled'}>
                                <ToneCheckbox
                                  checked={enabled}
                                  disabled={!subscribed}
                                  label={rule.name[language]}
                                  onCheckedChange={(next) =>
                                    void setOfficialKeywordRuleEnabled(rule.id, next)
                                      .then(setRules)
                                      .catch(() => notify(copy.actionFailed))
                                  }
                                />
                              </li>
                            );
                          })}
                        </ul>
                      ) : null}
                    </div>
                  );
                })
              )
            ) : (
              <SkeletonList />
            )}
          </section>

          <CommunityPacksSection language={language} notify={notify} embedded />
        </div>
      )}
    </div>
  );
}
