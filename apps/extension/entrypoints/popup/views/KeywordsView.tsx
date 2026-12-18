import { useEffect, useState } from 'react';
import {
  ToneButton,
  ToneCheckbox,
  ToneEmptyState,
  ToneHelpIcon,
  ToneInput,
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
  removeCustomKeywordRule,
  setOfficialKeywordCategorySubscribed,
  setOfficialKeywordRuleEnabled,
  subscribeKeywordRules,
  type KeywordRuleSettings,
} from '../../../src/lib/detection/keyword-rules';
import { UI_COPY, type UiLanguage } from '../../../src/lib/platform/i18n';
import { AppIcon, OfficialLinkIcon, SkeletonList } from './shared';

interface KeywordsViewProps {
  language: UiLanguage;
  notify: (message: string | null) => void;
}

/** 过滤设置 › 关键词：自己的词 + 官方词库订阅。 */
export default function KeywordsView({ language, notify }: KeywordsViewProps) {
  const t = UI_COPY[language];
  const [rules, setRules] = useState<KeywordRuleSettings | null>(null);
  const [catalog, setCatalog] = useState<KeywordPackCatalog>(BUNDLED_KEYWORD_PACK_CATALOG);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [phrase, setPhrase] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [contributedIds, setContributedIds] = useState<Set<string>>(new Set());
  const [contributionsOn, setContributionsOn] = useState(false);

  useEffect(() => {
    void getKeywordRuleSettings().then(setRules);
    void getKeywordPackCatalog().then(setCatalog);
    void getCommunitySettings().then((settings) => {
      setContributionsOn(settings.enabled && settings.autoContribute);
    });
    void browser.runtime
      .sendMessage({ type: 'feedsieve:keyword-packs-sync' })
      .catch(() => undefined);
    const unsubs = [subscribeKeywordRules(setRules), subscribeKeywordPackCatalog(setCatalog)];
    return () => unsubs.forEach((unsub) => unsub());
  }, []);

  async function addKeyword(): Promise<void> {
    const value = phrase.trim();
    if (!value) return;
    try {
      setRules(await addCustomKeywordRule(value));
      setPhrase('');
      notify(t.keywordAdded);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      notify(code === 'keyword_rule_limit' ? t.keywordLimit : t.keywordInvalid);
    }
  }

  async function contribute(id: string, value: string): Promise<void> {
    const outcome = await contributeKeywordPhrases([value]);
    if (outcome.status === 'recorded' || outcome.status === 'duplicate') {
      setContributedIds((prev) => new Set(prev).add(id));
      notify(t.keywordContributed);
    } else if (outcome.status === 'community_disabled') {
      notify(t.localOnlyHint);
    } else {
      notify(t.syncFailed);
    }
  }

  async function syncPacks(): Promise<void> {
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

  return (
    <div className="flex flex-col gap-3">
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          void addKeyword();
        }}
      >
        <ToneInput
          size="sm"
          wrapperClassName="flex-1"
          value={phrase}
          maxLength={80}
          placeholder={t.keywordPlaceholder}
          aria-label={t.keywordPlaceholder}
          onChange={(event) => setPhrase(event.target.value)}
        />
        <ToneButton
          type="submit"
          variant="secondary"
          size="sm"
          className="secondary-button"
          disabled={!phrase.trim()}
        >
          {t.addKeyword}
        </ToneButton>
      </form>

      {rules === null ? (
        <SkeletonList />
      ) : rules.customRules.length > 0 ? (
        <ul className="keyword-chips" aria-label={t.myKeywords}>
          {rules.customRules.map((rule) => (
            <li key={rule.id}>
              <ToneTooltip content={rule.phrase}>
                <span tabIndex={0}>{rule.phrase}</span>
              </ToneTooltip>
              {contributionsOn && !contributedIds.has(rule.id) ? (
                <ToneTooltip content={t.contributeKeyword}>
                  <button
                    type="button"
                    className="tone-focus"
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
                  onClick={() => void removeCustomKeywordRule(rule.id).then(setRules)}
                >
                  <AppIcon name="x" size={12} />
                </button>
              </ToneTooltip>
            </li>
          ))}
        </ul>
      ) : (
        <ToneEmptyState title={t.noCustomKeywords} />
      )}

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
                onClick={() => void syncPacks()}
              >
                <AppIcon name="refresh" size={14} />
              </ToneButton>
            </ToneTooltip>
          </span>
        </div>
        {rules ? (
          catalog.packs.map((pack) => {
            const subscribed = isOfficialKeywordCategorySubscribed(rules, pack.id);
            const enabledCount = subscribed
              ? pack.rules.filter((rule) => !rules.disabledOfficialRuleIds.includes(rule.id)).length
              : 0;
            const open = expanded === pack.id;
            return (
              <div key={pack.id} className="pack">
                <div className="row">
                  <button
                    type="button"
                    className="row-label disclosure tone-focus"
                    aria-expanded={open}
                    onClick={() => setExpanded(open ? null : pack.id)}
                  >
                    <span>{pack.name[language]}</span>
                    <span className="row-meta tone-tabular">
                      {enabledCount}/{pack.rules.length}
                    </span>
                    <span className={`chevron${open ? ' is-open' : ''}`} aria-hidden="true">
                      <AppIcon name="chevron" size={14} />
                    </span>
                  </button>
                  <ToneHelpIcon text={pack.description[language]} />
                  <ToneSwitch
                    checked={subscribed}
                    label={`${pack.name[language]} · ${
                      subscribed ? t.unsubscribeKeywordPack : t.subscribeKeywordPack
                    }`}
                    onCheckedChange={(next) =>
                      void setOfficialKeywordCategorySubscribed(pack.id, next).then(setRules)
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
                              void setOfficialKeywordRuleEnabled(rule.id, next).then(setRules)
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
        ) : (
          <SkeletonList />
        )}
      </section>
    </div>
  );
}
