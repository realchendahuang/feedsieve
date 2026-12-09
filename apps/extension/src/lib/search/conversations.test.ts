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

  it('reads self handle passively on 2026-12 x-web without data-testid', () => {
    // 1. 左侧导航 aria-label 兜底（同时忽略主栏和推文中的同名链接）
    document.body.innerHTML = `
      <header><nav><a aria-label="Profile" href="/XWeb_User">Profile</a></nav></header>
      <main><article><a aria-label="Profile" href="/other_user">Profile</a></article></main>`;
    expect(readDomSelfHandle()).toBe('xweb_user');

    // 2. 中文导航「个人资料」
    document.body.innerHTML = `<header><nav><a aria-label="个人资料" href="/Zh_User">个人资料</a></nav></header>`;
    expect(readDomSelfHandle()).toBe('zh_user');

    // 3. 左下角账号切换按钮（含 .x-avatar 与 @handle），不误读推文内的头像按钮
    document.body.innerHTML = `
      <main><article><button><div class="x-avatar"></div><span>@tweet_author</span></button></article></main>
      <header><button><div class="x-avatar"></div><span>Display Name</span><span>@Switch_Me</span></button></header>`;
    expect(readDomSelfHandle()).toBe('switch_me');

    document.body.replaceChildren();
  });
});
