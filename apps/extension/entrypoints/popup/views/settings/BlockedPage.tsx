import { useEffect, useMemo, useRef, useState } from 'react';
import { ToneButton, ToneEmptyState, ToneInput, ToneSelect } from '../../../../src/components/ui';
import {
  getBlockedAccounts,
  subscribeBlocked,
  type BlockedAccount,
} from '../../../../src/lib/community/blocked-accounts';
import {
  MANUAL_REPORT_REASONS,
  manualReasonLabel,
  type ManualReportReason,
} from '../../../../src/lib/community/manual-reasons';
import { UI_COPY, type UiLanguage } from '../../../../src/lib/platform/i18n';
import type { UnblockBatchResult } from '../../../../src/lib/queue/run-unblock-batch';
import {
  FAILURE_LABELS,
  formatDate,
  normalizeManualInput,
  SkeletonList,
  useArmedConfirm,
} from '../shared';
import type { SubpageSendToXPage } from './types';

interface BlockedPageProps {
  language: UiLanguage;
  notify: (message: string | null) => void;
  sendToXPage: SubpageSendToXPage;
  refreshPageMarked: () => Promise<void>;
  pauseDestructive: boolean;
  onOpenFilter?: () => void;
}

/** 拉黑记录：手动拉黑漏网账号、逐个或全部撤销。 */
export default function BlockedPage({
  language,
  notify,
  sendToXPage,
  refreshPageMarked,
  pauseDestructive,
  onOpenFilter,
}: BlockedPageProps) {
  const t = UI_COPY[language];
  const { isArmed, arm, reset: resetConfirm } = useArmedConfirm();
  const inputRef = useRef<HTMLInputElement>(null);
  const [blocked, setBlocked] = useState<BlockedAccount[] | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [handleInput, setHandleInput] = useState('');
  const [manualReason, setManualReason] = useState<ManualReportReason | 'personal' | ''>('');
  const [manualRunning, setManualRunning] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<UnblockBatchResult | null>(null);

  const reasonOptions = useMemo(
    () => [
      ...MANUAL_REPORT_REASONS.map((reason) => ({
        value: reason as ManualReportReason | 'personal',
        label: manualReasonLabel(reason, language),
      })),
      { value: 'personal' as const, label: t.manualOnly },
    ],
    [language, t.manualOnly],
  );

  useEffect(() => {
    void getBlockedAccounts().then(setBlocked);
    return subscribeBlocked(setBlocked);
  }, []);

  // 撤销结果是瞬时提示：4 秒自动消失
  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(null), 4_000);
    return () => window.clearTimeout(timer);
  }, [result]);

  async function runManualBlock(): Promise<void> {
    const handle = normalizeManualInput(handleInput);
    if (!handle) {
      notify(t.invalidHandle);
      return;
    }
    if (!manualReason) {
      notify(t.manualReasonPlaceholder);
      return;
    }
    setManualRunning(true);
    notify(null);
    try {
      const response = (await sendToXPage({
        type: 'feedsieve:manual-spam-block',
        handle,
        reason: manualReason === 'personal' ? null : manualReason,
      })) as {
        ok?: boolean;
        code?: string;
      };
      if (response?.ok) {
        setHandleInput('');
        setManualReason('');
        notify(t.manualBlocked(handle));
        setBlocked(await getBlockedAccounts());
        await refreshPageMarked();
      } else {
        const code = response?.code ?? '';
        const reason =
          code === 'module-disabled'
            ? t.filterModuleDisabled
            : (FAILURE_LABELS[language][code] ?? (code || t.unknown));
        notify(`${t.failed}: ${reason}`);
      }
    } catch {
      notify(t.openXNotice);
    } finally {
      setManualRunning(false);
    }
  }

  async function runUnblock(handle?: string): Promise<void> {
    setRunning(true);
    notify(null);
    try {
      const response = (await sendToXPage({
        type: 'feedsieve:unblock',
        ...(handle ? { handle } : {}),
      })) as UnblockBatchResult | undefined | null;
      if (!response || !Array.isArray(response.unblocked) || !Array.isArray(response.failed)) {
        notify(t.openXNotice);
        return;
      }
      setResult(response);
      await refreshPageMarked();
    } catch {
      notify(t.openXNotice);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <form
        className="manual-block-form flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void runManualBlock();
        }}
      >
        <ToneInput
          ref={inputRef}
          id="manual-spam-handle"
          size="sm"
          wrapperClassName="w-full"
          type="text"
          value={handleInput}
          placeholder={t.missedAccountHint}
          aria-label={t.missedAccount}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setHandleInput(event.target.value)}
        />
        <div className="flex items-center gap-2">
          <ToneSelect
            size="sm"
            className="manual-reason-select min-w-0 flex-1"
            ariaLabel={t.manualReason}
            placeholder={t.manualReasonPlaceholder}
            value={manualReason}
            options={reasonOptions}
            onValueChange={setManualReason}
          />
          <ToneButton
            type="submit"
            variant="secondary"
            size="sm"
            className="secondary-button shrink-0"
            loading={manualRunning}
            disabled={handleInput.trim().length === 0 || manualReason === '' || pauseDestructive}
          >
            {manualRunning ? t.processing : t.markSpamAndBlock}
          </ToneButton>
        </div>
      </form>

      {result ? (
        <div className="result" role="status">
          {t.restoredResult(result.unblocked.length)}
          {result.failed.length > 0 ? ` · ${t.failedResult(result.failed.length)}` : null}
        </div>
      ) : null}
      {result && result.failed.length > 0 ? (
        <ul className="failed-list tone-scrollbar" role="status">
          {result.failed.map((failure) => (
            <li key={failure.handle}>
              <span>@{failure.handle}</span>
              <span>{FAILURE_LABELS[language][failure.code] ?? failure.code}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {blocked === null ? (
        <SkeletonList />
      ) : blocked.length === 0 ? (
        <ToneEmptyState
          illustration="shield"
          title={t.noBlocked}
          className="!border-0 !bg-transparent !py-4 !shadow-none"
          action={
            onOpenFilter ? (
              <ToneButton variant="secondary" size="sm" onClick={onOpenFilter}>
                {language === 'zh' ? '前往过滤与净化' : 'Filter & clean'}
              </ToneButton>
            ) : undefined
          }
        />
      ) : (
        <>
          <ul className="account-list">
            {blocked.map((account) => (
              <li key={account.handle}>
                <div className="account-main">
                  <span className="account-handle">@{account.handle}</span>
                  <span className="account-meta">{formatDate(account.blockedAt, language)}</span>
                </div>
                {account.tweetSnippet ? (
                  <ToneButton
                    variant="ghost"
                    size="xs"
                    className="text-button"
                    aria-expanded={expanded === account.handle}
                    onClick={() => setExpanded(expanded === account.handle ? null : account.handle)}
                  >
                    {t.blockedTweet}
                  </ToneButton>
                ) : null}
                <ToneButton
                  variant="ghost"
                  size="xs"
                  className="text-button"
                  disabled={running}
                  onClick={() => void runUnblock(account.handle)}
                >
                  {t.undo}
                </ToneButton>
                {expanded === account.handle && account.tweetSnippet ? (
                  <blockquote className="account-quote">{account.tweetSnippet}</blockquote>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="action-bar">
            <ToneButton
              variant={isArmed('undoAll') ? 'destructive' : 'secondary'}
              size="sm"
              className="secondary-button"
              loading={running}
              onClick={() => {
                if (!arm('undoAll')) return;
                resetConfirm();
                void runUnblock();
              }}
            >
              {isArmed('undoAll')
                ? language === 'zh'
                  ? '确认全部撤回'
                  : 'Confirm undo all'
                : t.undoAll}
            </ToneButton>
          </div>
        </>
      )}
    </div>
  );
}
