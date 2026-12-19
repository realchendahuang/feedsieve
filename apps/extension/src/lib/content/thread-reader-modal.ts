/**
 * 串推 Unroll 纯净阅读弹层（按需懒加载：lazy-thread-reader.js）。
 * - Tone UI 极简排版，支持 Esc 关闭与焦点归还；
 * - 一键复制 Markdown / 下载 `.md` / 整串端侧翻译（Chrome Translator API）。
 */
import { translateTextOnDevice } from './inline-translate';
import { renderThreadMarkdown, type ThreadReaderModalController } from './thread-unroll';

const OVERLAY_ID = 'feedsieve-thread-reader';
const STYLE_ID = 'feedsieve-thread-reader-style';

function ensureReaderStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #${OVERLAY_ID} .fs-tr-dialog {
      background: var(--fs-tone-surface-solid, #18181b);
      color: var(--fs-tone-ink, #f4f4f5);
      border: 1px solid var(--fs-tone-border, rgba(128,128,128,0.28));
      box-shadow: var(--fs-tone-shadow-pop, 0 24px 64px rgba(0,0,0,0.35));
      font-family: var(--fs-tone-sans, system-ui, sans-serif);
    }
    #${OVERLAY_ID} .fs-tr-btn {
      border: 1px solid var(--fs-tone-border, rgba(128,128,128,0.28));
      background: transparent;
      color: var(--fs-tone-ink, inherit);
    }
    #${OVERLAY_ID} .fs-tr-btn:hover:not(:disabled) {
      background: var(--fs-tone-hover, rgba(128,128,128,0.12));
    }
    #${OVERLAY_ID} .fs-tr-btn[data-primary="true"] {
      border: 0;
      background: var(--fs-tone-accent, #0ea5e9);
      color: var(--fs-tone-accent-ink, #ffffff);
    }
    #${OVERLAY_ID} button:focus-visible,
    #${OVERLAY_ID} a:focus-visible {
      outline: 2px solid var(--fs-tone-accent, #0ea5e9);
      outline-offset: 2px;
    }
  `;
  (document.head ?? document.documentElement).appendChild(style);
}

function makeActionButton(label: string, primary = false): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'fs-tr-btn';
  if (primary) btn.dataset.primary = 'true';
  btn.textContent = label;
  Object.assign(btn.style, {
    height: '28px',
    padding: '0 10px',
    borderRadius: '999px',
    font: 'inherit',
    fontSize: '12px',
    fontWeight: '600',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  });
  return btn;
}

export function createThreadReaderModal(): ThreadReaderModalController {
  let backdrop: HTMLDivElement | null = null;
  let lastAnchor: HTMLElement | null = null;
  let onKeyDown: ((e: KeyboardEvent) => void) | null = null;

  const close = (): void => {
    if (onKeyDown) document.removeEventListener('keydown', onKeyDown, true);
    onKeyDown = null;
    backdrop?.remove();
    backdrop = null;
    lastAnchor?.focus({ preventScroll: true });
    lastAnchor = null;
  };

  return {
    open({ anchor, handle, items }) {
      close();
      ensureReaderStyles();
      lastAnchor = anchor;
      const markdown = renderThreadMarkdown(handle, items);
      const plainText = items
        .map((item) => item.text.trim())
        .filter(Boolean)
        .join('\n\n');

      const overlay = document.createElement('div');
      overlay.id = OVERLAY_ID;
      Object.assign(overlay.style, {
        position: 'fixed',
        inset: '0',
        zIndex: '2147483645',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        background: 'rgba(0,0,0,0.52)',
        backdropFilter: 'blur(4px)',
      });

      const dialog = document.createElement('div');
      dialog.className = 'fs-tr-dialog';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-label', `@${handle} 串推阅读`);
      Object.assign(dialog.style, {
        display: 'flex',
        flexDirection: 'column',
        width: 'min(680px, 100%)',
        maxHeight: 'min(86vh, 840px)',
        borderRadius: '18px',
        overflow: 'hidden',
      });

      const header = document.createElement('div');
      Object.assign(header.style, {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '10px',
        padding: '12px 16px',
        borderBottom: '1px solid var(--fs-tone-border, rgba(128,128,128,0.2))',
      });

      const title = document.createElement('div');
      title.textContent = `@${handle} · ${items.length} 条`;
      Object.assign(title.style, {
        fontSize: '14px',
        fontWeight: '700',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      });

      const actions = document.createElement('div');
      Object.assign(actions.style, { display: 'flex', alignItems: 'center', gap: '6px' });

      const translateBtn = makeActionButton('端侧翻译');
      const copyTextBtn = makeActionButton('复制文本');
      const copyBtn = makeActionButton('复制 MD', true);
      const downloadBtn = makeActionButton('下载 .md');
      const closeBtn = makeActionButton('×');
      closeBtn.setAttribute('aria-label', '关闭');

      actions.append(translateBtn, copyTextBtn, copyBtn, downloadBtn, closeBtn);
      header.append(title, actions);

      const statusBar = document.createElement('div');
      statusBar.setAttribute('role', 'status');
      Object.assign(statusBar.style, {
        display: 'none',
        alignItems: 'center',
        gap: '8px',
        padding: '6px 16px',
        borderBottom: '1px solid var(--fs-tone-border, rgba(128,128,128,0.16))',
        fontSize: '12px',
        color: 'var(--fs-tone-ink-muted, inherit)',
      });

      const body = document.createElement('div');
      Object.assign(body.style, {
        overflowY: 'auto',
        padding: '18px 22px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        lineHeight: '1.65',
        fontSize: '15px',
      });

      const translationHosts: Array<{ item: (typeof items)[number]; slot: HTMLDivElement }> = [];

      items.forEach((item, index) => {
        const card = document.createElement('article');
        Object.assign(card.style, {
          paddingBottom: index < items.length - 1 ? '16px' : '0',
          borderBottom:
            index < items.length - 1
              ? '1px solid var(--fs-tone-border, rgba(128,128,128,0.16))'
              : '0',
        });

        if (items.length > 1) {
          const meta = document.createElement('div');
          meta.textContent = `${index + 1}/${items.length}`;
          Object.assign(meta.style, {
            fontSize: '11px',
            color: 'var(--fs-tone-ink-muted, #9ca3af)',
            marginBottom: '4px',
          });
          card.appendChild(meta);
        }

        const text = document.createElement('div');
        text.textContent = item.text;
        text.style.whiteSpace = 'pre-wrap';
        card.appendChild(text);

        const transSlot = document.createElement('div');
        card.appendChild(transSlot);
        translationHosts.push({ item, slot: transSlot });

        for (const url of item.mediaUrls) {
          const img = document.createElement('img');
          img.src = url;
          img.alt = '';
          img.loading = 'lazy';
          img.referrerPolicy = 'no-referrer';
          Object.assign(img.style, {
            display: 'block',
            maxWidth: '100%',
            maxHeight: '360px',
            marginTop: '10px',
            borderRadius: '10px',
            objectFit: 'contain',
          });
          card.appendChild(img);
        }
        body.appendChild(card);
      });

      copyTextBtn.addEventListener('click', () => {
        void navigator.clipboard?.writeText(plainText).then(() => {
          copyTextBtn.textContent = '已复制';
          window.setTimeout(() => (copyTextBtn.textContent = '复制文本'), 1500);
        });
      });

      copyBtn.addEventListener('click', () => {
        void navigator.clipboard?.writeText(markdown).then(() => {
          copyBtn.textContent = '已复制';
          window.setTimeout(() => (copyBtn.textContent = '复制 MD'), 1500);
        });
      });

      downloadBtn.addEventListener('click', () => {
        const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${handle}_${items[0]!.postId}.md`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      });

      translateBtn.addEventListener('click', () => {
        translateBtn.disabled = true;
        translateBtn.textContent = '翻译中…';
        void (async () => {
          let anyOk = false;
          for (const { item, slot } of translationHosts) {
            if (!item.text.trim()) continue;
            const res = await translateTextOnDevice({
              text: item.text,
              cacheKey: item.postId,
              sourceLangHint: item.lang,
              handle: item.handle,
              postId: item.postId,
              onProgress: (pct) => {
                translateBtn.textContent = `${pct}%`;
              },
            });
            if (res.ok) {
              anyOk = true;
              slot.textContent = res.text;
              Object.assign(slot.style, {
                marginTop: '8px',
                paddingLeft: '10px',
                borderLeft: '2px solid var(--fs-tone-accent, #0ea5e9)',
                opacity: '0.9',
                whiteSpace: 'pre-wrap',
                fontSize: '14px',
              });
            } else if (res.reason === 'unsupported' && res.fallbackUrl) {
              translateBtn.textContent = '浏览器不支持';
              statusBar.innerHTML = '';
              statusBar.style.display = 'flex';
              const msg = document.createElement('span');
              msg.textContent = '当前浏览器不支持端侧翻译：';
              const link = document.createElement('a');
              link.href = res.fallbackUrl;
              link.target = '_blank';
              link.rel = 'noopener noreferrer';
              link.textContent = '在 fixupx.com 打开译文 →';
              Object.assign(link.style, {
                color: 'var(--fs-tone-accent, #0ea5e9)',
                fontWeight: '600',
                textDecoration: 'none',
              });
              statusBar.append(msg, link);
              return;
            }
          }
          translateBtn.textContent = anyOk ? '已翻译' : '无需翻译';
        })().finally(() => {
          translateBtn.disabled = false;
        });
      });

      closeBtn.addEventListener('click', close);
      overlay.addEventListener('click', (event) => {
        if (event.target === overlay) close();
      });
      onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          close();
        }
      };
      document.addEventListener('keydown', onKeyDown, true);

      dialog.append(header, statusBar, body);
      overlay.appendChild(dialog);
      document.body.appendChild(overlay);
      backdrop = overlay;
      copyBtn.focus({ preventScroll: true });
    },
    close,
  };
}
