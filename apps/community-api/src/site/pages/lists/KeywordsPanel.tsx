import { ChevronDown, ChevronUp, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ToneBadge } from '../../components/ui/badge';
import { ToneButton } from '../../components/ui/button';
import { ToneCard } from '../../components/ui/card';
import { ToneEmptyState } from '../../components/ui/empty-state';
import { ToneInput } from '../../components/ui/input';
import { toast } from '../../components/ui/toast';
import type { KeywordPublicData } from '../../data.functions';

const INITIAL_VISIBLE_PHRASES = 24;

/**
 * 词库公示面板（Router-free）：
 * 顶部克制工具栏（搜索 + 匿名贡献）+ 分包暖沙词条区（大包默认折叠至前 24 条，搜索时全量命中）。
 * 提交走同源 POST /v1/keyword-contributions（IP 哈希限流在服务端不变）。
 */
export function KeywordsPanel({ data }: { data: KeywordPublicData }) {
  const [query, setQuery] = useState('');
  const [contribute, setContribute] = useState('');
  const [busy, setBusy] = useState(false);
  const [expandedPacks, setExpandedPacks] = useState<Record<string, boolean>>({});

  const isSearching = query.trim().length > 0;

  const packs = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = data.packs.toSorted((a, b) => b.rules.length - a.rules.length);
    if (!q) return sorted;
    return sorted
      .map((pack) => ({
        ...pack,
        rules: pack.rules.filter((r) => r.phrase.toLowerCase().includes(q)),
      }))
      .filter((pack) => pack.rules.length > 0);
  }, [data.packs, query]);

  const matchedTotal = packs.reduce((n, p) => n + p.rules.length, 0);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const phrases = contribute
      .split(/[,，\n]/)
      .map((word) => word.trim())
      .filter(Boolean);
    if (phrases.length === 0) return;
    if (phrases.length > 10) {
      toast.warning(ERROR_TEXT.batch_too_large);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/v1/keyword-contributions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phrases }),
      });
      const body = (await res.json().catch(() => ({}))) as { results?: Array<{ status: string }> };
      if (!res.ok) throw new Error((body as { error?: string }).error ?? 'network');
      const recorded = (body.results ?? []).filter(
        (r) => r.status === 'recorded' || r.status === 'duplicate',
      ).length;
      if (recorded > 0) {
        toast.success(`已提交 ${recorded} 条，审阅通过后进入词库`);
        setContribute('');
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
            type="search"
            size="md"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            clearable
            onClear={() => setQuery('')}
            leadingIcon={
              <Search
                className="size-3.5"
                strokeWidth={1.5}
                absoluteStrokeWidth
                aria-hidden="true"
              />
            }
            placeholder="搜词"
            aria-label="搜索词库规则"
          />
          <form onSubmit={submit} className="flex gap-2">
            <ToneInput
              type="text"
              size="md"
              value={contribute}
              onChange={(e) => setContribute(e.target.value)}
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
              maxLength={200}
              autoComplete="off"
              wrapperClassName="min-w-0 flex-1"
            />
            <ToneButton type="submit" variant="primary" size="md" loading={busy}>
              提交
            </ToneButton>
          </form>
        </div>
      </ToneCard>

      {packs.length === 0 ? (
        <ToneCard>
          <ToneEmptyState
            compact
            title="无匹配词条"
            description="换个关键词试试，或直接在上方匿名提交新词"
            action={
              <ToneButton variant="secondary" size="sm" onClick={() => setQuery('')}>
                清空搜索
              </ToneButton>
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

            return (
              <ToneCard key={pack.id} className="p-5">
                <div className="mb-3.5 flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-baseline gap-2.5">
                    <h2 className="truncate text-[length:var(--tone-text-base)] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]">
                      {pack.name?.zh ?? pack.id}
                    </h2>
                    <span className="tone-tabular shrink-0 text-[length:var(--tone-text-xs)] whitespace-nowrap text-[var(--tone-ink-muted)]">
                      {pack.rules.length} 条
                    </span>
                  </div>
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

                <div className="flex flex-wrap gap-1.5">
                  {visibleRules.map((rule) => (
                    <span
                      key={rule.phrase}
                      className="inline-flex items-center rounded-[var(--tone-radius-sm)] bg-[var(--tone-bg-subtle)] px-2.5 py-1 text-[length:var(--tone-text-sm)] leading-snug font-normal text-[var(--tone-ink-secondary)] [corner-shape:var(--tone-corner-shape)]"
                    >
                      {rule.phrase}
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

export function errorText(code: string): string {
  return ERROR_TEXT[code as keyof typeof ERROR_TEXT] ?? `提交失败（${code}）`;
}

export const ERROR_TEXT = {
  invalid_handle: '账号名不合法',
  invalid_email: '邮箱不合法',
  invalid_statement: '陈述需 8–500 字',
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
