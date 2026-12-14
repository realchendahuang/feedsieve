/**
 * 独立的「私密账号备注」备份与「本地互动记忆」清理区块（调校 › 数据与隐私）。
 * 与个人配置备份（BackupRow.tsx）严格分离：不含在 personal-config 中，也不上传任何服务器。
 */
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  applyAccountNotesImport,
  exportAccountNotesCsv,
  exportAccountNotesJson,
  exportAccountNotesMarkdown,
  getAccountNotesLastExportAt,
  getAccountNotesStore,
  markAccountNotesExported,
  MAX_ACCOUNT_NOTES_BACKUP_BYTES,
  parseAccountNotesBackup,
  prepareAccountNotesImport,
  subscribeAccountNotes,
  type AccountNotesBackupParseError,
  type AccountNotesImportMode,
  type AccountNotesImportPlan,
  type AccountNotesStore,
} from '../../../../src/lib/crm/account-notes';
import { INTERACTION_CLEAR_MESSAGE } from '../../../../src/lib/crm/interaction-memory';
import { UI_COPY, type UiLanguage } from '../../../../src/lib/platform/i18n';
import { HelpIcon, useArmedConfirm } from '../shared';

const STALE_BACKUP_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1_000;

interface PreviewState {
  merge: AccountNotesImportPlan;
  replace: AccountNotesImportPlan;
}

function triggerDownload(content: string, filename: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default function AccountNotesBackupRow({
  language,
  notify,
}: {
  language: UiLanguage;
  notify: (message: string | null) => void;
}) {
  const t = UI_COPY[language];
  const inputRef = useRef<HTMLInputElement>(null);
  const [store, setStore] = useState<AccountNotesStore>({ notes: {}, tags: {} });
  const [lastExportAt, setLastExportAt] = useState<number | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { isArmed, arm, reset } = useArmedConfirm();

  useEffect(() => {
    let active = true;
    void getAccountNotesStore()
      .then((next) => {
        if (active) setStore(next);
      })
      .catch(() => undefined);
    void getAccountNotesLastExportAt()
      .then((at) => {
        if (active) setLastExportAt(at);
      })
      .catch(() => undefined);
    const unsub = browser.storage?.onChanged
      ? subscribeAccountNotes((next) => {
          if (active) setStore(next);
        })
      : () => undefined;
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const count = Object.values(store.notes).filter((item) => item.deletedAt === undefined).length;
  const staleDays = lastExportAt !== null ? Math.floor((Date.now() - lastExportAt) / DAY_MS) : null;
  const staleHint =
    count === 0
      ? null
      : staleDays === null
        ? t.crmBackupNever
        : staleDays >= STALE_BACKUP_DAYS
          ? t.crmBackupStale(staleDays)
          : null;

  function errorMessage(code: AccountNotesBackupParseError): string {
    switch (code) {
      case 'file_too_large':
        return t.crmImportTooLarge;
      case 'unsupported_version':
        return t.crmImportUnsupportedVersion;
      case 'invalid_json':
      case 'invalid_format':
      case 'invalid_payload':
        return t.crmImportInvalid;
    }
  }

  async function exportAs(format: 'json' | 'csv' | 'md'): Promise<void> {
    if (busy || count === 0) return;
    setBusy(true);
    setError(null);
    try {
      const date = new Date().toISOString().slice(0, 10);
      if (format === 'json') {
        triggerDownload(
          exportAccountNotesJson(store),
          `feedsieve-account-notes-${date}.json`,
          'application/json',
        );
      } else if (format === 'csv') {
        triggerDownload(
          exportAccountNotesCsv(store),
          `feedsieve-account-notes-${date}.csv`,
          'text/csv;charset=utf-8',
        );
      } else {
        triggerDownload(
          exportAccountNotesMarkdown(store),
          `feedsieve-account-notes-${date}.md`,
          'text/markdown;charset=utf-8',
        );
      }
      const at = Date.now();
      await markAccountNotesExported(at);
      setLastExportAt(at);
      notify(t.crmExported);
    } catch {
      setError(t.crmExportFailed);
    } finally {
      setBusy(false);
    }
  }

  async function readFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setError(null);
    setPreview(null);
    if (file.size > MAX_ACCOUNT_NOTES_BACKUP_BYTES) {
      setError(t.crmImportTooLarge);
      return;
    }
    try {
      const parsed = parseAccountNotesBackup(await file.text());
      if (!parsed.ok) {
        setError(errorMessage(parsed.error));
        return;
      }
      const latest = await getAccountNotesStore();
      setPreview({
        merge: prepareAccountNotesImport(parsed.document, latest, 'merge'),
        replace: prepareAccountNotesImport(parsed.document, latest, 'replace'),
      });
    } catch {
      setError(t.crmImportReadFailed);
    }
  }

  async function applyImport(mode: AccountNotesImportMode): Promise<void> {
    const prepared = preview?.[mode];
    if (!prepared || busy) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await applyAccountNotesImport(prepared.next);
      setStore(saved);
      setPreview(null);
      const savedCount = Object.values(saved.notes).filter(
        (item) => item.deletedAt === undefined,
      ).length;
      notify(t.crmImportDone(savedCount));
    } catch {
      setError(t.crmImportApplyFailed);
    } finally {
      setBusy(false);
    }
  }

  async function clearInteractions(): Promise<void> {
    if (!arm('clear-interactions')) return;
    reset();
    try {
      await browser.runtime.sendMessage({ type: INTERACTION_CLEAR_MESSAGE });
      notify(t.crmInteractionCleared);
    } catch {
      notify(t.profileActionFailed);
    }
  }

  return (
    <section className="group">
      <div className="row">
        <div className="row-label">
          <span>{t.crmBackupTitle}</span>
          <HelpIcon text={t.crmBackupHint} />
          <span className="row-meta tone-tabular">
            {t.crmBackupMeta(count)}
            {staleHint ? ` · ${staleHint}` : ''}
          </span>
        </div>
        <div className="row-control">
          <button
            type="button"
            className="text-button tone-btn tone-focus"
            disabled={busy || count === 0}
            onClick={() => void exportAs('json')}
          >
            {t.crmExportJson}
          </button>
          <button
            type="button"
            className="text-button tone-btn tone-focus"
            disabled={busy || count === 0}
            onClick={() => void exportAs('csv')}
          >
            {t.crmExportCsv}
          </button>
          <button
            type="button"
            className="text-button tone-btn tone-focus"
            disabled={busy || count === 0}
            onClick={() => void exportAs('md')}
          >
            {t.crmExportMd}
          </button>
          <button
            type="button"
            className="text-button tone-btn tone-focus"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            {t.crmImportJson}
          </button>
        </div>
        <input
          ref={inputRef}
          className="visually-hidden-input"
          type="file"
          accept="application/json,.json"
          aria-label={t.crmImportJson}
          onChange={(event) => void readFile(event)}
        />
      </div>

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      {preview ? (
        <div className="import-preview tone-surface" role="status">
          <strong>{t.crmImportPreviewTitle}</strong>
          <ul>
            <li>
              {t.crmImportMergeLine(
                preview.merge.preview.backupNoteCount,
                preview.merge.preview.addedNotes,
                preview.merge.preview.updatedNotes,
                preview.merge.preview.addedTags,
              )}
            </li>
            <li>
              {t.crmImportReplaceLine(
                preview.replace.preview.backupNoteCount,
                preview.replace.preview.removedNotes,
              )}
            </li>
          </ul>
          <div className="button-row">
            <button
              type="button"
              className="secondary-button tone-btn tone-focus"
              disabled={busy}
              onClick={() => void applyImport('merge')}
            >
              {t.personalConfigMerge}
            </button>
            <button
              type="button"
              className="secondary-button tone-btn tone-focus"
              disabled={busy}
              onClick={() => void applyImport('replace')}
            >
              {t.personalConfigReplace}
            </button>
            <button
              type="button"
              className="text-button tone-btn tone-focus"
              disabled={busy}
              onClick={() => setPreview(null)}
            >
              {t.personalConfigCancel}
            </button>
          </div>
        </div>
      ) : null}

      <div className="row">
        <div className="row-label">
          <span>{t.crmInteractionClear}</span>
          <HelpIcon text={t.crmInteractionClearHint} />
        </div>
        <button
          type="button"
          className={`text-button tone-btn tone-focus${isArmed('clear-interactions') ? ' is-danger' : ''}`}
          onClick={() => void clearInteractions()}
        >
          {isArmed('clear-interactions')
            ? t.crmInteractionClearConfirm
            : t.crmInteractionClearAction}
        </button>
      </div>
    </section>
  );
}
