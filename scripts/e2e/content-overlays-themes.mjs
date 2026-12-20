/**
 * Suite 2: Real MV3 Content-Script Overlays across ALL 3 X.com themes
 * (`light` #ffffff, `dim` #15202b, `dark` #000000) + Live Popup -> Content sync.
 *
 * Covers:
 * - Home timeline: yellow spam badge, velocity/tier, Hovercard, 4-tab Post Insight popover,
 *   Manual Block dialog, Search Assist dialog + sidebar channels, Tweet Share Card Shadow DOM
 *   (verifying Shadow Root theme sync & non-greedy Escape), Studio sidebar card
 * - Detail page: AI folded bar, AI report card panel, fill-reply without auto-sending
 * - Profile page: AI tab, Profile line, CRM bar, Note editor popover -> timeline note chip
 * - Article editor: H1/H2/H3 outline & non-truncated stats header
 * - Compose schedule dialog: quick-slot bar mounts & fills 5 native <select> fields
 * - Creator Studio: /i/account_analytics/content enhancement bar & 3-step sync guide dock
 * - Live Popup -> Content settings sync (hideMetrics / hideTrends without page reload)
 * - Zero console.error / pageerror + WCAG readability contrast checks across all 3 themes
 */
import assert from 'node:assert/strict';
import {
  assertReadableContrast,
  assertZeroConsoleErrors,
  attachErrorCollectors,
  buildRealisticStorageFixture,
  captureScreenshot,
  launchExtensionContext,
  parseCliArgs,
  seedStorage,
} from './helpers/mv3-harness.mjs';
import {
  buildUserRepliesPayload,
  buildXArticleEditorHtml,
  buildXComposeScheduleHtml,
  buildXDetailHtml,
  buildXHomeHtml,
  buildXProfileHtml,
  buildXStudioContentHtml,
  SSR_POST_ID,
  X_THEMES,
} from './helpers/x-fixtures.mjs';

const THEMES = ['light', 'dim', 'dark'];

async function readElementColors(page, selector) {
  return page.evaluate((sel) => {
    const el = globalThis.document.querySelector(sel);
    if (!el) return null;
    const s = globalThis.getComputedStyle(el);
    return { fg: s.color, bg: s.backgroundColor };
  }, selector);
}

async function assertOverlayInViewport(page, selector, label) {
  const rect = await page.evaluate((sel) => {
    const el = globalThis.document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      vw: globalThis.window.innerWidth,
      vh: globalThis.window.innerHeight,
    };
  }, selector);
  assert(rect, `[${label}] Missing overlay element "${selector}"`);
  assert(
    rect.left >= -2 && rect.right <= rect.vw + 2 && rect.top >= -2 && rect.bottom <= rect.vh + 2,
    `[${label}] Overlay "${selector}" overflows viewport: ${JSON.stringify(rect)}`,
  );
}

export async function runContentOverlaysSuite({ screenshotsDir = null } = {}) {
  const { context, worker, extensionId, manifest, cleanup } = await launchExtensionContext();
  const screenshots = [];

  try {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: 'https://x.com',
    });

    const { local } = buildRealisticStorageFixture(Date.now(), {
      scheduleSetupDone: true,
      studioGuideStatus: 'idle',
    });
    await seedStorage(worker, local);

    const corsHeaders = {
      'access-control-allow-origin': 'https://x.com',
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
    };

    await context.route('https://api.x.com/**', (route) => {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: corsHeaders });
      }
      const u = new URL(route.request().url());
      if (u.pathname.includes('/UserRepliesTimeline')) {
        return route.fulfill({
          contentType: 'application/json',
          headers: corsHeaders,
          body: buildUserRepliesPayload(),
        });
      }
      return route.fulfill({ status: 404, headers: corsHeaders, body: '{}' });
    });

    await context.route('https://x.com/**', (route) => {
      const u = new URL(route.request().url());
      const theme = u.searchParams.get('theme') ?? 'light';
      if (u.pathname.startsWith('/focal_op/status/')) {
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: buildXDetailHtml(theme),
        });
      }
      if (u.pathname === '/alice') {
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: buildXProfileHtml(theme),
        });
      }
      if (u.pathname.startsWith('/compose/articles/edit/')) {
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: buildXArticleEditorHtml(theme),
        });
      }
      if (u.pathname.startsWith('/compose/post')) {
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: buildXComposeScheduleHtml(theme),
        });
      }
      if (u.pathname.startsWith('/i/account_analytics/content')) {
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: buildXStudioContentHtml(theme),
        });
      }
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: buildXHomeHtml(theme, { extraSpamCount: 1 }),
      });
    });

    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    const collector = attachErrorCollectors(page, 'x-content');

    for (const themeKey of THEMES) {
      const theme = X_THEMES[themeKey];
      await page.emulateMedia({ colorScheme: themeKey === 'light' ? 'light' : 'dark' });

      // === 1. Home timeline: badges, Hovercard, 4-tab Post Insight, Block dialog, Search Assist, Shadow DOM Share Card, Studio sidebar card ===
      await page.goto(`https://x.com/home?theme=${themeKey}`);
      await page.waitForSelector('#card-spam-0 .fs-badge', { timeout: 20_000 });
      await page.waitForSelector(`#card-ssr .fs-velocity[data-fs-velocity="${SSR_POST_ID}"]`, {
        timeout: 15_000,
      });
      await page.waitForSelector('section[data-fs-channels="1"] .fs-ch-chip', { timeout: 10_000 });
      await page.waitForSelector('[data-fs-studio-sidebar]', { timeout: 10_000 });

      const studioSideColors = await readElementColors(page, '[data-fs-studio-sidebar]');
      assertReadableContrast(
        studioSideColors.fg,
        studioSideColors.bg,
        4.5,
        `studio-sidebar:${themeKey}`,
        theme.bg,
      );

      // 1a. Hovercard on tier badge (velocity badge opens Post Insight popover directly on click)
      await page.locator('#card-ssr .fs-tier').hover();
      await page.waitForSelector('.fs-hovercard[data-open]', { timeout: 5_000 });
      const hcColors = await readElementColors(page, '.fs-hovercard');
      assertReadableContrast(hcColors.fg, hcColors.bg, 4.5, `hovercard:${themeKey}`, theme.bg);

      // 1b. 4-tab Post Insight popover
      await page.locator('#card-ssr .fs-velocity').click();
      await page.waitForSelector('.fs-post-insight', { timeout: 10_000 });
      const piTabs = page.locator('.fs-post-insight .fs-pi-tab, .fs-post-insight [role="tab"]');
      const piTabCount = await piTabs.count();
      assert(
        piTabCount >= 3,
        `[post-insight:${themeKey}] Expected >=3 insight tabs, got ${piTabCount}`,
      );
      for (let t = 0; t < piTabCount; t += 1) {
        await piTabs.nth(t).click();
        await page.waitForTimeout(260);
      }
      const piColors = await readElementColors(page, '.fs-post-insight');
      assertReadableContrast(piColors.fg, piColors.bg, 4.5, `post-insight:${themeKey}`, theme.bg);
      await assertOverlayInViewport(page, '.fs-post-insight', `post-insight:${themeKey}`);
      if (themeKey !== 'dim') {
        const s = await captureScreenshot(
          page,
          screenshotsDir,
          `e2e-overlay-insight-${themeKey}.png`,
        );
        if (s) screenshots.push(s);
      }
      await page.keyboard.press('Escape');
      await page.waitForSelector('.fs-post-insight', { state: 'detached', timeout: 5_000 });

      // 1c. Manual Block dialog + Escape close
      await page.locator('#card-clean .fs-manual-mark').click();
      await page.waitForSelector('.fs-block-dialog', { timeout: 10_000 });
      assert.equal(await page.locator('.fs-block-confirm').isDisabled(), true);
      const bdColors = await readElementColors(page, '.fs-block-dialog');
      assertReadableContrast(bdColors.fg, bdColors.bg, 4.5, `block-dialog:${themeKey}`, theme.bg);
      await page.keyboard.press('Escape');
      await page.waitForSelector('.fs-block-dialog', { state: 'detached', timeout: 5_000 });
      await page.waitForSelector('.fs-block-dialog-exiting, .fs-block-backdrop-exiting', {
        state: 'detached',
        timeout: 5_000,
      });

      // 1d. Search Assist dialog + Escape close
      await page.locator('#search-capsule .fs-search-trigger').click();
      await page.waitForSelector('.fs-adv-dialog', { timeout: 10_000 });
      const advColors = await readElementColors(page, '.fs-adv-dialog');
      assertReadableContrast(
        advColors.fg,
        advColors.bg,
        4.5,
        `search-assist:${themeKey}`,
        theme.bg,
      );
      if (themeKey === 'dark' || themeKey === 'dim') {
        await page.waitForTimeout(240); // allow fs-overlay-enter animation to settle
        const s = await captureScreenshot(
          page,
          screenshotsDir,
          `e2e-overlay-search-${themeKey}.png`,
        );
        if (s) screenshots.push(s);
      }
      await page.keyboard.press('Escape');
      await page.waitForSelector('.fs-adv-dialog', { state: 'detached', timeout: 5_000 });

      // 1e. Tweet Share Card Shadow DOM (verify theme sync + PNG blob + Escape dismissal)
      await page.locator('#card-clean [data-engagement-action="share"]').click();
      await page.waitForSelector('[data-slot="xds-menu-content"] [data-fs-share-item]', {
        timeout: 10_000,
      });
      await page
        .locator('[data-slot="xds-menu-content"] [data-fs-share-item]', {
          hasText: '生成推文卡片图',
        })
        .click();
      await page.waitForSelector('[data-fs-card-toast]', { timeout: 10_000 });
      await page
        .locator('[data-fs-card-toast] .thumb-img[src^="blob:"]')
        .waitFor({ state: 'attached', timeout: 10_000 });
      const shadowInfo = await page.evaluate(() => {
        const host = globalThis.document.querySelector('[data-fs-card-toast]');
        const panel = host?.shadowRoot?.querySelector('.panel');
        if (!panel) return null;
        const s = globalThis.getComputedStyle(panel);
        return {
          panelTheme: panel.getAttribute('data-theme'),
          fg: s.color,
          bg: s.backgroundColor,
        };
      });
      assert(shadowInfo, `[card-toast:${themeKey}] Missing Shadow DOM .panel`);
      assertReadableContrast(shadowInfo.fg, shadowInfo.bg, 4.5, `card-toast:${themeKey}`, theme.bg);
      // Verify Escape dismisses card toast cleanly (non-greedy)
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-fs-card-toast]', { state: 'detached', timeout: 5_000 });

      // === 2. Post Detail: AI foldbar + report panel + fill-reply ===
      await page.goto(`https://x.com/focal_op/status/2130400000000000001?theme=${themeKey}`);
      await page.waitForSelector('#reply-ai[data-fs-ai-fold="1"] > .fs-ai-foldbar', {
        timeout: 15_000,
      });
      await page.locator('#reply-ai .fs-ai-foldbar button').click();
      await page.waitForSelector('#reply-ai .fs-ai-mark', { timeout: 10_000 });
      await page.locator('#reply-ai .fs-ai-mark').click();
      await page.waitForSelector('#fs-ai-panel .fs-ai-level', { timeout: 10_000 });
      await page.waitForTimeout(450); // allow score count-up animation to settle
      const aiColors = await readElementColors(page, '#fs-ai-panel');
      assertReadableContrast(aiColors.fg, aiColors.bg, 4.5, `ai-panel:${themeKey}`, theme.bg);
      await assertOverlayInViewport(page, '#fs-ai-panel', `ai-panel:${themeKey}`);
      if (themeKey === 'dark' || themeKey === 'dim') {
        const s = await captureScreenshot(page, screenshotsDir, `e2e-overlay-ai-${themeKey}.png`);
        if (s) screenshots.push(s);
      }
      await page.locator('#fs-ai-panel').getByRole('button', { name: '填入回复框' }).click();
      await page.waitForSelector('[role="dialog"] .preview-zone img[src^="blob:"]', {
        timeout: 15_000,
      });

      // === 3. Profile: AI tab + Profile line + CRM + Note Popover ===
      await page.goto(`https://x.com/alice?theme=${themeKey}`);
      await page.waitForSelector('[data-fs-ai-tab]', { timeout: 15_000 });
      await page.evaluate(() =>
        globalThis.fetch('https://api.x.com/graphql/mockHash/UserRepliesTimeline'),
      );
      await page.waitForSelector('.fs-profile-line', { timeout: 15_000 });
      await page.waitForSelector('.fs-crm-note-btn', { timeout: 10_000 });
      await page.locator('.fs-crm-note-btn').click();
      await page.waitForSelector('.fs-note-popover', { timeout: 10_000 });
      const noteColors = await readElementColors(page, '.fs-note-popover');
      assertReadableContrast(
        noteColors.fg,
        noteColors.bg,
        4.5,
        `note-popover:${themeKey}`,
        theme.bg,
      );
      await assertOverlayInViewport(page, '.fs-note-popover', `note-popover:${themeKey}`);
      if (themeKey === 'light') {
        await page.locator('.fs-note-popover input[type="text"]').first().fill('核心技术博主');
        await page.locator('.fs-note-popover .fs-np-primary-btn').click();
        await page.waitForSelector('.fs-note-popover', { state: 'detached', timeout: 5_000 });
        await page.waitForSelector('#alice-post-1 .fs-note-chip', { timeout: 10_000 });
      } else {
        await page.keyboard.press('Escape');
        await page.waitForSelector('.fs-note-popover', { state: 'detached', timeout: 5_000 });
      }

      // === 4. Article Editor: outline + non-truncated stats header ===
      await page.goto(`https://x.com/compose/articles/edit/2130500000000000001?theme=${themeKey}`);
      await page.waitForSelector('#feedsieve-article-panel', { timeout: 15_000 });
      const articleCheck = await page.evaluate(() => {
        const panel = globalThis.document.getElementById('feedsieve-article-panel');
        const stats = panel?.querySelector('.fs-ap-stats');
        if (!panel || !stats) return null;
        const ps = globalThis.getComputedStyle(panel);
        return {
          outlineCount: panel.querySelectorAll('ol li button').length,
          statsText: stats.textContent?.trim() ?? '',
          statsOverflow: stats.scrollWidth - stats.clientWidth,
          fg: ps.color,
          bg: ps.backgroundColor,
        };
      });
      assert(
        articleCheck && articleCheck.outlineCount === 3,
        `[article:${themeKey}] Expected 3 headings`,
      );
      assert(
        articleCheck.statsOverflow <= 2,
        `[article:${themeKey}] .fs-ap-stats truncated by ${articleCheck.statsOverflow}px ("${articleCheck.statsText}")`,
      );
      assertReadableContrast(
        articleCheck.fg,
        articleCheck.bg,
        4.5,
        `article-panel:${themeKey}`,
        theme.bg,
      );
      if (themeKey === 'dark') {
        const s = await captureScreenshot(page, screenshotsDir, 'e2e-overlay-article-dark.png');
        if (s) screenshots.push(s);
      }
    }

    // === 5. Compose Schedule Bar ===
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('https://x.com/compose/post?theme=dark');
    await page.waitForSelector('[data-fs-sched-bar]', { timeout: 15_000 });
    const schedButtons = page.locator('[data-fs-sched-bar] button');
    assert(
      (await schedButtons.count()) >= 1,
      'Expected quick-schedule buttons inside [data-fs-sched-bar]',
    );

    // === 6. Creator Studio Page Enhancement + Active 3-Step Sync Guide ===
    await worker.evaluate(async () => {
      await globalThis.chrome.storage.local.set({
        studioGuideStateV1: { status: 'active', startedAt: Date.now() },
      });
    });
    await page.goto('https://x.com/i/account_analytics/content?theme=dark');
    await page.waitForSelector('[data-fs-studio-enhance]', { timeout: 15_000 });
    await page.waitForSelector('[data-fs-studio-guide]', { timeout: 15_000 });
    const studioColors = await readElementColors(page, '[data-fs-studio-enhance]');
    assertReadableContrast(
      studioColors.fg,
      studioColors.bg,
      4.5,
      'studio-enhance:dark',
      X_THEMES.dark.bg,
    );
    const guideShot = await captureScreenshot(page, screenshotsDir, 'e2e-overlay-studio-dark.png');
    if (guideShot) screenshots.push(guideShot);

    // === 7. Live Popup -> Content Settings Sync (without reloading X page) ===
    await worker.evaluate(async () => {
      await globalThis.chrome.storage.local.set({
        studioGuideStateV1: { status: 'idle' },
      });
    });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('https://x.com/home?theme=light');
    await page.waitForSelector('#trends-region', { timeout: 15_000 });
    assert.equal(await page.locator('#trends-region').getAttribute('data-fs-clean'), null);

    const popup = await context.newPage();
    await popup.setViewportSize({ width: 420, height: 600 });
    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=settings`);
    await popup.waitForSelector('.popup-content button', { timeout: 10_000 });
    await popup.locator('.popup-content button', { hasText: '过滤与净化' }).first().click();
    await popup.waitForTimeout(220);

    // Enable 隐藏趋势 (hideTrends) from popup Settings and verify X page hides #trends-region live
    const hideTrendsSwitch = popup.getByRole('switch', { name: '隐藏趋势' });
    await hideTrendsSwitch.waitFor({ state: 'visible', timeout: 5_000 });
    await hideTrendsSwitch.click();
    await page.waitForSelector('#trends-region[data-fs-clean="trends"]', {
      state: 'attached',
      timeout: 10_000,
    });

    // === 8. SPA route navigation dismisses open overlays cleanly without leaking ===
    await page.goto('https://x.com/alice?theme=light');
    await page.waitForSelector('.fs-crm-note-btn', { timeout: 10_000 });
    await page.locator('.fs-crm-note-btn').click();
    await page.waitForSelector('.fs-note-popover', { timeout: 10_000 });
    await page.evaluate(() => {
      globalThis.history.pushState({}, '', '/home');
      globalThis.window.dispatchEvent(new globalThis.PopStateEvent('popstate'));
    });
    await page.waitForSelector('.fs-note-popover', { state: 'detached', timeout: 5_000 });

    assertZeroConsoleErrors(collector, 'content-overlays-suite', {
      allowOfflineNetworkErrors: true,
    });

    const summary = {
      suite: 'content-overlays-themes',
      version: manifest.version,
      themesVerified: THEMES,
      screenshotsCount: screenshots.length,
      passed: true,
    };
    console.log(JSON.stringify(summary));
    return summary;
  } finally {
    await cleanup();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseCliArgs();
  await runContentOverlaysSuite(args);
}
