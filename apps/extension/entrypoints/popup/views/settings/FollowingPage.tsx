import { useEffect, useState } from 'react';
import { ToneButton, ToneEmptyState, ToneHelpIcon } from '../../../../src/components/ui';
import {
  getFollowingSyncState,
  subscribeFollowingSyncState,
  type FollowingSyncState,
} from '../../../../src/lib/community/following-allowlist';
import { UI_COPY, type UiLanguage } from '../../../../src/lib/platform/i18n';
import type { SubpageSendToXPage } from './types';

interface FollowingPageProps {
  language: UiLanguage;
  notify: (message: string | null) => void;
  sendToXPage: SubpageSendToXPage;
  count: number | null;
}

/** 关注保护：同步关注列表，关注的人永远不会被标注或拉黑（平铺在外部卡片内，无嵌套套框）。 */
export default function FollowingPage({
  language,
  notify,
  sendToXPage,
  count,
}: FollowingPageProps) {
  const t = UI_COPY[language];
  const [sync, setSync] = useState<FollowingSyncState>({
    status: 'idle',
    collected: 0,
    updatedAt: 0,
  });
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    void getFollowingSyncState().then(setSync);
    return subscribeFollowingSyncState(setSync);
  }, []);

  const active = sync.status === 'running' || sync.status === 'waiting';
  const [stale, setStale] = useState(false);
  useEffect(() => {
    const refresh = (): void => setStale(active && Date.now() - sync.updatedAt > 60_000);
    refresh();
    if (!active) return;
    const id = window.setInterval(refresh, 5_000);
    return () => window.clearInterval(id);
  }, [active, sync.updatedAt]);

  async function start(): Promise<void> {
    setStarting(true);
    notify(null);
    try {
      const result = (await sendToXPage({ type: 'feedsieve:following-sync-start' })) as {
        status?: string;
        error?: string;
      };
      if (result?.status === 'error') notify(`${t.syncFailed}: ${result.error ?? t.unavailable}`);
    } catch {
      notify(t.openXNotice);
    } finally {
      setStarting(false);
    }
  }

  const status = stale
    ? { text: t.syncFollowingInterrupted, failure: true }
    : active
      ? { text: t.syncFollowingWorking(sync.collected), failure: false }
      : sync.status === 'error'
        ? { text: `${t.syncFailed}: ${sync.error ?? t.unknown}`, failure: true }
        : null;

  const neverSynced = count === 0 && sync.updatedAt === 0 && !active && !status;

  if (neverSynced) {
    return (
      <ToneEmptyState
        illustration="shield"
        title={language === 'zh' ? '尚未同步关注列表' : 'Following list not synced'}
        hint={t.followingProtectHint}
        action={
          <ToneButton variant="primary" size="sm" loading={starting} onClick={() => void start()}>
            {t.syncFollowing}
          </ToneButton>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="row">
        <div className="row-label">
          <span>{t.followingProtected}</span>
          <ToneHelpIcon text={t.followingProtectHint} />
        </div>
        <span className="row-value tone-tabular">{count ?? '…'}</span>
      </div>
      <div className="row">
        <div className="row-label">
          <span>{t.followingLastSync}</span>
        </div>
        <span className="row-value tone-tabular">
          {sync.updatedAt > 0
            ? new Date(sync.updatedAt).toLocaleDateString(language === 'zh' ? 'zh-CN' : 'en', {
                month: 'short',
                day: 'numeric',
              })
            : '—'}
        </span>
      </div>
      {status ? (
        <div className={status.failure ? 'alert' : 'result'} role="status">
          {status.text}
        </div>
      ) : null}
      <div className="action-bar">
        <ToneButton
          variant="secondary"
          size="sm"
          className="secondary-button"
          loading={starting}
          disabled={active && !stale}
          onClick={() => void start()}
        >
          {stale ? t.resyncFollowing : t.syncFollowing}
        </ToneButton>
      </div>
    </div>
  );
}
