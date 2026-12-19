/**
 * 社区主题规则包（Filter Pack）与一键关注清单（Starter Pack）封闭被动 Schema 与安全校验器。
 *
 * 工程与安全红线（见 docs/internal/24-社区规则包与一键关注清单订阅方案.md）：
 * 1. 零新增浏览器权限、封闭被动声明式 Schema：绝不允许任意代码、脚本、表达式字符串或未知扩展字段；
 * 2. 第三方包严禁自动拉黑、严禁进入社区共识计票、严禁自动关注：Schema 结构上彻底禁止相关字段与动作；
 * 3. ReDoS 纵深静态门禁：限制正则条数与长度，拦截反向引用、环视、嵌套量词、重叠分支量词、多项式通配链与超大重复次数；
 * 4. Starter Pack 必须显式携带「免费公益策展、不卖推荐」公开声明，头像仅限 pbs.twimg.com，推荐理由必填。
 */
import type { ParseResult } from './validate';

export const PACK_SCHEMA_VERSION = 1 as const;

export const MAX_FILTER_RULES = 500;
export const MAX_FILTER_REGEX_RULES = 30;
export const MAX_REGEX_LENGTH = 120;
export const MAX_REGEX_REPEAT = 64;
export const MAX_EXEMPT_HANDLES = 200;
export const MAX_BLOCKED_HANDLES = 500;
export const MIN_STARTER_ENTRIES = 5;
export const MAX_STARTER_ENTRIES = 50;
export const MAX_WHEN_DEPTH = 4;
export const MAX_WHEN_LEAVES = 16;
export const MAX_TERMS_PER_RULE = 6;
export const MAX_CONTAINS_ANY_ITEMS = 40;
export const MAX_TAGS_PER_ENTRY = 6;
export const MAX_PACK_INDEX_ITEMS = 200;

export type CommunityPackKind = 'filter' | 'starter';
export type FilterPackAction = 'fold' | 'mark';
export type FilterMatchField = 'text' | 'bio' | 'display_name' | 'handle';
export type FilterNormalizeMode = 'strict' | 'exact';

export const FILTER_PACK_CATEGORIES = [
  'traffic_impersonation',
  'crypto_spam',
  'marketing',
  'engagement_farming',
  'ai_slop',
  'spoiler',
  'topic_mute',
  'other',
] as const;
export type FilterPackCategory = (typeof FILTER_PACK_CATEGORIES)[number];

export const STARTER_PACK_CATEGORIES = [
  'ai_indie_dev',
  'open_source',
  'design_product',
  'tech_engineering',
  'science_research',
  'indie_writing',
  'other',
] as const;
export type StarterPackCategory = (typeof STARTER_PACK_CATEGORIES)[number];

export interface LocalizedText {
  zh: string;
  en?: string;
}

export interface PackMaintainer {
  name: string;
  handle?: string;
  url?: string;
}

export interface SafeRegexSpec {
  pattern: string;
  flags?: 'i' | 'u' | 'iu' | 'ui';
}

export type FilterWhenStringField = 'text' | 'bio' | 'display_name' | 'handle';
export type FilterWhenStringOp =
  | 'contains'
  | 'contains_any'
  | 'not_contains'
  | 'starts_with'
  | 'eq'
  | 'regex';
export type FilterWhenNumberField =
  | 'text_length'
  | 'bio_length'
  | 'views'
  | 'likes'
  | 'replies'
  | 'retweets'
  | 'author.followers'
  | 'author.following'
  | 'author.tweets'
  | 'author.following_ratio'
  | 'author.account_age_days';
export type FilterWhenNumberOp = 'lt' | 'lte' | 'gt' | 'gte' | 'eq';
export type FilterWhenBooleanField =
  | 'is_reply'
  | 'is_repost'
  | 'is_quote'
  | 'sensitive'
  | 'author.verified'
  | 'author.default_avatar';
export type FilterWhenEnumField = 'context' | 'lang' | 'media' | 'author.based_in';
export type FilterWhenHostField = 'link_hosts';

export type FilterWhenLeaf =
  | {
      field: FilterWhenStringField;
      op: 'contains' | 'not_contains' | 'starts_with' | 'eq';
      value: string;
    }
  | {
      field: FilterWhenStringField;
      op: 'contains_any';
      value: string[];
    }
  | {
      field: FilterWhenStringField;
      op: 'regex';
      value: string;
      flags?: 'i' | 'u' | 'iu' | 'ui';
    }
  | {
      field: FilterWhenHostField;
      op: 'contains_any' | 'eq_any';
      value: string[];
    }
  | {
      field: FilterWhenEnumField;
      op: 'in' | 'not_in';
      value: string[];
    }
  | {
      field: FilterWhenBooleanField;
      op: 'eq';
      value: boolean;
    }
  | {
      field: FilterWhenNumberField;
      op: FilterWhenNumberOp;
      value: number;
    };

export type FilterWhenNode =
  | { all: FilterWhenNode[] }
  | { any: FilterWhenNode[] }
  | { not: FilterWhenNode }
  | FilterWhenLeaf;

export interface FilterPackRule {
  id: string;
  name: LocalizedText;
  action?: FilterPackAction;
  fields?: FilterMatchField[];
  normalize?: FilterNormalizeMode;
  phrase?: string;
  terms?: string[];
  max_gap?: number;
  regex?: SafeRegexSpec;
  when?: FilterWhenNode;
}

export interface CommunityFilterPack {
  schema_version: typeof PACK_SCHEMA_VERSION;
  kind: 'filter';
  id: string;
  version: string;
  name: LocalizedText;
  description: LocalizedText;
  category: FilterPackCategory;
  maintainer: PackMaintainer;
  license: string;
  default_action: FilterPackAction;
  apply_to_following: boolean;
  expires_at?: string | null;
  suggested_ttl_days?: number;
  update_interval_hours: number;
  exempt_handles?: string[];
  blocked_handles?: string[];
  rules: FilterPackRule[];
}

export interface StarterPackPledge {
  free_curation: true;
  no_paid_placement: true;
  statement: string;
}

export interface StarterPackEntry {
  handle: string;
  name?: string;
  avatar_url?: string;
  x_user_id?: string;
  note: string;
  tags?: string[];
}

export interface CommunityStarterPack {
  schema_version: typeof PACK_SCHEMA_VERSION;
  kind: 'starter';
  id: string;
  version: string;
  name: LocalizedText;
  description: LocalizedText;
  category: StarterPackCategory;
  maintainer: PackMaintainer;
  license: string;
  pledge: StarterPackPledge;
  x_list_url?: string;
  entries: StarterPackEntry[];
}

export type CommunityPack = CommunityFilterPack | CommunityStarterPack;

export interface PacksIndexItem {
  id: string;
  kind: CommunityPackKind;
  version: string;
  path: string;
  sha256: string;
  name: LocalizedText;
  description: LocalizedText;
  category: FilterPackCategory | StarterPackCategory;
  maintainer: PackMaintainer;
  license: string;
  item_count: number;
  default_action?: FilterPackAction;
  official: boolean;
}

export interface PacksIndex {
  schema_version: typeof PACK_SCHEMA_VERSION;
  generated_at: string;
  packs: PacksIndexItem[];
}

const PACK_ID_RE = /^[a-z][a-z0-9_-]{1,63}$/;
const PACK_VERSION_RE = /^(?:\d{4}\.\d{2}\.\d{2}\.\d{1,4}|\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,16})?)$/;
const RULE_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;
const USER_ID_RE = /^\d{1,20}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const PACK_PATH_RE = /^(?:filters|starters)\/[a-z0-9][a-z0-9_-]{1,63}\.json$/;
const X_LIST_URL_RE = /^https:\/\/(?:x|twitter)\.com\/i\/lists\/\d{1,25}$/;
const HOSTNAME_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const AVATAR_PREFIX = 'https://pbs.twimg.com/profile_images/';

const ALLOWED_FLAGS = new Set(['i', 'u', 'iu', 'ui']);
const FILTER_CATEGORY_SET = new Set<string>(FILTER_PACK_CATEGORIES);
const STARTER_CATEGORY_SET = new Set<string>(STARTER_PACK_CATEGORIES);
const MATCH_FIELD_SET = new Set<string>(['text', 'bio', 'display_name', 'handle']);
const CONTEXT_ENUM_SET = new Set(['timeline', 'reply', 'search', 'profile']);
const MEDIA_ENUM_SET = new Set(['none', 'photo', 'video', 'gif', 'card']);
const STRING_FIELDS = new Set<string>(['text', 'bio', 'display_name', 'handle']);
const NUMBER_FIELDS = new Set<string>([
  'text_length',
  'bio_length',
  'views',
  'likes',
  'replies',
  'retweets',
  'author.followers',
  'author.following',
  'author.tweets',
  'author.following_ratio',
  'author.account_age_days',
]);
const BOOLEAN_FIELDS = new Set<string>([
  'is_reply',
  'is_repost',
  'is_quote',
  'sensitive',
  'author.verified',
  'author.default_avatar',
]);
const ENUM_FIELDS = new Set<string>(['context', 'lang', 'media', 'author.based_in']);
const NUMBER_OPS = new Set<string>(['lt', 'lte', 'gt', 'gte', 'eq']);
const STRING_SCALAR_OPS = new Set<string>(['contains', 'not_contains', 'starts_with', 'eq']);

/** 明确拦截代码/脚本执行与权限逃逸字段（CWS Blue Argon + 零新增权限红线） */
const FORBIDDEN_EXECUTABLE_KEYS = new Set([
  'script',
  'scripts',
  'code',
  'eval',
  'function',
  'fn',
  'expr',
  'expression',
  'handler',
  'js',
  'wasm',
  'permissions',
  'host_permissions',
  'optional_host_permissions',
  'remote_code',
]);

/** 明确拦截自动拉黑、自动关注与共识计票/样本上报越权字段 */
const FORBIDDEN_PRIVILEGED_KEYS = new Set([
  'auto_block',
  'autoBlock',
  'auto_follow',
  'autoFollow',
  'community_vote',
  'communityVote',
  'report_to_community',
  'reportToCommunity',
  'uplink',
  'rule_hit_uplink',
  'train_sample',
  'training_sample',
  'kill_switch',
]);

const PROTO_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const FILTER_ROOT_KEYS = new Set([
  'schema_version',
  'kind',
  'id',
  'version',
  'name',
  'description',
  'category',
  'maintainer',
  'license',
  'default_action',
  'apply_to_following',
  'expires_at',
  'suggested_ttl_days',
  'update_interval_hours',
  'exempt_handles',
  'blocked_handles',
  'rules',
]);

const STARTER_ROOT_KEYS = new Set([
  'schema_version',
  'kind',
  'id',
  'version',
  'name',
  'description',
  'category',
  'maintainer',
  'license',
  'pledge',
  'x_list_url',
  'entries',
]);

const FILTER_RULE_KEYS = new Set([
  'id',
  'name',
  'action',
  'fields',
  'normalize',
  'phrase',
  'terms',
  'max_gap',
  'regex',
  'when',
]);

const STARTER_ENTRY_KEYS = new Set(['handle', 'name', 'avatar_url', 'x_user_id', 'note', 'tags']);
const MAINTAINER_KEYS = new Set(['name', 'handle', 'url']);
const PLEDGE_KEYS = new Set(['free_curation', 'no_paid_placement', 'statement']);
const INDEX_ROOT_KEYS = new Set(['schema_version', 'generated_at', 'packs']);
const INDEX_ITEM_KEYS = new Set([
  'id',
  'kind',
  'version',
  'path',
  'sha256',
  'name',
  'description',
  'category',
  'maintainer',
  'license',
  'item_count',
  'default_action',
  'official',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function checkAllowedKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
): string | null {
  for (const key of Object.keys(obj)) {
    if (PROTO_POLLUTION_KEYS.has(key)) return `forbidden_prototype_key:${key}`;
    if (FORBIDDEN_EXECUTABLE_KEYS.has(key)) return `forbidden_executable_field:${key}`;
    if (FORBIDDEN_PRIVILEGED_KEYS.has(key)) return `forbidden_privileged_field:${key}`;
    if (!allowed.has(key)) return `unknown_field:${key}`;
  }
  return null;
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && Number.isFinite(Date.parse(value));
}

function isSafeHttpsUrl(value: unknown, maxLength = 240): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) return false;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (!parsed.hostname || parsed.hostname === 'localhost' || /^[\d.]+$/.test(parsed.hostname)) {
    return false;
  }
  return true;
}

const LOCALIZED_TEXT_KEYS = new Set(['zh', 'en']);
const REGEX_SPEC_KEYS = new Set(['pattern', 'flags']);

function parseLocalizedText(
  raw: unknown,
  field: string,
  maxLength: number,
): ParseResult<LocalizedText> {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || trimmed.length > maxLength) {
      return { ok: false, error: `invalid_${field}` };
    }
    return { ok: true, value: { zh: trimmed } };
  }
  if (!isPlainObject(raw)) return { ok: false, error: `invalid_${field}` };
  const keyErr = checkAllowedKeys(raw, LOCALIZED_TEXT_KEYS);
  if (keyErr) return { ok: false, error: keyErr };
  if (typeof raw.zh !== 'string') return { ok: false, error: `invalid_${field}` };
  const zh = raw.zh.trim();
  if (zh.length === 0 || zh.length > maxLength) return { ok: false, error: `invalid_${field}` };
  if (raw.en !== undefined) {
    if (typeof raw.en !== 'string') return { ok: false, error: `invalid_${field}` };
    const en = raw.en.trim();
    if (en.length === 0 || en.length > maxLength) return { ok: false, error: `invalid_${field}` };
    return { ok: true, value: { zh, en } };
  }
  return { ok: true, value: { zh } };
}

function parseMaintainer(raw: unknown): ParseResult<PackMaintainer> {
  if (!isPlainObject(raw)) return { ok: false, error: 'invalid_maintainer' };
  const keyErr = checkAllowedKeys(raw, MAINTAINER_KEYS);
  if (keyErr) return { ok: false, error: keyErr };
  if (typeof raw.name !== 'string') return { ok: false, error: 'invalid_maintainer_name' };
  const name = raw.name.trim();
  if (name.length === 0 || name.length > 48) return { ok: false, error: 'invalid_maintainer_name' };
  let handle: string | undefined;
  if (raw.handle !== undefined) {
    if (typeof raw.handle !== 'string' || !HANDLE_RE.test(raw.handle)) {
      return { ok: false, error: 'invalid_maintainer_handle' };
    }
    handle = raw.handle.toLowerCase();
  }
  let url: string | undefined;
  if (raw.url !== undefined) {
    if (!isSafeHttpsUrl(raw.url)) return { ok: false, error: 'invalid_maintainer_url' };
    url = raw.url;
  }
  return {
    ok: true,
    value: {
      name,
      ...(handle ? { handle } : {}),
      ...(url ? { url } : {}),
    },
  };
}

function parseLicense(raw: unknown): ParseResult<string> {
  if (typeof raw !== 'string') return { ok: false, error: 'invalid_license' };
  const license = raw.trim();
  if (!/^[A-Za-z0-9.+-]{2,32}$/.test(license)) return { ok: false, error: 'invalid_license' };
  return { ok: true, value: license };
}

function parseHandleList(
  raw: unknown,
  field: string,
  maxItems: number,
): ParseResult<string[] | undefined> {
  if (raw === undefined) return { ok: true, value: undefined };
  if (!Array.isArray(raw) || raw.length > maxItems) {
    return { ok: false, error: `invalid_${field}` };
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !HANDLE_RE.test(item)) {
      return { ok: false, error: `invalid_${field}_item` };
    }
    const lower = item.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      out.push(lower);
    }
  }
  return { ok: true, value: out };
}

interface QuantifierToken {
  end: number;
  unbounded: boolean;
  max: number;
  min: number;
}

/** 读取位于 index 处的量词（* / + / ? / {m} / {m,} / {m,n}），可选懒惰后缀 ? */
function readQuantifier(pattern: string, index: number): QuantifierToken | 'excessive' | null {
  const ch = pattern[index];
  if (ch === '*') {
    const end = pattern[index + 1] === '?' ? index + 2 : index + 1;
    return { end, unbounded: true, min: 0, max: Number.POSITIVE_INFINITY };
  }
  if (ch === '+') {
    const end = pattern[index + 1] === '?' ? index + 2 : index + 1;
    return { end, unbounded: true, min: 1, max: Number.POSITIVE_INFINITY };
  }
  if (ch === '?') {
    const end = pattern[index + 1] === '?' ? index + 2 : index + 1;
    return { end, unbounded: false, min: 0, max: 1 };
  }
  if (ch === '{') {
    const match = /^\{(\d{1,6})(?:,(\d{0,6}))?\}/.exec(pattern.slice(index));
    if (!match) return null;
    const min = Number(match[1]);
    const hasComma = match[2] !== undefined;
    const max = !hasComma ? min : match[2] === '' ? Number.POSITIVE_INFINITY : Number(match[2]);
    if (
      !Number.isFinite(min) ||
      min > MAX_REGEX_REPEAT ||
      (Number.isFinite(max) && (max > MAX_REGEX_REPEAT || max < min))
    ) {
      return 'excessive';
    }
    const rawEnd = index + match[0].length;
    const end = pattern[rawEnd] === '?' ? rawEnd + 1 : rawEnd;
    return { end, unbounded: !Number.isFinite(max), min, max };
  }
  return null;
}

function splitTopLevelBranches(body: string): string[] {
  const branches: string[] = [];
  let depth = 0;
  let inClass = false;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (ch === '\\') {
      i++;
      continue;
    }
    if (inClass) {
      if (ch === ']') inClass = false;
      continue;
    }
    if (ch === '[') {
      inClass = true;
      continue;
    }
    if (ch === '(') {
      depth++;
      continue;
    }
    if (ch === ')') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (ch === '|' && depth === 0) {
      branches.push(body.slice(start, i));
      start = i + 1;
    }
  }
  branches.push(body.slice(start));
  return branches;
}

const BROAD_WILDCARD_BRANCH = new Set(['.', '\\w', '\\W', '\\d', '\\D', '\\s', '\\S', '[\\s\\S]']);

function stripWrappingGroups(expr: string): string {
  let current = expr;
  for (;;) {
    if (!current.startsWith('(') || !current.endsWith(')')) return current;
    let depth = 0;
    let inClass = false;
    let wrapsAll = true;
    for (let i = 0; i < current.length; i++) {
      const ch = current[i]!;
      if (ch === '\\') {
        i++;
        continue;
      }
      if (inClass) {
        if (ch === ']') inClass = false;
        continue;
      }
      if (ch === '[') {
        inClass = true;
        continue;
      }
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0 && i < current.length - 1) {
          wrapsAll = false;
          break;
        }
      }
    }
    if (!wrapsAll) return current;
    if (current.startsWith('(?:')) current = current.slice(3, -1);
    else if (current.startsWith('(?<')) {
      const close = current.indexOf('>', 3);
      if (close === -1) return current;
      current = current.slice(close + 1, -1);
    } else {
      current = current.slice(1, -1);
    }
  }
}

interface BranchCharInfo {
  broad: boolean;
  chars: Set<string>;
}

/** 保守估算分支首字符集合：用于拦截 (a|[ab])+、(a|A)+/i、(a|\p{L})+ 等重叠交替 ReDoS。 */
function analyzeLeadingChars(rawBranch: string, caseInsensitive: boolean): BranchCharInfo {
  const branch = stripWrappingGroups(rawBranch);
  const chars = new Set<string>();
  const addChar = (ch: string): void => {
    chars.add(caseInsensitive ? ch.toLowerCase() : ch);
  };
  if (!branch) return { broad: true, chars };
  if (branch.includes('|') && splitTopLevelBranches(branch).length > 1) {
    return { broad: true, chars };
  }
  const ch = branch[0]!;
  if (ch === '.' || ch === '(') {
    return { broad: true, chars };
  }
  if (ch === '\\') {
    const next = branch[1];
    if (!next) return { broad: true, chars };
    if (
      next === 'w' ||
      next === 'W' ||
      next === 'd' ||
      next === 'D' ||
      next === 's' ||
      next === 'S' ||
      next === 'p' ||
      next === 'P'
    ) {
      return { broad: true, chars };
    }
    addChar(next);
    return { broad: false, chars };
  }
  if (ch === '[') {
    if (branch[1] === '^') return { broad: true, chars };
    let i = 1;
    while (i < branch.length && branch[i] !== ']') {
      const c = branch[i]!;
      if (c === '\\') {
        const next = branch[i + 1];
        if (
          !next ||
          next === 'w' ||
          next === 'W' ||
          next === 'd' ||
          next === 'D' ||
          next === 's' ||
          next === 'S' ||
          next === 'p' ||
          next === 'P'
        ) {
          return { broad: true, chars };
        }
        addChar(next);
        i += 2;
        continue;
      }
      if (branch[i + 1] === '-' && branch[i + 2] && branch[i + 2] !== ']') {
        const start = c.charCodeAt(0);
        const end = branch[i + 2]!.charCodeAt(0);
        if (end < start || end - start > 128) return { broad: true, chars };
        for (let code = start; code <= end; code++) {
          addChar(String.fromCharCode(code));
        }
        i += 3;
        continue;
      }
      addChar(c);
      i++;
    }
    return { broad: false, chars };
  }
  addChar(ch);
  return { broad: false, chars };
}

function leadingCharsOverlap(a: BranchCharInfo, b: BranchCharInfo): boolean {
  if (a.broad || b.broad) return true;
  for (const ch of a.chars) {
    if (b.chars.has(ch)) return true;
  }
  return false;
}

function hasOverlappingAlternation(body: string, flags?: string): boolean {
  const caseInsensitive = Boolean(flags?.includes('i'));
  const branches = splitTopLevelBranches(body);
  if (branches.length < 2) return false;
  for (const branch of branches) {
    if (branch.length === 0) return true;
  }
  const normalized = branches.map((b) => {
    const unwrapped = stripWrappingGroups(b);
    return caseInsensitive ? unwrapped.toLowerCase() : unwrapped;
  });
  const infos = branches.map((b) => analyzeLeadingChars(b, caseInsensitive));
  for (let i = 0; i < branches.length; i++) {
    const a = normalized[i]!;
    const rawA = branches[i]!;
    for (let j = i + 1; j < branches.length; j++) {
      const b = normalized[j]!;
      const rawB = branches[j]!;
      if (a === b) return true;
      if (BROAD_WILDCARD_BRANCH.has(rawA) || BROAD_WILDCARD_BRANCH.has(rawB)) return true;
      if (a.startsWith(b) || b.startsWith(a) || a.endsWith(b) || b.endsWith(a)) {
        return true;
      }
      if (leadingCharsOverlap(infos[i]!, infos[j]!)) {
        return true;
      }
    }
  }
  return false;
}

function tokenIsBroadAtom(atom: string): boolean {
  if (
    atom === '.' ||
    atom === '\\w' ||
    atom === '\\d' ||
    atom === '\\s' ||
    atom === '\\S' ||
    atom === '\\W' ||
    atom === '\\D' ||
    atom === '\\p' ||
    atom === '\\P'
  ) {
    return true;
  }
  if (atom.startsWith('[') && atom.endsWith(']')) return true;
  return false;
}

/**
 * 零依赖 RE2 线性子集静态守卫（ReDoS 门禁）：
 * 拒绝任何可能导致指数级或多项式级灾难性回溯的正则特性。
 */
export function checkSafeRegex(pattern: string, flags?: string): ParseResult<SafeRegexSpec> {
  if (typeof pattern !== 'string' || pattern.length === 0) {
    return { ok: false, error: 'regex_empty' };
  }
  if (pattern.length > MAX_REGEX_LENGTH) {
    return { ok: false, error: 'regex_too_long' };
  }
  if (flags !== undefined && (typeof flags !== 'string' || !ALLOWED_FLAGS.has(flags))) {
    return { ok: false, error: 'invalid_regex_flags' };
  }

  // 先确保是合法 JS 正则语法
  try {
    void new RegExp(pattern, flags ?? '');
  } catch {
    return { ok: false, error: 'invalid_regex_syntax' };
  }

  interface GroupFrame {
    bodyStart: number;
    hasQuantifier: boolean;
    hasRepeatOverOne: boolean;
    hasAlternation: boolean;
    hasUnboundedBroad: boolean;
  }

  const stack: GroupFrame[] = [];
  let inClass = false;
  let lastAtom = '';
  let lastWasQuantified = false;
  let lastWasUnboundedBroad = false;
  let totalUnboundedWildcards = 0;

  /** 收敛字符类 / 转义 / 普通原子 / 分组四处共享的量词消费与 ReDoS 检查逻辑。 */
  const consumeQuantifier = (
    startIndex: number,
    isBroadUnbounded: (q: QuantifierToken) => boolean,
  ):
    | { handled: false }
    | { handled: true; nextIndex: number }
    | { handled: 'error'; error: string } => {
    const q = readQuantifier(pattern, startIndex);
    if (q === 'excessive') {
      return { handled: 'error', error: 'unsafe_regex_excessive_quantifier' };
    }
    if (!q) {
      return { handled: false };
    }
    const broadUnbounded = isBroadUnbounded(q);
    if (broadUnbounded && lastWasUnboundedBroad) {
      return { handled: 'error', error: 'unsafe_regex_polynomial_backtracking' };
    }
    if (broadUnbounded) {
      totalUnboundedWildcards++;
      if (totalUnboundedWildcards >= 2) {
        return { handled: 'error', error: 'unsafe_regex_polynomial_backtracking' };
      }
    }
    for (const frame of stack) {
      frame.hasQuantifier = true;
      if (q.max > 1) frame.hasRepeatOverOne = true;
      if (broadUnbounded) frame.hasUnboundedBroad = true;
    }
    lastWasQuantified = true;
    lastWasUnboundedBroad = broadUnbounded;
    if (q.end < pattern.length && readQuantifier(pattern, q.end) !== null) {
      return { handled: 'error', error: 'unsafe_regex_nested_quantifier' };
    }
    return { handled: true, nextIndex: q.end };
  };

  for (let i = 0; i < pattern.length;) {
    const ch = pattern[i]!;

    if (inClass) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === ']') {
        inClass = false;
        const consumed = consumeQuantifier(i + 1, (q) => q.unbounded);
        if (consumed.handled === 'error') return { ok: false, error: consumed.error };
        if (consumed.handled) {
          i = consumed.nextIndex;
          continue;
        }
        lastWasQuantified = false;
        lastWasUnboundedBroad = false;
        i++;
        continue;
      }
      i++;
      continue;
    }

    if (ch === '\\') {
      const next = pattern[i + 1];
      if (!next) return { ok: false, error: 'invalid_regex_syntax' };
      // 反向引用：\1-\9 或 \k<name>
      if ((next >= '1' && next <= '9') || next === 'k') {
        return { ok: false, error: 'unsafe_regex_backreference' };
      }
      lastAtom = `\\${next}`;
      let afterEscape = i + 2;
      // 跳过 \p{...} / \P{...} 属性名体，避免把花括号误读为量词
      if ((next === 'p' || next === 'P') && pattern[afterEscape] === '{') {
        const closeBrace = pattern.indexOf('}', afterEscape + 1);
        if (closeBrace !== -1) afterEscape = closeBrace + 1;
      }
      const consumed = consumeQuantifier(
        afterEscape,
        (q) => q.unbounded && tokenIsBroadAtom(lastAtom),
      );
      if (consumed.handled === 'error') return { ok: false, error: consumed.error };
      if (consumed.handled) {
        i = consumed.nextIndex;
        continue;
      }
      lastWasQuantified = false;
      lastWasUnboundedBroad = false;
      i = afterEscape;
      continue;
    }

    if (ch === '[') {
      inClass = true;
      lastAtom = '[...]';
      i++;
      continue;
    }

    if (ch === '(') {
      let bodyStart = i + 1;
      if (pattern[i + 1] === '?') {
        const marker = pattern[i + 2];
        // 拦截所有环视 (?=...) (?!...) (?<=...) (?<!...)
        if (marker === '=' || marker === '!') {
          return { ok: false, error: 'unsafe_regex_lookaround' };
        }
        if (marker === '<' && (pattern[i + 3] === '=' || pattern[i + 3] === '!')) {
          return { ok: false, error: 'unsafe_regex_lookaround' };
        }
        if (marker === ':') {
          bodyStart = i + 3;
        } else if (marker === '<') {
          const closeAngle = pattern.indexOf('>', i + 3);
          if (closeAngle !== -1) bodyStart = closeAngle + 1;
        }
      }
      stack.push({
        bodyStart,
        hasQuantifier: false,
        hasRepeatOverOne: false,
        hasAlternation: false,
        hasUnboundedBroad: false,
      });
      lastWasQuantified = false;
      i = bodyStart;
      continue;
    }

    if (ch === '|') {
      const top = stack[stack.length - 1];
      if (top) top.hasAlternation = true;
      lastWasQuantified = false;
      lastWasUnboundedBroad = false;
      i++;
      continue;
    }

    if (ch === ')') {
      const frame = stack.pop();
      if (!frame) return { ok: false, error: 'invalid_regex_syntax' };
      const body = pattern.slice(frame.bodyStart, i);
      const q = readQuantifier(pattern, i + 1);
      if (q === 'excessive') return { ok: false, error: 'unsafe_regex_excessive_quantifier' };
      if (q) {
        if (body.length === 0) {
          return { ok: false, error: 'unsafe_regex_empty_repetition' };
        }
        // 核心 ReDoS 门禁：组内已有量词（特别是重复次数 > 1 或任意星高）而外层再次重复 > 1
        if (q.max > 1 && (frame.hasRepeatOverOne || (frame.hasQuantifier && q.unbounded))) {
          return { ok: false, error: 'unsafe_regex_nested_quantifier' };
        }
        // 核心 ReDoS 门禁：可重复分组内存在重叠或空分支选择（如 (a|aa)+、(a|[ab])+、(a|A)+/i）
        if (q.max > 1 && frame.hasAlternation && hasOverlappingAlternation(body, flags)) {
          return { ok: false, error: 'unsafe_regex_overlapping_alternation' };
        }
        const consumed = consumeQuantifier(
          i + 1,
          (tok) =>
            tok.unbounded && (frame.hasUnboundedBroad || body === '.' || body.includes('.*')),
        );
        if (consumed.handled === 'error') return { ok: false, error: consumed.error };
        if (consumed.handled) {
          i = consumed.nextIndex;
          continue;
        }
      }
      lastWasQuantified = false;
      lastWasUnboundedBroad = frame.hasUnboundedBroad;
      i++;
      continue;
    }

    // 普通字面量或 `.`
    if (ch === '*' || ch === '+' || ch === '?' || ch === '{') {
      if (lastWasQuantified) return { ok: false, error: 'unsafe_regex_nested_quantifier' };
    }
    lastAtom = ch;
    const consumed = consumeQuantifier(i + 1, (q) => q.unbounded && tokenIsBroadAtom(lastAtom));
    if (consumed.handled === 'error') return { ok: false, error: consumed.error };
    if (consumed.handled) {
      i = consumed.nextIndex;
      continue;
    }
    lastWasQuantified = false;
    lastWasUnboundedBroad = false;
    i++;
  }

  return {
    ok: true,
    value: {
      pattern,
      ...(flags ? { flags: flags as SafeRegexSpec['flags'] } : {}),
    },
  };
}

function isTooBroadStandalonePhrase(phrase: string): boolean {
  const compact = phrase.replace(/\s+/g, '');
  if (compact.length === 0) return true;
  // 纯 ASCII/数字 ≤ 2 字符（如 "ai", "x"）
  if (/^[A-Za-z0-9_]+$/.test(compact)) return compact.length <= 2;
  // 单字汉字/非 ASCII
  return Array.from(compact).length <= 1;
}

interface WhenCounter {
  leaves: number;
  regexes: number;
}

function parseWhenNode(
  raw: unknown,
  depth: number,
  counter: WhenCounter,
): ParseResult<FilterWhenNode> {
  if (depth > MAX_WHEN_DEPTH) return { ok: false, error: 'when_depth_exceeded' };
  if (!isPlainObject(raw)) return { ok: false, error: 'invalid_when_node' };

  const keys = Object.keys(raw);
  for (const key of keys) {
    if (PROTO_POLLUTION_KEYS.has(key))
      return { ok: false, error: `forbidden_prototype_key:${key}` };
    if (FORBIDDEN_EXECUTABLE_KEYS.has(key)) {
      return { ok: false, error: `forbidden_executable_field:${key}` };
    }
    if (FORBIDDEN_PRIVILEGED_KEYS.has(key)) {
      return { ok: false, error: `forbidden_privileged_field:${key}` };
    }
  }

  if ('all' in raw || 'any' in raw || 'not' in raw) {
    if (keys.length !== 1) return { ok: false, error: 'invalid_when_combinator' };
    if ('not' in raw) {
      const inner = parseWhenNode(raw.not, depth + 1, counter);
      if (!inner.ok) return inner;
      return { ok: true, value: { not: inner.value } };
    }
    const opKey = 'all' in raw ? 'all' : 'any';
    const list = raw[opKey];
    if (!Array.isArray(list) || list.length === 0 || list.length > MAX_WHEN_LEAVES) {
      return { ok: false, error: 'invalid_when_combinator' };
    }
    const parsedChildren: FilterWhenNode[] = [];
    for (const child of list) {
      const parsed = parseWhenNode(child, depth + 1, counter);
      if (!parsed.ok) return parsed;
      parsedChildren.push(parsed.value);
    }
    return {
      ok: true,
      value: opKey === 'all' ? { all: parsedChildren } : { any: parsedChildren },
    };
  }

  // 叶节点
  const leafKeyErr = checkAllowedKeys(raw, new Set(['field', 'op', 'value', 'flags']));
  if (leafKeyErr) return { ok: false, error: leafKeyErr };
  counter.leaves++;
  if (counter.leaves > MAX_WHEN_LEAVES) return { ok: false, error: 'when_leaves_exceeded' };

  const { field, op, value, flags } = raw;
  if (typeof field !== 'string' || typeof op !== 'string') {
    return { ok: false, error: 'invalid_when_leaf' };
  }

  if (STRING_FIELDS.has(field)) {
    const f = field as FilterWhenStringField;
    if (op === 'regex') {
      if (typeof value !== 'string') return { ok: false, error: 'invalid_when_regex' };
      const checked = checkSafeRegex(value, typeof flags === 'string' ? flags : undefined);
      if (!checked.ok) return checked;
      counter.regexes++;
      return {
        ok: true,
        value: {
          field: f,
          op: 'regex',
          value: checked.value.pattern,
          ...(checked.value.flags ? { flags: checked.value.flags } : {}),
        },
      };
    }
    if (flags !== undefined) return { ok: false, error: 'unexpected_regex_flags' };
    if (op === 'contains_any') {
      if (
        !Array.isArray(value) ||
        value.length === 0 ||
        value.length > MAX_CONTAINS_ANY_ITEMS ||
        !value.every((v) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= 80)
      ) {
        return { ok: false, error: 'invalid_when_contains_any' };
      }
      return {
        ok: true,
        value: { field: f, op: 'contains_any', value: value.map((v) => (v as string).trim()) },
      };
    }
    if (STRING_SCALAR_OPS.has(op)) {
      if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > 80) {
        return { ok: false, error: 'invalid_when_string_value' };
      }
      return {
        ok: true,
        value: {
          field: f,
          op: op as 'contains' | 'not_contains' | 'starts_with' | 'eq',
          value: value.trim(),
        },
      };
    }
    return { ok: false, error: 'invalid_when_op' };
  }

  if (flags !== undefined) return { ok: false, error: 'unexpected_regex_flags' };

  if (field === 'link_hosts') {
    if (op !== 'contains_any' && op !== 'eq_any') return { ok: false, error: 'invalid_when_op' };
    if (
      !Array.isArray(value) ||
      value.length === 0 ||
      value.length > MAX_CONTAINS_ANY_ITEMS ||
      !value.every((v) => typeof v === 'string' && HOSTNAME_RE.test(v.toLowerCase()))
    ) {
      return { ok: false, error: 'invalid_when_hosts' };
    }
    return {
      ok: true,
      value: {
        field: 'link_hosts',
        op,
        value: value.map((v) => (v as string).toLowerCase()),
      },
    };
  }

  if (ENUM_FIELDS.has(field)) {
    if (op !== 'in' && op !== 'not_in') return { ok: false, error: 'invalid_when_op' };
    if (
      !Array.isArray(value) ||
      value.length === 0 ||
      value.length > 20 ||
      !value.every((v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 24)
    ) {
      return { ok: false, error: 'invalid_when_enum' };
    }
    const normalized = value.map((v) => (v as string).trim().toLowerCase());
    if (field === 'context' && !normalized.every((v) => CONTEXT_ENUM_SET.has(v))) {
      return { ok: false, error: 'invalid_when_context' };
    }
    if (field === 'media' && !normalized.every((v) => MEDIA_ENUM_SET.has(v))) {
      return { ok: false, error: 'invalid_when_media' };
    }
    return { ok: true, value: { field: field as FilterWhenEnumField, op, value: normalized } };
  }

  if (BOOLEAN_FIELDS.has(field)) {
    if (op !== 'eq' || typeof value !== 'boolean') {
      return { ok: false, error: 'invalid_when_boolean' };
    }
    return { ok: true, value: { field: field as FilterWhenBooleanField, op: 'eq', value } };
  }

  if (NUMBER_FIELDS.has(field)) {
    if (!NUMBER_OPS.has(op) || typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      return { ok: false, error: 'invalid_when_number' };
    }
    return {
      ok: true,
      value: {
        field: field as FilterWhenNumberField,
        op: op as FilterWhenNumberOp,
        value,
      },
    };
  }

  return { ok: false, error: `unknown_when_field:${field}` };
}

function parseFilterAction(raw: unknown): ParseResult<FilterPackAction> {
  if (raw === 'fold' || raw === 'mark') return { ok: true, value: raw };
  return { ok: false, error: 'forbidden_action' };
}

function validateFilterPack(obj: Record<string, unknown>): ParseResult<CommunityFilterPack> {
  const keyErr = checkAllowedKeys(obj, FILTER_ROOT_KEYS);
  if (keyErr) return { ok: false, error: keyErr };

  if (typeof obj.id !== 'string' || !PACK_ID_RE.test(obj.id)) {
    return { ok: false, error: 'invalid_pack_id' };
  }
  if (
    typeof obj.version !== 'string' ||
    obj.version.length > 32 ||
    !PACK_VERSION_RE.test(obj.version)
  ) {
    return { ok: false, error: 'invalid_pack_version' };
  }

  const name = parseLocalizedText(obj.name, 'name', 40);
  if (!name.ok) return name;
  const description = parseLocalizedText(obj.description, 'description', 160);
  if (!description.ok) return description;

  if (typeof obj.category !== 'string' || !FILTER_CATEGORY_SET.has(obj.category)) {
    return { ok: false, error: 'invalid_filter_category' };
  }
  const maintainer = parseMaintainer(obj.maintainer);
  if (!maintainer.ok) return maintainer;
  const license = parseLicense(obj.license);
  if (!license.ok) return license;

  const defaultAction = parseFilterAction(obj.default_action);
  if (!defaultAction.ok) return defaultAction;

  const applyToFollowing = obj.apply_to_following ?? false;
  if (typeof applyToFollowing !== 'boolean') {
    return { ok: false, error: 'invalid_apply_to_following' };
  }
  if (applyToFollowing && defaultAction.value !== 'fold') {
    return { ok: false, error: 'apply_to_following_requires_fold' };
  }

  let expiresAt: string | null | undefined;
  if (obj.expires_at !== undefined) {
    if (obj.expires_at !== null && !isIsoDate(obj.expires_at)) {
      return { ok: false, error: 'invalid_expires_at' };
    }
    expiresAt = obj.expires_at;
  }

  let suggestedTtlDays: number | undefined;
  if (obj.suggested_ttl_days !== undefined) {
    if (
      typeof obj.suggested_ttl_days !== 'number' ||
      !Number.isInteger(obj.suggested_ttl_days) ||
      obj.suggested_ttl_days < 1 ||
      obj.suggested_ttl_days > 90
    ) {
      return { ok: false, error: 'invalid_suggested_ttl_days' };
    }
    suggestedTtlDays = obj.suggested_ttl_days;
  }

  const updateInterval = obj.update_interval_hours ?? 12;
  if (
    typeof updateInterval !== 'number' ||
    !Number.isInteger(updateInterval) ||
    updateInterval < 1 ||
    updateInterval > 168
  ) {
    return { ok: false, error: 'invalid_update_interval_hours' };
  }

  const exemptHandles = parseHandleList(obj.exempt_handles, 'exempt_handles', MAX_EXEMPT_HANDLES);
  if (!exemptHandles.ok) return exemptHandles;
  const blockedHandles = parseHandleList(
    obj.blocked_handles,
    'blocked_handles',
    MAX_BLOCKED_HANDLES,
  );
  if (!blockedHandles.ok) return blockedHandles;

  if (!Array.isArray(obj.rules) || obj.rules.length === 0) {
    return { ok: false, error: 'rules_empty' };
  }
  if (obj.rules.length > MAX_FILTER_RULES) {
    return { ok: false, error: 'rules_limit_exceeded' };
  }

  const rules: FilterPackRule[] = [];
  const seenRuleIds = new Set<string>();
  let totalRegexes = 0;

  for (const rawRule of obj.rules) {
    if (!isPlainObject(rawRule)) return { ok: false, error: 'invalid_rule' };
    const ruleKeyErr = checkAllowedKeys(rawRule, FILTER_RULE_KEYS);
    if (ruleKeyErr) return { ok: false, error: ruleKeyErr };

    if (typeof rawRule.id !== 'string' || !RULE_ID_RE.test(rawRule.id)) {
      return { ok: false, error: 'invalid_rule_id' };
    }
    if (seenRuleIds.has(rawRule.id)) return { ok: false, error: 'duplicate_rule_id' };
    seenRuleIds.add(rawRule.id);

    const ruleName = parseLocalizedText(rawRule.name, 'rule_name', 48);
    if (!ruleName.ok) return ruleName;

    let action: FilterPackAction | undefined;
    if (rawRule.action !== undefined) {
      const parsedAction = parseFilterAction(rawRule.action);
      if (!parsedAction.ok) return parsedAction;
      action = parsedAction.value;
    }

    let fields: FilterMatchField[] | undefined;
    if (rawRule.fields !== undefined) {
      if (
        !Array.isArray(rawRule.fields) ||
        rawRule.fields.length === 0 ||
        !rawRule.fields.every((f) => typeof f === 'string' && MATCH_FIELD_SET.has(f))
      ) {
        return { ok: false, error: 'invalid_rule_fields' };
      }
      fields = Array.from(new Set(rawRule.fields)) as FilterMatchField[];
    }

    let normalize: FilterNormalizeMode | undefined;
    if (rawRule.normalize !== undefined) {
      if (rawRule.normalize !== 'strict' && rawRule.normalize !== 'exact') {
        return { ok: false, error: 'invalid_rule_normalize' };
      }
      normalize = rawRule.normalize;
    }

    let phrase: string | undefined;
    if (rawRule.phrase !== undefined) {
      if (typeof rawRule.phrase !== 'string') return { ok: false, error: 'invalid_rule_phrase' };
      const trimmed = rawRule.phrase.trim();
      if (trimmed.length === 0 || trimmed.length > 80) {
        return { ok: false, error: 'invalid_rule_phrase' };
      }
      if (rawRule.when === undefined && isTooBroadStandalonePhrase(trimmed)) {
        return { ok: false, error: 'phrase_too_broad' };
      }
      phrase = trimmed;
    }

    let terms: string[] | undefined;
    let maxGap: number | undefined;
    if (rawRule.terms !== undefined) {
      if (
        !Array.isArray(rawRule.terms) ||
        rawRule.terms.length < 2 ||
        rawRule.terms.length > MAX_TERMS_PER_RULE ||
        !rawRule.terms.every(
          (t) => typeof t === 'string' && t.trim().length > 0 && t.trim().length <= 40,
        )
      ) {
        return { ok: false, error: 'invalid_rule_terms' };
      }
      terms = rawRule.terms.map((t) => (t as string).trim());
    }
    if (rawRule.max_gap !== undefined) {
      if (
        terms === undefined ||
        typeof rawRule.max_gap !== 'number' ||
        !Number.isInteger(rawRule.max_gap) ||
        rawRule.max_gap < 0 ||
        rawRule.max_gap > 32
      ) {
        return { ok: false, error: 'invalid_rule_max_gap' };
      }
      maxGap = rawRule.max_gap;
    }

    let regex: SafeRegexSpec | undefined;
    if (rawRule.regex !== undefined) {
      if (!isPlainObject(rawRule.regex)) return { ok: false, error: 'invalid_rule_regex' };
      const rxKeyErr = checkAllowedKeys(rawRule.regex, REGEX_SPEC_KEYS);
      if (rxKeyErr) return { ok: false, error: rxKeyErr };
      if (typeof rawRule.regex.pattern !== 'string') {
        return { ok: false, error: 'invalid_rule_regex' };
      }
      if (rawRule.regex.flags !== undefined && typeof rawRule.regex.flags !== 'string') {
        return { ok: false, error: 'invalid_regex_flags' };
      }
      const checked = checkSafeRegex(rawRule.regex.pattern, rawRule.regex.flags);
      if (!checked.ok) return checked;
      regex = checked.value;
      totalRegexes++;
    }

    let when: FilterWhenNode | undefined;
    if (rawRule.when !== undefined) {
      const counter: WhenCounter = { leaves: 0, regexes: 0 };
      const parsedWhen = parseWhenNode(rawRule.when, 1, counter);
      if (!parsedWhen.ok) return parsedWhen;
      when = parsedWhen.value;
      totalRegexes += counter.regexes;
    }

    if (totalRegexes > MAX_FILTER_REGEX_RULES) {
      return { ok: false, error: 'regex_rules_limit_exceeded' };
    }

    if (!phrase && !terms && !regex && !when) {
      return { ok: false, error: 'rule_missing_matcher' };
    }

    rules.push({
      id: rawRule.id,
      name: ruleName.value,
      ...(action ? { action } : {}),
      ...(fields ? { fields } : {}),
      ...(normalize ? { normalize } : {}),
      ...(phrase ? { phrase } : {}),
      ...(terms ? { terms } : {}),
      ...(maxGap !== undefined ? { max_gap: maxGap } : {}),
      ...(regex ? { regex } : {}),
      ...(when ? { when } : {}),
    });
  }

  return {
    ok: true,
    value: {
      schema_version: PACK_SCHEMA_VERSION,
      kind: 'filter',
      id: obj.id,
      version: obj.version,
      name: name.value,
      description: description.value,
      category: obj.category as FilterPackCategory,
      maintainer: maintainer.value,
      license: license.value,
      default_action: defaultAction.value,
      apply_to_following: applyToFollowing,
      ...(expiresAt !== undefined ? { expires_at: expiresAt } : {}),
      ...(suggestedTtlDays !== undefined ? { suggested_ttl_days: suggestedTtlDays } : {}),
      update_interval_hours: updateInterval,
      ...(exemptHandles.value ? { exempt_handles: exemptHandles.value } : {}),
      ...(blockedHandles.value ? { blocked_handles: blockedHandles.value } : {}),
      rules,
    },
  };
}

function parseStarterPledge(raw: unknown): ParseResult<StarterPackPledge> {
  if (!isPlainObject(raw)) return { ok: false, error: 'missing_non_commercial_pledge' };
  const keyErr = checkAllowedKeys(raw, PLEDGE_KEYS);
  if (keyErr) return { ok: false, error: keyErr };
  if (raw.free_curation !== true || raw.no_paid_placement !== true) {
    return { ok: false, error: 'invalid_non_commercial_pledge' };
  }
  if (typeof raw.statement !== 'string') {
    return { ok: false, error: 'invalid_non_commercial_pledge_statement' };
  }
  const statement = raw.statement.trim();
  if (statement.length < 8 || statement.length > 200) {
    return { ok: false, error: 'invalid_non_commercial_pledge_statement' };
  }
  const hasRequiredWord =
    statement.includes('不卖推荐') ||
    statement.includes('免费公益') ||
    /no\s+paid|non-?commercial/i.test(statement);
  if (!hasRequiredWord) {
    return { ok: false, error: 'pledge_missing_no_paid_statement' };
  }
  return {
    ok: true,
    value: {
      free_curation: true,
      no_paid_placement: true,
      statement,
    },
  };
}

function validateStarterPack(obj: Record<string, unknown>): ParseResult<CommunityStarterPack> {
  const keyErr = checkAllowedKeys(obj, STARTER_ROOT_KEYS);
  if (keyErr) return { ok: false, error: keyErr };

  if (typeof obj.id !== 'string' || !PACK_ID_RE.test(obj.id)) {
    return { ok: false, error: 'invalid_pack_id' };
  }
  if (
    typeof obj.version !== 'string' ||
    obj.version.length > 32 ||
    !PACK_VERSION_RE.test(obj.version)
  ) {
    return { ok: false, error: 'invalid_pack_version' };
  }

  const name = parseLocalizedText(obj.name, 'name', 40);
  if (!name.ok) return name;
  const description = parseLocalizedText(obj.description, 'description', 160);
  if (!description.ok) return description;

  if (typeof obj.category !== 'string' || !STARTER_CATEGORY_SET.has(obj.category)) {
    return { ok: false, error: 'invalid_starter_category' };
  }
  const maintainer = parseMaintainer(obj.maintainer);
  if (!maintainer.ok) return maintainer;
  const license = parseLicense(obj.license);
  if (!license.ok) return license;

  const pledge = parseStarterPledge(obj.pledge);
  if (!pledge.ok) return pledge;

  let xListUrl: string | undefined;
  if (obj.x_list_url !== undefined) {
    if (typeof obj.x_list_url !== 'string' || !X_LIST_URL_RE.test(obj.x_list_url)) {
      return { ok: false, error: 'invalid_x_list_url' };
    }
    xListUrl = obj.x_list_url;
  }

  if (!Array.isArray(obj.entries)) return { ok: false, error: 'invalid_starter_entries' };
  if (obj.entries.length < MIN_STARTER_ENTRIES) {
    return { ok: false, error: 'starter_entries_too_few' };
  }
  if (obj.entries.length > MAX_STARTER_ENTRIES) {
    return { ok: false, error: 'starter_entries_limit_exceeded' };
  }

  const entries: StarterPackEntry[] = [];
  const seenHandles = new Set<string>();

  for (const rawEntry of obj.entries) {
    if (!isPlainObject(rawEntry)) return { ok: false, error: 'invalid_starter_entry' };
    const entryKeyErr = checkAllowedKeys(rawEntry, STARTER_ENTRY_KEYS);
    if (entryKeyErr) return { ok: false, error: entryKeyErr };

    if (typeof rawEntry.handle !== 'string' || !HANDLE_RE.test(rawEntry.handle)) {
      return { ok: false, error: 'invalid_starter_handle' };
    }
    const handle = rawEntry.handle.toLowerCase();
    if (seenHandles.has(handle)) return { ok: false, error: 'duplicate_starter_handle' };
    seenHandles.add(handle);

    if (typeof rawEntry.note !== 'string') return { ok: false, error: 'invalid_starter_note' };
    const note = rawEntry.note.trim();
    if (note.length < 4 || note.length > 240) return { ok: false, error: 'invalid_starter_note' };

    let entryName: string | undefined;
    if (rawEntry.name !== undefined) {
      if (typeof rawEntry.name !== 'string') return { ok: false, error: 'invalid_starter_name' };
      const trimmed = rawEntry.name.trim();
      if (trimmed.length === 0 || trimmed.length > 40) {
        return { ok: false, error: 'invalid_starter_name' };
      }
      entryName = trimmed;
    }

    let avatarUrl: string | undefined;
    if (rawEntry.avatar_url !== undefined) {
      if (
        typeof rawEntry.avatar_url !== 'string' ||
        !rawEntry.avatar_url.startsWith(AVATAR_PREFIX) ||
        rawEntry.avatar_url.length > 240
      ) {
        return { ok: false, error: 'invalid_starter_avatar_url' };
      }
      avatarUrl = rawEntry.avatar_url;
    }

    let xUserId: string | undefined;
    if (rawEntry.x_user_id !== undefined) {
      if (typeof rawEntry.x_user_id !== 'string' || !USER_ID_RE.test(rawEntry.x_user_id)) {
        return { ok: false, error: 'invalid_starter_x_user_id' };
      }
      xUserId = rawEntry.x_user_id;
    }

    let tags: string[] | undefined;
    if (rawEntry.tags !== undefined) {
      if (
        !Array.isArray(rawEntry.tags) ||
        rawEntry.tags.length > MAX_TAGS_PER_ENTRY ||
        !rawEntry.tags.every(
          (t) => typeof t === 'string' && t.trim().length > 0 && t.trim().length <= 24,
        )
      ) {
        return { ok: false, error: 'invalid_starter_tags' };
      }
      tags = Array.from(new Set(rawEntry.tags.map((t) => (t as string).trim())));
    }

    entries.push({
      handle,
      ...(entryName ? { name: entryName } : {}),
      ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
      ...(xUserId ? { x_user_id: xUserId } : {}),
      note,
      ...(tags && tags.length > 0 ? { tags } : {}),
    });
  }

  return {
    ok: true,
    value: {
      schema_version: PACK_SCHEMA_VERSION,
      kind: 'starter',
      id: obj.id,
      version: obj.version,
      name: name.value,
      description: description.value,
      category: obj.category as StarterPackCategory,
      maintainer: maintainer.value,
      license: license.value,
      pledge: pledge.value,
      ...(xListUrl ? { x_list_url: xListUrl } : {}),
      entries,
    },
  };
}

/**
 * 强校验社区规则包（`filter`）或一键关注清单（`starter`）：
 * 任一字段越权、未知或 ReDoS 门禁不通过均整包拒绝。
 */
export function validateCommunityPack(raw: unknown): ParseResult<CommunityPack> {
  if (!isPlainObject(raw)) return { ok: false, error: 'pack_not_object' };
  if (raw.schema_version !== PACK_SCHEMA_VERSION) {
    return { ok: false, error: 'unsupported_pack_schema_version' };
  }
  if (raw.kind === 'filter') return validateFilterPack(raw);
  if (raw.kind === 'starter') return validateStarterPack(raw);
  return { ok: false, error: 'unsupported_pack_kind' };
}

/** 校验社区包目录索引（`community/packs/index.json`）。 */
export function validatePacksIndex(raw: unknown): ParseResult<PacksIndex> {
  if (!isPlainObject(raw)) return { ok: false, error: 'packs_index_not_object' };
  const rootKeyErr = checkAllowedKeys(raw, INDEX_ROOT_KEYS);
  if (rootKeyErr) return { ok: false, error: rootKeyErr };
  if (raw.schema_version !== PACK_SCHEMA_VERSION) {
    return { ok: false, error: 'unsupported_packs_index_schema_version' };
  }
  if (!isIsoDate(raw.generated_at)) {
    return { ok: false, error: 'invalid_packs_index_generated_at' };
  }
  if (
    !Array.isArray(raw.packs) ||
    raw.packs.length === 0 ||
    raw.packs.length > MAX_PACK_INDEX_ITEMS
  ) {
    return { ok: false, error: 'invalid_packs_index_list' };
  }

  const packs: PacksIndexItem[] = [];
  const seenIds = new Set<string>();
  const seenPaths = new Set<string>();

  for (const rawItem of raw.packs) {
    if (!isPlainObject(rawItem)) return { ok: false, error: 'invalid_packs_index_item' };
    const itemKeyErr = checkAllowedKeys(rawItem, INDEX_ITEM_KEYS);
    if (itemKeyErr) return { ok: false, error: itemKeyErr };

    if (typeof rawItem.id !== 'string' || !PACK_ID_RE.test(rawItem.id)) {
      return { ok: false, error: 'invalid_pack_id' };
    }
    if (seenIds.has(rawItem.id)) return { ok: false, error: 'duplicate_pack_id' };
    seenIds.add(rawItem.id);

    if (rawItem.kind !== 'filter' && rawItem.kind !== 'starter') {
      return { ok: false, error: 'unsupported_pack_kind' };
    }

    if (
      typeof rawItem.version !== 'string' ||
      rawItem.version.length > 32 ||
      !PACK_VERSION_RE.test(rawItem.version)
    ) {
      return { ok: false, error: 'invalid_pack_version' };
    }

    if (typeof rawItem.path !== 'string' || !PACK_PATH_RE.test(rawItem.path)) {
      return { ok: false, error: 'invalid_pack_path' };
    }
    const expectedPrefix = rawItem.kind === 'filter' ? 'filters/' : 'starters/';
    if (!rawItem.path.startsWith(expectedPrefix)) {
      return { ok: false, error: 'pack_path_kind_mismatch' };
    }
    if (seenPaths.has(rawItem.path)) return { ok: false, error: 'duplicate_pack_path' };
    seenPaths.add(rawItem.path);

    if (typeof rawItem.sha256 !== 'string' || !SHA256_RE.test(rawItem.sha256)) {
      return { ok: false, error: 'invalid_pack_sha256' };
    }

    const name = parseLocalizedText(rawItem.name, 'name', 40);
    if (!name.ok) return name;
    const description = parseLocalizedText(rawItem.description, 'description', 160);
    if (!description.ok) return description;

    const validCategory =
      rawItem.kind === 'filter'
        ? typeof rawItem.category === 'string' && FILTER_CATEGORY_SET.has(rawItem.category)
        : typeof rawItem.category === 'string' && STARTER_CATEGORY_SET.has(rawItem.category);
    if (!validCategory) return { ok: false, error: 'invalid_pack_category' };

    const maintainer = parseMaintainer(rawItem.maintainer);
    if (!maintainer.ok) return maintainer;
    const license = parseLicense(rawItem.license);
    if (!license.ok) return license;

    if (
      typeof rawItem.item_count !== 'number' ||
      !Number.isInteger(rawItem.item_count) ||
      rawItem.item_count <= 0
    ) {
      return { ok: false, error: 'invalid_pack_item_count' };
    }
    if (rawItem.kind === 'filter' && rawItem.item_count > MAX_FILTER_RULES) {
      return { ok: false, error: 'invalid_pack_item_count' };
    }
    if (
      rawItem.kind === 'starter' &&
      (rawItem.item_count < MIN_STARTER_ENTRIES || rawItem.item_count > MAX_STARTER_ENTRIES)
    ) {
      return { ok: false, error: 'invalid_pack_item_count' };
    }

    let defaultAction: FilterPackAction | undefined;
    if (rawItem.kind === 'filter') {
      const parsedAction = parseFilterAction(rawItem.default_action);
      if (!parsedAction.ok) return parsedAction;
      defaultAction = parsedAction.value;
    } else if (rawItem.default_action !== undefined) {
      return { ok: false, error: 'unexpected_default_action_on_starter' };
    }

    const official = rawItem.official ?? false;
    if (typeof official !== 'boolean') return { ok: false, error: 'invalid_pack_official' };

    packs.push({
      id: rawItem.id,
      kind: rawItem.kind,
      version: rawItem.version,
      path: rawItem.path,
      sha256: rawItem.sha256,
      name: name.value,
      description: description.value,
      category: rawItem.category as FilterPackCategory | StarterPackCategory,
      maintainer: maintainer.value,
      license: license.value,
      item_count: rawItem.item_count,
      ...(defaultAction ? { default_action: defaultAction } : {}),
      official,
    });
  }

  return {
    ok: true,
    value: {
      schema_version: PACK_SCHEMA_VERSION,
      generated_at: raw.generated_at,
      packs,
    },
  };
}
