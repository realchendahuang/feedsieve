/**
 * 发帖前确定性 Pre-Flight 算法自检引擎（零网络、零模型、纯函数）。
 *
 * 对照 2026 X 算法口径（docs/03-X推荐算法与指标设计.md，vm-ranker 互动诱导扣头）与
 * Original Content Rewards 规则（回复帖 0 原创曝光收益），在发布前提供极简、零说教的确定性提醒：
 * 1. 正文外链降权提醒（建议放首条评论）
 * 2. 长内容回复 0 原创曝光收益提醒（建议改为引用原帖）
 * 3. 互动诱导 / 垃圾特征词风险提示（规避 PROMOTES_REPLIES/SHARES/CLICKS 扣头）
 * 4. 落入个人 7×24 受众活跃低谷时段提醒（传入受众矩阵与发布时间时启用）
 */
import { recommendWindowsFromAudience, type AudienceHeatmap } from './studio';

export type PreFlightIssueCode =
  | 'external_link'
  | 'reply_zero_reward'
  | 'engagement_bait'
  | 'spam_risk'
  | 'audience_trough';

export type PreFlightSeverity = 'warn' | 'info';

export interface PreFlightIssue {
  code: PreFlightIssueCode;
  severity: PreFlightSeverity;
  /** 极简短语标题（零说教） */
  label: string;
  /** 极简可执行建议 */
  suggestion: string;
  /** 可选命中明细 */
  detail?: string;
}

export interface PreFlightInput {
  /** 待发草稿正文 */
  text: string;
  /** 是否为回复帖 */
  isReply?: boolean;
  /** 是否含外链；未传时自动从正文识别非 X 域名的外链 */
  hasExternalLink?: boolean;
  /** 计划发布时间（Unix 毫秒或 Date）；用于校验是否落入受众活跃低谷 */
  scheduledAt?: number | Date;
  /** 可选个人 7×24 受众活跃矩阵（支持 studio.ts 的 AudienceHeatmap 或裸 7×24 二维数组） */
  audienceHeatmap?: AudienceHeatmap | readonly (readonly number[])[] | null;
  /** 判定为「长内容回复」的清洗后字符数门槛（默认 80） */
  longReplyMinChars?: number;
}

export interface PreFlightCheckResult {
  level: 'ok' | 'warn';
  issues: PreFlightIssue[];
}

const ZERO_WIDTH_RE = /\p{Cf}/gu;
const URL_EXTRACT_RE = /\b(?:https?:\/\/[^\s<>()]+|www\.[^\s<>()]+)/gi;
const X_INTERNAL_HOSTS = new Set([
  'x.com',
  'www.x.com',
  'mobile.x.com',
  'pic.x.com',
  'twitter.com',
  'www.twitter.com',
  'mobile.twitter.com',
  'pic.twitter.com',
]);

const LEADING_MENTIONS_RE = /^(?:@[A-Za-z0-9_]{1,15}\s+)+/;
const HASHTAG_RE = /(?:^|\s)#[\p{L}\p{N}_]+/gu;
const MENTION_RE = /(?:^|\s)@[A-Za-z0-9_]{1,15}\b/g;

/** 2026 X vm-ranker 互动诱导扣头高危表达（PROMOTES_REPLIES / SHARES / CLICKS） */
const ENGAGEMENT_BAIT_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /点赞(?:并|加|\+)?转发|转发抽奖|转评赞|一键三连|关注并转发|点赞收藏转发|求转发|帮转扩散/,
    '索要转评赞',
  ],
  [
    /评论(?:区)?扣\s*[0-9a-z\u4e00-\u9fa5]{1,4}|回复[「『"']?[0-9a-z\u4e00-\u9fa5]{1,6}[」』"']?领取/i,
    '诱导评论口令',
  ],
  [
    /\b(?:like\s*(?:&|and)\s*(?:rt|repost|retweet)|follow\s*(?:&|and)\s*(?:rt|repost|retweet)|(?:rt|repost|retweet)\s+(?:to\s+win|if\s+you\s+agree))\b/i,
    'like/repost bait',
  ],
  [
    /\b(?:comment\s+["']?\w+["']?\s+(?:below|to\s+get|and\s+i'?ll)|drop\s+a\s+(?:comment|like)|bookmark\s+this\s+now|click\s+(?:the\s+)?link\s+(?:in\s+bio|below))\b/i,
    'reply/click bait',
  ],
];

/** 高风险垃圾/引流特征词（易触发站内反垃圾过滤或降权） */
const SPAM_PHRASE_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?:加|私)(?:我)?(?:微信|QQ|扣扣)|带单(?:老师)?|内部(?:群|渠道)|包赚|稳赚不赔/i, '敏感引流词'],
  [/\b(?:dm|pm)\s+(?:me|us)\b[\s\S]{0,40}\b(?:invest|crypto|profit|earn|signal)/i, 'DM promo'],
  [
    /\b(?:free\s+(?:crypto|bitcoin|eth|nft|gift\s?cards?)|guaranteed\s+profit|100x\s+gem)\b/i,
    'promo phrase',
  ],
];

const MAX_SAFE_HASHTAGS = 3;
const MAX_SAFE_MENTIONS = 4;
const DEFAULT_LONG_REPLY_CHARS = 80;
const LONG_REPLY_EN_WORDS = 25;

function normalizeDraft(text: string): string {
  return text.normalize('NFKC').replace(ZERO_WIDTH_RE, '');
}

function extractExternalHost(text: string): string | null {
  const matches = text.match(URL_EXTRACT_RE);
  if (!matches) return null;
  for (const raw of matches) {
    const withoutScheme = raw.replace(/^https?:\/\//i, '');
    const authority = withoutScheme.split(/[/?#]/, 1)[0] ?? '';
    // 去掉可能存在的 userinfo@ 与端口，以及尾部标点
    const hostPart = authority.includes('@')
      ? authority.slice(authority.lastIndexOf('@') + 1)
      : authority;
    const host = hostPart
      .replace(/:\d+$/, '')
      .replace(/[.,;:!?)'"\]}]+$/, '')
      .toLowerCase();
    if (host && host.includes('.') && !X_INTERNAL_HOSTS.has(host)) {
      return host;
    }
  }
  return null;
}

function isSubstantiveReply(normalizedText: string, minChars: number): boolean {
  const body = normalizedText.replace(LEADING_MENTIONS_RE, '').replace(URL_EXTRACT_RE, '').trim();
  if (!body) return false;
  if (body.length >= minChars) return true;
  const enWords = body.match(/[A-Za-z0-9']+/g)?.length ?? 0;
  if (enWords >= LONG_REPLY_EN_WORDS) return true;
  const nonEmptyLines = body.split(/\r?\n/).filter((line) => line.trim().length > 0).length;
  return nonEmptyLines >= 3 && body.length >= Math.min(minChars, 45);
}

function normalizeAudienceHeatmap(
  input: AudienceHeatmap | readonly (readonly number[])[] | null | undefined,
): AudienceHeatmap | null {
  if (!input) return null;
  if (!Array.isArray(input)) {
    const h = input as AudienceHeatmap;
    if (!Array.isArray(h.grid) || h.grid.length !== 7 || h.totalEvents <= 0) return null;
    return h;
  }
  if (input.length !== 7) return null;
  const grid: number[][] = [];
  const byHour = Array.from({ length: 24 }, () => 0);
  let maxCell = 0;
  let totalEvents = 0;
  for (let d = 0; d < 7; d += 1) {
    const srcRow = input[d];
    if (!Array.isArray(srcRow) || srcRow.length !== 24) return null;
    const row: number[] = [];
    for (let h = 0; h < 24; h += 1) {
      const val = srcRow[h];
      const v = typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : 0;
      row.push(v);
      byHour[h]! += v;
      totalEvents += v;
      if (v > maxCell) maxCell = v;
    }
    grid.push(row);
  }
  if (totalEvents <= 0) return null;
  return { grid, maxCell, byHour, totalEvents };
}

function pad2(hour: number): string {
  return String(hour).padStart(2, '0');
}

function resolveScheduledDate(scheduledAt: number | Date | undefined): Date | null {
  if (scheduledAt === undefined) return null;
  const d = scheduledAt instanceof Date ? scheduledAt : new Date(scheduledAt);
  return Number.isFinite(d.getTime()) ? d : null;
}

/**
 * 发帖前确定性 Pre-Flight 自检。
 */
export function checkPreFlight(input: PreFlightInput): PreFlightCheckResult {
  const rawText = typeof input.text === 'string' ? input.text : '';
  const normalized = normalizeDraft(rawText);
  const issues: PreFlightIssue[] = [];

  // 1. 外链降权提醒
  const detectedExternalHost =
    input.hasExternalLink === undefined ? extractExternalHost(normalized) : null;
  const hasExternal =
    input.hasExternalLink === true ||
    (input.hasExternalLink === undefined && detectedExternalHost !== null);
  if (hasExternal) {
    issues.push({
      code: 'external_link',
      severity: 'warn',
      label: '正文含外链',
      suggestion: '建议放首条评论',
      ...(detectedExternalHost ? { detail: detectedExternalHost } : {}),
    });
  }

  // 2. 回复帖 0 原创曝光收益提醒（仅针对较长/实质内容，不打扰日常短回复）
  const minLongChars = Math.max(1, input.longReplyMinChars ?? DEFAULT_LONG_REPLY_CHARS);
  if (input.isReply === true && isSubstantiveReply(normalized, minLongChars)) {
    issues.push({
      code: 'reply_zero_reward',
      severity: 'warn',
      label: '回复无原创收益',
      suggestion: '长内容建议改为引用原帖',
    });
  }

  // 3. 互动诱导 / 垃圾特征词风险提示
  if (normalized.trim().length > 0) {
    for (const [pattern, detail] of ENGAGEMENT_BAIT_PATTERNS) {
      if (pattern.test(normalized)) {
        issues.push({
          code: 'engagement_bait',
          severity: 'warn',
          label: '疑似互动诱导',
          suggestion: '移除索要转评赞措辞',
          detail,
        });
        break;
      }
    }

    const spamDetails: string[] = [];
    for (const [pattern, detail] of SPAM_PHRASE_PATTERNS) {
      if (pattern.test(normalized)) {
        spamDetails.push(detail);
        break;
      }
    }
    const hashtagCount = normalized.match(HASHTAG_RE)?.length ?? 0;
    if (hashtagCount > MAX_SAFE_HASHTAGS) {
      spamDetails.push(`${hashtagCount} 个标签`);
    }
    const bodyWithoutLeadingMentions = normalized.replace(LEADING_MENTIONS_RE, '');
    const mentionCount = new Set(
      (bodyWithoutLeadingMentions.match(MENTION_RE) ?? []).map((m) => m.trim().toLowerCase()),
    ).size;
    if (mentionCount > MAX_SAFE_MENTIONS) {
      spamDetails.push(`${mentionCount} 个提及`);
    }
    if (spamDetails.length > 0) {
      issues.push({
        code: 'spam_risk',
        severity: 'warn',
        label: '含垃圾特征风险',
        suggestion: '精简标签提及或替换敏感词',
        detail: spamDetails.join(' / '),
      });
    }
  }

  // 4. 个人受众活跃低谷时段提醒
  const heatmap = normalizeAudienceHeatmap(input.audienceHeatmap);
  const scheduledDate = resolveScheduledDate(input.scheduledAt);
  if (heatmap && scheduledDate) {
    const day = scheduledDate.getDay();
    const hour = scheduledDate.getHours();
    const cellValue = heatmap.grid[day]?.[hour] ?? 0;
    const meanCell = heatmap.totalEvents / (7 * 24);
    const hourTotal = heatmap.byHour[hour] ?? 0;
    const meanHour = heatmap.totalEvents / 24;
    const cellRatioToMax = heatmap.maxCell > 0 ? cellValue / heatmap.maxCell : 0;
    const hourRatioToMean = meanHour > 0 ? hourTotal / meanHour : 0;

    const isTrough =
      (cellValue <= meanCell * 0.45 && hourRatioToMean <= 0.6) ||
      (cellRatioToMax <= 0.15 && hourRatioToMean <= 0.5);
    if (isTrough) {
      const topWindow = recommendWindowsFromAudience(heatmap, 1)[0];
      const suggestion = topWindow
        ? `建议改至 ${pad2(topWindow.startHour)}:00–${pad2(topWindow.endHour)}:00`
        : '建议改至受众活跃时段';
      issues.push({
        code: 'audience_trough',
        severity: 'warn',
        label: '受众活跃低谷',
        suggestion,
        detail: `${pad2(hour)}:00 活跃度偏低`,
      });
    }
  }

  return {
    level: issues.some((issue) => issue.severity === 'warn') ? 'warn' : 'ok',
    issues,
  };
}
