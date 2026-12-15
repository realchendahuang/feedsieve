/**
 * 页面装饰的悬停说明文案（i18n）。
 *
 * 约定：推文上直接显示的徽标不出现任何汉字，只用图标、数字和英文缩写（`168/h`、`MICRO 32K`），
 * 解释性文字只出现在悬停卡片里，并跟随界面语言。
 */
import { TIER_NAMES, type AccountTier } from '@feedsieve/metrics';
import type { UiLanguage } from '../platform/i18n';

export const INSIGHT_COPY = {
  zh: {
    velocityTitle: { none: '当前流速', hot: '正在升温', rocket: '正在爆' },
    creatorTitle: '我的帖子诊断',
    velocityNow: '当前流速',
    velocityTrend: { accelerating: '加速 ↑', steady: '平稳', cooling: '回落 ↓' },
    projected: '预计 24 小时浏览',
    views: '浏览',
    viewsExactTitle: (exact: string) => `${exact} 次曝光`,
    viewsAria: (exact: string) => `${exact} 次曝光，查看帖子数据`,
    viewsClickHint: '点击查看完整单帖洞察',
    viewsColdTag: '冷启动',
    viewsBreakoutTag: '破圈',
    viewsHighTag: '高曝光',
    viewsMegaTag: '现象级曝光',
    engagementRate: '加权互动率',
    likes: '点赞',
    replies: '回复',
    reposts: '转发',
    quotes: '引用',
    bookmarks: '收藏',
    breakout: '破圈倍数',
    breakoutValue: (x: string) => `浏览是粉丝的 ${x} 倍`,
    breakoutProjectedValue: (x: string) => `预计达粉丝的 ~${x} 倍`,
    replyOpportunity: '回复机会',
    replyOpportunityValue: (hours: string, replies: number) => `剩 ${hours} · ${replies} 条回复`,
    replyOpportunityNote: (hours: string, replies: number) =>
      `回复窗口还剩 ${hours}，当前仅 ${replies} 条回复，适合互动`,
    viral: '传播指数',
    coldStart: '发出不到 2 小时、曝光不足 200：X 正在给它试水推荐',
    coldStartProgress: (views: number, remaining: string) =>
      `冷启动试水期：曝光 ${views}/200，距 2 小时结束还剩 ${remaining}`,
    diagStrongDiscussion: '回复与引用拉分强（X 权重 5×），有破圈潜质',
    diagBookmarkRich: '收藏转化较高，利于长尾推荐与回访',
    diagLikesHeavy: '当前以点赞为主，自然引导讨论更利于 X 推荐',
    diagLowEngagement: '浏览偏高但互动率偏低，可能偏被动曝光或空流量',
    diagCooling: '近期实测增速明显回落，热度趋缓',
    velocityFoot: '按 X 推荐算法的浏览衰减模型估算',
    velocityFootMeasured: (minutes: number, delta: string) =>
      `近 ${minutes} 分钟实测 +${delta} 浏览（已按 X 衰减模型校准）`,
    velocityFootEstimated: (age: string) => `单次观测估算（发帖 ${age} · X 8h 衰减模型）`,
    tierTitle: (name: string, range: string) => `${name}博主 · ${range}`,
    followers: '粉丝',
    following: '关注',
    ratio: '关注比',
    joined: '注册',
    coldStartTier: '粉丝 ≤ 5 万：新帖前 2 小时有 X 冷启动扶持',
    flagMutual: '疑似互关号',
    flagNew: '注册不满 90 天',
    flagRatio: '关注远多于粉丝',
    multipleTitle: { outlier: '爆款', normal: '相对常态' },
    multipleValue: (x: string, handle: string) => `浏览是 @${handle} 平时中位数的 ${x} 倍`,
    multipleEstimated: '发出不满 24 小时：按预计 24 小时浏览置信估算',
    multipleMedian: '基线中位',
    multipleSample: (n: number) => `基于 ${n} 条成熟基线帖（优先近 90 天、不含置顶与回复）`,
  },
  en: {
    velocityTitle: { none: 'Velocity', hot: 'Heating up', rocket: 'Going viral' },
    creatorTitle: 'Post diagnosis',
    velocityNow: 'Velocity',
    velocityTrend: { accelerating: 'Rising ↑', steady: 'Steady', cooling: 'Cooling ↓' },
    projected: 'Projected 24h views',
    views: 'Views',
    viewsExactTitle: (exact: string) => `${exact} views`,
    viewsAria: (exact: string) => `${exact} views. View post insights`,
    viewsClickHint: 'Click for full post insights',
    viewsColdTag: 'Cold start',
    viewsBreakoutTag: 'Breakout',
    viewsHighTag: 'High reach',
    viewsMegaTag: 'Mega reach',
    engagementRate: 'Weighted engagement',
    likes: 'Likes',
    replies: 'Replies',
    reposts: 'Reposts',
    quotes: 'Quotes',
    bookmarks: 'Bookmarks',
    breakout: 'Reach',
    breakoutValue: (x: string) => `${x}× the author's followers`,
    breakoutProjectedValue: (x: string) => `Est. ~${x}× followers`,
    replyOpportunity: 'Reply window',
    replyOpportunityValue: (hours: string, replies: number) => `${hours} left · ${replies} replies`,
    replyOpportunityNote: (hours: string, replies: number) =>
      `${hours} left in window with only ${replies} replies — good reply spot`,
    viral: 'Viral score',
    coldStart: 'Under 2h old with fewer than 200 views: X is test-boosting it',
    coldStartProgress: (views: number, remaining: string) =>
      `Cold-start test: ${views}/200 views · ${remaining} left in 2h window`,
    diagStrongDiscussion: 'Strong replies & quotes (5× X weight) — breakout potential',
    diagBookmarkRich: 'High bookmark rate — strong long-tail signal',
    diagLikesHeavy: 'Mostly likes so far — prompting discussion boosts X ranking',
    diagLowEngagement: 'High views with low engagement — mostly passive impressions',
    diagCooling: 'Measured growth has slowed recently',
    velocityFoot: "Estimated with the view-decay model from X's recommender",
    velocityFootMeasured: (minutes: number, delta: string) =>
      `Measured +${delta} views over ${minutes}m (calibrated with X decay)`,
    velocityFootEstimated: (age: string) => `Single-snapshot estimate (${age} old · X 8h decay)`,
    tierTitle: (name: string, range: string) => `${name} creator · ${range}`,
    followers: 'Followers',
    following: 'Following',
    ratio: 'Follow ratio',
    joined: 'Joined',
    coldStartTier: '≤50K followers: new posts get X cold-start boost for 2h',
    flagMutual: 'Likely follow-back farm',
    flagNew: 'Account under 90 days old',
    flagRatio: 'Follows far more than followed',
    multipleTitle: { outlier: 'Outlier', normal: 'vs. typical' },
    multipleValue: (x: string, handle: string) => `${x}× @${handle}'s typical median`,
    multipleEstimated: 'Under 24h old: confidence-shrunk estimate from 24h projection',
    multipleMedian: 'Baseline median',
    multipleSample: (n: number) =>
      `Based on ${n} mature baseline posts (recent 90d preferred, no pins/replies)`,
  },
} as const;

export function tierTitle(tier: AccountTier, language: UiLanguage): string {
  const names = TIER_NAMES[tier];
  return INSIGHT_COPY[language].tierTitle(
    language === 'zh' ? names.zh : names.en,
    names.range[language],
  );
}
