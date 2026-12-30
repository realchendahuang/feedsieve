// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { readSelfIdentityFromDom } from './studio-ingest';

afterEach(() => {
  document.body.replaceChildren();
});

describe('readSelfIdentityFromDom', () => {
  it('支持旧版 SideNav_AccountSwitcher_Button 读取当前账号信息', () => {
    document.body.innerHTML = `
      <header role="banner">
        <button data-testid="SideNav_AccountSwitcher_Button">
          <img src="https://pbs.twimg.com/profile_images/1/avatar.jpg" />
          <div><span>Alice Dev</span>\n<span>@AliceDev</span></div>
        </button>
      </header>`;
    expect(readSelfIdentityFromDom()).toEqual({
      handle: 'alicedev',
      displayName: 'Alice Dev',
      avatarUrl: 'https://pbs.twimg.com/profile_images/1/avatar.jpg',
    });
  });

  it('2026-12 新版 x-web 无 data-testid 时从左导航 <nav> 账号切换按钮兜底提取且不误认 <main> 内推文', () => {
    document.body.innerHTML = `
      <nav>
        <button data-slot="xds-menu-trigger" aria-haspopup="menu">
          <img src="https://pbs.twimg.com/profile_images/2/new_avatar.jpg" />
          <div><span>Bob XDS</span>\n<span>@bob_xds</span></div>
        </button>
      </nav>
      <main>
        <article>
          <button>
            <img src="https://pbs.twimg.com/profile_images/3/other.jpg" />
            <span>@other_user</span>
          </button>
        </article>
      </main>`;
    expect(readSelfIdentityFromDom()).toEqual({
      handle: 'bob_xds',
      displayName: 'Bob XDS',
      avatarUrl: 'https://pbs.twimg.com/profile_images/2/new_avatar.jpg',
    });
  });
});
