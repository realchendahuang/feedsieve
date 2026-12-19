import { and, asc, desc, gte, ilike, sql, type SQL } from 'drizzle-orm';
import { getDb } from './db/client';
import { accounts, activeLabels, maintainerBlocklist, rescues } from './db/schema';
import { LISTING_POLICY } from './lib/listing';
import { collateC, escapeLike } from './lib/sql';
/**
 * 社区白名单（verified，只读）：被社区验证为「误标正常」的账号。
 *
 * 入榜公式与快照 verified 节同配方：
 * - rescue_count - report_count >= communityNetThreshold(3)
 * - 抢救票满足多网段独立性（至少 ≥ 2 个不同 IP 网段，平滑兼容历史无 ip_net 旧票）
 * - 不在活跃的维护者黑名单（maintainer_blocklist）中
 * 读写边界同候选池：只读浏览，不提供改写入口。
 */
import { POLICY } from './reports';

export interface VerifiedAccount {
  handle: string;
  x_user_id: string | null;
  report_count: number;
  rescue_count: number;
  net_votes: number;
  first_report_at: number;
  updated_at: number;
}

export async function listVerifiedAccounts(
  env: Cloudflare.Env,
  options: { q?: string; limit?: number } = {},
): Promise<{ entries: VerifiedAccount[] }> {
  const netVotes = sql`(${accounts.rescueCount} - ${accounts.reportCount})`;
  const where: SQL[] = [gte(netVotes, POLICY.communityNetThreshold)];

  const q = options.q?.trim().toLowerCase();
  if (q) {
    where.push(ilike(accounts.handle, `%${escapeLike(q)}%`));
  }

  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 500) || 500, 1), 1000);
  const db = getDb(env);
  const minNets = LISTING_POLICY.minDistinctNetworks;
  const rows = await db
    .select({
      handle: accounts.handle,
      x_user_id: accounts.xUserId,
      report_count: accounts.reportCount,
      rescue_count: accounts.rescueCount,
      first_report_at: accounts.firstReportAt,
      updated_at: accounts.updatedAt,
    })
    .from(accounts)
    .where(
      and(
        ...where,
        // 排除活跃的维护者黑名单
        sql`not exists (
          select 1 from ${maintainerBlocklist}
          where ${maintainerBlocklist.handle} = ${accounts.handle}
            and ${maintainerBlocklist.active} = 1
        )`,
        // 多网段独立性与 hasNetworkIndependence 保持同口径（SQL 过滤 + limit 下推，避免拉全表与超大 inArray）
        sql`exists (
          select 1 from (
            select
              count(*) as total,
              count(${rescues.ipNet}) as tagged,
              count(distinct ${rescues.ipNet}) as distinct_nets
            from ${activeLabels}
            left join ${rescues}
              on ${rescues.installationId} = ${activeLabels.installationId}
              and ${rescues.handle} = ${activeLabels.handle}
            where ${activeLabels.label} = 'allowed'
              and ${activeLabels.handle} = ${accounts.handle}
          ) n
          where n.tagged = 0
            or n.distinct_nets >= ${minNets}
            or n.total - n.tagged >= ${minNets}
        )`,
      ),
    )
    .orderBy(desc(netVotes), asc(collateC(accounts.handle)))
    .limit(limit);

  return {
    entries: rows.map((row) => ({
      ...row,
      net_votes: row.rescue_count - row.report_count,
    })),
  };
}
