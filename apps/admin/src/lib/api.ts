import { z } from 'zod';
import { ApiError } from './errors';

export interface Dashboard {
  /** 在当前公开名单里的社区账号（政策 v4 口径，快照发布写入） */
  community_listed: number;
  /** 未达标的社区候选账号 */
  community_candidates: number;
  maintainer_entries: number;
  /** 客户端实际下载的最终名单条目数（快照 manifest） */
  public_entries: number;
  false_positive_feedback: number;
  /** 按安装×账号去重后的近期活跃举报关系数 */
  reports_last_24h: number;
  active_installations_last_24h: number;
  snapshot_version: string | null;
  snapshot_generated_at: number | null;
  snapshot_lag_seconds: number | null;
}

export interface CommunityCandidate {
  handle: string;
  x_user_id: string | null;
  category: string;
  status: string;
  report_count: number;
  rescue_count: number;
  net_votes: number;
  blocked_installs: number;
  allowed_installs: number;
  fingerprints: number;
  domains: number;
  /** 最近 7 天被本地规则命中的不同网段数（≥ 3 且净票 ≥ 2、无误标时佐证上榜） */
  hit_networks_7d: number;
  /** 在当前公开名单里（政策 v4 口径） */
  listed: boolean;
  sources: string[];
  first_report_at: number;
  updated_at: number;
}

export interface CommunityCandidatesResponse {
  entries: CommunityCandidate[];
  next_cursor: string | null;
  categories: string[];
}

export interface AccountEntry {
  handle: string;
  x_user_id: string | null;
  category: string;
  note: string;
  evidence_post_id: string | null;
  active: boolean;
  created_at: number;
  updated_at: number;
}

export interface AccountsResponse {
  entries: AccountEntry[];
  categories: readonly string[];
}

export interface KeywordPack {
  id: string;
  name_zh: string;
  name_en: string;
  description_zh: string;
  description_en: string;
  source_refs: string[];
  active: boolean;
  created_at: number;
  updated_at: number;
}

export interface KeywordRule {
  id: string;
  pack_id: string;
  phrase: string;
  terms: string[] | null;
  max_gap: number | null;
  active: boolean;
  created_at: number;
  updated_at: number;
}

export interface KeywordsResponse {
  packs: KeywordPack[];
  rules: KeywordRule[];
}

export interface FeedbackSummary {
  detection_source: string;
  rule_id: string;
  count: number;
}

export interface FeedbackEntry {
  handle: string;
  detection_source: string | null;
  rule_id: string | null;
  detection_reason: string | null;
  client_version: string | null;
  created_at: number;
  category: string | null;
  status: string | null;
  report_count: number | null;
  rescue_count: number | null;
}

export interface FeedbackResponse {
  summary: FeedbackSummary[];
  feedback: FeedbackEntry[];
}

export interface Release {
  id: number;
  kind: 'accounts' | 'keywords';
  version: string;
  actor_email: string;
  detail: Record<string, unknown>;
  created_at: number;
}

export interface VerifiedEntry {
  handle: string;
  x_user_id: string | null;
  report_count: number;
  rescue_count: number;
  net_votes: number;
  updated_at: number;
}

export interface VerifiedResponse {
  entries: VerifiedEntry[];
}

export interface ApplicationEntry {
  id: number;
  handle: string;
  kind: string;
  statement: string;
  status: string;
  created_at: number;
  verified_at: number | null;
  decided_at: number | null;
  decided_by: string | null;
  decision_note: string | null;
}

export interface ApplicationsResponse {
  entries: ApplicationEntry[];
}

const REQUEST_TIMEOUT_MS = 15_000;

/**
 * 响应结构运行时校验：服务端字段漂移（改名/类型变化）应当在数据进 UI 之前
 * 被拒绝为 invalid_response，而不是静默渲染成 —。仅覆盖主要读取端点；
 * 写操作响应字段少且 UI 已有降级路径，不逐一建模。
 */
const dashboardSchema = z.object({
  community_listed: z.number(),
  community_candidates: z.number(),
  maintainer_entries: z.number(),
  public_entries: z.number(),
  false_positive_feedback: z.number(),
  reports_last_24h: z.number(),
  active_installations_last_24h: z.number(),
  snapshot_version: z.string().nullable(),
  snapshot_generated_at: z.number().nullable(),
  snapshot_lag_seconds: z.number().nullable(),
});

const communityCandidateSchema = z.object({
  handle: z.string(),
  x_user_id: z.string().nullable(),
  category: z.string(),
  status: z.string(),
  report_count: z.number(),
  rescue_count: z.number(),
  net_votes: z.number(),
  blocked_installs: z.number(),
  allowed_installs: z.number(),
  fingerprints: z.number(),
  domains: z.number(),
  hit_networks_7d: z.number().default(0),
  listed: z.boolean().default(false),
  sources: z.array(z.string()),
  first_report_at: z.number(),
  updated_at: z.number(),
});
const communityCandidatesSchema = z.object({
  entries: z.array(communityCandidateSchema),
  next_cursor: z.string().nullable(),
  categories: z.array(z.string()),
});

const accountEntrySchema = z.object({
  handle: z.string(),
  x_user_id: z.string().nullable(),
  category: z.string(),
  note: z.string(),
  evidence_post_id: z.string().nullable(),
  active: z.boolean(),
  created_at: z.number(),
  updated_at: z.number(),
});
const accountsSchema = z.object({
  entries: z.array(accountEntrySchema),
  categories: z.array(z.string()),
});

const keywordPackSchema = z.object({
  id: z.string(),
  name_zh: z.string(),
  name_en: z.string(),
  description_zh: z.string(),
  description_en: z.string(),
  source_refs: z.array(z.string()),
  active: z.boolean(),
  created_at: z.number(),
  updated_at: z.number(),
});
const keywordRuleSchema = z.object({
  id: z.string(),
  pack_id: z.string(),
  phrase: z.string(),
  terms: z.array(z.string()).nullable(),
  max_gap: z.number().nullable(),
  active: z.boolean(),
  created_at: z.number(),
  updated_at: z.number(),
});
const keywordsSchema = z.object({
  packs: z.array(keywordPackSchema),
  rules: z.array(keywordRuleSchema),
});

const feedbackSchema = z.object({
  summary: z.array(
    z.object({
      detection_source: z.string(),
      rule_id: z.string(),
      count: z.number(),
    }),
  ),
  feedback: z.array(
    z.object({
      handle: z.string(),
      detection_source: z.string().nullable(),
      rule_id: z.string().nullable(),
      detection_reason: z.string().nullable(),
      client_version: z.string().nullable(),
      created_at: z.number(),
      category: z.string().nullable(),
      status: z.string().nullable(),
      report_count: z.number().nullable(),
      rescue_count: z.number().nullable(),
    }),
  ),
});

const releaseSchema = z.object({
  id: z.number(),
  kind: z.enum(['accounts', 'keywords']),
  version: z.string(),
  actor_email: z.string(),
  detail: z.record(z.string(), z.unknown()),
  created_at: z.number(),
});
const releasesSchema = z.object({ releases: z.array(releaseSchema) });

const verifiedEntrySchema = z.object({
  handle: z.string(),
  x_user_id: z.string().nullable(),
  report_count: z.number(),
  rescue_count: z.number(),
  net_votes: z.number(),
  updated_at: z.number(),
});
const verifiedSchema = z.object({ entries: z.array(verifiedEntrySchema) });

const applicationEntrySchema = z.object({
  id: z.number(),
  handle: z.string(),
  kind: z.string(),
  statement: z.string(),
  status: z.string(),
  created_at: z.number(),
  verified_at: z.number().nullable(),
  decided_at: z.number().nullable(),
  decided_by: z.string().nullable(),
  decision_note: z.string().nullable(),
});
const applicationsSchema = z.object({ entries: z.array(applicationEntrySchema) });

const meSchema = z.object({ email: z.string() });

function buildRequestSignal(callerSignal?: AbortSignal | null): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  if (!callerSignal) {
    return { signal: timeoutSignal, cleanup: () => {} };
  }
  if (typeof AbortSignal.any === 'function') {
    return { signal: AbortSignal.any([callerSignal, timeoutSignal]), cleanup: () => {} };
  }
  const controller = new AbortController();
  const onAbort = (source: AbortSignal) => controller.abort(source.reason);
  const onCaller = () => onAbort(callerSignal);
  const onTimeout = () => onAbort(timeoutSignal);
  if (callerSignal.aborted) {
    onCaller();
    return { signal: controller.signal, cleanup: () => {} };
  }
  callerSignal.addEventListener('abort', onCaller, { once: true });
  timeoutSignal.addEventListener('abort', onTimeout, { once: true });
  return {
    signal: controller.signal,
    cleanup: () => {
      callerSignal.removeEventListener('abort', onCaller);
      timeoutSignal.removeEventListener('abort', onTimeout);
    },
  };
}

async function request<T>(path: string, init: RequestInit = {}, schema?: z.ZodType<T>): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('content-type', 'application/json');
  const { signal, cleanup } = buildRequestSignal(init.signal);
  let response: Response;
  try {
    response = await fetch(`/api/admin${path}`, {
      ...init,
      headers,
      credentials: 'same-origin',
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new ApiError('timeout');
    }
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new ApiError('timeout');
    }
    if (init.signal?.aborted) {
      throw error;
    }
    if (error instanceof TypeError) {
      throw new ApiError('network_error');
    }
    throw error;
  } finally {
    cleanup();
  }
  // Access and local SPA fallbacks may return HTML for both error and success
  // responses. Decode once and keep parser/proxy details out of the UI.
  const raw = await response.text().catch(() => '');
  let body: Record<string, unknown> | null = null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>;
  } catch {
    // HTML, an empty body, or a proxy error page.
  }
  if (!response.ok) {
    const code = typeof body?.error === 'string' ? body.error : `http_${response.status}`;
    throw new ApiError(code, response.status);
  }
  if (!body) {
    throw new ApiError('invalid_response', response.status);
  }
  if (schema) {
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError('invalid_response', response.status);
    }
    return parsed.data;
  }
  return body as T;
}

/** POST /accounts 请求体：handle 已归一化（无 @，小写）。 */
export interface AccountInput {
  handle: string;
  category: string;
  x_user_id: string | null;
  evidence_post_id: string | null;
  note: string;
}

/** POST /keywords/packs 请求体。 */
export interface PackInput {
  id?: string;
  name_zh: string;
  name_en: string;
  description_zh: string;
  description_en: string;
  source_refs: string[];
}

/** POST /keywords/rules 请求体。 */
export interface RuleInput {
  id?: string;
  pack_id: string;
  phrase: string;
  terms: string[];
  max_gap?: number;
}

export const getVerified = (params: { q?: string } = {}, signal?: AbortSignal) =>
  request<VerifiedResponse>(
    `/verified${params.q ? `?q=${encodeURIComponent(params.q)}` : ''}`,
    { signal },
    verifiedSchema,
  );
export const getDashboard = (signal?: AbortSignal) =>
  request<Dashboard>('/dashboard', { signal }, dashboardSchema);
export const getAccounts = (signal?: AbortSignal) =>
  request<AccountsResponse>('/accounts', { signal }, accountsSchema);
export const getCommunityCandidates = (
  params: {
    net?: string;
    q?: string;
    category?: string;
    cursor?: string;
    limit?: number;
  },
  signal?: AbortSignal,
) => {
  const search = new URLSearchParams();
  if (params.net) search.set('net', params.net);
  if (params.q) search.set('q', params.q);
  if (params.category) search.set('category', params.category);
  if (params.cursor) search.set('cursor', params.cursor);
  if (params.limit) search.set('limit', String(params.limit));
  const query = search.toString();
  return request<CommunityCandidatesResponse>(
    `/community-accounts${query ? `?${query}` : ''}`,
    { signal },
    communityCandidatesSchema,
  );
};
export const getKeywords = (signal?: AbortSignal) =>
  request<KeywordsResponse>('/keywords', { signal }, keywordsSchema);
export const getFeedback = (signal?: AbortSignal) =>
  request<FeedbackResponse>('/feedback', { signal }, feedbackSchema);
export const getApplications = (params: { status?: string } = {}, signal?: AbortSignal) =>
  request<ApplicationsResponse>(
    `/applications${params.status ? `?status=${encodeURIComponent(params.status)}` : ''}`,
    { signal },
    applicationsSchema,
  );
export const decideApplication = (
  id: number,
  decision: 'approved' | 'rejected',
  note?: string,
  meta?: { handle?: string; kind?: string },
) =>
  request<{ changed: boolean }>(`/applications/${id}/decide`, {
    method: 'POST',
    body: JSON.stringify({
      decision,
      note: note?.trim() ? note.trim() : undefined,
      handle: meta?.handle,
      kind: meta?.kind,
    }),
  });
export const getReleases = async (signal?: AbortSignal) =>
  (await request<{ releases: Release[] }>('/releases', { signal }, releasesSchema)).releases;
export const getMe = (signal?: AbortSignal) =>
  request<{ email: string }>('/me', { signal }, meSchema);

export const importKeywordCatalog = () =>
  request<{ imported: boolean; packs: number; rules: number }>('/keywords/import', {
    method: 'POST',
  });

/** GET/POST /keywords/detector-config：天级判定参数（对象或 null=清除）。 */
export const getDetectorConfig = (signal?: AbortSignal) =>
  request<{ detector_config: unknown }>('/keywords/detector-config', { signal });
export const saveDetectorConfig = (detector_config: unknown) =>
  request<{ saved: boolean | null; version: string | null }>('/keywords/detector-config', {
    method: 'POST',
    body: JSON.stringify({ detector_config }),
  });

// 保存/移除即发布：响应携带新版本号，界面不再有独立发布步骤。
export const saveAccount = (body: AccountInput) =>
  request<{ action: 'add' | 'update'; entry: AccountEntry; snapshot_version?: string }>(
    '/accounts',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  );
export const removeAccount = (handle: string) =>
  request<{ changed: boolean; snapshot_version?: string }>(
    `/accounts/${encodeURIComponent(handle)}`,
    {
      method: 'DELETE',
    },
  );

export const savePack = (body: PackInput) =>
  request<{ id: string; version?: string | null }>('/keywords/packs', {
    method: 'POST',
    body: JSON.stringify(body),
  });
export const saveRule = (body: RuleInput) =>
  request<{ id: string; version?: string | null }>('/keywords/rules', {
    method: 'POST',
    body: JSON.stringify(body),
  });
export const removePack = (id: string) =>
  request<{ changed: boolean; version?: string | null }>(
    `/keywords/packs/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
  );
export const removeRule = (id: string) =>
  request<{ changed: boolean; version?: string | null }>(
    `/keywords/rules/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
  );
export const rollbackRelease = (id: number) =>
  request<{ version?: string; snapshot_version?: string }>(`/releases/${id}/rollback`, {
    method: 'POST',
  });

export interface SampleEntry {
  id: number;
  received_at: number;
  content_hash: string;
  review_id: number | null;
  verdict: string | null;
  family: string | null;
  tags: string[];
  note: string | null;
  reviewed_at: number | null;
  sample: import('@feedsieve/shared').TrainingSample;
}

export interface SamplesResponse {
  schema_version: number;
  until: number;
  review_until: number;
  entries: SampleEntry[];
  next_cursor: number | null;
}

export const getSamples = (after = 0, until?: number, reviewUntil?: number, signal?: AbortSignal) =>
  request<SamplesResponse>(
    `/samples?after=${after}${until === undefined ? '' : `&until=${until}`}${reviewUntil === undefined ? '' : `&review_until=${reviewUntil}`}`,
    { signal },
  );
export const reviewSample = (id: number, review: import('@feedsieve/shared').SampleReview) =>
  request<{ changed: boolean }>(`/samples/${id}/review`, {
    method: 'POST',
    body: JSON.stringify(review),
  });

// ---------- AI 号复核 ----------
const aiReviewItemSchema = z.object({
  handle: z.string(),
  verdict: z.string().nullable(),
  score: z.number().nullable(),
  confirmed: z.boolean(),
  judged_at: z.number().nullable(),
  ai_count: z.number(),
  human_count: z.number(),
  appeals: z.array(z.object({ id: z.number(), statement: z.string(), created_at: z.number() })),
});
const aiReviewsSchema = z.object({
  items: z.array(aiReviewItemSchema),
  outcomes: z.record(z.string(), z.number()),
});
export type AiReviewItem = z.infer<typeof aiReviewItemSchema>;
export type AiReviews = z.infer<typeof aiReviewsSchema>;
export const getAiReviews = (signal?: AbortSignal) =>
  request<AiReviews>('/ai-reviews', { signal }, aiReviewsSchema);
export const decideAiReview = (handle: string, decision: 'human' | 'keep') =>
  request<{ ok: true }>(`/ai-reviews/${encodeURIComponent(handle)}`, {
    method: 'POST',
    body: JSON.stringify({ decision }),
  });

// 规则误伤（规则命中众包，见 community-api src/rule-hits.ts）
const ruleFeedbackSchema = z.object({
  rules: z.array(
    z.object({
      rule_id: z.string(),
      hit_accounts: z.number(),
      hit_nets: z.number(),
      rescue_accounts: z.number(),
      rescue_installs: z.number(),
      fp_rate: z.number().nullable(),
      state: z.enum(['active', 'muted', 'exempt']),
      muted_at: z.number().optional(),
    }),
  ),
  policy: z.record(z.string(), z.unknown()),
});
export type RuleFeedback = z.infer<typeof ruleFeedbackSchema>;
export const getRuleFeedback = (signal?: AbortSignal) =>
  request<RuleFeedback>('/rule-feedback', { signal }, ruleFeedbackSchema);
export const setRuleMuted = (ruleId: string, muted: boolean) =>
  request<{ ok: true }>(`/rule-feedback/${encodeURIComponent(ruleId)}`, {
    method: 'POST',
    body: JSON.stringify({ muted }),
  });
