/**
 * 「排期」节奏引导弹窗：只回答两个问题（一天几条、哪个时间段），均匀铺开。
 * 使用 Wave 1 `ToneDialog` / `ToneButton` / `ToneInput` / `ToneSelect` / `ToneHelpIcon` 实现，
 * 必要说明收进标题旁 `!` 悬浮图标，不在弹窗正文堆砌说明段落。
 */
import { useMemo, useState } from 'react';
import {
  ToneBadge,
  ToneButton,
  ToneDialog,
  ToneHelpIcon,
  ToneInput,
  ToneSelect,
} from '../../../src/components/ui';
import {
  evenWindows,
  formatClock,
  maxPerDay,
  type ScheduleWindow,
} from '../../../src/lib/compose/schedule-slots';
import type { UiLanguage } from '../../../src/lib/platform/i18n';

const COPY = {
  zh: {
    title: '定个发帖节奏',
    perDay: '一天几条',
    when: '什么时候发',
    from: '从',
    to: '到',
    custom: '自定义',
    preview: (count: number, times: string[]) => `每天 ${count} 条 · ${times.join(' ')}`,
    summary: (count: number, from: string, to: string, perHour: string) =>
      `每天 ${count} 条 · ${from}–${to} · 每小时 ${perHour} 条`,
    tooMany: (max: number) => `这段时长最多 ${max} 条`,
    guide: '以后在 X 发帖框点时钟，「排下一条」就落进这些时间。',
    later: '以后再说',
    apply: '就这样定',
    close: '关闭',
  },
  en: {
    title: 'Set your posting rhythm',
    perDay: 'Posts a day',
    when: 'Posting hours',
    from: 'From',
    to: 'To',
    custom: 'Custom',
    preview: (count: number, times: string[]) => `${count} a day · ${times.join(' ')}`,
    summary: (count: number, from: string, to: string, perHour: string) =>
      `${count} a day · ${from}–${to} · ${perHour} per hour`,
    tooMany: (max: number) => `Up to ${max} in these hours`,
    guide: 'In X’s composer, tap the clock and pick “Schedule next” to land on these times.',
    later: 'Later',
    apply: 'Use these times',
    close: 'Close',
  },
} as const;

const PER_DAY_OPTIONS = [5, 10, 20, 30, 40] as const;
const LIST_TIMES_UP_TO = 6;
const HOURS = Array.from({ length: 25 }, (_, hour) => hour);

export default function ScheduleSetup({
  open = true,
  language,
  onApply,
  onDismiss,
}: {
  open?: boolean;
  language: UiLanguage;
  onApply: (windows: ScheduleWindow[]) => void;
  onDismiss: () => void;
}) {
  const c = COPY[language];
  const [perDay, setPerDay] = useState(10);
  const [custom, setCustom] = useState(false);
  const [customText, setCustomText] = useState('10');
  const [startHour, setStartHour] = useState(9);
  const [endHour, setEndHour] = useState(22);

  // 每次重新打开时复位默认草稿，避免残留上次取消前的半成品
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setPerDay(10);
      setCustom(false);
      setCustomText('10');
      setStartHour(9);
      setEndHour(22);
    }
  }

  const max = maxPerDay(startHour, endHour);
  const count = Math.max(1, Math.min(perDay, max));
  const windows = useMemo(
    () => evenWindows(count, startHour, endHour),
    [count, startHour, endHour],
  );
  const perHourList = windows.map((window) => window.perHour);
  const perHourMin = perHourList.length ? Math.min(...perHourList) : 1;
  const perHourMax = perHourList.length ? Math.max(...perHourList) : 1;
  const perHourLabel = perHourMin === perHourMax ? `${perHourMax}` : `${perHourMin}–${perHourMax}`;
  const span = endHour - startHour;

  const startOptions = useMemo(
    () =>
      HOURS.slice(0, 24).map((hour) => ({ value: String(hour), label: formatClock(hour * 60) })),
    [],
  );
  const endOptions = useMemo(
    () => HOURS.slice(1).map((hour) => ({ value: String(hour), label: formatClock(hour * 60) })),
    [],
  );

  const setStart = (hour: number): void => {
    const nextEnd = Math.max(endHour, hour + 1);
    setStartHour(hour);
    setEndHour(nextEnd);
    if (!custom) {
      const nextMax = maxPerDay(hour, nextEnd);
      setPerDay((current) => Math.min(current, nextMax));
    }
  };
  const setEnd = (hour: number): void => {
    const nextStart = Math.min(startHour, hour - 1);
    setStartHour(nextStart);
    setEndHour(hour);
    if (!custom) {
      const nextMax = maxPerDay(nextStart, hour);
      setPerDay((current) => Math.min(current, nextMax));
    }
  };

  const handleApply = (): void => {
    if (windows.length === 0) return;
    onApply(windows);
  };

  return (
    <ToneDialog
      open={open}
      onClose={onDismiss}
      closeLabel={c.close}
      className="setup-dialog"
      title={
        <span className="inline-flex items-center gap-1.5">
          <span>{c.title}</span>
          <ToneHelpIcon text={c.guide} />
        </span>
      }
      footer={
        <>
          <ToneButton variant="ghost" size="sm" onClick={onDismiss}>
            {c.later}
          </ToneButton>
          <ToneButton variant="primary" size="sm" onClick={handleApply}>
            {c.apply}
          </ToneButton>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="setup-field tone-field">
          <span className="setup-label text-[12px] font-medium text-[var(--tone-ink-secondary)]">
            {c.perDay}
          </span>
          <div className="setup-count flex flex-wrap items-center gap-1.5">
            {PER_DAY_OPTIONS.map((value) => {
              const selected = !custom && count === value;
              return (
                <ToneButton
                  key={value}
                  variant={selected ? 'accent' : 'secondary'}
                  size="xs"
                  pill
                  className={`chip tone-tabular${selected ? ' is-on' : ''}`}
                  aria-pressed={selected}
                  disabled={value > max}
                  onClick={() => {
                    setCustom(false);
                    setPerDay(value);
                    setCustomText(String(value));
                  }}
                >
                  {value}
                </ToneButton>
              );
            })}
            <span className="setup-count-custom inline-flex items-center gap-1.5">
              <ToneButton
                variant={custom ? 'accent' : 'secondary'}
                size="xs"
                pill
                className={`chip${custom ? ' is-on' : ''}`}
                aria-pressed={custom}
                onClick={() => {
                  setCustom(true);
                  setCustomText(String(count));
                }}
              >
                {c.custom}
              </ToneButton>
              {custom ? (
                <ToneInput
                  size="sm"
                  wrapperClassName="w-20"
                  className="setup-count-input tone-tabular"
                  type="text"
                  inputMode="numeric"
                  value={customText}
                  aria-label={c.perDay}
                  autoFocus
                  onChange={(event) => {
                    const digits = event.target.value.replace(/\D/g, '').slice(0, 3);
                    setCustomText(digits);
                    if (digits) {
                      const parsed = Number(digits);
                      if (Number.isFinite(parsed) && parsed >= 1) {
                        setPerDay(parsed);
                      }
                    }
                  }}
                  onBlur={() => {
                    const parsed = Number(customText);
                    const normalized =
                      Number.isFinite(parsed) && parsed >= 1
                        ? Math.max(1, Math.min(max, Math.round(parsed)))
                        : count;
                    setPerDay(normalized);
                    setCustomText(String(normalized));
                  }}
                  onEnter={handleApply}
                />
              ) : null}
            </span>
          </div>
        </div>

        <div className="setup-field tone-field">
          <span className="setup-label text-[12px] font-medium text-[var(--tone-ink-secondary)]">
            {c.when}
          </span>
          <div className="setup-range flex items-center gap-2">
            <ToneSelect
              size="sm"
              ariaLabel={`${c.when} · ${c.from}`}
              value={String(startHour)}
              options={startOptions}
              onValueChange={(next) => setStart(Number(next))}
            />
            <span className="setup-range-sep text-[12px] text-[var(--tone-ink-muted)]">{c.to}</span>
            <ToneSelect
              size="sm"
              ariaLabel={`${c.when} · ${c.to}`}
              value={String(endHour)}
              options={endOptions}
              onValueChange={(next) => setEnd(Number(next))}
            />
          </div>
        </div>

        <div className="setup-preview tone-tabular text-[13px] font-medium text-[var(--tone-ink)]">
          {count <= LIST_TIMES_UP_TO && count <= span
            ? c.preview(
                count,
                windows.map((window) => window.start),
              )
            : c.summary(
                count,
                formatClock(startHour * 60),
                formatClock(endHour * 60),
                perHourLabel,
              )}
        </div>
        {perDay > max ? <ToneBadge tone="warning">{c.tooMany(max)}</ToneBadge> : null}
      </div>
    </ToneDialog>
  );
}
