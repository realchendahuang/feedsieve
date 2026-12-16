import { env } from 'cloudflare:workers';
import { eq, like } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../src/db/client';
import {
  accounts,
  aiAccountAudits,
  aiAccountVerdicts,
  meta,
  profileAccounts,
  profilePosts,
  trainingSampleUsage,
} from '../src/db/schema';
import worker from '../src/index';
import {
  computeProfileLeaderboard,
  getProfileLeaderboard,
  LEADERBOARD_KEY,
  LEADERBOARD_MIN_SAMPLE,
  LEADERBOARD_TTL_MS,
  refreshProfileLeaderboard,
} from '../src/profile-leaderboard';
import { ingestProfileObservations } from '../src/profiles';

const NOW = Date.now();
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const TWITTER_EPOCH = 1288834974657n;

function snowflake(at: number, seq = 0): string {
  return String(((BigInt(at) - TWITTER_EPOCH) << 22n) + BigInt(seq));
}

function makePosts(
  handle: string,
  count: number,
  options: {
    views?: (index: number) => number;
    likes?: (index: number) => number;
    bookmarks?: (index: number) => number | undefined;
    lang?: string;
    daysAgo?: (index: number) => number;
    kind?: string;
    pinned?: (index: number) => boolean;
    seqBase?: number;
  } = {},
) {
  return Array.from({ length: count }, (_, i) => {
    const at = NOW - (options.daysAgo?.(i) ?? 3 + i) * DAY;
    const views = options.views?.(i) ?? 10_000;
    const bookmarks = options.bookmarks ? options.bookmarks(i) : Math.round(views * 0.02);
    return {
      post_id: snowflake(at, (options.seqBase ?? 0) + i),
      handle,
      created_at: at,
      kind: options.kind ?? 'original',
      media: 'none',
      ...(options.pinned?.(i) ? { pinned: true } : {}),
      snippet: `${handle} post ${i}`,
      lang: options.lang ?? 'zh',
      views,
      likes: options.likes?.(i) ?? Math.round(views * 0.05),
      ...(bookmarks !== undefined ? { bookmarks } : {}),
    };
  });
}

let seqCounter = 1;
async function seedCreator(
  account: {
    handle: string;
    display_name?: string;
    avatar_url?: string;
    verified?: boolean;
    followers?: number;
    following_count?: number;
    tweets?: number;
    joined_at?: number;
  },
  posts: ReturnType<typeof makePosts>,
) {
  const n = seqCounter++;
  const res = await ingestProfileObservations(
    env,
    {
      session_id: `0000000000000000-${String(n).padStart(4, '0')}`,
      accounts: [account],
      posts,
    },
    '203.0.113.10',
    NOW,
  );
  expect(res.status).toBe(200);
}

beforeEach(async () => {
  const db = getDb(env);
  await Promise.all([
    db.delete(profilePosts),
    db.delete(profileAccounts),
    db.delete(accounts),
    db.delete(aiAccountVerdicts),
    db.delete(aiAccountAudits),
    db.delete(trainingSampleUsage).where(like(trainingSampleUsage.identity, 'profile-%')),
    db.delete(meta).where(like(meta.key, 'profiles:leaderboard%')),
  ]);
});

describe('GET /v1/profile-leaderboard', () => {
  it('computes median views, outlier rate, breakout, save rate and language cleanly', async () => {
    // 10 条成熟原帖：前 8 条 10,000 浏览、后 2 条 40,000 浏览（4× → 爆款率 20%）；
    // 附带 2 条回复和 1 条置顶、1 条刚发 2 小时的未成熟帖，均不应进入基线
    const alicePosts = [
      ...makePosts('alice', 8, {
        views: () => 10_000,
        bookmarks: () => 300,
        lang: 'zh',
        seqBase: 10,
      }),
      ...makePosts('alice', 2, {
        views: () => 40_000,
        bookmarks: () => 1_200,
        lang: 'zh',
        daysAgo: (i) => 2 + i,
        seqBase: 30,
      }),
      ...makePosts('alice', 2, {
        views: () => 900_000,
        kind: 'reply',
        daysAgo: (i) => 4 + i,
        seqBase: 40,
      }),
      ...makePosts('alice', 1, {
        views: () => 5_000_000,
        pinned: () => true,
        daysAgo: () => 5,
        seqBase: 50,
      }),
      {
        post_id: snowflake(NOW - 2 * HOUR, 60),
        handle: 'alice',
        created_at: NOW - 2 * HOUR,
        kind: 'original',
        media: 'none',
        snippet: 'too fresh',
        lang: 'zh',
        views: 500_000,
        likes: 1000,
      },
    ];
    await seedCreator(
      {
        handle: 'alice',
        display_name: 'Alice',
        verified: true,
        followers: 5_000,
        following_count: 300,
        joined_at: NOW - 3 * 365 * DAY,
      },
      alicePosts,
    );

    // 样本不够 10 条的博主不上榜
    await seedCreator(
      { handle: 'newbie', followers: 20_000, following_count: 100 },
      makePosts('newbie', LEADERBOARD_MIN_SAMPLE - 1, { views: () => 50_000, seqBase: 100 }),
    );

    const board = await computeProfileLeaderboard(env, NOW);
    expect(board.creators).toHaveLength(1);
    expect(board.creators[0]).toMatchObject({
      handle: 'alice',
      displayName: 'Alice',
      verified: true,
      followers: 5_000,
      lang: 'zh',
      sample: 10,
      medianViews: 10_000,
      outlierRate: 0.2,
      breakout: 2,
      saveRate: 0.03,
    });
  });

  it('filters out listed blocklist accounts, confirmed AI accounts, audited AI accounts, and follow farms', async () => {
    const basePosts = (handle: string, seqBase: number) =>
      makePosts(handle, 12, { views: () => 25_000, seqBase });

    await seedCreator(
      { handle: 'good_one', display_name: 'Good', followers: 10_000, following_count: 400 },
      basePosts('good_one', 100),
    );
    await seedCreator(
      { handle: 'listed_spam', followers: 10_000, following_count: 400 },
      basePosts('listed_spam', 200),
    );
    await seedCreator(
      { handle: 'ai_bot', followers: 10_000, following_count: 400 },
      basePosts('ai_bot', 300),
    );
    await seedCreator(
      { handle: 'audited_ai', followers: 10_000, following_count: 400 },
      basePosts('audited_ai', 400),
    );
    // 互关农场：关注 5000、粉丝 5200（关注比 ~0.96）
    await seedCreator(
      { handle: 'follow_farm', followers: 5_200, following_count: 5_000 },
      basePosts('follow_farm', 500),
    );

    const db = getDb(env);
    const nowSec = Math.floor(NOW / 1000);
    await db.insert(accounts).values({
      handle: 'listed_spam',
      listed: 1,
      firstReportAt: nowSec,
      updatedAt: nowSec,
    });
    await db.insert(aiAccountVerdicts).values({
      handle: 'ai_bot',
      verdict: 'ai',
      confirmed: 1,
      questionVersion: 1,
      judgedAt: nowSec,
      expiresAt: nowSec + 86_400,
    });
    await db.insert(aiAccountAudits).values({
      handle: 'audited_ai',
      category: 'ai_slop',
      note: '人工审计确认的 AI 回复机器人账号',
      active: 1,
      createdAt: nowSec,
      updatedAt: nowSec,
    });

    const board = await computeProfileLeaderboard(env, NOW);
    expect(board.creators.map((c) => c.handle)).toEqual(['good_one']);
  });

  it('caches snapshots in meta, honors ETag 304, and refreshes after TTL', async () => {
    await seedCreator(
      { handle: 'carol', display_name: 'Carol', followers: 8_000, following_count: 200 },
      makePosts('carol', 12, { views: () => 18_000, seqBase: 600 }),
    );

    const first = await worker.fetch(
      new Request('https://api.example.com/v1/profile-leaderboard'),
      env,
    );
    expect(first.status).toBe(200);
    expect(first.headers.get('cache-control')).toContain('s-maxage=1800');
    const etag = first.headers.get('etag');
    expect(etag).toMatch(/^"profile-lb-\d+"$/);
    const body = await first.json<{ creators: Array<{ handle: string }> }>();
    expect(body.creators.map((c) => c.handle)).toEqual(['carol']);

    // 命中 ETag 返回 304
    const notModified = await worker.fetch(
      new Request('https://api.example.com/v1/profile-leaderboard', {
        headers: { 'if-none-match': etag! },
      }),
      env,
    );
    expect(notModified.status).toBe(304);

    // 存入 meta 后，TTL 内直接返回缓存；调用 refreshProfileLeaderboard 或过期后重算
    const [stored] = await getDb(env).select().from(meta).where(eq(meta.key, LEADERBOARD_KEY));
    expect(stored).toBeDefined();
    const cached = await getProfileLeaderboard(env, NOW + 60_000);
    expect(cached.creators.map((c) => c.handle)).toEqual(['carol']);

    const refreshed = await refreshProfileLeaderboard(env, NOW + LEADERBOARD_TTL_MS + 10_000);
    expect(refreshed.generated_at).toBe(NOW + LEADERBOARD_TTL_MS + 10_000);
  });
});
