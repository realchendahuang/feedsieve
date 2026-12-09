/**
 * 「我和 TA 互动过什么（Conversations）」搜索查询构造（纯函数）。
 *
 * 零风控原则：扩展不替用户向 X 发后台搜索请求，只拼标准 x.com/search URL，
 * 由用户点击后浏览器打开结果页。默认 f=live（最新），按时间倒序还原全部日常往来回复。
 */
import { extractHandleFromPath } from '@feedsieve/x-adapter';
import { normalizeStrictHandle } from '../platform/xhr-bridge-guard';
import { cleanHandle, xSearchUrl } from './advanced';

/** replies = 双向回复交集（精准低噪）；mentions = 含正文中途 @ 提及（覆盖更广）。 */
export type ConversationScope = 'replies' | 'mentions';

export interface ConversationQueryOptions {
  scope?: ConversationScope;
  /** 目标账号的曾用 handle（源自本地备注），最多拼入前 2 个以补齐 X 搜索 to: 改名断层。 */
  targetAliases?: readonly string[];
}

const MAX_TARGET_ALIASES = 2;

/**
 * 拼装两人双向互动搜索式。
 *
 * 默认（replies）：`(from:me to:ta) OR (from:ta to:me)`
 * 带曾用名时：`(from:me (to:ta OR to:old_ta)) OR (from:ta to:me)`
 * 自己看自己主页或任一 handle 非法时返回 null，绝不拼出坏查询。
 */
export function buildConversationQuery(
  selfHandle: string | null | undefined,
  targetHandle: string | null | undefined,
  options: ConversationQueryOptions = {},
): string | null {
  const self = cleanHandle(selfHandle).toLowerCase();
  const target = cleanHandle(targetHandle).toLowerCase();
  if (!self || !target || self === target) return null;

  const aliases: string[] = [];
  const seen = new Set<string>([self, target]);
  for (const raw of options.targetAliases ?? []) {
    const cleaned = cleanHandle(raw).toLowerCase();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    aliases.push(cleaned);
    if (aliases.length >= MAX_TARGET_ALIASES) break;
  }

  if (options.scope === 'mentions') {
    const targets = [target, ...aliases].map((h) => `@${h}`);
    const toPart = targets.length > 1 ? `(${targets.join(' OR ')})` : targets[0]!;
    return `(from:${self} ${toPart}) OR (from:${target} @${self})`;
  }

  const targets = [target, ...aliases].map((h) => `to:${h}`);
  const toPart = targets.length > 1 ? `(${targets.join(' OR ')})` : targets[0]!;
  return `(from:${self} ${toPart}) OR (from:${target} to:${self})`;
}

/** 生成直达 X 搜索页的 URL（默认 f=live 最新，防止 f=top 折叠低赞日常对话）。 */
export function conversationSearchUrl(
  selfHandle: string | null | undefined,
  targetHandle: string | null | undefined,
  options: ConversationQueryOptions = {},
): string | null {
  const query = buildConversationQuery(selfHandle, targetHandle, options);
  if (!query) return null;
  return xSearchUrl(query, 'live');
}

const NAV_PROFILE_LINK_SELECTOR = [
  '[data-testid="AppTabBar_Profile_Link"]',
  'nav a[aria-label="Profile"]',
  'nav a[aria-label="个人资料"]',
  'nav a[aria-label="個人資料"]',
  'nav a[aria-label="プロフィール"]',
].join(', ');

/**
 * 被动 DOM 兜底读取当前登录账号（仅当 /account/settings.json 尚未到达时的本页内存态兜底，
 * 绝不写回权威存储 xSelfHandleV1）。兼容旧版 rweb 与 2026-12 无 testid 的新版 x-web。
 */
export function readDomSelfHandle(doc: Document = document): string | null {
  for (const link of doc.querySelectorAll<HTMLAnchorElement>(NAV_PROFILE_LINK_SELECTOR)) {
    if (link.closest('main, article, aside, [data-testid="sidebarColumn"]')) continue;
    const href = link.getAttribute('href');
    if (!href) continue;
    const extracted = extractHandleFromPath(href);
    const normalized = extracted ? normalizeStrictHandle(extracted) : null;
    if (normalized) return normalized;
  }
  // 新版 x-web 左下角账号切换按钮：含 .x-avatar 与 @handle 文本（排除主栏、推文与右侧栏）
  for (const btn of doc.querySelectorAll<HTMLElement>(
    'button:has(.x-avatar), [data-testid="SideNav_AccountSwitcher_Button"]',
  )) {
    if (btn.closest('main, article, aside, [data-testid="sidebarColumn"]')) continue;
    const match = /@([a-z0-9_]{1,15})\b/i.exec(btn.textContent ?? '');
    if (match?.[1]) {
      const normalized = normalizeStrictHandle(match[1]);
      if (normalized) return normalized;
    }
  }
  return null;
}
