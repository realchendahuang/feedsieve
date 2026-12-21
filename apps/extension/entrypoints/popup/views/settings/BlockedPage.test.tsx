// @vitest-environment happy-dom
// 漏网账号手动拉黑：必须先选原因；reason=null 表示「仅拉黑」不参与社区。
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { beforeEach, expect, it, vi } from 'vitest';
import { manualReasonLabel } from '../../../../src/lib/community/manual-reasons';
import { UI_COPY } from '../../../../src/lib/platform/i18n';
import BlockedPage from './BlockedPage';

const blockedMock = vi.hoisted(() => ({
  items: [] as Array<{ handle: string; blockedAt: number }>,
}));

vi.mock('../../../../src/lib/community/blocked-accounts', () => ({
  getBlockedAccounts: vi.fn(async () => blockedMock.items),
  subscribeBlocked: vi.fn(() => () => {}),
}));

const mountedRoots: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  blockedMock.items = [];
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
  notify = vi.fn(),
): Promise<{
  rootEl: HTMLElement;
  sendToXPage: ReturnType<typeof vi.fn>;
  notify: ReturnType<typeof vi.fn>;
}> {
  const rootEl = document.createElement('div');
  document.body.append(rootEl);
  const root = ReactDOM.createRoot(rootEl);
  mountedRoots.push(root);
  act(() => {
    root.render(
      <BlockedPage
        language="zh"
        notify={notify}
        sendToXPage={sendToXPage}
        refreshPageMarked={vi.fn().mockResolvedValue(undefined)}
        pauseDestructive={false}
        onOpenFilter={onOpenFilter}
      />,
    );
  });
  await act(async () => {});
  return { rootEl, sendToXPage, notify };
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

it('空态展示矢量盾牌图标与前往过滤与净化入口，移除冗余手动拉黑按钮', async () => {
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
  expect(manualBtn).toBeUndefined();
});

it('手动拉黑错误经 FAILURE_LABELS 映射，不暴露原始错误码', async () => {
  const sendToXPage = vi.fn().mockResolvedValue({ ok: false, code: 'no_user' });
  const { rootEl, notify } = await render(sendToXPage);
  setInputValue(rootEl.querySelector<HTMLInputElement>('#manual-spam-handle')!, 'ghost_user');
  await pickReason(rootEl, UI_COPY.zh.manualOnly);

  await act(async () => {
    rootEl
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(notify).toHaveBeenCalledWith('失败: 账号已不存在');
});

it('全部撤回需二次确认，且 sendToXPage 返回空时不崩弹窗', async () => {
  blockedMock.items = [{ handle: 'spam_1', blockedAt: Date.now() }];
  const sendToXPage = vi.fn().mockResolvedValue(undefined);
  const { rootEl, notify } = await render(sendToXPage);

  const undoAllBtn = () =>
    [...rootEl.querySelectorAll<HTMLButtonElement>('.action-bar button')][0]!;
  expect(undoAllBtn().textContent?.trim()).toBe(UI_COPY.zh.undoAll);

  // 第一次点击仅武装确认
  await act(async () => {
    undoAllBtn().click();
  });
  expect(sendToXPage).not.toHaveBeenCalled();
  expect(undoAllBtn().textContent?.trim()).toBe('确认全部撤回');

  // 第二次点击执行，返回 undefined 时安全提示而非白屏报错
  await act(async () => {
    undoAllBtn().click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(sendToXPage).toHaveBeenCalledWith({ type: 'feedsieve:unblock' });
  expect(notify).toHaveBeenCalledWith(UI_COPY.zh.openXNotice);
});
