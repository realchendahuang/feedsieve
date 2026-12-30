// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHovercard, HOVERCARD_CLASS } from './hovercard';

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

/** 造一个「我们的徽标」：resolve 只认它，其它元素一律当普通内容。 */
function badge(): HTMLElement {
  const el = document.createElement('span');
  el.className = 'fs-velocity';
  el.textContent = '2.3K';
  document.body.appendChild(el);
  return el;
}

function hover(el: Element): void {
  el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
}

function card(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.${HOVERCARD_CLASS}`);
}

describe('徽标悬停卡片', () => {
  it('悬停徽标弹出卡片，移开后收起', () => {
    vi.useFakeTimers();
    const target = badge();
    const hovercard = createHovercard({
      resolve: (el) =>
        el === target
          ? { anchor: target, content: { title: '量级', rows: [['转发', '12']], footer: '福滤娃' } }
          : null,
    });
    hovercard.listen();

    hover(target);
    vi.advanceTimersByTime(150);
    expect(card()?.textContent).toContain('量级');

    hovercard.hide();
    expect(card()?.hasAttribute('data-open')).toBe(false);
    hovercard.unlisten();
  });

  it('unlisten 之后不再响应悬停（扩展停用/重载后旧脚本不能再弹卡）', () => {
    vi.useFakeTimers();
    const target = badge();
    const resolve = vi.fn(() => ({
      anchor: target,
      content: { title: '量级', rows: [] },
    }));
    const hovercard = createHovercard({ resolve });
    hovercard.listen();
    hovercard.unlisten();

    const before = resolve.mock.calls.length;
    hover(target);
    vi.advanceTimersByTime(300);
    expect(resolve.mock.calls.length).toBe(before);
    expect(card()?.hasAttribute('data-open') ?? false).toBe(false);
  });

  it('存在打开的实时洞察或备注浮层时静默不弹悬停卡，避免双弹窗重叠', () => {
    vi.useFakeTimers();
    const target = badge();
    const hovercard = createHovercard({
      resolve: (el) =>
        el === target
          ? { anchor: target, content: { title: '量级', rows: [['粉丝', '1万']] } }
          : null,
    });
    hovercard.listen();

    const popover = document.createElement('div');
    popover.className = 'fs-post-insight';
    document.body.appendChild(popover);

    hover(target);
    vi.advanceTimersByTime(200);
    expect(card()?.hasAttribute('data-open') ?? false).toBe(false);

    popover.remove();
    hover(target);
    vi.advanceTimersByTime(200);
    expect(card()?.hasAttribute('data-open')).toBe(true);
    hovercard.unlisten();
  });

  it('unlisten 可以重复调用', () => {
    const hovercard = createHovercard({ resolve: () => null });
    hovercard.listen();
    hovercard.unlisten();
    expect(() => hovercard.unlisten()).not.toThrow();
  });

  it('键盘聚焦徽标（focusin）立即展开悬停卡，失焦（focusout）后收起', () => {
    const target = badge();
    target.tabIndex = 0;
    const hovercard = createHovercard({
      resolve: (el) =>
        el === target
          ? { anchor: target, content: { title: '曝光流速', rows: [['每小时', '1.2K']] } }
          : null,
    });
    hovercard.listen();

    target.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(card()?.hasAttribute('data-open')).toBe(true);
    expect(card()?.textContent).toContain('曝光流速');

    target.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    expect(card()?.hasAttribute('data-open')).toBe(false);
    hovercard.unlisten();
  });

  it('按 Escape 收起悬停卡，unlisten 清理残留 DOM 节点，窄视口左边界不为负', () => {
    const target = badge();
    target.tabIndex = 0;
    const origWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 200, configurable: true });
    try {
      const hovercard = createHovercard({
        resolve: (el) =>
          el === target
            ? { anchor: target, content: { title: '窄屏测试', rows: [['曝光', '12K']] } }
            : null,
      });
      hovercard.listen();
      target.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      const el = card()!;
      expect(el.hasAttribute('data-open')).toBe(true);
      expect(Number.parseFloat(el.style.left)).toBeGreaterThanOrEqual(8);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(el.hasAttribute('data-open')).toBe(false);

      hovercard.unlisten();
      expect(card()).toBeNull();
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: origWidth, configurable: true });
    }
  });

  it('推文截图弹层或展开态 XDS 菜单打开时静默悬停卡，关闭态 XDS 菜单不阻断悬停卡', () => {
    vi.useFakeTimers();
    const target = badge();
    const hovercard = createHovercard({
      resolve: (el) =>
        el === target ? { anchor: target, content: { title: '曝光', rows: [] } } : null,
    });
    hovercard.listen();

    const shotHost = document.createElement('div');
    shotHost.setAttribute('data-fs-tweet-shot', '');
    document.body.appendChild(shotHost);
    hover(target);
    vi.advanceTimersByTime(200);
    expect(card()?.hasAttribute('data-open') ?? false).toBe(false);
    shotHost.remove();

    const xdsMenu = document.createElement('div');
    xdsMenu.setAttribute('data-slot', 'xds-menu-content');
    xdsMenu.setAttribute('data-state', 'open');
    document.body.appendChild(xdsMenu);
    hover(target);
    vi.advanceTimersByTime(200);
    expect(card()?.hasAttribute('data-open') ?? false).toBe(false);

    // 菜单收起后恢复正常悬停
    xdsMenu.setAttribute('data-state', 'closed');
    hover(target);
    vi.advanceTimersByTime(200);
    expect(card()?.hasAttribute('data-open')).toBe(true);
    hovercard.unlisten();
  });
});
