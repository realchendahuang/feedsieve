/**
 * POST /v1/ai-accounts/vote：对一个账号投「是 AI / 是真人」票（人工共识）。
 *
 * 判定（judge.ts）只决定投票者本人看到的标签；要进公共 AI 号名单，必须多人独立确认且来自多网段——
 * 这是防刷的关键：单个用户或单 IP 换随机 UUID 刷票，既进不了公共名单，也推翻不了已有结论。
 *
 * 共识门槛（读时聚合，不冗余存计数）：
 *   ai 票 ≥ AI_LIST_MIN_VOTES、满足多网段独立性（≥ 2 个不同网段，平滑兼容历史旧票）且 ai 票 > human 票 → listed=true
 *   human 票 ≥ AI_LIST_MIN_VOTES、满足多网段独立性且追平或反超 → listed=false（撤出 / 拦住）
 *
 * 每个安装对每个账号只保留一张当前票（改票 = 覆盖）。投票同时受安装日限额与 IP 日限额约束。
 */
import { and, eq, sql } from 'drizzle-orm';
import { getDb } from '../db/client';
import { aiAccountVotes, trainingSampleUsage } from '../db/schema';
import { hashInstallationId, hashIp, optionalIpNetHash } from '../lib/hash';
import { hasNetworkIndependence, LISTING_POLICY } from '../lib/listing';
import { utcToday } from '../lib/time';

const HANDLE = /^[a-z0-9_]{1,15}$/;
/** 进公共名单 / 改变公开状态的最低独立票数（docs/06 §3.4 / §1 Botblock：≥3 个不同用户）。 */
export const AI_LIST_MIN_VOTES = 3;
/** 社区 AI/真人投票改变公开状态所需的最少独立 IP 网段数（平滑兼容历史无 ip_net 旧票）。 */
export const AI_VOTE_MIN_NETS = LISTING_POLICY.minDistinctNetworks;
/** 每个安装每天最多投这么多票（投票不花第三方钱，限额只为防脚本刷票）。 */
export const VOTE_DAILY = 100;
/** 每个 IP 每天最多投这么多票（防止换随机 installation_id 绕过单安装日限额）。 */
export const VOTE_IP_DAILY = 200;

export interface AiVoteTally {
  handle: string;
  ai_count: number;
  human_count: number;
  /** 是否已达公共名单门槛 */
  listed: boolean;
}

export interface AiVoteConsensus extends AiVoteTally {
  /** ai 票是否满足多网段独立性（平滑兼容历史无 ip_net 旧票） */
  ai_net_ok: boolean;
  /** human 票是否满足多网段独立性（平滑兼容历史无 ip_net 旧票） */
  human_net_ok: boolean;
}

export type AiVoteResult =
  | { status: 200; body: AiVoteTally }
  | { status: 400 | 429; body: { error: string } };

/** 聚合一个账号的当前票数、多网段独立性与是否入名单（读时算，lookup/vote 共用）。 */
export async function tallyVotesWithNets(
  env: Cloudflare.Env,
  handle: string,
): Promise<AiVoteConsensus> {
  const [row] = await getDb(env)
    .select({
      ai: sql<number>`count(*) filter (where ${aiAccountVotes.vote} = 'ai')`.mapWith(Number),
      aiTagged:
        sql<number>`count(${aiAccountVotes.ipNet}) filter (where ${aiAccountVotes.vote} = 'ai')`.mapWith(
          Number,
        ),
      aiNets:
        sql<number>`count(distinct ${aiAccountVotes.ipNet}) filter (where ${aiAccountVotes.vote} = 'ai')`.mapWith(
          Number,
        ),
      human: sql<number>`count(*) filter (where ${aiAccountVotes.vote} = 'human')`.mapWith(Number),
      humanTagged:
        sql<number>`count(${aiAccountVotes.ipNet}) filter (where ${aiAccountVotes.vote} = 'human')`.mapWith(
          Number,
        ),
      humanNets:
        sql<number>`count(distinct ${aiAccountVotes.ipNet}) filter (where ${aiAccountVotes.vote} = 'human')`.mapWith(
          Number,
        ),
    })
    .from(aiAccountVotes)
    .where(eq(aiAccountVotes.handle, handle));
  const aiCount = row?.ai ?? 0;
  const humanCount = row?.human ?? 0;
  const aiNetOk = hasNetworkIndependence({
    distinctNets: row?.aiNets ?? 0,
    taggedVotes: row?.aiTagged ?? 0,
    totalVotes: aiCount,
    minNets: AI_VOTE_MIN_NETS,
  });
  const humanNetOk = hasNetworkIndependence({
    distinctNets: row?.humanNets ?? 0,
    taggedVotes: row?.humanTagged ?? 0,
    totalVotes: humanCount,
    minNets: AI_VOTE_MIN_NETS,
  });
  const aiEffective = aiCount >= AI_LIST_MIN_VOTES && aiNetOk;
  const humanEffective = humanCount >= AI_LIST_MIN_VOTES && humanNetOk;
  return {
    handle,
    ai_count: aiCount,
    human_count: humanCount,
    listed: aiEffective && (!humanEffective || aiCount > humanCount),
    ai_net_ok: aiNetOk,
    human_net_ok: humanNetOk,
  };
}

/** 聚合一个账号的当前票数与是否入名单（对外精简口径）。 */
export async function tallyVotes(env: Cloudflare.Env, handle: string): Promise<AiVoteTally> {
  const full = await tallyVotesWithNets(env, handle);
  return {
    handle: full.handle,
    ai_count: full.ai_count,
    human_count: full.human_count,
    listed: full.listed,
  };
}

async function reserveVote(
  env: Cloudflare.Env,
  installIdentity: string,
  ip: string | null,
): Promise<boolean> {
  const db = getDb(env);
  const today = utcToday();
  const installUpsert = sql`
    INSERT INTO ${trainingSampleUsage} (identity, day, count)
    SELECT ${installIdentity}::text, ${today}::text, 1::int
    ${ip ? sql`WHERE EXISTS (SELECT 1 FROM ip)` : sql``}
    ON CONFLICT (identity, day) DO UPDATE SET count = ${trainingSampleUsage.count} + 1
    WHERE ${trainingSampleUsage.count} + 1 <= ${VOTE_DAILY}
    RETURNING identity`;
  let statement = installUpsert;
  if (ip) {
    const ipHash = await hashIp(env.INSTALLATION_SALT, ip);
    statement = sql`
      WITH ip AS (
        INSERT INTO ip_usage (ip_hash, day, reports_today, ai_votes_day, ai_votes_today)
        VALUES (${ipHash}::text, ''::text, 0::int, ${today}::text, 1::int)
        ON CONFLICT (ip_hash) DO UPDATE SET
          ai_votes_day = excluded.ai_votes_day,
          ai_votes_today = CASE
            WHEN ip_usage.ai_votes_day = excluded.ai_votes_day
              THEN ip_usage.ai_votes_today + 1
            ELSE 1
          END
        WHERE (
          CASE WHEN ip_usage.ai_votes_day = excluded.ai_votes_day THEN ip_usage.ai_votes_today ELSE 0 END
          + 1
        ) <= ${VOTE_IP_DAILY}
        RETURNING 1
      )
      ${installUpsert}`;
  }
  const used = await db.execute(statement);
  return used.length > 0;
}

export async function voteAiAccount(
  env: Cloudflare.Env,
  raw: unknown,
  ip?: string | null,
  now = Date.now(),
): Promise<AiVoteResult> {
  const body = raw as Record<string, unknown> | null;
  const installationId = body?.installation_id;
  if (
    typeof installationId !== 'string' ||
    installationId.length < 8 ||
    installationId.length > 128
  ) {
    return { status: 400, body: { error: 'invalid_installation_id' } };
  }
  const handle =
    typeof body?.handle === 'string' ? body.handle.trim().replace(/^@/, '').toLowerCase() : '';
  if (!HANDLE.test(handle)) return { status: 400, body: { error: 'invalid_handle' } };
  const vote = body?.vote;
  if (vote !== 'ai' && vote !== 'human') return { status: 400, body: { error: 'invalid_vote' } };

  const trimmedIp = ip?.trim() || null;
  const [installHash, clientNet] = await Promise.all([
    hashInstallationId(env.INSTALLATION_SALT, installationId),
    optionalIpNetHash(env.INSTALLATION_SALT, trimmedIp),
  ]);

  // 改已有票不算新增一次额度（否则改票也被限流）；只有「这个账号我之前没投过」才计一次。
  const existing = await getDb(env)
    .select({ vote: aiAccountVotes.vote })
    .from(aiAccountVotes)
    .where(and(eq(aiAccountVotes.handle, handle), eq(aiAccountVotes.installationId, installHash)));
  if (existing.length === 0) {
    if (!(await reserveVote(env, `ai-vote-install:${installHash}`, trimmedIp))) {
      return { status: 429, body: { error: 'rate_limited' } };
    }
  }

  const nowS = Math.floor(now / 1000);
  await getDb(env)
    .insert(aiAccountVotes)
    .values({
      handle,
      installationId: installHash,
      vote,
      ipNet: clientNet,
      createdAt: nowS,
      updatedAt: nowS,
    })
    .onConflictDoUpdate({
      target: [aiAccountVotes.handle, aiAccountVotes.installationId],
      set: {
        vote: sql`excluded.vote`,
        ipNet: sql`COALESCE(excluded.ip_net, ${aiAccountVotes.ipNet})`,
        updatedAt: sql`excluded.updated_at`,
      },
    });

  return { status: 200, body: await tallyVotes(env, handle) };
}
