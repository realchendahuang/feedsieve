/**
 * 手动拉黑的居中确认弹窗。
 *
 * 点击推文右下角拉黑图标后弹出：展示目标账号与推文摘录，要求先单选拉黑原因
 * （或「仅拉黑，不参与社区」），再显式点击「确认拉黑 / 拉黑并上报」才执行。
 * 挂在 body 上并用遮罩隔绝底层推文，避免被 X 虚拟列表裁剪或误点底层卡片。
 */
import {
  isManualReportReason,
  MANUAL_REPORT_REASONS,
  manualReasonLabel,
  type ManualReportReason,
} from '../community/manual-reasons';
import type { UiLanguage } from '../platform/i18n';

export const BLOCK_DIALOG_BACKDROP_CLASS = 'fs-block-backdrop';
export const LAST_MANUAL_BLOCK_REASON_KEY = 'lastManualBlockReasonV1';
const BLOCK_DIALOG_BACKDROP_EXIT_CLASS = 'fs-block-backdrop-exiting';
const BLOCK_DIALOG_EXIT_CLASS = 'fs-block-dialog-exiting';
const EXIT_ANIM_MS = 135;
const MAX_SNIPPET_CHARS = 180;
const SVG_NS = 'http://www.w3.org/2000/svg';

function makeLinearIcon(paths: readonly string[], size = 15, className?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

let activeExitTimer: number | undefined;
let activeExitBackdrop: HTMLElement | null = null;

function clearExitingBlockDialogs(): void {
  if (activeExitTimer !== undefined) {
    window.clearTimeout(activeExitTimer);
    activeExitTimer = undefined;
  }
  activeExitBackdrop?.remove();
  activeExitBackdrop = null;
  for (const stale of document.querySelectorAll(`.${BLOCK_DIALOG_BACKDROP_EXIT_CLASS}`)) {
    stale.remove();
  }
}

export interface BlockDialogTarget {
  handle: string;
  displayName?: string;
  tweetText?: string;
}

export interface BlockDialogOptions {
  language: UiLanguage;
  target: BlockDialogTarget;
  /** 社区贡献总开关：决定选具体分类时是否会同步上报社区 */
  autoContribute: boolean;
  /** 预选上次使用的拉黑原因（传 undefined 则保持未选，需用户手动点选）。 */
  defaultReason?: ManualReportReason | null;
  onConfirm: (reason: ManualReportReason | null) => void;
  onClose?: () => void;
}

/** 读取上次确认的手动拉黑原因（null = 「仅拉黑」，undefined = 尚未记住）。 */
export async function getLastManualBlockReason(): Promise<ManualReportReason | null | undefined> {
  try {
    const stored = await browser.storage.local.get(LAST_MANUAL_BLOCK_REASON_KEY);
    const raw = stored[LAST_MANUAL_BLOCK_REASON_KEY];
    if (raw === 'personal') return null;
    if (isManualReportReason(raw)) return raw;
  } catch {
    // 忽略存储读取失败
  }
  return undefined;
}

/** 记住本次确认的手动拉黑原因，供下次弹窗预选。 */
export async function saveLastManualBlockReason(reason: ManualReportReason | null): Promise<void> {
  try {
    await browser.storage.local.set({
      [LAST_MANUAL_BLOCK_REASON_KEY]: reason === null ? 'personal' : reason,
    });
  } catch {
    // 忽略存储写入失败
  }
}

function normalizeSnippet(text: string | undefined): string | null {
  const collapsed = text?.replace(/\s+/g, ' ').trim();
  if (!collapsed) return null;
  if (collapsed.length <= MAX_SNIPPET_CHARS) return collapsed;
  return `${collapsed.slice(0, MAX_SNIPPET_CHARS - 1)}…`;
}

function distinctDisplayName(displayName: string | undefined, handle: string): string | null {
  const trimmed = displayName?.trim();
  if (!trimmed) return null;
  const lowered = trimmed.toLowerCase();
  if (lowered === handle.toLowerCase() || lowered === `@${handle.toLowerCase()}`) return null;
  return trimmed;
}

export function openBlockDialog(
  anchor: HTMLElement | null,
  options: BlockDialogOptions,
): () => void {
  clearExitingBlockDialogs();
  const { language, target, autoContribute, onConfirm, onClose } = options;
  const zh = language === 'zh';
  const handle = target.handle.trim().replace(/^@+/, '');

  const backdrop = document.createElement('div');
  backdrop.className = BLOCK_DIALOG_BACKDROP_CLASS;

  const dialog = document.createElement('div');
  dialog.className = 'fs-block-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'fs-block-title');
  dialog.tabIndex = -1;

  const header = document.createElement('header');
  header.className = 'fs-block-head';
  const title = document.createElement('h2');
  title.id = 'fs-block-title';
  title.textContent = zh ? `确认拉黑 @${handle}` : `Block @${handle}?`;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'fs-block-close';
  closeBtn.setAttribute('aria-label', zh ? '关闭' : 'Close');
  closeBtn.appendChild(makeLinearIcon(['M18 6 6 18', 'm6 6 12 12'], 15));
  header.append(title, closeBtn);

  const body = document.createElement('div');
  body.className = 'fs-block-body';

  // 对象卡片：把账号与当前推文摘录摆清楚，防止时间线滚动或点偏导致拉错人
  const targetCard = document.createElement('div');
  targetCard.className = 'fs-block-target';
  const authorRow = document.createElement('div');
  authorRow.className = 'fs-block-author';
  const displayName = distinctDisplayName(target.displayName, handle);
  if (displayName) {
    const nameEl = document.createElement('span');
    nameEl.className = 'fs-block-name';
    nameEl.textContent = displayName;
    authorRow.appendChild(nameEl);
  }
  const handleEl = document.createElement('span');
  handleEl.className = 'fs-block-handle';
  handleEl.textContent = `@${handle}`;
  authorRow.appendChild(handleEl);
  targetCard.appendChild(authorRow);

  const snippet = normalizeSnippet(target.tweetText);
  if (snippet) {
    const snippetEl = document.createElement('p');
    snippetEl.className = 'fs-block-snippet';
    snippetEl.textContent = snippet;
    targetCard.appendChild(snippetEl);
  }
  body.appendChild(targetCard);

  const reasonsGroup = document.createElement('div');
  reasonsGroup.className = 'fs-block-reasons';
  reasonsGroup.setAttribute('role', 'radiogroup');
  reasonsGroup.setAttribute('aria-labelledby', 'fs-block-reason-label');

  const reasonLabel = document.createElement('div');
  reasonLabel.id = 'fs-block-reason-label';
  reasonLabel.className = 'fs-block-section-label';
  reasonLabel.textContent = zh ? '为什么拉黑？' : 'Why block?';
  reasonsGroup.appendChild(reasonLabel);

  const grid = document.createElement('div');
  grid.className = 'fs-block-reason-grid';
  reasonsGroup.appendChild(grid);

  const footer = document.createElement('footer');
  footer.className = 'fs-block-foot';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'fs-block-cancel';
  cancelBtn.textContent = zh ? '取消' : 'Cancel';

  const confirmBtn = document.createElement('button');
  confirmBtn.type = 'button';
  confirmBtn.className = 'fs-block-confirm';
  confirmBtn.disabled = true;
  confirmBtn.textContent = zh ? '确认拉黑' : 'Block';
  footer.append(cancelBtn, confirmBtn);

  let selected: { picked: false } | { picked: true; reason: ManualReportReason | null } = {
    picked: false,
  };
  const optionButtons: HTMLButtonElement[] = [];

  const selectOption = (button: HTMLButtonElement, reason: ManualReportReason | null): void => {
    selected = { picked: true, reason };
    for (const option of optionButtons) {
      option.setAttribute('aria-checked', option === button ? 'true' : 'false');
    }
    confirmBtn.disabled = false;
    confirmBtn.textContent =
      reason !== null && autoContribute
        ? zh
          ? '拉黑并上报'
          : 'Block & report'
        : zh
          ? '确认拉黑'
          : 'Block';
  };

  for (const reason of MANUAL_REPORT_REASONS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'fs-reason-option';
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', 'false');
    button.dataset.fsReason = reason;
    const labelSpan = document.createElement('span');
    labelSpan.textContent = manualReasonLabel(reason, language);
    button.append(labelSpan, makeLinearIcon(['M20 6 9 17l-5-5'], 14, 'fs-reason-check'));
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      selectOption(button, reason);
    });
    optionButtons.push(button);
    grid.appendChild(button);
  }

  const divider = document.createElement('div');
  divider.className = 'fs-block-divider';
  reasonsGroup.appendChild(divider);

  const personal = document.createElement('button');
  personal.type = 'button';
  personal.className = 'fs-reason-option fs-reason-personal';
  personal.setAttribute('role', 'radio');
  personal.setAttribute('aria-checked', 'false');
  personal.dataset.fsReason = 'personal';
  const personalLabel = document.createElement('span');
  personalLabel.textContent = zh ? '仅拉黑，不参与社区' : 'Block only, no community vote';
  personal.append(personalLabel, makeLinearIcon(['M20 6 9 17l-5-5'], 14, 'fs-reason-check'));
  personal.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    selectOption(personal, null);
  });
  optionButtons.push(personal);
  reasonsGroup.appendChild(personal);

  if (options.defaultReason !== undefined) {
    const targetKey = options.defaultReason === null ? 'personal' : options.defaultReason;
    const matchBtn = optionButtons.find((btn) => btn.dataset.fsReason === targetKey);
    if (matchBtn) {
      selectOption(matchBtn, options.defaultReason);
    }
  }

  body.appendChild(reasonsGroup);
  dialog.append(header, body, footer);
  backdrop.appendChild(dialog);

  const previousOverflow = document.body.style.overflow;
  const scrollLocked = previousOverflow !== 'hidden';
  if (scrollLocked) document.body.style.overflow = 'hidden';

  let closed = false;
  const cleanup = (restoreFocus = false, animateOut = true): void => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onDocumentKeyDown, true);
    if (scrollLocked && document.body.style.overflow === 'hidden') {
      document.body.style.overflow = previousOverflow;
    }
    clearExitingBlockDialogs();
    if (!animateOut || prefersReducedMotion() || !backdrop.isConnected) {
      backdrop.remove();
    } else {
      backdrop.classList.remove(BLOCK_DIALOG_BACKDROP_CLASS);
      backdrop.classList.add(BLOCK_DIALOG_BACKDROP_EXIT_CLASS);
      backdrop.setAttribute('aria-hidden', 'true');
      dialog.classList.remove('fs-block-dialog');
      dialog.classList.add(BLOCK_DIALOG_EXIT_CLASS);
      dialog.removeAttribute('role');
      dialog.removeAttribute('aria-modal');
      for (const option of optionButtons) {
        option.removeAttribute('data-fs-reason');
        option.disabled = true;
      }
      confirmBtn.disabled = true;
      activeExitBackdrop = backdrop;
      activeExitTimer = window.setTimeout(() => {
        clearExitingBlockDialogs();
      }, EXIT_ANIM_MS);
    }
    onClose?.();
    if (restoreFocus && anchor?.isConnected && !(anchor as HTMLButtonElement).disabled) {
      anchor.focus({ preventScroll: true });
    }
  };

  backdrop.addEventListener('click', (event) => {
    event.stopPropagation();
    if (event.target === backdrop) {
      event.preventDefault();
      cleanup(true);
    }
  });
  dialog.addEventListener('click', (event) => {
    event.stopPropagation();
  });
  dialog.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && selected.picked) {
      event.preventDefault();
      event.stopPropagation();
      const chosen = selected.reason;
      cleanup(false);
      onConfirm(chosen);
      return;
    }
    if (
      event.key === 'ArrowDown' ||
      event.key === 'ArrowRight' ||
      event.key === 'ArrowUp' ||
      event.key === 'ArrowLeft'
    ) {
      const currentIdx = optionButtons.indexOf(document.activeElement as HTMLButtonElement);
      if (currentIdx !== -1) {
        event.preventDefault();
        const delta = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
        const nextIdx = (currentIdx + delta + optionButtons.length) % optionButtons.length;
        const nextBtn = optionButtons[nextIdx]!;
        const rawReason = nextBtn.dataset.fsReason;
        const reason = rawReason === 'personal' ? null : (rawReason as ManualReportReason);
        selectOption(nextBtn, reason);
        nextBtn.focus();
        return;
      }
    }
    if (event.key !== 'Tab') return;
    const focusables = [...dialog.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    if (focusables.length === 0) return;
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    } else if (
      event.shiftKey &&
      (document.activeElement === first || document.activeElement === dialog)
    ) {
      event.preventDefault();
      last.focus();
    }
  });

  closeBtn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    cleanup(true);
  });
  cancelBtn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    cleanup(true);
  });
  confirmBtn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!selected.picked) return;
    const chosen = selected.reason;
    cleanup(false);
    onConfirm(chosen);
  });

  function onDocumentKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    cleanup(true);
  }

  document.body.appendChild(backdrop);
  document.addEventListener('keydown', onDocumentKeyDown, true);
  // 焦点落在弹窗容器本身，不落到任何选项或提交按钮：误触打开后按回车/空格不会误拉黑
  dialog.focus({ preventScroll: true });

  return () => cleanup(false, false);
}
