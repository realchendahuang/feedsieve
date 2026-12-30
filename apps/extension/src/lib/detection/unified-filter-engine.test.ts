// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContentState } from '../content/page-state';
import { createTweetStatsStore } from '../insight/tweet-stats';
import {
  COMMUNITY_PACKS_STORAGE_KEY,
  type PackSubscriptionsState,
  type SubscribedPackRecord,
} from '../packs/pack-subscriptions';
import {
  CUSTOM_FILTER_RULES_KEY,
  precompileCustomFilterRules,
  type CustomFilterRule,
} from '../settings/custom-filter-rules';
import type { KeywordPackCatalog } from './keyword-packs';
import type { KeywordRuleSettings } from './keyword-rules';
import {
  CUSTOM_FOLD_ATTR,
  CUSTOM_MARK_ATTR,
  computeUnifiedFilterCounts,
  createUnifiedFilterController,
  evaluateSecondaryFilterMatch,
  loadUnifiedFilterSnapshot,
  subscribeUnifiedFilterSnapshot,
} from './unified-filter-engine';

type StorageChangeListener = (
  changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
  area: string,
) => void;

const SAMPLE_CATALOG: KeywordPackCatalog = {
  schema_version: 1,
  pack_version: '2026.12.30.1',
  generated_at: '2026-12-30T00:00:00Z',
  packs: [
    {
      id: 'adult_gray_traffic',
      name: { zh: '成人引流', en: 'Adult spam' },
      description: { zh: '成人灰产词库', en: 'Adult spam pack' },
      source_refs: ['test'],
      rules: [
        { id: 'rule_a', phrase: '同城约炮', name: { zh: '同城约炮', en: 'Escort' } },
        { id: 'rule_b', phrase: '加电报看片', name: { zh: '电报看片', en: 'TG spam' } },
      ],
    },
    {
      id: 'crypto_giveaway_scams',
      name: { zh: '币圈诈骗', en: 'Crypto scams' },
      description: { zh: '假空投词库', en: 'Fake airdrop pack' },
      source_refs: ['test'],
      rules: [{ id: 'rule_c', phrase: '空投翻倍', name: { zh: '空投翻倍', en: 'Airdrop scam' } }],
    },
  ],
};

function makeFilterPackRecord(
  id: string,
  enabled = true,
  action: 'mark' | 'fold' = 'fold',
): SubscribedPackRecord {
  return {
    id,
    kind: 'filter',
    enabled,
    pack: {
      schema_version: 1,
      id,
      kind: 'filter',
      version: '2026.12.30.1',
      name: { zh: '社区防引流包', en: 'Community Anti-Spam Pack' },
      description: { zh: '社区过滤包', en: 'Community filter pack' },
      category: 'traffic_impersonation',
      maintainer: { name: 'FeedSieve' },
      license: 'MIT',
      default_action: action,
      apply_to_following: false,
      update_interval_hours: 12,
      rules: [
        {
          id: 'promo-link',
          name: { zh: '推广话术', en: 'Promo text' },
          action,
          when: { field: 'text', op: 'contains', value: '免费领空投' },
        },
      ],
    },
    subscribedAt: 1_700_000_000_000,
    fetchedAt: 1_700_000_000_000,
    sourceUrl: `https://feedsieve.win/v1/packs/${id}.json`,
  };
}

let stored: Record<string, unknown>;
let storageListeners: StorageChangeListener[];

function setStorageAndNotify(patch: Record<string, unknown>): void {
  const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
  for (const [k, v] of Object.entries(patch)) {
    changes[k] = { oldValue: stored[k], newValue: v };
    stored[k] = v;
  }
  for (const listener of storageListeners.slice()) {
    listener(changes, 'local');
  }
}

beforeEach(() => {
  stored = {};
  storageListeners = [];
  document.body.replaceChildren();
  window.history.replaceState({}, '', '/home');
  vi.stubGlobal('browser', {
    storage: {
      local: {
        get: vi.fn(async (key: string | string[]) => {
          if (typeof key === 'string') return { [key]: stored[key] };
          const out: Record<string, unknown> = {};
          for (const k of key) out[k] = stored[k];
          return out;
        }),
        set: vi.fn(async (items: Record<string, unknown>) => {
          setStorageAndNotify(items);
        }),
        remove: vi.fn(async (key: string) => {
          delete stored[key];
        }),
      },
      onChanged: {
        addListener: vi.fn((fn: StorageChangeListener) => storageListeners.push(fn)),
        removeListener: vi.fn((fn: StorageChangeListener) => {
          storageListeners = storageListeners.filter((item) => item !== fn);
        }),
      },
    },
  });
});

afterEach(() => {
  document.body.replaceChildren();
  document.getElementById('feedsieve-custom-filter-styles')?.remove();
  vi.unstubAllGlobals();
});

describe('unified-filter-engine: snapshot & counts', () => {
  it('computeUnifiedFilterCounts 准确汇总三套过滤源的生效计数', () => {
    const keywordSettings: KeywordRuleSettings = {
      subscriptionDefaultsVersion: 4,
      subscribedCategoryIds: ['adult_gray_traffic'],
      disabledOfficialRuleIds: ['rule_b'],
      customRules: [{ id: 'c1', phrase: '刷单兼职', createdAt: 1 }],
    };
    const customRules: CustomFilterRule[] = [
      {
        id: 'r1',
        name: '低粉广告',
        enabled: true,
        action: 'mark',
        applyOn: 'all',
        maxFollowers: 50,
      },
      {
        id: 'r2',
        name: '已停用规则',
        enabled: false,
        action: 'fold',
        applyOn: 'all',
        maxFollowers: 10,
      },
    ];
    const packState: PackSubscriptionsState = {
      version: 1,
      indexCache: null,
      subscriptions: {
        'anti-airdrop': makeFilterPackRecord('anti-airdrop', true),
        'paused-pack': makeFilterPackRecord('paused-pack', false),
      },
    };

    const counts = computeUnifiedFilterCounts({
      keywordSettings,
      keywordCatalog: SAMPLE_CATALOG,
      customRules,
      packState,
    });

    expect(counts).toEqual({
      customKeywords: 1,
      officialKeywordRules: 1, // rule_a active, rule_b disabled, crypto pack unsubscribed
      enabledCustomRules: 1,
      totalCustomRules: 2,
      myRulesActive: 2, // 1 custom keyword + 1 enabled custom rule
      subscribedKeywordPacks: 1,
      enabledCommunityPacks: 1,
      packsActive: 2, // 1 official pack + 1 enabled community pack
      totalActive: 4, // 1 official + 1 custom keyword + 1 custom rule + 1 community pack
    });
  });

  it('loadUnifiedFilterSnapshot 与 subscribeUnifiedFilterSnapshot 兼容既有存储键并实时推送更新', async () => {
    stored.keywordRulesV1 = {
      subscriptionDefaultsVersion: 4,
      subscribedCategoryIds: ['adult_gray_traffic'],
      disabledOfficialRuleIds: [],
      customRules: [{ id: 'k1', phrase: '代开发票', createdAt: 10 }],
    };
    stored.keywordPacksSnapshotV2 = {
      pack_version: SAMPLE_CATALOG.pack_version,
      body: JSON.stringify(SAMPLE_CATALOG),
      synced_at: 100,
    };
    stored[CUSTOM_FILTER_RULES_KEY] = [
      {
        id: 'r1',
        name: '简介引流',
        enabled: true,
        action: 'mark',
        applyOn: 'all',
        bioContains: '加v',
      },
    ];
    stored[COMMUNITY_PACKS_STORAGE_KEY] = {
      version: 1,
      indexCache: null,
      subscriptions: {
        'anti-airdrop': makeFilterPackRecord('anti-airdrop', true, 'fold'),
      },
    };

    const initial = await loadUnifiedFilterSnapshot();
    expect(initial.counts.customKeywords).toBe(1);
    expect(initial.counts.enabledCustomRules).toBe(1);
    expect(initial.counts.enabledCommunityPacks).toBe(1);
    expect(initial.counts.myRulesActive).toBe(2);
    expect(initial.counts.packsActive).toBe(2);

    const updates: number[] = [];
    const unsub = subscribeUnifiedFilterSnapshot((snap) => {
      updates.push(snap.counts.enabledCustomRules);
    });

    setStorageAndNotify({
      [CUSTOM_FILTER_RULES_KEY]: [
        {
          id: 'r1',
          name: '简介引流',
          enabled: true,
          action: 'mark',
          applyOn: 'all',
          bioContains: '加v',
        },
        {
          id: 'r2',
          name: '新号折叠',
          enabled: true,
          action: 'fold',
          applyOn: 'all',
          maxAccountAgeDays: 7,
        },
      ],
    });
    await vi.waitFor(() => expect(updates).toEqual([2]));

    unsub();
    setStorageAndNotify({ [CUSTOM_FILTER_RULES_KEY]: [] });
    await new Promise((r) => setTimeout(r, 10));
    expect(updates).toEqual([2]);
  });
});

describe('unified-filter-engine: evaluateSecondaryFilterMatch', () => {
  it('自定义条件规则优先于社区订阅包，且豁免对象直接返回 null', () => {
    const compiled = precompileCustomFilterRules([
      {
        id: 'r-bio',
        name: '简介引流',
        enabled: true,
        action: 'mark',
        applyOn: 'all',
        bioContains: '私信领',
      },
    ]);
    const packs = [makeFilterPackRecord('anti-airdrop', true, 'fold')];

    // 豁免账号（本人/关注/白名单）一票跳过
    expect(
      evaluateSecondaryFilterMatch(compiled, packs, {
        handle: 'friend',
        bio: '私信领资料',
        text: '免费领空投',
        pathname: '/home',
        isSearch: false,
        isReply: false,
        isExempt: true,
        lang: 'zh',
        now: Date.now(),
      }),
    ).toBeNull();

    // 同时命中自定义规则和社区包时，自定义规则优先
    const customHit = evaluateSecondaryFilterMatch(compiled, packs, {
      handle: 'spammer',
      bio: '私信领资料',
      text: '免费领空投',
      pathname: '/home',
      isSearch: false,
      isReply: false,
      isExempt: false,
      lang: 'zh',
      now: Date.now(),
    });
    expect(customHit).toMatchObject({
      ruleId: 'r-bio',
      source: 'custom-rule',
      action: 'mark',
    });

    // 未命中自定义规则时落到社区订阅过滤包
    const packHit = evaluateSecondaryFilterMatch(compiled, packs, {
      handle: 'spammer2',
      bio: 'normal bio',
      text: '点击免费领空投',
      pathname: '/home',
      isSearch: false,
      isReply: false,
      isExempt: false,
      lang: 'zh',
      now: Date.now(),
    });
    expect(packHit).toMatchObject({
      ruleId: 'pack:anti-airdrop:promo-link',
      source: 'community-pack',
      action: 'fold',
    });
  });
});

describe('unified-filter-engine: createUnifiedFilterController', () => {
  it('单一控制器同时统一驱动关键词监听、自定义规则标黄、社区包折叠与生命周期清理', async () => {
    document.body.innerHTML = `
      <div data-testid="cellInnerDiv" id="cell-custom">
        <article data-testid="tweet">
          <div data-testid="User-Name"><a href="/bio_spam">@bio_spam</a></div>
          <a href="/bio_spam/status/101"><time>1m</time></a>
          <div data-testid="tweetText">普通推文</div>
        </article>
      </div>
      <div data-testid="cellInnerDiv" id="cell-pack">
        <article data-testid="tweet">
          <div data-testid="User-Name"><a href="/pack_spam">@pack_spam</a></div>
          <a href="/pack_spam/status/102"><time>1m</time></a>
          <div data-testid="tweetText">转发免费领空投</div>
        </article>
      </div>
    `;

    stored[CUSTOM_FILTER_RULES_KEY] = [
      {
        id: 'r1',
        name: '简介引流',
        enabled: true,
        action: 'mark',
        applyOn: 'all',
        bioContains: '进群',
      },
    ];
    stored[COMMUNITY_PACKS_STORAGE_KEY] = {
      version: 1,
      indexCache: null,
      subscriptions: {
        'anti-airdrop': makeFilterPackRecord('anti-airdrop', true, 'fold'),
      },
    };

    const state = createContentState();
    state.keywordCatalog = SAMPLE_CATALOG;
    state.recordBio('bio_spam', '主页加电报进群');
    const insightStore = createTweetStatsStore();
    const resetPageDecorations = vi.fn();
    const refreshKeywordHeuristics = vi.fn(async () => undefined);
    const requestRemoteSync = vi.fn();

    const controller = createUnifiedFilterController({
      state,
      insightStore,
      resetPageDecorations,
      refreshKeywordHeuristics,
      requestRemoteSync,
      isEnabled: () => true,
    });

    controller.start();
    await vi.waitFor(() => {
      expect(document.getElementById('cell-custom')?.getAttribute(CUSTOM_MARK_ATTR)).toBe('r1');
      expect(document.getElementById('cell-pack')?.getAttribute(CUSTOM_FOLD_ATTR)).toBe('1');
    });
    expect(refreshKeywordHeuristics).toHaveBeenCalledTimes(1);

    // 关键词设置变更经同一控制器同步更新 state.keywordHeuristics 并触发页面重置
    setStorageAndNotify({
      keywordRulesV1: {
        subscriptionDefaultsVersion: 4,
        subscribedCategoryIds: ['adult_gray_traffic'],
        disabledOfficialRuleIds: [],
        customRules: [{ id: 'c1', phrase: '新自定义词', createdAt: 1 }],
      },
    });
    expect(resetPageDecorations).toHaveBeenCalledTimes(1);
    expect(
      state.keywordHeuristics.some((rule) =>
        Boolean(rule.check({ handle: 'tester', text: '这是一条包含新自定义词的测试' })),
      ),
    ).toBe(true);

    // 回到前台统一刷新词库与远端同步
    controller.syncOnVisible();
    expect(requestRemoteSync).toHaveBeenCalledTimes(1);
    expect(refreshKeywordHeuristics).toHaveBeenCalledTimes(2);

    // stop 后清掉所有二级标黄/折叠标记并移除样式，且注销所有监听
    controller.stop();
    expect(document.getElementById('cell-custom')?.hasAttribute(CUSTOM_MARK_ATTR)).toBe(false);
    expect(document.getElementById('cell-pack')?.hasAttribute(CUSTOM_FOLD_ATTR)).toBe(false);
    expect(document.getElementById('feedsieve-custom-filter-styles')).toBeNull();
    expect(storageListeners).toHaveLength(0);
  });
});
