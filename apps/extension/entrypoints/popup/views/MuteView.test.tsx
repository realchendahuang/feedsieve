// @vitest-environment happy-dom
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KeywordRuleSettings } from '../../../src/lib/detection/keyword-rules';
import type { MuteSettings, NativeMute } from '../../../src/lib/mute/mute-store';
import MuteView from './MuteView';

let root: ReactDOM.Root;
let container: HTMLElement;
let stored: Record<string, unknown>;
let listeners: Array<(changes: Record<string, unknown>, area: string) => void>;
let notified: Array<string | null>;

interface FakeX {
  words: NativeMute[];
  nextId: number;
  calls: string[];
  fail: boolean;
  errorCode?: string;
}

function fakeX(words: NativeMute[] = []): FakeX {
  return { words, nextId: 100, calls: [], fail: false };
}

function mute(id: string, keyword: string): NativeMute {
  return { keyword, id, surfaces: ['home_timeline'], options: [], validUntil: null };
}

function sendFor(x: FakeX) {
  return vi.fn(async (message: { type: string; keyword?: string; ids?: string[] }) => {
    const call = message.type.replace('feedsieve:mute-', '');
    x.calls.push(
      message.keyword
        ? `${call}:${message.keyword}`
        : message.ids
          ? `${call}:${message.ids.join(',')}`
          : call,
    );
    if (x.fail) throw new Error('no x.com receiver');
    if (x.errorCode) return { ok: false, code: x.errorCode };
    if (message.type === 'feedsieve:mute-list') return { ok: true, data: x.words };
    if (message.type === 'feedsieve:mute-create') {
      const created = mute(String(x.nextId++), message.keyword ?? '');
      x.words = [created, ...x.words];
      return { ok: true, data: { mute: created, list: x.words } };
    }
    if (message.type === 'feedsieve:mute-destroy') {
      const ids = new Set(message.ids ?? []);
      x.words = x.words.filter((entry) => !ids.has(entry.id));
      return { ok: true, data: x.words };
    }
    return null;
  });
}

function saved(): MuteSettings {
  return stored.keywordMutesV1 as MuteSettings;
}

function savedLocalKeywords(): KeywordRuleSettings | undefined {
  return stored.keywordRulesV1 as KeywordRuleSettings | undefined;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  stored = { keywordMutesV1: { consented: false, rules: [] } };
  listeners = [];
  notified = [];
  vi.stubGlobal('browser', {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: stored[key] })),
        set: vi.fn(async (patch: Record<string, unknown>) => Object.assign(stored, patch)),
      },
      onChanged: {
        addListener: (listener: (typeof listeners)[number]) => listeners.push(listener),
        removeListener: vi.fn(),
      },
    },
  });
  document.body.innerHTML = '<div id="root"></div>';
  container = document.querySelector<HTMLElement>('#root')!;
  root = ReactDOM.createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

async function flush(times = 8): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

async function render(x: FakeX, language: 'zh' | 'en' = 'zh'): Promise<void> {
  const sendToXPage = sendFor(x);
  await act(async () => {
    root.render(
      <MuteView
        language={language}
        notify={(message) => notified.push(message)}
        sendToXPage={sendToXPage}
      />,
    );
    await flush();
  });
}

function setInput(selector: string, value: string): void {
  const input = container.querySelector<HTMLInputElement>(selector)!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function visibleText(node: Element): string {
  const clone = node.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('[aria-hidden="true"]').forEach((el) => el.remove());
  return clone.textContent?.trim() ?? '';
}

function buttonByText(selector: string, text: string): HTMLButtonElement {
  const button = [...container.querySelectorAll<HTMLButtonElement>(selector)].find(
    (item) => visibleText(item) === text,
  );
  if (!button) throw new Error(`找不到按钮：${text}`);
  return button;
}

function tabByLabel(label: string): HTMLButtonElement {
  const tab = [
    ...container.querySelectorAll<HTMLButtonElement>('[role="radio"], [role="tab"]'),
  ].find((item) => visibleText(item).startsWith(label));
  if (!tab) throw new Error(`找不到分段 Tab：${label}`);
  return tab;
}

async function submitAdd(value: string): Promise<void> {
  await act(async () => {
    setInput('.mute-add-form input', value);
    container
      .querySelector<HTMLFormElement>('.mute-add-form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
  });
}

describe('静音词工作台（双分段 + X 原生静音 + 本地关键词衔接）', () => {
  it('打开时从 X 拉取列表并显示镜像，支持双分段原地切换（无二级页跳转）', async () => {
    const x = fakeX([mute('11', '免费空投')]);
    await render(x);

    expect(container.textContent).toContain('免费空投');
    expect(x.calls).toContain('list');
    expect(saved().rules.map((entry) => entry.phrase)).toEqual(['免费空投']);
    expect(saved().rules[0]?.nativeId).toBe('11');
    expect(container.querySelector('.subpage-head')).toBeNull();

    // 切到推荐词包分段：原地切换且不渲染 SubpageHeader
    await act(async () => {
      tabByLabel('推荐词包').click();
      await flush();
    });
    expect(container.querySelector('.subpage-head')).toBeNull();
    expect(container.querySelectorAll('.mute-pack').length).toBeGreaterThan(0);
  });

  it('不在 x.com 页面时展示轻提示并隐藏必败表单，切到推荐词包不挂报错横幅', async () => {
    const x = fakeX();
    x.fail = true;
    await render(x);

    const bridge = container.querySelector('.mute-bridge');
    expect(bridge?.textContent).toContain('先在 x.com 页面打开弹窗');
    expect(bridge?.textContent).toContain('打开 X');
    expect(bridge?.textContent).toContain('本地关键词');
    expect(container.querySelector('.mute-add-form')).toBeNull();
    expect(
      container.querySelector('[data-slot="empty-illustration"][data-kind="offline"]'),
    ).not.toBeNull();
    expect(saved().rules).toEqual([]);

    // 切到推荐词包：不再在顶部挂报错横幅，词包照常可用
    await act(async () => {
      tabByLabel('推荐词包').click();
      await flush();
    });
    expect(container.querySelector('.mute-bridge')).toBeNull();
    expect(container.querySelectorAll('.mute-pack').length).toBeGreaterThan(0);
  });

  it('首次添加先弹确认，确认后才写入 X', async () => {
    const x = fakeX();
    await render(x);

    await submitAdd('加微信');
    expect(container.querySelector('.mute-consent')?.textContent).toContain(
      '把静音词写进 X 账号？',
    );
    expect(x.calls.filter((call) => call.startsWith('create'))).toEqual([]);
    expect(saved().rules).toEqual([]);

    await act(async () => {
      buttonByText('.mute-consent button', '开启写入').click();
      await flush();
    });

    expect(x.calls).toContain('create:加微信');
    expect(container.textContent).toContain('加微信');
    expect(saved().consented).toBe(true);
    expect(saved().rules.map((entry) => entry.phrase)).toEqual(['加微信']);
  });

  it('取消确认后不写入', async () => {
    const x = fakeX();
    await render(x);

    await submitAdd('加微信');
    await act(async () => {
      buttonByText('.mute-consent button', '先不用').click();
      await flush();
    });

    expect(container.querySelector('.mute-consent')).toBeNull();
    expect(x.calls.filter((call) => call.startsWith('create'))).toEqual([]);
    expect(saved().rules).toEqual([]);
  });

  it('已确认过时直接写入，不再弹确认', async () => {
    stored.keywordMutesV1 = { consented: true, rules: [] };
    const x = fakeX();
    await render(x);

    await submitAdd('刷单');
    expect(container.querySelector('.mute-consent')).toBeNull();
    expect(x.calls).toContain('create:刷单');
    expect(notified).toContain('已添加');
    expect(saved().rules.map((entry) => entry.phrase)).toEqual(['刷单']);
  });

  it('编辑：先删 X 旧词再写新词，镜像同步更新', async () => {
    stored.keywordMutesV1 = {
      consented: true,
      rules: [{ id: 'a', phrase: '加微信', nativeId: '11', createdAt: 1 }],
    };
    const x = fakeX([mute('11', '加微信')]);
    await render(x);

    await act(async () => {
      buttonByText('.mute-actions .text-button', '编辑').click();
      await flush();
    });
    await act(async () => {
      setInput('.mute-edit-input', '加 V');
      buttonByText('.mute-actions .text-button', '保存').click();
      await flush();
    });

    expect(x.calls).toContain('destroy:11');
    expect(x.calls).toContain('create:加 V');
    expect(container.textContent).toContain('加 V');
    expect(saved().rules[0]).toMatchObject({ id: 'a', phrase: '加 V' });
  });

  it('还没确认写入账号时，编辑也要先确认', async () => {
    stored.keywordMutesV1 = {
      consented: false,
      rules: [{ id: 'a', phrase: '加微信', nativeId: '11', createdAt: 1 }],
    };
    const x = fakeX([mute('11', '加微信')]);
    await render(x);

    await act(async () => {
      buttonByText('.mute-actions .text-button', '编辑').click();
      await flush();
    });
    await act(async () => {
      setInput('.mute-edit-input', '加 V');
      buttonByText('.mute-actions .text-button', '保存').click();
      await flush();
    });

    expect(container.querySelector('.mute-consent')).not.toBeNull();
    expect(x.calls).not.toContain('destroy:11');

    await act(async () => {
      buttonByText('.mute-consent button', '开启写入').click();
      await flush();
    });
    expect(x.calls).toContain('destroy:11');
    expect(x.calls).toContain('create:加 V');
    expect(saved().consented).toBe(true);
  });

  it('删除需要二次确认，完成后从 X 与镜像移除并展示空态 CTA', async () => {
    stored.keywordMutesV1 = {
      consented: true,
      rules: [{ id: 'a', phrase: '加微信', nativeId: '11', createdAt: 1 }],
    };
    const x = fakeX([mute('11', '加微信')]);
    await render(x);

    await act(async () => {
      buttonByText('.mute-actions .text-button', '删除').click();
      await flush();
    });
    expect(x.calls).not.toContain('destroy:11');

    await act(async () => {
      buttonByText('.mute-actions .text-button', '确认删除').click();
      await flush();
    });
    expect(x.calls).toContain('destroy:11');
    expect(saved().rules).toEqual([]);
    expect(container.textContent).toContain('X 账号里还没有静音词');
    expect(
      container.querySelector('[data-slot="empty-illustration"][data-kind="mute"]'),
    ).not.toBeNull();

    // 空态 CTA「浏览推荐词包」一键直达词包分段
    await act(async () => {
      buttonByText('button', '浏览推荐词包').click();
      await flush();
    });
    expect(container.querySelectorAll('.mute-pack').length).toBeGreaterThan(0);
  });

  it('词包点词直接写入 X（已确认时），加入后标记为已加入', async () => {
    stored.keywordMutesV1 = { consented: true, rules: [] };
    const x = fakeX();
    await render(x);

    await act(async () => {
      tabByLabel('推荐词包').click();
      await flush();
    });
    const chip = container.querySelector<HTMLButtonElement>('.mute-chip')!;
    const word = chip.textContent ?? '';
    await act(async () => {
      chip.click();
      await flush();
    });

    expect(x.calls.some((call) => call.startsWith('create:'))).toBe(true);
    expect(saved().rules).toHaveLength(1);
    expect(word.length).toBeGreaterThan(0);
  });

  it('新版 X 返回 signer_unavailable 时展示衔接承接卡并打通本地关键词过滤（中英文）', async () => {
    const x = fakeX();
    x.errorCode = 'signer_unavailable';
    await render(x, 'zh');

    const bridge = container.querySelector('.mute-bridge');
    expect(bridge?.textContent).toContain('新版 X 暂不支持插件直连静音词');
    expect(bridge?.textContent).not.toContain('一键导入到本地过滤');
    expect(bridge?.querySelectorAll('[data-slot="help-icon"]').length).toBe(1);
    expect(container.querySelector('[data-slot="empty-state"] [data-slot="help-icon"]')).toBeNull();
    const link = bridge?.querySelector<HTMLAnchorElement>('a');
    expect(link?.getAttribute('href')).toBe('https://x.com/settings/muted_keywords');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.textContent).toBe('打开 X 静音词设置');

    // 直接在表单添加：无缝转入本地关键词过滤（不伪造 X 静音词镜像）
    await submitAdd('加微信');
    expect(saved().rules).toEqual([]);
    expect(savedLocalKeywords()?.customRules.map((rule) => rule.phrase)).toContain('加微信');
    expect(notified.some((msg) => msg?.includes('已加入本地关键词过滤'))).toBe(true);

    // 英文界面对应精炼文案与链接
    await render(x, 'en');
    const enBridge = container.querySelector('.mute-bridge');
    expect(enBridge?.textContent).toContain('Direct muted-words sync is unavailable on the new X');
    expect(enBridge?.textContent).not.toContain('Import to local filter');
    const enLink = enBridge?.querySelector<HTMLAnchorElement>('a');
    expect(enLink?.getAttribute('href')).toBe('https://x.com/settings/muted_keywords');
    expect(enLink?.textContent).toBe('Open X muted words');
  });

  it('signer_unavailable 且已有本地缓存静音词时，可一键批量导入本地关键词过滤', async () => {
    stored.keywordMutesV1 = {
      consented: true,
      rules: [
        { id: 'a', phrase: '带单老师', nativeId: '11', createdAt: 1 },
        { id: 'b', phrase: '稳赚不赔', nativeId: '12', createdAt: 2 },
      ],
    };
    const x = fakeX();
    x.errorCode = 'signer_unavailable';
    await render(x, 'zh');

    const importBtn = buttonByText('.mute-bridge button', '一键导入到本地过滤 (2)');
    await act(async () => {
      importBtn.click();
      await flush();
    });

    expect(savedLocalKeywords()?.customRules.map((rule) => rule.phrase)).toEqual([
      '带单老师',
      '稳赚不赔',
    ]);
    expect(notified.some((msg) => msg?.includes('已导入 2 个到本地关键词过滤'))).toBe(true);
  });

  it('推荐词包支持「复制词表」与「导入本地」一键批量落盘', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const x = fakeX();
    x.errorCode = 'signer_unavailable';
    await render(x, 'zh');

    await act(async () => {
      tabByLabel('推荐词包').click();
      await flush();
    });

    const firstPack = container.querySelector('.mute-pack')!;
    const copyBtn = [...firstPack.querySelectorAll<HTMLButtonElement>('button')].find(
      (btn) => visibleText(btn) === '复制词表',
    )!;
    await act(async () => {
      copyBtn.click();
      await flush();
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0]?.[0]).toContain('同城约');
    expect(firstPack.textContent).toContain('已复制');

    const importPackBtn = [...firstPack.querySelectorAll<HTMLButtonElement>('button')].find(
      (btn) => visibleText(btn) === '导入本地',
    )!;
    await act(async () => {
      importPackBtn.click();
      await flush();
    });
    expect(savedLocalKeywords()?.customRules.length ?? 0).toBeGreaterThan(0);
    expect(firstPack.textContent).toContain('已导入');
  });

  it('未确认写入前在词包点词，原地展示确认条且确认后写入 X', async () => {
    stored.keywordMutesV1 = { consented: false, rules: [] };
    const x = fakeX();
    await render(x);

    await act(async () => {
      tabByLabel('推荐词包').click();
      await flush();
    });
    const chip = container.querySelector<HTMLButtonElement>('.mute-chip')!;
    await act(async () => {
      chip.click();
      await flush();
    });
    expect(container.querySelector('.mute-consent')?.textContent).toContain(
      '把静音词写进 X 账号？',
    );
    expect(x.calls.filter((call) => call.startsWith('create'))).toEqual([]);

    await act(async () => {
      buttonByText('.mute-consent button', '开启写入').click();
      await flush();
    });
    expect(x.calls.some((call) => call.startsWith('create:'))).toBe(true);
    expect(saved().consented).toBe(true);
    expect(saved().rules).toHaveLength(1);
  });

  it('编辑为已有重复词时提前拦截，不误删 X 原旧词', async () => {
    stored.keywordMutesV1 = {
      consented: true,
      rules: [
        { id: 'a', phrase: '加微信', nativeId: '11', createdAt: 1 },
        { id: 'b', phrase: '兼职刷单', nativeId: '12', createdAt: 2 },
      ],
    };
    const x = fakeX([mute('11', '加微信'), mute('12', '兼职刷单')]);
    await render(x);

    await act(async () => {
      buttonByText('.mute-actions .text-button', '编辑').click();
      await flush();
    });
    await act(async () => {
      setInput('.mute-edit-input', '兼职刷单');
      buttonByText('.mute-actions .text-button', '保存').click();
      await flush();
    });

    expect(x.calls.some((call) => call.startsWith('destroy:'))).toBe(false);
    expect(notified).toContain('这个词已经在列表里了。');
  });

  it('词包搜索无结果时展示 search 矢量徽章与一键清空搜索按钮', async () => {
    stored.keywordMutesV1 = { consented: true, rules: [] };
    const x = fakeX();
    await render(x);

    await act(async () => {
      tabByLabel('推荐词包').click();
      await flush();
    });
    await act(async () => {
      setInput('.mute-library-bar input', '不存在的词条xyz');
      await flush();
    });
    expect(container.textContent).toContain('没有匹配的词');
    expect(
      container.querySelector('[data-slot="empty-illustration"][data-kind="search"]'),
    ).not.toBeNull();
    const clearBtn = buttonByText('button', '清空搜索');
    await act(async () => {
      clearBtn.click();
      await flush();
    });
    expect(container.querySelectorAll('.mute-chip').length).toBeGreaterThan(0);
  });

  it('复制与导入反馈定时器相互独立，不互相覆盖提前复位', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const x = fakeX();
    x.errorCode = 'signer_unavailable';
    await act(async () => {
      root.render(
        <MuteView
          language="zh"
          notify={(message) => notified.push(message)}
          sendToXPage={sendFor(x)}
        />,
      );
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });

    await act(async () => {
      tabByLabel('推荐词包').click();
      await vi.advanceTimersByTimeAsync(20);
    });
    const firstPack = container.querySelector('.mute-pack')!;
    const copyBtn = [...firstPack.querySelectorAll<HTMLButtonElement>('button')].find(
      (btn) => visibleText(btn) === '复制词表',
    )!;
    const importBtn = [...firstPack.querySelectorAll<HTMLButtonElement>('button')].find(
      (btn) => visibleText(btn) === '导入本地',
    )!;

    await act(async () => {
      copyBtn.click();
      await vi.advanceTimersByTimeAsync(1000);
    });
    await act(async () => {
      importBtn.click();
      await vi.advanceTimersByTimeAsync(900);
    });
    // 1.9s 后「已复制」应已复位，而「已导入」仍保留（只过了 0.9s）
    expect(copyBtn.textContent).toContain('复制词表');
    expect(importBtn.textContent).toContain('已导入');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(importBtn.textContent).toContain('导入本地');
    vi.useRealTimers();
  });

  it('consent_required 确认重试成功后清空输入框', async () => {
    stored.keywordMutesV1 = { consented: true, rules: [] };
    const x = fakeX();
    let firstCreate = true;
    const sendToXPage = vi.fn(async (msg: { type: string; keyword?: string; ids?: string[] }) => {
      if (msg.type === 'feedsieve:mute-list') return { ok: true, data: x.words };
      if (msg.type === 'feedsieve:mute-create' && firstCreate) {
        firstCreate = false;
        return { ok: false, code: 'consent_required' };
      }
      if (msg.type === 'feedsieve:mute-create') {
        const created = mute('199', msg.keyword ?? '');
        x.words = [created];
        return { ok: true, data: { mute: created, list: x.words } };
      }
      return { ok: false, code: 'native_unavailable' };
    });

    await act(async () => {
      root.render(
        <MuteView
          language="zh"
          notify={(message) => notified.push(message)}
          sendToXPage={sendToXPage}
        />,
      );
      await flush();
    });

    await submitAdd('测试词');
    expect(container.querySelector('.mute-consent')).not.toBeNull();
    await act(async () => {
      buttonByText('.mute-consent button', '开启写入').click();
      await flush();
    });
    expect(container.querySelector<HTMLInputElement>('.mute-add-form input')?.value).toBe('');
  });

  it('performEdit 新词写入失败且回滚失败时明确提示用户手动检查', async () => {
    stored.keywordMutesV1 = {
      consented: true,
      rules: [{ id: 'a', phrase: '原词', nativeId: '11', createdAt: 1 }],
    };
    const sendToXPage = vi.fn(async (msg: { type: string; keyword?: string }) => {
      if (msg.type === 'feedsieve:mute-list') return { ok: true, data: [mute('11', '原词')] };
      if (msg.type === 'feedsieve:mute-destroy') return { ok: true, data: [] };
      if (msg.type === 'feedsieve:mute-create') return { ok: false, code: 'rate_limited' };
      return { ok: false };
    });
    await act(async () => {
      root.render(
        <MuteView
          language="zh"
          notify={(message) => notified.push(message)}
          sendToXPage={sendToXPage}
        />,
      );
      await flush();
    });

    await act(async () => {
      buttonByText('.mute-actions .text-button', '编辑').click();
      await flush();
    });
    await act(async () => {
      setInput('.mute-edit-input', '新词');
      buttonByText('.mute-actions .text-button', '保存').click();
      await flush();
    });
    expect(notified.some((m) => m?.includes('恢复原词「原词」失败'))).toBe(true);
  });

  it('普通读取失败且无缓存词时不显示无效的一键导入，也不误导可直接添加到本地', async () => {
    const x = fakeX();
    x.errorCode = 'native_unavailable';
    await render(x, 'zh');

    expect(container.querySelector('.mute-bridge')?.textContent).not.toContain(
      '一键导入到本地过滤',
    );
    expect(container.textContent).not.toContain('可直接添加到本地关键词过滤');
  });
});
