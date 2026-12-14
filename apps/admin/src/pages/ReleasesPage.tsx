import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ConfirmDialog } from '../components/confirm-dialog';
import { LoadError, Loading, PageHeader } from '../components/layout';
import { getReleases, rollbackRelease, type Release } from '../lib/api';
import { errorText } from '../lib/errors';

export function ReleasesPage() {
  const queryClient = useQueryClient();
  const releases = useQuery({ queryKey: ['releases'], queryFn: getReleases });
  const [pending, setPending] = React.useState<Release | null>(null);

  const rollbackMutation = useMutation({
    mutationFn: (release: Release) => rollbackRelease(release.id),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['releases'] }),
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['keywords'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
      toast.success(`已回退 ${result.snapshot_version ?? result.version ?? ''}`);
      setPending(null);
    },
    onError: (error) => toast.error(errorText(error)),
  });

  return (
    <section>
      <PageHeader title="发布记录" />
      {releases.isPending ? (
        <Loading />
      ) : releases.isError ? (
        <LoadError error={releases.error} onRetry={() => void releases.refetch()} />
      ) : releases.data.length === 0 ? (
        <div className="mt-6 flex h-44 flex-col items-center justify-center gap-2 rounded-[var(--tone-radius-lg)] border border-dashed border-[var(--tone-border-strong)] bg-[var(--tone-bg-subtle)] text-[length:var(--tone-text-caption)] text-[var(--tone-ink-muted)]">
          暂无记录
        </div>
      ) : (
        <Table containerClassName="mt-5">
          <TableHeader>
            <TableRow>
              <TableHead>类型</TableHead>
              <TableHead>版本</TableHead>
              <TableHead>维护者</TableHead>
              <TableHead>时间</TableHead>
              <TableHead className="w-20 text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {releases.data.map((release) => (
              <TableRow key={release.id}>
                <TableCell>
                  <Badge
                    variant={release.kind === 'accounts' ? 'default' : 'secondary'}
                    className="text-xs"
                  >
                    {release.kind === 'accounts' ? '名单' : '词库'}
                  </Badge>
                </TableCell>
                <TableCell className="tone-tabular font-mono text-xs font-semibold text-[var(--tone-ink)]">
                  {release.version}
                </TableCell>
                <TableCell className="text-[var(--tone-ink-muted)]">
                  {release.actor_email}
                </TableCell>
                <TableCell className="tone-tabular text-xs text-[var(--tone-ink-muted)]">
                  {new Date(release.created_at * 1000).toLocaleString('zh-CN')}
                </TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="sm" onClick={() => setPending(release)}>
                    回退
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={`回退到 ${pending?.version ?? ''}？`}
        description="恢复到该版本，并生成一条新记录。"
        actionLabel="回退"
        pending={rollbackMutation.isPending}
        onAction={() => pending && rollbackMutation.mutate(pending)}
      />
    </section>
  );
}
