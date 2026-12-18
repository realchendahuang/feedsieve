import type { StudioContentItem } from '@feedsieve/x-adapter';
import { describe, expect, it } from 'vitest';
import { studioContentToCsv, studioContentToMarkdown } from './studio-export';

const SAMPLE: StudioContentItem[] = [
  {
    postId: '10001',
    createdAt: Date.UTC(2026, 11, 10, 8, 0, 0),
    text: '一篇带"引号"和换行的\n实战推文',
    isReply: false,
    isArticle: false,
    media: 'photo',
    hasUrl: true,
    metrics: {
      impressions: 10_000,
      likes: 200,
      engagements: 500,
      bookmarks: 80,
      shares: 30,
      follows: 25,
      replies: 18,
      retweets: 20,
      profileVisits: 200,
      detailExpands: 450,
      urlClicks: 110,
      hashtagClicks: 0,
      permalinkClicks: 5,
      mediaViews: 600,
      videoViews: 0,
    },
  },
];

describe('studio-export', () => {
  it('exports UTF-8 BOM CSV with all 15 metrics and funnel rates', () => {
    const csv = studioContentToCsv(SAMPLE, 'alice');
    expect(csv.startsWith('\uFEFFpost_id,')).toBe(true);
    expect(csv).toContain('follows_per_1k');
    expect(csv).toContain('https://x.com/alice/status/10001');
    expect(csv).toContain('2.50');
    expect(csv).toContain('"一篇带""引号""和换行的 实战推文"');
  });

  it('exports structured Markdown summary for AI retrospective', () => {
    const md = studioContentToMarkdown(SAMPLE, 'alice', { label: '90 天' });
    expect(md).toContain('# @alice 创作者内容转化复盘（90 天）');
    expect(md).toContain('总涨粉 +25（2.50/千展）');
    expect(md).toContain('外链点击 110');
  });

  it('neutralizes CSV formula injection prefixes and supports English Markdown export', () => {
    const dangerous: StudioContentItem[] = [
      {
        ...SAMPLE[0]!,
        postId: '10002',
        isArticle: true,
        articleTitle: '=SUM(A1:A2)',
        text: '@bob fallback',
      },
    ];
    const csv = studioContentToCsv(dangerous, 'alice');
    expect(csv).toContain("'=SUM(A1:A2)");

    const enMd = studioContentToMarkdown(dangerous, 'alice', { label: '90D', lang: 'en' });
    expect(enMd).toContain('# @alice Creator Content Funnel Report (90D)');
    expect(enMd).toContain('**[Article]');
    expect(enMd).toContain('> =SUM(A1:A2)');
  });
});
