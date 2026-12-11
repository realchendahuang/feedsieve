import { env } from 'cloudflare:workers';
import { sql, type SQL } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { getDb } from '../src/db/client';
import worker from '../src/index';
import { POLICY } from '../src/reports';

const ORIGIN = 'https://api.example.com';

async function postReport(
  installationId: string,
  handle: string,
  xUserId?: string,
  ip?: string,
): Promise<Response> {
  return worker.fetch(
    new Request(`${ORIGIN}/v1/reports`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(ip ? { 'cf-connecting-ip': ip } : {}),
      },
      body: JSON.stringify({
        installation_id: installationId,
        reports: [{ handle, reason: 'bot_spam', ...(xUserId ? { x_user_id: xUserId } : {}) }],
      }),
    }),
    env,
  );
}

async function postRescue(
  installationId: string,
  handle: string,
  xUserId?: string,
  ip?: string,
): Promise<Response> {
  return worker.fetch(
    new Request(`${ORIGIN}/v1/rescues`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(ip ? { 'cf-connecting-ip': ip } : {}),
      },
      body: JSON.stringify({
        installation_id: installationId,
        rescues: [{ handle, ...(xUserId ? { x_user_id: xUserId } : {}) }],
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
  return first<{ handle: string; aliases: string; report_count: number }>(
    sql`SELECT handle, aliases, report_count FROM accounts WHERE handle = ${handle}`,
  );
}

describe('aliases (rename tracking & anti-poisoning)', () => {
  it('单次上报与同网段上报不可投毒 accounts.aliases；需 ≥3 安装且 ≥2 不同网段共识才晋升', async () => {
    // 老账号 spam_old 拿到 3 票（都带 rest_id 888）
    for (const [idx, id] of [
      'aaaaaaa1-0000-4000-8000-aaaaaaaaaaa1',
      'aaaaaaa1-0000-4000-8000-aaaaaaaaaaa2',
      'aaaaaaa1-0000-4000-8000-aaaaaaaaaaa3',
    ].entries()) {
      expect((await postReport(id, 'spam_old', '888', `198.51.${idx + 1}.10`)).status).toBe(200);
    }
    const before = await accountRow('spam_old');
    expect(before?.report_count).toBe(3);

    // 1 个安装上报换号 spam_new（同 rest_id 888）：票记在正主，但不允许单票直写 aliases
    const r1 = await postReport(
      'aaaaaaa1-0000-4000-8000-aaaaaaaaaaa4',
      'spam_new',
      '888',
      '203.0.113.10',
    );
    expect(r1.status).toBe(200);
    expect((await r1.json<{ results: { status: string }[] }>()).results[0]!.status).toBe(
      'recorded',
    );
    const afterOne = await accountRow('spam_old');
    expect(afterOne?.report_count).toBe(4);
    expect(JSON.parse(afterOne?.aliases ?? '[]')).toEqual([]);
    expect(await accountRow('spam_new')).toBeNull();

    // 同一安装再报新 handle：对正主去重
    const dup = await postReport(
      'aaaaaaa1-0000-4000-8000-aaaaaaaaaaa4',
      'spam_new',
      '888',
      '203.0.113.10',
    );
    expect((await dup.json<{ results: { status: string }[] }>()).results[0]!.status).toBe(
      'duplicate',
    );

    // 同 /24 网段再补 2 个新安装（总 3 安装但仅 1 个 /24 网段）→ 仍不得晋升进 aliases
    expect(
      (await postReport('aaaaaaa1-0000-4000-8000-aaaaaaaaaaa5', 'spam_new', '888', '203.0.113.20'))
        .status,
    ).toBe(200);
    expect(
      (await postReport('aaaaaaa1-0000-4000-8000-aaaaaaaaaaa6', 'spam_new', '888', '203.0.113.30'))
        .status,
    ).toBe(200);
    expect(JSON.parse((await accountRow('spam_old'))?.aliases ?? '[]')).toEqual([]);

    // 另一个 /24 网段的独立安装确认同一别名 → ≥3 安装且 ≥2 不同网段 → 晋升进 aliases
    expect(
      (await postReport('aaaaaaa1-0000-4000-8000-aaaaaaaaaaa7', 'spam_new', '888', '198.51.100.77'))
        .status,
    ).toBe(200);
    expect(JSON.parse((await accountRow('spam_old'))?.aliases ?? '[]')).toEqual(['spam_new']);
  });

  it('POST /v1/rescues 严禁向 accounts.aliases 追加任何别名（防单请求投毒与 DoS）', async () => {
    const seedRes = await postReport(
      'bbbbbbb1-0000-4000-8000-bbbbbbbbbbb1',
      'spam_v_root',
      '999001',
      '198.51.10.1',
    );
    expect(seedRes.status).toBe(200);
    expect((await seedRes.json<{ results: { status: string }[] }>()).results[0]!.status).toBe(
      'recorded',
    );

    // 即使来自多个不同网段的多个安装通过 /v1/rescues 伪造别名，也绝不写入 aliases
    for (const [idx, id] of [
      'bbbbbbb1-0000-4000-8000-bbbbbbbbbbb2',
      'bbbbbbb1-0000-4000-8000-bbbbbbbbbbb3',
      'bbbbbbb1-0000-4000-8000-bbbbbbbbbbb4',
    ].entries()) {
      const res = await postRescue(id, 'innocent_vip', '999001', `203.0.${idx + 1}.5`);
      expect(res.status).toBe(200);
      expect((await res.json<{ results: { status: string }[] }>()).results[0]!.status).toBe(
        'recorded',
      );
    }

    const root = await accountRow('spam_v_root');
    expect(root?.handle).toBe('spam_v_root');
    expect(JSON.parse(root?.aliases ?? '[]')).toEqual([]);
  });

  it(`单账号 aliases 硬上限为 ${POLICY.maxAliasesPerAccount} 个且按字节序稳定排序`, async () => {
    const xUserId = '777001';
    expect(
      (
        await postReport(
          'ccccccc1-0000-4000-8000-ccccccccccc0',
          'alias_cap_root',
          xUserId,
          '198.51.20.1',
        )
      ).status,
    ).toBe(200);

    // 用 3 个独立安装、3 个独立网段连续共识 12 个别名（分批每批 1 个以测试单账号硬上限）
    const promoters = [
      { id: 'ccccccc1-0000-4000-8000-ccccccccccc1', ip: '198.51.21.1' },
      { id: 'ccccccc1-0000-4000-8000-ccccccccccc2', ip: '198.51.22.1' },
      { id: 'ccccccc1-0000-4000-8000-ccccccccccc3', ip: '198.51.23.1' },
    ];
    // 需要超过 daily aliasesPerDay(10) 的安装来测试第 11/12 个别名被单账号上限挡住
    const extraPromoters = [
      { id: 'ccccccc1-0000-4000-8000-ccccccccccc4', ip: '198.51.24.1' },
      { id: 'ccccccc1-0000-4000-8000-ccccccccccc5', ip: '198.51.25.1' },
      { id: 'ccccccc1-0000-4000-8000-ccccccccccc6', ip: '198.51.26.1' },
    ];
    for (let i = 0; i < 12; i += 1) {
      const alias = `alias_${String(11 - i).padStart(2, '0')}`;
      const group = i < 10 ? promoters : extraPromoters;
      for (const p of group) {
        const res = await postReport(p.id, alias, xUserId, p.ip);
        expect(res.status).toBe(200);
      }
    }

    const row = await accountRow('alias_cap_root');
    const aliases = JSON.parse(row?.aliases ?? '[]') as string[];
    expect(aliases).toHaveLength(POLICY.maxAliasesPerAccount);
    expect(aliases).toEqual([...aliases].toSorted());
    // 前 10 个（alias_11 .. alias_02）已晋升，后 2 个（alias_01, alias_00）被硬上限挡住
    expect(aliases).not.toContain('alias_01');
    expect(aliases).not.toContain('alias_00');
  });
});
