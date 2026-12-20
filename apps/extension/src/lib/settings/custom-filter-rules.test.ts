import { describe, expect, it } from 'vitest';
import {
  evaluateCompiledCustomFilterRules,
  evaluateCustomFilterRules,
  matchCompiledCustomFilterRule,
  matchCustomFilterRule,
  normalizeCustomFilterRules,
  precompileCustomFilterRules,
  ruleHasAnyCondition,
  type CustomFilterRule,
} from './custom-filter-rules';

describe('custom-filter-rules', () => {
  it('严格收敛 schema 并拒绝无效/空名规则', () => {
    const rules = normalizeCustomFilterRules([
      {
        id: 'r1',
        name: '新号蓝V',
        action: 'fold',
        applyOn: 'replies',
        maxAccountAgeDays: 30,
        blueVerified: 'only',
      },
      { id: 'r1', name: '重复ID', action: 'mark' },
      { id: '', name: '无ID' },
      { id: 'r2', name: '非法动作', action: 'block' },
    ]);
    expect(rules).toHaveLength(2);
    expect(rules[0]?.action).toBe('fold');
    expect(rules[1]?.action).toBe('mark'); // block 绝不允许，回落到 mark
  });

  it('已关注/白名单/自己一票豁免，且未配置任何条件时不误伤全站', () => {
    const emptyRule: CustomFilterRule = {
      id: 'empty',
      name: '空规则',
      enabled: true,
      action: 'fold',
      applyOn: 'all',
    };
    expect(matchCustomFilterRule(emptyRule, { handle: 'alice' })).toBeNull();

    const rule: CustomFilterRule = {
      id: 'newbie-bio',
      name: '引流新号',
      enabled: true,
      action: 'fold',
      applyOn: 'replies',
      maxAccountAgeDays: 60,
      bioContains: '返佣, 空投',
    };
    expect(
      matchCustomFilterRule(rule, {
        handle: 'spam1',
        accountAgeDays: 10,
        bio: '专注合约返佣',
        isReply: true,
        isExempt: true,
      }),
    ).toBeNull();
    expect(
      matchCustomFilterRule(rule, {
        handle: 'spam1',
        accountAgeDays: 10,
        bio: '专注合约返佣',
        isReply: false,
      }),
    ).toBeNull();
    const hit = evaluateCustomFilterRules([rule], {
      handle: 'spam1',
      accountAgeDays: 10,
      bio: '专注合约返佣',
      isReply: true,
    });
    expect(hit?.action).toBe('fold');
    expect(hit?.reason).toContain('引流新号');
  });

  it('支持按地区（已缓存属地）与关注比组合匹配', () => {
    const rule: CustomFilterRule = {
      id: 'ratio-region',
      name: '可疑矩阵',
      enabled: true,
      action: 'mark',
      applyOn: 'all',
      minFollowingRatio: 5,
      countries: ['India', 'Nigeria'],
    };
    expect(
      matchCustomFilterRule(rule, {
        handle: 'bot1',
        followers: 100,
        followingCount: 600,
        country: 'India',
      })?.action,
    ).toBe('mark');
    expect(
      matchCustomFilterRule(rule, {
        handle: 'bot2',
        followers: 100,
        followingCount: 600,
        country: 'Japan',
      }),
    ).toBeNull();
  });

  it('precompileCustomFilterRules 与 ruleHasAnyCondition 正确复用编译结果', () => {
    const emptyRule: CustomFilterRule = {
      id: 'empty',
      name: '空',
      enabled: true,
      action: 'mark',
      applyOn: 'all',
      bioContains: ' , , ',
      countries: ['  '],
    };
    const activeRule: CustomFilterRule = {
      id: 'active',
      name: '关键词',
      enabled: true,
      action: 'fold',
      applyOn: 'search',
      bioContains: ' Crypto , AIRDROP ',
      nameContains: ' Official ',
      countries: [' Singapore '],
    };
    expect(ruleHasAnyCondition(emptyRule)).toBe(false);
    expect(ruleHasAnyCondition(activeRule)).toBe(true);

    const compiled = precompileCustomFilterRules([emptyRule, activeRule]);
    expect(compiled[0]?.hasCondition).toBe(false);
    expect(compiled[1]?.bioTerms).toEqual(['crypto', 'airdrop']);
    expect(compiled[1]?.nameTerms).toEqual(['official']);
    expect(compiled[1]?.countryTerms).toEqual(['singapore']);

    const subject = {
      handle: 'demo',
      displayName: 'Demo Official',
      bio: 'Daily airdrop news',
      country: 'Singapore',
      isSearch: true,
    };
    expect(matchCompiledCustomFilterRule(compiled[0]!, subject)).toBeNull();
    const hit = evaluateCompiledCustomFilterRules(compiled, subject);
    expect(hit).toEqual(matchCustomFilterRule(activeRule, subject));
    expect(hit?.ruleId).toBe('active');
    expect(hit?.action).toBe('fold');
    const enHit = evaluateCompiledCustomFilterRules(compiled, subject, 'en');
    expect(enHit?.reason).toContain('Rule:关键词');
    expect(enHit?.reason).toContain('bio:airdrop');
    expect(enHit?.reason).toContain('origin:Singapore');
  });
});
