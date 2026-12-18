import {
  accountFlags,
  accountTier,
  analyzeProfile,
  followRatio,
  highLikesThreshold,
  HEATMAP_SLOT_HOURS,
  OUTLIER_MULTIPLE,
  PROFILE_MIN_SAMPLE,
  TIER_NAMES,
  type ProfileAnalysis,
} from '@feedsieve/metrics';
/**
 * 「主页」视图：跟随当前标签页，显示这个博主的账号卡、基线、爆款列表和规律。
 *
 * 数据来自后台的本地帖子库（profile-catalog.ts）：用户浏览时 X 已经加载的帖子，只存在本机。
 * 扩展不替用户滚动页面、不额外请求 X（docs/07 §1.3）；补数据靠用户自己点「在 X 搜高赞帖」。
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  ToneBadge,
  ToneButton,
  ToneCard,
  ToneDropdownMenu,
  ToneEmptyState,
  ToneInput,
  ToneSelect,
  ToneTooltip,
} from '../../../src/components/ui';
import { getCommunitySettings } from '../../../src/lib/community/community-settings';
import { PROFILE_FILL_UPDATED_MESSAGE } from '../../../src/lib/content/profile-fill';
import { INSIGHT_COPY } from '../../../src/lib/insight/copy';
import { formatCount } from '../../../src/lib/insight/format';
import {
  getProfileLineEnabled,
  setProfileLineEnabled,
  subscribeProfileLineEnabled,
} from '../../../src/lib/insight/insight-settings';
import {
  PROFILE_UPDATED_MESSAGE,
  type CatalogAccount,
  type CatalogEntry,
  type CatalogPost,
} from '../../../src/lib/insight/profile-catalog';
import type { CreatorListItem } from '../../../src/lib/insight/profile-summary';
import { INSIGHT_READ_MESSAGE } from '../../../src/lib/insight/read-tracker';
import { drawProfileShareCard, pickSharePosts } from '../../../src/lib/insight/share-card';
import { API_BASE } from '../../../src/lib/platform/api-base';
import { UI_COPY, type UiLanguage } from '../../../src/lib/platform/i18n';
import { canvasToBlob } from '../../../src/lib/share/canvas-kit';
import { Avatar, PostActions, readableText, shortAgo, VerifiedMark } from './post-parts';
import {
  asCatalogEntry,
  formatMultipleText,
  GOOGLE_RANGES,
  googleSearchUrl,
  handleFromUrl,
  isProfileRange,
  isProfileSort,
  outliersMarkdown,
  postsCsv,
  postUrl,
  PROFILE_RANGES,
  PROFILE_SORTS,
  profileReportMarkdown,
  remoteProfileToCatalogEntry,
  topOutliers,
  visiblePosts,
  type GoogleRange,
  type ProfileRange,
  type ProfileSort,
  type RemoteProfilePage,
} from './profile-model';
import { AllNotesDirectory, ProfileCrmBar, useAccountNotesIndex } from './ProfileCrmSection';
import ProfileLeaderboard from './ProfileLeaderboard';
import { AppIcon, HelpIcon, IconButton, SkeletonList, Toggle } from './shared';
import { useListPosition } from './use-list-position';
import YearHeatmapCard from './YearHeatmapCard';

const PAGE_SIZE = 20;
const UPDATE_DEBOUNCE_MS = 500;
/** 补全状态兜底查询的间隔：广播正常时只为不漏掉结束，不靠它推进度。 */
const FILL_STATUS_POLL_MS = 3_000;
/** 「几分钟前」和刚发帖子的估算倍数随时间变化：每分钟重算一次。 */
const CLOCK_MS = 60_000;
const SORT_KEY = 'profileSortV1';
const RANGE_KEY = 'profileRangeV1';
const REPLIES_KEY = 'profileRepliesV1';
const PATTERNS_KEY = 'profilePatternsOpenV1';
/** 离开时停在列表哪里（storage.session）：切到别的栏目再回来还在这儿。 */
const POSITION_KEY = 'profilePositionV1';
const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000;
/** 爆款率达到这个比例时数字用金色。 */
const OUTLIER_RATE_ACCENT = 0.1;
/** 榜单远程只读预览：最多拉取 5 页（5000 条），内存缓存 5 分钟。 */
const REMOTE_PREVIEW_MAX_PAGES = 5;
const REMOTE_PREVIEW_TTL_MS = 5 * 60_000;

function fallbackAccountFromCreator(creator: CreatorListItem): Partial<CatalogAccount> {
  const account: Partial<CatalogAccount> = { handle: creator.handle };
  if (creator.displayName) account.displayName = creator.displayName;
  if (creator.avatarUrl) account.avatarUrl = creator.avatarUrl;
  if (creator.verified !== undefined) account.verified = creator.verified;
  if (creator.followers !== undefined) account.followers = creator.followers;
  if (creator.followingCount !== undefined) account.followingCount = creator.followingCount;
  if (creator.tweets !== undefined) account.tweets = creator.tweets;
  if (creator.joinedAt !== undefined) account.createdAt = creator.joinedAt;
  return account;
}

async function fetchRemoteProfileEntry(
  handle: string,
  fallbackAccount?: Partial<CatalogAccount>,
  signal?: AbortSignal,
): Promise<CatalogEntry | null> {
  const settings = await getCommunitySettings().catch(() => ({ autoContribute: true }));
  if (!settings.autoContribute || signal?.aborted) return null;
  const pages: RemoteProfilePage[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < REMOTE_PREVIEW_MAX_PAGES; page++) {
    if (signal?.aborted) return null;
    const url = `${API_BASE}/v1/profiles/${encodeURIComponent(handle)}${
      cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''
    }`;
    const response = await fetch(url, { credentials: 'omit', signal }).catch(() => null);
    if (signal?.aborted || !response?.ok) break;
    const body = (await response.json().catch(() => null)) as RemoteProfilePage | null;
    if (signal?.aborted || !body || typeof body !== 'object') break;
    pages.push(body);
    if (body.complete !== false || typeof body.cursor !== 'string' || !body.cursor) break;
    cursor = body.cursor;
  }
  if (signal?.aborted || pages.length === 0) return null;
  return remoteProfileToCatalogEntry(handle, pages, Date.now(), fallbackAccount);
}

interface ProfileViewProps {
  language: UiLanguage;
  notify: (message: string | null) => void;
  sendToXPage: (message: { type: string; postId?: string; handle?: string }) => Promise<unknown>;
}

/** 内容脚本对补全消息的响应（profile-fill.ts 的 ProfileFillResult）。 */
type FillReply =
  | { ok?: boolean; added?: number; stopped?: string; retryAfterMs?: number }
  | null
  | undefined;

/** 当前标签页的博主：切到别的页面（帖子详情、首页）时保留上一个，面板不闪。 */
function useActiveHandle(): string | null {
  const [handle, setHandle] = useState<string | null>(() => {
    // 从主页资料行打开的独立窗口没有 X 标签页可跟随，URL 里带着博主
    const fromQuery = new URLSearchParams(globalThis.location?.search ?? '').get('handle');
    return fromQuery && /^[a-z0-9_]{1,15}$/i.test(fromQuery) ? fromQuery.toLowerCase() : null;
  });
  useEffect(() => {
    let active = true;
    const apply = (url: string | undefined): void => {
      const next = handleFromUrl(url);
      if (active && next) setHandle(next);
    };
    // 侧边栏挂在某个窗口上，只认这个窗口的标签页（currentWindow）：
    // lastFocusedWindow 在多窗口时会读到别的窗口，面板就跟着别的窗口跳
    const query = (): void => {
      void browser.tabs
        .query({ active: true, currentWindow: true })
        .then((tabs) => apply(tabs[0]?.url))
        .catch(() => undefined);
    };
    const onActivated = (): void => query();
    // 别的窗口里的地址变化也会触发；重新查本窗口的激活标签页，不直接用事件里的地址
    const onUpdated = (_id: number, change: { url?: string }, tab: { active?: boolean }): void => {
      if (change.url && tab.active) query();
    };
    query();
    browser.tabs.onActivated?.addListener(onActivated);
    browser.tabs.onUpdated?.addListener(onUpdated);
    return () => {
      active = false;
      browser.tabs.onActivated?.removeListener(onActivated);
      browser.tabs.onUpdated?.removeListener(onUpdated);
    };
  }, []);
  return handle;
}

function MultipleBadge({
  value,
  estimated,
  views,
  medianViews,
  language,
}: {
  value: number;
  estimated: boolean;
  views: number | undefined;
  medianViews: number;
  language: UiLanguage;
}) {
  const t = UI_COPY[language];
  const outlier = value >= OUTLIER_MULTIPLE;
  const lines = [
    t.profileMultipleTip(
      views === undefined ? '—' : formatCount(views, language),
      formatCount(Math.round(medianViews), language),
      formatMultipleText(value),
    ),
    estimated ? t.profileEstimated : t.profileMultipleOutlier,
  ];
  return (
    <ToneTooltip content={lines.join('\n')} side="bottom" delay={120}>
      <span
        className={`multiple-tag${outlier ? ' is-outlier' : ''}`}
        tabIndex={0}
        aria-label={lines.join(' ')}
      >
        {estimated ? '~' : ''}
        {formatMultipleText(value)}
      </span>
    </ToneTooltip>
  );
}

function AccountCard({
  entry,
  now,
  language,
  tools,
}: {
  entry: CatalogEntry;
  now: number;
  language: UiLanguage;
  /** 右上角的图标按钮。 */
  tools?: ReactNode;
}) {
  const t = UI_COPY[language];
  const flagsCopy = INSIGHT_COPY[language];
  const { account } = entry;
  const tier = accountTier(account.followers);
  const ratio = followRatio(account.followingCount, account.followers);
  const flags = accountFlags({ ...account, now });
  const flagLabels: string[] = [
    flags.mutualFollowFarm ? flagsCopy.flagMutual : null,
    flags.newAccount ? flagsCopy.flagNew : null,
    flags.abnormalFollowRatio ? flagsCopy.flagRatio : null,
  ].filter((label): label is NonNullable<typeof label> => label !== null);
  // 账号资料是次要信息：照 X 主页的写法排成一行「1.2万 粉丝 · 3063 关注」
  // 计数是「数字 标签」；关注比是比值，写成「关注比 0.04」才读得顺
  const stats: Array<{ value: string; label: string; labelFirst?: boolean }> = [];
  if (account.followers !== undefined)
    stats.push({ value: formatCount(account.followers, language), label: t.profileFollowers });
  if (account.followingCount !== undefined) {
    stats.push({ value: formatCount(account.followingCount, language), label: t.profileFollowing });
  }
  if (ratio !== null) {
    stats.push({
      value: ratio < 0.01 ? '<0.01' : ratio.toFixed(2),
      label: t.profileRatio,
      labelFirst: true,
    });
  }
  if (account.tweets !== undefined)
    stats.push({ value: formatCount(account.tweets, language), label: t.profilePostsCount });
  const tierName =
    tier === null ? null : language === 'zh' ? TIER_NAMES[tier].zh : TIER_NAMES[tier].en;
  return (
    <ToneCard className="profile-card" role="region" aria-label={`@${account.handle}`}>
      <div className="profile-who">
        <Avatar item={account} />
        <div className="profile-names">
          <div className="post-who">
            <span className="post-name">{account.displayName ?? account.handle}</span>
            {account.verified ? <VerifiedMark label={t.verified} /> : null}
            {tierName ? (
              <ToneBadge
                tone="neutral"
                size="sm"
                icon={null}
                className="tier-tag"
                data-fs-tier-level={tier}
              >
                {tierName}
              </ToneBadge>
            ) : null}
          </div>
          <div className="profile-sub">
            <span className="post-handle">@{account.handle}</span>
            {account.createdAt !== undefined ? (
              <span className="post-meta">
                {t.profileJoined(Math.floor((now - account.createdAt) / YEAR_MS))}
              </span>
            ) : null}
          </div>
        </div>
        {tools ? <div className="profile-tools">{tools}</div> : null}
      </div>
      {stats.length > 0 ? (
        <p className="profile-stats tone-tabular">
          {stats.map(({ value, label, labelFirst }) => (
            <span key={label}>
              {labelFirst ? (
                <>
                  {label} <b>{value}</b>
                </>
              ) : (
                <>
                  <b>{value}</b> {label}
                </>
              )}
            </span>
          ))}
        </p>
      ) : null}
      {flagLabels.length > 0 ? (
        <div className="profile-flags">
          {flagLabels.map((label) => (
            <ToneBadge key={label} tone="error" size="sm" icon={null} className="flag-tag">
              {label}
            </ToneBadge>
          ))}
        </div>
      ) : null}
    </ToneCard>
  );
}

function BaselineLine({
  analysis,
  entry,
  now,
  language,
}: {
  analysis: ProfileAnalysis;
  entry: CatalogEntry;
  now: number;
  language: UiLanguage;
}) {
  const t = UI_COPY[language];
  const postCount = Object.keys(entry.posts).length;
  const since = new Date(entry.firstVisitAt).toLocaleDateString(language === 'zh' ? 'zh-CN' : 'en');
  const rate = analysis.outlierRate;
  const stats: Array<{ label: string; value: string; unit?: string; accent?: boolean }> = [
    {
      label: t.profileMedian,
      value: analysis.baseline
        ? formatCount(Math.round(analysis.baseline.medianViews), language)
        : '—',
    },
    {
      label: t.profileOutlierRate,
      value: rate === null ? '—' : String(Math.round(rate * 100)),
      ...(rate === null ? {} : { unit: '%' }),
      // 爆款率高的博主值得细看：和帖子上的爆款标签同一个金色
      accent: rate !== null && rate >= OUTLIER_RATE_ACCENT,
    },
    { label: t.profileCoverage, value: String(postCount), unit: t.profileCoverageUnit },
  ];
  const mature = analysis.baseline?.sample ?? 0;
  return (
    <ToneCard className="kpi-card">
      <dl className="tone-tabular">
        {stats.map((stat) => (
          <div key={stat.label} className={stat.accent ? 'is-accent' : undefined}>
            <dt>{stat.label}</dt>
            <dd>
              {stat.value}
              {stat.unit ? <small>{stat.unit}</small> : null}
            </dd>
          </div>
        ))}
      </dl>
      <span className="kpi-help">
        <HelpIcon
          text={
            analysis.baseline
              ? t.profileBaselineHint(mature, since)
              : t.profileSampleLow(Math.max(1, PROFILE_MIN_SAMPLE - countMature(entry, now)))
          }
        />
      </span>
    </ToneCard>
  );
}

function countMature(entry: CatalogEntry, now: number): number {
  const cutoff = now - 24 * 60 * 60 * 1000;
  return Object.values(entry.posts).filter(
    (post) =>
      post.kind !== 'reply' && post.views !== undefined && (post.createdAt ?? Infinity) <= cutoff,
  ).length;
}

function Patterns({
  analysis,
  language,
  open,
  onToggle,
}: {
  analysis: ProfileAnalysis;
  language: UiLanguage;
  open: boolean;
  onToggle: (open: boolean) => void;
}) {
  const t = UI_COPY[language];
  const heatmap = analysis.heatmap;
  const hasHeat = heatmap !== null;
  if (analysis.formats.length === 0 && !hasHeat) return null;
  const top = Math.max(1, ...analysis.formats.map((item) => item.medianMultiple));
  // 默认收起：爆款列表是这一页的主角，规律点开再看
  return (
    <details
      className="profile-patterns"
      open={open}
      onToggle={(event) => onToggle(event.currentTarget.open)}
    >
      <summary className="patterns-summary">
        <AppIcon name="chevron" size={14} className="patterns-chevron" />
        {t.profilePatterns}
      </summary>
      {analysis.formats.length > 0 ? (
        <>
          <h3 className="section-title">
            {t.profileFormats}
            <HelpIcon text={t.profileFormatsHint} />
          </h3>
          <ul className="format-bars">
            {analysis.formats.map((item) => (
              <li key={item.format}>
                <span className="format-name">{t.profileFormatNames[item.format]}</span>
                <span className="format-bar" aria-hidden="true">
                  <span style={{ width: `${Math.max(4, (item.medianMultiple / top) * 100)}%` }} />
                </span>
                <span className="format-value">{formatMultipleText(item.medianMultiple)}</span>
                <span className="format-count">{t.profileFormatCount(item.count)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {hasHeat && heatmap ? (
        <>
          <h3 className="section-title">
            {t.profileHeatmap}
            <HelpIcon text={t.profileHeatmapHint} />
          </h3>
          <div className="heatmap" role="table" aria-label={t.profileHeatmap}>
            {heatmap.cells.map((row, day) => (
              <div className="heatmap-row" role="row" key={day}>
                <span className="heatmap-day" role="rowheader">
                  {t.profileWeekdays[day]}
                </span>
                {row.map((value, slot) => {
                  const tipText = t.profileHeatCell(
                    t.profileWeekdays[day]!,
                    slot * HEATMAP_SLOT_HOURS,
                    (slot + 1) * HEATMAP_SLOT_HOURS,
                    value === null ? '—' : formatMultipleText(value),
                    heatmap.counts[day]![slot]!,
                  );
                  const level =
                    value === null
                      ? undefined
                      : Math.max(1, Math.min(5, Math.ceil((0.15 + value / OUTLIER_MULTIPLE) * 4)));
                  return (
                    <ToneTooltip key={slot} content={tipText} side="top" delay={120}>
                      <span
                        role="cell"
                        tabIndex={0}
                        className="heatmap-cell"
                        data-level={level}
                        aria-label={tipText}
                      />
                    </ToneTooltip>
                  );
                })}
              </div>
            ))}
            <div className="heatmap-row heatmap-hours" aria-hidden="true">
              <span className="heatmap-day" />
              {Array.from(
                { length: 24 / HEATMAP_SLOT_HOURS },
                (_, i) => i * HEATMAP_SLOT_HOURS,
              ).map((hour) => (
                <span key={hour} className="heatmap-hour">
                  {hour}
                </span>
              ))}
            </div>
          </div>
        </>
      ) : null}
    </details>
  );
}

function save(key: string, value: unknown): void {
  void browser.storage.local.set({ [key]: value }).catch(() => undefined);
}

function downloadFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

async function openTab(url: string): Promise<void> {
  try {
    const [current] = await browser.tabs.query({ active: true, currentWindow: true });
    await browser.tabs.create({
      url,
      active: true,
      ...(current?.index !== undefined ? { index: current.index + 1 } : {}),
    });
  } catch {
    window.open(url, '_blank', 'noopener');
  }
}

export default function ProfileView({ language, notify, sendToXPage }: ProfileViewProps) {
  const t = UI_COPY[language];
  const notesIndex = useAccountNotesIndex();
  const tabHandle = useActiveHandle();
  const [selectedCreator, setSelectedCreator] = useState<CreatorListItem | null>(null);
  const [showingBoard, setShowingBoard] = useState(false);
  const [lastTabHandle, setLastTabHandle] = useState<string | null>(tabHandle);
  if (tabHandle !== lastTabHandle) {
    setLastTabHandle(tabHandle);
    if (tabHandle !== null) {
      setSelectedCreator(null);
      setShowingBoard(false);
    }
  }
  const handle = selectedCreator ? selectedCreator.handle : showingBoard ? null : tabHandle;
  const isRemotePreview = selectedCreator !== null && selectedCreator.handle !== tabHandle;
  // undefined = 加载中；null = 还没有帖子库
  const [entry, setEntry] = useState<CatalogEntry | null | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now());
  const [sort, setSort] = useState<ProfileSort>('multiple');
  const [range, setRange] = useState<ProfileRange>('all');
  const [includeReplies, setIncludeReplies] = useState(false);
  const [patternsOpen, setPatternsOpen] = useState(true);
  // Google 搜索的小面板：关键词和时间范围
  const [googleOpen, setGoogleOpen] = useState(false);
  const [googleKeyword, setGoogleKeyword] = useState('');
  const [googleRange, setGoogleRange] = useState<GoogleRange>('any');
  // 导出弹出菜单（CSV / Markdown 报告）
  const [exportOpen, setExportOpen] = useState(false);
  const remoteCacheRef = useRef(new Map<string, { at: number; entry: CatalogEntry }>());
  const [profileLine, setProfileLine] = useState<boolean | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [visited, setVisited] = useState<Set<string>>(() => new Set());
  const [fillingHandle, setFillingHandle] = useState<string | null>(null);
  /** 这一轮是不是本面板发起的：是的话响应由 fillProfile 自己接收，轮询不插手。 */
  const fillOwnedRef = useRef(false);
  /** 轮询里观察到、但还没收尾的那一轮（面板重开 / 中途切回时）。 */
  const watchedFillRef = useRef<string | null>(null);
  /** 只有还停在这个博主的主页时才显示「停止」：切到别的标签页就发不到原来那轮了 */
  const filling = fillingHandle !== null && fillingHandle === handle;
  const sentinelRef = useRef<HTMLLIElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void browser.storage.local
      .get([SORT_KEY, RANGE_KEY, REPLIES_KEY, PATTERNS_KEY])
      .then((stored) => {
        if (isProfileSort(stored[SORT_KEY])) setSort(stored[SORT_KEY]);
        if (isProfileRange(stored[RANGE_KEY])) setRange(stored[RANGE_KEY]);
        if (typeof stored[REPLIES_KEY] === 'boolean') setIncludeReplies(stored[REPLIES_KEY]);
        if (typeof stored[PATTERNS_KEY] === 'boolean') setPatternsOpen(stored[PATTERNS_KEY]);
      })
      .catch(() => undefined);
    let active = true;
    void getProfileLineEnabled()
      .then((enabled) => {
        if (active) setProfileLine(enabled);
      })
      .catch(() => undefined);
    const unsub = browser.storage?.onChanged
      ? subscribeProfileLineEnabled((enabled) => {
          if (active) setProfileLine(enabled);
        })
      : () => undefined;
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const load = useCallback(
    async (
      target: string,
      selectedFallback: CreatorListItem | null = null,
      signal?: AbortSignal,
    ): Promise<CatalogEntry | null> => {
      const local = await browser.runtime
        .sendMessage({ type: 'feedsieve:profile-get', handle: target })
        .then(
          (value: unknown) => asCatalogEntry(value, target),
          () => null,
        );
      if (signal?.aborted) return null;
      if (local && Object.keys(local.posts).length > 0) return local;
      // 榜单里点进未在本机访问过的博主：只读拉取服务端众包帖子库预览，不写本机 storage.local
      if (selectedFallback && selectedFallback.handle === target) {
        const cached = remoteCacheRef.current.get(target);
        if (cached && Date.now() - cached.at < REMOTE_PREVIEW_TTL_MS) return cached.entry;
        const remote = await fetchRemoteProfileEntry(
          target,
          fallbackAccountFromCreator(selectedFallback),
          signal,
        );
        if (remote && !signal?.aborted) {
          remoteCacheRef.current.set(target, { at: Date.now(), entry: remote });
          return remote;
        }
      }
      return local;
    },
    [],
  );

  // 换了博主：重新取；后台帖子库更新了这个博主时跟着刷新
  const [loadedHandle, setLoadedHandle] = useState<string | null>(handle);
  if (loadedHandle !== handle) {
    setLoadedHandle(handle);
    setEntry(undefined);
    setGoogleOpen(false);
    setExportOpen(false);
  }

  useEffect(() => {
    if (!handle) return;
    let active = true;
    let debounce: number | undefined;
    let controller: AbortController | null = null;
    const refresh = (): void => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      void load(handle, selectedCreator, signal).then((next) => {
        if (!active || signal.aborted) return;
        setEntry(next);
        setNow(Date.now());
      });
    };
    const onMessage = (message: unknown): void => {
      const msg = message as { type?: string; handles?: unknown } | null;
      if (msg?.type !== PROFILE_UPDATED_MESSAGE) return;
      if (!Array.isArray(msg.handles) || !msg.handles.includes(handle)) return;
      window.clearTimeout(debounce);
      debounce = window.setTimeout(refresh, UPDATE_DEBOUNCE_MS);
    };
    refresh();
    browser.runtime.onMessage.addListener(onMessage);
    const clock = window.setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => {
      active = false;
      controller?.abort();
      window.clearTimeout(debounce);
      window.clearInterval(clock);
      browser.runtime.onMessage.removeListener(onMessage);
    };
  }, [handle, selectedCreator, load]);

  // 换博主、换排序：回到第一页（派生状态，不借 effect）
  const [pageKey, setPageKey] = useState('');
  const nextPageKey = `${handle}|${sort}|${range}|${includeReplies}`;
  if (pageKey !== nextPageKey) {
    setPageKey(nextPageKey);
    setVisibleCount(PAGE_SIZE);
  }

  const posts = useMemo(() => (entry ? Object.values(entry.posts) : []), [entry]);
  const analysis = useMemo(() => analyzeProfile(posts, now), [posts, now]);
  const list = useMemo(
    () => visiblePosts(posts, analysis, { sort, range, includeReplies, now }),
    [posts, analysis, sort, range, includeReplies, now],
  );
  const shown = list.slice(0, visibleCount);
  const hasMore = list.length > shown.length;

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

  // 切走再回来：回到上次停的位置（条数一起恢复，否则列表撑不到那里）
  useListPosition({
    storageKey: POSITION_KEY,
    pageKey: nextPageKey,
    rootRef,
    ready: Boolean(entry && posts.length > 0),
    count: visibleCount,
    restoreCount: setVisibleCount,
    minCount: PAGE_SIZE,
  });

  async function openPost(event: MouseEvent<HTMLAnchorElement>, post: CatalogPost): Promise<void> {
    if (!handle) return;
    setVisited((prev) => new Set(prev).add(post.postId));
    void browser.runtime
      .sendMessage({ type: INSIGHT_READ_MESSAGE, postIds: [post.postId] })
      .catch(() => undefined);
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    const result = (await sendToXPage({
      type: 'feedsieve:scroll-to-post',
      postId: post.postId,
    }).catch(() => null)) as { found?: unknown } | null;
    if (result?.found === true) return;
    const url = postUrl(handle, post.postId);
    try {
      const [current] = await browser.tabs.query({ active: true, currentWindow: true });
      await browser.tabs.create({
        url,
        active: false,
        ...(current?.index !== undefined ? { index: current.index + 1 } : {}),
      });
    } catch {
      window.open(url, '_blank', 'noopener');
    }
  }

  const searchQuery = handle
    ? `from:${handle} min_faves:${highLikesThreshold(analysis.baseline)}`
    : '';

  function searchHighLikes(): void {
    void openTab(`https://x.com/search?q=${encodeURIComponent(searchQuery)}&src=typed_query&f=top`);
  }

  function searchGoogle(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!handle) return;
    void openTab(googleSearchUrl(handle, googleKeyword, googleRange));
    setGoogleOpen(false);
  }

  const numberText = (value: number): string => formatCount(value, language);

  /** 补全一轮的收尾提示：本面板发起的和面板重开后对账的共用同一套口径。 */
  const reportFillOutcome = useCallback(
    (result: FillReply, added: number): void => {
      if (result?.ok) {
        if (added > 0) notify(t.profileFillDone(added));
        else if (result.stopped === 'stagnant') notify(t.profileFillEnd);
        else if (result.stopped === 'user') notify(t.profileFillStopped);
        else notify(t.profileFillNone);
      } else if (result?.stopped === 'cooldown') {
        const minutes = Math.max(1, Math.ceil((result.retryAfterMs ?? 0) / 60_000));
        notify(t.profileFillCooldown(minutes));
      } else if (result?.stopped === 'user') {
        // 第二下点击撞上了正在跑的一轮
        notify(t.profileFillRunning);
      } else if (result?.stopped === 'not-profile') {
        notify(t.profileFillNotProfile);
      } else {
        notify(t.profileFillFailed);
      }
    },
    [notify, t],
  );

  /**
   * 补全状态对账：面板关掉再打开、切到别的栏目再回来时，页面上的滚动可能还在跑。
   * 内容脚本广播开始 / 进度 / 结束，这里按博主认领；广播漏掉时靠定时查询兜底，
   * 免得面板一直停在「停止」。
   */
  useEffect(() => {
    if (!handle) return;
    let active = true;
    const apply = (status: unknown): void => {
      const next = status as { running?: unknown; handle?: unknown; last?: FillReply } | null;
      if (!active) return;
      if (next?.running === true && next.handle === handle) {
        // 本面板发起的轮次由 fillProfile 自己收尾，这里不重复接管
        if (fillOwnedRef.current) return;
        watchedFillRef.current = handle;
        setFillingHandle(handle);
        return;
      }
      // 已经不在跑了：换过博主、标签页关了、页面重载时都走这里，别让图标一直停在「停止」
      if (watchedFillRef.current !== handle || fillOwnedRef.current) return;
      watchedFillRef.current = null;
      setFillingHandle((current) => (current === handle ? null : current));
      // 同一博主的收尾广播：按最后一轮结果给提示；状态查不到时只收起图标
      if (next?.handle !== handle) return;
      void load(handle).then((entryNext) => {
        if (!active) return;
        setEntry(entryNext);
        setNow(Date.now());
      });
      const last = next.last ?? null;
      reportFillOutcome(last, last?.added ?? 0);
    };
    const query = (): void => {
      void sendToXPage({ type: 'feedsieve:profile-fill-status' })
        .then(apply)
        .catch(() => undefined);
    };
    query();
    const timer = window.setInterval(query, FILL_STATUS_POLL_MS);
    const onMessage = (message: unknown): void => {
      const msg = message as { type?: string; status?: unknown } | null;
      if (msg?.type === PROFILE_FILL_UPDATED_MESSAGE) apply(msg.status);
    };
    browser.runtime.onMessage.addListener(onMessage);
    return () => {
      active = false;
      window.clearInterval(timer);
      browser.runtime.onMessage.removeListener(onMessage);
    };
  }, [handle, load, reportFillOutcome, sendToXPage]);

  /** 用户点「补全」：慢慢向下滚，让 X 自己加载更多帖子；再点一次停止。 */
  async function fillProfile(): Promise<void> {
    if (!handle) return;
    if (filling) {
      await sendToXPage({ type: 'feedsieve:profile-fill-stop' }).catch(() => undefined);
      return;
    }
    fillOwnedRef.current = true;
    setFillingHandle(handle);
    notify(t.profileFillRunning);
    const beforeCount = entry ? Object.keys(entry.posts).length : 0;
    try {
      const result = (await sendToXPage({
        type: 'feedsieve:profile-fill',
        handle,
      })) as FillReply;
      const next = await load(handle);
      setEntry(next);
      setNow(Date.now());
      // 用本地库的前后差值：滚动时看到的别人帖子（引用、转推）不算补全
      const added = Math.max(
        0,
        (next ? Object.keys(next.posts).length : beforeCount) - beforeCount,
      );
      reportFillOutcome(result, added);
    } catch {
      notify(t.profileFillFailed);
    } finally {
      fillOwnedRef.current = false;
      watchedFillRef.current = null;
      setFillingHandle((current) => (current === handle ? null : current));
    }
  }

  async function copyForAi(): Promise<void> {
    if (!handle) return;
    const markdown = outliersMarkdown(
      handle,
      topOutliers(posts, analysis),
      analysis,
      {
        header: t.profileAiHeader,
        meta: t.profileAiMeta,
        ask: t.profileAiAsk,
        item: t.profileAiItem,
      },
      { now, formatNumber: numberText },
    );
    try {
      await navigator.clipboard.writeText(markdown);
      notify(t.profileCopied);
    } catch {
      notify(t.profileActionFailed);
    }
  }

  async function shareImage(): Promise<void> {
    if (!handle || !entry || shareBusy) return;
    setShareBusy(true);
    const postCount = Object.keys(entry.posts).length;
    const cardPosts = pickSharePosts(Object.values(entry.posts)).map((post) => ({
      post,
      multiple: analysis.scores.get(post.postId)?.multiple ?? null,
    }));
    const { account } = entry;
    try {
      const canvas = await drawProfileShareCard({
        handle: account.handle,
        ...(account.displayName ? { displayName: account.displayName } : {}),
        ...(account.avatarUrl ? { avatarUrl: account.avatarUrl } : {}),
        tier: accountTier(account.followers),
        medianViews: analysis.baseline?.medianViews ?? null,
        outlierRate: analysis.outlierRate,
        postCount,
        posts: cardPosts,
        lang: language,
        date: new Date(now),
      });
      const blob = await canvasToBlob(canvas);
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        notify(t.profileImageCopied);
      } catch {
        // 剪贴板写不进图片（权限或环境限制）就退回下载，别让用户白点一次
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `feedsieve-${handle}-${new Date(now).toISOString().slice(0, 10)}.png`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
        notify(t.profileImageDownloaded);
      }
    } catch {
      notify(t.profileActionFailed);
    } finally {
      setShareBusy(false);
    }
  }

  function exportCsv(): void {
    if (!handle) return;
    setExportOpen(false);
    try {
      downloadFile(
        `feedsieve-${handle}-${new Date(now).toISOString().slice(0, 10)}.csv`,
        postsCsv(handle, list, analysis),
        'text/csv;charset=utf-8',
      );
      notify(t.profileExported);
    } catch {
      notify(t.profileActionFailed);
    }
  }

  function exportMarkdown(): void {
    if (!handle || !entry) return;
    setExportOpen(false);
    try {
      const md = profileReportMarkdown(
        entry,
        analysis,
        list,
        {
          title: t.profileReportTitle,
          exportedAt: t.profileReportExportedAt,
          profileSection: t.profileReportProfileSection,
          followers: t.profileFollowers,
          following: t.profileFollowing,
          postsCount: t.profilePostsCount,
          medianViews: t.profileMedian,
          outlierRate: t.profileOutlierRate,
          collected: t.profileCoverage,
          formatsSection: t.profileReportFormatsSection,
          formatNames: t.profileFormatNames,
          postsSection: t.profileReportPostsSection,
          item: t.profileAiItem,
        },
        { now, formatNumber: numberText },
      );
      downloadFile(
        `feedsieve-${handle}-${new Date(now).toISOString().slice(0, 10)}.md`,
        md,
        'text/markdown;charset=utf-8',
      );
      notify(t.profileExported);
    } catch {
      notify(t.profileActionFailed);
    }
  }

  const profileLinePrompt =
    profileLine === false ? (
      <section className="group profile-line-prompt">
        <div className="row">
          <div className="row-label">
            <span>{t.profileLine}</span>
            <HelpIcon text={t.profileLineHint} />
          </div>
          <Toggle
            checked={false}
            label={t.profileLine}
            onChange={(enabled) => {
              const previous = profileLine;
              setProfileLine(enabled);
              void setProfileLineEnabled(enabled)
                .then(() => {
                  if (enabled) notify(t.profileLineEnabled);
                })
                .catch(() => {
                  setProfileLine(previous);
                  notify(t.profileActionFailed);
                });
            }}
          />
        </div>
      </section>
    ) : null;

  if (!handle) {
    const focusNotesDirectory =
      notesIndex.list.length > 0
        ? () => {
            const input = rootRef.current?.querySelector<HTMLInputElement>('.notes-search input');
            if (input) {
              input.scrollIntoView?.({ block: 'nearest' });
              input.focus();
            }
          }
        : undefined;
    return (
      <div className="view profile-view" ref={rootRef}>
        <ProfileLeaderboard
          language={language}
          onSelect={(creator) => {
            setSelectedCreator(creator);
            setShowingBoard(false);
          }}
          openTab={openTab}
          onFocusNotes={focusNotesDirectory}
        />
        {profileLinePrompt}
        <AllNotesDirectory language={language} notify={notify} openTab={openTab} hideWhenEmpty />
      </div>
    );
  }

  const navBar = (
    <div className="profile-nav-bar">
      <ToneButton
        variant="ghost"
        size="xs"
        className="profile-back-btn"
        onClick={() => {
          setSelectedCreator(null);
          setShowingBoard(true);
        }}
      >
        <AppIcon name="chevron" size={14} className="profile-back-icon" />
        <span>{t.profileBoardBack}</span>
      </ToneButton>
      {isRemotePreview ? (
        <ToneButton
          variant="ghost"
          size="xs"
          className="profile-open-x-btn"
          onClick={() => void openTab(`https://x.com/${handle}`)}
        >
          <span>{t.profileBoardOpenX}</span>
          <AppIcon name="external" size={13} />
        </ToneButton>
      ) : null}
    </div>
  );

  if (entry === undefined) {
    return (
      <div className="view profile-view" ref={rootRef}>
        {navBar}
        <SkeletonList />
      </div>
    );
  }

  const hasPosts = Boolean(entry && posts.length > 0);
  // 右上角的图标按钮：没有帖子时只留搜索与补全（复制、导出没东西可用）
  const tools = (
    <>
      <IconButton
        icon={filling ? 'x' : 'chevrons-down'}
        label={filling ? t.profileFillStop : t.profileFill}
        hint={filling ? undefined : t.profileFillHint}
        onClick={() => void fillProfile()}
      />
      <IconButton
        icon="search"
        label={t.profileSearchHighLikes}
        hint={t.profileSearchHint(searchQuery)}
        onClick={searchHighLikes}
      />
      <IconButton
        icon="globe"
        label={t.profileGoogle}
        hint={t.profileGoogleHint}
        onClick={() => setGoogleOpen(!googleOpen)}
      />
      {hasPosts && analysis.baseline ? (
        <IconButton
          icon="sparkles"
          label={t.profileCopyAi}
          hint={t.profileCopyAiHint}
          onClick={() => void copyForAi()}
        />
      ) : null}
      {hasPosts && analysis.baseline ? (
        <IconButton
          icon="image"
          label={t.profileShareImage}
          hint={t.profileShareImageHint}
          disabled={shareBusy}
          onClick={() => void shareImage()}
        />
      ) : null}
      {hasPosts ? (
        <div className="profile-export-wrap">
          <ToneTooltip
            content={
              exportOpen ? t.profileExportMenu : `${t.profileExportMenu}\n${t.profileExportHint}`
            }
            side="bottom"
            disabled={exportOpen}
          >
            <span className="inline-flex">
              <ToneDropdownMenu
                open={exportOpen}
                onOpenChange={setExportOpen}
                align="end"
                side="bottom"
                items={[
                  { id: 'csv', label: t.profileExportCsv, onSelect: exportCsv },
                  { id: 'md', label: t.profileExportMd, onSelect: exportMarkdown },
                ]}
                trigger={
                  <ToneButton
                    variant="ghost"
                    size="icon-xs"
                    className="icon-button"
                    aria-label={t.profileExportMenu}
                  >
                    <AppIcon name="download" size={16} />
                  </ToneButton>
                }
              />
            </span>
          </ToneTooltip>
        </div>
      ) : null}
    </>
  );

  const googleRangeOptions = GOOGLE_RANGES.map((option) => ({
    value: option,
    label: t.profileGoogleRange[option],
  }));

  const profileSortOptions = PROFILE_SORTS.map((option) => ({
    value: option,
    label: t.profileSortOptions[option],
  }));

  const profileRangeOptions = PROFILE_RANGES.map((option) => ({
    value: option,
    label: t.profileRangeOptions[option],
  }));

  const googlePanel = googleOpen ? (
    <form
      className="google-search"
      onSubmit={searchGoogle}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          setGoogleOpen(false);
        }
      }}
    >
      <ToneInput
        size="sm"
        // 用户主动点开的小面板：直接聚焦输入框
        autoFocus
        clearable
        onClear={() => setGoogleKeyword('')}
        value={googleKeyword}
        placeholder={t.profileGoogleKeyword}
        aria-label={t.profileGoogleKeyword}
        onChange={(event) => setGoogleKeyword(event.target.value)}
      />
      <ToneSelect
        value={googleRange}
        onValueChange={(next) => setGoogleRange(next)}
        options={googleRangeOptions}
        size="sm"
        ariaLabel={t.profileRange}
        className="sort-select"
      />
      <ToneButton type="submit" variant="primary" size="sm" className="primary-button">
        {t.profileGoogleGo}
      </ToneButton>
    </form>
  ) : null;

  const crmBar = (
    <ProfileCrmBar
      handle={handle}
      displayName={entry?.account.displayName}
      avatarUrl={entry?.account.avatarUrl}
      language={language}
      notify={notify}
      openTab={openTab}
      now={now}
    />
  );

  if (!entry || !hasPosts) {
    return (
      <div className="view profile-view" ref={rootRef}>
        {navBar}
        {entry ? (
          <AccountCard entry={entry} now={now} language={language} tools={tools} />
        ) : (
          <div className="view-toolbar profile-compact-head">
            <span className="post-handle">@{handle}</span>
            <div className="toolbar-end">{tools}</div>
          </div>
        )}
        {googlePanel}
        {crmBar}
        {profileLinePrompt}
        <ToneEmptyState
          illustration={isRemotePreview ? 'offline' : 'profile'}
          className="empty-state"
          title={isRemotePreview ? t.profileBoardRemoteUnavailable : t.profileEmpty}
          hint={t.profileEmptyHint}
          action={
            isRemotePreview ? (
              <ToneButton
                variant="secondary"
                size="sm"
                onClick={() => void openTab(`https://x.com/${handle}`)}
              >
                <span>{t.profileBoardOpenX}</span>
                <AppIcon name="external" size={14} />
              </ToneButton>
            ) : (
              <ToneButton variant="secondary" size="sm" onClick={() => void fillProfile()}>
                {filling ? t.profileFillStop : t.profileFill}
              </ToneButton>
            )
          }
        />
      </div>
    );
  }

  return (
    <div className="view profile-view" ref={rootRef}>
      {navBar}
      <AccountCard entry={entry} now={now} language={language} tools={tools} />
      {googlePanel}
      {crmBar}
      <BaselineLine analysis={analysis} entry={entry} now={now} language={language} />
      {profileLinePrompt}
      <YearHeatmapCard
        posts={posts}
        baseline={analysis.baseline}
        handle={entry.account.handle}
        displayName={entry.account.displayName}
        avatarUrl={entry.account.avatarUrl}
        language={language}
        notify={notify}
        now={now}
      />

      <Patterns
        analysis={analysis}
        language={language}
        open={patternsOpen}
        onToggle={(next) => {
          if (next === patternsOpen) return;
          setPatternsOpen(next);
          save(PATTERNS_KEY, next);
        }}
      />

      <div className="view-toolbar">
        <ToneSelect
          value={sort}
          onValueChange={(next) => {
            if (!isProfileSort(next)) return;
            setSort(next);
            save(SORT_KEY, next);
          }}
          options={profileSortOptions}
          size="sm"
          ariaLabel={t.profileSort}
          className="sort-select"
        />
        <ToneSelect
          value={range}
          onValueChange={(next) => {
            if (!isProfileRange(next)) return;
            setRange(next);
            save(RANGE_KEY, next);
          }}
          options={profileRangeOptions}
          size="sm"
          ariaLabel={t.profileRange}
          className="sort-select"
        />
        <ToneButton
          variant="secondary"
          size="xs"
          pill
          className={`chip${
            includeReplies
              ? ' is-on border-[var(--tone-accent)] bg-[var(--tone-accent-soft)] font-semibold text-[var(--tone-accent-ink)] hover:border-[var(--tone-accent)] hover:bg-[var(--tone-accent-soft)]'
              : ' text-[var(--tone-ink-secondary)]'
          }`}
          aria-pressed={includeReplies}
          onClick={() => {
            setIncludeReplies(!includeReplies);
            save(REPLIES_KEY, !includeReplies);
          }}
        >
          {t.profileIncludeReplies}
        </ToneButton>
      </div>

      {list.length === 0 ? (
        <ToneEmptyState
          illustration="search"
          className="empty-state"
          title={t.allFiltered}
          action={
            range !== 'all' || !includeReplies ? (
              <ToneButton
                variant="secondary"
                size="xs"
                onClick={() => {
                  setRange('all');
                  save(RANGE_KEY, 'all');
                  if (!includeReplies) {
                    setIncludeReplies(true);
                    save(REPLIES_KEY, true);
                  }
                }}
              >
                {language === 'zh' ? '重置筛选' : 'Reset filters'}
              </ToneButton>
            ) : undefined
          }
        />
      ) : (
        <ol className="hot-list profile-list" aria-label={`@${handle}`}>
          {shown.map((post) => {
            const score = analysis.scores.get(post.postId);
            const text = readableText(post.snippet);
            return (
              <li key={post.postId}>
                <a
                  className={`post profile-post${visited.has(post.postId) ? ' is-visited' : ''}`}
                  href={postUrl(handle, post.postId)}
                  target="_blank"
                  rel="noreferrer noopener"
                  aria-label={`${t.profileOpenPost}: ${post.postId}`}
                  onClick={(event) => void openPost(event, post)}
                >
                  <div className="post-main">
                    <div className="post-head">
                      <div className="post-who">
                        {post.createdAt !== undefined ? (
                          <span className="post-meta is-first">
                            {shortAgo(post.createdAt, now, language)}
                          </span>
                        ) : null}
                        {post.pinned ? (
                          <ToneBadge tone="neutral" size="sm" icon={null} className="kind-tag">
                            {t.profileKind.pinned}
                          </ToneBadge>
                        ) : null}
                        {post.kind === 'quote' || post.kind === 'reply' ? (
                          <ToneBadge tone="neutral" size="sm" icon={null} className="kind-tag">
                            {t.profileKind[post.kind]}
                          </ToneBadge>
                        ) : null}
                      </div>
                      {score?.multiple !== null && score?.multiple !== undefined ? (
                        <MultipleBadge
                          value={score.multiple}
                          estimated={score.estimated}
                          views={post.views}
                          medianViews={analysis.baseline?.medianViews ?? 0}
                          language={language}
                        />
                      ) : null}
                    </div>
                    {text ? <p className="post-text">{text}</p> : null}
                    {post.mediaUrl ? (
                      <img
                        className="post-media"
                        src={`${post.mediaUrl}?name=small`}
                        alt=""
                        loading="lazy"
                        draggable={false}
                        onError={(event) => {
                          event.currentTarget.style.display = 'none';
                        }}
                      />
                    ) : null}
                    <PostActions item={post} language={language} showBookmarks />
                  </div>
                </a>
              </li>
            );
          })}
          {hasMore ? <li ref={sentinelRef} className="list-sentinel" aria-hidden="true" /> : null}
        </ol>
      )}
    </div>
  );
}
