// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SEARCH_ASSIST_PREFS } from '../settings/search-assist';
import { SEARCH_ASSIST_TRIGGER_CLASS } from './search-assist-shared';
import { createSearchAssistTrigger, type SearchAssist } from './search-assist-trigger';

let assist: SearchAssist | null = null;

afterEach(() => {
  assist?.stop();
  assist = null;
  document.body.innerHTML = '';
});

function mountAssist(): SearchAssist {
  assist = createSearchAssistTrigger({
    getLanguage: () => 'zh',
    isEnabled: () => true,
    isSidebarChannelsEnabled: () => false,
    getPath: () => '/home',
    getSearch: () => '',
    loadPrefs: async () => ({ ...DEFAULT_SEARCH_ASSIST_PREFS }),
    savePrefs: async () => undefined,
    channelsStore: {
      load: async () => [],
      subscribe: () => () => undefined,
    },
    loadDialog: vi.fn(async () => () => ({
      ready: async () => undefined,
      open: vi.fn(),
      close: vi.fn(),
      syncLocation: vi.fn(),
      syncChannels: vi.fn(),
      syncBackdrop: vi.fn(),
      reopenForLanguage: vi.fn(),
      isOpen: () => false,
      stop: vi.fn(),
    })),
  });
  return assist;
}

describe('search-assist-trigger 挂载锚点', () => {
  it('2026-12 x-web 搜索框优先锚定到 [data-slot="xds-combobox-input-group"] 末尾并与原生清除按钮对齐', () => {
    document.body.innerHTML = `
      <div role="complementary">
        <form role="search">
          <label class="outer-label">
            <div data-slot="xds-combobox-input-group" id="xds-group">
              <span class="search-icon"></span>
              <input data-testid="SearchBox_Search_Input" type="search" aria-label="Search" />
              <button type="button" id="native-clear" aria-label="Clear"></button>
            </div>
          </label>
        </form>
      </div>`;

    const instance = mountAssist();
    expect(instance.mounted()).toBe(true);

    const group = document.getElementById('xds-group')!;
    const trigger = document.querySelector<HTMLButtonElement>(`.${SEARCH_ASSIST_TRIGGER_CLASS}`)!;
    expect(trigger.parentElement).toBe(group);
    expect(group.lastElementChild).toBe(trigger);
    expect(trigger.previousElementSibling?.id).toBe('native-clear');

    // 动态插入新清除按钮后，tick 保持入口对齐在 group 末尾
    const dynamicClear = document.createElement('button');
    dynamicClear.id = 'dynamic-clear';
    group.appendChild(dynamicClear);
    instance.tick();
    expect(group.lastElementChild).toBe(trigger);
    expect(trigger.previousElementSibling?.id).toBe('dynamic-clear');
  });

  it('保留旧版 SearchBox_Search_Input_label、label 与 input 父容器兜底', () => {
    document.body.innerHTML = `
      <div data-testid="sidebarColumn">
        <form role="search">
          <div data-testid="SearchBox_Search_Input_label" id="legacy-label">
            <input data-testid="SearchBox_Search_Input" type="search" />
          </div>
        </form>
      </div>`;
    const legacy = mountAssist();
    expect(document.querySelector(`.${SEARCH_ASSIST_TRIGGER_CLASS}`)?.parentElement?.id).toBe(
      'legacy-label',
    );
    legacy.stop();

    document.body.innerHTML = `
      <aside>
        <form role="search">
          <label id="plain-label"><input type="search" /></label>
        </form>
      </aside>`;
    const plainLabel = mountAssist();
    expect(document.querySelector(`.${SEARCH_ASSIST_TRIGGER_CLASS}`)?.parentElement?.id).toBe(
      'plain-label',
    );
    plainLabel.stop();

    document.body.innerHTML = `
      <aside>
        <form role="search">
          <div id="bare-parent"><input type="search" /></div>
        </form>
      </aside>`;
    const bare = mountAssist();
    expect(document.querySelector(`.${SEARCH_ASSIST_TRIGGER_CLASS}`)?.parentElement?.id).toBe(
      'bare-parent',
    );
    bare.stop();
  });

  it('无 form 包裹的 XDS combobox 搜索壳也能挂载，并拦截 pointerdown 防止触发原生下拉框', () => {
    document.body.innerHTML = `
      <aside>
        <div role="search">
          <div data-slot="xds-combobox-input-group" id="xds-no-form">
            <input role="combobox" data-slot="xds-combobox-input" type="search" />
          </div>
        </div>
      </aside>`;
    const instance = mountAssist();
    expect(instance.mounted()).toBe(true);

    const group = document.getElementById('xds-no-form')!;
    const trigger = document.querySelector<HTMLButtonElement>(`.${SEARCH_ASSIST_TRIGGER_CLASS}`)!;
    expect(trigger.parentElement).toBe(group);

    let parentSawPointerDown = false;
    group.addEventListener('pointerdown', () => {
      parentSawPointerDown = true;
    });
    const ev = new Event('pointerdown', { bubbles: true, cancelable: true });
    trigger.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(parentSawPointerDown).toBe(false);
    instance.stop();
  });
});
