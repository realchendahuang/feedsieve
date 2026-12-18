import { describe, expect, it } from 'vitest';
import { checkPreFlight } from './preflight';
import { buildAudienceHeatmap } from './studio';

function buildPeakEveningGrid(): number[][] {
  // 7x24 受众活跃矩阵：每天 20:00–22:00 高峰，凌晨 02:00–05:00 低谷
  return Array.from({ length: 7 }, () =>
    Array.from({ length: 24 }, (_, hour) => {
      if (hour >= 20 && hour <= 21) return 100;
      if (hour >= 12 && hour <= 19) return 45;
      if (hour >= 2 && hour <= 5) return 2;
      return 20;
    }),
  );
}

describe('checkPreFlight: 发帖前确定性算法自检引擎', () => {
  it('returns ok with empty issues for a clean original draft or empty text', () => {
    expect(checkPreFlight({ text: '' })).toEqual({ level: 'ok', issues: [] });
    expect(
      checkPreFlight({
        text: '今天把本地缓存层从双写改成单调去噪后，滚动帧率稳了好多，顺手整理了三组实测数据。',
      }),
    ).toEqual({ level: 'ok', issues: [] });
  });

  it('warns on external links in body while ignoring X internal URLs and respecting explicit override', () => {
    const ext = checkPreFlight({
      text: '完整压测报告发在博客了 https://blog.example.com/bench',
    });
    expect(ext.level).toBe('warn');
    expect(ext.issues).toHaveLength(1);
    expect(ext.issues[0]?.code).toBe('external_link');
    expect(ext.issues[0]?.suggestion).toContain('首条评论');
    expect(ext.issues[0]?.detail).toBe('blog.example.com');

    // X 站内链接不触发外链降权提醒
    const xInternal = checkPreFlight({
      text: '之前讨论过类似问题 https://x.com/alice/status/123456',
    });
    expect(xInternal.level).toBe('ok');
    expect(xInternal.issues).toEqual([]);

    // 显式 hasExternalLink: false 覆盖自动检测；true 强制触发
    expect(checkPreFlight({ text: 'https://example.com', hasExternalLink: false }).issues).toEqual(
      [],
    );
    expect(checkPreFlight({ text: '纯文字草稿', hasExternalLink: true }).issues[0]?.code).toBe(
      'external_link',
    );
  });

  it('warns when a long/substantive draft is sent as a reply (0 Original Content Rewards), but allows short replies', () => {
    const shortReply = checkPreFlight({
      text: '@alice 同意，我们也遇到过同样的问题！',
      isReply: true,
    });
    expect(shortReply.level).toBe('ok');

    const longReply = checkPreFlight({
      text: '@alice 这点非常关键。我们上线前专门对比了三种缓存方案：第一种直接读 Redis 会出现三分钟滞后，第二种本地内存会在切标签页丢状态，最后用后台共享轨迹加上单调去噪才彻底把误报压下去，建议直接上第三套架构。',
      isReply: true,
    });
    expect(longReply.level).toBe('warn');
    expect(longReply.issues[0]?.code).toBe('reply_zero_reward');
    expect(longReply.issues[0]?.suggestion).toContain('引用');

    // 同等长度作为原创帖发出则完全正常
    expect(
      checkPreFlight({
        text: longReply.issues.length
          ? '这是一段超过八十字的原创干货长文，用来验证原创帖不会触发回复零收益提醒；我们上线前专门对比了三种缓存方案，最终通过单调去噪与受众矩阵校准稳住了全链路指标，实测效果非常扎实。'
          : '',
        isReply: false,
      }).level,
    ).toBe('ok');
  });

  it('flags Chinese & English engagement bait (including zero-width/fullwidth obfuscation) and spam risk signals', () => {
    const zhBait = checkPreFlight({
      text: '整理了一套效率工具清单，点赞转发并在评论区扣 1 领取！',
    });
    expect(zhBait.level).toBe('warn');
    expect(zhBait.issues.some((i) => i.code === 'engagement_bait')).toBe(true);

    const enBait = checkPreFlight({
      text: 'Drop a comment below and RT to win my full Notion template!',
    });
    expect(enBait.issues.some((i) => i.code === 'engagement_bait')).toBe(true);

    // 零宽/全角混淆同样可检出
    const obfuscated = checkPreFlight({
      text: '转\u200b发\u200b抽\u200b奖，ｌｉｋｅ ａｎｄ ｒｅｐｏｓｔ',
    });
    expect(obfuscated.issues.some((i) => i.code === 'engagement_bait')).toBe(true);

    // 过多标签 / 提及 / 敏感引流词触发 spam_risk
    const spammy = checkPreFlight({
      text: '新项目上线 #ai #web3 #crypto #indie #buildinpublic @a @b @c @d @e',
    });
    expect(spammy.issues.some((i) => i.code === 'spam_risk')).toBe(true);
    expect(spammy.issues.find((i) => i.code === 'spam_risk')?.detail).toContain('5 个标签');
    expect(spammy.issues.find((i) => i.code === 'spam_risk')?.detail).toContain('5 个提及');
  });

  it('warns when scheduled time lands in an audience trough and recommends the peak window', () => {
    const grid = buildPeakEveningGrid();
    // 凌晨 03:00（本地时间）落入低谷
    const troughTime = new Date(2026, 11, 18, 3, 15, 0);
    const troughRes = checkPreFlight({
      text: '分享一个今天踩到的 TypeScript 类型推断细节。',
      scheduledAt: troughTime,
      audienceHeatmap: grid,
    });
    expect(troughRes.level).toBe('warn');
    expect(troughRes.issues).toHaveLength(1);
    expect(troughRes.issues[0]?.code).toBe('audience_trough');
    expect(troughRes.issues[0]?.suggestion).toContain('20:00–22:00');

    // 晚间 20:30 落入高峰，无提醒
    const peakTime = new Date(2026, 11, 18, 20, 30, 0);
    const peakRes = checkPreFlight({
      text: '分享一个今天踩到的 TypeScript 类型推断细节。',
      scheduledAt: peakTime,
      audienceHeatmap: grid,
    });
    expect(peakRes.level).toBe('ok');
    expect(peakRes.issues).toEqual([]);
  });

  it('accepts AudienceHeatmap from studio.ts and ignores empty or malformed matrices safely', () => {
    const dPeak = new Date(2026, 11, 18, 20, 0, 0).toISOString();
    const dPeak2 = new Date(2026, 11, 18, 21, 0, 0).toISOString();
    const studioHeatmap = buildAudienceHeatmap([
      { isoHour: dPeak, count: 80 },
      { isoHour: dPeak2, count: 70 },
    ]);
    const res = checkPreFlight({
      text: '常规原创内容分享。',
      scheduledAt: new Date(2026, 11, 18, 4, 0, 0).getTime(),
      audienceHeatmap: studioHeatmap,
    });
    expect(res.issues.some((i) => i.code === 'audience_trough')).toBe(true);

    // 空矩阵或非法时间不抛错、不误报
    expect(
      checkPreFlight({
        text: '常规原创内容分享。',
        scheduledAt: Number.NaN,
        audienceHeatmap: studioHeatmap,
      }).level,
    ).toBe('ok');
    expect(
      checkPreFlight({
        text: '常规原创内容分享。',
        scheduledAt: Date.now(),
        audienceHeatmap: [[0]],
      }).level,
    ).toBe('ok');
  });

  it('aggregates multiple independent warnings cleanly on a worst-case draft', () => {
    const worst = checkPreFlight({
      text: '@bob 点赞转发并在评论区扣 1 领完整资料 https://promo.example.com/guide 这段内容故意写得很长很长，超过八十字用来验证回复帖零原创收益与其他多项风险能够同时并行检出并给出极简短语建议，不会互相吞掉。',
      isReply: true,
      scheduledAt: new Date(2026, 11, 18, 3, 0, 0),
      audienceHeatmap: buildPeakEveningGrid(),
    });
    expect(worst.level).toBe('warn');
    const codes = worst.issues.map((i) => i.code);
    expect(codes).toContain('external_link');
    expect(codes).toContain('reply_zero_reward');
    expect(codes).toContain('engagement_bait');
    expect(codes).toContain('audience_trough');
  });
});
