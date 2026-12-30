import type { Detection } from '@feedsieve/detector';
// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PendingBadge } from '../detection/page-scan-controller';
import { BADGE_CONFIRM_TIMEOUT_MS, createBadges, markedForOtherPost } from './badges';
import { createContentState, MARK_ATTRIBUTE } from './page-state';

function detection(overrides: Partial<Detection> = {}): Detection {
  return {
    handle: 'spam_bot',
    marked: true,
    source: 'community-list',
    reason: '社区名单',
    ruleId: 'list',
    ...overrides,
  };
}

function setup() {
  const state = createContentState();
  const runBlockNow = vi.fn(async () => undefined);
  const badges = createBadges({
    state,
    runBlockNow,
  });
  return { state, badges, runBlockNow };
}

function cell(): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('data-testid', 'cellInnerDiv');
  document.body.append(el);
  return el;
}

beforeEach(() => {
  document.body.replaceChildren();
  // notifyPageMarkedChanged 会延迟 100ms 发 runtime 消息；这里只是不让它抛错
  vi.stubGlobal('browser', { runtime: { sendMessage: vi.fn(async () => undefined) } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('markCell：格子被复用后的标注归属', () => {
  it('同一 cell 复用给同作者的另一条推文：旧徽章被替换，标记带上新 postId', () => {
    const { badges } = setup();
    const target = cell();

    const first: PendingBadge[] = [];
    badges.markCell(
      target,
      detection({ reason: '旧理由' }),
      'other',
      {},
      first,
      '旧正文',
      'Spam Bot',
      '111',
    );
    badges.flushPendingBadges(first);
    expect(target.querySelector('.fs-badge')?.textContent).toContain('旧理由');
    expect(target.getAttribute(MARK_ATTRIBUTE)).toBe('community-list|111');

    const second: PendingBadge[] = [];
    badges.markCell(
      target,
      detection({ reason: '新理由' }),
      'other',
      {},
      second,
      '新正文',
      'Spam Bot',
      '222',
    );
    badges.flushPendingBadges(second);

    // 旧徽章必须先被清掉：否则 buildBadge 见到已有 .fs-badge 会跳过，新推文顶着旧理由
    const rendered = target.querySelectorAll('.fs-badge');
    expect(rendered).toHaveLength(1);
    expect(rendered[0]?.textContent).toContain('新理由');
    expect(rendered[0]?.textContent).not.toContain('旧理由');
    expect(target.getAttribute(MARK_ATTRIBUTE)).toBe('community-list|222');
  });

  it('同一条推文的装饰被冲掉后重建：正确重建单个徽章', () => {
    const { badges } = setup();
    const target = cell();

    const first: PendingBadge[] = [];
    badges.markCell(target, detection(), 'other', {}, first, undefined, undefined, '111');
    badges.flushPendingBadges(first);

    target.querySelector('.fs-badge')?.remove();
    const rebuild: PendingBadge[] = [];
    badges.markCell(target, detection(), 'other', {}, rebuild, undefined, undefined, '111');
    badges.flushPendingBadges(rebuild);

    expect(target.querySelectorAll('.fs-badge')).toHaveLength(1);
  });

  it('markedForOtherPost 只在 postId 变化时成立（无标记 / 旧格式不误判）', () => {
    const target = cell();
    expect(markedForOtherPost(target, '111')).toBe(false);

    // 旧版本的标记值只有来源、没有 postId：没有可比对象，不误删装饰
    target.setAttribute(MARK_ATTRIBUTE, 'community-list');
    expect(markedForOtherPost(target, '111')).toBe(false);

    target.setAttribute(MARK_ATTRIBUTE, 'community-list|111');
    expect(markedForOtherPost(target, '111')).toBe(false);
    expect(markedForOtherPost(target, '222')).toBe(true);
    // 拿不到当前推文 id（卡片类）时不判断
    expect(markedForOtherPost(target, undefined)).toBe(false);
    expect(markedForOtherPost(target, null)).toBe(false);
  });
});

describe('徽章「拉黑」按钮原地二次确认', () => {
  it('第一次点击进入确认态且不拉黑，超时自动还原；确认态再点一次才触发拉黑', () => {
    vi.useFakeTimers();
    try {
      const { badges, runBlockNow } = setup();
      const target = cell();
      const pending: PendingBadge[] = [];
      badges.markCell(target, detection(), 'advertising', {}, pending, 'spam', 'Bot', '101');
      badges.flushPendingBadges(pending);

      const blockBtn = target.querySelector<HTMLButtonElement>('.fs-block-now')!;
      expect(blockBtn.textContent).toBe('拉黑');
      expect(blockBtn.dataset.fsConfirm).toBeUndefined();

      // 第一次点击：原地变「确认拉黑？」，不执行拉黑
      blockBtn.click();
      expect(blockBtn.dataset.fsConfirm).toBe('armed');
      expect(blockBtn.textContent).toBe('确认拉黑？');
      expect(runBlockNow).not.toHaveBeenCalled();

      // 超时未再点：自动恢复常态
      vi.advanceTimersByTime(BADGE_CONFIRM_TIMEOUT_MS);
      expect(blockBtn.dataset.fsConfirm).toBeUndefined();
      expect(blockBtn.textContent).toBe('拉黑');
      expect(runBlockNow).not.toHaveBeenCalled();

      // 再次点击进入确认态，紧接着第二次点击：触发拉黑并先还原常态文案供失败回退使用
      blockBtn.click();
      expect(blockBtn.dataset.fsConfirm).toBe('armed');
      blockBtn.click();
      expect(blockBtn.dataset.fsConfirm).toBeUndefined();
      expect(blockBtn.textContent).toBe('拉黑');
      expect(runBlockNow).toHaveBeenCalledTimes(1);
      expect(runBlockNow).toHaveBeenCalledWith(
        'spam_bot',
        blockBtn,
        'advertising',
        {},
        'single-detection',
        false,
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
