/**
 * 本地自定义过滤规则（customFilterRulesV1）：
 * - 封闭被动 Schema：零 eval、零正则（纯大小写无关子串匹配，零 ReDoS 风险）。
 * - 动作严格限定 `mark`（标黄 + 写明规则名）或 `fold`（温和折叠，可点击展开），
 *   绝不自动拉黑、绝不计入社区举报票数。
 * - 豁免红线：自己、已关注、个人白名单一票豁免。
 */
import { enqueueStorageWrite } from '../platform/storage-mutex';

export const CUSTOM_FILTER_RULES_KEY = 'customFilterRulesV1';
export const MAX_CUSTOM_FILTER_RULES = 50;

export type CustomFilterAction = 'mark' | 'fold';
export type CustomFilterScope = 'all' | 'replies' | 'search';
export type BlueVerifiedMode = 'any' | 'only' | 'exclude';

export interface CustomFilterRule {
  id: string;
  name: string;
  enabled: boolean;
  action: CustomFilterAction;
  applyOn: CustomFilterScope;
  minFollowers?: number;
  maxFollowers?: number;
  maxAccountAgeDays?: number;
  /** following / max(1, followers) 下限（如 3 表示关注数是粉丝数的 3 倍以上） */
  minFollowingRatio?: number;
  /** 逗号分隔的任意命中词（简介），纯子串匹配 */
  bioContains?: string;
  /** 逗号分隔的任意命中词（昵称 / handle），纯子串匹配 */
  nameContains?: string;
  blueVerified?: BlueVerifiedMode;
  /** 逗号分隔的地区名（需配合本地已缓存属地） */
  countries?: string[];
}

export interface CustomFilterSubject {
  handle: string;
  displayName?: string;
  bio?: string;
  followers?: number;
  followingCount?: number;
  accountAgeDays?: number;
  isBlueVerified?: boolean;
  country?: string;
  isReply?: boolean;
  isSearch?: boolean;
  isExempt?: boolean;
}

export interface CustomFilterMatch {
  ruleId: string;
  ruleName: string;
  action: CustomFilterAction;
  reason: string;
}

/** 预编译后的规则对象：提前拆词、trim、转小写，避免滚动热点路径重复分配。 */
export interface CompiledCustomFilterRule {
  rule: CustomFilterRule;
  bioTerms: string[];
  nameTerms: string[];
  countryTerms: string[];
  hasCondition: boolean;
}

function cleanNum(v: unknown, min = 0, max = 1e12): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  if (v < min || v > max) return undefined;
  return v;
}

function splitTerms(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,，\n]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 20);
}

export function normalizeCustomFilterRule(raw: unknown): CustomFilterRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<CustomFilterRule>;
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 48) : '';
  const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 40) : '';
  if (!id || !name) return null;
  const action: CustomFilterAction = r.action === 'fold' ? 'fold' : 'mark';
  const applyOn: CustomFilterScope =
    r.applyOn === 'replies' || r.applyOn === 'search' ? r.applyOn : 'all';
  const blueVerified: BlueVerifiedMode =
    r.blueVerified === 'only' || r.blueVerified === 'exclude' ? r.blueVerified : 'any';
  const countries = Array.isArray(r.countries)
    ? r.countries
        .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        .map((c) => c.trim().slice(0, 60))
        .slice(0, 20)
    : undefined;

  return {
    id,
    name,
    enabled: r.enabled !== false,
    action,
    applyOn,
    ...(cleanNum(r.minFollowers) !== undefined ? { minFollowers: cleanNum(r.minFollowers) } : {}),
    ...(cleanNum(r.maxFollowers) !== undefined ? { maxFollowers: cleanNum(r.maxFollowers) } : {}),
    ...(cleanNum(r.maxAccountAgeDays, 0, 10000) !== undefined
      ? { maxAccountAgeDays: cleanNum(r.maxAccountAgeDays, 0, 10000) }
      : {}),
    ...(cleanNum(r.minFollowingRatio, 0, 100000) !== undefined
      ? { minFollowingRatio: cleanNum(r.minFollowingRatio, 0, 100000) }
      : {}),
    ...(typeof r.bioContains === 'string' && r.bioContains.trim()
      ? { bioContains: r.bioContains.trim().slice(0, 200) }
      : {}),
    ...(typeof r.nameContains === 'string' && r.nameContains.trim()
      ? { nameContains: r.nameContains.trim().slice(0, 200) }
      : {}),
    ...(blueVerified !== 'any' ? { blueVerified } : {}),
    ...(countries && countries.length > 0 ? { countries } : {}),
  };
}

export function normalizeCustomFilterRules(raw: unknown): CustomFilterRule[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CustomFilterRule[] = [];
  for (const entry of raw) {
    if (out.length >= MAX_CUSTOM_FILTER_RULES) break;
    const rule = normalizeCustomFilterRule(entry);
    if (!rule || seen.has(rule.id)) continue;
    seen.add(rule.id);
    out.push(rule);
  }
  return out;
}

/** 判断规则是否至少配置了一个有效过滤条件（空规则不生效以防误伤全站）。 */
export function ruleHasAnyCondition(rule: CustomFilterRule): boolean {
  if (rule.minFollowers !== undefined) return true;
  if (rule.maxFollowers !== undefined) return true;
  if (rule.maxAccountAgeDays !== undefined) return true;
  if (rule.minFollowingRatio !== undefined) return true;
  if (rule.blueVerified === 'only' || rule.blueVerified === 'exclude') return true;
  if (splitTerms(rule.bioContains).length > 0) return true;
  if (splitTerms(rule.nameContains).length > 0) return true;
  if (
    Array.isArray(rule.countries) &&
    rule.countries.some((c) => typeof c === 'string' && c.trim().length > 0)
  ) {
    return true;
  }
  return false;
}

function compileRule(rule: CustomFilterRule): CompiledCustomFilterRule {
  const bioTerms = splitTerms(rule.bioContains);
  const nameTerms = splitTerms(rule.nameContains);
  const countryTerms = (rule.countries ?? [])
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 20);
  const hasCondition =
    rule.minFollowers !== undefined ||
    rule.maxFollowers !== undefined ||
    rule.maxAccountAgeDays !== undefined ||
    rule.minFollowingRatio !== undefined ||
    rule.blueVerified === 'only' ||
    rule.blueVerified === 'exclude' ||
    bioTerms.length > 0 ||
    nameTerms.length > 0 ||
    countryTerms.length > 0;
  return { rule, bioTerms, nameTerms, countryTerms, hasCondition };
}

/** 预编译规则列表，供内容脚本滚动过滤热点路径复用。 */
export function precompileCustomFilterRules(
  rules: readonly CustomFilterRule[],
): CompiledCustomFilterRule[] {
  return rules.map(compileRule);
}

/** 评估单条预编译规则（所有已填条件须同时满足；未配置任何条件时返回 null）。 */
export function matchCompiledCustomFilterRule(
  compiled: CompiledCustomFilterRule,
  subject: CustomFilterSubject,
  lang: 'zh' | 'en' = 'zh',
): CustomFilterMatch | null {
  const { rule, bioTerms, nameTerms, countryTerms, hasCondition } = compiled;
  if (!rule.enabled || !hasCondition || subject.isExempt) return null;
  if (rule.applyOn === 'replies' && !subject.isReply) return null;
  if (rule.applyOn === 'search' && !subject.isSearch) return null;

  const zh = lang !== 'en';
  const reasons: string[] = [];

  if (rule.minFollowers !== undefined) {
    if (subject.followers === undefined || subject.followers < rule.minFollowers) return null;
    reasons.push(zh ? `粉丝≥${rule.minFollowers}` : `followers≥${rule.minFollowers}`);
  }
  if (rule.maxFollowers !== undefined) {
    if (subject.followers === undefined || subject.followers > rule.maxFollowers) return null;
    reasons.push(zh ? `粉丝≤${rule.maxFollowers}` : `followers≤${rule.maxFollowers}`);
  }
  if (rule.maxAccountAgeDays !== undefined) {
    if (subject.accountAgeDays === undefined || subject.accountAgeDays > rule.maxAccountAgeDays) {
      return null;
    }
    reasons.push(zh ? `注册≤${rule.maxAccountAgeDays}天` : `age≤${rule.maxAccountAgeDays}d`);
  }
  if (rule.minFollowingRatio !== undefined) {
    if (subject.followingCount === undefined || subject.followers === undefined) return null;
    const ratio = subject.followingCount / Math.max(1, subject.followers);
    if (ratio < rule.minFollowingRatio) return null;
    reasons.push(zh ? `关注比≥${rule.minFollowingRatio}` : `ratio≥${rule.minFollowingRatio}`);
  }
  if (rule.blueVerified === 'only' || rule.blueVerified === 'exclude') {
    if (subject.isBlueVerified === undefined) return null;
    if (rule.blueVerified === 'only' && !subject.isBlueVerified) return null;
    if (rule.blueVerified === 'exclude' && subject.isBlueVerified) return null;
    reasons.push(
      rule.blueVerified === 'only' ? (zh ? '蓝V' : 'verified') : zh ? '非蓝V' : 'unverified',
    );
  }
  if (bioTerms.length > 0) {
    const bio = (subject.bio ?? '').toLowerCase();
    const hit = bioTerms.find((t) => bio.includes(t));
    if (!hit) return null;
    reasons.push(zh ? `简介含:${hit}` : `bio:${hit}`);
  }
  if (nameTerms.length > 0) {
    const text = `${subject.displayName ?? ''} ${subject.handle}`.toLowerCase();
    const hit = nameTerms.find((t) => text.includes(t));
    if (!hit) return null;
    reasons.push(zh ? `昵称含:${hit}` : `name:${hit}`);
  }
  if (countryTerms.length > 0) {
    const country = (subject.country ?? '').trim().toLowerCase();
    if (!country) return null;
    const hit = countryTerms.find((c) => country.includes(c));
    if (!hit) return null;
    reasons.push(zh ? `地区:${subject.country}` : `origin:${subject.country}`);
  }

  if (reasons.length === 0) return null;
  return {
    ruleId: rule.id,
    ruleName: rule.name,
    action: rule.action,
    reason: zh
      ? `自定义规则:${rule.name} (${reasons.join(' · ')})`
      : `Rule:${rule.name} (${reasons.join(' · ')})`,
  };
}

/** 评估预编译规则列表，返回首条命中结果。 */
export function evaluateCompiledCustomFilterRules(
  compiledRules: readonly CompiledCustomFilterRule[],
  subject: CustomFilterSubject,
  lang: 'zh' | 'en' = 'zh',
): CustomFilterMatch | null {
  for (const compiled of compiledRules) {
    const match = matchCompiledCustomFilterRule(compiled, subject, lang);
    if (match) return match;
  }
  return null;
}

/** 评估单条规则（所有已填条件须同时满足；未配置任何条件时返回 null 防止误伤全站）。 */
export function matchCustomFilterRule(
  rule: CustomFilterRule,
  subject: CustomFilterSubject,
  lang: 'zh' | 'en' = 'zh',
): CustomFilterMatch | null {
  return matchCompiledCustomFilterRule(compileRule(rule), subject, lang);
}

export function evaluateCustomFilterRules(
  rules: readonly CustomFilterRule[],
  subject: CustomFilterSubject,
  lang: 'zh' | 'en' = 'zh',
): CustomFilterMatch | null {
  for (const rule of rules) {
    const match = matchCustomFilterRule(rule, subject, lang);
    if (match) return match;
  }
  return null;
}

export async function getCustomFilterRules(): Promise<CustomFilterRule[]> {
  try {
    const data = await browser.storage.local.get(CUSTOM_FILTER_RULES_KEY);
    return normalizeCustomFilterRules(data[CUSTOM_FILTER_RULES_KEY]);
  } catch {
    return [];
  }
}

export function saveCustomFilterRules(
  rules: readonly CustomFilterRule[],
): Promise<CustomFilterRule[]> {
  const normalized = normalizeCustomFilterRules(rules);
  return enqueueStorageWrite(async () => {
    await browser.storage.local.set({ [CUSTOM_FILTER_RULES_KEY]: normalized });
    return normalized;
  });
}

export function subscribeCustomFilterRules(
  listener: (rules: CustomFilterRule[]) => void,
): () => void {
  const onChange = (changes: Record<string, { newValue?: unknown }>, area: string): void => {
    if (area !== 'local' || !(CUSTOM_FILTER_RULES_KEY in changes)) return;
    listener(normalizeCustomFilterRules(changes[CUSTOM_FILTER_RULES_KEY]?.newValue));
  };
  browser.storage.onChanged.addListener(onChange);
  return () => browser.storage.onChanged.removeListener(onChange);
}
