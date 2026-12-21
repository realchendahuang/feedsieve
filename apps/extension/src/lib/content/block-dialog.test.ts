// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest';
import { MANUAL_REPORT_REASONS } from '../community/manual-reasons';
import { openBlockDialog } from './block-dialog';

beforeEach(() => {
  document.body.innerHTML = '';
});

function anchor(): HTMLButtonElement {
  const button = document.createElement('button');
  document.body.appendChild(button);
  return button;
}

it('展示目标账号与推文摘录，必须先选原因再点确认才触发拉黑', () => {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  const close = openBlockDialog(anchor(), {
    language: 'zh',
    target: {
      handle: 'spam_user',
      displayName: '推广机器人',
      tweetText: '点击链接领取免费空投，私信加群',
    },
    autoContribute: true,
    onConfirm,
    onClose,
  });

  const dialog = document.querySelector<HTMLElement>('.fs-block-dialog')!;
  expect(dialog).not.toBeNull();
  expect(dialog.textContent).toContain('确认拉黑 @spam_user');
  expect(dialog.textContent).toContain('推广机器人');
  expect(dialog.textContent).toContain('点击链接领取免费空投');

  // 初始未选原因：焦点不在选项/提交按钮上，确认按钮禁用，点选项不会立刻拉黑
  const options = [...document.querySelectorAll<HTMLButtonElement>('.fs-reason-option')];
  expect(options).toHaveLength(MANUAL_REPORT_REASONS.length + 1);
  expect(options.every((opt) => opt.getAttribute('aria-checked') === 'false')).toBe(true);
  expect(document.activeElement).toBe(dialog);

  const confirmBtn = document.querySelector<HTMLButtonElement>('.fs-block-confirm')!;
  expect(confirmBtn.disabled).toBe(true);
  confirmBtn.click();
  expect(onConfirm).not.toHaveBeenCalled();

  const scamBtn = document.querySelector<HTMLButtonElement>('[data-fs-reason="scam_phishing"]')!;
  scamBtn.click();
  expect(scamBtn.getAttribute('aria-checked')).toBe('true');
  expect(confirmBtn.disabled).toBe(false);
  expect(confirmBtn.textContent).toBe('拉黑并上报');
  expect(onConfirm).not.toHaveBeenCalled();

  confirmBtn.click();
  expect(onConfirm).toHaveBeenCalledWith('scam_phishing');
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(document.querySelector('.fs-block-backdrop')).toBeNull();

  // 已关闭后手动清理不会重复回调
  close();
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('选「仅拉黑，不参与社区」时按钮文案为「确认拉黑」并回调 null', () => {
  const onConfirm = vi.fn();
  openBlockDialog(anchor(), {
    language: 'zh',
    target: { handle: 'annoying_user' },
    autoContribute: true,
    onConfirm,
  });

  const personal = document.querySelector<HTMLButtonElement>('.fs-reason-personal')!;
  const confirmBtn = document.querySelector<HTMLButtonElement>('.fs-block-confirm')!;
  personal.click();
  expect(personal.getAttribute('aria-checked')).toBe('true');
  expect(confirmBtn.disabled).toBe(false);
  expect(confirmBtn.textContent).toBe('确认拉黑');
  expect(onConfirm).not.toHaveBeenCalled();

  confirmBtn.click();
  expect(onConfirm).toHaveBeenCalledWith(null);
});

it('隐私模式（autoContribute=false）下选具体分类也不显示「并上报」', () => {
  const onConfirm = vi.fn();
  openBlockDialog(anchor(), {
    language: 'en',
    target: { handle: 'bot_en' },
    autoContribute: false,
    onConfirm,
  });

  document.querySelector<HTMLButtonElement>('[data-fs-reason="bot_spam"]')!.click();
  const confirmBtn = document.querySelector<HTMLButtonElement>('.fs-block-confirm')!;
  expect(confirmBtn.textContent).toBe('Block');
  confirmBtn.click();
  expect(onConfirm).toHaveBeenCalledWith('bot_spam');
});

it('点取消、点遮罩外部、按 Esc 均关闭弹窗且不执行拉黑，并把焦点还给触发按钮', () => {
  for (const dismiss of ['cancel', 'backdrop', 'escape'] as const) {
    const trigger = anchor();
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    openBlockDialog(trigger, {
      language: 'zh',
      target: { handle: 'safe_user' },
      autoContribute: true,
      onConfirm,
      onClose,
    });

    // 点弹窗内部不关闭
    document.querySelector<HTMLElement>('.fs-block-dialog')!.click();
    expect(document.querySelector('.fs-block-backdrop')).not.toBeNull();

    if (dismiss === 'cancel') {
      document.querySelector<HTMLButtonElement>('.fs-block-cancel')!.click();
    } else if (dismiss === 'backdrop') {
      document.querySelector<HTMLElement>('.fs-block-backdrop')!.click();
    } else {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    }

    expect(document.querySelector('.fs-block-backdrop')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  }
});

it('支持方向键在单选原因间切换、Cmd/Ctrl+Enter 快捷确认，并锁定/恢复背景滚动', () => {
  document.body.style.overflow = '';
  const onConfirm = vi.fn();
  openBlockDialog(anchor(), {
    language: 'zh',
    target: { handle: 'kb_target' },
    autoContribute: true,
    onConfirm,
  });

  expect(document.body.style.overflow).toBe('hidden');
  const dialog = document.querySelector<HTMLElement>('.fs-block-dialog')!;
  const options = [...document.querySelectorAll<HTMLButtonElement>('.fs-reason-option')];

  // 未选原因前 Cmd+Enter 不触发拉黑
  dialog.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }),
  );
  expect(onConfirm).not.toHaveBeenCalled();

  // 聚焦第一个单选项后按 ArrowDown 选中并移动焦点到第二个选项
  options[0]!.focus();
  dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  expect(options[1]!.getAttribute('aria-checked')).toBe('true');
  expect(document.activeElement).toBe(options[1]);

  // 选中后 Cmd+Enter 直接确认并恢复背景滚动
  dialog.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }),
  );
  expect(onConfirm).toHaveBeenCalledWith(MANUAL_REPORT_REASONS[1]);
  expect(document.body.style.overflow).toBe('');
});

it('关闭按钮与单选原因均采用 1.5px 线性 SVG 图标', () => {
  const close = openBlockDialog(anchor(), {
    language: 'zh',
    target: { handle: 'svg_check_user' },
    autoContribute: true,
    onConfirm: vi.fn(),
  });
  const closeSvg = document.querySelector<SVGSVGElement>('.fs-block-close svg');
  expect(closeSvg).not.toBeNull();
  expect(closeSvg?.getAttribute('stroke-width')).toBe('1.5');
  const checkSvgs = [...document.querySelectorAll<SVGSVGElement>('.fs-reason-option svg')];
  expect(checkSvgs.length).toBe(MANUAL_REPORT_REASONS.length + 1);
  expect(checkSvgs.every((svg) => svg.getAttribute('stroke-width') === '1.5')).toBe(true);
  close();
});

it('连续快速开关弹窗时立即清理上一份退场节点，不会命中旧的 data-fs-reason', () => {
  vi.useFakeTimers();
  try {
    const firstConfirm = vi.fn();
    openBlockDialog(anchor(), {
      language: 'zh',
      target: { handle: 'first_spam' },
      autoContribute: true,
      onConfirm: firstConfirm,
    });
    document.querySelector<HTMLButtonElement>('[data-fs-reason="bot_spam"]')!.click();
    document.querySelector<HTMLButtonElement>('.fs-block-confirm')!.click();
    expect(firstConfirm).toHaveBeenCalledWith('bot_spam');
    // 退场中的旧节点已移除 data-fs-reason，不会污染全局查询
    expect(document.querySelector('[data-fs-reason="bot_spam"]')).toBeNull();

    const secondConfirm = vi.fn();
    openBlockDialog(anchor(), {
      language: 'zh',
      target: { handle: 'second_spam' },
      autoContribute: true,
      onConfirm: secondConfirm,
    });
    expect(document.querySelectorAll('.fs-block-backdrop-exiting')).toHaveLength(0);
    document.querySelector<HTMLButtonElement>('[data-fs-reason="bot_spam"]')!.click();
    document.querySelector<HTMLButtonElement>('.fs-block-confirm')!.click();
    expect(secondConfirm).toHaveBeenCalledWith('bot_spam');
  } finally {
    vi.useRealTimers();
  }
});

it('传入 defaultReason 时预选上次原因并启用确认按钮，但焦点仍留在弹窗容器上防误触', () => {
  const onConfirm = vi.fn();
  openBlockDialog(anchor(), {
    language: 'zh',
    target: { handle: 'repeat_spam' },
    autoContribute: true,
    defaultReason: 'scam_phishing',
    onConfirm,
  });

  const dialog = document.querySelector<HTMLElement>('.fs-block-dialog')!;
  const scamBtn = document.querySelector<HTMLButtonElement>('[data-fs-reason="scam_phishing"]')!;
  const confirmBtn = document.querySelector<HTMLButtonElement>('.fs-block-confirm')!;
  expect(scamBtn.getAttribute('aria-checked')).toBe('true');
  expect(confirmBtn.disabled).toBe(false);
  expect(confirmBtn.textContent).toBe('拉黑并上报');
  expect(document.activeElement).toBe(dialog);

  confirmBtn.click();
  expect(onConfirm).toHaveBeenCalledWith('scam_phishing');
});
