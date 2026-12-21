import type { WhitelistEntry } from '@feedsieve/community-lists';
import { useEffect, useRef, useState } from 'react';
import { ToneButton, ToneEmptyState, ToneInput, ToneTooltip } from '../../../../src/components/ui';
import {
  addAllowlist,
  getAllowlist,
  removeAllowed,
  subscribeAllowlist,
  type AllowlistItem,
} from '../../../../src/lib/community/allowlist';
import { UI_COPY, type UiLanguage } from '../../../../src/lib/platform/i18n';
import { showToast } from '../../../../src/lib/platform/toast';
import {
  allowlistReason,
  AppIcon,
  formatDate,
  normalizeManualInput,
  OfficialLinkIcon,
  SkeletonList,
} from '../shared';

interface AllowlistPageProps {
  language: UiLanguage;
  notify: (message: string | null) => void;
  /** 推荐白名单（快照 whitelist 段）：只读，含维护者背书理由 */
  recommendList: WhitelistEntry[];
  onOpenFollowing?: () => void;
}

/** 白名单：手动添加、移出；底部折叠展示维护者推荐的白名单（平铺在外部卡片内，无嵌套套框）。 */
export default function AllowlistPage({
  language,
  notify,
  recommendList,
  onOpenFollowing,
}: AllowlistPageProps) {
  const t = UI_COPY[language];
  const inputRef = useRef<HTMLInputElement>(null);
  const [allowlist, setAllowlist] = useState<AllowlistItem[] | null>(null);
  const [handleInput, setHandleInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [showRecommended, setShowRecommended] = useState(false);

  useEffect(() => {
    void getAllowlist().then(setAllowlist);
    return subscribeAllowlist(setAllowlist);
  }, []);

  async function add(): Promise<void> {
    const handle = normalizeManualInput(handleInput);
    if (!handle) {
      notify(t.invalidHandle);
      return;
    }
    setAdding(true);
    notify(null);
    try {
      await addAllowlist(handle);
      setHandleInput('');
      notify(t.allowlistAdded(handle));
      await browser.runtime.sendMessage({ type: 'feedsieve:labels-sync' }).catch(() => undefined);
    } finally {
      setAdding(false);
    }
  }

  async function remove(item: AllowlistItem): Promise<void> {
    try {
      await removeAllowed(item.handle);
      await browser.runtime.sendMessage({ type: 'feedsieve:labels-sync' }).catch(() => undefined);
      showToast(
        language === 'zh'
          ? `已移出白名单 @${item.handle}`
          : `Removed @${item.handle} from allowlist`,
        {
          actions: [
            {
              label: t.hotUndo,
              run: () => {
                void addAllowlist(item.handle, undefined, undefined, item.displayName)
                  .then(() =>
                    browser.runtime
                      .sendMessage({ type: 'feedsieve:labels-sync' })
                      .catch(() => undefined),
                  )
                  .catch(() => notify(t.failed));
              },
            },
          ],
        },
      );
    } catch {
      notify(t.openXNotice);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <ToneInput
          ref={inputRef}
          id="allowlist-handle"
          size="sm"
          wrapperClassName="flex-1"
          type="text"
          value={handleInput}
          placeholder={t.allowlistPlaceholder}
          aria-label={t.allowlistAddLabel}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setHandleInput(event.target.value)}
        />
        <ToneButton
          type="submit"
          variant="secondary"
          size="sm"
          className="secondary-button"
          loading={adding}
          disabled={handleInput.trim().length === 0}
        >
          {adding ? t.processing : t.allowlistAdd}
        </ToneButton>
      </form>

      {allowlist === null ? (
        <SkeletonList />
      ) : allowlist.length === 0 ? (
        <ToneEmptyState
          illustration="shield"
          title={t.allowlistEmpty}
          className="!border-0 !bg-transparent !py-4 !shadow-none"
          action={
            <ToneButton variant="secondary" size="sm" onClick={() => inputRef.current?.focus()}>
              {t.allowlistAdd}
            </ToneButton>
          }
          secondaryAction={
            onOpenFollowing ? (
              <ToneButton variant="ghost" size="sm" onClick={onOpenFollowing}>
                {t.syncFollowing}
              </ToneButton>
            ) : undefined
          }
        />
      ) : (
        <ul className="account-list">
          {allowlist.map((item) => {
            const reason = allowlistReason(item, language);
            return (
              <li key={item.handle}>
                <div className="account-main">
                  <span className="account-handle">@{item.handle}</span>
                  {item.displayName ? (
                    <span className="account-name">{item.displayName}</span>
                  ) : null}
                  <span className="account-meta">
                    {formatDate(item.addedAt, language)}
                    {reason ? ` · ${reason}` : ''}
                  </span>
                </div>
                <ToneTooltip content={t.removeAllowlist}>
                  <ToneButton
                    variant="ghost"
                    size="icon-xs"
                    className="icon-button"
                    aria-label={`${t.removeAllowlist}: @${item.handle}`}
                    onClick={() => void remove(item)}
                  >
                    <AppIcon name="x" size={14} />
                  </ToneButton>
                </ToneTooltip>
              </li>
            );
          })}
        </ul>
      )}

      <div className="border-t border-[var(--tone-border)] pt-2">
        <div className="row">
          <button
            type="button"
            className="row-label disclosure tone-focus"
            aria-expanded={showRecommended}
            onClick={() => setShowRecommended((value) => !value)}
          >
            <span>{t.recommendListTitle}</span>
            <span className="row-meta tone-tabular">{recommendList.length}</span>
            <span className={`chevron${showRecommended ? ' is-open' : ''}`} aria-hidden="true">
              <AppIcon name="chevron" size={14} />
            </span>
          </button>
          <OfficialLinkIcon target="whitelist" label={t.siteWhitelist} />
        </div>
        {showRecommended ? (
          recommendList.length > 0 ? (
            <ul className="account-list">
              {recommendList.map((entry) => (
                <li key={entry.handle}>
                  <div className="account-main">
                    <span className="account-handle">{entry.name || `@${entry.handle}`}</span>
                    {entry.name ? <span className="account-name">@{entry.handle}</span> : null}
                    <span className="account-meta account-note">{entry.note}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <ToneEmptyState illustration="inbox" title={t.recommendListEmpty} compact />
          )
        ) : null}
      </div>
    </div>
  );
}
