// @vitest-environment happy-dom
// 悬浮提示的落点：弹窗只有 420×600，提示框得整块留在里面，且默认不盖住顶部导航。
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToneInput } from '../../../src/components/ui';
import { dismissToast, showToast } from '../../../src/lib/platform/toast';
import FilterRulesView from './FilterRulesView';
import { Avatar } from './post-parts';
import { EmptyState, placeTip, useTip } from './shared';
import ToastHost from './ToastHost';

const VIEW_W = 420;
const VIEW_H = 600;

function useViewport(width: number, height: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
}

function anchorAt(
  top: number,
  left = 94,
  width = 14,
): {
  top: number;
  bottom: number;
  left: number;
  width: number;
} {
  return { top, bottom: top + width, left, width };
}

/** 五行说明文字量出来的尺寸，最容易顶出弹窗的那一档。 */
const TALL = { width: 260, height: 84 };

describe('placeTip', () => {
  afterEach(() => useViewport(VIEW_W, VIEW_H));
  useViewport(VIEW_W, VIEW_H);

  it('锚点在上半页也放到下方，不盖住顶部导航', () => {
    // 淘金设置里「流速与量级」那一行：上方的空间其实塞得下，但塞下去就压住导航了
    expect(placeTip(anchorAt(103), TALL)).toEqual({ left: 8, top: 125, placement: 'bottom' });
  });

  it('下方放不下才翻到上方', () => {
    expect(placeTip(anchorAt(560), TALL)).toEqual({ left: 8, top: 468, placement: 'top' });
  });

  it('左右夹在弹窗里，不会半个提示框出界', () => {
    const left = placeTip(anchorAt(300, 0), TALL).left;
    expect(left).toBe(8);
    const right = placeTip(anchorAt(300, 400), TALL).left;
    expect(right).toBe(VIEW_W - TALL.width - 8);
    expect(right + TALL.width).toBe(VIEW_W - 8);
  });

  it('两边都塞不下时整块夹进弹窗', () => {
    useViewport(VIEW_W, 200);
    const { top } = placeTip(anchorAt(100), { width: 260, height: 300 });
    expect(top).toBe(8);
  });

  it('还没量到尺寸时也给得出合法落点', () => {
    const placement = placeTip(anchorAt(300), null);
    expect(placement.placement).toBe('bottom');
    expect(Number.isFinite(placement.left)).toBe(true);
    expect(Number.isFinite(placement.top)).toBe(true);
  });
});

describe('Avatar 与 ToneInput 边界', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('Avatar 跳过 emoji 代理对提取首字，且切换 avatarUrl 时重置失败状态', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    const root = ReactDOM.createRoot(host);

    act(() => {
      root.render(
        <Avatar
          item={{
            handle: 'alice',
            displayName: '🚀 Alice',
            avatarUrl: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg',
          }}
        />,
      );
    });
    const img = host.querySelector<HTMLImageElement>('img.post-avatar')!;
    expect(img).not.toBeNull();
    act(() => {
      img.dispatchEvent(new Event('error'));
    });
    expect(host.querySelector('.post-avatar.is-fallback')?.textContent).toBe('A');

    // 换新 avatarUrl 应重新尝试渲染图片而非停留在旧失败态
    act(() => {
      root.render(
        <Avatar
          item={{
            handle: 'bob',
            displayName: 'Bob',
            avatarUrl: 'https://pbs.twimg.com/profile_images/2/b_normal.jpg',
          }}
        />,
      );
    });
    expect(host.querySelector('img.post-avatar')).not.toBeNull();
    act(() => root.unmount());
  });

  it('ToneInput 拦截中文输入法组合态 Enter，并支持 Escape 清空', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    const root = ReactDOM.createRoot(host);
    const onEnter = vi.fn();
    const onClear = vi.fn();

    act(() => {
      root.render(
        <ToneInput
          value="测试"
          clearable
          onClear={onClear}
          onEnter={onEnter}
          onChange={() => {}}
        />,
      );
    });
    const input = host.querySelector<HTMLInputElement>('input')!;

    // 模拟 IME 组合态按 Enter：应 preventDefault 且不触发 onEnter
    const imeEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
      isComposing: true,
    });
    act(() => {
      input.dispatchEvent(imeEvent);
    });
    expect(onEnter).not.toHaveBeenCalled();
    expect(imeEvent.defaultPrevented).toBe(true);

    // 按 Escape 触发 clearable 清空
    act(() => {
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });
    expect(onClear).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
  });

  it('EmptyState 透传 illustration 与 action', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    const root = ReactDOM.createRoot(host);
    const onAction = vi.fn();

    act(() => {
      root.render(
        <EmptyState
          illustration="shield"
          action={
            <button type="button" onClick={onAction}>
              去设置
            </button>
          }
        >
          本页干净
        </EmptyState>,
      );
    });
    expect(
      host.querySelector('[data-slot="empty-illustration"][data-kind="shield"]'),
    ).not.toBeNull();
    host.querySelector<HTMLButtonElement>('button')!.click();
    expect(onAction).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
  });
});

describe('KeywordsView 空态与搜索衔接', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  it('无自定义关键词时展示 keywords 矢量徽章、添加首条聚焦与快捷推荐词胶囊', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const stored: Record<string, unknown> = {
      keywordRulesV1: {
        subscriptionDefaultsVersion: 4,
        subscribedCategoryIds: [],
        disabledOfficialRuleIds: [],
        customRules: [],
      },
      keywordPackCatalogV1: { version: '1', updatedAt: 1, packs: [] },
    };
    const sendMessage = vi.fn().mockResolvedValue({ outcome: { status: 'ok', version: '2.0' } });
    vi.stubGlobal('browser', {
      runtime: { sendMessage },
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: stored[key] })),
          set: vi.fn(async (patch: Record<string, unknown>) => Object.assign(stored, patch)),
          remove: vi.fn(async () => undefined),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    });

    const host = document.createElement('div');
    document.body.append(host);
    const root = ReactDOM.createRoot(host);
    const notified: Array<string | null> = [];

    await act(async () => {
      root.render(<FilterRulesView language="zh" notify={(m) => notified.push(m)} />);
      await new Promise((r) => setTimeout(r, 0));
    });

    // 空态矢量图与空态文案（已移除冗余「添加首条」按钮，保留输入框与快捷词）
    expect(
      host.querySelector('[data-slot="empty-illustration"][data-kind="keywords"]'),
    ).not.toBeNull();
    expect(host.textContent).toContain('还没有自定义关键词');
    expect(
      [...host.querySelectorAll<HTMLButtonElement>('button')].some(
        (btn) => btn.textContent?.trim() === '添加首条',
      ),
    ).toBe(false);
    expect(host.querySelector<HTMLInputElement>('input')).not.toBeNull();

    // 点快捷推荐词胶囊立即添加
    const starterBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find((btn) =>
      btn.textContent?.includes('加微信'),
    )!;
    await act(async () => {
      starterBtn.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(host.querySelector('.keyword-chips')?.textContent).toContain('加微信');
    expect(notified.some((m) => m?.includes('已添加关键词'))).toBe(true);

    act(() => root.unmount());
  });

  it('自定义关键词超过 6 条时支持搜索筛选，无匹配时提供一键清空搜索', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const stored: Record<string, unknown> = {
      keywordRulesV1: {
        subscriptionDefaultsVersion: 4,
        subscribedCategoryIds: [],
        disabledOfficialRuleIds: [],
        customRules: Array.from({ length: 7 }, (_, i) => ({
          id: `r-${i}`,
          phrase: `词条${i}`,
          createdAt: i + 1,
        })),
      },
    };
    vi.stubGlobal('browser', {
      runtime: { sendMessage: vi.fn().mockResolvedValue(undefined) },
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: stored[key] })),
          set: vi.fn(async (patch: Record<string, unknown>) => Object.assign(stored, patch)),
          remove: vi.fn(async () => undefined),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    });

    const host = document.createElement('div');
    document.body.append(host);
    const root = ReactDOM.createRoot(host);

    await act(async () => {
      root.render(<FilterRulesView language="zh" notify={() => undefined} />);
      await new Promise((r) => setTimeout(r, 0));
    });

    const searchInput = host.querySelector<HTMLInputElement>('input[aria-label="筛选我的关键词"]')!;
    expect(searchInput).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(searchInput, '不存在的词');
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(
      host.querySelector('[data-slot="empty-illustration"][data-kind="search"]'),
    ).not.toBeNull();
    const clearBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (btn) => btn.textContent?.trim() === '清空搜索',
    )!;
    await act(async () => clearBtn.click());
    expect(host.querySelectorAll('.keyword-chips li')).toHaveLength(7);

    act(() => root.unmount());
  });
});

describe('固定浮层 Escape 关闭与焦点回归', () => {
  afterEach(() => {
    dismissToast();
    document.body.innerHTML = '';
  });

  it('useTip 支持鼠标悬浮未聚焦时按 document Escape 关闭', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    function Trigger() {
      const { handlers, node } = useTip('提示内容');
      return (
        <>
          <button type="button" {...handlers}>
            触发
          </button>
          {node}
        </>
      );
    }
    const host = document.createElement('div');
    document.body.append(host);
    const root = ReactDOM.createRoot(host);
    act(() => root.render(<Trigger />));

    const trigger = host.querySelector('button')!;
    act(() => {
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(document.body.querySelector('[role="tooltip"]')).not.toBeNull();

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
    act(() => root.unmount());
  });

  it('ToastHost 在含操作按钮聚焦时按 Escape 关闭并把焦点归还给原元素', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    document.body.append(host);
    const root = ReactDOM.createRoot(host);
    act(() => {
      root.render(
        <>
          <button type="button" id="opener">
            打开
          </button>
          <ToastHost />
        </>,
      );
    });

    const opener = host.querySelector<HTMLButtonElement>('#opener')!;
    act(() => {
      opener.focus();
      showToast('已移除', { actions: [{ label: '撤销', run: () => {} }] });
    });
    const actionBtn = host.querySelector<HTMLButtonElement>('.toast-notice button')!;
    expect(actionBtn).not.toBeNull();

    act(() => {
      actionBtn.focus();
      actionBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(host.querySelector('.toast-notice')).toBeNull();
    expect(document.activeElement).toBe(opener);
    act(() => root.unmount());
  });
});
