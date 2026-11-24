import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACCOUNT_NOTE_TAGS_KEY,
  ACCOUNT_NOTES_KEY,
  applyAccountNotesImport,
  buildAccountNoteIndex,
  deleteAccountNote,
  exportAccountNotesCsv,
  exportAccountNotesJson,
  exportAccountNotesMarkdown,
  filterAccountNotes,
  findAccountNote,
  getAccountNotesStore,
  MAX_ALIAS_LEN,
  MAX_ACCOUNT_NOTES_BACKUP_BYTES,
  parseAccountNotesBackup,
  prepareAccountNotesImport,
  reconcileAccountNoteIdentities,
  sanitizeMetFromUrl,
  upsertAccountNote,
  upsertAccountNoteTag,
} from './account-notes';

describe('account-notes local private CRM storage', () => {
  let stored: Record<string, unknown>;

  beforeEach(() => {
    stored = {};
    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async (keys: string | string[]) => {
            const list = Array.isArray(keys) ? keys : [keys];
            return Object.fromEntries(list.map((k) => [k, stored[k]]));
          }),
          set: vi.fn(async (items: Record<string, unknown>) => {
            Object.assign(stored, items);
          }),
        },
        onChanged: {
          addListener: vi.fn(),
          removeListener: vi.fn(),
        },
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sanitizes metFromUrl strictly to https://x.com paths', () => {
    expect(sanitizeMetFromUrl('https://x.com/alice/status/123?s=20')).toBe(
      'https://x.com/alice/status/123',
    );
    expect(sanitizeMetFromUrl('https://twitter.com/alice/status/456')).toBe(
      'https://x.com/alice/status/456',
    );
    expect(sanitizeMetFromUrl('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeMetFromUrl('https://evil.example/alice')).toBeUndefined();
  });

  it('creates, updates, searches, and soft-deletes notes and tags with mutex concurrency', async () => {
    const tag = await upsertAccountNoteTag({ label: '独立开发', color: 'teal' });
    expect(tag).not.toBeNull();

    const [a, b] = await Promise.all([
      upsertAccountNote({
        handle: '@Alice',
        xUserId: '1001',
        alias: 'A'.repeat(MAX_ALIAS_LEN + 10),
        tagIds: [tag!.id],
        metFrom: '在播客评论区认识',
        metFromUrl: 'https://x.com/alice/status/999',
        note: '做\u0000独立开发，出海工具',
      }),
      upsertAccountNote({
        handle: 'bob',
        alias: '老张',
        note: 'Rust 工程师',
      }),
    ]);

    expect(a?.id).toBe('u:1001');
    expect(a?.alias).toHaveLength(MAX_ALIAS_LEN);
    expect(a?.note).toBe('做独立开发，出海工具');
    expect(b?.id).toBe('h:bob');

    const store = await getAccountNotesStore();
    const index = buildAccountNoteIndex(store);
    expect(index.list).toHaveLength(2);
    expect(findAccountNote(index, 'alice')?.id).toBe('u:1001');
    expect(findAccountNote(index, 'anything', '1001')?.handle).toBe('alice');

    expect(filterAccountNotes(index, '独立开发').map((n) => n.handle)).toEqual(['alice']);
    expect(filterAccountNotes(index, '播客').map((n) => n.handle)).toEqual(['alice']);
    expect(filterAccountNotes(index, '', tag!.id).map((n) => n.handle)).toEqual(['alice']);

    expect(await deleteAccountNote('h:bob')).toBe(true);
    const afterDelete = buildAccountNoteIndex(await getAccountNotesStore());
    expect(afterDelete.list.map((n) => n.handle)).toEqual(['alice']);
    expect(
      (stored[ACCOUNT_NOTES_KEY] as Record<string, { deletedAt?: number }>)['h:bob']?.deletedAt,
    ).toBeTypeOf('number');
  });

  it('upgrades h:<handle> to u:<xUserId> and tracks previousHandles on rename without redundant writes', async () => {
    await upsertAccountNote({
      handle: 'old_name',
      alias: '老朋友',
      note: '合作过',
    });

    const beforeIndex = buildAccountNoteIndex(await getAccountNotesStore());
    expect(beforeIndex.byHandle.get('old_name')?.id).toBe('h:old_name');

    // 首次观察到 rest_id：自动升格为 u:42
    const upgraded = await reconcileAccountNoteIdentities(
      [{ handle: 'old_name', xUserId: '42', displayName: 'Old Name' }],
      beforeIndex,
    );
    expect(upgraded).toBe(true);
    const midIndex = buildAccountNoteIndex(await getAccountNotesStore());
    expect(midIndex.byUserId.get('42')?.id).toBe('u:42');
    expect(midIndex.byId.has('h:old_name')).toBe(false);

    // 相同信息再次到达：快速跳过，零写盘
    const setSpy = browser.storage.local.set as ReturnType<typeof vi.fn>;
    const callsBefore = setSpy.mock.calls.length;
    const noop = await reconcileAccountNoteIdentities(
      [{ handle: 'old_name', xUserId: '42', displayName: 'Old Name' }],
      midIndex,
    );
    expect(noop).toBe(false);
    expect(setSpy.mock.calls.length).toBe(callsBefore);

    // 博主改名为 new_name：原备注自动跟过去并记录 previousHandles
    const renamed = await reconcileAccountNoteIdentities(
      [{ handle: 'new_name', xUserId: '42', displayName: 'New Name' }],
      midIndex,
    );
    expect(renamed).toBe(true);
    const afterIndex = buildAccountNoteIndex(await getAccountNotesStore());
    const note = findAccountNote(afterIndex, 'new_name', '42');
    expect(note?.alias).toBe('老朋友');
    expect(note?.previousHandles).toEqual(['old_name']);
    expect(filterAccountNotes(afterIndex, 'old_name').map((n) => n.handle)).toEqual(['new_name']);
  });

  it('exports JSON, CSV (neutralizing formulas), and Markdown, and imports merge/replace safely', async () => {
    const tag = await upsertAccountNoteTag({ label: '潜在客户', color: 'blue' });
    await upsertAccountNote({
      handle: 'ceo',
      xUserId: '77',
      alias: '=CMD("evil")',
      tagIds: [tag!.id],
      metFrom: '+1 线下聚会',
      note: '第一行\n第二行',
    });

    const store = await getAccountNotesStore();

    // CSV：BOM + 公式转义
    const csv = exportAccountNotesCsv(store);
    expect(csv.startsWith('\uFEFFhandle,alias,x_user_id,')).toBe(true);
    expect(csv).toContain(`"'=CMD(""evil"")"`);
    expect(csv).toContain(`'+1 线下聚会`);

    // Markdown：Obsidian 兼容
    const md = exportAccountNotesMarkdown(store);
    expect(md).toContain('# FeedSieve');
    expect(md).toContain('@ceo');
    expect(md).toContain('潜在客户');

    // JSON 导出 + 解析
    const json = exportAccountNotesJson(store);
    const parsed = parseAccountNotesBackup(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    // 校验错误拦截
    expect(parseAccountNotesBackup('not json')).toEqual({ ok: false, error: 'invalid_json' });
    expect(parseAccountNotesBackup('{}')).toEqual({ ok: false, error: 'invalid_format' });
    expect(
      parseAccountNotesBackup(JSON.stringify({ ...parsed.document, schemaVersion: 99 })),
    ).toEqual({ ok: false, error: 'unsupported_version' });
    expect(parseAccountNotesBackup('a'.repeat(MAX_ACCOUNT_NOTES_BACKUP_BYTES + 1))).toEqual({
      ok: false,
      error: 'file_too_large',
    });

    // 在另一台设备存在不同标签 ID 但同名标签 + 独有备注时，merge 合并且标签按名映射
    const otherTag = await upsertAccountNoteTag({ label: '本地独有标签', color: 'plum' });
    await upsertAccountNote({
      handle: 'local_only',
      alias: '本地熟人',
      tagIds: [otherTag!.id],
      note: '仅本机存在',
    });
    const current = await getAccountNotesStore();
    // 模拟备份来自另一设备，标签 ID 不同但同名
    const foreignDoc = {
      ...parsed.document,
      tags: [{ ...parsed.document.tags[0]!, id: 'foreign_tag_id' }],
      notes: [
        {
          ...parsed.document.notes[0]!,
          tagIds: ['foreign_tag_id'],
          note: '来自备份的更新备注',
          updatedAt: Date.now() + 10_000,
        },
      ],
    };

    const mergePlan = prepareAccountNotesImport(foreignDoc, current, 'merge');
    expect(mergePlan.preview.addedTags).toBe(0);
    expect(mergePlan.preview.updatedNotes).toBe(1);
    expect(mergePlan.preview.removedNotes).toBe(0);
    expect(Object.keys(mergePlan.next.notes)).toContain('h:local_only');
    expect(mergePlan.next.notes['u:77']?.tagIds).toEqual([tag!.id]);

    const replacePlan = prepareAccountNotesImport(foreignDoc, current, 'replace');
    expect(replacePlan.preview.removedNotes).toBe(1);
    expect(Object.keys(replacePlan.next.notes)).toEqual(['u:77']);

    const applied = await applyAccountNotesImport(replacePlan.next);
    expect(Object.keys(applied.notes)).toEqual(['u:77']);
    expect(Object.keys(stored[ACCOUNT_NOTE_TAGS_KEY] as Record<string, unknown>)).toHaveLength(1);
  });
});
