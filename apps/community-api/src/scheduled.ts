import { lt, sql } from 'drizzle-orm';
import { describeDbError, getDb } from './db/client';
import { applicationIpUsage, trainingSampleUsage } from './db/schema';
import { cleanupHotData } from './hot';
import { utcToday } from './lib/time';
import { refreshProfileLeaderboard } from './profile-leaderboard';
import { cleanupOldProfilePosts, cleanupProfileCounters } from './profiles';
import { autoMuteNoisyRules, cleanupRuleHits } from './rule-hits';
/**
 * 定时任务编排（自 index.ts 抽出）：快照日更 + 热榜清理 + 死账号探活。
 * 供 server.ts（生产入口）调用；测试走 api-entry（cloudflare vitest 无法加载
 * TanStack Start 的虚拟 server-entry 模块，cron 不经它）。
 */
import {
  killSwitchNeedsPublish,
  generateSnapshot,
  cleanupOldSnapshots,
  markSnapshotDirty,
  publishedWithin,
  readSnapshotDirty,
  clearSnapshotDirty,
} from './snapshot';

/** 每 2 小时整点跑全量编排（清理 + 静音 + 按需快照）；兼容保留旧常量名。 */
export const FULL_CRON = '0 */2 * * *';

/** 兜底日刷周期：无新举报时每天至少重算一次，确保超 30 天无活跃信号的账号按时休眠出榜。 */
const DAILY_REFRESH_INTERVAL_S = 24 * 3600;

// 定时发布是异步化的消费端：有脏标记才生成；内容未变时复用版本并清除标记。
// 生成失败不清标记 → 下一周期自然重试；生成期间到达的新变更（值已变）也保留。
export async function scheduledAutoPublish(env: Cloudflare.Env): Promise<void> {
  try {
    const dirty = await readSnapshotDirty(env);
    if (dirty != null) {
      const published = await generateSnapshot(env);
      // 距上一版太近时 generateSnapshot 返回 deferred：脏标记保留，下一轮 cron 合并发布。
      if (!published.deferred) {
        await clearSnapshotDirty(env, dirty);
      }
      console.info(
        `[community-api] cron publish: version=${published.version}${published.deferred ? ' (deferred)' : ''}`,
      );
      return;
    }
    // 无票面变更但官方暂停开关被部署配置翻转（开/关/理由变更）：仍需公开，
    // 发布间隔守卫在 generateSnapshot 内部把关。
    if (await killSwitchNeedsPublish(env)) {
      const published = await generateSnapshot(env);
      console.info(`[community-api] cron publish (kill switch): version=${published.version}`);
    }
  } catch (error) {
    console.error(`[community-api] cron publish failed: ${describeDbError(error)}`);
  }
}

/**
 * cron 全量编排：清理 + 规则误伤闭环 + 按需快照发布。
 * 注：服务端数据中心 IP 探活（prober.ts）因 X 风控持续熔断已从定时任务下线，
 * 改由「30 天活跃窗口自然休眠 + 客户端多网段 dead 共识」完成死号清退。
 */
/** 只发快照的轻量 cron（兼容保留）；其余一律走全量编排。 */
export const PUBLISH_ONLY_CRON = '30 * * * *';

export async function runScheduledCron(env: Cloudflare.Env, cron = FULL_CRON): Promise<void> {
  if (cron === PUBLISH_ONLY_CRON) {
    await scheduledAutoPublish(env);
    return;
  }
  // Retain evidence and review history; only expire obsolete request quota counters.
  await getDb(env)
    .delete(trainingSampleUsage)
    .where(
      lt(
        trainingSampleUsage.day,
        sql`to_char((now() at time zone 'utc') - interval '7 days', 'YYYY-MM-DD')`,
      ),
    )
    .catch((error) =>
      console.error(`[community-api] cron usage cleanup failed: ${describeDbError(error)}`),
    );
  await getDb(env)
    .delete(applicationIpUsage)
    .where(lt(applicationIpUsage.day, utcToday()))
    .catch((error) =>
      console.error(
        `[community-api] cron application ip usage cleanup failed: ${describeDbError(error)}`,
      ),
    );
  // 全站热榜只需要最近 48 小时的观测；失败只记日志，下轮重试
  await cleanupHotData(env).catch((error) =>
    console.error(`[community-api] cron hot cleanup failed: ${describeDbError(error)}`),
  );
  await cleanupProfileCounters(env).catch((error) =>
    console.error(`[community-api] cron profile counter cleanup failed: ${describeDbError(error)}`),
  );
  await cleanupOldProfilePosts(env)
    .then(({ scanned, deleted }) => {
      if (deleted > 0) {
        console.info(
          `[community-api] cron profile posts pruned: deleted=${deleted} scanned=${scanned}`,
        );
      }
    })
    .catch((error) =>
      console.error(`[community-api] cron profile posts prune failed: ${describeDbError(error)}`),
    );
  await refreshProfileLeaderboard(env)
    .then((board) => {
      console.info(
        `[community-api] cron profile leaderboard refreshed: creators=${board.creators.length}`,
      );
    })
    .catch((error) =>
      console.error(
        `[community-api] cron profile leaderboard refresh failed: ${describeDbError(error)}`,
      ),
    );
  await cleanupOldSnapshots(env).catch((error) =>
    console.error(`[community-api] cron snapshot cleanup failed: ${describeDbError(error)}`),
  );
  await cleanupRuleHits(env).catch((error) =>
    console.error(`[community-api] cron rule hit cleanup failed: ${describeDbError(error)}`),
  );
  // 规则误伤闭环：误伤率超线的规则静音，有新静音时触发快照刷新
  const muted = await autoMuteNoisyRules(env).catch((error) => {
    console.error(`[community-api] cron rule auto-mute failed: ${describeDbError(error)}`);
    return [] as string[];
  });
  if (muted.length > 0) {
    console.info(`[community-api] auto-muted rules: ${muted.join(', ')}`);
    await markSnapshotDirty(env).catch(() => undefined);
  } else if (!(await publishedWithin(env, DAILY_REFRESH_INTERVAL_S))) {
    // 无举报/静音变更时每天兜底置脏一次，让满 30 天无活跃信号的账号按时休眠出榜
    await markSnapshotDirty(env).catch(() => undefined);
  }
  await scheduledAutoPublish(env);
}
