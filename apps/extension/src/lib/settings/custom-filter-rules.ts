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

/** 评估单条规则（所有已填条件须同时满足；未配置任何条件时返回 null 防止误伤全站）。 */
export function matchCustomFilterRule(
  rule: CustomFilterRule,
  subject: CustomFilterSubject,
): CustomFilterMatch | null {
  if (!rule.enabled || subject.isExempt) return null;
  if (rule.applyOn === 'replies' && !subject.isReply) return null;
  if (rule.applyOn === 'search' && !subject.isSearch) return null;

  let checkedConditions = 0;
  const reasons: string[] = [];

  if (rule.minFollowers !== undefined) {
    checkedConditions++;
    if (subject.followers === undefined || subject.followers < rule.minFollowers) return null;
    reasons.push(`粉丝≥${rule.minFollowers}`);
  }
  if (rule.maxFollowers !== undefined) {
    checkedConditions++;
    if (subject.followers === undefined || subject.followers > rule.maxFollowers) return null;
    reasons.push(`粉丝≤${rule.maxFollowers}`);
  }
  if (rule.maxAccountAgeDays !== undefined) {
    checkedConditions++;
    if (subject.accountAgeDays === undefined || subject.accountAgeDays > rule.maxAccountAgeDays) {
      return null;
    }
    reasons.push(`注册≤${rule.maxAccountAgeDays}天`);
  }
  if (rule.minFollowingRatio !== undefined) {
    checkedConditions++;
    if (subject.followingCount === undefined || subject.followers === undefined) return null;
    const ratio = subject.followingCount / Math.max(1, subject.followers);
    if (ratio < rule.minFollowingRatio) return null;
    reasons.push(`关注比≥${rule.minFollowingRatio}`);
  }
  if (rule.blueVerified === 'only' || rule.blueVerified === 'exclude') {
    checkedConditions++;
    if (subject.isBlueVerified === undefined) return null;
    if (rule.blueVerified === 'only' && !subject.isBlueVerified) return null;
    if (rule.blueVerified === 'exclude' && subject.isBlueVerified) return null;
    reasons.push(rule.blueVerified === 'only' ? '蓝V' : '非蓝V');
  }
  const bioTerms = splitTerms(rule.bioContains);
  if (bioTerms.length > 0) {
    checkedConditions++;
    const bio = (subject.bio ?? '').toLowerCase();
    const hit = bioTerms.find((t) => bio.includes(t));
    if (!hit) return null;
    reasons.push(`简介含:${hit}`);
  }
  const nameTerms = splitTerms(rule.nameContains);
  if (nameTerms.length > 0) {
    checkedConditions++;
    const text = `${subject.displayName ?? ''} ${subject.handle}`.toLowerCase();
    const hit = nameTerms.find((t) => text.includes(t));
    if (!hit) return null;
    reasons.push(`昵称含:${hit}`);
  }
  if (rule.countries && rule.countries.length > 0) {
    checkedConditions++;
    const country = (subject.country ?? '').trim().toLowerCase();
    if (!country) return null;
    const hit = rule.countries.find((c) => country.includes(c.trim().toLowerCase()));
    if (!hit) return null;
    reasons.push(`地区:${subject.country}`);
  }

  if (checkedConditions === 0) return null;
  return {
    ruleId: rule.id,
    ruleName: rule.name,
    action: rule.action,
    reason: `自定义规则:${rule.name} (${reasons.join(' · ')})`,
  };
}

export function evaluateCustomFilterRules(
  rules: readonly CustomFilterRule[],
  subject: CustomFilterSubject,
): CustomFilterMatch | null {
  for (const rule of rules) {
    const match = matchCustomFilterRule(rule, subject);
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

export function saveCustomFilterRules(rules: readonly CustomFilterRule[]): Promise<CustomFilterRule[]> {
  const normalized = normalizeCustomFilterRules(rules);
  return enqueueStorageWrite(CUSTOM_FILTER_RULES_KEY, async () => {
    await browser.storage.local.set({ [CUSTOM_FILTER_RULES_KEY]: normalized });
    return normalized;
  });
}

export function subscribeCustomFilterRules(
  listener: (rules: CustomFilterRule[]) => void,
): () => void {
  const onChange = (
    changes: Record<string, { newValue?: unknown }>,
    area: string,
  ): void => {
    if (area !== 'local' || !(CUSTOM_FILTER_RULES_KEY in changes)) return;
    listener(normalizeCustomFilterRules(changes[CUSTOM_FILTER_RULES_KEY]?.newValue));
  };
  browser.storage.onChanged.addListener(onChange);
  return () => browser.storage.onChanged.removeListener(onChange);
}
