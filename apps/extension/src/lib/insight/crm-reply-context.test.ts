import { describe, expect, it } from 'vitest';
import { buildAccountNoteIndex } from '../crm/account-notes';
import type { InteractionSummary } from '../crm/interaction-memory';
import { buildCrmReplyContext } from './crm-reply-context';
import { createTweetStatsStore } from './tweet-stats';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);

describe('buildCrmReplyContext（本地 CRM → replyOpportunityV2 上下文）', () => {
  const noteIndex = buildAccountNoteIndex({
    tags: {
      t_core: { id: 't_core', label: '核心互关', color: 'blue', createdAt: 1, updatedAt: 1 },
      t_work: { id: 't_work', label: '产品同行', color: 'teal', createdAt: 1, updatedAt: 1 },
    },
    notes: {
      'h:corefriend': {
        id: 'h:corefriend',
        handle: 'corefriend',
        alias: '老王',
        tagIds: ['t_core'],
        note: '长期互推',
        createdAt: 1,
        updatedAt: 1,
      },
      'h:targetdev': {
        id: 'h:targetdev',
        handle: 'targetdev',
        tagIds: ['t_work'],
        note: '独立开发者',
        createdAt: 1,
        updatedAt: 1,
      },
    },
  });

  const interactions = new Map<string, InteractionSummary>([
    [
      'corefriend',
      {
        handle: 'corefriend',
        meToThem: 3,
        themToMe: 4,
        firstAt: NOW - 40 * DAY,
        lastAt: NOW - 14 * DAY,
        recent: [],
        seenPostIds: [],
      },
    ],
    [
      'recentfriend',
      {
        handle: 'recentfriend',
        meToThem: 2,
        themToMe: 2,
        firstAt: NOW - 20 * DAY,
        lastAt: NOW - 6 * HOUR,
        recent: [],
        seenPostIds: [],
      },
    ],
    [
      'onceguy',
      {
        handle: 'onceguy',
        meToThem: 1,
        themToMe: 0,
        firstAt: NOW - 5 * DAY,
        lastAt: NOW - 5 * DAY,
        recent: [],
        seenPostIds: [],
      },
    ],
  ]);

  it('精准区分核心互关 / 目标人脉 / 熟人互动 / 普通蓝V，并计算距上次互动天数', () => {
    expect(
      buildCrmReplyContext({
        handle: 'corefriend',
        verified: true,
        noteIndex,
        interactions,
        now: NOW,
      }),
    ).toEqual({
      tier: 'core_mutual',
      isBlueVerified: true,
      daysSinceLastInteraction: 14,
    });

    expect(
      buildCrmReplyContext({
        handle: 'targetdev',
        verified: false,
        noteIndex,
        interactions,
        now: NOW,
      }),
    ).toEqual({
      tier: 'target_contact',
      isBlueVerified: false,
    });

    expect(
      buildCrmReplyContext({
        handle: 'onceguy',
        noteIndex,
        interactions,
        now: NOW,
      }),
    ).toEqual({
      tier: 'acquaintance',
      daysSinceLastInteraction: 5,
    });

    expect(
      buildCrmReplyContext({
        handle: 'stranger',
        verified: false,
        noteIndex,
        interactions,
        now: NOW,
      }),
    ).toBeUndefined();
  });

  it('在 TweetStatsStore 的「回复机会」排序中精准浮出核心蓝 V 好友与久未联系目标，并计算事前爆款 2.0', () => {
    const store = createTweetStatsStore();
    const createdAt = NOW - 2 * HOUR;
    // 两条流量和回复数完全相同的热帖：stranger vs corefriend（核心蓝V + 14天未互动）vs recentfriend（6小时前刚互动）
    store.recordTweet(
      {
        postId: '1001',
        handle: 'stranger',
        createdAt,
        views: 20_000,
        likes: 300,
        replies: 10,
        verified: false,
      },
      NOW,
    );
    store.recordTweet(
      {
        postId: '1002',
        handle: 'corefriend',
        createdAt,
        views: 20_000,
        likes: 300,
        replies: 10,
        verified: true,
      },
      NOW,
    );
    store.recordTweet(
      {
        postId: '1003',
        handle: 'recentfriend',
        createdAt,
        views: 20_000,
        likes: 300,
        replies: 10,
        verified: false,
      },
      NOW,
    );

    // 另外放入一条高藏赞剪刀差 + 加速起飞的事前爆款帖（即使流速还没破 1000/h 也能提前浮出）
    store.recordAuthor({ handle: 'risingstar', followers: 1_500 });
    store.recordTweet(
      {
        postId: '2001',
        handle: 'risingstar',
        createdAt: NOW - 2 * HOUR,
        views: 800,
        likes: 120,
        bookmarks: 110,
        replies: 35,
        quotes: 18,
      },
      NOW - 40 * 60_000,
    );
    store.recordTweet(
      {
        postId: '2001',
        handle: 'risingstar',
        createdAt: NOW - 2 * HOUR,
        views: 1_300,
        likes: 180,
        bookmarks: 165,
        replies: 50,
        quotes: 26,
      },
      NOW - 20 * 60_000,
    );
    store.recordTweet(
      {
        postId: '2001',
        handle: 'risingstar',
        createdAt: NOW - 2 * HOUR,
        views: 3_500,
        likes: 340,
        bookmarks: 320,
        replies: 85,
        quotes: 40,
      },
      NOW,
    );

    const list = store.hotList(NOW, 'opportunity', 20, {
      getCrmContext: (handle, verified) =>
        buildCrmReplyContext({ handle, verified, noteIndex, interactions, now: NOW }),
      getAuthorMedianViews: (handle) => (handle === 'risingstar' ? 500 : undefined),
    });

    const coreIdx = list.findIndex((item) => item.postId === '1002');
    const recentIdx = list.findIndex((item) => item.postId === '1003');
    const strangerIdx = list.findIndex((item) => item.postId === '1001');
    expect(coreIdx).toBeGreaterThanOrEqual(0);
    expect(coreIdx).toBeLessThan(recentIdx);
    expect(recentIdx).toBeLessThan(strangerIdx);

    const coreItem = list[coreIdx]!;
    expect(coreItem.opportunity?.crmMultiplier).toBeGreaterThan(1.8);
    expect(coreItem.opportunity?.factors.some((f) => f.key === 'crm_tier')).toBe(true);
    expect(coreItem.opportunity?.factors.some((f) => f.key === 'crm_cooldown')).toBe(true);

    const preViralItem = store.insight('2001', NOW, {
      getAuthorMedianViews: () => 500,
    });
    expect(preViralItem?.preViral?.stage).toBe('breakout');
    expect(preViralItem?.preViral?.label).toBeTruthy();
  });
});
