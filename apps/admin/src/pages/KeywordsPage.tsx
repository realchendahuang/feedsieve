import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ChevronsDownUp, ChevronsUpDown, Loader2, Plus } from 'lucide-react';
import React from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  EmptyState,
  FieldError,
  RefreshButton,
  SearchInput,
  TableSkeleton,
} from '@/components/admin-primitives';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Hint, LoadError, Loading, PageHeader } from '@/components/layout';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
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
import {
  getDetectorConfig,
  getKeywords,
  importKeywordCatalog,
  removePack,
  removeRule,
  saveDetectorConfig,
  savePack,
  saveRule,
  type KeywordPack,
  type KeywordRule,
} from '@/lib/api';
import { errorText } from '@/lib/errors';
import { useBeforeUnload } from '@/lib/hooks';
import { cn } from '@/lib/utils';

const splitTerms = (value: string): string[] =>
  value
    .split(/[,，]/)
    .map((term) => term.trim())
    .filter(Boolean);

const packSchema = z.object({
  name_zh: z.string().refine((value) => value.trim().length > 0, '分类名称必填'),
  name_en: z.string(),
  description_zh: z.string().refine((value) => value.trim().length > 0, '分类备注必填'),
  description_en: z.string(),
  source_refs: z.string(),
});

const ruleSchema = z
  .object({
    pack_id: z.string().min(1, '选择分类'),
    phrase: z.string().refine((value) => {
      const phrase = value.trim();
      return phrase.length > 0 && phrase.length <= 80;
    }, '词组需要 1-80 字'),
    terms: z.string(),
    max_gap: z.string(),
  })
  .superRefine((values, ctx) => {
    const terms = splitTerms(values.terms);
    const gapRaw = values.max_gap.trim();
    if (!terms.length) {
      if (gapRaw.length > 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['max_gap'],
          message: '未填写分词时无需设置最大间隔',
        });
      }
      return;
    }
    if (terms.length < 2 || terms.length > 5) {
      ctx.addIssue({
        code: 'custom',
        path: ['terms'],
        message: '分词需要 2-5 个',
      });
    }
    const maxGap = Number(gapRaw);
    if (!gapRaw || !Number.isInteger(maxGap) || maxGap < 0 || maxGap > 32) {
      ctx.addIssue({
        code: 'custom',
        path: ['max_gap'],
        message: '最大间隔需为 0-32 的整数',
      });
    }
  });

type PackFormValues = z.infer<typeof packSchema>;
type RuleFormValues = z.infer<typeof ruleSchema>;

const blankPack = (): PackFormValues => ({
  name_zh: '',
  name_en: '',
  description_zh: '',
  description_en: '',
  source_refs: '',
});
const blankRule = (): RuleFormValues => ({ pack_id: '', phrase: '', terms: '', max_gap: '' });

function packToForm(pack: KeywordPack): PackFormValues {
  return {
    name_zh: pack.name_zh,
    name_en: pack.name_en,
    description_zh: pack.description_zh,
    description_en: pack.description_en,
    source_refs: pack.source_refs.join(', '),
  };
}

function ruleToForm(rule: KeywordRule): RuleFormValues {
  return {
    pack_id: rule.pack_id,
    phrase: rule.phrase,
    terms: rule.terms?.join(', ') ?? '',
    max_gap: rule.max_gap === null ? '' : String(rule.max_gap),
  };
}

type DialogShellProps = {
  open: boolean;
  title: string;
  pending: boolean;
  isDirty: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  children: React.ReactNode;
};

function DialogShell({
  open,
  title,
  pending,
  isDirty,
  onOpenChange,
  onSubmit,
  children,
}: DialogShellProps) {
  const [discardOpen, setDiscardOpen] = React.useState(false);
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
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={onSubmit} noValidate>
            {children}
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

function PackEditorDialog({
  pack,
  open,
  pending,
  onOpenChange,
  onSubmit,
}: {
  pack: KeywordPack | null;
  open: boolean;
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: PackFormValues) => void;
}) {
  const form = useForm<PackFormValues, unknown, PackFormValues>({
    resolver: zodResolver(packSchema),
    defaultValues: pack ? packToForm(pack) : blankPack(),
  });
  const errors = form.formState.errors;
  return (
    <DialogShell
      open={open}
      title={pack ? '编辑分类' : '新增分类'}
      pending={pending}
      isDirty={form.formState.isDirty}
      onOpenChange={onOpenChange}
      onSubmit={form.handleSubmit(onSubmit)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="pack-name-zh">分类名称</Label>
          <Input
            id="pack-name-zh"
            disabled={pending}
            aria-invalid={Boolean(errors.name_zh)}
            {...form.register('name_zh')}
          />
          <FieldError message={errors.name_zh?.message} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="pack-name-en">英文名称</Label>
          <Input
            id="pack-name-en"
            placeholder="可选"
            disabled={pending}
            {...form.register('name_en')}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="pack-desc-zh">分类备注</Label>
          <Input
            id="pack-desc-zh"
            disabled={pending}
            aria-invalid={Boolean(errors.description_zh)}
            {...form.register('description_zh')}
          />
          <FieldError message={errors.description_zh?.message} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="pack-desc-en">英文备注</Label>
          <Input
            id="pack-desc-en"
            placeholder="可选"
            disabled={pending}
            {...form.register('description_en')}
          />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="pack-refs">来源</Label>
        <Input
          id="pack-refs"
          placeholder="逗号分隔，可选"
          disabled={pending}
          {...form.register('source_refs')}
        />
      </div>
    </DialogShell>
  );
}

function RuleEditorDialog({
  rule,
  defaultPackId,
  packs,
  open,
  pending,
  onOpenChange,
  onSubmit,
}: {
  rule: KeywordRule | null;
  defaultPackId?: string;
  packs: readonly KeywordPack[];
  open: boolean;
  pending: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: RuleFormValues) => void;
}) {
  const form = useForm<RuleFormValues, unknown, RuleFormValues>({
    resolver: zodResolver(ruleSchema),
    defaultValues: rule
      ? ruleToForm(rule)
      : { ...blankRule(), pack_id: defaultPackId ?? packs[0]?.id ?? '' },
  });
  const errors = form.formState.errors;
  return (
    <DialogShell
      open={open}
      title={rule ? '编辑规则' : '新增规则'}
      pending={pending}
      isDirty={form.formState.isDirty}
      onOpenChange={onOpenChange}
      onSubmit={form.handleSubmit(onSubmit)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="rule-pack">分类</Label>
          <Controller
            name="pack_id"
            control={form.control}
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange} disabled={pending}>
                <SelectTrigger id="rule-pack" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {packs.map((pack) => (
                    <SelectItem key={pack.id} value={pack.id}>
                      {pack.name_zh}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          <FieldError message={errors.pack_id?.message} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="rule-phrase">词组</Label>
          <Input
            id="rule-phrase"
            maxLength={80}
            disabled={pending}
            aria-invalid={Boolean(errors.phrase)}
            {...form.register('phrase')}
          />
          <FieldError message={errors.phrase?.message} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="rule-terms">分词</Label>
          <Input
            id="rule-terms"
            placeholder="逗号分隔，2-5 个"
            disabled={pending}
            aria-invalid={Boolean(errors.terms)}
            {...form.register('terms')}
          />
          <FieldError message={errors.terms?.message} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="rule-max-gap">最大间隔</Label>
          <Input
            id="rule-max-gap"
            inputMode="numeric"
            placeholder="0-32 整数"
            disabled={pending}
            aria-invalid={Boolean(errors.max_gap)}
            {...form.register('max_gap')}
          />
          <FieldError message={errors.max_gap?.message} />
        </div>
      </div>
    </DialogShell>
  );
}

type Removal = { kind: 'pack' | 'rule'; id: string; label: string; ruleCount?: number } | null;

/** 单包内先渲染的规则条数，超出部分手动展开。 */
const RULE_PREVIEW = 50;

export function KeywordsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate({ from: '/keywords' });
  const search = useSearch({ from: '/keywords' });
  const filter = search.q ?? '';
  const view = search.view ?? 'catalog';

  const keywords = useQuery({
    queryKey: ['keywords'],
    queryFn: ({ signal }) => getKeywords(signal),
  });
  const [openIds, setOpenIds] = React.useState<string[]>([]);
  const [showAll, setShowAll] = React.useState<Record<string, boolean>>({});
  const [configDirty, setConfigDirty] = React.useState(false);
  const [packEditor, setPackEditor] = React.useState<{ open: boolean; pack: KeywordPack | null }>({
    open: false,
    pack: null,
  });
  const [ruleEditor, setRuleEditor] = React.useState<{
    open: boolean;
    rule: KeywordRule | null;
    defaultPackId?: string;
  }>({
    open: false,
    rule: null,
  });
  const [removing, setRemoving] = React.useState<Removal>(null);

  const updateSearch = (patch: Partial<typeof search>) => {
    void navigate({
      replace: true,
      search: (prev) => ({ ...prev, ...patch }),
    });
  };

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['keywords'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
  };

  const savePackMutation = useMutation({
    mutationFn: (values: PackFormValues) =>
      savePack({
        id: packEditor.pack?.id,
        name_zh: values.name_zh.trim(),
        name_en: values.name_en.trim() || values.name_zh.trim(),
        description_zh: values.description_zh.trim(),
        description_en: values.description_en.trim() || values.description_zh.trim(),
        source_refs: splitTerms(values.source_refs),
      }),
    onSuccess: async (result) => {
      await invalidate();
      toast.success(result.version ? `已生效（v${result.version}）` : '已生效');
      setPackEditor({ open: false, pack: null });
    },
    onError: (error) => toast.error(errorText(error)),
  });

  const saveRuleMutation = useMutation({
    mutationFn: (values: RuleFormValues) => {
      const terms = splitTerms(values.terms);
      return saveRule({
        id: ruleEditor.rule?.id,
        pack_id: values.pack_id,
        phrase: values.phrase.trim(),
        terms,
        max_gap: terms.length ? Number(values.max_gap.trim()) : undefined,
      });
    },
    onSuccess: async (result) => {
      await invalidate();
      toast.success(result.version ? `已生效（v${result.version}）` : '已生效');
      setRuleEditor({ open: false, rule: null });
    },
    onError: (error) => toast.error(errorText(error)),
  });

  const removeMutation = useMutation({
    mutationFn: async (target: NonNullable<Removal>) =>
      target.kind === 'pack' ? removePack(target.id) : removeRule(target.id),
    onSuccess: async () => {
      await invalidate();
      toast.success('已移除');
      setRemoving(null);
    },
    onError: (error) => toast.error(errorText(error)),
  });

  const importMutation = useMutation({
    mutationFn: importKeywordCatalog,
    onSuccess: async (result) => {
      await invalidate();
      toast.success(
        result.imported ? `已导入 ${result.packs} 分类 ${result.rules} 规则` : '无可导入内容',
      );
    },
    onError: (error) => toast.error(errorText(error)),
  });

  const activePacks = React.useMemo(
    () => (keywords.data?.packs ?? []).filter((pack) => pack.active),
    [keywords.data],
  );
  const activeRules = React.useMemo(
    () => (keywords.data?.rules ?? []).filter((rule) => rule.active),
    [keywords.data],
  );
  const rulesByPack = React.useMemo(() => {
    const map = new Map<string, KeywordRule[]>();
    for (const rule of activeRules) {
      const bucket = map.get(rule.pack_id);
      if (bucket) bucket.push(rule);
      else map.set(rule.pack_id, [rule]);
    }
    return map;
  }, [activeRules]);

  const needle = filter.trim().toLowerCase();
  const visiblePacks = React.useMemo(() => {
    if (!needle) return activePacks;
    return activePacks.filter(
      (pack) =>
        pack.name_zh.toLowerCase().includes(needle) ||
        (rulesByPack.get(pack.id) ?? []).some((rule) => rule.phrase.toLowerCase().includes(needle)),
    );
  }, [activePacks, rulesByPack, needle]);

  // 搜索时全部展开命中分类；清空搜索回到手动展开状态。
  const accordionValue = needle ? visiblePacks.map((pack) => pack.id) : openIds;
  const allExpanded = visiblePacks.length > 0 && openIds.length >= visiblePacks.length;
  const showImport = keywords.data !== undefined && activePacks.length === 0 && !needle;

  return (
    <section className="admin-page-enter">
      <PageHeader title="关键词词库" count={keywords.data ? activeRules.length : undefined}>
        <RefreshButton fetching={keywords.isFetching} onRefresh={() => void keywords.refetch()} />
        {view === 'catalog' ? (
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPackEditor({ open: true, pack: null })}
            >
              <Plus className="size-3.5" />
              新增分类
            </Button>
            <Button
              size="sm"
              disabled={activePacks.length === 0}
              onClick={() => setRuleEditor({ open: true, rule: null })}
            >
              <Plus className="size-3.5" />
              新增规则
            </Button>
          </>
        ) : null}
      </PageHeader>

      <div className="mt-5 flex flex-wrap items-center gap-2.5">
        <div
          role="tablist"
          aria-label="词库视图"
          className="inline-flex items-center gap-0.5 rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-subtle)] p-0.5"
        >
          <Button
            variant="ghost"
            size="xs"
            role="tab"
            aria-selected={view === 'catalog'}
            data-active={view === 'catalog'}
            onClick={() => updateSearch({ view: undefined })}
            className={cn(
              'admin-segment-btn px-3',
              view === 'catalog' &&
                'bg-[var(--tone-bg-surface)] text-[var(--tone-ink)] shadow-[var(--tone-shadow-xs)]',
            )}
          >
            词库目录
            {keywords.data ? (
              <span className="tone-tabular ml-1.5 text-[var(--tone-ink-faint)]">
                {activePacks.length}
              </span>
            ) : null}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            role="tab"
            aria-selected={view === 'config'}
            data-active={view === 'config'}
            onClick={() => updateSearch({ view: 'config' })}
            className={cn(
              'admin-segment-btn gap-1.5 px-3',
              view === 'config' &&
                'bg-[var(--tone-bg-surface)] text-[var(--tone-ink)] shadow-[var(--tone-shadow-xs)]',
            )}
          >
            <span>检测参数</span>
            {configDirty ? (
              <span
                aria-label="有未保存修改"
                className="inline-block size-1.5 rounded-full bg-[var(--tone-warning)]"
              />
            ) : null}
          </Button>
        </div>

        {view === 'catalog' ? (
          <>
            <SearchInput
              value={filter}
              onChange={(value) => updateSearch({ q: value || undefined })}
              placeholder="搜分类或词组"
            />
            {!needle && visiblePacks.length > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setOpenIds(allExpanded ? [] : visiblePacks.map((pack) => pack.id))}
              >
                {allExpanded ? (
                  <>
                    <ChevronsDownUp className="size-3.5" strokeWidth={1.5} />
                    收起全部
                  </>
                ) : (
                  <>
                    <ChevronsUpDown className="size-3.5" strokeWidth={1.5} />
                    展开全部
                  </>
                )}
              </Button>
            ) : null}
            {showImport ? (
              <Button
                variant="outline"
                size="sm"
                disabled={importMutation.isPending}
                onClick={() => importMutation.mutate()}
              >
                {importMutation.isPending ? '导入中…' : '导入公开词库'}
              </Button>
            ) : null}
          </>
        ) : null}
      </div>

      {view === 'config' ? (
        <DetectorConfigSection onDirtyChange={setConfigDirty} />
      ) : keywords.isPending ? (
        <TableSkeleton rows={6} cols={4} />
      ) : keywords.isError ? (
        <LoadError error={keywords.error} onRetry={() => void keywords.refetch()} />
      ) : visiblePacks.length === 0 ? (
        <EmptyState
          variant={needle ? 'search' : 'list'}
          message={needle ? '没有匹配的分类或词组' : '词库为空'}
          description={
            needle
              ? '可清除搜索重新查看全部词库分类。'
              : '可一键导入公开词库，或手动创建首个规则分类。'
          }
          action={
            needle ? (
              <Button variant="outline" size="sm" onClick={() => updateSearch({ q: undefined })}>
                清除搜索
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={importMutation.isPending}
                onClick={() => importMutation.mutate()}
              >
                {importMutation.isPending ? '导入中…' : '导入公开词库'}
              </Button>
            )
          }
          secondaryAction={
            !needle ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPackEditor({ open: true, pack: null })}
              >
                <Plus className="size-3.5" />
                新增分类
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Accordion
          type="multiple"
          className="mt-4"
          value={accordionValue}
          onValueChange={setOpenIds}
        >
          {visiblePacks.map((pack) => {
            const allPackRules = rulesByPack.get(pack.id) ?? [];
            const packRules = needle
              ? allPackRules.filter((rule) => rule.phrase.toLowerCase().includes(needle))
              : allPackRules;
            const expanded = Boolean(needle) || showAll[pack.id] || false;
            const shownRules = expanded ? packRules : packRules.slice(0, RULE_PREVIEW);
            return (
              <AccordionItem key={pack.id} value={pack.id}>
                <div className="flex items-center gap-2">
                  <AccordionTrigger className="min-w-0 flex-1 hover:no-underline">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate">{pack.name_zh}</span>
                      <Badge variant="secondary" className="tone-tabular shrink-0 text-xs">
                        {packRules.length}
                      </Badge>
                      {pack.description_zh ? (
                        <span
                          className="hidden truncate text-xs font-normal text-[var(--tone-ink-faint)] sm:inline"
                          title={pack.description_zh}
                        >
                          {pack.description_zh}
                        </span>
                      ) : null}
                    </span>
                  </AccordionTrigger>
                  <div className="flex shrink-0 gap-0.5 pl-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setRuleEditor({ open: true, rule: null, defaultPackId: pack.id })
                      }
                    >
                      + 规则
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setPackEditor({ open: true, pack })}
                    >
                      编辑
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-[var(--tone-danger-ink)] hover:bg-[var(--tone-danger-soft)] hover:text-[var(--tone-danger-ink)]"
                      disabled={removeMutation.isPending}
                      onClick={() =>
                        setRemoving({
                          kind: 'pack',
                          id: pack.id,
                          label: pack.name_zh,
                          ruleCount: allPackRules.length,
                        })
                      }
                    >
                      移除
                    </Button>
                  </div>
                </div>
                <AccordionContent>
                  {packRules.length === 0 ? (
                    <EmptyState
                      variant="list"
                      compact
                      message="该分类下暂无规则"
                      action={
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setRuleEditor({ open: true, rule: null, defaultPackId: pack.id })
                          }
                        >
                          <Plus className="size-3.5" />
                          新增规则
                        </Button>
                      }
                      className="mt-1 min-h-24 py-5"
                    />
                  ) : (
                    <>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>词组</TableHead>
                            <TableHead>分词</TableHead>
                            <TableHead className="w-20 text-right">间隔</TableHead>
                            <TableHead className="w-28 text-right">操作</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {shownRules.map((rule) => (
                            <TableRow key={rule.id}>
                              <TableCell className="font-medium text-[var(--tone-ink)]">
                                {rule.phrase}
                              </TableCell>
                              <TableCell className="text-[var(--tone-ink-muted)]">
                                {rule.terms?.length ? rule.terms.join(' · ') : '—'}
                              </TableCell>
                              <TableCell className="tone-tabular text-right text-[var(--tone-ink-muted)]">
                                {rule.max_gap ?? '—'}
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="inline-flex justify-end gap-1">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setRuleEditor({ open: true, rule })}
                                  >
                                    编辑
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-[var(--tone-danger-ink)] hover:bg-[var(--tone-danger-soft)] hover:text-[var(--tone-danger-ink)]"
                                    disabled={removeMutation.isPending}
                                    onClick={() =>
                                      setRemoving({
                                        kind: 'rule',
                                        id: rule.id,
                                        label: rule.phrase,
                                      })
                                    }
                                  >
                                    移除
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                      {packRules.length > shownRules.length ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="mt-2 w-full text-[var(--tone-ink-muted)]"
                          onClick={() => setShowAll((prev) => ({ ...prev, [pack.id]: true }))}
                        >
                          展开其余 {packRules.length - shownRules.length} 条（共 {packRules.length}{' '}
                          条）
                        </Button>
                      ) : null}
                    </>
                  )}
                </AccordionContent>
              </AccordionItem>
            );
          })}
        </Accordion>
      )}
      <PackEditorDialog
        key={packEditor.pack?.id ?? 'pack-new'}
        pack={packEditor.pack}
        open={packEditor.open}
        pending={savePackMutation.isPending}
        onOpenChange={(open) => setPackEditor((prev) => ({ ...prev, open }))}
        onSubmit={(values) => savePackMutation.mutate(values)}
      />
      <RuleEditorDialog
        key={ruleEditor.rule?.id ?? `rule-new-${ruleEditor.defaultPackId ?? ''}`}
        rule={ruleEditor.rule}
        defaultPackId={ruleEditor.defaultPackId}
        packs={activePacks}
        open={ruleEditor.open}
        pending={saveRuleMutation.isPending}
        onOpenChange={(open) => setRuleEditor((prev) => ({ ...prev, open }))}
        onSubmit={(values) => saveRuleMutation.mutate(values)}
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={
          removing?.kind === 'pack'
            ? `移除分类「${removing.label}」？`
            : `移除规则「${removing?.label}」？`
        }
        description="移除立即生效，公开词库同步更新。"
        detail={
          removing?.kind === 'pack' && removing.ruleCount
            ? `该分类下包含 ${removing.ruleCount} 条启用规则。`
            : undefined
        }
        actionLabel="确认移除"
        pendingLabel="移除中…"
        pending={removeMutation.isPending}
        onAction={() => removing && removeMutation.mutate(removing)}
      />
    </section>
  );
}

function validateDetectorJson(
  raw: string,
): { ok: true; value: unknown } | { ok: false; message: string } {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed !== null && (typeof parsed !== 'object' || Array.isArray(parsed))) {
      return { ok: false, message: '根节点必须是 JSON 对象或 null' };
    }
    return { ok: true, value: parsed };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? `JSON 语法错误：${err.message}` : '不是合法 JSON',
    };
  }
}

/** 天级判定参数：随词库发布链下发到扩展的乱码 / 词沙拉 / 组合门槛数值。 */
function DetectorConfigSection({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const queryClient = useQueryClient();
  const config = useQuery({
    queryKey: ['detector-config'],
    queryFn: ({ signal }) => getDetectorConfig(signal),
  });
  // null=未动过（跟随服务端值）；字符串=编辑中的草稿
  const [draft, setDraft] = React.useState<string | null>(null);
  const [clearConfirmOpen, setClearConfirmOpen] = React.useState(false);

  const serverValue = config.data?.detector_config ?? null;
  const pretty = React.useMemo(() => JSON.stringify(serverValue, null, 2), [serverValue]);
  const current = draft ?? pretty;
  const dirty = draft !== null && draft !== pretty;
  const validation = React.useMemo(() => validateDetectorJson(current), [current]);

  React.useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  useBeforeUnload(dirty);

  const saveMutation = useMutation({
    mutationFn: (value: unknown) => saveDetectorConfig(value),
    onSuccess: async (result, payload) => {
      await queryClient.invalidateQueries({ queryKey: ['detector-config'] });
      setDraft(null);
      setClearConfirmOpen(false);
      toast.success(
        payload === null
          ? result.version
            ? `已回退内置参数（v${result.version}）`
            : '已回退内置参数'
          : result.version
            ? `已生效（词库 v${result.version}）`
            : '已保存',
      );
    },
    onError: (error) => toast.error(errorText(error)),
  });

  return (
    <div className="mt-4 space-y-3 rounded-[var(--tone-radius-lg)] bg-[var(--tone-bg-card)] p-5 shadow-[var(--tone-shadow-border),var(--tone-shadow-card)] dark:shadow-[var(--tone-specular-top),var(--tone-shadow-border),var(--tone-shadow-card)]">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[length:var(--tone-text-caption)] font-semibold text-[var(--tone-ink)]">
          检测参数 JSON
        </h2>
        <Hint text="乱码批量号 / 词沙拉 / 组合门槛等天级参数，随词库发布链签名下发到扩展；保存后立即重发布词库。" />
        {dirty ? (
          <Badge
            variant="outline"
            className="border-[var(--tone-warning-border)] bg-[var(--tone-warning-soft)] text-xs text-[var(--tone-warning-ink)]"
          >
            未保存
          </Badge>
        ) : null}
        <div className="ml-auto flex flex-wrap gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            disabled={!validation.ok || saveMutation.isPending}
            onClick={() => {
              if (validation.ok) setDraft(JSON.stringify(validation.value, null, 2));
            }}
          >
            格式化
          </Button>
          {dirty ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={saveMutation.isPending}
              onClick={() => setDraft(null)}
            >
              放弃修改
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            className="text-[var(--tone-danger-ink)] hover:bg-[var(--tone-danger-soft)] hover:text-[var(--tone-danger-ink)]"
            disabled={saveMutation.isPending || serverValue === null}
            onClick={() => setClearConfirmOpen(true)}
          >
            清除（回退内置）
          </Button>
          <Button
            size="sm"
            disabled={saveMutation.isPending || !dirty || !validation.ok}
            onClick={() => {
              if (validation.ok) saveMutation.mutate(validation.value);
            }}
          >
            {saveMutation.isPending ? (
              <>
                <Loader2
                  className="size-3.5 animate-spin motion-reduce:animate-none"
                  strokeWidth={1.75}
                />
                发布中…
              </>
            ) : (
              '保存并发布'
            )}
          </Button>
        </div>
      </div>

      {config.isPending ? (
        <Loading rows={3} />
      ) : config.isError ? (
        <LoadError error={config.error} onRetry={() => void config.refetch()} />
      ) : (
        <>
          <Textarea
            className="min-h-64 font-mono text-xs leading-relaxed"
            spellCheck={false}
            aria-label="检测参数 JSON"
            aria-invalid={!validation.ok}
            disabled={saveMutation.isPending}
            value={current}
            onChange={(event) => setDraft(event.target.value)}
          />
          {!validation.ok ? <FieldError message={validation.message} /> : null}
        </>
      )}

      <ConfirmDialog
        open={clearConfirmOpen}
        onOpenChange={setClearConfirmOpen}
        title="清除线上检测参数？"
        description="清除后立即重发布词库，所有扩展将回退使用内置默认参数。"
        actionLabel="确认清除"
        pendingLabel="清除中…"
        pending={saveMutation.isPending}
        onAction={() => saveMutation.mutate(null)}
      />
    </div>
  );
}
