/**
 * 本地 CRM（私密备注 + 被动互动记忆）→ `replyOpportunityV2` 关系上下文只读适配器。
 *
 * 100% 仅读取本机 `browser.storage.local`，绝不上传、绝不修改 CRM 存储。
 */
import type { CrmRelationshipTier, ReplyCrmContext } from '@feedsieve/metrics';
import { getSelfHandle } from '../community/following-allowlist';
import {
  buildAccountNoteIndex,
  getAccountNotesStore,
  type AccountNoteIndex,
} from '../crm/account-notes';
import {
  asInteractionSummary,
  INTERACTION_MEMORY_KEY,
  type InteractionSummary,
} from '../crm/interaction-memory';
import { normalizeStrictHandle } from '../platform/xhr-bridge-guard';

const DAY_MS = 24 * 60 * 60 * 1000;
const CORE_TAG_RE = /(?:核心|互关|好友|铁粉|密友|熟人|vip|core|mutual|friend|inner)/i;

export type CrmReplyLookup = (handle: string, verified?: boolean) => ReplyCrmContext | undefined;

export interface BuildCrmReplyContextInput {
  handle: string;
  verified?: boolean;
  noteIndex?: AccountNoteIndex | null;
  interactions?:
    | ReadonlyMap<string, InteractionSummary>
    | Record<string, InteractionSummary>
    | null;
  now: number;
}

function getInteraction(
  interactions: BuildCrmReplyContextInput['interactions'],
  handle: string,
): InteractionSummary | undefined {
  if (!interactions) return undefined;
  if (interactions instanceof Map) return interactions.get(handle);
  return (interactions as Record<string, InteractionSummary>)[handle];
}

function hasCoreTag(noteIndex: AccountNoteIndex, tagIds: readonly string[]): boolean {
  for (const id of tagIds) {
    const label = noteIndex.tagsById.get(id)?.label;
    if (label && CORE_TAG_RE.test(label)) return true;
  }
  return false;
}

/**
 * 纯函数：把单个作者的本地备注、标签、互动频率与蓝 V 状态映射到 `ReplyCrmContext`。
 * - 核心互关 / 核心好友（双向多次互动、带备注且双向互动、或标了核心/互关/VIP 标签）→ `core_mutual`
 * - 有本地私密备注（用户主动记录的重要人脉）→ `target_contact`
 * - 有单向历史互动记录 → `acquaintance`
 * - 无 CRM 记录但作者为蓝 V → `none` + `isBlueVerified: true`
 * - 均无时返回 `undefined`（1.0×，完全不影响常规排序）
 */
export function buildCrmReplyContext(
  input: BuildCrmReplyContextInput,
): ReplyCrmContext | undefined {
  const handle = normalizeStrictHandle(input.handle);
  if (!handle) return undefined;

  const note = input.noteIndex?.byHandle.get(handle);
  const interaction = getInteraction(input.interactions, handle);
  const meToThem = interaction?.meToThem ?? 0;
  const themToMe = interaction?.themToMe ?? 0;
  const totalInteractions = meToThem + themToMe;
  const isMutualInteraction = meToThem >= 1 && themToMe >= 1;

  let tier: CrmRelationshipTier = 'none';
  if (
    (meToThem >= 2 && themToMe >= 2) ||
    (note && isMutualInteraction) ||
    (note && input.noteIndex && hasCoreTag(input.noteIndex, note.tagIds))
  ) {
    tier = 'core_mutual';
  } else if (note) {
    tier = 'target_contact';
  } else if (totalInteractions >= 1) {
    tier = 'acquaintance';
  }

  const daysSinceLastInteraction =
    interaction && interaction.lastAt > 0 && input.now >= interaction.lastAt
      ? (input.now - interaction.lastAt) / DAY_MS
      : undefined;

  if (tier === 'none' && !input.verified && daysSinceLastInteraction === undefined) {
    return undefined;
  }

  return {
    tier,
    ...(input.verified !== undefined ? { isBlueVerified: input.verified } : {}),
    ...(daysSinceLastInteraction !== undefined ? { daysSinceLastInteraction } : {}),
  };
}

/** 从本机 `browser.storage.local` 只读构建 `CrmReplyLookup`；异常时安全降级为空查找。 */
export async function loadCrmReplyLookup(now = Date.now()): Promise<CrmReplyLookup> {
  try {
    const [notesStore, selfHandleRaw, rawMemory] = await Promise.all([
      getAccountNotesStore().catch(() => ({ notes: {}, tags: {} })),
      getSelfHandle().catch(() => null),
      browser.storage.local.get(INTERACTION_MEMORY_KEY).catch((): Record<string, unknown> => ({})),
    ]);
    const noteIndex = buildAccountNoteIndex(notesStore);
    const interactions = new Map<string, InteractionSummary>();
    const selfHandle = normalizeStrictHandle(selfHandleRaw);
    const partitioned = rawMemory[INTERACTION_MEMORY_KEY];
    if (selfHandle && partitioned && typeof partitioned === 'object') {
      const bucket = (partitioned as Record<string, unknown>)[selfHandle];
      if (bucket && typeof bucket === 'object') {
        for (const item of Object.values(bucket as Record<string, unknown>)) {
          const summary = asInteractionSummary(item);
          if (summary && summary.handle !== selfHandle) {
            interactions.set(summary.handle, summary);
          }
        }
      }
    }
    if (noteIndex.list.length === 0 && interactions.size === 0) {
      return (_handle, verified) => (verified ? { tier: 'none', isBlueVerified: true } : undefined);
    }
    return (handle, verified) =>
      buildCrmReplyContext({
        handle,
        verified,
        noteIndex,
        interactions,
        now,
      });
  } catch {
    return () => undefined;
  }
}
