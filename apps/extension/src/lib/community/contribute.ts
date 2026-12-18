import { categoryForKeywordRuleId } from '../detection/keyword-rules';
import { getAllowlist, type FalsePositiveEvidence } from './allowlist';
import { getBlockedAccounts } from './blocked-accounts';
/**
 * 社区贡献上报（Phase F；v0.4 载荷扩容）。
 *
 * 没有逐条弹窗。用户明确维护的本地黑名单与白名单在总开关开启时同步；
 * 黑名单作为正样本，白名单作为负样本。绝不上传浏览历史。
 *
 * 判定材料（推文原文/昵称/简介）随票上报：2026-09-12 用户拍板（推文本就是公开内容），
 * 用于后台针对性误报分析与规则升级；只在用户拉黑成功后的显式判断里携带。
 *
 * 网络失败进本地积压队列，由 background 在启动时补交（尽力而为）。
 */
import { COMMUNITY_API_BASE, getCommunitySettings } from './community-settings';

export interface ContributionItem {
  handle: string;
  xUserId?: string;
  /** 贡献分类（detect 来源自动推导，用户无感知） */
  category: string;
  /** 话术指纹（v0.4）：detector.contentFingerprint 的输出，16 位 hex */
  contentFingerprint?: string;
  /** 外链 hostname（v0.4）：已去自家域名并去重 */
  linkDomains?: string[];
  /** 判断来源（v0.7.6）：手动标记 = manual，检测器命中 = 对应来源 */
  detectionSource?: string;
  ruleId?: string;
  signalIds?: string[];
  evidencePostId?: string;
  /** 拉黑时刻探活结果（#2）：现场 UserByScreenName 解析得来的存活观测；缓存命中时缺省 */
  liveness?: 'alive' | 'dead';
  /** 判定材料（2026-09-12 用户拍板随票上报）：推文原文 / 拉黑时刻作者昵称 / 简介原文。 */
  tweetText?: string;
  displayName?: string;
  bio?: string;
}

const INSTALLATION_KEY = 'installationId';
const BACKLOG_KEY = 'pendingContributions';
const LABEL_SYNC_STATE_KEY = 'communityLabelSyncStateV1';
const RATE_LIMIT_UNTIL_KEY = 'communityRateLimitUntilV1';
export const CONTRIBUTION_STATS_CACHE_KEY = 'communityContributionStatsCacheV1';
export const CONTRIBUTION_STATS_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_BATCH = 50;
const RATE_LIMIT_FALLBACK_MIN_MS = 30 * 60 * 1000;
const RATE_LIMIT_MAX_MS = 24 * 60 * 60 * 1000;

type LocalLabel =
  | {
      label: 'blocked';
      handle: string;
      labeledAt: number;
      xUserId?: string;
      category: string;
      contentFingerprint?: string;
      linkDomains?: string[];
      detectionSource?: string;
      ruleId?: string;
      signalIds?: string[];
      evidencePostId?: string;
      liveness?: 'alive' | 'dead';
      tweetText?: string;
      displayName?: string;
      bio?: string;
    }
  | {
      label: 'allowed';
      handle: string;
      labeledAt: number;
      xUserId?: string;
      detectionSource?: string;
      ruleId?: string;
      detectionReason?: string;
    };

export interface LabelSyncSummary {
  blocked: number;
  allowed: number;
  retracted: number;
  pending: number;
}

let runningLabelSync: Promise<LabelSyncSummary> | null = null;

/**
 * 本机匿名安装 ID：首次使用时生成随机 UUID，服务端只存加盐哈希。
 * 只在主动路径调用（贡献上报 / 复制 ID 按钮）；被动查询走 peekInstallationId。
 */
export async function getInstallationId(): Promise<string> {
  const result = await browser.storage.local.get(INSTALLATION_KEY);
  const existing = result[INSTALLATION_KEY];
  if (typeof existing === 'string' && existing.length >= 8) {
    return existing;
  }
  const created = crypto.randomUUID();
  await browser.storage.local.set({ [INSTALLATION_KEY]: created });
  return created;
}

/** 只读安装 ID：存在则返回，绝不生成、绝不发请求。 */
export async function peekInstallationId(): Promise<string | null> {
  const result = await browser.storage.local.get(INSTALLATION_KEY);
  const existing = result[INSTALLATION_KEY];
  return typeof existing === 'string' && existing.length >= 8 ? existing : null;
}

/** 我的社区标签统计：当前黑名单 / 白名单 / 被采纳数。纯数字，无账号信息。 */
export interface ContributionStats {
  reports: number;
  rescues: number;
  adopted: number;
}

interface CachedContributionStats {
  stats: ContributionStats;
  fetchedAt: number;
}

function normalizeCount(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : 0;
}

function normalizeContributionStats(raw: unknown): ContributionStats | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const body = raw as Partial<ContributionStats>;
  return {
    reports: normalizeCount(body.reports),
    rescues: normalizeCount(body.rescues),
    adopted: normalizeCount(body.adopted),
  };
}

/** 是否有任一项非零社区贡献（全 0 或不可用时返回 false，弹窗静默隐藏）。 */
export function hasAnyContribution(stats: ContributionStats | null): stats is ContributionStats {
  return stats !== null && stats.reports + stats.adopted + stats.rescues > 0;
}

async function readContributionStatsCache(now: number): Promise<ContributionStats | null> {
  try {
    const result = await browser.storage.local.get(CONTRIBUTION_STATS_CACHE_KEY);
    const entry = result[CONTRIBUTION_STATS_CACHE_KEY] as
      | Partial<CachedContributionStats>
      | undefined;
    if (
      !entry ||
      typeof entry.fetchedAt !== 'number' ||
      !Number.isFinite(entry.fetchedAt) ||
      now < entry.fetchedAt ||
      now - entry.fetchedAt >= CONTRIBUTION_STATS_CACHE_TTL_MS
    ) {
      return null;
    }
    return normalizeContributionStats(entry.stats);
  } catch {
    return null;
  }
}

export async function invalidateContributionStatsCache(): Promise<void> {
  try {
    if (typeof browser.storage.local.remove === 'function') {
      await browser.storage.local.remove(CONTRIBUTION_STATS_CACHE_KEY);
    } else {
      await browser.storage.local.set({ [CONTRIBUTION_STATS_CACHE_KEY]: null });
    }
  } catch {
    // 清理缓存失败静默忽略
  }
}

export async function getContributionStats(options?: {
  force?: boolean;
  now?: number;
}): Promise<ContributionStats | null> {
  try {
    // 仅本地运行模式（autoContribute=false）：绝不发网络请求、不展示云端贡献统计
    const settings = await getCommunitySettings();
    if (!settings.autoContribute) {
      return null;
    }
    const installationId = await peekInstallationId();
    // 本机从未同步过名单（无安装 ID）：零网络请求
    if (!installationId) {
      return null;
    }
    const now = options?.now ?? Date.now();
    if (!options?.force) {
      const cached = await readContributionStatsCache(now);
      if (cached) return cached;
    }
    // POST body：原始 UUID 不进 URL，避免边缘/访问日志暂存
    const response = await fetch(`${COMMUNITY_API_BASE}/v1/contributions/stats`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ installation_id: installationId }),
    });
    if (!response.ok) {
      return null;
    }
    const stats = normalizeContributionStats(await response.json());
    if (!stats) return null;
    await browser.storage.local
      .set({
        [CONTRIBUTION_STATS_CACHE_KEY]: { stats, fetchedAt: now } satisfies CachedContributionStats,
      })
      .catch(() => undefined);
    return stats;
  } catch {
    return null; // 网络失败静默：战报不因统计不可用而崩
  }
}

/** detect 结果 -> 上报分类（用户零输入） */
export function categoryFromDetection(
  source: string,
  ruleId: string | null | undefined,
  communityCategory?: string,
): string {
  if (source !== 'heuristic') {
    // v0.4 内容证据来源：没有对应名单条目，按证据类型定分类
    if (source === 'fingerprint') {
      return 'copy_paste';
    }
    if (source === 'domain') {
      return 'scam_phishing';
    }
    return communityCategory ?? 'other';
  }
  const keywordCategory = categoryForKeywordRuleId(ruleId);
  if (keywordCategory) {
    return keywordCategory;
  }
  switch (ruleId) {
    case 'porn-bait-zh':
      return 'adult_gray_traffic';
    case 'default-name-digits':
      return 'bot_spam';
    case 'spam-link-hint':
      return 'scam_phishing';
    case 'templated-text':
      return 'copy_paste';
    case 'weak-signal-combo':
    case 'fresh-account-combo':
      // 佐证跨分类（擦边偏黄推、纯 emoji/复读偏机器号），不冒充具体分类，
      // 证据细节在 reason 文本里，分类升级留给后续数据
      return 'other';
    default:
      return 'other';
  }
}

/** 拉黑成功后调用；本地黑名单本身就是可重试队列，网络失败不会丢票。 */
export function contributeBlocks(items: ContributionItem[]): void {
  if (items.length > 0) {
    void syncLocalLabels();
  }
}

/**
 * 关键词贡献（v0.8.1）：用户在关键词页显式把自己的短语提交给运营审阅入库。
 * 显式动作，但仍尊重 autoContribute 总开关（关 = 不参与社区）。
 * 只上传短语本身；命中这些短语的账号走既有通用通道，短语不出这条链路。
 */
export interface KeywordPhraseContributionOutcome {
  status: 'recorded' | 'duplicate' | 'failed' | 'community_disabled';
}

export async function contributeKeywordPhrases(
  phrases: string[],
): Promise<KeywordPhraseContributionOutcome> {
  const settings = await getCommunitySettings();
  if (!settings.autoContribute) {
    return { status: 'community_disabled' };
  }
  try {
    const installationId = await getInstallationId();
    const version = browser.runtime.getManifest().version;
    const response = await fetch(`${COMMUNITY_API_BASE}/v1/keyword-contributions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        installation_id: installationId,
        client_version: version,
        phrases,
      }),
    });
    if (!response.ok) {
      return { status: 'failed' };
    }
    const body = (await response.json()) as {
      results?: { status?: string }[];
    };
    const statuses = body.results?.map((item) => item.status) ?? [];
    return statuses.includes('recorded') || statuses.includes('duplicate')
      ? { status: 'recorded' }
      : { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}

/** background 启动时先兼容补交旧版积压，再同步完整本地黑白名单。 */ export async function flushContributions(): Promise<void> {
  const settings = await getCommunitySettings();
  if (!settings.autoContribute) {
    return;
  }
  let backlog = await getBacklog();
  if (backlog.length > 0 && !(await isEndpointRateLimited('/v1/reports'))) {
    const installationId = await getInstallationId();
    const version = browser.runtime.getManifest().version;
    while (backlog.length > 0) {
      const batch = backlog.slice(0, MAX_BATCH);
      try {
        const response = await fetch(`${COMMUNITY_API_BASE}/v1/reports`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            installation_id: installationId,
            client_version: version,
            reports: batch.map(reportPayload),
          }),
        });
        if (!response.ok) {
          if (response.status === 429) {
            await noteEndpointRateLimit('/v1/reports', response);
          }
          break;
        }
        backlog = backlog.slice(batch.length);
        await browser.storage.local.set({ [BACKLOG_KEY]: backlog });
      } catch {
        break;
      }
    }
  }
  await syncLocalLabels();
}

/**
 * 抢救票（v0.3）：认为社区标注可能误伤时显式投票。
 * 显式动作，但仍尊重 autoContribute 总开关（关 = 不参与社区）。
 */
export async function rescueHandle(
  handle: string,
  evidence?: FalsePositiveEvidence,
  xUserId?: string,
): Promise<boolean> {
  try {
    const settings = await getCommunitySettings();
    if (!settings.autoContribute) {
      return false;
    }
    if (await isEndpointRateLimited('/v1/rescues')) {
      return false;
    }
    const installationId = await getInstallationId();
    const version = browser.runtime.getManifest().version;
    const response = await fetch(`${COMMUNITY_API_BASE}/v1/rescues`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        installation_id: installationId,
        client_version: version,
        rescues: [
          {
            handle,
            ...(xUserId ? { x_user_id: xUserId } : {}),
            ...(evidence?.detectionSource ? { detection_source: evidence.detectionSource } : {}),
            ...(evidence?.ruleId ? { rule_id: evidence.ruleId } : {}),
            ...(evidence?.detectionReason ? { detection_reason: evidence.detectionReason } : {}),
          },
        ],
      }),
    });
    if (!response.ok) {
      if (response.status === 429) {
        await noteEndpointRateLimit('/v1/rescues', response);
      }
      return false;
    }
    const body = (await response.json()) as {
      results?: { status?: string }[];
    };
    const status = body.results?.[0]?.status;
    // unknown = 纠错证据已入 rescues，但该账号尚不在社区 accounts 表。
    // 对本地启发式误标来说这是正常成功状态，不应向用户显示“失败”。
    return status === 'recorded' || status === 'duplicate' || status === 'unknown';
  } catch {
    return false;
  }
}

/**
 * 同步当前本地判断：黑名单是正样本，白名单是负样本。
 * - 升级后会补传历史记录；旧黑名单没有分类时使用 other。
 * - 同一 handle 同时存在于两边时，以时间较新的本地动作作为当前判断。
 * - 已同步记录从本地名单删除后，撤回当前票，但服务端保留原始审计证据。
 */
export function syncLocalLabels(): Promise<LabelSyncSummary> {
  if (!runningLabelSync) {
    runningLabelSync = runLocalLabelSync().finally(() => {
      runningLabelSync = null;
    });
  }
  return runningLabelSync;
}

async function runLocalLabelSync(): Promise<LabelSyncSummary> {
  const summary: LabelSyncSummary = { blocked: 0, allowed: 0, retracted: 0, pending: 0 };
  const settings = await getCommunitySettings();
  const desired = await collectLocalLabels();
  if (!settings.autoContribute) {
    summary.pending = desired.size;
    return summary;
  }

  const state = await getLabelSyncState();
  const pending = [...desired.values()].filter(
    (label) => state[label.handle] !== labelSignature(label),
  );
  const retractions = Object.keys(state).filter((handle) => !desired.has(handle));
  if (pending.length === 0 && retractions.length === 0) {
    return summary;
  }

  const installationId = await getInstallationId();
  const version = browser.runtime.getManifest().version;
  const rateLimits = await getRateLimitUntil();
  const now = Date.now();

  if ((rateLimits['/v1/reports'] ?? 0) <= now) {
    for (const batch of chunk(
      pending.filter(
        (label): label is Extract<LocalLabel, { label: 'blocked' }> => label.label === 'blocked',
      ),
    )) {
      const successful = await postLabelBatch(
        '/v1/reports',
        {
          installation_id: installationId,
          client_version: version,
          reports: batch.map((label) =>
            reportPayload({
              handle: label.handle,
              xUserId: label.xUserId,
              category: label.category,
              contentFingerprint: label.contentFingerprint,
              linkDomains: label.linkDomains,
              detectionSource: label.detectionSource,
              ruleId: label.ruleId,
              signalIds: label.signalIds,
              evidencePostId: label.evidencePostId,
              liveness: label.liveness,
              tweetText: label.tweetText,
              displayName: label.displayName,
              bio: label.bio,
            }),
          ),
        },
        new Set(['recorded', 'duplicate']),
      );
      for (const label of batch) {
        if (successful.has(label.handle)) {
          state[label.handle] = labelSignature(label);
          summary.blocked++;
        }
      }
      await setLabelSyncState(state);
      if (successful.size < batch.length) break;
    }
  }

  if ((rateLimits['/v1/rescues'] ?? 0) <= now) {
    for (const batch of chunk(
      pending.filter(
        (label): label is Extract<LocalLabel, { label: 'allowed' }> => label.label === 'allowed',
      ),
    )) {
      const successful = await postLabelBatch(
        '/v1/rescues',
        {
          installation_id: installationId,
          client_version: version,
          rescues: batch.map((label) => {
            // 本地自定义关键词的命中理由含用户输入的短语（可能是人名、手机号等
            // 私密文本），上传侧只报「命中了自定义关键词」这个事实，不带短语。
            const isCustomKeyword = label.ruleId?.startsWith('keyword:custom:') ?? false;
            const detectionReason =
              label.detectionReason && isCustomKeyword ? '命中自定义关键词' : label.detectionReason;
            return {
              handle: label.handle,
              ...(label.xUserId ? { x_user_id: label.xUserId } : {}),
              ...(label.detectionSource ? { detection_source: label.detectionSource } : {}),
              ...(label.ruleId ? { rule_id: label.ruleId } : {}),
              ...(detectionReason ? { detection_reason: detectionReason } : {}),
            };
          }),
        },
        new Set(['recorded', 'duplicate', 'unknown']),
      );
      for (const label of batch) {
        if (successful.has(label.handle)) {
          state[label.handle] = labelSignature(label);
          summary.allowed++;
        }
      }
      await setLabelSyncState(state);
      if (successful.size < batch.length) break;
    }
  }

  if ((rateLimits['/v1/labels/retract'] ?? 0) <= now) {
    for (const batch of chunk(retractions)) {
      const successful = await postLabelBatch(
        '/v1/labels/retract',
        { installation_id: installationId, handles: batch },
        new Set(['retracted', 'absent']),
      );
      for (const handle of batch) {
        if (successful.has(handle)) {
          delete state[handle];
          summary.retracted++;
        }
      }
      await setLabelSyncState(state);
      if (successful.size < batch.length) break;
    }
  }

  if (summary.blocked > 0 || summary.allowed > 0 || summary.retracted > 0) {
    await invalidateContributionStatsCache();
  }
  summary.pending =
    [...desired.values()].filter((label) => state[label.handle] !== labelSignature(label)).length +
    Object.keys(state).filter((handle) => !desired.has(handle)).length;
  return summary;
}

async function collectLocalLabels(): Promise<Map<string, LocalLabel>> {
  const [blocked, allowed] = await Promise.all([getBlockedAccounts(), getAllowlist()]);
  const labels = new Map<string, LocalLabel>();
  for (const item of blocked) {
    // 云端名单/页面批量拉黑只是「采用既有结论」，不是独立发现。
    // 若再上传为 Report，会形成「下发 -> 批量拉黑 -> 票数更高」的自我放大。
    if (item.communityVote === false) {
      continue;
    }
    labels.set(item.handle, {
      label: 'blocked',
      handle: item.handle,
      labeledAt: item.blockedAt,
      ...(item.xUserId ? { xUserId: item.xUserId } : {}),
      category: item.category ?? 'other',
      ...(item.contentFingerprint ? { contentFingerprint: item.contentFingerprint } : {}),
      ...(item.linkDomains?.length ? { linkDomains: item.linkDomains } : {}),
      ...(item.detectionSource ? { detectionSource: item.detectionSource } : {}),
      ...(item.ruleId ? { ruleId: item.ruleId } : {}),
      ...(item.signalIds?.length ? { signalIds: item.signalIds } : {}),
      ...(item.evidencePostId ? { evidencePostId: item.evidencePostId } : {}),
      ...(item.liveness ? { liveness: item.liveness } : {}),
      ...(item.tweetSnippet ? { tweetText: item.tweetSnippet } : {}),
      ...(item.displayName ? { displayName: item.displayName } : {}),
      ...(item.bio ? { bio: item.bio } : {}),
    });
  }
  for (const item of allowed) {
    const existing = labels.get(item.handle);
    if (existing && existing.labeledAt > item.addedAt) {
      continue;
    }
    labels.set(item.handle, {
      label: 'allowed',
      handle: item.handle,
      labeledAt: item.addedAt,
      ...(item.xUserId ? { xUserId: item.xUserId } : {}),
      ...(item.detectionSource ? { detectionSource: item.detectionSource } : {}),
      ...(item.ruleId ? { ruleId: item.ruleId } : {}),
      ...(item.detectionReason ? { detectionReason: item.detectionReason } : {}),
    });
  }
  return labels;
}

function labelSignature(label: LocalLabel): string {
  return JSON.stringify(
    label.label === 'blocked'
      ? [
          label.label,
          label.xUserId ?? '',
          label.category,
          label.contentFingerprint ?? '',
          [...(label.linkDomains ?? [])].toSorted(),
          label.detectionSource ?? '',
          label.ruleId ?? '',
          [...(label.signalIds ?? [])].toSorted(),
          label.evidencePostId ?? '',
          label.liveness ?? '',
          // 判定材料变了要重同步：服务端随票更新原文/昵称/简介
          label.tweetText ?? '',
          label.displayName ?? '',
          label.bio ?? '',
        ]
      : [
          label.label,
          label.xUserId ?? '',
          label.detectionSource ?? '',
          label.ruleId ?? '',
          label.detectionReason ?? '',
        ],
  );
}

async function postLabelBatch(
  path: string,
  body: Record<string, unknown>,
  acceptedStatuses: ReadonlySet<string>,
): Promise<Set<string>> {
  try {
    const response = await fetch(`${COMMUNITY_API_BASE}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      if (response.status === 429) {
        await noteEndpointRateLimit(path, response);
      }
      return new Set();
    }
    const payload = (await response.json()) as {
      results?: Array<{ handle?: string; status?: string }>;
    };
    return new Set(
      (payload.results ?? [])
        .filter(
          (result): result is { handle: string; status: string } =>
            typeof result.handle === 'string' &&
            typeof result.status === 'string' &&
            acceptedStatuses.has(result.status),
        )
        .map((result) => result.handle.replace(/^@+/, '').toLowerCase()),
    );
  } catch {
    return new Set();
  }
}

function reportPayload(item: ContributionItem): Record<string, unknown> {
  return {
    handle: item.handle,
    ...(item.xUserId ? { x_user_id: item.xUserId } : {}),
    reason: item.category,
    ...(item.contentFingerprint ? { content_fingerprint: item.contentFingerprint } : {}),
    ...(item.linkDomains?.length ? { link_domains: item.linkDomains } : {}),
    ...(item.detectionSource ? { detection_source: item.detectionSource } : {}),
    ...(item.ruleId ? { rule_id: item.ruleId } : {}),
    ...(item.signalIds?.length ? { signal_ids: item.signalIds } : {}),
    ...(item.evidencePostId ? { evidence_post_id: item.evidencePostId } : {}),
    ...(item.liveness ? { liveness: item.liveness } : {}),
    // 判定材料（2026-09-12 拍板）：随票上报，后台据此做针对性误报/聚类分析
    ...(item.tweetText ? { tweet_text: item.tweetText } : {}),
    ...(item.displayName ? { display_name: item.displayName } : {}),
    ...(item.bio ? { bio: item.bio } : {}),
  };
}

function chunk<T>(items: T[]): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += MAX_BATCH) {
    batches.push(items.slice(i, i + MAX_BATCH));
  }
  return batches;
}

async function getLabelSyncState(): Promise<Record<string, string>> {
  const result = await browser.storage.local.get(LABEL_SYNC_STATE_KEY);
  const value = result[LABEL_SYNC_STATE_KEY];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

async function setLabelSyncState(state: Record<string, string>): Promise<void> {
  await browser.storage.local.set({ [LABEL_SYNC_STATE_KEY]: state });
}

async function getBacklog(): Promise<ContributionItem[]> {
  const result = await browser.storage.local.get(BACKLOG_KEY);
  const value = result[BACKLOG_KEY];
  return Array.isArray(value) ? (value as ContributionItem[]) : [];
}

function clampMs(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function msUntilNextUtcMidnight(now: number): number {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return next.getTime() - now;
}

async function getRateLimitUntil(): Promise<Record<string, number>> {
  const result = await browser.storage.local.get(RATE_LIMIT_UNTIL_KEY);
  const value = result[RATE_LIMIT_UNTIL_KEY];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, number] =>
        typeof entry[1] === 'number' && Number.isFinite(entry[1]),
    ),
  );
}

async function isEndpointRateLimited(path: string, now = Date.now()): Promise<boolean> {
  const until = await getRateLimitUntil();
  return (until[path] ?? 0) > now;
}

/**
 * 收到 429 后按服务端返回的 retry_after_ms / Retry-After 写入端点级冷却时间；
 * 若服务端未提供则退避到下一个 UTC 零点（至少 30 分钟），避免本地待同步队列在配额用满后反复撞墙。
 */
async function noteEndpointRateLimit(
  path: string,
  response: Response,
  now = Date.now(),
): Promise<void> {
  let retryMs: number | null = null;
  try {
    const body = (await response.json()) as { retry_after_ms?: unknown };
    if (
      typeof body?.retry_after_ms === 'number' &&
      Number.isFinite(body.retry_after_ms) &&
      body.retry_after_ms > 0
    ) {
      retryMs = clampMs(body.retry_after_ms, 1_000, RATE_LIMIT_MAX_MS);
    }
  } catch {
    // 非 JSON 响应继续看 Retry-After 头
  }
  if (retryMs === null) {
    const header = response.headers?.get('retry-after');
    const seconds = header ? Number(header) : Number.NaN;
    if (Number.isFinite(seconds) && seconds > 0) {
      retryMs = clampMs(seconds * 1_000, 1_000, RATE_LIMIT_MAX_MS);
    }
  }
  if (retryMs === null) {
    retryMs = clampMs(msUntilNextUtcMidnight(now), RATE_LIMIT_FALLBACK_MIN_MS, RATE_LIMIT_MAX_MS);
  }
  const current = await getRateLimitUntil();
  const next: Record<string, number> = {};
  for (const [key, value] of Object.entries(current)) {
    if (value > now) next[key] = value;
  }
  next[path] = now + retryMs;
  await browser.storage.local.set({ [RATE_LIMIT_UNTIL_KEY]: next });
}
