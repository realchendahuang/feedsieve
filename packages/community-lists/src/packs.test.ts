import { describe, expect, it } from 'vitest';
import officialBlocklistRaw from '../../../community/lists/official.json?raw';
import packsIndexRaw from '../../../community/packs/index.json?raw';
import { sha256Hex } from './hash';
import {
  checkSafeRegex,
  MAX_FILTER_REGEX_RULES,
  MAX_FILTER_RULES,
  validateCommunityPack,
  validatePacksIndex,
  type CommunityFilterPack,
  type CommunityStarterPack,
} from './packs';
import { parseSnapshotBody } from './validate';

const BUNDLED_PACK_FILES = import.meta.glob<string>(
  ['../../../community/packs/filters/*.json', '../../../community/packs/starters/*.json'],
  { eager: true, query: '?raw', import: 'default' },
);

function validFilterPack(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema_version: 1,
    kind: 'filter',
    id: 'test_filter_pack',
    version: '2026.12.18.1',
    name: { zh: '测试过滤包', en: 'Test Filter Pack' },
    description: { zh: '用于验证封闭被动规则包校验器', en: 'Test filter pack' },
    category: 'marketing',
    maintainer: { name: 'Tester', handle: 'tester_dev' },
    license: 'MIT',
    default_action: 'mark',
    rules: [
      {
        id: 'rule-1',
        name: { zh: '引流短语' },
        phrase: '私信领资料',
      },
    ],
    ...overrides,
  };
}

function validStarterPack(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema_version: 1,
    kind: 'starter',
    id: 'test_starter_pack',
    version: '2026.12.18.1',
    name: { zh: '测试创作者清单', en: 'Test Starter Pack' },
    description: { zh: '测试用高质量创作者清单', en: 'Test starter pack' },
    category: 'ai_indie_dev',
    maintainer: { name: 'Tester', handle: 'tester_dev' },
    license: 'CC0-1.0',
    pledge: {
      free_curation: true,
      no_paid_placement: true,
      statement: '免费公益策展、不卖推荐、不做商业担保。',
    },
    entries: Array.from({ length: 5 }, (_, idx) => ({
      handle: `builder_${idx + 1}`,
      name: `Builder ${idx + 1}`,
      avatar_url: `https://pbs.twimg.com/profile_images/${1000 + idx}/avatar_400x400.jpg`,
      note: '持续开源分享 AI 工具与工程实践',
      tags: ['AI', '开源'],
    })),
    ...overrides,
  };
}

describe('checkSafeRegex (ReDoS static guard)', () => {
  it('accepts safe linear regex patterns with i/u flags', () => {
    expect(checkSafeRegex('^(?:gm|gn|打卡)[\\s!！]{0,8}$', 'i').ok).toBe(true);
    expect(checkSafeRegex('^0x[0-9a-fA-F]{40}$').ok).toBe(true);
    expect(
      checkSafeRegex('(?:加[薇微vV信]|电报|tg)[\\s:：@]{0,4}[A-Za-z0-9_-]{5,24}', 'iu').ok,
    ).toBe(true);
  });

  it('rejects nested quantifiers (exponential ReDoS)', () => {
    for (const bad of [
      '(a+)+$',
      '([a-zA-Z]+)*',
      '(a*)*',
      '(a+)*',
      '(a{1,5}){2,5}',
      '(\\w+\\s?)+$',
      '(?:[0-9]+\\.?)+',
    ]) {
      const res = checkSafeRegex(bad);
      expect(res.ok).toBe(false);
    }
  });

  it('rejects overlapping alternation inside quantified groups', () => {
    for (const bad of [
      '(a|aa)+',
      '(a|ab)+$',
      '(foo|foobar)*',
      '(.|a)+',
      '(|a)+',
      '^(a|[ab])+$',
      '^([a]|a)+$',
      '^((?:a)|a)+$',
      '^(a|\\p{L})+$',
    ]) {
      const res = checkSafeRegex(bad, bad.includes('\\p{') ? 'u' : undefined);
      expect(res.ok).toBe(false);
    }
    expect(checkSafeRegex('^(a|A)+$', 'i').ok).toBe(false);
  });

  it('rejects polynomial backtracking wildcard chains', () => {
    for (const bad of [
      '.*.*',
      '.+.+',
      'a.*a.*a',
      '\\w+\\w+',
      '\\s*\\s*',
      '^(.*)(.*)(.*)!$',
      '(\\w+)(\\w+)(\\w+)!',
    ]) {
      const res = checkSafeRegex(bad);
      expect(res.ok).toBe(false);
    }
  });

  it('rejects backreferences, lookarounds, excessive repeats, bad flags, and overlong patterns', () => {
    expect(checkSafeRegex('(a)\\1+')).toEqual({ ok: false, error: 'unsafe_regex_backreference' });
    expect(checkSafeRegex('(?<x>a)\\k<x>')).toEqual({
      ok: false,
      error: 'unsafe_regex_backreference',
    });
    expect(checkSafeRegex('(?=foo)bar')).toEqual({ ok: false, error: 'unsafe_regex_lookaround' });
    expect(checkSafeRegex('(?!foo)bar')).toEqual({ ok: false, error: 'unsafe_regex_lookaround' });
    expect(checkSafeRegex('(?<=foo)bar')).toEqual({ ok: false, error: 'unsafe_regex_lookaround' });
    expect(checkSafeRegex('(?<!foo)bar')).toEqual({ ok: false, error: 'unsafe_regex_lookaround' });
    expect(checkSafeRegex('a{1,500}')).toEqual({
      ok: false,
      error: 'unsafe_regex_excessive_quantifier',
    });
    expect(checkSafeRegex('abc', 'g')).toEqual({ ok: false, error: 'invalid_regex_flags' });
    expect(checkSafeRegex('a'.repeat(121))).toEqual({ ok: false, error: 'regex_too_long' });
  });
});

describe('validateCommunityPack (closed passive schema & privilege guard)', () => {
  it('accepts valid filter pack and normalizes defaults/handles', () => {
    const res = validateCommunityPack(
      validFilterPack({
        exempt_handles: ['OpenAI', 'openai'],
        blocked_handles: ['SpamBot_1'],
      }),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.kind).toBe('filter');
    const pack = res.value as CommunityFilterPack;
    expect(pack.apply_to_following).toBe(false);
    expect(pack.update_interval_hours).toBe(12);
    expect(pack.exempt_handles).toEqual(['openai']);
    expect(pack.blocked_handles).toEqual(['spambot_1']);
  });

  it('blocks arbitrary code / script / expression / permission fields', () => {
    for (const key of ['script', 'code', 'eval', 'expr', 'expression', 'host_permissions']) {
      const res = validateCommunityPack(validFilterPack({ [key]: 'return true' }));
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toBe(`forbidden_executable_field:${key}`);
    }

    const ruleWithExpr = validateCommunityPack(
      validFilterPack({
        rules: [
          {
            id: 'r1',
            name: { zh: '恶意表达式' },
            expr: 'tweet.is_reply && tweet.text.length < 10',
          },
        ],
      }),
    );
    expect(ruleWithExpr).toEqual({ ok: false, error: 'forbidden_executable_field:expr' });
  });

  it('blocks privileged auto_block / auto_follow / community_vote / uplink fields and actions', () => {
    for (const key of ['auto_block', 'community_vote', 'report_to_community', 'uplink']) {
      const res = validateCommunityPack(validFilterPack({ [key]: true }));
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toBe(`forbidden_privileged_field:${key}`);
    }

    expect(validateCommunityPack(validStarterPack({ auto_follow: true }))).toEqual({
      ok: false,
      error: 'forbidden_privileged_field:auto_follow',
    });

    for (const badAction of ['block', 'hide', 'mute', 'auto_block']) {
      expect(validateCommunityPack(validFilterPack({ default_action: badAction }))).toEqual({
        ok: false,
        error: 'forbidden_action',
      });
    }

    expect(
      validateCommunityPack(
        validFilterPack({
          rules: [{ id: 'r1', name: { zh: '非法动作' }, phrase: '测试短语', action: 'block' }],
        }),
      ),
    ).toEqual({ ok: false, error: 'forbidden_action' });
  });

  it('rejects unknown fields on root, rule, and starter entry', () => {
    expect(validateCommunityPack(validFilterPack({ extra_magic: 1 }))).toEqual({
      ok: false,
      error: 'unknown_field:extra_magic',
    });
  });

  it('rejects apply_to_following=true when default_action is mark', () => {
    expect(
      validateCommunityPack(validFilterPack({ default_action: 'mark', apply_to_following: true })),
    ).toEqual({ ok: false, error: 'apply_to_following_requires_fold' });

    expect(
      validateCommunityPack(validFilterPack({ default_action: 'fold', apply_to_following: true }))
        .ok,
    ).toBe(true);
  });

  it('enforces rule count limit, regex count limit, ReDoS guard, and broad phrase guard', () => {
    const tooManyRules = Array.from({ length: MAX_FILTER_RULES + 1 }, (_, i) => ({
      id: `r-${i}`,
      name: { zh: `规则 ${i}` },
      phrase: `测试短语${i}`,
    }));
    expect(validateCommunityPack(validFilterPack({ rules: tooManyRules }))).toEqual({
      ok: false,
      error: 'rules_limit_exceeded',
    });

    const tooManyRegexes = Array.from({ length: MAX_FILTER_REGEX_RULES + 1 }, (_, i) => ({
      id: `rx-${i}`,
      name: { zh: `正则 ${i}` },
      regex: { pattern: `^spam_${i}$`, flags: 'i' },
    }));
    expect(validateCommunityPack(validFilterPack({ rules: tooManyRegexes }))).toEqual({
      ok: false,
      error: 'regex_rules_limit_exceeded',
    });

    expect(
      validateCommunityPack(
        validFilterPack({
          rules: [{ id: 'evil-rx', name: { zh: '恶意回溯' }, regex: { pattern: '(a+)+$' } }],
        }),
      ),
    ).toEqual({ ok: false, error: 'unsafe_regex_nested_quantifier' });

    expect(
      validateCommunityPack(
        validFilterPack({
          rules: [{ id: 'too-broad', name: { zh: '过宽词' }, phrase: '的' }],
        }),
      ),
    ).toEqual({ ok: false, error: 'phrase_too_broad' });
  });

  it('validates starter packs and enforces non-commercial pledge & pbs.twimg.com avatars', () => {
    const valid = validateCommunityPack(validStarterPack());
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect((valid.value as CommunityStarterPack).pledge.no_paid_placement).toBe(true);
    }

    expect(validateCommunityPack(validStarterPack({ pledge: undefined }))).toEqual({
      ok: false,
      error: 'missing_non_commercial_pledge',
    });

    expect(
      validateCommunityPack(
        validStarterPack({
          pledge: {
            free_curation: true,
            no_paid_placement: false,
            statement: '免费公益策展、不卖推荐',
          },
        }),
      ),
    ).toEqual({ ok: false, error: 'invalid_non_commercial_pledge' });

    expect(
      validateCommunityPack(
        validStarterPack({
          pledge: {
            free_curation: true,
            no_paid_placement: true,
            statement: '这是一个普通推荐清单，欢迎关注。',
          },
        }),
      ),
    ).toEqual({ ok: false, error: 'pledge_missing_no_paid_statement' });

    const base = validStarterPack();
    const badAvatarEntries = [...(base.entries as Array<Record<string, unknown>>)];
    badAvatarEntries[0] = { ...badAvatarEntries[0], avatar_url: 'https://evil.example/a.jpg' };
    expect(validateCommunityPack(validStarterPack({ entries: badAvatarEntries }))).toEqual({
      ok: false,
      error: 'invalid_starter_avatar_url',
    });
  });
});

describe('validatePacksIndex', () => {
  it('rejects path traversal, kind/path mismatch, and starter default_action', () => {
    const goodItem = {
      id: 'demo_filter',
      kind: 'filter',
      version: '2026.12.18.1',
      path: 'filters/demo-filter.json',
      sha256: 'a'.repeat(64),
      name: { zh: '示例' },
      description: { zh: '示例描述' },
      category: 'marketing',
      maintainer: { name: 'FeedSieve' },
      license: 'MIT',
      item_count: 3,
      default_action: 'mark',
      official: true,
    };

    expect(
      validatePacksIndex({
        schema_version: 1,
        generated_at: '2026-12-18T11:00:00.000Z',
        packs: [goodItem],
      }).ok,
    ).toBe(true);

    expect(
      validatePacksIndex({
        schema_version: 1,
        generated_at: '2026-12-18T11:00:00.000Z',
        packs: [{ ...goodItem, path: '../lists/official.json' }],
      }),
    ).toEqual({ ok: false, error: 'invalid_pack_path' });

    expect(
      validatePacksIndex({
        schema_version: 1,
        generated_at: '2026-12-18T11:00:00.000Z',
        packs: [{ ...goodItem, path: 'starters/demo-filter.json' }],
      }),
    ).toEqual({ ok: false, error: 'pack_path_kind_mismatch' });
  });
});

describe('checked-in community/packs/ baseline artifacts', () => {
  it('validates index.json and every pack file under community/packs/ with SHA-256, ReDoS, and blacklist checks', async () => {
    const indexRaw = JSON.parse(packsIndexRaw) as unknown;
    const parsedIndex = validatePacksIndex(indexRaw);
    expect(parsedIndex.ok).toBe(true);
    if (!parsedIndex.ok) return;

    // 确认 filters/ 与 starters/ 下所有 .json 文件都在 index.json 中注册，无遗漏孤儿包
    const byRelativePath = new Map<string, string>();
    for (const [fullPath, rawText] of Object.entries(BUNDLED_PACK_FILES)) {
      const marker = '/community/packs/';
      const idx = fullPath.indexOf(marker);
      const rel =
        idx >= 0 ? fullPath.slice(idx + marker.length) : fullPath.replace(/^.*\/packs\//, '');
      byRelativePath.set(rel, rawText);
    }
    expect([...byRelativePath.keys()].toSorted()).toEqual(
      parsedIndex.value.packs.map((p) => p.path).toSorted(),
    );

    // 加载官方黑名单用于 Starter Pack 交叉检查
    const parsedBlocklist = parseSnapshotBody(officialBlocklistRaw);
    expect(parsedBlocklist.ok).toBe(true);
    const blacklistedHandles = new Set(
      parsedBlocklist.ok ? parsedBlocklist.value.entries.map((e) => e.handle.toLowerCase()) : [],
    );

    for (const item of parsedIndex.value.packs) {
      const rawText = byRelativePath.get(item.path);
      expect(rawText).toBeDefined();
      if (rawText === undefined) continue;
      expect(await sha256Hex(rawText)).toBe(item.sha256);

      const parsedPack = validateCommunityPack(JSON.parse(rawText));
      expect(parsedPack.ok).toBe(true);
      if (!parsedPack.ok) continue;

      const pack = parsedPack.value;
      expect(pack.id).toBe(item.id);
      expect(pack.kind).toBe(item.kind);
      expect(pack.version).toBe(item.version);
      expect(pack.category).toBe(item.category);
      expect(pack.name).toEqual(item.name);
      expect(pack.maintainer).toEqual(item.maintainer);

      if (pack.kind === 'filter') {
        expect(pack.rules).toHaveLength(item.item_count);
        expect(pack.default_action).toBe(item.default_action);
        // 再次显式确认所有规则正则通过 ReDoS 静态门禁
        for (const rule of pack.rules) {
          if (rule.regex) {
            expect(checkSafeRegex(rule.regex.pattern, rule.regex.flags).ok).toBe(true);
          }
        }
      } else {
        expect(pack.entries).toHaveLength(item.item_count);
        expect(pack.pledge.free_curation).toBe(true);
        expect(pack.pledge.no_paid_placement).toBe(true);
        // Starter Pack 绝不包含官方黑名单账号
        for (const entry of pack.entries) {
          expect(blacklistedHandles.has(entry.handle)).toBe(false);
        }
      }
    }
  });
});
