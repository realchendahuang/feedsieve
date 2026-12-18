import { formatCountZh, velocityLevel } from '@feedsieve/metrics';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  ExternalLink,
  Eye,
  Flame,
  Heart,
  MessageCircle,
  Repeat2,
  Zap,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { HotBoards, HotPost } from '@/hot';
import { AccountAvatar } from '@/site/components/AccountAvatar';
import { InstallButtons, StoreLinks } from '@/site/components/InstallButtons';
import { HelpIcon } from '@/site/components/SiteHeader';
import { ToneBadge } from '@/site/components/ui/badge';
import { ToneButton } from '@/site/components/ui/button';
import { ToneCard } from '@/site/components/ui/card';
import { ToneEmptyState } from '@/site/components/ui/empty-state';
import { ToneSegmentedControl, type ToneSegmentedOption } from '@/site/components/ui/tabs';
import { cn } from '@/site/lib/utils';
import { ListPageHeader } from '@/site/pages/lists/lists-common';
import { xPostUrl, xProfileUrl } from '@/site/site';

const PAGE_SIZE = 30;
const TWIMG_PREFIX = 'https://pbs.twimg.com/';

export type HotBoardTab = 'rising' | 'day';
export type HotLangFilter = 'all' | 'zh' | 'en';

export interface HotQueryState {
  tab: HotBoardTab;
  lang: HotLangFilter;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 固定 UTC 时间格式，确保 SSR 与浏览器端水合结果严格一致。 */
function formatUtcTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/** 相对发帖时间基于服务端 generated_at 计算，避免水合时间漂移。 */
function formatRelativeMs(createdAtMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - createdAtMs) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  return `${Math.floor(diffSec / 86400)} 天前`;
}

function formatVelocity(velocity: number | null): string | null {
  if (velocity === null || !Number.isFinite(velocity) || velocity <= 0) return null;
  const formatted = formatCountZh(Math.round(velocity));
  return formatted ? `+${formatted}/h` : null;
}

function formatBreakout(breakout: number | null): string | null {
  if (breakout === null || !Number.isFinite(breakout) || breakout < 1.5) return null;
  return `${breakout >= 10 ? Math.round(breakout) : breakout.toFixed(1)}×`;
}

/** 语言过滤口径（导出供单测断言）：zh 匹配所有中文变体，en 匹配英文及地区变体。 */
export function matchesHotLang(lang: string | undefined, filter: HotLangFilter): boolean {
  if (filter === 'all') return true;
  if (!lang) return false;
  const lower = lang.toLowerCase();
  if (filter === 'zh') return lower === 'zh' || lower.startsWith('zh-');
  return lower === 'en' || lower.startsWith('en-');
}

/** 按语言筛选热帖列表，保持原始排序与名次不变。 */
export function filterHotPosts(posts: readonly HotPost[], lang: HotLangFilter): HotPost[] {
  if (lang === 'all') return [...posts];
  return posts.filter((post) => matchesHotLang(post.lang, lang));
}

/**
 * X 实时飙升榜 & 24h 热帖（/hot，Router-free）：
 * 复用 hot.ts / GET /v1/hot 预计算数据源，支持切换榜单与语言筛选。
 */
export function HotPage({
  data,
  initialTab = 'rising',
  initialLang = 'all',
  onStateChange,
  onRetry,
}: {
  data: HotBoards | null;
  initialTab?: HotBoardTab;
  initialLang?: HotLangFilter;
  onStateChange?: (state: HotQueryState) => void;
  onRetry?: () => Promise<void> | void;
}) {
  const [tab, setTab] = useState<HotBoardTab>(initialTab);
  const [lang, setLang] = useState<HotLangFilter>(initialLang);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [retrying, setRetrying] = useState(false);

  const handleTabChange = (next: HotBoardTab) => {
    setTab(next);
    setVisibleCount(PAGE_SIZE);
    onStateChange?.({ tab: next, lang });
  };

  const handleLangChange = (next: HotLangFilter) => {
    setLang(next);
    setVisibleCount(PAGE_SIZE);
    onStateChange?.({ tab, lang: next });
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

  const sourcePosts = useMemo(
    () => (data ? (tab === 'rising' ? data.posts : data.day) : []),
    [data, tab],
  );

  const langCounts = useMemo(() => {
    let zh = 0;
    let en = 0;
    for (const post of sourcePosts) {
      if (matchesHotLang(post.lang, 'zh')) zh += 1;
      else if (matchesHotLang(post.lang, 'en')) en += 1;
    }
    return { all: sourcePosts.length, zh, en };
  }, [sourcePosts]);

  const filteredPosts = useMemo(() => filterHotPosts(sourcePosts, lang), [sourcePosts, lang]);
  const visiblePosts = useMemo(
    () => filteredPosts.slice(0, visibleCount),
    [filteredPosts, visibleCount],
  );
  const remaining = Math.max(0, filteredPosts.length - visiblePosts.length);

  const tabOptions = useMemo<ReadonlyArray<ToneSegmentedOption<HotBoardTab>>>(
    () => [
      { value: 'rising', label: '实时飙升', count: data?.posts.length ?? 0 },
      { value: 'day', label: '24h 热帖', count: data?.day.length ?? 0 },
    ],
    [data],
  );

  const langOptions = useMemo<ReadonlyArray<ToneSegmentedOption<HotLangFilter>>>(
    () => [
      { value: 'all', label: '全部', count: langCounts.all },
      { value: 'zh', label: '中文', count: langCounts.zh },
      { value: 'en', label: '英文', count: langCounts.en },
    ],
    [langCounts],
  );

  const headerMeta = data
    ? `实时飙升 ${data.posts.length} 条 · 24h 热帖 ${data.day.length} 条 · 更新于 ${formatUtcTime(data.generated_at)}`
    : undefined;

  return (
    <div className="mx-auto max-w-[1120px] px-[var(--tone-page-px)] pt-8 pb-16">
      <ListPageHeader
        title="X 热榜"
        meta={headerMeta}
        help={
          <HelpIcon ariaLabel="X 热榜说明">
            基于匿名聚合公开帖子指标每 5 分钟自动重算，不含上报者 X 账号或安装 ID。
            <br />
            「实时飙升」按近期每小时浏览增速与破圈倍数综合排序；「24h 热帖」按近 24
            小时总浏览排序。社区黑名单作者与引流话术已自动过滤。
          </HelpIcon>
        }
      />

      {!data ? (
        <ToneCard variant="default" className="mt-6">
          <ToneEmptyState
            variant="error"
            title="热榜数据加载失败"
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
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <ToneSegmentedControl
              options={tabOptions}
              value={tab}
              onChange={handleTabChange}
              size="sm"
              ariaLabel="切换榜单"
            />
            <ToneSegmentedControl
              options={langOptions}
              value={lang}
              onChange={handleLangChange}
              size="sm"
              ariaLabel="按语言筛选"
            />
          </div>

          {sourcePosts.length === 0 ? (
            <ToneCard variant="default" className="mt-6">
              <ToneEmptyState
                variant="list"
                title={tab === 'rising' ? '当前暂无飙升热帖' : '当前暂无 24h 热帖'}
                description="热榜由匿名公开观测聚合生成，安装扩展正常浏览即可参与贡献。"
              >
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <InstallButtons
                    size="sm"
                    chromeLabel="Chrome 商店安装"
                    firefoxLabel="Firefox 商店安装"
                  />
                </div>
              </ToneEmptyState>
            </ToneCard>
          ) : filteredPosts.length === 0 ? (
            <ToneCard variant="default" className="mt-6">
              <ToneEmptyState
                variant="search"
                compact
                title={`当前「${lang === 'zh' ? '中文' : '英文'}」筛选下暂无热帖`}
                description="可切回全部语言查看完整榜单。"
                action={
                  <ToneButton variant="secondary" size="sm" onClick={() => handleLangChange('all')}>
                    查看全部语言
                  </ToneButton>
                }
              />
            </ToneCard>
          ) : (
            <>
              <ol
                className="mt-5 space-y-3"
                aria-label={tab === 'rising' ? '实时飙升榜' : '24h 热帖榜'}
              >
                {visiblePosts.map((post) => (
                  <HotPostRow key={`${tab}-${post.postId}`} post={post} nowMs={data.generated_at} />
                ))}
              </ol>

              {remaining > 0 ? (
                <div className="mt-8 flex flex-col items-center justify-center gap-3 border-t border-[var(--tone-border-subtle)] pt-6 sm:flex-row">
                  <span className="tone-tabular text-[length:var(--tone-text-sm)] whitespace-nowrap text-[var(--tone-ink-muted)]">
                    已展示 {visiblePosts.length} / {filteredPosts.length} 条
                  </span>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <ToneButton
                      variant="secondary"
                      size="sm"
                      onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                    >
                      加载更多（剩余 {remaining} 条）
                    </ToneButton>
                    <ToneButton
                      variant="ghost"
                      size="sm"
                      onClick={() => setVisibleCount(filteredPosts.length)}
                    >
                      展开全部
                    </ToneButton>
                  </div>
                </div>
              ) : filteredPosts.length > PAGE_SIZE ? (
                <div className="tone-tabular mt-6 text-center text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
                  已展示全部 {filteredPosts.length} 条
                </div>
              ) : null}
            </>
          )}

          <footer className="mt-10 flex flex-col gap-2 border-t border-[var(--tone-border-subtle)] pt-5 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)] sm:flex-row sm:items-center sm:justify-between">
            <div>数据为匿名聚合公开指标，每 5 分钟自动更新。</div>
            <div className="flex shrink-0 flex-wrap items-center gap-4">
              <StoreLinks label="安装扩展在 X 实时看增速" />
            </div>
          </footer>
        </>
      )}
    </div>
  );
}

function RankDeltaBadge({ delta }: { delta: number | null }) {
  if (delta === null) {
    return (
      <span className="text-[length:var(--tone-text-xs)] font-medium text-[var(--tone-ink-muted)]">
        新
      </span>
    );
  }
  if (delta > 0) {
    return (
      <span
        className="tone-tabular inline-flex items-center gap-0.5 text-[length:var(--tone-text-xs)] font-medium text-[var(--tone-success-ink)]"
        aria-label={`上升 ${delta} 名`}
      >
        <ArrowUp className="size-3" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
        {delta}
      </span>
    );
  }
  if (delta < 0) {
    return (
      <span
        className="tone-tabular inline-flex items-center gap-0.5 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-faint)]"
        aria-label={`下降 ${Math.abs(delta)} 名`}
      >
        <ArrowDown className="size-3" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
        {Math.abs(delta)}
      </span>
    );
  }
  return null;
}

function HotPostRow({ post, nowMs }: { post: HotPost; nowMs: number }) {
  const name = post.displayName || `@${post.handle}`;
  const velText = formatVelocity(post.velocity);
  const velLevel = velocityLevel(post.velocity);
  const breakoutText = formatBreakout(post.breakout);
  const safeMediaUrl =
    post.mediaUrl && post.mediaUrl.startsWith(TWIMG_PREFIX) ? post.mediaUrl : null;
  const postUrl = xPostUrl(post.handle, post.postId);

  return (
    <li>
      <ToneCard
        variant="default"
        radius="lg"
        className="tone-card-interactive px-4 py-4 hover:border-[var(--tone-border-strong)] sm:px-5"
      >
        <div className="flex items-start gap-3 sm:gap-4">
          {/* 排名列 */}
          <div className="flex w-9 shrink-0 flex-col items-center pt-0.5 sm:w-10">
            <span
              className={cn(
                'tone-tabular text-[length:var(--tone-text-base)] leading-none font-semibold',
                post.rank <= 3 ? 'text-[var(--tone-ink)]' : 'text-[var(--tone-ink-muted)]',
              )}
            >
              {post.rank}
            </span>
            <div className="mt-1">
              <RankDeltaBadge delta={post.rankDelta} />
            </div>
          </div>

          {/* 主内容列 */}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <AccountAvatar
                  url={post.avatarUrl}
                  name={name}
                  hdSize="200x200"
                  className="size-9"
                  fallbackClassName="text-[length:var(--tone-text-sm)]"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <a
                      href={xProfileUrl(post.handle)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="tone-focus truncate rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)] no-underline underline-offset-4 hover:underline"
                    >
                      {name}
                    </a>
                    {post.followers != null && post.followers > 0 ? (
                      <span className="tone-tabular hidden shrink-0 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)] sm:inline">
                        {formatCountZh(post.followers)} 粉
                      </span>
                    ) : null}
                  </div>
                  <div className="tone-tabular flex items-center gap-1.5 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                    <span className="truncate">@{post.handle}</span>
                    <span aria-hidden="true" className="text-[var(--tone-ink-faint)]">
                      ·
                    </span>
                    <span className="shrink-0">{formatRelativeMs(post.createdAt, nowMs)}</span>
                  </div>
                </div>
              </div>

              {/* 流速与破圈倍数 */}
              <div className="tone-tabular flex shrink-0 flex-wrap items-center gap-1.5">
                {velText ? (
                  velLevel === 'rocket' ? (
                    <ToneBadge
                      tone="error"
                      size="sm"
                      icon={
                        <Zap
                          className="size-3"
                          strokeWidth={1.5}
                          absoluteStrokeWidth
                          aria-hidden="true"
                        />
                      }
                    >
                      {velText}
                    </ToneBadge>
                  ) : velLevel === 'hot' ? (
                    <ToneBadge
                      tone="warning"
                      size="sm"
                      icon={
                        <Flame
                          className="size-3"
                          strokeWidth={1.5}
                          absoluteStrokeWidth
                          aria-hidden="true"
                        />
                      }
                    >
                      {velText}
                    </ToneBadge>
                  ) : (
                    <ToneBadge tone="neutral" size="sm">
                      {velText}
                    </ToneBadge>
                  )
                ) : null}
                {breakoutText ? (
                  <ToneBadge tone="accent" size="sm">
                    {`${breakoutText} 破圈`}
                  </ToneBadge>
                ) : null}
              </div>
            </div>

            {/* 帖子正文 + 可选缩略图 */}
            <div className="mt-3 flex items-start justify-between gap-4">
              <a
                href={postUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tone-focus block min-w-0 flex-1 rounded-[var(--tone-radius-sm)] no-underline"
              >
                <p className="line-clamp-3 text-[length:var(--tone-text-caption)] leading-relaxed text-[var(--tone-ink)] transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink-secondary)]">
                  {post.snippet || '查看 X 原帖内容'}
                </p>
              </a>
              {safeMediaUrl ? (
                <a
                  href={postUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="查看帖子配图"
                  className="tone-focus hidden shrink-0 overflow-hidden rounded-[var(--tone-radius-md)] border border-[var(--tone-border-subtle)] bg-[var(--tone-bg-subtle)] [corner-shape:var(--tone-corner-shape)] sm:block"
                >
                  <img
                    src={safeMediaUrl}
                    alt=""
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="size-16 object-cover"
                  />
                </a>
              ) : null}
            </div>

            {/* 互动指标 + 直达 X 原帖 */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--tone-border-subtle)] pt-3">
              <div className="tone-tabular flex flex-wrap items-center gap-x-4 gap-y-1 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                <span className="inline-flex items-center gap-1" title="浏览">
                  <Eye
                    className="size-3.5"
                    strokeWidth={1.5}
                    absoluteStrokeWidth
                    aria-hidden="true"
                  />
                  <span>{formatCountZh(post.views)}</span>
                </span>
                {post.likes != null ? (
                  <span className="inline-flex items-center gap-1" title="点赞">
                    <Heart
                      className="size-3.5"
                      strokeWidth={1.5}
                      absoluteStrokeWidth
                      aria-hidden="true"
                    />
                    <span>{formatCountZh(post.likes)}</span>
                  </span>
                ) : null}
                {post.retweets != null ? (
                  <span className="inline-flex items-center gap-1" title="转发">
                    <Repeat2
                      className="size-3.5"
                      strokeWidth={1.5}
                      absoluteStrokeWidth
                      aria-hidden="true"
                    />
                    <span>{formatCountZh(post.retweets)}</span>
                  </span>
                ) : null}
                {post.replies != null ? (
                  <span className="inline-flex items-center gap-1" title="回复">
                    <MessageCircle
                      className="size-3.5"
                      strokeWidth={1.5}
                      absoluteStrokeWidth
                      aria-hidden="true"
                    />
                    <span>{formatCountZh(post.replies)}</span>
                  </span>
                ) : null}
                {post.bookmarks != null ? (
                  <span className="inline-flex items-center gap-1" title="收藏">
                    <Bookmark
                      className="size-3.5"
                      strokeWidth={1.5}
                      absoluteStrokeWidth
                      aria-hidden="true"
                    />
                    <span>{formatCountZh(post.bookmarks)}</span>
                  </span>
                ) : null}
              </div>

              <a
                href={postUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tone-focus inline-flex shrink-0 items-center gap-1 rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-xs)] font-medium whitespace-nowrap text-[var(--tone-ink-secondary)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)]"
              >
                <span>查看原帖</span>
                <ExternalLink
                  className="size-3"
                  strokeWidth={1.5}
                  absoluteStrokeWidth
                  aria-hidden="true"
                />
              </a>
            </div>
          </div>
        </div>
      </ToneCard>
    </li>
  );
}
