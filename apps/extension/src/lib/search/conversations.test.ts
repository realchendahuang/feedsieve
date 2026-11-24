// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { buildConversationQuery, conversationSearchUrl, readDomSelfHandle } from './conversations';

describe('conversations search builder', () => {
  it('builds a clean bidirectional reply query and enforces f=live', () => {
    expect(buildConversationQuery('@MeUser', 'Alice_Dev')).toBe(
      '(from:meuser to:alice_dev) OR (from:alice_dev to:meuser)',
    );

    const url = conversationSearchUrl('meuser', 'alice_dev');
    expect(url).not.toBeNull();
    const parsed = new URL(url!);
    expect(parsed.origin).toBe('https://x.com');
    expect(parsed.pathname).toBe('/search');
    expect(parsed.searchParams.get('f')).toBe('live');
    expect(parsed.searchParams.get('src')).toBe('typed_query');
    expect(parsed.searchParams.get('q')).toBe(
      '(from:meuser to:alice_dev) OR (from:alice_dev to:meuser)',
    );
  });

  it('returns null for self-profile, empty, or invalid handles', () => {
    expect(buildConversationQuery('alice', 'ALICE')).toBeNull();
    expect(buildConversationQuery(null, 'alice')).toBeNull();
    expect(buildConversationQuery('me', '')).toBeNull();
    expect(buildConversationQuery('me', 'not a handle!')).toBeNull();
    expect(conversationSearchUrl('alice', 'alice')).toBeNull();
  });

  it('expands up to 2 deduplicated target previous handles in to: clause', () => {
    const query = buildConversationQuery('me', 'alice_new', {
      targetAliases: ['alice_old1', 'alice_new', 'me', '@alice_old2', 'alice_old3'],
    });
    expect(query).toBe(
      '(from:me (to:alice_new OR to:alice_old1 OR to:alice_old2)) OR (from:alice_new to:me)',
    );
  });

  it('supports mentions scope including previous handles', () => {
    const query = buildConversationQuery('me', 'alice', {
      scope: 'mentions',
      targetAliases: ['alice_prev'],
    });
    expect(query).toBe('(from:me (@alice OR @alice_prev)) OR (from:alice @me)');
  });

  it('reads self handle passively from AppTabBar_Profile_Link', () => {
    document.body.innerHTML =
      '<a data-testid="AppTabBar_Profile_Link" href="/My_Handle">Profile</a>';
    expect(readDomSelfHandle()).toBe('my_handle');

    document.body.innerHTML = '<a data-testid="AppTabBar_Profile_Link" href="/home">Home</a>';
    expect(readDomSelfHandle()).toBeNull();

    document.body.replaceChildren();
    expect(readDomSelfHandle()).toBeNull();
  });
});
