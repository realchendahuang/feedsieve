import { describe, expect, it } from 'vitest';
import type { BookmarkRecord } from '../storage/idb-store';
import {
  buildObsidianFilename,
  FEEDSIEVE_MANAGED_END,
  FEEDSIEVE_MANAGED_START,
  mergeObsidianNote,
  renderObsidianBookmarkNote,
} from './markdown-export';

function makeRecord(overrides: Partial<BookmarkRecord> = {}): BookmarkRecord {
  return {
    tweetId: '1900000000000000123',
    authorHandle: 'alice',
    authorDisplayName: 'Alice "Builder"',
    text: '第一行正文\n\n第二行包含关键观点。',
    createdAt: Date.UTC(2026, 11, 17, 10, 30, 0),
    bookmarkedAt: Date.UTC(2026, 11, 18, 11, 0, 0),
    updatedAt: Date.UTC(2026, 11, 18, 11, 5, 0),
    folderId: 'reading-list',
    media: 'photo',
    mediaUrl: 'https://pbs.twimg.com/media/photo1.jpg',
    mediaUrls: ['https://pbs.twimg.com/media/photo1.jpg'],
    urls: ['https://feedsieve.win/docs'],
    metrics: {
      views: 15200,
      likes: 340,
      retweets: 48,
      replies: 19,
      quotes: 7,
      bookmarks: 112,
    },
    tags: ['pkm', 'local-first'],
    ...overrides,
  };
}

describe('markdown-export (Obsidian)', () => {
  it('renderObsidianBookmarkNote 生成完整 YAML Frontmatter 与托管区边界标记', () => {
    const md = renderObsidianBookmarkNote(makeRecord(), {
      extraTags: ['feedsieve'],
    });

    expect(md).toContain('---\n');
    expect(md).toContain('tweet_id: "1900000000000000123"');
    expect(md).toContain('author: "@alice"');
    expect(md).toContain('author_name: "Alice \\"Builder\\""');
    expect(md).toContain('url: "https://x.com/alice/status/1900000000000000123"');
    expect(md).toContain('bookmarked_at: "2026-12-18T11:00:00.000Z"');
    expect(md).toContain('folder: "reading-list"');
    expect(md).toContain('tags:\n  - "pkm"\n  - "local-first"\n  - "feedsieve"');
    expect(md).toContain('metrics:\n  views: 15200\n  likes: 340');
    expect(md).toContain('feedsieve_managed: true');
    expect(md).toContain(FEEDSIEVE_MANAGED_START);
    expect(md).toContain(FEEDSIEVE_MANAGED_END);
    expect(md).toContain('第一行正文\n\n第二行包含关键观点。');
    expect(md).toContain('![](https://pbs.twimg.com/media/photo1.jpg)');
    expect(md).toContain('## Links\n\n- https://feedsieve.win/docs');
  });

  it('支持串推、引用帖、长文章标题与本地备注渲染，且支持开关媒体/链接', () => {
    const md = renderObsidianBookmarkNote(
      makeRecord({
        isArticle: true,
        articleTitle: 'Local-First Bookmark Architecture',
        quotedTweet: {
          postId: '188888',
          authorHandle: 'bob',
          authorDisplayName: 'Bob',
          text: 'Quoted insight line 1\nQuoted insight line 2',
        },
        threadTweets: [
          { tweetId: '1', text: 'Part one intro' },
          { tweetId: '2', text: 'Part two deep dive', urls: ['https://example.com/part2'] },
        ],
        threadHasMore: true,
        note: '稍后整理进周刊',
      }),
      { includeMedia: false },
    );

    expect(md).toContain('thread_count: 2');
    expect(md).toContain('# Local-First Bookmark Architecture');
    expect(md).toContain('### 1/2\n\nPart one intro');
    expect(md).toContain('### 2/2\n\nPart two deep dive');
    expect(md).toContain('_Thread has additional unexpanded posts on X._');
    expect(md).toContain('> [!quote] **Bob** (@bob) · [Source](https://x.com/bob/status/188888)');
    expect(md).toContain('> Quoted insight line 1\n> Quoted insight line 2');
    expect(md).toContain('> [!note] FeedSieve Note\n> 稍后整理进周刊');
    expect(md).toContain('- https://example.com/part2');
    expect(md).not.toContain('![](https://pbs.twimg.com/media/photo1.jpg)');
  });

  it('buildObsidianFilename 生成跨平台安全文件名', () => {
    const name = buildObsidianFilename({
      tweetId: '1900001',
      authorHandle: '@Alice/Dev:Test',
      bookmarkedAt: Date.UTC(2026, 11, 18, 8, 0, 0),
    });
    expect(name).toBe('2026-12-18-Alice_Dev_Test-1900001.md');
  });

  it('mergeObsidianNote 只更新托管区与托管 Frontmatter，绝不覆盖用户手写批注与自定义属性', () => {
    const v1 = renderObsidianBookmarkNote(
      makeRecord({
        text: '旧正文内容',
        metrics: { likes: 10 },
        tags: ['ai'],
      }),
    );

    // 模拟用户在 Obsidian 里：1) 新增自定义 frontmatter 属性 & 标签；2) 在托管区前加标题；3) 在 <!-- feedsieve:end --> 下方写批注
    const userEdited = v1
      .replace(
        'feedsieve_managed: true\n---',
        'feedsieve_managed: true\naliases:\n  - "我的速查卡"\nrating: 5\n---',
      )
      .replace('  - "ai"', '  - "ai"\n  - "my-manual-tag"')
      .replace(FEEDSIEVE_MANAGED_START, '## 我的前置标题\n\n' + FEEDSIEVE_MANAGED_START)
      .concat('\n## 我的批注\n\n这里是我手写的思考，绝不能被覆盖！\n- [[相关概念]]\n');

    const v2 = renderObsidianBookmarkNote(
      makeRecord({
        text: '更新后的正文 + 完整串推内容',
        metrics: { likes: 999, bookmarks: 200 },
        tags: ['ai', 'bookmark'],
      }),
    );

    const merged = mergeObsidianNote(userEdited, v2);

    // 托管区与指标已更新
    expect(merged).toContain('更新后的正文 + 完整串推内容');
    expect(merged).not.toContain('旧正文内容');
    expect(merged).toContain('likes: 999');
    expect(merged).toContain('bookmarks: 200');

    // 用户自定义 Frontmatter 属性与手动标签均完整保留
    expect(merged).toContain('aliases:\n  - "我的速查卡"');
    expect(merged).toContain('rating: 5');
    expect(merged).toContain('  - "ai"');
    expect(merged).toContain('  - "bookmark"');
    expect(merged).toContain('  - "my-manual-tag"');

    // 托管区前序内容与 <!-- feedsieve:end --> 下方批注区 100% 保留
    expect(merged).toContain('## 我的前置标题\n\n' + FEEDSIEVE_MANAGED_START);
    expect(merged).toContain(
      `${FEEDSIEVE_MANAGED_END}\n\n## 我的批注\n\n这里是我手写的思考，绝不能被覆盖！\n- [[相关概念]]\n`,
    );

    // 再次幂等合并完全稳定
    const mergedAgain = mergeObsidianNote(merged, v2);
    expect(mergedAgain).toBe(merged);
  });

  it('mergeObsidianNote 在仅有 <!-- feedsieve:end --> 标记时仍完整保护下方用户批注', () => {
    const existing = [
      '---',
      'status: "reading"',
      '---',
      '',
      '旧的半截托管文本',
      FEEDSIEVE_MANAGED_END,
      '',
      '我的手写批注 123',
    ].join('\n');

    const rendered = renderObsidianBookmarkNote(makeRecord({ text: '最新正文' }));
    const merged = mergeObsidianNote(existing, rendered);

    expect(merged).toContain('status: "reading"');
    expect(merged).toContain('最新正文');
    expect(merged).not.toContain('旧的半截托管文本');
    expect(merged).toContain(`${FEEDSIEVE_MANAGED_END}\n\n我的手写批注 123\n`);
  });

  it('mergeObsidianNote 在目标文件无任何标记或仅剩孤立 start 标记时绝不丢弃原有内容', () => {
    const rendered = renderObsidianBookmarkNote(makeRecord({ text: '同步来的推文' }));

    const manualNote = '# 我早就建好的笔记\n\n一些珍贵的灵感记录。\n';
    const mergedNoMarkers = mergeObsidianNote(manualNote, rendered);
    expect(mergedNoMarkers).toContain('同步来的推文');
    expect(mergedNoMarkers).toContain(
      `${FEEDSIEVE_MANAGED_END}\n\n# 我早就建好的笔记\n\n一些珍贵的灵感记录。\n`,
    );

    const brokenStartOnly = `${FEEDSIEVE_MANAGED_START}\n手工编辑后误删了结束标记的内容`;
    const mergedBroken = mergeObsidianNote(brokenStartOnly, rendered);
    expect(mergedBroken).toContain('同步来的推文');
    expect(mergedBroken).toContain(`${FEEDSIEVE_MANAGED_END}\n\n手工编辑后误删了结束标记的内容\n`);
  });

  it('mergeObsidianNote 在已有文件为空或含 Windows CRLF 换行时处理干净且幂等', () => {
    const rendered = renderObsidianBookmarkNote(makeRecord({ text: 'Hello Obsidian' }));
    expect(mergeObsidianNote('', rendered)).toBe(rendered);
    expect(mergeObsidianNote(rendered, rendered)).toBe(rendered);

    const crlfExisting = rendered.replace(/\n/g, '\r\n') + '\r\n个人批注 CRLF\r\n';
    const merged = mergeObsidianNote(crlfExisting, rendered);
    expect(merged).not.toContain('\r');
    expect(merged).toContain(`${FEEDSIEVE_MANAGED_END}\n\n个人批注 CRLF\n`);
  });
});
