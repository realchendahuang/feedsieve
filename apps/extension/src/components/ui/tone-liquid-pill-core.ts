/**
 * Tone UI v1.3 纯 TS（零 React 依赖）250Hz 离线双弹簧 WAAPI 液态玻璃胶囊物理内核。
 * 供 React 侧 `useToneLiquidPill`（Popup / SidePanel）与原生 DOM 侧（如 X.com 帖子洞察浮层）单源共用。
 */

export interface PillSlotRect {
  left: number;
  top: number;
  width: number;
  height: number;
  center: number;
}

export interface PillFlightSample {
  t: number;
  l: number;
  r: number;
  vl: number;
  vr: number;
  h: number;
  vh: number;
}

export interface PillFlightState {
  startTime: number;
  duration: number;
  tl: number;
  tr: number;
  tcy: number;
  th: number;
  samples: PillFlightSample[];
}

export interface PillKinematics {
  l: number;
  r: number;
  vl: number;
  vr: number;
  h: number;
  vh: number;
}

// Tone UI v1.3 SSOT 双弹簧液滴物理常数（250Hz 离线求解，零主线程逐帧布局计算）
// - LEAD：运动前缘高速领跑（~9% 弹性过冲）
// - TRAIL：运动后缘受表面张力拖拽拉长后回弹
// - HEIGHT：起飞浮起并按体积守恒在拉伸/压缩时微调厚度
export const LEAD_SPRING = { k: 640, c: 27, m: 0.72 } as const;
export const TRAIL_SPRING = { k: 265, c: 22, m: 0.86 } as const;
export const HEIGHT_SPRING = { k: 500, c: 24, m: 0.75 } as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.getAttribute('data-tone-motion') === 'instant') return true;
  if (typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function setDataFlag(el: HTMLElement | null, key: string, on: boolean): void {
  if (!el) return;
  if (on) {
    el.dataset[key] = 'true';
  } else {
    delete el.dataset[key];
  }
}

export function rubberBandOffset(offset: number, limit = 14, elastic = 0.28): number {
  const abs = Math.abs(offset);
  if (abs <= limit || limit <= 0) return offset;
  const over = abs - limit;
  return Math.sign(offset) * (limit + (over * elastic * limit) / (over * elastic + limit));
}

export function solveLiquidFlight(
  from: PillKinematics,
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

export function interpolateFlightAt(flight: PillFlightState, now: number): PillKinematics {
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

export function pulseDestinationLabel(el: HTMLElement | null, delayMs: number): void {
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

export function launchCausticSheen(pill: HTMLElement | null, duration: number, dir: 1 | -1): void {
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
