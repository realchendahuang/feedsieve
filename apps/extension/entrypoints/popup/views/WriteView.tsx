/**
 * 「发帖」视图：只读排期台。
 *
 * 这里只显示排了多少条、这一周和当天的排期列表；不在这里写帖、贴正文或排期。
 * 发帖和改时间都在 X 原生发帖框 /「安排表」里完成，扩展只在安排表里加快捷时间。
 * 已排期列表来自 X 自己的「预排期」页（同步 = 让当前 X 页面打开那一页，X 自己去拉），
 * 你在 X 里新建 / 改 / 删预排期帖子时也会顺带更新。全部只存本机。
 */
import { buildAudienceHeatmap, recommendWindowsFromAudience } from '@feedsieve/metrics';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  ToneBadge,
  ToneButton,
  ToneCard,
  ToneEmptyState,
  ToneHelpIcon,
  ToneTooltip,
} from '../../../src/components/ui';
import { getSelfHandle } from '../../../src/lib/community/following-allowlist';
import { OPEN_SCHEDULED_MESSAGE } from '../../../src/lib/compose/compose-schedule';
import {
  DEFAULT_SCHEDULE_SETTINGS,
  capacityBetween,
  capacitySummary,
  dayLabel,
  formatClock,
  isDefaultWindows,
  localDayKey,
  nextFreeSlots,
  slotLabel,
  weekdayLabel,
  type HourCapacity,
  type ScheduleSettings,
  type ScheduleWindow,
} from '../../../src/lib/compose/schedule-slots';
import {
  EMPTY_SCHEDULED_CACHE,
  getScheduledCache,
  getScheduleSettings,
  getScheduleSetupDone,
  setScheduleSettings,
  setScheduleSetupDone,
  subscribeScheduledCache,
  subscribeScheduleSettings,
  upcomingTimes,
  type ScheduledCache,
} from '../../../src/lib/compose/schedule-store';
import type { UiLanguage } from '../../../src/lib/platform/i18n';
import {
  getStudioData,
  subscribeStudioData,
  type StudioAccountData,
} from '../../../src/lib/studio/studio-store';
import ScheduleSetup from './ScheduleSetup';
import { AppIcon, formatAgo, IconButton, TipText } from './shared';
import { useListPosition } from './use-list-position';

const DAYS_SHOWN = 7;
const MAX_WEEK_OFFSET = 4;
const MINUTE_MS = 60_000;
const MEDIA_URL_RE = /^https:\/\/(pbs|video)\.twimg\.com\//;

const COPY = {
  zh: {
    upcoming: '排期',
    upcomingHint:
      '已排期来自 X 的「草稿 › 预排期」：点同步会在当前 X 页面打开那一页，由 X 自己加载；你在 X 里新建、修改、删除预排期帖子时也会自动更新。这里只显示，不在这里写帖或排期；写帖和改时间都在 X 原生发帖框 /「安排表」里完成。只存在本机。',
    sync: '同步预排期列表',
    synced: (ago: string) => ago,
    neverSynced: '还没同步过',
    next: '下一条空档',
    noSlot: '节奏里没有空位',
    remaining: (n: number) => `本周还能排 ${n} 条`,
    needXTab: '先在当前窗口打开 X',
    syncing: '已在 X 页面打开预排期列表',
    media: (n: number) => `${n} 张图`,
    noText: '（只有图片）',
    scheduled: '已排期',
    empty: '这一周没有排期',
    dayEmpty: '当天无排期',
    neverSyncedEmpty: '尚未同步预排期',
    syncNow: '立即同步',
    emptyHint: '在 X 发帖框点时钟图标，选「排下一条」，它就会出现在这里。',
    emptyHintNone: '先定个节奏，X 发帖框里的「排下一条」才有空档可排。',
    setup: '定个节奏',
    setupPrompt: '未配置发帖节奏',
    setupDone: (n: number) => `已定好每天 ${n} 条`,
    dismissSetup: '暂不设置',
    adjust: '调整节奏',
    openScheduled: '打开 X 预排期',
    week: '一周',
    prevWeek: '上一周',
    nextWeek: '下一周',
    backToday: '本周',
    capacityValue: (used: number, cap: number) => `${used}/${cap}`,
    dayCount: (n: number) => `${n} 条`,
    noScheduleDay: '不排',
    tooClose: '间隔太近',
    detail: '排期详情',
    closeDetail: '收起',
    editInX: '在 X 里改时间',
    copyDraft: '复制文案',
    copied: '已复制',
    copyFailed: '复制失败',
    saveFailed: '保存节奏失败',
    audiencePeaks: '受众高峰',
    applyAudiencePeaks: '套用时段',
    appliedAudiencePeaks: (list: string) => `已按受众高峰套用 ${list}`,
  },
  en: {
    upcoming: 'Schedule',
    upcomingHint:
      'Scheduled posts come from X’s Drafts › Scheduled page: Sync opens that page in the current X tab and X loads it itself. Creating, editing or deleting scheduled posts on X also updates this list. This view is read-only; write and reschedule in X’s composer and schedule dialog. Stored on this device only.',
    sync: 'Sync scheduled posts',
    synced: (ago: string) => ago,
    neverSynced: 'Not synced yet',
    next: 'Next open slot',
    noSlot: 'No open slot in your cadence',
    remaining: (n: number) => `${n} left this week`,
    needXTab: 'Open X in this window first',
    syncing: 'Opened the scheduled list on X',
    media: (n: number) => `${n} media`,
    noText: '(media only)',
    scheduled: 'Scheduled',
    empty: 'Nothing scheduled this week',
    dayEmpty: 'Nothing scheduled this day',
    neverSyncedEmpty: 'Scheduled posts not synced',
    syncNow: 'Sync now',
    emptyHint: 'In X’s composer, tap the clock and pick “Schedule next” — it shows up here.',
    emptyHintNone: 'Set a rhythm first — then “Schedule next” in X’s composer has a slot to fill.',
    setup: 'Set rhythm',
    setupPrompt: 'Posting rhythm not configured',
    setupDone: (n: number) => `${n} a day — done`,
    dismissSetup: 'Dismiss',
    adjust: 'Edit cadence',
    openScheduled: 'Open X scheduled page',
    week: 'Week',
    prevWeek: 'Previous week',
    nextWeek: 'Next week',
    backToday: 'This week',
    capacityValue: (used: number, cap: number) => `${used}/${cap}`,
    dayCount: (n: number) => `${n} post${n === 1 ? '' : 's'}`,
    noScheduleDay: '—',
    tooClose: 'Too close',
    detail: 'Schedule details',
    closeDetail: 'Close',
    editInX: 'Change time on X',
    copyDraft: 'Copy',
    copied: 'Copied',
    copyFailed: 'Copy failed',
    saveFailed: 'Could not save cadence',
    audiencePeaks: 'Audience peaks',
    applyAudiencePeaks: 'Apply',
    appliedAudiencePeaks: (list: string) => `Applied audience peaks: ${list}`,
  },
} as const;

function clockOf(at: number): string {
  const d = new Date(at);
  return formatClock(d.getHours() * 60 + d.getMinutes());
}

function untilLabel(at: number, now: number, language: UiLanguage): string {
  const minutes = Math.max(0, Math.round((at - now) / MINUTE_MS));
  if (minutes < 1) return language === 'zh' ? '马上' : 'now';
  if (minutes < 60) return language === 'zh' ? `${minutes} 分钟后` : `in ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return language === 'zh' ? `${hours} 小时后` : `in ${hours} h`;
  const days = Math.round(hours / 24);
  return language === 'zh' ? `${days} 天后` : `in ${days} d`;
}

function weekRangeLabel(start: number, end: number, language: UiLanguage): string {
  const from = new Date(start);
  const to = new Date(end - 1);
  if (language === 'zh')
    return `${from.getMonth() + 1}月${from.getDate()}日 – ${to.getMonth() + 1}月${to.getDate()}日`;
  return `${from.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })} – ${to.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

interface DayItem {
  at: number;
  id: string;
  text: string;
  media: number;
  mediaUrls?: string[];
}

interface DayGroup {
  key: string;
  at: number;
  items: DayItem[];
}

interface WeekDay {
  key: string;
  at: number;
  used: number;
  capacity: number;
  free: number;
  mediaCount: number;
  hasItems: boolean;
  hasCapacity: boolean;
  full: boolean;
  isToday: boolean;
  hasConflict: boolean;
}

function conflictingIds(items: readonly DayItem[], gapMinutes: number): Set<string> {
  const gap = Math.max(1, gapMinutes) * MINUTE_MS;
  const ids = new Set<string>();
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      if (Math.abs(items[i]!.at - items[j]!.at) < gap) {
        ids.add(items[i]!.id);
        ids.add(items[j]!.id);
      }
    }
  }
  return ids;
}

function hasConflict(items: readonly DayItem[], gapMinutes: number): boolean {
  return conflictingIds(items, gapMinutes).size > 0;
}

function MediaThumbs({
  urls,
  count,
  limit,
  size,
  label,
}: {
  urls?: string[];
  count: number;
  limit: number;
  size: number;
  label?: string;
}) {
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const safe = (urls ?? []).filter((url) => MEDIA_URL_RE.test(url) && !failed.has(url));
  if (safe.length === 0) {
    if (!count) return null;
    return (
      <span className="write-media-badge">
        <AppIcon name="image" size={12} />
        <span>{label ?? count}</span>
      </span>
    );
  }
  const shown = safe.slice(0, limit);
  const extra = Math.max(0, count - shown.length);
  return (
    <span className="write-thumbs">
      {shown.map((url) => (
        <img
          key={url}
          className="write-thumb"
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          style={{ width: size, height: size }}
          onError={() =>
            setFailed((prev) => {
              if (prev.has(url)) return prev;
              const next = new Set(prev);
              next.add(url);
              return next;
            })
          }
        />
      ))}
      {extra > 0 ? <span className="write-thumb-more">+{extra}</span> : null}
    </span>
  );
}

export function WriteView({
  language,
  notify,
  sendToXPage,
  onAdjustCadence,
}: {
  language: UiLanguage;
  notify: (message: string | null) => void;
  sendToXPage: (message: { type: string }) => Promise<unknown>;
  onAdjustCadence?: () => void;
}) {
  const c = COPY[language];
  const [settings, setSettings] = useState<ScheduleSettings>(DEFAULT_SCHEDULE_SETTINGS);
  const [cache, setCache] = useState<ScheduledCache>(EMPTY_SCHEDULED_CACHE);
  const [now, setNow] = useState(() => Date.now());
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [weekOffset, setWeekOffset] = useState(0);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [studioData, setStudioData] = useState<StudioAccountData | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [applyingPeaks, setApplyingPeaks] = useState(false);
  const rootRef = useRef<HTMLElement | null>(null);
  const dayTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // 切走再回来：回到上次看的位置
  useListPosition({
    storageKey: 'writePositionV1',
    pageKey: 'write',
    rootRef,
    ready: cache.posts.length > 0,
  });

  useEffect(() => {
    let cancelled = false;
    void getScheduleSettings().then(async (next) => {
      if (cancelled) return;
      setSettings(next);
      // 首次访问不弹出全屏模态挡住顶栏和 Dock，仅展示非阻塞内联引导条，点击后再打开 ToneDialog
      if (isDefaultWindows(next.windows) && !(await getScheduleSetupDone())) {
        if (!cancelled) setNeedsSetup(true);
      }
    });
    void getScheduledCache().then((nextCache) => {
      if (!cancelled) setCache(nextCache);
    });
    const loadStudio = () => {
      void getSelfHandle()
        .catch(() => null)
        .then((self) => getStudioData(self).catch(() => null))
        .then((data) => {
          if (!cancelled) setStudioData(data);
        });
    };
    loadStudio();
    const unsubs = [
      subscribeScheduleSettings(setSettings),
      subscribeScheduledCache(setCache),
      subscribeStudioData(loadStudio),
    ];
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      cancelled = true;
      unsubs.forEach((fn) => fn());
      window.clearInterval(timer);
    };
  }, []);

  async function applySetup(windows: ScheduleWindow[]): Promise<void> {
    const perDay = windows.reduce((sum, window) => sum + window.perHour, 0);
    try {
      const saved = await setScheduleSettings({ windows, randomize: false });
      await setScheduleSetupDone();
      setSetupOpen(false);
      setNeedsSetup(false);
      setSettings(saved);
      notify(c.setupDone(perDay));
    } catch {
      notify(c.saveFailed);
    }
  }

  function dismissSetup(): void {
    setSetupOpen(false);
    setNeedsSetup(false);
    void setScheduleSetupDone();
  }

  const occupied = useMemo(() => upcomingTimes(cache, now), [cache, now]);
  const next = useMemo(
    () => nextFreeSlots(settings, occupied, now, 1)[0] ?? null,
    [settings, occupied, now],
  );
  const summary = useMemo(
    () => capacitySummary(settings, occupied, now, DAYS_SHOWN),
    [settings, occupied, now],
  );
  const audiencePeaks = useMemo(() => {
    const hourly = studioData?.audience?.hourlyActivity;
    if (!hourly || hourly.length === 0) return [];
    return recommendWindowsFromAudience(buildAudienceHeatmap(hourly), 3);
  }, [studioData]);

  async function applyAudiencePeaks(): Promise<void> {
    if (audiencePeaks.length === 0 || applyingPeaks) return;
    setApplyingPeaks(true);
    try {
      const windows: ScheduleWindow[] = audiencePeaks.map((w, index) => ({
        id: `aud${index + 1}-${Date.now().toString(36)}`,
        days: [0, 1, 2, 3, 4, 5, 6],
        start: formatClock(w.startHour * 60),
        end: formatClock(Math.min(w.endHour * 60, 24 * 60)),
        perHour: 1,
      }));
      const saved = await setScheduleSettings({ windows });
      await setScheduleSetupDone();
      setNeedsSetup(false);
      setSettings(saved);
      const labels = audiencePeaks.map(
        (w) => `${formatClock(w.startHour * 60)}–${formatClock(Math.min(w.endHour * 60, 24 * 60))}`,
      );
      notify(c.appliedAudiencePeaks(labels.join(language === 'zh' ? '、' : ', ')));
    } catch {
      notify(c.saveFailed);
    } finally {
      setApplyingPeaks(false);
    }
  }

  const days = useMemo(() => {
    const groups = new Map<string, DayGroup>();
    for (const post of cache.posts) {
      if (post.executeAt <= now) continue;
      const key = localDayKey(post.executeAt);
      let group = groups.get(key);
      if (!group) {
        group = { key, at: post.executeAt, items: [] };
        groups.set(key, group);
      }
      group.items.push({
        at: post.executeAt,
        id: post.id,
        text: post.text,
        media: post.media,
        mediaUrls: post.mediaUrls,
      });
    }
    return [...groups.values()]
      .map((day) => ({ ...day, items: day.items.toSorted((a, b) => a.at - b.at) }))
      .toSorted((a, b) => a.at - b.at);
  }, [cache.posts, now]);

  const weekWindow = useMemo(() => {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() + weekOffset * DAYS_SHOWN);
    const end = new Date(start);
    end.setDate(end.getDate() + DAYS_SHOWN);
    const from = weekOffset === 0 ? now : start.getTime();
    const hours = capacityBetween(settings, occupied, from, end.getTime());
    const hoursByDay = new Map<string, HourCapacity[]>();
    for (const hour of hours) {
      const key = localDayKey(hour.at);
      const list = hoursByDay.get(key);
      if (list) list.push(hour);
      else hoursByDay.set(key, [hour]);
    }
    return { start: start.getTime(), end: end.getTime(), hoursByDay };
  }, [now, weekOffset, settings, occupied]);

  const weekDays = useMemo(() => {
    const start = new Date(weekWindow.start);
    const groups = new Map(days.map((day) => [day.key, day]));
    return Array.from({ length: DAYS_SHOWN }, (_, index) => {
      const date = new Date(start);
      date.setDate(date.getDate() + index);
      const key = localDayKey(date.getTime());
      const hours = weekWindow.hoursByDay.get(key) ?? [];
      const items = groups.get(key)?.items ?? [];
      const capacity = hours.reduce((sum, hour) => sum + hour.capacity, 0);
      const free = hours.reduce((sum, hour) => sum + hour.free, 0);
      return {
        key,
        at: date.getTime(),
        used: items.length,
        capacity,
        free,
        mediaCount: items.filter((item) => item.media > 0).length,
        hasItems: items.length > 0,
        hasCapacity: hours.length > 0,
        full: hours.length > 0 && free <= 0,
        isToday: key === localDayKey(now),
        hasConflict: hasConflict(items, settings.minGapMinutes),
      } satisfies WeekDay;
    });
  }, [weekWindow, days, now, settings.minGapMinutes]);

  const preferredDayKey = useMemo(() => {
    const todayKey = localDayKey(now);
    const today = weekDays.find((day) => day.key === todayKey);
    if (today?.hasItems) return today.key;
    const withItems = weekDays.find((day) => day.hasItems);
    if (withItems) return withItems.key;
    if (next !== null) {
      const nextDay = weekDays.find((day) => day.key === localDayKey(next));
      if (nextDay) return nextDay.key;
    }
    return weekDays[0]?.key ?? todayKey;
  }, [weekDays, next, now]);
  const activeKey =
    selectedDayKey && weekDays.some((day) => day.key === selectedDayKey)
      ? selectedDayKey
      : preferredDayKey;
  const activeDay = weekDays.find((day) => day.key === activeKey) ?? weekDays[0] ?? null;
  const activeItems = useMemo(
    () => days.find((day) => day.key === activeKey)?.items ?? [],
    [days, activeKey],
  );
  const activeConflictIds = useMemo(
    () => conflictingIds(activeItems, settings.minGapMinutes),
    [activeItems, settings.minGapMinutes],
  );
  const selectedItem = activeItems.find((item) => item.id === selectedItemId) ?? null;
  const totalUpcoming = cache.posts.filter((post) => post.executeAt > now).length;
  const hasAnySchedule = weekDays.some((day) => day.hasItems || day.hasCapacity);
  const noCadence = settings.windows.length === 0 || isDefaultWindows(settings.windows);

  async function sync(): Promise<void> {
    if (syncBusy) return;
    setSyncBusy(true);
    try {
      await sendToXPage({ type: OPEN_SCHEDULED_MESSAGE });
      notify(c.syncing);
    } catch {
      notify(c.needXTab);
    } finally {
      setSyncBusy(false);
    }
  }

  function shiftWeek(delta: number): void {
    setWeekOffset((current) => Math.min(MAX_WEEK_OFFSET, Math.max(0, current + delta)));
    setSelectedDayKey(null);
    setSelectedItemId(null);
  }

  function jumpToCurrentWeek(): void {
    setWeekOffset(0);
    setSelectedDayKey(null);
    setSelectedItemId(null);
  }

  function handleDayTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % weekDays.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + weekDays.length) % weekDays.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = weekDays.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const target = weekDays[nextIndex];
    if (!target) return;
    setSelectedDayKey(target.key);
    setSelectedItemId(null);
    dayTabRefs.current[nextIndex]?.focus();
  }

  function copyText(text: string): void {
    if (!text) return;
    void navigator.clipboard.writeText(text).then(
      () => notify(c.copied),
      () => notify(c.copyFailed),
    );
  }

  return (
    <section
      className="view write-view"
      ref={rootRef}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && selectedItemId !== null) {
          event.stopPropagation();
          setSelectedItemId(null);
        }
      }}
    >
      <section className="block" aria-label={c.upcoming}>
        <div className="block-head">
          <h2>{c.upcoming}</h2>
          {totalUpcoming ? (
            <ToneBadge tone="neutral" className="count">
              {totalUpcoming}
            </ToneBadge>
          ) : null}
          <ToneHelpIcon text={c.upcomingHint} />
          <TipText
            className="row-meta write-synced"
            text={`${cache.account ? `@${cache.account} · ` : ''}${
              cache.syncedAt ? c.synced(formatAgo(cache.syncedAt, language)) : c.neverSynced
            }`}
          >
            {cache.account ? `@${cache.account} · ` : ''}
            {cache.syncedAt ? c.synced(formatAgo(cache.syncedAt, language)) : c.neverSynced}
          </TipText>
          <IconButton
            icon="refresh"
            label={c.sync}
            disabled={syncBusy}
            onClick={() => void sync()}
          />
        </div>

        {needsSetup ? (
          <ToneCard
            radius="md"
            className="mb-2 flex items-center justify-between gap-2 px-3 py-2"
            data-slot="schedule-setup-banner"
          >
            <div className="flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-[var(--tone-ink)]">
              <span className="truncate">{c.setupPrompt}</span>
              <ToneHelpIcon text={c.emptyHintNone} />
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <ToneButton variant="primary" size="xs" onClick={() => setSetupOpen(true)}>
                {c.setup}
              </ToneButton>
              <ToneButton
                variant="ghost"
                size="icon-xs"
                aria-label={c.dismissSetup}
                onClick={dismissSetup}
              >
                <AppIcon name="x" size={14} />
              </ToneButton>
            </div>
          </ToneCard>
        ) : null}

        <div className="write-hero">
          <div className="write-hero-main">
            <span className="write-hero-time">
              <span className="write-hero-label">{c.next}</span>
              {next !== null ? slotLabel(next, now, language) : c.noSlot}
            </span>
            {next !== null ? (
              <span className="write-hero-until">{untilLabel(next, now, language)}</span>
            ) : null}
          </div>
          <span className="row-meta">{c.remaining(summary.free)}</span>
        </div>

        {audiencePeaks.length > 0 ? (
          <div className="studio-inline-bar">
            <span className="row-meta">
              {c.audiencePeaks}{' '}
              {audiencePeaks
                .map(
                  (w) =>
                    `${formatClock(w.startHour * 60)}–${formatClock(
                      Math.min(w.endHour * 60, 24 * 60),
                    )}`,
                )
                .join(' · ')}
            </span>
            <ToneButton
              variant="ghost"
              size="xs"
              loading={applyingPeaks}
              onClick={() => void applyAudiencePeaks()}
            >
              {c.applyAudiencePeaks}
            </ToneButton>
          </div>
        ) : null}

        {weekDays.length ? (
          <>
            <div className="write-week-head">
              <span className="row-meta tone-tabular">
                {weekRangeLabel(weekWindow.start, weekWindow.end, language)}
              </span>
              <span className="write-week-arrows">
                {weekOffset > 0 ? (
                  <ToneButton variant="ghost" size="xs" onClick={jumpToCurrentWeek}>
                    {c.backToday}
                  </ToneButton>
                ) : null}
                <ToneTooltip content={c.prevWeek}>
                  <ToneButton
                    variant="ghost"
                    size="icon-xs"
                    className="write-week-arrow is-prev"
                    aria-label={c.prevWeek}
                    disabled={weekOffset === 0}
                    onClick={() => shiftWeek(-1)}
                  >
                    <AppIcon name="chevron" size={14} />
                  </ToneButton>
                </ToneTooltip>
                <ToneTooltip content={c.nextWeek}>
                  <ToneButton
                    variant="ghost"
                    size="icon-xs"
                    className="write-week-arrow"
                    aria-label={c.nextWeek}
                    disabled={weekOffset >= MAX_WEEK_OFFSET}
                    onClick={() => shiftWeek(1)}
                  >
                    <AppIcon name="chevron" size={14} />
                  </ToneButton>
                </ToneTooltip>
              </span>
            </div>
            <div className="write-week" role="tablist" aria-label={c.week}>
              {weekDays.map((day, index) => {
                const selected = day.key === activeKey;
                const count =
                  day.capacity > 0
                    ? c.capacityValue(day.used, day.capacity)
                    : day.used > 0
                      ? c.dayCount(day.used)
                      : c.noScheduleDay;
                const dayTip = `${dayLabel(day.at, now, language)} · ${count}${
                  day.mediaCount ? ` · ${c.media(day.mediaCount)}` : ''
                }${day.hasConflict ? ` · ${c.tooClose}` : ''}`;
                return (
                  <ToneTooltip key={day.key} content={dayTip}>
                    <button
                      ref={(node) => {
                        dayTabRefs.current[index] = node;
                      }}
                      type="button"
                      role="tab"
                      tabIndex={selected ? 0 : -1}
                      aria-selected={selected}
                      className={`write-weekday tone-focus tone-pressable${selected ? ' is-selected' : ''}${
                        day.isToday ? ' is-today' : ''
                      }${day.full ? ' is-full' : ''}${
                        day.capacity > 0 && day.used > day.capacity ? ' is-over' : ''
                      }`}
                      onClick={() => {
                        setSelectedDayKey(day.key);
                        setSelectedItemId(null);
                      }}
                      onKeyDown={(event) => handleDayTabKeyDown(event, index)}
                    >
                      <span className="write-weekday-name">
                        {day.isToday
                          ? dayLabel(day.at, now, language)
                          : weekdayLabel(new Date(day.at).getDay(), language)}
                      </span>
                      <span className="write-weekday-date tone-tabular">
                        {new Date(day.at).getDate()}
                      </span>
                      <span className="write-weekday-count tone-tabular">{count}</span>
                      {day.mediaCount ? (
                        <span className="write-weekday-media" aria-hidden="true" />
                      ) : null}
                    </button>
                  </ToneTooltip>
                );
              })}
            </div>
          </>
        ) : null}

        {hasAnySchedule && activeDay ? (
          <>
            <h3 className="write-day-title">
              <span>{dayLabel(activeDay.at, now, language)}</span>
              <span className="row-meta">
                {activeDay.capacity > 0
                  ? c.capacityValue(activeDay.used, activeDay.capacity)
                  : activeDay.used > 0
                    ? c.dayCount(activeDay.used)
                    : c.noScheduleDay}
              </span>
              {activeDay.hasConflict ? (
                <ToneBadge tone="warning" className="write-warn-inline">
                  {c.tooClose}
                </ToneBadge>
              ) : null}
            </h3>

            {activeItems.length === 0 ? (
              <ToneEmptyState
                illustration={cache.syncedAt ? 'schedule' : 'inbox'}
                title={cache.syncedAt ? c.dayEmpty : c.neverSyncedEmpty}
                hint={c.emptyHint}
                className="is-clean"
                action={
                  cache.syncedAt ? (
                    <ToneButton variant="secondary" size="sm" onClick={() => void sync()}>
                      {c.openScheduled}
                    </ToneButton>
                  ) : (
                    <ToneButton
                      variant="primary"
                      size="sm"
                      loading={syncBusy}
                      onClick={() => void sync()}
                    >
                      {c.syncNow}
                    </ToneButton>
                  )
                }
                secondaryAction={
                  onAdjustCadence ? (
                    <ToneButton
                      variant={cache.syncedAt ? 'ghost' : 'secondary'}
                      size="sm"
                      onClick={onAdjustCadence}
                    >
                      {c.adjust}
                    </ToneButton>
                  ) : undefined
                }
              />
            ) : (
              <div className="write-timeline">
                {activeItems.map((item) => {
                  const isConflicting = activeConflictIds.has(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-expanded={item.id === selectedItemId}
                      className={`write-item is-post tone-focus${
                        item.id === selectedItemId ? ' is-selected' : ''
                      }`}
                      onClick={() =>
                        setSelectedItemId((current) => (current === item.id ? null : item.id))
                      }
                    >
                      <span className="write-time tone-tabular">{clockOf(item.at)}</span>
                      <MediaThumbs urls={item.mediaUrls} count={item.media} limit={2} size={24} />
                      <span className="write-text">
                        {item.text || (item.media ? c.noText : '')}
                      </span>
                      {isConflicting ? (
                        <ToneBadge tone="warning" className="write-warn-inline shrink-0">
                          {c.tooClose}
                        </ToneBadge>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}

            {selectedItem ? (
              <ToneCard radius="md" className="write-detail" aria-label={c.detail}>
                <div className="write-detail-head">
                  <span className="write-detail-time tone-tabular">
                    {slotLabel(selectedItem.at, now, language)}
                  </span>
                  <ToneBadge tone="accent" className="write-status">
                    {c.scheduled}
                  </ToneBadge>
                  <IconButton
                    icon="x"
                    label={c.closeDetail}
                    onClick={() => setSelectedItemId(null)}
                  />
                </div>
                {selectedItem.text ? (
                  <p className="write-detail-text">{selectedItem.text}</p>
                ) : null}
                <MediaThumbs
                  urls={selectedItem.mediaUrls}
                  count={selectedItem.media}
                  limit={4}
                  size={40}
                  label={c.media(selectedItem.media)}
                />
                <div className="write-detail-actions">
                  <ToneButton
                    variant="secondary"
                    size="sm"
                    disabled={!selectedItem.text}
                    onClick={() => copyText(selectedItem.text)}
                  >
                    <AppIcon name="copy" size={14} />
                    <span>{c.copyDraft}</span>
                  </ToneButton>
                  <ToneButton variant="secondary" size="sm" onClick={() => void sync()}>
                    <AppIcon name="external" size={14} />
                    <span>{c.editInX}</span>
                  </ToneButton>
                </div>
              </ToneCard>
            ) : null}
          </>
        ) : (
          <ToneEmptyState
            illustration={noCadence || cache.syncedAt ? 'schedule' : 'inbox'}
            title={c.empty}
            hint={noCadence ? c.emptyHintNone : c.emptyHint}
            className="is-clean write-empty"
            action={
              noCadence ? (
                <ToneButton variant="primary" size="sm" onClick={() => setSetupOpen(true)}>
                  {c.setup}
                </ToneButton>
              ) : undefined
            }
            secondaryAction={
              <div className="write-empty-actions flex flex-wrap items-center justify-center gap-2">
                {onAdjustCadence ? (
                  <ToneButton variant="secondary" size="sm" onClick={onAdjustCadence}>
                    {c.adjust}
                  </ToneButton>
                ) : null}
                <ToneButton variant="secondary" size="sm" onClick={() => void sync()}>
                  {c.openScheduled}
                </ToneButton>
              </div>
            }
          />
        )}
      </section>

      <ScheduleSetup
        open={setupOpen}
        language={language}
        onApply={(windows) => void applySetup(windows)}
        onDismiss={dismissSetup}
      />
    </section>
  );
}
