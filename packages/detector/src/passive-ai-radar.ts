/**
 * 纯 CPU 端侧被动 AI 雷达初筛引擎（零模型依赖、零网络、纯函数）。
 *
 * 设计目标：
 * 1. 基于浏览器已被动观测到的账号回复/发帖样本（时间戳、正文、回复延迟、目标作者），
 *    在毫秒内给出三态分流决策：`likely_human` | `uncertain` | `suspect_ai`。
 * 2. 云端协作模式：对高置信 `likely_human` 返回 `shouldSkipCloudJudge: true`，
 *    安全滤除 70%+ 明显真人，省去高昂的云端 L3 LLM 复核费用。
 * 3. `local_only` 模式：在多项独立非人类特征共振时输出高置信 `suspect_ai` 预警，
 *    同时严控误伤（真人长文作者、短口语秒回者绝不误判为 AI）。
 */

import { normalizeHandle } from './detect';
import { normalizeText } from './normalize';

export interface PassiveAiSample {
  /** 发帖或回复的 Unix 毫秒时间戳。 */
  createdAt: number;
  /** 推文/回复正文。 */
  text: string;
  /** 是否为回复；缺省时若提供 replyDelayMs 或 targetAuthor 则按回复计。 */
  isReply?: boolean;
  /** 回复目标帖的耗时（毫秒，即 reply.createdAt - parent.createdAt）；未知时省略。 */
  replyDelayMs?: number;
  /** 被回复的目标作者 handle（不含或含 @ 均可）。 */
  targetAuthor?: string;
}

export interface PassiveAiRadarOptions {
  /** 参与判定的最低有效样本数（默认 5；低于此值返回 uncertain 且不跳过云端）。 */
  minSamples?: number;
  /** 实质性秒回判定阈值（毫秒，默认 45_000）。 */
  fastReplyMs?: number;
  /** 计算 24h 昼夜活跃熵的最低样本数（默认 8）。 */
  minSamplesForCircadian?: number;
  /** 判定为 suspect_ai 的分数门槛（默认 65）。 */
  suspectThreshold?: number;
  /** 判定为 likely_human 的分数上限（默认 28）。 */
  humanThreshold?: number;
  /** 允许跳过云端 L3 复核的最低置信度（默认 0.55）。 */
  skipCloudMinConfidence?: number;
}

export type PassiveAiVerdict = 'likely_human' | 'uncertain' | 'suspect_ai';

export interface PassiveAiFeatures {
  sampleCount: number;
  replyDelaySampleCount: number;
  /** 实质性秒回比例（0..1；短口语秒回不计入；无延迟样本时为 null）。 */
  fastReplyRatio: number | null;
  /** 回复延迟中位数（毫秒；无延迟样本时为 null）。 */
  medianReplyDelayMs: number | null;
  /** 清洗后正文平均字符长度。 */
  meanLength: number;
  /** 正文长度变异系数 CV = std / mean（越低说明字数越像固定 prompt 模板）。 */
  lengthCv: number;
  /** 极短句 / 口语 / 纯表情反应占比（0..1；真人通常偏高，AI 回复机趋近 0）。 */
  shortCasualRatio: number;
  /** 24 小时活跃归一化香农熵（0..1；越接近 1 越全天候无休；样本或跨度不足为 null）。 */
  circadianEntropy: number | null;
  /** 覆盖的独立小时桶数量（0..24）。 */
  activeHourBuckets: number;
  /** 24 小时环形时钟上最长连续沉默（睡眠）时长（小时；无昼夜样本时为 null）。 */
  longestSleepGapHours: number | null;
  /** 跨帖起手式与句式 n-gram 重复度（0..1）。 */
  templateRepetition: number;
  /** 命中典型 AI 起手式 / 破折号转折 / 三段式机械结构的样本占比（0..1）。 */
  aiStructureRatio: number;
  /** 回复目标作者多样性（uniqueTargets / repliesWithTarget；无足够目标样本为 null）。 */
  targetDiversityRatio: number | null;
}

export interface PassiveAiRadarResult {
  verdict: PassiveAiVerdict;
  /** 0–100 综合 AI 嫌疑分（越高越像 AI 回复机，越低越像真人）。 */
  score: number;
  /** 0–1 判定置信度。 */
  confidence: number;
  /** 极简可解释判定依据。 */
  reasons: string[];
  /** true 表示本地已高置信确认为真人，可安全跳过云端 L3 判定以节省成本。 */
  shouldSkipCloudJudge: boolean;
  /** 细粒度本地特征快照。 */
  features: PassiveAiFeatures;
}

const HOUR_MS = 60 * 60 * 1000;
const MAX_PAIRWISE_SAMPLES = 40;
const LN_24 = Math.log(24);

const LEADING_MENTIONS_RE = /^(?:@[A-Za-z0-9_]{1,15}\s+)+/;
const URL_RE = /https?:\/\/\S+|\bwww\.\S+/gi;
const PURE_EMOJI_OR_PUNCT_RE = /^[\p{Extended_Pictographic}\p{S}\p{P}\s\uFE0E\uFE0F\u200D]+$/u;
const CASUAL_INTERJECTION_RE =
  /^(?:ha(?:ha)+|he(?:he)+|lol+|lmao+|lmfao+|rofl|wtf|omg|fr|imo|tbh|real|true|same|nice|gg|rip|yes|no|yep|nope|wow|damn|bruh|based|facts|agreed|this|thanks|thx|ty|gm|gn|哈哈+|嘿嘿+|笑死|确实|牛逼|牛批|卧槽|我靠|离谱|真的吗|太真实了|懂了|好家伙|赞|顶|蹲|同感|同意|谢谢|感谢|666+|nb|yyds|绝了|麻了|笑不活了)[!！?？~～.\s\p{Extended_Pictographic}]*$/iu;

/** AI 高频英文起手式 */
const AI_OPENER_EN_RE =
  /^(?:great\s+(?:point|post|breakdown|insight|take|thread|analysis|perspective)|this\s+is\s+(?:a\s+great|such\s+a|so\s+true|spot\s+on)|totally\s+agree|couldn'?t\s+agree\s+more|love\s+this\s+(?:take|perspective|breakdown|insight)|spot\s+on|well\s+said|absolutely[!,.]|100%\s+this|interesting\s+(?:point|take|perspective)|such\s+an?\s+(?:important|underrated|insightful))\b/i;

/** AI 高频英文转折与总结腔 */
const AI_CLICHE_EN_RE =
  /\b(?:it'?s\s+not\s+(?:just\s+)?about\b.{2,60}\bit'?s\s+about\b|the\s+real\s+(?:unlock|shift|value|game[- ]changer|bottleneck)\s+is|at\s+the\s+end\s+of\s+the\s+day|game[- ]changer|underscores?\s+the\s+importance|serves?\s+as\s+a\s+reminder|in\s+today'?s\s+(?:fast[- ]paced|ever[- ]evolving)|delve\s+into|tapestry\s+of|testament\s+to|navigating\s+the\s+(?:complexities|landscape))\b/i;

/** AI 高频中文复读起手式 */
const AI_OPENER_ZH_RE =
  /^(?:说得太好了|非常赞同|完全同意|很有道理|深有同感|写得太透彻了|一针见血|太有启发了|干货满满|感谢分享|确实如此|非常认同|很棒的(?:分享|观点|总结|拆解)|这(?:个观点|段话|篇分析)(?:太|非常|很)(?:到位|透彻|深刻|精准))[！!，,。.\s]/;

/** AI 高频中文递进与总结腔 */
const AI_CLICHE_ZH_RE =
  /(?:不仅仅?是.{1,28}更是|归根结底|总而言之|换句话说|值得注意的是|不可否认的是|核心在于|本质上来说|真正(?:决定|拉开差距)的(?:不是|在于)|从长远来看|某种程度上来说)/;

/** 机械破折号转折（中英文 LLM 高频特征） */
const MECHANICAL_DASH_RE = /(?:—|——|\s--\s)/;
/** 短回复里的机械三段式/编号列表 */
const TRIADIC_STRUCTURE_RE =
  /(?:(?:^|\s)1[.、)]\s*.+(?:\s+)2[.、)]\s*.+(?:\s+)3[.、)]|①.+②.+③|首先.{2,60}其次.{2,60}(?:最后|再者|此外)|(?:^|\n)\s*[-•]\s+.+\n\s*[-•]\s+.+\n\s*[-•]\s+)/s;

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function medianOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function cleanBodyText(raw: string): string {
  return normalizeText(raw)
    .replace(LEADING_MENTIONS_RE, '')
    .replace(URL_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isShortCasualReply(cleanText: string): boolean {
  if (!cleanText) return true;
  if (PURE_EMOJI_OR_PUNCT_RE.test(cleanText)) return true;
  if (CASUAL_INTERJECTION_RE.test(cleanText)) return true;
  if (
    cleanText.length <= 18 &&
    !MECHANICAL_DASH_RE.test(cleanText) &&
    !AI_OPENER_EN_RE.test(cleanText) &&
    !AI_OPENER_ZH_RE.test(cleanText)
  ) {
    return true;
  }
  return false;
}

function hasAiStructureMarker(cleanText: string): boolean {
  if (cleanText.length < 24) return false;
  if (AI_OPENER_EN_RE.test(cleanText) || AI_OPENER_ZH_RE.test(cleanText)) return true;
  if (AI_CLICHE_EN_RE.test(cleanText) || AI_CLICHE_ZH_RE.test(cleanText)) return true;
  if (TRIADIC_STRUCTURE_RE.test(cleanText)) return true;
  // 破折号单独在长文中偶发属正常写作，仅在回复长度适中且带明显结构化特征或双破折号时计入
  if (MECHANICAL_DASH_RE.test(cleanText)) {
    const dashCount = cleanText.match(/(?:—|——|\s--\s)/g)?.length ?? 0;
    if (dashCount >= 2 || (cleanText.length >= 45 && cleanText.length <= 280)) {
      return true;
    }
  }
  return false;
}

/** 提取归一化起手式骨架（英文取前 3 词，中文取前 5 个汉字），用于捕捉跨帖模板复读。 */
function openerKey(cleanText: string): string | null {
  const lower = cleanText.toLowerCase();
  const cjk = lower.match(/\p{Script=Han}/gu);
  if (cjk && cjk.length >= 4) {
    // 若以汉字开头（忽略少量标点/空白），取前 4 个汉字作起手骨架
    const leadHan = lower.replace(/^[\s\p{P}\p{S}]+/u, '').match(/^\p{Script=Han}{4}/u);
    if (leadHan) return `zh:${leadHan[0]}`;
  }
  const words = lower.match(/[a-z]{2,}/g);
  if (words && words.length >= 3) {
    return `en:${words.slice(0, 3).join(' ')}`;
  }
  return null;
}

/** 构造用于跨帖相似度比较的轻量 shingle 集合（CJK 3-gram + 英文 2-word gram）。 */
function textShingles(cleanText: string): Set<string> {
  const out = new Set<string>();
  const lower = cleanText.toLowerCase();
  const han = (lower.match(/\p{Script=Han}/gu) ?? []).join('');
  for (let i = 0; i <= han.length - 3; i += 1) {
    out.add(`c:${han.slice(i, i + 3)}`);
  }
  const words = lower.match(/[a-z0-9']{2,}/g) ?? [];
  for (let i = 0; i <= words.length - 2; i += 1) {
    out.add(`w:${words[i]} ${words[i + 1]}`);
  }
  return out;
}

function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const token of small) {
    if (large.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function computeTemplateRepetition(cleanTexts: readonly string[]): number {
  const recent = cleanTexts.slice(-MAX_PAIRWISE_SAMPLES).filter((t) => t.length >= 16);
  if (recent.length < 3) return 0;

  // 1. 起手式重复占比
  const openerCounts = new Map<string, number>();
  let openerTotal = 0;
  for (const text of recent) {
    const key = openerKey(text);
    if (!key) continue;
    openerTotal += 1;
    openerCounts.set(key, (openerCounts.get(key) ?? 0) + 1);
  }
  let repeatedOpenerSamples = 0;
  for (const count of openerCounts.values()) {
    if (count >= 2) repeatedOpenerSamples += count;
  }
  const openerRatio = openerTotal > 0 ? repeatedOpenerSamples / openerTotal : 0;

  // 2. 跨帖近邻 Jaccard 相似度（O(n²) 但受 MAX_PAIRWISE_SAMPLES=40 封顶，耗时 < 0.5ms）
  const shingleSets = recent.map(textShingles);
  let maxSimSum = 0;
  let highSimCount = 0;
  let validCount = 0;
  for (let i = 0; i < shingleSets.length; i += 1) {
    const setI = shingleSets[i]!;
    if (setI.size < 2) continue;
    validCount += 1;
    let best = 0;
    for (let j = 0; j < shingleSets.length; j += 1) {
      if (i === j) continue;
      const sim = jaccard(setI, shingleSets[j]!);
      if (sim > best) best = sim;
    }
    maxSimSum += best;
    if (best >= 0.25) highSimCount += 1;
  }
  const avgNearestSim = validCount > 0 ? maxSimSum / validCount : 0;
  const highSimRatio = validCount > 0 ? highSimCount / validCount : 0;

  return clamp01(0.45 * openerRatio + 0.35 * highSimRatio + 0.2 * clamp01(avgNearestSim / 0.5));
}

function computeLongestCircularZeroGap(hourBuckets: readonly number[]): number {
  let maxGap = 0;
  let current = 0;
  // 扫描两圈处理跨午夜的连续睡眠窗口
  for (let i = 0; i < 48; i += 1) {
    if ((hourBuckets[i % 24] ?? 0) === 0) {
      current += 1;
      if (current > maxGap) maxGap = current;
    } else {
      current = 0;
    }
  }
  return Math.min(24, maxGap);
}

/**
 * 纯 CPU 端侧被动 AI 雷达初筛。
 *
 * 仅依赖本地已观测样本，无任何外部请求或模型权重；可直接用于扩展端
 * 过滤明显真人（省云端 L3 费用）或在 `local_only` 模式下给出高置信预警。
 */
export function evaluatePassiveAiRadar(
  samples: readonly PassiveAiSample[],
  options: PassiveAiRadarOptions = {},
): PassiveAiRadarResult {
  const minSamples = Math.max(1, options.minSamples ?? 5);
  const fastReplyMs = Math.max(1_000, options.fastReplyMs ?? 45_000);
  const minSamplesForCircadian = Math.max(4, options.minSamplesForCircadian ?? 8);
  const suspectThreshold = options.suspectThreshold ?? 65;
  const humanThreshold = options.humanThreshold ?? 28;
  const skipCloudMinConfidence = options.skipCloudMinConfidence ?? 0.55;

  const valid = samples
    .filter((s) => typeof s.createdAt === 'number' && Number.isFinite(s.createdAt))
    .map((s) => ({
      ...s,
      cleanText: cleanBodyText(typeof s.text === 'string' ? s.text : ''),
    }));

  const n = valid.length;
  if (n === 0) {
    return {
      verdict: 'uncertain',
      score: 50,
      confidence: 0,
      reasons: [],
      shouldSkipCloudJudge: false,
      features: {
        sampleCount: 0,
        replyDelaySampleCount: 0,
        fastReplyRatio: null,
        medianReplyDelayMs: null,
        meanLength: 0,
        lengthCv: 0,
        shortCasualRatio: 0,
        circadianEntropy: null,
        activeHourBuckets: 0,
        longestSleepGapHours: null,
        templateRepetition: 0,
        aiStructureRatio: 0,
        targetDiversityRatio: null,
      },
    };
  }

  // 1. 长度分布与口语短句比例
  const lengths = valid.map((s) => s.cleanText.length);
  const meanLength = lengths.reduce((sum, len) => sum + len, 0) / n;
  const variance = lengths.reduce((sum, len) => sum + (len - meanLength) ** 2, 0) / n;
  const lengthCv = meanLength > 0 ? Math.sqrt(variance) / meanLength : 0;

  let shortCasualCount = 0;
  let aiStructureCount = 0;
  for (const s of valid) {
    if (isShortCasualReply(s.cleanText)) shortCasualCount += 1;
    if (hasAiStructureMarker(s.cleanText)) aiStructureCount += 1;
  }
  const shortCasualRatio = shortCasualCount / n;
  const aiStructureRatio = aiStructureCount / n;

  // 2. 回复延迟节奏（区分实质长回复秒回 vs 真人短词秒回）
  const delaySamples = valid.filter(
    (s) =>
      typeof s.replyDelayMs === 'number' && Number.isFinite(s.replyDelayMs) && s.replyDelayMs >= 0,
  );
  const delayValues = delaySamples.map((s) => s.replyDelayMs!);
  const medianReplyDelayMs = medianOf(delayValues);
  let fastReplyRatio: number | null = null;
  if (delaySamples.length > 0) {
    let fastSubstantive = 0;
    for (const s of delaySamples) {
      const delay = s.replyDelayMs!;
      const len = s.cleanText.length;
      if ((delay <= fastReplyMs && len >= 35) || (delay <= 15_000 && len >= 18)) {
        fastSubstantive += 1;
      }
    }
    fastReplyRatio = fastSubstantive / delaySamples.length;
  }

  // 3. 24h 昼夜活跃熵（UTC 小时旋转不变，跨时区确定性一致）
  const hourBuckets = Array.from<number>({ length: 24 }).fill(0);
  let minTs = Number.POSITIVE_INFINITY;
  let maxTs = Number.NEGATIVE_INFINITY;
  for (const s of valid) {
    const hour = new Date(s.createdAt).getUTCHours();
    hourBuckets[hour] = (hourBuckets[hour] ?? 0) + 1;
    if (s.createdAt < minTs) minTs = s.createdAt;
    if (s.createdAt > maxTs) maxTs = s.createdAt;
  }
  const activeHourBuckets = hourBuckets.filter((c) => c > 0).length;
  const spanHours = (maxTs - minTs) / HOUR_MS;
  let circadianEntropy: number | null = null;
  let longestSleepGapHours: number | null = null;
  if (n >= minSamplesForCircadian && spanHours >= 18) {
    let entropy = 0;
    for (const count of hourBuckets) {
      if (count <= 0) continue;
      const p = count / n;
      entropy -= p * Math.log(p);
    }
    circadianEntropy = clamp01(entropy / LN_24);
    longestSleepGapHours = computeLongestCircularZeroGap(hourBuckets);
  }

  // 4. 跨帖模板重复度
  const templateRepetition = computeTemplateRepetition(valid.map((s) => s.cleanText));

  // 5. 目标作者多样性（广撒网式单次机械回复辅助特征）
  const targetHandles = valid
    .map((s) => (s.targetAuthor ? normalizeHandle(s.targetAuthor) : ''))
    .filter(Boolean);
  const targetDiversityRatio =
    targetHandles.length >= 5 ? new Set(targetHandles).size / targetHandles.length : null;

  const features: PassiveAiFeatures = {
    sampleCount: n,
    replyDelaySampleCount: delaySamples.length,
    fastReplyRatio: fastReplyRatio !== null ? round3(fastReplyRatio) : null,
    medianReplyDelayMs: medianReplyDelayMs !== null ? Math.round(medianReplyDelayMs) : null,
    meanLength: round2(meanLength),
    lengthCv: round3(lengthCv),
    shortCasualRatio: round3(shortCasualRatio),
    circadianEntropy: circadianEntropy !== null ? round3(circadianEntropy) : null,
    activeHourBuckets,
    longestSleepGapHours,
    templateRepetition: round3(templateRepetition),
    aiStructureRatio: round3(aiStructureRatio),
    targetDiversityRatio: targetDiversityRatio !== null ? round3(targetDiversityRatio) : null,
  };

  if (n < minSamples) {
    return {
      verdict: 'uncertain',
      score: 50,
      confidence: round2((n / minSamples) * 0.3),
      reasons: [`样本不足（${n}/${minSamples}）`],
      shouldSkipCloudJudge: false,
      features,
    };
  }

  // 6. 综合计分（中性偏低基线 25：默认善意假设账号为真人）
  let aiPoints = 0;
  let humanBonus = 0;
  const aiReasons: string[] = [];
  const humanReasons: string[] = [];

  // 6a. 实质性秒回特征（最高 +26）
  if (fastReplyRatio !== null && delaySamples.length >= 3) {
    if (fastReplyRatio >= 0.2) {
      const pts = Math.round(clamp01((fastReplyRatio - 0.15) / 0.5) * 26);
      aiPoints += pts;
      if (fastReplyRatio >= 0.35) {
        aiReasons.push(`高频实质秒回（${Math.round(fastReplyRatio * 100)}%）`);
      }
    } else if (
      fastReplyRatio === 0 &&
      medianReplyDelayMs !== null &&
      medianReplyDelayMs >= 3 * 60_000
    ) {
      humanBonus += 6;
    }
  }

  // 6b. 长度均一性与口语短句缺失（最高 +28 / 真人减分最高 -26）
  if (meanLength >= 50 && lengthCv <= 0.34) {
    const pts = Math.round(clamp01((0.36 - lengthCv) / 0.2) * 18);
    aiPoints += pts;
    if (lengthCv <= 0.26) {
      aiReasons.push(`回复字数高度均一（CV ${lengthCv.toFixed(2)}）`);
    }
  } else if (lengthCv >= 0.52) {
    humanBonus += 10;
    humanReasons.push('表达长度自然波动');
  }

  if (shortCasualRatio <= 0.05 && meanLength >= 50) {
    aiPoints += 10;
  } else if (shortCasualRatio >= 0.35) {
    humanBonus += 16;
    humanReasons.push('含丰富短句口语互动');
  } else if (shortCasualRatio >= 0.2) {
    humanBonus += 8;
  }

  // 6c. 24h 昼夜活跃熵（最高 +22 / 真人规律作息减分 -6）
  if (circadianEntropy !== null && longestSleepGapHours !== null) {
    if (circadianEntropy >= 0.85 && activeHourBuckets >= 14) {
      let pts = Math.round(clamp01((circadianEntropy - 0.82) / 0.14) * 18);
      if (longestSleepGapHours <= 2) pts += 4;
      aiPoints += pts;
      aiReasons.push(`24h 昼夜均匀活跃（熵 ${circadianEntropy.toFixed(2)}）`);
    } else if (longestSleepGapHours >= 6 && circadianEntropy < 0.8) {
      humanBonus += 6;
      humanReasons.push('存在明显规律作息窗口');
    }
  }

  // 6d. 跨帖模板重复度（最高 +24）
  if (templateRepetition >= 0.22) {
    const pts = Math.round(clamp01((templateRepetition - 0.18) / 0.45) * 24);
    aiPoints += pts;
    if (templateRepetition >= 0.3) {
      aiReasons.push(`跨帖句式模板复读（${Math.round(templateRepetition * 100)}%）`);
    }
  }

  // 6e. AI 高频起手式与机械结构（最高 +24 / 零命中减分 -8）
  if (aiStructureRatio >= 0.3) {
    const pts = Math.round(clamp01((aiStructureRatio - 0.25) / 0.55) * 24);
    aiPoints += pts;
    if (aiStructureRatio >= 0.4) {
      aiReasons.push(`AI 机械结构高频（${Math.round(aiStructureRatio * 100)}%）`);
    }
  } else if (aiStructureRatio === 0) {
    humanBonus += 8;
  }

  // 6f. 目标广撒网佐证（仅在已有明显 AI 信号时加分，绝不单独推高普通人）
  if (
    targetDiversityRatio !== null &&
    targetHandles.length >= 6 &&
    targetDiversityRatio >= 0.9 &&
    aiPoints >= 30
  ) {
    aiPoints += 6;
    aiReasons.push('单次广撒网式无差别回复');
  }

  const rawScore = 25 + aiPoints - humanBonus;
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));

  let verdict: PassiveAiVerdict;
  if (score >= suspectThreshold) {
    verdict = 'suspect_ai';
  } else if (score <= humanThreshold) {
    verdict = 'likely_human';
  } else {
    verdict = 'uncertain';
  }

  // 7. 置信度计算：结合样本量、距边界裕度与多维信号覆盖度
  const sampleFactor = clamp01(0.45 + 0.55 * ((n - minSamples) / 10));
  const coverageSignals =
    (delaySamples.length >= 3 ? 0.45 : 0) +
    (circadianEntropy !== null ? 0.35 : 0) +
    (targetDiversityRatio !== null ? 0.2 : 0);

  let confidence: number;
  if (verdict === 'likely_human') {
    const margin = humanThreshold > 0 ? clamp01((humanThreshold - score) / humanThreshold) : 1;
    confidence = clamp01(0.4 * sampleFactor + 0.45 * (0.4 + 0.6 * margin) + 0.15 * coverageSignals);
  } else if (verdict === 'suspect_ai') {
    const denom = Math.max(1, 100 - suspectThreshold);
    const margin = clamp01((score - suspectThreshold) / denom);
    // 至少两条独立 AI 原因时置信度更高，单一信号封顶 0.72
    const signalCap = aiReasons.length >= 2 ? 1 : 0.72;
    confidence = Math.min(
      signalCap,
      clamp01(0.35 * sampleFactor + 0.5 * (0.45 + 0.55 * margin) + 0.15 * coverageSignals),
    );
  } else {
    confidence = clamp01(0.25 + 0.25 * sampleFactor);
  }
  confidence = round2(confidence);

  const reasons =
    verdict === 'suspect_ai'
      ? aiReasons
      : verdict === 'likely_human'
        ? humanReasons.length > 0
          ? humanReasons
          : ['无明显机器回复特征']
        : aiReasons.length > 0
          ? aiReasons
          : ['特征介于真人与自动回复之间'];

  const shouldSkipCloudJudge = verdict === 'likely_human' && confidence >= skipCloudMinConfidence;

  return {
    verdict,
    score,
    confidence,
    reasons,
    shouldSkipCloudJudge,
    features,
  };
}
