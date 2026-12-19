import { describe, expect, it } from 'vitest';
import {
  assertLoopbackAddress,
  buildObsidianBookmarkFilename,
  createDefaultLocalBridgeConfig,
  DEFAULT_LOCAL_BRIDGE_CONFIG,
  filterSnapshotByScopes,
  findForbiddenBridgeKey,
  FORBIDDEN_BRIDGE_OPERATIONS,
  isAllowedBridgeScope,
  isLoopbackAddress,
  isValidLoopbackHostHeader,
  LOCAL_BRIDGE_DEFAULT_PORT,
  LOCAL_BRIDGE_HOST,
  LOCAL_BRIDGE_MAX_DRAFT_TEXT_LEN,
  LOCAL_BRIDGE_MAX_DRAFT_TITLE_LEN,
  LOCAL_BRIDGE_SCOPES,
  mergeObsidianNoteSafe,
  normalizeScopes,
  OBSIDIAN_MANAGED_END,
  OBSIDIAN_MANAGED_START,
  renderObsidianMarkdown,
  validateBridgePort,
  validateBridgeToken,
  validateDraftInput,
  validatePairCode,
  type BridgeBookmarkItem,
  type BridgeSnapshotPayload,
} from './index';

describe('local-bridge defaults & constants', () => {
  it('默认配置严格全关闭并锁定 127.0.0.1:41973', () => {
    expect(LOCAL_BRIDGE_HOST).toBe('127.0.0.1');
    expect(LOCAL_BRIDGE_DEFAULT_PORT).toBe(41973);
    expect(LOCAL_BRIDGE_SCOPES).toEqual(['hot', 'bookmarks', 'profile', 'crm', 'studio']);
    expect(FORBIDDEN_BRIDGE_OPERATIONS).toEqual([
      'read_cookies',
      'read_ct0',
      'auto_post',
      'auto_like',
      'auto_follow',
      'auto_block',
    ]);

    expect(DEFAULT_LOCAL_BRIDGE_CONFIG.enabled).toBe(false);
    expect(DEFAULT_LOCAL_BRIDGE_CONFIG.scopes).toEqual([]);
    expect(DEFAULT_LOCAL_BRIDGE_CONFIG.draftChannel.enabled).toBe(false);

    const fresh = createDefaultLocalBridgeConfig();
    fresh.scopes.push('hot');
    expect(createDefaultLocalBridgeConfig().scopes).toEqual([]);
  });
});

describe('pairCode / scope / token / port validators', () => {
  it('validatePairCode 仅接受 6 位数字', () => {
    expect(validatePairCode('000000')).toBe(true);
    expect(validatePairCode('419730')).toBe(true);
    expect(validatePairCode('12345')).toBe(false);
    expect(validatePairCode('1234567')).toBe(false);
    expect(validatePairCode('12345a')).toBe(false);
    expect(validatePairCode(' 123456')).toBe(false);
    expect(validatePairCode(123456)).toBe(false);
    expect(validatePairCode(null)).toBe(false);
  });

  it('isAllowedBridgeScope 与 normalizeScopes 按规范顺序去重并丢弃非法值', () => {
    for (const scope of LOCAL_BRIDGE_SCOPES) {
      expect(isAllowedBridgeScope(scope)).toBe(true);
    }
    expect(isAllowedBridgeScope('cookies')).toBe(false);
    expect(isAllowedBridgeScope('auto_post')).toBe(false);
    expect(isAllowedBridgeScope('HOT')).toBe(false);

    expect(normalizeScopes('studio, hot , bookmarks, invalid, hot, read_ct0')).toEqual([
      'hot',
      'bookmarks',
      'studio',
    ]);
    expect(normalizeScopes(['CRM', 'profile', 'crm', 123, null])).toEqual(['profile', 'crm']);
    expect(normalizeScopes(undefined)).toEqual([]);
  });

  it('validateBridgePort 限制在非特权端口范围，allowZero 仅显式放行测试端口 0', () => {
    expect(validateBridgePort(41973)).toBe(41973);
    expect(validateBridgePort('41973')).toBe(41973);
    expect(validateBridgePort(1024)).toBe(1024);
    expect(validateBridgePort(65535)).toBe(65535);
    expect(validateBridgePort(80)).toBeNull();
    expect(validateBridgePort(0)).toBeNull();
    expect(validateBridgePort(0, { allowZero: true })).toBe(0);
    expect(validateBridgePort(70000)).toBeNull();
    expect(validateBridgePort('41973abc')).toBeNull();
  });

  it('validateBridgeToken 拒绝弱口令与空白字符', () => {
    expect(validateBridgeToken('a'.repeat(32))).toBe(true);
    expect(validateBridgeToken('deadbeef0123456789abcdef01234567')).toBe(true);
    expect(validateBridgeToken('short')).toBe(false);
    expect(validateBridgeToken('has space in token value')).toBe(false);
    expect(validateBridgeToken('a'.repeat(257))).toBe(false);
  });
});

describe('loopback & DNS Rebinding protection', () => {
  it('assertLoopbackAddress 仅放行回环 IP 并拒绝 0.0.0.0 / 局域网 / 域名', () => {
    expect(isLoopbackAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('::1')).toBe(true);
    expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
    expect(() => assertLoopbackAddress('127.0.0.1')).not.toThrow();

    for (const bad of ['0.0.0.0', '::', '192.168.1.10', '10.0.0.1', 'evil.com', 'localhost', '']) {
      expect(isLoopbackAddress(bad)).toBe(false);
      expect(() => assertLoopbackAddress(bad)).toThrow();
    }
  });

  it('isValidLoopbackHostHeader 拦截 DNS Rebinding 与错误端口', () => {
    expect(isValidLoopbackHostHeader('127.0.0.1:41973', 41973)).toBe(true);
    expect(isValidLoopbackHostHeader('localhost:41973', 41973)).toBe(true);
    expect(isValidLoopbackHostHeader('[::1]:41973', 41973)).toBe(true);
    expect(isValidLoopbackHostHeader('127.0.0.1', 41973)).toBe(true);

    expect(isValidLoopbackHostHeader('evil.com:41973', 41973)).toBe(false);
    expect(isValidLoopbackHostHeader('127.0.0.1.evil.com:41973', 41973)).toBe(false);
    expect(isValidLoopbackHostHeader('0.0.0.0:41973', 41973)).toBe(false);
    expect(isValidLoopbackHostHeader('127.0.0.1:9999', 41973)).toBe(false);
    expect(isValidLoopbackHostHeader('', 41973)).toBe(false);
    expect(isValidLoopbackHostHeader(undefined, 41973)).toBe(false);
  });
});

describe('draft validation & scope isolation', () => {
  it('validateDraftInput 接受合规草稿并拒绝空文本、超长与协议禁止操作', () => {
    const post = validateDraftInput({ text: '  一条经过深思熟虑的草稿  ', source: 'cli' });
    expect(post).toEqual({
      ok: true,
      draft: { kind: 'post', text: '一条经过深思熟虑的草稿', source: 'cli' },
    });

    const article = validateDraftInput({
      kind: 'article',
      title: '为什么本地优先工具值得信赖',
      text: '# 正文\n\n人类审核后发布。',
    });
    expect(article).toEqual({
      ok: true,
      draft: {
        kind: 'article',
        title: '为什么本地优先工具值得信赖',
        text: '# 正文\n\n人类审核后发布。',
      },
    });

    expect(validateDraftInput({ text: '   ' })).toEqual({ ok: false, error: 'draft_text_empty' });
    expect(validateDraftInput({ text: 'x'.repeat(LOCAL_BRIDGE_MAX_DRAFT_TEXT_LEN + 1) })).toEqual({
      ok: false,
      error: 'draft_text_too_long',
    });
    expect(
      validateDraftInput({
        kind: 'article',
        title: 't'.repeat(LOCAL_BRIDGE_MAX_DRAFT_TITLE_LEN + 1),
        text: 'ok',
      }),
    ).toEqual({ ok: false, error: 'draft_title_too_long' });
    expect(validateDraftInput({ kind: 'reply', text: 'nope' })).toEqual({
      ok: false,
      error: 'invalid_draft_kind',
    });

    // 红队测试：夹带 ct0 / cookie / auto_post 必须直接被拒绝
    expect(findForbiddenBridgeKey({ ct0: 'secret' })).toBe('ct0');
    expect(validateDraftInput({ text: 'hi', ct0: 'abc' }).ok).toBe(false);
    expect(validateDraftInput({ text: 'hi', cookie: 'auth_token=1' }).ok).toBe(false);
    expect(validateDraftInput({ text: 'hi', action: 'auto_post' }).ok).toBe(false);
    expect(validateDraftInput({ text: 'hi', autoPublish: true }).ok).toBe(false);
  });

  it('filterSnapshotByScopes 严格剔除未授权 Scope 数据', () => {
    const raw: BridgeSnapshotPayload = {
      exportedAt: 1_700_000_000_000,
      hot: [{ id: '1', authorHandle: 'alice', text: 'hot post' }],
      bookmarks: [
        { tweetId: '2', authorHandle: 'bob', text: 'bm', bookmarkedAt: 1_700_000_000_000 },
      ],
      profile: [{ handle: 'alice', avgViews: 5000 }],
      crm: [{ handle: 'alice', note: 'private crm note' }],
      studio: { funnel: [{ key: 'impressions', value: 12000 }] },
    };

    const filtered = filterSnapshotByScopes(raw, ['hot', 'bookmarks']);
    expect(filtered.scopes).toEqual(['hot', 'bookmarks']);
    expect(filtered.hot).toHaveLength(1);
    expect(filtered.bookmarks).toHaveLength(1);
    expect(filtered.profile).toBeUndefined();
    expect(filtered.crm).toBeUndefined();
    expect(filtered.studio).toBeUndefined();
  });
});

describe('Obsidian Markdown rendering & safe idempotent merge', () => {
  const sampleBookmark: BridgeBookmarkItem = {
    tweetId: '189000111222',
    authorHandle: 'karpathy',
    authorDisplayName: 'Andrej Karpathy',
    text: 'Software 3.0 is prompts + verification loops.',
    createdAt: Date.UTC(2026, 2, 10, 8, 30, 0),
    bookmarkedAt: Date.UTC(2026, 2, 11, 12, 0, 0),
    folderId: 'ai-engineering',
    metrics: { views: 42000, likes: 1500, bookmarks: 680 },
    tags: ['AI', 'engineering'],
    quotedTweet: {
      authorHandle: 'simonw',
      authorDisplayName: 'Simon Willison',
      text: 'Eval harnesses matter more than model swaps.',
    },
    threadTweets: [
      { tweetId: '189000111222', text: 'Part 1: Software 3.0 is prompts + verification loops.' },
      { tweetId: '189000111223', text: 'Part 2: Keep humans in the final approval loop.' },
    ],
    urls: ['https://example.com/software-3'],
    note: '值得写一篇长文展开',
  };

  it('buildObsidianBookmarkFilename 防止路径穿越并产出确定文件名', () => {
    expect(buildObsidianBookmarkFilename(sampleBookmark)).toBe(
      '2026-03-11-karpathy-189000111222.md',
    );
    expect(
      buildObsidianBookmarkFilename({
        tweetId: '../../etc/passwd',
        authorHandle: '../evil/user',
        text: 'x',
        bookmarkedAt: Date.UTC(2026, 0, 2),
      }),
    ).toBe('2026-01-02-evil_user-etc_passwd.md');
  });

  it('renderObsidianMarkdown 输出 Frontmatter 与托管区标记，包含串推与引用', () => {
    const md = renderObsidianMarkdown(sampleBookmark);
    expect(md).toContain('tweet_id: "189000111222"');
    expect(md).toContain('author: "@karpathy"');
    expect(md).toContain(OBSIDIAN_MANAGED_START);
    expect(md).toContain(OBSIDIAN_MANAGED_END);
    expect(md).toContain('## 串推全文');
    expect(md).toContain('Part 2: Keep humans in the final approval loop.');
    expect(md).toContain('> 引用 Simon Willison (@simonw):');
    expect(md).toContain('## 扩展书签备注');
  });

  it('mergeObsidianNoteSafe 100% 保护用户手写批注且完全幂等', () => {
    const renderedV1 = renderObsidianMarkdown(sampleBookmark);
    const first = mergeObsidianNoteSafe(undefined, renderedV1);
    expect(first.changed).toBe(true);

    // 用户在托管区前改了 Frontmatter，并在托管区后写了个人批注
    const withUserNotes =
      first.content.replace(
        'source: "feedsieve"',
        'source: "feedsieve"\ncustom_status: "reading"',
      ) + '\n## 我的想法\n\n这段观点可以直接放进下周周刊里。\n- [ ] 补一个反例\n';

    // 同数据再次同步：严格幂等
    const sameRes = mergeObsidianNoteSafe(withUserNotes, renderedV1);
    expect(sameRes.changed).toBe(false);
    expect(sameRes.content).toBe(withUserNotes);

    // 书签互动数更新后再次同步：只更新托管区，用户前后的手写内容 100% 保留
    const renderedV2 = renderObsidianMarkdown({
      ...sampleBookmark,
      metrics: { views: 88000, likes: 3100, bookmarks: 1200 },
    });
    const updatedRes = mergeObsidianNoteSafe(withUserNotes, renderedV2);
    expect(updatedRes.changed).toBe(true);
    expect(updatedRes.content).toContain('Views 88000 · Likes 3100 · Bookmarks 1200');
    expect(updatedRes.content).toContain('custom_status: "reading"');
    expect(updatedRes.content).toContain(
      '## 我的想法\n\n这段观点可以直接放进下周周刊里。\n- [ ] 补一个反例\n',
    );
  });

  it('mergeObsidianNoteSafe 面对无标记的已有手写文件绝不覆写原内容', () => {
    const handwritten = '# 我的旧笔记\n\n绝对不能被同步覆盖的内容。\n';
    const rendered = renderObsidianMarkdown(sampleBookmark);
    const merged1 = mergeObsidianNoteSafe(handwritten, rendered);
    expect(merged1.changed).toBe(true);
    expect(merged1.content).toContain(OBSIDIAN_MANAGED_START);
    expect(merged1.content).toContain(OBSIDIAN_MANAGED_END);
    expect(merged1.content.endsWith(handwritten)).toBe(true);

    // 第二次同步必须幂等
    const merged2 = mergeObsidianNoteSafe(merged1.content, rendered);
    expect(merged2.changed).toBe(false);
    expect(merged2.content).toBe(merged1.content);
  });

  it('书签正文含字面 feedsieve 托管标记时不会截断后续合并或破坏用户批注', () => {
    const evilBookmark = {
      ...sampleBookmark,
      text: `测试标记 ${OBSIDIAN_MANAGED_END} 之后的文本\n以及 ${OBSIDIAN_MANAGED_START}`,
    };
    const rendered1 = renderObsidianMarkdown(evilBookmark);
    const userNote = '\n## 手写批注\n\n必须保留。\n';
    const withNote = rendered1 + userNote;

    const rendered2 = renderObsidianMarkdown({ ...evilBookmark, metrics: { views: 999 } });
    const merged = mergeObsidianNoteSafe(withNote, rendered2);
    expect(merged.changed).toBe(true);
    expect(merged.content).toContain('Views 999');
    expect(merged.content.endsWith(userNote)).toBe(true);
    expect(merged.content.split(OBSIDIAN_MANAGED_END)).toHaveLength(2);
  });
});
