import { useEffect, useState } from 'react';
import {
  getCustomFilterRules,
  saveCustomFilterRules,
  type CustomFilterAction,
  type CustomFilterRule,
  type CustomFilterScope,
} from '../../../src/lib/settings/custom-filter-rules';

export function CustomRulesSection() {
  const [rules, setRules] = useState<CustomFilterRule[]>([]);
  const [name, setName] = useState('');
  const [action, setAction] = useState<CustomFilterAction>('fold');
  const [applyOn, setApplyOn] = useState<CustomFilterScope>('all');
  const [bioContains, setBioContains] = useState('');
  const [countries, setCountries] = useState('');
  const [maxAgeDays, setMaxAgeDays] = useState('');
  const [minRatio, setMinRatio] = useState('');
  const [blueVerified, setBlueVerified] = useState<'any' | 'only' | 'exclude'>('any');

  useEffect(() => {
    void getCustomFilterRules().then(setRules);
  }, []);

  const persist = async (next: CustomFilterRule[]) => {
    const saved = await saveCustomFilterRules(next);
    setRules(saved);
  };

  const onAdd = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const rule: CustomFilterRule = {
      id: `cr_${Date.now().toString(36)}`,
      name: trimmed,
      enabled: true,
      action,
      applyOn,
      ...(bioContains.trim() ? { bioContains: bioContains.trim() } : {}),
      ...(countries.trim()
        ? {
            countries: countries
              .split(/[,，]/)
              .map((s) => s.trim())
              .filter(Boolean),
          }
        : {}),
      ...(maxAgeDays.trim() && Number.isFinite(Number(maxAgeDays))
        ? { maxAccountAgeDays: Math.max(0, Number(maxAgeDays)) }
        : {}),
      ...(minRatio.trim() && Number.isFinite(Number(minRatio))
        ? { minFollowingRatio: Math.max(0, Number(minRatio)) }
        : {}),
      ...(blueVerified !== 'any' ? { blueVerified } : {}),
    };
    await persist([rule, ...rules]);
    setName('');
    setBioContains('');
    setCountries('');
    setMaxAgeDays('');
    setMinRatio('');
    setBlueVerified('any');
  };

  return (
    <section className="space-y-2 border-t border-[var(--tone-border)] pt-3">
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-semibold text-[var(--tone-text)]">自定义过滤规则</span>
        <span className="text-[11px] text-[var(--tone-text-muted)]">{rules.length} 条</span>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <input
          className="col-span-2 h-8 rounded-lg border border-[var(--tone-border)] bg-[var(--tone-surface)] px-2.5 text-[12px] text-[var(--tone-text)]"
          placeholder="规则名称"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <select
          className="h-8 rounded-lg border border-[var(--tone-border)] bg-[var(--tone-surface)] px-2 text-[12px] text-[var(--tone-text)]"
          value={action}
          onChange={(e) => setAction(e.target.value as CustomFilterAction)}
        >
          <option value="fold">温和折叠</option>
          <option value="mark">仅标黄</option>
        </select>
        <select
          className="h-8 rounded-lg border border-[var(--tone-border)] bg-[var(--tone-surface)] px-2 text-[12px] text-[var(--tone-text)]"
          value={applyOn}
          onChange={(e) => setApplyOn(e.target.value as CustomFilterScope)}
        >
          <option value="all">全部页面</option>
          <option value="replies">仅评论区</option>
          <option value="search">仅搜索页</option>
        </select>
        <input
          className="h-8 rounded-lg border border-[var(--tone-border)] bg-[var(--tone-surface)] px-2 text-[12px] text-[var(--tone-text)]"
          placeholder="简介词（逗号分隔）"
          value={bioContains}
          onChange={(e) => setBioContains(e.target.value)}
        />
        <input
          className="h-8 rounded-lg border border-[var(--tone-border)] bg-[var(--tone-surface)] px-2 text-[12px] text-[var(--tone-text)]"
          placeholder="地区（如 India）"
          value={countries}
          onChange={(e) => setCountries(e.target.value)}
        />
        <input
          className="h-8 rounded-lg border border-[var(--tone-border)] bg-[var(--tone-surface)] px-2 text-[12px] text-[var(--tone-text)]"
          placeholder="注册 ≤ 天数"
          type="number"
          min={0}
          value={maxAgeDays}
          onChange={(e) => setMaxAgeDays(e.target.value)}
        />
        <input
          className="h-8 rounded-lg border border-[var(--tone-border)] bg-[var(--tone-surface)] px-2 text-[12px] text-[var(--tone-text)]"
          placeholder="关注比 ≥"
          type="number"
          min={0}
          step="0.5"
          value={minRatio}
          onChange={(e) => setMinRatio(e.target.value)}
        />
        <select
          className="h-8 rounded-lg border border-[var(--tone-border)] bg-[var(--tone-surface)] px-2 text-[12px] text-[var(--tone-text)]"
          value={blueVerified}
          onChange={(e) => setBlueVerified(e.target.value as 'any' | 'only' | 'exclude')}
        >
          <option value="any">蓝V不限</option>
          <option value="only">仅蓝V</option>
          <option value="exclude">仅非蓝V</option>
        </select>
        <button
          type="button"
          className="h-8 rounded-lg bg-[var(--tone-accent)] px-3 text-[12px] font-medium text-white disabled:opacity-50"
          disabled={!name.trim()}
          onClick={() => void onAdd()}
        >
          添加规则
        </button>
      </div>

      {rules.length > 0 && (
        <ul className="space-y-1">
          {rules.map((rule) => (
            <li
              key={rule.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-[var(--tone-border)] px-2.5 py-1.5 text-[12px]"
            >
              <label className="flex min-w-0 flex-1 items-center gap-2">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={(e) =>
                    void persist(
                      rules.map((r) =>
                        r.id === rule.id ? { ...r, enabled: e.target.checked } : r,
                      ),
                    )
                  }
                />
                <span className="truncate text-[var(--tone-text)]">{rule.name}</span>
                <span className="shrink-0 text-[11px] text-[var(--tone-text-muted)]">
                  {rule.action === 'fold' ? '折叠' : '标黄'}
                </span>
              </label>
              <button
                type="button"
                className="shrink-0 text-[11px] text-[var(--tone-text-muted)] hover:text-[var(--tone-danger)]"
                onClick={() => void persist(rules.filter((r) => r.id !== rule.id))}
              >
                删除
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
