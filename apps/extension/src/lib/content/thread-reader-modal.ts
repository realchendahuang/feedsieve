/**
 * 串推 Unroll 纯净阅读弹层（按需懒加载：lazy-thread-reader.js）。
 * - Tone UI 极简排版，支持 Esc 关闭与焦点归还；
 * - 一键复制 Markdown / 下载 `.md` / 整串端侧翻译（Chrome Translator API）。
 */
import { isZhLang, resolveContentLang } from './content-i18n';
import {
  detectTextLangHeuristic,
  resolveDefaultTargetLang,
  shouldOfferInlineTranslate,
  translateTextOnDevice,
} from './inline-translate';
import { renderThreadMarkdown, type ThreadReaderModalController } from './thread-unroll';
import { CONTENT_Z_INDEX } from './tone-tokens';

const OVERLAY_ID = 'feedsieve-thread-reader';
const STYLE_ID = 'feedsieve-thread-reader-style';

function ensureReaderStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #${OVERLAY_ID} .fs-tr-dialog {
      background: var(--fs-tone-surface);
      color: var(--fs-tone-ink);
      border: 1px solid var(--fs-tone-border);
      box-shadow: var(--fs-tone-glass-shadow);
      font-family: var(--fs-tone-sans, system-ui, sans-serif);
    }
    #${OVERLAY_ID} .fs-tr-btn {
      border: 1px solid var(--fs-tone-border);
      background: transparent;
      color: var(--fs-tone-ink);
    }
    #${OVERLAY_ID} .fs-tr-btn:hover:not(:disabled) {
      background: var(--fs-tone-hover);
    }
    #${OVERLAY_ID} .fs-tr-btn[data-primary="true"] {
      border: 0;
      background: var(--fs-tone-accent);
      color: var(--fs-tone-on-accent);
    }
    #${OVERLAY_ID} button:focus-visible,
    #${OVERLAY_ID} a:focus-visible {
      outline: 2px solid var(--fs-tone-accent);
      outline-offset: 2px;
    }
  `;
  (document.head ?? document.documentElement).appendChild(style);
}

function flashButton(btn: HTMLButtonElement, tempLabel: string, baseLabel: string): void {
  const prev = btn.dataset.fsTimer;
  if (prev) window.clearTimeout(Number(prev));
  btn.textContent = tempLabel;
  const id = window.setTimeout(() => {
    btn.textContent = baseLabel;
    delete btn.dataset.fsTimer;
  }, 1500);
  btn.dataset.fsTimer = String(id);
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
  let sessionSeq = 0;

  const close = (): void => {
    sessionSeq += 1;
    if (onKeyDown) document.removeEventListener('keydown', onKeyDown, true);
    onKeyDown = null;
    backdrop?.remove();
    backdrop = null;
    lastAnchor?.focus({ preventScroll: true });
    lastAnchor = null;
  };

  return {
    open({ anchor, handle, items, lang }) {
      const uiLang = resolveContentLang(lang);
      const zh = isZhLang(uiLang);
      const copy = zh
        ? {
            dialogLabel: `@${handle} 串推阅读`,
            headerTitle: `@${handle} · ${items.length} 条`,
            translate: '端侧翻译',
            translating: '翻译中…',
            showOriginal: '还原原文',
            unsupportedBtn: '浏览器不支持',
            unsupportedTip: '当前浏览器不支持端侧翻译：',
            unavailableBtn: '暂不可用',
            unavailableTip: '该语言暂不支持端侧翻译：',
            fallbackLink: '在 fixupx.com 打开译文 →',
            translateFailed: '翻译失败',
            noTranslation: '无需翻译',
            copyText: '复制文本',
            copyMd: '复制 Markdown',
            copied: '已复制',
            copyFailed: '复制失败',
            downloadMd: '下载 .md',
            downloaded: '已下载',
            close: '关闭',
          }
        : {
            dialogLabel: `@${handle} thread reader`,
            headerTitle: `@${handle} · ${items.length} posts`,
            translate: 'Translate',
            translating: 'Translating…',
            showOriginal: 'Show original',
            unsupportedBtn: 'Unsupported',
            unsupportedTip: 'On-device translation is unsupported in this browser: ',
            unavailableBtn: 'Unavailable',
            unavailableTip: 'On-device translation is unavailable for this language: ',
            fallbackLink: 'Open on fixupx.com →',
            translateFailed: 'Failed',
            noTranslation: 'Same language',
            copyText: 'Copy text',
            copyMd: 'Copy Markdown',
            copied: 'Copied',
            copyFailed: 'Copy failed',
            downloadMd: 'Download .md',
            downloaded: 'Downloaded',
            close: 'Close',
          };

      close();
      const currentSeq = sessionSeq;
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
        zIndex: String(CONTENT_Z_INDEX.modal),
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        background: 'var(--fs-tone-backdrop, rgba(0,0,0,0.52))',
      });

      const dialog = document.createElement('div');
      dialog.className = 'fs-tr-dialog';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-label', copy.dialogLabel);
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
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '10px',
        padding: '12px 16px',
        borderBottom: '1px solid var(--fs-tone-border)',
      });

      const title = document.createElement('div');
      title.textContent = copy.headerTitle;
      Object.assign(title.style, {
        fontSize: '14px',
        fontWeight: '600',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      });

      const actions = document.createElement('div');
      Object.assign(actions.style, {
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: '6px',
      });

      const targetLang = resolveDefaultTargetLang(uiLang);
      const canTranslateAny = items.some((item) => {
        const text = item.text.trim();
        if (!text) return false;
        const langGuess = item.lang ?? detectTextLangHeuristic(text) ?? undefined;
        return shouldOfferInlineTranslate(langGuess, targetLang);
      });

      const translateBtn = makeActionButton(copy.translate);
      const copyTextBtn = makeActionButton(copy.copyText);
      const copyBtn = makeActionButton(copy.copyMd, true);
      const downloadBtn = makeActionButton(copy.downloadMd);
      const closeBtn = makeActionButton('×');
      closeBtn.setAttribute('aria-label', copy.close);

      if (canTranslateAny) {
        actions.append(translateBtn, copyTextBtn, copyBtn, downloadBtn, closeBtn);
      } else {
        actions.append(copyTextBtn, copyBtn, downloadBtn, closeBtn);
      }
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
            fontSize: '12px',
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

      const copyWithFeedback = (btn: HTMLButtonElement, value: string, baseLabel: string) => {
        if (!navigator.clipboard?.writeText) {
          flashButton(btn, copy.copyFailed, baseLabel);
          return;
        }
        void navigator.clipboard.writeText(value).then(
          () => flashButton(btn, copy.copied, baseLabel),
          () => flashButton(btn, copy.copyFailed, baseLabel),
        );
      };

      copyTextBtn.addEventListener('click', () => {
        copyWithFeedback(copyTextBtn, plainText, copy.copyText);
      });

      copyBtn.addEventListener('click', () => {
        copyWithFeedback(copyBtn, markdown, copy.copyMd);
      });

      downloadBtn.addEventListener('click', () => {
        const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${handle}_${items[0]!.postId}.md`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
        flashButton(downloadBtn, copy.downloaded, copy.downloadMd);
      });

      let translatedShown = false;

      translateBtn.addEventListener('click', () => {
        if (translatedShown) {
          for (const { slot } of translationHosts) {
            slot.textContent = '';
            slot.style.cssText = '';
          }
          statusBar.replaceChildren();
          statusBar.style.display = 'none';
          translatedShown = false;
          translateBtn.textContent = copy.translate;
          return;
        }
        translateBtn.disabled = true;
        translateBtn.textContent = copy.translating;
        statusBar.replaceChildren();
        statusBar.style.display = 'none';
        void (async () => {
          let okCount = 0;
          let sameLangCount = 0;
          let failCount = 0;
          for (const { item, slot } of translationHosts) {
            if (currentSeq !== sessionSeq) return;
            if (!item.text.trim()) continue;
            const res = await translateTextOnDevice({
              text: item.text,
              cacheKey: item.postId,
              sourceLangHint: item.lang,
              targetLang,
              handle: item.handle,
              postId: item.postId,
              onProgress: (pct) => {
                if (currentSeq === sessionSeq) translateBtn.textContent = `${pct}%`;
              },
            });
            if (currentSeq !== sessionSeq) return;
            if (res.ok) {
              okCount++;
              slot.textContent = res.text;
              Object.assign(slot.style, {
                marginTop: '8px',
                paddingLeft: '10px',
                borderLeft: '2px solid var(--fs-tone-accent)',
                color: 'var(--fs-tone-ink-secondary, var(--fs-tone-ink))',
                whiteSpace: 'pre-wrap',
                fontSize: '14px',
              });
            } else if (
              (res.reason === 'unsupported' || res.reason === 'unavailable') &&
              res.fallbackUrl
            ) {
              translateBtn.textContent =
                res.reason === 'unsupported' ? copy.unsupportedBtn : copy.unavailableBtn;
              statusBar.replaceChildren();
              statusBar.style.display = 'flex';
              const msg = document.createElement('span');
              msg.textContent =
                res.reason === 'unsupported' ? copy.unsupportedTip : copy.unavailableTip;
              const link = document.createElement('a');
              link.href = res.fallbackUrl;
              link.target = '_blank';
              link.rel = 'noopener noreferrer';
              link.textContent = copy.fallbackLink;
              Object.assign(link.style, {
                color: 'var(--fs-tone-accent-ink, var(--fs-tone-accent))',
                fontWeight: '600',
                textDecoration: 'none',
              });
              statusBar.append(msg, link);
              return;
            } else if (res.reason === 'same-lang') {
              sameLangCount++;
            } else {
              failCount++;
            }
          }
          if (currentSeq !== sessionSeq) return;
          if (okCount > 0) {
            translatedShown = true;
            translateBtn.textContent = copy.showOriginal;
          } else if (failCount > 0) {
            translateBtn.textContent = copy.translateFailed;
          } else if (sameLangCount > 0) {
            translateBtn.textContent = copy.noTranslation;
          } else {
            translateBtn.textContent = copy.translate;
          }
        })().finally(() => {
          if (currentSeq === sessionSeq) {
            translateBtn.disabled = false;
          }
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
          return;
        }
        if (event.key === 'Tab') {
          const hasLayout = document.body.getBoundingClientRect().width > 0;
          const focusables = [
            ...dialog.querySelectorAll<HTMLElement>(
              'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
            ),
          ].filter((el) => {
            if (
              el === statusBar ||
              (statusBar.contains(el) && statusBar.style.display === 'none')
            ) {
              return false;
            }
            return !hasLayout || el.getClientRects().length > 0;
          });
          if (focusables.length === 0) return;
          const first = focusables[0]!;
          const last = focusables[focusables.length - 1]!;
          const active = document.activeElement as HTMLElement | null;
          if (event.shiftKey) {
            if (!active || !dialog.contains(active) || active === first) {
              event.preventDefault();
              last.focus({ preventScroll: true });
            }
          } else if (!active || !dialog.contains(active) || active === last) {
            event.preventDefault();
            first.focus({ preventScroll: true });
          }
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
    dispose() {
      close();
      document.getElementById(STYLE_ID)?.remove();
    },
  };
}
