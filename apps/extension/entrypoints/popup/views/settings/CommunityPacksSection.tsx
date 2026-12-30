import type { FilterPackAction, PacksIndexItem } from '@feedsieve/community-lists';
import { useEffect, useState } from 'react';
import {
  ToneBadge,
  ToneButton,
  ToneCard,
  ToneHelpIcon,
  ToneSegmentedControl,
  ToneSwitch,
} from '../../../../src/components/ui';
import {
  fetchPacksIndex,
  getPackSubscriptionsState,
  setCommunityPackAction,
  setCommunityPackEnabled,
  subscribeCommunityPack,
  subscribePackSubscriptions,
  unsubscribeCommunityPack,
  type PackSubscriptionsState,
} from '../../../../src/lib/packs/pack-subscriptions';
import type { UiLanguage } from '../../../../src/lib/platform/i18n';
import { Row } from './shared';

const PACKS_UI_COPY = {
  zh: {
    title: '社区规则包',
    hint: '零新增权限，从 feedsieve.win 只读拉取已校验规则包。\n仅本地标黄或折叠，绝不自动拉黑、绝不计入社区举报票数，自动跳过关注与白名单。',
    catalogRow: '规则包目录',
    actionRow: '命中动作',
    refresh: '刷新',
    refreshing: '同步中…',
    browseSite: '目录页',
    empty: '尚未拉取目录',
    mark: '标黄',
    fold: '折叠',
    remove: '退订',
    subscribed: (name: string) => `已订阅「${name}」`,
    unsubscribed: (name: string) => `已退订「${name}」`,
    updated: (count: number) => `目录已更新（${count} 个规则包）`,
    upToDate: '规则包目录已是最新',
    failed: '目录拉取失败',
    subscribeFailed: '订阅失败',
  },
  en: {
    title: 'Community packs',
    hint: 'Zero extra permissions; read-only verified packs from feedsieve.win.\nLocal mark or fold only — never auto-blocks, never votes to community lists, skips following & allowlist.',
    catalogRow: 'Catalog',
    actionRow: 'Action',
    refresh: 'Refresh',
    refreshing: 'Syncing…',
    browseSite: 'Browse',
    empty: 'Not synced yet',
    mark: 'Mark',
    fold: 'Fold',
    remove: 'Remove',
    subscribed: (name: string) => `Subscribed to ${name}`,
    unsubscribed: (name: string) => `Removed ${name}`,
    updated: (count: number) => `Catalog updated (${count} packs)`,
    upToDate: 'Pack catalog is up to date',
    failed: 'Could not load catalog',
    subscribeFailed: 'Could not subscribe',
  },
} as const;

function packLabel(item: { name: { zh: string; en?: string } }, language: UiLanguage): string {
  return language === 'en' ? (item.name.en ?? item.name.zh) : item.name.zh;
}

/**
 * 极简社区规则包管理区块（收口于统一「过滤规则 › 词库与订阅包」页）：
 * 无副标题废话，说明全部收纳进 `!` 悬浮图标；仅支持 `mark` / `fold`。
 */
export default function CommunityPacksSection({
  language,
  notify,
  embedded = false,
}: {
  language: UiLanguage;
  notify: (message: string | null) => void;
  embedded?: boolean;
}) {
  const copy = PACKS_UI_COPY[language];
  const [state, setState] = useState<PackSubscriptionsState | null>(null);
  const [loadingIndex, setLoadingIndex] = useState(false);
  const [busyPackId, setBusyPackId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getPackSubscriptionsState()
      .then((initial) => {
        if (active) setState(initial);
      })
      .catch(() => undefined);
    const unsub = subscribePackSubscriptions((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  async function refreshIndex(force: boolean): Promise<void> {
    if (loadingIndex) return;
    setLoadingIndex(true);
    setError(null);
    try {
      const res = await fetchPacksIndex({ force });
      const latest = await getPackSubscriptionsState();
      setState(latest);
      if (res.status === 'error') {
        setError(copy.failed);
      } else if (res.status === 'updated') {
        const filterCount = (res.index?.packs ?? []).filter((p) => p.kind === 'filter').length;
        notify(copy.updated(filterCount));
      } else if (force) {
        notify(copy.upToDate);
      }
    } finally {
      setLoadingIndex(false);
    }
  }

  async function togglePack(item: PacksIndexItem, nextEnabled: boolean): Promise<void> {
    if (busyPackId) return;
    setBusyPackId(item.id);
    setError(null);
    try {
      const existing = state?.subscriptions[item.id];
      if (nextEnabled) {
        if (existing) {
          await setCommunityPackEnabled(item.id, true);
        } else {
          const res = await subscribeCommunityPack(item.id);
          if (!res.ok) {
            setError(copy.subscribeFailed);
            return;
          }
          notify(copy.subscribed(packLabel(item, language)));
        }
      } else if (existing) {
        await setCommunityPackEnabled(item.id, false);
      }
      setState(await getPackSubscriptionsState());
    } finally {
      setBusyPackId(null);
    }
  }

  async function updateAction(packId: string, action: FilterPackAction): Promise<void> {
    await setCommunityPackAction(packId, action);
    setState(await getPackSubscriptionsState());
  }

  async function removePack(packId: string, name: string): Promise<void> {
    if (busyPackId) return;
    setBusyPackId(packId);
    try {
      await unsubscribeCommunityPack(packId);
      setState(await getPackSubscriptionsState());
      notify(copy.unsubscribed(name));
    } finally {
      setBusyPackId(null);
    }
  }

  const indexPacks = (state?.indexCache?.index.packs ?? []).filter((p) => p.kind === 'filter');
  const subscribedOnlyPacks: PacksIndexItem[] = Object.values(state?.subscriptions ?? {})
    .filter((sub) => sub.kind === 'filter' && !indexPacks.some((item) => item.id === sub.id))
    .map((sub) => ({
      id: sub.id,
      kind: 'filter',
      version: sub.pack.version,
      path: `filters/${sub.id}.json`,
      sha256: sub.sha256 ?? '0'.repeat(64),
      name: sub.pack.name,
      description: sub.pack.description,
      category: sub.pack.kind === 'filter' ? sub.pack.category : 'other',
      maintainer: sub.pack.maintainer,
      license: sub.pack.license,
      item_count: sub.pack.kind === 'filter' ? sub.pack.rules.length : 0,
      default_action: sub.pack.kind === 'filter' ? sub.pack.default_action : 'mark',
      official: false,
    }));
  const packs = [...indexPacks, ...subscribedOnlyPacks];

  const content = (
    <>
      <Row label={copy.catalogRow}>
        <ToneButton
          variant="ghost"
          size="xs"
          className="text-button"
          loading={loadingIndex}
          data-testid="packs-refresh-btn"
          onClick={() => void refreshIndex(true)}
        >
          {loadingIndex ? copy.refreshing : copy.refresh}
        </ToneButton>
        <ToneButton
          variant="link"
          size="xs"
          render={
            <a href="https://feedsieve.win/packs" target="_blank" rel="noreferrer noopener" />
          }
        >
          {copy.browseSite}
        </ToneButton>
      </Row>

      {error ? (
        <div className="alert" role="alert">
          {error}
        </div>
      ) : null}

      {packs.length === 0 ? (
        <Row label={copy.empty}>
          <span className="row-meta">—</span>
        </Row>
      ) : (
        packs.map((item) => {
          const sub = state?.subscriptions[item.id];
          const enabled = Boolean(sub?.enabled);
          const action: FilterPackAction = sub?.actionOverride ?? item.default_action ?? 'mark';
          const name = packLabel(item, language);
          const hint =
            language === 'en' ? (item.description.en ?? item.description.zh) : item.description.zh;

          return (
            <div key={item.id} data-testid={`pack-item-${item.id}`}>
              <Row label={name} hint={hint}>
                <ToneBadge tone="neutral" size="sm">
                  {action === 'fold' ? copy.fold : copy.mark}
                </ToneBadge>
                <ToneSwitch
                  checked={enabled}
                  disabled={busyPackId === item.id}
                  label={name}
                  onCheckedChange={(checked) => void togglePack(item, checked)}
                />
              </Row>
              {sub ? (
                <Row label={copy.actionRow}>
                  <ToneSegmentedControl
                    ariaLabel={`${name} action`}
                    size="sm"
                    value={action}
                    onChange={(next: FilterPackAction) => void updateAction(item.id, next)}
                    items={[
                      { value: 'mark', label: copy.mark },
                      { value: 'fold', label: copy.fold },
                    ]}
                  />
                  <ToneButton
                    variant="ghost"
                    size="xs"
                    className="text-button"
                    disabled={busyPackId === item.id}
                    onClick={() => void removePack(item.id, name)}
                  >
                    {copy.remove}
                  </ToneButton>
                </Row>
              ) : null}
            </div>
          );
        })
      )}
    </>
  );

  if (embedded) {
    return (
      <section className="group border-t border-[var(--tone-border)] pt-3">
        <div className="group-head">
          <h3 className="group-title">{copy.title}</h3>
          <ToneHelpIcon text={copy.hint} />
        </div>
        {content}
      </section>
    );
  }

  return (
    <section className="settings-ios-group">
      <div className="settings-ios-group-head">
        <h3 className="settings-ios-group-title">{copy.title}</h3>
        <ToneHelpIcon text={copy.hint} />
      </div>
      <ToneCard className="settings-ios-card">{content}</ToneCard>
    </section>
  );
}
