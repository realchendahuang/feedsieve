import { useEffect, useRef, useState } from 'react';
import {
  ToneBadge,
  ToneButton,
  ToneCheckbox,
  ToneHelpIcon,
  ToneInput,
  ToneSelect,
} from '../../../src/components/ui';
import type { UiLanguage } from '../../../src/lib/platform/i18n';
import {
  getCustomFilterRules,
  saveCustomFilterRules,
  subscribeCustomFilterRules,
  type BlueVerifiedMode,
  type CustomFilterAction,
  type CustomFilterRule,
  type CustomFilterScope,
} from '../../../src/lib/settings/custom-filter-rules';
import { AppIcon, useArmedConfirm } from './shared';

const COPY = {
  zh: {
    title: '自定义过滤规则',
    hint: '仅本地标黄或温和折叠（可展开），绝不自动拉黑；自己、已关注与个人白名单始终豁免。至少填写一个匹配条件。',
    count: (n: number) => `${n} 条`,
    namePlaceholder: '规则名称',
    fold: '温和折叠',
    mark: '仅标黄',
    foldShort: '折叠',
    markShort: '标黄',
    scopeAll: '全部页面',
    scopeReplies: '仅评论区',
    scopeSearch: '仅搜索页',
    bioPlaceholder: '简介词（逗号分隔）',
    nameContainsPlaceholder: '昵称 / @词（逗号分隔）',
    countriesPlaceholder: '地区（如 India）',
    minFollowersPlaceholder: '粉丝 ≥',
    maxFollowersPlaceholder: '粉丝 ≤',
    maxAgePlaceholder: '注册 ≤ 天数',
    minRatioPlaceholder: '关注比 ≥',
    minFollowersPrefix: '粉丝 ≥',
    maxFollowersPrefix: '粉丝 ≤',
    maxAgePrefix: '注册 ≤',
    minRatioPrefix: '关注比 ≥',
    actionLabel: '命中动作',
    scopeLabel: '生效页面',
    blueLabel: '蓝V筛选',
    blueAny: '蓝V不限',
    blueOnly: '仅蓝V',
    blueExclude: '仅非蓝V',
    newRule: '新建规则',
    addRule: '添加规则',
    saveEdit: '保存修改',
    cancelEdit: '取消',
    edit: '编辑',
    remove: '删除',
    confirmRemove: '确认删除',
    needName: '请输入规则名称',
    needCondition: '请至少填写一个匹配条件',
    invalidRange: '粉丝下限不能大于上限',
    invalidNumber: '数字条件需为不小于 0 的有效数字',
    saveFailed: '保存失败，请重试',
  },
  en: {
    title: 'Custom filter rules',
    hint: 'Local mark or soft fold only (expandable), never auto-blocks. You, accounts you follow, and your allowlist are always exempt. Add at least one condition.',
    count: (n: number) => `${n}`,
    namePlaceholder: 'Rule name',
    fold: 'Soft fold',
    mark: 'Mark only',
    foldShort: 'Fold',
    markShort: 'Mark',
    scopeAll: 'All pages',
    scopeReplies: 'Replies only',
    scopeSearch: 'Search only',
    bioPlaceholder: 'Bio terms (comma-separated)',
    nameContainsPlaceholder: 'Name / @handle terms',
    countriesPlaceholder: 'Region (e.g. India)',
    minFollowersPlaceholder: 'Followers ≥',
    maxFollowersPlaceholder: 'Followers ≤',
    maxAgePlaceholder: 'Account age ≤ days',
    minRatioPlaceholder: 'Following ratio ≥',
    minFollowersPrefix: 'Flw ≥',
    maxFollowersPrefix: 'Flw ≤',
    maxAgePrefix: 'Age ≤',
    minRatioPrefix: 'Ratio ≥',
    actionLabel: 'Match action',
    scopeLabel: 'Applies on',
    blueLabel: 'Verified filter',
    blueAny: 'Any verified',
    blueOnly: 'Blue verified only',
    blueExclude: 'Non-blue only',
    newRule: 'New rule',
    addRule: 'Add rule',
    saveEdit: 'Save changes',
    cancelEdit: 'Cancel',
    edit: 'Edit',
    remove: 'Delete',
    confirmRemove: 'Confirm delete',
    needName: 'Enter a rule name',
    needCondition: 'Set at least one condition',
    invalidRange: 'Min followers cannot exceed max',
    invalidNumber: 'Numeric conditions must be 0 or greater',
    saveFailed: 'Could not save rules, please try again',
  },
} as const;

function parseOptionalNumber(raw: string): { value: number | undefined; invalid: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: undefined, invalid: false };
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) return { value: undefined, invalid: true };
  return { value: n, invalid: false };
}

export function CustomRulesSection({ language = 'zh' }: { language?: UiLanguage }) {
  const copy = COPY[language];
  const { isArmed, arm, reset: resetConfirm } = useArmedConfirm();
  const [rules, setRules] = useState<CustomFilterRule[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const errorTimerRef = useRef<number | null>(null);

  const [name, setName] = useState('');
  const [action, setAction] = useState<CustomFilterAction>('fold');
  const [applyOn, setApplyOn] = useState<CustomFilterScope>('all');
  const [bioContains, setBioContains] = useState('');
  const [nameContains, setNameContains] = useState('');
  const [countries, setCountries] = useState('');
  const [minFollowers, setMinFollowers] = useState('');
  const [maxFollowers, setMaxFollowers] = useState('');
  const [maxAgeDays, setMaxAgeDays] = useState('');
  const [minRatio, setMinRatio] = useState('');
  const [blueVerified, setBlueVerified] = useState<BlueVerifiedMode>('any');

  useEffect(() => {
    let active = true;
    void getCustomFilterRules().then((list) => {
      if (active) setRules(list);
    });
    const unsub = subscribeCustomFilterRules((list) => {
      if (active) setRules(list);
    });
    return () => {
      active = false;
      unsub();
      if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current);
    };
  }, []);

  const showError = (msg: string) => {
    if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current);
    setError(msg);
    errorTimerRef.current = window.setTimeout(() => {
      errorTimerRef.current = null;
      setError(null);
    }, 3000);
  };

  const resetForm = (close = false) => {
    setEditingId(null);
    setName('');
    setAction('fold');
    setApplyOn('all');
    setBioContains('');
    setNameContains('');
    setCountries('');
    setMinFollowers('');
    setMaxFollowers('');
    setMaxAgeDays('');
    setMinRatio('');
    setBlueVerified('any');
    if (close) setFormOpen(false);
  };

  const persist = async (next: CustomFilterRule[]): Promise<boolean> => {
    try {
      const saved = await saveCustomFilterRules(next);
      setRules(saved);
      return true;
    } catch {
      showError(copy.saveFailed);
      return false;
    }
  };

  const startEdit = (rule: CustomFilterRule) => {
    setFormOpen(true);
    setEditingId(rule.id);
    setError(null);
    setName(rule.name);
    setAction(rule.action);
    setApplyOn(rule.applyOn);
    setBioContains(rule.bioContains ?? '');
    setNameContains(rule.nameContains ?? '');
    setCountries(rule.countries?.join(', ') ?? '');
    setMinFollowers(rule.minFollowers !== undefined ? String(rule.minFollowers) : '');
    setMaxFollowers(rule.maxFollowers !== undefined ? String(rule.maxFollowers) : '');
    setMaxAgeDays(rule.maxAccountAgeDays !== undefined ? String(rule.maxAccountAgeDays) : '');
    setMinRatio(rule.minFollowingRatio !== undefined ? String(rule.minFollowingRatio) : '');
    setBlueVerified(rule.blueVerified ?? 'any');
  };

  const onSubmit = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      showError(copy.needName);
      return;
    }

    const minFollowersRes = parseOptionalNumber(minFollowers);
    const maxFollowersRes = parseOptionalNumber(maxFollowers);
    const maxAgeRes = parseOptionalNumber(maxAgeDays);
    const minRatioRes = parseOptionalNumber(minRatio);
    if (
      minFollowersRes.invalid ||
      maxFollowersRes.invalid ||
      maxAgeRes.invalid ||
      minRatioRes.invalid
    ) {
      showError(copy.invalidNumber);
      return;
    }
    const parsedMinFollowers = minFollowersRes.value;
    const parsedMaxFollowers = maxFollowersRes.value;
    const parsedMaxAge = maxAgeRes.value;
    const parsedMinRatio = minRatioRes.value;
    const parsedCountries = countries
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedBio = bioContains.trim();
    const parsedNameContains = nameContains.trim();

    if (
      parsedMinFollowers !== undefined &&
      parsedMaxFollowers !== undefined &&
      parsedMinFollowers > parsedMaxFollowers
    ) {
      showError(copy.invalidRange);
      return;
    }

    const hasCondition =
      parsedMinFollowers !== undefined ||
      parsedMaxFollowers !== undefined ||
      parsedMaxAge !== undefined ||
      parsedMinRatio !== undefined ||
      parsedCountries.length > 0 ||
      parsedBio.length > 0 ||
      parsedNameContains.length > 0 ||
      blueVerified !== 'any';

    if (!hasCondition) {
      showError(copy.needCondition);
      return;
    }

    const existing = editingId ? rules.find((r) => r.id === editingId) : undefined;
    const rule: CustomFilterRule = {
      id: existing?.id ?? `cr_${Date.now().toString(36)}`,
      name: trimmed,
      enabled: existing?.enabled ?? true,
      action,
      applyOn,
      ...(parsedBio ? { bioContains: parsedBio } : {}),
      ...(parsedNameContains ? { nameContains: parsedNameContains } : {}),
      ...(parsedCountries.length > 0 ? { countries: parsedCountries } : {}),
      ...(parsedMinFollowers !== undefined ? { minFollowers: parsedMinFollowers } : {}),
      ...(parsedMaxFollowers !== undefined ? { maxFollowers: parsedMaxFollowers } : {}),
      ...(parsedMaxAge !== undefined ? { maxAccountAgeDays: parsedMaxAge } : {}),
      ...(parsedMinRatio !== undefined ? { minFollowingRatio: parsedMinRatio } : {}),
      ...(blueVerified !== 'any' ? { blueVerified } : {}),
    };

    const next = existing ? rules.map((r) => (r.id === existing.id ? rule : r)) : [rule, ...rules];
    if (await persist(next)) {
      setError(null);
      resetForm(true);
    }
  };

  return (
    <section className="space-y-2.5 border-t border-[var(--tone-border)] pt-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <h3 className="text-[12px] font-semibold text-[var(--tone-ink)]">{copy.title}</h3>
          {rules.length > 0 ? (
            <ToneBadge tone="neutral" size="sm" icon={null} className="tone-tabular">
              {copy.count(rules.length)}
            </ToneBadge>
          ) : null}
          <ToneHelpIcon text={copy.hint} />
        </div>
        {!formOpen ? (
          <ToneButton
            type="button"
            variant="ghost"
            size="xs"
            className="text-button"
            onClick={() => {
              resetForm();
              setError(null);
              setFormOpen(true);
            }}
          >
            <AppIcon name="plus" size={13} />
            <span>{copy.newRule}</span>
          </ToneButton>
        ) : null}
      </div>

      {formOpen ? (
        <form
          noValidate
          className="grid grid-cols-2 gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            void onSubmit();
          }}
        >
          <ToneInput
            wrapperClassName="col-span-2"
            placeholder={copy.namePlaceholder}
            aria-label={copy.namePlaceholder}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <ToneSelect<CustomFilterAction>
            value={action}
            onValueChange={setAction}
            ariaLabel={copy.actionLabel}
            options={[
              { value: 'fold', label: copy.fold },
              { value: 'mark', label: copy.mark },
            ]}
          />
          <ToneSelect<CustomFilterScope>
            value={applyOn}
            onValueChange={setApplyOn}
            ariaLabel={copy.scopeLabel}
            options={[
              { value: 'all', label: copy.scopeAll },
              { value: 'replies', label: copy.scopeReplies },
              { value: 'search', label: copy.scopeSearch },
            ]}
          />
          <ToneInput
            placeholder={copy.bioPlaceholder}
            aria-label={copy.bioPlaceholder}
            value={bioContains}
            onChange={(e) => setBioContains(e.target.value)}
          />
          <ToneInput
            placeholder={copy.nameContainsPlaceholder}
            aria-label={copy.nameContainsPlaceholder}
            value={nameContains}
            onChange={(e) => setNameContains(e.target.value)}
          />
          <ToneInput
            leadingIcon={
              <span className="text-[12px] whitespace-nowrap">{copy.minFollowersPrefix}</span>
            }
            placeholder="0"
            aria-label={copy.minFollowersPlaceholder}
            type="number"
            min={0}
            value={minFollowers}
            onChange={(e) => setMinFollowers(e.target.value)}
          />
          <ToneInput
            leadingIcon={
              <span className="text-[12px] whitespace-nowrap">{copy.maxFollowersPrefix}</span>
            }
            placeholder="0"
            aria-label={copy.maxFollowersPlaceholder}
            type="number"
            min={0}
            value={maxFollowers}
            onChange={(e) => setMaxFollowers(e.target.value)}
          />
          <ToneInput
            leadingIcon={<span className="text-[12px] whitespace-nowrap">{copy.maxAgePrefix}</span>}
            placeholder="30"
            aria-label={copy.maxAgePlaceholder}
            type="number"
            min={0}
            value={maxAgeDays}
            onChange={(e) => setMaxAgeDays(e.target.value)}
          />
          <ToneInput
            leadingIcon={
              <span className="text-[12px] whitespace-nowrap">{copy.minRatioPrefix}</span>
            }
            placeholder="0"
            aria-label={copy.minRatioPlaceholder}
            type="number"
            min={0}
            step="0.5"
            value={minRatio}
            onChange={(e) => setMinRatio(e.target.value)}
          />
          <ToneInput
            wrapperClassName="col-span-2"
            placeholder={copy.countriesPlaceholder}
            aria-label={copy.countriesPlaceholder}
            value={countries}
            onChange={(e) => setCountries(e.target.value)}
          />
          <ToneSelect<BlueVerifiedMode>
            value={blueVerified}
            onValueChange={setBlueVerified}
            ariaLabel={copy.blueLabel}
            options={[
              { value: 'any', label: copy.blueAny },
              { value: 'only', label: copy.blueOnly },
              { value: 'exclude', label: copy.blueExclude },
            ]}
          />
          <div className="flex items-center justify-end gap-1.5">
            <ToneButton type="button" variant="ghost" size="xs" onClick={() => resetForm(true)}>
              {copy.cancelEdit}
            </ToneButton>
            <ToneButton type="submit" variant="primary" size="xs">
              {editingId ? copy.saveEdit : copy.addRule}
            </ToneButton>
          </div>
        </form>
      ) : null}

      {error ? (
        <div role="alert" className="text-[13px] text-[var(--tone-danger-ink)]">
          {error}
        </div>
      ) : null}

      {rules.length > 0 ? (
        <ul className="space-y-1">
          {rules.map((rule) => (
            <li
              key={rule.id}
              className="flex items-center justify-between gap-2 rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-card)] px-2.5 py-1.5 text-[12px]"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <ToneCheckbox
                  checked={rule.enabled}
                  aria-label={rule.name}
                  onCheckedChange={(checked) =>
                    void persist(
                      rules.map((r) => (r.id === rule.id ? { ...r, enabled: checked } : r)),
                    )
                  }
                />
                <span className="truncate text-[var(--tone-ink)]">{rule.name}</span>
                <ToneBadge
                  tone={rule.action === 'fold' ? 'neutral' : 'warning'}
                  size="sm"
                  icon={null}
                >
                  {rule.action === 'fold' ? copy.foldShort : copy.markShort}
                </ToneBadge>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <ToneButton variant="ghost" size="xs" onClick={() => startEdit(rule)}>
                  {copy.edit}
                </ToneButton>
                <ToneButton
                  variant={isArmed(rule.id) ? 'destructive' : 'ghost'}
                  size="xs"
                  onClick={() => {
                    if (!arm(rule.id)) return;
                    resetConfirm();
                    void persist(rules.filter((r) => r.id !== rule.id)).then((ok) => {
                      if (ok && editingId === rule.id) resetForm(true);
                    });
                  }}
                >
                  {isArmed(rule.id) ? copy.confirmRemove : copy.remove}
                </ToneButton>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
