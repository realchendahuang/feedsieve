import { Link } from '@tanstack/react-router';
import { ArrowUpRight, ChevronDown, ExternalLink, Puzzle } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { InstallButtons } from '../components/InstallButtons';
import { ToneBadge } from '../components/ui/badge';
import { ToneButton } from '../components/ui/button';
import { ToneCard, ToneCardContent } from '../components/ui/card';
import { ToneCopyButton } from '../components/ui/copy-button';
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
import { cn } from '../lib/utils';
import { CHROME_STORE_URL, FIREFOX_STORE_URL, GITHUB_URL } from '../site';

const TOC_ITEMS = [
  { id: 'install', label: '安装与启用' },
  { id: 'concept', label: '核心原则' },
  { id: 'start', label: '日常使用' },
  { id: 'safety', label: '风控边界' },
  { id: 'shield', label: '防误伤机制' },
  { id: 'hot', label: '热帖追踪' },
  { id: 'profile', label: '主页洞察' },
  { id: 'settings', label: '设置与迁移' },
  { id: 'faq', label: '常见问题' },
] as const;

const BUILD_COMMAND = 'pnpm install && pnpm build:extension';
const CONSOLE_SNIPPET = 'window.__SCRIPTS_LOADED__';

const INLINE_CODE_CLS =
  'rounded-[var(--tone-radius-sm)] bg-[var(--tone-bg-hover)] px-1.5 py-[1px] font-mono text-[length:var(--tone-text-xs)] text-[var(--tone-ink)]';

const INLINE_LINK_CLS =
  'tone-focus rounded-[var(--tone-radius-sm)] font-medium text-[var(--tone-ink)] underline decoration-[var(--tone-border-control)] underline-offset-4 transition-colors duration-[var(--tone-dur-micro)] hover:decoration-[var(--tone-ink)]';

const SECTION_HEADING_CLS =
  'text-[18px] leading-snug font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]';

/**
 * 使用指南页（对齐 Tone UI v1.2 编辑式文档布局）：
 * - 外层由 `_shell.tsx` 承载唯一 `<main>`，本页使用 `<div>` + `<article>` + 桌面端粘性目录栏
 * - 保留全部 9 个锚点 ID、`data-testid="guide-table"` 与 `#install` 内的 `InstallButtons`
 */
export default function GuidePage() {
  const [activeId, setActiveId] = useState<string>(TOC_ITEMS[0].id);
  const lockUntilRef = useRef(0);

  const selectSection = (id: string) => {
    lockUntilRef.current = Date.now() + 700;
    setActiveId(id);
  };

  useEffect(() => {
    const ids = TOC_ITEMS.map((item) => item.id);
    const lastId = ids[ids.length - 1]!;
    let rafId = 0;

    const resolveFromScroll = () => {
      rafId = 0;
      if (Date.now() < lockUntilRef.current) return;

      const doc = document.documentElement;
      const nearBottom =
        window.scrollY > 0 && window.scrollY + window.innerHeight >= doc.scrollHeight - 24;
      if (nearBottom) {
        setActiveId(lastId);
        return;
      }

      let current: string = ids[0]!;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= 128) {
          current = id;
        }
      }
      setActiveId(current);
    };

    const scheduleResolve = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(resolveFromScroll);
    };

    const syncFromHash = () => {
      const hash = window.location.hash.replace(/^#/, '');
      if (ids.includes(hash as (typeof ids)[number])) {
        lockUntilRef.current = Date.now() + 700;
        setActiveId(hash);
        return true;
      }
      return false;
    };

    if (!syncFromHash()) {
      resolveFromScroll();
    }

    window.addEventListener('scroll', scheduleResolve, { passive: true });
    window.addEventListener('resize', scheduleResolve, { passive: true });
    window.addEventListener('hashchange', syncFromHash);

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleResolve);
      window.removeEventListener('resize', scheduleResolve);
      window.removeEventListener('hashchange', syncFromHash);
    };
  }, []);

  return (
    <div className="mx-auto max-w-[1040px] px-[clamp(18px,2.2vw,34px)] py-10 sm:py-14">
      <header className="max-w-[780px]">
        <h1 className="tone-display-heading text-[32px] font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)] sm:text-[40px]">
          福滤娃使用指南
        </h1>
        <p className="mt-3 text-[length:var(--tone-text-base)] leading-relaxed text-[var(--tone-ink-secondary)]">
          Chrome 与 Firefox 扩展的安装方式、识别原则、批量拉黑风控与日常排查参考。
        </p>
      </header>

      {/* 移动端与窄屏横向滚动目录轨（单行不折行，消除孤立胶囊） */}
      <nav
        aria-label="章节导航"
        data-tone-glass-host=""
        className="tone-scrollbar -mx-[clamp(18px,2.2vw,34px)] mt-6 overflow-x-auto border-y border-[var(--tone-border-subtle)] px-[clamp(18px,2.2vw,34px)] lg:hidden"
      >
        <ul className="flex flex-nowrap items-center gap-1 py-2">
          {TOC_ITEMS.map((item) => {
            const active = activeId === item.id;
            return (
              <li key={item.id} className="shrink-0">
                <a
                  href={`#${item.id}`}
                  aria-current={active ? 'location' : undefined}
                  onClick={() => selectSection(item.id)}
                  className={cn(
                    'tone-focus inline-grid h-8 place-items-center rounded-full px-3 text-[length:var(--tone-text-sm)] whitespace-nowrap no-underline transition-colors duration-[var(--tone-dur-micro)] [corner-shape:round]',
                    active
                      ? 'tone-glass-pill-active font-medium text-[var(--tone-ink)]'
                      : 'font-normal text-[var(--tone-ink-secondary)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="invisible col-start-1 row-start-1 font-medium"
                  >
                    {item.label}
                  </span>
                  <span className="col-start-1 row-start-1">{item.label}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* 桌面端双栏：780px 正文栏 + 200px 粘性目录侧栏 */}
      <div className="mt-10 lg:mt-12 lg:grid lg:grid-cols-[minmax(0,780px)_200px] lg:items-start lg:justify-between lg:gap-12">
        <article className="min-w-0 space-y-12">
          {/* 1. 安装与启用 */}
          <section id="install" className="scroll-mt-24 space-y-5">
            <h2 className={SECTION_HEADING_CLS}>安装与启用</h2>

            <div className="flex flex-wrap items-center gap-3">
              <InstallButtons size="md" />
            </div>

            <ToneTable data-testid="guide-table" density="spacious" className="min-w-[580px]">
              <ToneTableHeader>
                <ToneTableRow className="hover:bg-transparent">
                  <ToneTableHead className="w-[204px] sm:w-[216px]">安装渠道</ToneTableHead>
                  <ToneTableHead>说明与步骤</ToneTableHead>
                </ToneTableRow>
              </ToneTableHeader>
              <ToneTableBody>
                <ToneTableRow className="hover:bg-transparent">
                  <ToneTableCell className="align-top font-medium whitespace-nowrap text-[var(--tone-ink)]">
                    Chrome 应用商店
                  </ToneTableCell>
                  <ToneTableCell className="align-top text-[length:var(--tone-text-sm)] leading-[1.8] text-[var(--tone-ink-secondary)]">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <a
                          href={CHROME_STORE_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={cn(INLINE_LINK_CLS, 'inline-flex items-center gap-1')}
                        >
                          <span>添加至 Chrome（自动更新）</span>
                          <ExternalLink
                            className="size-3.5 text-[var(--tone-ink-muted)]"
                            strokeWidth={1.5}
                            absoluteStrokeWidth
                            aria-hidden="true"
                          />
                        </a>
                        <ToneBadge tone="neutral">官方审核 · 自动同步</ToneBadge>
                      </div>
                      <p>
                        适用于 Chrome、Edge、Brave、Arc、Vivaldi、Opera 等 Chromium 内核浏览器。Edge
                        首次打开商店页时，点击顶部提示「允许来自其他应用商店的扩展」即可安装。
                      </p>
                    </div>
                  </ToneTableCell>
                </ToneTableRow>

                <ToneTableRow className="hover:bg-transparent">
                  <ToneTableCell className="align-top font-medium whitespace-nowrap text-[var(--tone-ink)]">
                    Firefox 附加组件（AMO）
                  </ToneTableCell>
                  <ToneTableCell className="align-top text-[length:var(--tone-text-sm)] leading-[1.8] text-[var(--tone-ink-secondary)]">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <a
                          href={FIREFOX_STORE_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={cn(INLINE_LINK_CLS, 'inline-flex items-center gap-1')}
                        >
                          <span>添加到 Firefox（自动更新）</span>
                          <ExternalLink
                            className="size-3.5 text-[var(--tone-ink-muted)]"
                            strokeWidth={1.5}
                            absoluteStrokeWidth
                            aria-hidden="true"
                          />
                        </a>
                        <ToneBadge tone="neutral">官方审核 · 自动同步</ToneBadge>
                      </div>
                      <p>
                        与 Chrome 版同源（MV3），侧边栏采用原生{' '}
                        <code className={INLINE_CODE_CLS}>sidebar_action</code>。AMO
                        上另有第三方转载的{' '}
                        <span className="tone-tabular whitespace-nowrap">0.8.2</span>
                        「feedsieve」条目，并非本项目发布，请认准「FeedSieve 福滤娃」。
                      </p>
                    </div>
                  </ToneTableCell>
                </ToneTableRow>

                <ToneTableRow className="hover:bg-transparent">
                  <ToneTableCell className="align-top font-medium whitespace-nowrap text-[var(--tone-ink)]">
                    GitHub Releases 离线包
                  </ToneTableCell>
                  <ToneTableCell className="align-top text-[length:var(--tone-text-sm)] leading-[1.8] text-[var(--tone-ink-secondary)]">
                    <div className="space-y-2.5">
                      <ol className="list-decimal space-y-1.5 pl-4">
                        <li>
                          前往{' '}
                          <a
                            href={`${GITHUB_URL}/releases`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={INLINE_LINK_CLS}
                          >
                            GitHub Releases
                          </a>{' '}
                          下载最新 <code className={INLINE_CODE_CLS}>feedsieve-chrome.zip</code>{' '}
                          并解压到本地固定目录。
                        </li>
                        <li>
                          地址栏打开 <code className={INLINE_CODE_CLS}>chrome://extensions</code>
                          ，开启右上角「开发者模式」。
                        </li>
                        <li>点击「加载已解压的扩展程序」，选择刚解压的目录即可。</li>
                      </ol>
                      <div className="border-t border-[var(--tone-border-subtle)] pt-2.5 leading-[1.85] text-[var(--tone-ink-muted)]">
                        Firefox 离线测试：下载{' '}
                        <code className={INLINE_CODE_CLS}>feedsieve-firefox.zip</code>，访问{' '}
                        <code className={INLINE_CODE_CLS}>
                          about:debugging#/runtime/this-firefox
                        </code>{' '}
                        点击「临时载入附加组件」；重启浏览器后需重新载入，长期使用建议安装 AMO
                        商店版。
                      </div>
                    </div>
                  </ToneTableCell>
                </ToneTableRow>

                <ToneTableRow className="hover:bg-transparent">
                  <ToneTableCell className="align-top font-medium whitespace-nowrap text-[var(--tone-ink)]">
                    源码自构建
                  </ToneTableCell>
                  <ToneTableCell className="align-top text-[length:var(--tone-text-sm)] leading-[1.8] text-[var(--tone-ink-secondary)]">
                    <div className="space-y-2">
                      <div>克隆仓库并在根目录执行：</div>
                      <div className="flex items-center justify-between gap-2 rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-subtle)] px-3 py-2 [corner-shape:var(--tone-corner-shape)]">
                        <code className="tone-scrollbar overflow-x-auto font-mono text-[length:var(--tone-text-xs)] text-[var(--tone-ink)]">
                          {BUILD_COMMAND}
                        </code>
                        <ToneCopyButton
                          value={BUILD_COMMAND}
                          size="xs"
                          variant="ghost"
                          label="复制"
                          copiedLabel="已复制"
                          aria-label="复制构建命令"
                        />
                      </div>
                      <div className="text-[var(--tone-ink-muted)]">
                        构建产物输出至{' '}
                        <code className={INLINE_CODE_CLS}>apps/extension/.output/chrome-mv3</code>
                        ，按离线包步骤加载即可。
                      </div>
                    </div>
                  </ToneTableCell>
                </ToneTableRow>
              </ToneTableBody>
            </ToneTable>

            <ToneCard variant="subtle" radius="md">
              <ToneCardContent className="flex items-start gap-2.5 py-3.5 text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                <Puzzle
                  className="mt-0.5 size-4 shrink-0 text-[var(--tone-ink-muted)]"
                  strokeWidth={1.5}
                  absoluteStrokeWidth
                  aria-hidden="true"
                />
                <div>
                  <span className="font-medium text-[var(--tone-ink)]">安装后建议固定图标：</span>
                  点击浏览器右上角扩展入口，将 FeedSieve 福滤娃固定到工具栏。打开任意{' '}
                  <code className={INLINE_CODE_CLS}>x.com</code> 页面即自动生效，
                  <span className="font-medium text-[var(--tone-ink)]">
                    无需注册账号或配置 API Key
                  </span>
                  。
                </div>
              </ToneCardContent>
            </ToneCard>
          </section>

          {/* 2. 核心原则 */}
          <section id="concept" className="scroll-mt-24 space-y-4">
            <h2 className={SECTION_HEADING_CLS}>核心原则：只标注，不隐藏</h2>

            <div className="grid gap-4 sm:grid-cols-2">
              <ToneCard>
                <ToneCardContent className="space-y-2 py-5">
                  <h3 className="text-[length:var(--tone-text-base)] font-medium text-[var(--tone-ink)]">
                    为什么不做自动隐藏？
                  </h3>
                  <p className="text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                    用 <code className={INLINE_CODE_CLS}>display: none</code>{' '}
                    直接移除网页节点只对当前浏览器生效，切到移动端依然可见，且用户无法核实被过滤的内容与理由。福滤娃仅负责识别与标注，是否拉黑始终由你决定。
                  </p>
                </ToneCardContent>
              </ToneCard>

              <ToneCard>
                <ToneCardContent className="space-y-2 py-5">
                  <h3 className="text-[length:var(--tone-text-base)] font-medium text-[var(--tone-ink)]">
                    标注框与命中依据
                  </h3>
                  <p className="text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                    命中高置信度规则的推文会以醒目边框标出，并在底部附带具体依据，便于拉黑前快速核验：
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <ToneBadge tone="neutral">黄推 / 成人引流 · 命中话术库</ToneBadge>
                    <ToneBadge tone="neutral">搬运套路复读机</ToneBadge>
                    <ToneBadge tone="neutral">外链诈骗跳转</ToneBadge>
                  </div>
                </ToneCardContent>
              </ToneCard>
            </div>
          </section>

          {/* 3. 日常使用 */}
          <section id="start" className="scroll-mt-24 space-y-4">
            <h2 className={SECTION_HEADING_CLS}>日常使用流程</h2>

            <ToneHairlineList>
              <EditorialRow title="单条拉黑">
                浏览时间线时，核对标出推文的判定依据后，点击推文右上角「顺手拉黑」，立即调用 X 官方
                Block 接口，桌面端与移动端同步生效。
              </EditorialRow>
              <EditorialRow title="批量处理">
                滚动时间线时进入视野的标注账号会自动进入待处理队列。浏览结束后点击扩展图标核对清单，再点「一键拉黑全部」，按安全节流节奏依次执行。
              </EditorialRow>
              <EditorialRow title="手动补充标记">
                遇到未命中的垃圾或灰产账号，点击推文右上角「···」菜单选择「标记垃圾并拉黑」，立即在本地屏蔽并提取脱敏话术特征。
              </EditorialRow>
              <EditorialRow title="随时撤销">
                若误拉黑正常账号，打开扩展弹窗进入「已拉黑」列表搜索对应
                handle，点击「放回来」即调用 X 官方 Unblock 接口恢复。
              </EditorialRow>
            </ToneHairlineList>
          </section>

          {/* 4. 风控边界 */}
          <section id="safety" className="scroll-mt-24 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className={SECTION_HEADING_CLS}>批量拉黑与风控边界</h2>
              <ToneBadge tone="warning">平台写操作限流保护</ToneBadge>
            </div>

            <ToneCard>
              <ToneCardContent className="space-y-5 py-5">
                <p className="text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                  拉黑操作通过当前浏览器已登录的 X
                  会话发起，与在网页上手动点击屏蔽走同一数据通道。由于 X
                  对普通账号的高频写请求设有严格限流，短时间连续发出大量请求容易触发{' '}
                  <code className={INLINE_CODE_CLS}>429</code> 或临时风控。批量队列内置三项硬限制：
                </p>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5 rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-subtle)] px-4 py-3.5 [corner-shape:var(--tone-corner-shape)]">
                    <div className="tone-tabular text-[length:var(--tone-text-caption)] font-medium text-[var(--tone-ink)]">
                      <span className="whitespace-nowrap">400 次</span> /{' '}
                      <span className="whitespace-nowrap">24 小时</span>配额
                    </div>
                    <p className="text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                      本地队列按 <span className="tone-tabular whitespace-nowrap">24 小时</span>
                      滑动窗口限制上限为{' '}
                      <span className="tone-tabular whitespace-nowrap">400 次</span>
                      。配额用尽后自动休眠，待窗口释放再继续；大名单建议分多日完成。
                    </p>
                  </div>

                  <div className="space-y-1.5 rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-subtle)] px-4 py-3.5 [corner-shape:var(--tone-corner-shape)]">
                    <div className="tone-tabular text-[length:var(--tone-text-caption)] font-medium text-[var(--tone-ink)]">
                      <span className="whitespace-nowrap">800–2500 ms</span> 随机间隔
                    </div>
                    <p className="text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                      每次批量拉黑之间注入随机抖动（Jitter），打散固定周期特征，贴近真实浏览与操作节奏。
                    </p>
                  </div>

                  <div className="space-y-1.5 rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-subtle)] px-4 py-3.5 [corner-shape:var(--tone-corner-shape)]">
                    <div className="text-[length:var(--tone-text-caption)] font-medium text-[var(--tone-ink)]">
                      <span className="tone-tabular whitespace-nowrap">429</span> 自动熔断
                    </div>
                    <p className="text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                      一旦接口返回 <code className={INLINE_CODE_CLS}>429 Too Many Requests</code>
                      ，扩展立即中止队列并进入冷却休眠，避免持续重试触碰平台风控。
                    </p>
                  </div>
                </div>
              </ToneCardContent>
            </ToneCard>
          </section>

          {/* 5. 防误伤机制 */}
          <section id="shield" className="scroll-mt-24 space-y-4">
            <h2 className={SECTION_HEADING_CLS}>防误伤机制</h2>

            <ToneHairlineList>
              <EditorialRow title="关注列表本地白名单" tag="第一层">
                在扩展设置中点击「同步关注列表」，当前关注的账号将写入本地白名单并在检测流水线中享有最高豁免权，任何规则或黑名单均不会对其标注或拉黑。关注数据仅保存在本机，不上传服务器。
              </EditorialRow>
              <EditorialRow title="已拉黑记录可搜可撤" tag="第二层">
                扩展弹窗提供独立的「已拉黑」历史列表，记录所有经扩展执行的拉黑操作并支持按账号搜索。点击右侧「放回来」即可立即解除屏蔽。
              </EditorialRow>
              <EditorialRow title="社区抢救与公开申诉" tag="第三层">
                若正常账号被误报，其他用户可在扩展内发起抢救，满足净票阈值（拉黑票 − 抢救票 &lt;{' '}
                <span className="tone-tabular">3</span>）后自动移出全量黑名单；账号本人也可在{' '}
                <Link to="/lists/apply" className={INLINE_LINK_CLS}>
                  官网申诉页
                </Link>{' '}
                完成邮箱验证后进入维护者人工复核队列。
              </EditorialRow>
            </ToneHairlineList>
          </section>

          {/* 6. 热帖追踪 */}
          <section id="hot" className="scroll-mt-24 space-y-4">
            <h2 className={SECTION_HEADING_CLS}>热帖追踪</h2>

            <ToneHairlineList>
              <EditorialRow title="推文流速与账号量级">
                推文右上角显示当前每小时浏览增速：平稳为绿色，达到{' '}
                <span className="tone-tabular font-medium whitespace-nowrap text-[var(--tone-ink)]">
                  1K/h
                </span>{' '}
                标红，达到{' '}
                <span className="tone-tabular font-medium whitespace-nowrap text-[var(--tone-ink)]">
                  10K/h
                </span>{' '}
                为实心红。作者名旁显示量级（微光、新芽、新锐、星火、人气、达人、知名、影响力、头部、顶流）与粉丝数，悬停可查看关注比、注册时间与疑似互关号提示；可在设置「流速与量级」中关闭。
              </EditorialRow>
              <EditorialRow title="我刷到的">
                打开扩展「热帖」汇总最近{' '}
                <span className="tone-tabular whitespace-nowrap">2 小时</span>内在所有 X
                标签页浏览过、且每小时浏览量超过{' '}
                <span className="tone-tabular whitespace-nowrap">1,000</span>{' '}
                的帖子。支持按热度、回复机会、粉丝数、收藏数或最近浏览排序；可点击右上角将其固定到侧边栏。
              </EditorialRow>
              <EditorialRow title="全站热榜">
                切换至「全站」可查看社区共同发现的热门帖子，至少{' '}
                <span className="tone-tabular whitespace-nowrap">3 位</span>
                用户看到才上榜。上报仅包含公开帖子热度指标，不附带个人账号信息，可在设置中关闭「参与全站热榜」。
              </EditorialRow>
              <EditorialRow title="列表交互与快捷键">
                鼠标悬停在列表上时不会自动插入新帖，改由顶部提示条手动刷新；点击头像下方{' '}
                <code className={INLINE_CODE_CLS}>×</code> 可隐藏单条或该作者；支持键盘{' '}
                <code className={INLINE_CODE_CLS}>j</code> /{' '}
                <code className={INLINE_CODE_CLS}>k</code> 上下移动、
                <code className={INLINE_CODE_CLS}>Enter</code> 打开、
                <code className={INLINE_CODE_CLS}>r</code> 回复、
                <code className={INLINE_CODE_CLS}>x</code> 隐藏。
              </EditorialRow>
            </ToneHairlineList>
          </section>

          {/* 7. 博主主页洞察 */}
          <section id="profile" className="scroll-mt-24 space-y-4">
            <h2 className={SECTION_HEADING_CLS}>博主主页洞察</h2>

            <ToneHairlineList>
              <EditorialRow title="打开方式">
                访问任意博主的 X
                主页并向下滚动少许，资料卡下方会显示一行概况：量级、粉丝、关注比、中位浏览、爆款率与已收条数。点击该概况栏或扩展图标即可进入「主页」视图。
              </EditorialRow>
              <EditorialRow title="爆款倍数">
                以单条帖子浏览量除以该博主历史帖子浏览中位数计算，达到{' '}
                <span className="tone-tabular font-medium whitespace-nowrap text-[var(--tone-ink)]">
                  3 倍
                </span>
                及以上会重点标出。基线仅计入发出满{' '}
                <span className="tone-tabular whitespace-nowrap">24 小时</span>
                的原创与引用帖；新发帖按预计{' '}
                <span className="tone-tabular whitespace-nowrap">24 小时</span>浏览估算并带{' '}
                <code className={INLINE_CODE_CLS}>~</code> 前缀。
              </EditorialRow>
              <EditorialRow title="补齐样本">
                扩展只收录你实际看到的帖子，不会代为自动滚动。点击放大镜图标「在 X
                搜高赞帖」会发起一次常规 X 搜索并自动收录结果；地球图标用于 Google
                站内按关键词与时间范围检索。
              </EditorialRow>
              <EditorialRow title="导出与本地清理">
                点击整理图标可将倍数最高的{' '}
                <span className="tone-tabular whitespace-nowrap">20 条</span>
                帖子汇总为带分析提示的 Markdown，直接粘贴给 ChatGPT 或
                Claude；下载图标导出当前筛选下的
                CSV。主页数据全部存于本机，可在设置中通过「清空主页数据」一键删除。
              </EditorialRow>
            </ToneHairlineList>
          </section>

          {/* 8. 设置与配置迁移 */}
          <section id="settings" className="scroll-mt-24 space-y-4">
            <h2 className={SECTION_HEADING_CLS}>设置与配置迁移</h2>

            <ToneHairlineList>
              <EditorialRow title="词库包按需勾选">
                官方提供多组公开场景规则包（黄推 /
                成人引流、套路引流、机器人特征等），默认仅开启「黄推引流」，其余分类可按需订阅。完整规则均公开在{' '}
                <Link to="/lists/keywords" className={INLINE_LINK_CLS}>
                  开源词库
                </Link>
                。
              </EditorialRow>
              <EditorialRow title="识别灵敏度三档">
                提供「清爽 / 标准 /
                大扫除」三档。清爽档仅匹配高置信度核心特征，大扫除档覆盖更多模糊变种。无论选择哪一档，标注均不会触发静默拉黑。
              </EditorialRow>
              <EditorialRow title="配置与白名单导出">
                可将本地沉淀的自定义白名单、已拉黑记录与偏好设置一键导出为纯 JSON 文件，不包含任何 X
                会话凭证或 Cookie。
              </EditorialRow>
              <EditorialRow title="更换设备导入还原">
                在新设备或新浏览器安装扩展后，在设置页点击「导入配置」选择此前导出的 JSON
                文件，即可合并还原白名单与个人规则。
              </EditorialRow>
            </ToneHairlineList>
          </section>

          {/* 9. 常见问题与排查 */}
          <section id="faq" className="scroll-mt-24 space-y-4">
            <h2 className={SECTION_HEADING_CLS}>常见问题与排查</h2>

            <div className="divide-y divide-[var(--tone-border-subtle)] border-y border-[var(--tone-border-subtle)]">
              <FaqItem
                q="刷推时没有看到标注边框，如何排查？"
                a={
                  <ol className="list-decimal space-y-1.5 pl-4">
                    <li>确认浏览器工具栏中的福滤娃图标处于启用状态。</li>
                    <li>
                      对当前 X 页面执行硬刷新（<code className={INLINE_CODE_CLS}>Cmd+Shift+R</code>{' '}
                      或 <code className={INLINE_CODE_CLS}>Ctrl+F5</code>）。
                    </li>
                    <li>检查扩展设置中是否启用了对应关键词词库包（默认开启成人引流包）。</li>
                    <li>
                      确认目标账号不在你的「关注列表」内（关注列表拥有本地最高豁免权，不会被标注）。
                    </li>
                  </ol>
                }
              />

              <FaqItem
                q="支持哪些浏览器？需要注册账号吗？"
                a="支持 Chromium 内核浏览器（Chrome、Edge、Brave、Arc、Vivaldi、Opera 等，可通过 Chrome 应用商店或离线包安装）以及 Firefox（可通过 Firefox 附加组件商店 AMO 安装）。扩展安装即用，无需注册账号，也无需配置 API Key。"
              />

              <FaqItem
                q="为什么采用 X 原生拉黑，而不是本地 CSS 隐藏？"
                a={
                  <p>
                    仅用 <code className={INLINE_CODE_CLS}>display: none</code>{' '}
                    隐藏节点只对当前桌面网页有效，换到手机或平板仍会看到该账号，也无法阻止私信与提及通知。福滤娃直接调用
                    X 官方 Block 接口，屏蔽状态全端同步生效。
                  </p>
                }
              />

              <FaqItem
                q="批量拉黑提示 429 并进入休眠怎么办？"
                a="这是平台的阶段性写操作限流响应，触发了扩展的 429 保护熔断机制。队列会自动暂停并等待冷却，你无需手动干预，正常浏览即可，冷却结束后会自动恢复。"
              />

              <FaqItem
                q="我的 X 密码、Cookie 或私信会被上传吗？"
                a="不会。规则检测在浏览器本地沙箱内运行；拉黑请求直接复用浏览器既有登录会话发往 X，服务器接触不到账号密码与 Cookie。社区上报仅包含匿名的账号 handle、分类标签、话术特征哈希与外链域名，不包含推文正文或个人浏览记录。"
              />

              <FaqItem
                q="垃圾账号更换 @handle 后还能识别吗？"
                a="可以。除账号名外，扩展还会比对话术特征哈希与引流外链根域名；即使对方频繁更换 @handle，只要话术模板或跳转域名命中，仍会被识别并标注。"
              />

              <FaqItem
                q="打开 x.com 出现「Something went wrong」与隐私扩展提示，是福滤娃导致的吗？"
                a={
                  <div className="space-y-2.5">
                    <p>
                      不是。福滤娃没有网络拦截能力：声明权限仅含{' '}
                      <code className={INLINE_CODE_CLS}>storage</code>、
                      <code className={INLINE_CODE_CLS}>unlimitedStorage</code> 与{' '}
                      <code className={INLINE_CODE_CLS}>sidePanel</code>（Firefox 为{' '}
                      <code className={INLINE_CODE_CLS}>sidebar_action</code>），站点权限仅限{' '}
                      <code className={INLINE_CODE_CLS}>x.com</code>，不含{' '}
                      <code className={INLINE_CODE_CLS}>webRequest</code> 或{' '}
                      <code className={INLINE_CODE_CLS}>declarativeNetRequest</code>
                      ，在页面内只做本地只读识别，不修改任何请求或响应。
                    </p>
                    <p>
                      该报错是 X 自身的兜底面板（
                      <code className={INLINE_CODE_CLS}>#ScriptLoadFailure</code>
                      ）：页面内联脚本检查{' '}
                      <code className={INLINE_CODE_CLS}>{CONSOLE_SNIPPET}</code> 中的{' '}
                      <code className={INLINE_CODE_CLS}>main</code> 标记，只要 X 的{' '}
                      <code className={INLINE_CODE_CLS}>main.js</code> /{' '}
                      <code className={INLINE_CODE_CLS}>vendor.js</code>{' '}
                      未能加载或执行完成就会显示。「隐私类扩展可能导致问题」是 X
                      写死的通用文案，并非检测到了福滤娃。
                    </p>
                    <p>
                      常见原因包括：代理节点或 DNS 拦截了{' '}
                      <code className={INLINE_CODE_CLS}>abs.twimg.com</code>{' '}
                      脚本；其他广告或隐私拦截扩展、浏览器严格跟踪保护；网络抖动或安全软件
                      MITM；以及 X 的 Cloudflare 边缘风控限制了当前会话。建议按以下顺序排查：
                    </p>
                    <ol className="list-decimal space-y-1.5 pl-4">
                      <li>
                        硬刷新（<code className={INLINE_CODE_CLS}>Cmd+Shift+R</code> /{' '}
                        <code className={INLINE_CODE_CLS}>Ctrl+F5</code>
                        ），尝试更换代理节点或手机热点；临时关闭其他广告/隐私扩展，将浏览器跟踪保护调回「标准」。
                      </li>
                      <li>
                        打开开发者工具（<code className={INLINE_CODE_CLS}>F12</code>）查看 Network
                        与 Console，检查 <code className={INLINE_CODE_CLS}>abs.twimg.com</code> 下的{' '}
                        <code className={INLINE_CODE_CLS}>main.*.js</code>、
                        <code className={INLINE_CODE_CLS}>vendor.*.js</code> 是否出现{' '}
                        <code className={INLINE_CODE_CLS}>4xx</code> /{' '}
                        <code className={INLINE_CODE_CLS}>5xx</code> 或{' '}
                        <code className={INLINE_CODE_CLS}>net::ERR_*</code>。
                      </li>
                      <li>
                        <div className="flex flex-wrap items-center gap-2">
                          <span>
                            在 Console 运行{' '}
                            <code className={INLINE_CODE_CLS}>{CONSOLE_SNIPPET}</code>
                            ，若缺少 <code className={INLINE_CODE_CLS}>main</code> 或{' '}
                            <code className={INLINE_CODE_CLS}>vendor</code>，说明 X
                            核心脚本未完成加载。
                          </span>
                          <ToneCopyButton
                            value={CONSOLE_SNIPPET}
                            size="xs"
                            variant="ghost"
                            label="复制"
                            copiedLabel="已复制"
                            aria-label="复制控制台检测表达式"
                          />
                        </div>
                      </li>
                      <li>
                        点击页面「Try again」观察地址栏{' '}
                        <code className={INLINE_CODE_CLS}>?failedScript=</code> 指明的失败脚本，清理{' '}
                        <code className={INLINE_CODE_CLS}>x.com</code> 站点数据后重试。
                      </li>
                      <li>
                        在无痕窗口中仅保留福滤娃做对照测试；若仅在该组合下稳定复现，请将控制台报错提交至{' '}
                        <a
                          href={`${GITHUB_URL}/issues`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={INLINE_LINK_CLS}
                        >
                          GitHub Issues
                        </a>
                        。
                      </li>
                    </ol>
                  </div>
                }
              />
            </div>
          </section>

          {/* 底部安静延伸入口 */}
          <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--tone-border-subtle)] pt-8">
            <div className="space-y-1">
              <div className="text-[length:var(--tone-text-base)] font-medium text-[var(--tone-ink)]">
                继续了解社区数据与规则
              </div>
              <p className="text-[length:var(--tone-text-sm)] text-[var(--tone-ink-muted)]">
                所有黑名单、白名单与词库规则均公开可查，欢迎反馈问题。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <ToneButton variant="secondary" size="sm" render={<Link to="/lists/blacklist" />}>
                社区黑名单
              </ToneButton>
              <ToneButton variant="secondary" size="sm" render={<Link to="/lists/keywords" />}>
                开源词库
              </ToneButton>
              <ToneButton
                variant="ghost"
                size="sm"
                render={
                  <a href={`${GITHUB_URL}/issues`} target="_blank" rel="noopener noreferrer" />
                }
              >
                <span>GitHub Issues</span>
                <ArrowUpRight
                  className="size-3.5"
                  strokeWidth={1.5}
                  absoluteStrokeWidth
                  aria-hidden="true"
                />
              </ToneButton>
            </div>
          </footer>
        </article>

        {/* 桌面端粘性目录侧栏 */}
        <aside className="hidden lg:sticky lg:top-24 lg:block">
          <nav aria-label="页面目录" className="space-y-6">
            <div>
              <div className="mb-3 text-[length:var(--tone-text-xs)] font-medium text-[var(--tone-ink-muted)]">
                本页目录
              </div>
              <ul className="space-y-0.5 border-l border-[var(--tone-border)]">
                {TOC_ITEMS.map((item) => {
                  const active = activeId === item.id;
                  return (
                    <li key={item.id}>
                      <a
                        href={`#${item.id}`}
                        aria-current={active ? 'location' : undefined}
                        onClick={() => selectSection(item.id)}
                        className={cn(
                          'tone-focus -ml-px block border-l-2 py-1.5 pl-3.5 text-[length:var(--tone-text-sm)] no-underline transition-colors duration-[var(--tone-dur-micro)]',
                          active
                            ? 'border-[var(--tone-ink)] font-medium text-[var(--tone-ink)]'
                            : 'border-transparent font-normal text-[var(--tone-ink-secondary)] hover:border-[var(--tone-border-control)] hover:text-[var(--tone-ink)]',
                        )}
                      >
                        {item.label}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="space-y-2 border-t border-[var(--tone-border-subtle)] pt-4">
              <div className="text-[length:var(--tone-text-xs)] font-medium text-[var(--tone-ink-muted)]">
                相关入口
              </div>
              <ul className="space-y-1.5 text-[length:var(--tone-text-sm)]">
                <li>
                  <Link
                    to="/lists/blacklist"
                    className="tone-focus inline-flex items-center gap-1 rounded-[var(--tone-radius-sm)] text-[var(--tone-ink-secondary)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)]"
                  >
                    <span>社区黑名单</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/lists/apply"
                    className="tone-focus inline-flex items-center gap-1 rounded-[var(--tone-radius-sm)] text-[var(--tone-ink-secondary)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)]"
                  >
                    <span>白名单申请与申诉</span>
                  </Link>
                </li>
                <li>
                  <a
                    href={`${GITHUB_URL}/issues`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tone-focus inline-flex items-center gap-1 rounded-[var(--tone-radius-sm)] text-[var(--tone-ink-secondary)] no-underline transition-colors duration-[var(--tone-dur-micro)] hover:text-[var(--tone-ink)]"
                  >
                    <span>问题反馈</span>
                    <ArrowUpRight
                      className="size-3.5 text-[var(--tone-ink-faint)]"
                      strokeWidth={1.5}
                      absoluteStrokeWidth
                      aria-hidden="true"
                    />
                  </a>
                </li>
              </ul>
            </div>
          </nav>
        </aside>
      </div>
    </div>
  );
}

function EditorialRow({
  title,
  tag,
  children,
}: {
  title: string;
  tag?: string;
  children: ReactNode;
}) {
  return (
    <ToneHairlineRow interactive={false} className="px-0 py-4">
      <div className="grid gap-1.5 sm:grid-cols-[168px_minmax(0,1fr)] sm:gap-6">
        <div className="flex flex-wrap items-baseline gap-2 sm:block sm:space-y-1">
          {tag && (
            <div className="text-[length:var(--tone-text-xs)] font-medium text-[var(--tone-ink-muted)]">
              {tag}
            </div>
          )}
          <h3 className="text-[length:var(--tone-text-caption)] font-medium text-[var(--tone-ink)]">
            {title}
          </h3>
        </div>
        <div className="text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
          {children}
        </div>
      </div>
    </ToneHairlineRow>
  );
}

function FaqItem({ q, a }: { q: string; a: ReactNode }) {
  return (
    <details className="group py-4">
      <summary className="tone-focus flex cursor-pointer list-none items-center justify-between gap-4 rounded-[var(--tone-radius-sm)] text-[length:var(--tone-text-caption)] font-medium text-[var(--tone-ink)] select-none [&::-webkit-details-marker]:hidden">
        <span>{q}</span>
        <ChevronDown
          className="size-4 shrink-0 text-[var(--tone-ink-muted)] transition-transform duration-[var(--tone-dur-control)] ease-[var(--tone-ease-out)] group-open:rotate-180 motion-reduce:transition-none"
          strokeWidth={1.5}
          absoluteStrokeWidth
          aria-hidden="true"
        />
      </summary>
      <div className="pt-3 text-[length:var(--tone-text-sm)] leading-[1.8] text-[var(--tone-ink-secondary)]">
        {a}
      </div>
    </details>
  );
}
