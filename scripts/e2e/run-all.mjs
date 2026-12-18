/**
 * Unified Playwright E2E orchestrator for FeedSieve (extension + community site + admin app).
 *
 * Usage:
 *   pnpm e2e:extension
 *   node scripts/e2e/run-all.mjs --only popup,content --screenshots-dir /tmp/shots
 *   node scripts/e2e/run-all.mjs --only admin,site --screenshots-dir /tmp/shots
 *   node scripts/e2e/run-all.mjs --only popup,content,smoke,admin,site --screenshots-dir /tmp/shots
 *   node scripts/e2e/run-all.mjs --no-smoke --skip-brand-check
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { runAdminAppSuite } from './admin-app-e2e.mjs';
import { runCommunitySiteSuite } from './community-site-e2e.mjs';
import { runContentOverlaysSuite } from './content-overlays-themes.mjs';
import { EXTENSION_OUTPUT_DIR, parseCliArgs } from './helpers/mv3-harness.mjs';
import { runPopupSuite } from './popup-visual-and-flows.mjs';

const LEGACY_SMOKES = [
  'scripts/smoke-extension-runtime.mjs',
  'scripts/smoke-redesign-e2e.mjs',
  'scripts/smoke-ai-fill-reply.mjs',
];

function runNodeScript(relPath) {
  const fullPath = resolve(relPath);
  const start = Date.now();
  const result = spawnSync(process.execPath, [fullPath], {
    stdio: 'inherit',
    env: process.env,
  });
  const durationMs = Date.now() - start;
  if (result.status !== 0) {
    throw new Error(`Smoke script failed (${result.status}): ${relPath}`);
  }
  return { suite: relPath, durationMs, passed: true };
}

async function main() {
  const args = parseCliArgs();
  const selected = args.only ? new Set(args.only) : new Set(['popup', 'content', 'smoke']);
  if (args.noSmoke) selected.delete('smoke');

  const needsExtension = selected.has('popup') || selected.has('content') || selected.has('smoke');
  if (needsExtension && !existsSync(resolve(EXTENSION_OUTPUT_DIR, 'manifest.json'))) {
    throw new Error(
      `Missing built Chrome MV3 extension at ${EXTENSION_OUTPUT_DIR}. Run "pnpm build:extension" first.`,
    );
  }

  const results = [];
  const startedAt = Date.now();

  if (selected.has('popup')) {
    const t0 = Date.now();
    const res = await runPopupSuite({
      screenshotsDir: args.screenshotsDir,
      skipBrandCheck: args.skipBrandCheck,
    });
    results.push({ ...res, durationMs: Date.now() - t0 });
  }

  if (selected.has('content')) {
    const t0 = Date.now();
    const res = await runContentOverlaysSuite({
      screenshotsDir: args.screenshotsDir,
    });
    results.push({ ...res, durationMs: Date.now() - t0 });
  }

  if (selected.has('smoke')) {
    for (const script of LEGACY_SMOKES) {
      results.push(runNodeScript(script));
    }
  }

  if (selected.has('admin')) {
    const t0 = Date.now();
    const res = await runAdminAppSuite({
      screenshotsDir: args.screenshotsDir,
    });
    results.push({ ...res, durationMs: Date.now() - t0 });
  }

  if (selected.has('site')) {
    const t0 = Date.now();
    const res = await runCommunitySiteSuite({
      screenshotsDir: args.screenshotsDir,
    });
    results.push({ ...res, durationMs: Date.now() - t0 });
  }

  console.log(
    JSON.stringify(
      {
        runner: 'e2e:extension',
        totalDurationMs: Date.now() - startedAt,
        suitesPassed: results.length,
        screenshotsDir: args.screenshotsDir,
        results,
        passed: true,
      },
      null,
      2,
    ),
  );
}

await main();
