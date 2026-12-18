import { describe, expect, it } from 'vitest';
import { evaluatePassiveAiRadar, type PassiveAiSample } from './passive-ai-radar';

const BASE_TS = Date.parse('2026-12-10T00:00:00Z');
const HOUR_MS = 60 * 60 * 1000;

function tsAt(dayOffset: number, utcHour: number, min = 0): number {
  return BASE_TS + dayOffset * 24 * HOUR_MS + utcHour * HOUR_MS + min * 60_000;
}

describe('evaluatePassiveAiRadar: 纯 CPU 端侧被动 AI 雷达初筛', () => {
  it('returns uncertain with zero confidence on empty or invalid input', () => {
    const empty = evaluatePassiveAiRadar([]);
    expect(empty.verdict).toBe('uncertain');
    expect(empty.confidence).toBe(0);
    expect(empty.shouldSkipCloudJudge).toBe(false);
    expect(empty.features.sampleCount).toBe(0);

    const invalid = evaluatePassiveAiRadar([
      { createdAt: Number.NaN, text: 'Great point!' },
      { createdAt: Number.POSITIVE_INFINITY, text: 'Totally agree!' },
    ]);
    expect(invalid.verdict).toBe('uncertain');
    expect(invalid.features.sampleCount).toBe(0);
  });

  it('returns uncertain and does not skip cloud when below minSamples', () => {
    const few: PassiveAiSample[] = [
      { createdAt: tsAt(0, 9), text: '哈哈哈哈' },
      { createdAt: tsAt(0, 10), text: '确实' },
      { createdAt: tsAt(0, 14), text: '今天午饭吃啥' },
    ];
    const res = evaluatePassiveAiRadar(few);
    expect(res.verdict).toBe('uncertain');
    expect(res.shouldSkipCloudJudge).toBe(false);
    expect(res.confidence).toBeLessThan(0.35);
    expect(res.reasons[0]).toContain('样本不足');
  });

  it('filters obvious casual humans and skips cloud judge (including fast short replies)', () => {
    // 活跃真人：包含短口语秒回（如 8 秒回「哈哈哈哈」/「lol」），绝不可误判为秒回机器
    const humanSamples: PassiveAiSample[] = [
      {
        createdAt: tsAt(0, 9, 5),
        text: '@alice 哈哈哈哈太真实了',
        replyDelayMs: 8_000,
        targetAuthor: 'alice',
      },
      {
        createdAt: tsAt(0, 10, 12),
        text: 'lol',
        replyDelayMs: 6_000,
        targetAuthor: 'alice',
      },
      {
        createdAt: tsAt(0, 12, 30),
        text: '上周我也踩过一模一样的坑，排查了整整一下午最后发现是缓存没刷新，差点把电脑砸了',
        replyDelayMs: 9 * 60_000,
        targetAuthor: 'bob',
      },
      {
        createdAt: tsAt(0, 14, 15),
        text: '😂😂',
        replyDelayMs: 12_000,
        targetAuthor: 'alice',
      },
      {
        createdAt: tsAt(0, 16, 40),
        text: '确实，预算不够的话别硬上集群',
        replyDelayMs: 4 * 60_000,
        targetAuthor: 'carol',
      },
      {
        createdAt: tsAt(0, 20, 10),
        text: '晚饭吃了个巨咸的拉面，喝了一升水',
        replyDelayMs: 15 * 60_000,
        targetAuthor: 'dave',
      },
      {
        createdAt: tsAt(1, 9, 20),
        text: '蹲一个后续',
        replyDelayMs: 25_000,
        targetAuthor: 'bob',
      },
      {
        createdAt: tsAt(1, 13, 5),
        text: '刚试了一下，macOS 上要重装 Xcode CLT 才能编过',
        replyDelayMs: 7 * 60_000,
        targetAuthor: 'erin',
      },
      {
        createdAt: tsAt(1, 18, 45),
        text: '好家伙',
        replyDelayMs: 11_000,
        targetAuthor: 'alice',
      },
      {
        createdAt: tsAt(1, 21, 30),
        text: '明天见！',
        replyDelayMs: 3 * 60_000,
        targetAuthor: 'dave',
      },
    ];

    const res = evaluatePassiveAiRadar(humanSamples);
    expect(res.verdict).toBe('likely_human');
    expect(res.shouldSkipCloudJudge).toBe(true);
    expect(res.score).toBeLessThanOrEqual(20);
    expect(res.confidence).toBeGreaterThanOrEqual(0.7);
    expect(res.features.fastReplyRatio).toBe(0);
    expect(res.features.longestSleepGapHours).toBeGreaterThanOrEqual(8);
  });

  it('does not falsely flag a thoughtful long-form human writer as suspect_ai', () => {
    const writerSamples: PassiveAiSample[] = [
      {
        createdAt: tsAt(0, 8),
        text: 'I tried running SQLite in WAL mode on a single NVMe node for six months and honestly the bottleneck was never disk IO, it was connection pool starvation during deploys.',
        replyDelayMs: 18 * 60_000,
        targetAuthor: 'pg_dev',
      },
      {
        createdAt: tsAt(0, 11),
        text: 'Fair point, though I think the migration story gets messy once you add regional read replicas.',
        replyDelayMs: 25 * 60_000,
        targetAuthor: 'pg_dev',
      },
      {
        createdAt: tsAt(0, 14),
        text: 'Wait, did they fix the memory leak in v4.2? Last month our worker crashed every 48h until we downgraded.',
        replyDelayMs: 12 * 60_000,
        targetAuthor: 'infra_joe',
      },
      {
        createdAt: tsAt(0, 16),
        text: 'Yes! Confirmed on staging just now.',
        replyDelayMs: 6 * 60_000,
        targetAuthor: 'infra_joe',
      },
      {
        createdAt: tsAt(0, 19),
        text: 'Interesting benchmark. Would love to see p99 latency under 50% write load rather than synthetic read-only queries.',
        replyDelayMs: 40 * 60_000,
        targetAuthor: 'bench_guy',
      },
      {
        createdAt: tsAt(1, 9),
        text: 'Morning coffee thoughts: keeping dependencies under 10 packages saves more engineering time than any fancy build cache I have ever configured — at least for small teams.',
        replyDelayMs: 22 * 60_000,
        targetAuthor: 'dev_sam',
      },
      {
        createdAt: tsAt(1, 13),
        text: 'Hard disagree on that one, monorepos pay off fast when you share strict TS types across client and worker.',
        replyDelayMs: 14 * 60_000,
        targetAuthor: 'dev_sam',
      },
      {
        createdAt: tsAt(1, 17),
        text: 'Shipped the patch, fingers crossed.',
        replyDelayMs: 9 * 60_000,
        targetAuthor: 'pg_dev',
      },
      {
        createdAt: tsAt(1, 21),
        text: 'Anyone else seeing flaky DNS timeouts from Tokyo PoP tonight?',
        replyDelayMs: 16 * 60_000,
        targetAuthor: 'net_ops',
      },
    ];

    const res = evaluatePassiveAiRadar(writerSamples);
    expect(res.verdict).not.toBe('suspect_ai');
    expect(res.score).toBeLessThan(35);
  });

  it('flags a classic English AI reply-guy bot with high confidence', () => {
    const aiHours = [0, 1, 2, 4, 6, 7, 9, 10, 12, 13, 15, 16, 18, 19, 21, 22];
    const aiTexts = [
      'Great point! This is such an important shift — it is not just about building faster tools, it is about rethinking how teams collaborate at scale.',
      'Great point! The real unlock here is consistency — it is not just about shipping features, it is about building durable trust with every user.',
      'Great point! Love this breakdown — it is not just about raw speed, it is about making thoughtful architectural trade-offs for the long term.',
      'Totally agree! This is such an insightful perspective — at the end of the day, execution always beats theory in today’s fast-paced landscape.',
      'Totally agree! Spot on analysis — it is not just about chasing hype, it is about focusing on fundamentals that compound quietly over time.',
      'Great point! Well said — the real game-changer here is distribution, not just writing cleaner code behind the scenes every single day.',
      'Great point! This serves as a reminder — it is not just about adding more AI, it is about solving concrete workflow friction for real builders.',
      'Totally agree! Love this perspective — it is not just about working harder, it is about designing leverage that scales without burning out.',
      'Great point! Such an underrated insight — at the end of the day, clarity of thought always shows up directly in the product experience.',
      'Great point! Couldn’t agree more — the real shift is moving from passive dashboards to proactive systems that save hours every week.',
      'Totally agree! Well said — it is not just about collecting data, it is about turning raw signals into crisp decisions teams can trust.',
      'Great point! Love this take — it is not just about early traction, it is about retention loops that keep people coming back naturally.',
      'Great point! This underscores the importance of staying close to customers — at the end of the day, feedback loops drive every win.',
      'Totally agree! Spot on breakdown — the real unlock is pairing taste with automation so small teams can punch far above their weight.',
      'Great point! Such an important reminder — it is not just about shipping once, it is about iterating relentlessly with calm discipline.',
      'Totally agree! Love this breakdown — it is not just about better prompts, it is about end-to-end systems built for real reliability.',
    ];

    const samples: PassiveAiSample[] = aiTexts.map((text, idx) => ({
      createdAt: tsAt(idx >= 8 ? 1 : 0, aiHours[idx]!),
      text,
      replyDelayMs: 14_000 + (idx % 4) * 5_000,
      targetAuthor: `target_creator_${idx}`,
    }));

    const res = evaluatePassiveAiRadar(samples);
    expect(res.verdict).toBe('suspect_ai');
    expect(res.shouldSkipCloudJudge).toBe(false);
    expect(res.score).toBeGreaterThanOrEqual(80);
    expect(res.confidence).toBeGreaterThanOrEqual(0.8);
    expect(res.features.fastReplyRatio).toBeGreaterThanOrEqual(0.9);
    expect(res.features.circadianEntropy).toBeGreaterThanOrEqual(0.85);
    expect(res.features.templateRepetition).toBeGreaterThan(0.3);
    expect(res.features.aiStructureRatio).toBeGreaterThanOrEqual(0.8);
    expect(res.reasons.length).toBeGreaterThanOrEqual(3);
  });

  it('flags a Chinese AI bot even in local_only mode without replyDelayMs', () => {
    const hours = [0, 2, 3, 5, 7, 8, 10, 12, 14, 15, 17, 19, 20, 22, 23];
    const texts = [
      '说得太好了！这不仅仅是技术迭代，更是认知层面的全面升级——归根结底，真正拉开差距的在于持续执行力。',
      '说得太好了！这不仅仅是工具变化，更是工作方式的系统重构——总而言之，核心在于把复杂流程沉淀为稳定习惯。',
      '很有道理！这不仅仅是效率提升，更是商业模式的深层演进——换句话说，真正决定成败的不是速度而是方向。',
      '非常赞同！这不仅仅是产品打磨，更是用户心智的长期积累——不可否认的是，从长远来看复利效应非常惊人。',
      '说得太好了！这不仅仅是个人成长，更是团队协作的底层逻辑——本质上来说，核心在于建立清晰的反馈闭环。',
      '很有道理！这不仅仅是行业趋势，更是个体破局的关键窗口——值得注意的是，首先看清本质其次稳步落地最后持续复盘。',
      '非常赞同！这不仅仅是流量红利，更是内容质量的真实体现——归根结底，真正决定留存的在于不可替代的价值。',
      '说得太好了！这不仅仅是方法论总结，更是实战经验的精准提炼——总而言之，核心在于知行合一与长期主义。',
      '很有道理！这不仅仅是成本优化，更是组织韧性的重要体现——换句话说，不可否认的是细节往往决定最终体验。',
      '非常赞同！这不仅仅是技术选型，更是架构思维的成熟表现——本质上来说，真正拉开差距的在于系统性思考。',
      '说得太好了！这不仅仅是市场判断，更是对人性需求的深刻洞察——归根结底，从长远来看专注力最为稀缺。',
      '很有道理！这不仅仅是表达技巧，更是底层逻辑的清晰呈现——总而言之，核心在于用简单语言讲透复杂问题。',
      '非常赞同！这不仅仅是阶段成果，更是长期积累的自然爆发——值得注意的是，首先打牢地基其次放大优势最后守住边界。',
      '说得太好了！这不仅仅是工具赋能，更是创造力边界的不断拓展——换句话说，真正决定上限的在于审美与判断。',
      '很有道理！这不仅仅是策略调整，更是战略定力的最好证明——归根结底，不可否认的是耐心本身就是核心壁垒。',
    ];

    const samples: PassiveAiSample[] = texts.map((text, idx) => ({
      createdAt: tsAt(idx >= 8 ? 1 : 0, hours[idx]!),
      text,
      targetAuthor: `kol_${idx}`,
    }));

    const res = evaluatePassiveAiRadar(samples);
    expect(res.verdict).toBe('suspect_ai');
    expect(res.score).toBeGreaterThanOrEqual(75);
    expect(res.confidence).toBeGreaterThanOrEqual(0.75);
    expect(res.features.replyDelaySampleCount).toBe(0);
  });

  it('safely filters >= 70% of diverse human personas via shouldSkipCloudJudge', () => {
    const personas: PassiveAiSample[][] = [
      // 1. 中文日常用户
      [
        '哈哈哈哈',
        '笑死我了',
        '今天好冷啊出门忘带外套',
        '确实',
        '赞',
        '刚点了个外卖还没送到',
        '牛逼',
      ].map((text, i) => ({ createdAt: tsAt(0, 9 + i * 2), text, replyDelayMs: 240_000 })),
      // 2. 英文日常用户
      [
        'lol no way',
        'same here tbh',
        'just got back from a 10k run and my legs are gone',
        'fr',
        'nice!',
        'wait really?',
      ].map((text, i) => ({ createdAt: tsAt(0, 8 + i * 2), text, replyDelayMs: 300_000 })),
      // 3. 程序员吐槽
      [
        'PR 终于过了',
        '这报错信息谁写的啊看不懂',
        '666',
        '试了下把缓存清掉就好了，怀疑是 lockfile 冲突',
        '蹲',
        '感谢！',
      ].map((text, i) => ({ createdAt: tsAt(0, 10 + i * 2), text, replyDelayMs: 420_000 })),
      // 4. 摄影/生活号
      [
        '构图绝了',
        '请问这是什么镜头拍的？颜色好通透',
        '🔥🔥',
        '周末也想去逛逛',
        '好美',
        '收藏了',
      ].map((text, i) => ({ createdAt: tsAt(0, 11 + i * 2), text, replyDelayMs: 600_000 })),
      // 5. 投资讨论真人
      [
        '这财报比预期稳多了',
        '同意',
        '看毛利率其实已经见底，主要是市场还在担心下季度指引',
        '卧槽直接拉了5个点',
        '嗯嗯',
      ].map((text, i) => ({ createdAt: tsAt(0, 13 + i * 2), text, replyDelayMs: 360_000 })),
      // 6. 极简英文开发者
      [
        'works on my machine',
        'yep',
        'we switched off webpack last quarter and CI dropped from 9m to 40s',
        'thx!',
        'gg',
      ].map((text, i) => ({ createdAt: tsAt(0, 9 + i * 2), text, replyDelayMs: 500_000 })),
      // 7. 偶发长评 + 短回复
      [
        '确实',
        '这点我去年也踩过坑，后来直接把整个状态机重写了一遍，维护成本降了一半多，代码量还少了三百行',
        '哈哈',
        '懂了',
        '顶',
      ].map((text, i) => ({ createdAt: tsAt(0, 10 + i * 2), text, replyDelayMs: 180_000 })),
      // 8. 无延迟信息的普通真人
      ['太真实了', '今天通勤堵了快一小时', '😂', '我也觉得', '周末去哪玩比较好', '谢谢推荐！'].map(
        (text, i) => ({ createdAt: tsAt(0, 8 + i * 2), text }),
      ),
    ];

    const skipped = personas.filter((p) => evaluatePassiveAiRadar(p).shouldSkipCloudJudge).length;
    expect(skipped / personas.length).toBeGreaterThanOrEqual(0.7);
  });

  it('keeps borderline / mixed accounts in uncertain state for cloud verification', () => {
    const borderline: PassiveAiSample[] = [
      {
        createdAt: tsAt(0, 9),
        text: 'Great point! I think caching at the edge helps most read-heavy workloads.',
        replyDelayMs: 120_000,
      },
      {
        createdAt: tsAt(0, 12),
        text: 'Totally agree with the database indexing approach mentioned above in the thread.',
        replyDelayMs: 180_000,
      },
      {
        createdAt: tsAt(0, 15),
        text: 'This is a solid writeup on queue backpressure and worker retry budgets.',
        replyDelayMs: 150_000,
      },
      {
        createdAt: tsAt(0, 18),
        text: 'We measured similar latency improvements after switching to streaming responses.',
        replyDelayMs: 210_000,
      },
      {
        createdAt: tsAt(0, 21),
        text: 'Helpful breakdown of how observability traces connect frontend and edge workers.',
        replyDelayMs: 160_000,
      },
      {
        createdAt: tsAt(1, 10),
        text: 'Worth noting that rate limiting should live as close to the ingress as possible.',
        replyDelayMs: 140_000,
      },
    ];

    const res = evaluatePassiveAiRadar(borderline);
    expect(res.verdict).toBe('uncertain');
    expect(res.shouldSkipCloudJudge).toBe(false);
  });

  it('handles extreme edge inputs gracefully (identical timestamps, negative delays, empty texts)', () => {
    const weird: PassiveAiSample[] = Array.from({ length: 6 }, () => ({
      createdAt: BASE_TS,
      text: '   ',
      replyDelayMs: -500,
    }));
    const res = evaluatePassiveAiRadar(weird);
    expect(res.score).toBeGreaterThanOrEqual(0);
    expect(res.score).toBeLessThanOrEqual(100);
    expect(res.features.replyDelaySampleCount).toBe(0);
    expect(res.features.circadianEntropy).toBeNull();
  });
});
