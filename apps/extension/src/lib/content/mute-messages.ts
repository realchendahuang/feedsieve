import {
  MUTE_BUDGET_KEY,
  MUTE_DAILY_LIMIT,
  MUTE_MIN_INTERVAL_MS,
  MUTE_REFUND_MESSAGE,
  MUTE_RESERVE_MESSAGE,
  MUTE_WAIT_SLOT_MESSAGE,
  localDateString,
  type MuteBudgetRecord,
  type MuteReserveResult,
} from '../background/sw-helpers';
import { getMuteSettings, normalizeMutePhrase, type NativeMute } from '../mute/mute-store';
/**
 * 原生静音词的 content script 消息处理。
 *
 * 写请求只由 popup 里用户的逐次操作触发；这里再做一层硬护栏：
 * - create/destroy 之前用户必须已经确认过「写入我的 X 账号」（consented）；
 * - 两条写请求之间至少隔 2 秒；
 * - 每天最多 30 次新增写入，超了就停，不自动重试；
 * - 删除不占新增额度（否则删到一半会被额度卡住）。
 *
 * 并发保护：优先由单实例 background SW 原子预占日额度与 2s 间隔槽位，
 * 彻底消除多个 X 标签页并发穿透限额的风险；写入失败时自动退还预占额度。
 */
import {
  createNativeMute,
  destroyNativeMutes,
  listNativeMutes,
  type NativeMuteResult,
} from '../mute/native-mutes';
import { wrapMessageListener } from '../platform/extension-browser';
import { enqueueStorageWrite } from '../platform/storage-mutex';

const LIST_CACHE_MS = 60_000;

let listCache: { at: number; data: NativeMute[] } | null = null;
let lastWriteAt = 0;

async function readBudget(): Promise<MuteBudgetRecord> {
  const stored = await browser.storage.local.get(MUTE_BUDGET_KEY);
  const value = stored[MUTE_BUDGET_KEY] as Partial<MuteBudgetRecord> | undefined;
  const today = localDateString();
  return value?.date === today
    ? { date: today, count: Math.max(0, Math.floor(Number(value.count) || 0)) }
    : { date: today, count: 0 };
}

async function waitForSlotLocal(): Promise<void> {
  const wait = Math.max(0, MUTE_MIN_INTERVAL_MS - (Date.now() - lastWriteAt));
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastWriteAt = Date.now();
}

async function reserveWriteSlot(): Promise<MuteReserveResult> {
  try {
    const res: unknown = await browser.runtime.sendMessage?.({
      type: MUTE_RESERVE_MESSAGE,
    });
    if (res && typeof res === 'object' && 'ok' in res && typeof res.ok === 'boolean') {
      return res as MuteReserveResult;
    }
  } catch {
    // 后台 SW 不可达或测试替身未注册 coordinator：退回本地互斥锁
  }
  return enqueueStorageWrite(async () => {
    const settings = await getMuteSettings();
    if (!settings.consented) return { ok: false, code: 'consent_required' };
    const budget = await readBudget();
    if (budget.count >= MUTE_DAILY_LIMIT) return { ok: false, code: 'daily_limit' };
    const nextCount = budget.count + 1;
    await browser.storage.local.set({
      [MUTE_BUDGET_KEY]: { date: budget.date, count: nextCount },
    });
    await waitForSlotLocal();
    return { ok: true, date: budget.date, count: nextCount };
  });
}

async function refundWriteSlot(date: string): Promise<void> {
  try {
    const res: unknown = await browser.runtime.sendMessage?.({
      type: MUTE_REFUND_MESSAGE,
      date,
    });
    if (res && typeof res === 'object' && 'ok' in res && res.ok === true) return;
  } catch {
    // 退回本地互斥锁
  }
  await enqueueStorageWrite(async () => {
    const stored = await browser.storage.local.get(MUTE_BUDGET_KEY);
    const value = stored[MUTE_BUDGET_KEY] as Partial<MuteBudgetRecord> | undefined;
    if (value?.date !== date) return;
    const count = Math.max(0, Math.floor(Number(value.count) || 0) - 1);
    await browser.storage.local.set({ [MUTE_BUDGET_KEY]: { date, count } });
  });
}

async function waitForSlot(): Promise<void> {
  try {
    const res: unknown = await browser.runtime.sendMessage?.({
      type: MUTE_WAIT_SLOT_MESSAGE,
    });
    if (res && typeof res === 'object' && 'ok' in res && res.ok === true) return;
  } catch {
    // 退回本地互斥锁
  }
  await enqueueStorageWrite(waitForSlotLocal);
}

function onMuteMessage(message: unknown, sender?: { id?: string }) {
  if (sender?.id && browser.runtime?.id && sender.id !== browser.runtime.id) {
    return undefined;
  }
  const msg = message as {
    type?: string;
    keyword?: unknown;
    ids?: unknown;
    force?: unknown;
  } | null;
  const type = msg?.type;
  if (type === 'feedsieve:mute-list') {
    if (msg?.force !== true && listCache && Date.now() - listCache.at < LIST_CACHE_MS) {
      return Promise.resolve({ ok: true, data: listCache.data });
    }
    return listNativeMutes().then((result) => {
      if (result.ok) listCache = { at: Date.now(), data: result.data };
      return result;
    });
  }
  if (type === 'feedsieve:mute-create') {
    const phrase = normalizeMutePhrase(msg?.keyword);
    if (!phrase) return Promise.resolve({ ok: false, code: 'invalid_keyword' });
    return (async (): Promise<
      NativeMuteResult<{ mute: unknown; list: unknown }> | { ok: false; code: string }
    > => {
      const slot = await reserveWriteSlot();
      if (!slot.ok) return slot;
      try {
        const result = await createNativeMute(phrase);
        if (result.ok) {
          listCache = null;
        } else {
          await refundWriteSlot(slot.date);
        }
        return result;
      } catch (error) {
        await refundWriteSlot(slot.date);
        throw error;
      }
    })();
  }
  if (type === 'feedsieve:mute-destroy') {
    const ids = Array.isArray(msg?.ids)
      ? msg.ids.filter((id): id is string => typeof id === 'string')
      : [];
    if (ids.length === 0) return Promise.resolve({ ok: false, code: 'invalid_ids' });
    return (async () => {
      await waitForSlot();
      const result = await destroyNativeMutes(ids);
      if (result.ok) listCache = null;
      return result;
    })();
  }
  return undefined;
}

export function registerMuteMessageHandlers(): () => void {
  const wrapped = wrapMessageListener(onMuteMessage);
  browser.runtime.onMessage.addListener(wrapped);
  return () => {
    browser.runtime.onMessage.removeListener?.(wrapped);
  };
}
