// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectPageTheme, ensureStyles, syncPageTheme } from './styles';

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-feedsieve-theme');
  document.body.removeAttribute('data-theme');
  document.documentElement.style.backgroundColor = '';
  document.body.style.backgroundColor = '';
  document.getElementById('feedsieve-mark-styles')?.remove();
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

  it('syncPageTheme 将 light / dim / dark 三主题结果写入 html[data-feedsieve-theme]', () => {
    stubComputedBackground(new Map<Element, string>([[document.body, 'rgba(0, 0, 0, 0)']]));
    document.documentElement.setAttribute('data-theme', 'light');
    syncPageTheme();
    expect(document.documentElement.getAttribute('data-feedsieve-theme')).toBe('light');

    document.documentElement.setAttribute('data-theme', 'dark');
    syncPageTheme();
    expect(document.documentElement.getAttribute('data-feedsieve-theme')).toBe('dark');

    document.documentElement.setAttribute('data-theme', 'dim');
    syncPageTheme();
    expect(document.documentElement.getAttribute('data-feedsieve-theme')).toBe('dim');

    document.documentElement.removeAttribute('data-theme');
    stubComputedBackground(
      new Map<Element, string>([
        [document.body, 'rgba(0, 0, 0, 0)'],
        [document.documentElement, 'rgb(21, 32, 43)'],
      ]),
    );
    syncPageTheme();
    expect(document.documentElement.getAttribute('data-feedsieve-theme')).toBe('dim');
  });

  it('ensureStyles 注入 Radix Sand + Cobalt 令牌、Dim 覆写与统一 z-index 层级并覆写旧样式', () => {
    stubMatchMedia(false);
    const stale = document.createElement('style');
    stale.id = 'feedsieve-mark-styles';
    stale.textContent = '/* stale */';
    document.documentElement.appendChild(stale);

    ensureStyles();

    const updated = document.getElementById('feedsieve-mark-styles');
    expect(updated).toBe(stale);
    const css = updated?.textContent ?? '';
    expect(css).toContain('--fs-tone-bg: #f7f7f5;');
    expect(css).toContain('--fs-tone-accent: #2159c5;');
    expect(css).toContain("html[data-feedsieve-theme='dim']");
    expect(css).toContain('--fs-tone-bg: #15202b;');
    expect(css).toContain('--fs-z-popover: 2147483050;');
    expect(css).toContain('--fs-z-modal: 2147483060;');
    expect(css).toContain('--fs-z-toast: 2147483070;');
  });
});

describe('ensureStyles hovercard layout', () => {
  it('允许长 @handle 值在悬停卡片列内折行，不撑破 .fs-hovercard 右边界', () => {
    ensureStyles();
    const css = document.getElementById('feedsieve-mark-styles')?.textContent ?? '';
    expect(css).toContain('grid-template-columns: auto minmax(0, 1fr);');
    const valueRule = /\.fs-hc-value\s*\{([^}]+)\}/.exec(css)?.[1] ?? '';
    expect(valueRule).toContain('min-width: 0;');
    expect(valueRule).toContain('overflow-wrap: anywhere;');
    expect(valueRule).not.toContain('white-space: nowrap');
  });

  it('禁用态主按钮走浅底弱字描边而非亮色降透明，高级搜索滚动体底部留白 20px', () => {
    ensureStyles();
    const css = document.getElementById('feedsieve-mark-styles')?.textContent ?? '';
    for (const selector of [
      /\.fs-adv-foot\s+\.fs-adv-go:disabled\s*\{([^}]+)\}/,
      /\.fs-adv-save-bar\s+button\.fs-adv-save-confirm:disabled\s*\{([^}]+)\}/,
      /\.fs-block-confirm:disabled\s*\{([^}]+)\}/,
      /\.fs-np-primary-btn:disabled\s*\{([^}]+)\}/,
    ]) {
      const block = selector.exec(css)?.[1] ?? '';
      expect(block).toContain('background: var(--fs-tone-subtle);');
      expect(block).toContain('color: var(--fs-tone-ink-muted);');
      expect(block).toContain('border: 1px solid var(--fs-tone-border);');
      expect(block).toContain('opacity: 1;');
    }
    const bodyRule = /\.fs-adv-body\s*\{([^}]+)\}/.exec(css)?.[1] ?? '';
    expect(bodyRule).toContain('padding: 2px 18px 20px;');
  });
});
