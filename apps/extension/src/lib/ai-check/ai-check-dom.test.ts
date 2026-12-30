// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REDESIGN_TWEET_HTML } from '../../../../../fixtures/x/timeline/redesign';
import { createAiCheck } from './ai-check';

function tweet(handle: string, postId: string): string {
  return `<article data-testid="tweet">
    <div data-testid="User-Name"><div><a href="/${handle}">Name</a></div>
      <div><a href="/${handle}">@${handle}</a><a href="/${handle}/status/${postId}">1h</a></div></div>
    <div data-testid="tweetText">text ${postId}</div>
    <div role="group"><button data-testid="like">like</button></div>
  </article>`;
}

function setup(
  path: string,
  html: string,
  lookup: unknown = { remote: null, myVote: null, mine: null },
  stored: Record<string, unknown> = {},
) {
  history.replaceState(null, '', path);
  document.body.innerHTML = html;
  const send = vi.fn(async (msg: unknown) =>
    (msg as { type?: string }).type === 'feedsieve:ai-lookup' ? lookup : null,
  );
  (globalThis as unknown as { browser: unknown }).browser = {
    runtime: { onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    storage: {
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      local: { get: vi.fn(async () => stored) },
    },
  };
  const ai = createAiCheck({
    getLanguage: () => 'zh',
    getSelfHandle: () => 'me',
    send,
  });
  return { ai, send, tick: () => ai.start() };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('评论区的 AI 图标', () => {
  it('只加在评论区：主帖、楼上祖先帖、主帖作者、自己、grok 都不加', () => {
    const { ai, tick } = setup(
      '/op/status/200',
      [
        tweet('ancestor', '100'),
        tweet('op', '200'),
        tweet('op', '201'),
        tweet('me', '202'),
        tweet('grok', '203'),
        tweet('replier', '204'),
      ].join(''),
    );
    tick();
    const articles = [...document.querySelectorAll('article')];
    const has = articles.map((a) => !!a.querySelector('[data-fs-action="ai"]'));
    expect(has).toEqual([false, false, false, false, false, true]);
    const entry = articles[5]!.querySelector('[data-fs-action="ai"]')!;
    // 入口在作者名行，不在动作栏：和拉黑分开
    expect(entry.closest('[data-testid="User-Name"]')).not.toBeNull();
    expect(entry.closest('[role="group"]')).toBeNull();
    expect(entry.querySelector('svg')).not.toBeNull();
    ai.stop();
  });
});

describe('主页的「AI 味」Tab', () => {
  const tabs = (h: string) => `<div data-testid="primaryColumn"><nav><div role="tablist">
      <div role="presentation"><a role="tab" aria-selected="true" href="/${h}"><div><span>帖子</span></div></a></div>
      <div role="presentation"><a role="tab" aria-selected="false" href="/${h}/with_replies"><div><span>回复</span></div></a></div>
    </div></nav></div>`;

  it('照原生 Tab 的结构加在末尾；有结论时显示百分比', async () => {
    const { ai, tick } = setup('/Alice', tabs('Alice'), {
      remote: {
        handle: 'alice',
        verdict: 'ai',
        score: 0.93,
        reply_count: 12,
        rhythm: { fast: 0, short: 0, cv: 0.5, median_gap: 600 },
        judged_at: 1,
        expires_at: 2,
        expired: false,
        votes: { ai_count: 2, human_count: 0, listed: false },
      },
      myVote: null,
      mine: null,
    });
    tick();
    const tab = document.querySelector('[data-fs-ai-tab]')!;
    expect(tab.getAttribute('role')).toBe('presentation');
    expect(tab.textContent).toBe('AI 味');
    await vi.waitFor(() => expect(tab.textContent).toBe('AI 味95%'));
    // 有结论：点开直接出报告，不重新检测
    (tab.querySelector('a') as HTMLAnchorElement).click();
    expect(document.querySelector('#fs-ai-panel .fs-ai-level')?.textContent).toBe('AI 感爆棚');
    expect(document.querySelector('#fs-ai-panel')?.textContent).toContain('2 人认为是 AI');
    ai.stop();
    expect(document.querySelector('[data-fs-ai-tab]')).toBeNull();
  });
});

describe('回复详情页与评论区标记', () => {
  it('被打开的那条本身是回复时也有图标；原创主帖和原帖作者的回复没有（以接口数据为准）', async () => {
    const { ai, tick } = setup(
      '/growaiskills/status/300',
      [
        tweet('op', '100'),
        tweet('growaiskills', '300'),
        tweet('op', '301'),
        tweet('carol', '302'),
      ].join(''),
    );
    ai.ingest([
      { postId: '100', handle: 'op', text: '原帖' },
      {
        postId: '300',
        handle: 'growaiskills',
        text: '回复',
        inReplyToId: '100',
        inReplyToHandle: 'op',
      },
      {
        postId: '301',
        handle: 'op',
        text: '作者回',
        inReplyToId: '300',
        inReplyToHandle: 'growaiskills',
      },
      {
        postId: '302',
        handle: 'carol',
        text: '评论',
        inReplyToId: '300',
        inReplyToHandle: 'growaiskills',
      },
    ]);
    tick();
    const has = [...document.querySelectorAll('article')].map(
      (a) => !!a.querySelector('[data-fs-action="ai"]'),
    );
    expect(has).toEqual([false, true, false, true]);
    ai.stop();
  });

  it('社区名单里的号加「AI 味 N%」标签；设置为折叠时整条收起，点「显示」展开', async () => {
    const html = `<div data-testid="cellInnerDiv">${tweet('op', '400')}</div><div data-testid="cellInnerDiv">${tweet('farm', '401')}</div>`;
    const { ai, tick } = setup('/op/status/400', html, undefined, {
      aiListV1: { at: Date.now(), entries: [['farm', 0.92, 1]] },
      aiCheckSettingsV1: { mode: 'fold', scope: 'all' },
    });
    tick();
    await new Promise((r) => setTimeout(r, 0));
    // 名单是异步读的：读到之后的下一次扫描才会标记
    tick();
    const mark = document.querySelector('.fs-ai-mark');
    expect(mark?.textContent).toBe('AI 味 90%');
    const cells = document.querySelectorAll('[data-testid="cellInnerDiv"]');
    expect(cells[1]!.getAttribute('data-fs-ai-fold')).toBe('1');
    expect(cells[0]!.hasAttribute('data-fs-ai-fold')).toBe(false);
    (cells[1]!.querySelector('.fs-ai-foldbar button') as HTMLButtonElement).click();
    expect(cells[1]!.hasAttribute('data-fs-ai-fold')).toBe(false);
    ai.stop();
  });

  it('折叠条被 X 重渲染冲掉后自动补回，不留下没有「显示」按钮的空白回复', async () => {
    const html = `<div data-testid="cellInnerDiv">${tweet('op', '400')}</div><div data-testid="cellInnerDiv">${tweet('farm', '401')}</div>`;
    const { ai, tick } = setup('/op/status/400', html, undefined, {
      aiListV1: { at: Date.now(), entries: [['farm', 0.92, 1]] },
      aiCheckSettingsV1: { mode: 'fold', scope: 'all' },
    });
    tick();
    await new Promise((r) => setTimeout(r, 0));
    tick();
    const cell = document.querySelectorAll('[data-testid="cellInnerDiv"]')[1]!;
    expect(cell.getAttribute('data-fs-ai-fold')).toBe('1');

    // 模拟 X 重渲染：折叠条节点被丢掉，属性还留着
    cell.querySelector('.fs-ai-foldbar')!.remove();
    expect(cell.querySelector('.fs-ai-foldbar')).toBeNull();

    ai.decorate();
    expect(cell.querySelector('.fs-ai-foldbar')).not.toBeNull();
    expect(cell.getAttribute('data-fs-ai-fold')).toBe('1');
    // 补回来的折叠条仍然能点开
    (cell.querySelector('.fs-ai-foldbar button') as HTMLButtonElement).click();
    expect(cell.hasAttribute('data-fs-ai-fold')).toBe(false);
    ai.stop();
  });

  it('只传入这一轮扫过的节点时，也能认出主帖、把回复标上', async () => {
    const html = [
      `<div data-testid="cellInnerDiv">${tweet('op', '500')}</div>`,
      `<div data-testid="cellInnerDiv">${tweet('farm', '501')}</div>`,
    ].join('');
    const { ai } = setup('/op/status/500', html, undefined, {
      aiListV1: { at: Date.now(), entries: [['farm', 0.93, 1]] },
    });
    ai.start();
    await new Promise((r) => setTimeout(r, 0));

    const farm = [...document.querySelectorAll('article')][1]!;
    // 模拟「扫描回调只交来这一条脏节点」：主帖信息要在子集之外补算，否则会被当成主帖作者的回复
    ai.decorate([farm]);
    // 有标签的号不再挂检测入口（标签本身就是入口）
    expect(farm.querySelector('.fs-ai-mark')?.textContent ?? '').toContain('AI 味');
    ai.stop();
  });

  it('同一个号在一页里出现多条时都打标（结论按账号走，不是只标测过的那条）', async () => {
    const html = [
      `<div data-testid="cellInnerDiv">${tweet('farm', '410')}</div>`,
      `<div data-testid="cellInnerDiv">${tweet('farm', '411')}</div>`,
    ].join('');
    const { ai, tick } = setup('/op/status/400', html, undefined, {
      aiListV1: { at: Date.now(), entries: [['farm', 0.92, 1]] },
    });
    tick();
    await new Promise((r) => setTimeout(r, 0));
    tick();
    const marks = [...document.querySelectorAll('.fs-ai-mark')];
    expect(marks).toHaveLength(2);
    expect(marks[0]!.querySelector('svg')).not.toBeNull();
    expect(document.querySelectorAll('article[data-fs-ai-tone="ai"]')).toHaveLength(2);
    // 标签挂在 @handle 那一行：直接挂 User-Name 会被量级标签当成行容器，把「★1.8K」吞进来
    const nameArea = document.querySelector('article [data-testid="User-Name"]')!;
    expect(nameArea.querySelector(':scope > .fs-ai-mark')).toBeNull();
    expect(nameArea.lastElementChild?.querySelector('.fs-ai-mark')).not.toBeNull();
    // 样式必须在开检测面板之前注入，否则标签只是浏览器默认按钮
    expect(document.getElementById('feedsieve-ai-check-styles')).not.toBeNull();
    ai.stop();
  });

  it('过期的本机结论不再给回复打标', async () => {
    const { ai, tick } = setup('/op/status/430', tweet('farm', '431'), undefined, {
      aiChecksV1: {
        farm: { handle: 'farm', verdict: 'ai', score: 0.9, judgedAt: 1, expiresAt: 1 },
      },
    });
    tick();
    await new Promise((r) => setTimeout(r, 0));
    tick();
    expect(document.querySelector('.fs-ai-mark')).toBeNull();
    expect(document.querySelector('article[data-fs-ai-tone]')).toBeNull();
    ai.stop();
  });

  it('点评论区图标：已有结论直接出报告，不跳页面', async () => {
    const { ai, tick } = setup(
      '/op/status/500',
      [tweet('op', '500'), tweet('known', '501')].join(''),
      {
        remote: {
          handle: 'known',
          verdict: 'ai',
          score: 0.8,
          reply_count: 10,
          rhythm: null,
          judged_at: 1,
          expires_at: 9e12,
          expired: false,
          public: true,
          votes: { ai_count: 1, human_count: 0, listed: false },
        },
        myVote: 'ai',
        mine: null,
      },
    );
    tick();
    const button = document
      .querySelectorAll('article')[1]!
      .querySelector('[data-fs-action="ai"]') as HTMLButtonElement;
    button.click();
    await vi.waitFor(() =>
      expect(document.querySelector('#fs-ai-panel .fs-ai-level')).not.toBeNull(),
    );
    expect(document.querySelector('#fs-ai-panel .fs-ai-voted')?.textContent).toBe('是 AI');
    // 下一次扫描（每秒一次）不能把详情页上打开的卡片收掉
    tick();
    expect(document.querySelector('#fs-ai-panel')).not.toBeNull();
    expect(location.pathname).toBe('/op/status/500');
    ai.stop();
  });
});

it('已关注的号：照样有检测图标，但不自动标记', async () => {
  history.replaceState(null, '', '/op/status/600');
  document.body.innerHTML = [tweet('op', '600'), tweet('friend', '601')].join('');
  (globalThis as unknown as { browser: unknown }).browser = {
    runtime: { onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    storage: {
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      local: {
        get: vi.fn(async () => ({ aiListV1: { at: Date.now(), entries: [['friend', 0.9, 1]] } })),
      },
    },
  };
  const ai = createAiCheck({
    getLanguage: () => 'zh',
    getSelfHandle: () => 'me',
    isProtected: (h) => h === 'friend',
    send: vi.fn(async () => null),
  });
  ai.start();
  await new Promise((r) => setTimeout(r, 0));
  ai.start();
  const reply = document.querySelectorAll('article')[1]!;
  expect(reply.querySelector('[data-fs-action="ai"]')).not.toBeNull();
  expect(reply.querySelector('.fs-ai-mark')).toBeNull();
  ai.stop();
});

it('打开「标记已关注账号」后，已关注账号也打标；个人白名单仍然不标', async () => {
  history.replaceState(null, '', '/op/status/700');
  document.body.innerHTML = [
    tweet('op', '700'),
    tweet('friend', '701'),
    tweet('allow', '702'),
  ].join('');
  (globalThis as unknown as { browser: unknown }).browser = {
    runtime: { onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    storage: {
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      local: {
        get: vi.fn(async () => ({
          aiListV1: {
            at: Date.now(),
            entries: [
              ['friend', 0.9, 1],
              ['allow', 0.9, 1],
            ],
          },
          aiCheckSettingsV1: { mode: 'mark', scope: 'all', markFollowing: true },
        })),
      },
    },
  };
  const ai = createAiCheck({
    getLanguage: () => 'zh',
    getSelfHandle: () => 'me',
    isProtected: (h) => h === 'friend' || h === 'allow',
    isFollowing: (h) => h === 'friend',
    isAllowlisted: (h) => h === 'allow',
    send: vi.fn(async () => null),
  });
  ai.start();
  await new Promise((r) => setTimeout(r, 0));
  ai.start();
  const articles = document.querySelectorAll('article');
  expect(articles[1]!.querySelector('.fs-ai-mark')).not.toBeNull();
  expect(articles[2]!.querySelector('.fs-ai-mark')).toBeNull();
  ai.stop();
});

it('模块总开关关掉后撤掉标签和检测入口，重新打开就恢复', async () => {
  history.replaceState(null, '', '/op/status/900');
  document.body.innerHTML = [tweet('op', '900'), tweet('farm', '901'), tweet('other', '902')].join(
    '',
  );
  let enabled = false;
  (globalThis as unknown as { browser: unknown }).browser = {
    runtime: { onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    storage: {
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      local: {
        get: vi.fn(async () => ({ aiListV1: { at: Date.now(), entries: [['farm', 0.9, 1]] } })),
      },
    },
  };
  const ai = createAiCheck({
    getLanguage: () => 'zh',
    getSelfHandle: () => 'me',
    isEnabled: () => enabled,
    send: vi.fn(async () => null),
  });
  ai.start();
  await new Promise((r) => setTimeout(r, 0));
  ai.start();
  const reply = document.querySelectorAll('article')[1]!;
  const plain = document.querySelectorAll('article')[2]!;
  expect(reply.querySelector('.fs-ai-mark')).toBeNull();
  expect(reply.querySelector('[data-fs-action="ai"]')).toBeNull();
  expect(plain.querySelector('[data-fs-action="ai"]')).toBeNull();

  enabled = true;
  ai.start();
  expect(reply.querySelector('.fs-ai-mark')).not.toBeNull();
  // 有结论的号：入口让位给标签，不再重复出现
  expect(reply.querySelector('[data-fs-action="ai"]')).toBeNull();
  // 没结论的号：名字行有检测入口
  expect(plain.querySelector('[data-fs-action="ai"]')).not.toBeNull();

  enabled = false;
  ai.start();
  expect(reply.querySelector('.fs-ai-mark')).toBeNull();
  expect(plain.querySelector('[data-fs-action="ai"]')).toBeNull();
  ai.stop();
});

it('模块关掉时，从弹窗带 fs_ai 发起的检测仍会打开报告', async () => {
  history.replaceState(null, '', '/farm/with_replies?fs_ai=farm');
  document.body.innerHTML = '';
  (globalThis as unknown as { browser: unknown }).browser = {
    runtime: { onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    storage: {
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      local: { get: vi.fn(async () => ({})) },
    },
  };
  const ai = createAiCheck({
    getLanguage: () => 'zh',
    getSelfHandle: () => 'me',
    isEnabled: () => false,
    send: vi.fn(async () => null),
  });
  ai.start();
  await new Promise((r) => setTimeout(r, 0));
  ai.start();
  expect(location.search).not.toContain('fs_ai');
  expect(document.querySelector('#fs-ai-panel')).not.toBeNull();
  expect(document.querySelector('[data-fs-ai-tab]')).toBeNull();
  ai.stop();
});

describe('通知页的 AI 图标', () => {
  function replyCard(handle: string, postId: string, to: string): string {
    return `<article data-testid="tweet">
      <div data-testid="User-Name"><div><a href="/${handle}">Name</a></div>
        <div><a href="/${handle}">@${handle}</a><a href="/${handle}/status/${postId}">1h</a></div></div>
      <div>回复 <a href="/${to}">@${to}</a></div>
      <div data-testid="tweetText">reply ${postId}</div>
      <div role="group"><button data-testid="like">like</button></div>
    </article>`;
  }

  it('只给别人的回复加，聚合通知、普通帖子和自己的回复不加', () => {
    const { ai, tick } = setup(
      '/notifications',
      [
        `<article data-testid="notification"><div>新帖子通知</div></article>`,
        replyCard('replier', '300', 'me'),
        tweet('poster', '301'),
        replyCard('me', '302', 'someone'),
      ].join(''),
    );
    tick();
    const articles = [...document.querySelectorAll('article')];
    expect(articles[0]!.querySelector('[data-fs-action="ai"]')).toBeNull();
    expect(articles[1]!.querySelector('[data-fs-action="ai"]')).not.toBeNull();
    expect(articles[2]!.querySelector('[data-fs-action="ai"]')).toBeNull();
    expect(articles[3]!.querySelector('[data-fs-action="ai"]')).toBeNull();
    ai.stop();
  });
});

describe('从帖子点开的卡片：填入回复框', () => {
  it('有结论时带「填入回复框」；从 Tab 打开的没有', async () => {
    const remote = {
      handle: 'known',
      verdict: 'ai',
      score: 0.8,
      reply_count: 10,
      rhythm: null,
      judged_at: 1,
      expires_at: 9e12,
      expired: false,
      public: true,
      votes: { ai_count: 1, human_count: 0, listed: false },
    };
    const { ai, tick } = setup(
      '/op/status/520',
      [tweet('op', '520'), tweet('known', '521')].join(''),
      { remote, myVote: null, mine: null },
    );
    tick();
    const button = document
      .querySelectorAll('article')[1]!
      .querySelector('[data-fs-action="ai"]') as HTMLButtonElement;
    button.click();
    await vi.waitFor(() =>
      expect(document.querySelector('#fs-ai-panel .fs-ai-level')).not.toBeNull(),
    );
    const fill = [...document.querySelectorAll('#fs-ai-panel button')].find(
      (b) => b.textContent === '填入回复框',
    );
    expect(fill).not.toBeUndefined();
    expect(document.querySelectorAll('#fs-ai-panel .fs-ai-primary')).toHaveLength(1);
    expect(fill!.classList.contains('fs-ai-primary')).toBe(true);
    // 面板上必须明确写着发送仍由用户点，不能让人以为扩展会替发
    expect((fill as HTMLButtonElement).title).toContain('你点「回复」');
    ai.stop();
  });

  it('主页 Tab 打开的卡片不出现「填入回复框」（没有具体帖子可回）', async () => {
    const { ai, tick } = setup(
      '/Alice',
      `<div data-testid="primaryColumn"><nav><div role="tablist">
      <div role="presentation"><a role="tab" aria-selected="true" href="/Alice"><div><span>帖子</span></div></a></div>
      <div role="presentation"><a role="tab" aria-selected="false" href="/Alice/with_replies"><div><span>回复</span></div></a></div>
    </div></nav></div>`,
      {
        remote: {
          handle: 'alice',
          verdict: 'ai',
          score: 0.93,
          reply_count: 12,
          rhythm: null,
          judged_at: 1,
          expires_at: 9e12,
          expired: false,
          public: true,
          votes: { ai_count: 2, human_count: 0, listed: false },
        },
        myVote: null,
        mine: null,
      },
    );
    tick();
    await vi.waitFor(() =>
      expect(document.querySelector('[data-fs-ai-tab]')?.textContent).toBe('AI 味95%'),
    );
    (document.querySelector('[data-fs-ai-tab] a') as HTMLAnchorElement).click();
    expect(document.querySelector('#fs-ai-panel .fs-ai-level')).not.toBeNull();
    const fill = [...document.querySelectorAll('#fs-ai-panel button')].find(
      (b) => b.textContent === '填入回复框',
    );
    expect(fill).toBeUndefined();
    ai.stop();
  });
});

describe('检测跳转到新标签页时保留原帖上下文', () => {
  it('点未测过的账号：新标签 URL 带上那条帖子的 ID，测完才能挂「填入回复框」', async () => {
    const { ai, tick, send } = setup(
      '/op/status/530',
      [tweet('op', '530'), tweet('stranger', '531')].join(''),
      { remote: null, myVote: null, mine: null },
    );
    tick();
    await new Promise((r) => setTimeout(r, 0));
    const button = document
      .querySelectorAll('article')[1]!
      .querySelector('[data-fs-action="ai"]') as HTMLButtonElement;
    button.click();
    await vi.waitFor(() => {
      const call = send.mock.calls.find(
        ([m]) => (m as { type?: string }).type === 'feedsieve:open-tab',
      );
      expect(call).toBeTruthy();
      const url = new URL((call![0] as { url: string }).url);
      expect(url.searchParams.get('fs_ai')).toBe('stranger');
      // 关键：帖子 ID 要一起带过去，否则检测在新标签页做完后卡片上没有回帖入口
      expect(url.searchParams.get('fs_post')).toBe('531');
    });
    ai.stop();
  });

  it('回复页带 fs_post 自动开测后，结论卡上出现「填入回复框」', async () => {
    const send = vi.fn(async (msg: unknown) => {
      const type = (msg as { type?: string }).type;
      if (type === 'feedsieve:ai-lookup') return { remote: null, myVote: null, mine: null };
      return null;
    });
    history.replaceState(null, '', '/stranger/with_replies?fs_ai=stranger&fs_post=531');
    document.body.innerHTML = tweet('stranger', '531');
    (globalThis as unknown as { browser: unknown }).browser = {
      runtime: {
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        sendMessage: vi.fn(),
      },
      storage: {
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
        local: { get: vi.fn(async () => ({})) },
      },
    };
    const ai = createAiCheck({
      getLanguage: () => 'zh',
      getSelfHandle: () => 'me',
      send,
    });
    ai.start();
    // 自动开测会先读页面；这里只验证地址参数被消费掉，不再残留 fs_post
    await vi.waitFor(() => expect(location.search).not.toContain('fs_post'));
    ai.stop();
  });
});

it('无 data-testid 新版 X 结构在 scope=blue 时也能识别认证标记并挂出 AI 味标签', async () => {
  const { ai, tick } = setup(
    '/op/status/1800000000000000000',
    `<div role="link">${REDESIGN_TWEET_HTML}</div>`,
    undefined,
    {
      aiListV1: { at: Date.now(), entries: [['sample_user', 0.92, 1]] },
      aiCheckSettingsV1: { mode: 'mark', scope: 'blue', markFollowing: false },
    },
  );
  tick();
  await new Promise((r) => setTimeout(r, 0));
  tick();
  const mark = document.querySelector('.x-middot-group .fs-ai-mark');
  expect(mark?.textContent ?? '').toContain('AI 味');
  ai.stop();
});

it('无 cellInnerDiv 的新版 X 在 mode=fold 下仍能折叠 AI 回复、点开且不冒泡触发外层跳转', async () => {
  const cardClicked = vi.fn();
  const { ai, tick } = setup(
    '/op/status/1800000000000000000',
    `<div role="link" id="outer-card">${REDESIGN_TWEET_HTML}</div>`,
    undefined,
    {
      aiListV1: { at: Date.now(), entries: [['sample_user', 0.92, 1]] },
      aiCheckSettingsV1: { mode: 'fold', scope: 'all', markFollowing: false },
    },
  );
  document.getElementById('outer-card')!.addEventListener('click', cardClicked);
  tick();
  await new Promise((r) => setTimeout(r, 0));
  tick();
  const article = document.querySelector('article')!;
  expect(article.getAttribute('data-fs-ai-fold')).toBe('1');
  const foldbar = article.querySelector<HTMLElement>('.fs-ai-foldbar')!;
  expect(foldbar).not.toBeNull();
  foldbar.click();
  expect(cardClicked).not.toHaveBeenCalled();
  foldbar.querySelector<HTMLButtonElement>('button')!.click();
  expect(article.hasAttribute('data-fs-ai-fold')).toBe(false);
  expect(cardClicked).not.toHaveBeenCalled();
  ai.stop();
});

it('无 primaryColumn 的新版主页仍能挂载「AI 味」Tab 且不把自己克隆的 Tab 当回复页链接', async () => {
  const { ai, tick } = setup(
    '/Alice',
    `<main><nav><div role="tablist">
      <div role="presentation"><a role="tab" aria-selected="true" href="/Alice"><span>帖子</span></a></div>
      <div role="presentation"><a role="tab" aria-selected="false" href="/Alice/with_replies"><span>回复</span></a></div>
    </div></nav></main>`,
    {
      remote: {
        handle: 'alice',
        verdict: 'ai',
        score: 0.93,
        reply_count: 12,
        rhythm: null,
        judged_at: 1,
        expires_at: 9e12,
        expired: false,
        public: true,
        votes: { ai_count: 2, human_count: 0, listed: false },
      },
      myVote: null,
      mine: null,
    },
  );
  tick();
  await vi.waitFor(() =>
    expect(document.querySelector('[data-fs-ai-tab]')?.textContent).toBe('AI 味95%'),
  );
  expect(document.querySelectorAll('[data-fs-ai-tab]')).toHaveLength(1);
  ai.stop();
});

it('新版 X 评论区的机器人检测入口插在作者首行 @handle 前面，不塞进时间戳 span', () => {
  const focalHtml = `
    <article class="flex flex-col gap-3">
      <div class="flex items-center gap-2">
        <a href="/emoji_op"><div class="x-avatar"><img src="https://pbs.twimg.com/profile_images/1/op.jpg" /></div></a>
        <div class="flex flex-col">
          <div><a href="/emoji_op"><div class="font-bold">主帖<img alt="🌸" src="https://abs-0.twimg.com/emoji/v2/svg/1f338.svg" /></div></a></div>
          <div><a href="/emoji_op"><span>@emoji_op</span></a></div>
        </div>
      </div>
      <div class="whitespace-pre-wrap wrap-anywhere"><span>主帖正文</span></div>
      <div><a href="/emoji_op/status/1800000000000000000">上午10:00</a></div>
      <div role="group"><div data-engagement-action="like"><button aria-label="点赞"></button></div></div>
    </article>`;
  const opSelfReply = REDESIGN_TWEET_HTML.replaceAll('sample_user', 'emoji_op').replaceAll(
    '1800000000000000001',
    '1800000000000000002',
  );
  const { ai, tick } = setup(
    '/emoji_op/status/1800000000000000000',
    `${focalHtml}${opSelfReply}${REDESIGN_TWEET_HTML}`,
  );
  tick();
  const articles = [...document.querySelectorAll('article')];
  // 带 Twemoji 昵称的主帖被正确认出，主帖与主帖作者自评都不加机器人入口，第三方回复照常加
  expect(articles.map((a) => !!a.querySelector('.fs-ai-entry'))).toEqual([false, false, true]);
  const entry = articles[2]!.querySelector<HTMLElement>('.fs-ai-entry')!;
  const timeSpan = articles[2]!.querySelector(
    'a[href$="/status/1800000000000000001"]',
  )!.parentElement!;
  expect(timeSpan.contains(entry)).toBe(false);
  expect(entry.nextElementSibling?.textContent?.trim()).toBe('@sample_user');
  ai.stop();
});

it('旧版/现网 User-Name 下把 @handle 包在竖排 div 里时，机器人入口脱壳到同行，不堆在 @handle 上方', () => {
  const opHtml = tweet('op', '500');
  const replyHtml = `
    <article data-testid="tweet">
      <div data-testid="User-Name" style="display: flex; flex-direction: row;">
        <div style="display: flex; flex-direction: row;"><a href="/ryxinxxxx"><span>ryxin</span></a></div>
        <div style="display: flex; flex-direction: row;">
          <div id="row2-inner" style="display: flex; flex-direction: row;">
            <div id="handle-col-wrap" style="display: flex; flex-direction: column;">
              <a href="/ryxinxxxx"><div><span>@ryxinxxxx</span></div></a>
            </div>
            <div><span>·</span></div>
            <div><a href="/ryxinxxxx/status/501"><time>24分钟</time></a></div>
          </div>
        </div>
      </div>
      <div data-testid="tweetText">回复内容</div>
      <div role="group"><button data-testid="like">like</button></div>
    </article>`;
  const { ai, tick } = setup('/op/status/500', `${opHtml}${replyHtml}`);
  tick();
  const entry = document.querySelector<HTMLElement>('.fs-ai-entry')!;
  expect(entry).not.toBeNull();
  expect(entry.parentElement?.id).toBe('row2-inner');
  expect(entry.nextElementSibling?.id).toBe('handle-col-wrap');
  ai.stop();
});

it('被直接点开的回复主帖自身为竖排 User-Name 时，机器人入口脱壳到横向行容器，不爬进竖排根容器', () => {
  const focalReplyHtml = `
    <article data-testid="tweet">
      <div data-testid="User-Name" id="focal-name" style="display: flex; flex-direction: column;">
        <div style="display: flex; flex-direction: row;"><a href="/replier"><span>Replier</span></a></div>
        <div style="display: flex; flex-direction: row;">
          <div id="focal-row2-inner" style="display: flex; flex-direction: row;">
            <div id="focal-handle-col" style="display: flex; flex-direction: column;">
              <a href="/replier"><div><span>@replier</span></div></a>
            </div>
          </div>
        </div>
      </div>
      <div data-testid="tweetText">这是回复主帖</div>
      <div><a href="/replier/status/300"><time>1h</time></a></div>
      <div role="group"><button data-testid="like">like</button></div>
    </article>`;
  const { ai, tick } = setup('/replier/status/300', focalReplyHtml);
  ai.ingest([
    { postId: '100', handle: 'op', text: '原帖' },
    {
      postId: '300',
      handle: 'replier',
      text: '这是回复主帖',
      inReplyToId: '100',
      inReplyToHandle: 'op',
    },
  ]);
  tick();
  const entry = document.querySelector<HTMLElement>('.fs-ai-entry')!;
  expect(entry).not.toBeNull();
  expect(entry.parentElement?.id).toBe('focal-row2-inner');
  expect(entry.nextElementSibling?.id).toBe('focal-handle-col');
  ai.stop();
});

it('推广帖的 .x-middot-group 不把 AI 味标签塞进纯文本「推广」span 内', async () => {
  const promoted = REDESIGN_TWEET_HTML.replace(
    '<span><a class="x-link" href="/sample_user/status/1800000000000000001">1小时</a></span>',
    '<span id="promo-label">推广</span>',
  );
  const { ai, tick } = setup('/op/status/1800000000000000000', promoted, undefined, {
    aiListV1: { at: Date.now(), entries: [['sample_user', 0.92, 1]] },
    aiCheckSettingsV1: { mode: 'mark', scope: 'all', markFollowing: false },
  });
  tick();
  await new Promise((r) => setTimeout(r, 0));
  tick();
  const promo = document.getElementById('promo-label')!;
  expect(promo.childElementCount).toBe(0);
  expect(promo.textContent).toBe('推广');
  expect(document.querySelector('.x-middot-group > .fs-ai-mark')).not.toBeNull();
  ai.stop();
});

it('X 重渲染清掉 .fs-ai-mark 但保留标记属性时，下轮装饰自动补回标签', async () => {
  const { ai, tick } = setup(
    '/op/status/400',
    [tweet('op', '400'), tweet('farm', '401')].join(''),
    undefined,
    {
      aiListV1: { at: Date.now(), entries: [['farm', 0.92, 1]] },
    },
  );
  tick();
  await new Promise((r) => setTimeout(r, 0));
  tick();
  expect(document.querySelector('.fs-ai-mark')).not.toBeNull();
  document.querySelector('.fs-ai-mark')!.remove();
  expect(document.querySelector('.fs-ai-mark')).toBeNull();
  ai.decorate();
  expect(document.querySelector('.fs-ai-mark')).not.toBeNull();
  ai.stop();
});

it('2026-12 x-web 主页 button[role="tab"] 带隐藏占位 span 时：正确识别回复 Tab 并同步更新隐藏与可见文案，清空 id 与激活态', async () => {
  const { ai, tick } = setup(
    '/Alice',
    `<main><div role="tablist">
      <button role="tab" id="xweb-tab-posts" aria-selected="true" data-active="" data-composite-item-active="">
        <span aria-hidden="true" class="invisible">Posts</span>
        <span class="visible-label">Posts</span>
        <span data-tab-underline=""></span>
      </button>
      <button role="tab" id="xweb-tab-replies" aria-selected="false">
        <span aria-hidden="true" class="invisible">Replies</span>
        <span class="visible-label">Replies</span>
        <span data-tab-underline=""></span>
      </button>
    </div></main>`,
    {
      remote: {
        handle: 'alice',
        verdict: 'ai',
        score: 0.93,
        reply_count: 12,
        rhythm: null,
        judged_at: 1,
        expires_at: 9e12,
        expired: false,
        public: true,
        votes: { ai_count: 2, human_count: 0, listed: false },
      },
      myVote: null,
      mine: null,
    },
  );
  tick();
  const tab = document.querySelector<HTMLElement>('[data-fs-ai-tab]')!;
  expect(tab).not.toBeNull();
  expect(tab.hasAttribute('id')).toBe(false);
  expect(tab.hasAttribute('data-active')).toBe(false);
  expect(tab.hasAttribute('data-composite-item-active')).toBe(false);
  expect(tab.getAttribute('aria-selected')).toBe('false');
  expect(tab.querySelector('.invisible')?.textContent).toBe('AI 味');
  expect(tab.querySelector('.visible-label')?.textContent).toBe('AI 味');
  expect(tab.querySelector('[data-tab-underline]')?.textContent).toBe('');

  await vi.waitFor(() => {
    expect(tab.querySelector('.visible-label')?.textContent).toBe('AI 味95%');
    expect(tab.querySelector('.invisible')?.textContent).toBe('AI 味95%');
  });
  expect(tab.querySelector('[data-tab-underline]')?.textContent).toBe('');
  ai.stop();
});

it('2026-12 x-web 克隆模板 Tab 时优先排除 [aria-haspopup="menu"]（Posts 下拉菜单 Tab）', async () => {
  const { ai, tick } = setup(
    '/Alice/with_replies',
    `<main><div role="tablist">
      <button role="tab" id="posts-dropdown" aria-selected="false" aria-haspopup="menu" aria-expanded="false">
        <span aria-hidden="true" class="invisible"><span>Posts</span><svg><use href="#icon-chevron"></use></svg></span>
        <span class="visible-label">Posts<svg><use href="#icon-chevron"></use></svg></span>
        <span data-tab-underline=""></span>
      </button>
      <a role="tab" id="replies-tab" aria-selected="true" data-active="" href="/Alice/with_replies">
        <span aria-hidden="true" class="invisible">Replies</span>
        <span class="visible-label">Replies</span>
        <span data-tab-underline=""></span>
      </a>
      <a role="tab" id="media-tab" aria-selected="false" href="/Alice/media">
        <span aria-hidden="true" class="invisible">Media</span>
        <span class="visible-label">Media</span>
        <span data-tab-underline=""></span>
      </a>
    </div></main>`,
    {
      remote: {
        handle: 'alice',
        verdict: 'ai',
        score: 0.93,
        reply_count: 12,
        rhythm: null,
        judged_at: 1,
        expires_at: 9e12,
        expired: false,
        public: true,
        votes: { ai_count: 2, human_count: 0, listed: false },
      },
      myVote: null,
      mine: null,
    },
  );
  tick();
  const tab = document.querySelector<HTMLElement>('[data-fs-ai-tab]')!;
  expect(tab).not.toBeNull();
  // 应跳过 Posts dropdown，克隆干净的 Media <a> Tab
  expect(tab.tagName).toBe('A');
  expect(tab.hasAttribute('aria-haspopup')).toBe(false);
  expect(tab.querySelector('svg')).toBeNull();
  await vi.waitFor(() => {
    expect(tab.querySelector('.visible-label')?.textContent).toBe('AI 味95%');
    expect(tab.querySelector('.invisible')?.textContent).toBe('AI 味95%');
  });
  ai.stop();
});

it('不得不克隆带 aria-haspopup="menu" 与嵌套 .invisible 容器的 Tab 时，剥离 chevron SVG、aria-haspopup 并递归替换占位文本', async () => {
  const { ai, tick } = setup(
    '/Alice',
    `<main><div role="tablist">
      <button role="tab" id="only-menu-tab" aria-selected="false" aria-haspopup="menu" aria-expanded="false" aria-controls="radix-menu-1">
        <span aria-hidden="true" class="invisible">
          <span class="inner-wrap">Replies<span class="icon-box"><svg><use href="#icon-chevron-down"></use></svg></span></span>
        </span>
        <span class="visible-wrap">
          <span class="inner-wrap">Replies<span class="icon-box"><svg><use href="#icon-chevron-down"></use></svg></span></span>
        </span>
        <span data-tab-underline=""></span>
      </button>
    </div></main>`,
    {
      remote: {
        handle: 'alice',
        verdict: 'ai',
        score: 0.93,
        reply_count: 12,
        rhythm: null,
        judged_at: 1,
        expires_at: 9e12,
        expired: false,
        public: true,
        votes: { ai_count: 2, human_count: 0, listed: false },
      },
      myVote: null,
      mine: null,
    },
  );
  tick();
  const tab = document.querySelector<HTMLElement>('[data-fs-ai-tab]')!;
  expect(tab).not.toBeNull();
  expect(tab.hasAttribute('aria-haspopup')).toBe(false);
  expect(tab.hasAttribute('aria-expanded')).toBe(false);
  expect(tab.hasAttribute('aria-controls')).toBe(false);
  expect(tab.querySelector('svg')).toBeNull();
  expect(tab.querySelector('.invisible')?.textContent?.trim()).toBe('AI 味');
  expect(tab.querySelector('.visible-wrap')?.textContent?.trim()).toBe('AI 味');

  await vi.waitFor(() => {
    expect(tab.querySelector('.invisible')?.textContent?.trim()).toBe('AI 味95%');
    expect(tab.querySelector('.visible-wrap')?.textContent?.trim()).toBe('AI 味95%');
  });
  expect(tab.querySelector('[data-tab-underline]')?.textContent).toBe('');
  ai.stop();
});

it('AI 检测报告面板具备 region ARIA、Escape 关闭、关闭按钮无障碍名称与主题响应式 data-tone', async () => {
  const { ai, tick } = setup(
    '/Alice',
    `<div data-testid="primaryColumn"><nav><div role="tablist">
      <div role="presentation"><a role="tab" aria-selected="true" href="/Alice"><div><span>帖子</span></div></a></div>
      <div role="presentation"><a role="tab" aria-selected="false" href="/Alice/with_replies"><div><span>回复</span></div></a></div>
    </div></nav></div>`,
    {
      remote: {
        handle: 'alice',
        verdict: 'ai',
        score: 0.93,
        reply_count: 15,
        rhythm: { fast: 0.5, short: 0.4, cv: 0.2, median_gap: 120 },
        judged_at: 1,
        expires_at: 9e12,
        expired: false,
        public: true,
        votes: { ai_count: 3, human_count: 0, listed: false },
      },
      myVote: null,
      mine: null,
    },
  );
  tick();
  const tab = document.querySelector<HTMLElement>('[data-fs-ai-tab]')!;
  await vi.waitFor(() => expect(tab.textContent).toContain('95%'));
  tab.click();

  const panel = document.querySelector<HTMLElement>('#fs-ai-panel')!;
  expect(panel.getAttribute('role')).toBe('region');
  expect(panel.getAttribute('aria-label')).toContain('@alice');

  const closeBtn = panel.querySelector<HTMLButtonElement>('.fs-ai-x')!;
  expect(closeBtn.getAttribute('aria-label')).toBe('关闭');

  const pct = panel.querySelector<HTMLElement>('.fs-ai-pct')!;
  const level = panel.querySelector<HTMLElement>('.fs-ai-level')!;
  expect(pct.dataset.tone).toBe('ai');
  expect(level.dataset.tone).toBe('ai');
  expect(pct.style.color).toBe('');
  expect(level.style.background).toBe('');

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(document.querySelector('#fs-ai-panel')).toBeNull();
  ai.stop();
});

it('瞬时 lookup 网络失败不永久锁死缓存，下一次重查可正常拉到结论', async () => {
  history.replaceState(null, '', '/op/status/700');
  document.body.innerHTML = [tweet('op', '700'), tweet('flaky', '701')].join('');
  let calls = 0;
  const send = vi.fn(async (msg: unknown) => {
    if ((msg as { type?: string }).type !== 'feedsieve:ai-lookup') return null;
    calls += 1;
    if (calls === 1) throw new Error('network down');
    return {
      remote: {
        handle: 'flaky',
        verdict: 'ai',
        score: 0.9,
        reply_count: 10,
        rhythm: null,
        judged_at: 1,
        expires_at: 9e12,
        expired: false,
        public: true,
        votes: { ai_count: 2, human_count: 0, listed: false },
      },
      myVote: null,
      mine: null,
    };
  });
  (globalThis as unknown as { browser: unknown }).browser = {
    runtime: { onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    storage: {
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      local: { get: vi.fn(async () => ({})) },
    },
  };
  const ai = createAiCheck({
    getLanguage: () => 'zh',
    getSelfHandle: () => 'me',
    send,
  });
  ai.start();
  const btn = document
    .querySelectorAll('article')[1]!
    .querySelector<HTMLButtonElement>('[data-fs-action="ai"]')!;
  // 第一次点击：lookup 网络失败后回退打开回复页（缓存随之释放）
  btn.click();
  await vi.waitFor(() =>
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'feedsieve:open-tab' })),
  );
  // 第二次点击：缓存已释放，重新查询并直接弹出报告卡
  btn.click();
  await vi.waitFor(() =>
    expect(document.querySelector('#fs-ai-panel .fs-ai-level')).not.toBeNull(),
  );
  expect(calls).toBe(2);
  const styleText = document.getElementById('feedsieve-ai-check-styles')?.textContent ?? '';
  expect(styleText).toContain("html[data-feedsieve-theme='dim'] #fs-ai-panel");
  expect(styleText).toContain('prefers-reduced-motion: reduce');
  expect(btn.querySelector('svg')?.getAttribute('stroke-width')).toBe('1.5');
  ai.stop();
});

it('2026-12 x-web 主页无 aria-selected="false" 的 Tab 仍能克隆干净模板并阻止 pointerdown 冒泡', async () => {
  history.replaceState(null, '', '/alice');
  document.body.innerHTML = `
    <main>
      <h1>Alice Real Name</h1>
      <div role="tablist" id="xweb-tabs">
        <button type="button" role="tab" data-active="" aria-haspopup="menu" aria-controls="posts-menu">
          <span aria-hidden="true" class="invisible">帖子</span>
          <span>帖子</span>
          <span data-tab-underline=""></span>
        </button>
        <button type="button" role="tab" data-selected="false" data-popup-open="">
          <span aria-hidden="true" class="invisible">回复</span>
          <span>回复</span>
          <span data-tab-underline=""></span>
        </button>
      </div>
    </main>`;
  const send = vi.fn(async () => ({ remote: null, myVote: null, mine: null }));
  (globalThis as unknown as { browser: unknown }).browser = {
    runtime: { onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    storage: {
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      local: { get: vi.fn(async () => ({})) },
    },
  };
  const ai = createAiCheck({
    getLanguage: () => 'zh',
    getSelfHandle: () => 'me',
    send,
  });
  ai.start();

  const tab = document.querySelector<HTMLElement>('[data-fs-ai-tab="alice"]')!;
  expect(tab).not.toBeNull();
  expect(tab.hasAttribute('aria-haspopup')).toBe(false);
  expect(tab.hasAttribute('data-selected')).toBe(false);
  expect(tab.hasAttribute('data-popup-open')).toBe(false);

  let tablistSawPointerDown = false;
  document.getElementById('xweb-tabs')!.addEventListener('pointerdown', () => {
    tablistSawPointerDown = true;
  });
  tab.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
  expect(tablistSawPointerDown).toBe(false);
  ai.stop();
});
