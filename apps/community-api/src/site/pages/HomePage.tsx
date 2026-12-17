import { Link } from '@tanstack/react-router';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Flame,
  Lock,
  RotateCcw,
  Shield,
  XCircle,
  Zap,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { InstallButtons } from '../components/InstallButtons';
import { ToneBadge, ToneStatusIcon } from '../components/ui/badge';
import { ToneButton } from '../components/ui/button';
import { ToneCard } from '../components/ui/card';
import {
  ToneHairlineList,
  ToneHairlineRow,
  ToneTable,
  ToneTableBody,
  ToneTableCell,
  ToneTableHead,
  ToneTableHeader,
  ToneTableRow,
} from '../components/ui/table';
import { ToneSegmentedControl, type ToneSegmentedOption } from '../components/ui/tabs';
import { GITHUB_URL } from '../site';
import { WeeklyPicks } from './WeeklyPicks';

type PreviewTab = 'frame' | 'ai' | 'insight' | 'block';

const PREVIEW_LABELS: Record<PreviewTab, string> = {
  frame: '只框不藏',
  ai: 'AI 味识别',
  insight: '热帖与洞察',
  block: '原生 Block',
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
    label: '名单签名校验',
    detail: '公开黑名单与词库本地验签',
    to: '/lists/blacklist' as const,
  },
  {
    metric: '400 / 24h',
    label: '原生拉黑配额',
    detail: '随机抖动与 429 自动暂停',
    to: '/guide' as const,
    hash: 'safety',
  },
  {
    metric: '0 次',
    label: '额外请求 X',
    detail: '只读页面已加载数据，不滚动',
    to: '/guide' as const,
    hash: 'faq',
  },
  {
    metric: '100% 开源',
    label: '本地优先架构',
    detail: '凭证与浏览记录永不出设备',
    to: '/lists/keywords' as const,
  },
];

const CAPABILITIES: ReadonlyArray<{
  icon: ReactNode;
  title: string;
  desc: string;
  links?: ReadonlyArray<{
    label: string;
    to: '/ai' | '/lists/blacklist' | '/lists/whitelist' | '/lists/rescue' | '/lists/keywords';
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
    title: '只框不藏与原生拉黑',
    desc: '高置信垃圾账号以边框标出并附带命中依据，不暗中隐藏推文；确认后调用 X 原生 Block 接口，电脑与移动端同步生效。',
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
    title: 'AI 味识别与多人复核',
    desc: '读取账号近期公开回复评估 AI 生成倾向；单人检测仅本人可见，多人复核重合后进入公开名单，评论区支持按需折叠。',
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
    title: '热帖流速与主页洞察',
    desc: '实时显示推文每小时浏览增速，汇总近期刷到的高热内容；打开任意博主主页即可查看中位浏览、爆款倍数、内容形式与时段分布。',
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
    title: '发帖排期与文章辅助',
    desc: '按预设时段或固定间隔一键填入下一个发帖空档，支持本地草稿排序，以及 X 文章编辑器的 Markdown 排版与本机备份。',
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
    desc: '黑名单快照与规则词库均附带 Ed25519 数字签名，扩展在本地使用预置公钥校验通过后才加载，杜绝中间人篡改。',
    links: [
      { label: '黑名单', to: '/lists/blacklist' },
      { label: '白名单', to: '/lists/whitelist' },
      { label: '抢救名单', to: '/lists/rescue' },
      { label: '开源词库', to: '/lists/keywords' },
    ],
  },
];

const COMPARISON_ROWS: ReadonlyArray<{
  dimension: string;
  legacy: string;
  feedsieve: string;
}> = [
  {
    dimension: '清理效果',
    legacy: '仅在当前浏览器隐藏节点，移动端仍可见',
    feedsieve: '调用 X 原生 Block 接口，全端同步生效',
  },
  {
    dimension: '账号安全',
    legacy: '无节制高频请求，易触发官方限流',
    feedsieve: '每日 400 次配额、随机间隔与 429 自动暂停',
  },
  {
    dimension: '内容透明',
    legacy: '直接隐藏推文，无法核查是否误判',
    feedsieve: '只框不藏，展示命中依据，判断权归你',
  },
  {
    dimension: '取数方式',
    legacy: '自动滚动翻页或代发接口请求，存在风控风险',
    feedsieve: '仅读取页面已加载内容，零额外请求 X',
  },
  {
    dimension: '误伤保护',
    legacy: '误判后难以排查与恢复',
    feedsieve: '关注列表自动免疫、一键撤销与社区申诉',
  },
];

/**
 * 首页：Tone UI v1.2 编辑式品牌主页（对齐 tonenote.chendahuang.com/zh/ai）。
 * 注意：外层 `_shell.tsx` 已挂载 `<main className="tone-vt-main">`，此处使用 `<div>` 避免嵌套 `<main>`。
 */
export default function HomePage() {
  return (
    <div className="mx-auto max-w-[1320px] px-[var(--tone-page-px)] pb-20">
      {/* 1. 居中克制 Hero + 单一交互式展示面板 */}
      <section className="mx-auto max-w-[780px] pt-14 pb-16 text-center sm:pt-18 sm:pb-20">
        <h1 className="tone-display-heading text-[28px] leading-[1.24] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)] sm:text-[44px]">
          净化 X 信息流，
          <br />
          <span className="text-[var(--tone-ink-secondary)]">
            专注高价值内容与<span className="whitespace-nowrap">创作者</span>
          </span>
        </h1>

        <p className="mx-auto mt-4 max-w-[580px] text-[length:var(--tone-text-base)] leading-relaxed text-balance text-[var(--tone-ink-secondary)]">
          开源的 X 浏览器扩展：识别标注垃圾账号与 AI
          回复、一键原生拉黑，并在本地提供热帖流速、主页洞察与排期辅助。
        </p>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
          <InstallButtons size="md" chromeLabel="Chrome 商店安装" firefoxLabel="Firefox 商店安装" />
          <Link
            to="/guide"
            className="tone-focus inline-flex h-[var(--tone-control-h-md)] items-center gap-1 rounded-[var(--tone-radius-md)] px-3 text-[length:var(--tone-text-caption)] font-medium whitespace-nowrap text-[var(--tone-ink-secondary)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)]"
          >
            <span>使用指南</span>
            <ArrowRight
              className="size-3.5"
              strokeWidth={1.5}
              absoluteStrokeWidth
              aria-hidden="true"
            />
          </Link>
        </div>

        <HeroShowcase />
      </section>

      <div className="space-y-14">
        {/* 2. 可验证的架构事实条（零过时硬编码计数） */}
        <section aria-label="核心架构特性" className="mx-auto max-w-[780px]">
          <div className="grid grid-cols-2 divide-y divide-[var(--tone-border-subtle)] border-y border-[var(--tone-border-subtle)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            {ARCH_FACTS.map((fact) => (
              <Link
                key={fact.label}
                to={fact.to}
                hash={fact.hash}
                className="tone-focus block px-3 py-4 no-underline transition-colors duration-[var(--tone-dur-micro)] first:pl-2 last:pr-2 hover:bg-[var(--tone-bg-hover)]"
              >
                <div className="tone-tabular text-[length:var(--tone-text-lg)] font-semibold whitespace-nowrap text-[var(--tone-ink)]">
                  {fact.metric}
                </div>
                <div className="mt-1 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-secondary)]">
                  {fact.label}
                </div>
                <div className="mt-0.5 text-[length:var(--tone-text-xs)] leading-relaxed text-[var(--tone-ink-muted)]">
                  {fact.detail}
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* 3. 福滤娃周刊：本周 X 精选（无数据时自动不渲染） */}
        <WeeklyPicks />

        {/* 4. 核心能力：编辑式细线列表 */}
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

        {/* 5. 对比表格：传统方案 vs 福滤娃 */}
        <section aria-labelledby="comparison-heading" className="mx-auto max-w-[780px]">
          <h2
            id="comparison-heading"
            className="text-[18px] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]"
          >
            传统屏蔽方案 vs 福滤娃
          </h2>

          <ToneTable density="default" wrapperClassName="mt-4">
            <ToneTableHeader>
              <ToneTableRow className="hover:bg-transparent">
                <ToneTableHead className="w-[104px]">维度</ToneTableHead>
                <ToneTableHead>传统脚本 / 隐藏插件</ToneTableHead>
                <ToneTableHead className="text-[var(--tone-ink)]">福滤娃 FeedSieve</ToneTableHead>
              </ToneTableRow>
            </ToneTableHeader>
            <ToneTableBody>
              {COMPARISON_ROWS.map((row) => (
                <ToneTableRow key={row.dimension}>
                  <ToneTableCell className="font-medium whitespace-nowrap text-[var(--tone-ink)]">
                    {row.dimension}
                  </ToneTableCell>
                  <ToneTableCell className="text-[var(--tone-ink-muted)]">
                    <span className="inline-flex items-start gap-1.5 leading-relaxed">
                      <XCircle
                        className="mt-0.5 size-3.5 shrink-0 text-[var(--tone-ink-faint)]"
                        strokeWidth={1.5}
                        absoluteStrokeWidth
                        aria-hidden="true"
                      />
                      <span>{row.legacy}</span>
                    </span>
                  </ToneTableCell>
                  <ToneTableCell className="text-[var(--tone-ink)]">
                    <span className="inline-flex items-start gap-1.5 leading-relaxed">
                      <ToneStatusIcon tone="success" size="sm" className="mt-0.5" />
                      <span>{row.feedsieve}</span>
                    </span>
                  </ToneTableCell>
                </ToneTableRow>
              ))}
            </ToneTableBody>
          </ToneTable>
        </section>

        {/* 6. 核心常见问题（4 条精简，细线分隔） */}
        <section aria-labelledby="faq-heading" className="mx-auto max-w-[780px]">
          <div className="flex items-baseline justify-between gap-4">
            <h2
              id="faq-heading"
              className="text-[18px] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]"
            >
              常见问题
            </h2>
            <Link
              to="/guide"
              hash="faq"
              className="tone-focus inline-flex shrink-0 items-center gap-1 rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-sm)] font-medium whitespace-nowrap text-[var(--tone-ink-secondary)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)]"
            >
              <span>更多解答</span>
              <ArrowRight
                className="size-3.5"
                strokeWidth={1.5}
                absoluteStrokeWidth
                aria-hidden="true"
              />
            </Link>
          </div>

          <div className="mt-4 divide-y divide-[var(--tone-border-subtle)] border-y border-[var(--tone-border-subtle)]">
            <FaqRow
              q="会触发 X 账号限流或封禁吗？"
              a={
                <span>
                  内置每日 400 次滚动拉黑配额与随机请求间隔；一旦检测到 X 返回 429
                  限流响应，立即自动暂停并退避，绝不高频试探风控边界。详见{' '}
                  <Link
                    to="/guide"
                    hash="safety"
                    className="tone-focus rounded-[var(--tone-radius-sm)] font-medium text-[var(--tone-ink)] underline underline-offset-4"
                  >
                    安全机制说明
                  </Link>
                  。
                </span>
              }
            />
            <FaqRow
              q="误拉黑了喜欢的博主怎么办？"
              a={
                <span>
                  你的关注列表默认自动免疫；已拉黑账号可在扩展面板内一键撤销恢复；若发现社区名单误标，可通过{' '}
                  <Link
                    to="/lists/apply"
                    className="tone-focus rounded-[var(--tone-radius-sm)] font-medium text-[var(--tone-ink)] underline underline-offset-4"
                  >
                    申诉入册
                  </Link>{' '}
                  发起复核。
                </span>
              }
            />
            <FaqRow
              q="会收集我的浏览历史、私信或登录凭证吗？"
              a={
                <span>
                  不会。规则匹配、热帖统计与主页分析均在浏览器本地完成，Cookie、私信与浏览记录永不上传。名单协作与全站热榜均可在设置中关闭，或启用「仅本地运行」。完整说明见{' '}
                  <a
                    href={`${GITHUB_URL}/blob/main/PRIVACY.md`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tone-focus rounded-[var(--tone-radius-sm)] font-medium text-[var(--tone-ink)] underline underline-offset-4"
                  >
                    隐私政策
                  </a>
                  。
                </span>
              }
            />
            <FaqRow
              q="支持哪些浏览器？热帖与主页数据从哪里来？"
              a={
                <span>
                  支持 Chrome、Edge、Brave、Arc 等 Chromium 内核浏览器及 Firefox
                  140+，均已上架官方商店，无需注册账号。热帖与主页洞察仅读取你正常浏览时页面已加载的内容，不自动滚动、不额外请求
                  X。更多细节见{' '}
                  <Link
                    to="/guide"
                    hash="faq"
                    className="tone-focus rounded-[var(--tone-radius-sm)] font-medium text-[var(--tone-ink)] underline underline-offset-4"
                  >
                    使用指南
                  </Link>
                  。
                </span>
              }
            />
          </div>
        </section>

        {/* 7. 克制收尾安装区 */}
        <section aria-labelledby="closing-cta-heading" className="mx-auto max-w-[780px]">
          <ToneCard variant="subtle" radius="xl" className="px-6 py-10 text-center sm:px-10">
            <h2
              id="closing-cta-heading"
              className="text-[22px] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)] sm:text-[26px]"
            >
              安装即用，清净浏览
            </h2>
            <p className="mx-auto mt-2 max-w-[460px] text-[length:var(--tone-text-caption)] leading-relaxed text-[var(--tone-ink-secondary)]">
              开源免费，无需注册账号，支持 Chrome 与 Firefox 官方商店自动更新。
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <InstallButtons
                size="md"
                chromeLabel="安装 Chrome 版"
                firefoxLabel="安装 Firefox 版"
              />
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="tone-focus inline-flex h-[var(--tone-control-h-md)] items-center gap-1 rounded-[var(--tone-radius-md)] px-3 text-[length:var(--tone-text-caption)] font-medium whitespace-nowrap text-[var(--tone-ink-secondary)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)]"
              >
                <span>GitHub 源码</span>
                <ArrowRight
                  className="size-3.5"
                  strokeWidth={1.5}
                  absoluteStrokeWidth
                  aria-hidden="true"
                />
              </a>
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
                <div className="flex flex-wrap items-center justify-between gap-3 py-1">
                  <div className="flex items-center gap-2 text-[length:var(--tone-text-sm)] text-[var(--tone-ink-secondary)]">
                    <CheckCircle2
                      className="size-4 shrink-0 text-[var(--tone-success-ink)]"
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
                      广
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink)]">
                          推广引流示例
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
                    点开主页置顶短链，免费领取私密合集与限时福利入口……
                  </p>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--tone-border-subtle)] pt-3">
                    <div className="flex min-w-0 items-start gap-1.5 text-[length:var(--tone-text-xs)] leading-relaxed text-[var(--tone-warning-ink)]">
                      <AlertTriangle
                        className="mt-0.5 size-3.5 shrink-0"
                        strokeWidth={1.5}
                        absoluteStrokeWidth
                        aria-hidden="true"
                      />
                      <span>判定依据：命中开源引流话术库 · 含外部跳转短链</span>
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

            <div className="text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
              推文原文完整保留，依据透明展示，是否拉黑完全由你决定。
            </div>
          </div>
        )}

        {activeTab === 'ai' && (
          <div key="ai" className="tab-in space-y-3">
            <div className="rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-surface)] p-4 [corner-shape:var(--tone-corner-shape)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[length:var(--tone-text-sm)]">
                  <span className="font-medium text-[var(--tone-ink)]">@reply_pattern_demo</span>
                  <span className="text-[length:var(--tone-ink-faint)]">·</span>
                  <span className="text-[var(--tone-ink-muted)]">近期 16 条公开回复</span>
                </div>
                <ToneBadge tone="ai" size="sm">
                  AI 味 84% · 疑似 AI
                </ToneBadge>
              </div>

              <p className="mt-2.5 text-[length:var(--tone-text-caption)] leading-relaxed text-[var(--tone-ink-secondary)]">
                「这是一个非常值得深入探讨的观点！从本质上讲，它不仅体现了长期主义的价值，也为行业带来了全新的思考维度。」
              </p>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--tone-border-subtle)] pt-3 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                <span>单人检测仅本人可见，多人复核重合后进入公开名单</span>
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
                      执行前自动跳过你关注的账号与社区白名单，避免误伤。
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
                      操作间隔带随机抖动；遇限流响应立即退避休眠，保护主号安全。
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
                      3. X 原生 Block 全端同步生效
                    </div>
                    <div className="mt-0.5 text-[length:var(--tone-text-xs)] text-[var(--tone-ink-muted)]">
                      网页端与手机 App 立即同步清净，已拉黑列表支持一键撤销。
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

function FaqRow({ q, a }: { q: string; a: ReactNode }) {
  return (
    <details className="group px-2 py-3.5 transition-colors duration-[var(--tone-dur-micro)] hover:bg-[var(--tone-bg-hover)]">
      <summary className="tone-focus flex cursor-pointer list-none items-center justify-between gap-4 rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-caption)] font-medium text-[var(--tone-ink)] select-none">
        <span>{q}</span>
        <ChevronDown
          className="size-4 shrink-0 text-[var(--tone-ink-faint)] transition-transform duration-[var(--tone-dur-control)] group-open:rotate-180"
          strokeWidth={1.5}
          absoluteStrokeWidth
          aria-hidden="true"
        />
      </summary>
      <div className="mt-2.5 pr-6 text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
        {a}
      </div>
    </details>
  );
}
