import { ToneBadge, ToneButton, ToneStatusIcon } from '../../../src/components/ui';
import { UI_COPY, type UiLanguage } from '../../../src/lib/platform/i18n';
import type { PersistentBlockQueueState } from '../../../src/lib/queue/block-queue-store';

interface QueuePanelProps {
  language: UiLanguage;
  queue: PersistentBlockQueueState;
  done: number;
  total: number;
  failed?: number;
  controlling?: boolean;
  statusLabel: string;
  pauseNote: string | null;
  onControl: (action: 'resume' | 'pause' | 'cancel') => void;
}

/**
 * 批量拉黑进行中/已暂停的进度。页面批与社区批共用同一队列，
 * 各自显示在触发它的区块下方。
 */
export default function QueuePanel({
  language,
  queue,
  done,
  total,
  failed = 0,
  controlling = false,
  statusLabel,
  pauseNote,
  onControl,
}: QueuePanelProps) {
  const t = UI_COPY[language];
  const safeTotal = Math.max(total, 1);
  const pct = Math.min(100, Math.max(0, Math.round((done / safeTotal) * 100)));

  return (
    <div className="queue-panel" data-status={queue.status}>
      <div className="queue-line tone-tabular">
        <ToneStatusIcon
          tone={queue.status === 'paused' ? 'warning' : 'info'}
          size="sm"
          className="shrink-0"
        />
        <span>{t.queueProgress(done, total)}</span>
        <strong className="font-medium">{statusLabel}</strong>
        {failed > 0 ? (
          <ToneBadge tone="error" size="sm" icon={null} className="queue-failed-badge">
            {t.failedResult(failed)}
          </ToneBadge>
        ) : null}
        <span className="toolbar-end inline-flex items-center gap-1">
          {queue.status === 'running' ? (
            <ToneButton
              variant="ghost"
              size="xs"
              className="text-button"
              disabled={controlling}
              onClick={() => onControl('pause')}
            >
              {t.pause}
            </ToneButton>
          ) : (
            <ToneButton
              variant="ghost"
              size="xs"
              className="text-button"
              disabled={controlling}
              onClick={() => onControl('resume')}
            >
              {queue.pauseReason === 'quota_exhausted' ? t.resumeAnyway : t.resume}
            </ToneButton>
          )}
          <ToneButton
            variant="ghost"
            size="xs"
            className="text-button"
            disabled={controlling}
            onClick={() => onControl('cancel')}
          >
            {t.cancel}
          </ToneButton>
        </span>
      </div>
      <div
        className="queue-track"
        role="progressbar"
        aria-label={`${statusLabel} ${t.queueProgress(done, total)}`}
        aria-valuemin={0}
        aria-valuemax={safeTotal}
        aria-valuenow={done}
      >
        <div
          className="queue-fill transition-[width] duration-200 ease-out motion-reduce:transition-none"
          data-status={queue.status}
          style={{ width: `${pct}%` }}
        />
      </div>
      {pauseNote ? (
        <div className="queue-note" role="status">
          {pauseNote}
        </div>
      ) : null}
    </div>
  );
}
