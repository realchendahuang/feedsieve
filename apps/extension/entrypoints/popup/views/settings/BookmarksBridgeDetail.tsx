import { useEffect, useState } from 'react';
import {
  ToneBadge,
  ToneButton,
  ToneCard,
  ToneCheckbox,
  ToneHelpIcon,
  ToneInput,
  ToneSwitch,
} from '../../../../src/components/ui';
import {
  BOOKMARK_EXPORT_MARKDOWN_MESSAGE,
  BOOKMARK_SEARCH_MESSAGE,
  BOOKMARK_STATS_MESSAGE,
  type BookmarkMarkdownExportResult,
} from '../../../../src/lib/bookmarks/bookmark-ingest';
import type {
  BookmarkRecord,
  BookmarkSearchResult,
  BookmarkStats,
} from '../../../../src/lib/bookmarks/bookmark-store';
import {
  buildOfflineObsidianExport,
  buildOfflineVaultExport,
  collectScopedSnapshot,
  getLocalBridgeConfig,
  LOCAL_BRIDGE_DEFAULT_PORT,
  LOCAL_BRIDGE_SCOPES,
  normalizeBridgePort,
  pairLocalBridge,
  pushBridgeSnapshot,
  rotateLocalBridgeCredentials,
  setLocalBridgeConfig,
  setLocalBridgeScope,
  subscribeLocalBridgeConfig,
  type LocalBridgeConfig,
  type LocalBridgeScope,
} from '../../../../src/lib/bridge/local-bridge-client';
import { getAccountNotesStore } from '../../../../src/lib/crm/account-notes';
import type { UiLanguage } from '../../../../src/lib/platform/i18n';
import { getStudioData } from '../../../../src/lib/studio/studio-store';
import { Row } from './shared';

const BRIDGE_UI_COPY = {
  zh: {
    bookmarksGroup: '本地活体书签',
    bookmarksHint:
      '被动记录你在 X 浏览或收藏的书签与串推，100% 存放在本机 IndexedDB；零额外请求、零上传。',
    bookmarksCountLabel: '已收录书签',
    countUnit: (n: number) => `${n} 条`,
    threadsBadge: (n: number) => `${n} 串推`,
    exportMarkdownLabel: 'Obsidian Markdown',
    exportMarkdownAction: '导出 Markdown',
    exportVaultLabel: '离线 Vault JSON',
    exportVaultAction: '导出 JSON',
    bridgeGroup: 'Local Bridge',
    bridgeHint:
      '默认关闭；仅向本机 127.0.0.1 同步已勾选的只读域。\n使用 6 位配对码与 Bearer Token 鉴权，永不读取或传输 Cookie / ct0 / 登录凭证，永不支持自动发帖或点赞。',
    enableBridge: '启用 Local Bridge',
    pairCodeLabel: '6 位配对码',
    copy: '复制',
    rotate: '重置',
    portLabel: '本机端口',
    scopesLabel: '只读授权域',
    scopesHint: '仅打包已勾选域的本地快照，未勾选域绝不读取、绝不包含。',
    scopeNames: {
      hot: '热帖 (hot)',
      bookmarks: '书签 (bookmarks)',
      profile: '博主 (profile)',
      crm: '备注 (crm)',
      studio: '创作者数据 (studio)',
    } as Record<LocalBridgeScope, string>,
    actionsLabel: '回环同步',
    pairAction: '配对',
    syncAction: '同步快照',
    syncing: '同步中…',
    exportedMd: (count: number) => `已导出 ${count} 条书签（Markdown）`,
    exportedVault: (scopes: number) => `已导出离线 Vault（${scopes} 个域）`,
    noBookmarks: '暂无本地书签可导出',
    noScopesForExport: '请先勾选至少 1 个授权域',
    copiedCode: '已复制配对码',
    rotatedCode: '已重置配对码与令牌',
    pairedOk: '配对成功',
    syncedOk: (count: number) => `已同步 ${count} 个授权域`,
    unreachableHint: '未连上本机 127.0.0.1 服务（或未启动 feedsieve serve），可直接导出离线文件。',
    fallbackExportBtn: '导出离线 JSON',
    exportFailed: '导出失败',
  },
  en: {
    bookmarksGroup: 'Local bookmarks',
    bookmarksHint:
      'Passively captures bookmarks and self-threads you view on X into local IndexedDB. Zero extra requests, zero cloud upload.',
    bookmarksCountLabel: 'Saved bookmarks',
    countUnit: (n: number) => `${n}`,
    threadsBadge: (n: number) => `${n} threads`,
    exportMarkdownLabel: 'Obsidian Markdown',
    exportMarkdownAction: 'Export Markdown',
    exportVaultLabel: 'Offline Vault JSON',
    exportVaultAction: 'Export JSON',
    bridgeGroup: 'Local Bridge',
    bridgeHint:
      'Off by default; syncs only selected read-only scopes to 127.0.0.1.\nUses 6-digit pair code & Bearer token. Never reads or sends Cookie / ct0 / session credentials; never auto-posts.',
    enableBridge: 'Enable Local Bridge',
    pairCodeLabel: '6-digit pair code',
    copy: 'Copy',
    rotate: 'Rotate',
    portLabel: 'Local port',
    scopesLabel: 'Read-only scopes',
    scopesHint: 'Only checked scopes are read and included in snapshots.',
    scopeNames: {
      hot: 'Hot posts (hot)',
      bookmarks: 'Bookmarks (bookmarks)',
      profile: 'Profiles (profile)',
      crm: 'CRM notes (crm)',
      studio: 'Studio analytics (studio)',
    } as Record<LocalBridgeScope, string>,
    actionsLabel: 'Loopback sync',
    pairAction: 'Pair',
    syncAction: 'Sync now',
    syncing: 'Syncing…',
    exportedMd: (count: number) => `Exported ${count} bookmarks (Markdown)`,
    exportedVault: (scopes: number) => `Exported offline Vault (${scopes} scopes)`,
    noBookmarks: 'No local bookmarks to export',
    noScopesForExport: 'Select at least 1 scope first',
    copiedCode: 'Pair code copied',
    rotatedCode: 'Credentials rotated',
    pairedOk: 'Paired with local bridge',
    syncedOk: (count: number) => `Synced ${count} scopes`,
    unreachableHint: 'Cannot reach 127.0.0.1 bridge (run feedsieve serve) — use offline export.',
    fallbackExportBtn: 'Export offline JSON',
    exportFailed: 'Export failed',
  },
} as const;

function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const objectUrl = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 5_000);
}

async function fetchActiveBookmarks(): Promise<BookmarkRecord[]> {
  try {
    const res: unknown = await browser.runtime.sendMessage({
      type: BOOKMARK_SEARCH_MESSAGE,
      query: { limit: 5000, includeDeleted: false },
    });
    if (
      res &&
      typeof res === 'object' &&
      'items' in res &&
      Array.isArray((res as BookmarkSearchResult).items)
    ) {
      return (res as BookmarkSearchResult).items;
    }
  } catch {
    // 后台不可达时安全返回空数组
  }
  return [];
}

async function collectSnapshotForScopes(scopes: readonly LocalBridgeScope[]) {
  return collectScopedSnapshot(scopes, {
    hot: async () => {
      try {
        const posts: unknown = await browser.runtime.sendMessage({
          type: 'feedsieve:hot-posts',
          sort: 'heat',
        });
        return Array.isArray(posts) ? posts : [];
      } catch {
        return [];
      }
    },
    bookmarks: () => fetchActiveBookmarks(),
    profile: async () => {
      try {
        const list: unknown = await browser.runtime.sendMessage({ type: 'feedsieve:profile-list' });
        return Array.isArray(list) ? list : [];
      } catch {
        return [];
      }
    },
    crm: () => getAccountNotesStore().catch(() => ({ notes: {}, tags: {} })),
    studio: async () => {
      const data = await getStudioData().catch(() => null);
      if (!data) return { funnel: [] };
      const totals = {
        impressions: 0,
        engagements: 0,
        likes: 0,
        replies: 0,
        retweets: 0,
        bookmarks: 0,
        shares: 0,
        profileVisits: 0,
        follows: 0,
        detailExpands: 0,
        urlClicks: 0,
        mediaViews: 0,
        videoViews: 0,
      };
      for (const item of data.contentItems) {
        totals.impressions += item.metrics.impressions;
        totals.engagements += item.metrics.engagements;
        totals.likes += item.metrics.likes;
        totals.replies += item.metrics.replies;
        totals.retweets += item.metrics.retweets;
        totals.bookmarks += item.metrics.bookmarks;
        totals.shares += item.metrics.shares;
        totals.profileVisits += item.metrics.profileVisits;
        totals.follows += item.metrics.follows;
        totals.detailExpands += item.metrics.detailExpands;
        totals.urlClicks += item.metrics.urlClicks;
        totals.mediaViews += item.metrics.mediaViews;
        totals.videoViews += item.metrics.videoViews;
      }
      const funnel = [
        ...(typeof data.followers.total === 'number'
          ? [{ key: 'followers', value: data.followers.total }]
          : []),
        ...Object.entries(totals).map(([key, value]) => ({ key, value })),
      ];
      const heatmap = (data.audience?.hourlyActivity ?? [])
        .map((entry) => {
          const dt = new Date(entry.isoHour);
          if (Number.isNaN(dt.getTime())) return null;
          return { day: dt.getUTCDay(), hour: dt.getUTCHours(), score: entry.count };
        })
        .filter((cell): cell is { day: number; hour: number; score: number } => cell !== null);
      const topPosts = data.contentItems
        .toSorted((a, b) => b.metrics.impressions - a.metrics.impressions)
        .slice(0, 20)
        .map((item) => ({
          postId: item.postId,
          text: item.text,
          views: item.metrics.impressions,
          likes: item.metrics.likes,
          replies: item.metrics.replies,
          bookmarks: item.metrics.bookmarks,
          profileVisits: item.metrics.profileVisits,
          newFollows: item.metrics.follows,
          createdAt: item.createdAt,
        }));
      return {
        handle: data.handle,
        updatedAt: data.updatedAt,
        funnel,
        ...(heatmap.length > 0 ? { heatmap } : {}),
        ...(topPosts.length > 0 ? { topPosts } : {}),
      };
    },
  });
}

/**
 * 极简「本地书签与 Agent 桥」二级设置页：
 * 无副标题与说明段落，必要说明全部收进 `!` 悬浮图标。
 */
export default function BookmarksBridgeDetail({
  language,
  notify,
}: {
  language: UiLanguage;
  notify: (message: string | null) => void;
}) {
  const copy = BRIDGE_UI_COPY[language];
  const [stats, setStats] = useState<BookmarkStats | null>(null);
  const [config, setConfig] = useState<LocalBridgeConfig | null>(null);
  const [portDraft, setPortDraft] = useState(String(LOCAL_BRIDGE_DEFAULT_PORT));
  const [busyAction, setBusyAction] = useState<'md' | 'vault' | 'pair' | 'sync' | null>(null);
  const [bridgeError, setBridgeError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void browser.runtime
      .sendMessage({ type: BOOKMARK_STATS_MESSAGE })
      .then((res: unknown) => {
        if (!active) return;
        if (res && typeof res === 'object' && 'activeCount' in res) {
          setStats(res as BookmarkStats);
        } else {
          setStats({
            total: 0,
            activeCount: 0,
            deletedCount: 0,
            withMediaCount: 0,
            withThreadCount: 0,
            withQuoteCount: 0,
            withArticleCount: 0,
            withNoteCount: 0,
            uniqueAuthors: 0,
            folderCounts: {},
            tagCounts: {},
            topAuthors: [],
          });
        }
      })
      .catch(() => {
        if (active) {
          setStats({
            total: 0,
            activeCount: 0,
            deletedCount: 0,
            withMediaCount: 0,
            withThreadCount: 0,
            withQuoteCount: 0,
            withArticleCount: 0,
            withNoteCount: 0,
            uniqueAuthors: 0,
            folderCounts: {},
            tagCounts: {},
            topAuthors: [],
          });
        }
      });

    void getLocalBridgeConfig()
      .then((loaded) => {
        if (!active) return;
        setConfig(loaded);
        setPortDraft(String(loaded.port));
      })
      .catch(() => undefined);

    const unsub = subscribeLocalBridgeConfig((next) => {
      if (!active) return;
      setConfig(next);
      setPortDraft(String(next.port));
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  async function handleExportMarkdown(): Promise<void> {
    if (busyAction) return;
    setBusyAction('md');
    try {
      const res = (await browser.runtime
        .sendMessage({ type: BOOKMARK_EXPORT_MARKDOWN_MESSAGE })
        .catch(() => null)) as BookmarkMarkdownExportResult | null;

      if (res && res.count > 0 && res.bundleMarkdown) {
        const filename = `feedsieve-bookmarks-${new Date(res.exportedAt).toISOString().slice(0, 10)}.md`;
        triggerTextDownload(filename, res.bundleMarkdown, 'text/markdown;charset=utf-8');
        notify(copy.exportedMd(res.count));
        return;
      }

      const records = await fetchActiveBookmarks();
      if (records.length === 0) {
        notify(copy.noBookmarks);
        return;
      }
      const offline = buildOfflineObsidianExport(records);
      triggerTextDownload(offline.filename, offline.markdown, 'text/markdown;charset=utf-8');
      notify(copy.exportedMd(offline.count));
    } catch {
      notify(copy.exportFailed);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExportVault(): Promise<void> {
    if (busyAction) return;
    const scopes: LocalBridgeScope[] =
      config && config.scopes.length > 0 ? config.scopes : ['bookmarks'];
    setBusyAction('vault');
    try {
      const snapshot = await collectSnapshotForScopes(scopes);
      const vault = buildOfflineVaultExport(scopes, {
        hot: snapshot.hot,
        bookmarks: snapshot.bookmarks,
        profile: snapshot.profile,
        crm: snapshot.crm,
        studio: snapshot.studio,
      });
      triggerTextDownload(vault.filename, vault.json, 'application/json;charset=utf-8');
      notify(copy.exportedVault(scopes.length));
    } catch {
      notify(copy.exportFailed);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleEnabled(enabled: boolean): Promise<void> {
    setBridgeError(null);
    const next = await setLocalBridgeConfig({ enabled });
    setConfig(next);
  }

  async function handleToggleScope(scope: LocalBridgeScope, checked: boolean): Promise<void> {
    setBridgeError(null);
    const next = await setLocalBridgeScope(scope, checked);
    setConfig(next);
  }

  async function handleCommitPort(): Promise<void> {
    const normalized = normalizeBridgePort(portDraft);
    setPortDraft(String(normalized));
    const next = await setLocalBridgeConfig({ port: normalized });
    setConfig(next);
  }

  async function handleCopyCode(): Promise<void> {
    if (!config?.pairCode) return;
    try {
      await navigator.clipboard?.writeText(config.pairCode);
      notify(copy.copiedCode);
    } catch {
      // 剪贴板不可用时静默
    }
  }

  async function handleRotate(): Promise<void> {
    setBridgeError(null);
    const next = await rotateLocalBridgeCredentials();
    setConfig(next);
    notify(copy.rotatedCode);
  }

  async function handlePair(): Promise<void> {
    if (!config || busyAction) return;
    setBusyAction('pair');
    setBridgeError(null);
    try {
      const res = await pairLocalBridge(config, {
        storage: {
          get: (key) => browser.storage.local.get(key),
          set: (items) => browser.storage.local.set(items),
        },
      });
      if (res.ok) {
        setConfig(await getLocalBridgeConfig());
        notify(copy.pairedOk);
      } else {
        setBridgeError(copy.unreachableHint);
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSync(): Promise<void> {
    if (!config || busyAction) return;
    if (config.scopes.length === 0) {
      notify(copy.noScopesForExport);
      return;
    }
    setBusyAction('sync');
    setBridgeError(null);
    try {
      const snapshot = await collectSnapshotForScopes(config.scopes);
      const res = await pushBridgeSnapshot(config, snapshot, {
        storage: {
          get: (key) => browser.storage.local.get(key),
          set: (items) => browser.storage.local.set(items),
        },
      });
      if (res.ok) {
        setConfig(await getLocalBridgeConfig());
        notify(copy.syncedOk(config.scopes.length));
      } else {
        setBridgeError(copy.unreachableHint);
      }
    } finally {
      setBusyAction(null);
    }
  }

  const activeBookmarks = stats?.activeCount ?? 0;
  const threadBookmarks = stats?.withThreadCount ?? 0;

  return (
    <div className="settings-ios-stack">
      <section className="settings-ios-group">
        <div className="settings-ios-group-head">
          <h3 className="settings-ios-group-title">{copy.bookmarksGroup}</h3>
          <ToneHelpIcon text={copy.bookmarksHint} />
        </div>
        <ToneCard className="settings-ios-card">
          <Row label={copy.bookmarksCountLabel}>
            {threadBookmarks > 0 ? (
              <ToneBadge tone="neutral" size="sm">
                {copy.threadsBadge(threadBookmarks)}
              </ToneBadge>
            ) : null}
            <span className="row-meta tone-tabular" data-testid="bookmarks-active-count">
              {stats === null ? '…' : copy.countUnit(activeBookmarks)}
            </span>
          </Row>
          <Row label={copy.exportMarkdownLabel}>
            <ToneButton
              variant="secondary"
              size="xs"
              data-testid="bookmarks-export-md-btn"
              loading={busyAction === 'md'}
              disabled={busyAction !== null || activeBookmarks === 0}
              onClick={() => void handleExportMarkdown()}
            >
              {copy.exportMarkdownAction}
            </ToneButton>
          </Row>
          <Row label={copy.exportVaultLabel}>
            <ToneButton
              variant="ghost"
              size="xs"
              className="text-button"
              data-testid="bridge-export-vault-btn"
              loading={busyAction === 'vault'}
              disabled={busyAction !== null}
              onClick={() => void handleExportVault()}
            >
              {copy.exportVaultAction}
            </ToneButton>
          </Row>
        </ToneCard>
      </section>

      <section className="settings-ios-group">
        <div className="settings-ios-group-head">
          <h3 className="settings-ios-group-title">{copy.bridgeGroup}</h3>
          <ToneHelpIcon text={copy.bridgeHint} />
        </div>
        <ToneCard className="settings-ios-card">
          <Row label={copy.enableBridge}>
            <ToneSwitch
              checked={config?.enabled ?? false}
              disabled={config === null}
              label={copy.enableBridge}
              data-testid="bridge-enable-switch"
              onCheckedChange={(enabled) => void handleToggleEnabled(enabled)}
            />
          </Row>

          {config?.enabled ? (
            <>
              <Row label={copy.pairCodeLabel}>
                <code
                  className="font-mono text-[13px] font-semibold tracking-wider tone-tabular"
                  data-testid="bridge-pair-code"
                >
                  {config.pairCode ?? '------'}
                </code>
                <ToneButton
                  variant="ghost"
                  size="xs"
                  className="text-button"
                  onClick={() => void handleCopyCode()}
                >
                  {copy.copy}
                </ToneButton>
                <ToneButton
                  variant="ghost"
                  size="xs"
                  className="text-button"
                  data-testid="bridge-rotate-btn"
                  onClick={() => void handleRotate()}
                >
                  {copy.rotate}
                </ToneButton>
              </Row>

              <Row label={copy.portLabel}>
                <ToneInput
                  size="sm"
                  type="number"
                  min={1024}
                  max={65535}
                  inputMode="numeric"
                  aria-label={copy.portLabel}
                  wrapperClassName="w-24"
                  className="number-input tone-tabular"
                  value={portDraft}
                  onChange={(event) => setPortDraft(event.target.value)}
                  onBlur={() => void handleCommitPort()}
                  onEnter={() => void handleCommitPort()}
                />
              </Row>

              <div
                className="row"
                style={{ alignItems: 'flex-start', flexDirection: 'column', gap: '8px' }}
              >
                <div className="row-label">
                  <span>{copy.scopesLabel}</span>
                  <ToneHelpIcon text={copy.scopesHint} />
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-2" data-testid="bridge-scopes-list">
                  {LOCAL_BRIDGE_SCOPES.map((scope) => (
                    <ToneCheckbox
                      key={scope}
                      checked={config.scopes.includes(scope)}
                      label={copy.scopeNames[scope]}
                      data-testid={`bridge-scope-${scope}`}
                      onCheckedChange={(checked) => void handleToggleScope(scope, checked)}
                    />
                  ))}
                </div>
              </div>

              <Row label={copy.actionsLabel}>
                <ToneButton
                  variant="ghost"
                  size="xs"
                  className="text-button"
                  data-testid="bridge-pair-btn"
                  loading={busyAction === 'pair'}
                  disabled={busyAction !== null}
                  onClick={() => void handlePair()}
                >
                  {copy.pairAction}
                </ToneButton>
                <ToneButton
                  variant="secondary"
                  size="xs"
                  data-testid="bridge-sync-btn"
                  loading={busyAction === 'sync'}
                  disabled={busyAction !== null || config.scopes.length === 0}
                  onClick={() => void handleSync()}
                >
                  {busyAction === 'sync' ? copy.syncing : copy.syncAction}
                </ToneButton>
              </Row>

              {bridgeError ? (
                <div className="alert" role="alert" data-testid="bridge-error-alert">
                  <span>{bridgeError}</span>{' '}
                  <ToneButton variant="link" size="xs" onClick={() => void handleExportVault()}>
                    {copy.fallbackExportBtn}
                  </ToneButton>
                </div>
              ) : null}
            </>
          ) : null}
        </ToneCard>
      </section>
    </div>
  );
}
