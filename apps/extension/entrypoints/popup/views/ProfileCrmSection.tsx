/**
 * 「阅人」视图里的本地关系记忆区：
 * - ProfileCrmBar：当前博主的「历史对话」入口（含被动记录的来往摘录）+ 本地私密备注与内联编辑；
 * - AllNotesDirectory：按备注名 / @handle / 曾用名 / 标签 / 认识来源搜索全部本地备注。
 */
import { useDeferredValue, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import {
  ToneButton,
  ToneCard,
  ToneEmptyState,
  ToneInput,
  ToneTextarea,
} from '../../../src/components/ui';
import { getSelfHandle } from '../../../src/lib/community/following-allowlist';
import { getUserId } from '../../../src/lib/community/user-ids';
import {
  buildAccountNoteIndex,
  deleteAccountNote,
  filterAccountNotes,
  findAccountNote,
  getAccountNotesStore,
  MAX_ALIAS_LEN,
  MAX_MET_FROM_LEN,
  MAX_NOTE_LEN,
  MAX_TAG_LABEL_LEN,
  MAX_TAGS_PER_NOTE,
  NOTE_TAG_COLORS,
  subscribeAccountNotes,
  upsertAccountNote,
  upsertAccountNoteTag,
  type AccountNote,
  type AccountNoteIndex,
  type AccountNotesStore,
  type NoteTagColor,
} from '../../../src/lib/crm/account-notes';
import {
  asInteractionSummary,
  INTERACTION_GET_MESSAGE,
  INTERACTION_UPDATED_MESSAGE,
  type InteractionSummary,
} from '../../../src/lib/crm/interaction-memory';
import { UI_COPY, type UiLanguage } from '../../../src/lib/platform/i18n';
import { conversationSearchUrl } from '../../../src/lib/search/conversations';
import { shortAgo } from './post-parts';
import { postUrl } from './profile-model';
import { AppIcon, HelpIcon, normalizeManualInput, useArmedConfirm } from './shared';

const TAG_COLOR_LABELS: Record<UiLanguage, Record<NoteTagColor, string>> = {
  zh: {
    slate: '石板灰',
    blue: '钴蓝',
    teal: '青绿',
    amber: '琥珀',
    plum: '梅紫',
    rose: '玫瑰红',
  },
  en: {
    slate: 'Slate',
    blue: 'Blue',
    teal: 'Teal',
    amber: 'Amber',
    plum: 'Plum',
    rose: 'Rose',
  },
};

const EMPTY_STORE: AccountNotesStore = { notes: {}, tags: {} };

/** 订阅本地私密账号备注库（在无 storage.onChanged 的测试环境安全降级）。 */
export function useAccountNotesIndex(): AccountNoteIndex {
  const [store, setStore] = useState<AccountNotesStore>(EMPTY_STORE);
  useEffect(() => {
    let active = true;
    void getAccountNotesStore()
      .then((loaded) => {
        if (active) setStore(loaded);
      })
      .catch(() => undefined);
    const unsub = browser.storage?.onChanged
      ? subscribeAccountNotes((next) => {
          if (active) setStore(next);
        })
      : () => undefined;
    return () => {
      active = false;
      unsub();
    };
  }, []);
  return useMemo(() => buildAccountNoteIndex(store), [store]);
}

function useSelfHandle(): string | null {
  const [selfHandle, setSelfHandle] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void getSelfHandle()
      .then((value) => {
        if (active) setSelfHandle(value);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  return selfHandle;
}

interface InlineNoteEditorProps {
  handle: string;
  xUserId?: string;
  displayName?: string;
  avatarUrl?: string;
  existing: AccountNote | null;
  index: AccountNoteIndex;
  language: UiLanguage;
  notify: (message: string | null) => void;
  onClose: () => void;
}

function InlineNoteEditor({
  handle,
  xUserId,
  displayName,
  avatarUrl,
  existing,
  index,
  language,
  notify,
  onClose,
}: InlineNoteEditorProps) {
  const t = UI_COPY[language];
  const [alias, setAlias] = useState(existing?.alias ?? '');
  const [tagIds, setTagIds] = useState<string[]>(existing?.tagIds ?? []);
  const [metFrom, setMetFrom] = useState(existing?.metFrom ?? '');
  const [metFromUrl, setMetFromUrl] = useState(existing?.metFromUrl ?? '');
  const [note, setNote] = useState(existing?.note ?? '');
  const [newTagLabel, setNewTagLabel] = useState('');
  const [newTagColor, setNewTagColor] = useState<NoteTagColor>('blue');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [addingTag, setAddingTag] = useState(false);
  const { isArmed, arm, reset } = useArmedConfirm();
  const atTagLimit = tagIds.length >= MAX_TAGS_PER_NOTE;

  function toggleTag(id: string): void {
    if (tagIds.includes(id)) {
      setTagIds((prev) => prev.filter((item) => item !== id));
      return;
    }
    if (atTagLimit) {
      notify(
        language === 'zh'
          ? `最多选择 ${MAX_TAGS_PER_NOTE} 个标签`
          : `Up to ${MAX_TAGS_PER_NOTE} tags`,
      );
      return;
    }
    setTagIds((prev) =>
      prev.includes(id) || prev.length >= MAX_TAGS_PER_NOTE ? prev : [...prev, id],
    );
  }

  async function addTag(): Promise<void> {
    const label = newTagLabel.trim();
    if (!label || addingTag) return;
    setAddingTag(true);
    try {
      const created = await upsertAccountNoteTag({ label, color: newTagColor });
      if (!created) return;
      setNewTagLabel('');
      setTagIds((prev) => {
        if (prev.includes(created.id)) return prev;
        if (prev.length >= MAX_TAGS_PER_NOTE) {
          notify(
            language === 'zh'
              ? `标签已创建，单条备注最多选 ${MAX_TAGS_PER_NOTE} 个`
              : `Tag created (max ${MAX_TAGS_PER_NOTE} per note)`,
          );
          return prev;
        }
        return [...prev, created.id];
      });
    } catch {
      notify(language === 'zh' ? '创建标签失败' : 'Could not create tag');
    } finally {
      setAddingTag(false);
    }
  }

  async function save(): Promise<void> {
    if (saving || deleting) return;
    setSaving(true);
    try {
      await upsertAccountNote({
        handle,
        ...(xUserId ? { xUserId } : {}),
        ...(displayName ? { displayName } : {}),
        ...(avatarUrl ? { avatarUrl } : {}),
        alias,
        tagIds,
        metFrom,
        metFromUrl,
        note,
      });
      notify(t.crmNoteSaved);
      onClose();
    } catch {
      notify(language === 'zh' ? '保存备注失败' : 'Could not save note');
    } finally {
      setSaving(false);
    }
  }

  async function remove(): Promise<void> {
    if (!existing || deleting || saving) return;
    if (!arm('delete')) return;
    reset();
    setDeleting(true);
    try {
      await deleteAccountNote(existing.id);
      notify(t.crmNoteDeleted);
      onClose();
    } catch {
      notify(language === 'zh' ? '删除备注失败' : 'Could not delete note');
    } finally {
      setDeleting(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    } else if (
      (event.metaKey || event.ctrlKey) &&
      event.key === 'Enter' &&
      !event.nativeEvent.isComposing &&
      event.nativeEvent.keyCode !== 229
    ) {
      event.preventDefault();
      void save();
    }
  }

  return (
    <ToneCard
      variant="subtle"
      radius="md"
      role="region"
      aria-label={t.crmEditNote}
      className="crm-editor"
      onKeyDown={handleKeyDown}
    >
      <label className="crm-field tone-field">
        <span>{t.crmAliasLabel}</span>
        <ToneInput
          size="sm"
          type="text"
          autoFocus
          maxLength={MAX_ALIAS_LEN}
          value={alias}
          placeholder={t.crmAliasPlaceholder}
          onChange={(event) => setAlias(event.target.value)}
        />
      </label>

      <div className="crm-field tone-field">
        <span>{t.crmTagsLabel}</span>
        {index.tagList.length > 0 ? (
          <div className="crm-tag-list">
            {index.tagList.map((tag) => {
              const selected = tagIds.includes(tag.id);
              const disabled = !selected && atTagLimit;
              return (
                <button
                  key={tag.id}
                  type="button"
                  disabled={disabled}
                  className={`crm-tag-pill is-choice tone-focus tone-pressable${selected ? ' is-selected' : ''}`}
                  data-fs-tag-color={tag.color}
                  aria-pressed={selected}
                  onClick={() => toggleTag(tag.id)}
                >
                  <span className="crm-tag-dot" />
                  <span>{tag.label}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        <div className="crm-new-tag">
          <ToneInput
            size="sm"
            type="text"
            maxLength={MAX_TAG_LABEL_LEN}
            value={newTagLabel}
            placeholder={t.crmNewTagPlaceholder}
            aria-label={t.crmNewTagPlaceholder}
            onChange={(event) => setNewTagLabel(event.target.value)}
            onEnter={() => void addTag()}
          />
          <div className="crm-color-dots" role="group" aria-label={t.crmTagsLabel}>
            {NOTE_TAG_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className={`crm-color-dot tone-focus${newTagColor === color ? ' is-selected' : ''}`}
                data-fs-tag-color={color}
                aria-label={TAG_COLOR_LABELS[language][color]}
                aria-pressed={newTagColor === color}
                onClick={() => setNewTagColor(color)}
              />
            ))}
          </div>
          <ToneButton
            variant="ghost"
            size="xs"
            className="text-button"
            disabled={!newTagLabel.trim() || addingTag}
            loading={addingTag}
            onClick={() => void addTag()}
          >
            {t.crmAddTag}
          </ToneButton>
        </div>
      </div>

      <div className="crm-field tone-field">
        <div className="crm-field-head">
          <span>{t.crmMetFromLabel}</span>
          {metFromUrl ? (
            <span className="crm-url-actions">
              <a href={metFromUrl} target="_blank" rel="noreferrer noopener">
                {t.crmMetFromLink}
              </a>
              <ToneButton
                variant="link"
                size="xs"
                className="link-button"
                onClick={() => setMetFromUrl('')}
              >
                {t.crmClearLink}
              </ToneButton>
            </span>
          ) : null}
        </div>
        <ToneInput
          size="sm"
          type="text"
          maxLength={MAX_MET_FROM_LEN}
          value={metFrom}
          placeholder={t.crmMetFromPlaceholder}
          aria-label={t.crmMetFromLabel}
          onChange={(event) => setMetFrom(event.target.value)}
        />
      </div>

      <label className="crm-field tone-field">
        <div className="crm-field-head">
          <span>{t.crmNoteLabel}</span>
          {note.length >= Math.floor(MAX_NOTE_LEN * 0.8) ? (
            <span className="tone-tabular text-[12px] text-[var(--tone-ink-muted)]">
              {note.length}/{MAX_NOTE_LEN}
            </span>
          ) : null}
        </div>
        <ToneTextarea
          rows={3}
          maxLength={MAX_NOTE_LEN}
          value={note}
          placeholder={t.crmNotePlaceholder}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>

      <div className="crm-editor-foot">
        {existing ? (
          <ToneButton
            variant={isArmed('delete') ? 'destructive' : 'ghost'}
            size="xs"
            disabled={saving || deleting}
            loading={deleting}
            className={`text-button${isArmed('delete') ? ' is-danger' : ''}`}
            onClick={() => void remove()}
          >
            {isArmed('delete') ? t.crmConfirmDelete : t.crmDelete}
          </ToneButton>
        ) : null}
        <div className="crm-editor-actions">
          <ToneButton
            variant="ghost"
            size="xs"
            className="text-button"
            disabled={saving || deleting}
            onClick={onClose}
          >
            {t.cancel}
          </ToneButton>
          <ToneButton
            variant="primary"
            size="sm"
            className="primary-button"
            disabled={saving || deleting}
            loading={saving}
            onClick={() => void save()}
          >
            {t.crmSave}
          </ToneButton>
        </div>
      </div>
    </ToneCard>
  );
}

export interface ProfileCrmBarProps {
  handle: string;
  displayName?: string;
  avatarUrl?: string;
  language: UiLanguage;
  notify: (message: string | null) => void;
  openTab: (url: string) => Promise<void>;
  now: number;
}

export function ProfileCrmBar({
  handle,
  displayName,
  avatarUrl,
  language,
  notify,
  openTab,
  now,
}: ProfileCrmBarProps) {
  const t = UI_COPY[language];
  const index = useAccountNotesIndex();
  const selfHandle = useSelfHandle();
  const [xUserId, setXUserId] = useState<string | undefined>(undefined);
  const [interaction, setInteraction] = useState<InteractionSummary | null>(null);
  const [editing, setEditing] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  // 切换博主时同步收起编辑框和历史记录展开区
  const [prevHandle, setPrevHandle] = useState(handle);
  if (prevHandle !== handle) {
    setPrevHandle(handle);
    setEditing(false);
    setHistoryOpen(false);
  }

  useEffect(() => {
    let active = true;
    void getUserId(handle)
      .then((id) => {
        if (active) setXUserId(id);
      })
      .catch(() => undefined);
    const loadInteraction = (): void => {
      void browser.runtime
        .sendMessage({ type: INTERACTION_GET_MESSAGE, handle })
        .then((raw) => {
          if (active) setInteraction(asInteractionSummary(raw));
        })
        .catch(() => {
          if (active) setInteraction(null);
        });
    };
    loadInteraction();
    const onMessage = (message: unknown): void => {
      const msg = message as { type?: string; handles?: unknown } | null;
      if (msg?.type !== INTERACTION_UPDATED_MESSAGE) return;
      if (Array.isArray(msg.handles) && msg.handles.includes(handle)) {
        loadInteraction();
      }
    };
    browser.runtime.onMessage?.addListener(onMessage);
    return () => {
      active = false;
      browser.runtime.onMessage?.removeListener(onMessage);
    };
  }, [handle]);

  const note = findAccountNote(index, handle, xUserId);
  const isSelf = Boolean(selfHandle && selfHandle === handle);
  const totalInteractions = interaction ? interaction.meToThem + interaction.themToMe : 0;
  const noteTags = useMemo(
    () =>
      (note?.tagIds ?? [])
        .map((id) => index.tagsById.get(id))
        .filter((tag): tag is NonNullable<typeof tag> => Boolean(tag)),
    [note, index],
  );

  function openConversations(scope: 'replies' | 'mentions' = 'replies'): void {
    if (!selfHandle) {
      notify(t.crmSelfUnknown);
      return;
    }
    const url = conversationSearchUrl(selfHandle, handle, {
      scope,
      targetAliases: note?.previousHandles,
    });
    if (url) void openTab(url);
  }

  return (
    <section className="profile-crm-bar" aria-label={`@${handle}`}>
      <div className="crm-bar-row">
        {!isSelf ? (
          <div className="crm-conv-group">
            <button
              type="button"
              className={`crm-chip-btn tone-focus tone-pressable${totalInteractions > 0 ? ' is-accent' : ''}`}
              onClick={() => openConversations('replies')}
            >
              <AppIcon name="message" size={13} />
              <span>
                {totalInteractions > 0
                  ? t.crmConversationsCount(totalInteractions)
                  : t.crmConversations}
              </span>
            </button>
            {totalInteractions > 0 ? (
              <button
                type="button"
                className="crm-expand-btn tone-focus tone-pressable"
                aria-expanded={historyOpen}
                aria-label={t.crmInteractionCounts(interaction!.meToThem, interaction!.themToMe)}
                onClick={() => setHistoryOpen((prev) => !prev)}
              >
                <AppIcon name={historyOpen ? 'up' : 'down'} size={12} />
              </button>
            ) : null}
            <HelpIcon text={t.crmConversationsHint} />
          </div>
        ) : null}

        <button
          type="button"
          className={`crm-chip-btn crm-note-trigger tone-focus tone-pressable${note ? ' has-note' : ''}`}
          aria-expanded={editing}
          onClick={() => setEditing((prev) => !prev)}
        >
          {note ? (
            <>
              {noteTags.slice(0, 2).map((tag) => (
                <span key={tag.id} className="crm-tag-pill" data-fs-tag-color={tag.color}>
                  <span className="crm-tag-dot" />
                  <span>{tag.label}</span>
                </span>
              ))}
              <span className="crm-note-summary">
                {note.alias || note.note || note.metFrom || t.crmEditNote}
              </span>
            </>
          ) : (
            <span>{t.crmAddNote}</span>
          )}
        </button>
      </div>

      {note && !editing ? (
        <div className="crm-note-meta">
          {note.metFrom ? (
            <span className="crm-meta-item">
              {t.crmMetFromLabel}：{note.metFrom}
              {note.metFromUrl ? (
                <>
                  {' · '}
                  <a href={note.metFromUrl} target="_blank" rel="noreferrer noopener">
                    {t.crmMetFromLink}
                  </a>
                </>
              ) : null}
            </span>
          ) : null}
          {note.previousHandles?.length ? (
            <span className="crm-meta-item">{t.crmWas(note.previousHandles)}</span>
          ) : null}
          {note.alias && note.note ? <p className="crm-note-body">{note.note}</p> : null}
        </div>
      ) : null}

      {historyOpen && interaction && totalInteractions > 0 ? (
        <div className="crm-history">
          <div className="crm-history-head">
            <span>{t.crmInteractionCounts(interaction.meToThem, interaction.themToMe)}</span>
            <ToneButton
              variant="link"
              size="xs"
              className="link-button"
              onClick={() => openConversations('mentions')}
            >
              {t.crmConversationsMentions}
            </ToneButton>
          </div>
          {interaction.recent.length > 0 ? (
            <ul className="crm-history-list">
              {interaction.recent.map((item) => {
                const author = item.dir === 'me' ? (selfHandle ?? handle) : handle;
                return (
                  <li key={item.postId}>
                    <a
                      href={postUrl(author, item.postId)}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      <span className="crm-history-dir">
                        {item.dir === 'me' ? t.crmInteractionDirMe : t.crmInteractionDirThem}
                      </span>
                      <span className="crm-history-text">{item.snippet || `#${item.postId}`}</span>
                      <span className="crm-history-ago">{shortAgo(item.at, now, language)}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      ) : null}

      {editing ? (
        <InlineNoteEditor
          key={`${handle}:${note?.updatedAt ?? 0}`}
          handle={handle}
          xUserId={xUserId}
          displayName={displayName}
          avatarUrl={avatarUrl}
          existing={note}
          index={index}
          language={language}
          notify={notify}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </section>
  );
}

export interface AllNotesDirectoryProps {
  language: UiLanguage;
  notify: (message: string | null) => void;
  openTab: (url: string) => Promise<void>;
  /** 为 true 时在 0 条备注下隐藏整个区块（用于 ProfileView 非主页空态，保持界面克制）。 */
  hideWhenEmpty?: boolean;
}

export function AllNotesDirectory({
  language,
  notify,
  openTab,
  hideWhenEmpty = false,
}: AllNotesDirectoryProps) {
  const t = UI_COPY[language];
  const index = useAccountNotesIndex();
  const selfHandle = useSelfHandle();
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creatingOpen, setCreatingOpen] = useState(false);
  const [handleDraft, setHandleDraft] = useState('');
  const [creatingHandle, setCreatingHandle] = useState<string | null>(null);

  const activeTagFilter = tagFilter && index.tagsById.has(tagFilter) ? tagFilter : null;
  const isFiltering = deferredQuery.trim().length > 0 || activeTagFilter !== null;

  const filtered = useMemo(
    () => filterAccountNotes(index, deferredQuery, activeTagFilter),
    [index, deferredQuery, activeTagFilter],
  );

  function startCreateNote(): void {
    const normalized = normalizeManualInput(handleDraft);
    if (!normalized) {
      notify(t.invalidHandle);
      return;
    }
    setCreatingHandle(normalized);
  }

  function cancelCreateNote(): void {
    setCreatingOpen(false);
    setHandleDraft('');
    setCreatingHandle(null);
  }

  if (hideWhenEmpty && index.list.length === 0) return null;

  return (
    <section className="notes-directory" aria-label={t.crmAllNotes}>
      <div className="notes-dir-head">
        <h3 className="section-title">
          {t.crmAllNotes}
          <span className="notes-dir-count tone-tabular">
            {isFiltering
              ? `${filtered.length}/${index.list.length}`
              : t.crmNotesCount(index.list.length)}
          </span>
        </h3>
      </div>

      {index.list.length === 0 ? (
        creatingHandle ? (
          <InlineNoteEditor
            key={`new:${creatingHandle}`}
            handle={creatingHandle}
            existing={null}
            index={index}
            language={language}
            notify={notify}
            onClose={cancelCreateNote}
          />
        ) : creatingOpen ? (
          <form
            className="inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              startCreateNote();
            }}
          >
            <ToneInput
              size="sm"
              wrapperClassName="flex-1"
              type="text"
              autoFocus
              value={handleDraft}
              placeholder={language === 'zh' ? '输入 @handle' : 'Enter @handle'}
              aria-label={t.crmAddNote}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setHandleDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  cancelCreateNote();
                }
              }}
            />
            <ToneButton
              type="submit"
              variant="primary"
              size="sm"
              disabled={handleDraft.trim().length === 0}
            >
              {t.crmAddNote}
            </ToneButton>
            <ToneButton variant="ghost" size="xs" onClick={cancelCreateNote}>
              {t.cancel}
            </ToneButton>
          </form>
        ) : (
          <ToneEmptyState
            illustration="inbox"
            className="empty-state"
            title={t.crmNoNotes}
            action={
              <ToneButton variant="primary" size="sm" onClick={() => setCreatingOpen(true)}>
                {t.crmAddNote}
              </ToneButton>
            }
            secondaryAction={
              <ToneButton
                variant="ghost"
                size="sm"
                onClick={() => void openTab('https://x.com/home')}
              >
                <span>{language === 'zh' ? '打开 X 主页' : 'Open X'}</span>
                <AppIcon name="external" size={14} />
              </ToneButton>
            }
          />
        )
      ) : (
        <>
          <ToneInput
            size="sm"
            type="search"
            wrapperClassName="notes-search"
            value={query}
            clearable
            onClear={() => setQuery('')}
            placeholder={t.crmSearchNotesPlaceholder}
            aria-label={t.crmSearchNotesPlaceholder}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query) {
                event.stopPropagation();
                setQuery('');
              }
            }}
          />
          {index.tagList.length > 0 ? (
            <div className="notes-tag-filter">
              <ToneButton
                variant={activeTagFilter === null ? 'secondary' : 'ghost'}
                size="xs"
                pill
                className={`chip${activeTagFilter === null ? ' is-on' : ''}`}
                aria-pressed={activeTagFilter === null}
                onClick={() => setTagFilter(null)}
              >
                {t.crmAllTags}
              </ToneButton>
              {index.tagList.map((tag) => (
                <button
                  key={tag.id}
                  type="button"
                  className={`crm-tag-pill is-choice tone-focus tone-pressable${activeTagFilter === tag.id ? ' is-selected' : ''}`}
                  data-fs-tag-color={tag.color}
                  aria-pressed={activeTagFilter === tag.id}
                  onClick={() => setTagFilter((cur) => (cur === tag.id ? null : tag.id))}
                >
                  <span className="crm-tag-dot" />
                  <span>{tag.label}</span>
                </button>
              ))}
            </div>
          ) : null}

          {filtered.length === 0 ? (
            <ToneEmptyState
              illustration="search"
              className="empty-state"
              title={t.crmNoMatchNotes}
              action={
                isFiltering ? (
                  <ToneButton
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      setQuery('');
                      setTagFilter(null);
                    }}
                  >
                    {language === 'zh' ? '重置筛选' : 'Reset filters'}
                  </ToneButton>
                ) : undefined
              }
            />
          ) : (
            <ul className="notes-dir-list">
              {filtered.map((item) => {
                const tags = item.tagIds
                  .map((id) => index.tagsById.get(id))
                  .filter((tag): tag is NonNullable<typeof tag> => Boolean(tag));
                const isEditing = editingId === item.id;
                const convUrl =
                  selfHandle && selfHandle !== item.handle
                    ? conversationSearchUrl(selfHandle, item.handle, {
                        targetAliases: item.previousHandles,
                      })
                    : null;
                return (
                  <li key={item.id} className="notes-dir-item">
                    <div className="notes-dir-row">
                      <div className="notes-dir-who">
                        <a
                          className="notes-dir-link"
                          href={`https://x.com/${encodeURIComponent(item.handle)}`}
                          target="_blank"
                          rel="noreferrer noopener"
                          onClick={(event) => {
                            event.preventDefault();
                            void openTab(`https://x.com/${encodeURIComponent(item.handle)}`);
                          }}
                        >
                          <span className="notes-dir-primary">
                            {item.alias || item.displayName || `@${item.handle}`}
                          </span>
                          <span className="notes-dir-handle">@{item.handle}</span>
                        </a>
                        {tags.length > 0 ? (
                          <div className="crm-tag-list">
                            {tags.map((tag) => (
                              <span
                                key={tag.id}
                                className="crm-tag-pill"
                                data-fs-tag-color={tag.color}
                              >
                                <span className="crm-tag-dot" />
                                <span>{tag.label}</span>
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                      <div className="notes-dir-actions">
                        {convUrl ? (
                          <ToneButton
                            variant="ghost"
                            size="xs"
                            className="text-button"
                            onClick={() => void openTab(convUrl)}
                          >
                            {t.crmConversations}
                          </ToneButton>
                        ) : null}
                        <ToneButton
                          variant="ghost"
                          size="xs"
                          className="text-button"
                          onClick={() => setEditingId(isEditing ? null : item.id)}
                        >
                          {isEditing ? t.cancel : t.crmEditNote}
                        </ToneButton>
                      </div>
                    </div>
                    {!isEditing && (item.note || item.metFrom || item.previousHandles?.length) ? (
                      <div className="notes-dir-detail">
                        {item.note ? <p>{item.note}</p> : null}
                        {item.metFrom ? (
                          <span className="crm-meta-item">
                            {t.crmMetFromLabel}：{item.metFrom}
                          </span>
                        ) : null}
                        {item.previousHandles?.length ? (
                          <span className="crm-meta-item">{t.crmWas(item.previousHandles)}</span>
                        ) : null}
                      </div>
                    ) : null}
                    {isEditing ? (
                      <InlineNoteEditor
                        key={`${item.id}:${item.updatedAt}`}
                        handle={item.handle}
                        xUserId={item.xUserId}
                        displayName={item.displayName}
                        avatarUrl={item.avatarUrl}
                        existing={item}
                        index={index}
                        language={language}
                        notify={notify}
                        onClose={() => setEditingId(null)}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
