/**
 * 365 天创作与爆款足迹热力图共用卡片（复用在「发现 › 博主」与「创作 › 概览」）。
 *
 * 严格遵循 Tone UI v12 与 FeedSieve 弹窗规范：
 * - 只保留标题、数据、热力格与 16:9 / 4:5 出图操作，说明收进 `!` 悬浮图标；
 * - 默认滚到最右侧（最近周），悬停任意方格显示日期、发帖数、浏览量与最高成熟爆款倍数。
 */
import { buildYearHeatmap, type ProfileBaseline, type ProfilePost } from '@feedsieve/metrics';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { ToneButton, ToneCard, ToneTooltip } from '../../../src/components/ui';
import { formatCount } from '../../../src/lib/insight/format';
import type { UiLanguage } from '../../../src/lib/platform/i18n';
import {
  copyOrDownloadCanvas,
  drawYearHeatmapPoster,
  type StudioCardRatio,
  type StudioCardTheme,
} from '../../../src/lib/studio/studio-share-card';
import { HelpIcon, placeTip } from './shared';

const COPY = {
  zh: {
    title: '365 天创作足迹',
    hint: '按本地日历日统计过去 365 天原创与引用发帖；4 档翠绿用 Hybrid P90 分档；发满 24h 且 ≥3× 中位数的爆款日呈鎏金色，≥10× 叠加亮金；连更对今天宽容。',
    posts: '原创帖',
    streak: '当前连更',
    longest: '最长连更',
    outliers: '3× 爆款天',
    days: (n: number) => `${n} 天`,
    fromDate: (d: string) => `样本自 ${d} 起`,
    exportPoster: (ratio: string) => `导出 ${ratio} 热力图海报`,
    copied: '热力图已复制到剪贴板',
    downloaded: '热力图已下载为 PNG',
    failed: '生成热力图失败',
    cellTip: (date: string, count: number, views: string, mult: string | null) =>
      `${date} · ${count} 条原创${views ? ` · ${views} 浏览` : ''}${mult ? ` · 最高 ${mult}` : ''}`,
    emptyCellTip: (date: string) => `${date} · 无记录`,
  },
  en: {
    title: '365-day footprint',
    hint: 'Local calendar days for original & quote posts over the last 365 days; 4 green levels via Hybrid P90; mature 3× outlier days turn gold (10× highlighted); forgiving today streak.',
    posts: 'Posts',
    streak: 'Streak',
    longest: 'Best streak',
    outliers: '3× days',
    days: (n: number) => `${n}d`,
    fromDate: (d: string) => `Since ${d}`,
    exportPoster: (ratio: string) => `Export ${ratio} heatmap poster`,
    copied: 'Heatmap copied to clipboard',
    downloaded: 'Heatmap downloaded as PNG',
    failed: 'Could not render heatmap',
    cellTip: (date: string, count: number, views: string, mult: string | null) =>
      `${date} · ${count} post${count === 1 ? '' : 's'}${views ? ` · ${views} views` : ''}${mult ? ` · peak ${mult}` : ''}`,
    emptyCellTip: (date: string) => `${date} · No posts`,
  },
} as const;

export interface YearHeatmapCardProps {
  posts: readonly ProfilePost[];
  baseline?: ProfileBaseline | null;
  handle: string;
  displayName?: string;
  avatarUrl?: string;
  language: UiLanguage;
  notify?: (message: string | null) => void;
  theme?: StudioCardTheme;
  now?: number;
}

export default function YearHeatmapCard({
  posts,
  baseline,
  handle,
  displayName,
  avatarUrl,
  language,
  notify,
  theme = 'paper',
  now,
}: YearHeatmapCardProps) {
  const c = COPY[language];
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const cellRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const tipNodeRef = useRef<HTMLSpanElement | null>(null);
  const [busyRatio, setBusyRatio] = useState<StudioCardRatio | null>(null);
  const [focusedDate, setFocusedDate] = useState<string | null>(null);
  const [activeTip, setActiveTip] = useState<{
    date: string;
    text: string;
    anchor: { top: number; bottom: number; left: number; width: number };
    box: { width: number; height: number } | null;
  } | null>(null);
  const tooltipId = useId();

  const heatmap = useMemo(
    () => buildYearHeatmap(posts, { baseline, ...(now !== undefined ? { now } : {}) }),
    [posts, baseline, now],
  );

  // 计算默认可聚焦格子（最近一个非未来日）用于 roving tabindex，避免 371 格形成 Tab 陷阱
  const activeDates = useMemo(() => {
    const list: string[] = [];
    for (const week of heatmap.weeks) {
      for (const cell of week) {
        if (!cell.future) list.push(cell.date);
      }
    }
    return list;
  }, [heatmap.weeks]);

  const activeFocusDate =
    focusedDate && activeDates.includes(focusedDate)
      ? focusedDate
      : (activeDates[activeDates.length - 1] ?? null);

  // 初始与数据变化后滚到最右侧（最近月份）
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollLeft = el.scrollWidth;
    const raf = window.requestAnimationFrame(() => {
      if (scrollRef.current) scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [heatmap.weeks.length]);

  // 挂载后量取真实提示框尺寸再精确落点，避免按字数估算越界
  useLayoutEffect(() => {
    if (!activeTip || activeTip.box) return;
    const node = tipNodeRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    setActiveTip((prev) =>
      prev && !prev.box ? { ...prev, box: { width: rect.width, height: rect.height } } : prev,
    );
  }, [activeTip]);

  const tipOpen = activeTip !== null;
  useEffect(() => {
    if (!tipOpen) return;
    const dismiss = (): void => setActiveTip(null);
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') dismiss();
    };
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('blur', dismiss);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('blur', dismiss);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [tipOpen]);

  if (heatmap.totalPosts === 0) return null;

  const showCellTip = (el: HTMLElement, date: string, text: string): void => {
    const rect = el.getBoundingClientRect();
    setActiveTip({
      date,
      text,
      anchor: { top: rect.top, bottom: rect.bottom, left: rect.left, width: rect.width },
      box: null,
    });
  };

  const focusCell = (date: string): void => {
    setFocusedDate(date);
    const target = cellRefs.current.get(date);
    if (target) {
      target.focus();
      target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  };

  const handleCellKeyDown = (
    event: KeyboardEvent<HTMLSpanElement>,
    colIndex: number,
    rowIndex: number,
  ): void => {
    if (event.key === 'Escape') {
      setActiveTip(null);
      return;
    }
    let nextDate: string | null = null;
    if (event.key === 'Home') {
      nextDate = activeDates[0] ?? null;
    } else if (event.key === 'End') {
      nextDate = activeDates[activeDates.length - 1] ?? null;
    } else if (
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight' ||
      event.key === 'ArrowUp' ||
      event.key === 'ArrowDown'
    ) {
      const dCol = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      const dRow = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
      let cIdx = colIndex + dCol;
      let rIdx = rowIndex + dRow;
      while (cIdx >= 0 && cIdx < heatmap.weeks.length && rIdx >= 0 && rIdx < 7) {
        const candidate = heatmap.weeks[cIdx]?.[rIdx];
        if (candidate && !candidate.future) {
          nextDate = candidate.date;
          break;
        }
        cIdx += dCol;
        rIdx += dRow;
      }
    }
    if (nextDate) {
      event.preventDefault();
      focusCell(nextDate);
    }
  };

  const fullHint = heatmap.earliestPostDate
    ? `${c.fromDate(heatmap.earliestPostDate)}\n${c.hint}`
    : c.hint;

  async function exportPoster(ratio: StudioCardRatio): Promise<void> {
    if (busyRatio) return;
    setBusyRatio(ratio);
    try {
      const canvas = await drawYearHeatmapPoster({
        handle,
        displayName,
        avatarUrl,
        heatmap,
        theme,
        ratio,
        lang: language,
      });
      const clean = handle.replace(/^@/, '') || 'creator';
      const stamp = new Date().toISOString().slice(0, 10);
      const outcome = await copyOrDownloadCanvas(
        canvas,
        `feedsieve-heatmap-${clean}-${ratio.replace(':', 'x')}-${stamp}.png`,
      );
      notify?.(outcome === 'copied' ? c.copied : c.downloaded);
    } catch {
      notify?.(c.failed);
    } finally {
      setBusyRatio(null);
    }
  }

  return (
    <ToneCard className="studio-card year-heatmap-card" role="region" aria-label={c.title}>
      <div className="studio-card-head">
        <span className="studio-card-title">
          <span>{c.title}</span>
          <HelpIcon text={fullHint} />
        </span>
        <div className="studio-card-actions">
          {(['16:9', '4:5'] as const).map((ratio) => (
            <ToneTooltip key={ratio} content={c.exportPoster(ratio)} side="bottom" delay={160}>
              <ToneButton
                variant="secondary"
                size="xs"
                pill
                className="studio-chip tone-tabular"
                aria-label={c.exportPoster(ratio)}
                loading={busyRatio === ratio}
                disabled={busyRatio !== null}
                onClick={() => void exportPoster(ratio)}
              >
                {ratio}
              </ToneButton>
            </ToneTooltip>
          ))}
        </div>
      </div>

      <div className="year-heatmap-stats tone-tabular grid grid-cols-4 !gap-0 divide-x divide-[var(--tone-border)] border-y border-[var(--tone-border)] py-2">
        <div className="year-heatmap-stat !rounded-none !border-0 !bg-transparent !px-2 !py-0.5 !shadow-none">
          <strong>{formatCount(heatmap.totalPosts, language) || '0'}</strong>
          <span>{c.posts}</span>
        </div>
        <div className="year-heatmap-stat !rounded-none !border-0 !bg-transparent !px-2 !py-0.5 !shadow-none">
          <strong>{c.days(heatmap.currentStreak)}</strong>
          <span>{c.streak}</span>
        </div>
        <div className="year-heatmap-stat !rounded-none !border-0 !bg-transparent !px-2 !py-0.5 !shadow-none">
          <strong>{c.days(heatmap.longestStreak)}</strong>
          <span>{c.longest}</span>
        </div>
        <div className="year-heatmap-stat !rounded-none !border-0 !bg-transparent !px-2 !py-0.5 !shadow-none">
          <strong>{c.days(heatmap.outlierDays)}</strong>
          <span>{c.outliers}</span>
        </div>
      </div>

      <div
        className="year-heatmap-scroll tone-scrollbar"
        ref={scrollRef}
        onScroll={() => setActiveTip(null)}
      >
        <div className="year-heatmap-grid" role="grid" aria-label={c.title}>
          {heatmap.weeks.map((week, colIndex) => (
            <div key={week[0]?.date ?? colIndex} className="year-heatmap-col" role="row">
              {week.map((cell, rowIndex) => {
                const cls = [
                  'year-heatmap-cell',
                  cell.future ? 'is-future' : '',
                  cell.hasSuperOutlier
                    ? 'is-super'
                    : cell.hasOutlier
                      ? 'is-outlier'
                      : cell.level > 0
                        ? `lv-${cell.level}`
                        : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                if (cell.future) {
                  return <span key={cell.date} className={cls} aria-hidden="true" />;
                }
                const tipText =
                  cell.count > 0
                    ? c.cellTip(
                        cell.date,
                        cell.count,
                        cell.totalViews > 0 ? formatCount(cell.totalViews, language) : '',
                        cell.maxMultiple !== null ? `${cell.maxMultiple.toFixed(1)}×` : null,
                      )
                    : c.emptyCellTip(cell.date);
                const isTabStop = cell.date === activeFocusDate;
                return (
                  <span
                    key={cell.date}
                    ref={(node) => {
                      if (node) cellRefs.current.set(cell.date, node);
                      else cellRefs.current.delete(cell.date);
                    }}
                    role="gridcell"
                    tabIndex={isTabStop ? 0 : -1}
                    className={cls}
                    aria-label={tipText}
                    aria-describedby={activeTip?.date === cell.date ? tooltipId : undefined}
                    onMouseEnter={(event) => showCellTip(event.currentTarget, cell.date, tipText)}
                    onMouseLeave={() => setActiveTip(null)}
                    onFocus={(event) => {
                      setFocusedDate(cell.date);
                      showCellTip(event.currentTarget, cell.date, tipText);
                    }}
                    onBlur={() => setActiveTip(null)}
                    onKeyDown={(event) => handleCellKeyDown(event, colIndex, rowIndex)}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {activeTip
        ? (() => {
            const pos = placeTip(activeTip.anchor, activeTip.box);
            return createPortal(
              <span
                ref={tipNodeRef}
                id={tooltipId}
                role="tooltip"
                data-slot="tooltip-content"
                className="help-tooltip tone-glass-floating"
                style={{
                  left: pos.left,
                  top: pos.top,
                  visibility: activeTip.box ? undefined : 'hidden',
                }}
              >
                {activeTip.text}
              </span>,
              document.body,
            );
          })()
        : null}
    </ToneCard>
  );
}
