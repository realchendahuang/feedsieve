/**
 * 账号属地与透明度微卡（对标 X-Posed / x-origin，严格低风控版）：
 * - 被动优先：捕获 X 自己加载的 `AboutAccountQuery` 响应，按 handle 存入本地 LRU 缓存
 *   （storage.local `accountOriginCacheV1`，上限 3,000 条，14 天过期，100% 纯本机）。
 * - 按需单发：仅在用户点击博主主页资料卡上的「属地」微徽章时，才复用已捕获的 queryId
 *   单发 1 次 AboutAccountQuery；遇 429 立即熔断退避 10 分钟，绝不在时间线自动批量请求。
 */
import {
  defaultGraphqlQueryRegistry,
  parseAboutAccountQuery,
  type ParsedAboutProfile,
} from '@feedsieve/x-adapter';
import { enqueueStorageWrite } from '../platform/storage-mutex';

export const ACCOUNT_ORIGIN_CACHE_KEY = 'accountOriginCacheV1';
const MAX_CACHE_ENTRIES = 3000;
const TTL_MS = 14 * 24 * 60 * 60 * 1000;
const RATE_LIMIT_COOLDOWN_MS = 10 * 60 * 1000;
const ORIGIN_BADGE_ID = 'feedsieve-account-origin-chip';
const ORIGIN_CARD_ID = 'feedsieve-account-origin-card';
const ORIGIN_STYLE_ID = 'feedsieve-account-origin-style';

function ensureOriginStyles(): void {
  if (document.getElementById(ORIGIN_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = ORIGIN_STYLE_ID;
  style.textContent = `
    #${ORIGIN_BADGE_ID}:focus-visible,
    #${ORIGIN_CARD_ID} button:focus-visible {
      outline: 2px solid var(--fs-tone-accent, #0ea5e9);
      outline-offset: 2px;
    }
    #${ORIGIN_CARD_ID} {
      background: var(--fs-tone-surface-solid, #18181b);
      color: var(--fs-tone-ink, #f4f4f5);
      border: 1px solid var(--fs-tone-border, rgba(128,128,128,0.28));
      box-shadow: var(--fs-tone-shadow-pop, 0 14px 36px rgba(0,0,0,0.28));
      font-family: var(--fs-tone-sans, system-ui, sans-serif);
    }
  `;
  (document.head ?? document.documentElement).appendChild(style);
}

export interface CachedAccountOrigin {
  handle: string;
  accountBasedIn?: string;
  isLocationAccurate?: boolean;
  signupSource?: string;
  createdAt?: number;
  usernameChangesCount?: number;
  fetchedAt: number;
}

const COUNTRY_FLAGS: Record<string, string> = {
  'united states': '🇺🇸',
  usa: '🇺🇸',
  china: '🇨🇳',
  taiwan: '🇹🇼',
  'hong kong': '🇭🇰',
  japan: '🇯🇵',
  'south korea': '🇰🇷',
  korea: '🇰🇷',
  singapore: '🇸🇬',
  'united kingdom': '🇬🇧',
  uk: '🇬🇧',
  canada: '🇨🇦',
  australia: '🇦🇺',
  germany: '🇩🇪',
  france: '🇫🇷',
  india: '🇮🇳',
  brazil: '🇧🇷',
  russia: '🇷🇺',
  netherlands: '🇳🇱',
  spain: '🇪🇸',
  italy: '🇮🇹',
  sweden: '🇸🇪',
  switzerland: '🇨🇭',
  vietnam: '🇻🇳',
  thailand: '🇹🇭',
  malaysia: '🇲🇾',
  indonesia: '🇮🇩',
  philippines: '🇵🇭',
  uae: '🇦🇪',
  'united arab emirates': '🇦🇪',
  turkey: '🇹🇷',
  nigeria: '🇳🇬',
  pakistan: '🇵🇰',
};

export function countryFlagFor(country?: string): string {
  if (!country) return '🌐';
  return COUNTRY_FLAGS[country.trim().toLowerCase()] ?? '🌍';
}

export function formatOriginChipText(origin: CachedAccountOrigin): string {
  const parts: string[] = [];
  if (origin.accountBasedIn) {
    parts.push(`${countryFlagFor(origin.accountBasedIn)} ${origin.accountBasedIn}`);
  }
  if (origin.isLocationAccurate === false) parts.push('代理?');
  if (origin.usernameChangesCount && origin.usernameChangesCount > 0) {
    parts.push(`改名${origin.usernameChangesCount}次`);
  }
  return parts.join(' · ') || '属地未知';
}

let memoryCache = new Map<string, CachedAccountOrigin>();
let loaded = false;
let cooldownUntil = 0;
type FetchOriginResult =
  | { ok: true; origin: CachedAccountOrigin }
  | { ok: false; reason: 'cooldown' | 'no-query' | 'failed' | 'empty'; retryInMin?: number };
const inFlightRequests = new Map<string, Promise<FetchOriginResult>>();
let cardCleanup: (() => void) | null = null;

function closeOriginCard(restoreFocus = false): void {
  cardCleanup?.();
  cardCleanup = null;
  const card = document.getElementById(ORIGIN_CARD_ID);
  card?.remove();
  if (restoreFocus) {
    document.getElementById(ORIGIN_BADGE_ID)?.focus({ preventScroll: true });
  }
}

function formatCreatedInfo(createdAt?: number): string {
  if (!createdAt || !Number.isFinite(createdAt)) return '未知';
  const d = new Date(createdAt);
  const dateStr = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  const days = Math.max(0, Math.floor((Date.now() - createdAt) / (24 * 60 * 60 * 1000)));
  if (days >= 365) return `${dateStr}（${(days / 365).toFixed(1)} 年）`;
  return `${dateStr}（${days} 天）`;
}

function onOriginCardKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.stopPropagation();
    closeOriginCard(true);
  }
}

function openOriginCard(anchor: HTMLElement, origin: CachedAccountOrigin): void {
  if (document.getElementById(ORIGIN_CARD_ID)) {
    closeOriginCard(true);
    return;
  }
  ensureOriginStyles();
  const card = document.createElement('div');
  card.id = ORIGIN_CARD_ID;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', `@${origin.handle} 属地与透明度`);
  Object.assign(card.style, {
    position: 'fixed',
    zIndex: '2147483642',
    width: '256px',
    padding: '10px 12px',
    borderRadius: '12px',
    fontSize: '12px',
    lineHeight: '1.5',
  });

  const head = document.createElement('div');
  Object.assign(head.style, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    marginBottom: '6px',
    fontWeight: '600',
  });
  const title = document.createElement('span');
  title.textContent = `@${origin.handle}`;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', '关闭');
  Object.assign(closeBtn.style, {
    border: '0',
    background: 'transparent',
    color: 'var(--fs-tone-ink-muted, inherit)',
    fontSize: '16px',
    lineHeight: '1',
    cursor: 'pointer',
    padding: '0 4px',
  });
  closeBtn.addEventListener('click', () => closeOriginCard(true));
  head.append(title, closeBtn);

  const rows: Array<[string, string]> = [
    [
      '属地',
      origin.accountBasedIn
        ? `${countryFlagFor(origin.accountBasedIn)} ${origin.accountBasedIn}`
        : '未知',
    ],
    [
      '准确度',
      origin.isLocationAccurate === false
        ? '可能使用代理 / VPN'
        : origin.isLocationAccurate === true
          ? '较高'
          : '未知',
    ],
    ['注册时间', formatCreatedInfo(origin.createdAt)],
    [
      '改名次数',
      origin.usernameChangesCount !== undefined ? `${origin.usernameChangesCount} 次` : '未知',
    ],
    ['注册来源', origin.signupSource ?? '未知'],
  ];

  const dl = document.createElement('dl');
  Object.assign(dl.style, {
    margin: '0',
    display: 'grid',
    gridTemplateColumns: '64px 1fr',
    gap: '4px 8px',
  });
  for (const [k, v] of rows) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    dt.style.color = 'var(--fs-tone-ink-muted, #9ca3af)';
    const dd = document.createElement('dd');
    dd.textContent = v;
    dd.style.margin = '0';
    dd.style.wordBreak = 'break-word';
    dl.append(dt, dd);
  }

  card.append(head, dl);
  document.body.appendChild(card);

  const rect = anchor.getBoundingClientRect();
  const cRect = card.getBoundingClientRect();
  card.style.left = `${Math.min(window.innerWidth - cRect.width - 12, Math.max(12, rect.left))}px`;
  card.style.top = `${Math.min(window.innerHeight - cRect.height - 12, rect.bottom + 6)}px`;

  const onPointer = (e: PointerEvent): void => {
    if (!card.contains(e.target as Node) && !anchor.contains(e.target as Node)) {
      closeOriginCard(false);
    }
  };
  document.addEventListener('keydown', onOriginCardKeyDown, true);
  document.addEventListener('pointerdown', onPointer, true);
  cardCleanup = () => {
    document.removeEventListener('keydown', onOriginCardKeyDown, true);
    document.removeEventListener('pointerdown', onPointer, true);
  };
  closeBtn.focus({ preventScroll: true });
}

function pruneAndTrim(
  map: Map<string, CachedAccountOrigin>,
  now = Date.now(),
): Map<string, CachedAccountOrigin> {
  const next = new Map<string, CachedAccountOrigin>();
  const entries = [...map.entries()]
    .filter(([, v]) => now - v.fetchedAt < TTL_MS)
    .toSorted((a, b) => b[1].fetchedAt - a[1].fetchedAt)
    .slice(0, MAX_CACHE_ENTRIES);
  for (const [k, v] of entries) next.set(k, v);
  return next;
}

export async function loadAccountOriginCache(): Promise<Map<string, CachedAccountOrigin>> {
  if (loaded) return memoryCache;
  try {
    const data = await browser.storage.local.get(ACCOUNT_ORIGIN_CACHE_KEY);
    const raw = data[ACCOUNT_ORIGIN_CACHE_KEY];
    if (raw && typeof raw === 'object') {
      const temp = new Map<string, CachedAccountOrigin>();
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (!v || typeof v !== 'object') continue;
        const entry = v as Partial<CachedAccountOrigin>;
        if (typeof entry.handle !== 'string' || typeof entry.fetchedAt !== 'number') continue;
        temp.set(k.toLowerCase(), entry as CachedAccountOrigin);
      }
      memoryCache = pruneAndTrim(temp);
    }
  } catch {
    // 读取失败时保持空缓存，不阻塞页面
  }
  loaded = true;
  return memoryCache;
}

export function getCachedAccountOrigin(handle: string): CachedAccountOrigin | undefined {
  return memoryCache.get(handle.trim().replace(/^@+/, '').toLowerCase());
}

export function recordAboutProfiles(
  profiles: readonly ParsedAboutProfile[],
  now = Date.now(),
): void {
  if (profiles.length === 0) return;
  for (const p of profiles) {
    const key = p.handle.trim().replace(/^@+/, '').toLowerCase();
    if (!key) continue;
    memoryCache.set(key, {
      handle: key,
      ...(p.accountBasedIn ? { accountBasedIn: p.accountBasedIn } : {}),
      ...(p.isLocationAccurate !== undefined ? { isLocationAccurate: p.isLocationAccurate } : {}),
      ...(p.signupSource ? { signupSource: p.signupSource } : {}),
      ...(p.createdAt !== undefined ? { createdAt: p.createdAt } : {}),
      ...(p.usernameChangesCount !== undefined
        ? { usernameChangesCount: p.usernameChangesCount }
        : {}),
      fetchedAt: now,
    });
  }
  memoryCache = pruneAndTrim(memoryCache, now);
  void enqueueStorageWrite(async () => {
    await browser.storage.local.set({
      [ACCOUNT_ORIGIN_CACHE_KEY]: Object.fromEntries(memoryCache.entries()),
    });
  }).catch(() => undefined);
}

function readCsrfCookie(): string | null {
  const match = document.cookie.match(/(?:^|;\s*)ct0=([^;]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

/** 仅在用户主动点击属地徽章时单发 1 次 AboutAccountQuery（带 in-flight 并发去重）。 */
export async function fetchAboutProfileOnce(handle: string): Promise<FetchOriginResult> {
  const key = handle.trim().replace(/^@+/, '').toLowerCase();
  const cached = getCachedAccountOrigin(key);
  if (cached && Date.now() - cached.fetchedAt < TTL_MS) {
    return { ok: true, origin: cached };
  }
  if (Date.now() < cooldownUntil) {
    return {
      ok: false,
      reason: 'cooldown',
      retryInMin: Math.max(1, Math.ceil((cooldownUntil - Date.now()) / 60_000)),
    };
  }
  const existingReq = inFlightRequests.get(key);
  if (existingReq) return existingReq;

  const entry = defaultGraphqlQueryRegistry.get('AboutAccountQuery');
  const csrf = readCsrfCookie();
  if (!entry?.queryId || !csrf) return { ok: false, reason: 'no-query' };

  const variables = encodeURIComponent(JSON.stringify({ screenName: handle.replace(/^@+/, '') }));
  const url = `https://x.com/i/api/graphql/${entry.queryId}/AboutAccountQuery?variables=${variables}`;
  const req = (async (): Promise<FetchOriginResult> => {
    try {
      const res = await fetch(url, {
        credentials: 'include',
        headers: {
          'x-csrf-token': csrf,
          'x-twitter-active-user': 'yes',
          'x-twitter-auth-type': 'OAuth2Session',
        },
      });
      if (res.status === 429) {
        cooldownUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
        return {
          ok: false,
          reason: 'cooldown',
          retryInMin: Math.ceil(RATE_LIMIT_COOLDOWN_MS / 60_000),
        };
      }
      if (!res.ok) return { ok: false, reason: 'failed' };
      const body = await res.json();
      const parsed = parseAboutAccountQuery(body);
      if (!parsed.aboutProfiles || parsed.aboutProfiles.length === 0) {
        return { ok: false, reason: 'empty' };
      }
      recordAboutProfiles(parsed.aboutProfiles);
      const saved = getCachedAccountOrigin(key);
      return saved ? { ok: true, origin: saved } : { ok: false, reason: 'empty' };
    } catch {
      return { ok: false, reason: 'failed' };
    } finally {
      inFlightRequests.delete(key);
    }
  })();
  inFlightRequests.set(key, req);
  return req;
}

/** 在当前博主主页资料卡渲染 1 枚轻量属地微徽章（已缓存直接展示，未缓存点击单查）。 */
export function ensureProfileOriginChip(handle: string | null): void {
  const existing = document.getElementById(ORIGIN_BADGE_ID);
  if (!handle) {
    closeOriginCard(false);
    existing?.remove();
    return;
  }
  ensureOriginStyles();
  const key = handle.trim().replace(/^@+/, '').toLowerCase();
  const cached = getCachedAccountOrigin(key);
  const label = cached ? formatOriginChipText(cached) : '🌐 查看属地';

  if (existing && existing.dataset.handle === key) {
    if (existing.textContent !== label) existing.textContent = label;
    return;
  }
  closeOriginCard(false);
  existing?.remove();

  const host =
    document.querySelector('[data-testid="UserProfileHeader_Items"]') ??
    document.querySelector('[data-testid="UserName"]');
  if (!host) return;

  const btn = document.createElement('button');
  btn.id = ORIGIN_BADGE_ID;
  btn.type = 'button';
  btn.dataset.handle = key;
  btn.textContent = label;
  btn.title = '查看 X 公开账号属地与透明度信息';
  Object.assign(btn.style, {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    marginLeft: '6px',
    padding: '2px 8px',
    borderRadius: '999px',
    border: '1px solid var(--fs-tone-border, rgba(128,128,128,0.28))',
    background: 'transparent',
    color:
      cached?.isLocationAccurate === false
        ? 'var(--fs-tone-warning-ink, #d97706)'
        : 'var(--fs-tone-ink-muted, #6b7280)',
    fontFamily: 'var(--fs-tone-sans, system-ui, sans-serif)',
    fontSize: '12px',
    lineHeight: '1.4',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  });
  btn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const latest = getCachedAccountOrigin(key);
    if (latest && Date.now() - latest.fetchedAt < TTL_MS) {
      openOriginCard(btn, latest);
      return;
    }
    btn.disabled = true;
    btn.textContent = '查询中…';
    void fetchAboutProfileOnce(key).then((result) => {
      btn.disabled = false;
      if (result.ok) {
        btn.textContent = formatOriginChipText(result.origin);
        if (result.origin.isLocationAccurate === false) {
          btn.style.color = 'var(--fs-tone-warning-ink, #d97706)';
        }
        openOriginCard(btn, result.origin);
      } else if (result.reason === 'cooldown') {
        btn.textContent = result.retryInMin ? `限流休息中（${result.retryInMin}m）` : '限流休息中';
      } else if (result.reason === 'no-query') {
        btn.textContent = '需先浏览「关于」';
      } else {
        btn.textContent = '暂无属地';
      }
    });
  });
  host.appendChild(btn);
}

export function clearProfileOriginChip(): void {
  closeOriginCard(false);
  document.getElementById(ORIGIN_BADGE_ID)?.remove();
}
