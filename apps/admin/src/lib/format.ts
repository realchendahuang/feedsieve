import { formatAgo as sharedFormatAgo } from '@feedsieve/shared';

/** 相对时间格式化：1 分钟内显示「刚刚」，文案权威源在 @feedsieve/shared。 */
export function formatAgo(unix: number): string {
  return sharedFormatAgo(unix, 'zh');
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** 格式化毫秒时间戳为紧凑等宽时间：YYYY-MM-DD HH:mm:ss */
export function formatDateTimeMs(ms: number, withSeconds = true): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '—';
  const date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const time = withSeconds
    ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
    : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return `${date} ${time}`;
}

/** 格式化 Unix 秒级时间戳 */
export function formatDateTime(unixSeconds: number, withSeconds = true): string {
  return formatDateTimeMs(unixSeconds * 1000, withSeconds);
}

/** 将秒数格式化为可读时长（如 45s / 12m 30s / 2h 15m / 3d 4h）。 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.round(seconds);
  if (total < 60) return `${total}s`;
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins < 60) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

/** 百分比格式化：小数值保留 1 位小数避免 0.3% 显示成 0%。 */
export function formatPercent(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return '—';
  const pct = ratio * 100;
  if (pct > 0 && pct < 10) return `${pct.toFixed(1)}%`;
  return `${Math.round(pct)}%`;
}

const numberFormatter = new Intl.NumberFormat('zh-CN');

export function formatNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return numberFormatter.format(value);
}
