import { describe, expect, it } from 'vitest';
import {
  parseAboutAccountQuery,
  parseAboutProfileFromUserResult,
  parseXApiResponse,
} from './parse';

describe('parseAboutProfileFromUserResult & AboutAccountQuery', () => {
  it('parses standard AboutAccountQuery user_result_by_screen_name fields', () => {
    const body = {
      data: {
        user_result_by_screen_name: {
          result: {
            rest_id: '123456',
            core: {
              screen_name: 'alice',
              created_at_ms: 1700000000000,
            },
            about_profile: {
              account_based_in: '  Japan  ',
              is_location_accurate: true,
              signup_source: '  Web App  ',
              username_changes: { count: 3 },
            },
          },
        },
      },
    };
    const parsed = parseAboutAccountQuery(body);
    expect(parsed.matchedEndpoints).toContain('AboutAccountQuery');
    expect(parsed.aboutProfiles).toEqual([
      {
        handle: 'alice',
        xUserId: '123456',
        accountBasedIn: 'Japan',
        isLocationAccurate: true,
        signupSource: 'Web App',
        createdAt: 1700000000000,
        usernameChangesCount: 3,
      },
    ]);
  });

  it('supports source fallback, string username_changes_count, legacy created_at, and truncation', () => {
    const parsed = parseAboutProfileFromUserResult({
      rest_id: 'not-numeric',
      legacy: {
        screen_name: 'bob',
        created_at: 'Wed Oct 10 20:19:24 +0000 2018',
      },
      about_profile: {
        account_based_in: 'A'.repeat(120),
        is_location_accurate: false,
        source: 'B'.repeat(100),
        username_changes_count: '12',
      },
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.handle).toBe('bob');
    expect(parsed?.xUserId).toBeUndefined();
    expect(parsed?.accountBasedIn).toBe('A'.repeat(80));
    expect(parsed?.isLocationAccurate).toBe(false);
    expect(parsed?.signupSource).toBe('B'.repeat(64));
    expect(parsed?.usernameChangesCount).toBe(12);
    expect(parsed?.createdAt).toBe(Date.parse('Wed Oct 10 20:19:24 +0000 2018'));
  });

  it('drops invalid or negative created_at and username_changes values safely', () => {
    const parsed = parseAboutProfileFromUserResult({
      core: {
        screen_name: 'charlie',
        created_at_ms: -100,
      },
      about_profile: {
        account_based_in: 'Germany',
        username_changes: { count: -2 },
      },
    });
    expect(parsed).toEqual({
      handle: 'charlie',
      accountBasedIn: 'Germany',
    });
  });

  it('returns null for missing, empty, or handleless about_profile payloads', () => {
    expect(parseAboutProfileFromUserResult(null)).toBeNull();
    expect(parseAboutProfileFromUserResult({})).toBeNull();
    expect(
      parseAboutProfileFromUserResult({
        core: { screen_name: 'alice' },
        about_profile: {},
      }),
    ).toBeNull();
    expect(
      parseAboutProfileFromUserResult({
        about_profile: { account_based_in: 'US' },
      }),
    ).toBeNull();
    expect(
      parseAboutProfileFromUserResult({
        core: { screen_name: 'alice' },
        about_profile: { account_based_in: '   ', username_changes: { count: Number.NaN } },
      }),
    ).toBeNull();
  });

  it('extracts inline about_profile from UserByScreenName responses alongside user data', () => {
    const body = {
      data: {
        user: {
          result: {
            rest_id: '98765',
            core: { screen_name: 'dave', created_at_ms: 1650000000000 },
            legacy: {
              screen_name: 'dave',
              name: 'Dave',
              followers_count: 100,
            },
            about_profile: {
              account_based_in: 'Canada',
              is_location_accurate: true,
              source: 'iOS App',
              username_changes: { count: 0 },
            },
          },
        },
      },
    };
    const parsed = parseXApiResponse('https://x.com/i/api/graphql/xyz/UserByScreenName', body);
    expect(parsed.matchedEndpoints).toContain('UserByScreenName');
    expect(parsed.users).toHaveLength(1);
    expect(parsed.users[0]?.handle).toBe('dave');
    expect(parsed.aboutProfiles).toEqual([
      {
        handle: 'dave',
        xUserId: '98765',
        accountBasedIn: 'Canada',
        isLocationAccurate: true,
        signupSource: 'iOS App',
        createdAt: 1650000000000,
        usernameChangesCount: 0,
      },
    ]);
  });

  it('supports data.user.result fallback in AboutAccountQuery', () => {
    const parsed = parseXApiResponse('https://x.com/i/api/graphql/abc/AboutAccountQuery', {
      data: {
        user: {
          result: {
            core: { screen_name: 'eve' },
            about_profile: {
              account_based_in: 'UK',
              is_location_accurate: false,
            },
          },
        },
      },
    });
    expect(parsed.matchedEndpoints).toContain('AboutAccountQuery');
    expect(parsed.aboutProfiles).toEqual([
      {
        handle: 'eve',
        accountBasedIn: 'UK',
        isLocationAccurate: false,
      },
    ]);
  });

  it('keeps both users and aboutProfiles on bare /graphql payloads containing both', () => {
    const parsed = parseXApiResponse('https://x.com/graphql', {
      data: {
        user_result_by_screen_name: {
          result: {
            rest_id: '424242',
            core: { screen_name: 'frank', created_at_ms: 1700000000000 },
            legacy: {
              screen_name: 'frank',
              name: 'Frank',
              followers_count: 250,
              friends_count: 30,
            },
            about_profile: {
              account_based_in: 'Japan',
              is_location_accurate: true,
              username_changes: { count: 1 },
            },
          },
        },
      },
    });
    expect(parsed.users).toHaveLength(1);
    expect(parsed.users[0]?.handle).toBe('frank');
    expect(parsed.aboutProfiles).toEqual([
      {
        handle: 'frank',
        xUserId: '424242',
        accountBasedIn: 'Japan',
        isLocationAccurate: true,
        createdAt: 1700000000000,
        usernameChangesCount: 1,
      },
    ]);
  });
});
