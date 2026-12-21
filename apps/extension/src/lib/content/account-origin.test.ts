// @vitest-environment happy-dom
import { defaultGraphqlQueryRegistry, X_WEB_BEARER } from '@feedsieve/x-adapter';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACCOUNT_ORIGIN_CACHE_KEY,
  fetchAboutProfileOnce,
  getCachedAccountOrigin,
  loadAccountOriginCache,
  recordAboutProfiles,
} from './account-origin';

let stored: Record<string, unknown>;

beforeEach(() => {
  stored = {};
  vi.spyOn(document, 'cookie', 'get').mockReturnValue('ct0=csrf_token_abc');
  vi.stubGlobal('browser', {
    storage: {
      local: {
        get: vi.fn(async (key: string) =>
          key in stored ? { [key]: structuredClone(stored[key]) } : {},
        ),
        set: vi.fn(async (patch: Record<string, unknown>) => {
          Object.assign(stored, structuredClone(patch));
        }),
      },
    },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('account-origin auth & cache merge', () => {
  it('fetchAboutProfileOnce carries Authorization X_WEB_BEARER and AbortSignal', async () => {
    defaultGraphqlQueryRegistry.register({
      operationName: 'AboutAccountQuery',
      queryId: 'qid_about_123',
    });
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: {
              user_result_by_screen_name: {
                result: {
                  rest_id: '998877',
                  core: { screen_name: 'origin_user' },
                  about_profile: {
                    account_based_in: 'Japan',
                    is_location_accurate: true,
                    signup_source: 'Japan App Store',
                  },
                },
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await fetchAboutProfileOnce('origin_user');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.origin.accountBasedIn).toBe('Japan');
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(X_WEB_BEARER);
    expect(headers['x-csrf-token']).toBe('csrf_token_abc');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('recordAboutProfiles merges with existing storage.local entries without wiping prior cache', async () => {
    const now = Date.now();
    stored[ACCOUNT_ORIGIN_CACHE_KEY] = {
      existing_account: {
        handle: 'existing_account',
        accountBasedIn: 'Singapore',
        fetchedAt: now - 10_000,
      },
    };

    recordAboutProfiles([{ handle: 'new_account', accountBasedIn: 'Canada' }], now);
    await new Promise((r) => setTimeout(r, 20));
    await loadAccountOriginCache();

    expect(getCachedAccountOrigin('existing_account')?.accountBasedIn).toBe('Singapore');
    expect(getCachedAccountOrigin('new_account')?.accountBasedIn).toBe('Canada');
    const persisted = stored[ACCOUNT_ORIGIN_CACHE_KEY] as Record<
      string,
      { accountBasedIn?: string }
    >;
    expect(persisted.existing_account?.accountBasedIn).toBe('Singapore');
    expect(persisted.new_account?.accountBasedIn).toBe('Canada');
  });
});
