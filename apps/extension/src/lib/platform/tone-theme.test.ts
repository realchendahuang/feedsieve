// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectContentTheme } from '../content/tone-tokens';

function resetThemeDom(): void {
  vi.restoreAllMocks();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-color-mode');
  document.documentElement.className = '';
  document.documentElement.style.cssText = '';
  document.body.removeAttribute('data-theme');
  document.body.removeAttribute('data-color-mode');
  document.body.className = '';
  document.body.style.cssText = '';
  document.body.replaceChildren();
}

afterEach(resetThemeDom);

describe('detectContentTheme (2026-12 XDS light / dim / dark)', () => {
  it('识别显式 data-theme="lights-out" 与 data-color-mode="dark"', () => {
    resetThemeDom();
    document.documentElement.setAttribute('data-theme', 'lights-out');
    expect(detectContentTheme(document)).toBe('dark');

    resetThemeDom();
    document.documentElement.setAttribute('data-color-mode', 'dark');
    expect(detectContentTheme(document)).toBe('dark');
  });

  it('在 data-theme="dark" 下仍通过 #15202b 背景色准确区分 Dim 与纯黑', () => {
    resetThemeDom();
    document.documentElement.setAttribute('data-theme', 'dark');
    document.body.style.backgroundColor = 'rgb(21, 32, 43)';
    expect(detectContentTheme(document)).toBe('dim');
  });

  it('当 html/body 背景透明时回退检查 #react-root 与 main，并支持 color(srgb ...) 与 html.classList', () => {
    resetThemeDom();
    const root = document.createElement('div');
    root.id = 'react-root';
    root.style.backgroundColor = 'rgb(21, 32, 43)';
    document.body.appendChild(root);
    expect(detectContentTheme(document)).toBe('dim');

    resetThemeDom();
    const main = document.createElement('main');
    main.style.backgroundColor = 'rgb(0, 0, 0)';
    document.body.appendChild(main);
    expect(detectContentTheme(document)).toBe('dark');

    // 模拟真实 Chrome 返回 CSS Color 4 color(srgb ...) 计算值（Dim 蓝灰与纯黑）
    resetThemeDom();
    const origGetComputedStyle = window.getComputedStyle;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
      if (el === document.body) {
        return { backgroundColor: 'color(srgb 0.082 0.125 0.169)' } as CSSStyleDeclaration;
      }
      return origGetComputedStyle(el);
    });
    expect(detectContentTheme(document)).toBe('dim');

    resetThemeDom();
    document.documentElement.classList.add('dim');
    expect(detectContentTheme(document)).toBe('dim');

    resetThemeDom();
    document.documentElement.style.colorScheme = 'dark';
    expect(detectContentTheme(document)).toBe('dark');
  });
});
