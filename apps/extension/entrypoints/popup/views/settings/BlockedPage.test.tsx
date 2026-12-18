// @vitest-environment happy-dom
// 漏网账号手动拉黑：必须先选原因；reason=null 表示「仅拉黑」不参与社区。
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { beforeEach, expect, it, vi } from 'vitest';
import { manualReasonLabel } from '../../../../src/lib/community/manual-reasons';
import { UI_COPY } from '../../../../src/lib/platform/i18n';
import BlockedPage from './BlockedPage';

vi.mock('../../../../src/lib/community/blocked-accounts', () => ({
  getBlockedAccounts: vi.fn(async () => []),
  subscribeBlocked: vi.fn(() => () => {}),
}));

const mountedRoots: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.replaceChildren();
});

function setInputValue(input: HTMLInputElement, value: string): void {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function pickReason(rootEl: HTMLElement, label: string): Promise<void> {
  const trigger = rootEl.querySelector<HTMLButtonElement>('[data-slot="select-trigger"]')!;
  await act(async () => {
    trigger.focus();
    trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    trigger.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    trigger.click();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  const items = [...document.querySelectorAll<HTMLElement>('[data-slot="select-item"]')];
  const item = items.find((candidate) => candidate.textContent?.trim() === label);
  if (!item) {
    throw new Error(
      `select option not found: ${label}; available=[${items.map((el) => el.textContent?.trim()).join(', ')}]`,
    );
  }
  await act(async () => {
    item.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    item.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    item.click();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function render(
  sendToXPage = vi.fn().mockResolvedValue({ ok: true, handle: 'spam_user' }),
  onOpenFilter?: () => void,
): Promise<{ rootEl: HTMLElement; sendToXPage: ReturnType<typeof vi.fn> }> {
  const rootEl = document.createElement('div');
  document.body.append(rootEl);
  const root = ReactDOM.createRoot(rootEl);
  mountedRoots.push(root);
  act(() => {
    root.render(
      <BlockedPage
        language="zh"
        notify={vi.fn()}
        sendToXPage={sendToXPage}
        refreshPageMarked={vi.fn().mockResolvedValue(undefined)}
        pauseDestructive={false}
        onOpenFilter={onOpenFilter}
      />,
    );
  });
  await act(async () => {});
  return { rootEl, sendToXPage };
}

it('没选原因时不能提交；选了原因就按分类上报', async () => {
  const { rootEl, sendToXPage } = await render();
  const input = rootEl.querySelector<HTMLInputElement>('#manual-spam-handle')!;
  const submit = rootEl.querySelector<HTMLButtonElement>('form button[type="submit"]')!;

  setInputValue(input, 'spam_user');
  expect(submit.disabled).toBe(true);

  await pickReason(rootEl, manualReasonLabel('advertising', 'zh'));
  expect(submit.disabled).toBe(false);

  await act(async () => {
    rootEl
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(sendToXPage).toHaveBeenCalledWith({
    type: 'feedsieve:manual-spam-block',
    handle: 'spam_user',
    reason: 'advertising',
  });
});

it('选「仅拉黑」时上报 null，不参与社区计票', async () => {
  const { rootEl, sendToXPage } = await render();
  setInputValue(rootEl.querySelector<HTMLInputElement>('#manual-spam-handle')!, 'spam_user');
  await pickReason(rootEl, UI_COPY.zh.manualOnly);

  await act(async () => {
    rootEl
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(sendToXPage).toHaveBeenCalledWith({
    type: 'feedsieve:manual-spam-block',
    handle: 'spam_user',
    reason: null,
  });
});

it('空态展示矢量盾牌图标，并提供前往过滤与净化及聚焦手动拉黑入口', async () => {
  const onOpenFilter = vi.fn();
  const { rootEl } = await render(undefined, onOpenFilter);

  expect(
    rootEl.querySelector('[data-slot="empty-illustration"][data-kind="shield"]'),
  ).not.toBeNull();
  const filterBtn = [
    ...rootEl.querySelectorAll<HTMLButtonElement>('[data-slot="empty-actions"] button'),
  ].find((btn) => btn.textContent?.trim() === '前往过滤与净化');
  expect(filterBtn).toBeTruthy();
  await act(async () => {
    filterBtn!.click();
  });
  expect(onOpenFilter).toHaveBeenCalledTimes(1);

  const manualBtn = [
    ...rootEl.querySelectorAll<HTMLButtonElement>('[data-slot="empty-actions"] button'),
  ].find((btn) => btn.textContent?.trim() === '手动拉黑');
  expect(manualBtn).toBeTruthy();
  await act(async () => {
    manualBtn!.click();
  });
  expect(document.activeElement).toBe(rootEl.querySelector('#manual-spam-handle'));
});
