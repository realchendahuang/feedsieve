import { Link } from '@tanstack/react-router';
import { ArrowUpRight, ChevronDown, ExternalLink, Link2, Puzzle } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { InstallButtons } from '../components/InstallButtons';
import { ToneBadge } from '../components/ui/badge';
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
import { toast } from '../components/ui/toast';
import { cn } from '../lib/utils';
import { CHROME_STORE_URL, FIREFOX_STORE_URL, GITHUB_URL, SITE_URL } from '../site';

const TOC_ITEMS = [
  { id: 'install', label: '安装与启用' },
  { id: 'concept', label: '核心原则' },
  { id: 'start', label: '日常使用' },
  { id: 'safety', label: '风控边界' },
  { id: 'shield', label: '防误伤机制' },
  { id: 'hot', label: '热帖追踪' },
  { id: 'profile', label: '主页分析' },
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
 * 使用指南页（Tone UI v1.2 编辑式文档布局）：
 * - 外层由 `_shell.tsx` 承载唯一 `<main>`，本页使用 `<div>` + `<article>` + 桌面端粘性目录栏
 * - 保留全部 9 个锚点 ID、`data-testid="guide-table"` 与 `#install` 内的 `InstallButtons`
 */
export default function GuidePage() {
  const [activeId, setActiveId] = useState<string>(TOC_ITEMS[0].id);
  const lockUntilRef = useRef(0);
  const mobileTocRef = useRef<HTMLElement>(null);
  const hasMountedRef = useRef(false);

  const selectSection = (id: string) => {
    lockUntilRef.current = Date.now() + 700;
    setActiveId(id);
  };

  // 移动端横向目录随当前激活章节自动居中滚动（跳过首帧避免初始跳转）
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    const nav = mobileTocRef.current;
    if (!nav || nav.offsetParent === null) return;
    const activeLink = nav.querySelector<HTMLAnchorElement>(`a[href="#${CSS.escape(activeId)}"]`);
    activeLink?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [activeId]);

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
          FeedSieve 使用指南
        </h1>
      </header>

      {/* 移动端与窄屏吸顶横向滚动目录轨（不透明背景避免与内部激活胶囊叠双玻璃） */}
      <nav
        ref={mobileTocRef}
        aria-label="章节导航"
        data-tone-glass-host=""
        style={{ zIndex: 'var(--tone-z-sticky)' }}
        className="tone-no-scrollbar sticky top-16 -mx-[clamp(18px,2.2vw,34px)] mt-6 overflow-x-auto border-y border-[var(--tone-border-subtle)] bg-[var(--tone-bg)] px-[clamp(18px,2.2vw,34px)] lg:hidden"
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
          <section id="install" className="scroll-mt-32 space-y-5 lg:scroll-mt-24">
            <SectionHeading id="install">安装与启用</SectionHeading>

            <div className="flex flex-wrap items-center gap-3">
              <InstallButtons
                size="md"
                chromeLabel="Chrome 商店安装"
                firefoxLabel="Firefox 商店安装"
              />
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
                    <div className="space-y-1.5">
                      <div>
                        <a
                          href={CHROME_STORE_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={cn(INLINE_LINK_CLS, 'inline-flex items-center gap-1')}
                        >
                          <span>添加至 Chrome</span>
                          <ExternalLink
                            className="size-3.5 text-[var(--tone-ink-muted)]"
                            strokeWidth={1.5}
                            absoluteStrokeWidth
                            aria-hidden="true"
                          />
                        </a>
                      </div>
                      <p>
                        适用于 Chrome、Edge、Brave、Arc、Vivaldi、Opera 等 Chromium
                        浏览器，自动更新。Edge 首次打开需点击顶部「允许来自其他应用商店的扩展」。
                      </p>
                    </div>
                  </ToneTableCell>
                </ToneTableRow>

                <ToneTableRow className="hover:bg-transparent">
                  <ToneTableCell className="align-top font-medium whitespace-nowrap text-[var(--tone-ink)]">
                    Firefox 附加组件（AMO）
                  </ToneTableCell>
                  <ToneTableCell className="align-top text-[length:var(--tone-text-sm)] leading-[1.8] text-[var(--tone-ink-secondary)]">
                    <div className="space-y-1.5">
                      <div>
                        <a
                          href={FIREFOX_STORE_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={cn(INLINE_LINK_CLS, 'inline-flex items-center gap-1')}
                        >
                          <span>添加到 Firefox</span>
                          <ExternalLink
                            className="size-3.5 text-[var(--tone-ink-muted)]"
                            strokeWidth={1.5}
                            absoluteStrokeWidth
                            aria-hidden="true"
                          />
                        </a>
                      </div>
                      <p>
                        与 Chrome 版同源（MV3），侧边栏采用原生{' '}
                        <code className={INLINE_CODE_CLS}>sidebar_action</code>，自动更新。AMO
                        上第三方转载的 <span className="tone-tabular whitespace-nowrap">0.8.2</span>
                        「feedsieve」非官方发布，请认准「FeedSieve 福滤娃」。
                      </p>
                    </div>
                  </ToneTableCell>
                </ToneTableRow>

                <ToneTableRow className="hover:bg-transparent">
                  <ToneTableCell className="align-top font-medium whitespace-nowrap text-[var(--tone-ink)]">
                    GitHub Releases 离线包
                  </ToneTableCell>
                  <ToneTableCell className="align-top text-[length:var(--tone-text-sm)] leading-[1.8] text-[var(--tone-ink-secondary)]">
                    <div className="space-y-2">
                      <ol className="list-decimal space-y-1 pl-4">
                        <li>
                          在{' '}
                          <a
                            href={`${GITHUB_URL}/releases`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={INLINE_LINK_CLS}
                          >
                            GitHub Releases
                          </a>{' '}
                          下载 <code className={INLINE_CODE_CLS}>feedsieve-chrome.zip</code>{' '}
                          并解压到固定目录。
                        </li>
                        <li>
                          打开 <code className={INLINE_CODE_CLS}>chrome://extensions</code>
                          ，开启右上角「开发者模式」。
                        </li>
                        <li>点击「加载已解压的扩展程序」，选择解压目录。</li>
                      </ol>
                      <div className="border-t border-[var(--tone-border-subtle)] pt-2 leading-[1.8] text-[var(--tone-ink-muted)]">
                        Firefox 离线测试：下载{' '}
                        <code className={INLINE_CODE_CLS}>feedsieve-firefox.zip</code>，在{' '}
                        <code className={INLINE_CODE_CLS}>
                          about:debugging#/runtime/this-firefox
                        </code>{' '}
                        临时载入（重启后失效，长期使用请装 AMO 版）。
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
                      <div>根目录执行：</div>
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
                        产物输出至{' '}
                        <code className={INLINE_CODE_CLS}>apps/extension/.output/chrome-mv3</code>
                        ，按离线包步骤加载。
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
                  安装后建议将 FeedSieve 固定到工具栏。打开{' '}
                  <code className={INLINE_CODE_CLS}>x.com</code> 即自动生效，无需注册账号或配置 API
                  Key。
                </div>
              </ToneCardContent>
            </ToneCard>
          </section>

          {/* 2. 核心原则 */}
          <section id="concept" className="scroll-mt-32 space-y-4 lg:scroll-mt-24">
            <SectionHeading id="concept">核心原则：只标注，不隐藏</SectionHeading>

            <div className="grid gap-4 sm:grid-cols-2">
              <ToneCard>
                <ToneCardContent className="space-y-2 py-5">
                  <h3 className="text-[length:var(--tone-text-base)] font-medium text-[var(--tone-ink)]">
                    为什么不自动隐藏
                  </h3>
                  <p className="text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                    用 <code className={INLINE_CODE_CLS}>display: none</code>{' '}
                    隐藏节点只对当前浏览器生效，移动端仍会看到且无法核验误判。FeedSieve
                    只负责识别与标注，确认后调用 X 原生 Block 接口，全端同步生效。
                  </p>
                </ToneCardContent>
              </ToneCard>

              <ToneCard>
                <ToneCardContent className="space-y-2 py-5">
                  <h3 className="text-[length:var(--tone-text-base)] font-medium text-[var(--tone-ink)]">
                    标注框与命中依据
                  </h3>
                  <p className="text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                    命中规则的推文会加框提示并在底部显示具体依据，拉黑前可直接核对：
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <ToneBadge tone="neutral">色情引流 · 命中关键词库</ToneBadge>
                    <ToneBadge tone="neutral">模板化重复刷屏</ToneBadge>
                    <ToneBadge tone="neutral">外链诈骗跳转</ToneBadge>
                  </div>
                </ToneCardContent>
              </ToneCard>
            </div>
          </section>

          {/* 3. 日常使用 */}
          <section id="start" className="scroll-mt-32 space-y-4 lg:scroll-mt-24">
            <SectionHeading id="start">日常使用</SectionHeading>

            <ToneHairlineList>
              <EditorialRow title="单条拉黑">
                核对判定依据后，点击推文右上角拉黑按钮，直接调用 X 原生 Block
                接口，桌面端与移动端同步生效。
              </EditorialRow>
              <EditorialRow title="批量处理">
                浏览时间线时，命中的账号自动进入待处理队列；打开扩展弹窗核对后点击「一键拉黑全部」，按限流节奏依次执行。
              </EditorialRow>
              <EditorialRow title="手动标记">
                遇到未命中的垃圾或引流账号，点击推文「···」菜单选择「标记垃圾并拉黑」，立即屏蔽并提取脱敏文本特征。
              </EditorialRow>
              <EditorialRow title="随时撤销">
                在扩展弹窗「已拉黑」列表搜索 handle，点击解除拉黑即调用 X 原生 Unblock 接口恢复。
              </EditorialRow>
            </ToneHairlineList>
          </section>

          {/* 4. 风控边界 */}
          <section id="safety" className="scroll-mt-32 space-y-4 lg:scroll-mt-24">
            <SectionHeading id="safety">批量拉黑与风控边界</SectionHeading>

            <ToneCard>
              <ToneCardContent className="space-y-5 py-5">
                <p className="text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                  拉黑请求复用当前浏览器的 X
                  登录会话，受平台写操作限流约束。批量队列内置三项硬限制，避免高频请求触发{' '}
                  <code className={INLINE_CODE_CLS}>429</code> 或临时风控：
                </p>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5 rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-subtle)] px-4 py-3.5 [corner-shape:var(--tone-corner-shape)]">
                    <div className="tone-tabular text-[length:var(--tone-text-caption)] font-medium text-[var(--tone-ink)]">
                      <span className="whitespace-nowrap">400 次</span> /{' '}
                      <span className="whitespace-nowrap">24 小时</span>配额
                    </div>
                    <p className="text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                      按 <span className="tone-tabular whitespace-nowrap">24 小时</span>
                      滑动窗口限制上限为{' '}
                      <span className="tone-tabular whitespace-nowrap">400 次</span>
                      ，用尽后自动休眠。大名单建议分多日处理。
                    </p>
                  </div>

                  <div className="space-y-1.5 rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-subtle)] px-4 py-3.5 [corner-shape:var(--tone-corner-shape)]">
                    <div className="tone-tabular text-[length:var(--tone-text-caption)] font-medium text-[var(--tone-ink)]">
                      <span className="whitespace-nowrap">800–2500 ms</span> 随机间隔
                    </div>
                    <p className="text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                      每次请求之间注入随机抖动（Jitter），打散固定周期特征。
                    </p>
                  </div>

                  <div className="space-y-1.5 rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-subtle)] px-4 py-3.5 [corner-shape:var(--tone-corner-shape)]">
                    <div className="text-[length:var(--tone-text-caption)] font-medium text-[var(--tone-ink)]">
                      <span className="tone-tabular whitespace-nowrap">429</span> 自动熔断
                    </div>
                    <p className="text-[length:var(--tone-text-sm)] leading-relaxed text-[var(--tone-ink-secondary)]">
                      收到 <code className={INLINE_CODE_CLS}>429 Too Many Requests</code>{' '}
                      立即暂停队列并冷却，无需手动干预，冷却后自动恢复。
                    </p>
                  </div>
                </div>
              </ToneCardContent>
            </ToneCard>
          </section>

          {/* 5. 防误伤机制 */}
          <section id="shield" className="scroll-mt-32 space-y-4 lg:scroll-mt-24">
            <SectionHeading id="shield">防误伤机制</SectionHeading>

            <ToneHairlineList>
              <EditorialRow title="关注列表本地白名单">
                在设置中点击「同步关注列表」，已关注账号写入本机白名单并享有最高豁免权，不受任何规则或黑名单影响；数据仅存本地，不上传服务器。
              </EditorialRow>
              <EditorialRow title="已拉黑记录可撤">
                扩展弹窗「已拉黑」列表记录全部经扩展执行的拉黑操作，支持按 handle
                搜索并随时解除拉黑。
              </EditorialRow>
              <EditorialRow title="社区抢救与申诉">
                误报账号可由社区用户在扩展内发起抢救，满足净票阈值（拉黑票 − 抢救票 &lt;{' '}
                <span className="tone-tabular">3</span>）后自动移出黑名单；本人也可在{' '}
                <Link to="/lists/apply" className={INLINE_LINK_CLS}>
                  官网申诉页
                </Link>{' '}
                验证邮箱后进入人工复核。
              </EditorialRow>
            </ToneHairlineList>
          </section>

          {/* 6. 热帖追踪 */}
          <section id="hot" className="scroll-mt-32 space-y-4 lg:scroll-mt-24">
            <SectionHeading id="hot">热帖追踪</SectionHeading>

            <ToneHairlineList>
              <EditorialRow title="流速与账号量级">
                推文右上角显示每小时浏览增速：平稳为绿，
                <span className="tone-tabular font-medium whitespace-nowrap text-[var(--tone-ink)]">
                  1K/h
                </span>{' '}
                标红，
                <span className="tone-tabular font-medium whitespace-nowrap text-[var(--tone-ink)]">
                  10K/h
                </span>{' '}
                为实心红。作者旁显示量级与粉丝数，悬停可看关注比、注册时间与疑似互关提示；可在设置「流速与量级」中关闭。
              </EditorialRow>
              <EditorialRow title="本地热帖">
                扩展「热帖」汇总最近 <span className="tone-tabular whitespace-nowrap">2 小时</span>
                内在 X 标签页浏览过、增速超过{' '}
                <span className="tone-tabular whitespace-nowrap">1,000/h</span>{' '}
                的帖子，支持按热度、回复机会、粉丝数、收藏数或时间排序，可固定到侧边栏。
              </EditorialRow>
              <EditorialRow title="全站热榜">
                「全站」展示社区共同发现的热帖，至少{' '}
                <span className="tone-tabular whitespace-nowrap">3 位</span>
                用户看到才上榜。仅上报公开帖子热度指标，不含个人账号信息，可在设置中关闭。
              </EditorialRow>
              <EditorialRow title="交互与快捷键">
                悬停列表时不自动插入新帖，由顶部提示条手动刷新；点击头像下方{' '}
                <code className={INLINE_CODE_CLS}>×</code> 隐藏单条或作者；支持{' '}
                <code className={INLINE_CODE_CLS}>j</code> /{' '}
                <code className={INLINE_CODE_CLS}>k</code> 移动、
                <code className={INLINE_CODE_CLS}>Enter</code> 打开、
                <code className={INLINE_CODE_CLS}>r</code> 回复、
                <code className={INLINE_CODE_CLS}>x</code> 隐藏。
              </EditorialRow>
            </ToneHairlineList>
          </section>

          {/* 7. 主页分析 */}
          <section id="profile" className="scroll-mt-32 space-y-4 lg:scroll-mt-24">
            <SectionHeading id="profile">主页分析</SectionHeading>

            <ToneHairlineList>
              <EditorialRow title="打开方式">
                访问任意 X
                主页并略微下滚，资料卡下方会显示量级、粉丝、关注比、中位浏览、爆款率与已收条数；点击概况栏或扩展图标进入「主页」视图。
              </EditorialRow>
              <EditorialRow title="爆款倍数">
                以单帖浏览量除以历史中位浏览计算，达到{' '}
                <span className="tone-tabular font-medium whitespace-nowrap text-[var(--tone-ink)]">
                  3 倍
                </span>
                及以上重点标出。基线仅计满{' '}
                <span className="tone-tabular whitespace-nowrap">24 小时</span>
                的原创与引用帖；新帖按预计{' '}
                <span className="tone-tabular whitespace-nowrap">24 小时</span>浏览估算并带{' '}
                <code className={INLINE_CODE_CLS}>~</code> 前缀。
              </EditorialRow>
              <EditorialRow title="补齐样本">
                仅收录实际浏览到的帖子，不自动滚动。点击放大镜图标发起常规 X
                高赞搜索并自动收录；地球图标用于 Google 站内按关键词与时间范围检索。
              </EditorialRow>
              <EditorialRow title="导出与清理">
                整理图标可将倍数最高的 <span className="tone-tabular whitespace-nowrap">20 条</span>
                帖子汇总为 Markdown；下载图标导出当前筛选的
                CSV。数据全存本机，可在设置中「清空主页数据」。
              </EditorialRow>
            </ToneHairlineList>
          </section>

          {/* 8. 设置与迁移 */}
          <section id="settings" className="scroll-mt-32 space-y-4 lg:scroll-mt-24">
            <SectionHeading id="settings">设置与迁移</SectionHeading>

            <ToneHairlineList>
              <EditorialRow title="词库包订阅">
                官方提供多组公开规则包（色情引流、营销引流、自动化账号等），默认仅开启色情引流包，其余可按需订阅。完整规则见{' '}
                <Link to="/lists/keywords" className={INLINE_LINK_CLS}>
                  开源词库
                </Link>
                。
              </EditorialRow>
              <EditorialRow title="识别灵敏度">
                提供低 / 标准 /
                严格三档识别灵敏度：低档仅匹配高置信度核心特征，严格档覆盖更多模糊变种。任意档位下均只标注，不触发静默拉黑。
              </EditorialRow>
              <EditorialRow title="配置导出与导入">
                可将自定义白名单、已拉黑记录与偏好导出为纯 JSON（不含 X 会话凭证或
                Cookie）；更换设备后在设置页点击「导入配置」即可合并还原。
              </EditorialRow>
            </ToneHairlineList>
          </section>

          {/* 9. 常见问题 */}
          <section id="faq" className="scroll-mt-32 space-y-4 lg:scroll-mt-24">
            <SectionHeading id="faq">常见问题</SectionHeading>

            <div className="divide-y divide-[var(--tone-border-subtle)] border-y border-[var(--tone-border-subtle)]">
              <FaqItem
                q="浏览 X 时没有看到标注边框，如何排查？"
                a={
                  <ol className="list-decimal space-y-1.5 pl-4">
                    <li>确认工具栏中的 FeedSieve 图标已启用。</li>
                    <li>
                      对当前 X 页面执行硬刷新（<code className={INLINE_CODE_CLS}>Cmd+Shift+R</code>{' '}
                      或 <code className={INLINE_CODE_CLS}>Ctrl+F5</code>）。
                    </li>
                    <li>检查设置中是否启用了对应词库包（默认开启色情引流包）。</li>
                    <li>确认目标账号不在关注列表内（本地白名单享有最高豁免权）。</li>
                  </ol>
                }
              />

              <FaqItem
                q="支持哪些浏览器？需要注册账号吗？"
                a="支持 Chromium 浏览器（Chrome、Edge、Brave、Arc、Vivaldi、Opera 等，通过 Chrome 应用商店或离线包安装）与 Firefox（通过 AMO 商店安装）。即装即用，无需注册账号或配置 API Key。"
              />

              <FaqItem
                q="我的 X 密码、Cookie 或私信会被上传吗？"
                a="不会。规则检测在本地沙箱运行，拉黑直接复用浏览器登录会话，服务器不接触账号密码与 Cookie。社区上报仅含匿名 handle、分类标签、文本特征哈希与外链域名，不含推文正文或浏览记录。"
              />

              <FaqItem
                q="垃圾账号更换 @handle 后还能识别吗？"
                a="可以。除账号名外，扩展还比对文本特征哈希与引流外链根域名；更换 @handle 后只要命中模板或域名仍会被标注。"
              />

              <FaqItem
                q="打开 x.com 出现「Something went wrong」与隐私扩展提示，是 FeedSieve 导致的吗？"
                a={
                  <div className="space-y-2.5">
                    <p>
                      不是。FeedSieve 无网络拦截能力：仅声明{' '}
                      <code className={INLINE_CODE_CLS}>storage</code>、
                      <code className={INLINE_CODE_CLS}>unlimitedStorage</code> 与{' '}
                      <code className={INLINE_CODE_CLS}>sidePanel</code>（Firefox 为{' '}
                      <code className={INLINE_CODE_CLS}>sidebar_action</code>），站点权限仅限{' '}
                      <code className={INLINE_CODE_CLS}>x.com</code>，不含{' '}
                      <code className={INLINE_CODE_CLS}>webRequest</code> 或{' '}
                      <code className={INLINE_CODE_CLS}>declarativeNetRequest</code>
                      ，只做本地只读识别，不修改任何请求或响应。
                    </p>
                    <p>
                      该报错是 X 的脚本加载兜底面板（
                      <code className={INLINE_CODE_CLS}>#ScriptLoadFailure</code>
                      ）：内联脚本检查 <code className={INLINE_CODE_CLS}>
                        {CONSOLE_SNIPPET}
                      </code> 的{' '}
                      <code className={INLINE_CODE_CLS}>main</code> 标记，只要{' '}
                      <code className={INLINE_CODE_CLS}>main.js</code> 或{' '}
                      <code className={INLINE_CODE_CLS}>vendor.js</code>{' '}
                      未加载完成即显示；「隐私类扩展可能导致问题」是 X 固定提示，并非检测到
                      FeedSieve。
                    </p>
                    <p>
                      常见诱因为代理或 DNS 拦截{' '}
                      <code className={INLINE_CODE_CLS}>abs.twimg.com</code>
                      、其他广告/隐私扩展、浏览器严格跟踪保护、安全软件 MITM 或 Cloudflare
                      边缘风控。可按顺序排查：
                    </p>
                    <ol className="list-decimal space-y-1.5 pl-4">
                      <li>
                        硬刷新（<code className={INLINE_CODE_CLS}>Cmd+Shift+R</code> /{' '}
                        <code className={INLINE_CODE_CLS}>Ctrl+F5</code>
                        ），切换代理或热点；临时关闭其他广告/隐私扩展并将跟踪保护调回「标准」。
                      </li>
                      <li>
                        打开开发者工具（<code className={INLINE_CODE_CLS}>F12</code>）检查{' '}
                        <code className={INLINE_CODE_CLS}>abs.twimg.com</code> 下的{' '}
                        <code className={INLINE_CODE_CLS}>main.*.js</code>、
                        <code className={INLINE_CODE_CLS}>vendor.*.js</code> 是否返回{' '}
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
                            核心脚本未加载完成。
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
                        点击「Try again」观察地址栏{' '}
                        <code className={INLINE_CODE_CLS}>?failedScript=</code>，清理{' '}
                        <code className={INLINE_CODE_CLS}>x.com</code> 站点数据后重试。
                      </li>
                      <li>
                        在无痕窗口仅保留 FeedSieve 对照测试；若稳定复现，请将控制台报错提交至{' '}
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
                    <span>申请与申诉</span>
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

function SectionHeading({ id, children }: { id: string; children: ReactNode }) {
  const copyAnchor = async () => {
    const url =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}#${id}`
        : `${SITE_URL}/guide#${id}`;
    try {
      await navigator.clipboard?.writeText(url);
      toast.success('已复制章节链接');
    } catch {
      toast.info('请从地址栏复制链接');
    }
  };

  return (
    <div className="group/heading flex items-center gap-1.5">
      <h2 className={SECTION_HEADING_CLS}>{children}</h2>
      <a
        href={`#${id}`}
        onClick={() => void copyAnchor()}
        aria-label={`复制「${typeof children === 'string' ? children : id}」章节链接`}
        title="复制章节链接"
        className="tone-focus inline-flex size-6 items-center justify-center rounded-[var(--tone-radius-sm)] text-[var(--tone-ink-faint)] opacity-0 transition-[opacity,color] duration-[var(--tone-dur-micro)] group-hover/heading:opacity-100 hover:text-[var(--tone-ink)] focus-visible:opacity-100"
      >
        <Link2 className="size-3.5" strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
      </a>
    </div>
  );
}

function EditorialRow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ToneHairlineRow interactive={false} className="px-0 py-4">
      <div className="grid gap-1.5 sm:grid-cols-[168px_minmax(0,1fr)] sm:gap-6">
        <h3 className="text-[length:var(--tone-text-caption)] font-medium text-[var(--tone-ink)]">
          {title}
        </h3>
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
