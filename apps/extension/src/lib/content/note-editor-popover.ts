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
const NOTE_POPOVER_EXIT_CLASS = 'fs-note-popover-exiting';
const EXIT_ANIM_MS = 135;
const SVG_NS = 'http://www.w3.org/2000/svg';

function makeLinearIcon(paths: readonly string[], size = 14, className?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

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
    loadFailed: '读取备注失败',
    retry: '重试',
    emptyNote: '尚未记录备注',
    startNote: '记一条',
    emptyTags: '暂无标签',
    createFirstTag: '新建标签',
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
    loadFailed: 'Failed to load notes',
    retry: 'Retry',
    emptyNote: 'No note yet',
    startNote: 'Write note',
    emptyTags: 'No tags yet',
    createFirstTag: 'New tag',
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
  let exitingEl: HTMLElement | null = null;
  let exitTimer: number | undefined;
  let activeAnchor: Element | null = null;
  let onOutsideClick: ((event: MouseEvent) => void) | null = null;
  let onKeyDown: ((event: KeyboardEvent) => void) | null = null;
  let onResize: (() => void) | null = null;
  let deleteArmTimer: number | undefined;
  let feedbackTimer: number | undefined;
  let openSeq = 0;
  let disposed = false;

  function clearExiting(): void {
    if (exitTimer !== undefined) {
      window.clearTimeout(exitTimer);
      exitTimer = undefined;
    }
    exitingEl?.remove();
    exitingEl = null;
    for (const stale of document.querySelectorAll(`.${NOTE_POPOVER_EXIT_CLASS}`)) {
      stale.remove();
    }
  }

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

  function close(restoreFocus = false, animateOut = true): void {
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
    const closingRoot = root;
    root = null;
    activeAnchor = null;
    clearExiting();
    if (closingRoot) {
      if (!animateOut || prefersReducedMotion() || !closingRoot.isConnected) {
        closingRoot.remove();
      } else {
        closingRoot.classList.remove(NOTE_POPOVER_CLASS);
        closingRoot.classList.add(NOTE_POPOVER_EXIT_CLASS);
        closingRoot.removeAttribute('role');
        closingRoot.removeAttribute('aria-modal');
        exitingEl = closingRoot;
        exitTimer = window.setTimeout(() => {
          clearExiting();
        }, EXIT_ANIM_MS);
      }
    }
    if (returnTo instanceof HTMLElement && returnTo.isConnected) {
      returnTo.focus({ preventScroll: true });
    }
  }

  async function open(request: NoteEditorOpenRequest): Promise<void> {
    if (disposed) return;
    close(false, false);
    const seq = ++openSeq;
    const handle = request.handle.trim().replace(/^@+/, '').toLowerCase();
    if (!handle) return;

    let loadFailed = false;
    const store = await loadStore().catch(() => {
      loadFailed = true;
      return { notes: {}, tags: {} };
    });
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

    function showFeedback(
      message: string,
      tone: 'error' | 'warn',
      autoClear: boolean,
      action?: { label: string; onClick: () => void },
    ): void {
      if (feedbackTimer !== undefined) {
        window.clearTimeout(feedbackTimer);
        feedbackTimer = undefined;
      }
      const textSpan = document.createElement('span');
      textSpan.textContent = message;
      feedbackEl.replaceChildren(textSpan);
      if (action) {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'fs-np-empty-cta';
        retryBtn.textContent = action.label;
        retryBtn.addEventListener('click', action.onClick);
        feedbackEl.appendChild(retryBtn);
      }
      feedbackEl.setAttribute('data-tone', tone);
      feedbackEl.hidden = false;
      if (autoClear) {
        feedbackTimer = window.setTimeout(() => {
          feedbackTimer = undefined;
          if (!feedbackEl.isConnected) return;
          feedbackEl.hidden = true;
          feedbackEl.replaceChildren();
        }, FEEDBACK_RESET_MS);
      }
    }

    function clearFeedback(): void {
      if (feedbackTimer !== undefined) {
        window.clearTimeout(feedbackTimer);
        feedbackTimer = undefined;
      }
      feedbackEl.hidden = true;
      feedbackEl.replaceChildren();
    }

    // Header
    const head = document.createElement('div');
    head.className = 'fs-np-head';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'fs-np-title-wrap';
    const title = document.createElement('div');
    title.className = 'fs-np-title';
    title.append(
      makeLinearIcon(['M12 20h9', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'], 14),
      document.createTextNode(t.title(handle)),
    );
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
    closeBtn.appendChild(makeLinearIcon(['M18 6 6 18', 'm6 6 12 12'], 14));
    closeBtn.addEventListener('click', () => close(true));
    head.append(titleWrap, closeBtn);

    const body = document.createElement('div');
    body.className = 'fs-np-body';

    const emptyNoteBar = document.createElement('div');
    emptyNoteBar.className = 'fs-np-empty-bar';
    const emptyNoteInfo = document.createElement('span');
    emptyNoteInfo.className = 'fs-np-empty-info';
    emptyNoteInfo.append(
      makeLinearIcon(['M12 20h9', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'], 14),
      document.createTextNode(t.emptyNote),
    );
    const startNoteBtn = document.createElement('button');
    startNoteBtn.type = 'button';
    startNoteBtn.className = 'fs-np-empty-cta';
    startNoteBtn.textContent = t.startNote;
    emptyNoteBar.append(emptyNoteInfo, startNoteBtn);

    function syncEmptyNoteBar(): void {
      const hasDraft = Boolean(
        existing ||
        aliasValue.trim() ||
        metFromValue.trim() ||
        metFromUrlValue ||
        noteValue.trim() ||
        selectedTags.size > 0,
      );
      emptyNoteBar.hidden = hasDraft;
    }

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
      syncEmptyNoteBar();
    });
    startNoteBtn.addEventListener('click', () => {
      aliasInput.focus();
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

    // New tag inline creator (declare input ahead so empty-state CTA can focus it)
    const newTagRow = document.createElement('div');
    newTagRow.className = 'fs-np-new-tag';
    const newTagInput = document.createElement('input');
    newTagInput.type = 'text';
    newTagInput.maxLength = MAX_TAG_LABEL_LEN;
    newTagInput.placeholder = t.newTagPlaceholder;
    newTagInput.setAttribute('aria-label', t.newTagPlaceholder);

    function renderTags(): void {
      tagPills.replaceChildren();
      if (tagList.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'fs-np-tags-empty';
        const info = document.createElement('span');
        info.className = 'fs-np-empty-info';
        info.append(
          makeLinearIcon(
            [
              'M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z',
              'M7.5 7.5h.01',
            ],
            14,
          ),
          document.createTextNode(t.emptyTags),
        );
        const cta = document.createElement('button');
        cta.type = 'button';
        cta.className = 'fs-np-empty-cta';
        cta.textContent = t.createFirstTag;
        cta.addEventListener('click', () => {
          newTagInput.focus();
        });
        empty.append(info, cta);
        tagPills.appendChild(empty);
        return;
      }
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
        if (active) {
          btn.append(dot, text, makeLinearIcon(['M20 6 9 17l-5-5'], 11, 'fs-np-tag-check'));
        } else {
          btn.append(dot, text);
        }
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
          syncEmptyNoteBar();
          renderTags();
        });
        tagPills.appendChild(btn);
      }
    }
    renderTags();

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
        syncEmptyNoteBar();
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
        tag.append(
          makeLinearIcon(['M20 6 9 17l-5-5'], 12, 'fs-np-tag-check'),
          document.createTextNode(t.metFromUrlSaved),
        );
        tag.title = metFromUrlValue;
        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'fs-np-link-btn';
        clearBtn.textContent = t.clearUrl;
        clearBtn.addEventListener('click', () => {
          metFromUrlValue = '';
          syncEmptyNoteBar();
          renderUrlAction();
        });
        urlStatus.append(tag, clearBtn);
      } else if (contextUrl) {
        const fillBtn = document.createElement('button');
        fillBtn.type = 'button';
        fillBtn.className = 'fs-np-link-btn';
        fillBtn.append(
          makeLinearIcon(
            [
              'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71',
              'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
            ],
            12,
          ),
          document.createTextNode(t.useCurrentPage),
        );
        fillBtn.title = contextUrl;
        fillBtn.addEventListener('click', () => {
          metFromUrlValue = contextUrl;
          syncEmptyNoteBar();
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
      syncEmptyNoteBar();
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
      syncEmptyNoteBar();
    });
    noteField.append(noteLabel, noteArea);

    syncEmptyNoteBar();
    if (loadFailed) {
      showFeedback(t.loadFailed, 'error', false, {
        label: t.retry,
        onClick: () => void open(request),
      });
    }
    body.append(emptyNoteBar, aliasField, tagsBlock, metField, noteField, feedbackEl);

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
      close(false, false);
    },
  };
}

export type NoteEditorFactory = typeof createNoteEditorPopover;
