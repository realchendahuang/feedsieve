/**
 * 统一字符归一化底座：消灭零宽拆字、全角变体与常见干扰符号规避。
 *
 * 分两层提供纯函数，避免「过度清洗破坏结构」或「清洗不足漏过变体」：
 * 1. `normalizeText`：NFKC 折叠 + 剥离零宽/不可见格式字符（保留 emoji ZWJ 序列），
 *    完整保留大小写、标点与空格结构，适合需要检测形态的规则（如 default-name-digits、word-salad）。
 * 2. `normalizeForRuleMatch`：在 `normalizeText` 基础上进一步清洗夹在汉字之间或英文词内的
 *    常见干扰分隔符（如「福·利·在·主·页」「福 利 在 主 页」「c*r*y*p*t*o」），
 *    同时绝不吞并正常句读（，。！？；：）与换行，严守 FP=0 红线。
 */

/** 除 ZWJ（U+200D）外的 Unicode 格式控制符与常见不可见占位符。 */
const INVISIBLE_NON_ZWJ_RE =
  /(?!\u200D)\p{Cf}|\u034F|\u115F|\u1160|\u17B4|\u17B5|[\u180E\u2800\u3164\uFFA0]/gu;

/**
 * 孤立的 ZWJ（U+200D）：只有在两侧连接 emoji/pictographic 时才保留（维持 👨‍👩‍👧 等组合 emoji），
 * 夹在普通字母/汉字之间时视为零宽拆字干扰并剥离。
 */
const STRAY_ZWJ_RE =
  /(?<![\p{Extended_Pictographic}\uFE0E\uFE0F])\u200D|\u200D(?!\p{Extended_Pictographic})/gu;

/** 非换行水平空白统一折叠为 ASCII 半角空格。 */
const HORIZONTAL_SPACE_RE = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;

/**
 * 夹在两个汉字之间的干扰分隔符（水平空白与装饰性分隔符）。
 * 明确不包含句读（，。！？；：、）与换行符，避免跨句误拼带来误报。
 */
const INTER_HAN_NOISE_RE =
  /(?<=\p{Script=Han})[ \t·•・∙⋅‧･*＊☆★♡♥✦✧_—–\-~～|｜/\\+^=]+(?=\p{Script=Han})/gu;

/**
 * 夹在两个 ASCII 字母之间的非标识符干扰符号（如 c*r*y*p*t*o、g·i·v·e·a·w·a·y）。
 * 明确不碰空格、句点、连字符、下划线与斜杠，保证正常英文词界、域名与 URL 完整。
 */
const INTER_LATIN_NOISE_RE = /(?<=[A-Za-z])[·•・∙⋅‧･*＊☆★♡♥✦✧~～|｜]+(?=[A-Za-z])/gu;

/** 剥离零宽字符与不可见格式占位符，保留合法 emoji ZWJ 序列。 */
export function stripZeroWidth(text: string): string {
  if (!text) return '';
  return text.replace(INVISIBLE_NON_ZWJ_RE, '').replace(STRAY_ZWJ_RE, '');
}

/**
 * 基础归一化：NFKC（全角/数学字体/兼容字符折叠）+ 剥离零宽与不可见字符 + 特殊水平空白归半角。
 * 保留原始大小写、标点与常规空格。
 */
export function normalizeText(text: string): string {
  if (!text) return '';
  return stripZeroWidth(text.normalize('NFKC')).replace(HORIZONTAL_SPACE_RE, ' ');
}

/**
 * 清洗干扰分隔符：合并汉字间插空/插点/插星号与英文词内插星号/中点，
 * 保持句读、换行、URL 与常规英文词边界不变。
 */
export function stripNoiseSeparators(text: string): string {
  if (!text) return '';
  return text.replace(INTER_HAN_NOISE_RE, '').replace(INTER_LATIN_NOISE_RE, '');
}

/**
 * 面向启发式规则匹配的统一归一化入口：NFKC + 零宽剥离 + 干扰符号清洗。
 */
export function normalizeForRuleMatch(text: string): string {
  if (!text) return '';
  return stripNoiseSeparators(normalizeText(text));
}
