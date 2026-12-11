import { env } from 'cloudflare:workers';
import { sql, type SQL } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { getDb } from '../src/db/client';
import worker from '../src/index';
import { hashInstallationId, hashIp } from '../src/lib/hash';
import { POLICY } from '../src/reports';

const ORIGIN = 'https://api.example.com';

async function postRescues(body: unknown, ip?: string): Promise<Response> {
  return worker.fetch(
    new Request(`${ORIGIN}/v1/rescues`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(ip ? { 'cf-connecting-ip': ip } : {}),
      },
      body: JSON.stringify(body),
    }),
    env,
  );
}

async function postReports(installationId: string, handle: string): Promise<Response> {
  return worker.fetch(
    new Request(`${ORIGIN}/v1/reports`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        installation_id: installationId,
        reports: [{ handle, reason: 'bot_spam' }],
      }),
    }),
    env,
  );
}

async function first<T extends Record<string, unknown>>(query: SQL): Promise<T | null> {
  const [row] = await getDb(env).execute<T>(query);
  return (row ?? null) as T | null;
}

async function accountRow(handle: string) {
  return first<{ status: string; report_count: number; rescue_count: number }>(
    sql`SELECT status, report_count, rescue_count FROM accounts WHERE handle = ${handle}`,
  );
}

async function report3(handle: string): Promise<void> {
  const installs = [
    'rrrrrrrr-6001-4001-8000-rrrrrrrrrrrr',
    'rrrrrrrr-6002-4002-8000-rrrrrrrrrrrr',
    'rrrrrrrr-6003-4003-8000-rrrrrrrrrrrr',
  ];
  for (const id of installs) {
    const res = await postReports(id, handle);
    expect(res.status).toBe(200);
  }
}

describe('POST /v1/rescues', () => {
  it('records a rescue vote and increments rescue_count', async () => {
    await report3('rescue_me_user');
    const res = await postRescues({
      installation_id: 'ssssssss-7001-4001-8000-ssssssssssss',
      rescues: [{ handle: '@rescue_me_user' }],
    });
    expect(res.status).toBe(200);
    const body = await res.json<{ results: { status: string }[] }>();
    expect(body.results[0]!.status).toBe('recorded');

    const row = await accountRow('rescue_me_user');
    expect(row?.rescue_count).toBe(1);
  });

  it('dedupes per installation and reports unknown for unlisted accounts', async () => {
    await report3('rescue_dup_user');
    const id = 'ssssssss-7002-4002-8000-ssssssssssss';
    expect(
      (
        await (
          await postRescues({ installation_id: id, rescues: [{ handle: 'rescue_dup_user' }] })
        ).json<{ results: { status: string }[] }>()
      ).results[0]!.status,
    ).toBe('recorded');
    expect(
      (
        await (
          await postRescues({ installation_id: id, rescues: [{ handle: 'rescue_dup_user' }] })
        ).json<{ results: { status: string }[] }>()
      ).results[0]!.status,
    ).toBe('duplicate');

    const unknown = await (
      await postRescues({
        installation_id: 'ssssssss-7003-4003-8000-ssssssssssss',
        rescues: [{ handle: 'never_listed' }],
      })
    ).json<{ results: { status: string }[] }>();
    expect(unknown.results[0]!.status).toBe('unknown');
  });

  it('stores rule-level evidence for heuristic false positives without creating an account', async () => {
    const handle = 'legit_creator88';
    const res = await postRescues({
      installation_id: 'ssssssss-7010-4010-8010-ssssssssssss',
      client_version: '0.7.1',
      rescues: [
        {
          handle,
          detection_source: 'heuristic',
          rule_id: 'default-name-digits',
          detection_reason: '启发式：默认名 + 随机数字，疑似批量注册账号',
        },
      ],
    });
    expect(res.status).toBe(200);
    const body = await res.json<{ results: { status: string }[] }>();
    expect(body.results[0]!.status).toBe('unknown');

    const feedback = await first<{
      detection_source: string;
      rule_id: string;
      detection_reason: string;
      client_version: string;
    }>(
      sql`SELECT detection_source, rule_id, detection_reason, client_version
          FROM rescues WHERE handle = ${handle}`,
    );
    expect(feedback).toMatchObject({
      detection_source: 'heuristic',
      rule_id: 'default-name-digits',
      client_version: '0.7.1',
    });
    expect(feedback?.detection_reason).toContain('默认名');
    expect(await accountRow(handle)).toBeNull();
  });

  it('rejects malformed false-positive evidence', async () => {
    const base = {
      installation_id: 'ssssssss-7011-4011-8011-ssssssssssss',
    };
    expect(
      (
        await postRescues({
          ...base,
          rescues: [{ handle: 'valid_handle', detection_source: 'page-script' }],
        })
      ).status,
    ).toBe(200);
    const invalidSource = await (
      await postRescues({
        ...base,
        rescues: [{ handle: 'valid_handle', detection_source: 'page-script' }],
      })
    ).json<{ results: { status: string; error?: string }[] }>();
    expect(invalidSource.results[0]).toMatchObject({
      status: 'rejected',
      error: 'invalid_detection_source',
    });
  });

  it('stays out while net votes are below 3', async () => {
    const handle = 'rescue_demote';
    // 2 票本来就低于唯一入榜门槛；误标票继续降低净票数。
    await postReports('rrrrrrrr-6001-4001-8000-rrrrrrrrrrrr', handle);
    await postReports('rrrrrrrr-6002-4002-8000-rrrrrrrrrrrr', handle);
    expect((await accountRow(handle))?.status).toBe('new');

    const rescuers = [
      'ssssssss-7004-4004-8000-ssssssssssss',
      'ssssssss-7005-4005-8000-ssssssssssss',
    ];
    for (const id of rescuers) {
      const res = await postRescues({ installation_id: id, rescues: [{ handle }] });
      expect(res.status).toBe(200);
    }
    const row = await accountRow(handle);
    expect(row?.rescue_count).toBe(2);
    expect(row?.status).toBe('new');
  });

  it('a false-positive vote lowers net votes and a later block vote can restore the entry', async () => {
    const handle = 'owner_veto';
    await report3(handle);
    expect((await accountRow(handle))?.status).toBe('strong');

    await postRescues({
      installation_id: 'owner-test-install-0001',
      rescues: [{ handle }],
    });
    expect((await accountRow(handle))?.status).toBe('new');

    // 4 - 1 = 3，重新进入最终名单。
    await postReports('rrrrrrrr-6009-4009-8000-rrrrrrrrrrrr', handle);
    expect((await accountRow(handle))?.status).toBe('strong');
  });

  it('envelopes: empty array / oversized batch are rejected', async () => {
    expect(
      (await postRescues({ installation_id: 'ssssssss-7008-4008-8000-ssssssssss', rescues: [] }))
        .status,
    ).toBe(400);
    const many = Array.from({ length: 51 }, (_, i) => ({ handle: `u_${i}` }));
    expect(
      (await postRescues({ installation_id: 'ssssssss-7009-4009-8000-ssssssssss', rescues: many }))
        .status,
    ).toBe(413);
  });
});

describe('rescues 配额（原子条件 UPSERT）', () => {
  it('额度用满后新 handle 返回 429，已生效标签的重试不消耗额度', async () => {
    const raw = 'rescue-quota-install-001';
    const hash = await hashInstallationId(env.INSTALLATION_SALT, raw);
    const today = new Date().toISOString().slice(0, 10);

    // 先建立账号并投出第一张抢救票（消耗 1 单位）
    await postRescues({
      installation_id: raw,
      rescues: [{ handle: 'quota_done' }],
    });
    // 直接把今日额度注满（limit 50）
    await getDb(env).execute(
      sql`UPDATE installations SET rescues_day = ${today}, rescues_today = 50 WHERE id = ${hash}`,
    );

    // 已生效的 allowed 标签重试：幂等，不占额度
    const retry = await postRescues({
      installation_id: raw,
      rescues: [{ handle: '@quota_done' }],
    });
    expect(retry.status).toBe(200);
    expect((await retry.json<{ results: { status: string }[] }>()).results[0]!.status).toBe(
      'duplicate',
    );

    // 新 handle 需要新额度 → 429
    const capped = await postRescues({
      installation_id: raw,
      rescues: [{ handle: 'quota_capped' }],
    });
    expect(capped.status).toBe(429);
  });

  it('按 IP 限流（即使不断换随机 UUID）并落库截断 ip_net 哈希', async () => {
    const ip = '203.0.113.88';
    const today = new Date().toISOString().slice(0, 10);
    const ipHash = await hashIp(env.INSTALLATION_SALT, ip);

    // 先正常投 1 票：写入 ip_net（16 位 hex，不含明文 IP）且记录 ip_usage.rescues_today
    const okRes = await postRescues(
      {
        installation_id: 'rescue-ip-aaaa-0001',
        rescues: [{ handle: 'rescue_ipnet' }],
      },
      ip,
    );
    expect(okRes.status).toBe(200);
    const stored = await first<{ ip_net: string | null }>(
      sql`SELECT ip_net FROM rescues WHERE handle = 'rescue_ipnet'`,
    );
    expect(stored?.ip_net).toMatch(/^[0-9a-f]{16}$/);
    expect(stored?.ip_net).not.toContain('203.0');

    // 把该 IP 今日抢救额度注满 → 换全新随机 UUID 仍被 429 拦截
    await getDb(env).execute(sql`
      INSERT INTO ip_usage (ip_hash, day, reports_today, rescues_day, rescues_today)
      VALUES (${ipHash}, '', 0, ${today}, ${POLICY.dailyIpRescueLimit})
      ON CONFLICT (ip_hash) DO UPDATE SET rescues_day = excluded.rescues_day, rescues_today = excluded.rescues_today`);

    const blocked = await postRescues(
      {
        installation_id: 'rescue-ip-sybil-9999',
        rescues: [{ handle: 'rescue_ip_blk' }],
      },
      ip,
    );
    expect(blocked.status).toBe(429);
  });
});
