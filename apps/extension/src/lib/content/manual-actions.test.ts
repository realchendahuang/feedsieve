// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest';
import type { BlockEvidence } from '../detection/detection-pipeline';
import { createManualActions } from './manual-actions';
import { createContentState } from './page-state';
vi.mock('../community/contribute', () => ({ syncLocalLabels: vi.fn(async () => ({})) }));
vi.mock('../community/allowlist', () => ({ removeAllowed: vi.fn(async () => {}) }));
vi.mock('../community/following-allowlist', () => ({
  removeFollowingAccount: vi.fn(async () => {}),
}));

beforeEach(() => {
  document.body.innerHTML = '';
});

function setup(blockOne: Parameters<typeof createManualActions>[0]['blockOne']) {
  const fold = { shouldFoldBlockedTweets: () => false } as unknown as Parameters<
    typeof createManualActions
  >[0]['fold'];
  return createManualActions({ state: createContentState(), blockOne, fold });
}

function makeArticle(
  actions: ReturnType<typeof createManualActions>,
  handle: string,
  evidence: BlockEvidence = {},
): HTMLButtonElement {
  const article = document.createElement('article');
  article.innerHTML = '<div role="group"><button data-testid="like">Like</button></div>';
  actions.attachManualAction(article, handle, evidence);
  document.body.appendChild(article);
  return article.querySelector<HTMLButtonElement>('[data-fs-manual-action]')!;
}

function chooseAndConfirm(reason: string): void {
  document.querySelector<HTMLButtonElement>(`[data-fs-reason="${reason}"]`)!.click();
  document.querySelector<HTMLButtonElement>('.fs-block-confirm')!.click();
}

it('先在确认弹窗里选原因并确认再拉黑；使用最新 evidence，不误选旧值', async () => {
  const blockOne = vi.fn(async () => ({ ok: true as const }));
  const actions = setup(blockOne);
  const article = document.createElement('article');
  article.innerHTML = '<div role="group"><button data-testid="like">Like</button></div>';
  actions.attachManualAction(article, 'old_user', { tweetText: 'old text' });
  actions.attachManualAction(article, 'new_user', {
    displayName: '新账号',
    tweetText: 'new text',
    evidencePostId: '123',
  });
  document.body.appendChild(article);
  expect(article.querySelectorAll('[data-fs-manual-action]')).toHaveLength(1);

  article.querySelector<HTMLButtonElement>('[data-fs-manual-action]')!.click();
  const dialog = document.querySelector('.fs-block-dialog');
  expect(dialog).not.toBeNull();
  expect(dialog?.textContent).toContain('确认拉黑 @new_user');
  expect(dialog?.textContent).toContain('为什么拉黑？');

  // 只选原因不点确认，不会触发拉黑
  document.querySelector<HTMLButtonElement>('[data-fs-reason="advertising"]')!.click();
  expect(blockOne).not.toHaveBeenCalled();

  document.querySelector<HTMLButtonElement>('.fs-block-confirm')!.click();
  await vi.waitFor(() =>
    expect(blockOne).toHaveBeenCalledWith(
      expect.objectContaining({
        handle: 'new_user',
        category: 'advertising',
        evidence: expect.objectContaining({
          tweetText: 'new text',
          evidencePostId: '123',
          detectionSource: 'manual',
        }),
      }),
      expect.objectContaining({ origin: 'manual-spam', communityVote: true }),
    ),
  );
});

it('弹窗打开期间若 article 被复用给别人，确认后仍拉黑弹窗显示的账号且不误改新推文按钮状态', async () => {
  const blockOne = vi.fn(async () => ({ ok: true as const }));
  const actions = setup(blockOne);
  const article = document.createElement('article');
  article.innerHTML = '<div role="group"><button data-testid="like">Like</button></div>';
  actions.attachManualAction(article, 'spam_target', { tweetText: 'spam post' });
  document.body.appendChild(article);

  const button = article.querySelector<HTMLButtonElement>('[data-fs-manual-action]')!;
  button.click();
  // X 虚拟列表在弹窗开启期间把同一 article 复用给了别的作者
  actions.attachManualAction(article, 'innocent_user', { tweetText: 'normal post' });
  chooseAndConfirm('bot_spam');

  await vi.waitFor(() =>
    expect(blockOne).toHaveBeenCalledWith(
      expect.objectContaining({ handle: 'spam_target', category: 'bot_spam' }),
      expect.objectContaining({ origin: 'manual-spam', communityVote: true }),
    ),
  );
  expect(button.getAttribute('data-fs-state')).toBe('idle');
  expect(button.disabled).toBe(false);
});

it('icon button shows busy, done and failed states, then returns to idle', async () => {
  vi.useFakeTimers();
  try {
    const blockOne = vi
      .fn()
      .mockResolvedValueOnce({ ok: true as const })
      .mockResolvedValueOnce({ ok: false as const, code: 'rate_limited' });
    const actions = setup(blockOne);

    // 空闲：只有图标，没有汉字
    const ok = makeArticle(actions, 'spam_one');
    expect(ok.getAttribute('data-fs-state')).toBe('idle');
    expect(ok.querySelector('svg')?.getAttribute('data-fs-icon')).toBe('userX');
    expect(ok.textContent).toBe('');
    ok.click();
    chooseAndConfirm('bot_spam');
    expect(ok.getAttribute('data-fs-state')).toBe('busy');
    await vi.waitFor(() => expect(ok.getAttribute('data-fs-state')).toBe('done'));
    expect(ok.querySelector('svg')?.getAttribute('data-fs-icon')).toBe('check');

    // 失败：短暂显示错误码，3 秒后回到可点的空闲态
    const failed = makeArticle(actions, 'spam_two');
    failed.click();
    chooseAndConfirm('bot_spam');
    await vi.waitFor(() => expect(failed.getAttribute('data-fs-state')).toBe('failed'));
    expect(failed.textContent).toContain('rate_limited');
    await vi.advanceTimersByTimeAsync(3_000);
    expect(failed.getAttribute('data-fs-state')).toBe('idle');
    expect(failed.disabled).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it('「仅拉黑」选完并确认后只拉黑，不参与社区计票', async () => {
  const blockOne = vi.fn(async () => ({ ok: true as const }));
  const actions = setup(blockOne);
  const button = makeArticle(actions, 'personal_target');
  button.click();
  chooseAndConfirm('personal');

  await vi.waitFor(() =>
    expect(blockOne).toHaveBeenCalledWith(
      expect.objectContaining({ handle: 'personal_target', category: 'other' }),
      expect.objectContaining({ origin: 'manual-personal', communityVote: false }),
    ),
  );
});

it('点取消或按 Esc 关闭确认弹窗，不执行拉黑；closeDialog 也能主动关闭', () => {
  const blockOne = vi.fn(async () => ({ ok: true as const }));
  const actions = setup(blockOne);
  const button = makeArticle(actions, 'esc_target');

  button.click();
  expect(document.querySelector('.fs-block-dialog')).not.toBeNull();
  document.querySelector<HTMLButtonElement>('.fs-block-cancel')!.click();
  expect(document.querySelector('.fs-block-dialog')).toBeNull();

  button.click();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(document.querySelector('.fs-block-dialog')).toBeNull();

  button.click();
  actions.closeDialog();
  expect(document.querySelector('.fs-block-dialog')).toBeNull();
  expect(blockOne).not.toHaveBeenCalled();
});
