import { accountTier } from '@feedsieve/metrics';
/**
 * 「发现 › 博主」的非单人态：全站博主排行榜 + 本机「我看过的」博主目录。
 *
 * - 「全站」拉取 GET /v1/profile-leaderboard（服务端每 2 小时预计算、带 ETag），先显上次缓存再后台刷新；
 *   「仅本地运行」开启时零网络请求，默认落到「我看过的」。
 * - 「我看过的」由后台从本机 profileCatalog 汇总，离线可用。
 * - 点击任意博主直接在侧边栏调出他的完整洞察与导出页；右侧外链按钮可一键跳转 X 主页。
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ToneButton,
  ToneEmptyState,
  ToneInput,
  ToneSegmentedControl,
  ToneSelect,
  ToneTooltip,
} from '../../../src/components/ui';
import { getCommunitySettings } from '../../../src/lib/community/community-settings';
import { formatCount } from '../../../src/lib/insight/format';
import { PROFILE_UPDATED_MESSAGE } from '../../../src/lib/insight/profile-catalog';
import type { CreatorListItem } from '../../../src/lib/insight/profile-summary';
import { API_BASE } from '../../../src/lib/platform/api-base';
import { UI_COPY, type UiLanguage } from '../../../src/lib/platform/i18n';
import { Avatar, shortAgo, TierPill, VerifiedMark } from './post-parts';
import {
  asLocalCreatorList,
  asProfileLeaderboard,
  filterAndSortCreators,
  formatMultipleText,
  GLOBAL_LEADERBOARD_SORTS,
  isLeaderboardSort,
  LOCAL_LEADERBOARD_SORTS,
  type LeaderboardLang,
  type LeaderboardScope,
  type LeaderboardSort,
  type ProfileLeaderboardData,
} from './profile-model';
import { AppIcon, HelpIcon, SkeletonList } from './shared';

const PAGE_SIZE = 20;
const CLOCK_MS = 60_000;
const GLOBAL_CACHE_KEY = 'profileLeaderboardCacheV1';
const SCOPE_KEY = 'profileBoardScopeV1';
const SORT_KEY = 'profileBoardSortV1';
const LANG_KEY = 'profileBoardLangV1';
const OUTLIER_RATE_ACCENT = 0.1;

interface ProfileLeaderboardProps {
  language: UiLanguage;
  onSelect: (creator: CreatorListItem) => void;
  openTab: (url: string) => Promise<void>;
  onFocusNotes?: () => void;
}

function effectiveSort(scope: LeaderboardScope, sort: LeaderboardSort): LeaderboardSort {
  if (scope === 'global' && sort === 'recent') return 'medianViews';
  return sort;
}

function formatRate(rate: number): string {
  const pct = rate * 100;
  return pct >= 10 ? `${Math.round(pct)}%` : `${pct.toFixed(1)}%`;
}

export default function ProfileLeaderboard({
  language,
  onSelect,
  openTab,
  onFocusNotes,
}: ProfileLeaderboardProps) {
  const t = UI_COPY[language];
  const [scope, setScope] = useState<LeaderboardScope>('global');
  const [sort, setSort] = useState<LeaderboardSort>('medianViews');
  const [langFilter, setLangFilter] = useState<LeaderboardLang>('all');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [prefsReady, setPrefsReady] = useState(false);
  const [autoContribute, setAutoContribute] = useState(true);
  // undefined = 加载中；null = 拉取失败且无缓存
  const [globalBoard, setGlobalBoard] = useState<ProfileLeaderboardData | null | undefined>(
    undefined,
  );
  const [globalStale, setGlobalStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [localList, setLocalList] = useState<CreatorListItem[] | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [now, setNow] = useState(() => Date.now());
  const sentinelRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      browser.storage.local
        .get([SCOPE_KEY, SORT_KEY, LANG_KEY])
        .catch((): Record<string, unknown> => ({})),
      getCommunitySettings().catch(() => ({ autoContribute: true })),
    ]).then(([stored, settings]) => {
      if (!active) return;
      const allowCloud = settings.autoContribute;
      setAutoContribute(allowCloud);
      const savedScope: LeaderboardScope =
        stored[SCOPE_KEY] === 'global' || stored[SCOPE_KEY] === 'local'
          ? stored[SCOPE_KEY]
          : allowCloud
            ? 'global'
            : 'local';
      setScope(allowCloud ? savedScope : 'local');
      if (isLeaderboardSort(stored[SORT_KEY])) setSort(stored[SORT_KEY]);
      if (stored[LANG_KEY] === 'zh' || stored[LANG_KEY] === 'all') setLangFilter(stored[LANG_KEY]);
      setPrefsReady(true);
    });
    const onStorageChange = (
      changes: Record<string, { newValue?: unknown }>,
      area: string,
    ): void => {
      if (area !== 'local' || !changes.communitySettings) return;
      const raw = changes.communitySettings.newValue as { autoContribute?: unknown } | undefined;
      if (raw && typeof raw === 'object') {
        const allowCloud = raw.autoContribute !== false;
        setAutoContribute(allowCloud);
        if (!allowCloud) setRefreshing(false);
      }
    };
    browser.storage?.onChanged?.addListener(onStorageChange);
    const clock = window.setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => {
      active = false;
      window.clearInterval(clock);
      browser.storage?.onChanged?.removeListener(onStorageChange);
    };
  }, []);

  // 全站榜：仅在 prefsReady && scope === 'global' && 允许联网时请求；先展示本地缓存，再静默刷新
  useEffect(() => {
    if (!prefsReady || scope !== 'global' || !autoContribute) return;
    let active = true;
    let fetched = false;
    const controller = new AbortController();
    void browser.storage.local
      .get(GLOBAL_CACHE_KEY)
      .then((stored) => {
        if (!active || fetched) return;
        const cached = asProfileLeaderboard(stored[GLOBAL_CACHE_KEY]);
        if (cached) setGlobalBoard((prev) => prev ?? cached);
      })
      .catch(() => undefined);

    const cacheMode: RequestCache = reloadTick > 0 ? 'no-cache' : 'default';
    void fetch(`${API_BASE}/v1/profile-leaderboard`, {
      credentials: 'omit',
      cache: cacheMode,
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : null))
      .catch((error: unknown) => {
        if (
          controller.signal.aborted ||
          (error instanceof DOMException && error.name === 'AbortError')
        ) {
          return undefined;
        }
        return null;
      })
      .then((body: unknown) => {
        if (!active || controller.signal.aborted || body === undefined) return;
        const at = Date.now();
        const parsed = asProfileLeaderboard(body);
        if (parsed) {
          fetched = true;
          setGlobalBoard(parsed);
          setGlobalStale(false);
          void browser.storage.local.set({ [GLOBAL_CACHE_KEY]: body }).catch(() => undefined);
        } else {
          setGlobalBoard((prev) => prev ?? null);
          setGlobalStale(true);
        }
        setNow(at);
        setRefreshing(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [prefsReady, scope, autoContribute, reloadTick]);

  // 本机「我看过的」：向后台请求摘要列表，并在本机帖子库更新时刷新
  useEffect(() => {
    if (!prefsReady || scope !== 'local') return;
    let active = true;
    const loadLocal = (): void => {
      void browser.runtime
        .sendMessage({ type: 'feedsieve:profile-list' })
        .then(asLocalCreatorList, () => [])
        .then((items) => {
          if (!active) return;
          setLocalList(items);
          setNow(Date.now());
        });
    };
    const onMessage = (message: unknown): void => {
      const msg = message as { type?: string } | null;
      if (msg?.type === PROFILE_UPDATED_MESSAGE) loadLocal();
    };
    loadLocal();
    browser.runtime.onMessage?.addListener(onMessage);
    return () => {
      active = false;
      browser.runtime.onMessage?.removeListener(onMessage);
    };
  }, [prefsReady, scope]);

  const activeSort = effectiveSort(scope, sort);
  const sortOptions = scope === 'global' ? GLOBAL_LEADERBOARD_SORTS : LOCAL_LEADERBOARD_SORTS;

  const rawList = useMemo(
    () => (scope === 'global' ? (globalBoard?.creators ?? []) : (localList ?? [])),
    [scope, globalBoard, localList],
  );
  const filtered = useMemo(
    () =>
      filterAndSortCreators(rawList, { sort: activeSort, lang: langFilter, query: deferredQuery }),
    [rawList, activeSort, langFilter, deferredQuery],
  );

  // 切范围、切排序、改过滤时重置分页条数
  const [listKey, setListKey] = useState('');
  const nextListKey = `${scope}|${activeSort}|${langFilter}|${deferredQuery}`;
  if (listKey !== nextListKey) {
    setListKey(nextListKey);
    setVisibleCount(PAGE_SIZE);
  }

  const shown = filtered.slice(0, visibleCount);
  const hasMore = filtered.length > shown.length;

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!hasMore || !sentinel || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((item) => item.isIntersecting)) setVisibleCount((n) => n + PAGE_SIZE);
      },
      { root: sentinel.closest('.popup-content'), rootMargin: '0px 0px 400px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, visibleCount]);

  function changeScope(next: LeaderboardScope): void {
    setScope(next);
    void browser.storage.local.set({ [SCOPE_KEY]: next }).catch(() => undefined);
  }

  function changeSort(next: LeaderboardSort): void {
    setSort(next);
    void browser.storage.local.set({ [SORT_KEY]: next }).catch(() => undefined);
  }

  function toggleLang(): void {
    const next: LeaderboardLang = langFilter === 'zh' ? 'all' : 'zh';
    setLangFilter(next);
    void browser.storage.local.set({ [LANG_KEY]: next }).catch(() => undefined);
  }

  function refreshGlobal(): void {
    if (refreshing || !autoContribute) return;
    setRefreshing(true);
    setReloadTick((n) => n + 1);
  }

  const isGlobal = scope === 'global';
  const loading =
    !prefsReady || (isGlobal ? autoContribute && globalBoard === undefined : localList === null);

  const renderMetricRow = (creator: CreatorListItem) => {
    const chips: Array<{ key: string; text: string; active?: boolean; accent?: boolean }> = [];
    if (creator.medianViews !== null) {
      chips.push({
        key: 'median',
        text: t.profileBoardMetricMedian(formatCount(creator.medianViews, language)),
        active: activeSort === 'medianViews',
      });
    }
    if (creator.outlierRate !== null) {
      chips.push({
        key: 'outlier',
        text: t.profileBoardMetricOutlier(`${Math.round(creator.outlierRate * 100)}%`),
        active: activeSort === 'outlierRate',
        accent: creator.outlierRate >= OUTLIER_RATE_ACCENT,
      });
    }
    if (activeSort === 'saveRate' && creator.saveRate !== null) {
      chips.push({
        key: 'save',
        text: t.profileBoardMetricSave(formatRate(creator.saveRate)),
        active: true,
      });
    } else if (creator.breakout !== null) {
      chips.push({
        key: 'breakout',
        text: t.profileBoardMetricBreakout(formatMultipleText(creator.breakout)),
        active: activeSort === 'breakout',
      });
    } else if (creator.saveRate !== null) {
      chips.push({
        key: 'save',
        text: t.profileBoardMetricSave(formatRate(creator.saveRate)),
        active: activeSort === 'saveRate',
      });
    } else if (creator.postCount !== undefined && creator.postCount > 0) {
      chips.push({
        key: 'posts',
        text: t.profileBoardMetricSample(creator.postCount),
      });
    }
    if (!isGlobal && activeSort === 'recent' && creator.lastVisitAt) {
      chips.push({
        key: 'visited',
        text: shortAgo(creator.lastVisitAt, now, language),
        active: true,
      });
    }
    if (chips.length === 0) {
      return (
        <div className="creator-metrics tone-tabular">
          <span>{t.profileBoardMetricSample(creator.postCount ?? creator.sample)}</span>
        </div>
      );
    }
    return (
      <div className="creator-metrics tone-tabular">
        {chips.map((chip) => (
          <span
            key={chip.key}
            className={
              `${chip.active ? 'is-key' : ''}${chip.accent ? ' is-accent' : ''}`.trim() || undefined
            }
          >
            {chip.text}
          </span>
        ))}
      </div>
    );
  };

  const scopeItems = [
    { value: 'global' as const, label: t.profileBoardScopeGlobal },
    { value: 'local' as const, label: t.profileBoardScopeLocal },
  ];

  const sortSelectOptions = sortOptions.map((option) => ({
    value: option,
    label: t.profileBoardSortOptions[option],
  }));

  return (
    <div className="creator-board">
      <div className="view-toolbar">
        <ToneSegmentedControl
          items={scopeItems}
          value={scope}
          onChange={changeScope}
          size="sm"
          ariaLabel={t.scopeLabel}
          className="segmented"
        />
        <ToneSelect
          value={activeSort}
          onValueChange={(next) => {
            if (isLeaderboardSort(next)) changeSort(next);
          }}
          options={sortSelectOptions}
          size="sm"
          ariaLabel={t.profileBoardSort}
          className="sort-select"
        />
        <HelpIcon text={isGlobal ? t.profileBoardHintGlobal : t.profileBoardHintLocal} />
        <ToneButton
          variant="secondary"
          size="xs"
          pill
          className={`chip toolbar-end${
            langFilter === 'zh'
              ? ' is-on border-[var(--tone-accent)] bg-[var(--tone-accent-soft)] font-semibold text-[var(--tone-accent-ink)] hover:border-[var(--tone-accent)] hover:bg-[var(--tone-accent-soft)]'
              : ' text-[var(--tone-ink-secondary)]'
          }`}
          aria-pressed={langFilter === 'zh'}
          onClick={toggleLang}
        >
          {t.langZhOnly}
        </ToneButton>
      </div>

      {isGlobal && autoContribute && globalBoard ? (
        <div className="hot-meta-row">
          <span className={`list-meta${globalStale ? ' is-stale' : ''}`}>
            {globalStale ? (
              <ToneTooltip content={t.globalStale} side="bottom">
                <span tabIndex={0}>
                  {now - globalBoard.generatedAt < 60_000
                    ? t.globalUpdatedNow
                    : t.globalUpdated(shortAgo(globalBoard.generatedAt, now, language))}
                </span>
              </ToneTooltip>
            ) : (
              <span>
                {now - globalBoard.generatedAt < 60_000
                  ? t.globalUpdatedNow
                  : t.globalUpdated(shortAgo(globalBoard.generatedAt, now, language))}
              </span>
            )}
            <ToneTooltip content={t.globalRefresh} side="bottom">
              <ToneButton
                variant="ghost"
                size="icon-xs"
                className={`icon-button list-refresh${refreshing ? ' is-spinning' : ''}`}
                aria-label={t.globalRefresh}
                disabled={refreshing}
                onClick={refreshGlobal}
              >
                <AppIcon name="refresh" size={13} />
              </ToneButton>
            </ToneTooltip>
          </span>
        </div>
      ) : null}

      {rawList.length > 0 ? (
        <div className="creator-search-row">
          <ToneInput
            size="sm"
            type="search"
            wrapperClassName="creator-search-input"
            value={query}
            clearable
            onClear={() => setQuery('')}
            placeholder={t.profileBoardSearch}
            aria-label={t.profileBoardSearch}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query) {
                event.stopPropagation();
                setQuery('');
              }
            }}
          />
        </div>
      ) : null}

      {loading ? (
        <SkeletonList />
      ) : isGlobal && !autoContribute ? (
        <ToneEmptyState
          illustration="offline"
          className="empty-state"
          title={t.profileBoardLocalOnly}
          hint={t.profileBoardLocalOnlyHint}
          action={
            <ToneButton variant="secondary" size="sm" onClick={() => changeScope('local')}>
              {t.profileBoardScopeLocal}
            </ToneButton>
          }
        />
      ) : isGlobal && globalBoard === null ? (
        <ToneEmptyState
          illustration="offline"
          className="empty-state"
          title={t.profileBoardUnavailable}
          hint={t.profileBoardUnavailableHint}
          action={
            <ToneButton
              variant="secondary"
              size="sm"
              aria-label={t.profileBoardRetry}
              loading={refreshing}
              onClick={refreshGlobal}
            >
              <AppIcon name="refresh" size={14} />
              <span>{t.profileBoardRetry}</span>
            </ToneButton>
          }
          secondaryAction={
            <ToneButton variant="ghost" size="sm" onClick={() => changeScope('local')}>
              {t.profileBoardScopeLocal}
            </ToneButton>
          }
        />
      ) : filtered.length === 0 ? (
        rawList.length > 0 ? (
          <ToneEmptyState
            illustration="search"
            className="empty-state"
            title={t.allFiltered}
            action={
              query.trim() || langFilter !== 'all' ? (
                <ToneButton
                  variant="secondary"
                  size="xs"
                  onClick={() => {
                    setQuery('');
                    if (langFilter !== 'all') {
                      setLangFilter('all');
                      void browser.storage.local.set({ [LANG_KEY]: 'all' }).catch(() => undefined);
                    }
                  }}
                >
                  {language === 'zh' ? '重置筛选' : 'Reset filters'}
                </ToneButton>
              ) : undefined
            }
          />
        ) : (
          <ToneEmptyState
            illustration="profile"
            className="empty-state"
            title={t.profileNotOnProfile}
            hint={t.profileNotOnProfileHint}
            action={
              <ToneButton
                variant="secondary"
                size="sm"
                onClick={() => void openTab('https://x.com/home')}
              >
                <span>{language === 'zh' ? '打开 X 主页' : 'Open X'}</span>
                <AppIcon name="external" size={14} />
              </ToneButton>
            }
            secondaryAction={
              onFocusNotes ? (
                <ToneButton variant="ghost" size="sm" onClick={onFocusNotes}>
                  {t.crmAllNotes}
                </ToneButton>
              ) : undefined
            }
          />
        )
      ) : (
        <ol
          className="creator-list"
          aria-label={isGlobal ? t.profileBoardScopeGlobal : t.profileBoardScopeLocal}
        >
          {shown.map((creator, index) => {
            const rank = index + 1;
            const tier = accountTier(creator.followers);
            return (
              <li key={creator.handle} className="creator-row">
                <button
                  type="button"
                  className="creator-item tone-focus"
                  onClick={() => onSelect(creator)}
                >
                  <span className={`post-rank tone-tabular${rank <= 3 ? ' is-top' : ''}`}>
                    {rank}
                  </span>
                  <Avatar item={creator} />
                  <div className="creator-main">
                    <div className="creator-head">
                      <span className="post-name">{creator.displayName ?? creator.handle}</span>
                      {creator.verified ? <VerifiedMark label={t.verified} /> : null}
                      <span className="post-handle">@{creator.handle}</span>
                      {tier !== null && creator.followers !== undefined ? (
                        <TierPill
                          tier={tier}
                          followers={creator.followers}
                          language={language}
                          highlight={activeSort === 'followers'}
                        />
                      ) : null}
                    </div>
                    {renderMetricRow(creator)}
                  </div>
                </button>
                <ToneTooltip content={t.profileBoardOpenX} side="bottom">
                  <ToneButton
                    variant="ghost"
                    size="icon-xs"
                    className="icon-button creator-open-x"
                    aria-label={`${t.profileBoardOpenX}: @${creator.handle}`}
                    onClick={() => void openTab(`https://x.com/${creator.handle}`)}
                  >
                    <AppIcon name="external" size={14} />
                  </ToneButton>
                </ToneTooltip>
              </li>
            );
          })}
          {hasMore ? <li ref={sentinelRef} className="list-sentinel" aria-hidden="true" /> : null}
        </ol>
      )}
    </div>
  );
}
