/**
 * FeedSieve Local Bridge 共享安全分权协议契约与纯校验函数。
 *
 * 安全红线（协议层硬约束）：
 * 1. 仅限本机回环地址 `127.0.0.1`（默认端口 `41973`），拒绝公网/局域网绑定与非法 Host（防 DNS Rebinding）。
 * 2. 严格读写分权，默认全关闭：
 *    - 只读快照 Scope：`hot` | `bookmarks` | `profile` | `crm` | `studio`，必须显式勾选 + 6 位配对码换取 Bearer Token。
 *    - 受控草稿通道 `DraftChannel`：仅允许写入可见草稿文本或文章 Markdown，需人工在 X 编辑器审核发布。
 * 3. 协议层彻底禁止任何读取 `ct0`/Cookie/登录凭证、自动发帖、自动点赞、自动关注、自动拉黑的操作类型。
 */

export const LOCAL_BRIDGE_HOST = '127.0.0.1' as const;
export const LOCAL_BRIDGE_DEFAULT_PORT = 41973 as const;
export const LOCAL_BRIDGE_MIN_PORT = 1024;
export const LOCAL_BRIDGE_MAX_PORT = 65535;
export const LOCAL_BRIDGE_PROTOCOL_VERSION = 1 as const;

export const LOCAL_BRIDGE_SCOPES = ['hot', 'bookmarks', 'profile', 'crm', 'studio'] as const;
export type ReadScope = (typeof LOCAL_BRIDGE_SCOPES)[number];
export type LocalBridgeScope = ReadScope;

export const LOCAL_BRIDGE_DRAFT_KINDS = ['post', 'article'] as const;
export type BridgeDraftKind = (typeof LOCAL_BRIDGE_DRAFT_KINDS)[number];

/** 协议层明文禁止的操作集合（供安全审计与输入拒绝校验共用）。 */
export const FORBIDDEN_BRIDGE_OPERATIONS = [
  'read_cookies',
  'read_ct0',
  'auto_post',
  'auto_like',
  'auto_follow',
  'auto_block',
] as const;
export type ForbiddenBridgeOperation = (typeof FORBIDDEN_BRIDGE_OPERATIONS)[number];

/** 协议允许的唯一两类操作：只读快照与受控草稿写入。 */
export type BridgeOperationKind = 'read_snapshot' | 'write_draft';

export const LOCAL_BRIDGE_MAX_DRAFT_TEXT_LEN = 25_000;
export const LOCAL_BRIDGE_MAX_DRAFT_TITLE_LEN = 200;
export const LOCAL_BRIDGE_MAX_PAYLOAD_BYTES = 10 * 1024 * 1024;

export const OBSIDIAN_MANAGED_START = '<!-- feedsieve:start -->';
export const OBSIDIAN_MANAGED_END = '<!-- feedsieve:end -->';

const PAIR_CODE_RE = /^\d{6}$/;
const BRIDGE_TOKEN_RE = /^[A-Za-z0-9._~+/=-]{16,256}$/;
const SCOPE_SET: ReadonlySet<string> = new Set(LOCAL_BRIDGE_SCOPES);
const FORBIDDEN_FIELD_KEYS: ReadonlySet<string> = new Set([
  'ct0',
  'cookie',
  'cookies',
  'auth_token',
  'authtoken',
  'session',
  'authorization',
  'autopost',
  'auto_post',
  'autolike',
  'auto_like',
  'autofollow',
  'auto_follow',
  'autoblock',
  'auto_block',
  'read_cookies',
  'read_ct0',
  'publish',
  'autopublish',
  'auto_publish',
]);

/** 受控草稿通道配置：与只读 Scope 严格隔离，绝不具备自动发布能力。 */
export interface DraftChannel {
  enabled: boolean;
}

/** 本机 Local Bridge 配置契约（默认全部关闭）。 */
export interface LocalBridgeConfig {
  enabled: boolean;
  host: typeof LOCAL_BRIDGE_HOST;
  port: number;
  scopes: LocalBridgeScope[];
  draftChannel: DraftChannel;
  pairCode?: string;
  token?: string;
  pairedAt?: number;
}

export function createDefaultLocalBridgeConfig(): LocalBridgeConfig {
  return {
    enabled: false,
    host: LOCAL_BRIDGE_HOST,
    port: LOCAL_BRIDGE_DEFAULT_PORT,
    scopes: [],
    draftChannel: { enabled: false },
  };
}

export const DEFAULT_LOCAL_BRIDGE_CONFIG: Readonly<LocalBridgeConfig> = Object.freeze({
  enabled: false,
  host: LOCAL_BRIDGE_HOST,
  port: LOCAL_BRIDGE_DEFAULT_PORT,
  scopes: [],
  draftChannel: Object.freeze({ enabled: false }),
});

export interface BridgeTweetMetrics {
  views?: number;
  likes?: number;
  retweets?: number;
  replies?: number;
  quotes?: number;
  bookmarks?: number;
}

export interface BridgeHotItem {
  id: string;
  authorHandle: string;
  authorDisplayName?: string;
  text: string;
  url?: string;
  createdAt?: number;
  capturedAt?: number;
  score?: number;
  velocity?: number;
  opportunityScore?: number;
  replyOpportunity?: string;
  aiLabel?: 'human' | 'suspect' | 'ai' | 'unknown';
  metrics?: BridgeTweetMetrics;
  tags?: string[];
}

export interface BridgeBookmarkQuotedTweet {
  postId?: string;
  authorHandle: string;
  authorDisplayName?: string;
  text: string;
  createdAt?: number;
  media?: string;
  mediaUrl?: string;
}

export interface BridgeBookmarkThreadTweet {
  tweetId: string;
  text: string;
  createdAt?: number;
  media?: string;
  mediaUrl?: string;
  mediaUrls?: string[];
  urls?: string[];
}

export interface BridgeBookmarkItem {
  tweetId: string;
  authorHandle: string;
  authorDisplayName?: string;
  text: string;
  createdAt?: number;
  bookmarkedAt: number;
  updatedAt?: number;
  folderId?: string;
  conversationId?: string;
  url?: string;
  media?: string;
  mediaUrl?: string;
  mediaUrls?: string[];
  urls?: string[];
  metrics?: BridgeTweetMetrics;
  isQuote?: boolean;
  quotedTweet?: BridgeBookmarkQuotedTweet;
  isArticle?: boolean;
  articleTitle?: string;
  articlePreview?: string;
  threadTweets?: BridgeBookmarkThreadTweet[];
  threadCombinedText?: string;
  threadHasMore?: boolean;
  tags?: string[];
  note?: string;
  deletedAt?: number;
}

export interface BridgeProfileItem {
  handle: string;
  displayName?: string;
  bio?: string;
  followersCount?: number;
  followingCount?: number;
  postsCount?: number;
  avgViews?: number;
  medianViews?: number;
  engagementRate?: number;
  replyRate?: number;
  postingCadencePerWeek?: number;
  aiRatio?: number;
  updatedAt?: number;
  summary?: string;
  topTopics?: string[];
}

export interface BridgeCrmInteraction {
  at: number;
  kind: string;
  summary?: string;
  postId?: string;
}

export interface BridgeCrmItem {
  handle: string;
  displayName?: string;
  note?: string;
  tags?: string[];
  relationship?: string;
  lastInteractedAt?: number;
  interactionCount?: number;
  recentInteractions?: BridgeCrmInteraction[];
  updatedAt?: number;
}

export interface BridgeStudioFunnelMetric {
  key: string;
  label?: string;
  value: number;
  delta?: number;
  unit?: string;
}

export interface BridgeStudioHeatmapCell {
  /** 0 = Sunday .. 6 = Saturday */
  day: number;
  /** 0 .. 23 */
  hour: number;
  score: number;
  impressions?: number;
  engagements?: number;
}

export interface BridgeStudioTopPost {
  postId: string;
  text: string;
  views?: number;
  likes?: number;
  replies?: number;
  bookmarks?: number;
  profileVisits?: number;
  newFollows?: number;
  createdAt?: number;
}

export interface BridgeStudioSnapshot {
  period?: string;
  updatedAt?: number;
  funnel: BridgeStudioFunnelMetric[];
  heatmap?: BridgeStudioHeatmapCell[];
  topPosts?: BridgeStudioTopPost[];
  notes?: string[];
}

export interface BridgeScopeDataMap {
  hot: BridgeHotItem[];
  bookmarks: BridgeBookmarkItem[];
  profile: BridgeProfileItem[];
  crm: BridgeCrmItem[];
  studio: BridgeStudioSnapshot;
}

/** 按已授权 Scope 严格裁剪后的本地快照载体。 */
export interface BridgeSnapshotPayload {
  version?: number;
  exportedAt: number;
  scopes?: LocalBridgeScope[];
  hot?: BridgeHotItem[];
  bookmarks?: BridgeBookmarkItem[];
  profile?: BridgeProfileItem[];
  crm?: BridgeCrmItem[];
  studio?: BridgeStudioSnapshot;
}

/** 受控草稿条目：只承载文本/文章内容，待用户在 X 编辑器人工审核发布。 */
export interface BridgeDraftItem {
  id: string;
  kind: BridgeDraftKind;
  title?: string;
  text: string;
  createdAt: number;
  source?: string;
}

export interface BridgeDraftInput {
  kind: BridgeDraftKind;
  title?: string;
  text: string;
  source?: string;
}

export interface BridgePairRequest {
  pairCode: string;
  token?: string;
  scopes: LocalBridgeScope[];
  draftChannelEnabled?: boolean;
}

export interface BridgePairResponse {
  ok: boolean;
  token: string;
  scopes: LocalBridgeScope[];
  draftChannelEnabled: boolean;
  pairedAt: number;
  protocolVersion: number;
}

export interface BridgeHealthResponse {
  ok: boolean;
  service: 'feedsieve-local-bridge';
  version: string;
  protocolVersion: number;
  host: typeof LOCAL_BRIDGE_HOST;
  port: number;
  paired: boolean;
  uptimeSec: number;
}

export interface BridgeVaultScopeFile<S extends LocalBridgeScope = LocalBridgeScope> {
  scope: S;
  updatedAt: number;
  data: BridgeScopeDataMap[S];
}

/** 严格校验 6 位数字配对码。 */
export function validatePairCode(code: unknown): code is string {
  return typeof code === 'string' && PAIR_CODE_RE.test(code);
}

/** 校验是否为合法的只读 Bridge Scope。 */
export function isAllowedBridgeScope(scope: unknown): scope is LocalBridgeScope {
  return typeof scope === 'string' && SCOPE_SET.has(scope);
}

/**
 * 归一化并去重 Scope 列表（按协议规范顺序输出）。
 * 支持字符串数组或逗号分隔字符串；非法/未知项会被直接丢弃。
 */
export function normalizeScopes(input: unknown): LocalBridgeScope[] {
  const rawList: unknown[] =
    typeof input === 'string' ? input.split(',') : Array.isArray(input) ? input : [];

  const matched = new Set<LocalBridgeScope>();
  for (const item of rawList) {
    if (typeof item !== 'string') continue;
    const candidate = item.trim().toLowerCase();
    if (isAllowedBridgeScope(candidate)) {
      matched.add(candidate);
    }
  }

  return LOCAL_BRIDGE_SCOPES.filter((scope) => matched.has(scope));
}

/** 校验监听端口是否在合法的非特权范围（测试场景可通过 allowZero 允许临时端口 0）。 */
export function validateBridgePort(
  port: unknown,
  options?: { allowZero?: boolean },
): number | null {
  const num = typeof port === 'string' && /^\d+$/.test(port.trim()) ? Number(port.trim()) : port;
  if (typeof num !== 'number' || !Number.isInteger(num)) return null;
  if (num === 0 && options?.allowZero === true) return 0;
  if (num < LOCAL_BRIDGE_MIN_PORT || num > LOCAL_BRIDGE_MAX_PORT) return null;
  return num;
}

/** 校验高熵 Bearer Token 格式（拒绝空串、空白符与过短弱口令）。 */
export function validateBridgeToken(token: unknown): token is string {
  return typeof token === 'string' && BRIDGE_TOKEN_RE.test(token);
}

/** 判断地址是否严格为本机回环 IP（127.0.0.1 / ::1 / ::ffff:127.0.0.1）。 */
export function isLoopbackAddress(address: unknown): address is string {
  if (typeof address !== 'string') return false;
  const trimmed = address.trim().toLowerCase();
  return trimmed === '127.0.0.1' || trimmed === '::1' || trimmed === '::ffff:127.0.0.1';
}

/** 断言地址必须是本机回环地址，否则抛出安全异常。 */
export function assertLoopbackAddress(address: unknown): asserts address is string {
  if (!isLoopbackAddress(address)) {
    throw new Error(
      `Local Bridge only allows loopback address (${LOCAL_BRIDGE_HOST}), rejected: ${String(address)}`,
    );
  }
}

/**
 * 校验 HTTP `Host` 请求头，防止 DNS Rebinding 攻击。
 * 仅允许 `127.0.0.1`、`localhost` 或 `[::1]`（可选带精确匹配端口）。
 */
export function isValidLoopbackHostHeader(
  hostHeader: string | undefined,
  expectedPort?: number,
): boolean {
  if (typeof hostHeader !== 'string') return false;
  const trimmed = hostHeader.trim().toLowerCase();
  if (!trimmed) return false;

  let hostname: string;
  let portPart: string | undefined;

  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx === -1) return false;
    hostname = trimmed.slice(0, closeIdx + 1);
    const rest = trimmed.slice(closeIdx + 1);
    if (rest.length > 0) {
      if (!rest.startsWith(':')) return false;
      portPart = rest.slice(1);
    }
  } else {
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) {
      hostname = trimmed;
    } else {
      if (trimmed.indexOf(':', colonIdx + 1) !== -1) return false;
      hostname = trimmed.slice(0, colonIdx);
      portPart = trimmed.slice(colonIdx + 1);
    }
  }

  if (hostname !== '127.0.0.1' && hostname !== 'localhost' && hostname !== '[::1]') {
    return false;
  }

  if (portPart !== undefined) {
    if (!/^\d{1,5}$/.test(portPart)) return false;
    const parsedPort = Number(portPart);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > LOCAL_BRIDGE_MAX_PORT) {
      return false;
    }
    if (expectedPort !== undefined && expectedPort > 0 && parsedPort !== expectedPort) {
      return false;
    }
  }

  return true;
}

/** 检测载荷对象中是否夹带任何协议禁止的凭据或自动执行字段。 */
export function findForbiddenBridgeKey(input: unknown): string | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  for (const key of Object.keys(input)) {
    const lower = key.toLowerCase();
    if (FORBIDDEN_FIELD_KEYS.has(lower)) {
      return key;
    }
  }
  const obj = input as Record<string, unknown>;
  for (const opField of ['action', 'operation', 'op', 'command']) {
    const val = obj[opField];
    if (typeof val === 'string') {
      const lowerVal = val.trim().toLowerCase();
      if (FORBIDDEN_FIELD_KEYS.has(lowerVal)) {
        return `${opField}:${val}`;
      }
    }
  }
  return null;
}

export type DraftValidationResult =
  | { ok: true; draft: BridgeDraftInput }
  | { ok: false; error: string };

/** 校验受控草稿载荷：仅允许 post/article 可见文本，严格拦截空内容、超长与越权字段。 */
export function validateDraftInput(input: unknown): DraftValidationResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'invalid_draft_payload' };
  }

  const forbidden = findForbiddenBridgeKey(input);
  if (forbidden) {
    return { ok: false, error: `forbidden_bridge_field:${forbidden}` };
  }

  const raw = input as Record<string, unknown>;
  const rawKind = raw.kind === undefined ? 'post' : raw.kind;
  if (rawKind !== 'post' && rawKind !== 'article') {
    return { ok: false, error: 'invalid_draft_kind' };
  }

  if (typeof raw.text !== 'string') {
    return { ok: false, error: 'draft_text_required' };
  }
  const text = raw.text.trim();
  if (text.length === 0) {
    return { ok: false, error: 'draft_text_empty' };
  }
  if (text.length > LOCAL_BRIDGE_MAX_DRAFT_TEXT_LEN) {
    return { ok: false, error: 'draft_text_too_long' };
  }

  let title: string | undefined;
  if (raw.title !== undefined) {
    if (typeof raw.title !== 'string') {
      return { ok: false, error: 'invalid_draft_title' };
    }
    const trimmedTitle = raw.title.trim();
    if (trimmedTitle.length > LOCAL_BRIDGE_MAX_DRAFT_TITLE_LEN) {
      return { ok: false, error: 'draft_title_too_long' };
    }
    if (trimmedTitle.length > 0) {
      title = trimmedTitle;
    }
  }

  let source: string | undefined;
  if (raw.source !== undefined) {
    if (typeof raw.source !== 'string') {
      return { ok: false, error: 'invalid_draft_source' };
    }
    const trimmedSource = raw.source.trim().slice(0, 120);
    if (trimmedSource.length > 0) {
      source = trimmedSource;
    }
  }

  return {
    ok: true,
    draft: {
      kind: rawKind,
      ...(title !== undefined ? { title } : {}),
      text,
      ...(source !== undefined ? { source } : {}),
    },
  };
}

/** 按授权 Scope 列表严格裁剪快照，丢弃所有未授权域。 */
export function filterSnapshotByScopes(
  payload: BridgeSnapshotPayload,
  allowedScopes: readonly LocalBridgeScope[],
): BridgeSnapshotPayload {
  const allowed = new Set(normalizeScopes(allowedScopes));
  const includedScopes: LocalBridgeScope[] = [];
  const out: BridgeSnapshotPayload = {
    version: payload.version ?? LOCAL_BRIDGE_PROTOCOL_VERSION,
    exportedAt: Number.isFinite(payload.exportedAt) ? payload.exportedAt : Date.now(),
  };

  if (allowed.has('hot') && payload.hot !== undefined) {
    out.hot = payload.hot;
    includedScopes.push('hot');
  }
  if (allowed.has('bookmarks') && payload.bookmarks !== undefined) {
    out.bookmarks = payload.bookmarks;
    includedScopes.push('bookmarks');
  }
  if (allowed.has('profile') && payload.profile !== undefined) {
    out.profile = payload.profile;
    includedScopes.push('profile');
  }
  if (allowed.has('crm') && payload.crm !== undefined) {
    out.crm = payload.crm;
    includedScopes.push('crm');
  }
  if (allowed.has('studio') && payload.studio !== undefined) {
    out.studio = payload.studio;
    includedScopes.push('studio');
  }

  out.scopes = includedScopes;
  return out;
}

function escapeYamlString(value: string): string {
  const cleaned = value.replace(/\r?\n/g, ' ').trim();
  return JSON.stringify(cleaned);
}

function toIsoStringSafe(ts: number | undefined): string | undefined {
  if (ts === undefined || !Number.isFinite(ts)) return undefined;
  const ms = ts < 1e12 ? ts * 1000 : ts;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function sanitizeFilenameSegment(raw: string, fallback: string): string {
  const clean = raw
    .trim()
    .replace(/^@+/, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return clean || fallback;
}

/** 为单条书签生成安全、确定、防路径穿越的 Obsidian Markdown 文件名。 */
export function buildObsidianBookmarkFilename(bookmark: BridgeBookmarkItem): string {
  const iso = toIsoStringSafe(bookmark.bookmarkedAt ?? bookmark.createdAt);
  const datePrefix = iso ? iso.slice(0, 10) : 'undated';
  const author = sanitizeFilenameSegment(bookmark.authorHandle, 'unknown');
  const tweetId = sanitizeFilenameSegment(bookmark.tweetId, 'bookmark');
  return `${datePrefix}-${author}-${tweetId}.md`;
}

function formatMetricsSummary(metrics: BridgeTweetMetrics | undefined): string | null {
  if (!metrics) return null;
  const parts: string[] = [];
  if (typeof metrics.views === 'number') parts.push(`Views ${metrics.views}`);
  if (typeof metrics.likes === 'number') parts.push(`Likes ${metrics.likes}`);
  if (typeof metrics.retweets === 'number') parts.push(`RT ${metrics.retweets}`);
  if (typeof metrics.replies === 'number') parts.push(`Replies ${metrics.replies}`);
  if (typeof metrics.bookmarks === 'number') parts.push(`Bookmarks ${metrics.bookmarks}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

function neutralizeManagedMarkers(text: string): string {
  return text
    .replaceAll(OBSIDIAN_MANAGED_START, '&lt;!-- feedsieve:start --&gt;')
    .replaceAll(OBSIDIAN_MANAGED_END, '&lt;!-- feedsieve:end --&gt;');
}

function quoteMarkdownBlock(text: string): string {
  return neutralizeManagedMarkers(text)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => (line.length > 0 ? `> ${line}` : '>'))
    .join('\n');
}

function deriveNoteHeading(bookmark: BridgeBookmarkItem): string {
  if (bookmark.articleTitle?.trim()) {
    return neutralizeManagedMarkers(bookmark.articleTitle.trim()).replace(/\r?\n/g, ' ');
  }
  const handle = bookmark.authorHandle.replace(/^@+/, '').trim() || 'unknown';
  const firstLine = neutralizeManagedMarkers(bookmark.text)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstLine) return `@${handle} (${bookmark.tweetId})`;
  const snippet = firstLine.length > 64 ? `${firstLine.slice(0, 64)}…` : firstLine;
  return `@${handle}: ${snippet}`;
}

/**
 * 将书签记录渲染为带 YAML Frontmatter 与 `<!-- feedsieve:start -->` / `<!-- feedsieve:end -->`
 * 托管区的标准 Obsidian Markdown 文档。
 */
export function renderObsidianMarkdown(bookmark: BridgeBookmarkItem): string {
  const handle = bookmark.authorHandle.replace(/^@+/, '').trim();
  const tweetUrl =
    bookmark.url?.trim() ||
    (handle
      ? `https://x.com/${handle}/status/${bookmark.tweetId}`
      : `https://x.com/i/web/status/${bookmark.tweetId}`);
  const bookmarkedIso = toIsoStringSafe(bookmark.bookmarkedAt);
  const createdIso = toIsoStringSafe(bookmark.createdAt);
  const tags = (bookmark.tags ?? []).map((tag) => tag.trim().replace(/^#+/, '')).filter(Boolean);

  const frontmatter: string[] = [
    '---',
    `tweet_id: ${escapeYamlString(bookmark.tweetId)}`,
    `author: ${escapeYamlString(handle ? `@${handle}` : 'unknown')}`,
  ];
  if (bookmark.authorDisplayName?.trim()) {
    frontmatter.push(`author_name: ${escapeYamlString(bookmark.authorDisplayName)}`);
  }
  frontmatter.push(`url: ${escapeYamlString(tweetUrl)}`);
  if (bookmarkedIso) frontmatter.push(`bookmarked_at: ${escapeYamlString(bookmarkedIso)}`);
  if (createdIso) frontmatter.push(`created_at: ${escapeYamlString(createdIso)}`);
  if (bookmark.folderId?.trim()) {
    frontmatter.push(`folder: ${escapeYamlString(bookmark.folderId)}`);
  }
  if (tags.length > 0) {
    frontmatter.push('tags:');
    for (const tag of tags) {
      frontmatter.push(`  - ${escapeYamlString(tag)}`);
    }
  } else {
    frontmatter.push('tags: []');
  }
  frontmatter.push('source: "feedsieve"');
  frontmatter.push('---');

  const managed: string[] = [OBSIDIAN_MANAGED_START, `# ${deriveNoteHeading(bookmark)}`, ''];

  const authorLabel = bookmark.authorDisplayName?.trim()
    ? `${bookmark.authorDisplayName.trim()} (@${handle || 'unknown'})`
    : `@${handle || 'unknown'}`;
  managed.push(`- 作者：${authorLabel}`);
  managed.push(`- 原帖：${tweetUrl}`);
  if (createdIso) managed.push(`- 发布时间：${createdIso}`);
  if (bookmarkedIso) managed.push(`- 收藏时间：${bookmarkedIso}`);
  const metricsSummary = formatMetricsSummary(bookmark.metrics);
  if (metricsSummary) managed.push(`- 互动数据：${metricsSummary}`);

  const bodyText = neutralizeManagedMarkers(bookmark.text).replace(/\r\n/g, '\n').trim();
  if (bodyText) {
    managed.push('', bodyText);
  }

  if (bookmark.articlePreview?.trim()) {
    managed.push(
      '',
      '## 文章摘要',
      '',
      neutralizeManagedMarkers(bookmark.articlePreview).replace(/\r\n/g, '\n').trim(),
    );
  }

  if (bookmark.threadTweets && bookmark.threadTweets.length > 1) {
    managed.push('', '## 串推全文');
    for (let i = 0; i < bookmark.threadTweets.length; i++) {
      const part = bookmark.threadTweets[i];
      if (!part) continue;
      const partText = neutralizeManagedMarkers(part.text).replace(/\r\n/g, '\n').trim();
      if (!partText) continue;
      managed.push('', `### ${i + 1}/${bookmark.threadTweets.length}`, '', partText);
    }
  } else if (
    bookmark.threadCombinedText?.trim() &&
    neutralizeManagedMarkers(bookmark.threadCombinedText).replace(/\r\n/g, '\n').trim() !== bodyText
  ) {
    managed.push(
      '',
      '## 串推全文',
      '',
      neutralizeManagedMarkers(bookmark.threadCombinedText).replace(/\r\n/g, '\n').trim(),
    );
  }

  if (bookmark.quotedTweet) {
    const qHandle = bookmark.quotedTweet.authorHandle.replace(/^@+/, '').trim() || 'unknown';
    const qName = bookmark.quotedTweet.authorDisplayName?.trim();
    const qHeader = qName ? `${qName} (@${qHandle})` : `@${qHandle}`;
    managed.push('', `> 引用 ${qHeader}:`, quoteMarkdownBlock(bookmark.quotedTweet.text.trim()));
  }

  const links = bookmark.urls?.map((u) => u.trim()).filter(Boolean) ?? [];
  if (links.length > 0) {
    managed.push('', '## 链接');
    for (const link of links) {
      managed.push(`- ${link}`);
    }
  }

  const mediaUrls =
    bookmark.mediaUrls?.map((u) => u.trim()).filter(Boolean) ??
    (bookmark.mediaUrl?.trim() ? [bookmark.mediaUrl.trim()] : []);
  if (mediaUrls.length > 0) {
    managed.push('', '## 媒体');
    for (const mediaUrl of mediaUrls) {
      managed.push(`- ${mediaUrl}`);
    }
  }

  if (bookmark.note?.trim()) {
    managed.push('', '## 扩展书签备注', '', quoteMarkdownBlock(bookmark.note.trim()));
  }

  managed.push('', OBSIDIAN_MANAGED_END);

  return `${frontmatter.join('\n')}\n\n${managed.join('\n')}\n`;
}

function extractManagedSection(markdown: string): string {
  const startIdx = markdown.indexOf(OBSIDIAN_MANAGED_START);
  const endIdx = markdown.indexOf(OBSIDIAN_MANAGED_END);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    return `${OBSIDIAN_MANAGED_START}\n${markdown.trim()}\n${OBSIDIAN_MANAGED_END}`;
  }
  return markdown.slice(startIdx, endIdx + OBSIDIAN_MANAGED_END.length);
}

/**
 * 幂等、无损合并 Obsidian Markdown 笔记：
 * - 仅替换 `<!-- feedsieve:start -->` 与 `<!-- feedsieve:end -->` 之间的托管区；
 * - 托管区之前（含用户自定义 Frontmatter）与托管区之后的用户手写批注 100% 原样保留；
 * - 若已有文件尚未包含托管标记，绝不覆盖用户原内容，而是安全插入托管区并把原内容保留在 `<!-- feedsieve:end -->` 之后。
 */
export function mergeObsidianNoteSafe(
  existingContent: string | null | undefined,
  renderedMarkdown: string,
): { content: string; changed: boolean } {
  const normalizedRendered = renderedMarkdown.replace(/\r\n/g, '\n');

  if (!existingContent || existingContent.length === 0) {
    return { content: normalizedRendered, changed: true };
  }

  const normalizedExisting = existingContent.replace(/\r\n/g, '\n');
  const existingStart = normalizedExisting.indexOf(OBSIDIAN_MANAGED_START);
  const existingEnd = normalizedExisting.indexOf(OBSIDIAN_MANAGED_END);

  if (existingStart !== -1 && existingEnd !== -1 && existingEnd >= existingStart) {
    const managedBlock = extractManagedSection(normalizedRendered);
    const before = normalizedExisting.slice(0, existingStart);
    const after = normalizedExisting.slice(existingEnd + OBSIDIAN_MANAGED_END.length);
    const merged = `${before}${managedBlock}${after}`;
    return {
      content: merged,
      changed: merged !== normalizedExisting,
    };
  }

  // 已有手写文件没有托管标记：绝不覆盖原内容
  const managedBlock = extractManagedSection(normalizedRendered);
  if (normalizedExisting.startsWith('---\n')) {
    const fmEnd = normalizedExisting.indexOf('\n---\n', 4);
    if (fmEnd !== -1) {
      const fmSection = normalizedExisting.slice(0, fmEnd + 5);
      const userBody = normalizedExisting.slice(fmEnd + 5).replace(/^\n+/, '');
      const merged = userBody
        ? `${fmSection}\n${managedBlock}\n\n${userBody}`
        : `${fmSection}\n${managedBlock}\n`;
      return { content: merged, changed: merged !== normalizedExisting };
    }
  }

  const renderedPrefix = normalizedRendered.trimEnd();
  const merged = `${renderedPrefix}\n\n${normalizedExisting}`;
  return { content: merged, changed: merged !== normalizedExisting };
}
