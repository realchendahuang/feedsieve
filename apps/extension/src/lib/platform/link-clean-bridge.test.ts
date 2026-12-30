// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installLinkCleanBridge,
  LINK_CLEAN_BRIDGE_MARKER,
  LINK_CLEAN_CONFIG_EVENT,
  parseLinkCleanConfig,
  type LinkCleanBridge,
  type LinkCleanBridgeWindow,
} from './link-clean-bridge';

function dispatchConfig(detail: unknown): void {
  document.dispatchEvent(
    new CustomEvent(LINK_CLEAN_CONFIG_EVENT, {
      detail: typeof detail === 'string' ? detail : JSON.stringify(detail),
    }),
  );
}

function renderXdsMenu(): { item: HTMLElement; ownItem: HTMLElement } {
  const menu = document.createElement('div');
  menu.setAttribute('data-slot', 'xds-menu-content');
  menu.innerHTML = `
    <div data-slot="xds-menu-item" role="menuitem" class="native">复制链接</div>
    <div data-slot="xds-menu-item" role="menuitem" data-fs-share-item="" class="own">复制为 Markdown</div>
  `;
  document.body.appendChild(menu);
  return {
    item: menu.querySelector<HTMLElement>('.native')!,
    ownItem: menu.querySelector<HTMLElement>('.own')!,
  };
}

describe('parseLinkCleanConfig', () => {
  it('只接受合法模式与白名单预览域名，拒绝伪造域名', () => {
    expect(
      parseLinkCleanConfig(JSON.stringify({ mode: 'strip', previewHost: 'fixupx.com' })),
    ).toEqual({
      mode: 'strip',
      previewHost: 'fixupx.com',
    });
    expect(
      parseLinkCleanConfig(JSON.stringify({ mode: 'preview', previewHost: 'evil.example.com' })),
    ).toEqual({
      mode: 'preview',
      previewHost: null,
    });
    expect(parseLinkCleanConfig(JSON.stringify({ mode: 'unknown' }))).toBeNull();
    expect(parseLinkCleanConfig('{broken')).toBeNull();
  });
});

describe('installLinkCleanBridge', () => {
  let bridge: LinkCleanBridge | null = null;
  let originalWriteText: ReturnType<typeof vi.fn>;
  let clipboardProto: { writeText: (text: string) => Promise<void> };
  let clipboardObj: { writeText?: (text: string) => Promise<void> };
  let fakeWin: LinkCleanBridgeWindow;

  beforeEach(() => {
    document.body.innerHTML = '';
    originalWriteText = vi.fn().mockResolvedValue(undefined);
    clipboardProto = { writeText: originalWriteText as unknown as (text: string) => Promise<void> };
    clipboardObj = Object.create(clipboardProto) as {
      writeText?: (text: string) => Promise<void>;
    };
    fakeWin = {
      navigator: { clipboard: clipboardObj },
      getSelection: () => null,
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (id) => window.clearTimeout(id),
    };
  });

  afterEach(() => {
    bridge?.detach();
    bridge = null;
    vi.useRealTimers();
  });

  it('xweb 模式：点原生菜单项瞬间单次武装 writeText，清洗后立即还原原型', async () => {
    bridge = installLinkCleanBridge({ window: fakeWin, document });
    // 幂等安装
    expect(installLinkCleanBridge({ window: fakeWin, document })).toBe(bridge);
    expect(fakeWin[LINK_CLEAN_BRIDGE_MARKER]).toBe(bridge);

    dispatchConfig({ mode: 'strip', previewHost: 'fixupx.com' });
    const { item } = renderXdsMenu();

    // 模拟 X 的 React 处理器在点击冒泡阶段调用 navigator.clipboard.writeText
    item.addEventListener('click', () => {
      void clipboardObj.writeText!('https://x.com/alice/status/123?s=20&t=track123');
    });

    // 点击前不挂任何 own property
    expect(Object.prototype.hasOwnProperty.call(clipboardObj, 'writeText')).toBe(false);

    item.click();

    expect(originalWriteText).toHaveBeenCalledWith('https://x.com/alice/status/123');
    expect(bridge.state.cleaned).toBe(1);
    // 调用完立刻还原原型链，不常驻污染 navigator.clipboard
    expect(Object.prototype.hasOwnProperty.call(clipboardObj, 'writeText')).toBe(false);
    expect(clipboardObj.writeText).toBe(originalWriteText);

    // 随后页面其它地方复制不会被误改
    await clipboardObj.writeText!('https://x.com/alice/status/456?s=20');
    expect(originalWriteText).toHaveBeenLastCalledWith('https://x.com/alice/status/456?s=20');
  });

  it('preview 模式可将推文转为白名单预览域，且不改写个人主页与伪造域名', () => {
    bridge = installLinkCleanBridge({ window: fakeWin, document });
    dispatchConfig({ mode: 'preview', previewHost: 'fxtwitter.com' });
    const { item } = renderXdsMenu();

    let payload = 'https://x.com/alice/status/999?s=20&t=abc';
    item.addEventListener('click', () => {
      void clipboardObj.writeText!(payload);
    });

    item.click();
    expect(originalWriteText).toHaveBeenLastCalledWith('https://fxtwitter.com/alice/status/999');

    // 个人主页链接只去参不换域
    payload = 'https://x.com/alice?s=21&t=abc';
    item.click();
    expect(originalWriteText).toHaveBeenLastCalledWith('https://x.com/alice');

    // 尝试投毒伪造域名：被 MAIN world 过滤为 null，退回仅去参
    dispatchConfig({ mode: 'preview', previewHost: 'phishing.example.com' });
    payload = 'https://x.com/alice/status/888?s=20';
    item.click();
    expect(originalWriteText).toHaveBeenLastCalledWith('https://x.com/alice/status/888');
  });

  it('点非复制类菜单项时在同帧宏任务自动撤防；点自家菜单项不武装', async () => {
    vi.useFakeTimers();
    bridge = installLinkCleanBridge({ window: fakeWin, document });
    dispatchConfig({ mode: 'strip', previewHost: 'fixupx.com' });
    const { item, ownItem } = renderXdsMenu();

    // 自家项不武装
    ownItem.click();
    expect(Object.prototype.hasOwnProperty.call(clipboardObj, 'writeText')).toBe(false);

    // 原生非复制项：点击后武装，0ms 自动撤防
    item.click();
    expect(Object.prototype.hasOwnProperty.call(clipboardObj, 'writeText')).toBe(true);
    vi.runAllTimers();
    expect(Object.prototype.hasOwnProperty.call(clipboardObj, 'writeText')).toBe(false);
  });

  it('rweb 模式：点原生菜单项触发同步 copy 事件时通过 clipboardData 清洗选区', () => {
    fakeWin.getSelection = () => ({ toString: () => 'https://x.com/bob/status/777?s=20&t=xyz' });
    bridge = installLinkCleanBridge({ window: fakeWin, document });
    dispatchConfig({ mode: 'strip', previewHost: 'fixupx.com' });

    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.innerHTML = '<div role="menuitem" class="rweb-copy">复制链接</div>';
    document.body.appendChild(menu);
    const item = menu.querySelector<HTMLElement>('.rweb-copy')!;

    const setData = vi.fn();
    let prevented = false;
    item.addEventListener('click', () => {
      const copyEvent = new Event('copy', { cancelable: true }) as ClipboardEvent;
      Object.defineProperty(copyEvent, 'clipboardData', { value: { setData } });
      document.dispatchEvent(copyEvent);
      prevented = copyEvent.defaultPrevented;
    });

    item.click();
    expect(setData).toHaveBeenCalledWith('text/plain', 'https://x.com/bob/status/777');
    expect(prevented).toBe(true);
    expect(bridge.state.cleaned).toBe(1);
  });

  it('兼容新版 xweb 异步/pointerup 触发与窄屏 sheetDialog，并支持 textarea 选区回退', () => {
    vi.useFakeTimers();
    bridge = installLinkCleanBridge({ window: fakeWin, document });
    dispatchConfig({ mode: 'strip', previewHost: 'fixupx.com' });

    // 1. pointerup 触发 + 异步 50ms 后才调用 writeText（如 React 异步过渡）
    const { item } = renderXdsMenu();
    item.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    vi.advanceTimersByTime(50);
    void clipboardObj.writeText!(
      'https://x.com/realchendahuang/status/2124884610110853535?a=keHJmjAjPAMkVzo2Ckc&s=20',
    );
    expect(originalWriteText).toHaveBeenLastCalledWith(
      'https://x.com/realchendahuang/status/2124884610110853535',
    );
    expect(Object.prototype.hasOwnProperty.call(clipboardObj, 'writeText')).toBe(false);

    // 2. 窄屏 sheetDialog + textarea 临时元素执行 copy
    const sheet = document.createElement('div');
    sheet.setAttribute('data-testid', 'sheetDialog');
    sheet.innerHTML = '<button class="sheet-copy">复制链接</button>';
    document.body.appendChild(sheet);
    const ta = document.createElement('textarea');
    ta.value = 'https://x.com/alice/status/555?a=tok&s=20';
    document.body.appendChild(ta);
    ta.focus();
    ta.selectionStart = 0;
    ta.selectionEnd = ta.value.length;

    const setData = vi.fn();
    sheet.querySelector<HTMLElement>('.sheet-copy')!.addEventListener('click', () => {
      const copyEvent = new Event('copy', { cancelable: true }) as ClipboardEvent;
      Object.defineProperty(copyEvent, 'clipboardData', { value: { setData } });
      document.dispatchEvent(copyEvent);
    });
    sheet.querySelector<HTMLElement>('.sheet-copy')!.click();
    expect(setData).toHaveBeenCalledWith('text/plain', 'https://x.com/alice/status/555');
  });

  it('模式切回 off 或 detach 后完全停用', () => {
    bridge = installLinkCleanBridge({ window: fakeWin, document });
    dispatchConfig({ mode: 'strip', previewHost: 'fixupx.com' });
    dispatchConfig({ mode: 'off', previewHost: null });
    const { item } = renderXdsMenu();
    item.addEventListener('click', () => {
      void clipboardObj.writeText!('https://x.com/alice/status/123?s=20');
    });

    item.click();
    expect(originalWriteText).toHaveBeenCalledWith('https://x.com/alice/status/123?s=20');
    expect(bridge.state.cleaned).toBe(0);
  });

  it('兼容 @base-ui/react pointerdown 提前触发复制、portal dialog 按钮与 data-disabled 拦截', () => {
    bridge = installLinkCleanBridge({ window: fakeWin, document });
    dispatchConfig({ mode: 'strip', previewHost: 'fixupx.com' });

    // 1. pointerdown 阶段即触发 writeText（早于 pointerup/click）
    const { item } = renderXdsMenu();
    item.addEventListener('pointerdown', () => {
      void clipboardObj.writeText!('https://x.com/alice/status/2130500000000000001?s=20&t=abc');
    });
    item.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: 'mouse',
      }),
    );
    expect(originalWriteText).toHaveBeenLastCalledWith(
      'https://x.com/alice/status/2130500000000000001',
    );
    expect(bridge.state.cleaned).toBe(1);

    // 2. [data-base-ui-portal] [role="dialog"] 窄屏底栏按钮
    const portal = document.createElement('div');
    portal.setAttribute('data-base-ui-portal', '');
    portal.innerHTML = '<div role="dialog"><button class="portal-copy">复制链接</button></div>';
    document.body.appendChild(portal);
    const portalBtn = portal.querySelector<HTMLButtonElement>('.portal-copy')!;
    portalBtn.addEventListener('click', () => {
      void clipboardObj.writeText!('https://x.com/bob/status/2130500000000000002?s=46&t=xyz');
    });
    portalBtn.click();
    expect(originalWriteText).toHaveBeenLastCalledWith(
      'https://x.com/bob/status/2130500000000000002',
    );
    expect(bridge.state.cleaned).toBe(2);

    // 3. data-disabled 的 XDS 菜单项不武装
    item.setAttribute('data-disabled', '');
    item.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
    expect(Object.prototype.hasOwnProperty.call(clipboardObj, 'writeText')).toBe(false);
  });
});
