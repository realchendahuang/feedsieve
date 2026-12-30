// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildAccountNoteIndex,
  type AccountNoteIndex,
  type AccountNotesStore,
} from '../crm/account-notes';
import { PROFILE_LINE_CLASS } from '../insight/profile-insight';
import { createAuthorNotes, NOTE_CHIP_CLASS, noteChipPresentation } from './author-notes';
import { createNoteEditorPopover, NOTE_POPOVER_CLASS } from './note-editor-popover';
import { findProfileHeaderAnchor } from './profile-anchor';
import { createProfileCrm, PROFILE_CRM_CLASS } from './profile-crm';

function makeIndex(store: AccountNotesStore): AccountNoteIndex {
  return buildAccountNoteIndex(store);
}

function renderProfileDom(handle: string, withProfileLine = false): void {
  document.body.innerHTML = [
    '<div data-testid="primaryColumn">',
    '  <div data-testid="UserName"><span>Alice</span><span>@' + handle + '</span></div>',
    '  <div data-testid="UserProfileHeader_Items"><span>Joined 2020</span></div>',
    withProfileLine ? `  <button class="${PROFILE_LINE_CLASS}">人气行</button>` : '',
    '</div>',
  ].join('');
}

function renderTweetArticle(handle: string): HTMLElement {
  const article = document.createElement('article');
  article.setAttribute('data-testid', 'tweet');
  article.innerHTML = [
    '<div data-testid="User-Name">',
    `  <div><a href="/${handle}"><span>Display</span></a></div>`,
    `  <div><div><a href="/${handle}"><span>@${handle}</span></a></div><span>·</span><a href="/${handle}/status/123"><time datetime="2026-11-24T00:00:00Z">1h</time></a></div>`,
    '</div>',
  ].join('');
  document.body.appendChild(article);
  return article;
}

describe('profile-crm, author-notes, and note-editor-popover DOM behavior', () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  afterEach(() => {
    document.body.replaceChildren();
  });

  it('mounts .fs-profile-crm independently or right after .fs-profile-line with native <a> conversation link', async () => {
    renderProfileDom('alice', true);
    const index = makeIndex({
      tags: {
        t1: { id: 't1', label: '朋友', color: 'teal', createdAt: 1, updatedAt: 1 },
      },
      notes: {
        'u:99': {
          id: 'u:99',
          handle: 'alice',
          previousHandles: ['alice_old'],
          xUserId: '99',
          alias: '阿丽',
          tagIds: ['t1'],
          note: '产品设计大佬',
          createdAt: 1,
          updatedAt: 2,
        },
      },
    });
    const onEditRequest = vi.fn();
    const crm = createProfileCrm({
      getLanguage: () => 'zh',
      isEnabled: () => true,
      getSelfHandle: () => 'me',
      getNoteIndex: () => index,
      getUserId: () => '99',
      requestInteraction: async () => ({
        handle: 'alice',
        meToThem: 2,
        themToMe: 3,
        firstAt: 100,
        lastAt: 200,
        recent: [],
        seenPostIds: ['1'],
      }),
      onEditRequest,
      getPath: () => '/alice',
    });

    crm.tick();
    await new Promise((r) => setTimeout(r, 0));

    const bar = document.querySelector<HTMLElement>(`.${PROFILE_CRM_CLASS}`);
    expect(bar).not.toBeNull();
    // 紧跟在 .fs-profile-line 正下方，不抢位
    expect(bar!.previousElementSibling?.classList.contains(PROFILE_LINE_CLASS)).toBe(true);
    expect(bar!.textContent).toContain('阿丽');
    expect(bar!.textContent).toContain('朋友');
    expect(bar!.textContent).toContain('曾用 @alice_old');

    const convLink = bar!.querySelector<HTMLAnchorElement>('.fs-crm-conv-link');
    expect(convLink).not.toBeNull();
    expect(convLink!.target).toBe('_blank');
    expect(convLink!.rel).toContain('noopener');
    expect(convLink!.textContent).toBe('对话 5 次');
    const url = new URL(convLink!.href);
    expect(url.searchParams.get('f')).toBe('live');
    expect(url.searchParams.get('q')).toContain('to:alice_old');

    bar!.querySelector<HTMLButtonElement>('.fs-crm-note-btn')!.click();
    expect(onEditRequest).toHaveBeenCalledTimes(1);
    expect(onEditRequest.mock.calls[0]?.[0]).toMatchObject({ handle: 'alice', xUserId: '99' });

    crm.stop();
    expect(document.querySelector(`.${PROFILE_CRM_CLASS}`)).toBeNull();
  });

  it('omits conversation link on own profile', () => {
    renderProfileDom('me', false);
    const crm = createProfileCrm({
      getLanguage: () => 'zh',
      isEnabled: () => true,
      getSelfHandle: () => 'me',
      getNoteIndex: () => makeIndex({ notes: {}, tags: {} }),
      requestInteraction: async () => null,
      onEditRequest: vi.fn(),
      getPath: () => '/me',
    });
    crm.tick();
    expect(document.querySelector(`.${PROFILE_CRM_CLASS}`)).not.toBeNull();
    expect(document.querySelector('.fs-crm-conv-link')).toBeNull();
    expect(document.querySelector('.fs-crm-note-btn')?.textContent).toBe('+ 记备注');
    crm.stop();
  });

  it('injects zero DOM for unnoted authors and recycles timeline note chips cleanly', () => {
    const index = makeIndex({
      tags: {
        t1: { id: 't1', label: 'AI 博主', color: 'blue', createdAt: 1, updatedAt: 1 },
      },
      notes: {
        'h:alice': {
          id: 'h:alice',
          handle: 'alice',
          alias: '小爱',
          tagIds: ['t1'],
          note: '写得很好',
          createdAt: 1,
          updatedAt: 2,
        },
      },
    });
    expect(noteChipPresentation(index.list[0]!, index, 'alias_first')).toEqual({
      color: 'blue',
      text: '小爱',
    });
    expect(noteChipPresentation(index.list[0]!, index, 'tag_first')).toEqual({
      color: 'blue',
      text: 'AI 博主 · 小爱',
    });

    const onEditRequest = vi.fn();
    const authorNotes = createAuthorNotes({
      getLanguage: () => 'zh',
      isModuleEnabled: () => true,
      getNoteIndex: () => index,
      onEditRequest,
    });

    // 未备注账号：零注入
    const article = renderTweetArticle('stranger');
    authorNotes.decorate(article, 'stranger');
    expect(article.querySelector(`.${NOTE_CHIP_CLASS}`)).toBeNull();

    // 同一 article 被虚拟列表复用给已备注作者 alice：挂出胶囊
    authorNotes.decorate(article, 'alice');
    const chip = article.querySelector<HTMLButtonElement>(`.${NOTE_CHIP_CLASS}`);
    expect(chip).not.toBeNull();
    expect(chip!.getAttribute('data-fs-tag-color')).toBe('blue');
    expect(chip!.textContent).toBe('小爱');

    chip!.click();
    expect(onEditRequest).toHaveBeenCalledWith(expect.objectContaining({ handle: 'alice' }));

    // 再复用回未备注作者：自动拆除胶囊
    authorNotes.decorate(article, 'other_stranger');
    expect(article.querySelector(`.${NOTE_CHIP_CLASS}`)).toBeNull();
    authorNotes.dispose();
  });

  it('opens note-editor-popover, creates a tag, attaches context url, and saves via callbacks', async () => {
    const saveNote = vi.fn(async () => null);
    const saveTag = vi.fn(async ({ label, color }: { label: string; color: 'blue' }) => ({
      id: 'tag_new',
      label,
      color,
      createdAt: 1,
      updatedAt: 1,
    }));
    const onChanged = vi.fn();

    const editor = createNoteEditorPopover({
      getLanguage: () => 'zh',
      loadStore: async () => ({ notes: {}, tags: {} }),
      saveNote,
      saveTag: saveTag as never,
      onChanged,
    });

    await editor.open({
      handle: 'alice',
      xUserId: '123',
      contextUrl: 'https://x.com/alice/status/456',
    });
    expect(editor.isOpen()).toBe(true);
    const panel = document.querySelector(`.${NOTE_POPOVER_CLASS}`)!;
    expect(panel).not.toBeNull();

    // 填入备注名与正文
    const inputs = panel.querySelectorAll<HTMLInputElement>('input[type="text"]');
    inputs[0]!.value = '阿丽·设计';
    inputs[0]!.dispatchEvent(new Event('input'));
    const textarea = panel.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = '在播客里看到';
    textarea.dispatchEvent(new Event('input'));

    // 点击「填入当前页」
    panel.querySelector<HTMLButtonElement>('.fs-np-link-btn')!.click();
    // 添加新标签
    inputs[1]!.value = '设计';
    panel.querySelector<HTMLButtonElement>('.fs-np-mini-btn')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(saveTag).toHaveBeenCalledWith({ label: '设计', color: 'blue' });

    // 保存
    panel.querySelector<HTMLButtonElement>('.fs-np-primary-btn')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(saveNote).toHaveBeenCalledWith(
      expect.objectContaining({
        handle: 'alice',
        xUserId: '123',
        alias: '阿丽·设计',
        tagIds: ['tag_new'],
        metFromUrl: 'https://x.com/alice/status/456',
        note: '在播客里看到',
      }),
    );
    expect(editor.isOpen()).toBe(false);
    expect(onChanged).toHaveBeenCalled();
  });

  it('guards async open races, shows inline retry feedback on save error, and auto-disarms delete', async () => {
    vi.useFakeTimers();
    try {
      let resolveFirst!: (store: AccountNotesStore) => void;
      const firstLoad = new Promise<AccountNotesStore>((resolve) => {
        resolveFirst = resolve;
      });
      const existingNote = {
        id: 'h:bob',
        handle: 'bob',
        alias: '老鲍',
        tagIds: [],
        note: '旧备注',
        createdAt: 1,
        updatedAt: 2,
      };
      const loadStore = vi
        .fn()
        .mockReturnValueOnce(firstLoad)
        .mockResolvedValueOnce({ notes: { 'h:bob': existingNote }, tags: {} });
      const saveNote = vi
        .fn()
        .mockRejectedValueOnce(new Error('quota'))
        .mockResolvedValueOnce(existingNote);

      const editor = createNoteEditorPopover({
        getLanguage: () => 'zh',
        loadStore,
        saveNote: saveNote as never,
      });

      const firstOpen = editor.open({ handle: 'alice' });
      const secondOpen = editor.open({ handle: 'bob' });
      await secondOpen;
      resolveFirst({ notes: {}, tags: {} });
      await firstOpen;

      // 只有最后一次 open 生效，不出现重复浮层
      const panels = document.querySelectorAll(`.${NOTE_POPOVER_CLASS}`);
      expect(panels).toHaveLength(1);
      expect(panels[0]!.textContent).toContain('@bob');

      // 删除二次确认 3 秒自动撤防
      const delBtn = panels[0]!.querySelector<HTMLButtonElement>('.fs-np-danger-btn')!;
      delBtn.click();
      expect(delBtn.classList.contains('is-armed')).toBe(true);
      vi.advanceTimersByTime(3_000);
      expect(delBtn.classList.contains('is-armed')).toBe(false);

      // 保存失败显示内联错误且保留面板，再次点击可重试成功
      const saveBtn = panels[0]!.querySelector<HTMLButtonElement>('.fs-np-primary-btn')!;
      saveBtn.click();
      await vi.waitFor(() =>
        expect(panels[0]!.querySelector<HTMLElement>('.fs-np-feedback')?.hidden).toBe(false),
      );
      expect(panels[0]!.querySelector('.fs-np-feedback')?.textContent).toContain('保存失败');
      expect(editor.isOpen()).toBe(true);

      saveBtn.click();
      await vi.waitFor(() => expect(editor.isOpen()).toBe(false));
      expect(saveNote).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders 1.5px SVG empty states with direct CTAs for unnoted/untagged accounts and recovers from load error', async () => {
    const loadStore = vi
      .fn()
      .mockRejectedValueOnce(new Error('storage error'))
      .mockResolvedValueOnce({ notes: {}, tags: {} });

    const editor = createNoteEditorPopover({
      getLanguage: () => 'zh',
      loadStore,
    });

    await editor.open({ handle: 'fresh_user' });
    let panel = document.querySelector<HTMLElement>(`.${NOTE_POPOVER_CLASS}`)!;
    expect(panel.querySelector('.fs-np-close svg')?.getAttribute('stroke-width')).toBe('1.5');

    // 读取失败时给出内联错误提示和直达重试按钮
    const feedback = panel.querySelector<HTMLElement>('.fs-np-feedback')!;
    expect(feedback.hidden).toBe(false);
    expect(feedback.textContent).toContain('读取备注失败');
    feedback.querySelector<HTMLButtonElement>('.fs-np-empty-cta')!.click();
    await new Promise((r) => setTimeout(r, 0));

    panel = document.querySelector<HTMLElement>(`.${NOTE_POPOVER_CLASS}`)!;
    expect(panel.querySelector<HTMLElement>('.fs-np-feedback')?.hidden).toBe(true);

    // 无备注空态条 + 无标签空态条均含 1.5px SVG 与直达聚焦 CTA
    const emptyBar = panel.querySelector<HTMLElement>('.fs-np-empty-bar')!;
    expect(emptyBar.hidden).toBe(false);
    expect(emptyBar.querySelector('svg')?.getAttribute('stroke-width')).toBe('1.5');
    const tagsEmpty = panel.querySelector<HTMLElement>('.fs-np-tags-empty')!;
    expect(tagsEmpty.querySelector('svg')?.getAttribute('stroke-width')).toBe('1.5');

    const inputs = panel.querySelectorAll<HTMLInputElement>('input[type="text"]');
    tagsEmpty.querySelector<HTMLButtonElement>('.fs-np-empty-cta')!.click();
    expect(document.activeElement).toBe(inputs[1]);

    emptyBar.querySelector<HTMLButtonElement>('.fs-np-empty-cta')!.click();
    expect(document.activeElement).toBe(inputs[0]);

    // 开始输入后无备注空态条自动隐藏
    inputs[0]!.value = '新朋友';
    inputs[0]!.dispatchEvent(new Event('input'));
    expect(emptyBar.hidden).toBe(true);

    editor.dispose();
  });

  it('findProfileHeaderAnchor 忽略 data-base-ui-portal 悬停卡并支持 2026-12 x-web /about 兜底', () => {
    document.body.innerHTML = `
      <div data-base-ui-portal="">
        <div id="hover-stats">
          <a href="/alice/following">10 正在关注</a>
          <a href="/alice/verified_followers">20 关注者</a>
        </div>
      </div>
      <main>
        <div id="real-profile-stats">
          <a href="/alice/following">10 正在关注</a>
          <a href="/alice/verified_followers">20 关注者</a>
        </div>
      </main>`;
    expect(findProfileHeaderAnchor('alice')?.id).toBe('real-profile-stats');

    document.body.innerHTML = `
      <main>
        <div id="about-row"><a href="/alice/about">2024 年加入</a></div>
      </main>`;
    expect(findProfileHeaderAnchor('alice')?.id).toBe('about-row');
  });
});
