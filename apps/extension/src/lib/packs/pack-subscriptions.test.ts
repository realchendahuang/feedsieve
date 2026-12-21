import type { CommunityFilterPack, PacksIndex } from '@feedsieve/community-lists';
import { describe, expect, it, vi } from 'vitest';
import {
  COMMUNITY_PACKS_STORAGE_KEY,
  fetchPacksIndex,
  getPackSubscriptionsState,
  matchSubscribedPacks,
  refreshSubscribedPacks,
  setCommunityPackAction,
  setCommunityPackEnabled,
  subscribeCommunityPack,
  unsubscribeCommunityPack,
  type PackStorageArea,
  type SubscribedPackRecord,
} from './pack-subscriptions';

function createMemoryStorage(): PackStorageArea & { dump(): Record<string, unknown> } {
  const store: Record<string, unknown> = {};
  return {
    async get(key: string) {
      return key in store ? { [key]: store[key] } : {};
    },
    async set(items: Record<string, unknown>) {
      Object.assign(store, items);
    },
    dump() {
      return { ...store };
    },
  };
}

const SAMPLE_INDEX: PacksIndex = {
  schema_version: 1,
  generated_at: '2026-12-18T11:00:00.000Z',
  packs: [
    {
      id: 'zh_traffic_impersonation_shield',
      kind: 'filter',
      version: '2026.12.18.1',
      path: 'filters/zh-traffic-impersonation-shield.json',
      sha256: '76180d8364ab886d4304e3e2f00d65a5908d23ff5379f67d400ddac77b4998cd',
      name: { zh: '中文引流与仿冒号过滤增强包', en: 'Chinese Traffic Filter' },
      description: { zh: '仅标黄待核对，绝不自动拉黑。' },
      category: 'traffic_impersonation',
      maintainer: { name: 'FeedSieve Community', handle: 'realchendahuang' },
      license: 'MIT',
      item_count: 3,
      default_action: 'mark',
      official: true,
    },
    {
      id: 'reply_repeat_bait_zh',
      kind: 'filter',
      version: '2026.12.18.1',
      path: 'filters/reply-repeat-bait-zh.json',
      sha256: 'aa599417ed2ca1dd1a8bb11f0ed0fc2cf024d22a58d420f031be4539f19e1cdf',
      name: { zh: '评论区复读与签到水贴折叠包', en: 'Reply Repeat Folder' },
      description: { zh: '温和折叠模板复读。' },
      category: 'engagement_farming',
      maintainer: { name: 'FeedSieve Community', handle: 'realchendahuang' },
      license: 'MIT',
      item_count: 2,
      default_action: 'fold',
      official: true,
    },
  ],
};

const SAMPLE_FILTER_PACK: CommunityFilterPack = {
  schema_version: 1,
  kind: 'filter',
  id: 'zh_traffic_impersonation_shield',
  version: '2026.12.18.1',
  name: { zh: '中文引流与仿冒号过滤增强包', en: 'Chinese Traffic Filter' },
  description: { zh: '仅标黄待核对，绝不自动拉黑。' },
  category: 'traffic_impersonation',
  maintainer: { name: 'FeedSieve Community', handle: 'realchendahuang' },
  license: 'MIT',
  default_action: 'mark',
  apply_to_following: false,
  update_interval_hours: 12,
  exempt_handles: ['trusted_acct'],
  rules: [
    {
      id: 'traffic-dm-wechat-lead',
      name: { zh: '私信加微导流', en: 'WeChat DM funnel' },
      terms: ['私信', '加微', '免费领'],
      max_gap: 10,
      fields: ['text', 'bio'],
    },
    {
      id: 'traffic-telegram-regex',
      name: { zh: '电报暗号', en: 'Telegram lure' },
      fields: ['text'],
      regex: { pattern: '(?:电报|tg)[\\s:：@]{0,3}[A-Za-z0-9_]{5,20}', flags: 'i' },
    },
    {
      id: 'traffic-low-follower-rebate',
      name: { zh: '低粉丝返利空投', en: 'Low-follower rebate' },
      action: 'fold',
      when: {
        all: [
          { field: 'text', op: 'contains_any', value: ['稳赚不赔', '充U返利'] },
          {
            any: [
              { field: 'author.followers', op: 'lt', value: 1000 },
              { field: 'author.account_age_days', op: 'lt', value: 60 },
            ],
          },
        ],
      },
    },
  ],
};

function makeJsonRes(body: unknown, init: { status?: number; etag?: string } = {}): Response {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (init.etag) headers.set('etag', init.etag);
  return new Response(body === null ? null : JSON.stringify(body), {
    status: init.status ?? 200,
    headers,
  });
}

describe('pack-subscriptions (zero-permission catalog, ETag/TTL cache, safety validation)', () => {
  it('fetches index from feedsieve.win, caches by TTL, and negotiates ETag 304', async () => {
    const storage = createMemoryStorage();
    let clock = 1_766_055_000_000;
    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeJsonRes(SAMPLE_INDEX, { etag: '"idx-v1"' }))
      .mockResolvedValueOnce(new Response(null, { status: 304 }));

    // 首次拉取 -> updated
    const first = await fetchPacksIndex({ storage, fetchImpl: fetchSpy, now: () => clock });
    expect(first.status).toBe('updated');
    expect(first.index?.packs).toHaveLength(2);
    expect(first.etag).toBe('"idx-v1"');
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://feedsieve.win/v1/packs/index.json',
      expect.objectContaining({ credentials: 'omit' }),
    );

    // TTL 内再次请求 -> 命中本地缓存，零网络请求
    clock += 5 * 60 * 1000;
    const cached = await fetchPacksIndex({ storage, fetchImpl: fetchSpy, now: () => clock });
    expect(cached.status).toBe('cached');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // TTL 过期后带 If-None-Match -> 304 unchanged
    clock += 20 * 60 * 1000;
    const unchanged = await fetchPacksIndex({ storage, fetchImpl: fetchSpy, now: () => clock });
    expect(unchanged.status).toBe('unchanged');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const secondHeaders = fetchSpy.mock.calls[1]?.[1]?.headers as Record<string, string>;
    expect(secondHeaders['if-none-match']).toBe('"idx-v1"');
  });

  it('rejects malicious or invalid packs (auto_block, ReDoS, script keys) and never stores them', async () => {
    const storage = createMemoryStorage();
    const evilPack = {
      ...SAMPLE_FILTER_PACK,
      auto_block: true,
    };
    const fetchSpy = vi.fn<typeof fetch>().mockResolvedValueOnce(makeJsonRes(evilPack));

    const res = await subscribeCommunityPack('zh_traffic_impersonation_shield', {
      storage,
      fetchImpl: fetchSpy,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('invalid_pack');
    const state = await getPackSubscriptionsState({ storage });
    expect(Object.keys(state.subscriptions)).toHaveLength(0);

    // 拒绝非法 actionOverride（如 block）
    const badAction = await subscribeCommunityPack('zh_traffic_impersonation_shield', {
      storage,
      fetchImpl: fetchSpy,
      actionOverride: 'block' as unknown as 'mark',
    });
    expect(badAction.ok).toBe(false);
    expect(badAction.error).toBe('invalid_pack_action');
  });

  it('subscribes, toggles enable/action, refreshes with TTL/ETag, and unsubscribes cleanly', async () => {
    const storage = createMemoryStorage();
    let clock = 1_766_055_000_000;
    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeJsonRes(SAMPLE_FILTER_PACK, { etag: '"pack-v1"' }))
      .mockResolvedValueOnce(new Response(null, { status: 304 }));

    const subRes = await subscribeCommunityPack('zh_traffic_impersonation_shield', {
      storage,
      fetchImpl: fetchSpy,
      now: () => clock,
    });
    expect(subRes.ok).toBe(true);
    expect(subRes.record?.enabled).toBe(true);
    expect(subRes.record?.etag).toBe('"pack-v1"');

    // 切换动作仅允许 mark / fold
    const updatedAction = await setCommunityPackAction('zh_traffic_impersonation_shield', 'fold', {
      storage,
    });
    expect(updatedAction?.actionOverride).toBe('fold');
    const rejectedAction = await setCommunityPackAction(
      'zh_traffic_impersonation_shield',
      'block' as unknown as 'mark',
      { storage },
    );
    expect(rejectedAction).toBeNull();

    // TTL 内刷新直接跳过
    const skipRefresh = await refreshSubscribedPacks({
      storage,
      fetchImpl: fetchSpy,
      now: () => clock + 60_000,
    });
    expect(skipRefresh.skipped).toBe(1);
    expect(skipRefresh.checked).toBe(0);

    // 超过 12h TTL 刷新走 If-None-Match -> 304 unchanged
    const etagRefresh = await refreshSubscribedPacks({
      storage,
      fetchImpl: fetchSpy,
      now: () => clock + 13 * 60 * 60 * 1000,
    });
    expect(etagRefresh.checked).toBe(1);
    expect(etagRefresh.unchanged).toBe(1);

    // 禁用与退订
    const disabled = await setCommunityPackEnabled('zh_traffic_impersonation_shield', false, {
      storage,
    });
    expect(disabled?.enabled).toBe(false);
    expect(await unsubscribeCommunityPack('zh_traffic_impersonation_shield', { storage })).toBe(
      true,
    );
    expect(Object.keys((await getPackSubscriptionsState({ storage })).subscriptions)).toHaveLength(
      0,
    );
    expect(storage.dump()[COMMUNITY_PACKS_STORAGE_KEY]).toBeTruthy();
  });
});

describe('matchSubscribedPacks pure matcher', () => {
  const enabledSub: SubscribedPackRecord = {
    id: SAMPLE_FILTER_PACK.id,
    kind: 'filter',
    enabled: true,
    pack: SAMPLE_FILTER_PACK,
    subscribedAt: 1_766_055_000_000,
    fetchedAt: 1_766_055_000_000,
    sourceUrl: 'https://feedsieve.win/v1/packs/zh_traffic_impersonation_shield.json',
  };

  it('matches terms+max_gap, safe regex, and structured when AST with non-reportable mark/fold actions', () => {
    const termsHit = matchSubscribedPacks(
      {
        handle: 'spammer01',
        text: '想看资料请私信我加微马上免费领完整版',
      },
      [enabledSub],
    );
    expect(termsHit).not.toBeNull();
    expect(termsHit?.ruleId).toBe('traffic-dm-wechat-lead');
    expect(termsHit?.action).toBe('mark');
    expect(termsHit?.reportable).toBe(false);
    expect(termsHit?.autoBlockAllowed).toBe(false);

    const regexHit = matchSubscribedPacks(
      {
        handle: 'spammer02',
        text: '联系电报: fast_airdrop99',
      },
      [enabledSub],
    );
    expect(regexHit?.ruleId).toBe('traffic-telegram-regex');
    expect(regexHit?.action).toBe('mark');

    const whenHit = matchSubscribedPacks(
      {
        handle: 'spammer03',
        text: '充U返利每天翻倍',
        author: { followers: 120, accountAgeDays: 10 },
      },
      [enabledSub],
    );
    expect(whenHit?.ruleId).toBe('traffic-low-follower-rebate');
    expect(whenHit?.action).toBe('fold');
    expect(whenHit?.reportable).toBe(false);
    expect(whenHit?.autoBlockAllowed).toBe(false);

    // 不满足作者低粉/新号条件时不误伤
    const highFollowerSafe = matchSubscribedPacks(
      {
        handle: 'analyst_pro',
        text: '警惕充U返利骗局',
        author: { followers: 50_000, accountAgeDays: 1_200 },
      },
      [enabledSub],
    );
    expect(highFollowerSafe).toBeNull();
  });

  it('automatically skips following, allowlisted, self, exempt handles, and disabled packs', () => {
    const spamPost = {
      handle: 'friend_user',
      text: '联系电报: fast_airdrop99',
    };

    expect(matchSubscribedPacks({ ...spamPost, isFollowing: true }, [enabledSub])).toBeNull();
    expect(matchSubscribedPacks({ ...spamPost, isAllowlisted: true }, [enabledSub])).toBeNull();
    expect(matchSubscribedPacks({ ...spamPost, isSelf: true }, [enabledSub])).toBeNull();
    expect(matchSubscribedPacks({ ...spamPost, handle: 'trusted_acct' }, [enabledSub])).toBeNull();
    expect(matchSubscribedPacks(spamPost, [{ ...enabledSub, enabled: false }])).toBeNull();
  });

  it('respects actionOverride strictly within mark/fold', () => {
    const overrideSub: SubscribedPackRecord = {
      ...enabledSub,
      actionOverride: 'fold',
    };
    const hit = matchSubscribedPacks({ handle: 'spammer04', text: '联系电报: fast_airdrop99' }, [
      overrideSub,
    ]);
    expect(hit?.action).toBe('fold');
    expect(hit?.autoBlockAllowed).toBe(false);
  });

  it('serializes concurrent pack state mutations without dropping updates', async () => {
    const store: Record<string, unknown> = {
      [COMMUNITY_PACKS_STORAGE_KEY]: {
        version: 1,
        indexCache: null,
        subscriptions: {
          [enabledSub.id]: enabledSub,
        },
      },
    };
    const slowStorage = {
      async get(key: string): Promise<Record<string, unknown>> {
        await new Promise((r) => setTimeout(r, 5));
        return key in store ? { [key]: structuredClone(store[key]) } : {};
      },
      async set(items: Record<string, unknown>): Promise<void> {
        await new Promise((r) => setTimeout(r, 5));
        Object.assign(store, structuredClone(items));
      },
    };
    await Promise.all([
      setCommunityPackEnabled(enabledSub.id, false, { storage: slowStorage }),
      setCommunityPackAction(enabledSub.id, 'fold', { storage: slowStorage }),
    ]);
    const finalState = await getPackSubscriptionsState({ storage: slowStorage });
    expect(finalState.subscriptions[enabledSub.id]?.enabled).toBe(false);
    expect(finalState.subscriptions[enabledSub.id]?.actionOverride).toBe('fold');
  });
});
