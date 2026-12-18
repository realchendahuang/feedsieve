import { SEMANTIC_TAGS, type SampleVerdict } from '@feedsieve/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download, ExternalLink, Loader2, X } from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState, FieldError } from '@/components/admin-primitives';
import { HandleLink } from '@/components/admin-primitives';
import { LoadError, Loading } from '@/components/layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { getSamples, reviewSample, type SampleEntry } from '@/lib/api';
import { errorText, isAbortError } from '@/lib/errors';
import { formatDateTimeMs } from '@/lib/format';
import { cn } from '@/lib/utils';

const ACTIONS: Record<string, string> = {
  'manual-spam': '用户标记垃圾',
  'accepted-detection': '采纳检测后拉黑',
  'batch-block': '批量采纳检测',
  'false-positive': '用户纠正误标',
};

const TAG_LABELS: Record<string, string> = {
  solicitation: '招揽',
  'contact-routing': '联系方式导流',
  quotation: '引用',
  negation: '否定',
  'insufficient-context': '上下文不足',
};

const VERDICT_OPTIONS: ReadonlyArray<{ value: SampleVerdict; label: string }> = [
  { value: 'spam', label: '垃圾内容' },
  { value: 'normal', label: '正常内容' },
  { value: 'uncertain', label: '不确定' },
];

const FAMILY_RE = /^[a-z0-9][a-z0-9_-]{0,79}$/;

type ReviewFilter = 'all' | 'unreviewed' | 'reviewed';

export function SamplesPanel() {
  const [cursors, setCursors] = useState<number[]>([]);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [exportState, setExportState] = useState<{ active: boolean; fetched: number }>({
    active: false,
    fetched: 0,
  });
  const exportAbortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
    };
  }, []);

  const after = cursors.length > 0 ? cursors[cursors.length - 1]! : 0;
  const query = useQuery({
    queryKey: ['samples', after],
    queryFn: ({ signal }) => getSamples(after, undefined, undefined, signal),
    placeholderData: keepPreviousData,
  });

  async function exportSamples() {
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExportState({ active: true, fetched: 0 });
    try {
      const entries: SampleEntry[] = [];
      let cursor = 0;
      let until: number | undefined;
      let reviewUntil: number | undefined;
      for (;;) {
        const page = await getSamples(cursor, until, reviewUntil, controller.signal);
        until = page.until;
        reviewUntil = page.review_until;
        entries.push(...page.entries);
        setExportState({ active: true, fetched: entries.length });
        if (page.next_cursor === null) break;
        cursor = page.next_cursor;
      }
      const blob = new Blob(
        [
          JSON.stringify(
            {
              schema_version: 1,
              until,
              review_until: reviewUntil,
              exported_at: new Date().toISOString(),
              entries,
            },
            null,
            2,
          ),
        ],
        { type: 'application/json' },
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `feedsieve-samples-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(`已导出 ${entries.length} 条样本`);
    } catch (err) {
      if (!isAbortError(err)) {
        toast.error(errorText(err));
      }
    } finally {
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null;
      }
      setExportState({ active: false, fetched: 0 });
    }
  }

  const allEntriesCount = query.data?.entries.length ?? 0;
  const visibleEntries = React.useMemo(() => {
    const list = query.data?.entries ?? [];
    if (reviewFilter === 'unreviewed') return list.filter((e) => e.verdict === null);
    if (reviewFilter === 'reviewed') return list.filter((e) => e.verdict !== null);
    return list;
  }, [query.data, reviewFilter]);

  const unreviewedCount = React.useMemo(
    () => (query.data?.entries ?? []).filter((e) => e.verdict === null).length,
    [query.data],
  );
  const pageNumber = cursors.length + 1;
  const hasNext = query.data?.next_cursor != null;

  return (
    <div className="admin-page-enter mt-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="按复核状态筛选本页样本"
          className="inline-flex items-center gap-0.5 rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] p-0.5"
        >
          {(
            [
              { value: 'all', label: `全部 (${allEntriesCount})` },
              { value: 'unreviewed', label: `待复核 (${unreviewedCount})` },
              { value: 'reviewed', label: `已复核 (${allEntriesCount - unreviewedCount})` },
            ] as const
          ).map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={reviewFilter === item.value}
              data-active={reviewFilter === item.value}
              onClick={() => setReviewFilter(item.value)}
              className={cn(
                'admin-segment-btn tone-focus tone-tabular min-h-0 cursor-pointer border-0 shadow-none transition-colors',
                reviewFilter === item.value &&
                  'bg-[var(--tone-bg-surface)] text-[var(--tone-ink)] shadow-[var(--tone-shadow-xs)]',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {exportState.active ? (
            <Button variant="ghost" size="sm" onClick={() => exportAbortRef.current?.abort()}>
              <X className="size-3.5" />
              取消导出
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            disabled={exportState.active}
            onClick={() => void exportSamples()}
          >
            {exportState.active ? (
              <>
                <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} />
                导出中（{exportState.fetched}）…
              </>
            ) : (
              <>
                <Download className="size-3.5" strokeWidth={1.5} />
                导出全部样本
              </>
            )}
          </Button>
        </div>
      </div>

      {query.isPending ? (
        <Loading rows={4} />
      ) : query.isError ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <div
            className={cn(
              'space-y-3 transition-opacity duration-150',
              query.isPlaceholderData && 'opacity-60',
            )}
          >
            {visibleEntries.map((entry) => (
              <SampleCard key={`${entry.id}-${entry.review_id ?? 'new'}`} entry={entry} />
            ))}
            {visibleEntries.length === 0 ? (
              <EmptyState
                variant={reviewFilter === 'all' ? 'inbox' : 'search'}
                message={reviewFilter === 'all' ? '暂无证据样本' : '本页无匹配样本'}
                description={
                  reviewFilter === 'all'
                    ? '扩展上报的脱敏证据样本将在此展示供维护者复核。'
                    : '可切换回全部样本，或翻到下一页继续复核。'
                }
                action={
                  reviewFilter !== 'all' ? (
                    <Button variant="outline" size="sm" onClick={() => setReviewFilter('all')}>
                      查看本页全部
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
                      刷新样本
                    </Button>
                  )
                }
                secondaryAction={
                  reviewFilter !== 'all' && hasNext ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        const next = query.data?.next_cursor;
                        if (next != null) setCursors((prev) => [...prev, next]);
                      }}
                    >
                      查看下一页
                    </Button>
                  ) : cursors.length > 0 ? (
                    <Button variant="ghost" size="sm" onClick={() => setCursors([])}>
                      返回首页
                    </Button>
                  ) : undefined
                }
              />
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[var(--tone-ink-muted)]">
            <span className="tone-tabular">
              第 {pageNumber} 页 · 本页 {allEntriesCount} 条
            </span>
            <div className="flex items-center gap-2">
              {cursors.length > 1 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={query.isFetching}
                  onClick={() => setCursors([])}
                >
                  首页
                </Button>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                disabled={cursors.length === 0 || query.isFetching}
                onClick={() => setCursors((prev) => prev.slice(0, -1))}
              >
                <ChevronLeft className="size-4" />
                上一页
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!hasNext || query.isFetching}
                onClick={() => {
                  const next = query.data?.next_cursor;
                  if (next != null) setCursors((prev) => [...prev, next]);
                }}
              >
                下一页
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function sameTags(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((item) => setA.has(item));
}

function SampleCard({ entry }: { entry: SampleEntry }) {
  const cache = useQueryClient();
  const initialVerdict = (entry.verdict ?? 'uncertain') as SampleVerdict;
  const initialFamily = entry.family ?? '';
  const initialNote = entry.note ?? '';
  const initialTags = entry.tags;

  const [verdict, setVerdict] = useState<SampleVerdict>(initialVerdict);
  const [family, setFamily] = useState(initialFamily);
  const [note, setNote] = useState(initialNote);
  const [selectedTags, setTags] = useState<string[]>(initialTags);
  const [attempted, setAttempted] = useState(false);

  const familyTrimmed = family.trim();
  const noteTrimmed = note.trim();
  const familyValid = FAMILY_RE.test(familyTrimmed);
  const noteValid = noteTrimmed.length > 0;
  const dirty =
    verdict !== initialVerdict ||
    familyTrimmed !== initialFamily ||
    noteTrimmed !== initialNote ||
    !sameTags(selectedTags, initialTags);

  const mutation = useMutation({
    mutationFn: () =>
      reviewSample(entry.id, {
        verdict,
        family: familyTrimmed,
        note: noteTrimmed,
        tags: selectedTags,
      }),
    onSuccess: () => {
      toast.success(`已保存 @${entry.sample.handle} 复核`);
      setAttempted(false);
      void cache.invalidateQueries({ queryKey: ['samples'] });
    },
    onError: (err) => toast.error(errorText(err)),
  });

  const handleSave = () => {
    setAttempted(true);
    if (!familyValid || !noteValid) return;
    mutation.mutate();
  };

  const s = entry.sample;
  const familyId = `sample-family-${entry.id}`;
  const noteId = `sample-note-${entry.id}`;
  const familyError =
    (familyTrimmed.length > 0 || attempted) && !familyValid
      ? '需以小写字母或数字开头，仅含小写字母、数字、-、_'
      : undefined;
  const noteError = attempted && !noteValid ? '复核依据必填' : undefined;

  return (
    <article className="space-y-3.5 rounded-[var(--tone-radius-lg)] bg-[var(--tone-bg-card)] p-4 text-[var(--tone-ink)] shadow-[var(--tone-shadow-border),var(--tone-shadow-card)] dark:shadow-[var(--tone-specular-top),var(--tone-shadow-border),var(--tone-shadow-card)]">
      <div className="flex flex-wrap items-center gap-2">
        <HandleLink
          handle={s.handle}
          subtext={
            s.displayName && s.displayName !== s.handle ? (
              <span className="text-xs font-normal text-[var(--tone-ink-muted)]">
                {s.displayName}
              </span>
            ) : null
          }
        />
        <Badge variant="secondary" className="text-xs font-normal">
          {ACTIONS[s.action] ?? s.action}
        </Badge>
        <Badge
          variant={
            entry.verdict === 'spam'
              ? 'destructive'
              : entry.verdict === 'normal'
                ? 'secondary'
                : 'outline'
          }
          className="text-xs"
        >
          {entry.verdict === 'spam'
            ? '已审：垃圾'
            : entry.verdict === 'normal'
              ? '已审：正常'
              : entry.verdict === 'uncertain'
                ? '已审：不确定'
                : '待复核'}
        </Badge>
        {dirty ? (
          <Badge
            variant="outline"
            className="border-[var(--tone-warning-border)] bg-[var(--tone-warning-soft)] text-xs text-[var(--tone-warning-ink)]"
          >
            未保存
          </Badge>
        ) : null}
        {s.postId ? (
          <a
            className="tone-focus ml-auto inline-flex items-center gap-1 rounded-[var(--tone-radius-sm)] text-xs font-medium text-[var(--tone-ink-secondary)] no-underline hover:text-[var(--tone-ink)] hover:underline"
            href={`https://x.com/${encodeURIComponent(s.handle)}/status/${encodeURIComponent(s.postId)}`}
            target="_blank"
            rel="noreferrer"
          >
            原帖
            <ExternalLink className="size-3" strokeWidth={1.5} />
          </a>
        ) : null}
      </div>

      <div className="rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] px-3.5 py-2.5 text-[length:var(--tone-text-caption)] break-words whitespace-pre-wrap text-[var(--tone-ink)]">
        {s.text ?? '正文未采集'}
      </div>

      {s.bio ? (
        <div className="text-[length:var(--tone-text-sm)] break-words whitespace-pre-wrap text-[var(--tone-ink-secondary)]">
          简介：{s.bio}
        </div>
      ) : null}

      <div className="tone-tabular flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--tone-ink-muted)]">
        <span>{formatDateTimeMs(s.observedAt)}</span>
        <span>·</span>
        <span>扩展 {s.clientVersion}</span>
        <span>·</span>
        <span>词库 {s.catalogVersion ?? '未知'}</span>
        <span>·</span>
        <span className="font-mono">{s.detection.ruleId ?? s.detection.source ?? '未命中'}</span>
        {s.detection.signalIds.length > 0 ? (
          <>
            <span>·</span>
            <span className="font-mono text-[var(--tone-ink-faint)]">
              {s.detection.signalIds.join(', ')}
            </span>
          </>
        ) : null}
      </div>

      {s.truncated.length > 0 ? (
        <div
          role="status"
          className="inline-flex rounded-[var(--tone-radius-sm)] bg-[var(--tone-warning-soft)] px-2.5 py-1 text-xs text-[var(--tone-warning-ink)]"
        >
          证据已截断：{s.truncated.join('、')}
        </div>
      ) : null}

      <div className="grid gap-3 border-t border-[var(--tone-border-subtle)] pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="radiogroup"
            aria-label="复核结论"
            className="inline-flex items-center gap-0.5 rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] p-0.5"
          >
            {VERDICT_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={verdict === option.value}
                data-active={verdict === option.value}
                disabled={mutation.isPending}
                onClick={() => setVerdict(option.value)}
                className={cn(
                  'admin-segment-btn tone-focus min-h-0 cursor-pointer border-0 shadow-none transition-colors',
                  verdict === option.value &&
                    'bg-[var(--tone-bg-surface)] text-[var(--tone-ink)] shadow-[var(--tone-shadow-xs)]',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SEMANTIC_TAGS.map((tag) => {
              const active = selectedTags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={active}
                  disabled={mutation.isPending}
                  onClick={() =>
                    setTags(active ? selectedTags.filter((x) => x !== tag) : [...selectedTags, tag])
                  }
                  className={cn(
                    'admin-chip-btn tone-focus min-h-0 cursor-pointer border shadow-none transition-colors',
                    active
                      ? 'border-[var(--tone-primary)] bg-[var(--tone-primary)] text-[var(--tone-ink-on-primary)] hover:border-[var(--tone-primary)] hover:bg-[var(--tone-primary-hover)]'
                      : 'border-[var(--tone-border-strong)] bg-[var(--tone-bg-surface)] text-[var(--tone-ink-secondary)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]',
                  )}
                >
                  {TAG_LABELS[tag] ?? tag}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-[minmax(0,260px)_1fr]">
          <div className="grid content-start gap-1.5">
            <Label htmlFor={familyId}>模板家族 ID</Label>
            <Input
              id={familyId}
              value={family}
              disabled={mutation.isPending}
              aria-invalid={Boolean(familyError)}
              onChange={(e) => setFamily(e.target.value)}
              placeholder="例如 profile-contact-001"
              maxLength={80}
            />
            <FieldError message={familyError} />
          </div>
          <div className="grid content-start gap-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor={noteId}>复核依据</Label>
              <span className="tone-tabular text-xs text-[var(--tone-ink-faint)]">
                {noteTrimmed.length}/1000
              </span>
            </div>
            <Textarea
              id={noteId}
              rows={2}
              value={note}
              disabled={mutation.isPending}
              aria-invalid={Boolean(noteError)}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              placeholder="记录判定依据"
            />
            <FieldError message={noteError} />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          {dirty ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={mutation.isPending}
              onClick={() => {
                setVerdict(initialVerdict);
                setFamily(initialFamily);
                setNote(initialNote);
                setTags(initialTags);
                setAttempted(false);
              }}
            >
              还原
            </Button>
          ) : null}
          <Button size="sm" disabled={mutation.isPending} onClick={handleSave}>
            {mutation.isPending ? (
              <>
                <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} />
                保存中…
              </>
            ) : (
              '保存复核'
            )}
          </Button>
        </div>
      </div>
    </article>
  );
}
