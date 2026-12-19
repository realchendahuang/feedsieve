import { describe, expect, it } from 'vitest';
import {
  HOUR_MS,
  DAY_MS,
  accountFlags,
  accountTier,
  ageHours,
  breakoutDetail,
  breakoutRatio,
  coldStartRemainingMs,
  engagementDiagnosis,
  engagementRate,
  engagementWeightBreakdown,
  followRatio,
  formatCountZh,
  heatScore,
  isColdStartWindow,
  postRatios,
  preViralScoreDetail,
  projectedViews,
  TIER_NAMES,
  replyOpportunity,
  replyOpportunityV2,
  viralScore,
  viralScoreDetail,
  shouldShowBreakout,
  shouldShowVelocity,
  velocityDetail,
  velocityDisplayLevel,
  velocityLevel,
  velocityPerHour,
} from './index';

const NOW = Date.parse('2026-10-29T12:00:00Z');

// X 热门帖子同款衰减模型：λ = ln2/8h，t 下限 0.5h
const LAMBDA = Math.LN2 / 8;
function modelRate(views: number, age: number): number {
  const t = Math.max(age, 0.5);
  return (views / (1 - Math.exp(-LAMBDA * t))) * LAMBDA * Math.exp(-LAMBDA * t);
}

describe('velocityPerHour', () => {
  it('uses the decay model with a single observation', () => {
    expect(velocityPerHour({ createdAt: NOW - 2 * HOUR_MS, views: 10_000, now: NOW })).toBeCloseTo(
      modelRate(10_000, 2),
    );
  });

  it('is close to the plain average for fresh posts but much lower for old ones', () => {
    const fresh = velocityPerHour({ createdAt: NOW - HOUR_MS, views: 1_000, now: NOW })!;
    expect(fresh / 1_000).toBeGreaterThan(0.9);
    const old = velocityPerHour({ createdAt: NOW - 30 * HOUR_MS, views: 30_000, now: NOW })!;
    expect(old).toBeLessThan(1_000 / 3); // 全程平均是 1000/h，此刻已经衰减到三分之一以下
  });

  it('floors the age so a brand-new post does not explode', () => {
    expect(velocityPerHour({ createdAt: NOW - 60_000, views: 600, now: NOW })).toBeCloseTo(
      modelRate(600, 0.5),
    );
  });

  it('shrinks upward delta bursts toward the decay prior and trusts cooldown deltas directly', () => {
    // 10h 老帖 30 分钟内从 2 万涨到 3 万：原始斜率 2 万/h，对数域向单点先验 (~1886/h) 收缩
    const prior = modelRate(30_000, 10);
    const w = 0.5 / (0.5 + 0.5); // Δt=0.5h，未传互动时 τ_up=0.5h
    const upward = velocityPerHour({
      createdAt: NOW - 10 * HOUR_MS,
      views: 30_000,
      now: NOW,
      previous: { views: 20_000, at: NOW - 30 * 60_000 },
    });
    expect(upward).toBeCloseTo(Math.pow(20_000, w) * Math.pow(prior, 1 - w));
    expect(upward!).toBeGreaterThan(prior * 2);
    expect(upward!).toBeLessThan(20_000);

    // 降温场景：早期脉冲让先验偏高 (~10K/h)，但 30 分钟只涨 300 → 直接信任实测 600/h，不被先验拉高
    const cooling = velocityPerHour({
      createdAt: NOW - 1.5 * HOUR_MS,
      views: 10_900,
      now: NOW,
      previous: { views: 10_600, at: NOW - 30 * 60_000 },
    });
    expect(cooling).toBe(600);
  });

  it('dampens short-window cache-lag spikes and calibrates upward trust with X vm-ranker engagement', () => {
    // 复现线上反馈：发了 4 小时、刷新单点约 837/h 的帖子，因 X 缓存滞后在 15 分钟内补齐 2000 浏览（裸差分 8K/h）
    const base = {
      createdAt: NOW - 4 * HOUR_MS,
      views: 4_000,
      now: NOW,
      previous: { views: 2_000, at: NOW - 15 * 60_000 },
    };
    const lowEngagement = velocityPerHour({
      ...base,
      likes: 15,
      replies: 0,
      retweets: 1,
      quotes: 0,
    })!;
    const highEngagement = velocityPerHour({
      ...base,
      likes: 120,
      replies: 20,
      retweets: 30,
      quotes: 8,
    })!;
    // 低互动帖子被压回到单点量级附近（不再虚高到 8K），高互动真破圈放行更快
    expect(lowEngagement).toBeLessThan(1_800);
    expect(highEngagement).toBeGreaterThan(lowEngagement);
    expect(highEngagement).toBeLessThan(3_500);
  });

  it('falls back to the model when observations are too close, regressed, or from an unhydrated zero', () => {
    const base = { createdAt: NOW - 10 * HOUR_MS, views: 30_000, now: NOW };
    const expected = modelRate(30_000, 10);
    expect(
      velocityPerHour({ ...base, previous: { views: 29_000, at: NOW - 10 * 60_000 } }),
    ).toBeCloseTo(expected);
    expect(
      velocityPerHour({ ...base, previous: { views: 40_000, at: NOW - HOUR_MS } }),
    ).toBeCloseTo(expected);
    // 已发 2 小时的老帖出现 views=0（未水合计数）后 15 分钟恢复 2000：拒绝当差分基准，避免炸成 8K/h
    const afterZero = velocityPerHour({
      createdAt: NOW - 2 * HOUR_MS,
      views: 2_000,
      now: NOW,
      previous: { views: 0, at: NOW - 15 * 60_000 },
    });
    expect(afterZero).toBeCloseTo(modelRate(2_000, 2));
  });

  it('caps stale single observations at confirmed views instead of inventing unobserved growth', () => {
    // 发帖 0.5h 时看到 4500 浏览（~8.8K/h），3 小时没刷新后不再按 8h 半衰期假装涨到 2 万+，直接回落到已证实基线 (~1.1K/h)
    const freshEarly = velocityPerHour({
      createdAt: NOW - 3.5 * HOUR_MS,
      views: 4_500,
      now: NOW - 3 * HOUR_MS,
    })!;
    expect(freshEarly).toBeGreaterThan(8_500);

    const staleSingle = velocityPerHour({
      createdAt: NOW - 3.5 * HOUR_MS,
      views: 4_500,
      now: NOW,
      observedAt: NOW - 3 * HOUR_MS,
    })!;
    expect(staleSingle).toBeCloseTo(modelRate(4_500, 3.5));
    expect(staleSingle).toBeLessThan(1_300);

    // 差分观测久未刷新时，高于已证实下界的溢价也会随过期半衰期快速回落
    const obsAt = NOW - 4 * HOUR_MS;
    const diffAtObs = velocityPerHour({
      createdAt: NOW - 10 * HOUR_MS,
      views: 30_000,
      now: obsAt,
      previous: { views: 20_000, at: obsAt - 30 * 60_000 },
    })!;
    const diffDecayed = velocityPerHour({
      createdAt: NOW - 10 * HOUR_MS,
      views: 30_000,
      now: NOW,
      observedAt: obsAt,
      previous: { views: 20_000, at: obsAt - 30 * 60_000 },
    })!;
    const confirmed = modelRate(30_000, 10);
    expect(diffDecayed).toBeGreaterThan(confirmed);
    expect(diffDecayed).toBeLessThan(diffAtObs * Math.pow(0.5, 4 / 8));
  });

  it('returns null after 48 hours (X stops recommending), and for bad input', () => {
    expect(velocityPerHour({ createdAt: NOW - 49 * HOUR_MS, views: 1, now: NOW })).toBeNull();
    expect(velocityPerHour({ views: 1, now: NOW })).toBeNull();
    expect(velocityPerHour({ createdAt: NOW - HOUR_MS, now: NOW })).toBeNull();
    expect(velocityPerHour({ createdAt: NOW + HOUR_MS, views: 1, now: NOW })).toBeNull();
    expect(
      velocityPerHour({
        createdAt: NOW - HOUR_MS,
        views: 100,
        now: NOW,
        observedAt: NOW - 2 * HOUR_MS,
      }),
    ).toBeNull();
  });

  it('accepts config overrides', () => {
    expect(
      velocityPerHour(
        { createdAt: NOW - 73 * HOUR_MS, views: 73, now: NOW },
        { velocityMaxAgeHours: 100 },
      ),
    ).not.toBeNull();
  });

  it('reports velocity source, delta span, and trend via velocityDetail', () => {
    const estimated = velocityDetail({ createdAt: NOW - 2 * HOUR_MS, views: 10_000, now: NOW })!;
    expect(estimated.source).toBe('estimated');
    expect(estimated.trend).toBeNull();
    expect(estimated.gapMs).toBeNull();

    const accelerating = velocityDetail({
      createdAt: NOW - 10 * HOUR_MS,
      views: 30_000,
      now: NOW,
      previous: { views: 20_000, at: NOW - 30 * 60_000 },
    })!;
    expect(accelerating.source).toBe('measured');
    expect(accelerating.trend).toBe('accelerating');
    expect(accelerating.gapMs).toBe(30 * 60_000);
    expect(accelerating.deltaViews).toBe(10_000);

    const cooling = velocityDetail({
      createdAt: NOW - 2 * HOUR_MS,
      views: 10_200,
      now: NOW,
      previous: { views: 10_000, at: NOW - 30 * 60_000 },
    })!;
    expect(cooling.source).toBe('measured');
    expect(cooling.trend).toBe('cooling');

    const steady = velocityDetail({
      createdAt: NOW - 4 * HOUR_MS,
      views: 4_000,
      now: NOW,
      previous: { views: 3_580, at: NOW - 30 * 60_000 },
    })!;
    expect(steady.source).toBe('measured');
    expect(steady.trend).toBe('steady');
  });
});

describe('projectedViews', () => {
  it('matches X popular-posts quality: views × (1 − e^(−24λ)) / (1 − e^(−λt))', () => {
    const expected = (10_000 * (1 - Math.exp(-LAMBDA * 24))) / (1 - Math.exp(-LAMBDA * 2));
    expect(projectedViews(10_000, 2)).toBeCloseTo(expected);
  });

  it('never projects below actual views and returns actual views after 24h', () => {
    expect(projectedViews(5_000, 23.9)).toBeGreaterThanOrEqual(5_000);
    expect(projectedViews(5_000, 30)).toBe(5_000);
    expect(projectedViews(undefined, 1)).toBeNull();
    expect(projectedViews(1, null)).toBeNull();
  });
});

describe('isColdStartWindow', () => {
  it('flags fresh low-impression originals/quotes from authors up to 50K followers', () => {
    expect(isColdStartWindow({ followers: 3_000, ageHours: 0.5, views: 120 })).toBe(true);
    expect(isColdStartWindow({ followers: 3_000, ageHours: 0.5, views: 120, kind: 'quote' })).toBe(
      true,
    );
    expect(isColdStartWindow({ followers: 3_000, ageHours: 0.5, views: 120, kind: 'reply' })).toBe(
      false,
    );
    expect(
      isColdStartWindow({ followers: 3_000, ageHours: 0.5, views: 120, isRetweet: true }),
    ).toBe(false);
    expect(isColdStartWindow({ followers: 60_000, ageHours: 0.5, views: 120 })).toBe(false);
    expect(isColdStartWindow({ followers: 3_000, ageHours: 3, views: 120 })).toBe(false);
    expect(isColdStartWindow({ followers: 3_000, ageHours: 0.5, views: 500 })).toBe(false);
  });
});

describe('velocityLevel', () => {
  it('shows velocity only from the display threshold up', () => {
    expect(shouldShowVelocity(null)).toBe(false);
    expect(shouldShowVelocity(9)).toBe(false);
    expect(shouldShowVelocity(10)).toBe(true);
  });

  it('maps to none / hot / rocket at the configured thresholds', () => {
    expect(velocityLevel(null)).toBe('none');
    expect(velocityLevel(999)).toBe('none');
    expect(velocityLevel(1_000)).toBe('hot');
    expect(velocityLevel(10_000)).toBe('rocket');
  });

  it('calibrates display level by author scale and breakout engagement', () => {
    // 100 万粉大号未破圈：1.2K/h 属于常态关注流，不标红；12K/h 也不直接标大红火箭
    expect(
      velocityDisplayLevel({ velocityPerHour: 1_200, followers: 1_000_000, breakout: 0.2 }),
    ).toBe('none');
    expect(
      velocityDisplayLevel({ velocityPerHour: 12_000, followers: 1_000_000, breakout: 0.5 }),
    ).toBe('hot');
    // 百万粉大号如果真的破圈 ≥ 2×，恢复标准门槛
    expect(
      velocityDisplayLevel({ velocityPerHour: 12_000, followers: 1_000_000, breakout: 2.5 }),
    ).toBe('rocket');
    // 5 万粉以下小号：650/h 但已 4× 破圈且互动率 ≥ 1.5%，提前标红升温
    expect(
      velocityDisplayLevel({
        velocityPerHour: 650,
        followers: 3_000,
        breakout: 4,
        engagementRate: 0.02,
      }),
    ).toBe('hot');
    // 互动不够时不提前标红
    expect(
      velocityDisplayLevel({
        velocityPerHour: 650,
        followers: 3_000,
        breakout: 4,
        engagementRate: 0.005,
      }),
    ).toBe('none');
    // 无粉丝数时回退到纯数值分档
    expect(velocityDisplayLevel({ velocityPerHour: 1_200 })).toBe('hot');
  });
});

describe('breakoutRatio', () => {
  it('divides views by followers with a floor on followers', () => {
    expect(breakoutRatio(80_000, 10_000)).toBe(8);
    expect(breakoutRatio(500, 3)).toBe(5);
    expect(breakoutRatio(undefined, 10)).toBeNull();
    expect(breakoutRatio(10, undefined)).toBeNull();
  });

  it('is shown only at or above the threshold', () => {
    expect(shouldShowBreakout(2.99)).toBe(false);
    expect(shouldShowBreakout(3)).toBe(true);
    expect(shouldShowBreakout(null)).toBe(false);
  });

  it('projects early breakout potential for fresh posts with enough views while guarding tiny samples', () => {
    // 1 万粉博主发帖 40 分钟拿 1.2 万浏览：实际 1.2×，预计 24h 破圈远超 3×
    const early = breakoutDetail({ views: 12_000, ageHours: 40 / 60, followers: 10_000 })!;
    expect(early.actual).toBeCloseTo(1.2);
    expect(early.estimated).toBe(true);
    expect(early.value).toBeGreaterThan(10);

    // 浏览不足 300 的极小样本不做预计破圈吹捧
    const tiny = breakoutDetail({ views: 50, ageHours: 0.2, followers: 100 })!;
    expect(tiny.estimated).toBe(false);
    expect(tiny.value).toBeCloseTo(0.5);

    // 已经实际达到 3× 破圈时直接用实际值
    const reached = breakoutDetail({ views: 40_000, ageHours: 2, followers: 10_000 })!;
    expect(reached.estimated).toBe(false);
    expect(reached.value).toBe(4);
  });
});

describe('coldStartRemainingMs & engagementDiagnosis', () => {
  it('computes remaining cold-start window milliseconds', () => {
    expect(coldStartRemainingMs({ followers: 3_000, ageHours: 0.5, views: 120 })).toBe(
      Math.round(1.5 * HOUR_MS),
    );
    expect(coldStartRemainingMs({ followers: 3_000, ageHours: 2.5, views: 120 })).toBeNull();
  });

  it('diagnoses low-engagement traffic for readers and engagement strengths for creators', () => {
    expect(
      engagementDiagnosis({ views: 5_000, likes: 10, replies: 0, retweets: 0, bookmarks: 2 }),
    ).toBe('low_engagement');
    expect(
      engagementDiagnosis({ views: 5_000, likes: 20, replies: 0, retweets: 0, bookmarks: 40 }),
    ).toBeNull();
    expect(
      engagementDiagnosis({
        views: 1_000,
        likes: 20,
        replies: 10,
        quotes: 2,
        forCreator: true,
      }),
    ).toBe('strong_discussion');
    expect(
      engagementDiagnosis({
        views: 1_000,
        likes: 20,
        replies: 0,
        bookmarks: 15,
        forCreator: true,
      }),
    ).toBe('bookmark_rich');
    expect(
      engagementDiagnosis({
        views: 1_000,
        likes: 40,
        replies: 1,
        retweets: 0,
        quotes: 0,
        bookmarks: 1,
        forCreator: true,
      }),
    ).toBe('likes_heavy');
  });
});

describe('engagementRate', () => {
  it('uses X ranking weights: replies and quotes are worth far more than likes', () => {
    expect(
      engagementRate({ views: 1_000, likes: 10, retweets: 2, quotes: 1, replies: 3 }),
    ).toBeCloseTo((0.708 * 10 + 1 * 2 + 5 * 1 + 5 * 3) / 1_000);
  });

  it('treats missing interactions as zero but needs views', () => {
    expect(engagementRate({ views: 100, replies: 1 })).toBe(0.05);
    expect(engagementRate({ likes: 5 })).toBeNull();
    expect(engagementRate({ views: 0, likes: 5 })).toBeNull();
  });
});

describe('heatScore', () => {
  it('rewards velocity and breakout, and decays with age', () => {
    const fresh = heatScore({ velocityPerHour: 10_000, breakout: 0, ageHours: 0 });
    const breakout = heatScore({ velocityPerHour: 10_000, breakout: 99, ageHours: 0 });
    const older = heatScore({ velocityPerHour: 10_000, breakout: 0, ageHours: 12 });
    expect(fresh).toBeCloseTo(Math.log10(10_001));
    expect(breakout).toBeCloseTo(Math.log10(10_001) * 2); // log10(100)=2，权重 0.5 → ×2
    expect(older).toBeCloseTo(Math.log10(10_001) / Math.pow(2, 1.5));
  });

  it('caps the breakout bonus and returns null without velocity or age', () => {
    const capped = heatScore({ velocityPerHour: 100, breakout: 1e9, ageHours: 0 });
    expect(capped).toBeCloseTo(Math.log10(101) * 2);
    expect(heatScore({ velocityPerHour: null, breakout: 1, ageHours: 1 })).toBeNull();
    expect(heatScore({ velocityPerHour: 1, breakout: 1, ageHours: null })).toBeNull();
  });
});

describe('ageHours', () => {
  it('returns hours since posting', () => {
    expect(ageHours(NOW - 90 * 60_000, NOW)).toBe(1.5);
    expect(ageHours(undefined, NOW)).toBeNull();
  });
});

describe('accountTier', () => {
  it.each([
    [0, 1],
    [99, 1],
    [100, 2],
    [999, 2],
    [1_000, 3],
    [4_999, 3],
    [5_000, 4],
    [9_999, 4],
    [10_000, 5],
    [29_999, 5],
    [30_000, 6],
    [99_999, 6],
    [100_000, 7],
    [299_999, 7],
    [300_000, 8],
    [999_999, 8],
    [1_000_000, 9],
    [4_999_999, 9],
    [5_000_000, 10],
  ])('%i followers → L%i', (followers, tier) => {
    expect(accountTier(followers)).toBe(tier);
  });

  it('returns null without a follower count', () => {
    expect(accountTier(undefined)).toBeNull();
    expect(accountTier(-1)).toBeNull();
  });
});

describe('TIER_NAMES', () => {
  it('names every tier in both languages', () => {
    expect(TIER_NAMES[3].zh).toBe('新锐');
    expect(TIER_NAMES[10].en).toBe('Mega');
    expect(Object.keys(TIER_NAMES)).toHaveLength(10);
  });
});

describe('followRatio and accountFlags', () => {
  it('computes following / followers', () => {
    expect(followRatio(210, 2_893)).toBeCloseTo(0.0726, 3);
    expect(followRatio(5, 0)).toBe(5);
    expect(followRatio(undefined, 1)).toBeNull();
  });

  it('flags mutual-follow farms', () => {
    expect(
      accountFlags({ followers: 3_000, followingCount: 3_100, now: NOW }).mutualFollowFarm,
    ).toBe(true);
    expect(
      accountFlags({ followers: 1_500, followingCount: 1_500, now: NOW }).mutualFollowFarm,
    ).toBe(false);
    expect(
      accountFlags({ followers: 30_000, followingCount: 3_000, now: NOW }).mutualFollowFarm,
    ).toBe(false);
  });

  it('flags new accounts', () => {
    expect(accountFlags({ createdAt: NOW - 89 * DAY_MS, now: NOW }).newAccount).toBe(true);
    expect(accountFlags({ createdAt: NOW - 91 * DAY_MS, now: NOW }).newAccount).toBe(false);
    expect(accountFlags({ now: NOW }).newAccount).toBe(false);
  });

  it('flags small accounts that follow far more than follow them', () => {
    expect(
      accountFlags({ followers: 100, followingCount: 1_500, now: NOW }).abnormalFollowRatio,
    ).toBe(true);
    expect(
      accountFlags({ followers: 600, followingCount: 7_000, now: NOW }).abnormalFollowRatio,
    ).toBe(false);
  });
});

describe('formatCountZh', () => {
  it.each([
    [0, '0'],
    [999, '999'],
    [9_999, '9999'],
    [10_000, '1万'],
    [12_345, '1.2万'],
    [32_000, '3.2万'],
    [999_999, '99.9万'],
    [1_200_000, '120万'],
    [99_996_000, '1亿'],
    [150_000_000, '1.5亿'],
  ])('%i → %s', (value, text) => {
    expect(formatCountZh(value)).toBe(text);
  });

  it('returns an empty string for invalid input', () => {
    expect(formatCountZh(Number.NaN)).toBe('');
    expect(formatCountZh(-1)).toBe('');
  });
});

describe('viralScore', () => {
  it('combines projected 24h views, dilution-adjusted engagement and log breakout', () => {
    // 24h 后实际 10 万浏览（log 刻度 1K→500K ≈ 33.3 分）+ 泛流量稀释校准后满互动分（35 分）+ 对数破圈 ×5（8× 满分 ≈ 16.2 分）
    expect(
      viralScore({
        ageHours: 30,
        views: 100_000,
        likes: 1_000,
        replies: 300,
        retweets: 340,
        quotes: 0,
        followers: 20_000,
      }),
    ).toBe(85);
  });

  it('rewards bookmark-rich breakout posts while keeping routine big-account posts modest', () => {
    const withBookmarks = viralScore({
      ageHours: 6.2,
      views: 22_636,
      likes: 287,
      retweets: 25,
      replies: 31,
      quotes: 4,
      bookmarks: 327,
      followers: 22_000,
    })!;
    const withoutBookmarks = viralScore({
      ageHours: 6.2,
      views: 22_636,
      likes: 287,
      retweets: 25,
      replies: 31,
      quotes: 4,
      bookmarks: 0,
      followers: 22_000,
    })!;
    expect(withBookmarks).toBe(73);
    expect(withBookmarks - withoutBookmarks).toBeGreaterThanOrEqual(12);

    // 50 万粉大号日常水帖（未破圈、低互动）：不应虚高进爆款档
    const bigRoutine = viralScore({
      ageHours: 6,
      views: 25_000,
      likes: 150,
      retweets: 10,
      replies: 8,
      quotes: 1,
      bookmarks: 15,
      followers: 500_000,
    })!;
    expect(bigRoutine).toBeLessThan(40);
  });

  it('lets high-exposure viral posts reach 90-100 without inflating hollow ads', () => {
    // 真实 50 万爆款（0.7% 赞 + 0.056% 评 + 0.18% 藏 + 破圈）：稀释校准后应能冲满 100
    const megaHit = viralScore({
      ageHours: 24,
      views: 500_000,
      likes: 3_500,
      retweets: 250,
      quotes: 80,
      replies: 280,
      bookmarks: 900,
      followers: 22_000,
    })!;
    expect(megaHit).toBe(100);

    // 20 万破圈爆款：稳进 90+ 爆火档
    const strongHit = viralScore({
      ageHours: 12,
      views: 200_000,
      likes: 1_500,
      retweets: 120,
      quotes: 40,
      replies: 160,
      bookmarks: 400,
      followers: 22_000,
    })!;
    expect(strongHit).toBeGreaterThanOrEqual(90);

    // 50 万低互动买量/空壳曝光：互动项几乎不得分，不得虚高进 85+ 爆火档
    const hollowAd = viralScoreDetail({
      ageHours: 24,
      views: 500_000,
      likes: 200,
      retweets: 5,
      quotes: 2,
      replies: 10,
      bookmarks: 10,
      followers: 50_000,
    })!;
    expect(hollowAd.engagementScore).toBeLessThan(2);
    expect(hollowAd.total).toBeLessThan(70);
  });

  it('keeps engagement score strictly monotonic when only empty views grow and respects custom cap overrides', () => {
    let prev = Number.POSITIVE_INFINITY;
    for (const views of [1_000, 3_000, 10_000, 50_000, 200_000, 500_000, 1_500_000]) {
      const detail = viralScoreDetail({ ageHours: 24, views, likes: 40, replies: 8 })!;
      expect(detail.engagementScore).toBeLessThanOrEqual(prev);
      prev = detail.engagementScore;
    }

    // 自定义更低的 weightedEngagement 满分线时，封底按比例缩放，不被固定常量反超
    const customLowCap = viralScoreDetail(
      { ageHours: 24, views: 500_000, likes: 500, replies: 50 },
      { viralCaps: { projectedViews: 500_000, weightedEngagement: 0.004, breakout: 8 } },
    )!;
    expect(customLowCap.engagementScore).toBe(customLowCap.engagementMax);
  });

  it('caps at 100, needs views, and ignores breakout without followers', () => {
    expect(viralScore({ ageHours: 30, views: 2e6, replies: 2e6, followers: 1 })).toBe(100);
    expect(viralScore({ ageHours: 1, likes: 1 })).toBeNull();
    expect(viralScore({ ageHours: 30, views: 1_000 })).toBe(0);
  });

  it('rewards a post that is early but fast via the 24h projection', () => {
    const early = viralScore({ ageHours: 0.5, views: 5_000 })!;
    const late = viralScore({ ageHours: 30, views: 5_000 })!;
    expect(early).toBeGreaterThan(late);
  });

  it('dampens tiny-sample engagement noise while projecting early breakout fairly', () => {
    // 刚发 6 分钟、仅 30 次浏览和 1 条回复：不会因为小分母拿到高分
    const noisy = viralScore({ ageHours: 0.1, views: 30, replies: 1, followers: 100 })!;
    expect(noisy).toBeLessThan(15);

    // 刚发 30 分钟已有 4000 浏览（预计 24h ~8.26万，8.3× 粉丝）：破圈分应按预计值计
    const earlyBreakout = viralScore({
      ageHours: 0.5,
      views: 4_000,
      likes: 120,
      replies: 20,
      retweets: 25,
      followers: 10_000,
    })!;
    expect(earlyBreakout).toBeGreaterThanOrEqual(55);
  });
});

describe('replyOpportunity', () => {
  it('integrates the decaying view rate over the remaining window', () => {
    const result = replyOpportunity({ velocityPerHour: 10_000, ageHours: 4, replies: 30 })!;
    const expected = (10_000 / LAMBDA) * (1 - Math.exp(-LAMBDA * 20));
    expect(result.hoursLeft).toBe(20);
    expect(result.remainingViews).toBeCloseTo(expected);
    expect(result.competition).toBe(30);
    expect(result.score).toBeCloseTo(expected / 50);
  });

  it('prefers fewer replies at the same velocity', () => {
    const crowded = replyOpportunity({ velocityPerHour: 5_000, ageHours: 2, replies: 500 })!;
    const quiet = replyOpportunity({ velocityPerHour: 5_000, ageHours: 2, replies: 5 })!;
    expect(quiet.score).toBeGreaterThan(crowded.score);
  });

  it('returns null after the window or without velocity', () => {
    expect(replyOpportunity({ velocityPerHour: 1_000, ageHours: 25, replies: 0 })).toBeNull();
    expect(replyOpportunity({ velocityPerHour: null, ageHours: 1 })).toBeNull();
  });
});

describe('postRatios', () => {
  it('computes total engagement and diagnostic ratios cleanly', () => {
    const r = postRatios({
      views: 10_000,
      likes: 200,
      retweets: 30,
      quotes: 10,
      replies: 50,
      bookmarks: 80,
    });
    expect(r.totalEngagement).toBe(370);
    expect(r.totalEngagementRate).toBeCloseTo(0.037);
    expect(r.bookmarkToLike).toBeCloseTo(0.4);
    expect(r.repostToLike).toBeCloseTo(0.2);
    expect(r.replyToLike).toBeCloseTo(0.25);
    expect(r.quoteShare).toBeCloseTo(0.25);
  });

  it('returns null for ratios whose denominator is missing or zero', () => {
    const r = postRatios({ views: 0, likes: 0, retweets: 0, quotes: 0, replies: 5, bookmarks: 3 });
    expect(r.totalEngagement).toBe(8);
    expect(r.totalEngagementRate).toBeNull();
    expect(r.bookmarkToLike).toBeNull();
    expect(r.repostToLike).toBeNull();
    expect(r.replyToLike).toBeNull();
    expect(r.quoteShare).toBeNull();
  });
});

describe('engagementWeightBreakdown & viralScoreDetail', () => {
  it('breaks down X vm-ranker weighted contributions, per-1k-view scores, and sums shares to 1', () => {
    const b = engagementWeightBreakdown({
      views: 10_000,
      likes: 100,
      retweets: 20,
      quotes: 10,
      replies: 30,
    })!;
    expect(b.totalWeighted).toBeCloseTo(100 * 0.708 + 20 * 1 + 10 * 5 + 30 * 5);
    expect(b.totalPer1kViews).toBeCloseTo(29.08);
    const totalShare = b.parts.reduce((sum, p) => sum + p.share, 0);
    expect(totalShare).toBeCloseTo(1);
    expect(b.parts.find((p) => p.kind === 'reply')?.per1kViews).toBeCloseTo(15);
    expect(b.parts.find((p) => p.kind === 'quote')?.per1kViews).toBeCloseTo(5);
    expect(b.parts.find((p) => p.kind === 'retweet')?.per1kViews).toBeCloseTo(2);
    expect(b.parts.find((p) => p.kind === 'like')?.per1kViews).toBeCloseTo(7.08);

    const noViews = engagementWeightBreakdown({ likes: 10 })!;
    expect(noViews.totalPer1kViews).toBeNull();
    expect(noViews.parts.find((p) => p.kind === 'like')?.per1kViews).toBeNull();
  });

  it('returns null when no interactions exist', () => {
    expect(engagementWeightBreakdown({ likes: 0, retweets: 0, quotes: 0, replies: 0 })).toBeNull();
    expect(engagementWeightBreakdown({})).toBeNull();
  });

  it('matches viralScore total and returns three additive sub-scores', () => {
    const input = {
      views: 50_000,
      ageHours: 4,
      likes: 600,
      retweets: 80,
      quotes: 25,
      replies: 90,
      followers: 10_000,
    };
    const detail = viralScoreDetail(input)!;
    expect(detail.total).toBe(viralScore(input));
    expect(detail.viewsMax).toBe(45);
    expect(detail.engagementMax).toBe(35);
    expect(detail.breakoutMax).toBe(20);
    expect(Math.round(detail.viewsScore + detail.engagementScore + detail.breakoutScore)).toBe(
      detail.total,
    );
    expect(viralScoreDetail({ views: 0, ageHours: 1 })).toBeNull();
  });
});

describe('preViralScoreDetail: 事前爆款预测', () => {
  it('returns null for missing/zero views or posts past the 48h window', () => {
    expect(preViralScoreDetail({ views: 0, ageHours: 1 })).toBeNull();
    expect(preViralScoreDetail({ ageHours: 1 })).toBeNull();
    expect(preViralScoreDetail({ views: 5_000, ageHours: 49 })).toBeNull();
  });

  it('computes second-order acceleration d²V/dt² from multi-point history and detects takeoff', () => {
    // t=0: 400 -> t=30m: 1,000 (v1=1200/h) -> t=60m: 3,400 (v2=4800/h)
    // midGap = 0.5h => d²V/dt² = (4800 - 1200) / 0.5 = 7200 views/h²
    const takeoff = preViralScoreDetail({
      views: 3_400,
      ageHours: 1.5,
      likes: 120,
      bookmarks: 85,
      replies: 24,
      quotes: 8,
      retweets: 35,
      authorMedianViews: 1_500,
      history: [
        { views: 400, at: NOW - 60 * 60_000 },
        { views: 1_000, at: NOW - 30 * 60_000 },
      ],
      observedAt: NOW,
    })!;

    expect(takeoff.accelerationPerHourSq).toBeCloseTo(7_200, 1);
    expect(takeoff.accelerationScore).toBeGreaterThan(22);
    expect(takeoff.scissorScore).toBeGreaterThan(25);
    expect(takeoff.baselineMultiple).not.toBeNull();
    expect(takeoff.baselineMultiple!).toBeGreaterThan(3);
    expect(takeoff.total).toBeGreaterThanOrEqual(75);
    expect(takeoff.stage).toBe('breakout');
    expect(takeoff.label).toBe('加速起飞');
  });

  it('ignores noisy sub-5m points and cache-lag regressions in history', () => {
    // 只有 2 个有效间隔点（中间点仅差 1 分钟，且含一次回退），不强行算出假加速度
    const noisy = preViralScoreDetail({
      views: 1_200,
      ageHours: 2,
      likes: 20,
      history: [
        { views: 1_500, at: NOW - 20 * 60_000 }, // 缓存回退高于当前 views
        { views: 1_100, at: NOW - 2 * 60_000 }, // 间隔 < 5min
      ],
      observedAt: NOW,
    })!;
    expect(noisy.accelerationPerHourSq).toBeNull();
    expect(noisy.accelerationScore).toBe(0);
  });

  it('rewards high bookmark/engagement-to-view scissor gap while views are still early, and tapers once post-viral', () => {
    // 同等高藏赞率：早期 4,000 浏览（剪刀差拉满）vs 已放量 800,000 浏览（已进入事后爆款阶段）
    const early = preViralScoreDetail({
      views: 4_000,
      ageHours: 1,
      likes: 150,
      bookmarks: 110,
      replies: 20,
      quotes: 6,
      authorMedianViews: 2_000,
    })!;
    const postViral = preViralScoreDetail({
      views: 800_000,
      ageHours: 12,
      likes: 30_000,
      bookmarks: 22_000,
      replies: 4_000,
      quotes: 1_200,
      authorMedianViews: 2_000,
    })!;

    expect(early.scissorGap).toBeGreaterThan(0.7);
    expect(early.label).toBe('藏赞剪刀差');
    expect(postViral.scissorGap).toBeLessThan(early.scissorGap * 0.5);
  });

  it('prevents tiny-view posts from getting inflated pre-viral scores', () => {
    const tiny = preViralScoreDetail({
      views: 12,
      ageHours: 0.1,
      likes: 3,
      bookmarks: 2,
      authorMedianViews: 1_000,
    })!;
    expect(tiny.total).toBeLessThan(15);
    expect(tiny.stage).toBe('none');
    expect(tiny.label).toBeNull();
  });

  it('falls back to followers breakout when authorMedianViews is unavailable and damps old posts', () => {
    const fresh = preViralScoreDetail({
      views: 8_000,
      ageHours: 3,
      likes: 140,
      bookmarks: 90,
      followers: 2_000,
    })!;
    const stale = preViralScoreDetail({
      views: 8_000,
      ageHours: 40,
      likes: 140,
      bookmarks: 90,
      followers: 2_000,
    })!;
    expect(fresh.baselineMultiple).not.toBeNull();
    expect(fresh.baselineScore).toBeGreaterThan(15);
    expect(stale.total).toBeLessThan(fresh.total);
  });
});

describe('replyOpportunityV2: 热评垄断度惩罚 + CRM 关系加权', () => {
  const BASE_INPUT = {
    velocityPerHour: 2_000,
    ageHours: 2,
    replies: 15,
  };

  it('degrades identically to replyOpportunity when optional v2 fields are omitted', () => {
    const v1 = replyOpportunity(BASE_INPUT)!;
    const v2 = replyOpportunityV2(BASE_INPUT)!;
    expect(v2.baseScore).toBeCloseTo(v1.score);
    expect(v2.score).toBeCloseTo(v1.score);
    expect(v2.monopolyPenalty).toBe(1);
    expect(v2.crmMultiplier).toBe(1);
    expect(v2.cooldownMultiplier).toBe(1);
    expect(v2.factors).toHaveLength(1);
  });

  it('returns null when base replyOpportunity is null (expired or missing velocity)', () => {
    expect(replyOpportunityV2({ velocityPerHour: null, ageHours: 2 })).toBeNull();
    expect(replyOpportunityV2({ velocityPerHour: 2_000, ageHours: 25 })).toBeNull();
  });

  it('penalizes threads monopolized by high-like top comments monotonically', () => {
    const openField = replyOpportunityV2({ ...BASE_INPUT, topReplyLikes: 4, postLikes: 500 })!;
    const moderate = replyOpportunityV2({ ...BASE_INPUT, topReplyLikes: 60, postLikes: 500 })!;
    const monopolized = replyOpportunityV2({
      ...BASE_INPUT,
      topReplyLikes: 320,
      postLikes: 500,
      topReplyCount: 3,
    })!;

    expect(openField.monopolyPenalty).toBe(1);
    expect(moderate.monopolyPenalty).toBeLessThan(1);
    expect(monopolized.monopolyPenalty).toBeLessThan(moderate.monopolyPenalty);
    expect(monopolized.monopolyPenalty).toBeGreaterThanOrEqual(0.25);
    expect(monopolized.score).toBeLessThan(moderate.score);
    expect(monopolized.factors.some((f) => f.key === 'monopoly_penalty')).toBe(true);
  });

  it('boosts core mutual / target contacts and applies interaction cooldown vs reconnect boost', () => {
    const base = replyOpportunityV2(BASE_INPUT)!;
    const coreFresh = replyOpportunityV2({
      ...BASE_INPUT,
      crm: { tier: 'core_mutual', isBlueVerified: true, daysSinceLastInteraction: 0 },
    })!;
    const coreNormal = replyOpportunityV2({
      ...BASE_INPUT,
      crm: { tier: 'core_mutual', isBlueVerified: true, daysSinceLastInteraction: 4 },
    })!;
    const coreReconnect = replyOpportunityV2({
      ...BASE_INPUT,
      crm: { tier: 'core_mutual', isBlueVerified: true, daysSinceLastInteraction: 21 },
    })!;
    const targetContact = replyOpportunityV2({
      ...BASE_INPUT,
      crm: { tier: 'target_contact', isBlueVerified: false, daysSinceLastInteraction: 5 },
    })!;

    expect(coreFresh.cooldownMultiplier).toBe(0.75);
    expect(coreNormal.cooldownMultiplier).toBe(1);
    expect(coreReconnect.cooldownMultiplier).toBe(1.25);

    expect(coreReconnect.score).toBeGreaterThan(coreNormal.score);
    expect(coreNormal.score).toBeGreaterThan(coreFresh.score);
    expect(coreNormal.score).toBeGreaterThan(targetContact.score);
    expect(targetContact.score).toBeGreaterThan(base.score);

    expect(coreReconnect.factors.map((f) => f.key)).toEqual([
      'base_window',
      'crm_tier',
      'crm_cooldown',
    ]);
  });

  it('followRatio 对 NaN 与 Infinity 返回 null', () => {
    expect(followRatio(Number.NaN, 10)).toBeNull();
    expect(followRatio(10, Number.POSITIVE_INFINITY)).toBeNull();
    expect(followRatio(20, 4)).toBe(5);
  });
});
