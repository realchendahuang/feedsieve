/**
 * 博主主页资料卡下的「关系与备注条」（轻壳，常驻内容脚本）。
 *
 * - 位置：紧跟共享资料卡锚点（若「主页人气行」.fs-profile-line 已开启，则排在它正下方），
 *   两个功能完全解耦；
 * - 「历史对话」渲染为原生 <a target="_blank" rel="noopener noreferrer">，零风控、零消息白名单、
 *   支持中键/Cmd+Click 新标签打开，并在目标存在曾用名时自动补全 to:old_handle；
 * - 「记备注 / 编辑」点击后才经 onEditRequest 按需加载 chunks/lazy-note-editor.js。
 */
import { profileFromPath } from '@feedsieve/x-adapter';
import { findAccountNote, type AccountNote, type AccountNoteIndex } from '../crm/account-notes';
import { asInteractionSummary, type InteractionSummary } from '../crm/interaction-memory';
import type { HoverContent } from '../insight/hovercard';
import { PROFILE_LINE_CLASS } from '../insight/profile-insight';
import type { UiLanguage } from '../platform/i18n';
import { conversationSearchUrl, readDomSelfHandle } from '../search/conversations';
import type { NoteEditorOpenRequest } from './note-editor-popover';
import { findProfileHeaderAnchor } from './profile-anchor';

export const PROFILE_CRM_CLASS = 'fs-profile-crm';
const CRM_KEY_ATTR = 'data-fs-crm-key';

const COPY = {
  zh: {
    addNote: '+ 记备注',
    editNote: '编辑备注',
    conversations: '历史对话',
    conversationsCount: (n: number) => `对话 ${n} 次`,
    was: (old: string) => `曾用 @${old}`,
    convTitle: (handle: string) => `我和 @${handle} 的历史对话`,
    convCounts: '已记录交集',
    convCountsVal: (me: number, them: number) => `我回 TA ${me} · TA 回我 ${them}`,
    convLast: '最近互动',
    convAliases: (list: string[]) => `含曾用名搜索：${list.map((h) => `@${h}`).join('、')}`,
    convEmptyNote:
      '点击打开 X 最新搜索（零风控，不额外请求接口）；结果页内容会自动沉淀进本机互动记忆',
    convFoot: '点击在 X 查看全部来往回复（按最新排序）',
    dirMe: '我：',
    dirThem: 'TA：',
    noteTitle: (handle: string, alias?: string) => (alias ? `${alias} · @${handle}` : `@${handle}`),
    noteAlias: '备注名',
    noteTags: '标签',
    noteMetFrom: '认识来源',
    noteWas: '曾用名',
    noteUpdated: '更新于',
    noteFoot: '私密备注仅存本机 · 点击编辑',
    daysAgo: (d: number) => (d <= 0 ? '今天' : `${d} 天前`),
  },
  en: {
    addNote: '+ Note',
    editNote: 'Edit note',
    conversations: 'Conversations',
    conversationsCount: (n: number) => `${n} chats`,
    was: (old: string) => `was @${old}`,
    convTitle: (handle: string) => `Conversations with @${handle}`,
    convCounts: 'Recorded',
    convCountsVal: (me: number, them: number) => `You ${me} · Them ${them}`,
    convLast: 'Last reply',
    convAliases: (list: string[]) =>
      `Includes previous handles: ${list.map((h) => `@${h}`).join(', ')}`,
    convEmptyNote:
      'Opens native X search (Latest, zero extra API calls); replies seen on that page are saved locally',
    convFoot: 'Click to view full conversation history on X (Latest)',
    dirMe: 'Me: ',
    dirThem: 'Them: ',
    noteTitle: (handle: string, alias?: string) => (alias ? `${alias} · @${handle}` : `@${handle}`),
    noteAlias: 'Alias',
    noteTags: 'Tags',
    noteMetFrom: 'Met from',
    noteWas: 'Previously',
    noteUpdated: 'Updated',
    noteFoot: 'Stored locally only · Click to edit',
    daysAgo: (d: number) => (d <= 0 ? 'Today' : `${d}d ago`),
  },
} as const;

function formatRelativeDay(ts: number, now: number, language: UiLanguage): string {
  const days = Math.max(0, Math.floor((now - ts) / (24 * 60 * 60 * 1_000)));
  return COPY[language].daysAgo(days);
}

/** 构造私密备注的悬停卡内容（供资料卡与时间线胶囊共用）。 */
export function buildNoteHoverContent(
  note: AccountNote,
  index: AccountNoteIndex,
  interaction: InteractionSummary | null,
  language: UiLanguage,
): HoverContent {
  const t = COPY[language];
  const rows: HoverContent['rows'] = [];
  if (note.alias) rows.push([t.noteAlias, note.alias]);
  const tagLabels = note.tagIds
    .map((id) => index.tagsById.get(id)?.label)
    .filter((label): label is string => Boolean(label));
  if (tagLabels.length > 0) rows.push([t.noteTags, tagLabels.join(' · ')]);
  if (note.metFrom) rows.push([t.noteMetFrom, note.metFrom]);
  if (note.previousHandles?.length) {
    rows.push([t.noteWas, note.previousHandles.map((h) => `@${h}`).join(', ')]);
  }
  if (interaction && interaction.meToThem + interaction.themToMe > 0) {
    rows.push([t.convCounts, t.convCountsVal(interaction.meToThem, interaction.themToMe)]);
  }
  if (note.updatedAt > 0) {
    rows.push([
      t.noteUpdated,
      new Date(note.updatedAt).toLocaleDateString(language === 'zh' ? 'zh-CN' : 'en'),
    ]);
  }
  const notes: string[] = [];
  if (note.note) {
    notes.push(note.note.length > 240 ? `${note.note.slice(0, 240)}…` : note.note);
  }
  return {
    title: t.noteTitle(note.handle, note.alias),
    rows,
    ...(notes.length > 0 ? { notes } : {}),
    footer: t.noteFoot,
  };
}

/** 构造「历史对话」入口的悬停卡内容。 */
export function buildConversationHoverContent(
  handle: string,
  interaction: InteractionSummary | null,
  previousHandles: readonly string[] | undefined,
  language: UiLanguage,
  now: number,
): HoverContent {
  const t = COPY[language];
  const rows: HoverContent['rows'] = [];
  const notes: string[] = [];
  const total = interaction ? interaction.meToThem + interaction.themToMe : 0;
  if (interaction && total > 0) {
    rows.push([t.convCounts, t.convCountsVal(interaction.meToThem, interaction.themToMe)]);
    if (interaction.lastAt > 0) {
      rows.push([t.convLast, formatRelativeDay(interaction.lastAt, now, language)]);
    }
    for (const sample of interaction.recent.slice(0, 3)) {
      if (!sample.snippet) continue;
      const prefix = sample.dir === 'me' ? t.dirMe : t.dirThem;
      const text = sample.snippet.length > 64 ? `${sample.snippet.slice(0, 64)}…` : sample.snippet;
      notes.push(`${prefix}${text}`);
    }
  } else {
    notes.push(t.convEmptyNote);
  }
  if (previousHandles?.length) {
    notes.push(t.convAliases(previousHandles.slice(0, 2)));
  }
  return {
    title: t.convTitle(handle),
    rows,
    notes,
    footer: t.convFoot,
  };
}

function truncateText(text: string, max: number): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > max ? `${oneLine.slice(0, max)}…` : oneLine;
}

export interface ProfileCrmDeps {
  getLanguage: () => UiLanguage;
  isEnabled: () => boolean;
  getSelfHandle: () => string | null;
  getNoteIndex: () => AccountNoteIndex;
  getUserId?: (handle: string) => string | undefined;
  requestInteraction: (handle: string) => Promise<unknown>;
  onEditRequest: (request: NoteEditorOpenRequest) => void;
  getPath?: () => string;
  now?: () => number;
}

function removeProfileCrmBar(): void {
  for (const node of document.querySelectorAll(`.${PROFILE_CRM_CLASS}`)) node.remove();
}

export function createProfileCrm(deps: ProfileCrmDeps) {
  const getPath = deps.getPath ?? (() => location.pathname);
  const now = deps.now ?? (() => Date.now());

  let currentHandle: string | null = null;
  const interactions = new Map<string, InteractionSummary | null>();
  const inflight = new Set<string>();

  function fetchInteraction(handle: string, force = false): void {
    if (!force && (interactions.has(handle) || inflight.has(handle))) return;
    inflight.add(handle);
    void deps
      .requestInteraction(handle)
      .then((raw) => {
        interactions.set(handle, asInteractionSummary(raw));
        if (currentHandle === handle) ensureBar();
      })
      .catch(() => undefined)
      .finally(() => {
        inflight.delete(handle);
      });
  }

  function getInteraction(handle: string): InteractionSummary | null {
    return interactions.get(handle.toLowerCase()) ?? null;
  }

  function refreshInteractionFor(handles?: readonly string[]): void {
    if (!handles) {
      interactions.clear();
      if (currentHandle && deps.isEnabled()) {
        fetchInteraction(currentHandle, true);
      }
      return;
    }
    const lowerSet = new Set(handles.map((h) => h.toLowerCase()));
    for (const h of lowerSet) interactions.delete(h);
    if (currentHandle && lowerSet.has(currentHandle)) {
      fetchInteraction(currentHandle, true);
    }
  }

  function ensureBar(): void {
    const profile = profileFromPath(getPath());
    const handle = profile?.handle ?? null;
    if (!handle || !deps.isEnabled()) {
      removeProfileCrmBar();
      return;
    }

    const baseAnchor = findProfileHeaderAnchor(handle);
    if (!baseAnchor?.parentElement) return;
    // 若「主页人气行」存在且紧贴锚点，则排在它正下方，两者互不抢位
    const nextSibling = baseAnchor.nextElementSibling;
    const anchor = nextSibling?.classList.contains(PROFILE_LINE_CLASS) ? nextSibling : baseAnchor;

    const language = deps.getLanguage();
    const t = COPY[language];
    const index = deps.getNoteIndex();
    const xUserId = deps.getUserId?.(handle);
    const note = findAccountNote(index, handle, xUserId);
    const self = deps.getSelfHandle() ?? readDomSelfHandle();
    const convUrl =
      self && self !== handle
        ? conversationSearchUrl(self, handle, { targetAliases: note?.previousHandles })
        : null;
    const interaction = getInteraction(handle);
    const totalInteractions = interaction ? interaction.meToThem + interaction.themToMe : 0;

    const tagsKey = (note?.tagIds ?? [])
      .map((id) => {
        const tag = index.tagsById.get(id);
        return tag ? `${tag.id}:${tag.label}:${tag.color}` : '';
      })
      .filter(Boolean)
      .join(',');
    const renderKey = [
      language,
      handle,
      note?.id ?? '',
      note?.updatedAt ?? 0,
      note?.alias ?? '',
      tagsKey,
      note?.note.slice(0, 30) ?? '',
      note?.previousHandles?.[0] ?? '',
      convUrl ?? '',
      totalInteractions,
    ].join('|');

    let bar = document.querySelector<HTMLDivElement>(`.${PROFILE_CRM_CLASS}`);
    if (!bar || bar.previousElementSibling !== anchor) {
      bar?.remove();
      bar = document.createElement('div');
      bar.className = PROFILE_CRM_CLASS;
      bar.addEventListener('click', (event) => event.stopPropagation());
      anchor.after(bar);
    }

    if (bar.getAttribute(CRM_KEY_ATTR) === renderKey) return;
    bar.setAttribute(CRM_KEY_ATTR, renderKey);
    bar.replaceChildren();

    // 1. 备注按钮（已有备注显示彩色标签 + 备注名/摘要，无备注显示轻量「+ 记备注」）
    const noteBtn = document.createElement('button');
    noteBtn.type = 'button';
    noteBtn.className = `fs-crm-note-btn${note ? ' has-note' : ''}`;
    noteBtn.setAttribute('data-fs-crm-note-handle', handle);
    if (note) {
      const visibleTags = note.tagIds
        .map((id) => index.tagsById.get(id))
        .filter((tag): tag is NonNullable<typeof tag> => Boolean(tag))
        .slice(0, 2);
      for (const tag of visibleTags) {
        const pill = document.createElement('span');
        pill.className = 'fs-note-pill';
        pill.setAttribute('data-fs-tag-color', tag.color);
        const dot = document.createElement('span');
        dot.className = 'fs-note-dot';
        const label = document.createElement('span');
        label.textContent = tag.label;
        pill.append(dot, label);
        noteBtn.appendChild(pill);
      }
      const summary = note.alias
        ? note.alias
        : note.note
          ? truncateText(note.note, 22)
          : note.metFrom
            ? truncateText(note.metFrom, 20)
            : visibleTags.length === 0
              ? t.editNote
              : '';
      if (summary) {
        const text = document.createElement('span');
        text.className = note.alias ? 'fs-crm-alias' : 'fs-crm-snippet';
        text.textContent = summary;
        noteBtn.appendChild(text);
      }
    } else {
      noteBtn.textContent = t.addNote;
    }
    noteBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      deps.onEditRequest({
        handle,
        anchor: noteBtn,
        ...(xUserId ? { xUserId } : {}),
        contextUrl: location.href,
      });
    });
    bar.appendChild(noteBtn);

    // 2. 历史对话原生链接（仅非自己主页且已知 selfHandle 时显示）
    if (convUrl) {
      const convLink = document.createElement('a');
      convLink.className = `fs-crm-conv-link${totalInteractions > 0 ? ' has-history' : ''}`;
      convLink.href = convUrl;
      convLink.target = '_blank';
      convLink.rel = 'noopener noreferrer';
      convLink.setAttribute('data-fs-crm-conv-handle', handle);
      convLink.textContent =
        totalInteractions > 0 ? t.conversationsCount(totalInteractions) : t.conversations;
      convLink.addEventListener('click', (event) => {
        event.stopPropagation();
      });
      bar.appendChild(convLink);
    }

    // 3. 曾用名轻提示
    if (note?.previousHandles?.length) {
      const prev = document.createElement('span');
      prev.className = 'fs-crm-prev';
      prev.textContent = t.was(note.previousHandles[0]!);
      bar.appendChild(prev);
    }
  }

  function tick(): void {
    const next = profileFromPath(getPath())?.handle ?? null;
    if (next !== currentHandle) {
      currentHandle = next;
      removeProfileCrmBar();
      if (currentHandle && deps.isEnabled()) {
        fetchInteraction(currentHandle);
      }
    }
    ensureBar();
  }

  function stop(): void {
    currentHandle = null;
    removeProfileCrmBar();
  }

  return {
    tick,
    ensureBar,
    stop,
    getInteraction,
    refreshInteractionFor,
    now,
  };
}

export type ProfileCrm = ReturnType<typeof createProfileCrm>;
