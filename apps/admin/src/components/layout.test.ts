// @vitest-environment happy-dom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/errors';
import { useDebouncedSearchSync } from '../lib/hooks';
import {
  AdminEmptyGlyph,
  EmptyState,
  SearchInput,
  type AdminEmptyVariant,
} from './admin-primitives';
import { ConfirmDialog } from './confirm-dialog';
import { LoadError } from './layout';
import { ThemeProvider, useTheme } from './theme-provider';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  document.body.innerHTML = '';
});

describe('管理端核心基础设施组件', () => {
  it('LoadError 对 401/access_required 展示「重新登录」而非「重试」', async () => {
    const onRetry = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(LoadError, {
          error: new ApiError('access_required', 401),
          onRetry,
        }),
      );
    });

    expect(container.textContent).toContain('Access 身份未授权');
    const btn = container.querySelector('button');
    expect(btn?.textContent).toBe('重新登录');
  });

  it('LoadError 对普通错误展示「重试」并触发回调', async () => {
    const onRetry = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(LoadError, {
          error: new ApiError('http_500', 500),
          onRetry,
        }),
      );
    });

    expect(container.textContent).toContain('服务器暂时不可用');
    const btn = container.querySelector('button');
    expect(btn?.textContent).toBe('重试');
    await act(async () => {
      btn?.click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('SearchInput 支持清空按钮与 Esc 清空', async () => {
    const onChange = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(SearchInput, {
          value: 'spammer',
          onChange,
          placeholder: '搜账号',
        }),
      );
    });

    const clearBtn = container.querySelector('button[aria-label="清空搜索"]') as HTMLButtonElement;
    expect(clearBtn).not.toBeNull();
    expect(clearBtn.className).toContain('admin-bare-btn');
    expect(clearBtn.className).toContain('min-h-0');
    expect(clearBtn.className).toContain('border-0');
    expect(clearBtn.className).toContain('shadow-none');
    await act(async () => {
      clearBtn.click();
    });
    expect(onChange).toHaveBeenCalledWith('');

    onChange.mockClear();
    const input = container.querySelector('input') as HTMLInputElement;
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('ConfirmDialog 在 pending 时禁用取消和确认按钮并展示进行中文案', async () => {
    const onAction = vi.fn();
    const onOpenChange = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(ConfirmDialog, {
          open: true,
          onOpenChange,
          title: '移除账号？',
          description: '移除立即生效',
          actionLabel: '确认移除',
          pendingLabel: '移除中…',
          pending: true,
          onAction,
        }),
      );
    });

    const buttons = Array.from(document.body.querySelectorAll('button'));
    const cancelBtn = buttons.find((b) => b.textContent?.includes('取消'));
    const actionBtn = buttons.find((b) => b.textContent?.includes('移除中…'));
    expect(cancelBtn?.disabled).toBe(true);
    expect(actionBtn?.disabled).toBe(true);
  });

  it('EmptyState 渲染 44px 1.5px 线稿 SVG、描述与主次操作槽', async () => {
    const onReset = vi.fn();
    const onSecondary = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(EmptyState, {
          variant: 'search',
          message: '没有匹配的账号',
          description: '可清空筛选条件重新浏览。',
          action: React.createElement('button', { type: 'button', onClick: onReset }, '清除筛选'),
          secondaryAction: React.createElement(
            'button',
            { type: 'button', onClick: onSecondary },
            '查看全部',
          ),
        }),
      );
    });

    expect(container.textContent).toContain('没有匹配的账号');
    expect(container.textContent).toContain('可清空筛选条件重新浏览。');
    const svg = container.querySelector('svg[data-empty-glyph="search"]');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('viewBox')).toBe('0 0 44 44');
    const buttons = container.querySelectorAll('button');
    expect(buttons[0]?.textContent).toBe('清除筛选');
    expect(buttons[1]?.textContent).toBe('查看全部');
    await act(async () => {
      buttons[0]?.click();
      buttons[1]?.click();
    });
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(onSecondary).toHaveBeenCalledTimes(1);
  });

  it('AdminEmptyGlyph 覆盖全部 7 种语义线稿场景', async () => {
    const variants: AdminEmptyVariant[] = [
      'inbox',
      'search',
      'list',
      'shield',
      'ai',
      'error',
      'not-found',
    ];
    for (const variant of variants) {
      await act(async () => {
        root.render(React.createElement(AdminEmptyGlyph, { variant }));
      });
      const svg = container.querySelector(`svg[data-empty-glyph="${variant}"]`);
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('width')).toBe('44');
    }
  });

  it('ThemeProvider 与多处消费者（侧边栏 + 设置页）完全同步三态主题', async () => {
    localStorage.clear();
    document.documentElement.className = '';
    delete document.documentElement.dataset.themeMode;
    delete document.documentElement.dataset.toneMode;

    function SidebarMock() {
      const { mode, setMode } = useTheme();
      return React.createElement(
        'button',
        { type: 'button', 'data-testid': 'sidebar-dark', onClick: () => setMode('dark') },
        `sidebar:${mode}`,
      );
    }

    function SettingsMock() {
      const { mode, setMode } = useTheme();
      return React.createElement(
        'button',
        { type: 'button', 'data-testid': 'settings-light', onClick: () => setMode('light') },
        `settings:${mode}`,
      );
    }

    await act(async () => {
      root.render(
        React.createElement(
          ThemeProvider,
          null,
          React.createElement(SidebarMock),
          React.createElement(SettingsMock),
        ),
      );
    });

    const sidebarBtn = container.querySelector('[data-testid="sidebar-dark"]') as HTMLButtonElement;
    const settingsBtn = container.querySelector(
      '[data-testid="settings-light"]',
    ) as HTMLButtonElement;
    expect(sidebarBtn.textContent).toBe('sidebar:system');
    expect(settingsBtn.textContent).toBe('settings:system');

    await act(async () => {
      sidebarBtn.click();
    });
    expect(sidebarBtn.textContent).toBe('sidebar:dark');
    expect(settingsBtn.textContent).toBe('settings:dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.toneMode).toBe('dark');

    await act(async () => {
      settingsBtn.click();
    });
    expect(sidebarBtn.textContent).toBe('sidebar:light');
    expect(settingsBtn.textContent).toBe('settings:light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.dataset.toneMode).toBe('light');
  });

  it('useDebouncedSearchSync 点击清除筛选后不会被过期 debouncedQ 弹回旧搜索词', async () => {
    vi.useFakeTimers();
    const history: Array<string | undefined> = [];

    function Harness() {
      const [urlQ, setUrlQ] = React.useState('');
      const onSync = React.useCallback((nextQ: string | undefined) => {
        history.push(nextQ);
        setUrlQ(nextQ ?? '');
      }, []);
      const { inputQ, setInputQ, clearDraft } = useDebouncedSearchSync(urlQ, onSync, 260);
      return React.createElement(
        'div',
        null,
        React.createElement('input', {
          value: inputQ,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => setInputQ(e.target.value),
        }),
        React.createElement(
          'button',
          {
            type: 'button',
            onClick: () => {
              clearDraft();
              onSync(undefined);
            },
          },
          '清除筛选',
        ),
        React.createElement('output', { 'data-testid': 'url-q' }, urlQ),
      );
    }

    try {
      await act(async () => {
        root.render(React.createElement(Harness));
      });

      const input = container.querySelector('input') as HTMLInputElement;
      const clearBtn = container.querySelector('button') as HTMLButtonElement;
      const output = container.querySelector('output') as HTMLOutputElement;

      // 模拟输入搜索词并等待防抖同步到 URL
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(input, 'no_match_xyz');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
        vi.advanceTimersByTime(260);
      });
      expect(output.textContent).toBe('no_match_xyz');
      expect(history).toEqual(['no_match_xyz']);

      // 立即点击「清除筛选」：URL 应立刻清空且绝不能被过期 debouncedQ 写回 'no_match_xyz'
      await act(async () => {
        clearBtn.click();
      });
      expect(output.textContent).toBe('');
      expect(input.value).toBe('');
      expect(history).toEqual(['no_match_xyz', undefined]);

      // 等待超过防抖窗口，确认不会弹回旧词
      await act(async () => {
        vi.advanceTimersByTime(400);
      });
      expect(output.textContent).toBe('');
      expect(input.value).toBe('');
      expect(history).toEqual(['no_match_xyz', undefined]);
    } finally {
      vi.useRealTimers();
    }
  });
});
