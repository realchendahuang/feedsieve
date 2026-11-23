// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REDESIGN_TWEET_HTML } from '../../../../../fixtures/x/timeline/redesign';
import type { RuntimeCommunity } from '../community/community-store';
import { recordDetection } from '../detection/detection-log';
import { PageScanController, SCAN_DEBOUNCE_MS } from '../detection/page-scan-controller';
import { HIDDEN_TWEET_CELL_ATTRIBUTE, hideCellsSoon } from '../platform/remove-tweets';
import { bumpStat } from '../stats/local-stats';
import { createBadges } from './badges';
import { createManualActions } from './manual-actions';
import { createContentState, MARK_ATTRIBUTE } from './page-state';
import { createScan } from './scan';

vi.mock('../detection/detection-log', () => ({ recordDetection: vi.fn(async () => {}) }));
vi.mock('../stats/local-stats', () => ({ bumpStat: vi.fn(async () => {}) }));
vi.mock('../stats/daily-stats', () => ({ bumpDaily: vi.fn(async () => {}) }));

function community(handles: string[] = []): RuntimeCommunity {
  return {
    index: { version: 'test', size: 0, lookup: () => null },
    handleSet: new Set(handles),
    whitelistSet: new Set(),
    verifiedSet: new Set(),
    fingerprintSet: new Set(),
    domainSet: new Set(),
    campaignById: new Map(),
    campaignByFingerprint: new Map(),
    version: 'test',
    mutedRules: new Set(),
  } as unknown as RuntimeCommunity;
}

/** 按 X 的真实结构拼一条推文 + 外层时间线格子。 */
function tweet(options: { handle: string; postId: string; text: string }): {
  cell: HTMLElement;
  article: HTMLElement;
} {
  const cell = document.createElement('div');
  cell.setAttribute('data-testid', 'cellInnerDiv');
  const article = document.createElement('article');
  article.setAttribute('data-testid', 'tweet');
  article.innerHTML = [
    `<div data-testid="User-Name"><a href="/${options.handle}">${options.handle}</a>` +
      `<a href="/${options.handle}">@${options.handle}</a></div>`,
    `<div data-testid="tweetText">${options.text}</div>`,
    `<a href="/${options.handle}/status/${options.postId}">` +
      '<time datetime="2026-11-01T00:00:00.000Z">Nov 1</time></a>',
    '<div role="group"><button data-testid="like">1</button></div>',
  ].join('');
  cell.append(article);
  document.body.append(cell);
  return { cell, article };
}

function setup(options: { communityHandles?: string[] } = {}) {
  const state = createContentState();
  if (options.communityHandles) state.community = community(options.communityHandles);
  // 回调与 scan 互相引用：先建控制器，scan 建好后再回填
  const wired: { scan?: ReturnType<typeof createScan> } = {};
  const controller = new PageScanController({
    processOne: (article, context, pendingBadges) =>
      wired.scan?.scanOne(article, context, pendingBadges),
    flushBadges: (pendingBadges) => badges.flushPendingBadges(pendingBadges),
    noteHealth: () => undefined,
  });
  const fold = { shouldFoldBlockedTweets: () => true } as unknown as Parameters<
    typeof createManualActions
  >[0]['fold'];
  const manual = createManualActions({
    state,
    blockOne: vi.fn(async () => ({ ok: true as const })) as never,
    fold,
  });
  const badges = createBadges({ state, runBlockNow: manual.runBlockNow });
  const scan = createScan({ state, controller, fold, badges, manual });
  wired.scan = scan;
  return { state, controller, badges, manual, scan };
}

/** 走生产路径：标脏 → 去抖 → PageScanController 分片扫描。 */
async function scanOnce(controller: PageScanController, article: Element): Promise<void> {
  controller.markDirty(article);
  controller.schedule();
  await vi.advanceTimersByTimeAsync(SCAN_DEBOUNCE_MS);
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.replaceChildren();
  // notifyPageMarkedChanged 会延迟 100ms 发 runtime 消息（标记变化广播）
  vi.stubGlobal('browser', { runtime: { sendMessage: vi.fn(async () => undefined) } });
  vi.mocked(recordDetection).mockClear();
  vi.mocked(bumpStat).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('scanOne：X 重渲染后的装饰自愈', () => {
  it('fullRescan restores the manual action on the captured redesign without testids', async () => {
    const ctx = setup();
    document.body.innerHTML = REDESIGN_TWEET_HTML;
    const article = document.querySelector('article')!;
    ctx.controller.fullRescan();
    await vi.advanceTimersByTimeAsync(SCAN_DEBOUNCE_MS);
    expect(article.querySelectorAll('[data-fs-manual-action]')).toHaveLength(1);
    expect(article.querySelector('[role="group"] [data-fs-manual-action]')).not.toBeNull();
    ctx.controller.fullRescan();
    await vi.advanceTimersByTimeAsync(SCAN_DEBOUNCE_MS);
    expect(article.querySelectorAll('[data-fs-manual-action]')).toHaveLength(1);
    ctx.controller.dispose();
  });

  it('detects and marks a captured redesign post through the production scan path', async () => {
    const ctx = setup({ communityHandles: ['sample_user'] });
    document.body.innerHTML = REDESIGN_TWEET_HTML;
    const article = document.querySelector('article')!;
    ctx.controller.fullRescan();
    await vi.advanceTimersByTimeAsync(SCAN_DEBOUNCE_MS);
    expect(article.hasAttribute(MARK_ATTRIBUTE)).toBe(true);
    expect(article.querySelectorAll('.fs-badge')).toHaveLength(1);
    expect(vi.mocked(recordDetection)).toHaveBeenCalledTimes(1);
    ctx.controller.dispose();
  });

  it('徽章被 X 冲掉后，下一轮扫描把黄框徽章补回来（不重复计新命中）', async () => {
    const ctx = setup({ communityHandles: ['spam_bot'] });
    const { cell, article } = tweet({
      handle: 'spam_bot',
      postId: '111',
      text: 'free crypto now',
    });

    await scanOnce(ctx.controller, article);
    expect(cell.hasAttribute(MARK_ATTRIBUTE)).toBe(true);
    const badges = cell.querySelectorAll('.fs-badge');
    expect(badges).toHaveLength(1);
    expect(vi.mocked(recordDetection)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(bumpStat)).toHaveBeenCalledTimes(1);

    // X 重渲染：把我们插的徽章冲掉，cell / article 节点本身还在
    badges[0]!.remove();
    expect(cell.querySelector('.fs-badge')).toBeNull();

    await scanOnce(ctx.controller, article);
    expect(cell.querySelectorAll('.fs-badge')).toHaveLength(1);
    // 重建不是新命中：检测日志与统计都不重复
    expect(vi.mocked(recordDetection)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(bumpStat)).toHaveBeenCalledTimes(1);
  });

  it('动作栏被 X 重渲染后，下一轮扫描把手动拉黑按钮补回来', async () => {
    const ctx = setup();
    const { article } = tweet({ handle: 'normal_user', postId: '333', text: 'hello there' });

    await scanOnce(ctx.controller, article);
    expect(article.querySelectorAll('[data-fs-manual-action]')).toHaveLength(1);

    // X 重渲染动作栏：整排原生按钮换新，我们插进去的格子一起没了
    article.querySelector('[role="group"]')!.innerHTML = '<button data-testid="like">1</button>';
    expect(article.querySelector('[data-fs-manual-action]')).toBeNull();

    await scanOnce(ctx.controller, article);
    expect(article.querySelectorAll('[data-fs-manual-action]')).toHaveLength(1);
  });

  it('同作者的 cell 被复用给另一条推文时，旧黄框与理由徽章不会留在新推文下', async () => {
    const ctx = setup();
    // 关键词规则只命中第一条正文：同一作者的第二条推文是干净的
    ctx.state.keywordHeuristics = [
      {
        id: 'keyword:custom:test',
        check: (input: { text?: string }) =>
          input.text?.includes('free crypto') ? '自定义词命中' : null,
      },
    ];
    const { cell, article } = tweet({
      handle: 'spam_bot',
      postId: '111',
      text: 'free crypto now',
    });

    await scanOnce(ctx.controller, article);
    expect(cell.hasAttribute(MARK_ATTRIBUTE)).toBe(true);
    expect(cell.querySelectorAll('.fs-badge')).toHaveLength(1);

    // X 把同一个 cell / article 复用给同作者的新推文（新 postId、干净内容）
    article.innerHTML = [
      '<div data-testid="User-Name"><a href="/spam_bot">spam_bot</a></div>',
      '<div data-testid="tweetText">just saying hi</div>',
      '<a href="/spam_bot/status/222"><time datetime="2026-11-02T00:00:00.000Z">Nov 2</time></a>',
      '<div role="group"><button data-testid="like">1</button></div>',
    ].join('');
    await scanOnce(ctx.controller, article);

    expect(cell.hasAttribute(MARK_ATTRIBUTE)).toBe(false);
    expect(cell.querySelectorAll('.fs-badge')).toHaveLength(0);
  });

  it('新版无 cellInnerDiv 时点击黄框徽章或手动拉黑按钮不会冒泡触发外层 role=link 卡片跳转', async () => {
    const ctx = setup({ communityHandles: ['sample_user'] });
    document.body.innerHTML = `<div role="link" id="card">${REDESIGN_TWEET_HTML}</div>`;
    const card = document.querySelector<HTMLElement>('#card')!;
    const cardClicked = vi.fn();
    card.addEventListener('click', cardClicked);

    ctx.controller.fullRescan();
    await vi.advanceTimersByTimeAsync(SCAN_DEBOUNCE_MS);
    card.querySelector<HTMLButtonElement>('.fs-block-now')!.click();
    expect(cardClicked).not.toHaveBeenCalled();

    // 普通账号的手动拉黑入口点击同样不能冒泡到外层卡片
    document.body.innerHTML = `<div role="link" id="card2">${REDESIGN_TWEET_HTML.replaceAll('sample_user', 'clean_user')}</div>`;
    const card2 = document.querySelector<HTMLElement>('#card2')!;
    card2.addEventListener('click', cardClicked);
    ctx.controller.fullRescan();
    await vi.advanceTimersByTimeAsync(SCAN_DEBOUNCE_MS);
    card2.querySelector<HTMLButtonElement>('[data-fs-manual-action]')!.click();
    expect(cardClicked).not.toHaveBeenCalled();
    ctx.controller.dispose();
  });

  it('新版无 time 元素且含前置引用帖时，隐藏推文记录的是本帖 postId 而非引用帖 id', async () => {
    document.body.innerHTML = REDESIGN_TWEET_HTML;
    const article = document.querySelector('article')!;
    const quote = document.createElement('div');
    quote.setAttribute('role', 'link');
    quote.innerHTML = '<a href="/quoted/status/1800000000000000999">2h</a>';
    article.prepend(quote);

    hideCellsSoon([article], 0);
    await vi.advanceTimersByTimeAsync(10);
    expect(article.getAttribute(HIDDEN_TWEET_CELL_ATTRIBUTE)).toBe('1800000000000000001');
  });

  it('SW 批量查回完整社区条目后原地升级徽章与账本，且不重复计入统计', async () => {
    let resolvedEntry: unknown = null;
    const ctx = setup();
    ctx.state.community = {
      ...community(['spammer']),
      index: {
        version: 'test',
        size: 1,
        lookup: () => resolvedEntry as never,
      },
    };
    const requested: Array<{ handle?: string; fingerprint?: string }> = [];
    ctx.state.requestCommunityEnrichment = (hit) => requested.push(hit);

    const { cell, article } = tweet({
      handle: 'spammer',
      postId: '3001',
      text: 'normal text',
    });

    await scanOnce(ctx.controller, article);
    expect(requested).toEqual([{ handle: 'spammer' }]);
    expect(cell.querySelector('.fs-reason')?.textContent).toBe('名单命中');
    expect(ctx.state.pageMarked.get('spammer')?.category).toBe('other');
    expect(recordDetection).toHaveBeenCalledTimes(1);
    expect(bumpStat).toHaveBeenCalledTimes(1);

    resolvedEntry = {
      handle: 'spammer',
      x_user_id: null,
      category: 'copy_paste',
      sources: ['community'],
      community_score: 0.9,
      report_count: 6,
      rescue_count: 0,
      net_votes: 6,
      first_seen_at: '2026-11-01T00:00:00.000Z',
      updated_at: '2026-11-02T00:00:00.000Z',
      evidence_post_ids: [],
    };
    ctx.scan.rebuildForEnrichment(new Set(['spammer']));
    await vi.advanceTimersByTimeAsync(SCAN_DEBOUNCE_MS);

    expect(cell.querySelector('.fs-reason')?.textContent).toContain('6');
    expect(ctx.state.pageMarked.get('spammer')?.category).toBe('copy_paste');
    expect(recordDetection).toHaveBeenCalledTimes(1);
    expect(bumpStat).toHaveBeenCalledTimes(1);
  });

  it('已关注与个人白名单账号的推文右下角不显示手动拉黑按钮，且加入保护后会摘掉旧按钮', async () => {
    const ctx = setup();
    ctx.state.followingCache.add('followed_friend');
    ctx.state.allowCache.add('allowed_friend');

    const followed = tweet({ handle: 'followed_friend', postId: '401', text: 'hi from friend' });
    const allowed = tweet({ handle: 'allowed_friend', postId: '402', text: 'hi from allowlist' });
    const stranger = tweet({ handle: 'stranger_user', postId: '403', text: 'hi from stranger' });

    await scanOnce(ctx.controller, followed.article);
    await scanOnce(ctx.controller, allowed.article);
    await scanOnce(ctx.controller, stranger.article);

    expect(followed.article.querySelector('[data-fs-manual-action]')).toBeNull();
    expect(allowed.article.querySelector('[data-fs-manual-action]')).toBeNull();
    expect(stranger.article.querySelector('[data-fs-manual-action]')).not.toBeNull();

    // 陌生人随后加入个人白名单并重扫：已挂上去的手动拉黑按钮会被立刻摘掉
    ctx.state.allowCache.add('stranger_user');
    ctx.controller.dropSnapshot(stranger.article);
    await scanOnce(ctx.controller, stranger.article);
    expect(stranger.article.querySelector('[data-fs-manual-action]')).toBeNull();
  });
});
