/**
 * Shared Playwright MV3 extension harness, realistic storage fixture factory,
 * layout/contrast/token assertions, and consistent screenshot helpers.
 */
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

export const EXTENSION_OUTPUT_DIR = resolve('apps/extension/.output/chrome-mv3');

/** Neutral 1×1 PNG for offline twimg avatar/media route stubs. */
export const TINY_NEUTRAL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

export function parseCliArgs(argv = process.argv.slice(2)) {
  let screenshotsDir = null;
  let only = null;
  let skipBrandCheck = false;
  let noSmoke = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--screenshots-dir' && argv[i + 1]) {
      screenshotsDir = resolve(argv[i + 1]);
      i += 1;
    } else if (arg?.startsWith('--screenshots-dir=')) {
      screenshotsDir = resolve(arg.slice('--screenshots-dir='.length));
    } else if (arg === '--only' && argv[i + 1]) {
      only = argv[i + 1]
        .split(',')
        .map((part) => part.trim().toLowerCase())
        .filter(Boolean);
      i += 1;
    } else if (arg?.startsWith('--only=')) {
      only = arg
        .slice('--only='.length)
        .split(',')
        .map((part) => part.trim().toLowerCase())
        .filter(Boolean);
    } else if (arg === '--skip-brand-check') {
      skipBrandCheck = true;
    } else if (arg === '--no-smoke') {
      noSmoke = true;
    }
  }

  if (screenshotsDir) {
    mkdirSync(screenshotsDir, { recursive: true });
  }

  return { screenshotsDir, only, skipBrandCheck, noSmoke };
}

/**
 * Launch real Chromium with the built Chrome MV3 extension loaded and external networking blocked.
 */
export async function launchExtensionContext({ sourceDir = EXTENSION_OUTPUT_DIR } = {}) {
  const manifest = JSON.parse(readFileSync(join(sourceDir, 'manifest.json'), 'utf8'));
  const temp = mkdtempSync(join(tmpdir(), 'feedsieve-e2e-mv3-'));
  const extensionDir = join(temp, 'extension');
  cpSync(sourceDir, extensionDir, { recursive: true });

  const context = await chromium.launchPersistentContext(join(temp, 'profile'), {
    channel: 'chromium',
    headless: true,
    proxy: { server: 'http://127.0.0.1:9' },
    args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
  });

  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const extensionId = new URL(worker.url()).host;
  await context.setOffline(true);

  await context.route('https://pbs.twimg.com/**', (route) =>
    route.fulfill({
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: TINY_NEUTRAL_PNG,
    }),
  );
  await context.route('https://abs.twimg.com/**', (route) =>
    route.fulfill({
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: TINY_NEUTRAL_PNG,
    }),
  );
  await context.route('https://abs-0.twimg.com/**', (route) =>
    route.fulfill({
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: TINY_NEUTRAL_PNG,
    }),
  );

  async function cleanup() {
    await context.close();
    rmSync(temp, { recursive: true, force: true });
  }

  return { context, worker, extensionId, manifest, extensionDir, cleanup };
}

/** Attach strict error/warning collectors to a Playwright page. */
export function attachErrorCollectors(page, label = 'page') {
  const consoleErrors = [];
  const pageErrors = [];
  const modulePreloadWarnings = [];
  const otherWarnings = [];

  page.on('console', (msg) => {
    const type = msg.type();
    const text = msg.text();
    const entry = { label, text, url: page.url() };
    if (type === 'error') {
      consoleErrors.push(entry);
    } else if (type === 'warning') {
      if (
        text.includes('modulepreload') ||
        text.includes('preloaded using link preload') ||
        text.includes('cross-world extension resource mismatch')
      ) {
        modulePreloadWarnings.push(entry);
      } else {
        otherWarnings.push(entry);
      }
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push({ label, text: err.message, url: page.url() });
  });

  return {
    consoleErrors,
    pageErrors,
    modulePreloadWarnings,
    otherWarnings,
    reset() {
      consoleErrors.length = 0;
      pageErrors.length = 0;
      modulePreloadWarnings.length = 0;
      otherWarnings.length = 0;
    },
  };
}

/** Build a rich, realistic chrome.storage.local + session fixture covering all extension features. */
export function buildRealisticStorageFixture(nowMs = Date.now(), options = {}) {
  const nowSec = Math.floor(nowMs / 1000);
  const dayMs = 24 * 60 * 60 * 1000;
  const today = new Date(nowMs).toISOString().slice(0, 10);

  const dayStart = new Date(nowMs);
  dayStart.setHours(0, 0, 0, 0);
  const slotAt = (offsetDays, hour, minute) => {
    const d = new Date(dayStart);
    d.setDate(d.getDate() + offsetDays);
    d.setHours(hour, minute, 0, 0);
    return d.getTime();
  };

  // Profile posts for 365-day heatmap & leaderboard
  const profilePosts = {};
  for (let i = 0; i < 36; i += 1) {
    const postId = `21158385954667${String(72000 + i)}`;
    const views = i === 0 ? 182_000 : 12_000 + ((i * 7919) % 14_000);
    profilePosts[postId] = {
      postId,
      createdAt: nowMs - (i * 0.9 + 1) * dayMs,
      views,
      likes: Math.round(views / 85),
      retweets: Math.round(views / 850),
      replies: Math.round(views / 1400),
      bookmarks: Math.round(views / 360),
      kind: i === 2 ? 'quote' : i === 5 ? 'reply' : 'original',
      media: i % 3 === 0 ? 'photo' : i % 5 === 0 ? 'video' : 'none',
      snippet: `第 ${i + 1} 条：关于浏览器扩展工程化与 Tone UI 体系的实践笔记。`,
      firstSeenAt: nowMs - dayMs,
      updatedAt: nowMs,
    };
  }

  const snapshotBody = JSON.stringify({
    schema_version: 2,
    snapshot_version: '2026.12.18.1',
    generated_at: new Date(nowMs - 15 * 60_000).toISOString(),
    entries: Array.from({ length: 18 }, (_, idx) => ({
      handle: `spam_e2e_${String(idx).padStart(2, '0')}`,
      x_user_id: null,
      category: idx % 2 === 0 ? 'copy_paste' : 'adult_gray_traffic',
      sources: idx % 5 === 0 ? ['maintainer'] : ['community'],
      community_score: idx % 5 === 0 ? 0 : 0.6,
      report_count: idx % 5 === 0 ? 0 : 4 + (idx % 5),
      rescue_count: 0,
      net_votes: idx % 5 === 0 ? 0 : 4 + (idx % 5),
      first_seen_at: '2026-10-01T00:00:00Z',
      updated_at: '2026-12-15T00:00:00Z',
      evidence_post_ids: [],
    })),
    whitelist: [
      {
        handle: 'goodactor',
        x_user_id: null,
        note: '科普博主，核验为正常账号',
        added_at: '2026-11-01T00:00:00.000Z',
      },
    ],
  });

  const studioDailyStart = nowMs - 43 * dayMs;
  const studioDaily = Array.from({ length: 44 }, (_, i) => ({
    date: new Date(studioDailyStart + i * dayMs).toISOString().slice(0, 10),
    impressions: 24_000 + (i % 7) * 3_500,
    verifiedImpressions: 8_500 + (i % 5) * 1_200,
    homeLinger: 0,
    likes: 110 + i * 2,
    replies: 22,
    retweets: 14,
    quotes: 5,
    bookmarks: 40,
    shares: 12,
    profileVisits: 65,
    follows: 16,
    unfollows: 2,
    postsCreated: 2,
    repliesCreated: 3,
    quotesCreated: 1,
    notInterested: 0,
    mutes: 0,
    videoViews: 480,
    mediaViews: 1_100,
  }));

  const local = {
    uiLanguage: 'zh',
    installationId: 'e2e-installation-id',
    moduleSettingsV1: {
      hot: true,
      profile: true,
      studio: true,
      write: true,
      filter: true,
      ai: true,
    },
    communitySettings: {
      enabled: true,
      strength: 'standard',
      autoContribute: false,
    },
    communitySnapshotV2: {
      snapshot_version: '2026.12.18.1',
      body: snapshotBody,
      synced_at: nowMs - 15 * 60_000,
    },
    dailyStats: {
      days: {
        [today]: {
          detected: 19,
          blocked: 12,
          unblocked: 1,
          byCategory: {
            copy_paste: 5,
            adult_gray_traffic: 4,
            scam_phishing: 2,
            bot_spam: 1,
          },
        },
      },
    },
    blockedAccounts: [
      { handle: 'spam_archive88', xUserId: '1001', blockedAt: nowMs - 18 * 60_000 },
      { handle: 'copyfarm_daily', xUserId: '1002', blockedAt: nowMs - 2 * 3600_000 },
      { handle: 'bonus_click520', xUserId: '1003', blockedAt: nowMs - dayMs },
    ],
    allowlist: [
      {
        handle: 'real_creator',
        addedAt: nowMs - 36 * 60_000,
        detectionSource: 'heuristic',
        ruleId: 'default-name-digits',
        detectionReason: '默认名称与随机数字',
      },
      {
        handle: 'design_notes88',
        addedAt: nowMs - 4 * 3600_000,
        detectionSource: 'fingerprint',
        ruleId: 'local-repeat',
        detectionReason: '重复模板',
      },
    ],
    followingAllowlistV1: Array.from({ length: 12 }, (_, idx) => ({
      handle: `followed_${idx}`,
      protectedAt: nowMs - 10 * 60_000,
      source: 'full-sync',
    })),
    followingAllowlistSyncStateV1: {
      status: 'complete',
      collected: 12,
      updatedAt: nowMs - 10 * 60_000,
    },
    profileLine: true,
    profileIndexV1: ['demo_creator'],
    'profileV1:demo_creator': {
      account: {
        handle: 'demo_creator',
        displayName: '示例博主',
        avatarUrl: 'https://pbs.twimg.com/profile_images/1/demo_normal.jpg',
        verified: true,
        followers: 32_400,
        followingCount: 410,
        tweets: 3_200,
        createdAt: nowMs - 4 * 365 * dayMs,
      },
      posts: profilePosts,
      firstVisitAt: nowMs - 9 * dayMs,
      lastVisitAt: nowMs,
    },
    accountNotesV1: {
      demo_creator: {
        handle: 'demo_creator',
        alias: '技术博主·Demo',
        tags: [{ name: '前端', color: 'blue' }],
        source: '时间线发现',
        note: '写过很扎实的性能文章',
        updatedAt: nowMs - 3600_000,
      },
    },
    creatorStudioIndexV1: {
      lastHandle: 'self_reader',
      handles: ['self_reader'],
      updatedAt: nowMs,
    },
    'creatorStudioV1:self_reader': {
      handle: 'self_reader',
      updatedAt: nowMs,
      overviewUpdatedAt: nowMs,
      contentUpdatedAt: nowMs,
      rewardsUpdatedAt: nowMs,
      followers: { total: 14_200, verified: 3_100, active: 2_800 },
      daily: studioDaily,
      contentItems: [
        {
          postId: '2130300000000000020',
          createdAt: nowMs - 2 * dayMs,
          text: 'Tone UI 在 Chrome MV3 扩展里的落地实践总结',
          isReply: false,
          isArticle: false,
          media: 'photo',
          hasUrl: false,
          metrics: {
            impressions: 48_000,
            likes: 420,
            engagements: 980,
            bookmarks: 210,
            shares: 45,
            follows: 62,
            replies: 34,
            retweets: 52,
            profileVisits: 340,
            detailExpands: 610,
            urlClicks: 0,
            hashtagClicks: 0,
            permalinkClicks: 0,
            mediaViews: 1200,
            videoViews: 0,
          },
        },
        {
          postId: '2130300000000000021',
          createdAt: nowMs - 4 * dayMs,
          text: '分享一套离线可复现的 Playwright MV3 扩展测试架构',
          isReply: false,
          isArticle: true,
          media: 'none',
          hasUrl: true,
          metrics: {
            impressions: 29_500,
            likes: 260,
            engagements: 540,
            bookmarks: 165,
            shares: 30,
            follows: 38,
            replies: 19,
            retweets: 28,
            profileVisits: 190,
            detailExpands: 420,
            urlClicks: 88,
            hashtagClicks: 0,
            permalinkClicks: 12,
            mediaViews: 0,
            videoViews: 0,
          },
        },
      ],
      videoDaily: [],
      videoList: [],
      rewards: {
        enrolled: true,
        payouts: [
          {
            periodStart: '2026-11-01',
            periodEnd: '2026-11-15',
            amountUsd: 128.5,
          },
          {
            periodStart: '2026-11-16',
            periodEnd: '2026-11-30',
            amountUsd: 164.2,
          },
        ],
      },
    },
    studioSettingsV1: {
      homeSidebarCard: true,
      pageEnhancements: true,
    },
    studioGuideStateV1: {
      status: options.studioGuideStatus ?? 'idle',
      startedAt: nowMs - 60_000,
    },
    composeScheduleV1: {
      composeHelper: true,
      articleHelper: true,
      windows: [
        { id: 'w1', days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '10:00', perHour: 1 },
        { id: 'w2', days: [0, 1, 2, 3, 4, 5, 6], start: '12:00', end: '13:00', perHour: 1 },
        { id: 'w3', days: [0, 1, 2, 3, 4, 5, 6], start: '18:00', end: '19:00', perHour: 1 },
        { id: 'w4', days: [0, 1, 2, 3, 4, 5, 6], start: '21:00', end: '22:00', perHour: 1 },
      ],
      minGapMinutes: 15,
      leadMinutes: 0,
      randomize: false,
      horizonDays: 14,
    },
    scheduleSetupV1: options.scheduleSetupDone ?? true,
    scheduledPostsV1: {
      account: 'self_reader',
      syncedAt: nowMs - 2 * 60_000,
      posts: [
        {
          id: 'e2e-sched-1',
          executeAt: slotAt(1, 9, 15),
          text: '把自动化验证脚本拆成独立模块后，定位回归快了很多。',
          media: 1,
        },
        {
          id: 'e2e-sched-2',
          executeAt: slotAt(1, 18, 30),
          text: '明晚分享一次浏览器扩展深浅色对比度审计清单。',
          media: 0,
        },
      ],
    },
    aiCheckSettingsV1: { mode: 'fold', scope: 'all', markFollowing: false },
    aiChecksV1: {
      ai_bot: {
        handle: 'ai_bot',
        verdict: 'ai',
        score: 0.94,
        replyCount: 15,
        judgedAt: nowSec,
        expiresAt: nowSec + 86400,
        comment: '句式高度同质，间隔极其机械',
      },
      human_dev: {
        handle: 'human_dev',
        verdict: 'human',
        score: 0.12,
        replyCount: 18,
        judgedAt: nowSec,
        expiresAt: nowSec + 86400,
        comment: '表达自然，互动上下文连贯',
      },
    },
    searchAssist: true,
    searchAssistSidebarChannels: true,
    savedSearchesV1: {
      v: 1,
      channels: [
        {
          id: 'ch_ai_e2e',
          name: 'AI 前沿',
          color: 'blue',
          query: {
            allWords: 'AI Agent',
            exactPhrase: '',
            anyWords: '',
            noneWords: '',
            hashtags: '',
            language: 'zh',
            to: '',
            mention: '',
            timeRange: '7d',
            since: '',
            until: '',
            minReplies: '',
            minRetweets: '',
            minLikes: '100',
            content: 'any',
            replies: 'exclude',
            excludeRetweets: false,
            verifiedOnly: false,
            followsOnly: false,
            near: '',
            within: '',
            unit: 'km',
            sort: 'top',
            raw: '',
            from: '',
          },
          createdAt: nowMs - dayMs,
          updatedAt: nowMs - dayMs,
        },
      ],
    },
    shareSettingsV1: {
      nativeLinkClean: 'strip',
      previewProvider: 'fixupx',
    },
    uiSettingsV1: {
      v: 2,
      cleanUi: true,
      hideForYou: false,
      hideTrends: false,
      hideWhoToFollow: false,
      hidePromoted: false,
      hidePromoteButton: false,
      hideGrok: false,
      dimPremiumReplies: true,
      systemFont: true,
      hideMetrics: false,
    },
  };

  return { local };
}

export async function seedStorage(worker, localData, sessionData = null) {
  await worker.evaluate(
    async ({ local, session }) => {
      await globalThis.chrome.storage.local.clear();
      await globalThis.chrome.storage.local.set(local);
      if (session && globalThis.chrome.storage.session) {
        await globalThis.chrome.storage.session.clear();
        await globalThis.chrome.storage.session.set(session);
      }
    },
    { local: localData, session: sessionData },
  );
}

/** Assert zero horizontal overflow on document and .popup-content. */
export async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => {
    const doc = globalThis.document;
    const win = globalThis.window;
    const content = doc.querySelector('.popup-content');
    return {
      docOverflowX: doc.documentElement.scrollWidth - win.innerWidth,
      contentOverflowX: content ? content.scrollWidth - content.clientWidth : 0,
    };
  });
  assert(
    metrics.docOverflowX <= 1,
    `[${label}] Horizontal document overflow detected: ${metrics.docOverflowX}px`,
  );
  assert(
    metrics.contentOverflowX <= 1,
    `[${label}] Horizontal .popup-content overflow detected: ${metrics.contentOverflowX}px`,
  );
}

/** Assert no visible interactive element extends beyond the viewport width. */
export async function assertNoClippedInteractive(page, viewportWidth, label) {
  const clipped = await page.evaluate((vw) => {
    const doc = globalThis.document;
    const getStyle = globalThis.getComputedStyle;
    const out = [];
    const selector =
      'button, a, input, select, textarea, h1, h2, h3, [role="tab"], [role="switch"]';
    for (const el of doc.querySelectorAll(selector)) {
      const style = getStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      let inHScroll = false;
      let p = el.parentElement;
      while (p) {
        const ps = getStyle(p);
        if (
          (ps.overflowX === 'auto' || ps.overflowX === 'scroll') &&
          p.scrollWidth > p.clientWidth + 1
        ) {
          inHScroll = true;
          break;
        }
        p = p.parentElement;
      }
      if (inHScroll) continue;
      if (rect.right > vw + 2 || rect.left < -2) {
        out.push({
          tag: el.tagName.toLowerCase(),
          text: (el.textContent || '').trim().slice(0, 32),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
        });
      }
    }
    return out;
  }, viewportWidth);
  assert.equal(
    clipped.length,
    0,
    `[${label}] Clipped elements outside [0, ${viewportWidth}]: ${JSON.stringify(clipped.slice(0, 5))}`,
  );
}

/** Assert two visible elements do not geometrically intersect. */
export async function assertNoElementOverlap(page, selA, selB, label) {
  const result = await page.evaluate(
    ({ a, b }) => {
      const doc = globalThis.document;
      const getStyle = globalThis.getComputedStyle;
      const visibleRects = (sel) =>
        [...doc.querySelectorAll(sel)]
          .filter((el) => {
            const s = getStyle(el);
            return s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0';
          })
          .map((el) => {
            const r = el.getBoundingClientRect();
            return {
              top: r.top,
              bottom: r.bottom,
              left: r.left,
              right: r.right,
              width: r.width,
              height: r.height,
            };
          })
          .filter((r) => r.width > 0 && r.height > 0);

      const rectsA = visibleRects(a);
      const rectsB = visibleRects(b);
      for (const ra of rectsA) {
        for (const rb of rectsB) {
          const xOverlap = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
          const yOverlap = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
          if (xOverlap > 1 && yOverlap > 1) {
            return { overlapped: true, ra, rb, xOverlap, yOverlap };
          }
        }
      }
      return { overlapped: false };
    },
    { a: selA, b: selB },
  );
  assert.equal(
    result.overlapped,
    false,
    `[${label}] Overlap detected between "${selA}" and "${selB}": ${JSON.stringify(result)}`,
  );
}

/** Assert no visible leaf text violates the 12px minimum font floor. */
export async function assertNoMinFontViolation(page, label, minPx = 12) {
  const violations = await page.evaluate((minSize) => {
    const doc = globalThis.document;
    const getStyle = globalThis.getComputedStyle;
    const bad = [];
    for (const el of doc.querySelectorAll('span, p, div, button, a, label, li, th, td')) {
      if (el.children.length > 0) continue;
      const txt = (el.textContent || '').trim();
      if (!txt) continue;
      const style = getStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const fs = Number.parseFloat(style.fontSize);
      if (fs > 0 && fs < minSize - 0.1) {
        bad.push({
          text: txt.slice(0, 24),
          fontSize: fs,
          cls: (typeof el.className === 'string' ? el.className : '').slice(0, 32),
        });
      }
    }
    return bad;
  }, minPx);
  assert.equal(
    violations.length,
    0,
    `[${label}] Sub-${minPx}px font violations: ${JSON.stringify(violations.slice(0, 5))}`,
  );
}

/** Assert Radix Sand + Cobalt (#1856ce derived) Tone UI tokens are loaded and active. */
export async function assertToneBrandTokens(page, expectedMode, label) {
  const tokens = await page.evaluate(() => {
    const doc = globalThis.document;
    const rootStyle = globalThis.getComputedStyle(doc.documentElement);
    const bodyStyle = globalThis.getComputedStyle(doc.body);
    return {
      toneMode: doc.documentElement.dataset.toneMode ?? null,
      toneBg: rootStyle.getPropertyValue('--tone-bg').trim().toLowerCase(),
      toneAccent: rootStyle.getPropertyValue('--tone-accent').trim().toLowerCase(),
      toneInkOnAccent: rootStyle.getPropertyValue('--tone-ink-on-accent').trim().toLowerCase(),
      bodyBg: bodyStyle.backgroundColor,
    };
  });

  assert.equal(tokens.toneMode, expectedMode, `[${label}] Expected data-tone-mode=${expectedMode}`);
  if (expectedMode === 'light') {
    assert(
      tokens.toneBg === '#f7f7f5' || tokens.bodyBg === 'rgb(247, 247, 245)',
      `[${label}] Expected Light Radix Sand ground #f7f7f5, got ${JSON.stringify(tokens)}`,
    );
    assert(
      tokens.toneAccent === '#2159c5' || tokens.toneAccent === '#1856ce',
      `[${label}] Expected Light Cobalt accent #2159c5, got ${JSON.stringify(tokens)}`,
    );
  } else {
    assert(
      tokens.toneBg === '#111110' || tokens.bodyBg === 'rgb(17, 17, 16)',
      `[${label}] Expected Dark Radix Sand ground #111110, got ${JSON.stringify(tokens)}`,
    );
    assert(
      tokens.toneAccent === '#6596f1',
      `[${label}] Expected Dark Cobalt accent #6596f1, got ${JSON.stringify(tokens)}`,
    );
  }
}

export function assertZeroConsoleErrors(
  collector,
  label,
  { allowOfflineNetworkErrors = false } = {},
) {
  assert.equal(
    collector.pageErrors.length,
    0,
    `[${label}] Uncaught pageerror(s): ${JSON.stringify(collector.pageErrors)}`,
  );
  const filtered = allowOfflineNetworkErrors
    ? collector.consoleErrors.filter((e) => !e.text.includes('ERR_INTERNET_DISCONNECTED'))
    : collector.consoleErrors;
  assert.equal(
    filtered.length,
    0,
    `[${label}] Unexpected console.error(s): ${JSON.stringify(filtered)}`,
  );
}

export function assertNoModulePreloadWarnings(collector, label) {
  assert.equal(
    collector.modulePreloadWarnings.length,
    0,
    `[${label}] MV3 modulepreload warnings detected: ${JSON.stringify(collector.modulePreloadWarnings.slice(0, 4))}`,
  );
}

function parseRgb(str) {
  const match = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/.exec(
    str || '',
  );
  if (!match) return null;
  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
    a: match[4] === undefined ? 1 : Number(match[4]),
  };
}

function luminanceChannel(v) {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance({ r, g, b }) {
  return 0.2126 * luminanceChannel(r) + 0.7152 * luminanceChannel(g) + 0.0722 * luminanceChannel(b);
}

function compositeOver(fg, bg) {
  const a = fg.a ?? 1;
  return {
    r: Math.round(fg.r * a + bg.r * (1 - a)),
    g: Math.round(fg.g * a + bg.g * (1 - a)),
    b: Math.round(fg.b * a + bg.b * (1 - a)),
    a: 1,
  };
}

/** Verify WCAG contrast ratio between computed foreground and background colors. */
export function assertReadableContrast(fgStr, bgStr, minRatio, label, backdropHex = '#ffffff') {
  const fg = parseRgb(fgStr);
  const bg = parseRgb(bgStr);
  assert(fg && bg, `[${label}] Unable to parse rgb colors: fg=${fgStr}, bg=${bgStr}`);
  const hex = backdropHex.replace('#', '');
  const base = {
    r: Number.parseInt(hex.slice(0, 2), 16),
    g: Number.parseInt(hex.slice(2, 4), 16),
    b: Number.parseInt(hex.slice(4, 6), 16),
    a: 1,
  };
  const resolvedBg = bg.a < 1 ? compositeOver(bg, base) : bg;
  const resolvedFg = fg.a < 1 ? compositeOver(fg, resolvedBg) : fg;
  const l1 = relativeLuminance(resolvedFg);
  const l2 = relativeLuminance(resolvedBg);
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  assert(
    ratio >= minRatio,
    `[${label}] Contrast ratio ${ratio.toFixed(2)}:1 < ${minRatio}:1 (fg=${fgStr}, bg=${bgStr})`,
  );
  return ratio;
}

export async function captureScreenshot(page, screenshotsDir, filename) {
  if (!screenshotsDir) return null;
  const out = join(screenshotsDir, filename);
  await page.screenshot({ path: out, fullPage: false });
  return out;
}
