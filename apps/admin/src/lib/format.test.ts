import { describe, expect, it } from 'vitest';
import { formatDateTimeMs, formatDuration, formatNumber, formatPercent } from './format';

describe('管理端格式化工具', () => {
  it('formatDuration 按秒/分/时/天清晰分层', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(60)).toBe('1m');
    expect(formatDuration(95)).toBe('1m 35s');
    expect(formatDuration(3600)).toBe('1h');
    expect(formatDuration(3820)).toBe('1h 3m');
    expect(formatDuration(86400)).toBe('1d');
    expect(formatDuration(90000)).toBe('1d 1h');
    expect(formatDuration(-5)).toBe('—');
    expect(formatDuration(Number.NaN)).toBe('—');
  });

  it('formatPercent 对低误伤率保留一位小数，高比例取整', () => {
    expect(formatPercent(null)).toBe('—');
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(0.024)).toBe('2.4%');
    expect(formatPercent(0.186)).toBe('19%');
    expect(formatPercent(1)).toBe('100%');
  });

  it('formatNumber 安全处理空值与千分位', () => {
    expect(formatNumber(null)).toBe('—');
    expect(formatNumber(undefined)).toBe('—');
    expect(formatNumber(12345)).toBe('12,345');
  });

  it('formatDateTimeMs 输出等宽补零格式', () => {
    const sample = new Date(2026, 4, 3, 9, 5, 7).getTime();
    expect(formatDateTimeMs(sample)).toBe('2026-05-03 09:05:07');
    expect(formatDateTimeMs(sample, false)).toBe('2026-05-03 09:05');
    expect(formatDateTimeMs(Number.NaN)).toBe('—');
  });
});
