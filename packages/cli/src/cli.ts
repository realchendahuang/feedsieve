/**
 * `feedsieve` 零外部依赖命令行入口。
 *
 * 所有命令统一支持 `--json` 与 `--data-dir <path>`（方便本地脚本与测试隔离）。
 * 严格执行本地安全分权：按已授权只读 Scope 读取快照，受控草稿仅落盘待审队列、绝不代发。
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  LOCAL_BRIDGE_DEFAULT_PORT,
  LOCAL_BRIDGE_MAX_DRAFT_TEXT_LEN,
  LOCAL_BRIDGE_PROTOCOL_VERSION,
  buildObsidianBookmarkFilename,
  isAllowedBridgeScope,
  mergeObsidianNoteSafe,
  normalizeScopes,
  renderObsidianMarkdown,
  validateBridgePort,
  validateBridgeToken,
  validateDraftInput,
  validatePairCode,
  type BridgeBookmarkItem,
  type BridgeCrmItem,
  type BridgeHotItem,
  type BridgeProfileItem,
  type LocalBridgeScope,
} from '@feedsieve/shared';
import { createLocalBridgeServer } from './server';
import {
  CLI_VERSION,
  enqueueDraft,
  generateSecureToken,
  getTokenFilePath,
  readBridgeAuth,
  readDraftQueue,
  readVaultScope,
  resolveDataDir,
  summarizeVault,
  writeBridgeAuth,
  type BridgeAuthRecord,
} from './storage';

export interface CliIo {
  stdout: (line: string) => void;
  stderr: (line: string) => void;
  signal?: AbortSignal;
}

const DEFAULT_IO: CliIo = {
  stdout: (line) => process.stdout.write(`${line}\n`),
  stderr: (line) => process.stderr.write(`${line}\n`),
};

interface ParsedArgs {
  command: string;
  positionals: string[];
  flags: Map<string, string | boolean>;
}

const BOOLEAN_FLAGS = new Set(['json', 'dry-run', 'draft', 'help', 'h', 'version', 'v']);
const VALUE_FLAGS = new Set([
  'data-dir',
  'code',
  'token',
  'scopes',
  'port',
  'pair-code',
  'limit',
  'query',
  'author',
  'to',
  'text',
  'file',
  'kind',
  'title',
]);

function parseArgv(argv: readonly string[]): ParsedArgs & { unknownFlags: string[] } {
  const positionals: string[] = [];
  const flags = new Map<string, string | boolean>();
  const unknownFlags: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === undefined) continue;

    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }

    if (token.startsWith('--')) {
      const body = token.slice(2);
      const eqIdx = body.indexOf('=');
      if (eqIdx !== -1) {
        const key = body.slice(0, eqIdx);
        if (!BOOLEAN_FLAGS.has(key) && !VALUE_FLAGS.has(key)) {
          unknownFlags.push(`--${key}`);
        }
        flags.set(key, body.slice(eqIdx + 1));
        continue;
      }
      if (BOOLEAN_FLAGS.has(body)) {
        flags.set(body, true);
        continue;
      }
      if (VALUE_FLAGS.has(body)) {
        const next = argv[i + 1];
        if (next !== undefined) {
          flags.set(body, next);
          i++;
        } else {
          flags.set(body, true);
        }
        continue;
      }
      unknownFlags.push(`--${body}`);
      continue;
    }

    if (token === '-h') {
      flags.set('help', true);
      continue;
    }
    if (token === '-v') {
      flags.set('version', true);
      continue;
    }

    positionals.push(token);
  }

  const command = positionals[0] ?? 'help';
  return {
    command,
    positionals: positionals.slice(1),
    flags,
    unknownFlags,
  };
}

function getStringFlag(flags: Map<string, string | boolean>, key: string): string | undefined {
  const val = flags.get(key);
  return typeof val === 'string' ? val : undefined;
}

function getBoolFlag(flags: Map<string, string | boolean>, key: string): boolean {
  const val = flags.get(key);
  return val === true || val === 'true' || val === '1';
}

function parsePositiveInt(raw: string | undefined, fallback: number): number | null {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  if (!Number.isSafeInteger(n) || n <= 0) return null;
  return n;
}

function normalizeHandleLocal(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

function emitError(io: CliIo, json: boolean, code: string, message: string): number {
  if (json) {
    io.stdout(JSON.stringify({ ok: false, error: code, message }));
  } else {
    io.stderr(`Error [${code}]: ${message}`);
  }
  return 1;
}

function requireAuthorizedScope(
  dataDir: string,
  scope: LocalBridgeScope,
  io: CliIo,
  json: boolean,
): BridgeAuthRecord | null {
  const auth = readBridgeAuth(dataDir);
  if (!auth) {
    emitError(
      io,
      json,
      'bridge_not_paired',
      'Local Bridge 尚未配对。请先运行 `feedsieve pair --code <6位码> --scopes ...`。',
    );
    return null;
  }
  if (!auth.scopes.includes(scope)) {
    emitError(
      io,
      json,
      'scope_not_authorized',
      `当前未授权只读 Scope "${scope}"（已授权：${auth.scopes.join(', ') || '无'}）。`,
    );
    return null;
  }
  return auth;
}

function tokenizeSearchQuery(rawQuery: string): string[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];
  const tokens: string[] = [];
  const re = /"([^"]+)"|(\S+)/g;
  let match: RegExpExecArray | null = re.exec(trimmed);
  while (match !== null) {
    const token = (match[1] ?? match[2] ?? '').trim().toLowerCase();
    if (token) tokens.push(token);
    match = re.exec(trimmed);
  }
  return tokens;
}

function scoreBookmark(
  item: BridgeBookmarkItem,
  rawQuery: string,
  tokens: readonly string[],
): number {
  if (tokens.length === 0) return 0;

  const textLower = item.text.toLowerCase();
  const handleLower = normalizeHandleLocal(item.authorHandle);
  const displayLower = (item.authorDisplayName ?? '').toLowerCase();
  const quotedLower = item.quotedTweet
    ? `${item.quotedTweet.text} ${item.quotedTweet.authorHandle} ${item.quotedTweet.authorDisplayName ?? ''}`.toLowerCase()
    : '';
  const threadLower = (
    item.threadCombinedText ??
    item.threadTweets?.map((t) => t.text).join('\n') ??
    ''
  ).toLowerCase();
  const articleLower = `${item.articleTitle ?? ''} ${item.articlePreview ?? ''}`.toLowerCase();
  const noteLower = (item.note ?? '').toLowerCase();
  const urlsLower = (item.urls ?? []).join(' ').toLowerCase();
  const tagsLower = (item.tags ?? []).map((t) => t.toLowerCase());

  let total = 0;
  for (const token of tokens) {
    const bareHandle = token.startsWith('@') ? token.slice(1) : token;
    const bareTag = token.startsWith('#') ? token.slice(1) : token;
    let score = 0;

    if (bareTag && tagsLower.some((t) => t === bareTag)) score += 32;
    else if (bareTag && tagsLower.some((t) => t.includes(bareTag))) score += 20;

    if (bareHandle && handleLower === bareHandle) score += 30;
    else if (`${handleLower} @${handleLower} ${displayLower}`.includes(token)) score += 18;

    if (articleLower.includes(token)) score += 16;
    if (textLower.includes(token)) score += 14;
    if (quotedLower.includes(token)) score += 10;
    if (threadLower.includes(token)) score += 8;
    if (noteLower.includes(token)) score += 8;
    if (urlsLower.includes(token)) score += 5;

    if (score === 0) return -1;
    total += score;
  }

  const phrase = rawQuery.trim().toLowerCase();
  if (tokens.length > 1 && (textLower.includes(phrase) || articleLower.includes(phrase))) {
    total += 25;
  }
  return total;
}

function formatDateShort(ts: number | undefined): string {
  if (!ts || !Number.isFinite(ts)) return '-';
  const ms = ts < 1e12 ? ts * 1000 : ts;
  return new Date(ms).toISOString();
}

function printHelp(io: CliIo): void {
  io.stdout(`FeedSieve Local Bridge CLI v${CLI_VERSION}

用法:
  feedsieve <command> [options]

命令:
  status                                              查看配对态、已授权 Scope 与本地 Vault 摘要
  pair --code <6位码> [--token <t>] [--scopes s,...] [--draft]
                                                      完成安全分权配对并以 0600 落盘 Token
  serve [--port 41973] [--pair-code <6位码>]           启动仅绑定 127.0.0.1 的 Local Bridge 服务
  hot [--limit N] [--json]                            读取已去黄去 AI 的提纯热帖与回复机会
  bookmarks [--query <q>] [--author <h>] [--limit N] [--json]
                                                      本地关键词检索活体书签
  profile <handle> [--json]                           读取博主基线 + CRM 备注（按授权 Scope 裁剪）
  studio [--json]                                     读取创作者私密漏斗与 7x24 受众热力图
  sync --to <dir> [--dry-run] [--json]                将活体书签单向幂等镜像为 Obsidian Markdown
  draft (--text <t> | --file <md>) [--kind post|article] [--title <t>] [--json]
                                                      写入受控草稿队列（绝不自动发布）

全局选项:
  --json                                              输出结构化 JSON
  --data-dir <path>                                   指定本地数据目录（默认 ~/.feedsieve）
  -v, --version                                       显示版本号
  -h, --help                                          显示帮助`);
}

function handleStatus(dataDir: string, json: boolean, io: CliIo): number {
  const auth = readBridgeAuth(dataDir);
  const authorizedScopes = auth?.scopes ?? [];
  const vault = summarizeVault(dataDir, authorizedScopes);
  const pendingDrafts = readDraftQueue(dataDir).length;

  const result = {
    ok: true,
    version: CLI_VERSION,
    dataDir,
    paired: auth !== null,
    pairedAt: auth?.pairedAt,
    scopes: authorizedScopes,
    draftChannelEnabled: auth?.draftChannelEnabled ?? false,
    pendingDrafts,
    vault,
  };

  if (json) {
    io.stdout(JSON.stringify(result, null, 2));
    return 0;
  }

  io.stdout(`FeedSieve Local Bridge v${CLI_VERSION}`);
  io.stdout(`数据目录: ${dataDir}`);
  io.stdout(`配对状态: ${auth ? `已配对 (${formatDateShort(auth.pairedAt)})` : '未配对'}`);
  io.stdout(
    `只读 Scope: ${authorizedScopes.length > 0 ? authorizedScopes.join(', ') : '(全部关闭)'}`,
  );
  io.stdout(`草稿通道: ${auth?.draftChannelEnabled ? '已启用（仅待审入队，绝不代发）' : '已关闭'}`);
  io.stdout(`待取草稿: ${pendingDrafts} 条`);
  io.stdout('本地 Vault:');
  for (const item of vault) {
    const authTag = item.authorized ? '已授权' : '未授权';
    const timeLabel = item.updatedAt ? formatDateShort(item.updatedAt) : '无快照';
    io.stdout(`  - ${item.scope.padEnd(10)} [${authTag}] ${item.count} 条 (更新: ${timeLabel})`);
  }
  return 0;
}

function handlePair(
  dataDir: string,
  flags: Map<string, string | boolean>,
  json: boolean,
  io: CliIo,
): number {
  const code = getStringFlag(flags, 'code');
  if (!validatePairCode(code)) {
    return emitError(io, json, 'invalid_pair_code', '必须通过 `--code` 提供 6 位数字配对码。');
  }

  const rawScopes = getStringFlag(flags, 'scopes');
  if (rawScopes !== undefined) {
    const rawParts = rawScopes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const invalid = rawParts.filter((s) => !isAllowedBridgeScope(s.toLowerCase()));
    if (invalid.length > 0) {
      return emitError(
        io,
        json,
        'invalid_scope',
        `包含非法 Scope: ${invalid.join(', ')}（合法值：hot, bookmarks, profile, crm, studio）。`,
      );
    }
  }
  const scopes = rawScopes !== undefined ? normalizeScopes(rawScopes) : [];

  const rawToken = getStringFlag(flags, 'token');
  let token: string;
  if (rawToken !== undefined) {
    if (!validateBridgeToken(rawToken)) {
      return emitError(
        io,
        json,
        'invalid_token',
        'Token 格式非法：需为 16-256 位不含空白的 ASCII 安全字符。',
      );
    }
    token = rawToken;
  } else {
    token = generateSecureToken();
  }

  const draftChannelEnabled = getBoolFlag(flags, 'draft');
  const saved = writeBridgeAuth(dataDir, {
    token,
    scopes,
    draftChannelEnabled,
    pairedAt: Date.now(),
    protocolVersion: LOCAL_BRIDGE_PROTOCOL_VERSION,
  });

  const payload = {
    ok: true,
    paired: true,
    token: saved.token,
    scopes: saved.scopes,
    draftChannelEnabled: saved.draftChannelEnabled,
    pairedAt: saved.pairedAt,
    tokenPath: getTokenFilePath(dataDir),
  };

  if (json) {
    io.stdout(JSON.stringify(payload, null, 2));
    return 0;
  }

  io.stdout(`配对完成，凭证已按 0600 权限写入: ${payload.tokenPath}`);
  io.stdout(`Bearer Token: ${saved.token}`);
  io.stdout(`已授权只读 Scope: ${saved.scopes.length > 0 ? saved.scopes.join(', ') : '(无)'}`);
  io.stdout(
    `受控草稿通道: ${saved.draftChannelEnabled ? '已启用' : '已关闭（可加 --draft 开启）'}`,
  );
  return 0;
}

async function handleServe(
  dataDir: string,
  flags: Map<string, string | boolean>,
  json: boolean,
  io: CliIo,
): Promise<number> {
  const rawPort = getStringFlag(flags, 'port');
  const port =
    rawPort !== undefined
      ? validateBridgePort(rawPort, { allowZero: true })
      : LOCAL_BRIDGE_DEFAULT_PORT;
  if (port === null) {
    return emitError(
      io,
      json,
      'invalid_port',
      `监听端口非法: ${String(rawPort)}（需在 1024-65535）。`,
    );
  }

  const pairCode = getStringFlag(flags, 'pair-code');
  if (pairCode !== undefined && !validatePairCode(pairCode)) {
    return emitError(io, json, 'invalid_pair_code', '`--pair-code` 必须为 6 位数字。');
  }

  const handle = await createLocalBridgeServer({
    port,
    dataDir,
    ...(pairCode !== undefined ? { expectedPairCode: pairCode } : {}),
  });

  if (json) {
    io.stdout(
      JSON.stringify({
        ok: true,
        url: handle.url,
        host: handle.host,
        port: handle.port,
        dataDir: handle.dataDir,
        pairCode: handle.pairCode,
        protocolVersion: LOCAL_BRIDGE_PROTOCOL_VERSION,
      }),
    );
  } else {
    io.stdout(`FeedSieve Local Bridge 已启动: ${handle.url}（仅限本机回环 127.0.0.1）`);
    io.stdout(`一次性配对码: ${handle.pairCode}`);
    io.stdout(`数据目录: ${handle.dataDir}`);
  }

  await new Promise<void>((resolve) => {
    const shutdown = (): void => {
      process.off('SIGINT', shutdown);
      process.off('SIGTERM', shutdown);
      io.signal?.removeEventListener('abort', shutdown);
      void handle.close().finally(resolve);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    if (io.signal) {
      if (io.signal.aborted) {
        shutdown();
      } else {
        io.signal.addEventListener('abort', shutdown, { once: true });
      }
    }
  });

  return 0;
}

function handleHot(
  dataDir: string,
  flags: Map<string, string | boolean>,
  json: boolean,
  io: CliIo,
): number {
  const auth = requireAuthorizedScope(dataDir, 'hot', io, json);
  if (!auth) return 1;

  const limit = parsePositiveInt(getStringFlag(flags, 'limit'), 20);
  if (limit === null) {
    return emitError(io, json, 'invalid_limit', '`--limit` 必须为正整数。');
  }

  const snapshot = readVaultScope(dataDir, 'hot');
  const rawItems: BridgeHotItem[] = snapshot?.data ?? [];
  const purified = rawItems
    .filter((item) => item.aiLabel !== 'ai')
    .toSorted((a, b) => {
      const scoreA = a.opportunityScore ?? a.score ?? a.velocity ?? 0;
      const scoreB = b.opportunityScore ?? b.score ?? b.velocity ?? 0;
      return scoreB - scoreA;
    });

  const items = purified.slice(0, limit);
  if (json) {
    io.stdout(
      JSON.stringify(
        {
          ok: true,
          scope: 'hot',
          updatedAt: snapshot?.updatedAt,
          total: purified.length,
          items,
        },
        null,
        2,
      ),
    );
    return 0;
  }

  if (items.length === 0) {
    io.stdout('暂无已同步的提纯热帖快照。');
    return 0;
  }

  io.stdout(
    `提纯热帖 (${items.length}/${purified.length} 条, 更新: ${formatDateShort(snapshot?.updatedAt)}):`,
  );
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item) continue;
    const score = item.opportunityScore ?? item.score;
    const scoreLabel = typeof score === 'number' ? ` [score=${score}]` : '';
    const snippet = item.text.replace(/\s+/g, ' ').slice(0, 120);
    io.stdout(`${i + 1}. @${normalizeHandleLocal(item.authorHandle)}${scoreLabel}: ${snippet}`);
    if (item.replyOpportunity) {
      io.stdout(`   回复机会: ${item.replyOpportunity}`);
    }
  }
  return 0;
}

function handleBookmarks(
  dataDir: string,
  flags: Map<string, string | boolean>,
  json: boolean,
  io: CliIo,
): number {
  const auth = requireAuthorizedScope(dataDir, 'bookmarks', io, json);
  if (!auth) return 1;

  const limit = parsePositiveInt(getStringFlag(flags, 'limit'), 20);
  if (limit === null) {
    return emitError(io, json, 'invalid_limit', '`--limit` 必须为正整数。');
  }

  const query = getStringFlag(flags, 'query') ?? '';
  const authorFilter = getStringFlag(flags, 'author');
  const normalizedAuthor = authorFilter ? normalizeHandleLocal(authorFilter) : undefined;

  const snapshot = readVaultScope(dataDir, 'bookmarks');
  const active = (snapshot?.data ?? []).filter((item) => item.deletedAt === undefined);
  const byAuthor = normalizedAuthor
    ? active.filter((item) => normalizeHandleLocal(item.authorHandle) === normalizedAuthor)
    : active;

  const tokens = tokenizeSearchQuery(query);
  let matched: BridgeBookmarkItem[];
  if (tokens.length > 0) {
    const scored: Array<{ item: BridgeBookmarkItem; score: number }> = [];
    for (const item of byAuthor) {
      const score = scoreBookmark(item, query, tokens);
      if (score >= 0) scored.push({ item, score });
    }
    scored.sort((a, b) => b.score - a.score || b.item.bookmarkedAt - a.item.bookmarkedAt);
    matched = scored.map((entry) => entry.item);
  } else {
    matched = byAuthor.toSorted((a, b) => b.bookmarkedAt - a.bookmarkedAt);
  }

  const items = matched.slice(0, limit);
  if (json) {
    io.stdout(
      JSON.stringify(
        {
          ok: true,
          scope: 'bookmarks',
          query: query || undefined,
          author: normalizedAuthor,
          updatedAt: snapshot?.updatedAt,
          total: matched.length,
          items,
        },
        null,
        2,
      ),
    );
    return 0;
  }

  if (items.length === 0) {
    io.stdout('未命中匹配的本地活体书签。');
    return 0;
  }

  io.stdout(`活体书签 (${items.length}/${matched.length} 条):`);
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item) continue;
    const handle = normalizeHandleLocal(item.authorHandle);
    const title = item.articleTitle ? `《${item.articleTitle}》 ` : '';
    const snippet = item.text.replace(/\s+/g, ' ').slice(0, 120);
    io.stdout(`${i + 1}. [${item.tweetId}] @${handle}: ${title}${snippet}`);
  }
  return 0;
}

function handleProfile(
  dataDir: string,
  positionals: readonly string[],
  json: boolean,
  io: CliIo,
): number {
  const rawHandle = positionals[0];
  if (!rawHandle || !normalizeHandleLocal(rawHandle)) {
    return emitError(
      io,
      json,
      'handle_required',
      '请指定博主 handle，例如 `feedsieve profile karpathy`。',
    );
  }
  const handle = normalizeHandleLocal(rawHandle);

  const auth = readBridgeAuth(dataDir);
  if (!auth) {
    return emitError(io, json, 'bridge_not_paired', 'Local Bridge 尚未配对。');
  }

  const canProfile = auth.scopes.includes('profile');
  const canCrm = auth.scopes.includes('crm');
  if (!canProfile && !canCrm) {
    return emitError(
      io,
      json,
      'scope_not_authorized',
      '查询博主画像或备注需至少授权 `profile` 或 `crm` Scope。',
    );
  }

  let profile: BridgeProfileItem | undefined;
  let crm: BridgeCrmItem | undefined;
  const usedScopes: LocalBridgeScope[] = [];

  if (canProfile) {
    usedScopes.push('profile');
    const profileSnap = readVaultScope(dataDir, 'profile');
    profile = profileSnap?.data.find((item) => normalizeHandleLocal(item.handle) === handle);
  }
  if (canCrm) {
    usedScopes.push('crm');
    const crmSnap = readVaultScope(dataDir, 'crm');
    crm = crmSnap?.data.find((item) => normalizeHandleLocal(item.handle) === handle);
  }

  const result = {
    ok: true,
    handle,
    authorizedScopes: usedScopes,
    ...(canProfile ? { profile: profile ?? null } : {}),
    ...(canCrm ? { crm: crm ?? null } : {}),
  };

  if (json) {
    io.stdout(JSON.stringify(result, null, 2));
    return 0;
  }

  io.stdout(`@${handle} (授权域: ${usedScopes.join(', ')})`);
  if (canProfile) {
    if (profile) {
      io.stdout(
        `  基线: ${profile.displayName ?? `@${handle}`} | 粉丝 ${profile.followersCount ?? '-'} | 均阅 ${profile.avgViews ?? '-'} | 互动率 ${profile.engagementRate !== undefined ? `${(profile.engagementRate * 100).toFixed(2)}%` : '-'}`,
      );
      if (profile.summary) io.stdout(`  摘要: ${profile.summary}`);
    } else {
      io.stdout('  基线: 暂无本地快照');
    }
  }
  if (canCrm) {
    if (crm) {
      io.stdout(
        `  CRM 备注: ${crm.note ?? '(无)'} | 互动次数: ${crm.interactionCount ?? 0} | 标签: ${(crm.tags ?? []).join(', ') || '(无)'}`,
      );
    } else {
      io.stdout('  CRM 备注: 暂无记录');
    }
  }
  return 0;
}

function handleStudio(dataDir: string, json: boolean, io: CliIo): number {
  const auth = requireAuthorizedScope(dataDir, 'studio', io, json);
  if (!auth) return 1;

  const snapshot = readVaultScope(dataDir, 'studio');
  if (!snapshot) {
    return emitError(io, json, 'snapshot_not_found', '本地尚无 `studio` 创作者漏斗快照。');
  }

  if (json) {
    io.stdout(
      JSON.stringify(
        {
          ok: true,
          scope: 'studio',
          updatedAt: snapshot.updatedAt,
          data: snapshot.data,
        },
        null,
        2,
      ),
    );
    return 0;
  }

  const studio = snapshot.data;
  io.stdout(
    `创作者私密漏斗 (${studio.period ?? '当前周期'}, 更新: ${formatDateShort(snapshot.updatedAt)}):`,
  );
  for (const metric of studio.funnel) {
    const label = metric.label ?? metric.key;
    const unit = metric.unit ? ` ${metric.unit}` : '';
    const delta =
      typeof metric.delta === 'number' ? ` (${metric.delta >= 0 ? '+' : ''}${metric.delta})` : '';
    io.stdout(`  - ${label}: ${metric.value}${unit}${delta}`);
  }
  if (studio.heatmap && studio.heatmap.length > 0) {
    const topSlots = studio.heatmap.toSorted((a, b) => b.score - a.score).slice(0, 5);
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    io.stdout('受众活跃峰值窗口 (7x24 Top 5):');
    for (const slot of topSlots) {
      const dayLabel = dayNames[slot.day] ?? `D${slot.day}`;
      io.stdout(`  - ${dayLabel} ${String(slot.hour).padStart(2, '0')}:00 (score=${slot.score})`);
    }
  }
  return 0;
}

function handleSync(
  dataDir: string,
  flags: Map<string, string | boolean>,
  json: boolean,
  io: CliIo,
): number {
  const auth = requireAuthorizedScope(dataDir, 'bookmarks', io, json);
  if (!auth) return 1;

  const targetDirRaw = getStringFlag(flags, 'to');
  if (!targetDirRaw || !targetDirRaw.trim()) {
    return emitError(
      io,
      json,
      'target_dir_required',
      '必须通过 `--to <dir>` 指定 Obsidian 目标目录。',
    );
  }

  const targetDir = path.resolve(targetDirRaw.trim());
  const dryRun = getBoolFlag(flags, 'dry-run');
  const snapshot = readVaultScope(dataDir, 'bookmarks');
  const activeBookmarks = (snapshot?.data ?? []).filter((item) => item.deletedAt === undefined);

  if (!dryRun) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  let created = 0;
  let updated = 0;
  let unchanged = 0;
  const files: Array<{ filename: string; status: 'created' | 'updated' | 'unchanged' }> = [];

  for (const bookmark of activeBookmarks) {
    const filename = buildObsidianBookmarkFilename(bookmark);
    const fullPath = path.join(targetDir, filename);
    const rendered = renderObsidianMarkdown(bookmark);
    const existed = fs.existsSync(fullPath);
    const existingContent = existed ? fs.readFileSync(fullPath, 'utf8') : undefined;
    const merged = mergeObsidianNoteSafe(existingContent, rendered);

    let status: 'created' | 'updated' | 'unchanged';
    if (!existed) {
      status = 'created';
      created++;
    } else if (merged.changed) {
      status = 'updated';
      updated++;
    } else {
      status = 'unchanged';
      unchanged++;
    }

    if (!dryRun && merged.changed) {
      fs.writeFileSync(fullPath, merged.content, 'utf8');
    }
    files.push({ filename, status });
  }

  const summary = {
    ok: true,
    targetDir,
    dryRun,
    total: activeBookmarks.length,
    created,
    updated,
    unchanged,
    files,
  };

  if (json) {
    io.stdout(JSON.stringify(summary, null, 2));
    return 0;
  }

  const prefix = dryRun ? '[DRY-RUN] ' : '';
  io.stdout(
    `${prefix}Obsidian 书签镜像完成 (${targetDir}): 共 ${summary.total} 条，新增 ${created}，更新 ${updated}，未变 ${unchanged}（托管区外用户批注已完整保留）。`,
  );
  return 0;
}

function handleDraft(
  dataDir: string,
  flags: Map<string, string | boolean>,
  json: boolean,
  io: CliIo,
): number {
  const inlineText = getStringFlag(flags, 'text');
  const filePath = getStringFlag(flags, 'file');
  const kind = getStringFlag(flags, 'kind') ?? 'post';
  const title = getStringFlag(flags, 'title');

  if (inlineText !== undefined && filePath !== undefined) {
    return emitError(io, json, 'conflicting_draft_source', '`--text` 与 `--file` 不能同时使用。');
  }

  let text: string;
  let source = 'cli';
  if (filePath !== undefined) {
    const resolved = path.resolve(filePath);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved);
    } catch {
      return emitError(io, json, 'draft_file_not_found', `草稿文件不存在: ${resolved}`);
    }
    if (!stat.isFile()) {
      return emitError(io, json, 'invalid_draft_file', `草稿路径不是普通文件: ${resolved}`);
    }
    const maxFileBytes = LOCAL_BRIDGE_MAX_DRAFT_TEXT_LEN * 4 + 4096;
    if (stat.size > maxFileBytes) {
      return emitError(
        io,
        json,
        'draft_file_too_large',
        `草稿文件超出大小上限（${maxFileBytes} 字节）: ${resolved}`,
      );
    }
    text = fs.readFileSync(resolved, 'utf8');
    source = `cli:file:${path.basename(resolved)}`;
  } else if (inlineText !== undefined) {
    text = inlineText;
  } else {
    return emitError(
      io,
      json,
      'draft_input_required',
      '请通过 `--text <内容>` 或 `--file <md路径>` 提供草稿正文。',
    );
  }

  const validated = validateDraftInput({
    kind,
    ...(title !== undefined ? { title } : {}),
    text,
    source,
  });
  if (!validated.ok) {
    return emitError(io, json, validated.error, `草稿校验失败: ${validated.error}`);
  }

  const draft = enqueueDraft(dataDir, validated.draft);
  const notice = '草稿已写入本地受控队列（绝不自动发布），请在 X 编辑器中人工审核后点击发布。';

  if (json) {
    io.stdout(JSON.stringify({ ok: true, draft, notice }, null, 2));
    return 0;
  }

  io.stdout(`草稿已入队: ${draft.id} (${draft.kind})`);
  if (draft.title) io.stdout(`标题: ${draft.title}`);
  io.stdout(`提示: ${notice}`);
  return 0;
}

export async function runCli(argv: readonly string[], io: CliIo = DEFAULT_IO): Promise<number> {
  const parsed = parseArgv(argv);
  const json = getBoolFlag(parsed.flags, 'json');
  const dataDir = resolveDataDir(getStringFlag(parsed.flags, 'data-dir'));

  if (getBoolFlag(parsed.flags, 'version')) {
    if (json) {
      io.stdout(JSON.stringify({ ok: true, version: CLI_VERSION }));
    } else {
      io.stdout(CLI_VERSION);
    }
    return 0;
  }

  if (getBoolFlag(parsed.flags, 'help') || parsed.command === 'help') {
    printHelp(io);
    return 0;
  }

  if (parsed.unknownFlags.length > 0) {
    return emitError(
      io,
      json,
      'unknown_flag',
      `未知选项: ${parsed.unknownFlags.join(', ')}，运行 \`feedsieve --help\` 查看用法。`,
    );
  }

  switch (parsed.command) {
    case 'status':
      return handleStatus(dataDir, json, io);
    case 'pair':
      return handlePair(dataDir, parsed.flags, json, io);
    case 'serve':
      return handleServe(dataDir, parsed.flags, json, io);
    case 'hot':
      return handleHot(dataDir, parsed.flags, json, io);
    case 'bookmarks':
      return handleBookmarks(dataDir, parsed.flags, json, io);
    case 'profile':
      return handleProfile(dataDir, parsed.positionals, json, io);
    case 'studio':
      return handleStudio(dataDir, json, io);
    case 'sync':
      return handleSync(dataDir, parsed.flags, json, io);
    case 'draft':
      return handleDraft(dataDir, parsed.flags, json, io);
    default:
      return emitError(
        io,
        json,
        'unknown_command',
        `未知命令 "${parsed.command}"，运行 \`feedsieve --help\` 查看全部命令。`,
      );
  }
}
