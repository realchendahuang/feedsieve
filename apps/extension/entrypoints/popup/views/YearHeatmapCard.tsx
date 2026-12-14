/**
 * 365 天创作与爆款足迹热力图共用卡片（复用在「发现 › 博主」与「创作 › 概览」）。
 *
 * 严格遵循 Tone UI v12 与 FeedSieve 弹窗规范：
 * - 只保留标题、数据、热力格与 16:9 / 4:5 出图操作，说明收进 `!` 悬浮图标；
 * - 默认滚到最右侧（最近周），悬停任意方格显示日期、发帖数、浏览量与最高成熟爆款倍数。
 */
import { buildYearHeatmap, type ProfileBaseline, type ProfilePost } from '@feedsieve/metrics';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatCount } from '../../../src/lib/insight/format';
import type { UiLanguage } from '../../../src/lib/platform/i18n';
import {
  copyOrDownloadCanvas,
  drawYearHeatmapPoster,
  type StudioCardRatio,
  type StudioCardTheme,
} from '../../../src/lib/studio/studio-share-card';
import { HelpIcon } from './shared';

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
    less: '少',
    more: '多',
    outlierLegend: '3× 爆款',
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
    less: 'Less',
    more: 'More',
    outlierLegend: '3× outlier',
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
  const [busyRatio, setBusyRatio] = useState<StudioCardRatio | null>(null);

  const heatmap = useMemo(
    () => buildYearHeatmap(posts, { baseline, ...(now !== undefined ? { now } : {}) }),
    [posts, baseline, now],
  );

  // 初始与数据变化后滚到最右侧（最近月份）
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [heatmap.weeks.length]);

  if (heatmap.totalPosts === 0) return null;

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
    <section className="studio-card year-heatmap-card tone-card" aria-label={c.title}>
      <div className="studio-card-head">
        <span className="studio-card-title">
          <span>{c.title}</span>
          <HelpIcon text={c.hint} />
        </span>
        <div className="studio-card-actions">
          {(['16:9', '4:5'] as const).map((ratio) => (
            <button
              key={ratio}
              type="button"
              className="studio-chip tone-focus tone-pressable tone-tabular"
              disabled={busyRatio !== null}
              onClick={() => void exportPoster(ratio)}
            >
              {busyRatio === ratio ? '…' : ratio}
            </button>
          ))}
        </div>
      </div>

      <div className="year-heatmap-stats tone-tabular">
        <div className="year-heatmap-stat">
          <strong>{formatCount(heatmap.totalPosts, language) || '0'}</strong>
          <span>{c.posts}</span>
        </div>
        <div className="year-heatmap-stat">
          <strong>{c.days(heatmap.currentStreak)}</strong>
          <span>{c.streak}</span>
        </div>
        <div className="year-heatmap-stat">
          <strong>{c.days(heatmap.longestStreak)}</strong>
          <span>{c.longest}</span>
        </div>
        <div className="year-heatmap-stat">
          <strong>{c.days(heatmap.outlierDays)}</strong>
          <span>{c.outliers}</span>
        </div>
      </div>

      <div className="year-heatmap-scroll tone-scrollbar" ref={scrollRef}>
        <div className="year-heatmap-grid" role="grid" aria-label={c.title}>
          {heatmap.weeks.map((week, colIndex) => (
            <div key={week[0]?.date ?? colIndex} className="year-heatmap-col" role="row">
              {week.map((cell) => {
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
                const title =
                  cell.count > 0
                    ? c.cellTip(
                        cell.date,
                        cell.count,
                        cell.totalViews > 0 ? formatCount(cell.totalViews, language) : '',
                        cell.maxMultiple !== null ? `${cell.maxMultiple.toFixed(1)}×` : null,
                      )
                    : c.emptyCellTip(cell.date);
                return <span key={cell.date} role="gridcell" className={cls} title={title} />;
              })}
            </div>
          ))}
        </div>
      </div>

      <div className="year-heatmap-foot">
        <span>{heatmap.earliestPostDate ? c.fromDate(heatmap.earliestPostDate) : ''}</span>
        <span className="year-heatmap-legend">
          <span>{c.less}</span>
          <span className="year-heatmap-cell" />
          <span className="year-heatmap-cell lv-1" />
          <span className="year-heatmap-cell lv-2" />
          <span className="year-heatmap-cell lv-3" />
          <span className="year-heatmap-cell lv-4" />
          <span>{c.more}</span>
          <span className="year-heatmap-cell is-outlier" />
          <span>{c.outlierLegend}</span>
        </span>
      </div>
    </section>
  );
}
