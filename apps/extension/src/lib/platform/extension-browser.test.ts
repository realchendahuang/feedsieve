import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveExtensionBrowser, wrapMessageListener } from './extension-browser';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('extension-browser', () => {
  it('prefers globalThis.browser with runtime.id, falls back to globalThis.chrome, and supports minimal mocks', () => {
    const chromeApi = { runtime: { id: 'chrome-ext' } };
    vi.stubGlobal('browser', undefined);
    vi.stubGlobal('chrome', chromeApi);
    expect(resolveExtensionBrowser()).toBe(chromeApi);

    const browserApi = { runtime: { id: 'firefox-ext' } };
    vi.stubGlobal('browser', browserApi);
    expect(resolveExtensionBrowser()).toBe(browserApi);

    // Vitest mock 常见不含 runtime.id
    const mockBrowser = { storage: { local: {} } };
    vi.stubGlobal('browser', mockBrowser);
    vi.stubGlobal('chrome', undefined);
    expect(resolveExtensionBrowser()).toBe(mockBrowser);
  });

  it('keeps ignored messages synchronous without stealing the channel', () => {
    const sendResponse = vi.fn();
    const wrapped = wrapMessageListener(() => undefined);
    expect(wrapped({ type: 'other' }, { id: 'ext' }, sendResponse)).toBeUndefined();
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it('uses sendResponse + return true for Promise replies when sendResponse is supplied (Chrome ≤146)', async () => {
    const sendResponse = vi.fn();
    const wrapped = wrapMessageListener(() => Promise.resolve({ ok: true }));
    expect(wrapped({ type: 'ping' }, { id: 'ext' }, sendResponse)).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(sendResponse).toHaveBeenCalledWith({ ok: true });
  });

  it('returns undefined via sendResponse when async handler rejects', async () => {
    const sendResponse = vi.fn();
    const wrapped = wrapMessageListener(() => Promise.reject(new Error('boom')));
    expect(wrapped({ type: 'ping' }, { id: 'ext' }, sendResponse)).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(sendResponse).toHaveBeenCalledWith(undefined);
  });

  it('responds synchronously when a non-Promise value is returned with sendResponse', () => {
    const sendResponse = vi.fn();
    const wrapped = wrapMessageListener(() => ({ ok: false }));
    expect(wrapped({ type: 'ping' }, { id: 'ext' }, sendResponse)).toBe(false);
    expect(sendResponse).toHaveBeenCalledWith({ ok: false });
  });

  it('returns the Promise directly when sendResponse is omitted (unit test calls)', async () => {
    const wrapped = wrapMessageListener(() => Promise.resolve('direct'));
    expect(await wrapped({ type: 'ping' }, { id: 'ext' })).toBe('direct');
  });
});
