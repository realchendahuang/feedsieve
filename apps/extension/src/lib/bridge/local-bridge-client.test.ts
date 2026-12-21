import { describe, expect, it, vi } from 'vitest';
import type { BookmarkRecord } from '../bookmarks/bookmark-store';
import {
  buildLoopbackBridgeUrl,
  buildOfflineObsidianExport,
  buildOfflineVaultExport,
  buildScopedSnapshot,
  checkBridgeHealth,
  collectScopedSnapshot,
  DEFAULT_LOCAL_BRIDGE_CONFIG,
  generateBridgeToken,
  generatePairCode,
  getLocalBridgeConfig,
  isValidBridgeToken,
  isValidPairCode,
  LOCAL_BRIDGE_CONFIG_KEY,
  LOCAL_BRIDGE_DEFAULT_PORT,
  pairLocalBridge,
  pushBridgeSnapshot,
  rotateLocalBridgeCredentials,
  setLocalBridgeConfig,
  setLocalBridgeScope,
  type LocalBridgeStorageArea,
} from './local-bridge-client';

function createMemoryStorage(): LocalBridgeStorageArea & { dump(): Record<string, unknown> } {
  const store: Record<string, unknown> = {};
  return {
    async get(key: string) {
      return key in store ? { [key]: store[key] } : {};
    },
    async set(items: Record<string, unknown>) {
      Object.assign(store, items);
    },
    dump() {
      return { ...store };
    },
  };
}

const SAMPLE_BOOKMARK: BookmarkRecord = {
  tweetId: '1900000123',
  authorHandle: 'alice',
  authorDisplayName: 'Alice',
  text: 'Local-first X bookmarks with Obsidian export.',
  bookmarkedAt: Date.UTC(2026, 11, 18, 10, 0, 0),
  updatedAt: Date.UTC(2026, 11, 18, 10, 0, 0),
  folderId: 'ai',
  media: 'none',
  tags: ['local-first'],
};

describe('local-bridge-client (strict separation, loopback HTTP, offline fallback)', () => {
  it('defaults to all off (enabled=false, scopes=[], draftBridgeEnabled=false)', async () => {
    const storage = createMemoryStorage();
    const cfg = await getLocalBridgeConfig({ storage });
    expect(cfg).toEqual(DEFAULT_LOCAL_BRIDGE_CONFIG);
    expect(cfg.enabled).toBe(false);
    expect(cfg.scopes).toEqual([]);
    expect(cfg.draftBridgeEnabled).toBe(false);
    expect(cfg.port).toBe(LOCAL_BRIDGE_DEFAULT_PORT);
    expect(cfg.pairCode).toBeNull();
    expect(cfg.token).toBeNull();
  });

  it('generates crypto-random 6-digit pairCode and 32-byte hex token when explicitly enabled', async () => {
    const storage = createMemoryStorage();
    const enabled = await setLocalBridgeConfig({ enabled: true }, { storage });

    expect(enabled.enabled).toBe(true);
    expect(isValidPairCode(enabled.pairCode)).toBe(true);
    expect(isValidBridgeToken(enabled.token)).toBe(true);
    expect(enabled.token?.length).toBe(64);
    expect(enabled.scopes).toEqual([]);
    expect(storage.dump()[LOCAL_BRIDGE_CONFIG_KEY]).toEqual(enabled);

    // 轮换凭证：生成全新 pairCode 与 token 并重置 pairedAt
    const rotated = await rotateLocalBridgeCredentials({ storage });
    expect(isValidPairCode(rotated.pairCode)).toBe(true);
    expect(isValidBridgeToken(rotated.token)).toBe(true);
    expect(rotated.token).not.toBe(enabled.token);
    expect(rotated.pairedAt).toBeNull();

    // 独立勾选与取消 5 个 Scope
    const withBookmarks = await setLocalBridgeScope('bookmarks', true, { storage });
    const withHot = await setLocalBridgeScope('hot', true, { storage });
    expect(withBookmarks.scopes).toEqual(['bookmarks']);
    expect(withHot.scopes).toEqual(['hot', 'bookmarks']);

    // 随机生成器格式校验
    expect(isValidPairCode(generatePairCode())).toBe(true);
    expect(isValidBridgeToken(generateBridgeToken())).toBe(true);
  });

  it('strictly prunes unchecked scopes and strips forbidden credential keys', async () => {
    const hotLoader = vi.fn(() => [{ postId: '1', ct0: 'SECRET_CT0', cookie: 'BAD' }]);
    const studioLoader = vi.fn(() => ({ revenue: 999, auth_token: 'SECRET' }));
    const bookmarksLoader = vi.fn(() => [SAMPLE_BOOKMARK]);

    // 仅授权 hot 与 bookmarks：studio/profile/crm 的 loader 绝不被调用，载荷中绝不包含这些键
    const snapshot = await collectScopedSnapshot(
      ['bookmarks', 'hot'],
      {
        hot: hotLoader,
        bookmarks: bookmarksLoader,
        studio: studioLoader,
      },
      1_766_055_000_000,
    );

    expect(hotLoader).toHaveBeenCalledTimes(1);
    expect(bookmarksLoader).toHaveBeenCalledTimes(1);
    expect(studioLoader).not.toHaveBeenCalled();

    expect(snapshot.scopes).toEqual(['hot', 'bookmarks']);
    expect('profile' in snapshot).toBe(false);
    expect('crm' in snapshot).toBe(false);
    expect('studio' in snapshot).toBe(false);
    expect(snapshot.bookmarks).toHaveLength(1);
    expect(JSON.stringify(snapshot)).not.toContain('SECRET_CT0');
    expect(JSON.stringify(snapshot)).not.toContain('cookie');
  });

  it('pairs and pushes scoped snapshot to 127.0.0.1 with Bearer token and re-prunes extra domains', async () => {
    const storage = createMemoryStorage();
    let cfg = await setLocalBridgeConfig(
      { enabled: true, port: 41999, scopes: ['bookmarks'] },
      { storage },
    );

    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true, version: '0.1.0' }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    const health = await checkBridgeHealth(cfg, { fetchImpl: fetchSpy });
    expect(health.ok).toBe(true);
    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      'http://127.0.0.1:41999/v1/health',
      expect.objectContaining({ credentials: 'omit' }),
    );

    const pairRes = await pairLocalBridge(cfg, {
      fetchImpl: fetchSpy,
      storage,
      now: () => 1_766_055_100_000,
    });
    expect(pairRes.ok).toBe(true);
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      'http://127.0.0.1:41999/v1/pair',
      expect.objectContaining({
        method: 'POST',
        credentials: 'omit',
        body: JSON.stringify({
          pairCode: cfg.pairCode,
          token: cfg.token,
          scopes: ['bookmarks'],
          draftChannelEnabled: false,
        }),
      }),
    );

    cfg = await getLocalBridgeConfig({ storage });
    expect(cfg.pairedAt).toBe(1_766_055_100_000);

    // 传入额外未授权的 studio 域 -> 推送前被二次裁剪丢弃
    const overbroadSnapshot = buildScopedSnapshot(
      ['bookmarks', 'studio'],
      { bookmarks: [SAMPLE_BOOKMARK], studio: { privateImpressions: 12345 } },
      1_766_055_200_000,
    );
    const pushRes = await pushBridgeSnapshot(cfg, overbroadSnapshot, {
      fetchImpl: fetchSpy,
      storage,
      now: () => 1_766_055_300_000,
    });
    expect(pushRes.ok).toBe(true);
    expect(pushRes.syncedScopes).toEqual(['bookmarks']);

    const pushCall = fetchSpy.mock.calls[2];
    expect(pushCall?.[0]).toBe('http://127.0.0.1:41999/v1/snapshot');
    const pushHeaders = pushCall?.[1]?.headers as Record<string, string>;
    expect(pushHeaders.authorization).toBe(`Bearer ${cfg.token}`);
    const rawBody = pushCall?.[1]?.body;
    expect(typeof rawBody).toBe('string');
    const sentBody = JSON.parse(rawBody as string) as Record<string, unknown>;
    expect(sentBody.scopes).toEqual(['bookmarks']);
    expect('studio' in sentBody).toBe(false);
    expect(sentBody.bookmarks).toHaveLength(1);
  });

  it('gracefully handles unreachable loopback server and provides zero-permission offline Vault JSON + Obsidian Markdown exports', async () => {
    const storage = createMemoryStorage();
    const cfg = await setLocalBridgeConfig({ enabled: true, scopes: ['bookmarks'] }, { storage });

    const failingFetch = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
    const snapshot = buildScopedSnapshot(['bookmarks'], { bookmarks: [SAMPLE_BOOKMARK] });

    const pushRes = await pushBridgeSnapshot(cfg, snapshot, { fetchImpl: failingFetch });
    expect(pushRes.ok).toBe(false);
    expect(pushRes.code).toBe('unreachable');
    expect(pushRes.offlineFallbackRecommended).toBe(true);

    // 未开启时拒绝推送
    const disabledRes = await pushBridgeSnapshot(DEFAULT_LOCAL_BRIDGE_CONFIG, snapshot, {
      fetchImpl: failingFetch,
    });
    expect(disabledRes.ok).toBe(false);
    expect(disabledRes.code).toBe('disabled');

    // 端口边界始终回落合法 127.0.0.1
    expect(buildLoopbackBridgeUrl(80, '/v1/health')).toBe(
      `http://127.0.0.1:${LOCAL_BRIDGE_DEFAULT_PORT}/v1/health`,
    );

    // 零权限离线 Vault JSON 导出
    const vault = buildOfflineVaultExport(
      ['bookmarks'],
      { bookmarks: [SAMPLE_BOOKMARK], studio: { secret: 1 } },
      Date.UTC(2026, 11, 18),
    );
    expect(vault.filename).toBe('feedsieve-vault-2026-12-18.json');
    expect('studio' in vault.payload).toBe(false);
    expect(vault.payload.bookmarks).toHaveLength(1);

    // 零权限离线 Obsidian Markdown 导出
    const md = buildOfflineObsidianExport([SAMPLE_BOOKMARK], {}, Date.UTC(2026, 11, 18));
    expect(md.filename).toBe('feedsieve-bookmarks-2026-12-18.md');
    expect(md.count).toBe(1);
    expect(md.markdown).toContain('<!-- feedsieve:start -->');
    expect(md.markdown).toContain('Local-first X bookmarks with Obsidian export.');
    expect(md.markdown).toContain('<!-- feedsieve:end -->');
  });

  it('serializes concurrent setLocalBridgeScope toggles without dropping updates', async () => {
    const store: Record<string, unknown> = {};
    const slowStorage = {
      async get(key: string): Promise<Record<string, unknown>> {
        await new Promise((r) => setTimeout(r, 5));
        return key in store ? { [key]: structuredClone(store[key]) } : {};
      },
      async set(items: Record<string, unknown>): Promise<void> {
        await new Promise((r) => setTimeout(r, 5));
        Object.assign(store, structuredClone(items));
      },
    };
    await Promise.all([
      setLocalBridgeScope('hot', true, { storage: slowStorage }),
      setLocalBridgeScope('bookmarks', true, { storage: slowStorage }),
      setLocalBridgeScope('crm', true, { storage: slowStorage }),
    ]);
    const finalCfg = await getLocalBridgeConfig({ storage: slowStorage });
    expect(finalCfg.scopes).toEqual(['hot', 'bookmarks', 'crm']);
  });
});
