/**
 * 串推 Unroll 纯净阅读弹层（按需懒加载：lazy-thread-reader.js）。
 * - Tone UI 极简排版，支持 Esc 关闭与焦点归还；
 * - 一键复制 Markdown / 下载 `.md` / 整串端侧翻译（Chrome Translator API）。
 */
import { translateTextOnDevice } from './inline-translate';
import { renderThreadMarkdown, type ThreadReaderModalController } from './thread-unroll';

const OVERLAY_ID = 'feedsieve-thread-reader';

function makeActionButton(label: string, primary = false): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  Object.assign(btn.style, {
    height: '28px',
    padding: '0 10px',
    borderRadius: '999px',
    border: primary ? '0' : '1px solid var(--fs-tone-border, rgba(128,128,128,0.28))',
    background: primary ? 'var(--fs-tone-accent, #0ea5e9)' : 'transparent',
    color: primary ? '#ffffff' : 'var(--fs-tone-ink, inherit)',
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
      lastAnchor = anchor;
      const markdown = renderThreadMarkdown(handle, items);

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
        fontFamily: 'var(--fs-tone-sans, system-ui, sans-serif)',
      });

      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-label', `@${handle} 串推阅读`);
      Object.assign(dialog.style, {
        display: 'flex',
        flexDirection: 'column',
        width: 'min(680px, 100%)',
        maxHeight: 'min(86vh, 840px)',
        borderRadius: '18px',
        background: 'var(--fs-tone-surface-solid, #18181b)',
        color: 'var(--fs-tone-ink, #f4f4f5)',
        border: '1px solid var(--fs-tone-border, rgba(255,255,255,0.14))',
        boxShadow: '0 24px 64px rgba(0,0,0,0.35)',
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
      const copyBtn = makeActionButton('复制 MD', true);
      const downloadBtn = makeActionButton('下载 .md');
      const closeBtn = makeActionButton('×');
      closeBtn.setAttribute('aria-label', '关闭');

      actions.append(translateBtn, copyBtn, downloadBtn, closeBtn);
      header.append(title, actions);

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
              window.open(res.fallbackUrl, '_blank', 'noopener,noreferrer');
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

      dialog.append(header, body);
      overlay.appendChild(dialog);
      document.body.appendChild(overlay);
      backdrop = overlay;
      copyBtn.focus({ preventScroll: true });
    },
    close,
  };
}
