/**
 * Obsidian / 第二大脑单向 Markdown 渲染器与安全托管区合并工具。
 *
 * 设计红线：
 * - 单向镜像：FeedSieve 仅负责把书签/串推渲染为干净的 YAML Frontmatter + 托管区 Markdown；
 * - 绝不覆盖用户手写批注区：`mergeObsidianNote(existingMarkdown, renderedMarkdown)`
 *   只更新 YAML Frontmatter 托管字段与 `<!-- feedsieve:start --> ... <!-- feedsieve:end -->`
 *   之间的托管内容，完整保留用户自定义 Frontmatter 字段、托管区前序内容及 `<!-- feedsieve:end -->`
 *   下方的全部手写批注。
 */
import type { ParsedBookmarkTweet, ParsedThread } from '@feedsieve/x-adapter';
import type { BookmarkRecord, BookmarkThreadTweet } from '../storage/idb-store';

export const FEEDSIEVE_MANAGED_START = '<!-- feedsieve:start -->';
export const FEEDSIEVE_MANAGED_END = '<!-- feedsieve:end -->';

const MANAGED_FRONTMATTER_KEYS: ReadonlySet<string> = new Set([
  'tweet_id',
  'author',
  'author_name',
  'url',
  'bookmarked_at',
  'created_at',
  'folder',
  'tags',
  'metrics',
  'thread_count',
  'feedsieve_managed',
]);

export interface RenderObsidianOptions {
  /** 是否嵌入图片/媒体 Markdown 链接，默认 `true`。 */
  includeMedia?: boolean;
  /** 是否在托管区附加外链清单，默认 `true`。 */
  includeLinks?: boolean;
  /** 是否在托管区渲染 FeedSieve 本地备注，默认 `true`。 */
  includeLocalNote?: boolean;
  /** 可选附加到 Frontmatter `tags` 的固定标签（例如 `['feedsieve', 'x-bookmark']`）。 */
  extraTags?: readonly string[];
}

export interface BookmarkMarkdownInput {
  tweet: ParsedBookmarkTweet;
  thread?: ParsedThread;
  bookmarkedAt?: number;
  folderId?: string;
  tags?: readonly string[];
  note?: string;
}

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

function escapeYamlString(value: string): string {
  const clean = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
  return `"${clean}"`;
}

function escapeInlineMarkdown(value: string): string {
  return value.replace(/([\\`*_[\]<>#|])/g, '\\$1');
}

function formatIsoUtc(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms)) return '';
  return new Date(ms).toISOString();
}

function formatDateYmd(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function buildTweetUrl(handle: string, tweetId: string): string {
  const cleanHandle = handle.trim().replace(/^@+/, '');
  return cleanHandle
    ? `https://x.com/${cleanHandle}/status/${tweetId}`
    : `https://x.com/i/web/status/${tweetId}`;
}

function dedupeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const clean = raw.trim().replace(/^#+/, '').replace(/\s+/g, '-');
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function isBookmarkRecord(input: BookmarkRecord | BookmarkMarkdownInput): input is BookmarkRecord {
  return 'tweetId' in input && typeof input.tweetId === 'string';
}

function normalizeInputToRecord(input: BookmarkRecord | BookmarkMarkdownInput): BookmarkRecord {
  if (isBookmarkRecord(input)) {
    return input;
  }
  const { tweet, thread } = input;
  const tweetId = tweet.postId?.trim() || thread?.rootPostId?.trim() || 'unknown';
  const now = input.bookmarkedAt ?? Date.now();
  const threadTweets: BookmarkThreadTweet[] | undefined = thread
    ? thread.tweets
        .filter((t) => Boolean(t.postId))
        .map((t) => ({
          tweetId: t.postId!,
          text: t.text,
          ...(t.createdAt !== undefined ? { createdAt: t.createdAt } : {}),
          ...(t.media !== 'none' ? { media: t.media } : {}),
          ...(t.mediaUrl ? { mediaUrl: t.mediaUrl } : {}),
          ...(t.mediaUrls ? { mediaUrls: t.mediaUrls } : {}),
          ...(t.urls ? { urls: t.urls } : {}),
        }))
    : undefined;

  return {
    tweetId,
    authorHandle: tweet.author.handle.trim().replace(/^@+/, '').toLowerCase(),
    ...(tweet.author.displayName ? { authorDisplayName: tweet.author.displayName } : {}),
    ...(tweet.author.xUserId ? { authorUserId: tweet.author.xUserId } : {}),
    ...(tweet.author.avatarUrl ? { authorAvatarUrl: tweet.author.avatarUrl } : {}),
    text: tweet.text,
    ...(tweet.createdAt !== undefined ? { createdAt: tweet.createdAt } : {}),
    bookmarkedAt: now,
    updatedAt: now,
    folderId: input.folderId?.trim() ?? '',
    media: tweet.media,
    ...(tweet.mediaUrl ? { mediaUrl: tweet.mediaUrl } : {}),
    ...(tweet.mediaUrls ? { mediaUrls: tweet.mediaUrls } : {}),
    ...(tweet.urls ? { urls: tweet.urls } : {}),
    metrics: tweet.metrics,
    ...(tweet.isQuote ? { isQuote: true } : {}),
    ...(tweet.quotedTweet
      ? {
          quotedTweet: {
            ...(tweet.quotedTweet.postId ? { postId: tweet.quotedTweet.postId } : {}),
            authorHandle: tweet.quotedTweet.author.handle.trim().replace(/^@+/, '').toLowerCase(),
            ...(tweet.quotedTweet.author.displayName
              ? { authorDisplayName: tweet.quotedTweet.author.displayName }
              : {}),
            text: tweet.quotedTweet.text,
            ...(tweet.quotedTweet.createdAt !== undefined
              ? { createdAt: tweet.quotedTweet.createdAt }
              : {}),
          },
        }
      : {}),
    ...(tweet.isArticle ? { isArticle: true } : {}),
    ...(tweet.articleTitle ? { articleTitle: tweet.articleTitle } : {}),
    ...(tweet.articlePreview ? { articlePreview: tweet.articlePreview } : {}),
    ...(threadTweets && threadTweets.length > 0 ? { threadTweets } : {}),
    ...(thread?.combinedText ? { threadCombinedText: thread.combinedText } : {}),
    ...(thread?.hasMore !== undefined ? { threadHasMore: thread.hasMore } : {}),
    tags: input.tags ? dedupeTags(input.tags) : [],
    ...(input.note !== undefined ? { note: input.note } : {}),
  };
}

function renderFrontmatter(record: BookmarkRecord, options: RenderObsidianOptions): string {
  const authorValue = record.authorHandle ? `@${record.authorHandle}` : 'unknown';
  const url = buildTweetUrl(record.authorHandle, record.tweetId);
  const tags = dedupeTags([...(record.tags ?? []), ...(options.extraTags ?? [])]);
  const lines: string[] = [
    '---',
    `tweet_id: ${escapeYamlString(record.tweetId)}`,
    `author: ${escapeYamlString(authorValue)}`,
  ];

  if (record.authorDisplayName?.trim()) {
    lines.push(`author_name: ${escapeYamlString(record.authorDisplayName.trim())}`);
  }

  lines.push(`url: ${escapeYamlString(url)}`);
  lines.push(`bookmarked_at: ${escapeYamlString(formatIsoUtc(record.bookmarkedAt))}`);

  if (record.createdAt !== undefined && Number.isFinite(record.createdAt)) {
    lines.push(`created_at: ${escapeYamlString(formatIsoUtc(record.createdAt))}`);
  }

  lines.push(`folder: ${escapeYamlString(record.folderId ?? '')}`);

  if (tags.length === 0) {
    lines.push('tags: []');
  } else {
    lines.push('tags:');
    for (const tag of tags) {
      lines.push(`  - ${escapeYamlString(tag)}`);
    }
  }

  const metricKeys = ['views', 'likes', 'retweets', 'replies', 'quotes', 'bookmarks'] as const;
  const metricEntries: Array<[string, number]> = [];
  if (record.metrics) {
    for (const key of metricKeys) {
      const val = record.metrics[key];
      if (typeof val === 'number' && Number.isFinite(val)) {
        metricEntries.push([key, val]);
      }
    }
  }

  if (metricEntries.length === 0) {
    lines.push('metrics: {}');
  } else {
    lines.push('metrics:');
    for (const [key, val] of metricEntries) {
      lines.push(`  ${key}: ${val}`);
    }
  }

  if (record.threadTweets && record.threadTweets.length > 1) {
    lines.push(`thread_count: ${record.threadTweets.length}`);
  }

  lines.push('feedsieve_managed: true');
  lines.push('---');
  return lines.join('\n');
}

function renderMediaList(urls: readonly string[] | undefined): string[] {
  if (!urls || urls.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const url of urls) {
    const clean = url.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(`![](${clean})`);
  }
  return out;
}

function renderManagedBody(record: BookmarkRecord, options: RenderObsidianOptions): string {
  const includeMedia = options.includeMedia !== false;
  const includeLinks = options.includeLinks !== false;
  const includeLocalNote = options.includeLocalNote !== false;

  const url = buildTweetUrl(record.authorHandle, record.tweetId);
  const authorLabel = record.authorDisplayName?.trim()
    ? `**${escapeInlineMarkdown(record.authorDisplayName.trim())}** (@${record.authorHandle || 'unknown'})`
    : `**@${record.authorHandle || 'unknown'}**`;

  const blocks: string[] = [];

  if (record.isArticle && record.articleTitle?.trim()) {
    blocks.push(`# ${record.articleTitle.trim()}`);
  }

  const headerParts = [authorLabel];
  if (record.createdAt !== undefined && Number.isFinite(record.createdAt)) {
    headerParts.push(formatIsoUtc(record.createdAt));
  }
  headerParts.push(`[Original](${url})`);
  blocks.push(headerParts.join(' · '));

  const threadTweets = record.threadTweets;
  if (threadTweets && threadTweets.length > 1) {
    const total = threadTweets.length;
    const threadSections: string[] = [];
    for (let i = 0; i < total; i++) {
      const part = threadTweets[i];
      if (!part) continue;
      const partLines: string[] = [`### ${i + 1}/${total}`];
      const text = part.text.trim();
      if (text) partLines.push(text);
      if (includeMedia) {
        const partMedia = renderMediaList(
          part.mediaUrls ?? (part.mediaUrl ? [part.mediaUrl] : undefined),
        );
        if (partMedia.length > 0) {
          partLines.push(partMedia.join('\n'));
        }
      }
      threadSections.push(partLines.join('\n\n'));
    }
    blocks.push(threadSections.join('\n\n'));
    if (record.threadHasMore) {
      blocks.push('_Thread has additional unexpanded posts on X._');
    }
  } else {
    const mainText = record.text.trim();
    if (mainText) {
      blocks.push(mainText);
    }
    if (includeMedia) {
      const mediaLines = renderMediaList(
        record.mediaUrls ?? (record.mediaUrl ? [record.mediaUrl] : undefined),
      );
      if (mediaLines.length > 0) {
        blocks.push(mediaLines.join('\n'));
      }
    }
  }

  if (record.quotedTweet) {
    const q = record.quotedTweet;
    const qAuthor = q.authorDisplayName?.trim()
      ? `**${escapeInlineMarkdown(q.authorDisplayName.trim())}** (@${q.authorHandle || 'unknown'})`
      : `**@${q.authorHandle || 'unknown'}**`;
    const qUrl = q.postId ? buildTweetUrl(q.authorHandle, q.postId) : undefined;
    const qHeader = qUrl ? `> [!quote] ${qAuthor} · [Source](${qUrl})` : `> [!quote] ${qAuthor}`;
    const qBodyLines = q.text
      .trim()
      .split('\n')
      .map((line) => `> ${line}`);
    blocks.push([qHeader, ...qBodyLines].join('\n'));
  }

  if (includeLinks) {
    const allUrls: string[] = [];
    if (record.urls) allUrls.push(...record.urls);
    if (threadTweets) {
      for (const part of threadTweets) {
        if (part.urls) allUrls.push(...part.urls);
      }
    }
    const uniqueUrls = Array.from(new Set(allUrls.map((u) => u.trim()).filter(Boolean)));
    if (uniqueUrls.length > 0) {
      blocks.push(`## Links\n\n${uniqueUrls.map((u) => `- ${u}`).join('\n')}`);
    }
  }

  if (includeLocalNote && record.note?.trim()) {
    const noteLines = record.note
      .trim()
      .split('\n')
      .map((line) => `> ${line}`);
    blocks.push(['> [!note] FeedSieve Note', ...noteLines].join('\n'));
  }

  return `${FEEDSIEVE_MANAGED_START}\n${blocks.join('\n\n')}\n${FEEDSIEVE_MANAGED_END}`;
}

/**
 * 将单条书签或串推渲染为干净的 Obsidian Markdown 文档（含 YAML Frontmatter 与托管区标记）。
 */
export function renderObsidianBookmarkNote(
  input: BookmarkRecord | BookmarkMarkdownInput,
  options: RenderObsidianOptions = {},
): string {
  const record = normalizeInputToRecord(input);
  const frontmatter = renderFrontmatter(record, options);
  const managedBody = renderManagedBody(record, options);
  return `${frontmatter}\n\n${managedBody}\n`;
}

/**
 * 为书签生成跨平台安全的 Obsidian 文件名（如 `2026-12-18-alice-1900000001.md`）。
 */
export function buildObsidianFilename(
  record: Pick<BookmarkRecord, 'tweetId' | 'authorHandle' | 'bookmarkedAt'>,
): string {
  const datePart = formatDateYmd(
    Number.isFinite(record.bookmarkedAt) ? record.bookmarkedAt : Date.now(),
  );
  const handlePart =
    (record.authorHandle || 'unknown')
      .trim()
      .replace(/^@+/, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 40) || 'unknown';
  const idPart = record.tweetId.replace(/[^a-zA-Z0-9_-]+/g, '').slice(0, 32) || 'post';
  return `${datePart}-${handlePart}-${idPart}.md`;
}

interface ParsedFrontmatter {
  hasFrontmatter: boolean;
  rawBlock: string;
  body: string;
  entries: Array<{ key: string; block: string }>;
}

/**
 * 轻量解析开头的 YAML Frontmatter（按顶层键切分块，保留每个键的多行原始格式，避免破坏用户复杂 YAML）。
 */
function splitFrontmatter(markdown: string): ParsedFrontmatter {
  const normalized = normalizeNewlines(markdown);
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) {
    return { hasFrontmatter: false, rawBlock: '', body: normalized, entries: [] };
  }

  const inner = match[1] ?? '';
  const body = normalized.slice(match[0].length);
  const lines = inner.split('\n');
  const entries: Array<{ key: string; block: string }> = [];

  let currentKey: string | null = null;
  let currentLines: string[] = [];

  const flush = (): void => {
    if (currentKey !== null) {
      entries.push({ key: currentKey, block: currentLines.join('\n') });
    }
    currentKey = null;
    currentLines = [];
  };

  for (const line of lines) {
    const topKeyMatch = line.match(/^([A-Za-z0-9_-]+):(?:\s|$)/);
    if (topKeyMatch && !line.startsWith(' ') && !line.startsWith('\t')) {
      flush();
      currentKey = topKeyMatch[1] ?? '';
      currentLines = [line];
    } else if (currentKey !== null) {
      currentLines.push(line);
    }
  }
  flush();

  return {
    hasFrontmatter: true,
    rawBlock: match[0].trimEnd(),
    body,
    entries,
  };
}

function extractYamlTagList(block: string): string[] {
  const lines = block.split('\n');
  const first = lines[0] ?? '';
  const inlineMatch = first.match(/^tags:\s*\[(.*)\]\s*$/);
  if (inlineMatch) {
    const inner = (inlineMatch[1] ?? '').trim();
    if (!inner) return [];
    return inner
      .split(',')
      .map((item) => item.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean);
  }
  const out: string[] = [];
  for (let i = 1; i < lines.length; i++) {
    const itemMatch = lines[i]?.match(/^\s*-\s*(.+?)\s*$/);
    if (itemMatch?.[1]) {
      const cleaned = itemMatch[1].replace(/^["']|["']$/g, '');
      if (cleaned) out.push(cleaned);
    }
  }
  return out;
}

function mergeFrontmatterBlocks(existing: ParsedFrontmatter, rendered: ParsedFrontmatter): string {
  if (!rendered.hasFrontmatter) {
    return existing.hasFrontmatter ? existing.rawBlock : '';
  }
  if (!existing.hasFrontmatter) {
    return rendered.rawBlock;
  }

  const existingTagsEntry = existing.entries.find((e) => e.key === 'tags');
  const renderedTagsEntry = rendered.entries.find((e) => e.key === 'tags');

  // 合并 tags：保留用户在 Obsidian Frontmatter 手动加的标签，并与托管标签去重合并
  let mergedTagsBlock = renderedTagsEntry?.block;
  if (existingTagsEntry && renderedTagsEntry) {
    const combinedTags = dedupeTags([
      ...extractYamlTagList(renderedTagsEntry.block),
      ...extractYamlTagList(existingTagsEntry.block),
    ]);
    if (combinedTags.length === 0) {
      mergedTagsBlock = 'tags: []';
    } else {
      mergedTagsBlock = `tags:\n${combinedTags.map((t) => `  - ${escapeYamlString(t)}`).join('\n')}`;
    }
  }

  const finalBlocks: string[] = [];
  for (const entry of rendered.entries) {
    if (entry.key === 'tags' && mergedTagsBlock !== undefined) {
      finalBlocks.push(mergedTagsBlock);
    } else {
      finalBlocks.push(entry.block);
    }
  }

  // 完整保留用户自己写在 Frontmatter 里的非托管字段（如 aliases / status / rating / cssclasses）
  for (const entry of existing.entries) {
    if (!MANAGED_FRONTMATTER_KEYS.has(entry.key)) {
      finalBlocks.push(entry.block);
    }
  }

  return `---\n${finalBlocks.join('\n')}\n---`;
}

function extractManagedRegion(markdown: string): string {
  const normalized = normalizeNewlines(markdown);
  const startIdx = normalized.indexOf(FEEDSIEVE_MANAGED_START);
  const endIdx = normalized.indexOf(FEEDSIEVE_MANAGED_END);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    return normalized.slice(startIdx, endIdx + FEEDSIEVE_MANAGED_END.length);
  }
  const { body } = splitFrontmatter(normalized);
  return `${FEEDSIEVE_MANAGED_START}\n${body.trim()}\n${FEEDSIEVE_MANAGED_END}`;
}

/**
 * 安全合并已存在的 Obsidian 笔记与新渲染的托管 Markdown：
 * - 只更新 YAML Frontmatter 托管字段与 `<!-- feedsieve:start --> ... <!-- feedsieve:end -->` 托管区；
 * - 完整保留用户自定义的 Frontmatter 属性；
 * - 完整保留 `<!-- feedsieve:end -->` 下方的全部用户手写批注（原样逐字符保留）；
 * - 若已有文件缺失标记（或标记损坏），绝不覆盖原有正文，而是将其完整保留在 `<!-- feedsieve:end -->` 下方。
 */
export function mergeObsidianNote(existingMarkdown: string, renderedMarkdown: string): string {
  const normalizedRendered = normalizeNewlines(renderedMarkdown);
  const normalizedExisting = normalizeNewlines(existingMarkdown);

  if (normalizedExisting.trim().length === 0) {
    return normalizedRendered.endsWith('\n') ? normalizedRendered : `${normalizedRendered}\n`;
  }

  const existingFm = splitFrontmatter(normalizedExisting);
  const renderedFm = splitFrontmatter(normalizedRendered);
  const mergedFm = mergeFrontmatterBlocks(existingFm, renderedFm);
  const managedBlock = extractManagedRegion(normalizedRendered);

  const existingBody = existingFm.body;
  const startIdx = existingBody.indexOf(FEEDSIEVE_MANAGED_START);
  const endIdx = existingBody.indexOf(FEEDSIEVE_MANAGED_END);

  let mergedBody: string;

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    // 标准双标记：保留 start 之前的前序内容与 end 之后的全部手写批注
    const before = existingBody.slice(0, startIdx);
    const after = existingBody.slice(endIdx + FEEDSIEVE_MANAGED_END.length);
    const cleanBefore = before.replace(/^\n+/, '');
    mergedBody = `${cleanBefore}${managedBlock}${after}`;
  } else if (endIdx !== -1) {
    // 仅有 end 标记：只替换 end 及之前区域，100% 保留 end 下方用户手写批注
    const after = existingBody.slice(endIdx + FEEDSIEVE_MANAGED_END.length);
    mergedBody = `${managedBlock}${after}`;
  } else if (startIdx !== -1) {
    // 仅有 start 标记（损坏场景）：不丢失任何用户内容，把去掉孤立标记后的原内容保留在 end 下方
    const preserved = (
      existingBody.slice(0, startIdx) +
      existingBody.slice(startIdx + FEEDSIEVE_MANAGED_START.length)
    ).replace(/^\n+/, '');
    mergedBody = preserved.length > 0 ? `${managedBlock}\n\n${preserved}` : managedBlock;
  } else {
    // 无任何 FeedSieve 标记：绝不覆盖原文件，把原正文完整附在托管区下方
    const preserved = existingBody.replace(/^\n+/, '');
    mergedBody = preserved.length > 0 ? `${managedBlock}\n\n${preserved}` : managedBlock;
  }

  const trimmedBodyStart = mergedBody.replace(/^\n+/, '');
  const combined = mergedFm ? `${mergedFm}\n\n${trimmedBodyStart}` : trimmedBodyStart;
  return combined.endsWith('\n') ? combined : `${combined}\n`;
}
