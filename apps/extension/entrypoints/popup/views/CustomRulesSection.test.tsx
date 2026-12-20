// @vitest-environment happy-dom
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CUSTOM_FILTER_RULES_KEY,
  type CustomFilterRule,
} from '../../../src/lib/settings/custom-filter-rules';
import { CustomRulesSection } from './CustomRulesSection';

const RULE_A: CustomFilterRule = {
  id: 'cr_a',
  name: '规则A',
  enabled: true,
  action: 'fold',
  applyOn: 'replies',
  bioContains: 'promo',
};

let stored: Record<string, unknown>;
let storageSetError: Error | null;
let mounted: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  stored = { [CUSTOM_FILTER_RULES_KEY]: [RULE_A] };
  storageSetError = null;
  mounted = [];
  vi.stubGlobal('browser', {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: stored[key] })),
        set: vi.fn(async (patch: Record<string, unknown>) => {
          if (storageSetError) throw storageSetError;
          Object.assign(stored, patch);
        }),
      },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  });
});

afterEach(async () => {
  await act(async () => {
    for (const root of mounted.splice(0)) root.unmount();
  });
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function mountSection(): Promise<HTMLElement> {
  const el = document.createElement('div');
  document.body.append(el);
  const root = ReactDOM.createRoot(el);
  mounted.push(root);
  await act(async () => {
    root.render(<CustomRulesSection language="zh" />);
    await new Promise((r) => setTimeout(r, 10));
  });
  return el;
}

function setInputValue(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function buttonByText(el: HTMLElement, text: string): HTMLButtonElement {
  const btn = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === text,
  );
  if (!btn) throw new Error(`button not found: ${text}`);
  return btn;
}

describe('CustomRulesSection', () => {
  it('所有输入框与下拉选择器均具备精确 aria-label，支持回车提交', async () => {
    const el = await mountSection();
    const form = el.querySelector('form');
    expect(form).not.toBeNull();
    expect(form?.noValidate).toBe(true);

    for (const input of el.querySelectorAll<HTMLInputElement>('input[data-slot="input"]')) {
      expect(input.getAttribute('aria-label')?.trim().length).toBeGreaterThan(0);
    }

    const selectTriggers = [...el.querySelectorAll<HTMLElement>('[role="combobox"]')].map((n) =>
      n.getAttribute('aria-label'),
    );
    expect(selectTriggers).toEqual(['命中动作', '生效页面', '蓝V筛选']);

    await act(async () => {
      setInputValue(
        el.querySelector<HTMLInputElement>('input[aria-label="规则名称"]')!,
        '回车规则',
      );
      setInputValue(
        el.querySelector<HTMLInputElement>('input[aria-label="简介词（逗号分隔）"]')!,
        'airdrop',
      );
      form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 10));
    });

    const rules = stored[CUSTOM_FILTER_RULES_KEY] as CustomFilterRule[];
    expect(rules.some((r) => r.name === '回车规则')).toBe(true);
  });

  it('负数或非数字输入弹出内联校验错误并阻止保存', async () => {
    const el = await mountSection();
    const form = el.querySelector('form')!;
    await act(async () => {
      setInputValue(
        el.querySelector<HTMLInputElement>('input[aria-label="规则名称"]')!,
        '坏数字规则',
      );
      setInputValue(
        el.querySelector<HTMLInputElement>('input[aria-label="简介词（逗号分隔）"]')!,
        'vip',
      );
      setInputValue(el.querySelector<HTMLInputElement>('input[aria-label="粉丝 ≥"]')!, '-10');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(el.querySelector('[role="alert"]')?.textContent).toBe('数字条件需为不小于 0 的有效数字');
    expect(stored[CUSTOM_FILTER_RULES_KEY]).toEqual([RULE_A]);
  });

  it('删除正在编辑的规则后重置表单', async () => {
    const el = await mountSection();
    await act(async () => {
      buttonByText(el, '编辑').click();
    });
    expect(el.querySelector<HTMLInputElement>('input[aria-label="规则名称"]')?.value).toBe('规则A');
    expect(buttonByText(el, '保存修改')).toBeTruthy();

    await act(async () => {
      buttonByText(el, '删除').click();
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(stored[CUSTOM_FILTER_RULES_KEY]).toEqual([]);
    expect(el.querySelector<HTMLInputElement>('input[aria-label="规则名称"]')?.value).toBe('');
    expect(buttonByText(el, '添加规则')).toBeTruthy();
  });

  it('存储写入失败时展示错误反馈且不清空表单', async () => {
    const el = await mountSection();
    storageSetError = new Error('quota exceeded');
    const form = el.querySelector('form')!;
    await act(async () => {
      setInputValue(el.querySelector<HTMLInputElement>('input[aria-label="规则名称"]')!, '新规则');
      setInputValue(
        el.querySelector<HTMLInputElement>('input[aria-label="简介词（逗号分隔）"]')!,
        'spam',
      );
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(el.querySelector('[role="alert"]')?.textContent).toBe('保存失败，请重试');
    expect(el.querySelector<HTMLInputElement>('input[aria-label="规则名称"]')?.value).toBe(
      '新规则',
    );
  });
});
