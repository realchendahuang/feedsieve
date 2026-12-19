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

/** 仅在用户主动点击属地徽章时单发 1 次 AboutAccountQuery。 */
export async function fetchAboutProfileOnce(
  handle: string,
): Promise<
  | { ok: true; origin: CachedAccountOrigin }
  | { ok: false; reason: 'cooldown' | 'no-query' | 'failed' | 'empty' }
> {
  const key = handle.trim().replace(/^@+/, '').toLowerCase();
  const cached = getCachedAccountOrigin(key);
  if (cached && Date.now() - cached.fetchedAt < TTL_MS) {
    return { ok: true, origin: cached };
  }
  if (Date.now() < cooldownUntil) return { ok: false, reason: 'cooldown' };
  const entry = defaultGraphqlQueryRegistry.get('AboutAccountQuery');
  const csrf = readCsrfCookie();
  if (!entry?.queryId || !csrf) return { ok: false, reason: 'no-query' };

  const variables = encodeURIComponent(JSON.stringify({ screenName: handle.replace(/^@+/, '') }));
  const url = `https://x.com/i/api/graphql/${entry.queryId}/AboutAccountQuery?variables=${variables}`;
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
      return { ok: false, reason: 'cooldown' };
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
  }
}

/** 在当前博主主页资料卡渲染 1 枚轻量属地微徽章（已缓存直接展示，未缓存点击单查）。 */
export function ensureProfileOriginChip(handle: string | null): void {
  const existing = document.getElementById(ORIGIN_BADGE_ID);
  if (!handle) {
    existing?.remove();
    return;
  }
  const key = handle.trim().replace(/^@+/, '').toLowerCase();
  const cached = getCachedAccountOrigin(key);
  const label = cached ? formatOriginChipText(cached) : '🌐 查看属地';

  if (existing && existing.dataset.handle === key) {
    if (existing.textContent !== label) existing.textContent = label;
    return;
  }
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
    btn.disabled = true;
    btn.textContent = '查询中…';
    void fetchAboutProfileOnce(key).then((result) => {
      btn.disabled = false;
      if (result.ok) {
        btn.textContent = formatOriginChipText(result.origin);
        if (result.origin.isLocationAccurate === false) {
          btn.style.color = 'var(--fs-tone-warning-ink, #d97706)';
        }
      } else if (result.reason === 'cooldown') {
        btn.textContent = '限流休息中';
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
  document.getElementById(ORIGIN_BADGE_ID)?.remove();
}
