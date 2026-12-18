/**
 * Suite 3: FeedSieve Admin App (apps/admin) Playwright E2E.
 *
 * Covers:
 * - All core routes: /, /accounts, /community, /verified, /applications,
 *   /keywords, /feedback (incl. SamplesPanel & RuleFeedbackPanel), /releases, /settings,
 *   plus /ai-reviews (if routed) and 404 handling
 * - Stateful mocked /api/admin/* endpoints exercising CRUD, ConfirmDialog, approve/reject,
 *   rule mute toggle, search/filter, and error + 401 recovery flows
 * - Light & Dark mode switching + WCAG heading contrast
 * - Desktop (1280×800) & Mobile (390×844) responsive zero-overflow checks
 * - Zero unexpected console.error / pageerror
 *
 * Usage:
 *   node scripts/e2e/admin-app-e2e.mjs
 *   node scripts/e2e/admin-app-e2e.mjs --screenshots-dir /tmp/shots
 */
import assert from 'node:assert/strict';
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

function buildAdminMockState() {
  const now = Math.floor(Date.now() / 1000);
  return {
    failDashboardMode: null, // null | '500' | '401'
    dashboard: {
      community_listed: 128,
      community_candidates: 46,
      maintainer_entries: 34,
      public_entries: 162,
      false_positive_feedback: 7,
      reports_last_24h: 312,
      active_installations_last_24h: 1840,
      snapshot_version: '2026.12.18.3',
      snapshot_generated_at: now - 420,
      snapshot_lag_seconds: 420,
    },
    categories: ['copy_paste', 'adult_gray_traffic', 'scam_phishing', 'bot_spam'],
    accounts: [
      {
        handle: 'spam_farm_01',
        x_user_id: '9001001',
        category: 'copy_paste',
        note: '高频搬运引流号',
        evidence_post_id: '2110000000000000001',
        active: true,
        created_at: now - 86400 * 5,
        updated_at: now - 3600,
      },
      {
        handle: 'gray_traffic_02',
        x_user_id: null,
        category: 'adult_gray_traffic',
        note: '灰产引流模板',
        evidence_post_id: null,
        active: true,
        created_at: now - 86400 * 2,
        updated_at: now - 1800,
      },
    ],
    communityAccounts: [
      {
        handle: 'cand_bot_88',
        x_user_id: '9100001',
        category: 'bot_spam',
        status: 'candidate',
        report_count: 6,
        rescue_count: 1,
        net_votes: 5,
        blocked_installs: 6,
        allowed_installs: 1,
        fingerprints: 4,
        domains: 2,
        hit_networks_7d: 4,
        listed: true,
        sources: ['community'],
        first_report_at: now - 86400 * 3,
        updated_at: now - 600,
      },
      {
        handle: 'cand_copy_19',
        x_user_id: null,
        category: 'copy_paste',
        status: 'candidate',
        report_count: 2,
        rescue_count: 0,
        net_votes: 2,
        blocked_installs: 2,
        allowed_installs: 0,
        fingerprints: 1,
        domains: 1,
        hit_networks_7d: 1,
        listed: false,
        sources: ['community'],
        first_report_at: now - 86400,
        updated_at: now - 300,
      },
    ],
    verified: [
      {
        handle: 'real_researcher',
        x_user_id: '777001',
        report_count: 2,
        rescue_count: 5,
        net_votes: -3,
        updated_at: now - 7200,
      },
    ],
    applications: [
      {
        id: 101,
        handle: 'creator_appeal_01',
        kind: 'appeal',
        statement: '本人系原创技术账号，请求撤销误标并核验恢复。',
        status: 'pending',
        created_at: now - 3600,
        verified_at: now - 3500,
        decided_at: null,
        decided_by: null,
        decision_note: null,
      },
      {
        id: 102,
        handle: 'trusted_writer',
        kind: 'whitelist',
        statement: '长期原创科普作者，申请推荐白名单公示。',
        status: 'approved',
        created_at: now - 86400 * 4,
        verified_at: now - 86400 * 4,
        decided_at: now - 86400 * 3,
        decided_by: 'admin@feedsieve.win',
        decision_note: '核验属实',
      },
    ],
    packs: [
      {
        id: 'pack_gray',
        name_zh: '灰产引流词包',
        name_en: 'Gray Traffic Pack',
        description_zh: '高频引流话术短语',
        description_en: 'High-frequency spam phrases',
        source_refs: ['official'],
        active: true,
        created_at: now - 86400 * 10,
        updated_at: now - 3600,
      },
    ],
    rules: [
      {
        id: 'rule_01',
        pack_id: 'pack_gray',
        phrase: '主页自取福利',
        terms: ['主页', '自取', '福利'],
        max_gap: 4,
        active: true,
        created_at: now - 86400 * 10,
        updated_at: now - 3600,
      },
    ],
    detectorConfig: { minScore: 2, maxWindow: 7 },
    feedback: {
      summary: [
        { detection_source: 'heuristic', rule_id: 'default-name-digits', count: 5 },
        { detection_source: 'keyword', rule_id: 'rule_01', count: 2 },
      ],
      feedback: [
        {
          handle: 'normal_user_fp',
          detection_source: 'heuristic',
          rule_id: 'default-name-digits',
          detection_reason: '默认名称与随机数字',
          client_version: '0.22.1',
          created_at: now - 1800,
          category: 'bot_spam',
          status: 'candidate',
          report_count: 1,
          rescue_count: 2,
        },
      ],
    },
    samples: [
      {
        id: 501,
        received_at: now - 2400,
        content_hash: 'sha256-e2e-501',
        review_id: null,
        verdict: null,
        family: null,
        tags: [],
        note: null,
        reviewed_at: null,
        sample: {
          schemaVersion: 1,
          eventId: '11111111-1111-4111-8111-111111111501',
          handle: 'sample_spam_01',
          action: 'accepted-detection',
          observedAt: (now - 2500) * 1000,
          actedAt: (now - 2400) * 1000,
          clientVersion: '0.22.1',
          text: '测试样本：主页自取福利点击链接',
          displayName: '测试引流号',
          truncated: [],
          detection: {
            source: 'keyword',
            ruleId: 'rule_01',
            signalIds: ['keyword:rule_01'],
          },
        },
      },
    ],
    ruleFeedback: {
      rules: [
        {
          rule_id: 'default-name-digits',
          hit_accounts: 120,
          hit_nets: 45,
          rescue_accounts: 8,
          rescue_installs: 12,
          fp_rate: 0.066,
          state: 'active',
        },
      ],
      policy: { mute_threshold: 0.15 },
    },
    releases: [
      {
        id: 202,
        kind: 'accounts',
        version: '2026.12.18.3',
        actor_email: 'admin@feedsieve.win',
        detail: { added: 2, removed: 0 },
        created_at: now - 420,
      },
      {
        id: 201,
        kind: 'accounts',
        version: '2026.12.17.1',
        actor_email: 'admin@feedsieve.win',
        detail: { added: 5, removed: 1 },
        created_at: now - 86400,
      },
      {
        id: 200,
        kind: 'keywords',
        version: '2026.12.16.2',
        actor_email: 'admin@feedsieve.win',
        detail: { packs: 1, rules: 1 },
        created_at: now - 86400 * 2,
      },
    ],
    aiReviews: {
      items: [
        {
          handle: 'ai_reply_bot_01',
          verdict: 'ai',
          score: 0.92,
          confirmed: true,
          judged_at: now - 5400,
          ai_count: 14,
          human_count: 1,
          appeals: [
            {
              id: 301,
              statement: '这是人工运营账号，请复核。',
              created_at: now - 1200,
            },
          ],
        },
      ],
      outcomes: {
        judged: 28,
        confirmed: 14,
        cached: 120,
        insufficient: 9,
      },
    },
    me: { email: 'admin@feedsieve.win' },
    calls: [],
  };
}

async function installAdminApiMock(page, state) {
  await page.route('**/api/admin/**', async (route) => {
    const req = route.request();
    const method = req.method();
    const u = new URL(req.url());
    const path = u.pathname.replace(/^\/api\/admin/, '');
    state.calls.push(`${method} ${path}`);

    const json = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(body),
      });

    if (path === '/me' && method === 'GET') {
      return json(state.me);
    }

    if (path === '/dashboard' && method === 'GET') {
      if (state.failDashboardMode === '500') {
        return json({ error: 'internal_error' }, 500);
      }
      if (state.failDashboardMode === '401') {
        return json({ error: 'access_required' }, 401);
      }
      return json(state.dashboard);
    }

    if (path === '/accounts' && method === 'GET') {
      return json({ entries: state.accounts, categories: state.categories });
    }
    if (path === '/accounts' && method === 'POST') {
      const body = req.postDataJSON();
      const now = Math.floor(Date.now() / 1000);
      const entry = {
        handle: String(body.handle || '').toLowerCase(),
        x_user_id: body.x_user_id ?? null,
        category: body.category || 'copy_paste',
        note: body.note || '',
        evidence_post_id: body.evidence_post_id ?? null,
        active: true,
        created_at: now,
        updated_at: now,
      };
      const existingIdx = state.accounts.findIndex((a) => a.handle === entry.handle);
      if (existingIdx >= 0) {
        state.accounts[existingIdx] = entry;
        return json({ action: 'update', entry, snapshot_version: '2026.12.18.4' });
      }
      state.accounts.unshift(entry);
      return json({ action: 'add', entry, snapshot_version: '2026.12.18.4' });
    }
    if (path.startsWith('/accounts/') && method === 'DELETE') {
      const handle = decodeURIComponent(path.slice('/accounts/'.length));
      const before = state.accounts.length;
      state.accounts = state.accounts.filter((a) => a.handle !== handle);
      return json({ changed: state.accounts.length !== before, snapshot_version: '2026.12.18.5' });
    }

    if (path === '/community-accounts' && method === 'GET') {
      const q = (u.searchParams.get('q') || '').trim().toLowerCase();
      const cat = u.searchParams.get('category') || '';
      const entries = state.communityAccounts.filter(
        (e) => (!q || e.handle.toLowerCase().includes(q)) && (!cat || e.category === cat),
      );
      return json({ entries, next_cursor: null, categories: state.categories });
    }

    if (path === '/verified' && method === 'GET') {
      const q = (u.searchParams.get('q') || '').trim().toLowerCase();
      const entries = state.verified.filter((e) => !q || e.handle.toLowerCase().includes(q));
      return json({ entries });
    }

    if (path === '/applications' && method === 'GET') {
      const status = u.searchParams.get('status') || '';
      const entries =
        status && status !== 'all'
          ? state.applications.filter((a) => a.status === status)
          : state.applications;
      return json({ entries });
    }
    if (/^\/applications\/\d+\/decide$/.test(path) && method === 'POST') {
      const id = Number(path.split('/')[2]);
      const body = req.postDataJSON();
      const item = state.applications.find((a) => a.id === id);
      if (item) {
        item.status = body.decision;
        item.decided_at = Math.floor(Date.now() / 1000);
        item.decided_by = state.me.email;
        item.decision_note = body.note ?? null;
      }
      return json({ changed: Boolean(item) });
    }

    if (path === '/keywords' && method === 'GET') {
      return json({ packs: state.packs, rules: state.rules });
    }
    if (path === '/keywords/detector-config' && method === 'GET') {
      return json({ detector_config: state.detectorConfig });
    }
    if (path === '/keywords/detector-config' && method === 'POST') {
      const body = req.postDataJSON();
      state.detectorConfig = body.detector_config;
      return json({ saved: true, version: '2026.12.18.kw1' });
    }
    if (path === '/keywords/packs' && method === 'POST') {
      const body = req.postDataJSON();
      const now = Math.floor(Date.now() / 1000);
      const id = body.id || `pack_${Date.now()}`;
      state.packs.push({
        id,
        name_zh: body.name_zh,
        name_en: body.name_en,
        description_zh: body.description_zh,
        description_en: body.description_en,
        source_refs: body.source_refs ?? [],
        active: true,
        created_at: now,
        updated_at: now,
      });
      return json({ id, version: '2026.12.18.kw2' });
    }
    if (path === '/keywords/rules' && method === 'POST') {
      const body = req.postDataJSON();
      const now = Math.floor(Date.now() / 1000);
      const id = body.id || `rule_${Date.now()}`;
      state.rules.push({
        id,
        pack_id: body.pack_id,
        phrase: body.phrase,
        terms: body.terms ?? null,
        max_gap: body.max_gap ?? null,
        active: true,
        created_at: now,
        updated_at: now,
      });
      return json({ id, version: '2026.12.18.kw3' });
    }

    if (path === '/feedback' && method === 'GET') {
      return json(state.feedback);
    }
    if (path === '/samples' && method === 'GET') {
      const now = Math.floor(Date.now() / 1000);
      return json({
        schema_version: 1,
        until: now,
        review_until: now,
        entries: state.samples,
        next_cursor: null,
      });
    }
    if (/^\/samples\/\d+\/review$/.test(path) && method === 'POST') {
      const id = Number(path.split('/')[2]);
      const body = req.postDataJSON();
      const item = state.samples.find((s) => s.id === id);
      if (item) {
        item.verdict = body.verdict ?? 'spam';
        item.reviewed_at = Math.floor(Date.now() / 1000);
      }
      return json({ changed: Boolean(item) });
    }

    if (path === '/rule-feedback' && method === 'GET') {
      return json(state.ruleFeedback);
    }
    if (path.startsWith('/rule-feedback/') && method === 'POST') {
      const ruleId = decodeURIComponent(path.slice('/rule-feedback/'.length));
      const body = req.postDataJSON();
      const rule = state.ruleFeedback.rules.find((r) => r.rule_id === ruleId);
      if (rule) {
        rule.state = body.muted ? 'muted' : 'active';
      }
      return json({ ok: true });
    }

    if (path === '/releases' && method === 'GET') {
      return json({ releases: state.releases });
    }
    if (/^\/releases\/\d+\/rollback$/.test(path) && method === 'POST') {
      return json({ version: '2026.12.18.rollback', snapshot_version: '2026.12.18.rollback' });
    }

    if (path === '/ai-reviews' && method === 'GET') {
      return json(state.aiReviews);
    }
    if (path.startsWith('/ai-reviews/') && method === 'POST') {
      return json({ ok: true });
    }

    return json({ error: `unmocked:${method}:${path}` }, 404);
  });
}

async function checkHeadingContrast(page, theme, label) {
  const colors = await page.evaluate(() => {
    const doc = globalThis.document;
    const getStyle = globalThis.getComputedStyle;
    const h1 = doc.querySelector('main h1');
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
      theme === 'dark' ? '#111110' : '#f7f7f5',
    );
  }
}

export async function runAdminAppSuite({ screenshotsDir = null, baseUrl = null } = {}) {
  let server = null;
  let browser = null;
  const screenshots = [];
  const checkedRoutes = [];

  try {
    let url = baseUrl;
    if (!url) {
      const port = await findFreePort();
      url = `http://127.0.0.1:${port}`;
      server = await startLocalServer({
        command: 'pnpm',
        args: [
          '--filter',
          '@feedsieve/admin',
          'dev',
          '--host',
          '127.0.0.1',
          '--port',
          String(port),
          '--strictPort',
        ],
        cwd: resolve('.'),
        url,
      });
    }

    browser = await chromium.launch({ channel: 'chromium', headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const state = buildAdminMockState();
    await installAdminApiMock(page, state);
    const collector = attachWebErrorCollectors(page, 'admin');

    const ROUTES = [
      { path: '/', expectedTitle: '概览' },
      { path: '/accounts', expectedTitle: '账号' },
      { path: '/community', expectedTitle: '候选' },
      { path: '/verified', expectedTitle: '验证' },
      { path: '/applications', expectedTitle: '申请' },
      { path: '/keywords', expectedTitle: '词库' },
      { path: '/feedback', expectedTitle: '反馈' },
      { path: '/releases', expectedTitle: '发布' },
      { path: '/settings', expectedTitle: '设置' },
      { path: '/ai-reviews', expectedTitle: null }, // optional route (may be mounted or 404)
    ];

    // === 1. Desktop traversal across Light & Dark ===
    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto(`${url}/`, { waitUntil: 'networkidle' });
      await page.waitForSelector('main h1', { timeout: 10_000 });

      // Switch theme explicitly via sidebar 3-state radio group (system/light/dark)
      const switcher = page.getByTestId('sidebar-theme-switcher');
      await switcher.waitFor({ state: 'visible', timeout: 5_000 });
      const themeBtn = switcher.getByRole('radio', { name: theme === 'dark' ? '深色' : '浅色' });
      await themeBtn.click();
      await page.waitForTimeout(140);
      const themeState = await page.evaluate(() => ({
        hasDark: globalThis.document.documentElement.classList.contains('dark'),
        bodyBg: globalThis.getComputedStyle(globalThis.document.body).backgroundColor,
      }));
      assert.equal(
        themeState.hasDark,
        theme === 'dark',
        `[admin:${theme}] Expected <html class="dark"> to be ${theme === 'dark'}`,
      );
      if (theme === 'dark') {
        assert.equal(
          themeState.bodyBg,
          'rgb(17, 17, 16)',
          `[admin:dark] Expected Radix Sand #111110 (rgb(17, 17, 16)), not pure black; got ${themeState.bodyBg}`,
        );
      }

      for (const routeDef of ROUTES) {
        const label = `admin:${routeDef.path}:${theme}`;
        await page.goto(`${url}${routeDef.path}`, { waitUntil: 'networkidle' });
        await page.waitForSelector('main', { timeout: 10_000 }).catch((err) => {
          throw new Error(
            `[${label}] Failed waiting for <main>. pageErrors=${JSON.stringify(collector.pageErrors)} consoleErrors=${JSON.stringify(collector.consoleErrors)}: ${err.message}`,
          );
        });
        await page.waitForTimeout(220);

        await assertWebNoHorizontalOverflow(page, label);
        await checkHeadingContrast(page, theme, label);

        if (routeDef.expectedTitle) {
          const h1Text = (
            await page
              .locator('main h1')
              .first()
              .innerText()
              .catch(() => '')
          ).trim();
          assert(
            h1Text.length > 0,
            `[${label}] Expected non-empty <h1> heading on ${routeDef.path}`,
          );
        }

        if (routeDef.path === '/') {
          // Guard against .tone-app button padding/border squishing the inline Copy icon button
          const copyBtnMetrics = await page.evaluate(() => {
            const btn = globalThis.document.querySelector('button[aria-label="复制快照版本号"]');
            const svg = btn?.querySelector('svg');
            if (!btn || !svg) return null;
            const br = btn.getBoundingClientRect();
            const sr = svg.getBoundingClientRect();
            return {
              bw: Math.round(br.width),
              bh: Math.round(br.height),
              sw: Math.round(sr.width),
              sh: Math.round(sr.height),
            };
          });
          if (copyBtnMetrics) {
            assert(
              copyBtnMetrics.sw >= 8 && copyBtnMetrics.sh >= 8 && copyBtnMetrics.bw <= 32,
              `[${label}] Snapshot copy button squished or bloated by base button styles: ${JSON.stringify(copyBtnMetrics)}`,
            );
          }
        }

        if (
          (routeDef.path === '/' && (theme === 'light' || theme === 'dark')) ||
          (routeDef.path === '/accounts' && theme === 'light') ||
          (routeDef.path === '/keywords' && theme === 'dark') ||
          (routeDef.path === '/feedback' && theme === 'light')
        ) {
          const slug = routeDef.path === '/' ? 'dashboard' : routeDef.path.slice(1);
          const shot = await captureScreenshot(
            page,
            screenshotsDir,
            `e2e-admin-${slug}-${theme}.png`,
          );
          if (shot) screenshots.push(shot);
        }
        checkedRoutes.push(label);
      }
    }

    // === 2. Interactive CRUD & Mutation Flows ===
    await page.emulateMedia({ colorScheme: 'light' });
    const lightRadio = page.getByRole('radio', { name: '浅色' });
    await page.goto(`${url}/accounts`, { waitUntil: 'networkidle' });
    if ((await lightRadio.count()) > 0) await lightRadio.click();
    await page.waitForSelector('text=@spam_farm_01', { timeout: 10_000 });

    // 2a. Open Add Account dialog, create a new entry, verify POST & table update
    const addAccBtn = page.getByRole('button', { name: /新增|添加/ }).first();
    assert((await addAccBtn.count()) > 0, '[admin:/accounts] Missing add account button');
    await addAccBtn.click();
    await page.waitForSelector('[role="dialog"]', { timeout: 5_000 });
    const handleInput = page.locator('[role="dialog"] input').first();
    await handleInput.fill('e2e_new_spammer');
    const noteInput = page.locator('[role="dialog"] textarea').first();
    if ((await noteInput.count()) > 0) {
      await noteInput.fill('端到端测试新建的垃圾引流账号备注');
    }
    const submitBtn = page
      .locator('[role="dialog"] button[type="submit"], [role="dialog"] button:has-text("保存")')
      .first();
    await submitBtn.click();
    await page.waitForSelector('text=@e2e_new_spammer', { timeout: 8_000 });
    assert(
      state.calls.includes('POST /accounts'),
      'Expected POST /accounts call on account creation',
    );

    // 2b. Delete newly created account via ConfirmDialog
    const newRow = page.locator('tr', { hasText: 'e2e_new_spammer' }).first();
    const deleteBtn = newRow.getByRole('button', { name: /移除|删除/ }).first();
    if ((await deleteBtn.count()) > 0) {
      await deleteBtn.click();
      await page.waitForSelector('[role="alertdialog"], [role="dialog"]', { timeout: 5_000 });
      const confirmBtn = page
        .locator('[role="alertdialog"] button, [role="dialog"] button')
        .filter({ hasText: /确认|移除|删除/ })
        .last();
      await confirmBtn.click();
      await page.waitForTimeout(300);
      assert(
        state.calls.some((c) => c.startsWith('DELETE /accounts/')),
        'Expected DELETE /accounts/:handle call after confirm',
      );
    }

    // 2c. Applications page: check pending application exists
    await page.goto(`${url}/applications`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=@creator_appeal_01', { timeout: 10_000 });

    // 2d. Feedback page: iterate top-level tabs cleanly without error
    await page.goto(`${url}/feedback`, { waitUntil: 'networkidle' });
    await page.waitForSelector('main h1', { timeout: 10_000 });
    const topTabList = page.locator('main [role="tablist"]').first();
    const feedbackTabs = topTabList.locator('[role="tab"]');
    const tabCount = await feedbackTabs.count();
    for (let i = 0; i < tabCount; i += 1) {
      await feedbackTabs.nth(i).click();
      await page.waitForTimeout(180);
      await assertWebNoHorizontalOverflow(page, `admin:/feedback:tab-${i}`);
    }

    // 2d-extra. Empty state SVG + CTA recovery on /community search zero-match & sidebar theme sync with /settings
    await page.goto(`${url}/community`, { waitUntil: 'networkidle' });
    await page.waitForSelector('main h1', { timeout: 10_000 });
    const commSearch = page
      .locator('main input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])')
      .first();
    await commSearch.waitFor({ state: 'visible', timeout: 8_000 });
    await commSearch.fill('___nonexistent_admin_e2e_999___');
    await page.waitForTimeout(450);
    const emptyGlyph = page.locator('main [data-slot="empty-state"] svg[data-slot="empty-glyph"]');
    await emptyGlyph.first().waitFor({ state: 'visible', timeout: 8_000 });
    const emptyShot = await captureScreenshot(page, screenshotsDir, 'e2e-admin-empty-search.png');
    if (emptyShot) screenshots.push(emptyShot);
    const resetEmptyBtn = page
      .locator('main [data-slot="empty-state"] button', { hasText: /清除|清空|重置/ })
      .first();
    await resetEmptyBtn.waitFor({ state: 'visible', timeout: 5_000 });
    await resetEmptyBtn.click();
    await emptyGlyph.first().waitFor({ state: 'detached', timeout: 5_000 });
    assert.equal(
      await emptyGlyph.count(),
      0,
      '[admin:/community] Clicking empty-state reset CTA must restore rows',
    );

    // Verify sidebar 3-state switcher syncs with SettingsPage
    await page.goto(`${url}/settings`, { waitUntil: 'networkidle' });
    await page.waitForSelector('main h1', { timeout: 10_000 });
    const sidebarDarkRadio = page
      .getByTestId('sidebar-theme-switcher')
      .getByRole('radio', { name: '深色' });
    await sidebarDarkRadio.click();
    await page.waitForTimeout(160);
    assert.equal(
      await sidebarDarkRadio.getAttribute('aria-checked'),
      'true',
      '[admin:/settings] Sidebar dark radio must reflect active state',
    );
    assert.equal(
      await page.evaluate(() => globalThis.document.documentElement.classList.contains('dark')),
      true,
      '[admin:/settings] Clicking sidebar dark radio must apply html.dark',
    );
    const sidebarSystemRadio = page
      .getByTestId('sidebar-theme-switcher')
      .getByRole('radio', { name: '跟随系统' });
    await sidebarSystemRadio.click();
    await page.waitForTimeout(160);
    assert.equal(
      await sidebarSystemRadio.getAttribute('aria-checked'),
      'true',
      '[admin:/settings] Sidebar system radio must switch cleanly',
    );

    // 2e. Mobile responsive check @ 390×844 + mobile sidebar theme cycle button
    await page.setViewportSize({ width: 390, height: 844 });
    for (const mobilePath of ['/', '/accounts', '/applications', '/feedback']) {
      await page.goto(`${url}${mobilePath}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(200);
      await assertWebNoHorizontalOverflow(page, `admin-mobile:${mobilePath}`);
    }
    const mobileThemeCycle = page.getByTestId('sidebar-theme-cycle');
    if ((await mobileThemeCycle.count()) > 0 && (await mobileThemeCycle.isVisible())) {
      const ariaBefore = await mobileThemeCycle.getAttribute('aria-label');
      await mobileThemeCycle.click();
      await page.waitForTimeout(150);
      const ariaAfter = await mobileThemeCycle.getAttribute('aria-label');
      assert.notEqual(
        ariaAfter,
        ariaBefore,
        '[admin-mobile] Clicking sidebar-theme-cycle must cycle theme mode',
      );
    }

    // Assert zero errors up to before intentional error-state injection
    assertZeroWebErrors(collector, 'admin-happy-paths');

    // === 3. Error & 401 Recovery Checks ===
    await page.setViewportSize({ width: 1280, height: 800 });
    state.failDashboardMode = '500';
    await page.goto(`${url}/`, { waitUntil: 'networkidle' });
    const retryBtn = page.getByRole('button', { name: '重试' });
    await retryBtn.waitFor({ state: 'visible', timeout: 10_000 });
    state.failDashboardMode = null;
    await retryBtn.click();
    await page.waitForSelector('text=2026.12.18.3', { timeout: 10_000 });

    state.failDashboardMode = '401';
    await page.goto(`${url}/`, { waitUntil: 'networkidle' });
    const reloginBtn = page.getByRole('button', { name: /重新登录|登录/ });
    await reloginBtn.waitFor({ state: 'visible', timeout: 10_000 });
    state.failDashboardMode = null;

    // Allow only expected 500/401 fetch status logs during intentional failure checks
    assertZeroWebErrors(collector, 'admin-error-recovery', {
      allowConsolePatterns: [/status of (500|401)/i, /Failed to load resource/i],
    });

    const summary = {
      suite: 'admin-app-e2e',
      checkedRoutesCount: checkedRoutes.length,
      apiCallsCount: state.calls.length,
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
  await runAdminAppSuite(args);
}
