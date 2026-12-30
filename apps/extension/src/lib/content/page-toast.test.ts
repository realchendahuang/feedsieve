// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearPageToast, PAGE_TOAST_CLASS, showPageToast } from './page-toast';

afterEach(() => {
  clearPageToast();
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('page-toast', () => {
  it('渲染带 status 无障碍属性的 .fs-toast 并在超时后自动移除', () => {
    vi.useFakeTimers();
    const el = showPageToast('已复制', { durationMs: 1_500 });
    expect(el.className).toBe(PAGE_TOAST_CLASS);
    expect(el.getAttribute('role')).toBe('status');
    expect(el.getAttribute('aria-live')).toBe('polite');
    expect(el.getAttribute('aria-atomic')).toBe('true');
    expect(el.textContent).toBe('已复制');
    expect(document.querySelectorAll(`.${PAGE_TOAST_CLASS}`)).toHaveLength(1);

    vi.advanceTimersByTime(1_499);
    expect(document.querySelector(`.${PAGE_TOAST_CLASS}`)).toBe(el);

    vi.advanceTimersByTime(1);
    expect(document.querySelector(`.${PAGE_TOAST_CLASS}`)).toBeNull();
  });

  it('连续触发自动替换旧提示不堆叠，并重置自动消失计时器', () => {
    vi.useFakeTimers();
    showPageToast('第一条', { id: 'feedsieve-article-toast', durationMs: 2_000 });
    vi.advanceTimersByTime(1_500);
    const second = showPageToast('第二条', { attr: 'data-fs-search-toast', durationMs: 2_000 });

    const all = document.querySelectorAll(`.${PAGE_TOAST_CLASS}`);
    expect(all).toHaveLength(1);
    expect(all[0]).toBe(second);
    expect(second.getAttribute('data-fs-search-toast')).toBe('1');
    expect(document.getElementById('feedsieve-article-toast')).toBeNull();

    vi.advanceTimersByTime(1_000);
    expect(document.querySelector(`.${PAGE_TOAST_CLASS}`)).toBe(second);
    vi.advanceTimersByTime(1_000);
    expect(document.querySelector(`.${PAGE_TOAST_CLASS}`)).toBeNull();
  });

  it('clearPageToast 立即移除并取消定时任务', () => {
    vi.useFakeTimers();
    showPageToast('提示');
    expect(document.querySelector(`.${PAGE_TOAST_CLASS}`)).not.toBeNull();
    clearPageToast();
    expect(document.querySelector(`.${PAGE_TOAST_CLASS}`)).toBeNull();
  });
});
