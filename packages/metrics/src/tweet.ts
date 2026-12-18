/**
 * 单条推文指标：流速、预计 24h 浏览、破圈系数、爆帖指数、回复机会、本页热度分。
 *
 * 浏览量模型与 X「热门帖子」候选源一致（xai-org/x-algorithm home-mixer/util/popular_posts.rs）：
 *   累计浏览 V(t) = A·(1 − e^(−λt))，λ = ln2 / 8h，t 下限 0.5h
 * X 用 A·(1 − e^(−24λ)) 作为「预计 24 小时浏览」给全站热门帖子排序。我们沿用这个模型：
 * - 只看到一次时，当前流速 = V'(t) = A·λ·e^(−λt)，而不是全程平均（全程平均会高估老帖子的速度）；
 * - 两次观测间隔够长时结合实际增量：降温直接信任实测，加速则在对数域向衰减先验收缩并结合
 *   X vm-ranker 加权互动率校准，防止 X 多级缓存滞后在短窗口内把流速放大数倍。
 *
 * 纯函数，时间一律用 Unix 毫秒，由调用方传入 `now`。输入缺字段时返回 null（界面不显示），而不是 0。
 */
import { HOUR_MS, resolveConfig, type MetricsConfig } from './config';

export interface ViewObservation {
  views: number;
  /** 观测时间，Unix 毫秒。 */
  at: number;
}

export interface VelocityInput {
  /** 发帖时间，Unix 毫秒。 */
  createdAt?: number;
  views?: number;
  now: number;
  /** 本次 `views` 实际被观测到的时刻（Unix 毫秒）；缺省时认为就是 `now`。 */
  observedAt?: number;
  /** 同一帖子更早的一次观测；有它且间隔足够时进入差分估算。 */
  previous?: ViewObservation;
  /** 可选互动计数：用于按 X vm-ranker 权重校准上行差分可信度，缺省时按中性先验收缩。 */
  likes?: number;
  retweets?: number;
  replies?: number;
  quotes?: number;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** 发帖后经过的小时数；时间缺失或在未来时返回 null。 */
export function ageHours(createdAt: number | undefined, now: number): number | null {
  if (!isCount(createdAt) || !Number.isFinite(now) || now < createdAt) return null;
  return (now - createdAt) / HOUR_MS;
}

function lambda(config: MetricsConfig): number {
  return Math.LN2 / config.decayHalfLifeHours;
}

/** 到 t 小时为止已经发生的浏览占总量的比例：1 − e^(−λt)。 */
function elapsedShare(age: number, config: MetricsConfig): number {
  return 1 - Math.exp(-lambda(config) * Math.max(age, config.decayFloorHours));
}

/** 单点衰减模型在帖子年龄 `age` 小时处的瞬时流速 V'(age)。 */
function modelRate(views: number, age: number, config: MetricsConfig): number {
  const l = lambda(config);
  const t = Math.max(age, config.decayFloorHours);
  const total = views / elapsedShare(age, config);
  return total * l * Math.exp(-l * t);
}

/**
 * 预计 24 小时浏览（X 热门帖子同款公式）。超过 24 小时的帖子返回实际浏览量。
 */
export function projectedViews(
  views: number | undefined,
  age: number | null,
  overrides?: Partial<MetricsConfig>,
): number | null {
  if (!isCount(views) || age === null) return null;
  const config = resolveConfig(overrides);
  if (age >= config.projectionWindowHours) return views;
  const saturation = 1 - Math.exp(-lambda(config) * config.projectionWindowHours);
  return Math.max(views, (views * saturation) / elapsedShare(age, config));
}

/**
 * 上行差分向衰减先验收缩的等效先验时长（小时）：
 * X 的 OON 破圈依赖 vm-ranker 价值模型（互动率 × 权重），低互动帖子的短窗口暴涨高度疑似缓存补差，
 * 收缩更强；高互动帖子则更快放行真实加速。
 */
function upwardPriorHours(input: VelocityInput, views: number, config: MetricsConfig): number {
  const hasEngagement =
    isCount(input.likes) ||
    isCount(input.replies) ||
    isCount(input.retweets) ||
    isCount(input.quotes);
  if (!hasEngagement) return Math.max(0, config.velocityPriorUpHours);
  const prior = Math.max(0, config.viralPriorViews);
  const smoothedRate = weightedEngagement(input, config) / (views + prior);
  const cap = config.viralCaps.weightedEngagement;
  const signal = cap > 0 ? clamp01(smoothedRate / cap) : 0;
  const minHours = Math.max(0, config.velocityPriorUpMinHours);
  const maxHours = Math.max(minHours, config.velocityPriorUpMaxHours);
  return maxHours - (maxHours - minHours) * signal;
}

export type VelocitySource = 'measured' | 'estimated';
export type VelocityTrend = 'accelerating' | 'steady' | 'cooling';

export interface VelocityDetail {
  /** 当前流速（浏览/小时）。 */
  rate: number;
  /** measured = 多点差分收缩；estimated = 单点 X 衰减模型估算。 */
  source: VelocitySource;
  /** 仅 measured 时给出相对衰减模型的趋势方向；单点估算为 null。 */
  trend: VelocityTrend | null;
  /** 实测差分窗口跨度（毫秒）；单点估算为 null。 */
  gapMs: number | null;
  /** 实测差分浏览增量；单点估算为 null。 */
  deltaViews: number | null;
  /** 观测时刻的单点模型先验流速（浏览/小时）。 */
  priorRate: number;
}

/**
 * 当前流速详情（浏览/小时 + 实测/估算口径 + 趋势方向）。
 * - 先在观测时刻 `observedAt`（缺省为 `now`）求单点衰减先验 `obsPrior`；
 * - 若有合法的 `previous`（间隔 ≥ velocityMinGapMs、未倒退、非老帖未水合 0 值）：
 *   - 实测增速 ≤ `obsPrior`（降温/平缓）：直接信任实测增速，不被早期脉冲先验拉高；
 *   - 实测增速 > `obsPrior`（加速/疑似缓存补差）：在对数域按 `w = Δt / (Δt + τ_up)` 向 `obsPrior` 收缩，
 *     其中 `τ_up` 结合 X vm-ranker 加权互动率校准；
 * - 若距上次观测已过去一段时间（`now > observedAt`）：
 *   - 单点观测受「当前已证实下界 `modelRate(views, ageAtNow)`」封顶，不虚构未观测期间的新增浏览；
 *   - 差分观测高于已证实下界的溢价按 `velocityStaleHalfLifeHours` 额外衰减，防止挂机页面残留虚高；
 * - 帖子超过 velocityMaxAgeHours（X 不再推荐）返回 null。
 */
export function velocityDetail(
  input: VelocityInput,
  overrides?: Partial<MetricsConfig>,
): VelocityDetail | null {
  const config = resolveConfig(overrides);
  const ageAtNow = ageHours(input.createdAt, input.now);
  if (ageAtNow === null || !isCount(input.views) || ageAtNow > config.velocityMaxAgeHours) {
    return null;
  }

  let obsTime = input.now;
  if (input.observedAt !== undefined) {
    if (!isCount(input.observedAt)) return null;
    obsTime = Math.min(input.now, input.observedAt);
  }
  const obsAge = ageHours(input.createdAt, obsTime);
  if (obsAge === null) return null;

  const l = lambda(config);
  const staleHours = Math.max(0, (input.now - obsTime) / HOUR_MS);
  const obsDecay = Math.exp(-l * staleHours);
  const obsPrior = modelRate(input.views, obsAge, config);
  const confirmedAtNow = modelRate(input.views, ageAtNow, config);

  const previous = input.previous;
  if (
    previous &&
    isCount(previous.views) &&
    isCount(previous.at) &&
    obsTime - previous.at >= config.velocityMinGapMs &&
    input.views >= previous.views &&
    !(previous.views === 0 && previous.at - input.createdAt! > config.velocityZeroBaselineGraceMs)
  ) {
    const gapMs = obsTime - previous.at;
    const gapHours = gapMs / HOUR_MS;
    const deltaViews = input.views - previous.views;
    const rawRate = deltaViews / gapHours;
    let rateAtObs: number;
    if (rawRate <= obsPrior || obsPrior <= 0) {
      rateAtObs = rawRate;
    } else {
      const tauUp = upwardPriorHours(input, input.views, config);
      const weight = tauUp <= 0 ? 1 : gapHours / (gapHours + tauUp);
      rateAtObs = Math.pow(rawRate, weight) * Math.pow(obsPrior, 1 - weight);
    }
    const decayed = rateAtObs * obsDecay;
    let rate = decayed;
    if (staleHours > 0 && decayed > confirmedAtNow) {
      const staleHalfLife = config.velocityStaleHalfLifeHours;
      if (staleHalfLife <= 0) {
        rate = confirmedAtNow;
      } else {
        const staleFade = Math.exp(-(Math.LN2 / staleHalfLife) * staleHours);
        rate = confirmedAtNow + (decayed - confirmedAtNow) * staleFade;
      }
    }
    const trend: VelocityTrend =
      obsPrior > 0 && rawRate >= obsPrior * config.velocityTrendUpRatio
        ? 'accelerating'
        : obsPrior > 0 && rawRate <= obsPrior * config.velocityTrendDownRatio
          ? 'cooling'
          : 'steady';
    return {
      rate,
      source: 'measured',
      trend,
      gapMs,
      deltaViews,
      priorRate: obsPrior,
    };
  }

  return {
    rate: Math.min(obsPrior * obsDecay, confirmedAtNow),
    source: 'estimated',
    trend: null,
    gapMs: null,
    deltaViews: null,
    priorRate: obsPrior,
  };
}

/** 当前流速（浏览/小时）；详情请用 `velocityDetail`。 */
export function velocityPerHour(
  input: VelocityInput,
  overrides?: Partial<MetricsConfig>,
): number | null {
  return velocityDetail(input, overrides)?.rate ?? null;
}

export function shouldShowVelocity(
  perHour: number | null,
  overrides?: Partial<MetricsConfig>,
): boolean {
  return perHour !== null && perHour >= resolveConfig(overrides).velocityShowAtLeast;
}

/** none = 还没火；hot = 火了；rocket = 爆了。 */
export type VelocityLevel = 'none' | 'hot' | 'rocket';

export function velocityLevel(
  perHour: number | null,
  overrides?: Partial<MetricsConfig>,
): VelocityLevel {
  if (perHour === null) return 'none';
  const config = resolveConfig(overrides);
  if (perHour >= config.velocityRocketPerHour) return 'rocket';
  if (perHour >= config.velocityHotPerHour) return 'hot';
  return 'none';
}

export interface VelocityDisplayInput {
  velocityPerHour: number | null;
  followers?: number;
  breakout?: number | null;
  engagementRate?: number | null;
}

/** 大号量级门槛软校准起点（10 万粉起，L7–L10）。 */
const LARGE_AUTHOR_FLOOR = 100_000;
/** 中小号破圈提前升温的最低流速与互动率门槛。 */
const SMALL_AUTHOR_EARLY_HOT_RATE = 500;
const SMALL_AUTHOR_EARLY_HOT_ENGAGEMENT = 0.015;

/**
 * 时间线徽标视觉分档（结合博主量级与破圈/互动软校准）：
 * - 10 万粉以上大号若未破圈（breakout < 2），温和抬高红/爆门槛，避免大号日常水帖满屏跳动大红底；
 * - 5 万粉以下中小号若已显著破圈（≥ 3×）且加权互动率达标（≥ 1.5%），流速 ≥ 500/h 即可提前标红升温；
 * - 粉丝数未知时回退到纯数值分档 `velocityLevel`。
 */
export function velocityDisplayLevel(
  input: VelocityDisplayInput,
  overrides?: Partial<MetricsConfig>,
): VelocityLevel {
  const perHour = input.velocityPerHour;
  if (perHour === null) return 'none';
  const config = resolveConfig(overrides);
  if (!isCount(input.followers)) return velocityLevel(perHour, config);

  const breakout = input.breakout ?? null;
  let hotThreshold = config.velocityHotPerHour;
  let rocketThreshold = config.velocityRocketPerHour;
  if (input.followers >= LARGE_AUTHOR_FLOOR && (breakout === null || breakout < 2)) {
    const scale = 1 + 0.5 * Math.log10(input.followers / LARGE_AUTHOR_FLOOR);
    hotThreshold *= scale;
    rocketThreshold *= scale;
  }
  if (perHour >= rocketThreshold) return 'rocket';
  if (perHour >= hotThreshold) return 'hot';
  if (
    input.followers <= config.coldStartFollowerCap &&
    perHour >= SMALL_AUTHOR_EARLY_HOT_RATE &&
    breakout !== null &&
    breakout >= config.breakoutShowAtLeast &&
    input.engagementRate !== null &&
    input.engagementRate !== undefined &&
    input.engagementRate >= SMALL_AUTHOR_EARLY_HOT_ENGAGEMENT
  ) {
    return 'hot';
  }
  return 'none';
}

/** 破圈系数 = 浏览量 / max(作者粉丝数, breakoutMinFollowers)。 */
export function breakoutRatio(
  views: number | undefined,
  followers: number | undefined,
  overrides?: Partial<MetricsConfig>,
): number | null {
  if (!isCount(views) || !isCount(followers)) return null;
  const config = resolveConfig(overrides);
  return views / Math.max(followers, config.breakoutMinFollowers);
}

export interface BreakoutDetail {
  /** 实际已达破圈倍数。 */
  actual: number;
  /** 展示值：实际已达门槛时用 actual；否则对未满 24h 且样本足够的新帖用置信收缩后的预计 24h 破圈。 */
  value: number;
  /** true 表示展示的是预计 24h 破圈潜力（~×N），false 表示已实际达到。 */
  estimated: boolean;
}

/**
 * 破圈详情：既反映实际已达破圈，也对未满 24 小时且浏览量足够的新帖提前给出预计破圈潜力，
 * 口径与 `viralScore` 保持一致（预计 24h 浏览 × 样本置信度）。
 */
export function breakoutDetail(
  input: { views?: number; ageHours: number | null; followers?: number },
  overrides?: Partial<MetricsConfig>,
): BreakoutDetail | null {
  const actual = breakoutRatio(input.views, input.followers, overrides);
  if (actual === null) return null;
  const config = resolveConfig(overrides);
  if (actual >= config.breakoutShowAtLeast) {
    return { actual, value: actual, estimated: false };
  }
  if (
    input.ageHours !== null &&
    input.ageHours < config.projectionWindowHours &&
    isCount(input.views) &&
    input.views >= config.breakoutProjectedMinViews
  ) {
    const projected = projectedViews(input.views, input.ageHours, config);
    const projectedRatio =
      projected !== null ? breakoutRatio(projected, input.followers, config) : null;
    if (projectedRatio !== null) {
      const confidence = input.views / (input.views + Math.max(0, config.viralPriorViews));
      const estimatedValue = projectedRatio * confidence;
      if (estimatedValue >= config.breakoutShowAtLeast && estimatedValue > actual) {
        return { actual, value: estimatedValue, estimated: true };
      }
    }
  }
  return { actual, value: actual, estimated: false };
}

export function shouldShowBreakout(
  ratio: number | null,
  overrides?: Partial<MetricsConfig>,
): boolean {
  return ratio !== null && ratio >= resolveConfig(overrides).breakoutShowAtLeast;
}

export interface EngagementInput {
  views?: number;
  likes?: number;
  retweets?: number;
  replies?: number;
  quotes?: number;
}

function countOrZero(value: number | undefined): number {
  return isCount(value) ? value : 0;
}

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

function weightedEngagement(input: EngagementInput, config: MetricsConfig): number {
  const w = config.engagementWeights;
  return (
    w.like * countOrZero(input.likes) +
    w.reply * countOrZero(input.replies) +
    w.retweet * countOrZero(input.retweets) +
    w.quote * countOrZero(input.quotes)
  );
}

/**
 * 加权互动率 = (0.708×点赞 + 5×回复 + 1×转发 + 5×引用) ÷ 浏览。
 * 权重取自 X 排序模型（config.engagementWeights）：回复和引用远比点赞值钱。
 * 没有浏览量时返回 null；单项互动缺失按 0 计。
 */
export function engagementRate(
  input: EngagementInput,
  overrides?: Partial<MetricsConfig>,
): number | null {
  if (!isCount(input.views) || input.views === 0) return null;
  return weightedEngagement(input, resolveConfig(overrides)) / input.views;
}

export interface HeatInput {
  velocityPerHour: number | null;
  breakout: number | null;
  ageHours: number | null;
}

/**
 * 本页热度分（「本页热帖」排序用）：
 *   H = log10(1 + v) × (1 + w × min(log10(1 + r), cap)) × 1 / (1 + age / decayHours)^power
 * 流速或年龄缺失时返回 null（不参与排序）；破圈系数缺失按 0。
 */
export function heatScore(input: HeatInput, overrides?: Partial<MetricsConfig>): number | null {
  if (input.velocityPerHour === null || input.ageHours === null) return null;
  const config = resolveConfig(overrides);
  const velocityTerm = Math.log10(1 + Math.max(0, input.velocityPerHour));
  const breakoutTerm =
    1 +
    config.heatBreakoutWeight *
      Math.min(Math.log10(1 + Math.max(0, input.breakout ?? 0)), config.heatBreakoutLogCap);
  const decay =
    1 / Math.pow(1 + Math.max(0, input.ageHours) / config.heatDecayHours, config.heatDecayPower);
  return velocityTerm * breakoutTerm * decay;
}

export interface ViralScoreInput extends EngagementInput {
  ageHours: number | null;
  followers?: number;
  bookmarks?: number;
}

/** 爆帖指数里「预计 24h 浏览」从这个量开始得分（log 刻度，1 千 → 0，满分值 → 满分）。 */
const VIRAL_VIEWS_FLOOR = 1_000;
/**
 * 互动质量泛流量稀释校准参数（小流量粉丝圈 → 大曝光 OON 推荐池）：
 * - ≤ 3,000 浏览按完整基准线（5%）严格打分；
 * - 超过 3,000 浏览后，满分加权互动率随 (views + prior) 按 −0.28 幂律平滑衰减，
 *   至约 50 万浏览时封底在基准线的 25%（1.25%）；
 * - 稀释指数 0.28 < 1，保证空涨浏览不涨互动时互动分仍严格单调下降，不抬高空壳水帖或买量广告。
 */
const VIRAL_ENGAGEMENT_DILUTION_ANCHOR = 3_000;
const VIRAL_ENGAGEMENT_DILUTION_ALPHA = 0.28;
const VIRAL_ENGAGEMENT_DILUTION_MIN_RATIO = 0.25;

function effectiveEngagementCap(views: number, prior: number, baseCap: number): number {
  if (baseCap <= 0) return 0;
  const scale = Math.max(1, (views + prior) / (VIRAL_ENGAGEMENT_DILUTION_ANCHOR + prior));
  const dilution = Math.max(
    VIRAL_ENGAGEMENT_DILUTION_MIN_RATIO,
    Math.pow(scale, -VIRAL_ENGAGEMENT_DILUTION_ALPHA),
  );
  return baseCap * dilution;
}

export interface ViralScoreBreakdown {
  /** 总分 0–100（整数）。 */
  total: number;
  /** 预计 24h 浏览得分（对应 X 热门池 popular_posts.rs）。 */
  viewsScore: number;
  viewsMax: number;
  /** 加权互动率得分（对应 vm-ranker 权重，含小样本平滑）。 */
  engagementScore: number;
  engagementMax: number;
  /** 破圈表现得分（对应抵消 OON ×0.75 折扣，含置信收缩）。 */
  breakoutScore: number;
  breakoutMax: number;
}

/**
 * 爆帖指数 0–100 逐项拆解，三项对应 X 推荐的三个关键事实：
 * 1. 预计 24h 浏览（45 分）：X 全站热门帖子就按这个数排序；log 刻度，1 千 0 分，50 万满分。
 * 2. 互动质量（35 分）：按 X 排序权重加权并计入收藏权重（干货/回访信号），做小样本平滑后按实际曝光量做泛流量稀释校准（≤ 3 千浏览 5% 满分，随曝光平滑衰减至 50 万+ 封底 1.25%），避免高曝光破圈爆帖被死锁在低分，也不抬高极低互动水帖。
 * 3. 破圈系数（20 分）：统一用预计 24h 浏览算破圈倍数，按对数刻度 log10(1 + r)（8× 满分）并乘以样本置信度，让 1×/3×/5×/8× 破圈梯度更贴合体感。
 * 没有浏览量时返回 null；粉丝数未知时第 3 项按 0。
 */
export function viralScoreDetail(
  input: ViralScoreInput,
  overrides?: Partial<MetricsConfig>,
): ViralScoreBreakdown | null {
  if (!isCount(input.views) || input.views === 0) return null;
  const config = resolveConfig(overrides);
  const { viralCaps: caps, viralWeights: weights } = config;

  const projected = projectedViews(input.views, input.ageHours, config) ?? input.views;
  const prior = Math.max(0, config.viralPriorViews);
  const confidence = input.views / (input.views + prior);
  const viewsPart = clamp01(
    (Math.log10(Math.max(projected, 1)) - Math.log10(VIRAL_VIEWS_FLOOR)) /
      (Math.log10(caps.projectedViews) - Math.log10(VIRAL_VIEWS_FLOOR)),
  );
  const viralWeighted =
    weightedEngagement(input, config) +
    Math.max(0, config.viralBookmarkWeight) * countOrZero(input.bookmarks);
  const smoothedRate = viralWeighted / (input.views + prior);
  const engagementCap = effectiveEngagementCap(input.views, prior, caps.weightedEngagement);
  const engagementPart = engagementCap > 0 ? clamp01(smoothedRate / engagementCap) : 0;
  const breakout = breakoutRatio(projected, input.followers, config);
  const breakoutPart =
    breakout === null
      ? 0
      : clamp01(Math.log10(1 + Math.max(0, breakout)) / Math.log10(1 + caps.breakout)) * confidence;

  const viewsScore = viewsPart * weights.projectedViews;
  const engagementScore = engagementPart * weights.weightedEngagement;
  const breakoutScore = breakoutPart * weights.breakout;
  const total = Math.min(100, Math.round(viewsScore + engagementScore + breakoutScore));
  return {
    total,
    viewsScore,
    viewsMax: weights.projectedViews,
    engagementScore,
    engagementMax: weights.weightedEngagement,
    breakoutScore,
    breakoutMax: weights.breakout,
  };
}

/** 爆帖指数 0–100 总分；明细请用 `viralScoreDetail`。 */
export function viralScore(
  input: ViralScoreInput,
  overrides?: Partial<MetricsConfig>,
): number | null {
  return viralScoreDetail(input, overrides)?.total ?? null;
}

export type PreViralStage = 'none' | 'warming' | 'rising' | 'breakout';

export interface PreViralScoreInput extends EngagementInput {
  ageHours: number | null;
  bookmarks?: number;
  followers?: number;
  /** 作者常态中位浏览（来自主页洞察基线，优先于粉丝破圈口径）。 */
  authorMedianViews?: number;
  /** 多点观测历史（至少 3 个有效观测点时计算二阶加速度 d²V/dt²）。 */
  history?: readonly ViewObservation[];
  /** 本次 `views` 观测时刻（Unix 毫秒）；若晚于 history 末点会自动并入尾部。 */
  observedAt?: number;
}

export interface PreViralScoreBreakdown {
  /** 事前爆款领先分（0–100 整数）。 */
  total: number;
  /** 事前爆款阶段分档。 */
  stage: PreViralStage;
  /** 简明领先信号标签（克制短语；未达阈值时为 null）。 */
  label: string | null;
  /** 二阶加速度 d²V/dt²（浏览/小时²；不足 3 个有效观测点时为 null）。 */
  accelerationPerHourSq: number | null;
  accelerationScore: number;
  accelerationMax: number;
  /** 藏赞-曝光剪刀差强度（0–1）。 */
  scissorGap: number;
  scissorScore: number;
  scissorMax: number;
  /** 相对作者常态中位浏览的突破倍数（无基线时退回粉丝破圈估算，均缺为 null）。 */
  baselineMultiple: number | null;
  baselineScore: number;
  baselineMax: number;
}

const PRE_VIRAL_MIN_ACCEL_GAP_MS = 5 * 60 * 1000;
const PRE_VIRAL_PRIOR_VIEWS = 300;
const PRE_VIRAL_WEIGHTS = { acceleration: 35, scissor: 40, baseline: 25 } as const;

/**
 * 从观测历史中提取尾部 3 个单调非降且相邻间隔 ≥ minGapMs 的有效观测点，
 * 过滤短窗缓存抖动与计数回退后计算二阶加速度 d²V/dt²（views / h²）。
 */
function computeAccelerationFromHistory(
  history: readonly ViewObservation[] | undefined,
  currentViews: number,
  observedAt: number | undefined,
): { accelerationPerHourSq: number; v1: number; v2: number; midGapHours: number } | null {
  const raw: ViewObservation[] = [];
  if (history) {
    for (const pt of history) {
      if (isCount(pt.views) && isCount(pt.at)) {
        raw.push({ views: pt.views, at: pt.at });
      }
    }
  }
  if (isCount(observedAt)) {
    raw.push({ views: currentViews, at: observedAt });
  }
  if (raw.length < 3) return null;

  raw.sort((a, b) => a.at - b.at);
  // 同时间戳去重，取较大浏览量
  const deduped: ViewObservation[] = [];
  for (const pt of raw) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.at === pt.at) {
      prev.views = Math.max(prev.views, pt.views);
    } else {
      deduped.push({ views: pt.views, at: pt.at });
    }
  }
  if (deduped.length < 3) return null;

  const p3 = deduped[deduped.length - 1]!;
  let p2: ViewObservation | null = null;
  let p2Index = -1;
  for (let i = deduped.length - 2; i >= 0; i -= 1) {
    const cand = deduped[i]!;
    if (p3.at - cand.at >= PRE_VIRAL_MIN_ACCEL_GAP_MS && cand.views <= p3.views) {
      p2 = cand;
      p2Index = i;
      break;
    }
  }
  if (!p2 || p2Index <= 0) return null;

  let p1: ViewObservation | null = null;
  for (let i = p2Index - 1; i >= 0; i -= 1) {
    const cand = deduped[i]!;
    if (p2.at - cand.at >= PRE_VIRAL_MIN_ACCEL_GAP_MS && cand.views <= p2.views) {
      p1 = cand;
      break;
    }
  }
  if (!p1) return null;

  const dt1Hours = (p2.at - p1.at) / HOUR_MS;
  const dt2Hours = (p3.at - p2.at) / HOUR_MS;
  const midGapHours = (p3.at - p1.at) / (2 * HOUR_MS);
  if (dt1Hours <= 0 || dt2Hours <= 0 || midGapHours <= 0) return null;

  const v1 = (p2.views - p1.views) / dt1Hours;
  const v2 = (p3.views - p2.views) / dt2Hours;
  return {
    accelerationPerHourSq: (v2 - v1) / midGapHours,
    v1,
    v2,
    midGapHours,
  };
}

/**
 * 事前爆款预测领先分（0–100）：在帖子曝光全面放量前捕捉早期起飞信号。
 * 三项可解释因子：
 * 1. 二阶加速度 d²V/dt²（35 分）：基于多点观测历史衡量是否突破 8h 自然衰减并出现加速起飞；
 * 2. 藏赞-曝光剪刀差（40 分）：高收藏/高 vm-ranker 加权互动但曝光尚未放量的早期干货信号；
 * 3. 作者常态突破倍数（25 分）：相对作者常态中位浏览（缺省退回粉丝破圈）的置信收缩突破倍数。
 */
export function preViralScoreDetail(
  input: PreViralScoreInput,
  overrides?: Partial<MetricsConfig>,
): PreViralScoreBreakdown | null {
  if (!isCount(input.views) || input.views === 0) return null;
  const config = resolveConfig(overrides);
  if (input.ageHours !== null && input.ageHours > config.velocityMaxAgeHours) return null;

  // 1. 二阶加速度 d²V/dt²（35 分）
  const accel = computeAccelerationFromHistory(input.history, input.views, input.observedAt);
  let accelerationPerHourSq: number | null = null;
  let accelerationScore = 0;
  if (accel !== null) {
    accelerationPerHourSq = accel.accelerationPerHourSq;
    const expectedV2 = accel.v1 * Math.exp(-lambda(config) * accel.midGapHours);
    if (accel.accelerationPerHourSq > 0 && accel.v2 > expectedV2) {
      const magPart = clamp01(Math.log10(1 + accel.accelerationPerHourSq / 200) / Math.log10(51));
      const liftPart = clamp01((accel.v2 / Math.max(expectedV2, 50) - 1) / 1.5);
      accelerationScore = (0.55 * magPart + 0.45 * liftPart) * PRE_VIRAL_WEIGHTS.acceleration;
    } else if (accel.v2 > expectedV2 && accel.v1 > 0) {
      // 增速对抗自然衰减保持高位，给温和动量分
      accelerationScore = clamp01((accel.v2 / expectedV2 - 1) / 0.5) * 8;
    }
  }

  // 2. 藏赞-曝光剪刀差（40 分）
  const likes = countOrZero(input.likes);
  const bookmarks = countOrZero(input.bookmarks);
  const bmRatePart = clamp01(bookmarks / (input.views + PRE_VIRAL_PRIOR_VIEWS) / 0.02);
  const bmLikePart = likes >= 5 ? clamp01(bookmarks / likes / 0.6) : 0;
  const weightedRate = weightedEngagement(input, config) / (input.views + PRE_VIRAL_PRIOR_VIEWS);
  const engPart = clamp01(weightedRate / 0.06);
  const rawQuality = 0.45 * bmRatePart + 0.25 * bmLikePart + 0.3 * engPart;
  // 曝光尚未放量时剪刀差权重拉满（≤5 万浏览 1.0），超高曝光已进入事后爆款阶段则平滑衰减至 0.25
  const exposureHeadroom =
    input.views <= 50_000
      ? 1
      : Math.max(0.25, 1 - 0.75 * clamp01(Math.log10(input.views / 50_000) / Math.log10(20)));
  const sampleGate = clamp01(input.views / 100);
  const scissorGap = clamp01(rawQuality * exposureHeadroom * sampleGate);
  const scissorScore = scissorGap * PRE_VIRAL_WEIGHTS.scissor;

  // 3. 作者常态突破倍数（25 分）
  const projected = projectedViews(input.views, input.ageHours, config) ?? input.views;
  const prior = Math.max(0, config.viralPriorViews);
  const confidence = input.views / (input.views + prior);
  const effectiveViews = input.views + (projected - input.views) * confidence;
  let baselineMultiple: number | null = null;
  if (isCount(input.authorMedianViews) && input.authorMedianViews > 0) {
    baselineMultiple = effectiveViews / Math.max(input.authorMedianViews, 100);
  } else if (isCount(input.followers)) {
    baselineMultiple = breakoutRatio(effectiveViews, input.followers, config);
  }
  const baselineScore =
    baselineMultiple !== null
      ? clamp01(Math.log10(1 + Math.max(0, baselineMultiple - 1)) / Math.log10(6)) *
        PRE_VIRAL_WEIGHTS.baseline
      : 0;

  // 超过 18 小时后事前领先意义平滑衰减（18h -> 1.0，48h -> 0.4）
  const freshness =
    input.ageHours !== null && input.ageHours > 18
      ? Math.max(
          0.4,
          1 - 0.6 * clamp01((input.ageHours - 18) / Math.max(1, config.velocityMaxAgeHours - 18)),
        )
      : 1;

  const total = Math.min(
    100,
    Math.round((accelerationScore + scissorScore + baselineScore) * freshness),
  );
  const stage: PreViralStage =
    total >= 70 ? 'breakout' : total >= 45 ? 'rising' : total >= 25 ? 'warming' : 'none';

  let label: string | null = null;
  if (stage !== 'none') {
    if (accelerationScore >= 18 && accelerationPerHourSq !== null && accelerationPerHourSq > 0) {
      label = '加速起飞';
    } else if (scissorScore >= 20) {
      label = '藏赞剪刀差';
    } else if (baselineScore >= 14) {
      label = '突破常态';
    } else {
      label = '蓄势升温';
    }
  }

  return {
    total,
    stage,
    label,
    accelerationPerHourSq,
    accelerationScore,
    accelerationMax: PRE_VIRAL_WEIGHTS.acceleration,
    scissorGap,
    scissorScore,
    scissorMax: PRE_VIRAL_WEIGHTS.scissor,
    baselineMultiple,
    baselineScore,
    baselineMax: PRE_VIRAL_WEIGHTS.baseline,
  };
}

export interface ColdStartInput {
  followers?: number;
  ageHours: number | null;
  views?: number;
  /** 回复和转发不参与 X 的作者冷启动试水（author_cold_start.rs）。 */
  kind?: 'original' | 'reply' | 'quote';
  isRetweet?: boolean;
}

/**
 * 是否处在 X 的冷启动试水期：非回复且非转发、粉丝 ≤ 5 万的作者、发出 ≤ 2 小时、曝光 < 200 的帖子，
 * X 会拿少量推荐位给它试水。用浏览量近似曝光。
 */
export function isColdStartWindow(
  input: ColdStartInput,
  overrides?: Partial<MetricsConfig>,
): boolean {
  if (input.kind === 'reply' || input.isRetweet === true) return false;
  const config = resolveConfig(overrides);
  return (
    isCount(input.followers) &&
    input.followers <= config.coldStartFollowerCap &&
    input.ageHours !== null &&
    input.ageHours <= config.coldStartMaxAgeHours &&
    isCount(input.views) &&
    input.views < config.coldStartImpressions
  );
}

/** 处在冷启动试水期时，距离 2 小时窗口结束还剩多少毫秒；否则返回 null。 */
export function coldStartRemainingMs(
  input: ColdStartInput,
  overrides?: Partial<MetricsConfig>,
): number | null {
  if (!isColdStartWindow(input, overrides) || input.ageHours === null) return null;
  const config = resolveConfig(overrides);
  return Math.max(0, Math.round((config.coldStartMaxAgeHours - input.ageHours) * HOUR_MS));
}

export type EngagementDiagnosis =
  | 'low_engagement'
  | 'strong_discussion'
  | 'bookmark_rich'
  | 'likes_heavy';

/**
 * 基于 X vm-ranker 权重（回复/引用 5×、点赞 0.708×）与收藏转化的轻量互动诊断：
 * - `forCreator = false`（读者视角）：仅在浏览 ≥ 2,000 且加权互动率偏低（< 0.5%）时提示 `low_engagement`；
 * - `forCreator = true`（自己帖子诊断）：在样本足够（≥ 200 浏览）时识别讨论拉分强、收藏转化高或偏重纯点赞。
 */
export function engagementDiagnosis(
  input: EngagementInput & { bookmarks?: number; forCreator?: boolean },
  overrides?: Partial<MetricsConfig>,
): EngagementDiagnosis | null {
  if (!isCount(input.views) || input.views === 0) return null;
  const hasAny =
    isCount(input.likes) ||
    isCount(input.replies) ||
    isCount(input.retweets) ||
    isCount(input.quotes) ||
    isCount(input.bookmarks);
  if (!hasAny) return null;

  const config = resolveConfig(overrides);
  const w = config.engagementWeights;
  const likes = countOrZero(input.likes);
  const replies = countOrZero(input.replies);
  const retweets = countOrZero(input.retweets);
  const quotes = countOrZero(input.quotes);
  const bookmarks = countOrZero(input.bookmarks);
  const weighted = w.like * likes + w.reply * replies + w.retweet * retweets + w.quote * quotes;
  const smoothedRate = weighted / (input.views + Math.max(0, config.viralPriorViews));
  const rawRate = weighted / input.views;

  if (input.forCreator) {
    if (input.views < 200) return null;
    const discussWeighted = w.reply * replies + w.quote * quotes;
    if (weighted > 0 && discussWeighted / weighted >= 0.35 && rawRate >= 0.02) {
      return 'strong_discussion';
    }
    if (
      bookmarks >= 5 &&
      (bookmarks / input.views >= 0.008 || (likes >= 10 && bookmarks / likes >= 0.3))
    ) {
      return 'bookmark_rich';
    }
    if (
      likes >= 10 &&
      weighted > 0 &&
      (w.like * likes) / weighted >= 0.75 &&
      replies + quotes <= 2
    ) {
      return 'likes_heavy';
    }
    if (input.views >= 2_000 && smoothedRate < 0.005) return 'low_engagement';
    return null;
  }

  if (input.views >= 2_000 && smoothedRate < 0.005 && bookmarks / input.views < 0.005) {
    return 'low_engagement';
  }
  return null;
}

export interface ReplyOpportunityInput {
  velocityPerHour: number | null;
  ageHours: number | null;
  replies?: number;
}

export interface ReplyOpportunity {
  /** 热度窗口还剩多少小时。 */
  hoursLeft: number;
  /** 窗口内预计还能新增的浏览量（按衰减模型积分）。 */
  remainingViews: number;
  /** 已有回复数：越多，新回复越难被看到。 */
  competition: number;
  /** 排序分 = 预计剩余浏览 ÷ (已有回复 + 平滑量)。 */
  score: number;
}

/**
 * 回复机会：回答「现在去哪条帖子下面回复最划算」。
 * 剩余浏览 = ∫ 当前流速 × e^(−λs) ds（s 从 0 到窗口剩余时长）= v/λ × (1 − e^(−λ·剩余))。
 * 窗口已过、流速未知时返回 null。
 */
export function replyOpportunity(
  input: ReplyOpportunityInput,
  overrides?: Partial<MetricsConfig>,
): ReplyOpportunity | null {
  if (input.velocityPerHour === null || input.ageHours === null) return null;
  const config = resolveConfig(overrides);
  const hoursLeft = config.replyWindowHours - input.ageHours;
  if (hoursLeft <= 0) return null;
  const l = lambda(config);
  const remainingViews = (Math.max(0, input.velocityPerHour) / l) * (1 - Math.exp(-l * hoursLeft));
  const competition = isCount(input.replies) ? input.replies : 0;
  return {
    hoursLeft,
    remainingViews,
    competition,
    score: remainingViews / (competition + config.replyCompetitionSmoothing),
  };
}

export type CrmRelationshipTier = 'core_mutual' | 'target_contact' | 'acquaintance' | 'none';

export interface ReplyCrmContext {
  /** 本地 CRM 关系层级：核心蓝 V 互关好友 / 目标人脉 / 泛熟人 / 普通。 */
  tier?: CrmRelationshipTier;
  /** 目标作者是否蓝 V 认证。 */
  isBlueVerified?: boolean;
  /** 距上次与该作者互动的天数（用于防刷屏冷却与久未联系召回加权）。 */
  daysSinceLastInteraction?: number;
}

export interface ReplyOpportunityV2Input extends ReplyOpportunityInput {
  /** 评论区已有最高赞热评的点赞数（用于计算热评垄断度惩罚）。 */
  topReplyLikes?: number;
  /** 主帖点赞数（配合 topReplyLikes 计算相对垄断占比）。 */
  postLikes?: number;
  /** 评论区已成气候的高赞热评条数（可选，≥2 条时轻微叠加拥挤惩罚）。 */
  topReplyCount?: number;
  /** 可选本地 CRM 关系上下文。 */
  crm?: ReplyCrmContext;
}

export interface ReplyOpportunityFactor {
  key: 'base_window' | 'monopoly_penalty' | 'crm_tier' | 'crm_cooldown';
  label: string;
  multiplier: number;
}

export interface ReplyOpportunityV2 extends ReplyOpportunity {
  /** 未经热评垄断度与 CRM 加权的基础分（同 `replyOpportunity().score`）。 */
  baseScore: number;
  /** 热评垄断度惩罚系数（0.25–1.0；1.0 表示评论区尚未被垄断）。 */
  monopolyPenalty: number;
  /** 本地 CRM 综合关系加权系数（= 层级倍率 × 冷却/召回倍率；无 CRM 时为 1.0）。 */
  crmMultiplier: number;
  /** 互动冷却/召回系数（刚互动过 <2 天降权防打扰，>7 天未互动适度召回加权）。 */
  cooldownMultiplier: number;
  /** 可解释因子拆解。 */
  factors: ReplyOpportunityFactor[];
}

const CRM_TIER_BASE: Record<
  CrmRelationshipTier,
  { mult: number; verifiedBonus: number; label: string }
> = {
  core_mutual: { mult: 1.6, verifiedBonus: 0.15, label: '核心互关' },
  target_contact: { mult: 1.35, verifiedBonus: 0.1, label: '目标人脉' },
  acquaintance: { mult: 1.15, verifiedBonus: 0.05, label: '熟人互动' },
  none: { mult: 1, verifiedBonus: 0.05, label: '普通作者' },
};

/**
 * 回复机会 2.0（CRM 加权回复狙击）：
 * 在原有 `remainingViews / (replies + 20)` 基础上，叠加：
 * 1. 热评垄断度惩罚（已有高赞热评抢占前排时按 0.25–1.0 平滑降权）；
 * 2. 可选本地 CRM 关系加权（核心蓝 V 好友 / 目标人脉 + 互动冷却/召回天数加权）。
 * 不传新增可选字段时与 `replyOpportunity` 数值 100% 一致。
 */
export function replyOpportunityV2(
  input: ReplyOpportunityV2Input,
  overrides?: Partial<MetricsConfig>,
): ReplyOpportunityV2 | null {
  const base = replyOpportunity(input, overrides);
  if (base === null) return null;

  const factors: ReplyOpportunityFactor[] = [
    { key: 'base_window', label: '剩余流量窗口', multiplier: 1 },
  ];

  // 1. 热评垄断度惩罚（0.25–1.0）
  let monopolyPenalty = 1;
  if (isCount(input.topReplyLikes) && input.topReplyLikes >= 10) {
    const absDom = clamp01(Math.log10(1 + input.topReplyLikes / 25) / Math.log10(21));
    const hasPostLikes = isCount(input.postLikes) && input.postLikes > 0;
    const relDom = hasPostLikes
      ? clamp01(input.topReplyLikes / Math.max(input.postLikes!, 20) / 0.35)
      : 0;
    const crowdExtra =
      isCount(input.topReplyCount) && input.topReplyCount >= 2
        ? 0.08 * Math.min(3, input.topReplyCount - 1)
        : 0;
    const dominance = clamp01((hasPostLikes ? 0.55 * absDom + 0.45 * relDom : absDom) + crowdExtra);
    monopolyPenalty = Math.round((1 - 0.75 * dominance) * 1000) / 1000;
    if (monopolyPenalty < 0.99) {
      factors.push({
        key: 'monopoly_penalty',
        label: monopolyPenalty <= 0.55 ? '热评高垄断降权' : '已有热评降权',
        multiplier: monopolyPenalty,
      });
    }
  }

  // 2. 本地 CRM 关系层级加权 + 蓝 V 加成
  let tierMultiplier = 1;
  let cooldownMultiplier = 1;
  if (input.crm) {
    const tier: CrmRelationshipTier = input.crm.tier ?? 'none';
    const meta = CRM_TIER_BASE[tier];
    tierMultiplier = meta.mult + (input.crm.isBlueVerified ? meta.verifiedBonus : 0);
    tierMultiplier = Math.round(tierMultiplier * 1000) / 1000;
    if (tierMultiplier !== 1) {
      factors.push({
        key: 'crm_tier',
        label:
          input.crm.isBlueVerified && tier !== 'none'
            ? `${meta.label} · 蓝V`
            : input.crm.isBlueVerified
              ? '蓝V认证'
              : meta.label,
        multiplier: tierMultiplier,
      });
    }

    // 3. 互动冷却 / 久未联系召回加权
    if (isCount(input.crm.daysSinceLastInteraction)) {
      const days = input.crm.daysSinceLastInteraction;
      if (days < 2) {
        // 刚互动过（0–2 天）：0.75 -> 1.0 线性恢复，避免高频刷屏打扰同一人
        cooldownMultiplier = 0.75 + 0.25 * (days / 2);
      } else if (days > 7 && tier !== 'none') {
        // 超过 7 天未互动的 CRM 联系人：平滑提升至 1.25（21 天达峰），提示维系关系
        cooldownMultiplier = 1 + 0.25 * clamp01((days - 7) / 14);
      }
      cooldownMultiplier = Math.round(cooldownMultiplier * 1000) / 1000;
      if (cooldownMultiplier !== 1) {
        factors.push({
          key: 'crm_cooldown',
          label: cooldownMultiplier < 1 ? '近期互动冷却' : '久未联系加权',
          multiplier: cooldownMultiplier,
        });
      }
    }
  }

  const crmMultiplier = Math.round(tierMultiplier * cooldownMultiplier * 1000) / 1000;
  return {
    ...base,
    baseScore: base.score,
    score: base.score * monopolyPenalty * crmMultiplier,
    monopolyPenalty,
    crmMultiplier,
    cooldownMultiplier,
    factors,
  };
}

export interface PostRatiosInput extends EngagementInput {
  bookmarks?: number;
}

export interface PostRatios {
  /** 总互动数 = 点赞 + 纯转发 + 引用 + 回复 + 收藏。 */
  totalEngagement: number;
  /** 总互动率 = 总互动数 ÷ 浏览；无浏览量时为 null。 */
  totalEngagementRate: number | null;
  /** 藏赞比 = 收藏 ÷ 点赞（干货 / 实用价值信号）。 */
  bookmarkToLike: number | null;
  /** 转赞比 = (纯转发 + 引用) ÷ 点赞（传播意愿）。 */
  repostToLike: number | null;
  /** 评赞比 = 回复 ÷ 点赞（讨论 / 争议度）。 */
  replyToLike: number | null;
  /** 引用占比 = 引用 ÷ (纯转发 + 引用)（转发中附带观点的比例）。 */
  quoteShare: number | null;
}

/**
 * 单帖互动衍生比率：把 6 项裸计数转成可直接判断内容质量的比率。
 * 分母缺失或为 0 时对应项返回 null，避免误显 0%。
 */
export function postRatios(input: PostRatiosInput): PostRatios {
  const likes = countOrZero(input.likes);
  const retweets = countOrZero(input.retweets);
  const quotes = countOrZero(input.quotes);
  const replies = countOrZero(input.replies);
  const bookmarks = countOrZero(input.bookmarks);
  const totalEngagement = likes + retweets + quotes + replies + bookmarks;
  const totalReposts = retweets + quotes;
  const totalEngagementRate =
    isCount(input.views) && input.views > 0 ? totalEngagement / input.views : null;
  const bookmarkToLike =
    isCount(input.bookmarks) && isCount(input.likes) && input.likes > 0
      ? input.bookmarks / input.likes
      : null;
  const repostToLike =
    (isCount(input.retweets) || isCount(input.quotes)) && isCount(input.likes) && input.likes > 0
      ? totalReposts / input.likes
      : null;
  const replyToLike =
    isCount(input.replies) && isCount(input.likes) && input.likes > 0
      ? input.replies / input.likes
      : null;
  const quoteShare = isCount(input.quotes) && totalReposts > 0 ? input.quotes / totalReposts : null;
  return {
    totalEngagement,
    totalEngagementRate,
    bookmarkToLike,
    repostToLike,
    replyToLike,
    quoteShare,
  };
}

export type WeightBreakdownKind = 'reply' | 'quote' | 'retweet' | 'like';

export interface WeightBreakdownPart {
  kind: WeightBreakdownKind;
  count: number;
  weight: number;
  weighted: number;
  share: number;
  /** 每千次浏览贡献的算法加分（= weighted / views × 1000）；无浏览量时为 null。 */
  per1kViews: number | null;
}

export interface WeightBreakdown {
  totalWeighted: number;
  /** 每千次浏览公开互动总分（= totalWeighted / views × 1000）；无浏览量时为 null。 */
  totalPer1kViews: number | null;
  parts: WeightBreakdownPart[];
}

/**
 * X vm-ranker 互动权重构成拆解（回复 5×、引用 5×、纯转发 1×、点赞 0.708×）。
 * 全部互动为 0 时返回 null。
 */
export function engagementWeightBreakdown(
  input: EngagementInput,
  overrides?: Partial<MetricsConfig>,
): WeightBreakdown | null {
  const config = resolveConfig(overrides);
  const w = config.engagementWeights;
  const raw: Array<{ kind: WeightBreakdownKind; count: number; weight: number }> = [
    { kind: 'reply', count: countOrZero(input.replies), weight: w.reply },
    { kind: 'quote', count: countOrZero(input.quotes), weight: w.quote },
    { kind: 'retweet', count: countOrZero(input.retweets), weight: w.retweet },
    { kind: 'like', count: countOrZero(input.likes), weight: w.like },
  ];
  const totalWeighted = raw.reduce((sum, item) => sum + item.count * item.weight, 0);
  if (totalWeighted <= 0) return null;
  const views = isCount(input.views) && input.views > 0 ? input.views : null;
  return {
    totalWeighted,
    totalPer1kViews: views !== null ? (totalWeighted / views) * 1_000 : null,
    parts: raw.map((item) => {
      const weighted = item.count * item.weight;
      return {
        ...item,
        weighted,
        share: weighted / totalWeighted,
        per1kViews: views !== null ? (weighted / views) * 1_000 : null,
      };
    }),
  };
}
