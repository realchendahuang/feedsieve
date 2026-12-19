/**
 * 官方暂停开关载荷构造（零 DB 依赖，从 snapshot.ts 拆出，避免 /v1/kill-switch
 * 懒加载整份 1359 行快照模块）。
 *
 * reason 为空串 / 空白视为未设置。
 */
export function buildKillSwitch(
  reason: string | undefined,
  disabledSince: string,
): { destructive_actions_disabled: true; reason: string; disabled_since: string } | undefined {
  const trimmed = reason?.trim();
  if (!trimmed) {
    return undefined;
  }
  return { destructive_actions_disabled: true, reason: trimmed, disabled_since: disabledSince };
}
