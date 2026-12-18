/**
 * 账号备注轻编辑浮层（按需懒加载模块：chunks/lazy-note-editor.js）。
 *
 * 仅在用户点击主页资料卡「+ 记备注 / 编辑」或时间线已备注胶囊时动态加载，
 * 不进入 content.ts 首屏体积。全部文本走 textContent，跟随 html[data-feedsieve-theme='light' | 'dim' | 'dark']。
 */
import {
  buildAccountNoteIndex,
  deleteAccountNote,
  findAccountNote,
  getAccountNotesStore,
  MAX_ALIAS_LEN,
  MAX_MET_FROM_LEN,
  MAX_NOTE_LEN,
  MAX_TAG_LABEL_LEN,
  MAX_TAGS_PER_NOTE,
  NOTE_TAG_COLORS,
  sanitizeMetFromUrl,
  upsertAccountNote,
  upsertAccountNoteTag,
  type AccountNote,
  type AccountNotesStore,
  type NoteTagColor,
} from '../crm/account-notes';
import type { UiLanguage } from '../platform/i18n';

export const NOTE_POPOVER_CLASS = 'fs-note-popover';

export interface NoteEditorOpenRequest {
  handle: string;
  anchor?: Element | null;
  xUserId?: string;
  displayName?: string;
  avatarUrl?: string;
  /** 可选：当前页面 URL（如推文详情页），用于「认识来源」一键采纳。 */
  contextUrl?: string;
}

export interface NoteEditorDeps {
  getLanguage: () => UiLanguage;
  loadStore?: () => Promise<AccountNotesStore>;
  saveNote?: typeof upsertAccountNote;
  removeNote?: typeof deleteAccountNote;
  saveTag?: typeof upsertAccountNoteTag;
  onChanged?: () => void;
}

export interface NoteEditorController {
  open(request: NoteEditorOpenRequest): Promise<void>;
  close(): void;
  isOpen(): boolean;
  dispose(): void;
}

const COPY = {
  zh: {
    title: (handle: string) => `私密备注 · @${handle}`,
    was: (handles: string[]) => `曾用名 ${handles.map((h) => `@${h}`).join('、')}`,
    aliasLabel: '备注名',
    aliasPlaceholder: '微信式短备注，如：王总·出海',
    tagsLabel: '标签',
    newTagPlaceholder: '新标签名',
    addTag: '添加',
    metFromLabel: '认识来源',
    metFromPlaceholder: '从哪关注的 / 怎么认识的',
    useCurrentPage: '填入当前页',
    metFromUrlSaved: '已附链接',
    clearUrl: '清除',
    noteLabel: '备注正文',
    notePlaceholder: '仅保存在本机，绝不上传（⌘/Ctrl + Enter 保存）',
    delete: '删除',
    confirmDelete: '确认删除',
    cancel: '取消',
    save: '保存',
    saving: '保存中…',
    saveFailed: '保存失败，请重试',
    deleteFailed: '删除失败，请重试',
    addTagFailed: '标签添加失败，请重试',
    close: '关闭',
    maxTags: `最多选 ${MAX_TAGS_PER_NOTE} 个标签`,
    colorLabels: {
      slate: '暖灰',
      blue: '钴蓝',
      teal: '青绿',
      amber: '琥珀',
      plum: '紫罗兰',
      rose: '绯红',
    } satisfies Record<NoteTagColor, string>,
  },
  en: {
    title: (handle: string) => `Private note · @${handle}`,
    was: (handles: string[]) => `Previously ${handles.map((h) => `@${h}`).join(', ')}`,
    aliasLabel: 'Alias',
    aliasPlaceholder: 'Short nickname, e.g. Alex · SaaS',
    tagsLabel: 'Tags',
    newTagPlaceholder: 'New tag',
    addTag: 'Add',
    metFromLabel: 'Met from',
    metFromPlaceholder: 'Where you found or met them',
    useCurrentPage: 'Use this page',
    metFromUrlSaved: 'Link attached',
    clearUrl: 'Clear',
    noteLabel: 'Note',
    notePlaceholder: 'Stored locally only, never uploaded (⌘/Ctrl + Enter to save)',
    delete: 'Delete',
    confirmDelete: 'Confirm delete',
    cancel: 'Cancel',
    save: 'Save',
    saving: 'Saving…',
    saveFailed: 'Save failed. Retry',
    deleteFailed: 'Delete failed. Retry',
    addTagFailed: 'Failed to add tag',
    close: 'Close',
    maxTags: `Up to ${MAX_TAGS_PER_NOTE} tags`,
    colorLabels: {
      slate: 'Slate',
      blue: 'Blue',
      teal: 'Teal',
      amber: 'Amber',
      plum: 'Plum',
      rose: 'Rose',
    } satisfies Record<NoteTagColor, string>,
  },
} as const;

const DELETE_ARM_MS = 3_000;
const FEEDBACK_RESET_MS = 2_400;

function positionPopover(el: HTMLElement, anchor: Element | null | undefined): void {
  const vw = Math.max(window.innerWidth, 240);
  const vh = Math.max(window.innerHeight, 240);
  const width = Math.max(220, Math.min(340, vw - 16));
  el.style.width = `${width}px`;
  const rect = anchor?.isConnected ? anchor.getBoundingClientRect() : null;
  const estHeight = Math.min(el.offsetHeight || 390, vh - 16);
  let top: number;
  let left: number;
  if (rect && (rect.width > 0 || rect.height > 0)) {
    top = rect.bottom + 8;
    if (top + estHeight > vh - 8) {
      top = rect.top - estHeight - 8;
    }
    top = Math.max(8, Math.min(top, vh - estHeight - 8));
    left = Math.max(8, Math.min(rect.left, vw - width - 8));
  } else {
    top = Math.max(8, (vh - estHeight) / 2);
    left = Math.max(8, (vw - width) / 2);
  }
  el.style.top = `${Math.round(top)}px`;
  el.style.left = `${Math.round(left)}px`;
}

export function createNoteEditorPopover(deps: NoteEditorDeps): NoteEditorController {
  const loadStore = deps.loadStore ?? getAccountNotesStore;
  const saveNote = deps.saveNote ?? upsertAccountNote;
  const removeNote = deps.removeNote ?? deleteAccountNote;
  const saveTag = deps.saveTag ?? upsertAccountNoteTag;

  let root: HTMLElement | null = null;
  let activeAnchor: Element | null = null;
  let onOutsideClick: ((event: MouseEvent) => void) | null = null;
  let onKeyDown: ((event: KeyboardEvent) => void) | null = null;
  let onResize: (() => void) | null = null;
  let deleteArmTimer: number | undefined;
  let feedbackTimer: number | undefined;
  let openSeq = 0;
  let disposed = false;

  function clearTimers(): void {
    if (deleteArmTimer !== undefined) {
      window.clearTimeout(deleteArmTimer);
      deleteArmTimer = undefined;
    }
    if (feedbackTimer !== undefined) {
      window.clearTimeout(feedbackTimer);
      feedbackTimer = undefined;
    }
  }

  function close(restoreFocus = false): void {
    openSeq += 1;
    clearTimers();
    const returnTo = restoreFocus ? activeAnchor : null;
    if (onOutsideClick) {
      document.removeEventListener('mousedown', onOutsideClick, true);
      onOutsideClick = null;
    }
    if (onKeyDown) {
      document.removeEventListener('keydown', onKeyDown, true);
      onKeyDown = null;
    }
    if (onResize) {
      window.removeEventListener('resize', onResize);
      onResize = null;
    }
    root?.remove();
    root = null;
    activeAnchor = null;
    if (returnTo instanceof HTMLElement && returnTo.isConnected) {
      returnTo.focus({ preventScroll: true });
    }
  }

  async function open(request: NoteEditorOpenRequest): Promise<void> {
    if (disposed) return;
    close();
    const seq = ++openSeq;
    const handle = request.handle.trim().replace(/^@+/, '').toLowerCase();
    if (!handle) return;

    const store = await loadStore().catch(() => ({ notes: {}, tags: {} }));
    if (disposed || seq !== openSeq) return;
    const index = buildAccountNoteIndex(store);
    const existing: AccountNote | null = findAccountNote(index, handle, request.xUserId);
    const t = COPY[deps.getLanguage()];

    let aliasValue = existing?.alias ?? '';
    let metFromValue = existing?.metFrom ?? '';
    let metFromUrlValue = existing?.metFromUrl ?? '';
    let noteValue = existing?.note ?? '';
    const selectedTags = new Set<string>(existing?.tagIds ?? []);
    let tagList = [...index.tagList];
    let newTagColor: NoteTagColor = 'blue';
    let armedDelete = false;
    let saving = false;
    let addingTag = false;
    let deleting = false;

    const panel = document.createElement('div');
    panel.className = NOTE_POPOVER_CLASS;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'false');
    panel.setAttribute('aria-label', t.title(handle));
    panel.addEventListener('click', (event) => event.stopPropagation());
    panel.addEventListener('mousedown', (event) => event.stopPropagation());

    const feedbackEl = document.createElement('div');
    feedbackEl.className = 'fs-np-feedback';
    feedbackEl.setAttribute('role', 'status');
    feedbackEl.setAttribute('aria-live', 'polite');
    feedbackEl.hidden = true;

    function showFeedback(message: string, tone: 'error' | 'warn', autoClear: boolean): void {
      if (feedbackTimer !== undefined) {
        window.clearTimeout(feedbackTimer);
        feedbackTimer = undefined;
      }
      feedbackEl.textContent = message;
      feedbackEl.setAttribute('data-tone', tone);
      feedbackEl.hidden = false;
      if (autoClear) {
        feedbackTimer = window.setTimeout(() => {
          feedbackTimer = undefined;
          if (!feedbackEl.isConnected) return;
          feedbackEl.hidden = true;
          feedbackEl.textContent = '';
        }, FEEDBACK_RESET_MS);
      }
    }

    function clearFeedback(): void {
      if (feedbackTimer !== undefined) {
        window.clearTimeout(feedbackTimer);
        feedbackTimer = undefined;
      }
      feedbackEl.hidden = true;
      feedbackEl.textContent = '';
    }

    // Header
    const head = document.createElement('div');
    head.className = 'fs-np-head';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'fs-np-title-wrap';
    const title = document.createElement('div');
    title.className = 'fs-np-title';
    title.textContent = t.title(handle);
    titleWrap.appendChild(title);
    if (existing?.previousHandles?.length) {
      const prev = document.createElement('div');
      prev.className = 'fs-np-prev';
      prev.textContent = t.was(existing.previousHandles);
      titleWrap.appendChild(prev);
    }
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fs-np-close';
    closeBtn.setAttribute('aria-label', t.close);
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => close(true));
    head.append(titleWrap, closeBtn);

    const body = document.createElement('div');
    body.className = 'fs-np-body';

    // Alias
    const aliasField = document.createElement('label');
    aliasField.className = 'fs-np-field';
    const aliasLabel = document.createElement('span');
    aliasLabel.className = 'fs-np-label';
    aliasLabel.textContent = t.aliasLabel;
    const aliasInput = document.createElement('input');
    aliasInput.type = 'text';
    aliasInput.maxLength = MAX_ALIAS_LEN;
    aliasInput.placeholder = t.aliasPlaceholder;
    aliasInput.value = aliasValue;
    aliasInput.addEventListener('input', () => {
      aliasValue = aliasInput.value;
    });
    aliasField.append(aliasLabel, aliasInput);

    // Tags
    const tagsBlock = document.createElement('div');
    tagsBlock.className = 'fs-np-field';
    const tagsLabel = document.createElement('span');
    tagsLabel.className = 'fs-np-label';
    tagsLabel.textContent = t.tagsLabel;
    const tagPills = document.createElement('div');
    tagPills.className = 'fs-np-tags';

    function renderTags(): void {
      tagPills.replaceChildren();
      for (const tag of tagList) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const active = selectedTags.has(tag.id);
        btn.className = `fs-note-pill fs-np-tag-btn${active ? ' is-selected' : ''}`;
        btn.setAttribute('data-fs-tag-color', tag.color);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        const dot = document.createElement('span');
        dot.className = 'fs-note-dot';
        const text = document.createElement('span');
        text.textContent = tag.label;
        btn.append(dot, text);
        btn.addEventListener('click', () => {
          if (selectedTags.has(tag.id)) {
            selectedTags.delete(tag.id);
            clearFeedback();
          } else if (selectedTags.size < MAX_TAGS_PER_NOTE) {
            selectedTags.add(tag.id);
            clearFeedback();
          } else {
            showFeedback(t.maxTags, 'warn', true);
            return;
          }
          renderTags();
        });
        tagPills.appendChild(btn);
      }
    }
    renderTags();

    // New tag inline creator
    const newTagRow = document.createElement('div');
    newTagRow.className = 'fs-np-new-tag';
    const newTagInput = document.createElement('input');
    newTagInput.type = 'text';
    newTagInput.maxLength = MAX_TAG_LABEL_LEN;
    newTagInput.placeholder = t.newTagPlaceholder;
    newTagInput.setAttribute('aria-label', t.newTagPlaceholder);

    const colorRow = document.createElement('div');
    colorRow.className = 'fs-np-colors';
    function renderColors(): void {
      colorRow.replaceChildren();
      for (const color of NOTE_TAG_COLORS) {
        const swatch = document.createElement('button');
        swatch.type = 'button';
        swatch.className = `fs-np-color${newTagColor === color ? ' is-selected' : ''}`;
        swatch.setAttribute('data-fs-tag-color', color);
        swatch.setAttribute('aria-label', t.colorLabels[color]);
        swatch.setAttribute('aria-pressed', newTagColor === color ? 'true' : 'false');
        swatch.addEventListener('click', () => {
          newTagColor = color;
          renderColors();
        });
        colorRow.appendChild(swatch);
      }
    }
    renderColors();

    const addTagBtn = document.createElement('button');
    addTagBtn.type = 'button';
    addTagBtn.className = 'fs-np-mini-btn';
    addTagBtn.textContent = t.addTag;

    async function handleAddTag(): Promise<void> {
      if (addingTag) return;
      const label = newTagInput.value.trim();
      if (!label) return;
      addingTag = true;
      addTagBtn.disabled = true;
      clearFeedback();
      try {
        const created = await saveTag({ label, color: newTagColor });
        if (!created || seq !== openSeq) return;
        if (!tagList.some((item) => item.id === created.id)) {
          tagList = [...tagList, created];
        } else {
          tagList = tagList.map((item) => (item.id === created.id ? created : item));
        }
        if (selectedTags.size < MAX_TAGS_PER_NOTE) {
          selectedTags.add(created.id);
        } else {
          showFeedback(t.maxTags, 'warn', true);
        }
        newTagInput.value = '';
        renderTags();
        deps.onChanged?.();
      } catch {
        if (seq === openSeq) showFeedback(t.addTagFailed, 'error', false);
      } finally {
        addingTag = false;
        addTagBtn.disabled = false;
      }
    }

    addTagBtn.addEventListener('click', () => void handleAddTag());
    newTagInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        void handleAddTag();
      }
    });
    newTagRow.append(newTagInput, colorRow, addTagBtn);
    tagsBlock.append(tagsLabel, tagPills, newTagRow);

    // Met from + optional context URL
    const metField = document.createElement('div');
    metField.className = 'fs-np-field';
    const metHead = document.createElement('div');
    metHead.className = 'fs-np-field-head';
    const metLabel = document.createElement('span');
    metLabel.className = 'fs-np-label';
    metLabel.textContent = t.metFromLabel;
    metHead.appendChild(metLabel);

    const contextUrl = sanitizeMetFromUrl(request.contextUrl ?? location.href);
    const urlStatus = document.createElement('div');
    urlStatus.className = 'fs-np-url-row';

    function renderUrlAction(): void {
      urlStatus.replaceChildren();
      if (metFromUrlValue) {
        const tag = document.createElement('span');
        tag.className = 'fs-np-url-tag';
        tag.textContent = t.metFromUrlSaved;
        tag.title = metFromUrlValue;
        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'fs-np-link-btn';
        clearBtn.textContent = t.clearUrl;
        clearBtn.addEventListener('click', () => {
          metFromUrlValue = '';
          renderUrlAction();
        });
        urlStatus.append(tag, clearBtn);
      } else if (contextUrl) {
        const fillBtn = document.createElement('button');
        fillBtn.type = 'button';
        fillBtn.className = 'fs-np-link-btn';
        fillBtn.textContent = t.useCurrentPage;
        fillBtn.title = contextUrl;
        fillBtn.addEventListener('click', () => {
          metFromUrlValue = contextUrl;
          renderUrlAction();
        });
        urlStatus.appendChild(fillBtn);
      }
    }
    renderUrlAction();
    metHead.appendChild(urlStatus);

    const metInput = document.createElement('input');
    metInput.type = 'text';
    metInput.maxLength = MAX_MET_FROM_LEN;
    metInput.placeholder = t.metFromPlaceholder;
    metInput.setAttribute('aria-label', t.metFromLabel);
    metInput.value = metFromValue;
    metInput.addEventListener('input', () => {
      metFromValue = metInput.value;
    });
    metField.append(metHead, metInput);

    // Note textarea
    const noteField = document.createElement('label');
    noteField.className = 'fs-np-field';
    const noteLabel = document.createElement('span');
    noteLabel.className = 'fs-np-label';
    noteLabel.textContent = t.noteLabel;
    const noteArea = document.createElement('textarea');
    noteArea.rows = 3;
    noteArea.maxLength = MAX_NOTE_LEN;
    noteArea.placeholder = t.notePlaceholder;
    noteArea.value = noteValue;
    noteArea.addEventListener('input', () => {
      noteValue = noteArea.value;
    });
    noteField.append(noteLabel, noteArea);

    body.append(aliasField, tagsBlock, metField, noteField, feedbackEl);

    // Footer
    const foot = document.createElement('div');
    foot.className = 'fs-np-foot';

    async function handleSave(): Promise<void> {
      if (saving || deleting) return;
      saving = true;
      saveBtn.disabled = true;
      saveBtn.textContent = t.saving;
      clearFeedback();
      try {
        await saveNote({
          handle,
          ...(request.xUserId ? { xUserId: request.xUserId } : {}),
          ...(request.displayName ? { displayName: request.displayName } : {}),
          ...(request.avatarUrl ? { avatarUrl: request.avatarUrl } : {}),
          alias: aliasValue,
          tagIds: [...selectedTags],
          metFrom: metFromValue,
          metFromUrl: metFromUrlValue,
          note: noteValue,
        });
        if (seq !== openSeq) return;
        deps.onChanged?.();
        close(true);
      } catch {
        if (seq === openSeq) showFeedback(t.saveFailed, 'error', false);
      } finally {
        saving = false;
        saveBtn.disabled = false;
        saveBtn.textContent = t.save;
      }
    }

    if (existing) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'fs-np-danger-btn';
      delBtn.textContent = t.delete;
      const disarmDelete = (): void => {
        if (deleteArmTimer !== undefined) {
          window.clearTimeout(deleteArmTimer);
          deleteArmTimer = undefined;
        }
        armedDelete = false;
        delBtn.textContent = t.delete;
        delBtn.classList.remove('is-armed');
      };
      delBtn.addEventListener('click', () => {
        if (deleting || saving) return;
        if (!armedDelete) {
          armedDelete = true;
          delBtn.textContent = t.confirmDelete;
          delBtn.classList.add('is-armed');
          deleteArmTimer = window.setTimeout(disarmDelete, DELETE_ARM_MS);
          return;
        }
        disarmDelete();
        deleting = true;
        delBtn.disabled = true;
        clearFeedback();
        void removeNote(existing.id)
          .then(() => {
            if (seq !== openSeq) return;
            deps.onChanged?.();
            close(true);
          })
          .catch(() => {
            if (seq === openSeq) showFeedback(t.deleteFailed, 'error', false);
          })
          .finally(() => {
            deleting = false;
            delBtn.disabled = false;
          });
      });
      foot.appendChild(delBtn);
    }

    const rightBtns = document.createElement('div');
    rightBtns.className = 'fs-np-foot-end';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'fs-np-ghost-btn';
    cancelBtn.textContent = t.cancel;
    cancelBtn.addEventListener('click', () => close(true));

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'fs-np-primary-btn';
    saveBtn.textContent = t.save;
    saveBtn.addEventListener('click', () => void handleSave());

    rightBtns.append(cancelBtn, saveBtn);
    foot.appendChild(rightBtns);
    panel.append(head, body, foot);

    document.body.appendChild(panel);
    root = panel;
    activeAnchor = request.anchor ?? null;
    positionPopover(panel, request.anchor);

    onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(true);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        void handleSave();
        return;
      }
      if (event.key === 'Tab') {
        const focusables = [
          ...panel.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not(:disabled), textarea:not(:disabled)',
          ),
        ].filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        } else if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        }
      }
    };
    onOutsideClick = (event: MouseEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (target && panel.contains(target)) return;
      close(false);
    };
    onResize = () => {
      if (root?.isConnected) positionPopover(root, activeAnchor);
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mousedown', onOutsideClick, true);
    window.addEventListener('resize', onResize);

    (existing ? noteArea : aliasInput).focus();
  }

  return {
    open,
    close: () => close(false),
    isOpen: () => Boolean(root?.isConnected),
    dispose: () => {
      disposed = true;
      close(false);
    },
  };
}

export type NoteEditorFactory = typeof createNoteEditorPopover;
