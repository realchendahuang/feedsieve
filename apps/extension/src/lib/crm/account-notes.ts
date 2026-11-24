/**
 * 本地私密账号备注（轻 CRM）核心存储与身份对账。
 *
 * 原则：
 * - 100% 只存 browser.storage.local，绝不进入社区上报、热榜、众包帖子库或 MAIN world；
 * - 主键优先绑定永久不变的 X 数字 ID（u:<xUserId>），暂缺时用 h:<handle>，
 *   待 xhr-ingest 观察到 rest_id 后自动升格，并在博主改名时沉淀 previousHandles；
 * - 跨多账号全局共享（「张三是谁」是用户本人的认知，切小号刷推同样需要认人）；
 * - 所有写入走 enqueueStorageWrite 互斥，跨标签页经 browser.storage.onChanged 实时同步。
 */
import type { UiLanguage } from '../platform/i18n';
import { enqueueStorageWrite } from '../platform/storage-mutex';
import { normalizeStrictHandle, sanitizeXUserId } from '../platform/xhr-bridge-guard';

export const ACCOUNT_NOTES_KEY = 'accountNotesV1';
export const ACCOUNT_NOTE_TAGS_KEY = 'accountNoteTagsV1';
export const ACCOUNT_NOTES_EXPORT_AT_KEY = 'accountNotesLastExportAtV1';

export const ACCOUNT_NOTES_BACKUP_FORMAT = 'feedsieve-account-notes';
export const ACCOUNT_NOTES_BACKUP_SCHEMA_VERSION = 1 as const;
export const MAX_ACCOUNT_NOTES_BACKUP_BYTES = 10 * 1024 * 1024;

export const NOTE_TAG_COLORS = ['slate', 'blue', 'teal', 'amber', 'plum', 'rose'] as const;
export type NoteTagColor = (typeof NOTE_TAG_COLORS)[number];

export const MAX_ALIAS_LEN = 24;
export const MAX_TAG_LABEL_LEN = 20;
export const MAX_TAGS_PER_NOTE = 8;
export const MAX_MET_FROM_LEN = 120;
export const MAX_MET_FROM_URL_LEN = 200;
export const MAX_NOTE_LEN = 1_000;
export const MAX_DISPLAY_NAME_LEN = 64;
export const MAX_PREVIOUS_HANDLES = 5;
/** 软删除墓碑保留 30 天（预留给未来 E2EE 同步做 Tombstone 合并），超时自动清理。 */
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1_000;
const TWIMG_URL_RE = /^https:\/\/pbs\.twimg\.com\/[\w./-]{1,300}$/;
const NOTE_ID_RE = /^(?:u:\d{1,20}|h:[a-z0-9_]{1,15})$/;
const TAG_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export interface AccountNoteTagDef {
  id: string;
  label: string;
  color: NoteTagColor;
  createdAt: number;
  updatedAt: number;
}

export interface AccountNote {
  /** 主键：有 xUserId 时为 `u:<xUserId>`，暂缺时为 `h:<handle>`。 */
  id: string;
  /** 最新小写 handle（不含 @）。 */
  handle: string;
  /** 检测到改名后保留的旧 handle（最近在前，最多 5 个）。 */
  previousHandles?: string[];
  /** X 永久数字用户 ID（rest_id）。 */
  xUserId?: string;
  /** 离线名片快照，用于全部备注检索列表。 */
  displayName?: string;
  avatarUrl?: string;
  /** 微信式短备注名（≤ 24 字）。 */
  alias?: string;
  /** 关联标签 ID 列表（≤ 8 个）。 */
  tagIds: string[];
  /** 认识/关注来源（≤ 120 字）。 */
  metFrom?: string;
  /** 认识来源 X 链接（仅允许 https://x.com/...）。 */
  metFromUrl?: string;
  /** 私密备注正文（≤ 1000 字）。 */
  note: string;
  createdAt: number;
  updatedAt: number;
  /** 软删除标记（本地列表过滤，预留给 E2EE 同步合并）。 */
  deletedAt?: number;
}

export interface AccountNotesStore {
  notes: Record<string, AccountNote>;
  tags: Record<string, AccountNoteTagDef>;
}

export interface AccountNoteIndex {
  byId: Map<string, AccountNote>;
  byUserId: Map<string, AccountNote>;
  byHandle: Map<string, AccountNote>;
  tagsById: Map<string, AccountNoteTagDef>;
  /** 全部未删除备注，按最近更新时间倒序。 */
  list: AccountNote[];
  /** 全部标签，按创建时间升序。 */
  tagList: AccountNoteTagDef[];
}

export interface AccountNoteUpsertInput {
  handle: string;
  xUserId?: string;
  displayName?: string;
  avatarUrl?: string;
  alias?: string;
  tagIds?: readonly string[];
  metFrom?: string;
  metFromUrl?: string;
  note?: string;
}

export interface AccountIdentityObservation {
  handle: string;
  xUserId?: string;
  displayName?: string;
  avatarUrl?: string;
}

export interface AccountNotesBackupDocument {
  format: typeof ACCOUNT_NOTES_BACKUP_FORMAT;
  schemaVersion: typeof ACCOUNT_NOTES_BACKUP_SCHEMA_VERSION;
  exportedAt: string;
  tags: AccountNoteTagDef[];
  notes: AccountNote[];
}

export type AccountNotesBackupParseError =
  | 'file_too_large'
  | 'invalid_json'
  | 'invalid_format'
  | 'unsupported_version'
  | 'invalid_payload';

export type AccountNotesBackupParseResult =
  | { ok: true; document: AccountNotesBackupDocument }
  | { ok: false; error: AccountNotesBackupParseError };

export type AccountNotesImportMode = 'merge' | 'replace';

export interface AccountNotesImportPreview {
  mode: AccountNotesImportMode;
  backupNoteCount: number;
  currentNoteCount: number;
  addedNotes: number;
  updatedNotes: number;
  unchangedNotes: number;
  removedNotes: number;
  backupTagCount: number;
  addedTags: number;
}

export interface AccountNotesImportPlan {
  preview: AccountNotesImportPreview;
  next: AccountNotesStore;
}

export function isNoteTagColor(value: unknown): value is NoteTagColor {
  return typeof value === 'string' && (NOTE_TAG_COLORS as readonly string[]).includes(value);
}

/** 清理控制字符（含 NUL）；正文允许保留换行。 */
export function cleanNoteText(value: unknown, max: number, allowNewline: boolean): string {
  if (typeof value !== 'string') return '';
  let text = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 0 || code === 127) continue;
    if (code < 32) {
      if (allowNewline && (code === 10 || code === 13)) text += '\n';
      else if (code === 9) text += ' ';
      continue;
    }
    text += value[i]!;
  }
  const normalized = allowNewline
    ? text.replace(/\n{3,}/g, '\n\n').trim()
    : text.replace(/\s+/g, ' ').trim();
  return normalized.slice(0, max);
}

/** 只接受 x.com / twitter.com 的合法页面链接，并归一化为 https://x.com/... */
export function sanitizeMetFromUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== 'https:') return undefined;
  const host = parsed.hostname.toLowerCase();
  if (
    host !== 'x.com' &&
    host !== 'www.x.com' &&
    host !== 'twitter.com' &&
    host !== 'www.twitter.com'
  ) {
    return undefined;
  }
  for (const tracking of ['s', 't', 'ref_src', 'ref_url']) {
    parsed.searchParams.delete(tracking);
  }
  const search = parsed.searchParams.toString();
  const clean = `https://x.com${parsed.pathname}${search ? `?${search}` : ''}`.slice(
    0,
    MAX_MET_FROM_URL_LEN,
  );
  return clean;
}

function sanitizeAvatarUrl(value: unknown): string | undefined {
  return typeof value === 'string' && TWIMG_URL_RE.test(value) ? value : undefined;
}

function sanitizeTimestamp(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback;
}

export function noteIdFor(handle: string, xUserId?: string): string {
  return xUserId ? `u:${xUserId}` : `h:${handle}`;
}

export function isNoteContentEmpty(input: {
  alias?: string;
  tagIds: readonly string[];
  metFrom?: string;
  metFromUrl?: string;
  note: string;
}): boolean {
  return (
    !input.alias && input.tagIds.length === 0 && !input.metFrom && !input.metFromUrl && !input.note
  );
}

export function normalizeAccountNoteTag(raw: unknown): AccountNoteTagDef | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== 'string' || !TAG_ID_RE.test(item.id)) return null;
  const label = cleanNoteText(item.label, MAX_TAG_LABEL_LEN, false);
  if (!label) return null;
  const color: NoteTagColor = isNoteTagColor(item.color) ? item.color : 'slate';
  const createdAt = sanitizeTimestamp(item.createdAt, 0);
  const updatedAt = Math.max(createdAt, sanitizeTimestamp(item.updatedAt, createdAt));
  return { id: item.id, label, color, createdAt, updatedAt };
}

function normalizePreviousHandles(raw: unknown, currentHandle: string): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  const seen = new Set<string>([currentHandle]);
  for (const item of raw) {
    const h = normalizeStrictHandle(item);
    if (!h || seen.has(h)) continue;
    seen.add(h);
    out.push(h);
    if (out.length >= MAX_PREVIOUS_HANDLES) break;
  }
  return out.length > 0 ? out : undefined;
}

function normalizeTagIds(raw: unknown, validTagIds?: ReadonlySet<string>): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string' || !TAG_ID_RE.test(item) || seen.has(item)) continue;
    if (validTagIds && !validTagIds.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= MAX_TAGS_PER_NOTE) break;
  }
  return out;
}

export function normalizeAccountNote(
  raw: unknown,
  validTagIds?: ReadonlySet<string>,
): AccountNote | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const handle = normalizeStrictHandle(item.handle);
  if (!handle) return null;
  const xUserId = sanitizeXUserId(item.xUserId);
  const expectedId = noteIdFor(handle, xUserId);
  const id = typeof item.id === 'string' && NOTE_ID_RE.test(item.id) ? expectedId : expectedId;
  const previousHandles = normalizePreviousHandles(item.previousHandles, handle);
  const displayName = cleanNoteText(item.displayName, MAX_DISPLAY_NAME_LEN, false) || undefined;
  const avatarUrl = sanitizeAvatarUrl(item.avatarUrl);
  const alias = cleanNoteText(item.alias, MAX_ALIAS_LEN, false) || undefined;
  const tagIds = normalizeTagIds(item.tagIds, validTagIds);
  const metFrom = cleanNoteText(item.metFrom, MAX_MET_FROM_LEN, false) || undefined;
  const metFromUrl = sanitizeMetFromUrl(item.metFromUrl);
  const note = cleanNoteText(item.note, MAX_NOTE_LEN, true);
  const createdAt = sanitizeTimestamp(item.createdAt, 0);
  const updatedAt = Math.max(createdAt, sanitizeTimestamp(item.updatedAt, createdAt));
  const deletedAt =
    typeof item.deletedAt === 'number' && Number.isFinite(item.deletedAt) && item.deletedAt > 0
      ? Math.floor(item.deletedAt)
      : undefined;

  return {
    id,
    handle,
    ...(previousHandles ? { previousHandles } : {}),
    ...(xUserId ? { xUserId } : {}),
    ...(displayName ? { displayName } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(alias ? { alias } : {}),
    tagIds,
    ...(metFrom ? { metFrom } : {}),
    ...(metFromUrl ? { metFromUrl } : {}),
    note,
    createdAt,
    updatedAt,
    ...(deletedAt !== undefined ? { deletedAt } : {}),
  };
}

export function normalizeAccountNotesStore(rawNotes: unknown, rawTags: unknown): AccountNotesStore {
  const tags: Record<string, AccountNoteTagDef> = {};
  if (rawTags && typeof rawTags === 'object') {
    for (const item of Object.values(rawTags as Record<string, unknown>)) {
      const normalized = normalizeAccountNoteTag(item);
      if (normalized) tags[normalized.id] = normalized;
    }
  }
  const validTagIds = new Set(Object.keys(tags));
  const notes: Record<string, AccountNote> = {};
  if (rawNotes && typeof rawNotes === 'object') {
    for (const item of Object.values(rawNotes as Record<string, unknown>)) {
      const normalized = normalizeAccountNote(item, validTagIds);
      if (!normalized) continue;
      const existing = notes[normalized.id];
      if (!existing || normalized.updatedAt >= existing.updatedAt) {
        notes[normalized.id] = normalized;
      }
    }
  }
  return { notes, tags };
}

export function buildAccountNoteIndex(store: AccountNotesStore): AccountNoteIndex {
  const byId = new Map<string, AccountNote>();
  const byUserId = new Map<string, AccountNote>();
  const byHandle = new Map<string, AccountNote>();
  const tagsById = new Map<string, AccountNoteTagDef>();

  for (const tag of Object.values(store.tags)) {
    tagsById.set(tag.id, tag);
  }
  const list: AccountNote[] = [];
  for (const note of Object.values(store.notes)) {
    if (note.deletedAt !== undefined) continue;
    byId.set(note.id, note);
    if (note.xUserId) byUserId.set(note.xUserId, note);
    // 同一 handle 存在多条时，优先保留带 xUserId 或更新的条目
    const prev = byHandle.get(note.handle);
    if (
      !prev ||
      (note.xUserId && !prev.xUserId) ||
      (Boolean(note.xUserId) === Boolean(prev.xUserId) && note.updatedAt >= prev.updatedAt)
    ) {
      byHandle.set(note.handle, note);
    }
    list.push(note);
  }
  list.sort((a, b) => b.updatedAt - a.updatedAt || a.handle.localeCompare(b.handle));
  const tagList = [...tagsById.values()].toSorted(
    (a, b) => a.createdAt - b.createdAt || a.label.localeCompare(b.label),
  );
  return { byId, byUserId, byHandle, tagsById, list, tagList };
}

/** 查找某账号的私密备注：优先按永久 xUserId 命中，其次按当前 handle。 */
export function findAccountNote(
  index: AccountNoteIndex,
  handle: string | null | undefined,
  xUserId?: string | null,
): AccountNote | null {
  const uid = sanitizeXUserId(xUserId);
  if (uid) {
    const byUid = index.byUserId.get(uid);
    if (byUid) return byUid;
  }
  const h = normalizeStrictHandle(handle);
  if (!h) return null;
  return index.byHandle.get(h) ?? null;
}

/** 检索备注：同时匹配 handle、曾用名、备注名、昵称、认识来源、正文与标签名。 */
export function filterAccountNotes(
  index: AccountNoteIndex,
  query: string,
  tagId?: string | null,
): AccountNote[] {
  const q = query.trim().toLowerCase().replace(/^@+/, '');
  return index.list.filter((note) => {
    if (tagId && !note.tagIds.includes(tagId)) return false;
    if (!q) return true;
    if (note.handle.includes(q)) return true;
    if (note.previousHandles?.some((old) => old.includes(q))) return true;
    if (note.alias?.toLowerCase().includes(q)) return true;
    if (note.displayName?.toLowerCase().includes(q)) return true;
    if (note.metFrom?.toLowerCase().includes(q)) return true;
    if (note.note.toLowerCase().includes(q)) return true;
    for (const id of note.tagIds) {
      if (index.tagsById.get(id)?.label.toLowerCase().includes(q)) return true;
    }
    return false;
  });
}

/** 合并两条属于同一人的备注（如 h:<handle> 升格为 u:<xUserId> 时发现两边都有记录）。 */
function mergeTwoNotes(primary: AccountNote, secondary: AccountNote, now: number): AccountNote {
  const newer = primary.updatedAt >= secondary.updatedAt ? primary : secondary;
  const older = newer === primary ? secondary : primary;
  const handle = newer.handle;
  const xUserId = primary.xUserId ?? secondary.xUserId;
  const previousHandles = normalizePreviousHandles(
    [...(newer.previousHandles ?? []), older.handle, ...(older.previousHandles ?? [])],
    handle,
  );
  const tagIds = normalizeTagIds([...newer.tagIds, ...older.tagIds]);
  const noteParts = [newer.note, older.note].filter(Boolean);
  let mergedNote = newer.note;
  if (
    noteParts.length === 2 &&
    !newer.note.includes(older.note) &&
    !older.note.includes(newer.note)
  ) {
    mergedNote = `${newer.note}\n${older.note}`.slice(0, MAX_NOTE_LEN);
  } else if (!mergedNote && older.note) {
    mergedNote = older.note;
  }
  const alias = newer.alias ?? older.alias;
  const metFrom = newer.metFrom ?? older.metFrom;
  const metFromUrl = newer.metFromUrl ?? older.metFromUrl;
  const displayName = newer.displayName ?? older.displayName;
  const avatarUrl = newer.avatarUrl ?? older.avatarUrl;
  return {
    id: noteIdFor(handle, xUserId),
    handle,
    ...(previousHandles ? { previousHandles } : {}),
    ...(xUserId ? { xUserId } : {}),
    ...(displayName ? { displayName } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(alias ? { alias } : {}),
    tagIds,
    ...(metFrom ? { metFrom } : {}),
    ...(metFromUrl ? { metFromUrl } : {}),
    note: mergedNote,
    createdAt: Math.min(primary.createdAt || now, secondary.createdAt || now),
    updatedAt: Math.max(primary.updatedAt, secondary.updatedAt, now),
  };
}

function pruneExpiredTombstones(notes: Record<string, AccountNote>, now: number): void {
  for (const [id, note] of Object.entries(notes)) {
    if (note.deletedAt !== undefined && now - note.deletedAt > TOMBSTONE_TTL_MS) {
      delete notes[id];
    }
  }
}

export async function getAccountNotesStore(): Promise<AccountNotesStore> {
  try {
    const stored = await browser.storage.local.get([ACCOUNT_NOTES_KEY, ACCOUNT_NOTE_TAGS_KEY]);
    return normalizeAccountNotesStore(stored[ACCOUNT_NOTES_KEY], stored[ACCOUNT_NOTE_TAGS_KEY]);
  } catch {
    return { notes: {}, tags: {} };
  }
}

export async function getAccountNotesLastExportAt(): Promise<number | null> {
  try {
    const stored = await browser.storage.local.get(ACCOUNT_NOTES_EXPORT_AT_KEY);
    const value = stored[ACCOUNT_NOTES_EXPORT_AT_KEY];
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export async function markAccountNotesExported(at: number = Date.now()): Promise<void> {
  await browser.storage.local.set({ [ACCOUNT_NOTES_EXPORT_AT_KEY]: Math.floor(at) });
}

export async function upsertAccountNote(
  input: AccountNoteUpsertInput,
  now: () => number = Date.now,
): Promise<AccountNote | null> {
  const handle = normalizeStrictHandle(input.handle);
  if (!handle) return null;
  const xUserId = sanitizeXUserId(input.xUserId);

  return enqueueStorageWrite(async () => {
    const store = await getAccountNotesStore();
    const at = now();
    pruneExpiredTombstones(store.notes, at);
    const validTagIds = new Set(Object.keys(store.tags));

    // 查找已有条目：优先 xUserId，再查 handle
    let existing: AccountNote | undefined;
    const byUidKey = xUserId ? `u:${xUserId}` : undefined;
    const byHandleKey = `h:${handle}`;
    if (byUidKey && store.notes[byUidKey]) {
      existing = store.notes[byUidKey];
    } else if (store.notes[byHandleKey]) {
      existing = store.notes[byHandleKey];
    } else {
      existing = Object.values(store.notes).find(
        (item) =>
          item.deletedAt === undefined &&
          ((xUserId && item.xUserId === xUserId) || item.handle === handle),
      );
    }

    const resolvedUid = xUserId ?? existing?.xUserId;
    const targetId = noteIdFor(handle, resolvedUid);
    const alias =
      input.alias !== undefined
        ? cleanNoteText(input.alias, MAX_ALIAS_LEN, false) || undefined
        : existing?.alias;
    const tagIds =
      input.tagIds !== undefined
        ? normalizeTagIds(input.tagIds, validTagIds)
        : normalizeTagIds(existing?.tagIds ?? [], validTagIds);
    const metFrom =
      input.metFrom !== undefined
        ? cleanNoteText(input.metFrom, MAX_MET_FROM_LEN, false) || undefined
        : existing?.metFrom;
    const metFromUrl =
      input.metFromUrl !== undefined ? sanitizeMetFromUrl(input.metFromUrl) : existing?.metFromUrl;
    const note =
      input.note !== undefined
        ? cleanNoteText(input.note, MAX_NOTE_LEN, true)
        : (existing?.note ?? '');
    const displayName =
      cleanNoteText(input.displayName, MAX_DISPLAY_NAME_LEN, false) || existing?.displayName;
    const avatarUrl = sanitizeAvatarUrl(input.avatarUrl) ?? existing?.avatarUrl;

    if (isNoteContentEmpty({ alias, tagIds, metFrom, metFromUrl, note })) {
      if (existing) {
        if (existing.id !== targetId) delete store.notes[existing.id];
        store.notes[targetId] = {
          ...existing,
          id: targetId,
          handle,
          ...(resolvedUid ? { xUserId: resolvedUid } : {}),
          alias: undefined,
          tagIds: [],
          metFrom: undefined,
          metFromUrl: undefined,
          note: '',
          updatedAt: at,
          deletedAt: at,
        };
        await browser.storage.local.set({ [ACCOUNT_NOTES_KEY]: store.notes });
      }
      return null;
    }

    const previousHandles =
      existing && existing.handle !== handle
        ? normalizePreviousHandles([existing.handle, ...(existing.previousHandles ?? [])], handle)
        : existing?.previousHandles;

    const record: AccountNote = {
      id: targetId,
      handle,
      ...(previousHandles ? { previousHandles } : {}),
      ...(resolvedUid ? { xUserId: resolvedUid } : {}),
      ...(displayName ? { displayName } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
      ...(alias ? { alias } : {}),
      tagIds,
      ...(metFrom ? { metFrom } : {}),
      ...(metFromUrl ? { metFromUrl } : {}),
      note,
      createdAt:
        existing && existing.deletedAt === undefined && existing.createdAt > 0
          ? existing.createdAt
          : at,
      updatedAt: at,
    };

    if (existing && existing.id !== targetId) {
      delete store.notes[existing.id];
    }
    if (byHandleKey !== targetId && store.notes[byHandleKey]) {
      delete store.notes[byHandleKey];
    }
    store.notes[targetId] = record;
    await browser.storage.local.set({ [ACCOUNT_NOTES_KEY]: store.notes });
    return record;
  });
}

export async function deleteAccountNote(
  handleOrId: string,
  now: () => number = Date.now,
): Promise<boolean> {
  return enqueueStorageWrite(async () => {
    const store = await getAccountNotesStore();
    const at = now();
    pruneExpiredTombstones(store.notes, at);
    let target: AccountNote | undefined = store.notes[handleOrId];
    if (!target) {
      const normalized = normalizeStrictHandle(handleOrId);
      if (normalized) {
        target = Object.values(store.notes).find(
          (item) => item.deletedAt === undefined && item.handle === normalized,
        );
      }
    }
    if (!target || target.deletedAt !== undefined) return false;
    store.notes[target.id] = {
      id: target.id,
      handle: target.handle,
      ...(target.xUserId ? { xUserId: target.xUserId } : {}),
      tagIds: [],
      note: '',
      createdAt: target.createdAt,
      updatedAt: at,
      deletedAt: at,
    };
    await browser.storage.local.set({ [ACCOUNT_NOTES_KEY]: store.notes });
    return true;
  });
}

function makeTagId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tag_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `tag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function upsertAccountNoteTag(
  input: { id?: string; label: string; color: NoteTagColor },
  now: () => number = Date.now,
): Promise<AccountNoteTagDef | null> {
  const label = cleanNoteText(input.label, MAX_TAG_LABEL_LEN, false);
  if (!label) return null;
  const color: NoteTagColor = isNoteTagColor(input.color) ? input.color : 'slate';

  return enqueueStorageWrite(async () => {
    const store = await getAccountNotesStore();
    const at = now();
    const lowerLabel = label.toLowerCase();
    const existingById = input.id && TAG_ID_RE.test(input.id) ? store.tags[input.id] : undefined;
    const existingByLabel = Object.values(store.tags).find(
      (tag) => tag.label.toLowerCase() === lowerLabel,
    );
    const target = existingById ?? existingByLabel;
    const tag: AccountNoteTagDef = {
      id: target?.id ?? makeTagId(),
      label,
      color,
      createdAt: target?.createdAt ?? at,
      updatedAt: at,
    };
    store.tags[tag.id] = tag;
    await browser.storage.local.set({ [ACCOUNT_NOTE_TAGS_KEY]: store.tags });
    return tag;
  });
}

export async function deleteAccountNoteTag(
  tagId: string,
  now: () => number = Date.now,
): Promise<boolean> {
  if (!TAG_ID_RE.test(tagId)) return false;
  return enqueueStorageWrite(async () => {
    const store = await getAccountNotesStore();
    if (!store.tags[tagId]) return false;
    const at = now();
    delete store.tags[tagId];
    let notesChanged = false;
    for (const note of Object.values(store.notes)) {
      if (!note.tagIds.includes(tagId)) continue;
      note.tagIds = note.tagIds.filter((id) => id !== tagId);
      note.updatedAt = at;
      notesChanged = true;
    }
    const items: Record<string, unknown> = { [ACCOUNT_NOTE_TAGS_KEY]: store.tags };
    if (notesChanged) items[ACCOUNT_NOTES_KEY] = store.notes;
    await browser.storage.local.set(items);
    return true;
  });
}

export async function clearAllAccountNotes(): Promise<void> {
  return enqueueStorageWrite(async () => {
    await browser.storage.local.remove([
      ACCOUNT_NOTES_KEY,
      ACCOUNT_NOTE_TAGS_KEY,
      ACCOUNT_NOTES_EXPORT_AT_KEY,
    ]);
  });
}

/**
 * 与 xhr-ingest 被动观测对账：
 * - 当传入 currentIndex 时，99.9% 无变更的普通浏览在内存中 O(1) 剪枝直接返回 false（零写盘）；
 * - 命中改名（xUserId 同、handle 变）时自动更新 handle 并沉淀 previousHandles；
 * - 命中首次拿到 xUserId 的 h:<handle> 条目时自动原地升格为 u:<xUserId>；
 * - 顺带补齐空的 displayName / avatarUrl，便于「全部备注」离线展示。
 */
export async function reconcileAccountNoteIdentities(
  entries: ReadonlyArray<AccountIdentityObservation>,
  currentIndex?: AccountNoteIndex,
  now: () => number = Date.now,
): Promise<boolean> {
  if (entries.length === 0) return false;
  const cleaned: Array<{
    handle: string;
    xUserId?: string;
    displayName?: string;
    avatarUrl?: string;
  }> = [];
  for (const item of entries) {
    const handle = normalizeStrictHandle(item.handle);
    if (!handle) continue;
    const xUserId = sanitizeXUserId(item.xUserId);
    const displayName = cleanNoteText(item.displayName, MAX_DISPLAY_NAME_LEN, false) || undefined;
    const avatarUrl = sanitizeAvatarUrl(item.avatarUrl);
    if (!xUserId && !displayName && !avatarUrl) continue;
    cleaned.push({ handle, xUserId, displayName, avatarUrl });
  }
  if (cleaned.length === 0) return false;

  if (currentIndex) {
    const needsWork = cleaned.some((entry) => {
      const byUid = entry.xUserId ? currentIndex.byUserId.get(entry.xUserId) : undefined;
      if (byUid) {
        if (byUid.handle !== entry.handle) return true;
        if (entry.displayName && byUid.displayName !== entry.displayName) return true;
        if (entry.avatarUrl && byUid.avatarUrl !== entry.avatarUrl) return true;
        return false;
      }
      const byH = currentIndex.byHandle.get(entry.handle);
      if (!byH) return false;
      if (entry.xUserId && !byH.xUserId) return true;
      if (entry.displayName && byH.displayName !== entry.displayName) return true;
      if (entry.avatarUrl && byH.avatarUrl !== entry.avatarUrl) return true;
      return false;
    });
    if (!needsWork) return false;
  }

  return enqueueStorageWrite(async () => {
    const store = await getAccountNotesStore();
    const index = buildAccountNoteIndex(store);
    const at = now();
    let changed = false;

    for (const entry of cleaned) {
      const byUid = entry.xUserId ? index.byUserId.get(entry.xUserId) : undefined;
      if (byUid) {
        const live = store.notes[byUid.id];
        if (!live || live.deletedAt !== undefined) continue;
        let recordChanged = false;
        if (live.handle !== entry.handle) {
          live.previousHandles = normalizePreviousHandles(
            [live.handle, ...(live.previousHandles ?? [])],
            entry.handle,
          );
          live.handle = entry.handle;
          live.updatedAt = at;
          recordChanged = true;
        }
        if (entry.displayName && live.displayName !== entry.displayName) {
          live.displayName = entry.displayName;
          recordChanged = true;
        }
        if (entry.avatarUrl && live.avatarUrl !== entry.avatarUrl) {
          live.avatarUrl = entry.avatarUrl;
          recordChanged = true;
        }
        if (recordChanged) changed = true;
        continue;
      }

      const byH = index.byHandle.get(entry.handle);
      if (!byH) continue;
      const live = store.notes[byH.id];
      if (!live || live.deletedAt !== undefined) continue;

      if (entry.xUserId && !live.xUserId) {
        const nextId = `u:${entry.xUserId}`;
        delete store.notes[live.id];
        const upgraded: AccountNote = {
          ...live,
          id: nextId,
          xUserId: entry.xUserId,
          ...(entry.displayName ? { displayName: entry.displayName } : {}),
          ...(entry.avatarUrl ? { avatarUrl: entry.avatarUrl } : {}),
        };
        const collision = store.notes[nextId];
        const saved =
          collision && collision.deletedAt === undefined
            ? mergeTwoNotes(upgraded, collision, at)
            : upgraded;
        store.notes[nextId] = saved;
        index.byUserId.set(entry.xUserId, saved);
        index.byHandle.set(entry.handle, saved);
        changed = true;
      } else {
        let recordChanged = false;
        if (entry.displayName && live.displayName !== entry.displayName) {
          live.displayName = entry.displayName;
          recordChanged = true;
        }
        if (entry.avatarUrl && live.avatarUrl !== entry.avatarUrl) {
          live.avatarUrl = entry.avatarUrl;
          recordChanged = true;
        }
        if (recordChanged) changed = true;
      }
    }

    if (!changed) return false;
    await browser.storage.local.set({ [ACCOUNT_NOTES_KEY]: store.notes });
    return true;
  });
}

export function subscribeAccountNotes(onChange: (store: AccountNotesStore) => void): () => void {
  const listener = (changes: Record<string, unknown>, areaName: string): void => {
    if (areaName !== 'local') return;
    if (!changes[ACCOUNT_NOTES_KEY] && !changes[ACCOUNT_NOTE_TAGS_KEY]) return;
    void getAccountNotesStore().then(onChange);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

// ---------- 导入导出（JSON / CSV / Markdown，独立于 personal-config） ----------

export function createAccountNotesBackupDocument(
  store: AccountNotesStore,
  exportedAt: string = new Date().toISOString(),
): AccountNotesBackupDocument {
  const index = buildAccountNoteIndex(store);
  return {
    format: ACCOUNT_NOTES_BACKUP_FORMAT,
    schemaVersion: ACCOUNT_NOTES_BACKUP_SCHEMA_VERSION,
    exportedAt,
    tags: index.tagList,
    notes: index.list,
  };
}

export function exportAccountNotesJson(store: AccountNotesStore, exportedAt?: string): string {
  return `${JSON.stringify(createAccountNotesBackupDocument(store, exportedAt), null, 2)}\n`;
}

function csvCell(value: string | number | undefined | null): string {
  if (value === undefined || value === null) return '';
  const text = String(value);
  // 防 CSV 公式注入（= + - @ \t \r）
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function exportAccountNotesCsv(store: AccountNotesStore): string {
  const index = buildAccountNoteIndex(store);
  const header = [
    'handle',
    'alias',
    'x_user_id',
    'previous_handles',
    'display_name',
    'tags',
    'met_from',
    'met_from_url',
    'note',
    'created_at',
    'updated_at',
  ];
  const rows = index.list.map((note) =>
    [
      note.handle,
      note.alias ?? '',
      note.xUserId ?? '',
      (note.previousHandles ?? []).join(' '),
      note.displayName ?? '',
      note.tagIds
        .map((id) => index.tagsById.get(id)?.label)
        .filter((label): label is string => Boolean(label))
        .join(' | '),
      note.metFrom ?? '',
      note.metFromUrl ?? '',
      note.note,
      note.createdAt ? new Date(note.createdAt).toISOString() : '',
      note.updatedAt ? new Date(note.updatedAt).toISOString() : '',
    ]
      .map(csvCell)
      .join(','),
  );
  return `\uFEFF${[header.join(','), ...rows].join('\r\n')}\r\n`;
}

export function exportAccountNotesMarkdown(
  store: AccountNotesStore,
  language: UiLanguage = 'zh',
): string {
  const index = buildAccountNoteIndex(store);
  const zh = language === 'zh';
  const lines: string[] = [
    zh ? '# FeedSieve 账号备注（本地导出）' : '# FeedSieve Account Notes (Local Export)',
    '',
    zh
      ? `> 共 ${index.list.length} 个账号 · 导出时间 ${new Date().toISOString().slice(0, 10)}`
      : `> ${index.list.length} accounts · exported ${new Date().toISOString().slice(0, 10)}`,
    '',
  ];

  for (const note of index.list) {
    const title = note.alias
      ? `${note.alias} (@${note.handle})`
      : note.displayName
        ? `${note.displayName} (@${note.handle})`
        : `@${note.handle}`;
    lines.push(`## ${title}`);
    lines.push(`- X: https://x.com/${note.handle}`);
    if (note.previousHandles?.length) {
      lines.push(
        `- ${zh ? '曾用名' : 'Previous'}: ${note.previousHandles.map((h) => `@${h}`).join(', ')}`,
      );
    }
    const tagLabels = note.tagIds
      .map((id) => index.tagsById.get(id)?.label)
      .filter((label): label is string => Boolean(label));
    if (tagLabels.length > 0) {
      lines.push(
        `- ${zh ? '标签' : 'Tags'}: ${tagLabels.map((l) => `#${l.replace(/\s+/g, '_')}`).join(' ')}`,
      );
    }
    if (note.metFrom || note.metFromUrl) {
      const source = [note.metFrom, note.metFromUrl].filter(Boolean).join(' · ');
      lines.push(`- ${zh ? '认识来源' : 'Met from'}: ${source}`);
    }
    if (note.note) {
      lines.push('', note.note);
    }
    lines.push('');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

export function parseAccountNotesBackup(text: string): AccountNotesBackupParseResult {
  if (new TextEncoder().encode(text).byteLength > MAX_ACCOUNT_NOTES_BACKUP_BYTES) {
    return { ok: false, error: 'file_too_large' };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'invalid_json' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'invalid_format' };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.format !== ACCOUNT_NOTES_BACKUP_FORMAT) {
    return { ok: false, error: 'invalid_format' };
  }
  if (obj.schemaVersion !== ACCOUNT_NOTES_BACKUP_SCHEMA_VERSION) {
    return { ok: false, error: 'unsupported_version' };
  }
  if (typeof obj.exportedAt !== 'string' || !Array.isArray(obj.tags) || !Array.isArray(obj.notes)) {
    return { ok: false, error: 'invalid_payload' };
  }
  const tags: AccountNoteTagDef[] = [];
  const validTagIds = new Set<string>();
  for (const rawTag of obj.tags) {
    const tag = normalizeAccountNoteTag(rawTag);
    if (!tag || validTagIds.has(tag.id)) continue;
    validTagIds.add(tag.id);
    tags.push(tag);
  }
  const notes: AccountNote[] = [];
  const seenIds = new Set<string>();
  for (const rawNote of obj.notes) {
    const note = normalizeAccountNote(rawNote, validTagIds);
    if (!note || note.deletedAt !== undefined || seenIds.has(note.id)) continue;
    seenIds.add(note.id);
    notes.push(note);
  }
  return {
    ok: true,
    document: {
      format: ACCOUNT_NOTES_BACKUP_FORMAT,
      schemaVersion: ACCOUNT_NOTES_BACKUP_SCHEMA_VERSION,
      exportedAt: obj.exportedAt,
      tags,
      notes,
    },
  };
}

export function prepareAccountNotesImport(
  document: AccountNotesBackupDocument,
  current: AccountNotesStore,
  mode: AccountNotesImportMode,
  now: () => number = Date.now,
): AccountNotesImportPlan {
  const currentIndex = buildAccountNoteIndex(current);
  const at = now();

  if (mode === 'replace') {
    const nextTags: Record<string, AccountNoteTagDef> = {};
    for (const tag of document.tags) nextTags[tag.id] = tag;
    const nextNotes: Record<string, AccountNote> = {};
    for (const note of document.notes) nextNotes[note.id] = note;
    let unchanged = 0;
    let updated = 0;
    let added = 0;
    const importedIds = new Set<string>();
    for (const incoming of document.notes) {
      const existing = findAccountNote(currentIndex, incoming.handle, incoming.xUserId);
      if (!existing) {
        added += 1;
      } else {
        importedIds.add(existing.id);
        if (JSON.stringify(existing) === JSON.stringify(incoming)) unchanged += 1;
        else updated += 1;
      }
    }
    const removed = currentIndex.list.filter((n) => !importedIds.has(n.id)).length;
    const existingTagLabels = new Set(currentIndex.tagList.map((t) => t.label.toLowerCase()));
    const addedTags = document.tags.filter(
      (t) => !existingTagLabels.has(t.label.toLowerCase()),
    ).length;
    return {
      preview: {
        mode,
        backupNoteCount: document.notes.length,
        currentNoteCount: currentIndex.list.length,
        addedNotes: added,
        updatedNotes: updated,
        unchangedNotes: unchanged,
        removedNotes: removed,
        backupTagCount: document.tags.length,
        addedTags,
      },
      next: { notes: nextNotes, tags: nextTags },
    };
  }

  // merge 模式：标签按 label 去重映射，备注按 xUserId / handle 对齐后以较新 updatedAt 胜出且标签取并集
  const nextTags: Record<string, AccountNoteTagDef> = { ...current.tags };
  const labelToTagId = new Map<string, string>();
  for (const tag of Object.values(nextTags)) {
    labelToTagId.set(tag.label.toLowerCase(), tag.id);
  }
  const tagRemap = new Map<string, string>();
  let addedTags = 0;
  for (const incomingTag of document.tags) {
    const lower = incomingTag.label.toLowerCase();
    const mapped = labelToTagId.get(lower);
    if (mapped) {
      tagRemap.set(incomingTag.id, mapped);
    } else {
      const id = nextTags[incomingTag.id] ? makeTagId() : incomingTag.id;
      nextTags[id] = { ...incomingTag, id };
      labelToTagId.set(lower, id);
      tagRemap.set(incomingTag.id, id);
      addedTags += 1;
    }
  }

  const nextNotes: Record<string, AccountNote> = {};
  for (const note of currentIndex.list) nextNotes[note.id] = { ...note };
  const nextIndex = buildAccountNoteIndex({ notes: nextNotes, tags: nextTags });

  let addedNotes = 0;
  let updatedNotes = 0;
  let unchangedNotes = 0;

  for (const rawIncoming of document.notes) {
    const remappedTagIds = normalizeTagIds(
      rawIncoming.tagIds.map((id) => tagRemap.get(id) ?? id),
      new Set(Object.keys(nextTags)),
    );
    const incoming: AccountNote = { ...rawIncoming, tagIds: remappedTagIds };
    const existing = findAccountNote(nextIndex, incoming.handle, incoming.xUserId);
    if (!existing) {
      nextNotes[incoming.id] = incoming;
      addedNotes += 1;
      continue;
    }
    const merged = mergeTwoNotes(existing, incoming, at);
    if (
      merged.id === existing.id &&
      merged.handle === existing.handle &&
      merged.alias === existing.alias &&
      merged.note === existing.note &&
      merged.metFrom === existing.metFrom &&
      merged.metFromUrl === existing.metFromUrl &&
      merged.tagIds.join(',') === existing.tagIds.join(',')
    ) {
      unchangedNotes += 1;
    } else {
      if (existing.id !== merged.id) delete nextNotes[existing.id];
      nextNotes[merged.id] = merged;
      updatedNotes += 1;
    }
  }

  return {
    preview: {
      mode,
      backupNoteCount: document.notes.length,
      currentNoteCount: currentIndex.list.length,
      addedNotes,
      updatedNotes,
      unchangedNotes,
      removedNotes: 0,
      backupTagCount: document.tags.length,
      addedTags,
    },
    next: { notes: nextNotes, tags: nextTags },
  };
}

export async function applyAccountNotesImport(next: AccountNotesStore): Promise<AccountNotesStore> {
  return enqueueStorageWrite(async () => {
    const normalized = normalizeAccountNotesStore(next.notes, next.tags);
    await browser.storage.local.set({
      [ACCOUNT_NOTES_KEY]: normalized.notes,
      [ACCOUNT_NOTE_TAGS_KEY]: normalized.tags,
    });
    return normalized;
  });
}
