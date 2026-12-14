/**
 * 创作者工作室内容 15 项私密指标的离线导出工具（CSV / Markdown 复盘包）。
 * 纯本机生成，不上传任何内容。
 */
import { computeContentFunnel, summarizeContentMetrics } from '@feedsieve/metrics';
import type { StudioContentItem } from '@feedsieve/x-adapter';
import { STUDIO_DEFAULT_BUCKET } from './studio-store';

function csvCell(value: string | number | boolean): string {
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function pctStr(rate: number | null, digits = 2): string {
  if (rate === null || !Number.isFinite(rate)) return '';
  return `${(rate * 100).toFixed(digits)}%`;
}

function postLink(handle: string, postId: string): string {
  const h = handle && handle !== STUDIO_DEFAULT_BUCKET ? handle : 'i';
  return `https://x.com/${h}/status/${postId}`;
}

export function studioContentToCsv(items: readonly StudioContentItem[], handle: string): string {
  const headers = [
    'post_id',
    'created_at',
    'kind',
    'media',
    'url',
    'impressions',
    'follows',
    'follows_per_1k',
    'profile_visits',
    'profile_visit_rate',
    'profile_to_follow_rate',
    'detail_expands',
    'detail_expand_rate',
    'url_clicks',
    'url_click_rate',
    'likes',
    'replies',
    'retweets',
    'bookmarks',
    'shares',
    'engagements',
    'hashtag_clicks',
    'permalink_clicks',
    'media_views',
    'video_views',
    'text',
  ];

  const rows: string[] = [headers.join(',')];
  for (const item of items) {
    const m = item.metrics;
    const f = computeContentFunnel(m);
    const kind = item.isReply ? 'reply' : item.isArticle ? 'article' : 'post';
    rows.push(
      [
        item.postId,
        new Date(item.createdAt).toISOString(),
        kind,
        item.media,
        postLink(handle, item.postId),
        m.impressions,
        m.follows,
        f.followsPer1k !== null ? f.followsPer1k.toFixed(2) : '',
        m.profileVisits,
        pctStr(f.profileVisitRate),
        pctStr(f.profileToFollowRate),
        m.detailExpands,
        pctStr(f.detailExpandRate),
        m.urlClicks,
        pctStr(f.urlClickRate),
        m.likes,
        m.replies,
        m.retweets,
        m.bookmarks,
        m.shares,
        m.engagements,
        m.hashtagClicks,
        m.permalinkClicks,
        m.mediaViews,
        m.videoViews,
        item.text.replace(/\s+/g, ' ').trim(),
      ]
        .map(csvCell)
        .join(','),
    );
  }
  // 带 UTF-8 BOM，确保 macOS Numbers / Excel 直接打开中文不乱码
  return `\uFEFF${rows.join('\n')}`;
}

export function studioContentToMarkdown(
  items: readonly StudioContentItem[],
  handle: string,
  options?: { limit?: number; label?: string },
): string {
  const limit = options?.limit ?? 25;
  const summary = summarizeContentMetrics(items);
  const displayHandle = handle && handle !== STUDIO_DEFAULT_BUCKET ? `@${handle}` : '我的账号';
  const lines: string[] = [
    `# ${displayHandle} 创作者内容转化复盘${options?.label ? `（${options.label}）` : ''}`,
    '',
    `- 样本帖子：${summary.totalPosts} 条（原帖 ${summary.originalCount - summary.articleCount} · 长文章 ${summary.articleCount} · 回复 ${summary.replyCount}）`,
    `- 总曝光：${summary.totalImpressions.toLocaleString('en-US')}（回复曝光占比 ${pctStr(summary.replyImpressionShare, 1) || '0%'}）`,
    `- 整体漏斗：总涨粉 +${summary.totalFollows}（${summary.funnel.followsPer1k?.toFixed(2) ?? '0'}/千展） · 详情展开 ${pctStr(summary.funnel.detailExpandRate, 1) || '0%'} · 进主页 ${pctStr(summary.funnel.profileVisitRate, 2) || '0%'} · 主页转粉 ${pctStr(summary.funnel.profileToFollowRate, 1) || '0%'}`,
    `- 传播与引流：收藏 ${summary.totalBookmarks} · 分享 ${summary.totalShares} · 外链点击 ${summary.totalUrlClicks}`,
    '',
    `## Top ${Math.min(limit, items.length)} 帖子明细`,
    '',
  ];

  items.slice(0, limit).forEach((item, index) => {
    const m = item.metrics;
    const f = computeContentFunnel(m);
    const kind = item.isReply ? '回复' : item.isArticle ? '长文章' : '原帖';
    const date = new Date(item.createdAt).toISOString().slice(0, 10);
    const snippet = item.text.replace(/\s+/g, ' ').trim().slice(0, 180);
    lines.push(
      `${index + 1}. **[${kind}] ${date}** · 曝光 ${m.impressions.toLocaleString('en-US')} · 涨粉 +${m.follows}（${f.followsPer1k?.toFixed(2) ?? '0'}/千展） · 进主页 ${m.profileVisits}（转粉 ${pctStr(f.profileToFollowRate, 1) || '0%'}） · 展开 ${pctStr(f.detailExpandRate, 1) || '0%'} · 点链 ${m.urlClicks} · 藏 ${m.bookmarks} · 享 ${m.shares}`,
    );
    lines.push(`   > ${snippet}`);
    lines.push(`   ${postLink(handle, item.postId)}`);
    lines.push('');
  });

  return lines.join('\n');
}

export function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5_000);
}
