import { Link } from '@tanstack/react-router';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarDays,
  CheckCircle2,
  Flame,
  Lock,
  RotateCcw,
  Shield,
  Zap,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { InstallButtons } from '../components/InstallButtons';
import { ToneBadge } from '../components/ui/badge';
import { ToneButton } from '../components/ui/button';
import { ToneCard } from '../components/ui/card';
import { ToneHairlineList, ToneHairlineRow } from '../components/ui/table';
import { ToneSegmentedControl, type ToneSegmentedOption } from '../components/ui/tabs';

type PreviewTab = 'frame' | 'ai' | 'insight' | 'block';

const PREVIEW_LABELS: Record<PreviewTab, string> = {
  frame: '只标注不隐藏',
  ai: 'AI 回复检测',
  insight: '热帖与主页',
  block: '原生拉黑',
};

const PREVIEW_OPTIONS: ReadonlyArray<ToneSegmentedOption<PreviewTab>> = [
  { value: 'frame', label: PREVIEW_LABELS.frame },
  { value: 'ai', label: PREVIEW_LABELS.ai },
  { value: 'insight', label: PREVIEW_LABELS.insight },
  { value: 'block', label: PREVIEW_LABELS.block },
];

const PREVIEW_META: Record<PreviewTab, string> = {
  frame: '本地沙箱匹配 · 仅标注不隐藏',
  ai: '多人复核达标后公开',
  insight: '仅读取页面已加载内容',
  block: '调用 X 官方原生接口',
};

const ARCH_FACTS = [
  {
    metric: 'Ed25519',
    label: '名单本地验签',
    to: '/lists/blacklist' as const,
  },
  {
    metric: '400 / 24h',
    label: '原生拉黑限额',
    to: '/guide' as const,
    hash: 'safety',
  },
  {
    metric: '0 次',
    label: '额外请求 X',
    to: '/guide' as const,
    hash: 'faq',
  },
  {
    metric: 'MIT 开源',
    label: '本地优先运行',
    to: '/lists/keywords' as const,
  },
];

const CAPABILITIES: ReadonlyArray<{
  icon: ReactNode;
  title: string;
  desc: string;
  links?: ReadonlyArray<{
    label: string;
    to:
      | '/hot'
      | '/creators'
      | '/packs'
      | '/ai'
      | '/lists/blacklist'
      | '/lists/whitelist'
      | '/lists/rescue'
      | '/lists/keywords';
  }>;
}> = [
  {
    icon: (
      <Shield
        className="size-4 shrink-0 text-[var(--tone-ink-muted)]"
        strokeWidth={1.5}
        absoluteStrokeWidth
        aria-hidden="true"
      />
    ),
    title: '只标注不隐藏',
    desc: '命中规则仅加边框与依据，确认后调用 X 原生拉黑，全端同步生效。',
  },
  {
    icon: (
      <Bot
        className="size-4 shrink-0 text-[var(--tone-ink-muted)]"
        strokeWidth={1.5}
        absoluteStrokeWidth
        aria-hidden="true"
      />
    ),
    title: 'AI 回复检测',
    desc: '评估账号近期公开回复的 AI 倾向，经多人复核后公开，支持评论区折叠。',
    links: [{ label: 'AI 广场', to: '/ai' }],
  },
  {
    icon: (
      <Flame
        className="size-4 shrink-0 text-[var(--tone-ink-muted)]"
        strokeWidth={1.5}
        absoluteStrokeWidth
        aria-hidden="true"
      />
    ),
    title: '热帖与主页分析',
    desc: '展示推文每小时增速与博主中位浏览、爆款倍数及活跃时段。',
    links: [
      { label: '热榜', to: '/hot' },
      { label: '创作者', to: '/creators' },
    ],
  },
  {
    icon: (
      <CalendarDays
        className="size-4 shrink-0 text-[var(--tone-ink-muted)]"
        strokeWidth={1.5}
        absoluteStrokeWidth
        aria-hidden="true"
      />
    ),
    title: '排期与文章辅助',
    desc: '按预设时段填入发帖空档，支持 X 文章 Markdown 排版与本地备份。',
  },
  {
    icon: (
      <Lock
        className="size-4 shrink-0 text-[var(--tone-ink-muted)]"
        strokeWidth={1.5}
        absoluteStrokeWidth
        aria-hidden="true"
      />
    ),
    title: '签名分发与公开名单',
    desc: '名单快照与词库均经 Ed25519 签名，扩展本地验签后加载。',
    links: [
      { label: '黑名单', to: '/lists/blacklist' },
      { label: '白名单', to: '/lists/whitelist' },
      { label: '抢救名单', to: '/lists/rescue' },
      { label: '开源词库', to: '/lists/keywords' },
      { label: '规则包', to: '/packs' },
    ],
  },
];

/**
 * 首页：Tone UI 编辑式品牌主页（4 段克制结构）。
 * 注意：外层 `_shell.tsx` 已挂载 `<main className="tone-vt-main">`，此处使用 `<div>` 避免嵌套 `<main>`。
 */
export default function HomePage() {
  return (
    <div className="mx-auto max-w-[1320px] px-[var(--tone-page-px)] pb-20">
      {/* 1. 居中克制 Hero + 单一交互式展示面板 */}
      <section className="mx-auto max-w-[780px] pt-14 pb-16 text-center sm:pt-18 sm:pb-20">
        <h1 className="tone-display-heading text-[28px] leading-[1.24] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)] sm:text-[44px]">
          过滤 X 信息流噪音，
          <br />
          <span className="text-[var(--tone-ink-secondary)]">
            保留值得看的<span className="whitespace-nowrap">内容</span>
          </span>
        </h1>

        <p className="mx-auto mt-4 max-w-[580px] text-[length:var(--tone-text-base)] leading-relaxed text-balance text-[var(--tone-ink-secondary)]">
          开源的 X 浏览器扩展：标注垃圾账号与 AI 回复，本地完成热帖与主页分析。
        </p>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
          <InstallButtons size="md" chromeLabel="Chrome 商店安装" firefoxLabel="Firefox 商店安装" />
          <Link
            to="/guide"
            className="tone-focus group inline-flex h-[var(--tone-control-h-md)] items-center gap-1 rounded-[var(--tone-radius-md)] px-3 text-[length:var(--tone-text-caption)] font-medium whitespace-nowrap text-[var(--tone-ink-secondary)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)]"
          >
            <span>使用指南</span>
            <ArrowRight
              className="size-3.5 transition-transform duration-[var(--tone-dur-micro)] ease-[var(--tone-ease-out)] group-hover:translate-x-0.5 motion-reduce:transform-none"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
          </Link>
        </div>

        <HeroShowcase />
      </section>

      <div className="space-y-14">
        {/* 2. 可验证的架构事实条（每格 2 行极简，移动端 2×2 十字细线对齐） */}
        <section aria-label="核心架构特性" className="mx-auto max-w-[780px]">
          <div className="grid grid-cols-2 border-y border-[var(--tone-border-subtle)] sm:grid-cols-4 sm:divide-x sm:divide-[var(--tone-border-subtle)]">
            {ARCH_FACTS.map((fact) => (
              <Link
                key={fact.label}
                to={fact.to}
                hash={fact.hash}
                className="tone-focus block border-b border-[var(--tone-border-subtle)] px-4 py-4 no-underline transition-colors duration-[var(--tone-dur-micro)] hover:bg-[var(--tone-bg-hover)] sm:border-r-0 sm:border-b-0 [&:nth-child(odd)]:border-r [&:nth-last-child(-n+2)]:border-b-0"
              >
                <div className="tone-tabular text-[length:var(--tone-text-lg)] font-semibold whitespace-nowrap text-[var(--tone-ink)]">
                  {fact.metric}
                </div>
                <div className="mt-1 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-secondary)]">
                  {fact.label}
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* 3. 核心能力：编辑式细线列表 */}
        <section aria-labelledby="capabilities-heading" className="mx-auto max-w-[780px]">
          <div className="flex items-baseline justify-between gap-4">
            <h2
              id="capabilities-heading"
              className="text-[18px] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]"
            >
              核心能力
            </h2>
            <Link
              to="/guide"
              className="tone-focus inline-flex shrink-0 items-center gap-1 rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-sm)] font-medium whitespace-nowrap text-[var(--tone-ink-secondary)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)]"
            >
              <span>完整功能说明</span>
              <ArrowRight
                className="size-3.5"
                strokeWidth={1.5}
                absoluteStrokeWidth
                aria-hidden="true"
              />
            </Link>
          </div>

          <ToneHairlineList className="mt-4">
            {CAPABILITIES.map((item) => (
              <ToneHairlineRow key={item.title} interactive={false} className="px-2 py-4">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5">{item.icon}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-[length:var(--tone-text-caption)] font-semibold text-[var(--tone-ink)]">
                        {item.title}
                      </h3>
                      {item.links && (
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[length:var(--tone-text-xs)]">
                          {item.links.map((link) => (
                            <Link
                              key={link.to}
                              to={link.to}
                              className="tone-focus rounded-[var(--tone-radius-sm)] font-medium whitespace-nowrap text-[var(--tone-ink-secondary)] no-underline underline-offset-4 transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)] hover:underline"
                            >
                              {link.label}
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                    <p className="mt-1 text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                      {item.desc}
                    </p>
                  </div>
                </div>
              </ToneHairlineRow>
            ))}
          </ToneHairlineList>
        </section>

        {/* 4. 极简收尾安装卡 */}
        <section aria-labelledby="closing-cta-heading" className="mx-auto max-w-[780px]">
          <ToneCard variant="subtle" radius="xl" className="px-6 py-10 text-center sm:px-10">
            <h2
              id="closing-cta-heading"
              className="text-[22px] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)] sm:text-[26px]"
            >
              开源免费，即装即用
            </h2>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <InstallButtons
                size="md"
                chromeLabel="Chrome 商店安装"
                firefoxLabel="Firefox 商店安装"
              />
            </div>
          </ToneCard>
        </section>
      </div>
    </div>
  );
}

/**
 * Hero 锚定的单一交互式产品预览面板：
 * 全语义 Tone UI 表面与墨色，浅/深色双模原生清晰，无静态白底截图与虚假窗口装饰。
 */
function HeroShowcase() {
  const [activeTab, setActiveTab] = useState<PreviewTab>('frame');
  const [sampleBlocked, setSampleBlocked] = useState(false);

  return (
    <ToneCard variant="elevated" radius="xl" className="mt-10 p-3 text-left sm:p-4">
      {/* 顶部控制条：移动端 2×2 网格避免裁切，桌面端单行零轨道玻璃切换 */}
      <div className="px-1 sm:flex sm:items-center sm:justify-between sm:gap-2">
        <ToneSegmentedControl
          options={PREVIEW_OPTIONS}
          value={activeTab}
          onChange={setActiveTab}
          size="sm"
          ariaLabel="产品核心能力预览"
          className="grid w-full grid-cols-2 gap-1 overflow-visible sm:inline-flex sm:w-auto"
        />
        <span className="hidden text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)] sm:inline">
          {PREVIEW_META[activeTab]}
        </span>
      </div>

      {/* 内嵌凹陷表面（无框同心内圆角 --tone-radius-lg，以表面阶差替代嵌套边框） */}
      <div
        role="region"
        aria-label={`功能预览：${PREVIEW_LABELS[activeTab]}`}
        className="mt-3 rounded-[var(--tone-radius-lg)] bg-[var(--tone-bg-subtle)] p-3.5 [corner-shape:var(--tone-corner-shape)] sm:p-5"
      >
        {activeTab === 'frame' && (
          <div key="frame" className="tab-in space-y-3">
            <div
              className={
                sampleBlocked
                  ? 'rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-surface)] p-4 [corner-shape:var(--tone-corner-shape)]'
                  : 'relative overflow-hidden rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-surface)] py-4 pr-4 pl-5 [corner-shape:var(--tone-corner-shape)]'
              }
            >
              {!sampleBlocked && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-[var(--tone-warning)]"
                />
              )}
              {sampleBlocked ? (
                <div className="flex tab-in flex-wrap items-center justify-between gap-3 py-1">
                  <div className="flex items-center gap-2 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-secondary)]">
                    <CheckCircle2
                      className="tone-check-pop size-4 shrink-0 text-[var(--tone-success-ink)]"
                      strokeWidth={1.5}
                      absoluteStrokeWidth
                      aria-hidden="true"
                    />
                    <span>已调用 X 原生 Block 屏蔽 @promo_sample_01，全端同步生效。</span>
                  </div>
                  <ToneButton
                    variant="secondary"
                    size="xs"
                    className="ml-auto shrink-0"
                    onClick={() => setSampleBlocked(false)}
                  >
                    <RotateCcw
                      className="size-3.5"
                      strokeWidth={1.5}
                      absoluteStrokeWidth
                      aria-hidden="true"
                    />
                    <span>撤销演示</span>
                  </ToneButton>
                </div>
              ) : (
                <>
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div
                      aria-hidden="true"
                      className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--tone-bg-subtle)] text-[length:var(--tone-text-xs)] font-medium text-[var(--tone-ink-secondary)]"
                    >
                      示
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)]">
                          引流账号示例
                        </span>
                        <ToneBadge tone="warning" size="sm">
                          规则命中
                        </ToneBadge>
                      </div>
                      <div className="text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                        @promo_sample_01 · 2 分钟前
                      </div>
                    </div>
                  </div>

                  <p className="mt-3 text-[length:var(--tone-text-caption)] leading-relaxed text-[var(--tone-ink)]">
                    查看主页置顶链接，限时领取内部资料与返佣入口……
                  </p>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--tone-border-subtle)] pt-3">
                    <div className="flex min-w-0 items-start gap-1.5 text-[length:var(--tone-text-xs)] leading-relaxed text-[var(--tone-warning-ink)]">
                      <AlertTriangle
                        className="mt-0.5 size-3.5 shrink-0"
                        strokeWidth={1.5}
                        absoluteStrokeWidth
                        aria-hidden="true"
                      />
                      <span>命中引流词库 · 含外部短链</span>
                    </div>
                    <ToneButton
                      variant="primary"
                      size="xs"
                      className="ml-auto shrink-0"
                      onClick={() => setSampleBlocked(true)}
                    >
                      原生拉黑
                    </ToneButton>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {activeTab === 'ai' && (
          <div key="ai" className="tab-in space-y-3">
            <div className="rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-surface)] p-4 [corner-shape:var(--tone-corner-shape)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[length:var(--tone-text-sm)]">
                  <span className="font-medium text-[var(--tone-ink)]">@reply_pattern_demo</span>
                  <span className="text-[var(--tone-ink-faint)]">·</span>
                  <span className="text-[var(--tone-ink-muted)]">近期 16 条公开回复</span>
                </div>
                <ToneBadge tone="ai" size="sm">
                  AI 倾向 84% · 疑似 AI
                </ToneBadge>
              </div>

              <p className="mt-2.5 text-[length:var(--tone-text-caption)] leading-relaxed text-[var(--tone-ink-secondary)]">
                「这是一个非常值得深入探讨的观点！从本质上讲，它不仅体现了长期主义的价值，也为行业带来了全新的思考维度。」
              </p>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--tone-border-subtle)] pt-3 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                <span>单人检测仅本人可见，多人复核一致后公开</span>
                <Link
                  to="/ai"
                  className="tone-focus inline-flex items-center gap-1 rounded-[var(--tone-radius-sm)] font-medium whitespace-nowrap text-[var(--tone-ink)] no-underline underline-offset-4 hover:underline"
                >
                  <span>查看 AI 广场</span>
                  <ArrowRight
                    className="size-3.5"
                    strokeWidth={1.5}
                    absoluteStrokeWidth
                    aria-hidden="true"
                  />
                </Link>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'insight' && (
          <div key="insight" className="tab-in space-y-3">
            <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
              <div className="rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-surface)] px-2.5 py-2.5 [corner-shape:var(--tone-corner-shape)] sm:px-3.5 sm:py-3">
                <div className="text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                  中位浏览
                </div>
                <div className="tone-tabular mt-1 text-[length:var(--tone-text-base)] font-semibold whitespace-nowrap text-[var(--tone-ink)] sm:text-[length:var(--tone-text-lg)]">
                  18.4K
                </div>
              </div>
              <div className="rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-surface)] px-2.5 py-2.5 [corner-shape:var(--tone-corner-shape)] sm:px-3.5 sm:py-3">
                <div className="text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                  3x 爆款率
                </div>
                <div className="tone-tabular mt-1 text-[length:var(--tone-text-base)] font-semibold whitespace-nowrap text-[var(--tone-ink)] sm:text-[length:var(--tone-text-lg)]">
                  14.2%
                </div>
              </div>
              <div className="rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-surface)] px-2.5 py-2.5 [corner-shape:var(--tone-corner-shape)] sm:px-3.5 sm:py-3">
                <div className="text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                  高效时段
                </div>
                <div className="tone-tabular mt-1 text-[length:var(--tone-text-base)] font-semibold whitespace-nowrap text-[var(--tone-ink)] sm:text-[length:var(--tone-text-lg)]">
                  20–22 时
                </div>
              </div>
            </div>

            <div className="rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-surface)] px-3.5 py-1 [corner-shape:var(--tone-corner-shape)]">
              <div className="divide-y divide-[var(--tone-border-subtle)] text-[length:var(--tone-text-sm)]">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <span className="truncate text-[var(--tone-ink)]">
                    长图复盘：独立工具从 0 到首批自然用户的真实渠道
                  </span>
                  <div className="tone-tabular flex shrink-0 items-center gap-2.5 whitespace-nowrap">
                    <span className="text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                      +2.6K/h
                    </span>
                    <ToneBadge tone="accent" size="sm">
                      5.4x
                    </ToneBadge>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <span className="truncate text-[var(--tone-ink)]">
                    对比 4 套开源方案后，我们为什么选择本地优先架构
                  </span>
                  <div className="tone-tabular flex shrink-0 items-center gap-2.5 whitespace-nowrap">
                    <span className="text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                      +1.4K/h
                    </span>
                    <ToneBadge tone="neutral" size="sm">
                      3.2x
                    </ToneBadge>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
              <span>内容形式均值：图文 2.8x · 引用 1.9x · 纯文 1.4x</span>
              <span>支持复制 Top 20 与导出 CSV</span>
            </div>
          </div>
        )}

        {activeTab === 'block' && (
          <div key="block" className="tab-in space-y-3">
            <div className="rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-surface)] px-4 py-1 [corner-shape:var(--tone-corner-shape)]">
              <div className="divide-y divide-[var(--tone-border-subtle)]">
                <div className="flex items-start gap-3 py-3">
                  <Shield
                    className="mt-0.5 size-4 shrink-0 text-[var(--tone-ink-muted)]"
                    strokeWidth={1.5}
                    absoluteStrokeWidth
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)]">
                      1. 关注列表与白名单本地免疫
                    </div>
                    <div className="mt-0.5 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                      执行前自动跳过已关注账号与社区白名单，避免误伤。
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-3 py-3">
                  <Zap
                    className="mt-0.5 size-4 shrink-0 text-[var(--tone-ink-muted)]"
                    strokeWidth={1.5}
                    absoluteStrokeWidth
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)]">
                      2. 每日 400 次配额与 429 自动暂停
                    </div>
                    <div className="mt-0.5 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                      操作间隔带随机抖动，遇限流响应立即退避休眠。
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-3 py-3">
                  <CheckCircle2
                    className="mt-0.5 size-4 shrink-0 text-[var(--tone-success-ink)]"
                    strokeWidth={1.5}
                    absoluteStrokeWidth
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)]">
                      3. 调用 X 原生拉黑接口
                    </div>
                    <div className="mt-0.5 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                      网页端与移动端全端同步生效，已拉黑列表支持一键撤销。
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </ToneCard>
  );
}
