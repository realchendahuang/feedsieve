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
let storageListeners: Array<
  (changes: Record<string, { newValue?: unknown }>, area: string) => void
>;
let mounted: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  stored = { [CUSTOM_FILTER_RULES_KEY]: [RULE_A] };
  storageSetError = null;
  storageListeners = [];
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
      onChanged: {
        addListener: (fn: (typeof storageListeners)[number]) => storageListeners.push(fn),
        removeListener: (fn: (typeof storageListeners)[number]) => {
          storageListeners = storageListeners.filter((item) => item !== fn);
        },
      },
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
  async function openNewRuleForm(el: HTMLElement): Promise<HTMLFormElement> {
    await act(async () => {
      buttonByText(el, '新建规则').click();
    });
    const form = el.querySelector('form');
    if (!form) throw new Error('rule form did not open');
    return form;
  }

  it('默认折叠表单，点「新建规则」后展示完整精确 aria-label 输入框并支持回车提交', async () => {
    const el = await mountSection();
    expect(el.querySelector('form')).toBeNull();
    const form = await openNewRuleForm(el);
    expect(form.noValidate).toBe(true);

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
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 10));
    });

    const rules = stored[CUSTOM_FILTER_RULES_KEY] as CustomFilterRule[];
    expect(rules.some((r) => r.name === '回车规则')).toBe(true);
    // 提交成功后自动收起表单
    expect(el.querySelector('form')).toBeNull();
  });

  it('负数或非数字输入弹出内联校验错误并阻止保存', async () => {
    const el = await mountSection();
    const form = await openNewRuleForm(el);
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

  it('删除需要二次确认，删除正在编辑的规则后重置并收起表单', async () => {
    const el = await mountSection();
    await act(async () => {
      buttonByText(el, '编辑').click();
    });
    expect(el.querySelector<HTMLInputElement>('input[aria-label="规则名称"]')?.value).toBe('规则A');
    expect(buttonByText(el, '保存修改')).toBeTruthy();

    // 第一次点击仅武装确认，不直接删
    await act(async () => {
      buttonByText(el, '删除').click();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(stored[CUSTOM_FILTER_RULES_KEY]).toEqual([RULE_A]);
    expect(buttonByText(el, '确认删除')).toBeTruthy();

    // 第二次点击真正删除并收起表单
    await act(async () => {
      buttonByText(el, '确认删除').click();
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(stored[CUSTOM_FILTER_RULES_KEY]).toEqual([]);
    expect(el.querySelector('form')).toBeNull();
  });

  it('存储写入失败时展示错误反馈且不清空表单', async () => {
    const el = await mountSection();
    storageSetError = new Error('quota exceeded');
    const form = await openNewRuleForm(el);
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

  it('订阅 storage.onChanged：外部导入规则后实时同步 UI', async () => {
    const el = await mountSection();
    const imported: CustomFilterRule = {
      id: 'cr_ext',
      name: '备份导入规则',
      enabled: true,
      action: 'mark',
      applyOn: 'all',
      bioContains: 'crypto',
    };
    await act(async () => {
      for (const fn of storageListeners) {
        fn({ [CUSTOM_FILTER_RULES_KEY]: { newValue: [RULE_A, imported] } }, 'local');
      }
    });
    expect(el.textContent).toContain('备份导入规则');
  });
});
