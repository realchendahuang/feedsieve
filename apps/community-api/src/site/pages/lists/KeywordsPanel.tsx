import { ChevronDown, ChevronUp, Plus, Search } from 'lucide-react';
import { Fragment, useDeferredValue, useMemo, useRef, useState } from 'react';
import { ToneBadge } from '../../components/ui/badge';
import { ToneButton } from '../../components/ui/button';
import { ToneCard } from '../../components/ui/card';
import { ToneCopyButton } from '../../components/ui/copy-button';
import { ToneEmptyState } from '../../components/ui/empty-state';
import { ToneInput } from '../../components/ui/input';
import { toast } from '../../components/ui/toast';
import type { KeywordPublicData } from '../../data.functions';
import { useSearchShortcut } from '../../lib/use-search-shortcut';
import { cn } from '../../lib/utils';

const INITIAL_VISIBLE_PHRASES = 24;
const MAX_WEB_PHRASES = 10;
const MAX_PHRASE_LEN = 80;

/**
 * 解析并去重匿名贡献输入（逗号/中文逗号/换行分隔）：导出供单测断言。
 */
export function parseContributePhrases(raw: string): {
  phrases: string[];
  tooLong: string[];
  duplicateCount: number;
} {
  const parts = raw
    .split(/[,，\n]/)
    .map((word) => word.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const phrases: string[] = [];
  const tooLong: string[] = [];
  let duplicateCount = 0;

  for (const part of parts) {
    const key = part.normalize('NFKC').toLocaleLowerCase();
    if (seen.has(key)) {
      duplicateCount++;
      continue;
    }
    seen.add(key);
    phrases.push(part);
    if (part.length > MAX_PHRASE_LEN) {
      tooLong.push(part);
    }
  }
  return { phrases, tooLong, duplicateCount };
}

/**
 * 词库公示面板（Router-free）：
 * 顶部克制工具栏（搜索 + 匿名贡献）+ 分包暖沙词条区（大包默认折叠至前 24 条，搜索时全量命中并高亮）。
 * 提交走同源 POST /v1/keyword-contributions（IP 哈希限流在服务端不变）。
 */
export function KeywordsPanel({
  data,
  initialQuery = '',
  onQueryChange,
}: {
  data: KeywordPublicData;
  initialQuery?: string;
  onQueryChange?: (query: string) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [contribute, setContribute] = useState('');
  const [busy, setBusy] = useState(false);
  const [expandedPacks, setExpandedPacks] = useState<Record<string, boolean>>({});
  const deferredQuery = useDeferredValue(query);
  const searchRef = useRef<HTMLInputElement>(null);

  useSearchShortcut(searchRef);

  const handleQueryChange = (next: string) => {
    setQuery(next);
    onQueryChange?.(next);
  };

  const trimmedQuery = deferredQuery.trim();
  const isSearching = trimmedQuery.length > 0;

  const packs = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    const sorted = data.packs.toSorted((a, b) => b.rules.length - a.rules.length);
    if (!q) return sorted;
    return sorted
      .map((pack) => ({
        ...pack,
        rules: pack.rules.filter((r) => r.phrase.toLowerCase().includes(q)),
      }))
      .filter((pack) => pack.rules.length > 0);
  }, [data.packs, trimmedQuery]);

  const matchedTotal = packs.reduce((n, p) => n + p.rules.length, 0);
  const parsedContribute = useMemo(() => parseContributePhrases(contribute), [contribute]);
  const phraseCount = parsedContribute.phrases.length;
  const isBatchTooLarge = phraseCount > MAX_WEB_PHRASES;
  const hasTooLong = parsedContribute.tooLong.length > 0;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (phraseCount === 0) return;
    if (isBatchTooLarge) {
      toast.warning(ERROR_TEXT.batch_too_large);
      return;
    }
    if (hasTooLong) {
      toast.warning(ERROR_TEXT.invalid_phrase_length);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/v1/keyword-contributions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phrases: parsedContribute.phrases }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        results?: Array<{ status: string }>;
      };
      if (!res.ok) throw new Error(body.error ?? 'network');
      const results = body.results ?? [];
      const recorded = results.filter((r) => r.status === 'recorded').length;
      const duplicates = results.filter((r) => r.status === 'duplicate').length;
      const rejected = results.filter((r) => r.status === 'rejected').length;

      if (recorded > 0 && duplicates > 0) {
        toast.success(`已提交 ${recorded} 条（${duplicates} 条已存在），审阅通过后进入词库`);
        setContribute('');
      } else if (recorded > 0) {
        toast.success(`已提交 ${recorded} 条，审阅通过后进入词库`);
        setContribute('');
      } else if (duplicates > 0) {
        toast.info(`${duplicates} 条词条已提交过，等待审阅`);
        setContribute('');
      } else if (rejected > 0) {
        toast.warning(ERROR_TEXT.invalid_phrase_length);
      } else {
        toast.info('没有可提交的内容');
      }
    } catch (error) {
      toast.error(errorText(error instanceof Error ? error.message : 'network'));
    } finally {
      setBusy(false);
    }
  };

  const togglePack = (packId: string) => {
    setExpandedPacks((prev) => ({ ...prev, [packId]: !prev[packId] }));
  };

  return (
    <div>
      <ToneCard variant="subtle" className="mb-6 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
          <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="whitespace-nowrap">
              词库{' '}
              <span className="font-mono text-[length:var(--tone-text-xs)] text-[var(--tone-ink)]">
                {data.pack_version}
              </span>
            </span>
            <span aria-hidden="true" className="text-[var(--tone-border-strong)]">
              ·
            </span>
            <span className="tone-tabular whitespace-nowrap">{data.total_rules} 条</span>
            {data.signed && (
              <ToneBadge tone="success" size="sm">
                已签名
              </ToneBadge>
            )}
            {isSearching && (
              <>
                <span aria-hidden="true" className="text-[var(--tone-border-strong)]">
                  ·
                </span>
                <span className="tone-tabular whitespace-nowrap text-[var(--tone-ink)]">
                  匹配 {matchedTotal} 条
                </span>
              </>
            )}
          </div>
          <span className="tone-tabular text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
            {packs.length} 个词包
          </span>
        </div>

        <div className="grid gap-2.5 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
          <ToneInput
            ref={searchRef}
            type="search"
            size="md"
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.preventDefault();
                handleQueryChange('');
              }
            }}
            clearable
            onClear={() => handleQueryChange('')}
            leadingIcon={
              <Search
                className="size-3.5"
                strokeWidth={1.5}
                absoluteStrokeWidth
                aria-hidden="true"
              />
            }
            placeholder="搜词（按 / 聚焦）"
            aria-label="搜索词库规则"
          />
          <form onSubmit={submit} className="flex flex-col gap-1.5" noValidate>
            <div className="flex gap-2">
              <ToneInput
                type="text"
                size="md"
                value={contribute}
                onChange={(e) => setContribute(e.target.value)}
                clearable
                onClear={() => setContribute('')}
                error={isBatchTooLarge || hasTooLong}
                leadingIcon={
                  <Plus
                    className="size-3.5"
                    strokeWidth={1.5}
                    absoluteStrokeWidth
                    aria-hidden="true"
                  />
                }
                placeholder="想加入词库的词，逗号分隔（单次最多 10 条）"
                aria-label="想加入词库的词"
                maxLength={400}
                autoComplete="off"
                wrapperClassName="min-w-0 flex-1"
              />
              <ToneButton
                type="submit"
                variant="primary"
                size="md"
                loading={busy}
                disabled={phraseCount === 0 || isBatchTooLarge || hasTooLong}
              >
                提交
              </ToneButton>
            </div>
            {phraseCount > 0 && (
              <div
                className={cn(
                  'tone-tabular flex flex-wrap items-center gap-x-2 text-[length:var(--tone-text-xs)]',
                  isBatchTooLarge || hasTooLong
                    ? 'text-[var(--tone-warning-ink)]'
                    : 'text-[var(--tone-ink-muted)]',
                )}
              >
                <span>
                  待提交 {phraseCount} / {MAX_WEB_PHRASES} 条
                  {parsedContribute.duplicateCount > 0
                    ? `（已自动合并 ${parsedContribute.duplicateCount} 条重复）`
                    : ''}
                </span>
                {isBatchTooLarge && <span>· {ERROR_TEXT.batch_too_large}</span>}
                {hasTooLong && <span>· 单条需 ≤ {MAX_PHRASE_LEN} 字</span>}
              </div>
            )}
          </form>
        </div>
      </ToneCard>

      {packs.length === 0 ? (
        <ToneCard>
          <ToneEmptyState
            variant={isSearching ? 'search' : 'list'}
            compact
            title={isSearching ? `没有匹配「${query.trim()}」的词条` : '暂无公开词库词包'}
            description={
              isSearching
                ? '可清空搜索，或一键将该词条填入上方贡献框提交审核。'
                : '可在上方匿名提交规则词条，或先查看社区黑名单公示。'
            }
            action={
              isSearching ? (
                <ToneButton variant="secondary" size="sm" onClick={() => handleQueryChange('')}>
                  清空搜索
                </ToneButton>
              ) : (
                <ToneButton variant="secondary" size="sm" render={<a href="/lists/blacklist" />}>
                  查看黑名单
                </ToneButton>
              )
            }
            secondaryAction={
              isSearching ? (
                <ToneButton
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const phrase = query.trim();
                    setContribute((prev) => (prev.trim() ? `${prev.trim()}, ${phrase}` : phrase));
                    handleQueryChange('');
                  }}
                >
                  填入贡献框
                </ToneButton>
              ) : undefined
            }
          />
        </ToneCard>
      ) : (
        <div className="space-y-4">
          {packs.map((pack) => {
            const canCollapse = !isSearching && pack.rules.length > INITIAL_VISIBLE_PHRASES;
            const isExpanded = !canCollapse || Boolean(expandedPacks[pack.id]);
            const visibleRules = isExpanded
              ? pack.rules
              : pack.rules.slice(0, INITIAL_VISIBLE_PHRASES);
            const remaining = pack.rules.length - visibleRules.length;
            const packTitle = pack.name?.zh ?? pack.id;

            return (
              <ToneCard key={pack.id} className="p-5">
                <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-baseline gap-2.5">
                    <h2 className="truncate text-[length:var(--tone-text-base)] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]">
                      {packTitle}
                    </h2>
                    <span className="tone-tabular shrink-0 text-[length:var(--tone-text-xs)] whitespace-nowrap text-[var(--tone-ink-muted)]">
                      {pack.rules.length} 条
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <ToneCopyButton
                      value={() => pack.rules.map((r) => r.phrase).join('\n')}
                      variant="ghost"
                      size="xs"
                      label="复制词包"
                      copiedLabel="已复制"
                      aria-label={`复制「${packTitle}」全部词条`}
                      toastMessage={`已复制「${packTitle}」${pack.rules.length} 条规则`}
                    />
                    {canCollapse && (
                      <ToneButton
                        variant="ghost"
                        size="xs"
                        aria-expanded={isExpanded}
                        onClick={() => togglePack(pack.id)}
                      >
                        {isExpanded ? (
                          <>
                            收起
                            <ChevronUp
                              className="size-3.5"
                              strokeWidth={1.5}
                              absoluteStrokeWidth
                              aria-hidden="true"
                            />
                          </>
                        ) : (
                          <>
                            展开全部
                            <ChevronDown
                              className="size-3.5"
                              strokeWidth={1.5}
                              absoluteStrokeWidth
                              aria-hidden="true"
                            />
                          </>
                        )}
                      </ToneButton>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {visibleRules.map((rule) => (
                    <span
                      key={rule.phrase}
                      className="inline-flex items-center rounded-[var(--tone-radius-sm)] bg-[var(--tone-bg-subtle)] px-2.5 py-1 text-[length:var(--tone-text-sm)] leading-snug font-normal text-[var(--tone-ink-secondary)] [corner-shape:var(--tone-corner-shape)]"
                    >
                      <HighlightMatch text={rule.phrase} query={trimmedQuery} />
                    </span>
                  ))}
                </div>

                {canCollapse && remaining > 0 && (
                  <div className="mt-3.5 border-t border-[var(--tone-border-subtle)] pt-3">
                    <ToneButton variant="ghost" size="sm" onClick={() => togglePack(pack.id)}>
                      展开剩余 {remaining} 条
                      <ChevronDown
                        className="size-3.5"
                        strokeWidth={1.5}
                        absoluteStrokeWidth
                        aria-hidden="true"
                      />
                    </ToneButton>
                  </div>
                )}
              </ToneCard>
            );
          })}
        </div>
      )}
    </div>
  );
}

function HighlightMatch({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const lower = text.toLowerCase();
  const q = query.toLowerCase();
  const idx = lower.indexOf(q);
  if (idx === -1) return <>{text}</>;

  const segments: Array<{ text: string; hit: boolean }> = [];
  let cursor = 0;
  let pos = idx;
  while (pos !== -1) {
    if (pos > cursor) segments.push({ text: text.slice(cursor, pos), hit: false });
    segments.push({ text: text.slice(pos, pos + q.length), hit: true });
    cursor = pos + q.length;
    pos = lower.indexOf(q, cursor);
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), hit: false });

  return (
    <>
      {segments.map((seg, i) =>
        seg.hit ? (
          <mark
            key={i}
            className="rounded-[2px] bg-[var(--tone-bg-active)] px-0.5 font-medium text-[var(--tone-ink)]"
          >
            {seg.text}
          </mark>
        ) : (
          <Fragment key={i}>{seg.text}</Fragment>
        ),
      )}
    </>
  );
}

export function errorText(code: string): string {
  return ERROR_TEXT[code as keyof typeof ERROR_TEXT] ?? `提交失败（${code}）`;
}

export const ERROR_TEXT = {
  invalid_handle: '账号名不合法（仅支持 1–15 位字母、数字或下划线）',
  invalid_kind: '申请类型不合法',
  invalid_email: '邮箱格式不正确',
  invalid_statement: '陈述需 8–500 字',
  invalid_code: '请输入 6 位数字验证码',
  invalid_phrase_length: '单条词条长度需在 1–80 字之间',
  ip_missing: '无法识别来源地址，请刷新后重试',
  too_many_submissions: '今日提交次数已达上限',
  too_many_code_requests: '验证码发送太频繁，1 小时后再试',
  too_many_attempts: '错码次数过多，请重新提交',
  invalid_or_expired_code: '验证码错误或已过期',
  application_pending: '该账号已有申请在处理中',
  application_not_found: '没有待验证的申请',
  mail_unconfigured: '邮件通道未配置，暂无法提交',
  batch_too_large: '一次最多提交 10 条',
  rate_limited: '今日提交已达上限，明天再来',
  network: '网络错误，稍后再试',
} as const;
