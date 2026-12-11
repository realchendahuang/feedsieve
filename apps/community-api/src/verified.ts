import { and, asc, desc, eq, gte, ilike, inArray, sql, type SQL } from 'drizzle-orm';
import { getDb } from './db/client';
import { accounts, activeLabels, maintainerBlocklist, rescues } from './db/schema';
import { hasNetworkIndependence } from './lib/listing';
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
    .where(and(...where))
    .orderBy(desc(netVotes), asc(collateC(accounts.handle)));

  if (rows.length === 0) return { entries: [] };
  const handles = rows.map((row) => row.handle);
  const [maintainedRows, rescueNetRows] = await Promise.all([
    db
      .select({ handle: maintainerBlocklist.handle })
      .from(maintainerBlocklist)
      .where(and(eq(maintainerBlocklist.active, 1), inArray(maintainerBlocklist.handle, handles))),
    db
      .select({
        handle: activeLabels.handle,
        total: sql<number>`count(*)`.mapWith(Number),
        tagged: sql<number>`count(${rescues.ipNet})`.mapWith(Number),
        distinctNets: sql<number>`count(distinct ${rescues.ipNet})`.mapWith(Number),
      })
      .from(activeLabels)
      .leftJoin(
        rescues,
        and(
          eq(rescues.installationId, activeLabels.installationId),
          eq(rescues.handle, activeLabels.handle),
        ),
      )
      .where(and(eq(activeLabels.label, 'allowed'), inArray(activeLabels.handle, handles)))
      .groupBy(activeLabels.handle),
  ]);
  const maintainedHandles = new Set(maintainedRows.map((row) => row.handle));
  const netByHandle = new Map(rescueNetRows.map((row) => [row.handle, row] as const));

  const filtered = rows
    .filter((row) => {
      if (maintainedHandles.has(row.handle)) return false;
      const net = netByHandle.get(row.handle);
      return hasNetworkIndependence({
        distinctNets: net?.distinctNets ?? 0,
        taggedVotes: net?.tagged ?? 0,
        totalVotes: net?.total ?? row.rescue_count,
      });
    })
    .slice(0, limit);

  return {
    entries: filtered.map((row) => ({
      ...row,
      net_votes: row.rescue_count - row.report_count,
    })),
  };
}
