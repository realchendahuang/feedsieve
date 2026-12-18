/**
 * 创作者工作室 3 步同步主动引导 UI（X 页面侧）：
 * 1. 绝不在用户未主动发起时弹出任何元素（status === 'idle' | 'completed' | 'dismissed' 全静默）。
 * 2. status === 'active'：页面右下角挂紧凑 Tone UI 步骤浮条（无全屏遮罩、不挡点击），实时感应概览/内容/收益三步打绿勾并一键跳下一步。
 * 3. status === 'ready_pending'：3 步全部到齐瞬间在页面居中弹出一次 Tone UI「创作看板已就绪」仪式卡，展示真实样本数与头像，点任意出口即置为 completed 永不复弹。
 */
import { CONTENT_TONE_TOKENS_CSS, CONTENT_Z_INDEX } from '../content/tone-tokens';
import type { UiLanguage } from '../platform/i18n';
import {
  getStudioData,
  getStudioGuideState,
  setStudioGuideState,
  subscribeStudioData,
  subscribeStudioGuideState,
  type StudioAccountData,
  type StudioGuideState,
} from './studio-store';

export const STUDIO_GUIDE_ATTR = 'data-fs-studio-guide';
const STYLE_ID = 'fs-studio-guide-styles';

export const STUDIO_SYNC_STEPS = [
  {
    id: 'overview' as const,
    url: 'https://x.com/i/account_analytics/overview',
    zh: '概览趋势',
    en: 'Overview',
  },
  {
    id: 'content' as const,
    url: 'https://x.com/i/account_analytics/content?type=all&sort=impressions&dir=desc&days=90',
    zh: '内容 (90天)',
    en: 'Content (90D)',
  },
  {
    id: 'rewards' as const,
    url: 'https://x.com/i/jf/creators/original_content_rewards',
    zh: '原创奖励',
    en: 'Rewards',
  },
];

const COPY = {
  zh: {
    barTitle: '创作数据同步',
    nextStep: (label: string) => `下一步：${label} →`,
    doneSteps: (done: number) => `${done}/3`,
    close: '关闭引导',
    readyTitle: '创作看板已就绪',
    syncedOverview: (days: number) => `已同步 ${days} 天曝光与蓝V趋势`,
    syncedContent: (count: number) => `已捕获 ${count} 条帖子 15 项转化指标`,
    syncedRewardsEnrolled: (cycles: number) =>
      cycles > 0 ? `已读取 ${cycles} 期实发记录并校准 RPM` : '已同步原创内容奖励状态',
    syncedRewardsSprint: '已同步达标冲刺进度',
    openPanel: '打开创作看板 →',
    stayHere: '先留在本页',
  },
  en: {
    barTitle: 'Creator Studio sync',
    nextStep: (label: string) => `Next: ${label} →`,
    doneSteps: (done: number) => `${done}/3`,
    close: 'Dismiss',
    readyTitle: 'Creator Studio ready',
    syncedOverview: (days: number) => `${days} days of verified-view trends synced`,
    syncedContent: (count: number) => `${count} posts with 15 metrics captured`,
    syncedRewardsEnrolled: (cycles: number) =>
      cycles > 0 ? `${cycles} payouts read & RPM calibrated` : 'Rewards status synced',
    syncedRewardsSprint: 'Eligibility sprint progress synced',
    openPanel: 'Open Studio panel →',
    stayHere: 'Stay on this page',
  },
} as const;

function ensureGuideStyles(): void {
  const css = `
    ${CONTENT_TONE_TOKENS_CSS}
    .fs-guide-dock,
    .fs-guide-dock *,
    .fs-guide-backdrop,
    .fs-guide-backdrop * {
      box-sizing: border-box;
    }
    .fs-guide-dock {
      --fs-guide-z-dock: var(--fs-z-floating, ${CONTENT_Z_INDEX.floating});
      position: fixed;
      right: 20px;
      bottom: 20px;
      z-index: var(--fs-guide-z-dock);
      width: 308px;
      max-width: calc(100vw - 24px);
      padding: 12px 14px;
      border-radius: var(--fs-tone-radius-lg, 16px);
      corner-shape: var(--fs-tone-corner, superellipse(1.75));
      border: 1px solid var(--fs-tone-glass-border);
      background: var(--fs-tone-glass-bg);
      backdrop-filter: blur(18px) saturate(165%);
      -webkit-backdrop-filter: blur(18px) saturate(165%);
      color: var(--fs-tone-ink);
      box-shadow: var(--fs-tone-glass-shadow);
      font-family: var(--fs-tone-sans);
      font-size: 13px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .fs-guide-dock-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-weight: 600;
    }
    .fs-guide-dock-count {
      font-size: 12px;
      color: var(--fs-tone-ink-muted);
      font-variant-numeric: tabular-nums;
    }
    .fs-guide-close {
      border: 0;
      border-radius: var(--fs-tone-radius-pill, 9999px);
      corner-shape: round;
      background: transparent;
      color: var(--fs-tone-ink-muted);
      cursor: pointer;
      font-size: 16px;
      line-height: 1;
      width: 24px;
      height: 24px;
      padding: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease);
    }
    .fs-guide-close:hover { background: var(--fs-tone-hover); color: var(--fs-tone-ink); }
    .fs-guide-close:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-guide-steps {
      display: flex;
      gap: 6px;
    }
    .fs-guide-dock .fs-guide-step {
      flex: 1 1 0;
      min-width: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin: 0;
      padding: 6px 8px;
      border-radius: var(--fs-tone-radius-md, 10px);
      corner-shape: var(--fs-tone-corner, superellipse(1.75));
      border: 1px solid var(--fs-tone-border);
      background: var(--fs-tone-recessed);
      color: var(--fs-tone-ink-secondary);
      font: inherit;
      font-size: 12px;
      line-height: 1.25;
      text-align: center;
      text-indent: 0;
      cursor: pointer;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      transition: background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), border-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease);
    }
    .fs-guide-dock .fs-guide-step:hover { background: var(--fs-tone-hover); color: var(--fs-tone-ink); }
    .fs-guide-dock .fs-guide-step:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-guide-dock .fs-guide-step.is-done {
      border-color: var(--fs-tone-success-border);
      background: var(--fs-tone-success-soft);
      color: var(--fs-tone-success-ink);
      font-weight: 600;
    }
    div.fs-guide-dock button.fs-guide-next {
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      width: 100% !important;
      height: 36px !important;
      margin: 0 !important;
      padding: 0 18px !important;
      border: 0 !important;
      border-radius: var(--fs-tone-radius-pill, 9999px) !important;
      corner-shape: round;
      appearance: none;
      -webkit-appearance: none;
      background: var(--fs-tone-primary);
      color: var(--fs-tone-on-primary);
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      line-height: 1;
      text-align: center !important;
      text-indent: 0 !important;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      cursor: pointer;
      transition: background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease);
    }
    div.fs-guide-dock button.fs-guide-next:hover { background: var(--fs-tone-primary-hover); }
    div.fs-guide-dock button.fs-guide-next:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    div.fs-guide-dock button.fs-guide-next > span {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .fs-guide-backdrop {
      --fs-guide-z-modal: var(--fs-z-modal, ${CONTENT_Z_INDEX.modal});
      position: fixed;
      inset: 0;
      z-index: var(--fs-guide-z-modal);
      background: var(--fs-tone-backdrop);
      backdrop-filter: blur(6px);
      -webkit-backdrop-filter: blur(6px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      font-family: var(--fs-tone-sans);
    }
    .fs-guide-modal {
      position: relative;
      width: 100%;
      max-width: 400px;
      padding: 26px 24px 20px;
      border-radius: var(--fs-tone-radius-xl, 22px);
      corner-shape: var(--fs-tone-corner, superellipse(1.75));
      border: 1px solid var(--fs-tone-glass-border);
      background: var(--fs-tone-glass-bg);
      backdrop-filter: blur(18px) saturate(165%);
      -webkit-backdrop-filter: blur(18px) saturate(165%);
      color: var(--fs-tone-ink);
      box-shadow: var(--fs-tone-glass-shadow);
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 14px;
    }
    .fs-guide-modal:focus { outline: none; }
    .fs-guide-modal-close {
      position: absolute;
      top: 14px;
      right: 16px;
      border: 0;
      border-radius: var(--fs-tone-radius-pill, 9999px);
      corner-shape: round;
      background: transparent;
      color: var(--fs-tone-ink-muted);
      font-size: 20px;
      cursor: pointer;
      line-height: 1;
      width: 28px;
      height: 28px;
      padding: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease);
    }
    .fs-guide-modal-close:hover { background: var(--fs-tone-hover); color: var(--fs-tone-ink); }
    .fs-guide-modal-close:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-guide-avatar-ring {
      position: relative;
      width: 72px;
      height: 72px;
      padding: 3px;
      border-radius: var(--fs-tone-radius-pill, 9999px);
      border: 1px solid var(--fs-tone-accent-border);
      background: var(--fs-tone-accent-soft);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .fs-guide-avatar-ring img,
    .fs-guide-avatar-fallback {
      width: 64px;
      height: 64px;
      border-radius: var(--fs-tone-radius-pill, 9999px);
      object-fit: cover;
      border: 2px solid var(--fs-tone-surface);
      background: var(--fs-tone-recessed);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 22px;
      font-weight: 600;
      color: var(--fs-tone-ink);
    }
    .fs-guide-title {
      margin: 0;
      font-size: 20px;
      font-weight: 600;
      letter-spacing: -0.015em;
      color: var(--fs-tone-ink);
    }
    .fs-guide-handle {
      margin: -8px 0 0;
      font-size: 13px;
      font-weight: 500;
      color: var(--fs-tone-ink-muted);
    }
    .fs-guide-summary-box {
      width: 100%;
      padding: 12px 14px;
      border-radius: var(--fs-tone-radius-lg, 16px);
      corner-shape: var(--fs-tone-corner, superellipse(1.75));
      background: var(--fs-tone-recessed);
      border: 1px solid var(--fs-tone-border-subtle);
      display: flex;
      flex-direction: column;
      gap: 8px;
      text-align: left;
      font-size: 12px;
      line-height: 1.4;
    }
    .fs-guide-item {
      display: flex;
      align-items: center;
      gap: 8px;
      color: var(--fs-tone-ink-secondary);
    }
    .fs-guide-dot {
      width: 18px;
      height: 18px;
      border-radius: var(--fs-tone-radius-pill, 9999px);
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      font-weight: 600;
      line-height: 1;
    }
    .fs-guide-dot.is-check {
      background: var(--fs-tone-success-soft);
      color: var(--fs-tone-success-ink);
    }
    div.fs-guide-modal button.fs-guide-cta {
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      width: 100% !important;
      max-width: 260px;
      height: 40px !important;
      margin: 0 !important;
      padding: 0 20px !important;
      border: 0 !important;
      border-radius: var(--fs-tone-radius-pill, 9999px) !important;
      corner-shape: round;
      appearance: none;
      -webkit-appearance: none;
      background: var(--fs-tone-primary);
      color: var(--fs-tone-on-primary);
      font: inherit;
      font-size: 14px;
      font-weight: 600;
      line-height: 1;
      text-align: center !important;
      text-indent: 0 !important;
      white-space: nowrap;
      cursor: pointer;
      transition: background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease);
    }
    div.fs-guide-modal button.fs-guide-cta:hover { background: var(--fs-tone-primary-hover); }
    div.fs-guide-modal button.fs-guide-cta:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-guide-skip {
      border: 0;
      border-radius: var(--fs-tone-radius-sm, 6px);
      background: transparent;
      color: var(--fs-tone-ink-muted);
      font: inherit;
      font-size: 12px;
      cursor: pointer;
      padding: 4px 8px;
      transition: color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease);
    }
    .fs-guide-skip:hover { color: var(--fs-tone-ink); }
    .fs-guide-skip:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    @media (prefers-reduced-transparency: reduce) {
      .fs-guide-dock,
      .fs-guide-modal {
        background: var(--fs-tone-surface);
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
      }
      .fs-guide-backdrop {
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .fs-guide-close,
      .fs-guide-dock .fs-guide-step,
      div.fs-guide-dock button.fs-guide-next,
      .fs-guide-modal-close,
      div.fs-guide-modal button.fs-guide-cta,
      .fs-guide-skip {
        transition: none;
      }
    }
  `;
  const existing = document.getElementById(STYLE_ID);
  if (existing) {
    if (existing.textContent !== css) existing.textContent = css;
    return;
  }
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = css;
  document.head.append(style);
}

function removeGuideNodes(): void {
  for (const el of document.querySelectorAll(`[${STUDIO_GUIDE_ATTR}]`)) {
    el.remove();
  }
}

export function createStudioGuideUi(deps: {
  getLanguage: () => UiLanguage;
  getSelfHandle: () => string | null;
  isEnabled: () => boolean;
  openStudioPanel: (view: 'studioOverview' | 'studioContent') => void;
}) {
  let guideState: StudioGuideState = { status: 'idle' };
  let studioData: StudioAccountData | null = null;
  let unsubGuide: (() => void) | null = null;
  let unsubData: (() => void) | null = null;
  let cleanupModalKeydown: (() => void) | null = null;
  let prevFocused: HTMLElement | null = null;

  const clearModalListeners = (): void => {
    cleanupModalKeydown?.();
    cleanupModalKeydown = null;
  };

  const stepDone = (id: 'overview' | 'content' | 'rewards'): boolean => {
    if (!studioData) return false;
    if (id === 'overview')
      return Boolean(studioData.overviewUpdatedAt && studioData.daily.length > 0);
    if (id === 'content')
      return Boolean(studioData.contentUpdatedAt && studioData.contentItems.length > 0);
    return Boolean(studioData.rewardsUpdatedAt && studioData.rewards);
  };

  const render = (): void => {
    clearModalListeners();
    removeGuideNodes();
    if (!deps.isEnabled()) return;
    if (guideState.status !== 'active' && guideState.status !== 'ready_pending') return;

    ensureGuideStyles();
    const lang = deps.getLanguage();
    const c = COPY[lang];

    if (guideState.status === 'active') {
      const dock = document.createElement('div');
      dock.className = 'fs-guide-dock';
      dock.setAttribute(STUDIO_GUIDE_ATTR, 'dock');

      const doneCount = STUDIO_SYNC_STEPS.filter((s) => stepDone(s.id)).length;
      const nextStep = STUDIO_SYNC_STEPS.find((s) => !stepDone(s.id));

      const head = document.createElement('div');
      head.className = 'fs-guide-dock-head';
      const titleWrap = document.createElement('span');
      titleWrap.textContent = c.barTitle;
      const right = document.createElement('span');
      right.style.display = 'inline-flex';
      right.style.alignItems = 'center';
      right.style.gap = '6px';
      const count = document.createElement('span');
      count.className = 'fs-guide-dock-count';
      count.textContent = c.doneSteps(doneCount);
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'fs-guide-close';
      closeBtn.setAttribute('aria-label', c.close);
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', () => {
        void setStudioGuideState({ status: 'dismissed' });
      });
      right.append(count, closeBtn);
      head.append(titleWrap, right);

      const stepsRow = document.createElement('div');
      stepsRow.className = 'fs-guide-steps';
      for (const step of STUDIO_SYNC_STEPS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const done = stepDone(step.id);
        btn.className = done ? 'fs-guide-step is-done' : 'fs-guide-step';
        btn.textContent = `${done ? '✓ ' : ''}${lang === 'zh' ? step.zh : step.en}`;
        btn.addEventListener('click', () => {
          window.location.href = step.url;
        });
        stepsRow.append(btn);
      }

      dock.append(head, stepsRow);

      if (nextStep) {
        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'fs-guide-next';
        const nextLabel = document.createElement('span');
        nextLabel.textContent = c.nextStep(lang === 'zh' ? nextStep.zh : nextStep.en);
        nextBtn.append(nextLabel);
        nextBtn.addEventListener('click', () => {
          window.location.href = nextStep.url;
        });
        dock.append(nextBtn);
      }

      document.body.append(dock);
      return;
    }

    // status === 'ready_pending': 3 步全部完成，弹出一次 Tone UI 就绪仪式卡
    prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const backdrop = document.createElement('div');
    backdrop.className = 'fs-guide-backdrop';
    backdrop.setAttribute(STUDIO_GUIDE_ATTR, 'modal');

    const finish = (openPanel: boolean): void => {
      clearModalListeners();
      removeGuideNodes();
      if (!openPanel && prevFocused?.isConnected) {
        prevFocused.focus({ preventScroll: true });
      }
      prevFocused = null;
      void setStudioGuideState({ status: 'completed', completedAt: Date.now() });
      if (openPanel) deps.openStudioPanel('studioOverview');
    };

    const modal = document.createElement('div');
    modal.className = 'fs-guide-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'fs-guide-modal-title');
    modal.tabIndex = -1;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fs-guide-modal-close';
    closeBtn.setAttribute('aria-label', c.close);
    const closeGlyph = document.createElement('span');
    closeGlyph.setAttribute('aria-hidden', 'true');
    closeGlyph.textContent = '×';
    closeBtn.append(closeGlyph);
    closeBtn.addEventListener('click', () => finish(false));

    const ring = document.createElement('div');
    ring.className = 'fs-guide-avatar-ring';
    const handle =
      studioData?.handle && studioData.handle !== '_default'
        ? studioData.handle
        : (deps.getSelfHandle() ?? '');
    if (guideState.avatarUrl) {
      const img = document.createElement('img');
      img.src = guideState.avatarUrl;
      img.alt = handle || 'creator';
      ring.append(img);
    } else {
      const fb = document.createElement('div');
      fb.className = 'fs-guide-avatar-fallback';
      fb.textContent = (guideState.displayName || handle || 'X').slice(0, 1).toUpperCase();
      ring.append(fb);
    }

    const title = document.createElement('h2');
    title.id = 'fs-guide-modal-title';
    title.className = 'fs-guide-title';
    title.textContent = c.readyTitle;

    const box = document.createElement('div');
    box.className = 'fs-guide-summary-box';
    const daysCount = studioData?.daily.length ?? 0;
    const postsCount = studioData?.contentItems.length ?? 0;
    const rewardsEnrolled = Boolean(studioData?.rewards?.enrolled);
    const payoutCycles = studioData?.rewards?.payouts.length ?? 0;

    const rows: string[] = [
      c.syncedOverview(daysCount),
      c.syncedContent(postsCount),
      rewardsEnrolled ? c.syncedRewardsEnrolled(payoutCycles) : c.syncedRewardsSprint,
    ];
    for (const text of rows) {
      const item = document.createElement('div');
      item.className = 'fs-guide-item';
      const dot = document.createElement('span');
      dot.className = 'fs-guide-dot is-check';
      dot.setAttribute('aria-hidden', 'true');
      dot.textContent = '✓';
      const label = document.createElement('span');
      label.textContent = text;
      item.append(dot, label);
      box.append(item);
    }

    const cta = document.createElement('button');
    cta.type = 'button';
    cta.className = 'fs-guide-cta';
    cta.textContent = c.openPanel;
    cta.addEventListener('click', () => finish(true));

    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'fs-guide-skip';
    skip.textContent = c.stayHere;
    skip.addEventListener('click', () => finish(false));

    modal.append(closeBtn, ring, title);
    if (handle) {
      const handleEl = document.createElement('div');
      handleEl.className = 'fs-guide-handle';
      handleEl.textContent = `@${handle}`;
      modal.append(handleEl);
    }
    modal.append(box, cta, skip);
    backdrop.append(modal);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) finish(false);
    });

    const onModalKeyDown = (event: KeyboardEvent): void => {
      if (!backdrop.isConnected) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
        return;
      }
      if (event.key === 'Tab') {
        const focusables = [closeBtn, cta, skip].filter((el) => !el.disabled && el.isConnected);
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const current = document.activeElement;
        if (event.shiftKey) {
          if (current === first || !modal.contains(current)) {
            event.preventDefault();
            last.focus();
          }
        } else if (current === last || !modal.contains(current)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onModalKeyDown, true);
    cleanupModalKeydown = () => {
      document.removeEventListener('keydown', onModalKeyDown, true);
    };

    document.body.append(backdrop);
    cta.focus({ preventScroll: true });
  };

  return {
    start(): void {
      void Promise.all([getStudioGuideState(), getStudioData(deps.getSelfHandle())]).then(
        ([g, d]) => {
          guideState = g;
          studioData = d;
          render();
        },
      );
      unsubGuide = subscribeStudioGuideState((next) => {
        guideState = next;
        render();
      });
      unsubData = subscribeStudioData((next) => {
        studioData = next;
        render();
      }, deps.getSelfHandle());
    },
    tick(): void {
      render();
    },
    stop(): void {
      clearModalListeners();
      unsubGuide?.();
      unsubData?.();
      unsubGuide = null;
      unsubData = null;
      prevFocused = null;
      removeGuideNodes();
    },
  };
}
