import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export interface UseToneGlassPillOptions<T extends string> {
  /** 当前激活项；为 null 时隐藏液滴胶囊。 */
  activeValue: T | null;
  /** 候选项顺序列表，与渲染顺序一致。 */
  items: readonly T[];
  /** 拖拽滑选跨项或键盘导航时触发的选中回调。 */
  onSelect: (value: T) => void;
}

interface PillBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const SCRUB_THRESHOLD_PX = 6;
const GLIDE_BLOOM_MS = 240;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.getAttribute('data-tone-motion') === 'instant') return true;
  if (typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function setDataFlag(el: HTMLElement | null, key: string, on: boolean): void {
  if (!el) return;
  if (on) {
    el.dataset[key] = 'true';
  } else {
    delete el.dataset[key];
  }
}

/**
 * 零依赖、SSR 安全的 Tone UI v1.3 灵动液态玻璃滑行胶囊：
 * - 独立滑动液滴层直接驱动 DOM `transform + width` 弹簧滑行（首帧/SSR/jsdom 安全降级为静态高亮）
 * - 滑行瞬间液滴微缩放折射（`data-gliding="true"` + `data-tone-glass-gliding="true"`）
 * - 鼠标指针跟随 110px 折射光斑（`--tone-glint-x` / `--tone-glint-y` / `--tone-glint-o`）
 * - 按住横向拖拽滑选（drag-to-scrub），自动遵守 `prefers-reduced-motion` 与 `data-tone-motion="instant"`
 */
export function useToneGlassPill<T extends string>({
  activeValue,
  items,
  onSelect,
}: UseToneGlassPillOptions<T>) {
  const hostRef = useRef<HTMLElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const itemNodesRef = useRef<Map<T, HTMLElement>>(new Map());
  const roRef = useRef<ResizeObserver | null>(null);

  const prevHostRef = useRef<HTMLElement | null>(null);
  const prevSignatureRef = useRef<string>('');
  const prevActiveRef = useRef<T | null>(null);
  const glideTimerRef = useRef<number | null>(null);
  const suppressClickUntilRef = useRef<number>(0);
  const cleanupScrubRef = useRef<(() => void) | null>(null);
  const scrubbingRef = useRef(false);

  const itemsRef = useRef(items);
  const activeValueRef = useRef(activeValue);
  const onSelectRef = useRef(onSelect);

  const signature = items.join('\u0001');

  const clearGlideTimer = useCallback(() => {
    if (glideTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(glideTimerRef.current);
      glideTimerRef.current = null;
    }
  }, []);

  const setGlidingDom = useCallback((on: boolean) => {
    setDataFlag(hostRef.current, 'toneGlassGliding', on);
    setDataFlag(pillRef.current, 'gliding', on);
  }, []);

  const triggerGlideBloom = useCallback(() => {
    if (prefersReducedMotion()) return;
    clearGlideTimer();
    setGlidingDom(true);
    glideTimerRef.current = window.setTimeout(() => {
      glideTimerRef.current = null;
      if (!scrubbingRef.current) setGlidingDom(false);
    }, GLIDE_BLOOM_MS);
  }, [clearGlideTimer, setGlidingDom]);

  const measureActive = useCallback((value: T | null): PillBox | null => {
    if (value === null) return null;
    const node = itemNodesRef.current.get(value);
    if (!node) return null;
    const w = node.offsetWidth;
    const h = node.offsetHeight;
    if (w <= 0 || h <= 0) return null;
    return { x: node.offsetLeft, y: node.offsetTop, w, h };
  }, []);

  const applyBoxDom = useCallback((next: PillBox | null, animate: boolean) => {
    const host = hostRef.current;
    const pill = pillRef.current;
    if (!host || !pill || !next) {
      setDataFlag(host, 'tonePillReady', false);
      setDataFlag(pill, 'animated', false);
      return;
    }
    setDataFlag(pill, 'animated', animate);
    pill.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
    pill.style.width = `${next.w}px`;
    pill.style.height = `${next.h}px`;
    setDataFlag(host, 'tonePillReady', true);
  }, []);

  const syncDom = useCallback(
    (allowAnimate: boolean) => {
      if (scrubbingRef.current) return;
      const host = hostRef.current;
      const curActive = activeValueRef.current;
      const curSig = itemsRef.current.join('\u0001');

      const sameHost = host !== null && prevHostRef.current === host;
      const sameGroup = prevSignatureRef.current === curSig;
      const hadPrev = prevActiveRef.current !== null;
      const changed = prevActiveRef.current !== curActive;

      prevHostRef.current = host;
      prevSignatureRef.current = curSig;
      prevActiveRef.current = curActive;

      if (!host) {
        clearGlideTimer();
        setGlidingDom(false);
        return;
      }

      const next = measureActive(curActive);
      const shouldAnimate =
        allowAnimate &&
        sameHost &&
        sameGroup &&
        hadPrev &&
        changed &&
        next !== null &&
        !prefersReducedMotion();

      applyBoxDom(next, shouldAnimate);
      if (shouldAnimate) {
        triggerGlideBloom();
      } else {
        clearGlideTimer();
        setGlidingDom(false);
      }
    },
    [applyBoxDom, clearGlideTimer, measureActive, setGlidingDom, triggerGlideBloom],
  );

  const observeHost = useCallback(() => {
    roRef.current?.disconnect();
    roRef.current = null;
    const host = hostRef.current;
    if (!host || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (scrubbingRef.current || glideTimerRef.current !== null) return;
      applyBoxDom(measureActive(activeValueRef.current), false);
    });
    ro.observe(host);
    for (const node of itemNodesRef.current.values()) {
      ro.observe(node);
    }
    roRef.current = ro;
  }, [applyBoxDom, measureActive]);

  useIsoLayoutEffect(() => {
    itemsRef.current = items;
    activeValueRef.current = activeValue;
    onSelectRef.current = onSelect;
  });

  useIsoLayoutEffect(() => {
    syncDom(true);
    observeHost();
  }, [activeValue, signature, syncDom, observeHost]);

  useEffect(() => {
    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled && !scrubbingRef.current) {
          applyBoxDom(measureActive(activeValueRef.current), false);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [applyBoxDom, measureActive]);

  useEffect(
    () => () => {
      clearGlideTimer();
      roRef.current?.disconnect();
      roRef.current = null;
      cleanupScrubRef.current?.();
      cleanupScrubRef.current = null;
    },
    [clearGlideTimer],
  );

  const setHostRef = useCallback(
    (node: HTMLElement | null) => {
      if (hostRef.current === node) return;
      hostRef.current = node;
      if (!node) {
        roRef.current?.disconnect();
        roRef.current = null;
        prevHostRef.current = null;
        clearGlideTimer();
        return;
      }
      syncDom(false);
      observeHost();
    },
    [clearGlideTimer, observeHost, syncDom],
  );

  const registerItem = useCallback(
    (value: T) => (node: HTMLElement | null) => {
      if (node) {
        itemNodesRef.current.set(value, node);
      } else {
        itemNodesRef.current.delete(value);
      }
    },
    [],
  );

  const updateGlint = useCallback((clientX: number, clientY: number) => {
    const pill = pillRef.current;
    if (!pill || prefersReducedMotion()) return;
    const rect = pill.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pill.style.setProperty('--tone-glint-x', `${Math.round(clientX - rect.left)}px`);
    pill.style.setProperty('--tone-glint-y', `${Math.round(clientY - rect.top)}px`);
    pill.style.setProperty('--tone-glint-o', '0.75');
  }, []);

  const clearGlint = useCallback(() => {
    const pill = pillRef.current;
    if (!pill) return;
    pill.style.setProperty('--tone-glint-o', '0');
  }, []);

  const startScrub = useCallback(
    (event: ReactPointerEvent<HTMLElement>, itemValue: T) => {
      if (event.button !== 0 || prefersReducedMotion()) return;
      const host = hostRef.current;
      if (!host) return;
      const list = itemsRef.current;
      if (list.length < 2) return;

      const metrics: Array<{ value: T; x: number; y: number; w: number; h: number }> = [];
      for (const key of list) {
        const el = itemNodesRef.current.get(key);
        if (!el || el.offsetWidth <= 0 || el.offsetHeight <= 0) continue;
        metrics.push({
          value: key,
          x: el.offsetLeft,
          y: el.offsetTop,
          w: el.offsetWidth,
          h: el.offsetHeight,
        });
      }
      if (metrics.length < 2) return;

      const startMetric =
        metrics.find((m) => m.value === activeValueRef.current) ??
        metrics.find((m) => m.value === itemValue);
      if (!startMetric) return;

      cleanupScrubRef.current?.();

      const startClientX = event.clientX;
      const pointerId = event.pointerId;
      const hostRect = host.getBoundingClientRect();
      const grabOffset = startClientX - (hostRect.left + startMetric.x);
      const minX = metrics[0]!.x;
      const last = metrics[metrics.length - 1]!;
      const maxRight = last.x + last.w;

      let activeScrub = false;
      let latestTarget = activeValueRef.current ?? itemValue;

      const detach = () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', finishScrub);
        window.removeEventListener('pointercancel', finishScrub);
        cleanupScrubRef.current = null;
      };

      const handleMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return;
        const dx = moveEvent.clientX - startClientX;

        if (!activeScrub) {
          if (Math.abs(dx) < SCRUB_THRESHOLD_PX) return;
          activeScrub = true;
          scrubbingRef.current = true;
          clearGlideTimer();
          setDataFlag(pillRef.current, 'scrubbing', true);
          setGlidingDom(true);
        }

        const relX = moveEvent.clientX - hostRect.left;
        let hit = metrics[0]!;
        let bestDist = Infinity;
        for (const m of metrics) {
          const center = m.x + m.w / 2;
          const dist = Math.abs(relX - center);
          if (dist < bestDist) {
            bestDist = dist;
            hit = m;
          }
        }

        const pillW = hit.w;
        const clampedX = Math.max(minX, Math.min(maxRight - pillW, relX - grabOffset));
        applyBoxDom({ x: clampedX, y: hit.y, w: pillW, h: hit.h }, false);

        if (moveEvent.pointerType === 'mouse') {
          updateGlint(moveEvent.clientX, moveEvent.clientY);
        }

        if (hit.value !== latestTarget) {
          latestTarget = hit.value;
          onSelectRef.current(hit.value);
        }
      };

      const finishScrub = (endEvent: PointerEvent) => {
        if (endEvent.pointerId !== pointerId) return;
        detach();

        if (!activeScrub) return;

        suppressClickUntilRef.current = performance.now() + 260;
        scrubbingRef.current = false;
        setDataFlag(pillRef.current, 'scrubbing', false);
        const settled = measureActive(latestTarget);
        if (settled) applyBoxDom(settled, true);
        clearGlideTimer();
        glideTimerRef.current = window.setTimeout(() => {
          glideTimerRef.current = null;
          setGlidingDom(false);
        }, 160);
      };

      cleanupScrubRef.current = detach;
      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', finishScrub);
      window.addEventListener('pointercancel', finishScrub);
    },
    [applyBoxDom, clearGlideTimer, measureActive, setGlidingDom, updateGlint],
  );

  const shouldSuppressClick = useCallback(
    () =>
      typeof performance !== 'undefined'
        ? performance.now() < suppressClickUntilRef.current
        : false,
    [],
  );

  const onItemKeyDown = useCallback((event: ReactKeyboardEvent<HTMLElement>, itemValue: T) => {
    const list = itemsRef.current;
    if (list.length < 2) return;
    const index = list.indexOf(itemValue);
    if (index < 0) return;
    let nextIndex = -1;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % list.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + list.length) % list.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = list.length - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const nextValue = list[nextIndex]!;
    itemNodesRef.current.get(nextValue)?.focus();
    if (nextValue !== activeValueRef.current) {
      onSelectRef.current(nextValue);
    }
  }, []);

  return {
    setHostRef,
    pillRef,
    registerItem,
    shouldSuppressClick,
    onItemKeyDown,
    hostProps: {
      'data-tone-glass-host': '',
      onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
        if (event.pointerType === 'mouse') updateGlint(event.clientX, event.clientY);
      },
      onPointerLeave: () => {
        clearGlint();
      },
    },
    onItemPointerDown: startScrub,
  };
}
