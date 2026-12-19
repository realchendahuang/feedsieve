import { categoryLabel, HANDLE_INPUT_RE } from '@feedsieve/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { ExternalLink, Loader2, Plus, Trash2 } from 'lucide-react';
import React from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  EmptyState,
  FieldError,
  HandleLink,
  RefreshButton,
  SearchInput,
  SortableHead,
  TableSkeleton,
  type SortDir,
} from '@/components/admin-primitives';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Hint, LoadError, PageHeader } from '@/components/layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { getAccounts, removeAccount, saveAccount, type AccountEntry } from '@/lib/api';
import { errorText } from '@/lib/errors';
import { formatAgo, formatDateTime } from '@/lib/format';
import { useBeforeUnload } from '@/lib/hooks';

const accountSchema = z.object({
  handle: z.string().refine((value) => HANDLE_INPUT_RE.test(value.trim()), '账号格式不正确'),
  category: z.string().min(1, '选择分类'),
  x_user_id: z
    .string()
    .refine((value) => !value.trim() || /^\d{1,20}$/.test(value.trim()), '用户 ID 仅支持数字'),
  evidence_post_id: z
    .string()
    .refine((value) => !value.trim() || /^\d{1,25}$/.test(value.trim()), '贴文 ID 仅支持数字'),
  note: z.string().refine((value) => {
    const note = value.trim();
    return note.length >= 4 && note.length <= 240;
  }, '备注需要 4-240 字'),
});

type AccountFormValues = z.infer<typeof accountSchema>;
type SortField = 'updated_at' | 'handle' | 'category';

const blankAccount = (): AccountFormValues => ({
  handle: '',
  category: 'scam_phishing',
  x_user_id: '',
  evidence_post_id: '',
  note: '',
});

function toFormValues(entry: AccountEntry): AccountFormValues {
  return {
    handle: entry.handle,
    category: entry.category,
    x_user_id: entry.x_user_id ?? '',
    evidence_post_id: entry.evidence_post_id ?? '',
    note: entry.note,
  };
}

function AccountEditorDialog({
  entry,
  categories,
  open,
  pending,
  defaults,
  onOpenChange,
  onSubmit,
}: {
  entry: AccountEntry | null;
  categories: readonly string[];
  open: boolean;
  pending: boolean;
  /** 社区候选「转维护」跳转带来的预填；entry 为空时生效。 */
  defaults?: Partial<AccountFormValues>;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: AccountFormValues) => void;
}) {
  const form = useForm<AccountFormValues, unknown, AccountFormValues>({
    resolver: zodResolver(accountSchema),
    defaultValues: entry ? toFormValues(entry) : { ...blankAccount(), ...defaults },
  });
  const [discardOpen, setDiscardOpen] = React.useState(false);
  const errors = form.formState.errors;
  const isDirty = form.formState.isDirty;
  const watchedNote = useWatch({ control: form.control, name: 'note' });
  const noteLength = (watchedNote ?? '').trim().length;

  useBeforeUnload(open && isDirty);

  const requestClose = () => {
    if (pending) return;
    if (isDirty) {
      setDiscardOpen(true);
      return;
    }
    onOpenChange(false);
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) {
            requestClose();
            return;
          }
          onOpenChange(true);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{entry ? `编辑 @${entry.handle}` : '新增账号'}</DialogTitle>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={form.handleSubmit(onSubmit)} noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="account-handle" className="inline-flex items-center gap-1">
                  账号
                  {entry ? <Hint text="编辑时锁定账号标识；需更换账号请先移除后新增" /> : null}
                </Label>
                <Input
                  id="account-handle"
                  placeholder="@账号"
                  disabled={entry !== null || pending}
                  aria-invalid={Boolean(errors.handle)}
                  {...form.register('handle')}
                />
                <FieldError message={errors.handle?.message} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="account-category">分类</Label>
                <Controller
                  name="category"
                  control={form.control}
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange} disabled={pending}>
                      <SelectTrigger id="account-category" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {categories.map((category) => (
                          <SelectItem key={category} value={category}>
                            {categoryLabel(category, 'zh')}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldError message={errors.category?.message} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="account-user-id">用户 ID</Label>
                <Input
                  id="account-user-id"
                  inputMode="numeric"
                  placeholder="可选，纯数字"
                  disabled={pending}
                  aria-invalid={Boolean(errors.x_user_id)}
                  {...form.register('x_user_id')}
                />
                <FieldError message={errors.x_user_id?.message} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="account-evidence">证据贴文 ID</Label>
                <Input
                  id="account-evidence"
                  inputMode="numeric"
                  placeholder="可选，纯数字"
                  disabled={pending}
                  aria-invalid={Boolean(errors.evidence_post_id)}
                  {...form.register('evidence_post_id')}
                />
                <FieldError message={errors.evidence_post_id?.message} />
              </div>
            </div>
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="account-note">备注</Label>
                <span
                  className={
                    noteLength > 240 || (noteLength > 0 && noteLength < 4)
                      ? 'tone-tabular text-xs font-medium text-[var(--tone-danger-ink)]'
                      : 'tone-tabular text-xs text-[var(--tone-ink-faint)]'
                  }
                >
                  {noteLength}/240
                </span>
              </div>
              <Textarea
                id="account-note"
                placeholder="4-240 字，记录封禁依据"
                maxLength={240}
                disabled={pending}
                aria-invalid={Boolean(errors.note)}
                {...form.register('note')}
              />
              <FieldError message={errors.note?.message} />
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" disabled={pending} onClick={requestClose}>
                取消
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? (
                  <>
                    <Loader2
                      className="size-3.5 animate-spin motion-reduce:animate-none"
                      strokeWidth={1.75}
                    />
                    保存中…
                  </>
                ) : (
                  '保存并生效'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        title="放弃未保存的修改？"
        description="关闭后当前填写的内容将丢失。"
        actionLabel="放弃修改"
        onAction={() => {
          setDiscardOpen(false);
          onOpenChange(false);
        }}
      />
    </>
  );
}

export function AccountsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate({ from: '/accounts' });
  const search = useSearch({ from: '/accounts' });
  const accounts = useQuery({
    queryKey: ['accounts'],
    queryFn: ({ signal }) => getAccounts(signal),
  });

  const filter = search.q ?? '';
  const filterCategory = search.filterCategory ?? 'all';
  const [sort, setSort] = React.useState<{ field: SortField; dir: SortDir }>({
    field: 'updated_at',
    dir: 'desc',
  });
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set());
  const [editor, setEditor] = React.useState<{
    open: boolean;
    entry: AccountEntry | null;
    defaults?: Partial<AccountFormValues>;
  }>({
    open: false,
    entry: null,
  });
  const [removing, setRemoving] = React.useState<AccountEntry[] | null>(null);

  const updateSearch = (patch: Partial<typeof search>) => {
    void navigate({
      replace: true,
      search: (prev) => ({ ...prev, ...patch }),
    });
  };

  // 社区候选「转维护」：带 draft/category 跳转过来时自动打开预填的新增对话框，并清理 URL 防刷新复弹。
  const draft = search.draft ? search.draft.replace(/^@+/, '').toLowerCase() : null;
  const handledDraft = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!draft || !/^[a-z0-9_]{1,15}$/.test(draft) || handledDraft.current === draft) {
      return;
    }
    handledDraft.current = draft;
    setEditor({
      open: true,
      entry: null,
      defaults: {
        handle: draft,
        category: search.category ?? undefined,
      },
    });
    void navigate({
      replace: true,
      search: (prev) => ({ ...prev, draft: undefined, category: undefined }),
    });
  }, [draft, search.category, navigate]);

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['accounts'] }),
      queryClient.invalidateQueries({ queryKey: ['community-accounts'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
  };

  const saveMutation = useMutation({
    mutationFn: (values: AccountFormValues) =>
      saveAccount({
        handle: values.handle.trim().replace(/^@+/, '').toLowerCase(),
        category: values.category,
        x_user_id: values.x_user_id.trim() || null,
        evidence_post_id: values.evidence_post_id.trim() || null,
        note: values.note.trim(),
      }),
    onSuccess: async (data) => {
      await invalidate();
      toast.success(
        data.snapshot_version
          ? `${data.action === 'add' ? '已添加' : '已生效'}（${data.snapshot_version}）`
          : data.action === 'add'
            ? '已添加'
            : '已生效',
      );
      setEditor({ open: false, entry: null, defaults: undefined });
    },
    onError: (error) => toast.error(errorText(error)),
  });

  const removeMutation = useMutation({
    mutationFn: async (targets: AccountEntry[]) => {
      let ok = 0;
      const failed: string[] = [];
      for (const entry of targets) {
        try {
          await removeAccount(entry.handle);
          ok += 1;
        } catch {
          failed.push(entry.handle);
        }
      }
      return { ok, failed };
    },
    onSuccess: async ({ ok, failed }) => {
      await invalidate();
      setRemoving(null);
      setSelected(new Set());
      if (failed.length === 0) {
        toast.success(ok === 1 ? '已移除' : `已移除 ${ok} 个账号`);
      } else if (ok > 0) {
        toast.warning(`已移除 ${ok} 个，失败 ${failed.length} 个`);
      } else {
        toast.error('移除失败，请重试');
      }
    },
    onError: (error) => toast.error(errorText(error)),
  });

  const categories = accounts.data?.categories ?? ['scam_phishing'];
  const activeEntries = React.useMemo(
    () => (accounts.data?.entries ?? []).filter((entry) => entry.active),
    [accounts.data],
  );
  const needle = filter.trim().toLowerCase();

  const entries = React.useMemo(() => {
    const filtered = activeEntries.filter((entry) => {
      if (filterCategory !== 'all' && entry.category !== filterCategory) return false;
      if (!needle) return true;
      return (
        entry.handle.includes(needle) ||
        entry.note.toLowerCase().includes(needle) ||
        (entry.x_user_id?.includes(needle) ?? false)
      );
    });
    const mult = sort.dir === 'asc' ? 1 : -1;
    return filtered.toSorted((a, b) => {
      if (sort.field === 'handle') return a.handle.localeCompare(b.handle) * mult;
      if (sort.field === 'category') return a.category.localeCompare(b.category) * mult;
      return (a.updated_at - b.updated_at) * mult;
    });
  }, [activeEntries, filterCategory, needle, sort]);

  const toggleSort = (field: SortField) => {
    setSort((prev) =>
      prev.field === field
        ? { field, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { field, dir: field === 'updated_at' ? 'desc' : 'asc' },
    );
  };

  const visibleHandles = React.useMemo(() => entries.map((e) => e.handle), [entries]);
  const selectedEntries = React.useMemo(
    () => entries.filter((entry) => selected.has(entry.handle)),
    [entries, selected],
  );
  const allVisibleSelected =
    visibleHandles.length > 0 && visibleHandles.every((handle) => selected.has(handle));

  const toggleAllVisible = () => {
    if (allVisibleSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(visibleHandles));
    }
  };

  const toggleOne = (handle: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(handle)) next.delete(handle);
      else next.add(handle);
      return next;
    });
  };

  const hasFilters = Boolean(needle || filterCategory !== 'all');

  return (
    <section className="admin-page-enter">
      <PageHeader title="账号黑名单" count={accounts.data ? activeEntries.length : undefined}>
        <RefreshButton fetching={accounts.isFetching} onRefresh={() => void accounts.refetch()} />
        <Button onClick={() => setEditor({ open: true, entry: null })} className="gap-1.5">
          <Plus className="size-4" />
          新增
        </Button>
      </PageHeader>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <SearchInput
          value={filter}
          onChange={(value) => updateSearch({ q: value || undefined })}
          placeholder="搜账号、备注或 ID"
        />
        <Select
          value={filterCategory}
          onValueChange={(value) =>
            updateSearch({ filterCategory: value === 'all' ? undefined : value })
          }
        >
          <SelectTrigger className="w-36" aria-label="按分类筛选">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部分类</SelectItem>
            {categories.map((category) => (
              <SelectItem key={category} value={category}>
                {categoryLabel(category, 'zh')}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {hasFilters ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => updateSearch({ q: undefined, filterCategory: undefined })}
          >
            重置
          </Button>
        ) : null}
        {selectedEntries.length > 0 ? (
          <div className="ml-auto flex items-center gap-2">
            <span className="tone-tabular text-[length:var(--tone-text-sm)] text-[var(--tone-ink-secondary)]">
              已选 {selectedEntries.length} 项
            </span>
            <Button variant="destructive" size="sm" onClick={() => setRemoving(selectedEntries)}>
              <Trash2 className="size-3.5" strokeWidth={1.5} />
              批量移除
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
              取消
            </Button>
          </div>
        ) : null}
      </div>
      {accounts.isPending ? (
        <TableSkeleton rows={6} cols={6} />
      ) : accounts.isError ? (
        <LoadError error={accounts.error} onRetry={() => void accounts.refetch()} />
      ) : entries.length === 0 ? (
        <EmptyState
          variant={hasFilters ? 'search' : 'shield'}
          message={hasFilters ? '没有匹配的账号' : '维护名单为空'}
          description={
            hasFilters
              ? '可清空筛选条件重新查看维护黑名单。'
              : '新增账号后将随签名快照下发至扩展端。'
          }
          action={
            hasFilters ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => updateSearch({ q: undefined, filterCategory: undefined })}
              >
                清除筛选
              </Button>
            ) : (
              <Button size="sm" onClick={() => setEditor({ open: true, entry: null })}>
                <Plus className="size-3.5" />
                新增账号
              </Button>
            )
          }
          secondaryAction={
            !hasFilters ? (
              <Button variant="ghost" size="sm" render={<Link to="/community" />}>
                查看社区候选
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Table containerClassName="mt-4">
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <input
                  type="checkbox"
                  aria-label="全选当前列表"
                  checked={allVisibleSelected}
                  onChange={toggleAllVisible}
                  className="size-3.5 cursor-pointer accent-[var(--tone-primary)]"
                />
              </TableHead>
              <SortableHead
                label="账号"
                active={sort.field === 'handle'}
                dir={sort.dir}
                onToggle={() => toggleSort('handle')}
              />
              <SortableHead
                label="分类"
                active={sort.field === 'category'}
                dir={sort.dir}
                className="w-28"
                onToggle={() => toggleSort('category')}
              />
              <TableHead className="max-w-md">备注</TableHead>
              <TableHead className="w-20">证据</TableHead>
              <SortableHead
                label="更新"
                active={sort.field === 'updated_at'}
                dir={sort.dir}
                className="w-28"
                onToggle={() => toggleSort('updated_at')}
              />
              <TableHead className="w-28 text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => {
              const checked = selected.has(entry.handle);
              return (
                <TableRow key={entry.handle} data-state={checked ? 'selected' : undefined}>
                  <TableCell>
                    <input
                      type="checkbox"
                      aria-label={`选择 @${entry.handle}`}
                      checked={checked}
                      onChange={() => toggleOne(entry.handle)}
                      className="size-3.5 cursor-pointer accent-[var(--tone-primary)]"
                    />
                  </TableCell>
                  <TableCell>
                    <HandleLink
                      handle={entry.handle}
                      subtext={
                        entry.x_user_id ? (
                          <span className="font-mono text-xs text-[var(--tone-ink-faint)]">
                            {entry.x_user_id}
                          </span>
                        ) : null
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="text-xs font-normal">
                      {categoryLabel(entry.category, 'zh')}
                    </Badge>
                  </TableCell>
                  <TableCell
                    className="max-w-md truncate text-[var(--tone-ink-muted)]"
                    title={entry.note}
                  >
                    {entry.note}
                  </TableCell>
                  <TableCell>
                    {entry.evidence_post_id ? (
                      <a
                        href={`https://x.com/${encodeURIComponent(entry.handle)}/status/${encodeURIComponent(entry.evidence_post_id)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="tone-focus inline-flex items-center gap-1 rounded-[var(--tone-radius-sm)] text-xs font-medium text-[var(--tone-ink-secondary)] no-underline hover:text-[var(--tone-ink)] hover:underline"
                      >
                        贴文
                        <ExternalLink className="size-3" strokeWidth={1.5} />
                      </a>
                    ) : (
                      <span className="text-[var(--tone-ink-faint)]">—</span>
                    )}
                  </TableCell>
                  <TableCell
                    className="tone-tabular text-xs text-[var(--tone-ink-muted)]"
                    title={formatDateTime(entry.updated_at)}
                  >
                    {formatAgo(entry.updated_at)}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditor({ open: true, entry })}
                      >
                        编辑
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-[var(--tone-danger-ink)] hover:bg-[var(--tone-danger-soft)] hover:text-[var(--tone-danger-ink)]"
                        onClick={() => setRemoving([entry])}
                      >
                        移除
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <AccountEditorDialog
        key={editor.entry?.handle ?? `new-${editor.defaults?.handle ?? ''}`}
        entry={editor.entry}
        categories={categories}
        open={editor.open}
        pending={saveMutation.isPending}
        defaults={editor.defaults}
        onOpenChange={(open) => setEditor((prev) => ({ ...prev, open }))}
        onSubmit={(values) => saveMutation.mutate(values)}
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={
          removing && removing.length > 1
            ? `移除选中的 ${removing.length} 个账号？`
            : `移除 @${removing?.[0]?.handle ?? ''}？`
        }
        description="移除立即生效，公开名单同步更新。"
        detail={
          removing && removing.length > 1 ? (
            <div className="max-h-28 overflow-y-auto font-mono text-xs">
              {removing.map((e) => `@${e.handle}`).join('、')}
            </div>
          ) : undefined
        }
        actionLabel="确认移除"
        pendingLabel="移除中…"
        pending={removeMutation.isPending}
        onAction={() => removing && removeMutation.mutate(removing)}
      />
    </section>
  );
}
