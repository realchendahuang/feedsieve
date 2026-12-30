// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SAVED_SEARCH_QUERY,
  type SavedSearchChannel,
  type SavedSearchQuery,
} from '../settings/saved-searches';
import { DEFAULT_SEARCH_ASSIST_PREFS } from '../settings/search-assist';
import { createSearchAssistDialog } from './search-assist-dialog';
import {
  SEARCH_ASSIST_BACKDROP_CLASS,
  SEARCH_ASSIST_TRIGGER_CLASS,
  SEARCH_CHANNELS_CARD_CLASS,
} from './search-assist-shared';
import {
  createSearchAssistTrigger,
  type SearchAssist,
  type SearchAssistTriggerDeps,
  type SearchChannelsStoreAdapter,
} from './search-assist-trigger';

function createSearchAssist(deps: Omit<SearchAssistTriggerDeps, 'loadDialog'>): SearchAssist {
  return createSearchAssistTrigger({
    ...deps,
    loadDialog: () => createSearchAssistDialog,
  });
}

let assist: SearchAssist | null = null;

afterEach(() => {
  assist?.stop();
  assist = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

function mountDom(): HTMLFormElement {
  document.body.innerHTML = `
    <div data-testid="sidebarColumn">
      <form role="search">
        <div data-testid="SearchBox_Search_Input_label">
          <input data-testid="SearchBox_Search_Input" type="search" aria-label="Search">
        </div>
      </form>
    </div>`;
  return document.querySelector<HTMLFormElement>('form[role="search"]')!;
}

function makeMemoryChannelsStore(initial: SavedSearchChannel[] = []): {
  adapter: SearchChannelsStoreAdapter;
  getAll: () => SavedSearchChannel[];
} {
  let list: SavedSearchChannel[] = initial.map((item) => ({
    ...item,
    query: { ...item.query },
  }));
  let seq = initial.length;
  const subs = new Set<(channels: SavedSearchChannel[]) => void>();
  const notify = (): void => {
    const snap = list.map((item) => ({ ...item, query: { ...item.query } }));
    for (const fn of subs) fn(snap);
  };
  return {
    getAll: () => list,
    adapter: {
      load: async () => list.map((item) => ({ ...item, query: { ...item.query } })),
      subscribe: (fn) => {
        subs.add(fn);
        return () => subs.delete(fn);
      },
      create: async (input) => {
        seq += 1;
        const channel: SavedSearchChannel = {
          id: `ch-${seq}`,
          name: input.name.trim(),
          color: input.color,
          query: { ...input.query },
          createdAt: seq * 100,
          updatedAt: seq * 100,
        };
        list = [...list, channel];
        notify();
        return { ok: true, channel, channels: list };
      },
      update: async (id, patch) => {
        const idx = list.findIndex((item) => item.id === id);
        if (idx === -1) return { ok: false, error: 'not_found' };
        const prev = list[idx]!;
        const updated: SavedSearchChannel = {
          ...prev,
          name: patch.name ?? prev.name,
          color: patch.color ?? prev.color,
          query: patch.query ? { ...patch.query } : prev.query,
          updatedAt: prev.updatedAt + 1,
        };
        list = [...list.slice(0, idx), updated, ...list.slice(idx + 1)];
        notify();
        return { ok: true, channel: updated, channels: list };
      },
      remove: async (id) => {
        list = list.filter((item) => item.id !== id);
        notify();
        return list;
      },
      move: async (id, delta) => {
        const idx = list.findIndex((item) => item.id === id);
        const target = idx + delta;
        if (idx === -1 || target < 0 || target >= list.length) return list;
        const copy = [...list];
        const [item] = copy.splice(idx, 1);
        copy.splice(target, 0, item!);
        list = copy;
        notify();
        return list;
      },
    },
  };
}

function create(options: {
  enabled?: boolean;
  sidebarChannelsEnabled?: boolean;
  path?: string;
  search?: string;
  opened: string[];
  tabs: string[];
  language?: 'zh' | 'en';
  channelsStore?: SearchChannelsStoreAdapter;
}): SearchAssist {
  const defaultStore = makeMemoryChannelsStore().adapter;
  assist = createSearchAssist({
    getLanguage: () => options.language ?? 'zh',
    isEnabled: () => options.enabled ?? true,
    isSidebarChannelsEnabled: () => options.sidebarChannelsEnabled ?? true,
    getPath: () => options.path ?? '/kim',
    getSearch: () => options.search ?? '',
    openUrl: (url) => options.opened.push(url),
    openTab: (url) => options.tabs.push(url),
    loadPrefs: async () => ({ ...DEFAULT_SEARCH_ASSIST_PREFS }),
    savePrefs: async () => undefined,
    channelsStore: options.channelsStore ?? defaultStore,
  });
  assist.tick();
  return assist;
}

function trigger(): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>(`.${SEARCH_ASSIST_TRIGGER_CLASS}`)!;
}

function dialog(): HTMLElement {
  return document.querySelector<HTMLElement>(`.${SEARCH_ASSIST_BACKDROP_CLASS}`)!;
}

function open(): void {
  trigger().click();
}

function field(name: string): HTMLInputElement {
  return dialog().querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
}

function select(name: string): HTMLSelectElement {
  return dialog().querySelector<HTMLSelectElement>(`select[name="${name}"]`)!;
}

function setInput(name: string, value: string): void {
  const input = field(name);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function setSelect(name: string, value: string): void {
  const element = select(name);
  element.value = value;
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

function setCheck(name: string, checked: boolean): void {
  const input = field(name);
  input.checked = checked;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('搜索框高级搜索弹窗', () => {
  it('入口在搜索胶囊里，点开是居中弹窗', () => {
    mountDom();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs });

    expect(trigger()).not.toBeNull();
    expect(trigger().parentElement?.getAttribute('data-testid')).toBe(
      'SearchBox_Search_Input_label',
    );
    expect(dialog()).toBeNull();

    open();
    expect(dialog()).not.toBeNull();
    expect(dialog().querySelector('.fs-adv-dialog')).not.toBeNull();
    expect(dialog().textContent).toContain('高级搜索');
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
  });

  it('表单的每一项都拼成对应的 X 运算符', () => {
    mountDom();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs });
    open();

    setInput('allWords', 'AI Agent');
    setInput('exactPhrase', 'machine learning');
    setInput('anyWords', 'LLM GPT');
    setInput('noneWords', 'crypto');
    setInput('hashtags', '#AI');
    setSelect('language', 'zh');
    setInput('from', 'realchendahuang');
    setInput('to', 'someone');
    setInput('mention', 'other');
    setInput('since', '2025-01-01');
    setInput('until', '2025-12-31');
    setInput('minReplies', '100');
    setInput('minRetweets', '50');
    setInput('minLikes', '3,000');
    setSelect('content', 'images');
    setSelect('replies', 'exclude');
    setCheck('excludeRetweets', true);
    setCheck('verifiedOnly', true);
    setInput('near', 'New York');
    setInput('within', '10');
    setSelect('unit', 'mi');
    setInput('raw', 'list:123');
    setSelect('sort', 'live');

    dialog().querySelector<HTMLButtonElement>('.fs-adv-go')!.click();

    expect(opened).toHaveLength(1);
    const url = new URL(opened[0]!);
    expect(url.origin + url.pathname).toBe('https://x.com/search');
    expect(url.searchParams.get('q')).toBe(
      'AI Agent "machine learning" (LLM OR GPT) -crypto #AI lang:zh from:realchendahuang ' +
        'to:someone @other since:2025-01-01 until:2025-12-31 min_replies:100 min_retweets:50 ' +
        'min_faves:3000 filter:images -filter:replies -filter:retweets filter:verified ' +
        'near:"New York" within:10mi list:123',
    );
    expect(url.searchParams.get('f')).toBe('live');
    // 搜完自动收起
    expect(dialog()).toBeNull();
  });

  it('博主主页打开时「来自博主」自动带入当前账号', () => {
    mountDom();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs, path: '/kim' });
    open();
    expect(field('from').value).toBe('kim');
  });

  it('不在主页时「来自博主」留空', () => {
    mountDom();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs, path: '/home' });
    open();
    expect(field('from').value).toBe('');
  });

  it('Google 搜索只带关键词、博主和日期，剥掉 X 运算符', () => {
    mountDom();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs });
    open();

    setInput('allWords', 'AI');
    setInput('from', 'kim');
    setInput('minLikes', '3000');
    setInput('since', '2025-01-01');
    setInput('until', '2025-06-30');
    dialog().querySelector<HTMLButtonElement>('.fs-adv-google')!.click();

    expect(tabs).toHaveLength(1);
    const url = new URL(tabs[0]!);
    const query = url.searchParams.get('q') ?? '';
    expect(query).toContain('site:x.com/kim/status');
    expect(query).toContain('AI');
    expect(query).not.toContain('min_faves');
    expect(url.searchParams.get('tbs')).toBe('cdr:1,cd_min:1/1/2025,cd_max:6/30/2025');
  });

  it('重置会清空表单并重新打开弹窗', () => {
    mountDom();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs });
    open();
    setInput('allWords', 'AI');
    setInput('from', 'someone');

    dialog().querySelector<HTMLButtonElement>('.fs-adv-reset')!.click();

    expect(dialog()).not.toBeNull();
    expect(field('allWords').value).toBe('');
    expect(field('from').value).toBe('');
  });

  it('没有条件时搜索按钮禁用，填了才启用；重置后重新禁用', () => {
    mountDom();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs, path: '/' });
    open();

    const button = (selector: string) => dialog().querySelector<HTMLButtonElement>(selector)!;
    expect(button('.fs-adv-go').disabled).toBe(true);
    expect(button('.fs-adv-google').disabled).toBe(true);

    setInput('allWords', 'AI');
    expect(button('.fs-adv-go').disabled).toBe(false);
    expect(button('.fs-adv-google').disabled).toBe(false);

    button('.fs-adv-reset').click();
    expect(button('.fs-adv-go').disabled).toBe(true);
    expect(button('.fs-adv-google').disabled).toBe(true);
  });

  it('Tab 焦点在弹窗里循环，不跑到 X 页面上', () => {
    mountDom();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs });
    open();

    const root = dialog().querySelector('.fs-adv-dialog')!;
    const first = dialog().querySelector<HTMLElement>('.fs-adv-help')!;
    const last = dialog().querySelector<HTMLButtonElement>('.fs-adv-go')!;
    expect(first.textContent).toBe('!');

    last.focus();
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(first);

    first.focus();
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
    expect(document.activeElement).toBe(last);
  });

  it('点背景、关闭按钮或 Esc 都会收起', () => {
    mountDom();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs });

    open();
    dialog().dispatchEvent(new Event('click', { bubbles: true }));
    expect(dialog()).toBeNull();

    open();
    dialog().querySelector<HTMLButtonElement>('.fs-adv-close')!.click();
    expect(dialog()).toBeNull();

    open();
    dialog()
      .querySelector('.fs-adv-dialog')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dialog()).toBeNull();
  });

  it('滚动锁只接管自己设的那份，不会覆盖页面已有的锁', () => {
    mountDom();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs });

    // 正常情况：打开时锁住，关闭后还回原值
    document.body.style.overflow = '';
    open();
    expect(document.body.style.overflow).toBe('hidden');
    dialog().querySelector<HTMLButtonElement>('.fs-adv-close')!.click();
    expect(document.body.style.overflow).toBe('');

    // X 自己已经锁了（例如图片查看器开着）：我们不动它，关掉弹窗也不能解开
    document.body.style.overflow = 'hidden';
    open();
    dialog().querySelector<HTMLButtonElement>('.fs-adv-close')!.click();
    expect(document.body.style.overflow).toBe('hidden');
    document.body.style.overflow = '';
  });

  it('每个分组和入口都有小问号，悬停能看到「福滤娃」和关闭位置', () => {
    vi.useFakeTimers();
    mountDom();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs });
    open();

    const tips = dialog().querySelectorAll('[data-fs-tip]');
    expect(tips.length).toBeGreaterThanOrEqual(7);
    expect(trigger().getAttribute('data-fs-tip-title') ?? '').toContain('福滤娃');

    tips[0]!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    vi.advanceTimersByTime(200);
    const card = document.querySelector('.fs-hovercard');
    expect(card?.textContent ?? '').toContain('福滤娃');
    expect(card?.textContent ?? '').toContain('设置 › 通用 › 搜索框高级搜索');
  });

  it('关掉开关后把入口撤掉并收起弹窗', () => {
    mountDom();
    const opened: string[] = [];
    const tabs: string[] = [];
    let enabled = true;
    assist = createSearchAssist({
      getLanguage: () => 'zh',
      isEnabled: () => enabled,
      getPath: () => '/kim',
      getSearch: () => '',
      openUrl: (url) => opened.push(url),
      openTab: (url) => tabs.push(url),
      loadPrefs: async () => ({ ...DEFAULT_SEARCH_ASSIST_PREFS }),
      savePrefs: async () => undefined,
    });
    open();
    expect(assist.isOpen()).toBe(true);

    enabled = false;
    assist.tick();
    expect(document.querySelector(`.${SEARCH_ASSIST_TRIGGER_CLASS}`)).toBeNull();
    expect(document.querySelector(`.${SEARCH_ASSIST_BACKDROP_CLASS}`)).toBeNull();
  });

  it('X 换掉侧栏节点后，下一次巡检把入口补回去', () => {
    mountDom();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs });
    expect(assist!.mounted()).toBe(true);

    document.body.innerHTML = `
      <div data-testid="sidebarColumn">
        <form role="search">
          <div data-testid="SearchBox_Search_Input_label">
            <input data-testid="SearchBox_Search_Input" type="search" aria-label="Search">
          </div>
        </form>
      </div>`;
    assist!.tick();

    expect(assist!.mounted()).toBe(true);
    expect(trigger().parentElement?.getAttribute('data-testid')).toBe(
      'SearchBox_Search_Input_label',
    );
  });

  it('无 sidebarColumn 与 SearchBox testid 的新版搜索栏仍能挂载高级搜索入口', () => {
    document.body.innerHTML = `
      <aside>
        <form role="search">
          <label class="search-capsule">
            <input type="search" aria-label="搜索" />
          </label>
        </form>
      </aside>`;
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs });
    expect(assist!.mounted()).toBe(true);
    expect(trigger().parentElement?.classList.contains('search-capsule')).toBe(true);
  });
});

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('常驻频道（Saved Searches）', () => {
  it('0 频道冷启动不渲染右侧栏卡片；弹窗顶部给 3 个示范模板，点击填表并可保存成常驻频道', async () => {
    document.body.innerHTML = `
      <div data-testid="sidebarColumn">
        <div id="stack">
          <div id="fixed-shell" style="position: fixed">
            <form role="search">
              <div data-testid="SearchBox_Search_Input_label">
                <input data-testid="SearchBox_Search_Input" type="search">
              </div>
            </form>
          </div>
          <div style="display: none" id="hidden-spacer"></div>
          <div data-plasmo-shadow-container="1"></div>
          <section role="region" id="trends"><h2>有什么新鲜事</h2></section>
        </div>
      </div>`;
    const store = makeMemoryChannelsStore();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs, path: '/home', channelsStore: store.adapter });
    await flushMicrotasks();

    // 0 频道不渲染右侧栏卡片
    expect(assist!.channelsMounted()).toBe(false);
    expect(document.querySelector(`.${SEARCH_CHANNELS_CARD_CLASS}`)).toBeNull();

    // 打开弹窗展示 3 个示范模板
    open();
    const templates = dialog().querySelectorAll<HTMLButtonElement>('.fs-adv-tpl');
    expect(templates).toHaveLength(3);

    // 点第一个模板：回填表单并展开保存条，此时尚未落盘
    templates[0]!.click();
    expect(store.getAll()).toHaveLength(0);
    expect(field('allWords').value).toBe('AI Agent');
    expect(select('timeRange').value).toBe('7d');
    const saveInput = dialog().querySelector<HTMLInputElement>('.fs-adv-save-input');
    expect(saveInput?.value).toBe('中文 AI 高赞');

    // 点确认保存 -> 落盘 + 右侧栏自动挂载在常规流卡片栈顶部（fixed 搜索壳与 plasmo 占位之后）
    dialog().querySelector<HTMLButtonElement>('.fs-adv-save-confirm')!.click();
    await flushMicrotasks();

    expect(store.getAll()).toHaveLength(1);
    expect(assist!.channelsMounted()).toBe(true);
    const card = document.querySelector<HTMLElement>(`.${SEARCH_CHANNELS_CARD_CLASS}`)!;
    expect(card.parentElement?.id).toBe('stack');
    expect(card.nextElementSibling?.id).toBe('trends');
    expect(card.closest('#fixed-shell')).toBeNull();
  });

  it('/search 页侧栏无搜索框时仍能走路径 B 挂载，并正确高亮当前激活频道与支持 SPA / 中键点击', async () => {
    document.body.innerHTML = `
      <div data-testid="primaryColumn">
        <form role="search"><label><input type="search" /></label></form>
      </div>
      <div data-testid="sidebarColumn">
        <div id="search-stack">
          <div id="filters-card"><div role="radiogroup">搜索过滤</div></div>
          <section role="region" id="trends"><h2>有什么新鲜事</h2></section>
        </div>
      </div>`;
    const q: SavedSearchQuery = {
      ...DEFAULT_SAVED_SEARCH_QUERY,
      allWords: 'AI Agent',
      language: 'zh',
      timeRange: '7d',
      followsOnly: true,
      sort: 'top',
    };
    const store = makeMemoryChannelsStore([
      { id: 'c1', name: '中文 AI 关注圈', color: 'emerald', query: q, createdAt: 1, updatedAt: 1 },
    ]);
    const opened: string[] = [];
    const tabs: string[] = [];
    create({
      opened,
      tabs,
      path: '/search',
      search: `?q=${encodeURIComponent('AI Agent lang:zh within_time:7d filter:follows')}&src=typed_query`,
      channelsStore: store.adapter,
    });
    await flushMicrotasks();

    const card = document.querySelector<HTMLElement>(`.${SEARCH_CHANNELS_CARD_CLASS}`)!;
    expect(card).not.toBeNull();
    expect(card.parentElement?.id).toBe('search-stack');
    expect(card.nextElementSibling?.id).toBe('filters-card');

    const chip = card.querySelector<HTMLAnchorElement>('.fs-ch-chip')!;
    expect(chip.getAttribute('data-active')).toBe('true');

    // 左键 SPA 导航
    chip.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    expect(opened).toHaveLength(1);
    expect(opened[0]).toContain('within_time%3A7d');
    expect(opened[0]).toContain('filter%3Afollows');

    // Ctrl / Meta 修饰键不拦截（交给浏览器新标签页）
    chip.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true }),
    );
    chip.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true }),
    );
    expect(opened).toHaveLength(1);
  });

  it('在博主主页自动带入 from 时，「仅限 @handle」默认不勾选防误绑；手动勾选或改写 from 后才保留', async () => {
    mountDom();
    const store = makeMemoryChannelsStore();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs, path: '/kim', channelsStore: store.adapter });
    await flushMicrotasks();

    open();
    expect(field('from').value).toBe('kim');
    setInput('allWords', 'AI Agent');

    // 点存为常驻频道：出现未勾选的 includeAutoFrom
    dialog().querySelector<HTMLButtonElement>('.fs-adv-save-btn')!.click();
    const autoFromCheck = dialog().querySelector<HTMLInputElement>(
      'input[name="includeAutoFrom"]',
    )!;
    expect(autoFromCheck).not.toBeNull();
    expect(autoFromCheck.checked).toBe(false);

    const nameInput = dialog().querySelector<HTMLInputElement>('.fs-adv-save-input')!;
    nameInput.value = '全网 AI';
    nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    dialog().querySelector<HTMLButtonElement>('.fs-adv-save-confirm')!.click();
    await flushMicrotasks();

    expect(store.getAll()[0]?.query.from).toBe('');

    // 退出编辑态恢复主页草稿（from 仍为自动带入的 kim）后，再存一条并显式勾选 includeAutoFrom -> 保留 from: 'kim'
    dialog().querySelector<HTMLButtonElement>('.fs-adv-reset')!.click();
    dialog().querySelector<HTMLButtonElement>('.fs-adv-save-btn')!.click();
    const autoFromCheck2 = dialog().querySelector<HTMLInputElement>(
      'input[name="includeAutoFrom"]',
    )!;
    expect(autoFromCheck2).not.toBeNull();
    autoFromCheck2.checked = true;
    autoFromCheck2.dispatchEvent(new Event('change', { bubbles: true }));
    const nameInput2 = dialog().querySelector<HTMLInputElement>('.fs-adv-save-input')!;
    nameInput2.value = 'Kim 的 AI';
    nameInput2.dispatchEvent(new Event('input', { bubbles: true }));
    dialog().querySelector<HTMLButtonElement>('.fs-adv-save-confirm')!.click();
    await flushMicrotasks();

    expect(store.getAll()[1]?.query.from).toBe('kim');
  });

  it('/search 页弹窗头部提供「导入当前搜索」，点击回填 raw 与排序并展开保存条', async () => {
    mountDom();
    const store = makeMemoryChannelsStore();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({
      opened,
      tabs,
      path: '/search',
      search: '?q=AI+min_faves%3A500+-filter%3Areplies&f=live',
      channelsStore: store.adapter,
    });
    await flushMicrotasks();

    open();
    const importBtn = dialog().querySelector<HTMLButtonElement>('.fs-adv-import-btn');
    expect(importBtn).not.toBeNull();
    importBtn!.click();

    expect(field('raw').value).toBe('AI min_faves:500 -filter:replies');
    expect(select('sort').value).toBe('live');
    expect(dialog().querySelector('.fs-adv-save-bar')).not.toBeNull();
  });

  it('弹窗内支持编辑、换色、排序、二次确认删除、一键直达与分层 Esc', async () => {
    mountDom();
    const store = makeMemoryChannelsStore([
      {
        id: 'c1',
        name: '频道一',
        color: 'blue',
        query: { ...DEFAULT_SAVED_SEARCH_QUERY, allWords: 'alpha', timeRange: '7d' },
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'c2',
        name: '频道二',
        color: 'amber',
        query: { ...DEFAULT_SAVED_SEARCH_QUERY, allWords: 'beta', timeRange: '30d' },
        createdAt: 2,
        updatedAt: 2,
      },
    ]);
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs, path: '/home', channelsStore: store.adapter });
    await flushMicrotasks();

    open();
    // 点击顶部芯片进入编辑态
    const chips = dialog().querySelectorAll<HTMLButtonElement>('.fs-adv-chip');
    expect(chips).toHaveLength(2);
    chips[0]!.click();
    expect(field('allWords').value).toBe('alpha');

    // 点击「→」把频道一移到第二位
    const orderBtns = dialog().querySelectorAll<HTMLButtonElement>('.fs-adv-order-btn');
    expect(orderBtns).toHaveLength(2);
    orderBtns[1]!.click();
    await flushMicrotasks();
    expect(store.getAll().map((c) => c.id)).toEqual(['c2', 'c1']);

    // 更新频道名称与颜色
    dialog().querySelector<HTMLButtonElement>('.fs-adv-update-btn')!.click();
    const input = dialog().querySelector<HTMLInputElement>('.fs-adv-save-input')!;
    input.value = '频道一改名';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    dialog().querySelector<HTMLButtonElement>('.fs-adv-color-dot[data-fs-color="rose"]')!.click();

    // 分层 Esc：先收起保存条而不关闭弹窗
    dialog()
      .querySelector('.fs-adv-dialog')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dialog()).not.toBeNull();
    expect(dialog().querySelector('.fs-adv-save-bar')).toBeNull();

    // 再次打开更新并确认保存
    dialog().querySelector<HTMLButtonElement>('.fs-adv-update-btn')!.click();
    const inputAgain = dialog().querySelector<HTMLInputElement>('.fs-adv-save-input')!;
    inputAgain.value = '频道一改名';
    inputAgain.dispatchEvent(new Event('input', { bubbles: true }));
    dialog().querySelector<HTMLButtonElement>('.fs-adv-color-dot[data-fs-color="rose"]')!.click();
    dialog().querySelector<HTMLButtonElement>('.fs-adv-save-confirm')!.click();
    await flushMicrotasks();

    expect(store.getAll().find((c) => c.id === 'c1')?.name).toBe('频道一改名');
    expect(store.getAll().find((c) => c.id === 'c1')?.color).toBe('rose');

    // 删除需要二次确认：点第一次进入 armed 态不删除，点第二次才删除
    const delBtn = dialog().querySelector<HTMLButtonElement>('.fs-adv-danger')!;
    delBtn.click();
    await flushMicrotasks();
    expect(store.getAll()).toHaveLength(2);
    dialog().querySelector<HTMLButtonElement>('.fs-adv-danger[data-armed="true"]')!.click();
    await flushMicrotasks();
    expect(store.getAll().map((c) => c.id)).toEqual(['c2']);

    // 点击芯片右侧 ↗ 直接执行搜索
    dialog().querySelector<HTMLButtonElement>('.fs-adv-chip-run')!.click();
    expect(opened).toHaveLength(1);
    expect(opened[0]).toContain('beta');
    expect(opened[0]).toContain('within_time%3A30d');
  });

  it('仅关闭右侧栏常驻频道开关时，隐藏侧栏卡片但保留搜索框入口与弹窗频道条', async () => {
    document.body.innerHTML = `
      <div data-testid="sidebarColumn">
        <div id="stack">
          <form role="search">
            <div data-testid="SearchBox_Search_Input_label">
              <input data-testid="SearchBox_Search_Input" type="search">
            </div>
          </form>
          <section role="region"><h2>有什么新鲜事</h2></section>
        </div>
      </div>`;
    const store = makeMemoryChannelsStore([
      {
        id: 'c1',
        name: '频道一',
        color: 'blue',
        query: { ...DEFAULT_SAVED_SEARCH_QUERY, allWords: 'AI' },
        createdAt: 1,
        updatedAt: 1,
      },
    ]);
    let sidebarEnabled = true;
    const opened: string[] = [];
    const tabs: string[] = [];
    assist = createSearchAssist({
      getLanguage: () => 'zh',
      isEnabled: () => true,
      isSidebarChannelsEnabled: () => sidebarEnabled,
      getPath: () => '/home',
      getSearch: () => '',
      openUrl: (url) => opened.push(url),
      openTab: (url) => tabs.push(url),
      loadPrefs: async () => ({ ...DEFAULT_SEARCH_ASSIST_PREFS }),
      savePrefs: async () => undefined,
      channelsStore: store.adapter,
    });
    assist.tick();
    await flushMicrotasks();

    expect(assist.channelsMounted()).toBe(true);
    sidebarEnabled = false;
    assist.tick();
    expect(assist.channelsMounted()).toBe(false);
    expect(assist.mounted()).toBe(true);

    open();
    expect(dialog().querySelectorAll('.fs-adv-chip')).toHaveLength(1);
  });

  it('在 document 层按 Escape 关闭弹窗并恢复触发器焦点，重置原地重建不闪遮罩', async () => {
    mountDom();
    const opened: string[] = [];
    const tabs: string[] = [];
    create({ opened, tabs });
    const btn = trigger();
    btn.focus();
    open();
    setInput('allWords', 'typescript');
    expect(field('allWords').value).toBe('typescript');

    // 重置原地清空，不销毁弹窗打开状态
    dialog().querySelector<HTMLButtonElement>('.fs-adv-reset')!.click();
    expect(assist!.isOpen()).toBe(true);
    expect(field('allWords').value).toBe('');

    // 即使焦点不在弹窗内，按 Escape 依然关闭并还原触发器焦点
    (document.activeElement as HTMLElement | null)?.blur?.();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(assist!.isOpen()).toBe(false);
    expect(document.activeElement).toBe(btn);
  });

  it('无已存频道与无预设时展示 1.5px 矢量图标空态与直达操作，弹窗图标统一为 1.5px SVG', () => {
    const dlg = createSearchAssistDialog({
      getLanguage: () => 'zh',
      isEnabled: () => true,
      getPath: () => '/home',
      getSearch: () => '',
      openUrl: vi.fn(),
      openTab: vi.fn(),
      loadPrefs: async () => ({ ...DEFAULT_SEARCH_ASSIST_PREFS }),
      savePrefs: async () => undefined,
      getChannels: () => [],
      getTemplates: () => [],
    });
    dlg.open();

    const root = document.querySelector<HTMLElement>(`.${SEARCH_ASSIST_BACKDROP_CLASS}`)!;
    expect(root.querySelector('.fs-adv-close svg')?.getAttribute('stroke-width')).toBe('1.5');
    expect(root.querySelector('.fs-adv-empty-state svg')?.getAttribute('stroke-width')).toBe('1.5');
    expect(root.querySelector('.fs-adv-empty-state')?.textContent).toContain('暂无常驻频道');

    const cta = root.querySelector<HTMLButtonElement>('[data-fs-empty-cta]')!;
    expect(cta.getAttribute('data-fs-empty-mode')).toBe('build');
    cta.click();
    const wordsInput = root.querySelector<HTMLInputElement>('input[name="allWords"]')!;
    expect(document.activeElement).toBe(wordsInput);

    // 填完条件后 CTA 自动切为「存为首个频道」，点击直达保存条
    wordsInput.value = 'Tone UI';
    wordsInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(cta.getAttribute('data-fs-empty-mode')).toBe('save');
    cta.click();
    expect(document.querySelector('.fs-adv-save-bar')).not.toBeNull();
    dlg.stop();
  });
});
