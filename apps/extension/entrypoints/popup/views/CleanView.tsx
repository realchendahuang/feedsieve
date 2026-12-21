import { MARK_STRENGTHS, type CommunityEntry, type MarkStrength } from '@feedsieve/community-lists';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ToneBadge,
  ToneButton,
  ToneCheckbox,
  ToneEmptyState,
  ToneHelpIcon,
  ToneSegmentedControl,
  ToneSwitch,
  ToneTooltip,
} from '../../../src/components/ui';
import { addAllowlist } from '../../../src/lib/community/allowlist';
import { getBlockedAccounts, subscribeBlocked } from '../../../src/lib/community/blocked-accounts';
import {
  getCommunitySettings,
  setCommunitySettings,
  subscribeCommunity,
  type CommunitySettings,
} from '../../../src/lib/community/community-settings';
import {
  getContributionStats,
  hasAnyContribution,
  syncLocalLabels,
  type ContributionStats,
} from '../../../src/lib/community/contribute';
import { createTrainingSample } from '../../../src/lib/community/training-samples';
import { categoryLabel, UI_COPY, type UiLanguage } from '../../../src/lib/platform/i18n';
import {
  blockQueueProgress,
  getPersistentBlockQueue,
  subscribePersistentBlockQueue,
  type PersistentBlockQueueState,
} from '../../../src/lib/queue/block-queue-store';
import {
  DEFAULT_PRESET,
  loadSafetyLedger,
  SAFETY_PRESETS,
  subscribeSafetyLedger,
  usedInWindow,
  type SafetyLedger,
} from '../../../src/lib/queue/block-safety';
import QueuePanel from './QueuePanel';
import {
  AppIcon,
  FAILURE_LABELS,
  OfficialLinkIcon,
  openPopupRoute,
  openXPage,
  SkeletonList,
  STRENGTH_LABELS,
  TipText,
  useArmedConfirm,
  type PageMarkedItem,
} from './shared';
import { useListPosition } from './use-list-position';

interface PageBlockResult {
  blocked: string[];
  failed: Array<{ handle: string; code: string }>;
}

interface SendMessageShape {
  type: string;
  handle?: string;
  handles?: string[];
  force?: boolean;
  items?: Array<{ handle: string; xUserId?: string; category: string }>;
}

interface CleanViewProps {
  language: UiLanguage;
  notify: (message: string | null) => void;
  sendToXPage: (message: SendMessageShape) => Promise<unknown>;
  pageMarked: PageMarkedItem[] | null;
  refreshPageMarked: () => Promise<void>;
  pauseDestructive: boolean;
  killSwitchActive: boolean;
  killSwitchReason?: string;
  /** 社区黑名单里还没被拉黑、也不在白名单 / 关注里的账号，按净票数排好序 */
  communityEligible: CommunityEntry[];
  communityLoading: boolean;
}

function FailedList({
  items,
  language,
}: {
  items: Array<{ handle: string; code?: string }>;
  language: UiLanguage;
}) {
  const t = UI_COPY[language];
  if (items.length === 0) return null;
  // 失败明细进滚动容器，长失败串不把主操作顶出可视区
  return (
    <ul className="failed-list tone-scrollbar" role="status">
      {items.map((item) => (
        <li key={item.handle}>
          <span>@{item.handle}</span>
          <span>{FAILURE_LABELS[language][item.code ?? ''] ?? item.code ?? t.unknown}</span>
        </li>
      ))}
    </ul>
  );
}

function useIsOnXTab(): boolean {
  const [onX, setOnX] = useState(true);
  useEffect(() => {
    const tabsApi = (
      globalThis as {
        browser?: {
          tabs?: {
            query?: (query: {
              active: boolean;
              currentWindow: boolean;
            }) => Promise<Array<{ url?: string }>>;
            onActivated?: {
              addListener: (fn: () => void) => void;
              removeListener: (fn: () => void) => void;
            };
            onUpdated?: {
              addListener: (
                fn: (id: number, change: { url?: string }, tab: { active?: boolean }) => void,
              ) => void;
              removeListener: (
                fn: (id: number, change: { url?: string }, tab: { active?: boolean }) => void,
              ) => void;
            };
          };
        };
      }
    ).browser?.tabs;
    if (!tabsApi?.query) return;
    let active = true;
    const check = (): void => {
      void tabsApi
        .query?.({ active: true, currentWindow: true })
        .then((tabs) => {
          if (!active) return;
          const url = tabs[0]?.url;
          if (typeof url === 'string') {
            setOnX(/^https:\/\/(www\.)?x\.com\//.test(url));
          }
        })
        .catch(() => undefined);
    };
    const onUpdated = (_id: number, change: { url?: string }, tab: { active?: boolean }): void => {
      if (change.url && tab.active) check();
    };
    check();
    tabsApi.onActivated?.addListener(check);
    tabsApi.onUpdated?.addListener(onUpdated);
    return () => {
      active = false;
      tabsApi.onActivated?.removeListener(check);
      tabsApi.onUpdated?.removeListener(onUpdated);
    };
  }, []);
  return onX;
}

export default function CleanView({
  language,
  notify,
  sendToXPage,
  pageMarked,
  refreshPageMarked,
  pauseDestructive,
  killSwitchActive,
  killSwitchReason,
  communityEligible,
  communityLoading,
}: CleanViewProps) {
  const t = UI_COPY[language];
  const onXPage = useIsOnXTab();
  const [running, setRunning] = useState(false);
  /** 「全部拉黑」是唯一一次点击影响上百个账号的操作，要求二次确认。 */
  const { isArmed, arm, reset } = useArmedConfirm();
  const [blockResult, setBlockResult] = useState<PageBlockResult | null>(null);
  const [operatingHandles, setOperatingHandles] = useState<Set<string>>(new Set());
  const [refreshing, setRefreshing] = useState(false);
  const [controllingQueue, setControllingQueue] = useState(false);
  const [queue, setQueue] = useState<PersistentBlockQueueState | null>(null);
  /**
   * 勾选只决定是否参与这次批量拉黑（行保留）；
   * 「移除」把整行移出本次清单（直到重新扫描出新的命中）。
   */
  const [deselectedHandles, setDeselectedHandles] = useState<Set<string>>(() => new Set());
  const [dismissedHandles, setDismissedHandles] = useState<Set<string>>(() => new Set());
  /** 上一个队列状态：page-batch 收尾时据此刷新页面黄框。 */
  const pageBatchQueueRef = useRef<PersistentBlockQueueState | null>(null);
  const refreshTimerRef = useRef<number | null>(null);
  // 安全额度：滚动 24h 已用数（账本事件驱动更新，渲染期不调 Date.now）
  const [safety, setSafety] = useState<SafetyLedger | null>(null);
  const [safetyUsed, setSafetyUsed] = useState(0);
  const [contributionStats, setContributionStats] = useState<ContributionStats | null>(null);
  const [communitySettings, setCommunitySettingsState] = useState<CommunitySettings | null>(null);
  const [blockedCount, setBlockedCount] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  /** 纯成功结果自动清理；含失败明细时保留到下次操作或刷新，避免用户来不及查看失败原因 */
  useEffect(() => {
    if (!blockResult || blockResult.failed.length > 0) return;
    const timeout = window.setTimeout(() => setBlockResult(null), 4000);
    return () => window.clearTimeout(timeout);
  }, [blockResult]);

  useEffect(
    () => () => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
    },
    [],
  );

  /**
   * page-batch 批量拉黑收尾（completed/cancelled）时，页面黄框已被逐个移除，
   * 重新拉一次让主按钮随真实剩余禁用。
   */
  const handleQueueChange = useCallback(
    (next: PersistentBlockQueueState | null): void => {
      const prev = pageBatchQueueRef.current;
      pageBatchQueueRef.current = next;
      setQueue(next);
      if (
        next &&
        next.source === 'page-batch' &&
        (next.status === 'completed' || next.status === 'cancelled') &&
        prev &&
        prev.source === 'page-batch' &&
        (prev.status === 'running' || prev.status === 'paused')
      ) {
        void refreshPageMarked();
      }
    },
    [refreshPageMarked],
  );

  useEffect(() => {
    let active = true;
    void getPersistentBlockQueue().then((value) => {
      if (active) setQueue(value);
    });
    void loadSafetyLedger().then((ledger) => {
      if (!active) return;
      setSafety(ledger);
      setSafetyUsed(usedInWindow(ledger, Date.now()));
    });
    const refreshCommunityState = (): void => {
      void getCommunitySettings()
        .then((next) => {
          if (active) setCommunitySettingsState(next);
        })
        .catch(() => undefined);
    };
    refreshCommunityState();
    void getBlockedAccounts()
      .then((list) => {
        if (active) setBlockedCount(list.length);
      })
      .catch(() => undefined);
    const refreshContributionStats = (): void => {
      void getContributionStats()
        .then((stats) => {
          if (active) setContributionStats(stats);
        })
        .catch(() => undefined);
    };
    refreshContributionStats();
    const unsubs = [
      subscribePersistentBlockQueue((next) => {
        if (active) handleQueueChange(next);
      }),
      subscribeSafetyLedger((ledger) => {
        if (!active) return;
        setSafety(ledger);
        setSafetyUsed(usedInWindow(ledger, Date.now()));
      }),
      subscribeBlocked((list) => {
        if (active) setBlockedCount(list.length);
      }),
      subscribeCommunity(() => {
        if (active) {
          refreshCommunityState();
          refreshContributionStats();
        }
      }),
    ];
    return () => {
      active = false;
      unsubs.forEach((unsub) => unsub());
    };
  }, [handleQueueChange]);

  const pageCount = pageMarked?.length ?? null;

  const displayedItems = useMemo(
    () => (pageMarked ?? []).filter((item) => !dismissedHandles.has(item.handle)),
    [pageMarked, dismissedHandles],
  );
  const pendingItems = useMemo(
    () => displayedItems.filter((item) => !deselectedHandles.has(item.handle)),
    [displayedItems, deselectedHandles],
  );
  const pendingCount = pendingItems.length;
  const allSelected = displayedItems.length > 0 && pendingCount === displayedItems.length;

  // 切走再回来：回到上次看的位置
  useListPosition({
    storageKey: 'cleanPositionV1',
    pageKey: 'clean',
    rootRef,
    ready: displayedItems.length > 0,
  });

  function toggleSelect(handle: string): void {
    setDeselectedHandles((prev) => {
      const next = new Set(prev);
      if (next.has(handle)) next.delete(handle);
      else next.add(handle);
      return next;
    });
  }

  function forget(handle: string): void {
    setDismissedHandles((prev) => new Set(prev).add(handle));
    setDeselectedHandles((prev) => {
      const next = new Set(prev);
      next.delete(handle);
      return next;
    });
  }

  function restoreDismissed(): void {
    setDismissedHandles(new Set());
  }

  function toggleSelectAll(): void {
    if (displayedItems.length === 0) return;
    setDeselectedHandles(
      allSelected ? new Set(displayedItems.map((item) => item.handle)) : new Set(),
    );
  }

  async function handleRefresh(): Promise<void> {
    setRefreshing(true);
    setBlockResult(null);
    try {
      await refreshPageMarked();
    } finally {
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = window.setTimeout(() => {
        refreshTimerRef.current = null;
        setRefreshing(false);
      }, 500);
    }
  }

  async function runBatch(): Promise<void> {
    if (pendingCount === 0) return;
    setRunning(true);
    notify(null);
    setBlockResult(null);
    try {
      const result = (await sendToXPage({
        type: 'feedsieve:run-page-block',
        handles: pendingItems.map((item) => item.handle),
      })) as { status?: string; count?: number; error?: string };
      if (result?.status === 'error' && result.error === 'kill_switch') {
        notify(t.killSwitchActive(killSwitchReason));
      } else if (result?.status === 'started') {
        setQueue(await getPersistentBlockQueue());
        // 全部被过滤（已拉黑/白名单/关注）时立即刷新，主按钮即刻回到禁用态
        if ((result.count ?? 0) === 0) await refreshPageMarked();
      } else if (Array.isArray((result as unknown as PageBlockResult)?.blocked)) {
        const done = result as unknown as PageBlockResult;
        setBlockResult(done);
        // 和「误标」「词库」等操作一致：结果走弹窗顶层的瞬时吐司，列表底部不再留一行常驻文字
        notify(
          done.failed.length > 0
            ? `${t.blockedResult(done.blocked.length)} · ${t.failedResult(done.failed.length)}`
            : t.blockedResult(done.blocked.length),
        );
        await refreshPageMarked();
      } else {
        throw new Error('page_queue_not_started');
      }
    } catch {
      notify(t.openXNotice);
    } finally {
      setRunning(false);
    }
  }

  async function startCommunityQueue(): Promise<void> {
    if (communityEligible.length === 0) return;
    setRunning(true);
    notify(null);
    try {
      const result = (await sendToXPage({
        type: 'feedsieve:community-block-start',
        items: communityEligible.map((entry) => ({
          handle: entry.handle,
          ...(entry.x_user_id ? { xUserId: entry.x_user_id } : {}),
          category: entry.category,
        })),
      })) as { status?: string; error?: string } | undefined | null;
      if (result?.status === 'error') {
        if (result.error === 'kill_switch') {
          notify(t.killSwitchActive(killSwitchReason));
        } else if (result.error === 'module-disabled') {
          notify(t.filterModuleDisabled);
        } else {
          notify(t.failed);
        }
        return;
      }
      if (result?.status === 'started') {
        setQueue(await getPersistentBlockQueue());
        return;
      }
      notify(t.openXNotice);
    } catch {
      notify(t.openXNotice);
    } finally {
      setRunning(false);
    }
  }

  async function markFalsePositive(item: PageMarkedItem): Promise<void> {
    setOperatingHandles((prev) => new Set(prev).add(item.handle));
    notify(null);
    try {
      const sample = createTrainingSample(
        item.handle,
        'false-positive',
        item.evidence ?? { tweetText: item.snippet, displayName: item.displayName },
      );
      await addAllowlist(
        item.handle,
        undefined,
        {
          detectionSource: item.evidence?.detectionSource ?? 'heuristic',
          ruleId: item.evidence?.ruleId,
          detectionReason: item.reason,
        },
        item.displayName,
        sample,
      );
      void syncLocalLabels();
      notify(t.allowlistAdded(item.handle));
      // 本地立即移除，不等 content script 广播回来的刷新
      forget(item.handle);
      try {
        await refreshPageMarked();
      } catch {
        // 白名单已落盘且本地行已移除，刷新失败不应误报未打开 X
      }
    } catch {
      notify(t.openXNotice);
    } finally {
      setOperatingHandles((prev) => {
        const next = new Set(prev);
        next.delete(item.handle);
        return next;
      });
    }
  }

  async function controlQueue(action: 'resume' | 'pause' | 'cancel'): Promise<void> {
    if (controllingQueue) return;
    setControllingQueue(true);
    try {
      await sendToXPage({ type: `feedsieve:block-queue-${action}` });
    } catch {
      notify(t.openXNotice);
    } finally {
      setControllingQueue(false);
    }
  }

  const queueSummary = blockQueueProgress(queue);
  const queueDone = queueSummary.success + queueSummary.failed;
  const queueActive = Boolean(
    queue && queueSummary.total > 0 && (queue.status === 'running' || queue.status === 'paused'),
  );
  // 队列收尾后的失败项留在触发它的区块里，原因如实展示，避免无声的死循环
  const failedTasks = (source: PersistentBlockQueueState['source']) =>
    queue && queue.source === source && !queueActive
      ? queue.tasks
          .filter((task) => task.status === 'failed')
          .map((task) => ({ handle: task.handle, code: task.failureCode }))
      : [];
  const queueStatusLabel = queue
    ? {
        running: t.queueRunning,
        paused: t.queuePaused,
        completed: t.queueCompleted,
        cancelled: t.queueCancelled,
      }[queue.status]
    : '';
  // 只有额度用尽 / 短窗限流两种暂停需要解释
  const queuePauseNote =
    queue?.status === 'paused' && queue.pauseReason === 'quota_exhausted'
      ? t.queuePausedQuota(safety?.budget ?? SAFETY_PRESETS[DEFAULT_PRESET].dailyLimit)
      : queue?.status === 'paused' && queue.pauseReason === 'rate_limit_storm'
        ? t.queuePausedRateLimit
        : null;
  const queuePanel = (source: PersistentBlockQueueState['source']) =>
    queueActive && queue!.source === source ? (
      <QueuePanel
        language={language}
        queue={queue!}
        done={queueDone}
        total={queueSummary.total}
        failed={queueSummary.failed}
        controlling={controllingQueue}
        statusLabel={queueStatusLabel}
        pauseNote={queuePauseNote}
        onControl={(action) => void controlQueue(action)}
      />
    ) : null;

  async function updateQuickFilter(patch: {
    enabled?: boolean;
    strength?: MarkStrength;
  }): Promise<void> {
    setCommunitySettingsState((prev) => (prev ? { ...prev, ...patch } : prev));
    try {
      const saved = await setCommunitySettings(patch);
      setCommunitySettingsState(saved);
    } catch {
      notify(t.failed);
    }
  }

  const busy = running || queueActive || pauseDestructive;

  return (
    <div className="view clean-view" ref={rootRef}>
      {pauseDestructive ? (
        <p className="alert" role="status">
          {killSwitchActive ? t.killSwitchActive(killSwitchReason) : t.blockUnavailable}
        </p>
      ) : null}

      <section
        className="block flex flex-col gap-2 pb-2.5"
        aria-label={t.filterRules}
        data-testid="clean-quick-bar"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ToneSwitch
              checked={communitySettings?.enabled ?? true}
              disabled={communitySettings === null}
              label={t.autoMark}
              onCheckedChange={(enabled) => void updateQuickFilter({ enabled })}
            />
            <span className="text-[13px] font-medium text-[var(--tone-ink)]">{t.autoMark}</span>
          </div>
          <ToneButton
            variant="ghost"
            size="xs"
            className="text-button tone-tabular shrink-0"
            data-testid="clean-blocked-link"
            onClick={() => openPopupRoute('?view=lists&list=blocked')}
          >
            <span>{t.manageBlocked}</span>
            {blockedCount !== null && blockedCount > 0 ? (
              <span className="text-[var(--tone-ink-muted)]">{blockedCount}</span>
            ) : null}
            <AppIcon name="chevron" size={13} />
          </ToneButton>
        </div>
        {(communitySettings?.enabled ?? true) ? (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-[var(--tone-ink-secondary)]">{t.strength}</span>
            <ToneSegmentedControl
              ariaLabel={t.strength}
              size="sm"
              value={communitySettings?.strength ?? 'standard'}
              onChange={(strength: MarkStrength) => void updateQuickFilter({ strength })}
              items={MARK_STRENGTHS.map((strength: MarkStrength) => ({
                value: strength,
                label: STRENGTH_LABELS[language][strength],
                disabled: communitySettings === null,
              }))}
            />
          </div>
        ) : null}
      </section>

      <section className="block" aria-label={t.pageMarked}>
        <div className="block-head">
          <h2>{t.pageMarked}</h2>
          {displayedItems.length > 0 ? (
            <ToneBadge tone="neutral" className="count">
              {displayedItems.length}
            </ToneBadge>
          ) : null}
          <ToneHelpIcon
            text={
              displayedItems.length === 0
                ? !onXPage
                  ? t.cleanNotOnXHint
                  : pageCount !== null && pageCount > 0 && dismissedHandles.size > 0
                    ? t.cleanAllDismissedHint
                    : t.pageCleanHint
                : t.manualBlockHint
            }
          />
          {safety && safetyUsed > 0 ? (
            <ToneBadge tone="neutral" className="quota">
              {t.safetyQuota(safetyUsed, safety.budget)}
            </ToneBadge>
          ) : null}
          <ToneTooltip content={t.refreshPage}>
            <ToneButton
              variant="ghost"
              size="icon-xs"
              className={`icon-button toolbar-end${refreshing ? ' is-spinning' : ''}`}
              aria-label={t.refreshPage}
              disabled={running || refreshing}
              onClick={() => void handleRefresh()}
            >
              <AppIcon name="refresh" size={15} />
            </ToneButton>
          </ToneTooltip>
        </div>

        {pageCount === null ? (
          <SkeletonList />
        ) : displayedItems.length === 0 ? (
          pageCount > 0 && dismissedHandles.size > 0 ? (
            <ToneEmptyState
              illustration="inbox"
              className="is-clean"
              title={t.allDismissed}
              action={
                <ToneButton variant="secondary" size="xs" onClick={restoreDismissed}>
                  {t.hotRestore}
                </ToneButton>
              }
            />
          ) : !onXPage ? (
            <ToneEmptyState
              illustration="offline"
              className="is-clean"
              title={t.cleanNotOnX}
              action={
                <ToneButton variant="primary" size="xs" onClick={() => void openXPage('/home')}>
                  {t.cleanOpenX}
                </ToneButton>
              }
              secondaryAction={
                <ToneButton
                  variant="ghost"
                  size="xs"
                  loading={refreshing}
                  onClick={() => void handleRefresh()}
                >
                  {t.cleanRefresh}
                </ToneButton>
              }
            />
          ) : (
            <ToneEmptyState
              illustration="shield"
              className="is-clean"
              title={t.pageClean}
              action={
                <ToneButton
                  variant="secondary"
                  size="xs"
                  onClick={() => openPopupRoute('?view=keywords')}
                >
                  {t.cleanAdjustRules}
                </ToneButton>
              }
              secondaryAction={
                <ToneButton
                  variant="ghost"
                  size="xs"
                  onClick={() => openPopupRoute('?view=lists&list=blocked')}
                >
                  {t.cleanViewBlocked}
                </ToneButton>
              }
            />
          )
        ) : (
          <>
            <ul className="marked-list" aria-label={t.pageMarked}>
              {displayedItems.map((item) => {
                const isOperating = operatingHandles.has(item.handle);
                const isDeselected = deselectedHandles.has(item.handle);
                const category = categoryLabel(item.category, language);
                const reason = item.reason
                  .split(' · ')
                  .filter((part) => part.trim() !== category)
                  .join(' · ');
                return (
                  <li key={item.handle} className={isDeselected ? 'is-deselected' : ''}>
                    <ToneTooltip content={t.selectForBlock}>
                      <span className="inline-flex shrink-0 items-center pt-0.5">
                        <ToneCheckbox
                          checked={!isDeselected}
                          onCheckedChange={() => toggleSelect(item.handle)}
                          aria-label={`${t.selectForBlock}: @${item.handle}`}
                        />
                      </span>
                    </ToneTooltip>
                    <div className="marked-body">
                      <div className="marked-line">
                        <span className="marked-handle">@{item.handle}</span>
                        {item.displayName ? (
                          <span className="marked-name">{item.displayName}</span>
                        ) : null}
                        <div className="row-actions">
                          <ToneTooltip content={t.falsePositiveHint}>
                            <ToneButton
                              variant="ghost"
                              size="xs"
                              className="text-button"
                              aria-label={`${t.falsePositive}: @${item.handle}`}
                              loading={isOperating}
                              disabled={isOperating || running}
                              onClick={() => void markFalsePositive(item)}
                            >
                              {t.falsePositive}
                            </ToneButton>
                          </ToneTooltip>
                          <ToneTooltip content={t.excludeItemHint}>
                            <ToneButton
                              variant="ghost"
                              size="icon-xs"
                              className="icon-button"
                              aria-label={`${t.excludeItem}: @${item.handle}`}
                              onClick={() => forget(item.handle)}
                            >
                              <AppIcon name="x" size={14} />
                            </ToneButton>
                          </ToneTooltip>
                        </div>
                      </div>
                      <div className="marked-reason">
                        <span className="category-tag" data-category={item.category}>
                          {category}
                        </span>
                        {reason ? (
                          <TipText className="reason-text" text={item.reason}>
                            {reason}
                          </TipText>
                        ) : null}
                      </div>
                      <p className="marked-snippet">{item.snippet || t.noPostContent}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="action-bar">
              <ToneButton
                variant="ghost"
                size="sm"
                className="text-button"
                onClick={toggleSelectAll}
              >
                {allSelected ? t.deselectAll : t.selectAll}
              </ToneButton>
              <ToneButton
                variant="primary"
                size="sm"
                className="primary-button"
                loading={running}
                disabled={pendingCount === 0 || busy}
                onClick={() => void runBatch()}
              >
                {running ? t.processing : t.blockCount(pendingCount)}
              </ToneButton>
            </div>
          </>
        )}

        <FailedList items={blockResult?.failed ?? failedTasks('page-batch')} language={language} />
        {queuePanel('page-batch')}
      </section>

      <section className="block" aria-label={t.communityBlocklist}>
        <div className="row community-row">
          <div className="row-label">
            <strong className="font-medium">{t.communityBlocklist}</strong>
            <span className="row-meta tone-tabular">
              {communityLoading ? '…' : t.communityRemaining(communityEligible.length)}
            </span>
          </div>
          <OfficialLinkIcon target="blacklist" label={t.siteBlacklist} />
          <ToneButton
            variant={isArmed('community') ? 'destructive' : 'secondary'}
            size="sm"
            className="secondary-button"
            disabled={busy || communityLoading || communityEligible.length === 0}
            onClick={() => {
              if (!arm('community')) return;
              reset();
              void startCommunityQueue();
            }}
          >
            {isArmed('community') ? t.confirmBlockAll(communityEligible.length) : t.blockAll}
          </ToneButton>
        </div>
        {hasAnyContribution(contributionStats) ? (
          <div className="contribution-stats-bar" data-testid="contribution-stats">
            <span className="contribution-stats-text tone-tabular">
              {t.contributionStats(
                contributionStats.reports,
                contributionStats.adopted,
                contributionStats.rescues,
              )}
            </span>
            <ToneHelpIcon text={t.contributionStatsHint} />
          </div>
        ) : null}
        {queuePanel('community-batch')}
        {failedTasks('community-batch').length > 0 ? (
          <FailedList items={failedTasks('community-batch')} language={language} />
        ) : null}
      </section>
    </div>
  );
}
