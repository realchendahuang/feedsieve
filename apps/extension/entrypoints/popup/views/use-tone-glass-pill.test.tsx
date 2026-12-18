// @vitest-environment happy-dom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToneGlassPill } from './use-tone-glass-pill';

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

describe('useToneGlassPill', () => {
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
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('首帧静默就位，同组切换触发弹性滑行与折射并在 240ms 后回落，换组不乱飞', () => {
    const boxes: Record<string, { left: number; top: number; width: number; height: number }> = {
      hot: { left: 0, top: 2, width: 54, height: 32 },
      profile: { left: 58, top: 2, width: 54, height: 32 },
      overview: { left: 0, top: 2, width: 54, height: 32 },
      content: { left: 58, top: 2, width: 54, height: 32 },
    };

    let setItemsFn!: (next: readonly string[]) => void;
    let setActiveFn!: (next: string | null) => void;

    function Demo() {
      const [items, setItems] = useState<readonly string[]>(['hot', 'profile']);
      const [active, setActive] = useState<string | null>('hot');
      setItemsFn = setItems;
      setActiveFn = setActive;

      const pill = useToneGlassPill({
        activeValue: active,
        items,
        onSelect: (next) => setActive(next),
      });

      return (
        <nav
          ref={(node) => {
            if (node) mockLayout(node, { left: 0, top: 0, width: 120, height: 36 });
            pill.setHostRef(node);
          }}
          {...pill.hostProps}
        >
          <span
            ref={(node) => {
              if (node) mockLayout(node, boxes[active ?? 'hot']!);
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
              onPointerDown={(e) => pill.onItemPointerDown(e, id)}
              onClick={() => {
                if (pill.shouldSuppressClick()) return;
                setActive(id);
              }}
            >
              {id}
            </button>
          ))}
        </nav>
      );
    }

    act(() => {
      root.render(<Demo />);
    });

    const nav = container.querySelector('nav')!;
    const indicator = () => container.querySelector<HTMLSpanElement>('.tone-pill-indicator');

    expect(nav.getAttribute('data-tone-pill-ready')).toBe('true');
    expect(indicator()?.style.transform).toBe('translate3d(0px, 2px, 0)');
    expect(indicator()?.style.width).toBe('54px');
    expect(indicator()?.getAttribute('data-animated')).toBeNull();
    expect(indicator()?.getAttribute('data-gliding')).toBeNull();

    // 同组切换到 profile：触发弹性滑行与折射
    act(() => {
      setActiveFn('profile');
    });

    expect(indicator()?.style.transform).toBe('translate3d(58px, 2px, 0)');
    expect(indicator()?.getAttribute('data-animated')).toBe('true');
    expect(indicator()?.getAttribute('data-gliding')).toBe('true');
    expect(nav.getAttribute('data-tone-glass-gliding')).toBe('true');

    // 240ms 后滑行折射自然回落
    act(() => {
      vi.advanceTimersByTime(240);
    });
    expect(indicator()?.getAttribute('data-gliding')).toBeNull();
    expect(nav.getAttribute('data-tone-glass-gliding')).toBeNull();

    // 切换导航分组：直接就位，不从旧位置飞入
    act(() => {
      setItemsFn(['overview', 'content']);
      setActiveFn('overview');
    });
    expect(indicator()?.style.transform).toBe('translate3d(0px, 2px, 0)');
    expect(indicator()?.getAttribute('data-animated')).toBeNull();
  });

  it('支持鼠标指针跟随光泽与横向拖拽滑选', () => {
    const selected: string[] = [];
    const boxes: Record<string, { left: number; top: number; width: number; height: number }> = {
      hot: { left: 0, top: 2, width: 54, height: 32 },
      profile: { left: 58, top: 2, width: 54, height: 32 },
    };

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
        <nav
          ref={(node) => {
            if (node) mockLayout(node, { left: 10, top: 0, width: 112, height: 36 });
            pill.setHostRef(node);
          }}
          {...pill.hostProps}
        >
          <span
            ref={(node) => {
              if (node) mockLayout(node, { left: 10, top: 2, width: 54, height: 32 });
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
        </nav>
      );
    }

    act(() => {
      root.render(<Demo />);
    });

    const nav = container.querySelector('nav')!;
    const indicator = container.querySelector<HTMLSpanElement>('.tone-pill-indicator')!;
    const hotBtn = container.querySelectorAll('button')[0]!;

    // 鼠标移入触发跟随光泽
    act(() => {
      nav.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerType: 'mouse',
          clientX: 30,
          clientY: 16,
        }),
      );
    });
    expect(indicator.style.getPropertyValue('--tone-glint-x')).toBe('20px');
    expect(indicator.style.getPropertyValue('--tone-glint-y')).toBe('14px');
    expect(indicator.style.getPropertyValue('--tone-glint-o')).toBe('0.75');

    // 鼠标移出归零（React 通过 pointerout + 外部 relatedTarget 合成 onPointerLeave）
    act(() => {
      nav.dispatchEvent(
        new PointerEvent('pointerout', {
          bubbles: true,
          pointerType: 'mouse',
          relatedTarget: document.body,
        }),
      );
    });
    expect(indicator.style.getPropertyValue('--tone-glint-o')).toBe('0');

    // 横向拖拽超过阈值并滑到 profile 中心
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

    // 松手后恢复非拖拽态，且紧随的 click 不会误触发
    act(() => {
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse' }));
    });
    expect(indicator.getAttribute('data-scrubbing')).toBeNull();

    act(() => {
      hotBtn.click();
    });
    expect(selected).toEqual(['profile']);
  });

  it('supports ArrowLeft/ArrowRight/Home/End keyboard navigation and keeps ResizeObserver stable across identical item re-renders', () => {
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
      function Demo({ tick }: { tick: number }) {
        const [active, setActive] = useState<'a' | 'b' | 'c'>('a');
        const pill = useToneGlassPill<'a' | 'b' | 'c'>({
          activeValue: active,
          // 故意每次渲染创建新数组与新函数，验证 hook 不会重复重建 ResizeObserver
          items: ['a', 'b', 'c'],
          onSelect: (next) => {
            selected.push(next);
            setActive(next);
          },
        });

        return (
          <nav data-tick={tick} ref={pill.setHostRef} {...pill.hostProps}>
            <span ref={pill.pillRef} className="tone-glass-pill-active tone-pill-indicator" />
            {(['a', 'b', 'c'] as const).map((id) => (
              <button
                key={id}
                ref={pill.registerItem(id)}
                type="button"
                onKeyDown={(e) => pill.onItemKeyDown(e, id)}
              >
                {id}
              </button>
            ))}
          </nav>
        );
      }

      act(() => root.render(<Demo tick={1} />));
      const navEl = container.querySelector('nav')!;
      mockLayout(navEl, { left: 0, top: 0, width: 160, height: 36 });
      const buttons = container.querySelectorAll<HTMLButtonElement>('button');
      (['a', 'b', 'c'] as const).forEach((id, idx) => mockLayout(buttons[idx]!, boxes[id]!));
      const initialCount = roConstructions;
      act(() => root.render(<Demo tick={2} />));
      act(() => root.render(<Demo tick={3} />));
      expect(roConstructions).toBe(initialCount);
      act(() => {
        buttons[0]!.focus();
        buttons[0]!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
        );
      });
      expect(selected).toEqual(['b']);
      expect(document.activeElement).toBe(buttons[1]);

      act(() => {
        buttons[1]!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }),
        );
      });
      expect(selected).toEqual(['b', 'c']);
      expect(document.activeElement).toBe(buttons[2]);

      act(() => {
        buttons[2]!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }),
        );
      });
      expect(selected).toEqual(['b', 'c', 'a']);
      expect(document.activeElement).toBe(buttons[0]);
    } finally {
      globalThis.ResizeObserver = OrigRO;
    }
  });
});
