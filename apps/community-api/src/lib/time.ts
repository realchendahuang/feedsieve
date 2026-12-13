/** UTC 日界（YYYY-MM-DD）：每日配额/配额日字段统一用这个日界。 */
export function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Unix 秒时间戳：DB 时间字段统一存秒。 */
export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

/** 距下一个 UTC 零点的毫秒数（至少 1 秒）：供 429 限流响应告知客户端精确退避时长。 */
export function msUntilUtcMidnight(now = Date.now()): number {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return Math.max(1_000, next.getTime() - now);
}
