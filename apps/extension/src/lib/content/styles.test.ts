// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectPageTheme, syncPageTheme } from './styles';

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-feedsieve-theme');
  document.body.removeAttribute('data-theme');
  document.documentElement.style.backgroundColor = '';
  document.body.style.backgroundColor = '';
  vi.restoreAllMocks();
});

function stubComputedBackground(map: Map<Element, string>): void {
  vi.spyOn(globalThis, 'getComputedStyle').mockImplementation(
    (el: Element) => ({ backgroundColor: map.get(el) ?? '' }) as CSSStyleDeclaration,
  );
}

function stubMatchMedia(dark: boolean): void {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === '(prefers-color-scheme: dark)' ? dark : false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }) as unknown as MediaQueryList,
  );
}

describe('detectPageTheme', () => {
  it('优先读取 html / body 的 data-theme，透明 body 下浅色主题不误判为 dark', () => {
    stubComputedBackground(
      new Map<Element, string>([
        [document.body, 'rgba(0, 0, 0, 0)'],
        [document.documentElement, 'rgba(0, 0, 0, 0)'],
      ]),
    );
    stubMatchMedia(true);

    document.documentElement.setAttribute('data-theme', 'light');
    expect(detectPageTheme()).toBe('light');

    document.documentElement.setAttribute('data-theme', 'dark');
    expect(detectPageTheme()).toBe('dark');

    document.documentElement.removeAttribute('data-theme');
    document.body.setAttribute('data-theme', 'light');
    expect(detectPageTheme()).toBe('light');
  });

  it('无 data-theme 时跳过透明 body 背景，正确读取 html 浅色或暗色背景', () => {
    stubMatchMedia(true);
    stubComputedBackground(
      new Map<Element, string>([
        [document.body, 'rgba(0, 0, 0, 0)'],
        [document.documentElement, 'rgb(255, 255, 255)'],
      ]),
    );
    expect(detectPageTheme()).toBe('light');

    stubComputedBackground(
      new Map<Element, string>([
        [document.body, 'transparent'],
        [document.documentElement, 'rgb(255, 255, 255)'],
      ]),
    );
    expect(detectPageTheme()).toBe('light');

    stubComputedBackground(
      new Map<Element, string>([
        [document.body, 'rgb(0 0 0 / 0)'],
        [document.documentElement, 'rgb(21, 32, 43)'],
      ]),
    );
    expect(detectPageTheme()).toBe('dark');
  });

  it('body 本身有不透明背景色时按亮度判定主题', () => {
    stubMatchMedia(false);
    stubComputedBackground(
      new Map<Element, string>([
        [document.body, 'rgb(0, 0, 0)'],
        [document.documentElement, 'rgb(255, 255, 255)'],
      ]),
    );
    expect(detectPageTheme()).toBe('dark');

    stubComputedBackground(
      new Map<Element, string>([[document.body, 'rgba(255, 255, 255, 0.95)']]),
    );
    expect(detectPageTheme()).toBe('light');
  });

  it('无 data-theme 且 body 与 html 背景均透明时，回退 matchMedia prefers-color-scheme', () => {
    stubComputedBackground(
      new Map<Element, string>([
        [document.body, 'rgba(0, 0, 0, 0)'],
        [document.documentElement, 'transparent'],
      ]),
    );

    stubMatchMedia(true);
    expect(detectPageTheme()).toBe('dark');

    stubMatchMedia(false);
    expect(detectPageTheme()).toBe('light');
  });

  it('syncPageTheme 将探测结果写入 html[data-feedsieve-theme]', () => {
    stubComputedBackground(new Map<Element, string>([[document.body, 'rgba(0, 0, 0, 0)']]));
    document.documentElement.setAttribute('data-theme', 'light');
    syncPageTheme();
    expect(document.documentElement.getAttribute('data-feedsieve-theme')).toBe('light');

    document.documentElement.setAttribute('data-theme', 'dark');
    syncPageTheme();
    expect(document.documentElement.getAttribute('data-feedsieve-theme')).toBe('dark');
  });
});
