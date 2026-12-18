import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTINGS_KEY } from '../community/community-settings';
import { AI_RECORDS_KEY, judgeAiAccount, type AiCheckRecord } from './client';
import { ReplyCollector, replyGaps, type ApiTweet } from './evidence';

const EPOCH = 1288834974657;
const idAt = (ms: number, seq = 0) => ((BigInt(ms - EPOCH) << 22n) + BigInt(seq)).toString();
const T0 = Date.UTC(2026, 11, 18, 12, 0, 0);

let stored: Record<string, unknown>;

beforeEach(() => {
  stored = {};
  vi.stubGlobal('browser', {
    storage: {
      local: {
        get: vi.fn(async (key: string | string[]) => {
          if (Array.isArray(key)) {
            const out: Record<string, unknown> = {};
            for (const k of key) if (k in stored) out[k] = stored[k];
            return out;
          }
          return key in stored ? { [key]: stored[key] } : {};
        }),
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(stored, JSON.parse(JSON.stringify(items)));
        }),
      },
    },
  });
});

function buildHumanCollector(owner = 'realhuman'): ReplyCollector {
  const c = new ReplyCollector(owner);
  const texts = [
    '哈哈哈哈笑死',
    '确实，昨天我也踩过同样的坑，后来把缓存清了才恢复正常，折腾了快俩小时',
    '牛逼！',
    'lol',
    '这个细节我之前没注意过，周末回去拿自己项目测一下对比看效果咋样',
    '同意',
    '啊？真的假的，我记得去年不是这么说的来着',
    '666',
    '蹲一个后续测评，如果续航能稳住我就准备换一台主力机了',
    '谢谢分享！',
  ];
  const tweets: ApiTweet[] = [];
  for (let i = 0; i < texts.length; i += 1) {
    // 集中在白天 8h 内活跃，具备明显夜间睡眠窗口，回复延迟 10–40 分钟
    const replyAt = T0 - i * 45 * 60_000;
    const parentAt = replyAt - (10 + i * 3) * 60_000;
    const parentId = idAt(parentAt, i);
    const replyId = idAt(replyAt, i);
    tweets.push({ postId: parentId, handle: `author${i}`, text: `原帖内容 ${i}` });
    tweets.push({
      postId: replyId,
      handle: owner,
      text: texts[i]!,
      inReplyToId: parentId,
      inReplyToHandle: `author${i}`,
    });
  }
  c.observeApi(tweets);
  return c;
}

function buildBotCollector(owner = 'aibot99'): ReplyCollector {
  const c = new ReplyCollector(owner);
  const botReplies = [
    '说得太好了！这不仅仅是技术问题，更是认知层面的升级——归根结底在于长期复利与执行力。',
    '说得太好了！这不仅仅是方法论问题，更是思维方式的跃迁——归根结底在于持续迭代与沉淀。',
    '说得太好了！这不仅仅是工具选择问题，更是底层逻辑的重塑——归根结底在于系统化思考。',
    '说得太好了！这不仅仅是效率提升问题，更是商业模式的革新——归根结底在于核心价值交付。',
    '说得太好了！这不仅仅是个人成长问题，更是组织能力的进化——归根结底在于协同与反馈闭环。',
    '说得太好了！这不仅仅是内容创作问题，更是品牌势能的积累——归根结底在于精准定位与信任。',
    '说得太好了！这不仅仅是流量获取问题，更是留存转化的比拼——归根结底在于用户体验优化。',
    '说得太好了！这不仅仅是产品设计问题，更是需求洞察的较量——归根结底在于痛点精准打击。',
    '说得太好了！这不仅仅是架构演进问题，更是工程文化的体现——归根结底在于稳定性与扩展性。',
    '说得太好了！这不仅仅是算法推荐问题，更是内容质量的回归——归根结底在于持续输出价值。',
  ];
  const tweets: ApiTweet[] = [];
  for (let i = 0; i < botReplies.length; i += 1) {
    // 24 小时均匀分布 + 10 秒实质性秒回
    const replyAt = T0 - i * 2.4 * 60 * 60_000;
    const parentAt = replyAt - 10_000;
    const parentId = idAt(parentAt, i);
    const replyId = idAt(replyAt, i);
    tweets.push({ postId: parentId, handle: `target${i}`, text: `帖子 ${i}` });
    tweets.push({
      postId: replyId,
      handle: owner,
      text: botReplies[i]!,
      inReplyToId: parentId,
      inReplyToHandle: `target${i}`,
    });
  }
  c.observeApi(tweets);
  return c;
}

describe('端侧被动 AI 雷达接入（ai-check）', () => {
  it('ReplyCollector.passiveSamples 能还原回复延迟 replyDelayMs 与目标作者 targetAuthor', () => {
    const collector = buildBotCollector();
    const samples = collector.passiveSamples();
    expect(samples).toHaveLength(10);
    expect(samples[0]?.replyDelayMs).toBe(10_000);
    expect(samples[0]?.targetAuthor).toBe('target0');
    expect(samples[0]?.isReply).toBe(true);
  });

  it('在线模式下对高置信明显真人直接本地零延迟放行，零网络请求；forceCloud=true 可强制走云端复核', async () => {
    stored[SETTINGS_KEY] = { autoContribute: true };
    const collector = buildHumanCollector();
    const replies = collector.list();
    const gaps = replyGaps(replies);
    const passiveSamples = collector.passiveSamples();
    const fetchMock = vi.fn<typeof fetch>();

    // 默认路径：高置信真人直接短路，绝不请求云端 LLM
    const fastPass = await judgeAiAccount(
      {
        handle: 'realhuman',
        replies,
        gaps,
        authorCount: collector.authorCount(),
        passiveSamples,
      },
      fetchMock,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fastPass.ok).toBe(true);
    if (fastPass.ok) {
      expect(fastPass.value.verdict).toBe('human');
      expect(fastPass.value.localRadar?.mode).toBe('local_fast_pass');
      expect(fastPass.value.confirmed).toBe(false);
    }
    const saved = (stored[AI_RECORDS_KEY] as Record<string, AiCheckRecord>).realhuman;
    expect(saved?.localRadar?.mode).toBe('local_fast_pass');

    // 逃生口：用户点「强制云端复核」（forceCloud: true）直达云端，且不上传 passiveSamples
    fetchMock.mockResolvedValueOnce(
      Response.json({
        handle: 'realhuman',
        verdict: 'human',
        score: 0.12,
        reply_count: replies.length,
        judged_at: Math.floor(Date.now() / 1000),
        expires_at: Math.floor(Date.now() / 1000) + 86_400,
        confirmed: true,
        cached: false,
        comment: '活人味十足',
      }),
    );
    const forced = await judgeAiAccount(
      {
        handle: 'realhuman',
        replies,
        gaps,
        authorCount: collector.authorCount(),
        passiveSamples,
        forceCloud: true,
      },
      fetchMock,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestInit = fetchMock.mock.calls[0]?.[1];
    const sentBody = JSON.parse(
      typeof requestInit?.body === 'string' ? requestInit.body : '{}',
    ) as Record<string, unknown>;
    expect(sentBody).not.toHaveProperty('passiveSamples');
    expect(sentBody).not.toHaveProperty('forceCloud');
    expect(forced.ok).toBe(true);
    if (forced.ok) {
      expect(forced.value.comment).toBe('活人味十足');
      expect(forced.value.localRadar).toBeUndefined();
    }
  });

  it('在线模式下对疑似 AI 账号不短路，照常交由云端 L3 仲裁', async () => {
    stored[SETTINGS_KEY] = { autoContribute: true };
    const collector = buildBotCollector();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        handle: 'aibot99',
        verdict: 'ai',
        score: 0.94,
        reply_count: 10,
        judged_at: Math.floor(Date.now() / 1000),
        expires_at: Math.floor(Date.now() / 1000) + 86_400,
        confirmed: false,
        cached: false,
        comment: '经典三段式模板复读机',
      }),
    );

    const outcome = await judgeAiAccount(
      {
        handle: 'aibot99',
        replies: collector.list(),
        gaps: replyGaps(collector.list()),
        authorCount: collector.authorCount(),
        passiveSamples: collector.passiveSamples(),
      },
      fetchMock,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.value.verdict).toBe('ai');
      expect(outcome.value.score).toBe(0.94);
    }
  });

  it('local_only 模式下零网络请求，直接用本地被动雷达给出透明初筛结论', async () => {
    stored[SETTINGS_KEY] = { autoContribute: false };
    const fetchMock = vi.fn<typeof fetch>();

    const botCollector = buildBotCollector();
    const botOutcome = await judgeAiAccount(
      {
        handle: 'aibot99',
        replies: botCollector.list(),
        gaps: replyGaps(botCollector.list()),
        authorCount: botCollector.authorCount(),
        passiveSamples: botCollector.passiveSamples(),
      },
      fetchMock,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(botOutcome.ok).toBe(true);
    if (botOutcome.ok) {
      expect(botOutcome.value.verdict).toBe('ai');
      expect(botOutcome.value.localRadar?.mode).toBe('local_only');
      expect(botOutcome.value.localRadar?.reasons.length).toBeGreaterThan(0);
      expect(botOutcome.value.score).toBeGreaterThanOrEqual(0.65);
    }

    const humanCollector = buildHumanCollector();
    const humanOutcome = await judgeAiAccount(
      {
        handle: 'realhuman',
        replies: humanCollector.list(),
        gaps: replyGaps(humanCollector.list()),
        authorCount: humanCollector.authorCount(),
        passiveSamples: humanCollector.passiveSamples(),
      },
      fetchMock,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(humanOutcome.ok).toBe(true);
    if (humanOutcome.ok) {
      expect(humanOutcome.value.verdict).toBe('human');
      expect(humanOutcome.value.localRadar?.mode).toBe('local_only');
    }

    // 样本不足 5 条时返回 insufficient，依然零网络请求
    const fewOutcome = await judgeAiAccount(
      {
        handle: 'fewreplies',
        replies: humanCollector.list().slice(0, 2),
        gaps: [],
        passiveSamples: humanCollector.passiveSamples().slice(0, 2),
      },
      fetchMock,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fewOutcome).toEqual({ ok: false, error: 'insufficient' });
  });
});
