// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CONTRIBUTION_STATS_CACHE_KEY,
  CONTRIBUTION_STATS_CACHE_TTL_MS,
  getContributionStats,
  hasAnyContribution,
  syncLocalLabels,
} from './contribute';

let storage: Record<string, unknown>;
let fetchMock: ReturnType<typeof vi.fn>;

function resultResponse(items: Array<{ handle: string; status: string }>): Response {
  return new Response(JSON.stringify({ results: items }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  storage = {
    communitySettings: { enabled: true, strength: 'standard', autoContribute: true },
  };
  vi.stubGlobal('browser', {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: storage[key] })),
        set: vi.fn(async (patch: Record<string, unknown>) => Object.assign(storage, patch)),
      },
    },
    runtime: {
      getManifest: () => ({ version: '0.7.1' }),
    },
  });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

describe('本地黑白名单同步', () => {
  it('升级后补传历史黑名单与白名单，并以同步状态防止重复发送', async () => {
    storage.blockedAccounts = [
      { handle: 'old_block', xUserId: '123', blockedAt: 100 },
      {
        handle: 'rich_block',
        blockedAt: 200,
        category: 'copy_paste',
        contentFingerprint: '0123456789abcdef',
        linkDomains: ['spam.example'],
        detectionSource: 'manual',
        ruleId: 'weak-signal-combo',
        signalIds: ['weak-signal-combo'],
        evidencePostId: '1999999999999999999',
        tweetSnippet: '看简介 13800138000',
        displayName: '测试昵称',
        bio: '加我',
      },
    ];
    storage.allowlist = [
      {
        handle: 'legit_creator',
        xUserId: '456',
        addedAt: 300,
        detectionSource: 'heuristic',
        ruleId: 'default-name-digits',
        detectionReason: '正常账号',
      },
    ];
    fetchMock
      .mockResolvedValueOnce(
        resultResponse([
          { handle: 'old_block', status: 'recorded' },
          { handle: 'rich_block', status: 'recorded' },
        ]),
      )
      .mockResolvedValueOnce(resultResponse([{ handle: 'legit_creator', status: 'unknown' }]));

    await expect(syncLocalLabels()).resolves.toEqual({
      blocked: 2,
      allowed: 1,
      retracted: 0,
      pending: 0,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const reportBody = JSON.parse(
      (fetchMock.mock.calls[0]![1] as RequestInit).body as string,
    ) as Record<string, unknown>;
    expect(reportBody).toMatchObject({
      client_version: '0.7.1',
      reports: [
        { handle: 'old_block', x_user_id: '123', reason: 'other' },
        {
          handle: 'rich_block',
          reason: 'copy_paste',
          content_fingerprint: '0123456789abcdef',
          link_domains: ['spam.example'],
          detection_source: 'manual',
          rule_id: 'weak-signal-combo',
          signal_ids: ['weak-signal-combo'],
          evidence_post_id: '1999999999999999999',
          tweet_text: '看简介 13800138000',
          display_name: '测试昵称',
          bio: '加我',
        },
      ],
    });
    const rescueBody = JSON.parse(
      (fetchMock.mock.calls[1]![1] as RequestInit).body as string,
    ) as Record<string, unknown>;
    expect(rescueBody).toMatchObject({
      rescues: [
        {
          handle: 'legit_creator',
          x_user_id: '456',
          detection_source: 'heuristic',
          rule_id: 'default-name-digits',
          detection_reason: '正常账号',
        },
      ],
    });

    fetchMock.mockClear();
    await expect(syncLocalLabels()).resolves.toMatchObject({ pending: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('同一账号取较新的本地判断，删除名单后撤回当前票', async () => {
    storage.blockedAccounts = [{ handle: 'changed_mind', blockedAt: 100, category: 'other' }];
    storage.allowlist = [{ handle: 'changed_mind', addedAt: 200 }];
    fetchMock.mockResolvedValueOnce(
      resultResponse([{ handle: 'changed_mind', status: 'unknown' }]),
    );

    await syncLocalLabels();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toContain('/v1/rescues');

    storage.allowlist = [];
    fetchMock.mockResolvedValueOnce(
      resultResponse([{ handle: 'changed_mind', status: 'recorded' }]),
    );
    await syncLocalLabels();
    expect(String(fetchMock.mock.calls[1]![0])).toContain('/v1/reports');

    storage.blockedAccounts = [];
    fetchMock.mockResolvedValueOnce(
      resultResponse([{ handle: 'changed_mind', status: 'retracted' }]),
    );
    await expect(syncLocalLabels()).resolves.toMatchObject({ retracted: 1, pending: 0 });
    expect(String(fetchMock.mock.calls[2]![0])).toContain('/v1/labels/retract');
  });

  it('云端批量拉黑只执行用户动作，不把名单条目再次回灌成社区举报', async () => {
    storage.blockedAccounts = [
      {
        handle: 'cloud_spam',
        blockedAt: 100,
        category: 'other',
        origin: 'community-batch',
        communityVote: false,
      },
    ];
    storage.followingAllowlistV1 = [
      { handle: 'private_follow', protectedAt: 100, source: 'full-sync' },
    ];

    await expect(syncLocalLabels()).resolves.toEqual({
      blocked: 0,
      allowed: 0,
      retracted: 0,
      pending: 0,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('社区名单命中的确认拉黑（communityVote: false）不产生上报，也不补传', async () => {
    // 徽章「拉黑」/ 一键拉黑路径处理社区名单命中的账号时报 communityVote: false；
    // syncLocalLabels 必须把它当「采用既有结论」跳过 —— 升级补传 / 后台重试都不会回灌。
    storage.blockedAccounts = [
      {
        handle: 'in_list_user',
        blockedAt: 100,
        category: 'bot_spam',
        detectionSource: 'community-list',
        communityVote: false,
      },
    ];

    await expect(syncLocalLabels()).resolves.toEqual({
      blocked: 0,
      allowed: 0,
      retracted: 0,
      pending: 0,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('检测命中（manual + communityVote 缺省 true）正常上报并携带 detection_source', async () => {
    storage.blockedAccounts = [
      {
        handle: 'manual_confirm',
        blockedAt: 100,
        category: 'other',
        detectionSource: 'manual',
      },
    ];
    fetchMock.mockResolvedValueOnce(
      resultResponse([{ handle: 'manual_confirm', status: 'recorded' }]),
    );

    await expect(syncLocalLabels()).resolves.toEqual({
      blocked: 1,
      allowed: 0,
      retracted: 0,
      pending: 0,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toContain('/v1/reports');
    const reportBody = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string) as {
      reports: { handle: string; detection_source: string }[];
    };
    expect(reportBody.reports[0]).toMatchObject({
      handle: 'manual_confirm',
      detection_source: 'manual',
    });
  });

  it('429 限流按端点退避：冷却期内跳过重发且不阻塞其他端点，过期后恢复', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-13T10:00:00Z'));
      storage.blockedAccounts = [{ handle: 'limited_block', blockedAt: 100, category: 'other' }];
      storage.allowlist = [{ handle: 'allowed_user', addedAt: 200 }];

      // /v1/reports 返回 429 + 2 小时冷却；/v1/rescues 仍正常成功
      fetchMock
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: 'rate_limited', retry_after_ms: 2 * 3_600_000 }), {
            status: 429,
            headers: { 'content-type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(resultResponse([{ handle: 'allowed_user', status: 'unknown' }]));

      await expect(syncLocalLabels()).resolves.toEqual({
        blocked: 0,
        allowed: 1,
        retracted: 0,
        pending: 1,
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);

      // 1 小时后仍在冷却期内：不再请求 /v1/reports
      fetchMock.mockClear();
      vi.advanceTimersByTime(3_600_000);
      await expect(syncLocalLabels()).resolves.toEqual({
        blocked: 0,
        allowed: 0,
        retracted: 0,
        pending: 1,
      });
      expect(fetchMock).not.toHaveBeenCalled();

      // 冷却期结束后恢复同步
      vi.advanceTimersByTime(3_600_000 + 1_000);
      fetchMock.mockResolvedValueOnce(
        resultResponse([{ handle: 'limited_block', status: 'recorded' }]),
      );
      await expect(syncLocalLabels()).resolves.toEqual({
        blocked: 1,
        allowed: 0,
        retracted: 0,
        pending: 0,
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('社区贡献统计缓存与仅本地保护', () => {
  it('10 分钟 TTL 内命中本地缓存零请求，过期后再请求后端', async () => {
    storage.installationId = 'install-uuid-12345678';
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ reports: 12, adopted: 5, rescues: 2 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const t0 = 1_700_000_000_000;
    const first = await getContributionStats({ now: t0 });
    expect(first).toEqual({ reports: 12, adopted: 5, rescues: 2 });
    expect(hasAnyContribution(first)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(storage[CONTRIBUTION_STATS_CACHE_KEY]).toMatchObject({
      stats: { reports: 12, adopted: 5, rescues: 2 },
      fetchedAt: t0,
    });

    // 5 分钟后仍在 TTL 内：直接返回缓存，零网络请求
    const cached = await getContributionStats({ now: t0 + 5 * 60 * 1000 });
    expect(cached).toEqual({ reports: 12, adopted: 5, rescues: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 超过 10 分钟 TTL：重新请求后端并刷新缓存
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ reports: 15, adopted: 7, rescues: 3 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const refreshed = await getContributionStats({ now: t0 + CONTRIBUTION_STATS_CACHE_TTL_MS });
    expect(refreshed).toEqual({ reports: 15, adopted: 7, rescues: 3 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('仅本地模式（autoContribute=false）直接返回 null 且零网络请求', async () => {
    storage.installationId = 'install-uuid-12345678';
    storage.communitySettings = { enabled: true, strength: 'standard', autoContribute: false };

    await expect(getContributionStats()).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('全 0 统计判定为无贡献，用于界面静默隐藏', () => {
    expect(hasAnyContribution(null)).toBe(false);
    expect(hasAnyContribution({ reports: 0, adopted: 0, rescues: 0 })).toBe(false);
    expect(hasAnyContribution({ reports: 0, adopted: 1, rescues: 0 })).toBe(true);
  });
});
