import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

export interface ToneLiquidPillOptions<T extends string> {
  /** 当前激活项；为 null/undefined 时隐藏液滴胶囊（例如打开设置页时底部 Dock 无激活态）。 */
  activeValue: T | null | undefined;
  /** 候选项顺序列表，与按钮渲染顺序一致。 */
  items: readonly T[];
  /** 可选禁用项集合，键盘导航与拖拽滑选会自动跳过。 */
  disabledItems?: ReadonlySet<T> | readonly T[];
  /** 切换或拖拽滑选跨项时触发的选中回调。 */
  onSelect: (value: T) => void;
  /** 是否仅在拖拽松手时才提交选中（默认为 false，滑过即切换）。 */
  commitOnRelease?: boolean;
  /** 触发横向拖拽滑选的像素阈值（默认 6px）。 */
  thresholdPx?: number;
  /** 是否启用动效（默认 true；prefers-reduced-motion / data-tone-motion="instant" 时自动退化）。 */
  enabled?: boolean;
}

export type UseToneGlassPillOptions<T extends string> = ToneLiquidPillOptions<T>;

interface PillSlotRect {
  left: number;
  top: number;
  width: number;
  height: number;
  center: number;
}

interface PillFlightSample {
  t: number;
  l: number;
  r: number;
  vl: number;
  vr: number;
  h: number;
  vh: number;
}

interface PillFlightState {
  startTime: number;
  duration: number;
  tl: number;
  tr: number;
  tcy: number;
  th: number;
  samples: PillFlightSample[];
}

// Tone UI v1.3 SSOT 双弹簧液滴物理常数（250Hz 离线求解，零主线程逐帧布局计算）
// - LEAD：运动前缘高速领跑（~9% 弹性过冲）
// - TRAIL：运动后缘受表面张力拖拽拉长后回弹
// - HEIGHT：起飞浮起并按体积守恒在拉伸/压缩时微调厚度
const LEAD_SPRING = { k: 640, c: 27, m: 0.72 } as const;
const TRAIL_SPRING = { k: 265, c: 22, m: 0.86 } as const;
const HEIGHT_SPRING = { k: 500, c: 24, m: 0.75 } as const;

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

function rubberBandOffset(offset: number, limit = 14, elastic = 0.28): number {
  const abs = Math.abs(offset);
  if (abs <= limit || limit <= 0) return offset;
  const over = abs - limit;
  return Math.sign(offset) * (limit + (over * elastic * limit) / (over * elastic + limit));
}

function solveLiquidFlight(
  from: { l: number; r: number; vl: number; vr: number; h: number; vh: number },
  to: { tl: number; tr: number; th: number },
  takeoffLift: boolean,
): { duration: number; samples: PillFlightSample[] } {
  const oldCenter = (from.l + from.r) * 0.5;
  const newCenter = (to.tl + to.tr) * 0.5;
  const dir = newCenter >= oldCenter ? 1 : -1;
  const targetW = Math.max(to.th, to.tr - to.tl);
  const travelDist = Math.abs(newCenter - oldCenter);

  let l = from.l;
  let r = from.r;
  let vl = from.vl;
  let vr = from.vr;
  let h = from.h;
  let vh = from.vh + (takeoffLift && travelDist > 4 ? 72 : 0);

  const stepSec = 0.004; // 250Hz integration
  const maxMs = 420;
  const minMs = travelDist > 4 ? 260 : 180;
  const raw: PillFlightSample[] = [{ t: 0, l, r, vl, vr, h, vh }];

  const leftSpr = dir >= 0 ? TRAIL_SPRING : LEAD_SPRING;
  const rightSpr = dir >= 0 ? LEAD_SPRING : TRAIL_SPRING;
  let elapsedMs = 0;

  while (elapsedMs < maxMs) {
    elapsedMs += stepSec * 1000;
    const currW = Math.max(to.th * 0.85, r - l);
    const stretchRatio = currW / targetW;
    const volDelta = Math.max(-3.2, Math.min(5.2, (1 - stretchRatio) * 10.5));
    const targetH = to.th + volDelta;

    const al = (-leftSpr.k * (l - to.tl) - leftSpr.c * vl) / leftSpr.m;
    const ar = (-rightSpr.k * (r - to.tr) - rightSpr.c * vr) / rightSpr.m;
    vl += al * stepSec;
    l += vl * stepSec;
    vr += ar * stepSec;
    r += vr * stepSec;

    if (r - l < to.th * 0.85) {
      const mid = (l + r) * 0.5;
      l = mid - to.th * 0.425;
      r = mid + to.th * 0.425;
    }

    const ah = (-HEIGHT_SPRING.k * (h - targetH) - HEIGHT_SPRING.c * vh) / HEIGHT_SPRING.m;
    vh += ah * stepSec;
    h += vh * stepSec;

    raw.push({ t: elapsedMs, l, r, vl, vr, h, vh });

    if (
      elapsedMs >= minMs &&
      Math.abs(l - to.tl) < 0.2 &&
      Math.abs(r - to.tr) < 0.2 &&
      Math.abs(vl) < 2 &&
      Math.abs(vr) < 2 &&
      Math.abs(h - to.th) < 0.15 &&
      Math.abs(vh) < 1.5
    ) {
      break;
    }
  }

  // 降采样到 36 个均匀 WAAPI 关键帧，末帧精确落在目标盒模型
  const duration = Math.max(minMs, Math.round(elapsedMs));
  const frameCount = 36;
  const samples: PillFlightSample[] = [];
  for (let i = 0; i < frameCount; i += 1) {
    const idx = Math.min(raw.length - 1, Math.round((i / frameCount) * (raw.length - 1)));
    const s = raw[idx]!;
    samples.push({ ...s, t: (i / frameCount) * duration });
  }
  samples.push({
    t: duration,
    l: to.tl,
    r: to.tr,
    vl: 0,
    vr: 0,
    h: to.th,
    vh: 0,
  });

  return { duration, samples };
}

function interpolateFlightAt(flight: PillFlightState, now: number) {
  const elapsed = Math.max(0, Math.min(flight.duration, now - flight.startTime));
  const samples = flight.samples;
  if (samples.length === 0 || elapsed >= flight.duration) {
    return {
      l: flight.tl,
      r: flight.tr,
      vl: 0,
      vr: 0,
      h: flight.th,
      vh: 0,
    };
  }
  const frac = (elapsed / flight.duration) * (samples.length - 1);
  const i0 = Math.floor(frac);
  const i1 = Math.min(samples.length - 1, i0 + 1);
  const alpha = frac - i0;
  const a = samples[i0]!;
  const b = samples[i1]!;
  return {
    l: a.l + (b.l - a.l) * alpha,
    r: a.r + (b.r - a.r) * alpha,
    vl: a.vl + (b.vl - a.vl) * alpha,
    vr: a.vr + (b.vr - a.vr) * alpha,
    h: a.h + (b.h - a.h) * alpha,
    vh: a.vh + (b.vh - a.vh) * alpha,
  };
}

function pulseDestinationLabel(el: HTMLElement | null, delayMs: number): void {
  if (!el || typeof el.animate !== 'function') return;
  const label = el.querySelector<HTMLElement>('[data-tone-pill-label]');
  if (!label || typeof label.animate !== 'function') return;
  try {
    label.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.032)' }, { transform: 'scale(1)' }],
      {
        delay: delayMs,
        duration: 220,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'none',
      },
    );
  } catch {
    // 无 WAAPI 支持环境静默跳过
  }
}

function launchCausticSheen(pill: HTMLElement | null, duration: number, dir: 1 | -1): void {
  if (!pill || typeof pill.animate !== 'function') return;
  const startX = dir >= 0 ? '-38%' : '38%';
  const endX = dir >= 0 ? '42%' : '-42%';
  try {
    pill.animate(
      [
        { transform: `translate3d(${startX}, 0, 0)`, opacity: 0 },
        { transform: 'translate3d(0%, 0, 0)', opacity: 0.92, offset: 0.36 },
        { transform: `translate3d(${endX}, 0, 0)`, opacity: 0 },
      ],
      {
        duration: Math.max(200, duration),
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        pseudoElement: '::after',
        fill: 'none',
      },
    );
  } catch {
    // 旧引擎或测试 DOM 不支持 pseudoElement WAAPI 时静默降级
  }
}

function isValueDisabled<T extends string>(
  disabledItems: ReadonlySet<T> | readonly T[] | undefined,
  value: T,
): boolean {
  if (!disabledItems) return false;
  if (disabledItems instanceof Set) return disabledItems.has(value);
  return (disabledItems as readonly T[]).includes(value);
}

/**
 * Tone UI v1.3 单元素 GPU 合成器 WAAPI 液态玻璃胶囊物理控制器：
 * - 250Hz 离线求解双弹簧（LEAD k=640,c=27,m=0.72 / TRAIL k=265,c=22,m=0.86 / HEIGHT k=500,c=24,m=0.75）
 * - 飞行全程只改 transform（0 Layout / 0 Paint / 0 rAF），`pointerdown` 0ms 抢跑
 * - 点击当前已激活项：原位液滴浮起（scale3d(1.03, 1.13, 1)）松手回弹
 * - 连点中途打断：从飞行采样曲线实时插值继承位置与速度
 * - 落点文字 `[data-tone-pill-label]` 透镜微放大 + `::after` 棱镜焦散扫光
 * - 横向拖拽滑选：rAF 双弹簧速度耦合拉伸 + 越界橡皮筋阻力 + 松手速度传递回落
 * - 完整支持 RTL、禁用项跳过、prefers-reduced-motion 与 data-tone-motion="instant" 降级
 */
export function useToneLiquidPill<T extends string>({
  activeValue,
  items,
  disabledItems,
  onSelect,
  commitOnRelease = false,
  thresholdPx = 6,
  enabled = true,
}: ToneLiquidPillOptions<T>) {
  const hostRef = useRef<HTMLElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const itemNodesRef = useRef<Map<T, HTMLElement>>(new Map());
  const roRef = useRef<ResizeObserver | null>(null);

  const [ready, setReady] = useState(false);
  const [previewValue, setPreviewValue] = useState<T | undefined>(undefined);

  const prevHostRef = useRef<HTMLElement | null>(null);
  const prevSignatureRef = useRef<string>('');
  const prevActiveRef = useRef<T | null | undefined>(undefined);
  const hasMeasuredRef = useRef(false);
  const mountedRef = useRef(true);
  const draggingRef = useRef(false);
  const pendingTargetRef = useRef<T | undefined>(undefined);
  const suppressClickUntilRef = useRef(0);

  const pillAnimRef = useRef<Animation | null>(null);
  const flightRef = useRef<PillFlightState | null>(null);
  const glideTimerRef = useRef<number | null>(null);

  const restRef = useRef({ l: 0, r: 0, cy: 0, h: 0 });
  const dragRafRef = useRef<number | null>(null);
  const dragLastFrameRef = useRef(0);
  const dragStateRef = useRef({
    l: 0,
    r: 0,
    vl: 0,
    vr: 0,
    h: 0,
    vh: 0,
    cy: 0,
    baseW: 0,
    baseH: 0,
  });

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    smoothVel: number;
    hostLeft: number;
    minL: number;
    maxR: number;
    dragCenterX: number;
    dragW: number;
    slots: Array<PillSlotRect & { value: T; el: HTMLElement }>;
    lastEmitted: T | undefined;
    cleanup: (() => void) | null;
  }>({
    active: false,
    moved: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    smoothVel: 0,
    hostLeft: 0,
    minL: 0,
    maxR: 0,
    dragCenterX: 0,
    dragW: 0,
    slots: [],
    lastEmitted: undefined,
    cleanup: null,
  });

  const itemsRef = useRef(items);
  const disabledItemsRef = useRef(disabledItems);
  const activeValueRef = useRef(activeValue);
  const onSelectRef = useRef(onSelect);
  const commitOnReleaseRef = useRef(commitOnRelease);
  const enabledRef = useRef(enabled);

  const signature = items.join('\u0001');

  const isMotionEnabled = useCallback(() => enabledRef.current && !prefersReducedMotion(), []);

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

  const cancelAnimations = useCallback(() => {
    if (pillAnimRef.current) {
      pillAnimRef.current.cancel();
      pillAnimRef.current = null;
    }
    flightRef.current = null;
  }, []);

  const stopDragLoop = useCallback(() => {
    if (dragRafRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
  }, []);

  const detachDrag = useCallback(() => {
    const cleanup = dragRef.current.cleanup;
    dragRef.current.cleanup = null;
    if (cleanup) cleanup();
  }, []);

  const getLiveState = useCallback(() => {
    if (draggingRef.current) {
      const ds = dragStateRef.current;
      return { l: ds.l, r: ds.r, vl: ds.vl, vr: ds.vr, h: ds.h, vh: ds.vh };
    }
    const flight = flightRef.current;
    if (flight && typeof performance !== 'undefined') {
      const now = performance.now();
      if (now < flight.startTime + flight.duration) {
        return interpolateFlightAt(flight, now);
      }
    }
    const rest = restRef.current;
    return { l: rest.l, r: rest.r, vl: 0, vr: 0, h: rest.h, vh: 0 };
  }, []);

  const measureSlot = useCallback(
    (targetValue: T | null | undefined): (PillSlotRect & { el: HTMLElement }) | null => {
      const host = hostRef.current;
      if (!host || targetValue === null || targetValue === undefined) return null;
      const el = itemNodesRef.current.get(targetValue);
      if (!el) return null;

      // 优先使用 getBoundingClientRect 计算容器内坐标（兼容滚动容器）；若在 JSDOM/happy-dom 仅 mock 了 offset* 则回退 offset*
      const hostRect = host.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      if (elRect.width > 0 && elRect.height > 0 && hostRect.width > 0) {
        const left = elRect.left - hostRect.left + host.scrollLeft;
        const top = elRect.top - hostRect.top + host.scrollTop;
        return {
          el,
          left,
          top,
          width: elRect.width,
          height: elRect.height,
          center: left + elRect.width / 2,
        };
      }

      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w <= 0 || h <= 0) return null;
      return {
        el,
        left: el.offsetLeft,
        top: el.offsetTop,
        width: w,
        height: h,
        center: el.offsetLeft + w / 2,
      };
    },
    [],
  );

  const commitRestingBox = useCallback((slot: PillSlotRect) => {
    const host = hostRef.current;
    const pill = pillRef.current;
    if (!host || !pill) return;
    const w = Math.max(slot.height, slot.width);
    const cy = slot.top + slot.height * 0.5;
    restRef.current = {
      l: slot.left,
      r: slot.left + slot.width,
      cy,
      h: slot.height,
    };
    pill.style.opacity = '1';
    pill.style.width = `${Number(w.toFixed(2))}px`;
    pill.style.height = `${Number(slot.height.toFixed(2))}px`;
    pill.style.transformOrigin = '0 50%';
    pill.style.transform = `translate3d(${Number(slot.left.toFixed(2))}px, ${Number(slot.top.toFixed(2))}px, 0)`;
    setDataFlag(host, 'tonePillReady', true);
  }, []);

  const hidePill = useCallback(() => {
    const host = hostRef.current;
    const pill = pillRef.current;
    cancelAnimations();
    clearGlideTimer();
    setGlidingDom(false);
    setDataFlag(host, 'tonePillReady', false);
    setDataFlag(pill, 'animated', false);
    if (pill) {
      pill.style.opacity = '0';
    }
    restRef.current.h = 0;
  }, [cancelAnimations, clearGlideTimer, setGlidingDom]);

  const launchFlight = useCallback(
    (
      from: { l: number; r: number; vl: number; vr: number; h: number; vh: number },
      target: PillSlotRect & { el?: HTMLElement | null },
      options?: { takeoffLift?: boolean },
    ) => {
      const pill = pillRef.current;
      if (!pill) return;

      cancelAnimations();
      commitRestingBox(target);

      const motionOn = isMotionEnabled();
      setDataFlag(pill, 'animated', motionOn);
      if (!motionOn) {
        clearGlideTimer();
        setGlidingDom(false);
        return;
      }

      const tl = target.left;
      const tr = target.left + target.width;
      const targetW = Math.max(target.height, target.width);
      const targetH = target.height;
      const ty = target.top;
      const tcy = target.top + target.height * 0.5;

      const { duration, samples } = solveLiquidFlight(
        from,
        { tl, tr, th: targetH },
        options?.takeoffLift ?? true,
      );

      clearGlideTimer();
      setGlidingDom(true);
      glideTimerRef.current = window.setTimeout(() => {
        glideTimerRef.current = null;
        if (!draggingRef.current) setGlidingDom(false);
      }, duration);

      const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
      flightRef.current = { startTime, duration, tl, tr, tcy, th: targetH, samples };

      const dir: 1 | -1 = (tl + tr) * 0.5 >= (from.l + from.r) * 0.5 ? 1 : -1;

      if (typeof pill.animate === 'function') {
        const pillFrames: Keyframe[] = [];
        for (let i = 0; i < samples.length; i += 1) {
          const s = samples[i]!;
          const w = Math.max(targetH * 0.85, s.r - s.l);
          const sx = w / targetW;
          const sy = s.h / targetH;
          pillFrames.push({
            transform: `translate3d(${s.l.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale3d(${sx.toFixed(4)}, ${sy.toFixed(4)}, 1)`,
          });
        }

        try {
          const anim = pill.animate(pillFrames, {
            duration,
            easing: 'linear',
            fill: 'none',
          });
          pillAnimRef.current = anim;
          anim.onfinish = () => {
            if (pillAnimRef.current === anim) {
              pillAnimRef.current = null;
              flightRef.current = null;
              if (!draggingRef.current) {
                clearGlideTimer();
                setGlidingDom(false);
              }
            }
          };
        } catch {
          flightRef.current = null;
        }

        if (Math.abs((from.l + from.r) * 0.5 - target.center) > 6) {
          launchCausticSheen(pill, duration, dir);
        }
      }

      if (target.el && Math.abs((from.l + from.r) * 0.5 - target.center) > 8) {
        pulseDestinationLabel(target.el, Math.round(duration * 0.28));
      }
    },
    [cancelAnimations, clearGlideTimer, commitRestingBox, isMotionEnabled, setGlidingDom],
  );

  const launchPressLift = useCallback(
    (slot: PillSlotRect) => {
      const pill = pillRef.current;
      if (!pill || !isMotionEnabled()) return;
      cancelAnimations();
      commitRestingBox(slot);
      setGlidingDom(true);
      if (typeof pill.animate !== 'function') return;
      const ty = slot.top;
      const tx = slot.left;
      try {
        const anim = pill.animate(
          [
            {
              transform: `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale3d(1, 1, 1)`,
            },
            {
              transform: `translate3d(${(tx - slot.width * 0.015).toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale3d(1.03, 1.13, 1)`,
            },
          ],
          {
            duration: 130,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'forwards',
          },
        );
        pillAnimRef.current = anim;
      } catch {
        // 无 WAAPI 支持环境静默跳过
      }
    },
    [cancelAnimations, commitRestingBox, isMotionEnabled, setGlidingDom],
  );

  const syncDom = useCallback(
    (allowAnimate: boolean) => {
      if (draggingRef.current) return;
      const host = hostRef.current;
      const curActive = activeValueRef.current;
      const curSig = itemsRef.current.join('\u0001');

      const sameHost = host !== null && prevHostRef.current === host;
      const sameGroup = prevSignatureRef.current === curSig;
      const hadPrev = prevActiveRef.current !== null && prevActiveRef.current !== undefined;
      const changed = prevActiveRef.current !== curActive;

      prevHostRef.current = host;
      prevSignatureRef.current = curSig;
      prevActiveRef.current = curActive;
      pendingTargetRef.current = undefined;

      if (!host) {
        clearGlideTimer();
        setGlidingDom(false);
        return;
      }

      const slot = measureSlot(curActive);
      if (!slot) {
        hidePill();
        return;
      }

      const shouldAnimate =
        allowAnimate &&
        hasMeasuredRef.current &&
        sameHost &&
        sameGroup &&
        hadPrev &&
        changed &&
        isMotionEnabled();

      if (!shouldAnimate) {
        hasMeasuredRef.current = true;
        cancelAnimations();
        clearGlideTimer();
        setGlidingDom(false);
        setDataFlag(pillRef.current, 'animated', false);
        commitRestingBox(slot);
        setReady(true);
        return;
      }

      setReady(true);
      const rest = restRef.current;
      const alreadyHeadingThere =
        Math.abs(rest.l - slot.left) < 1 &&
        Math.abs(rest.r - (slot.left + slot.width)) < 1 &&
        Math.abs(rest.h - slot.height) < 1;

      if (alreadyHeadingThere) {
        return;
      }

      const live = getLiveState();
      launchFlight(live, slot, { takeoffLift: true });
    },
    [
      cancelAnimations,
      clearGlideTimer,
      commitRestingBox,
      getLiveState,
      hidePill,
      isMotionEnabled,
      launchFlight,
      measureSlot,
      setGlidingDom,
    ],
  );

  const observeHost = useCallback(() => {
    roRef.current?.disconnect();
    roRef.current = null;
    const host = hostRef.current;
    if (!host || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (draggingRef.current) return;
      const target = pendingTargetRef.current ?? activeValueRef.current;
      const slot = measureSlot(target);
      if (!slot) return;
      const activeFlight =
        flightRef.current !== null &&
        typeof performance !== 'undefined' &&
        performance.now() < flightRef.current.startTime + flightRef.current.duration;
      if (!activeFlight) {
        commitRestingBox(slot);
      }
    });
    ro.observe(host);
    for (const node of itemNodesRef.current.values()) {
      ro.observe(node);
    }
    roRef.current = ro;
  }, [commitRestingBox, measureSlot]);

  useLayoutEffect(() => {
    itemsRef.current = items;
    disabledItemsRef.current = disabledItems;
    activeValueRef.current = activeValue;
    onSelectRef.current = onSelect;
    commitOnReleaseRef.current = commitOnRelease;
    enabledRef.current = enabled;
  });

  useLayoutEffect(() => {
    syncDom(true);
  }, [activeValue, signature, syncDom]);

  useLayoutEffect(() => {
    observeHost();
  }, [signature, observeHost]);

  useEffect(() => {
    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled && !draggingRef.current) {
          const slot = measureSlot(activeValueRef.current);
          if (slot) commitRestingBox(slot);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [commitRestingBox, measureSlot]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearGlideTimer();
      roRef.current?.disconnect();
      roRef.current = null;
      detachDrag();
      stopDragLoop();
      cancelAnimations();
    };
  }, [cancelAnimations, clearGlideTimer, detachDrag, stopDragLoop]);

  const setHostRef = useCallback(
    (node: HTMLElement | null) => {
      if (hostRef.current === node) return;
      hostRef.current = node;
      if (!node) {
        roRef.current?.disconnect();
        roRef.current = null;
        prevHostRef.current = null;
        hasMeasuredRef.current = false;
        clearGlideTimer();
        cancelAnimations();
        return;
      }
      syncDom(false);
      observeHost();
    },
    [cancelAnimations, clearGlideTimer, observeHost, syncDom],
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

  // 纯 transform 拖拽物理 rAF 循环（仅在横向拖动超阈值期间运行，0 width/height 写入）
  const startDragLoop = useCallback(() => {
    if (dragRafRef.current !== null || typeof window === 'undefined' || !mountedRef.current) return;
    dragLastFrameRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const tick = (now: number) => {
      if (!mountedRef.current || !draggingRef.current) {
        dragRafRef.current = null;
        return;
      }
      const dt = Math.min(0.032, Math.max(0.001, (now - dragLastFrameRef.current) / 1000));
      dragLastFrameRef.current = now;
      const ds = dragStateRef.current;
      const d = dragRef.current;
      const vel = d.smoothVel;
      const speedNorm = Math.min(1, Math.abs(vel) / 1400);
      const targetH = ds.baseH + 7 - speedNorm * 2.5;
      const elasticExtra = Math.min(24, Math.abs(vel) * 0.016);

      let dragTargetL = d.dragCenterX - d.dragW / 2;
      let dragTargetR = d.dragCenterX + d.dragW / 2;
      if (vel > 20) {
        dragTargetR += elasticExtra * 0.45;
        dragTargetL -= elasticExtra * 0.55;
      } else if (vel < -20) {
        dragTargetL -= elasticExtra * 0.45;
        dragTargetR += elasticExtra * 0.55;
      }
      if (dragTargetL < d.minL) {
        dragTargetL = d.minL - rubberBandOffset(d.minL - dragTargetL, 18, 0.34);
      }
      if (dragTargetR > d.maxR) {
        dragTargetR = d.maxR + rubberBandOffset(dragTargetR - d.maxR, 18, 0.34);
      }

      const leftSpr = vel >= 0 ? TRAIL_SPRING : LEAD_SPRING;
      const rightSpr = vel >= 0 ? LEAD_SPRING : TRAIL_SPRING;
      const subSteps = Math.max(2, Math.ceil(dt / 0.008));
      const h = dt / subSteps;

      for (let i = 0; i < subSteps; i += 1) {
        const al = (-leftSpr.k * (ds.l - dragTargetL) - leftSpr.c * ds.vl) / leftSpr.m;
        const ar = (-rightSpr.k * (ds.r - dragTargetR) - rightSpr.c * ds.vr) / rightSpr.m;
        ds.vl += al * h;
        ds.l += ds.vl * h;
        ds.vr += ar * h;
        ds.r += ds.vr * h;
        if (ds.r - ds.l < ds.baseH * 0.85) {
          const mid = (ds.l + ds.r) * 0.5;
          ds.l = mid - ds.baseH * 0.425;
          ds.r = mid + ds.baseH * 0.425;
        }
        const ah =
          (-HEIGHT_SPRING.k * (ds.h - targetH) - HEIGHT_SPRING.c * ds.vh) / HEIGHT_SPRING.m;
        ds.vh += ah * h;
        ds.h += ds.vh * h;
      }

      const pill = pillRef.current;
      if (pill && ds.baseW > 0 && ds.baseH > 0) {
        const w = Math.max(ds.baseH * 0.85, ds.r - ds.l);
        const sx = w / ds.baseW;
        const sy = ds.h / ds.baseH;
        const ty = ds.cy - ds.baseH * 0.5;
        pill.style.transform = `translate3d(${ds.l.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale3d(${sx.toFixed(4)}, ${sy.toFixed(4)}, 1)`;
      }

      dragRafRef.current = window.requestAnimationFrame(tick);
    };

    dragRafRef.current = window.requestAnimationFrame(tick);
  }, []);

  const onItemPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>, itemValue: T) => {
      if (event.button !== 0 || typeof window === 'undefined') return;
      if (isValueDisabled(disabledItemsRef.current, itemValue)) return;
      const host = hostRef.current;
      if (!host) return;

      detachDrag();
      stopDragLoop();
      if (!isMotionEnabled()) return;

      const hostRect = host.getBoundingClientRect();
      const slots: Array<PillSlotRect & { value: T; el: HTMLElement }> = [];
      for (const key of itemsRef.current) {
        if (isValueDisabled(disabledItemsRef.current, key)) continue;
        const slot = measureSlot(key);
        if (slot) slots.push({ ...slot, value: key });
      }
      if (slots.length === 0) return;

      const firstSlot = slots[0]!;
      const lastSlot = slots[slots.length - 1]!;
      const clickedSlot = slots.find((sl) => sl.value === itemValue);
      const isDifferentTab = Boolean(clickedSlot && itemValue !== activeValueRef.current);

      // pointerdown 0ms 抢跑：点击其他 tab 立即起飞；点击当前激活 tab 播放液滴浮起按压
      if (isDifferentTab && clickedSlot) {
        pendingTargetRef.current = itemValue;
        const live = getLiveState();
        launchFlight(live, clickedSlot, { takeoffLift: true });
      } else if (clickedSlot) {
        launchPressLift(clickedSlot);
      }

      const liveNow = getLiveState();
      const d = dragRef.current;
      d.active = true;
      d.moved = false;
      d.pointerId = event.pointerId;
      d.startX = event.clientX;
      d.startY = event.clientY;
      d.lastX = event.clientX;
      d.lastTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
      d.smoothVel = 0;
      d.hostLeft = hostRect.left;
      d.minL = firstSlot.left;
      d.maxR = lastSlot.left + lastSlot.width;
      d.dragCenterX = (liveNow.l + liveNow.r) * 0.5;
      d.dragW = Math.max(liveNow.h, liveNow.r - liveNow.l);
      d.slots = slots;
      d.lastEmitted = clickedSlot ? itemValue : (activeValueRef.current ?? undefined);

      const finish = (cancelled: boolean) => {
        const wasMoved = d.moved;
        const targetVal = d.lastEmitted ?? itemValue;
        const releaseVel =
          wasMoved && !cancelled ? Math.max(-2200, Math.min(2200, d.smoothVel)) : 0;

        d.active = false;
        d.moved = false;
        draggingRef.current = false;
        setDataFlag(pillRef.current, 'scrubbing', false);
        stopDragLoop();
        detachDrag();
        setPreviewValue(undefined);

        if (wasMoved && !cancelled) {
          suppressClickUntilRef.current =
            (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 240;
          const slot = d.slots.find((sl) => sl.value === targetVal);
          if (slot) {
            pendingTargetRef.current = targetVal;
            const ds = dragStateRef.current;
            launchFlight(
              {
                l: ds.l,
                r: ds.r,
                vl: releaseVel * 0.85,
                vr: releaseVel * 0.85,
                h: ds.h,
                vh: ds.vh,
              },
              slot,
              { takeoffLift: false },
            );
          }
          if (commitOnReleaseRef.current && targetVal !== activeValueRef.current) {
            onSelectRef.current(targetVal);
          }
        } else if (cancelled) {
          pendingTargetRef.current = undefined;
          const activeSlot = d.slots.find((sl) => sl.value === activeValueRef.current);
          if (activeSlot) {
            launchFlight(getLiveState(), activeSlot, { takeoffLift: false });
          } else {
            setGlidingDom(false);
          }
        } else if (!isDifferentTab && clickedSlot) {
          // 松开已激活 tab：从 1.13 倍按压浮起弹性回落
          launchFlight(
            {
              l: clickedSlot.left - clickedSlot.width * 0.015,
              r: clickedSlot.left + clickedSlot.width * 1.015,
              vl: 0,
              vr: 0,
              h: clickedSlot.height * 1.13,
              vh: 0,
            },
            clickedSlot,
            { takeoffLift: false },
          );
        }
      };

      const onWindowPointerMove = (ev: PointerEvent) => {
        if (!d.active || ev.pointerId !== d.pointerId) return;
        const absDx = Math.abs(ev.clientX - d.startX);
        const absDy = Math.abs(ev.clientY - d.startY);
        if (!d.moved) {
          if (absDx < thresholdPx && absDy < thresholdPx) return;
          if (absDy > absDx) {
            finish(true);
            return;
          }
          const snap = getLiveState();
          const rest = restRef.current;
          cancelAnimations();
          dragStateRef.current = {
            l: snap.l,
            r: snap.r,
            vl: snap.vl,
            vr: snap.vr,
            h: snap.h,
            vh: snap.vh,
            cy: rest.cy,
            baseW: Math.max(rest.h, rest.r - rest.l),
            baseH: rest.h,
          };
          d.moved = true;
          draggingRef.current = true;
          clearGlideTimer();
          setDataFlag(pillRef.current, 'scrubbing', true);
          setGlidingDom(true);
          startDragLoop();
        }

        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const dt = Math.max(0.004, (now - d.lastTime) / 1000);
        const instantVel = (ev.clientX - d.lastX) / dt;
        d.smoothVel = Math.max(-2200, Math.min(2200, d.smoothVel * 0.55 + instantVel * 0.45));
        d.lastX = ev.clientX;
        d.lastTime = now;

        const currentHost = hostRef.current;
        const scrollLeft = currentHost ? currentHost.scrollLeft : 0;
        const localX = ev.clientX - d.hostLeft + scrollLeft;
        d.dragCenterX = localX;

        let nearest = d.slots[0]!;
        let minDist = Number.POSITIVE_INFINITY;
        for (let i = 0; i < d.slots.length; i += 1) {
          const sl = d.slots[i]!;
          const dist = Math.abs(localX - sl.center);
          if (dist < minDist) {
            minDist = dist;
            nearest = sl;
          }
        }

        d.dragW = nearest.width;
        if (nearest.value !== d.lastEmitted) {
          d.lastEmitted = nearest.value;
          setPreviewValue(nearest.value);
          if (!commitOnReleaseRef.current) {
            onSelectRef.current(nearest.value);
          }
        }
      };

      const onWindowPointerUp = (ev: PointerEvent) => {
        if (!d.active || ev.pointerId !== d.pointerId) return;
        finish(false);
      };
      const onWindowPointerCancel = (ev: PointerEvent) => {
        if (!d.active || ev.pointerId !== d.pointerId) return;
        finish(true);
      };
      const onWindowBlur = () => {
        if (!d.active) return;
        finish(true);
      };

      window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
      window.addEventListener('pointerup', onWindowPointerUp, { passive: true });
      window.addEventListener('pointercancel', onWindowPointerCancel, { passive: true });
      window.addEventListener('blur', onWindowBlur);
      d.cleanup = () => {
        window.removeEventListener('pointermove', onWindowPointerMove);
        window.removeEventListener('pointerup', onWindowPointerUp);
        window.removeEventListener('pointercancel', onWindowPointerCancel);
        window.removeEventListener('blur', onWindowBlur);
      };
    },
    [
      cancelAnimations,
      clearGlideTimer,
      detachDrag,
      getLiveState,
      isMotionEnabled,
      launchFlight,
      launchPressLift,
      measureSlot,
      setGlidingDom,
      startDragLoop,
      stopDragLoop,
      thresholdPx,
    ],
  );

  const shouldSuppressClick = useCallback(
    () =>
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) <
      suppressClickUntilRef.current,
    [],
  );

  const onItemKeyDown = useCallback((event: ReactKeyboardEvent<HTMLElement>, itemValue: T) => {
    const list = itemsRef.current;
    const enabledList = list.filter((v) => !isValueDisabled(disabledItemsRef.current, v));
    if (enabledList.length < 2) return;
    const index = enabledList.indexOf(itemValue);
    if (index < 0) return;

    const host = hostRef.current;
    const isRtl =
      typeof window !== 'undefined' &&
      host !== null &&
      window.getComputedStyle(host).direction === 'rtl';
    const forwardKey = isRtl ? 'ArrowLeft' : 'ArrowRight';
    const backwardKey = isRtl ? 'ArrowRight' : 'ArrowLeft';

    let nextIndex = -1;
    if (event.key === forwardKey || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % enabledList.length;
    } else if (event.key === backwardKey || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + enabledList.length) % enabledList.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = enabledList.length - 1;
    }
    if (nextIndex < 0) return;

    event.preventDefault();
    const nextValue = enabledList[nextIndex]!;
    const targetNode = itemNodesRef.current.get(nextValue);
    targetNode?.focus();
    if (host && host.scrollWidth > host.clientWidth + 1) {
      targetNode?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
    if (nextValue !== activeValueRef.current) {
      onSelectRef.current(nextValue);
    }
  }, []);

  return {
    setHostRef,
    pillRef,
    ready,
    previewValue,
    registerItem,
    shouldSuppressClick,
    onItemKeyDown,
    onItemPointerDown,
    hostProps: {
      'data-tone-glass-host': '',
    },
  };
}

export const useToneGlassPill = useToneLiquidPill;
