import {
  analyzeProfile,
  buildAudienceHeatmap,
  HEATMAP_SLOT_HOURS,
  recommendWindowsFromAudience,
} from '@feedsieve/metrics';
import { useMemo, useState } from 'react';
import {
  ToneBadge,
  ToneButton,
  ToneEmptyState,
  ToneHelpIcon,
  ToneInput,
  ToneSelect,
  ToneSwitch,
} from '../../../../src/components/ui';
import { getSelfHandle } from '../../../../src/lib/community/following-allowlist';
import {
  DEFAULT_SCHEDULE_SETTINGS,
  GAP_OPTIONS,
  HORIZON_OPTIONS,
  LEAD_OPTIONS,
  PER_HOUR_OPTIONS,
  capacitySummary,
  formatClock,
  parseClock,
  recommendTimes,
  weekdayLabel,
  type ScheduleSettings,
  type ScheduleWindow,
} from '../../../../src/lib/compose/schedule-slots';
import { setScheduleSettings } from '../../../../src/lib/compose/schedule-store';
import type { UiLanguage } from '../../../../src/lib/platform/i18n';
import { getStudioData } from '../../../../src/lib/studio/studio-store';
import { asCatalogEntry } from '../profile-model';
import { AppIcon, IconButton, Row } from '../shared';

const COPY = {
  zh: {
    windows: '集中时段',
    windowsHint:
      '只在这些时段里排，按整点设置。可以加多段，比如早上和晚上；每段单独选星期和每小时最多几条。',
    windowSlot: (index: number) => `时段 ${index}`,
    add: '添加时段',
    remove: '删除这个时段',
    days: '星期',
    from: '从',
    to: '到',
    perHour: '每小时最多',
    perHourUnit: (n: number) => `${n} 条`,
    randomize: '随机分钟',
    randomizeHint: '在小时内随机一个时间，避免总是整点；分配后固定，不会变。',
    lead: '最早提前',
    leadHint: '只排现在之后这么多分钟的时间，留出写和检查的时间。',
    horizon: '最多排到',
    horizonUnit: (n: number) => `${n} 天后`,
    gap: '最小间隔',
    gapHint: '相邻两条至少隔这么久；0 表示只避开同一分钟。',
    gapNone: '不限',
    minutes: (m: number) => (m % 60 === 0 ? `${m / 60} 小时` : `${m} 分钟`),
    preview: (n: number) => `本周最多 ${n} 条`,
    previewEmpty: '还没有时段记录',
    applyDefault: '套用默认节奏',
    appliedDefault: '已套用默认节奏',
    recommend: '按受众与数据推荐',
    recommendHint:
      '优先按创作者工作室「受众」页的 7×24 活跃高峰推荐最多 3 个黄金时段；未同步受众时回退到自己主页的发帖爆款时段。',
    recommendNone: '还没有足够的受众或主页数据，先打开 X 受众分析页或自己的主页刷一会儿',
    recommended: (list: string) => `已换成 ${list}`,
    recommendedAudience: (list: string) => `已按受众活跃高峰换成 ${list}`,
    invalidWindow: '结束时间要晚于开始时间',
  },
  en: {
    windows: 'Posting windows',
    windowsHint:
      'Only these windows are used, on whole hours. Add more than one (e.g. morning and evening); each window has its own weekdays and per-hour limit.',
    windowSlot: (index: number) => `Window ${index}`,
    add: 'Add window',
    remove: 'Remove this window',
    days: 'Days',
    from: 'From',
    to: 'To',
    perHour: 'Per hour',
    perHourUnit: (n: number) => `${n} post${n === 1 ? '' : 's'}`,
    randomize: 'Random minute',
    randomizeHint:
      'Pick a random minute inside the hour instead of always posting on the hour. The exact time is fixed once assigned.',
    lead: 'Earliest',
    leadHint:
      'Only schedule at least this many minutes from now, leaving time to write and review.',
    horizon: 'Schedule ahead',
    horizonUnit: (n: number) => `${n} days`,
    gap: 'Min gap',
    gapHint: 'Keep at least this much between posts; 0 only avoids the exact same minute.',
    gapNone: 'None',
    minutes: (m: number) => (m % 60 === 0 ? `${m / 60}h` : `${m}m`),
    preview: (n: number) => `Up to ${n} posts this week`,
    previewEmpty: 'No posting windows yet',
    applyDefault: 'Use default cadence',
    appliedDefault: 'Default cadence applied',
    recommend: 'Suggest from audience & data',
    recommendHint:
      'Prefers peak hours from Creator Studio Audience (7×24 active times); falls back to your own profile outlier periods.',
    recommendNone:
      'Not enough audience or profile data yet; open X Audience analytics or your profile first',
    recommended: (list: string) => `Changed to ${list}`,
    recommendedAudience: (list: string) => `Applied audience peaks: ${list}`,
    invalidWindow: 'End time must be later than start time',
  },
} as const;

function windowId(): string {
  return `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

function save(patch: Partial<ScheduleSettings>): void {
  void setScheduleSettings(patch);
}

const END_OF_DAY_MINUTES = 23 * 60 + 59;

function hourOf(value: string): string | null {
  const minutes = parseClock(value);
  return minutes === null ? null : formatClock(Math.floor(minutes / 60) * 60);
}

/** 结束时间允许保留 23:59（23:00–23:59 时段），不向下取整到 23:00 导致编辑锁死。 */
function endClockOf(value: string): string | null {
  const minutes = parseClock(value);
  if (minutes === null) return null;
  if (minutes === END_OF_DAY_MINUTES) return '23:59';
  return formatClock(Math.floor(minutes / 60) * 60);
}

export default function CadencePage({
  language,
  schedule,
  notify,
}: {
  language: UiLanguage;
  schedule: ScheduleSettings;
  notify: (message: string | null) => void;
}) {
  const t = COPY[language];
  const [now] = useState(() => Date.now());
  const summary = useMemo(() => capacitySummary(schedule, [], now, 7), [schedule, now]);

  const perHourOptions = useMemo(
    () => PER_HOUR_OPTIONS.map((value) => ({ value: String(value), label: t.perHourUnit(value) })),
    [t],
  );
  const leadOptions = useMemo(
    () =>
      LEAD_OPTIONS.map((value) => ({
        value: String(value),
        label: value === 0 ? t.gapNone : t.minutes(value),
      })),
    [t],
  );
  const horizonOptions = useMemo(
    () => HORIZON_OPTIONS.map((value) => ({ value: String(value), label: t.horizonUnit(value) })),
    [t],
  );
  const gapOptions = useMemo(
    () =>
      GAP_OPTIONS.map((value) => ({
        value: String(value),
        label: value === 0 ? t.gapNone : t.minutes(value),
      })),
    [t],
  );

  function updateWindow(id: string, patch: Partial<ScheduleWindow>): void {
    const next = schedule.windows.map((window) => {
      if (window.id !== id) return window;
      const merged = { ...window, ...patch };
      const start = hourOf(merged.start);
      const end = endClockOf(merged.end);
      if (start === null || end === null) return window;
      const startMinutes = parseClock(start)!;
      const endMinutes = parseClock(end)!;
      if (endMinutes <= startMinutes) {
        if (patch.start === undefined) {
          notify(t.invalidWindow);
          return window;
        }
        merged.start = start;
        merged.end = formatClock(Math.min(startMinutes + 60, END_OF_DAY_MINUTES));
        return merged;
      }
      merged.start = start;
      merged.end = end;
      return merged;
    });
    save({ windows: next });
  }

  function addWindow(): void {
    const last = schedule.windows[schedule.windows.length - 1];
    const start = last ? parseClock(last.end) : 9 * 60;
    const minutes = Math.min(start ?? 9 * 60, 22 * 60);
    save({
      windows: [
        ...schedule.windows,
        {
          id: windowId(),
          days: [1, 2, 3, 4, 5],
          start: formatClock(minutes),
          end: formatClock(Math.min(minutes + 60, 23 * 60 + 59)),
          perHour: 1,
        },
      ],
    });
  }

  function removeWindow(id: string): void {
    save({ windows: schedule.windows.filter((window) => window.id !== id) });
  }

  function applyDefaultCadence(): void {
    save({
      windows: DEFAULT_SCHEDULE_SETTINGS.windows.map((window) => ({
        ...window,
        days: [...window.days],
      })),
    });
    notify(t.appliedDefault);
  }

  function toggleDay(window: ScheduleWindow, day: number): void {
    updateWindow(window.id, {
      days: window.days.includes(day)
        ? window.days.filter((value) => value !== day)
        : [...window.days, day].toSorted((a, b) => a - b),
    });
  }

  async function recommend(): Promise<void> {
    const self = await getSelfHandle();
    const studio = await getStudioData(self).catch(() => null);
    if (studio?.audience && studio.audience.hourlyActivity.length > 0) {
      const audienceMap = buildAudienceHeatmap(studio.audience.hourlyActivity);
      const peaks = recommendWindowsFromAudience(audienceMap, 3);
      if (peaks.length > 0) {
        const labels = peaks.map(
          (w) =>
            `${formatClock(w.startHour * 60)}–${formatClock(Math.min(w.endHour * 60, 23 * 60 + 59))}`,
        );
        save({
          windows: peaks.map((w, index) => ({
            id: `aud${index + 1}-${Date.now().toString(36)}`,
            days: [0, 1, 2, 3, 4, 5, 6],
            start: formatClock(w.startHour * 60),
            end: formatClock(Math.min(w.endHour * 60, 23 * 60 + 59)),
            perHour: 1,
          })),
        });
        notify(t.recommendedAudience(labels.join(language === 'zh' ? '、' : ', ')));
        return;
      }
    }

    const entry = self
      ? asCatalogEntry(
          await browser.runtime
            .sendMessage({ type: 'feedsieve:profile-get', handle: self })
            .catch(() => null),
          self,
        )
      : null;
    const heatmap = entry ? analyzeProfile(Object.values(entry.posts), Date.now()).heatmap : null;
    const times = heatmap ? recommendTimes(heatmap.cells, HEATMAP_SLOT_HOURS, 3) : [];
    if (times.length === 0) {
      notify(t.recommendNone);
      return;
    }
    save({
      windows: times.map((time, index) => {
        const start = parseClock(time) ?? 9 * 60;
        return {
          id: `r${index + 1}-${Date.now().toString(36)}`,
          days: [0, 1, 2, 3, 4, 5, 6],
          start: formatClock(start),
          end: formatClock(Math.min(start + 60, 23 * 60 + 59)),
          perHour: 1,
        };
      }),
    });
    notify(t.recommended(times.join(language === 'zh' ? '、' : ', ')));
  }

  return (
    <div className="cadence-page flex flex-col gap-1">
      <Row label={t.windows} hint={t.windowsHint}>
        <ToneButton variant="ghost" size="xs" className="text-button" onClick={addWindow}>
          <AppIcon name="plus" size={14} />
          <span>{t.add}</span>
        </ToneButton>
      </Row>
      {schedule.windows.length === 0 ? (
        <ToneEmptyState
          illustration="schedule"
          title={t.previewEmpty}
          action={
            <ToneButton variant="primary" size="sm" onClick={applyDefaultCadence}>
              {t.applyDefault}
            </ToneButton>
          }
          secondaryAction={
            <ToneButton variant="secondary" size="sm" onClick={addWindow}>
              {t.add}
            </ToneButton>
          }
        />
      ) : null}
      {schedule.windows.map((window, index) => {
        const slotName = t.windowSlot(index + 1);
        return (
          <div
            className="cadence-window !mt-0 !rounded-none !border-0 !border-b !border-[var(--tone-border)] !bg-transparent !px-0 !py-2.5 !shadow-none last:!border-b-0"
            key={window.id}
          >
            <div className="cadence-days" role="group" aria-label={`${slotName} · ${t.days}`}>
              {[0, 1, 2, 3, 4, 5, 6].map((day) => {
                const active = window.days.includes(day);
                return (
                  <ToneButton
                    key={day}
                    variant={active ? 'accent' : 'secondary'}
                    size="xs"
                    pill
                    aria-pressed={active}
                    className={`chip${active ? ' is-on' : ''}`}
                    onClick={() => toggleDay(window, day)}
                  >
                    {language === 'zh'
                      ? weekdayLabel(day, language).replace('周', '')
                      : weekdayLabel(day, language).slice(0, 3)}
                  </ToneButton>
                );
              })}
            </div>
            <div className="cadence-time">
              <ToneInput
                size="sm"
                type="time"
                step={3600}
                wrapperClassName="w-24"
                className="write-time-input tone-tabular"
                aria-label={`${slotName} · ${t.from}`}
                value={window.start}
                onChange={(event) =>
                  event.target.value && updateWindow(window.id, { start: event.target.value })
                }
              />
              <span className="row-meta">{t.to}</span>
              <ToneInput
                size="sm"
                type="time"
                step={3600}
                wrapperClassName="w-24"
                className="write-time-input tone-tabular"
                aria-label={`${slotName} · ${t.to}`}
                value={window.end}
                onChange={(event) =>
                  event.target.value && updateWindow(window.id, { end: event.target.value })
                }
              />
              <ToneSelect
                size="sm"
                ariaLabel={`${slotName} · ${t.perHour}`}
                value={String(window.perHour)}
                options={perHourOptions}
                onValueChange={(next) => updateWindow(window.id, { perHour: Number(next) })}
              />
              <IconButton icon="x" label={t.remove} onClick={() => removeWindow(window.id)} />
            </div>
          </div>
        );
      })}

      <Row label={t.randomize} hint={t.randomizeHint}>
        <ToneSwitch
          checked={schedule.randomize}
          label={t.randomize}
          onCheckedChange={(randomize) => save({ randomize })}
        />
      </Row>
      <Row label={t.lead} hint={t.leadHint}>
        <ToneSelect
          size="sm"
          ariaLabel={t.lead}
          value={String(schedule.leadMinutes)}
          options={leadOptions}
          onValueChange={(next) => save({ leadMinutes: Number(next) })}
        />
      </Row>
      <Row label={t.horizon}>
        <ToneSelect
          size="sm"
          ariaLabel={t.horizon}
          value={String(schedule.horizonDays)}
          options={horizonOptions}
          onValueChange={(next) => save({ horizonDays: Number(next) })}
        />
      </Row>
      <Row label={t.gap} hint={t.gapHint}>
        <ToneSelect
          size="sm"
          ariaLabel={t.gap}
          value={String(schedule.minGapMinutes)}
          options={gapOptions}
          onValueChange={(next) => save({ minGapMinutes: Number(next) })}
        />
      </Row>

      <div className="row cadence-foot">
        {summary.capacity > 0 ? (
          <ToneBadge tone="neutral">{t.preview(summary.capacity)}</ToneBadge>
        ) : (
          <span />
        )}
        <div className="inline-flex items-center gap-1.5">
          <ToneButton
            variant="ghost"
            size="xs"
            className="text-button"
            onClick={() => void recommend()}
          >
            <AppIcon name="sparkles" size={14} />
            <span>{t.recommend}</span>
          </ToneButton>
          <ToneHelpIcon text={t.recommendHint} />
        </div>
      </div>
    </div>
  );
}
