import { ArrowUpRight, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { RosterWhitelistEntry } from '../../../roster';
import { ToneButton } from '../../components/ui/button';
import { ToneCard } from '../../components/ui/card';
import { ToneEmptyState } from '../../components/ui/empty-state';
import { ToneInput } from '../../components/ui/input';
import { cn } from './../../lib/utils';
import { fmtDate, xProfileUrl } from './lists-common';

/**
 * 推荐白名单公示面板（Router-free）：
 * 客户端实时搜索 + 克制编辑风 ToneCard 网格（400x400 头像回退 + 昵称/@handle + 3 行简介 + 入册日期）。
 */
export function WhitelistPanel({ maintained }: { maintained: RosterWhitelistEntry[] }) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^@/, '');
    if (!q) return maintained;
    return maintained.filter(
      (entry) =>
        entry.handle.toLowerCase().includes(q) ||
        (entry.name?.toLowerCase().includes(q) ?? false) ||
        entry.note.toLowerCase().includes(q),
    );
  }, [maintained, query]);

  if (maintained.length === 0) {
    return (
      <ToneCard>
        <ToneEmptyState title="暂无推荐白名单账号" />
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
          type="search"
          size="sm"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          clearable
          onClear={() => setQuery('')}
          leadingIcon={
            <Search className="size-3.5" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
          }
          placeholder="搜账号、昵称或简介"
          aria-label="搜索白名单账号"
          wrapperClassName="w-full sm:w-64"
        />
      </div>

      {filtered.length === 0 ? (
        <ToneCard>
          <ToneEmptyState
            compact
            title="无匹配账号"
            description="换个关键词试试"
            action={
              <ToneButton variant="secondary" size="sm" onClick={() => setQuery('')}>
                清空搜索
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
    <a
      href={xProfileUrl(entry.handle)}
      target="_blank"
      rel="noopener noreferrer"
      className="tone-focus group block h-full rounded-[var(--tone-radius-lg)] no-underline [corner-shape:var(--tone-corner-shape)]"
    >
      <ToneCard interactive className="flex h-full flex-col p-4">
        <div className="flex items-start gap-3">
          <Avatar
            url={entry.avatar_url}
            name={entry.name ?? entry.handle}
            className="size-11 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[length:var(--tone-text-caption)] leading-snug font-medium text-[var(--tone-ink)]">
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
        </div>

        <p
          className="mt-3 line-clamp-3 text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]"
          style={{ wordBreak: 'break-word' }}
        >
          {entry.note}
        </p>

        <div className="tone-tabular mt-auto flex items-center justify-between border-t border-[var(--tone-border-subtle)] pt-3 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
          <span className="whitespace-nowrap">入册 {fmtDate(entry.added_at)}</span>
        </div>
      </ToneCard>
    </a>
  );
}

/**
 * 卡片头像：默认尝试 400x400 高清变体（pbs.twimg.com 支持换后缀），404 逐级
 * 回退 API 原图，再失败退首字母占位。
 */
function Avatar({
  url,
  name,
  className,
}: {
  url: string | undefined;
  name: string;
  className: string;
}) {
  const hd = url ? hdVariant(url) : null;
  const [stage, setStage] = useState(hd && hd !== url ? 0 : 1);
  const initial = (name.trim()[0] ?? '?').toUpperCase();

  if (!url || stage >= 2) {
    return (
      <div
        className={cn(
          'flex items-center justify-center rounded-full border border-[var(--tone-border-subtle)] bg-[var(--tone-bg-subtle)] text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-secondary)]',
          className,
        )}
        aria-hidden="true"
      >
        {initial}
      </div>
    );
  }
  return (
    <img
      src={stage === 0 && hd ? hd : url}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setStage((s) => s + 1)}
      className={cn(
        'rounded-full border border-[var(--tone-border-subtle)] bg-[var(--tone-bg-subtle)] object-cover',
        className,
      )}
    />
  );
}

function hdVariant(url: string): string {
  return url.replace(/_(?:normal|bigger|mini|\d+x\d+)(\.(?:jpe?g|png|webp|gif))$/i, '_400x400$1');
}
