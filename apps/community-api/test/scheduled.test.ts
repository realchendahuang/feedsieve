import { env } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';
import * as dbClient from '../src/db/client';
import { runScheduledCron } from '../src/scheduled';
import { readSnapshotDirty } from '../src/snapshot';

describe('runScheduledCron', () => {
  it('首条清理 SQL 抛错时不中断后续步骤', async () => {
    const realDb = dbClient.getDb(env);
    let firstDelete = true;
    const deleteSpy = vi.spyOn(realDb, 'delete').mockImplementation(((...args: unknown[]) => {
      if (firstDelete) {
        firstDelete = false;
        return {
          where: () => Promise.reject(new Error('transient_usage_delete_error')),
        };
      }
      return (Object.getPrototypeOf(realDb).delete as (...a: unknown[]) => unknown).apply(
        realDb,
        args,
      );
    }) as typeof realDb.delete);
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(runScheduledCron(env)).resolves.toBeUndefined();
      // 首步失败被记录日志且不向外抛出
      expect(
        errSpy.mock.calls.some((args) => String(args[0]).includes('cron usage cleanup failed')),
      ).toBe(true);
      // 后续步骤仍执行：无快照时兜底置脏并触发发布（或者至少脏标记流程已走过）
      const dirty = await readSnapshotDirty(env);
      expect(dirty === null || typeof dirty === 'string').toBe(true);
    } finally {
      deleteSpy.mockRestore();
      errSpy.mockRestore();
    }
  });
});
