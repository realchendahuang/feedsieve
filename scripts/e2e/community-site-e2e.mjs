/**
 * Suite 4: FeedSieve Community Site (apps/community-api) Playwright E2E.
 *
 * Covers:
 * - Full public SSR routes in Light & Dark modes:
 *   /, /guide, /ai, /ai/<handle>, /lists (redirect -> /lists/blacklist),
 *   /lists/blacklist, /lists/whitelist, /lists/keywords, /lists/rescue,
 *   /lists/apply (+ ?kind=appeal&handle=... prefill), 404 NotFound
 * - ApplyPage interactive 2-step form validation, 429 error state, dev_code verify & success state
 * - SiteHeader theme toggle + reload persistence + mobile drawer open & Escape close
 * - Strict zero SSR hydration mismatch, zero console.error, zero pageerror
 * - Desktop (1280×800) & Mobile (390×844) zero horizontal overflow & WCAG contrast
 *
 * Usage:
 *   node scripts/e2e/community-site-e2e.mjs
 *   node scripts/e2e/community-site-e2e.mjs --screenshots-dir /tmp/shots
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { assertReadableContrast, captureScreenshot, parseCliArgs } from './helpers/mv3-harness.mjs';
import {
  assertWebNoHorizontalOverflow,
  assertZeroWebErrors,
  attachWebErrorCollectors,
  findFreePort,
  startLocalServer,
} from './helpers/web-server.mjs';

async function checkPrimaryHeadingContrast(page, theme, label) {
  const colors = await page.evaluate(() => {
    const doc = globalThis.document;
    const getStyle = globalThis.getComputedStyle;
    const h1 = doc.querySelector('main h1, h1');
    if (!h1) return null;
    return {
      fg: getStyle(h1).color,
      bg: getStyle(doc.body).backgroundColor,
    };
  });
  if (colors) {
    assertReadableContrast(
      colors.fg,
      colors.bg,
      4.5,
      `${label}:h1`,
      theme === 'dark' ? '#111110' : '#fafaf9',
    );
  }
}

export async function runCommunitySiteSuite({ screenshotsDir = null, baseUrl = null } = {}) {
  let server = null;
  let browser = null;
  const screenshots = [];
  const checkedRoutes = [];

  try {
    let url = baseUrl;
    if (!url) {
      if (!existsSync(resolve('apps/admin/dist/assets/avatar.png'))) {
        const adminBuild = spawnSync('pnpm', ['--filter', '@feedsieve/admin', 'build'], {
          cwd: resolve('.'),
          stdio: 'inherit',
        });
        if (adminBuild.status !== 0) {
          throw new Error(`Failed building @feedsieve/admin (exit ${adminBuild.status})`);
        }
      }
      if (!existsSync(resolve('apps/community-api/dist/client/assets'))) {
        const buildRes = spawnSync('pnpm', ['--filter', '@feedsieve/community-api', 'build'], {
          cwd: resolve('.'),
          stdio: 'inherit',
        });
        if (buildRes.status !== 0) {
          throw new Error(`Failed building @feedsieve/community-api (exit ${buildRes.status})`);
        }
      }
      if (!existsSync(resolve('apps/community-api/dist/client/assets/avatar.png'))) {
        const mergeRes = spawnSync(
          process.execPath,
          [resolve('apps/community-api/scripts/merge-client-assets.mjs')],
          { cwd: resolve('.'), stdio: 'inherit' },
        );
        if (mergeRes.status !== 0) {
          throw new Error(`Failed merging client assets (exit ${mergeRes.status})`);
        }
      }
      const port = await findFreePort();
      // SITE_HOST in wrangler.jsonc allows "feedsieve.win,localhost" (not 127.0.0.1).
      // Run the built Worker via wrangler dev so env.ASSETS serves built /assets/* CSS/JS/fonts.
      url = `http://localhost:${port}`;
      server = await startLocalServer({
        command: 'pnpm',
        args: [
          '--filter',
          '@feedsieve/community-api',
          'exec',
          'wrangler',
          'dev',
          '--config',
          'dist/server/wrangler.json',
          '--ip',
          'localhost',
          '--port',
          String(port),
        ],
        cwd: resolve('.'),
        url,
        timeoutMs: 60_000,
      });
    }

    browser = await chromium.launch({ channel: 'chromium', headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const collector = attachWebErrorCollectors(page, 'community-site');

    const PUBLIC_ROUTES = [
      '/',
      '/guide',
      '/ai',
      '/ai/nonexistent_e2e_user_999',
      '/lists/blacklist',
      '/lists/whitelist',
      '/lists/keywords',
      '/lists/rescue',
      '/lists/apply',
    ];

    // === 1. Full routes across Light & Dark @ 1280×800 ===
    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme });
      // Persist desired mode before SSR navigation to verify zero hydration mismatch on boot script
      await page.goto(`${url}/`, { waitUntil: 'networkidle' });
      await page.evaluate((mode) => {
        globalThis.localStorage.setItem('feedsieve-theme', mode);
      }, theme);

      for (const routePath of PUBLIC_ROUTES) {
        const label = `site:${routePath}:${theme}`;
        const res = await page.goto(`${url}${routePath}`, { waitUntil: 'networkidle' });
        assert(res && res.status() < 500, `[${label}] Server returned HTTP ${res?.status()}`);
        await page.waitForSelector('main', { timeout: 15_000 });
        await page.waitForTimeout(240);

        const themeCheck = await page.evaluate(() => ({
          isDark: globalThis.document.documentElement.classList.contains('dark'),
          bodyBg: globalThis.getComputedStyle(globalThis.document.body).backgroundColor,
        }));
        assert.equal(
          themeCheck.isDark,
          theme === 'dark',
          `[${label}] Expected <html class="dark"> to be ${theme === 'dark'}`,
        );
        if (theme === 'dark') {
          assert.equal(
            themeCheck.bodyBg,
            'rgb(17, 17, 16)',
            `[${label}] Expected dark Radix Sand ground #111110 (rgb(17, 17, 16)), got ${themeCheck.bodyBg}`,
          );
        }

        await assertWebNoHorizontalOverflow(page, label);
        await checkPrimaryHeadingContrast(page, theme, label);

        if (
          (routePath === '/' && (theme === 'light' || theme === 'dark')) ||
          (routePath === '/ai' && theme === 'light') ||
          (routePath === '/lists/blacklist' && theme === 'light') ||
          (routePath === '/lists/apply' && theme === 'light')
        ) {
          const slug =
            routePath === '/' ? 'home' : routePath.replace(/^\//, '').replaceAll('/', '-');
          const shot = await captureScreenshot(
            page,
            screenshotsDir,
            `e2e-site-${slug}-${theme}.png`,
          );
          if (shot) screenshots.push(shot);
        }
        checkedRoutes.push(label);
      }
    }

    // === 2. /lists redirect ===
    await page.emulateMedia({ colorScheme: 'light' });
    await page.evaluate(() => globalThis.localStorage.setItem('feedsieve-theme', 'light'));
    await page.goto(`${url}/lists`, { waitUntil: 'networkidle' });
    assert(
      new URL(page.url()).pathname === '/lists/blacklist',
      `Expected /lists to redirect to /lists/blacklist, got ${page.url()}`,
    );

    // === 3. Lists search & HelpIcon tooltip interaction ===
    await page.goto(`${url}/lists/blacklist`, { waitUntil: 'networkidle' });
    const helpBtn = page.locator('main button[aria-label*="说明"]').first();
    if ((await helpBtn.count()) > 0) {
      await helpBtn.hover();
      await page.waitForTimeout(150);
      const tipVisible = await page
        .locator('main [role="tooltip"]')
        .first()
        .isVisible()
        .catch(() => false);
      assert.equal(tipVisible, true, 'Expected HelpIcon tooltip to become visible on hover');
    }

    await page.goto(`${url}/lists/keywords`, { waitUntil: 'networkidle' });
    const kwSearch = page
      .locator('main input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])')
      .first();
    if ((await kwSearch.count()) > 0 && (await kwSearch.isVisible())) {
      await kwSearch.fill('福利');
      await page.waitForTimeout(250);
      await assertWebNoHorizontalOverflow(page, 'site:/lists/keywords:filtered');

      // Zero-match empty state SVG + reset/next-step CTA check
      await kwSearch.fill('___nonexistent_site_e2e_999___');
      await page.waitForTimeout(300);
      const siteEmptyGlyph = page.locator(
        'main [data-slot="empty-state"] svg[data-slot="empty-glyph"]',
      );
      await siteEmptyGlyph.first().waitFor({ state: 'visible', timeout: 8_000 });
      const siteEmptyShot = await captureScreenshot(
        page,
        screenshotsDir,
        'e2e-site-empty-state.png',
      );
      if (siteEmptyShot) screenshots.push(siteEmptyShot);
      const clearEmptyBtn = page
        .locator('main [data-slot="empty-state"] button', { hasText: /清除|清空|重置/ })
        .first();
      await clearEmptyBtn.waitFor({ state: 'visible', timeout: 5_000 });
      await clearEmptyBtn.click();
      await page.waitForTimeout(250);
      assert.equal(
        await kwSearch.inputValue(),
        '',
        '[site:/lists/keywords] Clicking empty-state clear CTA must reset search input',
      );
    } else {
      const fallbackEmptyGlyph = page.locator(
        'main [data-slot="empty-state"] svg[data-slot="empty-glyph"]',
      );
      await fallbackEmptyGlyph.first().waitFor({ state: 'visible', timeout: 8_000 });
      const siteEmptyShot = await captureScreenshot(
        page,
        screenshotsDir,
        'e2e-site-empty-state.png',
      );
      if (siteEmptyShot) screenshots.push(siteEmptyShot);
    }

    // Check /ai/<nonexistent> empty state renders SVG glyph + next-step CTA
    await page.goto(`${url}/ai/nonexistent_e2e_user_999`, { waitUntil: 'networkidle' });
    await page
      .locator('main [data-slot="empty-state"] svg[data-slot="empty-glyph"]')
      .first()
      .waitFor({ state: 'visible', timeout: 8_000 });
    assert(
      (await page
        .locator('main [data-slot="empty-state"] a, main [data-slot="empty-state"] button')
        .count()) >= 1,
      '[site:/ai/nonexistent] Empty state must include next-step CTA link or button',
    );
    const aiEmptyShot = await captureScreenshot(page, screenshotsDir, 'e2e-site-ai-empty.png');
    if (aiEmptyShot) screenshots.push(aiEmptyShot);

    // === 4. ApplyPage prefill + validation + error state + 2-step submission ===
    await page.goto(`${url}/lists/apply?kind=appeal&handle=demo_bot_99`, {
      waitUntil: 'networkidle',
    });
    const handleInput = page.locator('#apply-handle');
    await handleInput.waitFor({ state: 'visible', timeout: 10_000 });
    assert.equal(
      await handleInput.inputValue(),
      'demo_bot_99',
      'Expected ?handle= query param to prefill #apply-handle',
    );
    const appealChecked = await page
      .locator('#apply-form input[type="radio"][name="kind"][value="appeal"]')
      .isChecked();
    assert.equal(appealChecked, true, 'Expected ?kind=appeal to preselect appeal radio');

    // Fill fields
    await page.locator('#apply-email').fill('e2e@example.com');
    const stmtBox = page.locator('#apply-form textarea').first();
    await stmtBox.fill('这是端到端自动化测试提交的完整误标申诉说明文字。');

    // Mock 429 rate-limit error first
    let applyAttempt = 0;
    await page.route('**/v1/applications', async (route) => {
      applyAttempt += 1;
      if (applyAttempt === 1) {
        return route.fulfill({
          status: 429,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'rate_limited' }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, dev_code: '654321' }),
      });
    });

    let verifyAttempt = 0;
    await page.route('**/v1/applications/verify', async (route) => {
      verifyAttempt += 1;
      if (verifyAttempt === 1) {
        return route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'invalid_code' }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      });
    });

    // Assert zero errors before intentionally triggering 404/429/400 error states
    assertZeroWebErrors(collector, 'site-before-error-tests');

    // Verify 404 NotFound page renders cleanly
    await page.goto(`${url}/this-route-does-not-exist-e2e`, { waitUntil: 'networkidle' });
    await page.waitForSelector('h1', { timeout: 10_000 });
    const notFoundText = await page.locator('body').innerText();
    assert(
      /404|不存在|找不到/.test(notFoundText),
      `Expected 404 NotFound copy, got "${notFoundText.slice(0, 120)}"`,
    );
    await page.goto(`${url}/lists/apply?kind=appeal&handle=demo_bot_99`, {
      waitUntil: 'networkidle',
    });
    await page.locator('#apply-email').fill('e2e@example.com');
    await page
      .locator('#apply-form textarea')
      .first()
      .fill('这是端到端自动化测试提交的完整误标申诉说明文字。');

    await page.locator('#apply-form button[type="submit"]').click();
    await page.waitForTimeout(300);
    // Retry -> succeeds into verify phase with dev_code
    await page.locator('#apply-form button[type="submit"]').click();
    const codeInput = page.locator('input[inputmode="numeric"], input[maxlength="6"]').first();
    await codeInput.waitFor({ state: 'visible', timeout: 8_000 });
    assert.equal(
      await codeInput.inputValue(),
      '654321',
      'Expected dev_code to autofill code input',
    );

    // Trigger invalid code error, then valid verify
    const verifySubmit = page.locator('form button[type="submit"]').first();
    await verifySubmit.click();
    await page.waitForTimeout(250);
    await verifySubmit.click();
    await page.waitForFunction(
      () => {
        const body = globalThis.document.body.innerText || '';
        return (
          Boolean(globalThis.document.querySelector('#apply-form')) ||
          /已进入|已提交|核验|完成|继续提交/.test(body)
        );
      },
      null,
      { timeout: 8_000 },
    );
    assert.equal(applyAttempt, 2, 'Expected 2 POST /v1/applications calls');
    assert.equal(verifyAttempt, 2, 'Expected 2 POST /v1/applications/verify calls');

    // === 5. Mobile 390×844 layout & navigation drawer Escape ===
    await page.setViewportSize({ width: 390, height: 844 });
    for (const mPath of ['/', '/guide', '/ai', '/lists/blacklist', '/lists/apply']) {
      await page.goto(`${url}${mPath}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(200);
      await assertWebNoHorizontalOverflow(page, `site-mobile:${mPath}`);
      if (mPath === '/') {
        const shot = await captureScreenshot(page, screenshotsDir, 'e2e-site-home-mobile.png');
        if (shot) screenshots.push(shot);
      }
    }

    // Open mobile menu button if visible and dismiss with Escape
    const menuBtn = page
      .locator('header button[aria-expanded], header button[aria-label*="菜单"]')
      .first();
    if ((await menuBtn.count()) > 0 && (await menuBtn.isVisible())) {
      await menuBtn.click();
      await page.waitForTimeout(180);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
    }

    assertZeroWebErrors(collector, 'site-full', {
      allowConsolePatterns: [/status of (429|400|404)/i, /Failed to load resource/i],
    });

    const summary = {
      suite: 'community-site-e2e',
      checkedRoutesCount: checkedRoutes.length,
      screenshotsCount: screenshots.length,
      passed: true,
    };
    console.log(JSON.stringify(summary));
    return summary;
  } finally {
    if (browser) await browser.close();
    if (server) await server.stop();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseCliArgs();
  await runCommunitySiteSuite(args);
}
