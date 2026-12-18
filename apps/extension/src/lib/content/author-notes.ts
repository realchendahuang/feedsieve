/**
 * X 时间线 / 评论区 / 搜索页的已备注账号胶囊（轻壳，常驻内容脚本）。
 *
 * 原则：
 * - 未备注账号零注入（绝不往每条推文旁加「+ 备注」按钮破坏原生节奏）；
 * - 已备注账号在 author meta 行末尾显示紧凑胶囊 .fs-note-chip（优先微信式 alias 或首标签），
 *   悬停走共享 createHovercard 看全文与互动摘要，点击按需懒加载 lazy-note-editor.js 原地编辑；
 * - X 虚拟列表复用 article 时按 handle 重算，内容不变不写 DOM。
 */
import { extractTweetIdentity, findTweetAuthorArea, tweetSelectors } from '@feedsieve/x-adapter';
import {
  findAccountNote,
  type AccountNote,
  type AccountNoteIndex,
  type NoteTagColor,
} from '../crm/account-notes';
import { DEFAULT_CRM_SETTINGS, type CrmSettings } from '../crm/crm-settings';
import type { InteractionSummary } from '../crm/interaction-memory';
import { createHovercard } from '../insight/hovercard';
import type { UiLanguage } from '../platform/i18n';
import { findAuthorMetaRow } from './author-header';
import type {
  NoteEditorController,
  NoteEditorFactory,
  NoteEditorOpenRequest,
} from './note-editor-popover';
import { buildConversationHoverContent, buildNoteHoverContent } from './profile-crm';

export const NOTE_CHIP_CLASS = 'fs-note-chip';
const NOTE_HANDLE_ATTR = 'data-fs-note-handle';
const NOTE_KEY_ATTR = 'data-fs-note-key';

function shortSnippet(text: string, max = 12): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

/** 根据展示偏好计算时间线胶囊的色板与文字（纯函数，便于单测）。 */
export function noteChipPresentation(
  note: AccountNote,
  index: AccountNoteIndex,
  mode: CrmSettings['noteDisplayMode'],
): { color: NoteTagColor; text: string } {
  const primaryTag = note.tagIds
    .map((id) => index.tagsById.get(id))
    .find((tag): tag is NonNullable<typeof tag> => Boolean(tag));
  const color: NoteTagColor = primaryTag?.color ?? 'slate';

  if (mode === 'tag_first') {
    if (primaryTag && note.alias) {
      return { color, text: `${primaryTag.label} · ${note.alias}` };
    }
    if (primaryTag) return { color, text: primaryTag.label };
    if (note.alias) return { color, text: note.alias };
  } else {
    if (note.alias) return { color, text: note.alias };
    if (primaryTag) return { color, text: primaryTag.label };
  }

  if (note.note) return { color, text: shortSnippet(note.note, 12) };
  if (note.metFrom) return { color, text: shortSnippet(note.metFrom, 12) };
  return { color, text: `@${note.handle}` };
}

/** 共享按需懒加载编辑器包装器：不静态引入 note-editor-popover，只在点击编辑时加载块。 */
export function createLazyNoteEditor(deps: {
  getLanguage: () => UiLanguage;
  loadFactory: () => NoteEditorFactory | Promise<NoteEditorFactory>;
  onChanged?: () => void;
}) {
  let controller: NoteEditorController | null = null;
  let inflight: Promise<NoteEditorController> | null = null;
  let disposed = false;
  let openSeq = 0;

  async function ensureController(): Promise<NoteEditorController> {
    if (controller) return controller;
    if (!inflight) {
      inflight = Promise.resolve(deps.loadFactory())
        .then((factory) => {
          const created = factory({
            getLanguage: deps.getLanguage,
            onChanged: deps.onChanged,
          });
          if (disposed) {
            created.dispose();
            throw new Error('note editor disposed');
          }
          controller = created;
          return created;
        })
        .catch((error) => {
          inflight = null;
          throw error;
        });
    }
    return inflight;
  }

  async function open(request: NoteEditorOpenRequest): Promise<void> {
    if (disposed) return;
    const seq = ++openSeq;
    const editor = await ensureController();
    if (disposed || seq !== openSeq) return;
    await editor.open(request);
  }

  function close(): void {
    openSeq += 1;
    controller?.close();
  }

  function dispose(): void {
    disposed = true;
    openSeq += 1;
    controller?.dispose();
    controller = null;
    inflight = null;
  }

  return {
    open,
    close,
    dispose,
    isLoaded: () => controller !== null,
    isOpen: () => controller?.isOpen() ?? false,
  };
}

export interface AuthorNotesDeps {
  getLanguage: () => UiLanguage;
  isModuleEnabled: () => boolean;
  getNoteIndex: () => AccountNoteIndex;
  getInteraction?: (handle: string) => InteractionSummary | null;
  getUserId?: (handle: string) => string | undefined;
  onEditRequest: (request: NoteEditorOpenRequest) => void;
  now?: () => number;
}

export function createAuthorNotes(deps: AuthorNotesDeps) {
  const now = deps.now ?? (() => Date.now());
  let settings: CrmSettings = { ...DEFAULT_CRM_SETTINGS };

  const hovercard = createHovercard({
    resolve(target) {
      const chip = target.closest<HTMLElement>(`.${NOTE_CHIP_CLASS}`);
      if (chip) {
        const handle = chip.getAttribute(NOTE_HANDLE_ATTR) ?? '';
        const index = deps.getNoteIndex();
        const note = findAccountNote(index, handle, deps.getUserId?.(handle));
        if (!note) return null;
        return {
          anchor: chip,
          content: buildNoteHoverContent(
            note,
            index,
            deps.getInteraction?.(handle) ?? null,
            deps.getLanguage(),
          ),
        };
      }

      const crmNoteBtn = target.closest<HTMLElement>('.fs-crm-note-btn.has-note');
      if (crmNoteBtn) {
        const handle = crmNoteBtn.getAttribute('data-fs-crm-note-handle') ?? '';
        const index = deps.getNoteIndex();
        const note = findAccountNote(index, handle, deps.getUserId?.(handle));
        if (!note) return null;
        return {
          anchor: crmNoteBtn,
          content: buildNoteHoverContent(
            note,
            index,
            deps.getInteraction?.(handle) ?? null,
            deps.getLanguage(),
          ),
        };
      }

      const convLink = target.closest<HTMLElement>('.fs-crm-conv-link');
      if (convLink) {
        const handle = convLink.getAttribute('data-fs-crm-conv-handle') ?? '';
        if (!handle) return null;
        const index = deps.getNoteIndex();
        const note = findAccountNote(index, handle, deps.getUserId?.(handle));
        return {
          anchor: convLink,
          content: buildConversationHoverContent(
            handle,
            deps.getInteraction?.(handle) ?? null,
            note?.previousHandles,
            deps.getLanguage(),
            now(),
          ),
        };
      }

      return null;
    },
  });

  function decorate(article: Element, rawHandle: string): void {
    const handle = rawHandle.trim().replace(/^@+/, '').toLowerCase();
    const nameArea = findTweetAuthorArea(article);
    const existing = nameArea?.querySelector<HTMLElement>(`.${NOTE_CHIP_CLASS}`);
    const active = deps.isModuleEnabled() && settings.timelineNoteChips;
    const index = deps.getNoteIndex();
    const xUserId = deps.getUserId?.(handle);
    const note = active && handle ? findAccountNote(index, handle, xUserId) : null;
    const row = nameArea ? findAuthorMetaRow(nameArea) : null;

    if (!note || !row) {
      existing?.remove();
      return;
    }

    const { color, text } = noteChipPresentation(note, index, settings.noteDisplayMode);
    const key = `${handle}|${color}|${text}`;
    const aiMark = row.querySelector(':scope > .fs-ai-mark');

    let chip = existing;
    if (!chip || chip.parentElement !== row) {
      chip?.remove();
      const button = document.createElement('button');
      button.type = 'button';
      button.className = NOTE_CHIP_CLASS;
      chip = button;
      const dot = document.createElement('span');
      dot.className = 'fs-note-dot';
      const label = document.createElement('span');
      label.className = 'fs-note-text';
      chip.append(dot, label);
      chip.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const targetHandle = chip!.getAttribute(NOTE_HANDLE_ATTR) ?? '';
        if (!targetHandle) return;
        hovercard.hide();
        deps.onEditRequest({
          handle: targetHandle,
          anchor: chip,
          ...(deps.getUserId?.(targetHandle) ? { xUserId: deps.getUserId(targetHandle) } : {}),
          contextUrl: location.href,
        });
      });
      if (aiMark) row.insertBefore(chip, aiMark);
      else row.appendChild(chip);
    } else if (aiMark && aiMark.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING) {
      row.insertBefore(chip, aiMark);
    }

    if (chip.getAttribute(NOTE_KEY_ATTR) === key) return;
    chip.setAttribute(NOTE_KEY_ATTR, key);
    chip.setAttribute(NOTE_HANDLE_ATTR, handle);
    chip.setAttribute('data-fs-tag-color', color);
    const labelEl = chip.querySelector('.fs-note-text');
    if (labelEl) labelEl.textContent = text;
  }

  function refreshAll(): void {
    for (const article of document.querySelectorAll(tweetSelectors.article)) {
      if (!article.isConnected) continue;
      const identity = extractTweetIdentity(article);
      if (identity) decorate(article, identity.author.handle);
    }
  }

  function clearAll(): void {
    hovercard.hide();
    for (const node of document.querySelectorAll(`.${NOTE_CHIP_CLASS}`)) node.remove();
  }

  function setSettings(next: CrmSettings): void {
    settings = next;
    if (deps.isModuleEnabled() && settings.timelineNoteChips) refreshAll();
    else clearAll();
  }

  function dispose(): void {
    hovercard.unlisten();
    clearAll();
  }

  return {
    decorate,
    refreshAll,
    clearAll,
    setSettings,
    listenHover: hovercard.listen,
    hideHover: hovercard.hide,
    dispose,
  };
}

export type AuthorNotes = ReturnType<typeof createAuthorNotes>;
