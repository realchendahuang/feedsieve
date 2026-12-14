/**
 * 将本机生成的 PNG 图片填入 X 发帖框（**绝不替用户点击「发布 / Post」按钮**）。
 *
 * 复用与 reply-composer.ts 同款的 X 文件入口 / 粘贴通道：
 * 1. 若当前页面已有弹窗发帖框或首页顶部发帖框，直接复用；否则点一次左侧「发帖」按钮弹出 compose 框；
 * 2. 将 PNG 塞进该发帖框内的 `input[type="file"]`（或回退到合成 `ClipboardEvent('paste')`）；
 * 3. 等 X 原生附件缩略图出现即停止，发不发由用户自己决定。
 */
export const COMPOSE_ATTACH_IMAGE_MESSAGE = 'feedsieve:compose-attach-image';

export type ComposeImageOutcome =
  | { ok: true }
  | { ok: false; reason: 'no_composer' | 'upload_timeout' };

const EDITOR_SELECTOR =
  ':is([data-testid^="tweetTextarea_"], [role="textbox"])[contenteditable="true"], textarea[aria-multiline="true"]:not([data-article-part="title"]):not([role="searchbox"])';
const ATTACHMENT_SELECTOR =
  '[data-testid="attachments"] img, img[src^="blob:"], img[src*="pbs.twimg.com/media/"]';
const NEW_TWEET_BTN_SELECTOR =
  '[data-testid="SideNav_NewTweet_Button"], a[href="/compose/post"], a[href="/compose/tweet"]';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function waitFor<T>(
  probe: () => T | null | undefined | false,
  timeoutMs: number,
  wait: (ms: number) => Promise<void>,
): Promise<T | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const val = probe();
    if (val) return val;
    if (Date.now() >= deadline) return null;
    await wait(120);
  }
}

function findMainComposer(): { editor: HTMLElement; host: ParentNode } | null {
  const dialog = document.querySelector('[role="dialog"]');
  if (dialog) {
    const ed = dialog.querySelector<HTMLElement>(EDITOR_SELECTOR);
    if (ed) return { editor: ed, host: dialog };
  }
  const primary = document.querySelector('main, [data-testid="primaryColumn"]');
  if (primary) {
    const ed = [...primary.querySelectorAll<HTMLElement>(EDITOR_SELECTOR)].find(
      (node) => !node.closest('article') && !node.closest('form[role="search"], [role="search"]'),
    );
    if (ed) {
      let host: ParentNode = primary;
      for (let node = ed.parentElement; node && node !== primary; node = node.parentElement) {
        if (node.querySelector('input[type="file"]')) {
          host = node;
          break;
        }
      }
      return { editor: ed, host };
    }
  }
  return null;
}

function countAttachments(root: ParentNode): number {
  return [...root.querySelectorAll(ATTACHMENT_SELECTOR)].filter(
    (img) => !img.closest('[data-testid="Tweet-User-Avatar"], .x-avatar'),
  ).length;
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  const mime = match[1]!;
  const bin = atob(match[2]!);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export async function fillMainComposerImage(options: {
  blob: Blob;
  filename?: string;
  waitMs?: number;
  wait?: (ms: number) => Promise<void>;
}): Promise<ComposeImageOutcome> {
  const wait = options.wait ?? sleep;
  const waitMs = options.waitMs ?? 8_000;

  let target = findMainComposer();
  if (!target) {
    const trigger = document.querySelector<HTMLElement>(NEW_TWEET_BTN_SELECTOR);
    if (trigger) {
      trigger.click();
      target = await waitFor(findMainComposer, Math.min(waitMs, 3_500), wait);
    }
  }
  if (!target) return { ok: false, reason: 'no_composer' };

  const { editor, host } = target;
  editor.focus();
  const file = new File([options.blob], options.filename ?? 'feedsieve-report.png', {
    type: options.blob.type || 'image/png',
  });
  const before = countAttachments(host);
  const attached = () => countAttachments(host) > before;

  const input =
    host.querySelector<HTMLInputElement>('input[type="file"][data-testid="fileInput"]') ??
    host.querySelector<HTMLInputElement>('input[type="file"][accept*="image"]');

  if (input) {
    try {
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return (await waitFor(attached, waitMs, wait))
        ? { ok: true }
        : { ok: false, reason: 'upload_timeout' };
    } catch {
      // 回落到合成粘贴
    }
  }

  try {
    const dt = new DataTransfer();
    dt.items.add(file);
    editor.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
    );
    return (await waitFor(attached, waitMs, wait))
      ? { ok: true }
      : { ok: false, reason: 'upload_timeout' };
  } catch {
    return { ok: false, reason: 'upload_timeout' };
  }
}
