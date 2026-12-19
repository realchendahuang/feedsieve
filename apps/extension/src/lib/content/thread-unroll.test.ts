import { describe, expect, it } from 'vitest';
import { assembleAuthorThread, renderThreadMarkdown } from './thread-unroll';

describe('thread-unroll', () => {
  it('按同作者 inReplyToId 双向拼接整串并过滤他人回复', () => {
    const items = assembleAuthorThread(
      [
        {
          postId: '1',
          handle: 'alice',
          displayName: 'Alice',
          text: '第一条',
          createdAt: 1000,
          mediaUrls: ['https://pbs.twimg.com/media/a?format=jpg&name=orig'],
        },
        {
          postId: '2',
          handle: 'alice',
          text: '第二条',
          createdAt: 2000,
          inReplyToId: '1',
          mediaUrls: [],
        },
        {
          postId: '99',
          handle: 'bob',
          text: '路人回复',
          createdAt: 2500,
          inReplyToId: '1',
          mediaUrls: [],
        },
        {
          postId: '3',
          handle: 'alice',
          text: '第三条',
          createdAt: 3000,
          inReplyToId: '2',
          mediaUrls: [],
        },
      ],
      '2',
      'alice',
    );
    expect(items.map((i) => i.postId)).toEqual(['1', '2', '3']);

    const md = renderThreadMarkdown('alice', items);
    expect(md).toContain('author: "@alice"');
    expect(md).toContain('thread_count: 3');
    expect(md).toContain('### 1/3');
    expect(md).toContain('![](https://pbs.twimg.com/media/a?format=jpg&name=orig)');
    expect(md).not.toContain('路人回复');
  });
});
