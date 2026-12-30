import type {
  CommunityFilterPack,
  CommunityStarterPack,
  FilterPackRule,
} from '@feedsieve/community-lists';
import { ExternalLink, Filter, GitPullRequest, Search, Users } from 'lucide-react';
import { useDeferredValue, useMemo, useRef, useState } from 'react';
import type { CatalogPackRecord, PacksCatalogPayload } from '@/packs-catalog';
import { AccountAvatar } from '@/site/components/AccountAvatar';
import { StoreLinks } from '@/site/components/InstallButtons';
import { HelpIcon } from '@/site/components/SiteHeader';
import { ToneBadge } from '@/site/components/ui/badge';
import { ToneButton } from '@/site/components/ui/button';
import {
  ToneCard,
  ToneCardContent,
  ToneCardFooter,
  ToneCardHeader,
  ToneCardTitle,
} from '@/site/components/ui/card';
import { ToneCopyButton } from '@/site/components/ui/copy-button';
import { ToneEmptyState } from '@/site/components/ui/empty-state';
import { ToneInput } from '@/site/components/ui/input';
import { ToneSegmentedControl, type ToneSegmentedOption } from '@/site/components/ui/tabs';
import { useSearchShortcut } from '@/site/lib/use-search-shortcut';
import { ListPageHeader } from '@/site/pages/lists/lists-common';
import { GITHUB_URL, xProfileUrl } from '@/site/site';

export type PacksTab = 'all' | 'filter' | 'starter';

export interface PacksQueryState {
  tab: PacksTab;
  query: string;
}

const PREVIEW_LIMIT = 4;

const CATEGORY_LABELS: Record<string, string> = {
  traffic_impersonation: '引流与仿冒',
  crypto_spam: '币圈空投刷屏',
  marketing: '营销推广',
  engagement_farming: '复读与水贴',
  ai_slop: 'AI 批量内容',
  spoiler: '临时剧透避雷',
  topic_mute: '话题降噪',
  ai_indie_dev: 'AI 与独立开发',
  open_source: '开源与工程',
  design_product: '产品与设计',
  tech_engineering: '技术工程',
  science_research: '科研与科普',
  indie_writing: '独立写作',
  other: '其他',
};

const ACTION_LABELS: Record<'fold' | 'mark', string> = {
  fold: '默认折叠',
  mark: '默认标黄',
};

function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? category;
}

function describeRuleMatcher(rule: FilterPackRule): string {
  if (rule.phrase) return `关键词：${rule.phrase}`;
  if (rule.terms) return `有序词组：${rule.terms.join(' + ')}`;
  if (rule.regex) return `安全正则：/${rule.regex.pattern}/${rule.regex.flags ?? ''}`;
  if (rule.when) return '结构化条件组合';
  return '声明式规则';
}

/**
 * 社区包筛选纯函数（导出供单测断言）：
 * 按分类（全部 / 过滤规则包 / 关注清单）与搜索关键词（包名、简介、分类、维护者、规则或推荐账号）筛选。
 */
export function filterCatalogPacks(
  packs: readonly CatalogPackRecord[],
  options: { tab: PacksTab; query: string },
): CatalogPackRecord[] {
  const q = options.query.trim().toLowerCase().replace(/^@/, '');
  return packs.filter((record) => {
    if (options.tab !== 'all' && record.meta.kind !== options.tab) return false;
    if (!q) return true;
    const { meta, pack } = record;
    const baseText = [
      meta.id,
      meta.name.zh,
      meta.name.en ?? '',
      meta.description.zh,
      meta.description.en ?? '',
      categoryLabel(meta.category),
      meta.maintainer.name,
      meta.maintainer.handle ?? '',
    ]
      .join(' ')
      .toLowerCase();
    if (baseText.includes(q)) return true;

    if (pack.kind === 'filter') {
      return pack.rules.some(
        (rule) =>
          rule.name.zh.toLowerCase().includes(q) ||
          (rule.phrase?.toLowerCase().includes(q) ?? false) ||
          (rule.terms?.some((t) => t.toLowerCase().includes(q)) ?? false),
      );
    }
    return pack.entries.some(
      (entry) =>
        entry.handle.toLowerCase().includes(q) ||
        (entry.name?.toLowerCase().includes(q) ?? false) ||
        entry.note.toLowerCase().includes(q) ||
        (entry.tags?.some((t) => t.toLowerCase().includes(q)) ?? false),
    );
  });
}

/**
 * 社区规则包与 Starter Pack 公共目录页（/packs，Router-free）：
 * 展示封闭被动 Schema 过滤规则包与免费公益策展的一键关注清单。
 */
export function PacksPage({
  data,
  initialTab = 'all',
  initialQuery = '',
  onStateChange,
  onRetry,
}: {
  data: PacksCatalogPayload | null;
  initialTab?: PacksTab;
  initialQuery?: string;
  onStateChange?: (state: PacksQueryState) => void;
  onRetry?: () => Promise<void> | void;
}) {
  const [tab, setTab] = useState<PacksTab>(initialTab);
  const [query, setQuery] = useState(initialQuery);
  const [retrying, setRetrying] = useState(false);
  const deferredQuery = useDeferredValue(query);
  const searchRef = useRef<HTMLInputElement>(null);

  useSearchShortcut(searchRef);

  const filterCount = useMemo(
    () => (data ? data.packs.filter((p) => p.meta.kind === 'filter').length : 0),
    [data],
  );
  const starterCount = useMemo(
    () => (data ? data.packs.filter((p) => p.meta.kind === 'starter').length : 0),
    [data],
  );

  const tabOptions: ReadonlyArray<ToneSegmentedOption<PacksTab>> = useMemo(
    () => [
      { value: 'all', label: '全部', badge: data ? data.packs.length : undefined },
      { value: 'filter', label: '过滤规则包', badge: data ? filterCount : undefined },
      { value: 'starter', label: '关注清单 Starter Pack', badge: data ? starterCount : undefined },
    ],
    [data, filterCount, starterCount],
  );

  const visiblePacks = useMemo(() => {
    if (!data) return [];
    return filterCatalogPacks(data.packs, { tab, query: deferredQuery });
  }, [data, tab, deferredQuery]);

  const handleTabChange = (next: PacksTab) => {
    setTab(next);
    onStateChange?.({ tab: next, query });
  };

  const handleQueryChange = (next: string) => {
    setQuery(next);
    onStateChange?.({ tab, query: next });
  };

  const resetFilters = () => {
    setTab('all');
    setQuery('');
    onStateChange?.({ tab: 'all', query: '' });
  };

  const handleRetry = async () => {
    setRetrying(true);
    try {
      if (onRetry) await onRetry();
      else window.location.reload();
    } catch {
      window.location.reload();
    } finally {
      setRetrying(false);
    }
  };

  const headerMeta = data
    ? `过滤规则包 ${filterCount} · 关注清单 ${starterCount} · 封闭被动 Schema`
    : undefined;

  return (
    <div className="mx-auto max-w-[1120px] px-[var(--tone-page-px)] pt-8 pb-16">
      <ListPageHeader
        title="社区规则包"
        meta={headerMeta}
        help={
          <HelpIcon ariaLabel="社区规则包安全说明">
            零新增浏览器权限，所有规则包仅支持封闭被动声明式 Schema 并通过 ReDoS 静态检测。
            <br />
            第三方过滤包仅支持本地折叠或标黄，绝不自动拉黑、绝不计入社区共识票；Starter Pack
            免费公益策展、不卖推荐，且绝不自动关注。
          </HelpIcon>
        }
      />

      {!data ? (
        <ToneCard variant="default" className="mt-6">
          <ToneEmptyState
            variant="error"
            title="规则包目录加载失败"
            description="请重试或稍后再访问。"
            action={
              <ToneButton variant="primary" size="sm" loading={retrying} onClick={handleRetry}>
                重新加载
              </ToneButton>
            }
            secondaryAction={
              <ToneButton variant="secondary" size="sm" render={<a href="/" />}>
                返回首页
              </ToneButton>
            }
          />
        </ToneCard>
      ) : (
        <>
          <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <ToneSegmentedControl
              options={tabOptions}
              value={tab}
              onChange={handleTabChange}
              size="sm"
              ariaLabel="规则包类型筛选"
            />
            <div className="flex flex-wrap items-center gap-2">
              <ToneInput
                ref={searchRef}
                type="text"
                inputMode="search"
                size="sm"
                value={query}
                onChange={(e) => handleQueryChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && query) {
                    e.preventDefault();
                    handleQueryChange('');
                  }
                }}
                onClear={() => handleQueryChange('')}
                clearable
                placeholder="搜包名、分类、规则或账号（按 / 聚焦）"
                aria-label="搜索社区规则包"
                leadingIcon={
                  <Search
                    className="size-3.5"
                    strokeWidth={1.5}
                    absoluteStrokeWidth
                    aria-hidden="true"
                  />
                }
                wrapperClassName="w-full sm:w-64"
              />
              <ToneButton
                variant="secondary"
                size="sm"
                render={
                  <a
                    href={`${GITHUB_URL}/tree/main/community/packs`}
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
              >
                <GitPullRequest
                  className="size-3.5"
                  strokeWidth={1.5}
                  absoluteStrokeWidth
                  aria-hidden="true"
                />
                提交 PR 维护你的垂直包
              </ToneButton>
            </div>
          </div>

          {visiblePacks.length === 0 ? (
            <ToneCard variant="default" className="mt-6">
              <ToneEmptyState
                variant="search"
                compact
                title={query.trim() ? `没有匹配「${query.trim()}」的规则包` : '当前分类暂无收录包'}
                description="可清除筛选查看全部社区规则包与关注清单。"
                action={
                  <ToneButton variant="secondary" size="sm" onClick={resetFilters}>
                    清除筛选
                  </ToneButton>
                }
              />
            </ToneCard>
          ) : (
            <div className="mt-5 grid gap-5">
              {visiblePacks.map((record) =>
                record.pack.kind === 'filter' ? (
                  <FilterPackCard key={record.meta.id} record={record} pack={record.pack} />
                ) : (
                  <StarterPackCard key={record.meta.id} record={record} pack={record.pack} />
                ),
              )}
            </div>
          )}

          <footer className="mt-10 flex flex-col gap-2 border-t border-[var(--tone-border-subtle)] pt-5 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)] sm:flex-row sm:items-center sm:justify-between">
            <div>
              所有规则包均经封闭 Schema 与 ReDoS 门禁校验；Starter Pack
              免费公益策展、不卖推荐，任何被收录账号均可随时申请退出。
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-4">
              <a
                href={`${GITHUB_URL}/tree/main/community/packs`}
                target="_blank"
                rel="noopener noreferrer"
                className="tone-focus rounded-[var(--tone-radius-sm)] font-medium text-[var(--tone-ink)] no-underline underline-offset-4 hover:underline"
              >
                提交 PR 维护垂直包 →
              </a>
              <a
                href={`${GITHUB_URL}/issues`}
                target="_blank"
                rel="noopener noreferrer"
                className="tone-focus rounded-[var(--tone-radius-sm)] text-[var(--tone-ink-secondary)] no-underline underline-offset-4 hover:text-[var(--tone-ink)] hover:underline"
              >
                GitHub 反馈 / 退出收录
              </a>
              <StoreLinks label="安装扩展订阅" />
            </div>
          </footer>
        </>
      )}
    </div>
  );
}

function MaintainerLine({ record }: { record: CatalogPackRecord }) {
  const { maintainer, version, license } = record.meta;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
      <span>
        维护者：
        {maintainer.handle ? (
          <a
            href={xProfileUrl(maintainer.handle)}
            target="_blank"
            rel="noopener noreferrer"
            className="tone-focus rounded-[var(--tone-radius-sm)] text-[var(--tone-ink-secondary)] no-underline underline-offset-4 hover:text-[var(--tone-ink)] hover:underline"
          >
            {maintainer.name} (@{maintainer.handle})
          </a>
        ) : maintainer.url ? (
          <a
            href={maintainer.url}
            target="_blank"
            rel="noopener noreferrer"
            className="tone-focus rounded-[var(--tone-radius-sm)] text-[var(--tone-ink-secondary)] no-underline underline-offset-4 hover:text-[var(--tone-ink)] hover:underline"
          >
            {maintainer.name}
          </a>
        ) : (
          <span className="text-[var(--tone-ink-secondary)]">{maintainer.name}</span>
        )}
      </span>
      <span aria-hidden="true">·</span>
      <span className="tone-tabular font-mono">v{version}</span>
      <span aria-hidden="true">·</span>
      <span>{license}</span>
    </div>
  );
}

function FilterPackCard({
  record,
  pack,
}: {
  record: CatalogPackRecord;
  pack: CommunityFilterPack;
}) {
  const [expanded, setExpanded] = useState(false);
  const shownRules = expanded ? pack.rules : pack.rules.slice(0, PREVIEW_LIMIT);
  const hiddenCount = Math.max(0, pack.rules.length - shownRules.length);

  return (
    <ToneCard variant="default" data-pack-kind="filter" data-pack-id={pack.id}>
      <ToneCardHeader className="flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <ToneBadge
              tone="info"
              icon={
                <Filter
                  className="size-3.5"
                  strokeWidth={1.5}
                  absoluteStrokeWidth
                  aria-hidden="true"
                />
              }
            >
              过滤规则包
            </ToneBadge>
            <ToneBadge tone="neutral">{categoryLabel(pack.category)}</ToneBadge>
            <ToneBadge tone={pack.default_action === 'fold' ? 'neutral' : 'warning'}>
              {ACTION_LABELS[pack.default_action]}
            </ToneBadge>
            <span className="tone-tabular text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
              {pack.rules.length} 条规则
            </span>
          </div>
          <ToneCardTitle className="mt-2">{pack.name.zh}</ToneCardTitle>
          <MaintainerLine record={record} />
        </div>
      </ToneCardHeader>

      <ToneCardContent className="pt-3">
        <p className="text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
          {pack.description.zh}
        </p>

        <ul className="mt-4 divide-y divide-[var(--tone-border-subtle)] border-t border-[var(--tone-border-subtle)]">
          {shownRules.map((rule) => (
            <li
              key={rule.id}
              className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
            >
              <span className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)]">
                {rule.name.zh}
              </span>
              <span className="truncate font-mono text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                {describeRuleMatcher(rule)}
              </span>
            </li>
          ))}
        </ul>

        {pack.rules.length > PREVIEW_LIMIT && (
          <div className="mt-2">
            <ToneButton variant="ghost" size="sm" onClick={() => setExpanded((prev) => !prev)}>
              {expanded ? '收起预览' : `展开其余 ${hiddenCount} 条规则`}
            </ToneButton>
          </div>
        )}
      </ToneCardContent>

      <ToneCardFooter className="flex-wrap">
        <div className="flex flex-wrap items-center gap-2">
          <ToneCopyButton
            value={record.subscribe_url}
            label="复制订阅地址"
            copiedLabel="已复制订阅地址"
            toastMessage="已复制订阅地址，可在扩展「降噪 › 规则」粘贴导入"
          />
          <code className="hidden max-w-[360px] truncate rounded-[var(--tone-radius-sm)] bg-[var(--tone-bg-subtle)] px-2 py-1 font-mono text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)] md:inline-block">
            {record.subscribe_url}
          </code>
        </div>
        <a
          href={record.github_url}
          target="_blank"
          rel="noopener noreferrer"
          className="tone-focus inline-flex items-center gap-1 rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-xs)] text-[var(--tone-ink-secondary)] no-underline underline-offset-4 hover:text-[var(--tone-ink)] hover:underline"
        >
          <span>查看开源规则 JSON</span>
          <ExternalLink
            className="size-3"
            strokeWidth={1.5}
            absoluteStrokeWidth
            aria-hidden="true"
          />
        </a>
      </ToneCardFooter>
    </ToneCard>
  );
}

function StarterPackCard({
  record,
  pack,
}: {
  record: CatalogPackRecord;
  pack: CommunityStarterPack;
}) {
  const [expanded, setExpanded] = useState(false);
  const shownEntries = expanded ? pack.entries : pack.entries.slice(0, PREVIEW_LIMIT);
  const hiddenCount = Math.max(0, pack.entries.length - shownEntries.length);

  return (
    <ToneCard variant="default" data-pack-kind="starter" data-pack-id={pack.id}>
      <ToneCardHeader className="flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <ToneBadge
              tone="success"
              icon={
                <Users
                  className="size-3.5"
                  strokeWidth={1.5}
                  absoluteStrokeWidth
                  aria-hidden="true"
                />
              }
            >
              关注清单 Starter Pack
            </ToneBadge>
            <ToneBadge tone="neutral">{categoryLabel(pack.category)}</ToneBadge>
            <span className="tone-tabular text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
              {pack.entries.length} 位创作者
            </span>
          </div>
          <ToneCardTitle className="mt-2">{pack.name.zh}</ToneCardTitle>
          <MaintainerLine record={record} />
        </div>
      </ToneCardHeader>

      <ToneCardContent className="pt-3">
        <p className="text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
          {pack.description.zh}
        </p>
        <p className="mt-2 text-[length:var(--tone-text-sm)] text-[var(--tone-success-ink)]">
          {pack.pledge.statement}
        </p>

        <ul className="mt-4 divide-y divide-[var(--tone-border-subtle)] border-t border-[var(--tone-border-subtle)]">
          {shownEntries.map((entry) => (
            <li key={entry.handle} className="flex items-start justify-between gap-3 py-3">
              <div className="flex min-w-0 items-start gap-2.5">
                <AccountAvatar
                  url={entry.avatar_url}
                  name={entry.name ?? entry.handle}
                  className="size-8.5 text-[length:var(--tone-text-xs)]"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <a
                      href={xProfileUrl(entry.handle)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="tone-focus truncate rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)] no-underline underline-offset-4 hover:underline"
                    >
                      {entry.name ?? `@${entry.handle}`}
                    </a>
                    <span className="font-mono text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                      @{entry.handle}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                    {entry.note}
                  </p>
                </div>
              </div>
              <a
                href={xProfileUrl(entry.handle)}
                target="_blank"
                rel="noopener noreferrer"
                className="tone-focus shrink-0 rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-xs)] text-[var(--tone-ink-secondary)] no-underline underline-offset-4 hover:text-[var(--tone-ink)] hover:underline"
              >
                去 X 查看 →
              </a>
            </li>
          ))}
        </ul>

        {pack.entries.length > PREVIEW_LIMIT && (
          <div className="mt-2">
            <ToneButton variant="ghost" size="sm" onClick={() => setExpanded((prev) => !prev)}>
              {expanded ? '收起清单' : `展开其余 ${hiddenCount} 位创作者`}
            </ToneButton>
          </div>
        )}
      </ToneCardContent>

      <ToneCardFooter className="flex-wrap">
        <div className="flex flex-wrap items-center gap-2">
          <ToneCopyButton
            value={record.subscribe_url}
            label="复制订阅地址"
            copiedLabel="已复制订阅地址"
            toastMessage="已复制清单订阅地址，可在扩展「降噪 › 规则 › 清单」粘贴导入"
          />
          <code className="hidden max-w-[360px] truncate rounded-[var(--tone-radius-sm)] bg-[var(--tone-bg-subtle)] px-2 py-1 font-mono text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)] md:inline-block">
            {record.subscribe_url}
          </code>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {pack.x_list_url && (
            <a
              href={pack.x_list_url}
              target="_blank"
              rel="noopener noreferrer"
              className="tone-focus inline-flex items-center gap-1 rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-xs)] font-medium text-[var(--tone-ink)] no-underline underline-offset-4 hover:underline"
            >
              <span>在 X 列表查看</span>
              <ExternalLink
                className="size-3"
                strokeWidth={1.5}
                absoluteStrokeWidth
                aria-hidden="true"
              />
            </a>
          )}
          <a
            href={record.github_url}
            target="_blank"
            rel="noopener noreferrer"
            className="tone-focus inline-flex items-center gap-1 rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-xs)] text-[var(--tone-ink-secondary)] no-underline underline-offset-4 hover:text-[var(--tone-ink)] hover:underline"
          >
            <span>查看开源清单 JSON</span>
            <ExternalLink
              className="size-3"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
          </a>
        </div>
      </ToneCardFooter>
    </ToneCard>
  );
}
