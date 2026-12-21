// @vitest-environment happy-dom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToneSegmentedControl, ToneTabs } from '../../../src/components/ui';
import { useToneGlassPill, useToneLiquidPill } from './use-tone-glass-pill';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mockLayout(
  el: HTMLElement,
  box: { left: number; top: number; width: number; height: number },
) {
  Object.defineProperty(el, 'offsetLeft', { configurable: true, value: box.left });
  Object.defineProperty(el, 'offsetTop', { configurable: true, value: box.top });
  Object.defineProperty(el, 'offsetWidth', { configurable: true, value: box.width });
  Object.defineProperty(el, 'offsetHeight', { configurable: true, value: box.height });
  el.getBoundingClientRect = () => ({
    left: box.left,
    top: box.top,
    right: box.left + box.width,
    bottom: box.top + box.height,
    width: box.width,
    height: box.height,
    x: box.left,
    y: box.top,
    toJSON: () => ({}),
  });
}

function attachMockAnimate(el: HTMLElement) {
  const calls: Array<{ keyframes: Keyframe[]; options?: KeyframeAnimationOptions }> = [];
  const cancel = vi.fn();
  const mockAnim = {
    cancel,
    onfinish: null as (() => void) | null,
  };
  el.animate = vi.fn(
    (
      keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
      options?: number | KeyframeAnimationOptions,
    ) => {
      calls.push({
        keyframes: Array.isArray(keyframes) ? keyframes : [],
        options: typeof options === 'object' ? options : undefined,
      });
      return mockAnim as unknown as Animation;
    },
  );
  return { calls, cancel, mockAnim };
}

describe('useToneLiquidPill / useToneGlassPill', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue({ matches: false }),
    });
    delete document.documentElement.dataset.toneMotion;
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete document.documentElement.dataset.toneMotion;
  });

  it('首帧静默就位，同组切换触发 250Hz 双弹簧 WAAPI 飞行、::after 焦散扫光与目标文字透镜微放大，换组不乱飞', () => {
    const boxes: Record<string, { left: number; top: number; width: number; height: number }> = {
      hot: { left: 0, top: 2, width: 54, height: 32 },
      profile: { left: 58, top: 2, width: 64, height: 32 },
      overview: { left: 0, top: 2, width: 54, height: 32 },
      content: { left: 58, top: 2, width: 54, height: 32 },
    };

    let setItemsFn!: (next: readonly string[]) => void;
    let setActiveFn!: (next: string | null) => void;
    let pillMock!: ReturnType<typeof attachMockAnimate>;
    const labelMocks = new Map<string, ReturnType<typeof attachMockAnimate>>();

    function Demo() {
      const [items, setItems] = useState<readonly string[]>(['hot', 'profile']);
      const [active, setActive] = useState<string | null>('hot');
      setItemsFn = setItems;
      setActiveFn = setActive;

      const pill = useToneLiquidPill({
        activeValue: active,
        items,
        onSelect: (next) => setActive(next),
      });

      return (
        <div
          role="tablist"
          ref={(node) => {
            if (node) mockLayout(node, { left: 0, top: 0, width: 140, height: 36 });
            pill.setHostRef(node);
          }}
          {...pill.hostProps}
        >
          <span
            ref={(node) => {
              if (node && !pillMock) {
                mockLayout(node, boxes[active ?? 'hot']!);
                pillMock = attachMockAnimate(node);
              }
              pill.pillRef.current = node;
            }}
            className="tone-glass-pill-active tone-pill-indicator"
          />
          {items.map((id) => (
            <button
              key={id}
              ref={(node) => {
                if (node) mockLayout(node, boxes[id]!);
                pill.registerItem(id)(node);
              }}
              type="button"
              role="tab"
              onPointerDown={(e) => pill.onItemPointerDown(e, id)}
              onClick={() => {
                if (pill.shouldSuppressClick()) return;
                setActive(id);
              }}
            >
              <span
                data-tone-pill-label=""
                ref={(node) => {
                  if (node && !labelMocks.has(id)) {
                    labelMocks.set(id, attachMockAnimate(node));
                  }
                }}
              >
                {id}
              </span>
            </button>
          ))}
        </div>
      );
    }

    act(() => {
      root.render(<Demo />);
    });

    const host = container.querySelector('[role="tablist"]')!;
    const indicator = () => container.querySelector<HTMLSpanElement>('.tone-pill-indicator');

    expect(host.getAttribute('data-tone-pill-ready')).toBe('true');
    expect(indicator()?.style.transform).toBe('translate3d(0px, 2px, 0)');
    expect(indicator()?.style.width).toBe('54px');
    expect(indicator()?.getAttribute('data-animated')).toBeNull();
    expect(indicator()?.getAttribute('data-gliding')).toBeNull();
    expect(pillMock.calls.length).toBe(0);

    // 同组切换到 profile：触发双弹簧 WAAPI（37 帧 transform+scale3d）+ ::after 焦散扫光 + 目标文字微放大
    act(() => {
      setActiveFn('profile');
    });

    expect(indicator()?.style.transform).toBe('translate3d(58px, 2px, 0)');
    expect(indicator()?.style.width).toBe('64px');
    expect(indicator()?.getAttribute('data-animated')).toBe('true');
    expect(indicator()?.getAttribute('data-gliding')).toBe('true');
    expect(host.getAttribute('data-tone-glass-gliding')).toBe('true');

    // 第 1 次 animate 是液滴双弹簧飞行（37 帧），第 2 次是 ::after 棱镜焦散扫光
    expect(pillMock.calls.length).toBe(2);
    expect(pillMock.calls[0]!.keyframes.length).toBe(37);
    expect(String(pillMock.calls[0]!.keyframes[8]!.transform)).toContain('scale3d(');
    expect(pillMock.calls[1]!.options?.pseudoElement).toBe('::after');

    // 目标 tab 文字透镜脉冲
    expect(labelMocks.get('profile')?.calls.length).toBe(1);
    expect(labelMocks.get('profile')?.calls[0]!.keyframes[1]).toEqual({
      transform: 'scale(1.032)',
    });

    // 飞行结束后滑行态自动归零
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(indicator()?.getAttribute('data-gliding')).toBeNull();
    expect(host.getAttribute('data-tone-glass-gliding')).toBeNull();

    // 切换导航分组：静默就位，不发起 WAAPI 飞行
    const prevAnimCount = pillMock.calls.length;
    act(() => {
      setItemsFn(['overview', 'content']);
      setActiveFn('overview');
    });
    expect(indicator()?.style.transform).toBe('translate3d(0px, 2px, 0)');
    expect(indicator()?.getAttribute('data-animated')).toBeNull();
    expect(pillMock.calls.length).toBe(prevAnimCount);
  });

  it('支持 pointerdown 原位浮起回弹与横向拖拽滑选（含松手抑制 click）', () => {
    const selected: string[] = [];
    const boxes: Record<string, { left: number; top: number; width: number; height: number }> = {
      hot: { left: 10, top: 2, width: 54, height: 32 },
      profile: { left: 68, top: 2, width: 54, height: 32 },
    };
    let pillMock!: ReturnType<typeof attachMockAnimate>;

    function Demo() {
      const [active, setActive] = useState<'hot' | 'profile'>('hot');
      const pill = useToneGlassPill<'hot' | 'profile'>({
        activeValue: active,
        items: ['hot', 'profile'],
        onSelect: (next) => {
          selected.push(next);
          setActive(next);
        },
      });

      return (
        <div
          role="tablist"
          ref={(node) => {
            if (node) mockLayout(node, { left: 10, top: 0, width: 122, height: 36 });
            pill.setHostRef(node);
          }}
          {...pill.hostProps}
        >
          <span
            ref={(node) => {
              if (node && !pillMock) {
                mockLayout(node, { left: 10, top: 2, width: 54, height: 32 });
                pillMock = attachMockAnimate(node);
              }
              pill.pillRef.current = node;
            }}
            className="tone-glass-pill-active tone-pill-indicator"
          />
          {(['hot', 'profile'] as const).map((id) => (
            <button
              key={id}
              ref={(node) => {
                if (node) mockLayout(node, boxes[id]!);
                pill.registerItem(id)(node);
              }}
              type="button"
              role="tab"
              onPointerDown={(e) => pill.onItemPointerDown(e, id)}
              onClick={() => {
                if (pill.shouldSuppressClick()) return;
                selected.push(`click:${id}`);
                setActive(id);
              }}
            >
              {id}
            </button>
          ))}
        </div>
      );
    }

    act(() => {
      root.render(<Demo />);
    });

    const indicator = container.querySelector<HTMLSpanElement>('.tone-pill-indicator')!;
    const hotBtn = container.querySelectorAll('button')[0]!;

    // 1. 按下当前已激活 tab：立即触发原位浮起（scale3d(1.03, 1.13, 1)）
    act(() => {
      hotBtn.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          button: 0,
          pointerId: 1,
          pointerType: 'mouse',
          clientX: 30,
          clientY: 16,
        }),
      );
    });
    expect(pillMock.calls.length).toBe(1);
    expect(String(pillMock.calls[0]!.keyframes[1]!.transform)).toContain('scale3d(1.03, 1.13, 1)');

    // 2. 横向拖拽超过阈值并滑到 profile 中心
    act(() => {
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          pointerId: 1,
          pointerType: 'mouse',
          clientX: 95,
          clientY: 16,
        }),
      );
    });

    expect(selected).toEqual(['profile']);
    expect(indicator.getAttribute('data-scrubbing')).toBe('true');

    // 3. 松手后恢复非拖拽态，且紧随的 click 不会误触发
    act(() => {
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse' }));
    });
    expect(indicator.getAttribute('data-scrubbing')).toBeNull();

    act(() => {
      hotBtn.click();
    });
    expect(selected).toEqual(['profile']);
  });

  it('键盘方向键自动跳过禁用项、遵循 reduced-motion 退化，且稳定复用 ResizeObserver', () => {
    const selected: string[] = [];
    const boxes: Record<string, { left: number; top: number; width: number; height: number }> = {
      a: { left: 0, top: 0, width: 48, height: 32 },
      b: { left: 52, top: 0, width: 48, height: 32 },
      c: { left: 104, top: 0, width: 48, height: 32 },
    };

    let roConstructions = 0;
    const OrigRO = globalThis.ResizeObserver;
    class CountingRO {
      constructor() {
        roConstructions += 1;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = CountingRO;

    try {
      let pillMock!: ReturnType<typeof attachMockAnimate>;
      function Demo({ tick }: { tick: number }) {
        const [active, setActive] = useState<'a' | 'b' | 'c'>('a');
        const pill = useToneLiquidPill<'a' | 'b' | 'c'>({
          activeValue: active,
          items: ['a', 'b', 'c'],
          disabledItems: ['b'],
          onSelect: (next) => {
            selected.push(next);
            setActive(next);
          },
        });

        return (
          <div role="tablist" data-tick={tick} ref={pill.setHostRef} {...pill.hostProps}>
            <span
              ref={(node) => {
                if (node && !pillMock) pillMock = attachMockAnimate(node);
                pill.pillRef.current = node;
              }}
              className="tone-glass-pill-active tone-pill-indicator"
            />
            {(['a', 'b', 'c'] as const).map((id) => (
              <button
                key={id}
                ref={pill.registerItem(id)}
                type="button"
                role="tab"
                disabled={id === 'b'}
                onKeyDown={(e) => pill.onItemKeyDown(e, id)}
              >
                {id}
              </button>
            ))}
          </div>
        );
      }

      act(() => root.render(<Demo tick={1} />));
      const hostEl = container.querySelector<HTMLElement>('[role="tablist"]')!;
      mockLayout(hostEl, { left: 0, top: 0, width: 160, height: 36 });
      const buttons = container.querySelectorAll<HTMLButtonElement>('button');
      (['a', 'b', 'c'] as const).forEach((id, idx) => mockLayout(buttons[idx]!, boxes[id]!));
      const initialCount = roConstructions;
      act(() => root.render(<Demo tick={2} />));
      act(() => root.render(<Demo tick={3} />));
      expect(roConstructions).toBe(initialCount);

      // 启用 data-tone-motion="instant" 后，切换跳过 WAAPI 飞行
      document.documentElement.dataset.toneMotion = 'instant';

      act(() => {
        buttons[0]!.focus();
        buttons[0]!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
        );
      });
      // b 被禁用，直接跳到 c
      expect(selected).toEqual(['c']);
      expect(document.activeElement).toBe(buttons[2]);
      expect(pillMock.calls.length).toBe(0);

      act(() => {
        buttons[2]!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }),
        );
      });
      expect(selected).toEqual(['c', 'a']);
      expect(document.activeElement).toBe(buttons[0]);
    } finally {
      globalThis.ResizeObserver = OrigRO;
    }
  });

  it('ToneTabs 渲染 tablist/tab、data-tone-glass-overlay="true" 与 data-tone-pill-label', () => {
    function Demo() {
      const [val, setVal] = useState<'a' | 'b'>('a');
      return (
        <ToneTabs
          ariaLabel="示例标签"
          value={val}
          onChange={setVal}
          items={[
            { value: 'a', label: '甲' },
            { value: 'b', label: '乙' },
          ]}
        />
      );
    }

    act(() => {
      root.render(<Demo />);
    });

    expect(container.querySelector('[role="tablist"]')).not.toBeNull();
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map((el) => el.textContent?.trim())).toEqual(['甲', '乙']);
    expect(
      container.querySelector('.tone-pill-indicator')?.getAttribute('data-tone-glass-overlay'),
    ).toBe('true');
    expect(container.querySelectorAll('[data-tone-pill-label]').length).toBe(2);
  });

  it('ToneSegmentedControl 使用 role="radiogroup"/"radio"、roving tabIndex，并支持 floating/track 变体与跳过禁用项', () => {
    const changes: string[] = [];

    function Demo() {
      const [val, setVal] = useState<'one' | 'two' | 'three'>('one');
      return (
        <ToneSegmentedControl
          ariaLabel="分段切换"
          variant="floating"
          value={val}
          onChange={(next) => {
            changes.push(next);
            setVal(next);
          }}
          items={[
            { value: 'one', label: '第一' },
            { value: 'two', label: '第二', disabled: true },
            { value: 'three', label: '第三' },
          ]}
        />
      );
    }

    act(() => {
      root.render(<Demo />);
    });

    const group = container.querySelector('[role="radiogroup"]');
    expect(group?.getAttribute('data-variant')).toBe('floating');
    const radios = [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios.length).toBe(3);
    expect(radios[0]?.getAttribute('aria-checked')).toBe('true');
    expect(radios[0]?.tabIndex).toBe(0);
    expect(radios[1]?.disabled).toBe(true);
    expect(radios[2]?.tabIndex).toBe(-1);
    expect(
      container.querySelector('.tone-pill-indicator')?.getAttribute('data-tone-glass-overlay'),
    ).toBe('true');

    act(() => {
      radios[0]!.focus();
      radios[0]!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
      );
    });
    expect(changes).toEqual(['three']);
    expect(radios[2]?.getAttribute('aria-checked')).toBe('true');
    expect(radios[2]?.tabIndex).toBe(0);
  });
});
