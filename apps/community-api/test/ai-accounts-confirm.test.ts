import { env } from 'cloudflare:workers';
import { eq, like, or } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIRM_DAILY_INSTALL, judgeAiAccount } from '../src/ai-accounts/judge';
import { listAiAccounts, lookupAiAccount } from '../src/ai-accounts/lookup';
import { getAiPublic } from '../src/ai-accounts/public-page';
import { listAiReviews, recordClientOutcome } from '../src/ai-accounts/review';
import { voteAiAccount } from '../src/ai-accounts/vote';
import { getDb } from '../src/db/client';
import {
  adminAuditLog,
  aiAccountVerdicts,
  aiAccountVotes,
  applications,
  meta,
  trainingSampleUsage,
} from '../src/db/schema';
import worker from '../src/index';

const A = 'install-aaaa-000001';
const B = 'install-bbbb-000002';
const IP_A = '198.51.100.11';
const IP_B = '203.0.113.22';

/** n 条回复证据；offset 让两份证据错开（不重合） */
function replies(n: number, offset = 0) {
  return Array.from({ length: n }, (_, i) => ({
    id: String(1_980_000_000_000_000_000n + BigInt(i + offset) * 1_258_291_200_000n),
    parent: `原帖 ${i + offset}`,
    text: `第 ${i + offset} 条回复`,
  }));
}

/** 当前测试注入的 Workers AI 绑定；判定默认走 workers-ai provider。 */
let activeAi: Ai | undefined;

function stubJev(score = 0.9) {
  const calls = { jev: 0 };
  const binding = {
    run: async () => {
      calls.jev += 1;
      return {
        model: 'jev-1.14.0',
        answers: { ai_account: { type: 'noul', noul: score } },
        usage: { input_tokens: 2000 },
      };
    },
  };
  activeAi = binding as unknown as Ai;
  return calls;
}

const keyed = () => ({ ...env, AI: activeAi }) as unknown as Cloudflare.Env;
const judge = (installation_id: string, handle: string, list = replies(10), ip?: string) =>
  judgeAiAccount(
    keyed(),
    { installation_id, handle, replies: list },
    ip ?? (installation_id === A ? IP_A : IP_B),
  );

beforeEach(async () => {
  activeAi = undefined;
  const db = getDb(env);
  await Promise.all([
    db.delete(aiAccountVerdicts),
    db.delete(aiAccountVotes),
    db.delete(applications),
    db.delete(adminAuditLog),
    db
      .delete(trainingSampleUsage)
      .where(
        or(
          like(trainingSampleUsage.identity, 'ai-check%'),
          like(trainingSampleUsage.identity, 'ai-outcome%'),
          like(trainingSampleUsage.identity, 'ai-vote%'),
        ),
      ),
    db
      .delete(meta)
      .where(or(like(meta.key, 'vendor_breaker:%'), like(meta.key, 'ai_check_lock:%'))),
  ]);
});
afterEach(() => vi.unstubAllGlobals());

describe('AI 判定交叉验证', () => {
  it('单人结论不公开；第二个安装交来重合证据就确认，不再花钱', async () => {
    const calls = stubJev(0.9);
    const first = await judge(A, 'target');
    expect(first.body).toMatchObject({ verdict: 'ai', confirmed: false });
    expect(await lookupAiAccount(env, 'target')).toMatchObject({
      public: false,
      pending: true,
      verdict: null,
      score: null,
    });
    expect(await listAiAccounts(env)).toEqual([]);

    // 本人再查：返回自己的结论
    expect((await judge(A, 'target')).body).toMatchObject({ verdict: 'ai', cached: true });

    const second = await judge(B, 'target', replies(10, 3));
    expect(second.body).toMatchObject({ verdict: 'ai', confirmed: true, cached: true });
    expect(calls.jev).toBe(1);
    expect(await lookupAiAccount(env, 'target')).toMatchObject({
      public: true,
      verdict: 'ai',
      score: 0.9,
    });
    expect(await listAiAccounts(env)).toEqual([['target', 0.9, 0]]);
  });

  it('证据不重合时独立重判：落在同一侧才确认，相反则仍不公开', async () => {
    stubJev(0.9);
    await judge(A, 'forged');
    vi.unstubAllGlobals();
    stubJev(0.1);
    const second = await judge(B, 'forged', replies(10, 50));
    expect(second.body).toMatchObject({ verdict: 'human', confirmed: false });
    expect(await lookupAiAccount(env, 'forged')).toMatchObject({ public: false });

    vi.unstubAllGlobals();
    stubJev(0.12);
    const third = await judge(A, 'forged', replies(10, 100));
    expect(third.body).toMatchObject({ verdict: 'human', confirmed: true });
  });

  it('真人票 ≥ 3 且领先：直接公开真人，从 AI 名单撤下，不再进维护者队列', async () => {
    stubJev(0.9);
    await judge(A, 'appealed');
    await judge(B, 'appealed');
    for (const id of ['install-h1-0000001', 'install-h2-0000002', 'install-h3-0000003']) {
      await voteAiAccount(
        { ...env },
        {
          installation_id: id,
          handle: 'appealed',
          vote: 'human',
        },
      );
    }
    expect(await lookupAiAccount(env, 'appealed')).toMatchObject({
      public: true,
      verdict: 'human',
      score: null,
      contested: false,
      under_review: false,
    });
    expect(await listAiAccounts(env)).toEqual([]);
    expect((await getAiPublic(env, 'appealed'))?.state).toBe('human');
  });

  it('Jev 判真人但社区 AI 票领先：按社区公开 AI，并进名单', async () => {
    stubJev(0.1);
    await judge(A, 'human_jev');
    await judge(B, 'human_jev');
    for (const id of ['install-a1-0000021', 'install-a2-0000022', 'install-a3-0000023']) {
      await voteAiAccount(
        { ...env },
        {
          installation_id: id,
          handle: 'human_jev',
          vote: 'ai',
        },
      );
    }
    expect(await lookupAiAccount(env, 'human_jev')).toMatchObject({
      public: true,
      verdict: 'ai',
      score: null,
      contested: false,
    });
    expect(await listAiAccounts(env)).toEqual([['human_jev', null, 1]]);
  });

  it('AI 票和真人票都 ≥ 3 且持平：社区争议中，不公开结论', async () => {
    stubJev(0.9);
    await judge(A, 'tied');
    await judge(B, 'tied');
    for (const id of ['install-a1-0000001', 'install-a2-0000002', 'install-a3-0000003']) {
      await voteAiAccount(
        { ...env },
        {
          installation_id: id,
          handle: 'tied',
          vote: 'ai',
        },
      );
    }
    for (const id of ['install-h1-0000011', 'install-h2-0000012', 'install-h3-0000013']) {
      await voteAiAccount(
        { ...env },
        {
          installation_id: id,
          handle: 'tied',
          vote: 'human',
        },
      );
    }
    expect(await lookupAiAccount(env, 'tied')).toMatchObject({
      public: false,
      verdict: null,
      contested: true,
      under_review: false,
    });
    expect(await listAiAccounts(env)).toEqual([]);
    expect((await getAiPublic(env, 'tied'))?.state).toBe('contested');
  });

  it('已验证的申诉不再暂停公开；仍然只看票数 + Jev', async () => {
    stubJev(0.9);
    await judge(A, 'claimed');
    await judge(B, 'claimed');
    await getDb(env).insert(applications).values({
      handle: 'claimed',
      kind: 'appeal',
      statement: '我是真人，回复都是自己写的',
      emailHash: 'x',
      status: 'verified',
      ipHash: 'y',
      createdAt: 1,
    });
    expect(await lookupAiAccount(env, 'claimed')).toMatchObject({
      under_review: false,
      public: true,
      verdict: 'ai',
    });
    expect(await listAiAccounts(env)).toEqual([['claimed', 0.9, 0]]);
  });

  it('社区投票进名单的账号也会下发（没有判定时分数为 null）', async () => {
    for (const id of ['install-v1-0000001', 'install-v2-0000002', 'install-v3-0000003']) {
      await voteAiAccount(
        { ...env },
        {
          installation_id: id,
          handle: 'voted',
          vote: 'ai',
        },
      );
    }
    expect(await listAiAccounts(env)).toEqual([['voted', null, 1]]);
  });

  it('名单接口带 ETag，未变化返回 304；失败统计只收已知类型', async () => {
    const first = await worker.fetch(
      new Request('https://api.example.com/v1/ai-accounts/list'),
      env,
    );
    expect(first.status).toBe(200);
    const etag = first.headers.get('etag')!;
    const again = await worker.fetch(
      new Request('https://api.example.com/v1/ai-accounts/list', {
        headers: { 'if-none-match': etag },
      }),
      env,
    );
    expect(again.status).toBe(304);
    expect(await recordClientOutcome(env, { outcome: 'narrow' })).toBe(true);
    expect(await recordClientOutcome(env, { outcome: 'whatever' })).toBe(false);
    expect((await listAiReviews(env)).outcomes).toMatchObject({ 'client:narrow': 1 });
  });

  it('公开结果页：单人结论只显示待复核，确认后给分数与档位；昵称头像随判定保存', async () => {
    stubJev(0.9);
    await judgeAiAccount(
      keyed(),
      {
        installation_id: A,
        handle: 'shared',
        replies: replies(10),
        display_name: '可可鸭',
        avatar_url: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg',
      },
      IP_A,
    );
    expect(await getAiPublic(env, '@Shared')).toMatchObject({
      handle: 'shared',
      state: 'pending',
      flavor: null,
      displayName: '可可鸭',
      avatarUrl: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg',
    });
    await judge(B, 'shared');
    const confirmed = await getAiPublic(env, 'shared');
    expect(confirmed).toMatchObject({
      state: 'public',
      flavor: { percent: 90, level: 'AI 感爆棚' },
    });
    expect(await getAiPublic(env, 'nobody_here')).toMatchObject({ state: 'none' });
    expect(await getAiPublic(env, 'bad handle!')).toBeNull();
  });

  it('防篡改：已确认缓存早退绝不覆写已有昵称/头像，仅原字段为空时补写并清洗 NUL', async () => {
    stubJev(0.9);
    await judgeAiAccount(
      keyed(),
      {
        installation_id: A,
        handle: 'protected_card',
        replies: replies(10),
        display_name: '原始昵称',
        avatar_url: 'https://pbs.twimg.com/profile_images/1/orig_normal.jpg',
      },
      IP_A,
    );
    // 重合确认时携带恶搞昵称/头像：不得覆写已有值
    await judgeAiAccount(
      keyed(),
      {
        installation_id: B,
        handle: 'protected_card',
        replies: replies(10),
        display_name: '广告篡改昵称',
        avatar_url: 'https://pbs.twimg.com/profile_images/9/evil_normal.jpg',
      },
      IP_B,
    );
    // 已确认缓存早退分支再次携带篡改昵称/头像：同样绝不覆写
    await judgeAiAccount(
      keyed(),
      {
        installation_id: 'install-cccc-000003',
        handle: 'protected_card',
        replies: replies(10),
        display_name: '再次篡改',
        avatar_url: 'https://pbs.twimg.com/profile_images/9/evil2_normal.jpg',
      },
      '192.0.2.99',
    );
    const [kept] = await getDb(env)
      .select({
        displayName: aiAccountVerdicts.displayName,
        avatarUrl: aiAccountVerdicts.avatarUrl,
      })
      .from(aiAccountVerdicts)
      .where(eq(aiAccountVerdicts.handle, 'protected_card'));
    expect(kept).toEqual({
      displayName: '原始昵称',
      avatarUrl: 'https://pbs.twimg.com/profile_images/1/orig_normal.jpg',
    });

    // 原字段为空时允许补写（带 NUL 清洗与 64 码点截断），补写后再次调用也不再覆写
    await judgeAiAccount(
      keyed(),
      { installation_id: A, handle: 'empty_profile', replies: replies(10) },
      IP_A,
    );
    await judgeAiAccount(
      keyed(),
      { installation_id: B, handle: 'empty_profile', replies: replies(10) },
      IP_B,
    );
    // 匿名脚本传空回复或伪造不重合回复，不得零门槛永久灌写空昵称/头像（含 submitter=null 服务端拉取记录）
    await judgeAiAccount(
      keyed(),
      {
        installation_id: 'install-anon-000006',
        handle: 'empty_profile',
        replies: [],
        display_name: '空回复垃圾广告',
        avatar_url: 'https://pbs.twimg.com/profile_images/9/spam_normal.jpg',
      },
      '192.0.2.66',
    );
    await judgeAiAccount(
      keyed(),
      {
        installation_id: 'install-anon-000007',
        handle: 'empty_profile',
        replies: replies(10, 90),
        display_name: '不重合假回复广告',
        avatar_url: 'https://pbs.twimg.com/profile_images/9/spam2_normal.jpg',
      },
      '192.0.2.67',
    );
    const [stillEmpty] = await getDb(env)
      .select({
        displayName: aiAccountVerdicts.displayName,
        avatarUrl: aiAccountVerdicts.avatarUrl,
      })
      .from(aiAccountVerdicts)
      .where(eq(aiAccountVerdicts.handle, 'empty_profile'));
    expect(stillEmpty).toEqual({ displayName: null, avatarUrl: null });

    // 原字段为空时，提交重合回复才允许补写（带 NUL 清洗与 64 码点截断），补写后再次调用也不再覆写
    await judgeAiAccount(
      keyed(),
      {
        installation_id: 'install-dddd-000004',
        handle: 'empty_profile',
        replies: replies(10),
        display_name: `补写\u0000${'名'.repeat(80)}`,
        avatar_url: 'https://pbs.twimg.com/profile_images/2/filled_normal.jpg',
      },
      '192.0.2.88',
    );
    await judgeAiAccount(
      keyed(),
      {
        installation_id: 'install-eeee-000005',
        handle: 'empty_profile',
        replies: replies(10),
        display_name: '第二次试图覆盖',
        avatar_url: 'https://pbs.twimg.com/profile_images/2/overwrite_normal.jpg',
      },
      '192.0.2.77',
    );
    // 服务端自拉（submitter=null）生成的空资料记录同样禁止空回复灌写；纯 NUL 文本回复被丢弃
    const nowS = Math.floor(Date.now() / 1000);
    await getDb(env)
      .insert(aiAccountVerdicts)
      .values({
        handle: 'server_empty',
        verdict: 'ai',
        score: 0.91,
        replyCount: 10,
        replyIds: JSON.stringify(replies(10).map((r) => r.id)),
        questionVersion: 5,
        judgedAt: nowS,
        expiresAt: nowS + 3600,
        submitter: null,
        confirmed: 1,
      });
    await judgeAiAccount(
      keyed(),
      {
        installation_id: 'install-anon-000008',
        handle: 'server_empty',
        replies: [],
        display_name: 'TikHub空回复灌写',
        avatar_url: 'https://pbs.twimg.com/profile_images/9/tik_normal.jpg',
      },
      '192.0.2.68',
    );
    const [srvEmpty] = await getDb(env)
      .select({
        displayName: aiAccountVerdicts.displayName,
        avatarUrl: aiAccountVerdicts.avatarUrl,
      })
      .from(aiAccountVerdicts)
      .where(eq(aiAccountVerdicts.handle, 'server_empty'));
    expect(srvEmpty).toEqual({ displayName: null, avatarUrl: null });

    const nulOnly = await judgeAiAccount(
      keyed(),
      {
        installation_id: A,
        handle: 'nul_replies',
        replies: Array.from({ length: 10 }, (_, i) => ({
          id: String(1_980_000_000_000_000_000n + BigInt(i) * 1000n),
          parent: '\u0000',
          text: '\u0000\u0000',
        })),
      },
      IP_A,
    );
    expect(nulOnly).toEqual({ status: 400, body: { error: 'insufficient_replies' } });

    const [filled] = await getDb(env)
      .select({
        displayName: aiAccountVerdicts.displayName,
        avatarUrl: aiAccountVerdicts.avatarUrl,
      })
      .from(aiAccountVerdicts)
      .where(eq(aiAccountVerdicts.handle, 'empty_profile'));
    expect(filled!.displayName).not.toContain('\u0000');
    expect(Array.from(filled!.displayName!)).toHaveLength(64);
    expect(filled!.displayName!.startsWith('补写名')).toBe(true);
    expect(filled!.avatarUrl).toBe('https://pbs.twimg.com/profile_images/2/filled_normal.jpg');
  });

  it('防伪造自证：同网段双 UUID 既不能靠重合确认，也不能靠独立重判自证上榜', async () => {
    const calls = stubJev(0.9);
    // A 从 198.51.100.11 提交
    const first = await judge(A, 'same_net_bot', replies(10), '198.51.100.11');
    expect(first.body).toMatchObject({ verdict: 'ai', confirmed: false });
    // B 从同一 /24 网段（198.51.100.99）交相同回复 → 禁止免模型重合确认，也禁止重判自证
    const second = await judge(B, 'same_net_bot', replies(10), '198.51.100.99');
    expect(second.body).toMatchObject({ verdict: 'ai', confirmed: false, cached: false });
    expect(calls.jev).toBe(2);
    expect(await lookupAiAccount(env, 'same_net_bot')).toMatchObject({ public: false });
  });

  it('防借真 tweetId 伪造文案：跨网段但回复文本哈希不一致时不触发重合确认；条数不足也不触发', async () => {
    const calls = stubJev(0.9);
    const original = replies(10);
    await judge(A, 'fake_text_bot', original, IP_A);

    // 跨网段，但只传 1 条重合回复（< MIN_REPLIES）→ 返回 400 insufficient_replies，不得确认
    const tooFew = await judge(B, 'fake_text_bot', original.slice(0, 1), IP_B);
    expect(tooFew).toEqual({ status: 400, body: { error: 'insufficient_replies' } });
    expect(await lookupAiAccount(env, 'fake_text_bot')).toMatchObject({ public: false });

    // 跨网段，相同 tweetId 但正文完全不同 → 重合文本哈希为 0，不能走免模型重合确认
    const tampered = original.map((r, i) => ({ ...r, text: `完全不同的伪造正文 ${i}` }));
    const mismatch = await judge(B, 'fake_text_bot', tampered, IP_B);
    expect(calls.jev).toBe(2);
    // 注意：此处若独立重判本身给真人文案会判 human（不确认），这里 stubJev 固定 0.9 属于独立重判走模型；
    // 关键验证是：没有走 cached: true 免模型重合确认路径！
    expect(mismatch.body).toMatchObject({ cached: false });
  });

  it('重合确认路径具备独立限流保护（超出每日确认配额返回 429）', async () => {
    stubJev(0.9);
    const seeded = await judge(A, 'rate_conf_bot', replies(10), IP_A);
    expect(seeded.status).toBe(200);
    const { hashInstallationId } = await import('../src/lib/hash');
    const bHash = await hashInstallationId(env.INSTALLATION_SALT, B);
    const today = new Date().toISOString().slice(0, 10);
    await getDb(env)
      .insert(trainingSampleUsage)
      .values({
        identity: `ai-check-confirm-install:${bHash}`,
        day: today,
        count: CONFIRM_DAILY_INSTALL,
      });

    const capped = await judge(B, 'rate_conf_bot', replies(10), IP_B);
    expect(capped).toEqual({ status: 429, body: { error: 'rate_limited' } });
    expect(await lookupAiAccount(env, 'rate_conf_bot')).toMatchObject({ public: false });
  });
});
