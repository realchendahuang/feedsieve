import { ArrowUpRight, Search } from 'lucide-react';
import { useDeferredValue, useMemo, useRef, useState } from 'react';
import type { RosterWhitelistEntry } from '../../../roster';
import { AccountAvatar } from '../../components/AccountAvatar';
import { ToneButton } from '../../components/ui/button';
import { ToneCard } from '../../components/ui/card';
import { ToneCopyButton } from '../../components/ui/copy-button';
import { ToneEmptyState } from '../../components/ui/empty-state';
import { ToneInput } from '../../components/ui/input';
import { useSearchShortcut } from '../../lib/use-search-shortcut';
import { fmtDate, xProfileUrl } from './lists-common';

/**
 * 推荐白名单公示面板（Router-free）：
 * 客户端实时搜索（支持 URL 同步 + `/` 聚焦）+ 克制编辑风 ToneCard 网格。
 */
export function WhitelistPanel({
  maintained,
  initialQuery = '',
  onQueryChange,
}: {
  maintained: RosterWhitelistEntry[];
  initialQuery?: string;
  onQueryChange?: (query: string) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const deferredQuery = useDeferredValue(query);
  const searchRef = useRef<HTMLInputElement>(null);

  useSearchShortcut(searchRef);

  const handleQueryChange = (next: string) => {
    setQuery(next);
    onQueryChange?.(next);
  };

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase().replace(/^@/, '');
    if (!q) return maintained;
    return maintained.filter(
      (entry) =>
        entry.handle.toLowerCase().includes(q) ||
        (entry.name?.toLowerCase().includes(q) ?? false) ||
        entry.note.toLowerCase().includes(q),
    );
  }, [maintained, deferredQuery]);

  if (maintained.length === 0) {
    return (
      <ToneCard>
        <ToneEmptyState
          variant="shield"
          title="暂无推荐白名单账号"
          description="可提交优质创作者申请入册，或先浏览社区抢救记录。"
          action={
            <ToneButton
              variant="primary"
              size="sm"
              render={<a href="/lists/apply?kind=whitelist" />}
            >
              申请入册
            </ToneButton>
          }
          secondaryAction={
            <ToneButton variant="secondary" size="sm" render={<a href="/lists/rescue" />}>
              查看社区抢救
            </ToneButton>
          }
        />
      </ToneCard>
    );
  }

  const hasQuery = query.trim().length > 0;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="tone-tabular text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
          {hasQuery
            ? `匹配 ${filtered.length} / ${maintained.length} 位`
            : `共 ${maintained.length} 位推荐账号`}
        </div>
        <ToneInput
          ref={searchRef}
          type="search"
          size="sm"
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
            <Search className="size-3.5" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
          }
          placeholder="搜账号、昵称或简介（按 / 聚焦）"
          aria-label="搜索白名单账号"
          wrapperClassName="w-full sm:w-64"
        />
      </div>

      {filtered.length === 0 ? (
        <ToneCard>
          <ToneEmptyState
            variant="search"
            compact
            title={`没有匹配「${query.trim()}」的账号`}
            description="可清空搜索查看全部推荐账号，或提名该账号申请入册。"
            action={
              <ToneButton variant="secondary" size="sm" onClick={() => handleQueryChange('')}>
                清空搜索
              </ToneButton>
            }
            secondaryAction={
              <ToneButton
                variant="ghost"
                size="sm"
                render={
                  <a
                    href={`/lists/apply?kind=whitelist&handle=${encodeURIComponent(query.trim().replace(/^@+/, ''))}`}
                  />
                }
              >
                推荐入册
              </ToneButton>
            }
          />
        </ToneCard>
      ) : (
        <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((entry) => (
            <WhitelistCard key={entry.handle} entry={entry} />
          ))}
        </section>
      )}
    </div>
  );
}

function WhitelistCard({ entry }: { entry: RosterWhitelistEntry }) {
  return (
    <article className="h-full">
      <ToneCard interactive className="group flex h-full flex-col p-4">
        <a
          href={xProfileUrl(entry.handle)}
          target="_blank"
          rel="noopener noreferrer"
          className="tone-focus flex items-start gap-3 rounded-[var(--tone-radius-sm)] no-underline"
        >
          <AccountAvatar
            url={entry.avatar_url}
            name={entry.name ?? entry.handle}
            hdSize="400x400"
            className="size-11"
            fallbackClassName="text-[length:var(--tone-text-sm)]"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[length:var(--tone-text-caption)] leading-snug font-medium text-[var(--tone-ink)] group-hover:underline group-hover:underline-offset-4">
                {entry.name ?? `@${entry.handle}`}
              </span>
              <ArrowUpRight
                className="size-3.5 shrink-0 text-[var(--tone-ink-faint)] transition-colors duration-[var(--tone-dur-micro)] group-hover:text-[var(--tone-ink)]"
                strokeWidth={1.5}
                absoluteStrokeWidth
                aria-hidden="true"
              />
            </div>
            <div className="mt-0.5 truncate text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)] transition-colors duration-[var(--tone-dur-micro)] group-hover:text-[var(--tone-ink)]">
              @{entry.handle}
            </div>
          </div>
        </a>

        <p
          className="mt-3 line-clamp-3 text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]"
          style={{ wordBreak: 'break-word' }}
        >
          {entry.note}
        </p>

        <div className="tone-tabular mt-auto flex items-center justify-between gap-2 border-t border-[var(--tone-border-subtle)] pt-3 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
          <span className="whitespace-nowrap">入册 {fmtDate(entry.added_at)}</span>
          <ToneCopyButton
            value={`@${entry.handle}`}
            variant="ghost"
            size="icon-xs"
            aria-label={`复制 @${entry.handle}`}
            title="复制 handle"
            toastMessage={`已复制 @${entry.handle}`}
          />
        </div>
      </ToneCard>
    </article>
  );
}
