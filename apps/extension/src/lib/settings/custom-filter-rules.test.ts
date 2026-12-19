import { describe, expect, it } from 'vitest';
import {
  evaluateCustomFilterRules,
  matchCustomFilterRule,
  normalizeCustomFilterRules,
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
});
