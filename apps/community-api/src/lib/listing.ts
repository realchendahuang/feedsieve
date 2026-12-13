/**
 * 社区黑名单入榜判定（纯函数，政策 v4，公开在 community/policy/v4.yaml）。
 *
 * 一个账号进入最终黑名单，满足其一：
 *
 * 1. 共识上榜：净票（拉黑票 − 误标票）≥ 3，满足多网段独立性（带 ip_net 的票来自 ≥ 2 个不同
 *    IPv4 /24 或 IPv6 /48 网段，平滑兼容历史未记 ip_net 的旧票），并且至少满足一条时间/成熟度独立性：
 *    - consensus v2 加权共识达标（按安装信任 × 安装成熟度加权，且有 ≥24 小时跨天或证据独立性）；
 *    - 拉黑票横跨 ≥ 2 个 UTC 自然日且最早与最晚票真实跨度 ≥ 24 小时（消灭 UTC 23:59 + 00:01 绕过）；
 *    - 净票 ≥ 5 且包含至少 1 个成熟安装（注册满 7 天，纯新安装不可绕过观察期）。
 * 2. 佐证上榜：净票 ≥ 2、没有任何误标票，并且最近 7 天被 ≥ 3 个不同网段的用户的本地规则命中，
 *    或属于同模板批量号（见 rule-hits.ts isCorroborated）。规则命中本身不是票，只作独立佐证。
 *
 * 另外，探活确认已注销 / 冻结的账号不再下发（拉不黑，也不会再发帖），名单因此不会只增不减。
 */
import { POLICY } from '../reports';
import { isCorroborated, type HitSignal } from '../rule-hits';

export const LISTING_POLICY = {
  version: 4,
  minNetVotes: POLICY.communityNetThreshold,
  /** 拉黑票横跨的 UTC 自然日数 */
  minDistinctDays: 2,
  /** 拉黑票最早与最晚的真实时间跨度下限（秒，24h），防 UTC 零点 2 分钟绕过 */
  minTemporalSpanSeconds: POLICY.minTemporalSpanSeconds,
  /** 社区共识 / verified / AI 投票所需的最少独立 IP 网段数 */
  minDistinctNetworks: POLICY.minDistinctNetworks,
  /** 净票达到这个数时（仍须满足多网段 + 含成熟安装），不再要求跨 2 天 */
  unconditionalNetVotes: 5,
  /** 活跃窗口（天）：超过此窗口无新拉黑票、无规则命中且无存活信号的社区账号休眠移出下发快照（数据留库，新举报自动复活） */
  activeWindowDays: 30,
  /** 活跃窗口（秒） */
  activeWindowSeconds: 30 * 86_400,
} as const;

export interface NetworkIndependenceInput {
  distinctNets: number;
  taggedVotes: number;
  totalVotes: number;
  minNets?: number;
}

/**
 * 多网段独立性判断（单调且平滑兼容迁移前未落库 ip_net 的历史旧票）：
 * - 全是历史无 ip_net 旧票（taggedVotes === 0）：放行，避免误清空合法历史数据；
 * - 带 ip_net 的新票覆盖 ≥ minNets 个不同网段（默认 2）：放行；
 * - 历史平滑兼容：已有 ≥ minNets 张历史无 ip_net 旧票时恒定放行（单调性保证：后续新增任意同网段正向票绝不会把历史已达标账号反向踢出）；
 * - 其余（历史旧票 < minNets 且新票仅来自单网段）：一律拦截。
 */
export function hasNetworkIndependence(input: NetworkIndependenceInput): boolean {
  const minNets = input.minNets ?? LISTING_POLICY.minDistinctNetworks;
  if (input.taggedVotes === 0) return true;
  if (input.distinctNets >= minNets) return true;
  return Math.max(0, input.totalVotes - input.taggedVotes) >= minNets;
}

export interface ListingInput {
  report_count: number;
  rescue_count: number;
  /** accounts.status_v2（consensus v2 结果） */
  status_v2: string;
  /** 拉黑票横跨的 UTC 自然日数 */
  distinct_days: number;
  /** 拉黑票最早与最晚的真实时间跨度（秒）；未传时仅用于旧纯函数兼容 */
  span_seconds?: number;
  /** 带 ip_net 的拉黑票覆盖的不同网段数 */
  distinct_nets?: number;
  /** 带 ip_net 的拉黑票总数（用于平滑兼容历史无 ip_net 旧票） */
  tagged_reports?: number;
  /** 参与当前拉黑票的成熟安装数（注册满 7 天）；纯新安装凑出的 net >= 5 不可绕过观察期 */
  mature_reports?: number;
  /** 探活或众包多网段共识确认已注销 / 冻结 */
  dead: boolean;
  /** 超出活跃窗口（30 天无新举报、无规则命中且无存活信号）：休眠移出下发快照，历史数据留库 */
  stale?: boolean;
}

export type ListingReason = 'consensus' | 'corroborated';

export function listingReason(
  account: ListingInput,
  signal: HitSignal | undefined,
): ListingReason | null {
  if (account.dead || account.stale) return null;
  const net = account.report_count - account.rescue_count;
  const netOk = hasNetworkIndependence({
    distinctNets: account.distinct_nets ?? 0,
    taggedVotes: account.tagged_reports ?? 0,
    totalVotes: account.report_count,
  });
  const timeOk =
    account.distinct_days >= LISTING_POLICY.minDistinctDays &&
    (account.span_seconds === undefined ||
      account.span_seconds >= LISTING_POLICY.minTemporalSpanSeconds);
  const matureOk = (account.mature_reports ?? 0) >= 1;
  if (net >= LISTING_POLICY.minNetVotes && netOk) {
    if (
      account.status_v2 === 'strong' ||
      timeOk ||
      (net >= LISTING_POLICY.unconditionalNetVotes && matureOk)
    ) {
      return 'consensus';
    }
  }
  return isCorroborated(account, signal) ? 'corroborated' : null;
}
