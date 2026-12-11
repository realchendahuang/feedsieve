import { env } from 'cloudflare:workers';
import { like, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  voteAiAccount,
  tallyVotes,
  AI_LIST_MIN_VOTES,
  VOTE_DAILY,
  VOTE_IP_DAILY,
} from '../src/ai-accounts/vote';
import { getDb } from '../src/db/client';
import { aiAccountVotes, ipUsage, trainingSampleUsage } from '../src/db/schema';
import worker from '../src/index';
import { hashIp } from '../src/lib/hash';

const H = 'suspectbot';

beforeEach(async () => {
  const db = getDb(env);
  await Promise.all([
    db.delete(aiAccountVotes),
    db.delete(ipUsage),
    db.delete(trainingSampleUsage).where(like(trainingSampleUsage.identity, 'ai-vote%')),
  ]);
});

const vote = (installation_id: string, handle: string, v: 'ai' | 'human', ip?: string) =>
  voteAiAccount({ ...env }, { installation_id, handle, vote: v }, ip);

describe('POST /v1/ai-accounts/vote', () => {
  it('校验入参', async () => {
    expect((await vote('x', H, 'ai')).status).toBe(400);
    expect((await vote('install-0001-abcdef', 'bad!', 'ai')).status).toBe(400);
    expect(
      (
        await voteAiAccount(
          { ...env },
          {
            installation_id: 'install-0001-abcdef',
            handle: H,
            vote: 'maybe',
          },
        )
      ).status,
    ).toBe(400);
  });

  it('需要 ≥3 独立安装 ai 票且过半才进公共名单', async () => {
    const r1 = await vote('install-aaaa-0001', H, 'ai');
    expect(r1.body).toMatchObject({ ai_count: 1, human_count: 0, listed: false });
    await vote('install-bbbb-0002', H, 'ai');
    const r3 = await vote('install-cccc-0003', H, 'ai');
    expect(r3.body).toMatchObject({ ai_count: AI_LIST_MIN_VOTES, human_count: 0, listed: true });
  });

  it('human 票追平即撤出名单', async () => {
    await vote('install-aaaa-0001', H, 'ai');
    await vote('install-bbbb-0002', H, 'ai');
    await vote('install-cccc-0003', H, 'ai');
    await vote('install-dddd-0004', H, 'human');
    await vote('install-eeee-0005', H, 'human');
    const tied = await vote('install-ffff-0006', H, 'human');
    expect(tied.body).toMatchObject({ ai_count: 3, human_count: 3, listed: false });
  });

  it('同一安装改票覆盖，不重复计数', async () => {
    await vote('install-aaaa-0001', H, 'ai');
    const changed = await vote('install-aaaa-0001', H, 'human');
    expect(changed.body).toMatchObject({ ai_count: 0, human_count: 1 });
    const tally = await tallyVotes({ ...env }, H);
    expect(tally).toMatchObject({ ai_count: 0, human_count: 1 });
  });

  it('改票不计入每日限额，只有首次对某账号投票才计', async () => {
    const inst = 'install-rate-0001';
    for (let i = 0; i < VOTE_DAILY; i++) {
      const r = await vote(inst, `bot${i}`, 'ai');
      expect(r.status).toBe(200);
    }
    // 对已投过的账号改票仍可用（不计新额度）
    const rechange = await vote(inst, 'bot0', 'human');
    expect(rechange.status).toBe(200);
    // 对新账号投票超限
    const over = await vote(inst, 'bot_new', 'ai');
    expect(over).toEqual({ status: 429, body: { error: 'rate_limited' } });
  });

  it('HTTP 路由可用且不缓存', async () => {
    const response = await worker.fetch(
      new Request('https://api.example.com/v1/ai-accounts/vote', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ installation_id: 'install-http-0001', handle: H, vote: 'ai' }),
      }),
      env,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toMatchObject({ handle: H, ai_count: 1 });
  });

  it('单 IP 刷票被拦截：不入公共名单、不推翻公开判定，且受 IP 日限流约束', async () => {
    const { listAiAccounts, lookupAiAccount } = await import('../src/ai-accounts/lookup');
    const sameNet = '203.0.113.';
    // 单网段 3 个不同 UUID 投 ai：计入票数但不满足多网段独立性 → listed=false，不进公开名单
    for (let i = 1; i <= 3; i += 1) {
      const r = await vote(`install-snet-000${i}`, 'sybil_ai', 'ai', `${sameNet}${10 + i}`);
      expect(r.status).toBe(200);
    }
    expect(await tallyVotes({ ...env }, 'sybil_ai')).toMatchObject({
      ai_count: 3,
      human_count: 0,
      listed: false,
    });
    expect(await listAiAccounts(env)).toEqual([]);
    expect(await lookupAiAccount(env, 'sybil_ai')).toMatchObject({ public: false, verdict: null });

    // 来自另一个 /24 网段的第 4 票补齐多网段独立性 → listed=true
    const multi = await vote('install-snet-0004', 'sybil_ai', 'ai', '198.51.100.5');
    expect(multi.body).toMatchObject({ ai_count: 4, listed: true });
    expect(await listAiAccounts(env)).toEqual([['sybil_ai', null, 1]]);

    // IP 日限流：注满该 IP 今日投票额度后，换全新随机 UUID 仍返回 429
    const cappedIp = '192.0.2.55';
    const ipHash = await hashIp(env.INSTALLATION_SALT, cappedIp);
    const today = new Date().toISOString().slice(0, 10);
    await getDb(env).execute(sql`
      INSERT INTO ip_usage (ip_hash, day, reports_today, ai_votes_day, ai_votes_today)
      VALUES (${ipHash}, '', 0, ${today}, ${VOTE_IP_DAILY})`);
    const limited = await worker.fetch(
      new Request('https://api.example.com/v1/ai-accounts/vote', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': cappedIp },
        body: JSON.stringify({
          installation_id: 'install-brand-new-9999',
          handle: 'another_bot',
          vote: 'ai',
        }),
      }),
      env,
    );
    expect(limited.status).toBe(429);
  });

  it('单调性与双向单 IP 抵消防御：无效单 IP 刷票既抵消不了合法多网段 AI 票，也复活不了已平反真人号', async () => {
    const { listAiAccounts, lookupAiAccount } = await import('../src/ai-accounts/lookup');
    const { aiAccountVerdicts } = await import('../src/db/schema');
    await getDb(env).delete(aiAccountVerdicts);

    // 1) 历史 ≥2 旧 AI 票（ip_net IS NULL）+ 单网段新增 2 票：单调保持 listed=true
    const nowS = Math.floor(Date.now() / 1000);
    await getDb(env)
      .insert(aiAccountVotes)
      .values([
        {
          handle: 'legacy_ai',
          installationId: 'leg-1',
          vote: 'ai',
          createdAt: nowS,
          updatedAt: nowS,
        },
        {
          handle: 'legacy_ai',
          installationId: 'leg-2',
          vote: 'ai',
          createdAt: nowS,
          updatedAt: nowS,
        },
        {
          handle: 'legacy_ai',
          installationId: 'leg-3',
          vote: 'ai',
          createdAt: nowS,
          updatedAt: nowS,
        },
      ]);
    await vote('install-add-0001', 'legacy_ai', 'ai', '203.0.113.11');
    await vote('install-add-0002', 'legacy_ai', 'ai', '203.0.113.12');
    expect(await tallyVotes({ ...env }, 'legacy_ai')).toMatchObject({ ai_count: 5, listed: true });

    // 2) 合法多网段 3 张 AI 票入榜后，单 IP 刷 4 张无效 human 票：不可抵消合法 AI 阵营
    await vote('install-ok-0001', 'legit_ai', 'ai', '198.51.10.1');
    await vote('install-ok-0002', 'legit_ai', 'ai', '198.51.11.1');
    await vote('install-ok-0003', 'legit_ai', 'ai', '198.51.12.1');
    for (let i = 1; i <= 4; i += 1) {
      await vote(`install-sh-000${i}`, 'legit_ai', 'human', `203.0.113.${40 + i}`);
    }
    expect(await tallyVotes({ ...env }, 'legit_ai')).toMatchObject({
      ai_count: 3,
      human_count: 4,
      listed: true,
    });
    expect(await lookupAiAccount(env, 'legit_ai')).toMatchObject({
      public: true,
      verdict: 'ai',
      contested: false,
    });
    expect((await listAiAccounts(env)).map((e) => e[0])).toContain('legit_ai');

    // 3) 已确认模型 AI 判定被多网段 3 张真人票平反后，单 IP 刷 3/4 张无效 ai 票：
    //    lookup / list 两处视图完全一致，均保持真人平反、不可复活
    await getDb(env)
      .insert(aiAccountVerdicts)
      .values({
        handle: 'cleared_human',
        verdict: 'ai',
        score: 0.92,
        replyCount: 10,
        questionVersion: 5,
        judgedAt: nowS,
        expiresAt: nowS + 3600,
        confirmed: 1,
      });
    await vote('install-hm-0001', 'cleared_human', 'human', '198.51.20.1');
    await vote('install-hm-0002', 'cleared_human', 'human', '198.51.21.1');
    await vote('install-hm-0003', 'cleared_human', 'human', '198.51.22.1');
    for (let i = 1; i <= 4; i += 1) {
      await vote(`install-sa-000${i}`, 'cleared_human', 'ai', `203.0.113.${60 + i}`);
    }
    expect(await lookupAiAccount(env, 'cleared_human')).toMatchObject({
      public: true,
      verdict: 'human',
      contested: false,
    });
    expect((await listAiAccounts(env)).map((e) => e[0])).not.toContain('cleared_human');
    await getDb(env).delete(aiAccountVerdicts);
  });
});

describe('GET /v1/ai-accounts/:handle', () => {
  it('没有判定时 verdict 为 null，带票数；有判定时返回节奏', async () => {
    const { lookupAiAccount } = await import('../src/ai-accounts/lookup');
    const { aiAccountVerdicts } = await import('../src/db/schema');
    await getDb(env).delete(aiAccountVerdicts);
    await vote('install-aaaa-0001', H, 'ai');
    const empty = await lookupAiAccount(env, H);
    expect(empty).toMatchObject({ verdict: null, expired: false, votes: { ai_count: 1 } });

    const nowS = Math.floor(Date.now() / 1000);
    await getDb(env)
      .insert(aiAccountVerdicts)
      .values({
        handle: H,
        verdict: 'ai',
        score: 0.9,
        replyCount: 12,
        rhythm: JSON.stringify({ fast: 0.1, short: 0, cv: 0.3, median_gap: 300 }),
        questionVersion: 5,
        judgedAt: nowS,
        expiresAt: nowS + 100,
        confirmed: 1,
      });
    const response = await worker.fetch(
      new Request(`https://api.example.com/v1/ai-accounts/${H.toUpperCase()}`),
      env,
    );
    expect(response.headers.get('cache-control')).toContain('s-maxage=60');
    expect(await response.json()).toMatchObject({
      verdict: 'ai',
      score: 0.9,
      expired: false,
      rhythm: { median_gap: 300 },
    });
    expect((await lookupAiAccount(env, H, (nowS + 200) * 1000))?.expired).toBe(true);
    await getDb(env).delete(aiAccountVerdicts);
  });
});
