/**
 * 创作者工作室被动消费器（ISOLATED world）：
 * 1. 监听 MAIN world 的 `STUDIO_DATA_EVENT`，消毒后落盘本地分桶存储 `studio-store.ts`；
 * 2. 在 `/i/jf/creators/original_content_rewards` 页面只读观察主列文本并记录历史实发与开通态；
 * 3. 在 `/i/account_analytics/*` 与 `/i/jf/creators/*` 读取当前导航栏已渲染的登录头像/昵称（供引导就绪卡使用）。
 *
 * 绝不主动向 X 发起任何网络请求，绝不向任何服务器上传创作者后台数据。
 */
import { parseRewardsDomLines } from '@feedsieve/x-adapter';
import { STUDIO_DATA_EVENT } from '../platform/main-world-bridge';
import {
  getStudioGuideState,
  mergeStudioEvent,
  mergeStudioRewards,
  sanitizeStudioEvent,
  setStudioGuideState,
  type StudioAccountData,
} from './studio-store';

export const REWARDS_PAGE_PATH_RE = /^\/i\/jf\/creators\/original_content_rewards(\/|$)/;

function extractMainLeafLines(root: ParentNode): string[] {
  const main = root.querySelector('main');
  if (!main) return [];
  // 优先限定在主内容列（排除右侧栏的直播、推荐关注与页脚）
  const primary =
    main.querySelector('[data-testid="primaryColumn"]') ?? main.firstElementChild ?? main;
  const lines: string[] = [];
  const walker = document.createTreeWalker(primary, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const text = (node.textContent ?? '').trim();
    if (text) lines.push(text);
    node = walker.nextNode();
  }
  return lines;
}

function findAccountSwitcherButton(): Element | null {
  const legacy = document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]');
  if (legacy) return legacy;
  // 2026-12 新版 x-web 无 data-testid：左侧主导航可能是 <header role="banner"> / <header> / <nav>
  // 严格排除 <main> 与 <aside> 内部，避免误认推文作者或右侧栏推荐关注
  for (const rail of document.querySelectorAll('header[role="banner"], header, nav')) {
    if (rail.closest('main, aside')) continue;
    for (const btn of rail.querySelectorAll('button, [role="button"]')) {
      if (!btn.querySelector('img[src^="https://pbs.twimg.com/profile_images/"]')) continue;
      if (/@[a-zA-Z0-9_]{1,15}\b/.test(btn.textContent ?? '')) return btn;
    }
  }
  return null;
}

/** 从 X 页面左侧账号菜单提取当前登录账号的 handle / 头像 / 昵称（零额外请求）。 */
export function readSelfIdentityFromDom(): {
  handle?: string;
  displayName?: string;
  avatarUrl?: string;
} {
  try {
    const switcher = findAccountSwitcherButton();
    if (!switcher) return {};
    const img = switcher.querySelector<HTMLImageElement>('img[src^="https://pbs.twimg.com/"]');
    const textLines = (switcher.textContent ?? '')
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const handleLine = textLines.find((line) => /^@[a-zA-Z0-9_]{1,15}$/.test(line));
    const fallbackHandle = handleLine
      ? handleLine.slice(1).toLowerCase()
      : /@([a-zA-Z0-9_]{1,15})\b/.exec(switcher.textContent ?? '')?.[1]?.toLowerCase();
    const displayName = textLines.find(
      (line) =>
        line !== handleLine &&
        !line.startsWith('@') &&
        !line.includes('未读') &&
        !line.includes('unread'),
    );
    return {
      ...(fallbackHandle ? { handle: fallbackHandle } : {}),
      ...(displayName ? { displayName: displayName.slice(0, 60) } : {}),
      ...(img?.src ? { avatarUrl: img.src } : {}),
    };
  } catch {
    return {};
  }
}

async function syncGuideAvatarIfNeeded(): Promise<void> {
  const identity = readSelfIdentityFromDom();
  if (!identity.avatarUrl && !identity.displayName) return;
  const guide = await getStudioGuideState();
  if (guide.status === 'active' || guide.status === 'ready_pending') {
    if (guide.avatarUrl !== identity.avatarUrl || guide.displayName !== identity.displayName) {
      await setStudioGuideState({
        ...(identity.avatarUrl ? { avatarUrl: identity.avatarUrl } : {}),
        ...(identity.displayName ? { displayName: identity.displayName } : {}),
      });
    }
  }
}

export function createStudioIngest(deps: {
  getSelfHandle: () => string | null;
  isEnabled: () => boolean;
  onUpdated?: (data: StudioAccountData) => void;
}) {
  let rewardsTimer: ReturnType<typeof setTimeout> | null = null;
  let lastRewardsSig = '';

  const resolveHandle = (): string | null => {
    return deps.getSelfHandle() ?? readSelfIdentityFromDom().handle ?? null;
  };

  const scanRewardsDom = (): void => {
    if (!deps.isEnabled()) return;
    if (!REWARDS_PAGE_PATH_RE.test(location.pathname)) return;
    const lines = extractMainLeafLines(document);
    const parsed = parseRewardsDomLines(lines, Date.now());
    if (!parsed) return;
    const sig = JSON.stringify({
      enrolled: parsed.enrolled,
      total: parsed.totalEarnedUsd,
      next: parsed.nextPayoutDate,
      payouts: parsed.payouts,
    });
    if (sig === lastRewardsSig) return;
    lastRewardsSig = sig;
    void syncGuideAvatarIfNeeded().catch(() => undefined);
    void mergeStudioRewards(resolveHandle(), parsed)
      .then((updated) => deps.onUpdated?.(updated))
      .catch(() => undefined);
  };

  const scheduleRewardsScan = (): void => {
    if (!deps.isEnabled()) return;
    if (!REWARDS_PAGE_PATH_RE.test(location.pathname)) return;
    if (rewardsTimer) clearTimeout(rewardsTimer);
    rewardsTimer = setTimeout(() => {
      rewardsTimer = null;
      scanRewardsDom();
    }, 600);
  };

  const onStudioData = (event: Event): void => {
    if (!deps.isEnabled()) return;
    try {
      const detail = (event as CustomEvent<string>).detail;
      if (typeof detail !== 'string') return;
      const sanitized = sanitizeStudioEvent(JSON.parse(detail));
      if (!sanitized) return;
      void syncGuideAvatarIfNeeded().catch(() => undefined);
      void mergeStudioEvent(resolveHandle(), sanitized)
        .then((updated) => deps.onUpdated?.(updated))
        .catch(() => undefined);
    } catch {
      // 忽略格式异常事件，绝不影响 X 页面
    }
  };

  let rewardsObserver: MutationObserver | null = null;

  const startRewardsObserver = (): void => {
    if (rewardsObserver || typeof MutationObserver === 'undefined') return;
    rewardsObserver = new MutationObserver(() => {
      if (REWARDS_PAGE_PATH_RE.test(location.pathname)) scheduleRewardsScan();
    });
    if (document.body) {
      rewardsObserver.observe(document.body, { childList: true, subtree: true });
    }
  };

  return {
    listen(signal: AbortSignal): void {
      document.addEventListener(STUDIO_DATA_EVENT, onStudioData, { signal });
      startRewardsObserver();
      scheduleRewardsScan();
      signal.addEventListener(
        'abort',
        () => {
          if (rewardsTimer) clearTimeout(rewardsTimer);
          rewardsObserver?.disconnect();
          rewardsObserver = null;
        },
        { once: true },
      );
    },
    onNavigate(): void {
      lastRewardsSig = '';
      scheduleRewardsScan();
    },
  };
}
