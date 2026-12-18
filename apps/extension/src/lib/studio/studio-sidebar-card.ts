/**
 * X 首页右侧栏极简 3 行「创作速览小卡」（默认关闭，用户在「创作数据设置」按需开启）。
 * 复用 search-channels-bar.ts 已验证的双路径安全挂载位，绝不挂悬浮球，不干扰原生搜索栏。
 */
import { calibratePersonalRpm, computeEligibilityProgress } from '@feedsieve/metrics';
import { findSidebarCardMount } from '../content/search-channels-bar';
import { CONTENT_TONE_TOKENS_CSS } from '../content/tone-tokens';
import { formatCount } from '../insight/format';
import type { UiLanguage } from '../platform/i18n';
import { getStudioData, type StudioAccountData } from './studio-store';

export const STUDIO_SIDEBAR_ATTR = 'data-fs-studio-sidebar';
const STYLE_ID = 'fs-studio-sidebar-styles';

const COPY = {
  zh: {
    title: '创作速览',
    open: '看板 →',
    est: (lo: string, hi: string) => `本期预估 $${lo}–$${hi}`,
    sprint: (views: string, pct: number) => `90天蓝V展 ${views} (${pct}%)`,
    netFollows14d: (n: number) => `14天净涨粉 ${n >= 0 ? `+${n}` : n}`,
    verifiedShare: (pct: number) => `蓝V占比 ${pct}%`,
    noData: '打开 X 数据分析同步',
  },
  en: {
    title: 'Creator Studio',
    open: 'Open →',
    est: (lo: string, hi: string) => `Cycle est. $${lo}–$${hi}`,
    sprint: (views: string, pct: number) => `90D verified ${views} (${pct}%)`,
    netFollows14d: (n: number) => `14D net ${n >= 0 ? `+${n}` : n}`,
    verifiedShare: (pct: number) => `Verified ${pct}%`,
    noData: 'Open X Analytics to sync',
  },
} as const;

function ensureSidebarCardStyles(): void {
  const css = `
    ${CONTENT_TONE_TOKENS_CSS}
    .fs-studio-sidecard {
      margin: 0 0 14px;
      padding: 12px 14px;
      border-radius: var(--fs-tone-radius-lg, 16px);
      corner-shape: var(--fs-tone-corner, superellipse(1.75));
      border: 1px solid var(--fs-tone-border);
      background: var(--fs-tone-surface);
      color: var(--fs-tone-ink);
      box-shadow: var(--fs-tone-specular-top, none), var(--fs-tone-shadow-card);
      font-family: var(--fs-tone-sans);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .fs-studio-sidecard-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 13px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    .fs-studio-sidecard-link {
      border: 0;
      border-radius: var(--fs-tone-radius-sm, 6px);
      background: transparent;
      color: var(--fs-tone-accent-ink);
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      padding: 2px 6px;
      margin: -2px -6px;
      transition: color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease);
    }
    .fs-studio-sidecard-link:hover {
      background: var(--fs-tone-accent-soft);
    }
    .fs-studio-sidecard-link:focus-visible {
      outline: none;
      box-shadow: var(--fs-tone-focus);
    }
    .fs-studio-sidecard-main {
      font-size: 14px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: var(--fs-tone-ink);
    }
    .fs-studio-sidecard-sub {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 12px;
      color: var(--fs-tone-ink-muted);
      font-variant-numeric: tabular-nums;
    }
    .fs-studio-sidecard-sub:empty {
      display: none;
    }
    @media (prefers-reduced-motion: reduce) {
      .fs-studio-sidecard-link {
        transition: none;
      }
    }
  `;
  const existing = document.getElementById(STYLE_ID);
  if (existing) {
    if (existing.textContent !== css) existing.textContent = css;
    return;
  }
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = css;
  document.head.append(style);
}

function removeSidebarCards(): void {
  for (const el of document.querySelectorAll(`[${STUDIO_SIDEBAR_ATTR}]`)) {
    el.remove();
  }
}

export function createStudioSidebarCard(deps: {
  getLanguage: () => UiLanguage;
  getSelfHandle: () => string | null;
  isEnabled: () => boolean;
  openStudioPanel: () => void;
}) {
  let latestData: StudioAccountData | null = null;

  const render = (data: StudioAccountData | null): void => {
    if (!deps.isEnabled()) {
      removeSidebarCards();
      return;
    }
    // 不在创作者工作室与数据分析后台页重复出现
    if (/^\/i\/(account_analytics|jf\/creators)(\/|$)/.test(location.pathname)) {
      removeSidebarCards();
      return;
    }
    const target = findSidebarCardMount();
    if (!target) return;
    ensureSidebarCardStyles();

    const lang = deps.getLanguage();
    const c = COPY[lang];

    let card = document.querySelector<HTMLElement>(`[${STUDIO_SIDEBAR_ATTR}]`);
    let title: HTMLSpanElement | null = null;
    let openBtn: HTMLButtonElement | null = null;
    let mainLine: HTMLDivElement | null = null;
    let subLine: HTMLDivElement | null = null;

    if (!card) {
      card = document.createElement('section');
      card.className = 'fs-studio-sidecard';
      card.setAttribute(STUDIO_SIDEBAR_ATTR, '1');

      const head = document.createElement('div');
      head.className = 'fs-studio-sidecard-head';
      title = document.createElement('span');
      title.className = 'fs-studio-sidecard-title';
      openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'fs-studio-sidecard-link';
      openBtn.addEventListener('click', () => deps.openStudioPanel());
      head.append(title, openBtn);

      mainLine = document.createElement('div');
      mainLine.className = 'fs-studio-sidecard-main';

      subLine = document.createElement('div');
      subLine.className = 'fs-studio-sidecard-sub';

      card.append(head, mainLine, subLine);
      if (target.before) target.parent.insertBefore(card, target.before);
      else target.parent.append(card);
    } else {
      title = card.querySelector<HTMLSpanElement>('.fs-studio-sidecard-title');
      openBtn = card.querySelector<HTMLButtonElement>('.fs-studio-sidecard-link');
      mainLine = card.querySelector<HTMLDivElement>('.fs-studio-sidecard-main');
      subLine = card.querySelector<HTMLDivElement>('.fs-studio-sidecard-sub');
    }

    if (title && title.textContent !== c.title) title.textContent = c.title;
    if (openBtn && openBtn.textContent !== c.open) openBtn.textContent = c.open;

    let mainText: string = c.noData;
    const subParts: string[] = [];

    if (data && data.daily.length > 0) {
      const cal = calibratePersonalRpm({
        payouts: data.rewards?.payouts ?? [],
        nextPayoutDate: data.rewards?.nextPayoutDate,
        daily: data.daily,
        contentItems: data.contentItems,
      });
      if (cal.calibrated && cal.estimatedLowUsd !== null && cal.estimatedHighUsd !== null) {
        mainText = c.est(cal.estimatedLowUsd.toFixed(0), cal.estimatedHighUsd.toFixed(0));
      } else {
        const elig = computeEligibilityProgress({
          daily: data.daily,
          verifiedFollowers: data.followers.verified,
        });
        mainText = c.sprint(
          formatCount(elig.verifiedViews90d, lang),
          Math.round(elig.viewsRatio * 100),
        );
      }

      const recent14 = data.daily.slice(-14);
      const net14 = recent14.reduce((acc, d) => acc + (d.follows - d.unfollows), 0);
      const imp14 = recent14.reduce((acc, d) => acc + d.impressions, 0);
      const ver14 = recent14.reduce((acc, d) => acc + d.verifiedImpressions, 0);
      subParts.push(c.netFollows14d(net14));
      if (imp14 > 0) {
        subParts.push(c.verifiedShare(Math.round((ver14 / imp14) * 100)));
      }
    }

    if (mainLine && mainLine.textContent !== mainText) {
      mainLine.textContent = mainText;
    }
    if (subLine) {
      const subKey = subParts.join('|');
      if (subLine.dataset.fsSubKey !== subKey) {
        subLine.dataset.fsSubKey = subKey;
        subLine.replaceChildren(
          ...subParts.map((part) => {
            const span = document.createElement('span');
            span.textContent = part;
            return span;
          }),
        );
      }
    }
  };

  return {
    tick(overrideData?: StudioAccountData | null): void {
      if (!deps.isEnabled()) {
        removeSidebarCards();
        return;
      }
      if (overrideData !== undefined) {
        latestData = overrideData;
        render(latestData);
        return;
      }
      void getStudioData(deps.getSelfHandle())
        .then((d) => {
          latestData = d;
          render(latestData);
        })
        .catch(() => undefined);
    },
    stop(): void {
      latestData = null;
      removeSidebarCards();
    },
  };
}
