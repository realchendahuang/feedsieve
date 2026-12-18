/**
 * Shared local dev-server spawner & web-page assertions for community-api and admin E2E suites.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

/** Find an ephemeral unused TCP port on 127.0.0.1. */
export function findFreePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close(() => resolvePort(port));
    });
  });
}

/**
 * Start a Vite dev server (or similar HTTP server) and wait until `readyUrl` responds.
 * Returns `{ url, stop }` where `stop()` forcefully tears down the process tree.
 */
export async function startLocalServer({
  command,
  args,
  cwd,
  url,
  env = {},
  timeoutMs = 45_000,
  readyStatuses = [200, 301, 302, 304, 307, 308],
}) {
  const logs = [];
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });

  const pushLog = (prefix) => (chunk) => {
    const line = `${prefix}${String(chunk)}`;
    logs.push(line);
    if (logs.length > 120) logs.shift();
  };
  child.stdout?.on('data', pushLog(''));
  child.stderr?.on('data', pushLog('[stderr] '));

  let exited = false;
  let exitCode = null;
  let resolveExit;
  const exitPromise = new Promise((r) => {
    resolveExit = r;
  });
  child.on('exit', (code) => {
    exited = true;
    exitCode = code;
    resolveExit();
  });

  const stop = async () => {
    if (exited) return;
    try {
      // Negative PID kills the detached process group (pnpm -> vite -> workerd)
      if (child.pid) process.kill(-child.pid, 'SIGTERM');
    } catch {
      try {
        child.kill('SIGTERM');
      } catch {
        // already exited
      }
    }
    await Promise.race([exitPromise, new Promise((r) => setTimeout(r, 4_000))]);
    if (!exited) {
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }
  };

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (exited) {
      throw new Error(
        `Server exited prematurely (code=${exitCode}) before ${url} became ready.\nLogs:\n${logs.join('')}`,
      );
    }
    try {
      const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(1_500) });
      if (readyStatuses.includes(res.status)) {
        return { url, stop, getLogs: () => logs.join('') };
      }
    } catch {
      // still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  await stop();
  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for server at ${url}.\nLogs:\n${logs.join('')}`,
  );
}

/** Attach console/pageerror/hydration warning collectors for web apps. */
export function attachWebErrorCollectors(page, label = 'web') {
  const consoleErrors = [];
  const pageErrors = [];
  const hydrationWarnings = [];

  page.on('console', (msg) => {
    const type = msg.type();
    const text = msg.text();
    const entry = { label, type, text, url: page.url() };
    if (
      /hydrat(ion|ed)|did not match|text content does not match|server-rendered html/i.test(text)
    ) {
      hydrationWarnings.push(entry);
    }
    if (type === 'error') {
      consoleErrors.push(entry);
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push({ label, text: err.message, url: page.url() });
  });

  return {
    consoleErrors,
    pageErrors,
    hydrationWarnings,
    reset() {
      consoleErrors.length = 0;
      pageErrors.length = 0;
      hydrationWarnings.length = 0;
    },
  };
}

export function assertZeroWebErrors(collector, label, { allowConsolePatterns = [] } = {}) {
  assert.equal(
    collector.pageErrors.length,
    0,
    `[${label}] Uncaught pageerror(s): ${JSON.stringify(collector.pageErrors)}`,
  );
  assert.equal(
    collector.hydrationWarnings.length,
    0,
    `[${label}] SSR hydration warning(s): ${JSON.stringify(collector.hydrationWarnings)}`,
  );
  const unexpected = collector.consoleErrors.filter(
    (entry) => !allowConsolePatterns.some((re) => re.test(entry.text)),
  );
  assert.equal(
    unexpected.length,
    0,
    `[${label}] Unexpected console.error(s): ${JSON.stringify(unexpected)}`,
  );
}

/** Assert zero horizontal document overflow at the current viewport. */
export async function assertWebNoHorizontalOverflow(page, label) {
  const overflow = await page.evaluate(() => {
    const doc = globalThis.document;
    const win = globalThis.window;
    return doc.documentElement.scrollWidth - win.innerWidth;
  });
  assert(overflow <= 1, `[${label}] Horizontal document overflow detected: ${overflow}px`);
}
