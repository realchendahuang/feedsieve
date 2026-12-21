import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ToneBadge,
  ToneButton,
  ToneCard,
  ToneEmptyState,
  ToneHelpIcon,
  ToneInput,
  ToneSegmentedControl,
  ToneStatusIcon,
  ToneTooltip,
} from '../../../src/components/ui';
import {
  addCustomKeywordRule,
  getKeywordRuleSettings,
  MAX_CUSTOM_KEYWORD_RULES,
  normalizeKeywordPhrase,
  subscribeKeywordRules,
  type KeywordRuleSettings,
} from '../../../src/lib/detection/keyword-rules';
import { OFFICIAL_MUTE_PACKS } from '../../../src/lib/mute/block-packs';
import { MUTE_COPY } from '../../../src/lib/mute/copy';
import {
  addMuteRule,
  getMuteSettings,
  grantMuteConsent,
  MAX_MUTE_PHRASE_LENGTH,
  MAX_MUTE_RULES,
  mergeNativeMutes,
  mutePhraseKey,
  normalizeMutePhrase,
  removeMuteRule,
  replaceMuteRule,
  setMuteSettings,
  subscribeMuteSettings,
  type MuteRule,
  type MuteSettings,
  type NativeMute,
} from '../../../src/lib/mute/mute-store';
import type { UiLanguage } from '../../../src/lib/platform/i18n';
import { AppIcon, openPopupRoute, openXPage, SkeletonList, useArmedConfirm } from './shared';
import { useListPosition } from './use-list-position';

/**
 * 「静音词」工作台：双分段（我的静音词 / 推荐词包）+ X 原生接口受限时的本地关键词降级闭环。
 *
 * - 当 x.com 原生静音接口可用时，直接读写 X 账号的静音字词（跨设备 / 手机端同步生效），首次写入需确认；
 * - 当新版 X 触发 signer_unavailable 或当前不在 x.com 时，无缝承接到本地关键词过滤（addCustomKeywordRule），
 *   同时提供「打开 X 原生静音设置」与词包「复制词表」能力，绝不把用户卡在死胡同。
 */

interface MuteViewProps {
  language: UiLanguage;
  notify: (message: string | null) => void;
  sendToXPage: (message: {
    type: string;
    keyword?: string;
    ids?: string[];
    force?: boolean;
  }) => Promise<unknown>;
}

interface NativeReply {
  ok?: boolean;
  code?: string;
  data?: NativeMute[] | { mute?: NativeMute | null; list?: NativeMute[] };
}

type LoadState = { status: 'loading' } | { status: 'ok' } | { status: 'error'; code: string };

interface PendingWrite {
  run: () => Promise<void>;
}

const X_MUTED_KEYWORDS_URL = 'https://x.com/settings/muted_keywords';

function flashFeedback(
  timerRef: { current: number | null },
  setter: (id: string | null) => void,
  id: string,
): void {
  setter(id);
  if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  timerRef.current = window.setTimeout(() => {
    timerRef.current = null;
    setter(null);
  }, 1800);
}

const MUTE_WORKBENCH_COPY = {
  zh: {
    tabsLabel: '静音词视图切换',
    packsTab: '推荐词包',
    signerMessage: '新版 X 暂不支持插件直连静音词',
    bridgeHint:
      '本地关键词过滤在浏览器端即时生效，不依赖 X 私有接口；也可复制词表前往 X 原生静音设置粘贴以同步到手机端。',
    openSettings: '打开 X 静音词设置',
    openX: '打开 X',
    addLocally: '添加到本地',
    importCachedLocal: (n: number) => `一键导入到本地过滤 (${n})`,
    importPackLocal: '导入本地',
    importedPackDone: '已导入',
    copyPack: '复制词表',
    copyPackHint: '复制词包全部词条，方便粘贴到 X 原生静音设置',
    copiedPackDone: '已复制',
    copiedPackToast: (n: number) => `已复制 ${n} 个词，可粘贴到 X 静音设置`,
    copyFailed: '复制失败，请手动选取词条',
    browsePacks: '浏览推荐词包',
    manageLocal: '本地关键词',
    localActiveTitle: (n: number) => `本地关键词过滤已生效（${n} 词）`,
    localFallbackEmpty: '可直接添加到本地关键词过滤',
    localAddedSingle: (word: string) => `已加入本地关键词过滤：「${word}」`,
    localAlreadyAdded: '该词已在本地关键词过滤中',
    localBatchAdded: (added: number, skipped: number, limitHit: boolean) => {
      const parts = [`已导入 ${added} 个到本地关键词过滤`];
      if (skipped > 0) parts.push(`跳过 ${skipped} 个重复`);
      if (limitHit) parts.push(`已达 ${MAX_CUSTOM_KEYWORD_RULES} 个上限`);
      return parts.join(' · ');
    },
    localBatchAllExists: '这些词都已在本地关键词过滤中',
    localLimitHit: `本地关键词已达 ${MAX_CUSTOM_KEYWORD_RULES} 个上限`,
    localPackProgress: (added: number, total: number) => `本地 ${added} / ${total}`,
    rollbackFailed: (phrase: string) => `保存失败，且恢复原词「${phrase}」失败，请手动检查`,
    clear: '清空',
    clearSearch: '清空搜索',
  },
  en: {
    tabsLabel: 'Muted words views',
    packsTab: 'Word packs',
    signerMessage: 'Direct muted-words sync is unavailable on the new X',
    bridgeHint:
      'Local keyword filtering works right away in your browser without X private endpoints, or copy any pack into X native muted-word settings for mobile sync.',
    openSettings: 'Open X muted words',
    openX: 'Open X',
    addLocally: 'Add locally',
    importCachedLocal: (n: number) => `Import to local filter (${n})`,
    importPackLocal: 'Add locally',
    importedPackDone: 'Imported',
    copyPack: 'Copy list',
    copyPackHint: 'Copy all words in this pack to paste into X muted-word settings',
    copiedPackDone: 'Copied',
    copiedPackToast: (n: number) => `Copied ${n} words for X muted-word settings`,
    copyFailed: 'Could not copy to clipboard',
    browsePacks: 'Browse word packs',
    manageLocal: 'Local keywords',
    localActiveTitle: (n: number) => `Local keyword filter active (${n})`,
    localFallbackEmpty: 'Add words straight to local keyword filter',
    localAddedSingle: (word: string) => `Added “${word}” to local keyword filter`,
    localAlreadyAdded: 'Already in local keyword filter',
    localBatchAdded: (added: number, skipped: number, limitHit: boolean) => {
      const parts = [`Imported ${added} to local keyword filter`];
      if (skipped > 0) parts.push(`${skipped} skipped`);
      if (limitHit) parts.push(`limit ${MAX_CUSTOM_KEYWORD_RULES} reached`);
      return parts.join(' · ');
    },
    localBatchAllExists: 'All words are already in local keyword filter',
    localLimitHit: `Local keyword limit (${MAX_CUSTOM_KEYWORD_RULES}) reached`,
    localPackProgress: (added: number, total: number) => `Local ${added} / ${total}`,
    rollbackFailed: (phrase: string) =>
      `Save failed and restoring “${phrase}” failed; please re-add it`,
    clear: 'Clear',
    clearSearch: 'Clear search',
  },
} as const;

export default function MuteView({ language, notify, sendToXPage }: MuteViewProps) {
  const t = MUTE_COPY[language];
  const copy = MUTE_WORKBENCH_COPY[language];
  const [settings, setSettings] = useState<MuteSettings | null>(null);
  const settingsRef = useRef<MuteSettings | null>(null);
  const [localRules, setLocalRules] = useState<KeywordRuleSettings | null>(null);
  const localRulesRef = useRef<KeywordRuleSettings | null>(null);
  const [tab, setTab] = useState<'mine' | 'library'>('mine');
  const [phrase, setPhrase] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<LoadState>({ status: 'loading' });
  const [pendingWrite, setPendingWrite] = useState<PendingWrite | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [libraryQuery, setLibraryQuery] = useState('');
  const [mineQuery, setMineQuery] = useState('');
  const [copiedPackId, setCopiedPackId] = useState<string | null>(null);
  const [importedPackId, setImportedPackId] = useState<string | null>(null);
  const { isArmed, arm, reset } = useArmedConfirm();
  const loadedRef = useRef(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const copyFeedbackTimerRef = useRef<number | null>(null);
  const importFeedbackTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyFeedbackTimerRef.current !== null) window.clearTimeout(copyFeedbackTimerRef.current);
      if (importFeedbackTimerRef.current !== null) {
        window.clearTimeout(importFeedbackTimerRef.current);
      }
    },
    [],
  );

  const callTab = useCallback(
    async (message: {
      type: string;
      keyword?: string;
      ids?: string[];
      force?: boolean;
    }): Promise<NativeReply> => {
      try {
        const reply = (await sendToXPage(message)) as NativeReply | undefined | null;
        if (!reply || typeof reply.ok !== 'boolean') return { ok: false, code: 'no_tab' };
        return reply;
      } catch {
        return { ok: false, code: 'no_tab' };
      }
    },
    [sendToXPage],
  );

  const persist = useCallback(async (next: MuteSettings): Promise<void> => {
    settingsRef.current = next;
    setSettings(next);
    await setMuteSettings(next);
  }, []);

  /** 用 X 返回的列表对齐镜像：X 是唯一事实来源。 */
  const refresh = useCallback(
    async (force = false): Promise<void> => {
      setLoadState({ status: 'loading' });
      const reply = await callTab({
        type: 'feedsieve:mute-list',
        ...(force ? { force: true } : {}),
      });
      const list = Array.isArray(reply.data) ? reply.data : null;
      if (!reply.ok || !list) {
        setLoadState({ status: 'error', code: reply.code ?? 'native_unavailable' });
        return;
      }
      const current: MuteSettings = settingsRef.current ?? { consented: false, rules: [] };
      const merged = mergeNativeMutes(current, list);
      await persist(merged.settings);
      setLoadState({ status: 'ok' });
      if (merged.imported > 0) notify(t.nativeImported(merged.imported));
    },
    [callTab, notify, persist, t],
  );

  useEffect(() => {
    let active = true;
    void getMuteSettings().then((value) => {
      if (!active) return;
      settingsRef.current = value;
      setSettings(value);
    });
    void getKeywordRuleSettings()
      .then((value) => {
        if (!active) return;
        localRulesRef.current = value;
        setLocalRules(value);
      })
      .catch(() => undefined);
    const unsubMute = subscribeMuteSettings((value) => {
      if (!active) return;
      settingsRef.current = value;
      setSettings(value);
    });
    const unsubKeywords = subscribeKeywordRules((value) => {
      if (!active) return;
      localRulesRef.current = value;
      setLocalRules(value);
    });
    return () => {
      active = false;
      unsubMute();
      unsubKeywords();
    };
  }, []);

  useEffect(() => {
    if (!settings || loadedRef.current) return;
    loadedRef.current = true;
    void refresh();
    // 只在第一次拿到本地镜像后刷新一次；之后由用户点刷新或操作后更新
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  function errorText(code: string | null): string | null {
    if (!code) return null;
    if (code === 'invalid' || code === 'invalid_keyword' || code === 'invalid_ids')
      return t.invalid;
    if (code === 'daily_limit') return t.dailyLimit;
    if (code === 'no_tab') return t.noTab;
    if (code === 'signer_unavailable') return copy.signerMessage;
    if (code === 'auth_required' || code === 'missing_csrf') return t.authRequired;
    if (code === 'rate_limited') return t.rateLimited;
    if (code === 'consent_required') return t.noTab;
    return t.nativeUnavailable;
  }

  /** 将词条批量或单条导入本地关键词过滤（不依赖 X 私有静音接口，立即可用）。 */
  async function importToLocal(
    phrases: string[],
    busyKey: string,
    packId?: string,
  ): Promise<boolean> {
    if (busy) return false;
    const cleaned = phrases.map((item) => item.trim()).filter(Boolean);
    if (cleaned.length === 0) return false;

    setBusy(busyKey);
    let latest = localRulesRef.current ?? (await getKeywordRuleSettings().catch(() => null));
    const existingKeys = new Set(
      (latest?.customRules ?? []).map((rule) => normalizeKeywordPhrase(rule.phrase)),
    );
    let added = 0;
    let skipped = 0;
    let limitHit = false;

    try {
      for (const candidate of cleaned) {
        const key = normalizeKeywordPhrase(candidate);
        if (!key || existingKeys.has(key)) {
          skipped += 1;
          continue;
        }
        try {
          const before = latest?.customRules.length ?? 0;
          const next = await addCustomKeywordRule(candidate);
          latest = next;
          if (next.customRules.length > before) {
            added += 1;
            existingKeys.add(key);
          } else {
            skipped += 1;
          }
        } catch (error) {
          const code = error instanceof Error ? error.message : '';
          if (code === 'keyword_rule_limit') {
            limitHit = true;
            break;
          }
          skipped += 1;
        }
      }
      if (latest) {
        localRulesRef.current = latest;
        setLocalRules(latest);
      }
      if (cleaned.length === 1) {
        if (added > 0) {
          notify(copy.localAddedSingle(cleaned[0]!));
          return true;
        }
        notify(limitHit ? copy.localLimitHit : copy.localAlreadyAdded);
        return false;
      }
      if (added > 0) {
        if (packId) flashFeedback(importFeedbackTimerRef, setImportedPackId, packId);
        notify(copy.localBatchAdded(added, skipped, limitHit));
        return true;
      }
      notify(limitHit ? copy.localLimitHit : copy.localBatchAllExists);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function copyPackWords(packId: string, words: readonly string[]): Promise<void> {
    try {
      await navigator.clipboard.writeText(words.join('\n'));
      flashFeedback(copyFeedbackTimerRef, setCopiedPackId, packId);
      notify(copy.copiedPackToast(words.length));
    } catch {
      notify(copy.copyFailed);
    }
  }

  /** 真正写入 X：调用官方静音词 create 接口，成功后更新镜像。 */
  async function createWord(
    value: string,
    busyKey: string,
    onSuccess?: () => void,
  ): Promise<boolean> {
    const normalized = normalizeMutePhrase(value);
    if (!normalized) return false;
    const current = settingsRef.current;
    if (!current) return false;
    const key = mutePhraseKey(normalized);
    if (current.rules.some((rule) => mutePhraseKey(rule.phrase) === key)) {
      notify(t.duplicate);
      return false;
    }
    if (current.rules.length >= MAX_MUTE_RULES) {
      notify(t.limit);
      return false;
    }
    setBusy(busyKey);
    const reply = await callTab({ type: 'feedsieve:mute-create', keyword: normalized });
    setBusy(null);
    if (!reply.ok || !reply.data || Array.isArray(reply.data)) {
      if (reply.code === 'consent_required') {
        setPendingWrite({
          run: async () => void (await createWord(normalized, busyKey, onSuccess)),
        });
        return false;
      }
      if (reply.code === 'signer_unavailable') {
        setLoadState({ status: 'error', code: 'signer_unavailable' });
      }
      notify(errorText(reply.code ?? 'native_unavailable'));
      return false;
    }
    const mute = reply.data.mute ?? null;
    if (!mute) {
      notify(t.writeFailed);
      void refresh(true);
      return false;
    }
    const next = addMuteRule(current, mute);
    if (!next.ok) {
      notify(next.code === 'duplicate' ? t.duplicate : t.limit);
      return false;
    }
    await persist(next.settings);
    onSuccess?.();
    notify(t.added);
    return true;
  }

  async function confirmConsent(): Promise<void> {
    const current = settingsRef.current;
    if (!current) return;
    await persist(grantMuteConsent(current));
    const pending = pendingWrite;
    setPendingWrite(null);
    if (pending) await pending.run();
  }

  async function addPhrase(value: string, mode: 'form' | 'library'): Promise<boolean> {
    if (busy) return false;
    const normalized = normalizeMutePhrase(value);
    if (!normalized) {
      notify(t.invalid);
      return false;
    }
    // 当新版 X 不支持直连静音词时，自动承接到本地关键词过滤（即时生效，不伪造 X 镜像）
    if (loadState.status === 'error') {
      if (loadState.code === 'signer_unavailable') {
        const imported = await importToLocal(
          [normalized],
          mode === 'form' ? 'local:form' : `local:${value}`,
        );
        if (imported && mode === 'form') setPhrase('');
        return imported;
      }
      notify(loadState.code === 'no_tab' ? t.noTab : t.loadFailed);
      return false;
    }
    const current = settingsRef.current;
    if (!current) return false;
    const key = mutePhraseKey(normalized);
    if (current.rules.some((rule) => mutePhraseKey(rule.phrase) === key)) {
      notify(t.duplicate);
      return false;
    }
    if (current.rules.length >= MAX_MUTE_RULES) {
      notify(t.limit);
      return false;
    }
    const busyKey = mode === 'form' ? 'add:form' : `add:${value}`;
    const onSuccess = mode === 'form' ? () => setPhrase('') : undefined;
    if (!current.consented) {
      setPendingWrite({
        run: async () => {
          await createWord(normalized, busyKey, onSuccess);
        },
      });
      return false;
    }
    return createWord(normalized, busyKey, onSuccess);
  }

  function beginEdit(rule: MuteRule): void {
    if (busy) return;
    setEditingId(rule.id);
    setEditingValue(rule.phrase);
  }

  function cancelEdit(): void {
    setEditingId(null);
    setEditingValue('');
  }

  async function saveEdit(rule: MuteRule): Promise<void> {
    if (busy) return;
    const normalized = normalizeMutePhrase(editingValue);
    if (!normalized) {
      notify(t.invalid);
      return;
    }
    const nextKey = mutePhraseKey(normalized);
    if (nextKey === mutePhraseKey(rule.phrase)) {
      cancelEdit();
      return;
    }
    if (loadState.status === 'error') {
      notify(
        loadState.code === 'no_tab'
          ? t.noTab
          : loadState.code === 'signer_unavailable'
            ? copy.signerMessage
            : t.loadFailed,
      );
      return;
    }
    const current = settingsRef.current;
    if (
      current?.rules.some(
        (candidate) => candidate.id !== rule.id && mutePhraseKey(candidate.phrase) === nextKey,
      )
    ) {
      notify(t.duplicate);
      return;
    }
    if (current && !current.consented) {
      setPendingWrite({ run: async () => await performEdit(rule, normalized) });
      return;
    }
    await performEdit(rule, normalized);
  }

  async function performEdit(rule: MuteRule, normalized: string): Promise<void> {
    setBusy(`save:${rule.id}`);
    const removed = await callTab({ type: 'feedsieve:mute-destroy', ids: [rule.nativeId] });
    if (!removed.ok) {
      setBusy(null);
      if (removed.code === 'signer_unavailable') {
        setLoadState({ status: 'error', code: 'signer_unavailable' });
      }
      notify(errorText(removed.code ?? 'native_unavailable'));
      return;
    }
    const created = await callTab({ type: 'feedsieve:mute-create', keyword: normalized });
    const mute =
      created.ok && created.data && !Array.isArray(created.data)
        ? (created.data.mute ?? null)
        : null;
    if (!mute) {
      const rollback = await callTab({ type: 'feedsieve:mute-create', keyword: rule.phrase });
      setBusy(null);
      if (!rollback.ok) {
        notify(copy.rollbackFailed(rule.phrase));
      } else {
        notify(created.code ? errorText(created.code) : t.writeFailed);
      }
      void refresh(true);
      return;
    }
    const current = settingsRef.current;
    if (current) await persist(replaceMuteRule(current, rule.id, mute));
    setBusy(null);
    cancelEdit();
    notify(t.saved);
  }

  async function deleteRule(rule: MuteRule): Promise<void> {
    if (busy || rule.id === editingId) return;
    if (!arm(rule.id)) return;
    reset();
    setBusy(`del:${rule.id}`);
    const reply = await callTab({ type: 'feedsieve:mute-destroy', ids: [rule.nativeId] });
    if (!reply.ok) {
      setBusy(null);
      if (reply.code === 'signer_unavailable') {
        setLoadState({ status: 'error', code: 'signer_unavailable' });
      }
      notify(errorText(reply.code ?? 'native_unavailable'));
      return;
    }
    const current = settingsRef.current;
    if (current) await persist(removeMuteRule(current, rule.id));
    setBusy(null);
    notify(t.cleared);
  }

  const rules = useMemo(() => settings?.rules ?? [], [settings]);
  const mineQueryKey = mutePhraseKey(mineQuery);
  const visibleRules = useMemo(
    () =>
      !mineQueryKey
        ? rules
        : rules.filter((rule) => mutePhraseKey(rule.phrase).includes(mineQueryKey)),
    [rules, mineQueryKey],
  );

  const localCustomRules = useMemo(() => localRules?.customRules ?? [], [localRules]);
  const localKeywordKeys = useMemo(
    () => new Set(localCustomRules.map((rule) => normalizeKeywordPhrase(rule.phrase))),
    [localCustomRules],
  );

  const libraryWords = useMemo(() => OFFICIAL_MUTE_PACKS.flatMap((entry) => entry.words), []);
  const addedKeys = useMemo(
    () => new Set(rules.map((rule) => mutePhraseKey(rule.phrase))),
    [rules],
  );
  const isNativeRestricted = loadState.status === 'error';
  const isSignerUnavailable =
    loadState.status === 'error' && loadState.code === 'signer_unavailable';
  const isNoTab = loadState.status === 'error' && loadState.code === 'no_tab';

  const addedTotal = useMemo(
    () =>
      isSignerUnavailable
        ? libraryWords.filter((word) => localKeywordKeys.has(normalizeKeywordPhrase(word))).length
        : libraryWords.filter((word) => addedKeys.has(mutePhraseKey(word))).length,
    [isSignerUnavailable, libraryWords, localKeywordKeys, addedKeys],
  );

  const importableCachedRules = useMemo(
    () =>
      rules
        .map((rule) => rule.phrase)
        .filter((item) => !localKeywordKeys.has(normalizeKeywordPhrase(item))),
    [rules, localKeywordKeys],
  );

  const filteredPacks = useMemo(() => {
    const query = mutePhraseKey(libraryQuery);
    if (!query) return OFFICIAL_MUTE_PACKS;
    return OFFICIAL_MUTE_PACKS.map((entry) => ({
      ...entry,
      words: entry.words.filter((word) => mutePhraseKey(word).includes(query)),
    })).filter((entry) => entry.words.length > 0);
  }, [libraryQuery]);

  // 切走再回来保持列表滚动位置（我的静音词 / 推荐词包各自记忆）
  useListPosition({
    storageKey: tab === 'library' ? 'muteLibraryPositionV1' : 'muteMinePositionV1',
    pageKey: tab,
    rootRef,
    ready:
      settings !== null && (tab === 'library' ? filteredPacks.length > 0 : visibleRules.length > 0),
  });

  async function handleBridgeImport(): Promise<void> {
    if (importableCachedRules.length > 0) {
      await importToLocal(importableCachedRules, 'local:cached');
      return;
    }
    const typed = normalizeMutePhrase(phrase);
    if (typed) {
      const ok = await importToLocal([typed], 'local:form');
      if (ok) setPhrase('');
      return;
    }
    if (tab !== 'library') {
      setTab('library');
      return;
    }
    openPopupRoute('?view=keywords');
  }

  // 非 X 页面下「推荐词包」可直接复制与导入本地，不挂报错横幅；「我的静音词」仅展示轻提示条
  const showBridgeBar = isNativeRestricted && !(isNoTab && tab === 'library');
  // 只有未受限或新版 X 自动落本地（signer_unavailable）时展示输入表单，避免非 X 页保留必败表单
  const showMineAddForm = !isNativeRestricted || isSignerUnavailable;

  const bridgeCard = showBridgeBar ? (
    isNoTab ? (
      <div
        role="status"
        className="mute-bridge mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--tone-border)] pb-2 text-[13px] text-[var(--tone-ink-secondary)]"
      >
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <ToneStatusIcon tone="warning" size="sm" className="shrink-0" />
          <span className="truncate text-[var(--tone-ink)]">{t.noTab}</span>
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <ToneButton variant="secondary" size="xs" onClick={() => void openXPage('/home')}>
            {copy.openX}
          </ToneButton>
          {importableCachedRules.length > 0 ? (
            <ToneButton
              variant="ghost"
              size="xs"
              loading={busy === 'local:cached'}
              disabled={busy !== null}
              onClick={() => void importToLocal(importableCachedRules, 'local:cached')}
            >
              {copy.importCachedLocal(importableCachedRules.length)}
            </ToneButton>
          ) : (
            <ToneButton variant="ghost" size="xs" onClick={() => openPopupRoute('?view=keywords')}>
              {copy.manageLocal}
            </ToneButton>
          )}
        </div>
      </div>
    ) : (
      <ToneCard
        radius="md"
        role="status"
        className="alert mute-bridge mb-2.5 flex flex-col gap-2 bg-[var(--tone-bg-subtle)] p-2.5 text-[var(--tone-ink)]"
      >
        <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--tone-ink)]">
          <ToneStatusIcon tone="warning" size="sm" className="shrink-0" />
          <span className="inline-flex min-w-0 items-center gap-1 leading-snug">
            <span>{isSignerUnavailable ? copy.signerMessage : t.loadFailed}</span>
            <ToneHelpIcon text={copy.bridgeHint} />
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {isSignerUnavailable ? (
            <>
              {importableCachedRules.length > 0 ? (
                <ToneButton
                  variant="primary"
                  size="xs"
                  loading={busy === 'local:cached'}
                  disabled={busy !== null}
                  onClick={() => void handleBridgeImport()}
                >
                  {copy.importCachedLocal(importableCachedRules.length)}
                </ToneButton>
              ) : null}
              <ToneButton
                variant={importableCachedRules.length > 0 ? 'secondary' : 'primary'}
                size="xs"
                render={<a href={X_MUTED_KEYWORDS_URL} target="_blank" rel="noreferrer noopener" />}
              >
                {copy.openSettings}
              </ToneButton>
              {importableCachedRules.length === 0 ? (
                <ToneButton
                  variant="ghost"
                  size="xs"
                  onClick={() => openPopupRoute('?view=keywords')}
                >
                  {copy.manageLocal}
                </ToneButton>
              ) : null}
            </>
          ) : (
            <>
              <ToneButton variant="secondary" size="xs" onClick={() => void refresh(true)}>
                {t.retry}
              </ToneButton>
              {importableCachedRules.length > 0 ? (
                <ToneButton
                  variant="ghost"
                  size="xs"
                  loading={busy === 'local:cached'}
                  disabled={busy !== null}
                  onClick={() => void importToLocal(importableCachedRules, 'local:cached')}
                >
                  {copy.importCachedLocal(importableCachedRules.length)}
                </ToneButton>
              ) : (
                <ToneButton
                  variant="ghost"
                  size="xs"
                  onClick={() => openPopupRoute('?view=keywords')}
                >
                  {copy.manageLocal}
                </ToneButton>
              )}
            </>
          )}
        </div>
      </ToneCard>
    )
  ) : null;

  const consentPanel = pendingWrite ? (
    <ToneCard
      radius="md"
      className="mute-consent flex flex-col gap-2 bg-[var(--tone-bg-subtle)] p-2.5"
      role="group"
      aria-label={t.consentTitle}
    >
      <div className="flex items-center gap-1.5">
        <strong className="text-[13px] font-medium text-[var(--tone-ink)]">{t.consentTitle}</strong>
        <ToneHelpIcon text={t.consentBody} />
      </div>
      <div className="mute-consent-actions flex items-center gap-2">
        <ToneButton variant="primary" size="xs" onClick={() => void confirmConsent()}>
          {t.consentOk}
        </ToneButton>
        <ToneButton variant="ghost" size="xs" onClick={() => setPendingWrite(null)}>
          {t.consentCancel}
        </ToneButton>
      </div>
    </ToneCard>
  ) : null;

  if (!settings) {
    return (
      <div className="view mute-view" ref={rootRef}>
        <SkeletonList />
      </div>
    );
  }

  const workbenchTabs = [
    { value: 'mine' as const, label: t.title, count: rules.length },
    { value: 'library' as const, label: copy.packsTab, count: libraryWords.length },
  ];

  return (
    <div className="view mute-view" ref={rootRef}>
      <div className="view-toolbar">
        <ToneSegmentedControl
          items={workbenchTabs}
          value={tab}
          onChange={setTab}
          size="sm"
          ariaLabel={copy.tabsLabel}
          className="segmented"
        />
        <ToneHelpIcon text={tab === 'mine' ? t.mineHint : t.libraryHint} />
        <ToneTooltip content={t.refresh}>
          <ToneButton
            variant="ghost"
            size="icon-xs"
            className={`icon-button toolbar-end${loadState.status === 'loading' ? ' is-spinning' : ''}`}
            aria-label={t.refresh}
            disabled={busy !== null || loadState.status === 'loading'}
            onClick={() => void refresh(true)}
          >
            <AppIcon name="refresh" size={15} />
          </ToneButton>
        </ToneTooltip>
      </div>

      {bridgeCard}
      {consentPanel}

      {tab === 'library' ? (
        <section className="block" aria-label={copy.packsTab}>
          <div className="mute-library-bar">
            <ToneInput
              size="sm"
              wrapperClassName="flex-1"
              leadingIcon={<AppIcon name="search" size={14} />}
              value={libraryQuery}
              clearable
              clearLabel={copy.clear}
              onClear={() => setLibraryQuery('')}
              placeholder={t.librarySearch}
              aria-label={t.librarySearch}
              onChange={(event) => setLibraryQuery(event.target.value)}
            />
            <ToneBadge tone="neutral" className="mute-library-count tone-tabular">
              {isSignerUnavailable
                ? copy.localPackProgress(addedTotal, libraryWords.length)
                : t.packProgress(addedTotal, libraryWords.length)}
            </ToneBadge>
          </div>
          {filteredPacks.length === 0 ? (
            <ToneEmptyState
              illustration="search"
              title={t.libraryNoMatch}
              action={
                libraryQuery ? (
                  <ToneButton variant="secondary" size="xs" onClick={() => setLibraryQuery('')}>
                    {copy.clearSearch}
                  </ToneButton>
                ) : undefined
              }
            />
          ) : (
            filteredPacks.map((entry) => {
              const packCopied = copiedPackId === entry.id;
              const packImported = importedPackId === entry.id;
              const importingPack = busy === `pack:${entry.id}`;
              return (
                <section className="mute-pack" key={entry.id}>
                  <div className="mute-pack-head flex-wrap">
                    <strong className="font-medium">{entry.name[language]}</strong>
                    <ToneHelpIcon text={entry.description[language]} />
                    <ToneBadge tone="neutral" className="tone-tabular">
                      {entry.words.length}
                    </ToneBadge>
                    <span className="toolbar-end inline-flex items-center gap-1">
                      <ToneTooltip content={copy.copyPackHint}>
                        <ToneButton
                          variant="ghost"
                          size="xs"
                          disabled={busy !== null}
                          onClick={() => void copyPackWords(entry.id, entry.words)}
                        >
                          <AppIcon name={packCopied ? 'check' : 'copy'} size={12} />
                          <span>{packCopied ? copy.copiedPackDone : copy.copyPack}</span>
                        </ToneButton>
                      </ToneTooltip>
                      <ToneButton
                        variant={isNativeRestricted ? 'secondary' : 'ghost'}
                        size="xs"
                        loading={importingPack}
                        disabled={busy !== null}
                        onClick={() =>
                          void importToLocal(entry.words, `pack:${entry.id}`, entry.id)
                        }
                      >
                        <AppIcon name={packImported ? 'check' : 'plus'} size={12} />
                        <span>{packImported ? copy.importedPackDone : copy.importPackLocal}</span>
                      </ToneButton>
                    </span>
                  </div>
                  <div className="mute-chips">
                    {entry.words.map((word) => {
                      const added = isSignerUnavailable
                        ? localKeywordKeys.has(normalizeKeywordPhrase(word))
                        : addedKeys.has(mutePhraseKey(word));
                      const addingThis = busy === `add:${word}` || busy === `local:${word}`;
                      return (
                        <ToneTooltip key={word} content={word}>
                          <ToneButton
                            variant={added ? 'ghost' : 'secondary'}
                            size="xs"
                            pill
                            loading={addingThis}
                            className={`mute-chip${added ? ' is-added' : ''}`}
                            disabled={added || busy !== null}
                            aria-label={`${added ? t.libraryAdded : t.addFromLibrary}: ${word}`}
                            onClick={() => void addPhrase(word, 'library')}
                          >
                            <AppIcon name={added ? 'check' : 'plus'} size={12} />
                            <span>{word}</span>
                          </ToneButton>
                        </ToneTooltip>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </section>
      ) : (
        <section className="block" aria-label={t.title}>
          {showMineAddForm ? (
            <form
              className="inline-form mute-add-form"
              onSubmit={(event) => {
                event.preventDefault();
                void addPhrase(phrase, 'form');
              }}
            >
              <ToneInput
                size="sm"
                wrapperClassName="flex-1"
                value={phrase}
                maxLength={MAX_MUTE_PHRASE_LENGTH}
                clearable
                clearLabel={copy.clear}
                onClear={() => setPhrase('')}
                disabled={busy !== null}
                placeholder={t.addPlaceholder}
                aria-label={t.addPlaceholder}
                onChange={(event) => setPhrase(event.target.value)}
              />
              <ToneButton
                type="submit"
                variant={isSignerUnavailable ? 'primary' : 'secondary'}
                size="sm"
                className={isSignerUnavailable ? undefined : 'secondary-button'}
                loading={busy === 'add:form' || busy === 'local:form'}
                disabled={busy !== null || !phrase.trim()}
              >
                {isSignerUnavailable ? copy.addLocally : t.add}
              </ToneButton>
            </form>
          ) : null}

          {rules.length > 5 || mineQueryKey ? (
            <div className="mute-search-field">
              <ToneInput
                size="sm"
                wrapperClassName="flex-1"
                leadingIcon={<AppIcon name="search" size={14} />}
                clearable
                clearLabel={copy.clear}
                onClear={() => setMineQuery('')}
                value={mineQuery}
                placeholder={t.searchMine}
                aria-label={t.searchMine}
                onChange={(event) => setMineQuery(event.target.value)}
              />
            </div>
          ) : null}

          {loadState.status === 'loading' && rules.length === 0 ? (
            <SkeletonList />
          ) : rules.length === 0 ? (
            isNativeRestricted ? (
              <ToneEmptyState
                illustration={isNoTab ? 'offline' : localCustomRules.length > 0 ? 'shield' : 'mute'}
                className="is-clean"
                title={
                  localCustomRules.length > 0
                    ? copy.localActiveTitle(localCustomRules.length)
                    : isSignerUnavailable
                      ? copy.localFallbackEmpty
                      : t.empty
                }
                action={
                  <ToneButton variant="secondary" size="xs" onClick={() => setTab('library')}>
                    {copy.browsePacks}
                  </ToneButton>
                }
                secondaryAction={
                  importableCachedRules.length > 0 ? (
                    <ToneButton
                      variant="ghost"
                      size="xs"
                      onClick={() => openPopupRoute('?view=keywords')}
                    >
                      {copy.manageLocal}
                    </ToneButton>
                  ) : undefined
                }
              />
            ) : (
              <ToneEmptyState
                illustration="mute"
                className="is-clean"
                title={t.empty}
                hint={t.emptyHint}
                action={
                  <ToneButton variant="secondary" size="xs" onClick={() => setTab('library')}>
                    {copy.browsePacks}
                  </ToneButton>
                }
              />
            )
          ) : visibleRules.length === 0 ? (
            <ToneEmptyState
              illustration="search"
              title={t.libraryNoMatch}
              action={
                <ToneButton variant="secondary" size="xs" onClick={() => setMineQuery('')}>
                  {copy.clearSearch}
                </ToneButton>
              }
            />
          ) : (
            <ul className="mute-list" aria-label={t.count(rules.length)}>
              {visibleRules.map((rule) => {
                const deleting = busy === `del:${rule.id}`;
                const saving = busy === `save:${rule.id}`;
                const editing = editingId === rule.id;
                const syncedLocally = localKeywordKeys.has(normalizeKeywordPhrase(rule.phrase));
                return (
                  <li key={rule.id} className={`mute-item${editing ? ' is-editing' : ''}`}>
                    {editing ? (
                      <>
                        <ToneInput
                          size="sm"
                          wrapperClassName="flex-1"
                          className="mute-edit-input"
                          value={editingValue}
                          maxLength={MAX_MUTE_PHRASE_LENGTH}
                          disabled={busy !== null}
                          aria-label={`${t.edit}: ${rule.phrase}`}
                          autoFocus
                          onChange={(event) => setEditingValue(event.target.value)}
                          onEnter={() => void saveEdit(rule)}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') cancelEdit();
                          }}
                        />
                        <div className="mute-actions">
                          <ToneTooltip content={t.editHint}>
                            <ToneButton
                              variant="ghost"
                              size="xs"
                              className="text-button"
                              loading={saving}
                              disabled={busy !== null || !editingValue.trim()}
                              onClick={() => void saveEdit(rule)}
                            >
                              {t.save}
                            </ToneButton>
                          </ToneTooltip>
                          <ToneButton
                            variant="ghost"
                            size="xs"
                            className="text-button"
                            disabled={busy !== null}
                            onClick={cancelEdit}
                          >
                            {t.cancel}
                          </ToneButton>
                        </div>
                      </>
                    ) : (
                      <>
                        <ToneTooltip content={rule.phrase}>
                          <span className="mute-phrase" tabIndex={0}>
                            {rule.phrase}
                          </span>
                        </ToneTooltip>
                        {isNativeRestricted && syncedLocally ? (
                          <ToneBadge tone="success" size="sm" icon={null}>
                            {copy.manageLocal}
                          </ToneBadge>
                        ) : null}
                        <div className="mute-actions">
                          <ToneButton
                            variant="ghost"
                            size="xs"
                            className="text-button"
                            disabled={busy !== null}
                            onClick={() => beginEdit(rule)}
                          >
                            {t.edit}
                          </ToneButton>
                          <ToneButton
                            variant={isArmed(rule.id) ? 'destructive' : 'ghost'}
                            size="xs"
                            className={`text-button${isArmed(rule.id) ? ' is-danger' : ''}`}
                            loading={deleting}
                            disabled={busy !== null}
                            onClick={() => void deleteRule(rule)}
                          >
                            {isArmed(rule.id) ? t.confirmRemove : t.remove}
                          </ToneButton>
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {rules.length >= MAX_MUTE_RULES ? <ToneBadge tone="warning">{t.limit}</ToneBadge> : null}
        </section>
      )}
    </div>
  );
}
