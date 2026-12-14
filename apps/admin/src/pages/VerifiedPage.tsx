import { useQuery } from '@tanstack/react-query';
import { Search, ShieldCheck } from 'lucide-react';
import React from 'react';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { LoadError, Loading, PageHeader } from '../components/layout';
import { getVerified } from '../lib/api';
import { formatAgo } from '../lib/format';

/** 社区白名单（verified）：被验证为「误标正常」的账号，随签名快照下发。只读。 */
export function VerifiedPage() {
  const [q, setQ] = React.useState('');
  const [needle, setNeedle] = React.useState('');
  const response = useQuery({
    queryKey: ['verified', { needle }],
    queryFn: () => getVerified({ q: needle || undefined }),
  });
  const entries = response.data?.entries ?? [];

  return (
    <section>
      <PageHeader title="验证正常" />
      <form
        className="mt-5 flex max-w-xs items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setNeedle(q.trim());
        }}
      >
        <div className="relative w-full">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-[var(--tone-ink-faint)]" />
          <Input
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder="搜索 handle"
            className="pl-9"
            aria-label="搜索 handle"
          />
        </div>
      </form>

      {response.isPending ? (
        <Loading />
      ) : response.isError ? (
        <LoadError error={response.error} onRetry={() => void response.refetch()} />
      ) : entries.length === 0 ? (
        <div className="mt-6 flex h-44 flex-col items-center justify-center gap-2 rounded-[var(--tone-radius-lg)] border border-dashed border-[var(--tone-border-strong)] bg-[var(--tone-bg-subtle)] text-center text-[length:var(--tone-text-caption)] text-[var(--tone-ink-muted)]">
          <ShieldCheck
            className="size-7 text-[var(--tone-ink-faint)]"
            strokeWidth={1.5}
            absoluteStrokeWidth
          />
          <span>{needle ? '没有匹配的账号' : '还没有验证为正常的账号'}</span>
        </div>
      ) : (
        <Table containerClassName="mt-5">
          <TableHeader>
            <TableRow>
              <TableHead>账号</TableHead>
              <TableHead className="text-right">抢救净票</TableHead>
              <TableHead className="text-right">抢救</TableHead>
              <TableHead className="text-right">拉黑</TableHead>
              <TableHead className="text-right">更新</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => (
              <TableRow key={entry.handle}>
                <TableCell>
                  <span className="font-medium text-[var(--tone-ink)]">@{entry.handle}</span>
                  {entry.x_user_id ? (
                    <span className="ml-2 font-mono text-xs text-[var(--tone-ink-muted)]">
                      id {entry.x_user_id}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="tone-tabular text-right font-semibold text-[var(--tone-success-ink)]">
                  {entry.net_votes}
                </TableCell>
                <TableCell className="tone-tabular text-right text-[var(--tone-ink-muted)]">
                  {entry.rescue_count}
                </TableCell>
                <TableCell className="tone-tabular text-right text-[var(--tone-ink-muted)]">
                  {entry.report_count}
                </TableCell>
                <TableCell className="text-right text-xs text-[var(--tone-ink-muted)]">
                  {formatAgo(entry.updated_at)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
