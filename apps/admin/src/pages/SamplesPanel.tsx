import { SEMANTIC_TAGS, type SampleVerdict } from '@feedsieve/shared';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { LoadError, Loading } from '../components/layout';
import { getSamples, reviewSample, type SampleEntry } from '../lib/api';

const actions = {
  'manual-spam': '用户标记垃圾',
  'accepted-detection': '采纳检测后拉黑',
  'batch-block': '批量采纳检测',
  'false-positive': '用户纠正误标',
};
const tags: Record<string, string> = {
  solicitation: '招揽',
  'contact-routing': '联系方式导流',
  quotation: '引用',
  negation: '否定',
  'insufficient-context': '上下文不足',
};
export function SamplesPanel() {
  const [after, setAfter] = useState(0);
  const query = useQuery({ queryKey: ['samples', after], queryFn: () => getSamples(after) });
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  async function exportSamples() {
    setExporting(true);
    setError(null);
    try {
      const entries: SampleEntry[] = [];
      let cursor = 0;
      let until: number | undefined;
      let reviewUntil: number | undefined;
      // Full cursor traversal; pending/uncertain rows remain explicit in the raw export.
      for (;;) {
        const page = await getSamples(cursor, until, reviewUntil);
        until = page.until;
        reviewUntil = page.review_until;
        entries.push(...page.entries);
        if (!page.next_cursor) break;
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
    } catch (e) {
      setError(e instanceof Error ? e : new Error('export_failed'));
    } finally {
      setExporting(false);
    }
  }
  return (
    <section className="mt-6 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-[length:var(--tone-text-caption)] font-semibold text-[var(--tone-ink-secondary)]">
          证据样本
        </h2>
        <Button
          variant="outline"
          size="sm"
          disabled={exporting}
          onClick={() => void exportSamples()}
        >
          {exporting ? '导出中…' : '导出样本'}
        </Button>
      </div>
      {error && <LoadError error={error} onRetry={() => void exportSamples()} />}
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {query.data.entries.map((entry) => (
            <SampleCard key={`${entry.id}-${entry.review_id}`} entry={entry} />
          ))}
          {!query.data.entries.length && (
            <div className="flex h-32 items-center justify-center rounded-[var(--tone-radius-lg)] border border-dashed border-[var(--tone-border-strong)] bg-[var(--tone-bg-subtle)] text-[length:var(--tone-text-caption)] text-[var(--tone-ink-muted)]">
              暂无样本
            </div>
          )}
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={!after} onClick={() => setAfter(0)}>
              第一页
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!query.data.entries.length}
              onClick={() => setAfter(query.data.next_cursor ?? 0)}
            >
              下一页
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
function SampleCard({ entry }: { entry: SampleEntry }) {
  const cache = useQueryClient();
  const [verdict, setVerdict] = useState<SampleVerdict>(
    (entry.verdict ?? 'uncertain') as SampleVerdict,
  );
  const [family, setFamily] = useState(entry.family ?? '');
  const [note, setNote] = useState(entry.note ?? '');
  const [selectedTags, setTags] = useState(entry.tags);
  const mutation = useMutation({
    mutationFn: () => reviewSample(entry.id, { verdict, family, note, tags: selectedTags }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['samples'] }),
  });
  const s = entry.sample;
  const familyId = `sample-family-${entry.id}`;
  const noteId = `sample-note-${entry.id}`;
  return (
    <article className="space-y-3.5 rounded-[var(--tone-radius-lg)] bg-[var(--tone-bg-card)] p-5 text-[var(--tone-ink)] shadow-[var(--tone-shadow-border),var(--tone-shadow-card)] dark:shadow-[var(--tone-specular-top),var(--tone-shadow-border),var(--tone-shadow-card)]">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="font-semibold text-[var(--tone-ink)]">
          {s.displayName || s.handle} @{s.handle}
        </strong>
        <Badge variant="secondary">{actions[s.action]}</Badge>
        <Badge
          variant={
            entry.verdict === 'spam'
              ? 'destructive'
              : entry.verdict === 'normal'
                ? 'secondary'
                : 'outline'
          }
        >
          {entry.verdict === 'spam'
            ? '已审：垃圾'
            : entry.verdict === 'normal'
              ? '已审：正常'
              : entry.verdict === 'uncertain'
                ? '已审：不确定'
                : '待复核'}
        </Badge>
      </div>
      <div className="text-[length:var(--tone-text-caption)] break-words whitespace-pre-wrap text-[var(--tone-ink)]">
        {s.text ?? '正文未采集'}
      </div>
      {s.bio && (
        <div className="text-[length:var(--tone-text-sm)] break-words whitespace-pre-wrap text-[var(--tone-ink-secondary)]">
          简介：{s.bio}
        </div>
      )}
      <div className="tone-tabular text-xs text-[var(--tone-ink-muted)]">
        {new Date(s.observedAt).toLocaleString('zh-CN')} · 扩展 {s.clientVersion} · 词库{' '}
        {s.catalogVersion ?? '未知'} · {s.detection.ruleId ?? s.detection.source ?? '未命中'}
      </div>
      {s.truncated.length > 0 && (
        <div
          role="status"
          className="inline-flex rounded-[var(--tone-radius-sm)] bg-[var(--tone-warning-soft)] px-2.5 py-1 text-xs text-[var(--tone-warning-ink)]"
        >
          证据已截断：{s.truncated.join('、')}
        </div>
      )}
      {s.postId && (
        <div>
          <a
            className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)] underline underline-offset-4"
            href={`https://x.com/${s.handle}/status/${s.postId}`}
            target="_blank"
            rel="noreferrer"
          >
            原帖
          </a>
        </div>
      )}
      <div className="flex flex-wrap gap-4">
        {(['spam', 'normal', 'uncertain'] as const).map((v, i) => (
          <label
            key={v}
            className="inline-flex cursor-pointer items-center gap-1.5 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-secondary)]"
          >
            <input
              type="radio"
              name={`verdict-${entry.id}`}
              checked={verdict === v}
              onChange={() => setVerdict(v)}
            />
            {['垃圾内容', '正常内容', '不确定'][i]}
          </label>
        ))}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={familyId}>模板家族 ID</Label>
        <Input
          id={familyId}
          value={family}
          onChange={(e) => setFamily(e.target.value)}
          placeholder="例如 profile-contact-001"
          maxLength={80}
        />
      </div>
      <div className="flex flex-wrap gap-4">
        {SEMANTIC_TAGS.map((tag) => (
          <label
            key={tag}
            className="inline-flex cursor-pointer items-center gap-1.5 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-secondary)]"
          >
            <input
              type="checkbox"
              checked={selectedTags.includes(tag)}
              onChange={(e) =>
                setTags(
                  e.target.checked ? [...selectedTags, tag] : selectedTags.filter((x) => x !== tag),
                )
              }
            />
            {tags[tag]}
          </label>
        ))}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={noteId}>复核依据</Label>
        <Textarea
          id={noteId}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={1000}
        />
      </div>
      <Button
        size="sm"
        disabled={mutation.isPending || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(family) || !note.trim()}
        onClick={() => mutation.mutate()}
      >
        {mutation.isPending ? '保存中…' : '保存复核'}
      </Button>
      {mutation.isError && <LoadError error={mutation.error} onRetry={() => mutation.mutate()} />}
    </article>
  );
}
