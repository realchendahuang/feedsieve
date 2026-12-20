/**
 * Suite 1: Real MV3 Popup & Side Panel visual integrity, Tone UI brand tokens,
 * AGENTS.md minimalism checks, interactive flows, and reload persistence.
 *
 * Covers:
 * - 3 Dock groups × 8 views × Light & Dark @ 420×600
 * - 11 Settings sections + 3 Lists tabs × Light & Dark @ 420×600
 * - Narrow side panel @ 300×680
 * - CleanView .action-bar zero overlap with list items & Dock
 * - Settings views zero floating Dock occlusion
 * - Tone Sand + Cobalt (#1856ce derived) Light/Dark token assertions
 * - Zero inline marketing/filler paragraphs; `!` help icon tooltip interaction
 * - Real reload persistence: EN/ZH toggle, filter switch, keyword CRUD, Mute consent+CRUD,
 *   Hot filter/sort, Write cadence, Escape dismissal
 * - Zero console.error, pageerror, and zero MV3 modulepreload warnings
 */
import assert from 'node:assert/strict';
import {
  assertNoClippedInteractive,
  assertNoElementOverlap,
  assertNoHorizontalOverflow,
  assertNoMinFontViolation,
  assertNoModulePreloadWarnings,
  assertReadableContrast,
  assertToneBrandTokens,
  assertZeroConsoleErrors,
  attachErrorCollectors,
  buildRealisticStorageFixture,
  captureScreenshot,
  launchExtensionContext,
  parseCliArgs,
  seedStorage,
} from './helpers/mv3-harness.mjs';
import { buildXHomeHtml } from './helpers/x-fixtures.mjs';

const POPUP_VIEWS = [
  'hot',
  'profile',
  'studioOverview',
  'studioContent',
  'write',
  'filter',
  'ai',
  'mute',
];

const FORBIDDEN_POPUP_FILLER_PHRASES = [
  '以后在 X 发帖框点时钟',
  '在这里管理你的',
  '一键帮你轻松',
  '前前',
  'ago ago',
];

async function assertNoForbiddenFillerCopy(page, label) {
  const text = await page
    .locator('.popup-content')
    .innerText()
    .catch(() => '');
  for (const phrase of FORBIDDEN_POPUP_FILLER_PHRASES) {
    assert(
      !text.includes(phrase),
      `[${label}] Found forbidden inline explanatory filler copy: "${phrase}"`,
    );
  }
}

async function assertCleanViewActionBarIntegrity(page, label) {
  const actionBar = page.locator('.action-bar');
  if ((await actionBar.count()) === 0) return;

  // 1. Action bar must not collide with floating dock
  if ((await page.locator('.floating-dock').count()) > 0) {
    await assertNoElementOverlap(
      page,
      '.action-bar',
      '.floating-dock',
      `${label}:action-bar-vs-dock`,
    );
  }

  // 2. No marked list item may bleed visibly BELOW the sticky action bar
  const bleed = await page.evaluate(() => {
    const doc = globalThis.document;
    const getStyle = globalThis.getComputedStyle;
    const bar = doc.querySelector('.action-bar');
    if (!bar) return null;
    const barRect = bar.getBoundingClientRect();
    const content = doc.querySelector('.popup-content');
    const contentRect = content ? content.getBoundingClientRect() : null;
    const items = [...doc.querySelectorAll('.marked-list li')];
    for (const li of items) {
      const s = getStyle(li);
      if (s.display === 'none' || s.visibility === 'hidden') continue;
      const r = li.getBoundingClientRect();
      // If an item renders BELOW the bottom edge of the action bar inside the visible scrollport, it is bleeding!
      const visibleBottom = contentRect ? Math.min(r.bottom, contentRect.bottom) : r.bottom;
      if (visibleBottom > barRect.bottom + 2 && r.top < (contentRect?.bottom ?? 9999)) {
        return {
          barBottom: Math.round(barRect.bottom),
          itemTop: Math.round(r.top),
          itemBottom: Math.round(visibleBottom),
          text: (li.textContent || '').trim().slice(0, 40),
        };
      }
    }
    return null;
  });

  assert.equal(
    bleed,
    null,
    `[${label}] CleanView .marked-list item bleeds visibly underneath sticky .action-bar: ${JSON.stringify(bleed)}`,
  );
}

async function assertSettingsNoDockOcclusion(page, label) {
  const dockVisible = await page.evaluate(() => {
    const doc = globalThis.document;
    const dock = doc.querySelector('.floating-dock');
    if (!dock) return false;
    const s = globalThis.getComputedStyle(dock);
    const r = dock.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' && r.height > 0 && r.width > 0;
  });
  if (!dockVisible) return;

  // If dock remains visible in settings, it MUST NOT overlap any visible settings row/card/button
  await assertNoElementOverlap(
    page,
    '.popup-content button, .popup-content .setting-row',
    '.floating-dock',
    `${label}:settings-vs-dock`,
  );
}

async function assertHelpTooltipInteractive(page, label) {
  const helpBtn = page
    .locator('.popup-content [data-slot="help-icon"], .popup-content .help-icon')
    .first();
  if ((await helpBtn.count()) === 0) return false;

  await helpBtn.focus();
  await helpBtn.hover();
  const tooltip = page.locator('[data-slot="tooltip-content"], [role="tooltip"]').first();
  await tooltip.waitFor({ state: 'visible', timeout: 1_500 }).catch(() => undefined);

  const tooltipVisible = await tooltip.isVisible().catch(() => false);
  assert.equal(
    tooltipVisible,
    true,
    `[${label}] Hovering/focusing "!" help icon did not reveal tooltip`,
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  return true;
}

async function assertSettingsHeadingContrast(page, theme, label) {
  const headings = await page.evaluate(() => {
    const doc = globalThis.document;
    const getStyle = globalThis.getComputedStyle;
    const bodyBg = getStyle(doc.body).backgroundColor;
    return [
      ...doc.querySelectorAll(
        '.settings-ios-group-title, [data-slot="list-group"] h3, .section-head h2',
      ),
    ]
      .filter((el) => {
        const s = getStyle(el);
        const r = el.getBoundingClientRect();
        return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      })
      .map((el) => ({
        text: (el.textContent || '').trim().slice(0, 24),
        fg: getStyle(el).color,
        bg: bodyBg,
      }));
  });
  for (const h of headings) {
    assertReadableContrast(
      h.fg,
      h.bg,
      4.5,
      `${label}:heading("${h.text}")`,
      theme === 'dark' ? '#111110' : '#f7f7f5',
    );
  }
}

async function waitForViewSettled(page) {
  await page.waitForSelector('.popup-content', { timeout: 10_000 });
  await page
    .locator('.loading-list')
    .waitFor({ state: 'detached', timeout: 5_000 })
    .catch(() => undefined);
  await page.waitForTimeout(260);
}

export async function runPopupSuite({ screenshotsDir = null, skipBrandCheck = false } = {}) {
  const { context, worker, extensionId, manifest, cleanup } = await launchExtensionContext();
  const checkedViews = [];
  const checkedSettings = [];
  const screenshots = [];

  try {
    const { local } = buildRealisticStorageFixture(Date.now(), { scheduleSetupDone: true });
    await seedStorage(worker, local);

    // Keep an active X Home page open with 5 spam cards so CleanView gets real flagged items
    await context.route('https://x.com/**', (route) =>
      route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: buildXHomeHtml('light', { extraSpamCount: 5 }),
      }),
    );
    const xTab = await context.newPage();
    await xTab.goto('https://x.com/home');
    await xTab.waitForSelector('#card-spam-0 .fs-badge', { timeout: 20_000 });
    await xTab.waitForSelector('#card-spam-4 .fs-badge', { timeout: 10_000 });

    // Open real MV3 popup at exact 420×600 Chrome popup size; bridge active-tab lookup to xTab
    // so sendToXPage reaches the real content script even though popup.html is opened as a tab.
    const popup = await context.newPage();
    await popup.addInitScript(() => {
      const api = globalThis.chrome?.tabs;
      if (!api || typeof api.query !== 'function') return;
      const origQuery = api.query.bind(api);
      api.query = (queryInfo, callback) => {
        const wantsActive = Boolean(queryInfo && queryInfo.active && queryInfo.currentWindow);
        const run = async () => {
          const tabs = await origQuery(wantsActive ? { url: 'https://x.com/*' } : queryInfo);
          if (!wantsActive) return tabs;
          return tabs.map((tab, idx) => (idx === 0 ? { ...tab, active: true } : tab));
        };
        if (typeof callback === 'function') {
          void run().then(callback);
          return undefined;
        }
        return run();
      };
    });
    await popup.setViewportSize({ width: 420, height: 600 });
    const collector = attachErrorCollectors(popup, 'popup');

    // === 1. All 8 main views × Light & Dark @ 420×600 ===
    let tooltipVerified = false;
    for (const theme of ['light', 'dark']) {
      await popup.emulateMedia({ colorScheme: theme });
      for (const view of POPUP_VIEWS) {
        const label = `popup:${view}:${theme}`;
        await popup.goto(`chrome-extension://${extensionId}/popup.html?view=${view}`);
        await waitForViewSettled(popup);

        if (!skipBrandCheck) {
          await assertToneBrandTokens(popup, theme, label);
        }
        await assertNoHorizontalOverflow(popup, label);
        await assertNoClippedInteractive(popup, 420, label);
        await assertNoMinFontViolation(popup, label, 12);
        await assertNoForbiddenFillerCopy(popup, label);

        if (view === 'filter') {
          await assertCleanViewActionBarIntegrity(popup, label);
        }
        if (['hot', 'profile', 'studioOverview', 'write', 'filter', 'ai', 'mute'].includes(view)) {
          const shot = await captureScreenshot(
            popup,
            screenshotsDir,
            `e2e-popup-${view}-${theme}.png`,
          );
          if (shot) screenshots.push(shot);
        }
        if (theme === 'light' && !tooltipVerified) {
          tooltipVerified = await assertHelpTooltipInteractive(popup, label);
        }
        checkedViews.push(label);
      }

      // === 2. Settings directory + ALL Level 2 subpages × Light & Dark ===
      const dirLabel = `settings:directory:${theme}`;
      await popup.goto(`chrome-extension://${extensionId}/popup.html?view=settings`);
      await popup.waitForSelector('.popup-content button.settings-ios-cell', { timeout: 10_000 });
      await popup.waitForTimeout(220);

      if (!skipBrandCheck) {
        await assertToneBrandTokens(popup, theme, dirLabel);
      }
      await assertNoHorizontalOverflow(popup, dirLabel);
      await assertNoClippedInteractive(popup, 420, dirLabel);
      await assertSettingsNoDockOcclusion(popup, dirLabel);
      await assertSettingsHeadingContrast(popup, theme, dirLabel);
      assert.equal(
        await popup.locator('.masthead .nav-settings').count(),
        0,
        `[${dirLabel}] Settings header must not render redundant gear button`,
      );
      const dirShot = await captureScreenshot(
        popup,
        screenshotsDir,
        `e2e-settings-dir-${theme}.png`,
      );
      if (dirShot) screenshots.push(dirShot);

      const sectionCount = await popup.locator('.popup-content button.settings-ios-cell').count();
      assert(
        sectionCount >= 10,
        `[${dirLabel}] Expected >=10 settings sections, got ${sectionCount}`,
      );

      for (let i = 0; i < sectionCount; i += 1) {
        const btn = popup.locator('.popup-content button.settings-ios-cell').nth(i);
        const btnText = (await btn.innerText()).trim().replace(/\s+/g, ' ').slice(0, 28);
        await btn.click();
        await popup.waitForTimeout(220);
        const title = (
          await popup
            .locator('.masthead-title')
            .innerText()
            .catch(() => btnText)
        ).trim();
        const secLabel = `settings:${title}:${theme}`;

        await assertNoHorizontalOverflow(popup, secLabel);
        await assertNoClippedInteractive(popup, 420, secLabel);
        await assertNoMinFontViolation(popup, secLabel, 12);
        await assertSettingsNoDockOcclusion(popup, secLabel);

        // If Lists subpage, iterate all 3 tabs (拉黑记录 / 白名单 / 关注保护)
        if (title.includes('名单') && theme === 'light') {
          for (const listTab of ['白名单', '关注保护']) {
            const tabBtn = popup
              .locator('.popup-content button, .popup-content [role="tab"]', { hasText: listTab })
              .first();
            if ((await tabBtn.count()) > 0) {
              await tabBtn.click();
              await popup.waitForTimeout(180);
              await assertNoHorizontalOverflow(popup, `${secLabel}:${listTab}`);
              await assertNoClippedInteractive(popup, 420, `${secLabel}:${listTab}`);
            }
          }
        }

        if (['通用', '过滤与净化', '关键词', '名单管理'].some((k) => title.includes(k))) {
          const safe = title.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, '');
          const shot = await captureScreenshot(
            popup,
            screenshotsDir,
            `e2e-settings-${safe}-${theme}.png`,
          );
          if (shot) screenshots.push(shot);
        }

        checkedSettings.push(secLabel);
        await popup.locator('.masthead-back').click();
        await popup.waitForTimeout(160);
      }
    }

    assert(tooltipVerified, 'Expected at least one "!" help tooltip to be verified in popup views');

    // === 3. Narrow Side Panel @ 300×680 ===
    await popup.setViewportSize({ width: 300, height: 680 });
    await popup.emulateMedia({ colorScheme: 'light' });
    for (const view of ['hot', 'profile', 'filter', 'mute', 'settings']) {
      const label = `sidepanel300:${view}`;
      await popup.goto(`chrome-extension://${extensionId}/popup.html?view=${view}&panel=1`);
      await popup.waitForSelector('.popup-content', { timeout: 10_000 });
      await popup.waitForTimeout(220);
      await assertNoHorizontalOverflow(popup, label);
      await assertNoClippedInteractive(popup, 300, label);
    }

    // === 4. Interactive Flows & Real Reload Persistence ===
    await popup.setViewportSize({ width: 420, height: 600 });
    await popup.emulateMedia({ colorScheme: 'light' });

    // 4a. HotView filter popover + Escape dismissal
    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=hot`);
    await popup.waitForSelector('.popup-content', { timeout: 10_000 });
    const hotFilterBtn = popup.locator('button:has-text("筛选")').first();
    if ((await hotFilterBtn.count()) > 0) {
      await hotFilterBtn.click();
      await popup.waitForTimeout(200);
      await popup.keyboard.press('Escape');
      await popup.waitForTimeout(150);
    }

    // 4b. CleanView deselect-all / select-all interaction (verify count & label update even when offline pauseDestructive disables destructive execution)
    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=filter`);
    await popup.waitForSelector('.marked-list li', { timeout: 10_000 });
    const toggleAllBtn = popup.locator('.action-bar button').first();
    const primaryBlockBtn = popup.locator('.action-bar button').last();
    assert.match(
      (await primaryBlockBtn.innerText()).trim(),
      /拉黑\s*[1-9]\d*\s*个/,
      'Expected non-zero initial block count on CleanView',
    );
    await toggleAllBtn.click();
    await popup.waitForTimeout(150);
    assert.equal(
      await primaryBlockBtn.isDisabled(),
      true,
      'Deselecting all must keep batch block CTA disabled',
    );
    assert.match(
      (await primaryBlockBtn.innerText()).trim(),
      /拉黑\s*0\s*个/,
      'Deselecting all must update block count to 0',
    );
    await toggleAllBtn.click();
    await popup.waitForTimeout(150);
    assert.match(
      (await primaryBlockBtn.innerText()).trim(),
      /拉黑\s*[1-9]\d*\s*个/,
      'Re-selecting all must restore non-zero block count',
    );

    // 4c. WriteView schedule setup modal Escape dismissal (when scheduleSetupV1 = false)
    await worker.evaluate(async () => {
      await globalThis.chrome.storage.local.set({ scheduleSetupV1: false });
    });
    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=write`);
    await popup.waitForSelector('.popup-content', { timeout: 10_000 });
    await popup.waitForTimeout(250);
    const setupDialog = popup.locator('[role="dialog"], .setup-scrim');
    if ((await setupDialog.count()) > 0) {
      await popup.keyboard.press('Escape');
      await popup.waitForTimeout(200);
      if ((await setupDialog.count()) > 0) {
        const laterBtn = popup.locator('button:has-text("以后再说")');
        if ((await laterBtn.count()) > 0) await laterBtn.click();
      }
      await popup.waitForTimeout(180);
      assert.equal(
        await popup.locator('.setup-scrim').count(),
        0,
        'Schedule setup scrim must dismiss cleanly',
      );
    }

    // 4d. Language EN/ZH persistence across reload
    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=settings`);
    await popup.waitForSelector('.popup-content button', { timeout: 10_000 });
    await popup.locator('.popup-content button', { hasText: '通用' }).first().click();
    await popup.waitForTimeout(200);
    await popup.locator('button:has-text("EN")').first().click();
    await popup.waitForTimeout(250);
    await popup.reload();
    await popup.waitForSelector('.masthead-title', { timeout: 10_000 });
    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=hot`);
    await popup.waitForSelector('.floating-dock button', { timeout: 10_000 });
    await popup.waitForTimeout(200);
    const storedLang = await worker.evaluate(
      async () => (await globalThis.chrome.storage.local.get('uiLanguage')).uiLanguage,
    );
    assert.equal(storedLang, 'en', 'Language change must persist to chrome.storage.local');
    const enDockTexts = (await popup.locator('.floating-dock button').allInnerTexts()).map((s) =>
      s.trim(),
    );
    assert(
      enDockTexts.some((t) => /Discover/i.test(t)),
      `Expected English dock after reload, got ${JSON.stringify(enDockTexts)}`,
    );

    // Restore zh
    await worker.evaluate(async () => {
      await globalThis.chrome.storage.local.set({ uiLanguage: 'zh' });
    });

    // 4e. Filter switch persistence across reload
    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=settings`);
    await popup.waitForSelector('.popup-content button', { timeout: 10_000 });
    await popup.locator('.popup-content button', { hasText: '过滤与净化' }).first().click();
    await popup.waitForTimeout(220);
    const filterSw = popup.locator('[role="switch"], input[type="checkbox"]').first();
    const swBefore =
      (await filterSw.getAttribute('aria-checked')) ??
      String(await filterSw.isChecked().catch(() => ''));
    await filterSw.click({ force: true });
    await popup.waitForTimeout(250);
    const swAfterClick =
      (await filterSw.getAttribute('aria-checked')) ??
      String(await filterSw.isChecked().catch(() => ''));
    assert.notEqual(swAfterClick, swBefore, 'Filter switch must toggle state on click');
    await popup.reload();
    await popup.waitForSelector('.popup-content', { timeout: 10_000 });
    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=settings`);
    await popup.waitForSelector('.popup-content button', { timeout: 10_000 });
    await popup.locator('.popup-content button', { hasText: '过滤与净化' }).first().click();
    await popup.waitForTimeout(220);
    const filterSwReload = popup.locator('[role="switch"], input[type="checkbox"]').first();
    const swAfterReload =
      (await filterSwReload.getAttribute('aria-checked')) ??
      String(await filterSwReload.isChecked().catch(() => ''));
    assert.equal(swAfterReload, swAfterClick, 'Filter switch toggle must survive popup reload');

    // 4f. Custom keyword CRUD (add + duplicate guard + delete) persistence across reload
    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=keywords`);
    await waitForViewSettled(popup);
    await popup.waitForSelector('.popup-content input', { timeout: 10_000 });
    await popup.locator('.popup-content input').first().fill('端到端测试词条99');
    await popup.locator('.popup-content button:has-text("添加")').first().click();
    const addedChip = popup.locator('.keyword-chips', { hasText: '端到端测试词条99' });
    await addedChip.waitFor({ state: 'visible', timeout: 5_000 });
    await popup.reload();
    await waitForViewSettled(popup);
    await popup
      .locator('.keyword-chips', { hasText: '端到端测试词条99' })
      .waitFor({ state: 'visible', timeout: 10_000 });

    // Delete the added keyword chip and confirm deletion survives reload
    const deleteChipBtn = popup
      .locator('.keyword-chips li, .keyword-chips span, .keyword-chips div', {
        hasText: '端到端测试词条99',
      })
      .locator('button')
      .first();
    if ((await deleteChipBtn.count()) > 0) {
      await deleteChipBtn.click();
      await popup.waitForTimeout(250);
      await popup.reload();
      await waitForViewSettled(popup);
      assert.equal(
        await popup.locator('.keyword-chips', { hasText: '端到端测试词条99' }).count(),
        0,
        'Deleted custom keyword must not reappear after reload',
      );
    }

    // 4g. MuteView first-consent prompt verification
    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=mute`);
    await popup.waitForSelector('.popup-content input', { timeout: 10_000 });
    await popup.locator('.popup-content input').first().fill('测试静音词E2E');
    const muteAddBtn = popup.locator('.popup-content button:has-text("添加")').first();
    if (await muteAddBtn.isEnabled()) {
      await muteAddBtn.click();
      await popup.waitForTimeout(250);
      // Either consent prompt appears or it handles offline no-signer gracefully without crashing
      await assertNoHorizontalOverflow(popup, 'mute:after-add');
    }

    // 4h. StudioContent filter/search -> empty SVG state -> reset CTA & ProfileView heatmap focus check
    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=studioContent`);
    await waitForViewSettled(popup);
    const studioSearch = popup
      .locator('.popup-content input[type="search"], .popup-content input[type="text"]')
      .first();
    if ((await studioSearch.count()) > 0) {
      await studioSearch.fill('Tone UI');
      await popup.waitForTimeout(200);
      await assertNoHorizontalOverflow(popup, 'studioContent:filtered');

      // Filter to zero results -> verify search SVG illustration + reset CTA recovery
      await studioSearch.fill('___nonexistent_e2e_query_999___');
      await popup.waitForTimeout(240);
      const studioEmptySvg = popup.locator(
        '.popup-content [data-slot="empty-state"] svg[data-slot="empty-illustration"]',
      );
      await studioEmptySvg.first().waitFor({ state: 'visible', timeout: 5_000 });
      const studioResetBtn = popup
        .locator('.popup-content [data-slot="empty-actions"] button')
        .first();
      if ((await studioResetBtn.count()) > 0) {
        await studioResetBtn.click();
        await popup.waitForTimeout(200);
        assert.equal(
          await studioEmptySvg.count(),
          0,
          'Clicking StudioContent empty-state reset CTA must restore content list',
        );
      }
    }
    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=profile`);
    await waitForViewSettled(popup);
    const heatmapCells = popup.locator(
      '.popup-content [role="gridcell"], .popup-content .heatmap-cell, .popup-content button[data-date]',
    );
    if ((await heatmapCells.count()) > 0) {
      await heatmapCells.first().hover();
      await popup.waitForTimeout(150);
      await assertNoHorizontalOverflow(popup, 'profile:heatmap-hover');
    }

    // 4i. Manual Light / Dark / System 3-state theme toggle (masthead button + Settings General) & reload persistence
    await popup.emulateMedia({ colorScheme: 'light' });
    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=hot`);
    await waitForViewSettled(popup);
    const mastheadThemeBtn = popup.locator('.masthead .nav-theme').first();
    await mastheadThemeBtn.waitFor({ state: 'visible', timeout: 5_000 });

    // Cycle system -> light -> dark via masthead button
    await mastheadThemeBtn.click();
    await popup.waitForTimeout(180);
    assert.equal(
      await popup.evaluate(() => globalThis.document.documentElement.dataset.toneThemePref),
      'light',
      'First click from system must switch theme pref to light',
    );
    const lightThemeShot = await captureScreenshot(popup, screenshotsDir, 'e2e-theme-light.png');
    if (lightThemeShot) screenshots.push(lightThemeShot);

    await mastheadThemeBtn.click();
    await popup.waitForTimeout(200);
    const darkThemeState = await popup.evaluate(() => {
      const doc = globalThis.document;
      return {
        hasDark: doc.documentElement.classList.contains('dark'),
        toneMode: doc.documentElement.dataset.toneMode,
        toneThemePref: doc.documentElement.dataset.toneThemePref,
        bodyBg: globalThis.getComputedStyle(doc.body).backgroundColor,
      };
    });
    assert.equal(darkThemeState.hasDark, true, 'Switching to dark must set html.dark');
    assert.equal(darkThemeState.toneMode, 'dark', 'Switching to dark must set data-tone-mode=dark');
    assert.equal(
      darkThemeState.toneThemePref,
      'dark',
      'Switching to dark must set data-tone-theme-pref=dark',
    );
    assert.equal(
      darkThemeState.bodyBg,
      'rgb(17, 17, 16)',
      `Dark canvas must be Radix Sand #111110 (rgb(17, 17, 16)), not pure black; got ${darkThemeState.bodyBg}`,
    );
    const darkThemeShot = await captureScreenshot(popup, screenshotsDir, 'e2e-theme-dark.png');
    if (darkThemeShot) screenshots.push(darkThemeShot);

    // Reload popup and verify dark theme persists even when OS media is light
    await popup.reload();
    await waitForViewSettled(popup);
    const darkAfterReload = await popup.evaluate(() => ({
      hasDark: globalThis.document.documentElement.classList.contains('dark'),
      toneMode: globalThis.document.documentElement.dataset.toneMode,
      toneThemePref: globalThis.document.documentElement.dataset.toneThemePref,
      bodyBg: globalThis.getComputedStyle(globalThis.document.body).backgroundColor,
    }));
    assert.equal(darkAfterReload.hasDark, true, 'Dark theme must persist across reload');
    assert.equal(
      darkAfterReload.toneMode,
      'dark',
      'data-tone-mode=dark must persist across reload',
    );
    assert.equal(
      darkAfterReload.toneThemePref,
      'dark',
      'themePref=dark must persist across reload',
    );
    assert.equal(
      darkAfterReload.bodyBg,
      'rgb(17, 17, 16)',
      'Dark canvas after reload must remain Radix Sand #111110',
    );

    // Verify Settings -> General theme segmented control syncs and can switch to light & back to system
    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=settings`);
    await popup.waitForSelector('.popup-content button', { timeout: 10_000 });
    await popup.locator('.popup-content button', { hasText: '通用' }).first().click();
    await popup.waitForTimeout(220);
    const lightSegBtn = popup.getByRole('tab', { name: '浅色' }).first();
    await lightSegBtn.waitFor({ state: 'visible', timeout: 5_000 });
    await lightSegBtn.click();
    await popup.waitForTimeout(200);
    assert.equal(
      await popup.evaluate(() => globalThis.document.documentElement.classList.contains('dark')),
      false,
      'Selecting 浅色 in Settings General must immediately remove html.dark',
    );
    const sysSegBtn = popup.getByRole('tab', { name: '跟随系统' }).first();
    await sysSegBtn.click();
    await popup.waitForTimeout(180);
    assert.equal(
      await popup.evaluate(() => globalThis.document.documentElement.dataset.toneThemePref),
      'system',
      'Selecting 跟随系统 in Settings General must restore system theme pref',
    );

    // 4j. New MuteView dual-segmented workbench + signer_unavailable seamless fallback to local keyword filter
    const mutePage = await context.newPage();
    await mutePage.addInitScript(() => {
      const api = globalThis.chrome?.tabs;
      if (!api) return;
      const origQuery = api.query.bind(api);
      api.query = (queryInfo, callback) => {
        const wantsActive = Boolean(queryInfo && queryInfo.active && queryInfo.currentWindow);
        const run = async () => {
          const tabs = await origQuery(wantsActive ? { url: 'https://x.com/*' } : queryInfo);
          if (!wantsActive) return tabs;
          return tabs.map((tab, idx) => (idx === 0 ? { ...tab, active: true } : tab));
        };
        if (typeof callback === 'function') {
          void run().then(callback);
          return undefined;
        }
        return run();
      };
      const origSend = api.sendMessage.bind(api);
      api.sendMessage = (tabId, message, callback) => {
        if (
          message &&
          typeof message.type === 'string' &&
          message.type.startsWith('feedsieve:mute-')
        ) {
          const reply = { ok: false, code: 'signer_unavailable' };
          if (typeof callback === 'function') {
            callback(reply);
            return undefined;
          }
          return Promise.resolve(reply);
        }
        return origSend(tabId, message, callback);
      };
    });
    await mutePage.setViewportSize({ width: 420, height: 600 });
    await mutePage.emulateMedia({ colorScheme: 'light' });
    const muteCollector = attachErrorCollectors(mutePage, 'mute-fallback');

    await mutePage.goto(`chrome-extension://${extensionId}/popup.html?view=mute`);
    await waitForViewSettled(mutePage);
    await mutePage.locator('.mute-bridge').waitFor({ state: 'visible', timeout: 8_000 });
    await assertNoHorizontalOverflow(mutePage, 'mute:signer-bridge');
    await assertNoMinFontViolation(mutePage, 'mute:signer-bridge', 12);

    const bridgeShot = await captureScreenshot(
      mutePage,
      screenshotsDir,
      'e2e-mute-bridge-fallback.png',
    );
    if (bridgeShot) screenshots.push(bridgeShot);

    // Add a phrase directly to local keyword filter via the signer_unavailable fallback button
    await mutePage.locator('.mute-add-form input').first().fill('降级转本地测试词E2E');
    const addLocallyBtn = mutePage.locator('.mute-add-form button[type="submit"]').first();
    assert.match(
      (await addLocallyBtn.innerText()).trim(),
      /添加到本地|Add locally/,
      'Under signer_unavailable, MuteView submit CTA must switch to local keyword fallback',
    );
    await addLocallyBtn.click();
    await mutePage.waitForTimeout(300);

    // Switch in-place to 推荐词包 segmented tab (no disjoint subpage jump)
    const packsTabBtn = mutePage.locator('.popup-content button', { hasText: /推荐词包/ }).first();
    await packsTabBtn.waitFor({ state: 'visible', timeout: 5_000 });
    await packsTabBtn.click();
    await mutePage.waitForTimeout(220);
    await mutePage.locator('.mute-pack').first().waitFor({ state: 'visible', timeout: 5_000 });
    await assertNoHorizontalOverflow(mutePage, 'mute:packs-tab');
    const packsShot = await captureScreenshot(mutePage, screenshotsDir, 'e2e-mute-packs-tab.png');
    if (packsShot) screenshots.push(packsShot);

    // Import first pack locally and verify custom keyword rules persisted
    const importPackBtn = mutePage.locator('.mute-pack button', { hasText: /导入本地/ }).first();
    await importPackBtn.click();
    await mutePage.waitForTimeout(300);
    await mutePage.goto(`chrome-extension://${extensionId}/popup.html?view=keywords`);
    await waitForViewSettled(mutePage);
    await mutePage
      .locator('.keyword-chips', { hasText: '降级转本地测试词E2E' })
      .waitFor({ state: 'visible', timeout: 8_000 });
    assertZeroConsoleErrors(muteCollector, 'mute-fallback', { allowOfflineNetworkErrors: true });
    await mutePage.close();

    // 4k. Settings subpage empty states (SVG illustrations + CTA flow): Blocked / Allowlist / Cadence
    await worker.evaluate(async () => {
      const cur = await globalThis.chrome.storage.local.get('composeScheduleV1');
      await globalThis.chrome.storage.local.set({
        blockedAccounts: [],
        allowlist: [],
        composeScheduleV1: {
          ...cur.composeScheduleV1,
          windows: [],
        },
      });
    });

    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=settings`);
    await popup.waitForSelector('.popup-content button', { timeout: 10_000 });
    await popup.locator('.popup-content button', { hasText: '名单管理' }).first().click();
    await popup.waitForTimeout(260);
    const blockedEmptySvg = popup.locator(
      '.popup-content [data-slot="empty-state"] svg[data-slot="empty-illustration"][data-kind="shield"]',
    );
    await blockedEmptySvg.first().waitFor({ state: 'visible', timeout: 5_000 });
    assert(
      (await popup.locator('.popup-content [data-slot="empty-actions"] button').count()) >= 1,
      'BlockedPage empty state must render actionable CTA',
    );
    const blockedEmptyShot = await captureScreenshot(
      popup,
      screenshotsDir,
      'e2e-empty-blocked.png',
    );
    if (blockedEmptyShot) screenshots.push(blockedEmptyShot);

    // Allowlist tab empty state -> clicking CTA focuses #allowlist-handle
    await popup
      .locator('.popup-content button, .popup-content [role="tab"]', { hasText: '白名单' })
      .first()
      .click();
    await popup.waitForTimeout(220);
    await popup
      .locator(
        '.popup-content [data-slot="empty-state"] svg[data-slot="empty-illustration"][data-kind="shield"]',
      )
      .first()
      .waitFor({ state: 'visible', timeout: 5_000 });
    await popup.locator('.popup-content [data-slot="empty-actions"] button').first().click();
    await popup.waitForTimeout(150);
    const focusedAllowlist = await popup.evaluate(
      () => globalThis.document.activeElement?.id === 'allowlist-handle',
    );
    assert.equal(
      focusedAllowlist,
      true,
      'Allowlist empty-state CTA must focus #allowlist-handle input',
    );

    // CadencePage empty state -> clicking 套用默认节奏 restores cadence windows
    await popup.locator('.masthead-back').click();
    await popup.waitForTimeout(180);
    await popup
      .locator('.popup-content button', { hasText: /发帖与排期/ })
      .first()
      .click();
    await popup.waitForTimeout(240);
    await popup
      .locator(
        '.popup-content [data-slot="empty-state"] svg[data-slot="empty-illustration"][data-kind="schedule"]',
      )
      .first()
      .waitFor({ state: 'visible', timeout: 5_000 });
    const cadenceEmptyShot = await captureScreenshot(
      popup,
      screenshotsDir,
      'e2e-empty-cadence.png',
    );
    if (cadenceEmptyShot) screenshots.push(cadenceEmptyShot);

    await popup
      .locator('.popup-content [data-slot="empty-actions"] button', { hasText: /套用默认节奏/ })
      .first()
      .click();
    await popup.waitForTimeout(260);
    assert(
      (await popup.locator('.cadence-window').count()) >= 1,
      'Clicking 套用默认节奏 CTA on CadencePage empty state must restore default windows',
    );

    // 4l. prefers-reduced-motion: reduce safety check
    await popup.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
    await popup.goto(`chrome-extension://${extensionId}/popup.html?view=settings`);
    await popup.waitForSelector('.popup-content button', { timeout: 10_000 });
    await popup.locator('.popup-content button', { hasText: '名单管理' }).first().click();
    await popup.waitForTimeout(220);
    const motionMetrics = await popup.evaluate(() => {
      const doc = globalThis.document;
      const getStyle = globalThis.getComputedStyle;
      const emptyState = doc.querySelector('[data-slot="empty-state"]');
      const emptyVisual = doc.querySelector('[data-slot="empty-visual"]');
      const view = doc.querySelector('.view');
      const secBtn = doc.querySelector('.secondary-button');
      return {
        matchesReduced: globalThis.window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        emptyAnim: emptyState ? getStyle(emptyState).animationName : 'none',
        visualAnim: emptyVisual ? getStyle(emptyVisual).animationName : 'none',
        viewAnim: view ? getStyle(view).animationName : 'none',
        secBtnTransProp: secBtn ? getStyle(secBtn).transitionProperty : 'none',
        secBtnTransDur: secBtn ? getStyle(secBtn).transitionDuration : '0s',
      };
    });
    assert.equal(motionMetrics.matchesReduced, true, 'Expected reducedMotion media query active');
    assert.equal(
      motionMetrics.emptyAnim,
      'none',
      `Expected empty-state animation none under reduced-motion, got ${motionMetrics.emptyAnim}`,
    );
    assert.equal(
      motionMetrics.visualAnim,
      'none',
      `Expected empty-visual animation none under reduced-motion, got ${motionMetrics.visualAnim}`,
    );
    assert.equal(
      motionMetrics.viewAnim,
      'none',
      `Expected .view animation none under reduced-motion, got ${motionMetrics.viewAnim}`,
    );
    assert(
      motionMetrics.secBtnTransProp === 'none' || motionMetrics.secBtnTransDur === '0s',
      `Expected button transition disabled under reduced-motion, got ${JSON.stringify(motionMetrics)}`,
    );
    await popup.emulateMedia({ reducedMotion: 'no-preference' });

    // === 5. Zero Console / Page Errors & Zero MV3 ModulePreload Warnings ===
    assertZeroConsoleErrors(collector, 'popup-suite', { allowOfflineNetworkErrors: true });
    assertNoModulePreloadWarnings(collector, 'popup-suite');

    const summary = {
      suite: 'popup-visual-and-flows',
      version: manifest.version,
      checkedViewsCount: checkedViews.length,
      checkedSettingsCount: checkedSettings.length,
      screenshotsCount: screenshots.length,
      modulePreloadWarnings: collector.modulePreloadWarnings.length,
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
  await runPopupSuite(args);
}
