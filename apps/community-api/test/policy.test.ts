import { describe, expect, it } from 'vitest';
import policyYaml from '../../community/policy/v4.yaml?raw';
import { CROWD_DEAD_MIN_NETS } from '../src/lib/account-health';
import { CONSENSUS_V2_POLICY } from '../src/lib/consensus-v2';
import { LISTING_POLICY } from '../src/lib/listing';
import { SCORE_POLICY } from '../src/lib/score';
import { POLICY } from '../src/reports';
import { SNAPSHOT_MIN_INTERVAL_S } from '../src/snapshot';

/**
 * 漂移守卫：community/policy/v4.yaml 是公开事实源，
 * 代码常量改动必须同步 yaml（?raw 导入，构建期内联，不依赖运行时 fs）。
 */
describe('policy yaml ↔ code constants', () => {
  const yaml = policyYaml;

  it('community net-vote threshold matches', () => {
    expect(yaml).toContain('formula: block_votes - false_positive_votes');
    expect(yaml).toContain(`min_net_votes: ${POLICY.communityNetThreshold}`);
  });

  it('maintainer source is transparent and does not receive weighted votes', () => {
    expect(yaml).toContain('weighted_vote: false');
    expect(yaml).toContain('maintainer_source_is_publicly_labeled');
    expect(yaml).toContain('maintainer_does_not_modify_community_votes');
  });

  it('limit values match', () => {
    expect(yaml).toContain(`daily_report_base: ${POLICY.dailyReportLimit}`);
    expect(yaml).toContain(`daily_rescue_base: ${POLICY.rescueDailyLimit}`);
    expect(yaml).toContain(`daily_min: ${POLICY.minDailyLimit}`);
    expect(yaml).toContain(`max_batch: ${POLICY.maxBatch}`);
    expect(yaml).toContain(`daily_ip_report_limit: ${POLICY.dailyIpReportLimit}`);
    expect(yaml).toContain(`daily_ip_rescue_limit: ${POLICY.dailyIpRescueLimit}`);
    expect(yaml).toContain(`daily_alias_cap: ${POLICY.aliasesPerDay}`);
    expect(yaml).toContain(`max_aliases_per_account: ${POLICY.maxAliasesPerAccount}`);
  });

  it('trust values match', () => {
    expect(yaml).toContain(`default: 1.0`);
    expect(yaml).toContain(`floor: ${POLICY.trustFloor}`);
    expect(yaml).toContain(`burst_threshold: ${POLICY.trustBurstThreshold}`);
    expect(yaml).toContain(`burst_decay: ${POLICY.trustDecay}`);
  });

  it('score params match', () => {
    expect(yaml).toContain(`saturation: ${SCORE_POLICY.saturation}`);
    expect(yaml).toContain(`temporal_spread_bonus_per_extra_day: ${SCORE_POLICY.dayBonus}`);
    expect(yaml).toContain(`temporal_spread_bonus_max: ${SCORE_POLICY.dayBonusCap}`);
    expect(yaml).toContain(`burst_min_reports: ${SCORE_POLICY.burstMinReports}`);
    expect(yaml).toContain(`burst_penalty_factor: ${SCORE_POLICY.burstPenaltyFactor}`);
  });

  it('listing independence matches', () => {
    expect(yaml).toContain(`version: ${LISTING_POLICY.version}`);
    expect(yaml).toContain(`min_distinct_days: ${LISTING_POLICY.minDistinctDays}`);
    expect(yaml).toContain(`min_temporal_span_seconds: ${LISTING_POLICY.minTemporalSpanSeconds}`);
    expect(yaml).toContain(`min_distinct_networks: ${LISTING_POLICY.minDistinctNetworks}`);
    expect(yaml).toContain(`unconditional_net_votes: ${LISTING_POLICY.unconditionalNetVotes}`);
    expect(yaml).toContain(`active_window_days: ${LISTING_POLICY.activeWindowDays}`);
    expect(yaml).toContain(`crowd_dead_min_networks: ${CROWD_DEAD_MIN_NETS}`);
  });

  it('consensus v2 parameters match', () => {
    expect(yaml).toContain(`probation_days: ${CONSENSUS_V2_POLICY.probationDays}`);
    expect(yaml).toContain(`min_weight: ${CONSENSUS_V2_POLICY.minWeight}`);
    expect(yaml).toContain(`weighted_net_threshold: ${CONSENSUS_V2_POLICY.weightedNetThreshold}`);
  });

  it('publishing parameters match', () => {
    expect(yaml).toContain(`min_interval_minutes: ${SNAPSHOT_MIN_INTERVAL_S / 60}`);
  });
});
