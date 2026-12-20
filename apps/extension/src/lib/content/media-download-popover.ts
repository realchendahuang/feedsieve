/**
 * 多媒体下载选择浮层（按需懒加载：lazy-media-download.js）。
 * 遵循 Tone UI 极简规范：无副标题/废话，仅保留单项缩略图、规格标签与一键全部下载。
 */
import type { UiLanguage } from '../platform/i18n';
import type { SanitizedMediaItem } from '../platform/xhr-bridge-guard';
import { isZhLang } from './content-i18n';
import type { MediaDownloadPopoverController } from './media-download';
import { CONTENT_Z_INDEX } from './tone-tokens';

const POPOVER_ID = 'feedsieve-media-popover';
const STYLE_ID = 'feedsieve-media-popover-style';

function ensurePopoverStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #${POPOVER_ID} {
      background: var(--fs-tone-surface);
      color: var(--fs-tone-ink);
      border: 1px solid var(--fs-tone-border);
      box-shadow: var(--fs-tone-glass-shadow);
      font-family: var(--fs-tone-sans, system-ui, sans-serif);
    }
    #${POPOVER_ID} .fs-mp-all {
      background: var(--fs-tone-accent);
      color: var(--fs-tone-on-accent);
      border: 0;
    }
    #${POPOVER_ID} .fs-mp-row {
      border: 1px solid var(--fs-tone-border, rgba(128,128,128,0.22));
      background: transparent;
      color: inherit;
    }
    #${POPOVER_ID} .fs-mp-row:hover {
      background: var(--fs-tone-hover, rgba(128,128,128,0.12));
    }
    #${POPOVER_ID} .fs-mp-row[data-started="true"] {
      border-color: var(--fs-tone-success, var(--fs-tone-accent, #0ea5e9));
      color: var(--fs-tone-success-ink, var(--fs-tone-ink, inherit));
    }
    #${POPOVER_ID} button:focus-visible {
      outline: 2px solid var(--fs-tone-accent, #0ea5e9);
      outline-offset: 2px;
    }
  `;
  (document.head ?? document.documentElement).appendChild(style);
}

function formatBitrate(bps?: number): string {
  if (!bps || bps <= 0) return '';
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(1)} Mbps`;
  return `${Math.round(bps / 1000)} kbps`;
}

function itemLabel(item: SanitizedMediaItem, index: number, lang?: UiLanguage): string {
  const zh = isZhLang(lang);
  const kindText =
    item.kind === 'video'
      ? zh
        ? '视频'
        : 'Video'
      : item.kind === 'gif'
        ? 'GIF'
        : zh
          ? '原图'
          : 'Photo';
  const parts = [`${kindText} ${index + 1}`];
  if (item.width && item.height) parts.push(`${item.width}×${item.height}`);
  else if (item.kind === 'photo') parts.push('orig');
  const br = formatBitrate(item.bitrate);
  if (br) parts.push(br);
  return parts.join(' · ');
}

export function createMediaDownloadPopover(): MediaDownloadPopoverController {
  let root: HTMLDivElement | null = null;
  let lastAnchor: HTMLElement | null = null;
  let cleanupListeners: (() => void) | null = null;

  const close = (restoreFocus = true): void => {
    cleanupListeners?.();
    cleanupListeners = null;
    root?.remove();
    root = null;
    if (restoreFocus) {
      lastAnchor?.focus({ preventScroll: true });
    }
    lastAnchor = null;
  };

  return {
    open({ anchor, entry, lang, downloadItem, downloadAll }) {
      const zh = isZhLang(lang);
      close(false);
      ensurePopoverStyles();
      lastAnchor = anchor;
      const startedIndexes = new Set<number>();

      const panel = document.createElement('div');
      panel.id = POPOVER_ID;
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', zh ? '下载媒体' : 'Download media');
      Object.assign(panel.style, {
        position: 'fixed',
        zIndex: String(CONTENT_Z_INDEX.popover),
        width: '272px',
        padding: '10px',
        borderRadius: '14px',
        fontSize: '13px',
      });

      const header = document.createElement('div');
      Object.assign(header.style, {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '8px',
        marginBottom: '8px',
      });

      const title = document.createElement('span');
      title.textContent = zh ? `${entry.items.length} 项媒体` : `${entry.items.length} media items`;
      title.style.fontWeight = '600';

      const allBtn = document.createElement('button');
      allBtn.type = 'button';
      allBtn.className = 'fs-mp-all';
      allBtn.textContent = zh ? '全部下载' : 'Download all';
      Object.assign(allBtn.style, {
        height: '26px',
        padding: '0 10px',
        borderRadius: '999px',
        font: 'inherit',
        fontSize: '12px',
        fontWeight: '600',
        cursor: 'pointer',
      });
      allBtn.addEventListener('click', () => {
        allBtn.disabled = true;
        void downloadAll().finally(() => {
          close(true);
        });
      });

      header.append(title, allBtn);
      panel.appendChild(header);

      const list = document.createElement('div');
      Object.assign(list.style, {
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        maxHeight: '260px',
        overflowY: 'auto',
      });

      entry.items.forEach((item, index) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'fs-mp-row';
        Object.assign(row.style, {
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          width: '100%',
          padding: '6px',
          borderRadius: '10px',
          font: 'inherit',
          fontSize: '12px',
          textAlign: 'left',
          cursor: 'pointer',
        });

        if (item.previewUrl) {
          const thumb = document.createElement('img');
          thumb.src = item.previewUrl;
          thumb.alt = '';
          thumb.loading = 'lazy';
          thumb.referrerPolicy = 'no-referrer';
          Object.assign(thumb.style, {
            width: '36px',
            height: '36px',
            objectFit: 'cover',
            borderRadius: '6px',
            flexShrink: '0',
          });
          row.appendChild(thumb);
        }

        const label = document.createElement('span');
        label.textContent = itemLabel(item, index, lang);
        label.style.flex = '1';
        label.style.minWidth = '0';
        label.style.overflow = 'hidden';
        label.style.textOverflow = 'ellipsis';
        label.style.whiteSpace = 'nowrap';
        row.appendChild(label);

        row.addEventListener('click', () => {
          row.disabled = true;
          void downloadItem(item, index).then((ok) => {
            row.disabled = false;
            if (ok) {
              startedIndexes.add(index);
              row.dataset.started = 'true';
              label.textContent = zh
                ? `已开始 ✓ · ${itemLabel(item, index, lang)}`
                : `Started ✓ · ${itemLabel(item, index, lang)}`;
            } else if (!startedIndexes.has(index)) {
              label.textContent = itemLabel(item, index, lang);
            }
          });
        });
        list.appendChild(row);
      });

      panel.appendChild(list);
      document.body.appendChild(panel);
      root = panel;

      const rect = anchor.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      const left = Math.min(
        window.innerWidth - panelRect.width - 12,
        Math.max(12, rect.right - panelRect.width),
      );
      const topAbove = rect.top - panelRect.height - 8;
      const top =
        topAbove >= 12
          ? topAbove
          : Math.min(window.innerHeight - panelRect.height - 12, rect.bottom + 8);
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;

      const onKeyDown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          close(true);
        }
      };
      const onPointerDown = (event: PointerEvent): void => {
        if (!panel.contains(event.target as Node) && !anchor.contains(event.target as Node)) {
          close(false);
        }
      };
      document.addEventListener('keydown', onKeyDown, true);
      document.addEventListener('pointerdown', onPointerDown, true);
      cleanupListeners = () => {
        document.removeEventListener('keydown', onKeyDown, true);
        document.removeEventListener('pointerdown', onPointerDown, true);
      };
      allBtn.focus({ preventScroll: true });
    },
    close,
    dispose() {
      close(false);
      document.getElementById(STYLE_ID)?.remove();
    },
  };
}
