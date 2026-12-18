// @vitest-environment happy-dom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/errors';
import { EmptyState, SearchInput } from './admin-primitives';
import { ConfirmDialog } from './confirm-dialog';
import { LoadError } from './layout';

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

  it('EmptyState 渲染文案与操作槽', async () => {
    const onReset = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(EmptyState, {
          message: '没有匹配的账号',
          action: React.createElement('button', { type: 'button', onClick: onReset }, '清除筛选'),
        }),
      );
    });

    expect(container.textContent).toContain('没有匹配的账号');
    const btn = container.querySelector('button');
    expect(btn?.textContent).toBe('清除筛选');
    await act(async () => {
      btn?.click();
    });
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
