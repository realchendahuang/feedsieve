/**
 * 启发式规则 v1（IMPLEMENTATION_PLAN.md Phase 1）。
 *
 * 每条规则必须保守、可解释：宁可漏判也不误标（误杀有 Unblock 兜底，
 * 但噪音会摧毁「黄框值得信任」这个产品根基）。
 *
 * 规则只消费 Reader 能稳定提供的字段：handle / displayName / text / links。
 */

import { detectorConfig } from './config';
import type { DetectInput } from './detect';
import { normalizeForRuleMatch, normalizeText } from './normalize';

/** 单条启发式的命中结论。null 表示未命中。 */
export interface HeuristicRule {
  id: string;
  check(input: DetectInput): string | null;
}

/** X 新号常见形态：「User123456789」/「用户 9527」。 */
const DEFAULT_NAME_RE = /^(?:user|用户)[\s\u00a0]*\d{5,}$/i;

const defaultNameDigits: HeuristicRule = {
  id: 'default-name-digits',
  check(input) {
    const displayName = normalizeText(input.displayName ?? '').trim();
    if (displayName && DEFAULT_NAME_RE.test(displayName)) {
      return '默认名 + 随机数字，疑似批量注册账号';
    }
    // 曾有「handle 短前缀 + 长数字（ab12345678）作为第二条独立证据」的设想，
    // 但 displayName 缺失通常只是 X 懒加载 / 引用帖 DOM 暂时没解析出来：
    // 昵称没渲染出来时单凭 handle 形态判定，会误标真实用户（真实误标记录见
    // detect.test.ts「does not treat a temporarily missing display name」）。
    // 结论：displayName 缺失 = 证据不足，宁可漏判。
    return null;
  },
};

/**
 * 垃圾推广链接的域名特征词。
 *
 * v0.1 先用确定性关键词而非封禁域名单（维护成本高、易误伤正常站点）；
 * 后续由社区名单的 Domain 实体（v0.4）接管真实黑名单。
 * 不要求词边界：垃圾域名惯用 myfreecrypto.xxx 这类嵌入式命名；
 * 多字词组合误命中正常域名的概率极低，且标注需用户确认才会拉黑。
 */
const SPAM_HOST_HINT_RE = /(?:giveaway|airdrop|freecrypto|freegift|claimrewards?)/i;

const spamLinkHint: HeuristicRule = {
  id: 'spam-link-hint',
  check(input) {
    for (const link of input.links ?? []) {
      if (!link.hostname) {
        continue;
      }
      const hostname = normalizeText(link.hostname);
      if (SPAM_HOST_HINT_RE.test(hostname)) {
        return `链接指向可疑推广域名（${hostname}）`;
      }
    }
    return null;
  },
};

/** 模板化文本：高频垃圾话术。每条 pattern 的 label 会直接成为标注理由。 */
const TEMPLATED_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /(?:加|私)(?:我)?(?:微信|QQ|扣扣)|带单(?:老师)?|内部(?:群|渠道)|包赚|稳赚不赔/i,
    '中文引流 / 带单话术',
  ],
  [
    /\b(?:dm|pm)\s+(?:me|us)\b[\s\S]{0,40}\b(?:invest|crypto|profit|earn|signal)/i,
    '英文 DM 引流 + 变现关键词',
  ],
  [/free\s+(?:crypto|bitcoin|eth|nft|gift\s?cards?)\b/i, '「免费加密货币/礼品卡」模板'],
  // 2026-08 真实样本：大量「500 USDT Giveaway」Tron 假抽奖，giveaway 拼写变体（giweaway）一并覆盖
  [
    /\b\d{1,7}\s*(?:usdt|usdc|btc|eth|sol|trx|tron|xrp|doge)\b[\s\S]{0,80}g[i1](?:v|w)?e?away/i,
    '加密货币 Giveaway 假抽奖模板',
  ],
  [
    /g[i1](?:v|w)?e?away[\s\S]{0,80}\b\d{1,7}\s*(?:usdt|usdc|btc|eth|sol|trx|tron|xrp|doge)\b/i,
    '加密货币 Giveaway 假抽奖模板',
  ],
  // 要求 repost/retweet/follow 这类强互动引流动词，避免误伤日常 "like ... win" 表述
  [/(?:follow|repost|retweet)\b[\s\S]{0,60}(?:claim|win)\b/i, '关注-转发抽奖引流话术'],
];

const templatedText: HeuristicRule = {
  id: 'templated-text',
  check(input) {
    // 正文与简介一起查（PureTwitter 覆盖 full_text/description 的实证：垃圾号爱在 bio 埋引流）
    const haystack = [input.text, input.bio]
      .filter((value): value is string => Boolean(value))
      .map(normalizeForRuleMatch)
      .join('\n');
    if (!haystack) {
      return null;
    }
    for (const [pattern, label] of TEMPLATED_PATTERNS) {
      if (pattern.test(haystack)) {
        return `模板化垃圾话术：${label}`;
      }
    }
    return null;
  },
};

/**
 * wordSalad 规则（2026-09-07 真机样本起家的单词沙拉模板检测）。
 * 形状判定见 isWordSaladShape；本规则负责账号侧佐证，两条通道满足其一：
 * 1. 昵称/简介带中文引流隐语（与线上词库同语义的小集合，不自建词包）；
 * 2. 乱码批量 handle（2026-09-08 真机样本 mhmsezruwzxjwl：该批不写引流话术，
 *    昵称本身就是机器随机字母）。
 * 通道 2 只认 handle——昵称/简介会因懒加载缺失（见 defaultNameDigits 注记），
 * handle 是 MVP 冻结决策里唯一稳定的身份字段。
 * 仍宁可漏判干净昵称 + 常规 handle 的同类账号——那类由社区指纹/变体层兜底。
 */
const WORD_SALAD_TOKEN_RE = /^[a-z]{2,12}$/;
const WORD_SALAD_SYMBOL_RE = /^[\p{S}]{1,3}$/u;

/**
 * 判定参数全部取自 runtime 配置（packages/detector/src/config.ts）：
 * 内置兜底在编译期不变，线上覆写随签名词库包下发后经 applyDetectorConfigOverride
 * 原地热更（heuristics 只在规则执行时取值，无模块初始化顺序耦合）。
 */
const weakShapeConfig = detectorConfig.wordSalad;
/**
 * 黄推引流隐语佐证表。只收多字词与明确组合：
 * 单字「约」/「私」会误中「约稿」「私房菜」等正常昵称（2026-09-09 修正），
 * 引流语义靠「约炮/私信/私聊/私我」等完整词表达。
 */
const WORD_SALAD_TRAFFIC_HINT_RE =
  /主页|简介|牵线|福利|同城|上门|全国|空降|约炮|约啪|私信|私聊|私我/i;
/**
 * 「单词沙拉」形状判定（2026-09-07 真机样本：hard/fire/💙/lift/road、
 * make/forgive/✅/who/happy 等批量注册号连续发布；正文 = 随机小写英文单词 +
 * emoji，无标点/数字/链接/大写，单词全是字典词，无法做成关键词包）。
 * 形状单独出现会误伤「心情贴」（some days feel 🖤 hollow 这类真实句式），
 * 判定必须叠加账号侧佐证——由 wordSalad（隐语昵称/乱码 handle）与
 * weak-signal-combo（乱码/数字形态锚点 + 形状佐证）各自收口。
 */
export function isWordSaladShape(text: string): boolean {
  return wordSaladShapeStrength(text) === 'strong';
}

/**
 * 词沙拉形状证据强度（2026-09-11 失守修正：原单布尔门只认 5–9 token 且 ≥4 词，
 * 极简变体（两词 + 两 emoji 行）被挡在门外。弱证据从不单独定案——只在
 * weakSignalCombo 里作为「锚点 + 至少一条内容佐证」的佐证之一。）
 * 任一 token 含数字/标点/大写/中文链接 → 不是该形状。
 */
export type WordSaladStrength = 'strong' | 'weak';

export function wordSaladShapeStrength(text: string): WordSaladStrength | null {
  const trimmed = normalizeText(text ?? '').trim();
  if (!trimmed) {
    return null;
  }
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const { maxTokens, strongMinWords, weakMinTokens, weakMinWords, weakMinSymbols, weakMaxTokens } =
    weakShapeConfig;
  if (tokens.length < weakMinTokens || tokens.length > weakMaxTokens) {
    return null;
  }
  let words = 0;
  let symbols = 0;
  for (const token of tokens) {
    if (WORD_SALAD_TOKEN_RE.test(token)) {
      words += 1;
      continue;
    }
    if (WORD_SALAD_SYMBOL_RE.test(token)) {
      symbols += 1;
      continue;
    }
    return null;
  }
  if (words >= strongMinWords && symbols >= 1 && tokens.length <= maxTokens) {
    return 'strong';
  }
  if (words >= weakMinWords && symbols >= weakMinSymbols) {
    return 'weak';
  }
  return null;
}

/**
 * 乱码 handle 锚点 = 字母段 ≥12 位纯小写字母 + 乱码双征：稀有字母 ≥2
 * （j/q/v/x/z）且最长辅音串 ≥4。均匀随机字母块两条都会撞上；
 * 真人姓名 handle（javierzuniga、juarezvazquez、johnsmith、schwarzenegger）
 * 至多满足其一。稀有集合不收 w/k/y——真实姓名里太常见（wayne/wong/kim）。
 * 尾缀数字容忍 ≤2 位（2026-09-11 真机样本 ohbfwzyzopkkt2 型批次：上批纯字母
 * 规则发布后，该批仅加一位数字尾缀即绕开判定；字母段双征不变）。
 */
const WORD_SALAD_RARE_LETTER_RE = /[jqvxz]/g;
const WORD_SALAD_VOWEL_RE = /[aeiou]/;
/** 尾缀形态按 live config 动态取值（参数可热更）：每次调用重建，量级可忽略。 */
function digitSuffixPattern(): RegExp {
  return new RegExp(
    `^[a-z]{${detectorConfig.garbledHandle.minLetterRun},}\\d{0,${detectorConfig.garbledHandle.trailingDigits}}$`,
  );
}

function maxConsonantRun(handle: string): number {
  let max = 0;
  let run = 0;
  for (const ch of handle) {
    if (WORD_SALAD_VOWEL_RE.test(ch)) {
      run = 0;
    } else {
      run += 1;
      max = Math.max(max, run);
    }
  }
  return max;
}

function isGarbledBatchHandle(handle: string | undefined): boolean {
  const normalized = handle?.trim().replace(/^@+/, '').toLowerCase() ?? '';
  if (!digitSuffixPattern().test(normalized)) {
    return false;
  }
  const rare = normalized.match(WORD_SALAD_RARE_LETTER_RE)?.length ?? 0;
  return (
    rare >= detectorConfig.garbledHandle.rareLetterCount &&
    maxConsonantRun(normalized) >= detectorConfig.garbledHandle.maxConsonantRun
  );
}

const wordSalad: HeuristicRule = {
  id: 'word-salad',
  check(input) {
    const text = input.text?.trim();
    if (!text || (input.links?.length ?? 0) > 0) {
      return null;
    }
    if (wordSaladShapeStrength(text) !== 'strong') {
      return null;
    }
    // 佐证双通道：① 官方词库佐证（DetectInput.keywordCorroborated，仅评测层
    // 手工注入——生产管线 keyword 命中即直接返回，不会走到 word-salad）；
    // ② 原硬编码隐语表，离线兜底。
    const side = [input.displayName, input.bio]
      .filter((value): value is string => Boolean(value))
      .map(normalizeForRuleMatch)
      .join(' ');
    if (
      !WORD_SALAD_TRAFFIC_HINT_RE.test(side) &&
      !input.keywordCorroborated &&
      !isGarbledBatchHandle(input.handle)
    ) {
      return null;
    }
    return '英文单词沙拉模板（随机词 + emoji），疑似引流黄推';
  },
};

/**
 * 黄推「福」隐语（2026-08 真实样本：「我福不黑不信你看」「有人想批评一下我的福嘛」）。
 * 福 = 福利（露骨内容）；这类短语在正常中文语境几乎不出现，单命中即可标。
 */
const PORN_BAIT_FU_RE =
  /福不黑|(?:批评|评价|点评|看看|欣赏|指导)(?:一下)?我的福|我的福(?:嘛|呢)|福利(?:在主页|在简介|已备好|自取)/;

/**
 * 擦边词。单独出现常见于正常语境（如「茶有点涩」「玩得开」），
 * 因此要求两条以上组合才判，压误伤。
 */
const EROGENOUS_MARKERS: ReadonlyArray<readonly [RegExp, string]> = [
  [/涩|色色/, '涩'],
  // 比较对象不限于「我」：没人比她骚 / 比你骚 同族（2026-09-13 实测「比她」逃逸）
  [/没[我她你他]骚|比[我她你他][^。]{0,8}骚/, '骚'],
  [/玩[得的]{1,2}更?开/, '玩得开'],
  // 2026-09-13 捧主页话术家族：「就她的主页能打✈️了」「她太涩了我真顶不住」。
  // 各自单独都是普通口语（游戏/旅行语境），永远不单独成立。
  [/顶不住/, '顶不住'],
  [/主页能打/, '主页能打'],
  // ✈️ 是多码点字符（U+2708+FE0F），不能进字符类（no-misleading-character-class）
  [/🍑|🍒|🍆|💧|💋|🌹|✈️/u, '擦边emoji'],
];

const pornBaitZh: HeuristicRule = {
  id: 'porn-bait-zh',
  check(input) {
    const text = [input.text, input.bio]
      .filter((value): value is string => Boolean(value))
      .map(normalizeForRuleMatch)
      .join('\n');
    if (!text) {
      return null;
    }
    if (PORN_BAIT_FU_RE.test(text)) {
      return '「福利」引流域黄推话术';
    }
    const hits: string[] = [];
    for (const [pattern, label] of EROGENOUS_MARKERS) {
      if (pattern.test(text)) {
        hits.push(label);
        if (hits.length >= 2) {
          return `擦边引流组合话术（${hits.join('+')}）`;
        }
      }
    }
    return null;
  },
};

/**
 * 弱信号组合层。
 *
 * 单条内容弱信号（单个擦边 marker、纯 emoji 正文、装饰昵称、重复字符、
 * 单词沙拉形状）在正常账号里都常见，任何一条单发都会成批误标，因此它们
 * 永远不单独成立；只有叠加在「账号形状异常」的锚点上才参与判定。
 *
 * 锚点两个家族（见各自函数注释）：乱码批量号（isGarbledBatchHandle）与
 * 数字形态批量号（isDigitPatternBatchHandle，子信号求和制）。锚点 + ≥1 条
 * 内容佐证才标——对应已实证的批量黄推形态（乱码/数字尾缀号 + 变体话术/
 * emoji 灌水/沙拉正文）。
 * 排在 DEFAULT_HEURISTICS 末位：任何单发规则先命中先解释，本规则只收尾。
 */
const EMOJI_CHAR_RE = /\p{Extended_Pictographic}/gu;
/** emoji 与紧随的变体选择符 / ZWJ 一起剥，剩余符号（© 等）与非空白全算残留。 */
const EMOJI_SEQUENCE_RE = /\p{Extended_Pictographic}[\u{FE0E}\u{FE0F}\u{200D}]*/gu;
const LEFTOVER_SYMBOL_RE = /[\p{S}\u{200B}-\u{200F}\u{2060}\u{FEFF}\s]/gu;
const URL_STRIP_RE = /https?:\/\/\S+|\b[\w-]+(?:\.[\w-]+)+\/\S*/gi;
/** 重复字符只认非标点/符号/空白的连续 4 连（!!!、……、--- 是正常用法）。 */
const REPEATED_CHAR_RE = /([^\s\p{P}\p{S}])\1{3,}/u;

function countEmoji(text: string): number {
  return text.match(EMOJI_CHAR_RE)?.length ?? 0;
}

function isPureEmojiText(text: string): boolean {
  if (!countEmoji(text)) {
    return false;
  }
  const remaining = text.replace(EMOJI_SEQUENCE_RE, '').replace(LEFTOVER_SYMBOL_RE, '').trim();
  return remaining === '';
}

function hasRepeatedChars(text: string): boolean {
  // 先剥 URL：网址里的连续字符（ahhhh、//）不是话术信号
  return REPEATED_CHAR_RE.test(text.replace(URL_STRIP_RE, ' '));
}

/**
 * 数字形态批量号锚点（子信号求和制，阈下不成立）。
 *
 * 批量注册号除「纯字母乱码」外的另一大形态是 name+digits（jenny83922、
 * ab12345678）与字母数字交替（a1b2c3d4e5）。单条子信号在真实 handle 里
 * 都常见（john2024、mary_smith、admin888），求和到门槛才当锚点：
 * - ≥5 位连续数字段（机器尾缀）+2
 * - 字母数字严格交替 ≥4 组（a1b2c3d4）+3
 * - 数字占比 >45%（jenny83922=0.5 中，john2024=0.5 不中——前者有长数字段
 *   叠加，后者只有短段，靠占比门槛压掉纯短尾缀）+1
 * - 长度 ≥12 +1
 * - 去数字后剩余字母段 ≥5 且全无元音（zxcvbn 型）+2
 * 门槛 3：ab12345678（2+1）、jenny83922（2+1）过线；
 * john2024（1）、mary123（0）、music_lover2024（0）到不了。
 * 锚点只意味着「账号形状异常」，仍须叠加内容佐证才标注。
 */
const DIGIT_CLUSTER_RE = /\d+/g;
const ALTERNATION_RE = /^(?:[a-z]\d){4,}$|^(?:\d[a-z]){4,}$/;

export function isDigitPatternBatchHandle(handle: string | undefined): boolean {
  const normalized = handle?.trim().replace(/^@+/, '').toLowerCase() ?? '';
  if (!normalized || !/\d/.test(normalized)) {
    return false;
  }
  let suspicion = 0;
  const w = detectorConfig.digitAnchorWeights;
  const clusters = normalized.match(DIGIT_CLUSTER_RE) ?? [];
  if (Math.max(...clusters.map((d) => d.length)) >= 5) {
    suspicion += w.digitCluster5;
  }
  if (ALTERNATION_RE.test(normalized)) {
    suspicion += w.alternation;
  }
  const digitCount = clusters.reduce((sum, d) => sum + d.length, 0);
  if (digitCount / normalized.length > 0.45) {
    suspicion += w.digitRatio;
  }
  if (normalized.length >= 12) {
    suspicion += w.minLength12;
  }
  const lettersOnly = normalized.replace(/\d+/g, '');
  if (lettersOnly.length >= 5 && !/[aeiou]/.test(lettersOnly)) {
    suspicion += w.noVowelLetters;
  }
  return suspicion >= w.threshold;
}

/** 组合层锚点：乱码批量号或数字形态批量号。 */
export function hasBatchHandleAnchor(handle: string | undefined): boolean {
  return isGarbledBatchHandle(handle) || isDigitPatternBatchHandle(handle);
}

const weakSignalCombo: HeuristicRule = {
  id: 'weak-signal-combo',
  check(input) {
    const normalizedHandle = input.handle?.trim().replace(/^@+/, '').toLowerCase() ?? '';
    const garbled = isGarbledBatchHandle(normalizedHandle);
    const alternating = ALTERNATION_RE.test(normalizedHandle);
    const digitBatch = !garbled && isDigitPatternBatchHandle(normalizedHandle);
    if (!garbled && !digitBatch) {
      return null;
    }
    const strongAnchor = garbled || alternating;
    const evidence: string[] = [];
    let hasStrongContentEvidence = false;
    const fields = [input.text, input.bio].filter(
      (value): value is string => typeof value === 'string' && value.length > 0,
    );
    if (fields.length > 0) {
      const normalizedTextFields = fields.map(normalizeText);
      const ruleFields = fields.map(normalizeForRuleMatch);
      // 单个擦边 marker（≥2 条已由 porn-bait-zh 先行命中，这里只收尾）
      const marker = EROGENOUS_MARKERS.find(([pattern]) =>
        ruleFields.some((field) => pattern.test(field)),
      );
      if (marker) {
        evidence.push(`擦边特征（${marker[1]}）`);
        hasStrongContentEvidence = true;
      } else if (normalizedTextFields.some(isPureEmojiText)) {
        evidence.push('纯 emoji 正文');
      }
      if (normalizedTextFields.some(isWordSaladShape)) {
        evidence.push('英文单词沙拉形状');
        hasStrongContentEvidence = true;
      } else if (normalizedTextFields.some((field) => wordSaladShapeStrength(field) === 'weak')) {
        // 弱形状（2–3 词 + ≥2 emoji）永不单独定案，仅在锚点成立时作为佐证之一
        evidence.push('英文单词沙拉弱形状');
      }
      if (normalizedTextFields.some(hasRepeatedChars)) {
        evidence.push('重复灌水字符');
      }
    }
    const nameEmoji = countEmoji(normalizeText(input.displayName ?? '').trim());
    // 装饰昵称只增强已有内容证据；正常用户昵称里的 emoji 不能独立定案。
    if (evidence.length > 0 && nameEmoji >= detectorConfig.combo.minNameEmoji) {
      evidence.push(`装饰昵称（${nameEmoji} 个 emoji）`);
    }
    if (evidence.length === 0) {
      return null;
    }
    // 普通数字后缀账号（X 新注册自动推荐的 <name><5~8位数字> 形态，非乱码也非字母数字交替）：
    // 正常用户在评论区回「哈哈哈哈哈」或「😂😂😂」极为常见，单凭一条弱内容证据不再打黄框，
    // 须具备强内容证据（擦边特征 / 经典单词沙拉）或 ≥2 条独立信号叠加。
    if (!strongAnchor && !hasStrongContentEvidence && evidence.length < 2) {
      return null;
    }
    return `批量注册特征 + ${evidence.join(' + ')}`;
  },
};

const DAY_MS = 86_400_000;

/**
 * 新注册小号锚点：注册不满 maxAgeDays 天、粉丝不超过 maxFollowers，并且还在用默认头像
 * 或关注数是粉丝数的 followRatio 倍以上（批量号先狂关注再引流）。只用 X 已返回的账号数据，
 * 缺任何一项就不成立（宁可漏判）。
 */
export function isFreshThrowawayAccount(
  author: import('./detect').DetectAuthor | undefined,
  observedAt: number,
): { ageDays: number; followers: number } | null {
  const cfg = detectorConfig.freshAccount;
  if (!author || typeof author.createdAt !== 'number' || typeof author.followers !== 'number') {
    return null;
  }
  const ageDays = (observedAt - author.createdAt) / DAY_MS;
  if (ageDays < 0 || ageDays > cfg.maxAgeDays || author.followers > cfg.maxFollowers) return null;
  const followHeavy =
    typeof author.following === 'number' &&
    author.following >= cfg.followRatio * Math.max(author.followers, 1);
  if (author.defaultAvatar !== true && !followHeavy) return null;
  return { ageDays: Math.floor(ageDays), followers: author.followers };
}

/**
 * 新注册小号组合层（fresh-account-combo，2026-10-31）。
 *
 * 和 weak-signal-combo 同一思路：账号形状异常的锚点 + 内容佐证才标。锚点换成 X 接口给的
 * 账号数据（注册时长、粉丝、关注、默认头像），覆盖 handle 看起来正常、但昨天才注册的黄推小号。
 * 新用户也会发「哈哈哈哈」，所以内容佐证比 weak-signal-combo 更严：只认擦边特征、纯 emoji 正文、
 * 经典单词沙拉形状、昵称 / 简介里的引流隐语，不认重复字符和弱形状。
 * handle 已是批量号形态时交给 weak-signal-combo，这里不重复命中。
 */
const freshAccountCombo: HeuristicRule = {
  id: 'fresh-account-combo',
  check(input) {
    if (hasBatchHandleAnchor(input.handle)) return null;
    const anchor = isFreshThrowawayAccount(input.author, input.observedAt ?? Date.now());
    if (!anchor) return null;
    const evidence: string[] = [];
    const fields = [input.text, input.bio].filter(
      (value): value is string => typeof value === 'string' && value.length > 0,
    );
    const normalizedTextFields = fields.map(normalizeText);
    const ruleFields = fields.map(normalizeForRuleMatch);
    const marker = EROGENOUS_MARKERS.find(([pattern]) =>
      ruleFields.some((field) => pattern.test(field)),
    );
    if (marker) evidence.push(`擦边特征（${marker[1]}）`);
    else if (normalizedTextFields.some(isPureEmojiText)) evidence.push('纯 emoji 正文');
    if (normalizedTextFields.some(isWordSaladShape)) evidence.push('英文单词沙拉形状');
    const profileText = [input.displayName, input.bio]
      .filter((value): value is string => Boolean(value))
      .map(normalizeForRuleMatch)
      .join('\n');
    if (profileText && WORD_SALAD_TRAFFIC_HINT_RE.test(profileText)) {
      evidence.push('昵称 / 简介引流隐语');
    }
    if (evidence.length === 0) return null;
    return `新注册小号（${anchor.ageDays} 天、${anchor.followers} 粉丝）+ ${evidence.join(' + ')}`;
  },
};

/**
 * 联系方式载荷规则（2026-09-12 娇妻/单男变体实锤）。
 *
 * 正文的裸长数字段（11 位起，手机号/带尾码号/杂号）单独出现不成立——
 * 时间戳、金额、编号都可能这么长；必须叠加「引流钩子」（看简介/看我主页/
 * 私信/加我/常见通讯工具名）才算号码引流。钩子在 text/bio/displayName 任一
 * 字段即算（displayName 可能被懒加载吞掉：缺就漏判，无误伤面）。
 * 先剥 URL，避免把网址里的长参数段当号码。
 * 与 weak-signal-combo 同层的确认制 review：误标成本是「看一眼不拉黑」。
 */
const PAYLOAD_DIGITS_RE = /(?<![\d.])\d{11,}(?![\d.])/;
const CONTACT_HINT_RE =
  /看我简介|看简介|我主页|私信|加我|威信|微信|薇信|vx|vx号|wx|tg|telegram|看头像/i;
const PAYLOAD_URL_STRIP_RE = /https?:\/\/\S+|\b[\w-]+(?:\.[\w-]+)+\/\S*/gi;

function normalizedContactPayload(value: string): string {
  return (
    normalizeText(value)
      .replace(PAYLOAD_URL_STRIP_RE, ' ')
      // 号码常被空格、点、横线和表情拆开；只有夹在数字之间的分隔符才移除。
      .replace(/(?<=\d)[\s\p{P}\p{S}]*(?=\d)/gu, '')
  );
}

const contactNumberBait: HeuristicRule = {
  id: 'contact-number-bait',
  check(input) {
    const text = normalizedContactPayload(input.text ?? '');
    if (!PAYLOAD_DIGITS_RE.test(text)) {
      return null;
    }
    const hints = [input.text, input.bio, input.displayName]
      .filter((value): value is string => Boolean(value))
      .map(normalizeForRuleMatch)
      .join('\n');
    if (!CONTACT_HINT_RE.test(hints)) {
      return null;
    }
    return '正文数字载荷（≥11 位）+ 简介钩子话术';
  },
};

/** 默认启发式集合，按优先级排列（前面的先命中先解释）。 */
export const DEFAULT_HEURISTICS: readonly HeuristicRule[] = [
  defaultNameDigits,
  pornBaitZh,
  spamLinkHint,
  templatedText,
  wordSalad,
  weakSignalCombo,
  freshAccountCombo,
  contactNumberBait,
];

/**
 * 扩展运行时真正装配的内置启发式（排在关键词词库之后收尾）：只有组合层与双信号规则，
 * 其余内置单信号规则留在 detector 评测层，分层决策见 extension detection-policy。
 * golden corpus 同时统计 DEFAULT_HEURISTICS 与这一组的指标（corpus/metrics.json 的 runtime 段）。
 */
export const RUNTIME_HEURISTICS: readonly HeuristicRule[] = [
  weakSignalCombo,
  freshAccountCombo,
  contactNumberBait,
];

export { weakSignalCombo, freshAccountCombo, contactNumberBait };

/**
 * 热榜（全站 / 我刷到的）出榜前的内容过滤：只用误伤极低的两条（黄推话术、联系方式载荷），
 * 不用默认名 + 数字之类的账号形态规则——正常大号也会撞上。
 */
export const HOT_LIST_HEURISTICS: readonly HeuristicRule[] = [pornBaitZh, contactNumberBait];
