import { categoryLabel } from '@feedsieve/shared';
import { Link } from '@tanstack/react-router';
import { ArrowLeft, ExternalLink, ShieldCheck } from 'lucide-react';
import type { AiPublicData } from '@/ai-accounts/public-page';
import type { AiSquareAudit, AiSquareEntry } from '@/ai-accounts/square';
import { AccountAvatar } from '../components/AccountAvatar';
import { InstallButtons, StoreLinks } from '../components/InstallButtons';
import { HelpIcon } from '../components/SiteHeader';
import { ToneBadge, type ToneSemanticTone } from '../components/ui/badge';
import { ToneButton } from '../components/ui/button';
import { ToneCard } from '../components/ui/card';
import { ToneCopyButton } from '../components/ui/copy-button';
import { ToneEmptyState } from '../components/ui/empty-state';
import { ToneHairlineList, ToneHairlineRow } from '../components/ui/table';
import { cn } from '../lib/utils';
import { SITE_URL, xProfileUrl } from '../site';

const FLAVOR_BADGE_TONE: Record<'ai' | 'mixed' | 'human', ToneSemanticTone> = {
  ai: 'error',
  mixed: 'warning',
  human: 'success',
};

function formatSpan(seconds: number): string {
  const hours = seconds / 3600;
  if (hours < 48) return `${Math.max(1, Math.round(hours))} 小时`;
  return `${Math.round(hours / 24)} 天`;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 绝对日期按 UTC 固定格式：SSR 与浏览器时区不同也不会水合不一致。 */
function dayString(sec: number | null | undefined): string {
  if (sec == null) return '—';
  const d = new Date(sec * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function fmtGap(sec: number | null | undefined): string {
  if (sec == null) return '—';
  if (sec < 60) return `${Math.max(1, Math.round(sec))} 秒`;
  if (sec < 3600) return `${Math.round(sec / 60)} 分钟`;
  if (sec < 86400) return `${(sec / 3600).toFixed(sec < 36000 ? 1 : 0)} 小时`;
  return `${Math.round(sec / 86400)} 天`;
}

function fmtPct(value: number | null | undefined): string {
  return value == null ? '—' : `${Math.round(value * 100)}%`;
}

function shareUrlOf(handle: string): string {
  if (typeof window !== 'undefined' && window.location?.href) {
    return window.location.href;
  }
  return `${SITE_URL}/ai/${encodeURIComponent(handle)}`;
}

/**
 * AI 回复检测公开结果页：分享出去的链接落在这里。只展示可公开的结论；其余状态引导安装扩展来确认。
 * `detail` 是广场口径的判定详情（互动指标 / 主页画像 / 回复样本），只有结论已公开时才渲染。
 */
export function AiPublicPage({
  data,
  detail = null,
}: {
  data: AiPublicData | null;
  detail?: AiSquareEntry | null;
}) {
  if (!data) {
    return (
      <div className="mx-auto max-w-[780px] px-[var(--tone-page-px)] pt-10 pb-16">
        <BackToSquare />
        <ToneCard variant="default" className="mt-4">
          <ToneEmptyState
            variant="search"
            title="账号格式无效"
            description="请检查链接中的 X 账号名是否有效。"
            action={
              <ToneButton variant="primary" size="sm" render={<Link to="/ai" />}>
                返回 AI 广场
              </ToneButton>
            }
            secondaryAction={
              <ToneButton variant="secondary" size="sm" render={<Link to="/" />}>
                返回首页
              </ToneButton>
            }
          />
        </ToneCard>
      </div>
    );
  }

  const audit = detail?.audit ?? null;
  // 只有维护者审计收录、且没有更权威的公开结论（模型/社区）时，整页走审计口径
  const maintainerOnly =
    audit != null &&
    data.state !== 'public' &&
    data.state !== 'human' &&
    data.state !== 'contested';

  if (maintainerOnly && audit) {
    const auditName = detail?.displayName || data.displayName || `@${data.handle}`;
    const auditAvatar = detail?.avatarUrl ?? data.avatarUrl;

    return (
      <div className="mx-auto max-w-[780px] px-[var(--tone-page-px)] pt-8 pb-16">
        <BackToSquare />

        <ToneCard variant="elevated" radius="xl" className="mt-4 p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-2">
            <ToneBadge
              tone="accent"
              size="sm"
              className="border-0 bg-transparent px-0 py-0"
              icon={
                <ShieldCheck
                  className="size-3"
                  strokeWidth={1.5}
                  absoluteStrokeWidth
                  aria-hidden="true"
                />
              }
            >
              维护者审计收录
            </ToneBadge>
            <ToneBadge tone="neutral" size="sm" className="border-0">
              {categoryLabel(audit.category)}
            </ToneBadge>
          </div>

          <ProfileIdentity
            name={auditName}
            handle={data.handle}
            avatar={auditAvatar}
            showHandle={true}
          />

          <div className="mt-6 rounded-[var(--tone-radius-lg)] bg-[var(--tone-bg-subtle)] p-5 [corner-shape:var(--tone-corner-shape)]">
            <div className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-secondary)]">
              收录说明
            </div>
            <p className="mt-2 text-[length:var(--tone-text-base)] leading-relaxed text-[var(--tone-ink)]">
              {audit.note}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <EvidenceLinks postIds={audit.evidencePostIds} />
              {detail?.judgedAt ? (
                <span className="tone-tabular text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                  收录时间 {dayString(detail.judgedAt)}
                </span>
              ) : null}
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <InstallButtons chromeLabel="安装 Chrome 扩展" firefoxLabel="安装 Firefox 扩展" />
            <ToneCopyButton
              value={() => shareUrlOf(data.handle)}
              label="复制链接"
              copiedLabel="已复制"
              toastMessage="已复制本页链接"
              variant="ghost"
              size="md"
            />
            <ToneButton
              variant="ghost"
              size="md"
              render={<Link to="/lists/apply" search={{ kind: 'appeal', handle: data.handle }} />}
            >
              申诉复核
            </ToneButton>
          </div>
        </ToneCard>

        <div className="mt-6">
          <BlockGuide handle={data.handle} />
        </div>

        <div className="mt-8 border-t border-[var(--tone-border-subtle)] pt-5 text-center text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
          以上内容来自维护者公开审计收录，仅供参考，不构成事实认定；认为误判可申诉。
        </div>
      </div>
    );
  }

  const name = data.displayName || `@${data.handle}`;
  const avatar = data.avatarUrl;
  const flavor = data.flavor;
  const rhythm = data.lookup.rhythm;
  const votes = data.lookup.votes;
  // 未公开（public=false）以及真人 / 争议 / 待确认状态下，一律不展示分数与样本
  const evidence = data.lookup.public && data.state === 'public' ? detail : null;
  // 档位标签跟随本页自己的公开结论（lookup），避免广场详情与页头结论不一致
  const kind: 'ai' | 'suspect' = data.lookup.verdict === 'suspect' ? 'suspect' : 'ai';
  const kicker =
    data.state === 'human' ? '社区结论' : data.state === 'contested' ? '社区投票' : 'AI 回复检测';

  return (
    <div className="mx-auto max-w-[780px] px-[var(--tone-page-px)] pt-8 pb-16">
      <BackToSquare />

      <ToneCard variant="elevated" radius="xl" className="mt-4 p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-secondary)]">
            {kicker}
          </span>
          {evidence ? <KindBadge kind={kind} /> : null}
        </div>

        <ProfileIdentity
          name={name}
          handle={data.handle}
          avatar={avatar}
          showHandle={Boolean(data.displayName)}
        />

        <div className="mt-6 rounded-[var(--tone-radius-lg)] bg-[var(--tone-bg-subtle)] p-5 [corner-shape:var(--tone-corner-shape)] sm:p-6">
          {flavor ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-secondary)]">
                  AI 倾向
                </span>
                <ToneBadge tone={FLAVOR_BADGE_TONE[flavor.tone]} size="md">
                  {flavor.level}
                </ToneBadge>
              </div>

              <div className="mt-2 flex items-baseline gap-1.5">
                <span
                  className={cn(
                    'tone-tabular text-[36px] leading-none font-semibold tracking-tight sm:text-[44px]',
                    flavor.tone === 'ai'
                      ? 'text-[var(--tone-danger-ink)]'
                      : 'text-[var(--tone-ink)]',
                  )}
                >
                  {flavor.percent}
                </span>
                <span className="text-[length:var(--tone-text-lg)] font-medium text-[var(--tone-ink-muted)]">
                  %
                </span>
              </div>

              <div
                className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[var(--tone-border)]"
                role="progressbar"
                aria-label="AI 倾向占比"
                aria-valuenow={flavor.percent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className={cn(
                    'tone-bar-grow h-full rounded-full',
                    flavor.tone === 'ai' ? 'bg-[var(--tone-danger)]' : 'bg-[var(--tone-primary)]',
                  )}
                  style={{ width: `${Math.max(0, Math.min(100, flavor.percent))}%` }}
                />
              </div>

              {data.lookup.comment ? (
                <p className="mt-4 text-[length:var(--tone-text-base)] leading-relaxed font-medium text-[var(--tone-ink)]">
                  「{data.lookup.comment}」
                </p>
              ) : null}

              <dl className="mt-5 grid grid-cols-1 gap-4 border-t border-[var(--tone-border-subtle)] pt-4 sm:grid-cols-3">
                <div>
                  <dt className="text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                    回复样本
                  </dt>
                  <dd className="tone-tabular mt-1 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)]">
                    {data.lookup.reply_count} 条{rhythm?.authors ? ` · ${rhythm.authors} 人` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                    时间跨度
                  </dt>
                  <dd className="tone-tabular mt-1 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)]">
                    {rhythm?.span ? formatSpan(rhythm.span) : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                    社区投票
                  </dt>
                  <dd className="tone-tabular mt-1 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)]">
                    {votes.ai_count} 认为 AI · {votes.human_count} 认为真人
                  </dd>
                </div>
              </dl>
            </>
          ) : data.state === 'human' ? (
            <div>
              <ToneBadge tone="success" size="md">
                真人
              </ToneBadge>
              <p className="mt-3 text-[length:var(--tone-text-base)] leading-relaxed font-medium text-[var(--tone-ink)]">
                社区投票判定为真人账号。
              </p>
              <div className="tone-tabular mt-2 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
                AI {votes.ai_count} 票 · 真人 {votes.human_count} 票
              </div>
            </div>
          ) : data.state === 'contested' ? (
            <div>
              <ToneBadge tone="warning" size="md">
                争议中
              </ToneBadge>
              <p className="mt-3 text-[length:var(--tone-text-base)] leading-relaxed font-medium text-[var(--tone-ink)]">
                票数接近，仍由社区投票决定。
              </p>
              <div className="tone-tabular mt-2 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
                AI {votes.ai_count} 票 · 真人 {votes.human_count} 票
              </div>
            </div>
          ) : data.state === 'public' ? (
            <div>
              <ToneBadge tone="error" size="md">
                社区判定为 AI
              </ToneBadge>
              <p className="mt-3 text-[length:var(--tone-text-base)] leading-relaxed font-medium text-[var(--tone-ink)]">
                暂无模型分数，结论由社区投票产生。
              </p>
              <div className="tone-tabular mt-2 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
                AI {votes.ai_count} 票 · 真人 {votes.human_count} 票
              </div>
            </div>
          ) : (
            <div>
              <ToneBadge tone="neutral" size="md">
                {data.state === 'pending' ? '待复核' : '暂无检测记录'}
              </ToneBadge>
              <p className="mt-3 text-[length:var(--tone-text-base)] leading-relaxed font-medium text-[var(--tone-ink)]">
                {data.state === 'pending'
                  ? '单次检测结果不公开，需至少两位用户复核一致。'
                  : '安装 FeedSieve 扩展后，可在该账号主页发起回复检测。'}
              </p>
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          <InstallButtons chromeLabel="安装 Chrome 扩展" firefoxLabel="安装 Firefox 扩展" />
          <ToneCopyButton
            value={() => shareUrlOf(data.handle)}
            label="复制链接"
            copiedLabel="已复制"
            toastMessage="已复制本页链接"
            variant="ghost"
            size="md"
          />
          {data.state !== 'human' ? (
            <ToneButton
              variant="ghost"
              size="md"
              render={<Link to="/lists/apply" search={{ kind: 'appeal', handle: data.handle }} />}
            >
              申诉复核
            </ToneButton>
          ) : null}
        </div>
      </ToneCard>

      {evidence ? (
        <div className="mt-8 space-y-6">
          <EvidenceSection entry={evidence} kind={kind} />
          <SamplesSection entry={evidence} />
          {audit ? <AuditPanel audit={audit} /> : null}
          <BlockGuide handle={data.handle} />
        </div>
      ) : null}

      <div className="mt-8 border-t border-[var(--tone-border-subtle)] pt-5 text-center text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
        {evidence
          ? '以上内容来自该账号的公开回复，仅供参考，不构成事实认定；认为误判可申诉。'
          : 'FeedSieve 基于账号近期公开回复进行模型评估，仅供参考，不构成事实认定。'}
      </div>
    </div>
  );
}

function EvidenceLinks({ postIds }: { postIds: readonly string[] }) {
  if (postIds.length === 0) return null;
  return (
    <>
      {postIds.map((postId, idx) => (
        <a
          key={postId}
          href={`https://x.com/i/status/${encodeURIComponent(postId)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="tone-focus inline-flex items-center gap-1 rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)] no-underline underline-offset-4 hover:underline"
        >
          <span>{postIds.length === 1 ? '查看证据帖' : `证据帖 ${idx + 1}`}</span>
          <ExternalLink
            className="size-3.5"
            strokeWidth={1.5}
            absoluteStrokeWidth
            aria-hidden="true"
          />
        </a>
      ))}
    </>
  );
}

function BackToSquare() {
  return (
    <Link
      to="/ai"
      className="tone-focus inline-flex items-center gap-1.5 rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-secondary)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)]"
    >
      <ArrowLeft className="size-3.5" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
      <span>返回 AI 广场</span>
    </Link>
  );
}

function ProfileIdentity({
  name,
  handle,
  avatar,
  showHandle,
}: {
  name: string;
  handle: string;
  avatar: string | null | undefined;
  showHandle: boolean;
}) {
  return (
    <div className="mt-5 flex items-center gap-4">
      <AccountAvatar
        url={avatar}
        name={name}
        hdSize="200x200"
        className="size-14 sm:size-16"
        fallbackClassName="text-[length:var(--tone-text-lg)]"
      />
      <div className="min-w-0 flex-1">
        <h1 className="tone-display-heading truncate text-[24px] text-[var(--tone-ink)] sm:text-[28px]">
          {name}
        </h1>
        <a
          href={xProfileUrl(handle)}
          target="_blank"
          rel="noopener noreferrer"
          className="tone-focus mt-0.5 inline-flex items-center gap-1 rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)]"
        >
          <span>{showHandle ? `@${handle}` : '在 X 上查看'}</span>
          <ExternalLink
            className="size-3.5"
            strokeWidth={1.5}
            absoluteStrokeWidth
            aria-hidden="true"
          />
        </a>
      </div>
    </div>
  );
}

function KindBadge({ kind }: { kind: AiSquareEntry['kind'] }) {
  return kind === 'ai' ? (
    <ToneBadge tone="error" size="sm">
      AI 号
    </ToneBadge>
  ) : (
    <ToneBadge tone="warning" size="sm">
      疑似 AI
    </ToneBadge>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">{label}</dt>
      <dd className="tone-tabular mt-1 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)]">
        {value}
      </dd>
    </div>
  );
}

/** 「为什么判为 AI」：只列判定用到的互动指标与投票，profile 没采到就整组隐藏（不显示 0）。 */
function EvidenceSection({ entry, kind }: { entry: AiSquareEntry; kind: 'ai' | 'suspect' }) {
  const rhythm = entry.rhythm;
  const metrics: Array<{ label: string; value: string }> = [];
  if (rhythm) {
    if (rhythm.fast != null) metrics.push({ label: '90 秒内回复', value: fmtPct(rhythm.fast) });
    if (rhythm.short != null) metrics.push({ label: '6 字以内回复', value: fmtPct(rhythm.short) });
    if (rhythm.cv != null) metrics.push({ label: '长度变异系数', value: rhythm.cv.toFixed(2) });
    if (rhythm.medianGap != null)
      metrics.push({ label: '中位回复间隔', value: fmtGap(rhythm.medianGap) });
    if (rhythm.span != null) metrics.push({ label: '回复跨度', value: formatSpan(rhythm.span) });
    if (rhythm.authors != null)
      metrics.push({ label: '回复过的博主', value: `${rhythm.authors} 人` });
  }
  metrics.push({
    label: '社区投票',
    value: `AI ${entry.votes.ai_count} · 真人 ${entry.votes.human_count}`,
  });
  metrics.push({ label: '判定时间', value: dayString(entry.judgedAt) });
  const profile = entry.profile;

  return (
    <section>
      <ToneCard variant="default" radius="lg" className="p-6">
        <div className="flex items-center gap-1.5">
          <h2 className="text-[18px] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]">
            为什么判为{kind === 'suspect' ? '疑似 AI' : ' AI'}
          </h2>
          <HelpIcon ariaLabel="判定依据说明">
            指标来自该账号最近的公开回复：90 秒内回复占比、6
            字以内回复占比、长度变异系数、中位回复间隔。
            与社区投票共同决定是否公示；这是概率判断，不构成事实认定。
          </HelpIcon>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          {rhythm ? (
            metrics.map((m) => <Metric key={m.label} label={m.label} value={m.value} />)
          ) : (
            <>
              <Metric
                label="社区投票"
                value={`AI ${entry.votes.ai_count} · 真人 ${entry.votes.human_count}`}
              />
              <Metric label="判定时间" value={dayString(entry.judgedAt)} />
            </>
          )}
        </dl>

        {profile ? (
          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-[var(--tone-border-subtle)] pt-4 sm:grid-cols-4">
            {profile.followers != null ? (
              <Metric label="粉丝" value={profile.followers.toLocaleString('en-US')} />
            ) : null}
            {profile.following != null ? (
              <Metric label="关注" value={profile.following.toLocaleString('en-US')} />
            ) : null}
            {profile.tweets != null ? (
              <Metric label="发帖" value={profile.tweets.toLocaleString('en-US')} />
            ) : null}
            {profile.joinedAt != null ? (
              <Metric label="注册" value={dayString(Math.floor(profile.joinedAt / 1000))} />
            ) : null}
            {profile.verified != null ? (
              <Metric label="蓝V" value={profile.verified ? '有' : '无'} />
            ) : null}
          </dl>
        ) : null}
      </ToneCard>
    </section>
  );
}

/** 最近回复样本：正文 ≤120 字（已由服务端截断，超出时这里补省略号）+ 原帖摘要 + 时间 + 间隔 + 查看原帖。 */
function SamplesSection({ entry }: { entry: AiSquareEntry }) {
  return (
    <section className="pt-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <h2 className="text-[18px] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]">
          最近回复
        </h2>
        <HelpIcon ariaLabel="回复样本说明">
          正文是被判定账号的公开回复原文（最多 120 字）；「间隔」是与上一条回复的时间差。
        </HelpIcon>
        {entry.replyCount > 0 ? (
          <span className="tone-tabular ml-auto text-[length:var(--tone-text-xs)] whitespace-nowrap text-[var(--tone-ink-muted)]">
            判定时读了 {entry.replyCount} 条回复
          </span>
        ) : null}
      </div>

      {entry.samples.length === 0 ? (
        <ToneEmptyState
          variant="ai"
          compact
          title="暂无回复样本"
          description="可直接前往 X 主页查看该账号近期公开回复。"
          action={
            <ToneButton
              variant="secondary"
              size="sm"
              render={
                <a href={xProfileUrl(entry.handle)} target="_blank" rel="noopener noreferrer" />
              }
            >
              在 X 上查看
              <ExternalLink
                className="size-3.5"
                strokeWidth={1.5}
                absoluteStrokeWidth
                aria-hidden="true"
              />
            </ToneButton>
          }
          className="mt-3"
        />
      ) : (
        <ToneHairlineList className="mt-4">
          {entry.samples.map((sample) => {
            const truncated = Array.from(sample.text).length >= 120;
            return (
              <ToneHairlineRow key={sample.tweetId} interactive={false} className="px-2 py-4">
                <p className="text-[length:var(--tone-text-sm)] leading-relaxed break-words text-[var(--tone-ink)]">
                  {sample.text}
                  {truncated ? '…' : ''}
                </p>
                {sample.parentText ? (
                  <p className="mt-2 border-l-2 border-[var(--tone-border)] pl-3 text-[length:var(--tone-text-sm)] leading-relaxed break-words text-[var(--tone-ink-muted)]">
                    回复原帖：{sample.parentText}
                  </p>
                ) : null}
                <div className="tone-tabular mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                  <span>{dayString(sample.postedAt)}</span>
                  {sample.gapSeconds != null ? (
                    <span>距上条 {fmtGap(sample.gapSeconds)}</span>
                  ) : null}
                  <a
                    href={sample.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tone-focus inline-flex items-center gap-1 rounded-[var(--tone-radius-sm)] font-medium text-[var(--tone-ink-secondary)] no-underline underline-offset-4 transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)] hover:underline"
                  >
                    查看原帖
                    <ExternalLink
                      className="size-3"
                      strokeWidth={1.5}
                      absoluteStrokeWidth
                      aria-hidden="true"
                    />
                  </a>
                </div>
              </ToneHairlineRow>
            );
          })}
        </ToneHairlineList>
      )}
    </section>
  );
}

/** 维护者审计说明：合并到模型/社区条目上时，补一段公开的审计理由与证据帖。 */
function AuditPanel({ audit }: { audit: AiSquareAudit }) {
  return (
    <section>
      <ToneCard variant="default" radius="lg" className="p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[18px] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]">
            维护者审计收录
          </h2>
          <ToneBadge tone="neutral" size="sm" className="border-0">
            {categoryLabel(audit.category)}
          </ToneBadge>
          <HelpIcon ariaLabel="维护者审计说明">
            这条补充说明来自维护者的公开审计：逐条核对账号的公开回复后收录，理由与证据帖公开可查。
            不构成事实认定，认为误判可申诉。
          </HelpIcon>
        </div>
        <p className="mt-3 text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
          {audit.note}
        </p>
        {audit.evidencePostIds.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
            <EvidenceLinks postIds={audit.evidencePostIds} />
          </div>
        ) : null}
      </ToneCard>
    </section>
  );
}

/** 屏蔽引导：只给复制 / 跳转 / 装扩展的便利，拉黑动作始终由用户本人在 X 上执行。 */
function BlockGuide({ handle }: { handle: string }) {
  return (
    <section>
      <ToneCard variant="default" radius="lg" className="p-6">
        <div className="flex items-center gap-1.5">
          <h2 className="text-[18px] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]">
            屏蔽此账号
          </h2>
          <HelpIcon ariaLabel="屏蔽说明">
            拉黑由你在 X 上本人操作；站点只提供复制与跳转的便利，不代你执行任何操作。
          </HelpIcon>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <ToneCopyButton
            value={`@${handle}`}
            label={`复制 @${handle}`}
            copiedLabel="已复制"
            toastMessage={`已复制 @${handle}`}
            variant="secondary"
            size="sm"
          />
          <ToneButton
            variant="primary"
            size="sm"
            render={<a href={xProfileUrl(handle)} target="_blank" rel="noopener noreferrer" />}
          >
            在 X 上打开
            <ExternalLink
              className="size-3.5"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
          </ToneButton>
          <span className="inline-flex h-[var(--tone-control-h-sm)] items-center px-1 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
            <StoreLinks label="安装扩展自动折叠" />
          </span>
        </div>
      </ToneCard>
    </section>
  );
}
