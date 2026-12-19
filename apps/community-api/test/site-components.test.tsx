/**
 * 公示页组件级 SSR 内容测试（替代旧 site-pages.test.ts 的模板壳断言）:
 * TanStack Start 的整页 SSR 依赖虚拟模块，无法在 vitest 里跑；
 * 但每条公示路由拆成「loader 数据 → 展示组件」， Metal 用 react-dom/server
 * 对组件 renderToString 断言口径：tab id、榜单结构、申请表单、词库胶囊。
 */

import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { HotBoards } from '../src/hot';
import { getPacksCatalog } from '../src/packs-catalog';
import type { ProfileLeaderboard } from '../src/profile-leaderboard';
import { sliceBlacklistPage, type RosterPayload } from '../src/roster';
import { AccountAvatar } from '../src/site/components/AccountAvatar';
import { InstallButtons, StoreLinks } from '../src/site/components/InstallButtons';
import { HelpIcon } from '../src/site/components/SiteHeader';
import {
  ToneEmptyGlyph,
  ToneEmptyState,
  type ToneEmptyVariant,
} from '../src/site/components/ui/empty-state';
import { handlesToClipboard } from '../src/site/pages/AiSquarePage';
import {
  CreatorsPage,
  filterAndSortCreators,
  matchesCreatorLang,
} from '../src/site/pages/CreatorsPage';
import { HotPage, filterHotPosts, matchesHotLang } from '../src/site/pages/HotPage';
import {
  ERROR_TEXT,
  extractHandleInput,
  sanitizeOtpCode,
  validateApplyForm,
} from '../src/site/pages/lists/ApplyPage';
import { BlacklistPanel } from '../src/site/pages/lists/BlacklistPanel';
import { KeywordsPanel, parseContributePhrases } from '../src/site/pages/lists/KeywordsPanel';
import { RescuePanel } from '../src/site/pages/lists/RescuePanel';
import { WhitelistPanel } from '../src/site/pages/lists/WhitelistPanel';
import { PacksPage, filterCatalogPacks } from '../src/site/pages/PacksPage';

function rosterSample(): RosterPayload {
  return {
    snapshot_version: '2026.09.12.1',
    generated_at: '2026-09-12T03:00:00.000Z',
    signed: true,
    policy: {} as RosterPayload['policy'],
    blacklist: {
      count: 1,
      entries: [
        {
          handle: 'spam_bot_1',
          category: 'bot_spam',
          sources: ['maintainer', 'community'],
          net_votes: 7,
          report_count: 9,
          rescue_count: 2,
          maintainer_note: '批量广告话术',
          first_seen_at: '2026-09-01T00:00:00.000Z',
          updated_at: '2026-09-11T00:00:00.000Z',
          aliases: ['old_name'],
          evidence_post_ids: ['123456789'],
          domains: ['spam.example'],
        },
      ],
    },
    whitelist: {
      maintained: [{ handle: 'kosx_note', note: '真实简介', added_at: '2026-09-10T00:00:00.000Z' }],
      verified: [
        {
          handle: 'rescued_ok',
          net_votes: 1,
          rescue_count: 3,
          report_count: 2,
          updated_at: '2026-09-11T00:00:00.000Z',
        },
      ],
    },
  };
}

// react-router Link 需要 RouterProvider；panels 不用 Link（纯 a），可直接渲染。
// ListsTabs/HandleLink 才是 router 依赖件，均不在 panels 内。

describe('黑名单面板', () => {
  it('行结构：账号/分类/来源/净票/更新 一应俱全', () => {
    const html = renderToString(<BlacklistPanel entries={rosterSample().blacklist.entries} />);
    expect(html).toContain('x.com/spam_bot_1');
    expect(html).toContain('机器人');
    expect(html).toContain('维护者');
    expect(html).toContain('7');
  });

  it('sliceBlacklistPage 按净票降序分页并支持 handle 子串过滤', () => {
    const base = rosterSample();
    base.blacklist.entries = [
      { ...base.blacklist.entries[0]!, handle: 'low_bot', net_votes: 3 },
      { ...base.blacklist.entries[0]!, handle: 'top_spam', net_votes: 12 },
      { ...base.blacklist.entries[0]!, handle: 'mid_spam', net_votes: 6 },
    ];
    base.blacklist.count = 3;

    const p0 = sliceBlacklistPage(base, { page: 0, pageSize: 2 });
    expect(p0.total_count).toBe(3);
    expect(p0.filtered_count).toBe(3);
    expect(p0.entries.map((e) => e.handle)).toEqual(['top_spam', 'mid_spam']);

    const p1 = sliceBlacklistPage(base, { page: 1, pageSize: 2 });
    expect(p1.entries.map((e) => e.handle)).toEqual(['low_bot']);

    const searched = sliceBlacklistPage(base, { query: '@SPAM', pageSize: 10 });
    expect(searched.filtered_count).toBe(2);
    expect(searched.entries.map((e) => e.handle)).toEqual(['top_spam', 'mid_spam']);
  });

  it('sliceBlacklistPage 支持按拉黑票与更新时间正倒序排序', () => {
    const base = rosterSample();
    base.blacklist.entries = [
      {
        ...base.blacklist.entries[0]!,
        handle: 'a_bot',
        net_votes: 5,
        report_count: 20,
        updated_at: '2026-09-09T00:00:00.000Z',
      },
      {
        ...base.blacklist.entries[0]!,
        handle: 'b_bot',
        net_votes: 10,
        report_count: 11,
        updated_at: '2026-09-12T00:00:00.000Z',
      },
      {
        ...base.blacklist.entries[0]!,
        handle: 'c_bot',
        net_votes: 3,
        report_count: 15,
        updated_at: '2026-09-10T00:00:00.000Z',
      },
    ];
    base.blacklist.count = 3;

    expect(
      sliceBlacklistPage(base, { sort: 'report_count', dir: 'desc' }).entries.map((e) => e.handle),
    ).toEqual(['a_bot', 'c_bot', 'b_bot']);
    expect(
      sliceBlacklistPage(base, { sort: 'updated_at', dir: 'asc' }).entries.map((e) => e.handle),
    ).toEqual(['a_bot', 'c_bot', 'b_bot']);
  });

  it('表头支持 aria-sort 且空搜索态携带搜索词', () => {
    const html = renderToString(
      <BlacklistPanel entries={rosterSample().blacklist.entries} initialQuery="not_exist_handle" />,
    );
    expect(html).toContain('aria-sort="descending"');
    expect(html).toContain('没有匹配「not_exist_handle」的账号');
  });
});

describe('白名单面板', () => {
  it('推荐白名单表：账号/宣言/入册日期', () => {
    const data = rosterSample().whitelist;
    const html = renderToString(<WhitelistPanel maintained={data.maintained} />);
    expect(html).toContain('x.com/kosx_note');
    expect(html).toContain('真实简介');
    expect(html).not.toContain('x.com/rescued_ok');
  });
});

describe('抢救面板', () => {
  it('社区抢救表：抢救/拉黑/净票列', () => {
    const data = rosterSample().whitelist;
    const html = renderToString(<RescuePanel verified={data.verified} />);
    expect(html).toContain('x.com/rescued_ok');
    expect(html).toContain('净票');
    expect(html).not.toContain('x.com/kosx_note');
  });

  it('已迁入推荐白名单的条目打「已入册」标', () => {
    const data = rosterSample().whitelist;
    data.verified.unshift({
      handle: 'kosx_note',
      net_votes: 2,
      rescue_count: 2,
      report_count: 0,
      updated_at: '2026-09-11T00:00:00.000Z',
    });
    const html = renderToString(
      <RescuePanel
        verified={data.verified}
        whitelistHandles={new Set(data.maintained.map((entry) => entry.handle))}
      />,
    );
    expect(html).toContain('已入册');
    expect(html).toContain('/lists/whitelist?q=kosx_note');
  });
});

describe('词库面板', () => {
  it('展示词库版本与规则胶囊与贡献表单', () => {
    const html = renderToString(
      <KeywordsPanel
        data={{
          pack_version: '2026.09.10.1',
          signed: true,
          total_rules: 2,
          packs: [{ id: 'adult_gray', name: { zh: '黄推' }, rules: [{ phrase: '加微信' }] }],
        }}
      />,
    );
    expect(html).toContain('2026.09.10.1');
    expect(html).toContain('加微信');
    expect(html).toContain('想加入词库的词');
    expect(html).toContain('复制词包');
  });

  it('搜索时高亮命中词条子串', () => {
    const html = renderToString(
      <KeywordsPanel
        initialQuery="微信"
        data={{
          pack_version: '2026.09.10.1',
          signed: true,
          total_rules: 1,
          packs: [{ id: 'adult_gray', name: { zh: '黄推' }, rules: [{ phrase: '加微信联系' }] }],
        }}
      />,
    );
    expect(html).toContain('<mark');
    expect(html).toContain('微信');
  });

  it('parseContributePhrases 拆词、去重并识别超长词条', () => {
    const longWord = 'a'.repeat(81);
    const parsed = parseContributePhrases(` 加微信, 加微信，私信我\n${longWord} `);
    expect(parsed.phrases).toEqual(['加微信', '私信我', longWord]);
    expect(parsed.duplicateCount).toBe(1);
    expect(parsed.tooLong).toEqual([longWord]);
  });
});

describe('文案与错误码', () => {
  it('错误码表覆盖前后端全部申请与词库错误码', () => {
    expect(ERROR_TEXT.batch_too_large).toBe('一次最多提交 10 条');
    expect(ERROR_TEXT.application_pending).toBe('该账号已有申请在处理中');
    expect(ERROR_TEXT.invalid_code).toBe('请输入 6 位数字验证码');
    expect(ERROR_TEXT.invalid_kind).toBe('申请类型不合法');
  });
});

describe('申请与申诉表单校验工具', () => {
  it('extractHandleInput 支持 @handle 与 x.com/twitter.com 链接自动提取', () => {
    expect(extractHandleInput(' @Alice_01 ')).toBe('Alice_01');
    expect(extractHandleInput('https://x.com/Bob_Dev?s=20')).toBe('Bob_Dev');
    expect(extractHandleInput('https://twitter.com/carol_x/status/123456')).toBe('carol_x');
    expect(extractHandleInput('x.com/dave99/')).toBe('dave99');
  });

  it('sanitizeOtpCode 清理空白与非数字并保留 6 位', () => {
    expect(sanitizeOtpCode(' 123 456 ')).toBe('123456');
    expect(sanitizeOtpCode('验证码：987654321')).toBe('987654');
  });

  it('validateApplyForm 拦截非法 handle、邮箱与纯空白陈述', () => {
    const bad = validateApplyForm({
      handle: 'bad-handle!',
      email: 'not-an-email',
      statement: '        ',
    });
    expect(bad.handle).toBe(ERROR_TEXT.invalid_handle);
    expect(bad.email).toBe(ERROR_TEXT.invalid_email);
    expect(bad.statement).toBe(ERROR_TEXT.invalid_statement);

    const ok = validateApplyForm({
      handle: 'https://x.com/real_user',
      email: 'user@example.com',
      statement: '长期分享开源工具与技术教程，申请进入推荐白名单。',
    });
    expect(ok).toEqual({});
  });
});

describe('通用组件 · 头像与帮助浮层', () => {
  it('AccountAvatar 升级高清后缀并在缺图时降级为首字母', () => {
    const withImg = renderToString(
      <AccountAvatar
        url="https://pbs.twimg.com/profile_images/1/demo_normal.jpg"
        name="Alice"
        hdSize="400x400"
      />,
    );
    expect(withImg).toContain('_400x400.jpg');

    const fallback = renderToString(<AccountAvatar url={null} name="_alice" />);
    expect(fallback).toContain('>A<');
  });

  it('HelpIcon 绑定 aria-describedby 且不阻断内部链接点击', () => {
    const html = renderToString(
      <HelpIcon ariaLabel="测试说明">
        <a href="https://example.com">免责声明</a>
      </HelpIcon>,
    );
    expect(html).toContain('aria-describedby=');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('免责声明');
    const tooltipHtml = html.slice(html.indexOf('role="tooltip"'));
    expect(tooltipHtml).not.toContain('pointer-events-none');
  });
});

/** 广场页「复制全部」的剪贴板口径：每行一个 @handle，顺序即当前列表顺序 */
describe('AI 号广场页 · 复制全部 handle', () => {
  it('每行一个 @handle', () => {
    expect(handlesToClipboard(['ai_one', 'ai_two', 'maybe_three'])).toBe(
      '@ai_one\n@ai_two\n@maybe_three',
    );
  });

  it('空列表复制为空串（页面按钮此时禁用）', () => {
    expect(handlesToClipboard([])).toBe('');
  });
});

/** 安装入口必须双商店并列：页面只给 Chrome 一个按钮时，Firefox 用户只能自己去 AMO 搜 */
describe('安装入口 · Chrome 与 Firefox 并列', () => {
  it('InstallButtons 同时给出两个商店的链接', () => {
    const html = renderToString(<InstallButtons />);
    expect(html).toContain('chromewebstore.google.com');
    expect(html).toContain('addons.mozilla.org/zh-CN/firefox/addon/feedsieve-fuluwa');
    expect(html).toContain('Chrome 商店一键安装');
    expect(html).toContain('Firefox 商店一键安装');
  });

  it('InstallButtons 允许按语境改文案，两个链接仍然都在', () => {
    const html = renderToString(
      <InstallButtons
        size="sm"
        chromeLabel="装福滤娃，参与投票"
        firefoxLabel="装福滤娃（Firefox 版）"
      />,
    );
    expect(html).toContain('装福滤娃，参与投票');
    expect(html).toContain('装福滤娃（Firefox 版）');
    expect(html).toContain('chromewebstore.google.com');
    expect(html).toContain('addons.mozilla.org');
  });

  it('StoreLinks 行内小入口同样双商店', () => {
    const html = renderToString(<StoreLinks label="装福滤娃自动折叠" />);
    expect(html).toContain('装福滤娃自动折叠');
    expect(html).toContain('chromewebstore.google.com');
    expect(html).toContain('addons.mozilla.org');
  });
});

describe('1.5px 光学线稿 SVG 空态体系与下一步衔接', () => {
  it('ToneEmptyGlyph 覆盖 7 种场景且保持 44px 1.5px 几何线宽', () => {
    const variants: ToneEmptyVariant[] = [
      'inbox',
      'search',
      'list',
      'shield',
      'ai',
      'error',
      'not-found',
    ];
    for (const variant of variants) {
      const html = renderToString(<ToneEmptyGlyph variant={variant} />);
      expect(html).toContain(`data-empty-glyph="${variant}"`);
      expect(html).toContain('viewBox="0 0 44 44"');
      expect(html).toContain('stroke-width="1.5"');
    }
  });

  it('ToneEmptyState 渲染几何线稿 SVG 与主次衔接动作', () => {
    const html = renderToString(
      <ToneEmptyState
        variant="shield"
        title="暂无记录"
        description="可先查看其他名单"
        action={<a href="/lists/apply">前往申请</a>}
        secondaryAction={<a href="/lists/whitelist">查看白名单</a>}
      />,
    );
    expect(html).toContain('data-empty-variant="shield"');
    expect(html).toContain('data-empty-glyph="shield"');
    expect(html).toContain('前往申请');
    expect(html).toContain('查看白名单');
  });

  it('黑名单 / 白名单 / 抢救 / 词库空态均包含线稿 SVG 与下一步动作', () => {
    const blEmpty = renderToString(<BlacklistPanel entries={[]} />);
    expect(blEmpty).toContain('data-empty-glyph="shield"');
    expect(blEmpty).toContain('/lists/whitelist');
    expect(blEmpty).toContain('/lists/keywords');

    const blSearchEmpty = renderToString(
      <BlacklistPanel entries={rosterSample().blacklist.entries} initialQuery="ghost_user" />,
    );
    expect(blSearchEmpty).toContain('data-empty-glyph="search"');
    expect(blSearchEmpty).toContain('清空搜索');
    expect(blSearchEmpty).toContain('/lists/apply?kind=appeal&amp;handle=ghost_user');

    const wlEmpty = renderToString(<WhitelistPanel maintained={[]} />);
    expect(wlEmpty).toContain('data-empty-glyph="shield"');
    expect(wlEmpty).toContain('/lists/apply?kind=whitelist');

    const rescueEmpty = renderToString(<RescuePanel verified={[]} />);
    expect(rescueEmpty).toContain('data-empty-glyph="shield"');
    expect(rescueEmpty).toContain('/lists/apply?kind=appeal');

    const kwSearchEmpty = renderToString(
      <KeywordsPanel
        initialQuery="不存在的新词"
        data={{
          pack_version: '2026.09.10.1',
          signed: true,
          total_rules: 1,
          packs: [{ id: 'adult_gray', name: { zh: '黄推' }, rules: [{ phrase: '加微信' }] }],
        }}
      />,
    );
    expect(kwSearchEmpty).toContain('data-empty-glyph="search"');
    expect(kwSearchEmpty).toContain('清空搜索');
    expect(kwSearchEmpty).toContain('填入贡献框');
  });
});

function hotBoardsSample(): HotBoards {
  const generatedAt = Date.UTC(2026, 11, 18, 12, 0, 0);
  return {
    generated_at: generatedAt,
    window_hours: 2,
    min_reporters: 2,
    posts: [
      {
        postId: '190001',
        handle: 'alice_dev',
        displayName: 'Alice Dev',
        followers: 18_500,
        createdAt: generatedAt - 2 * 3600_000,
        snippet: '开源工具复盘：本地优先架构如何把渲染耗时压到 10ms 以内',
        lang: 'zh-cn',
        views: 84_000,
        likes: 1_240,
        retweets: 210,
        replies: 68,
        bookmarks: 950,
        velocity: 24_000,
        breakout: 4.5,
        heat: 92,
        rank: 1,
        listedAt: generatedAt - 3600_000,
        rankDelta: 3,
      },
      {
        postId: '190002',
        handle: 'bob_eng',
        displayName: 'Bob Eng',
        followers: 42_000,
        createdAt: generatedAt - 3 * 3600_000,
        snippet: 'Deep dive into Cloudflare Hyperdrive connection pooling latency',
        lang: 'en',
        views: 61_000,
        likes: 820,
        retweets: 140,
        replies: 45,
        bookmarks: 610,
        velocity: 9_600,
        breakout: 1.45,
        heat: 78,
        rank: 2,
        listedAt: generatedAt - 1800_000,
        rankDelta: null,
      },
    ],
    day: [
      {
        postId: '190099',
        handle: 'carol_day',
        displayName: 'Carol Day',
        followers: 50_000,
        createdAt: generatedAt - 10 * 3600_000,
        snippet: '24 小时热门技术长文汇总',
        lang: 'zh',
        views: 320_000,
        likes: 4_500,
        retweets: 800,
        replies: 190,
        bookmarks: 2_300,
        velocity: 3_200,
        breakout: 6.4,
        heat: 85,
        rank: 1,
        listedAt: generatedAt - 6 * 3600_000,
        rankDelta: 0,
      },
    ],
  };
}

function creatorsSample(): ProfileLeaderboard {
  const generatedAt = Date.UTC(2026, 11, 18, 12, 0, 0);
  return {
    generated_at: generatedAt,
    window_days: 30,
    min_sample: 10,
    creators: [
      {
        handle: 'builder_zh',
        displayName: '中文独立开发者',
        followers: 24_000,
        lang: 'zh',
        sample: 28,
        medianViews: 42_000,
        medianLikes: 560,
        outlierRate: 0.18,
        breakout: 1.75,
        saveRate: 0.032,
        lastPostAt: generatedAt - 6 * 3600_000,
      },
      {
        handle: 'viral_en',
        displayName: 'Viral Writer',
        followers: 12_000,
        lang: 'en',
        sample: 16,
        medianViews: 26_000,
        medianLikes: 310,
        outlierRate: 0.3125,
        breakout: 2.17,
        saveRate: null,
        lastPostAt: generatedAt - 2 * 86_400_000,
      },
      {
        handle: 'steady_ja',
        displayName: 'Steady Creator',
        followers: 80_000,
        lang: 'ja',
        sample: 20,
        medianViews: 65_000,
        medianLikes: 900,
        outlierRate: 0.05,
        breakout: null,
        saveRate: 0.015,
        lastPostAt: generatedAt - 86_400_000,
      },
    ],
  };
}

describe('X 热榜页（/hot）', () => {
  it('matchesHotLang 与 filterHotPosts 正确按全部/中文/英文筛选', () => {
    expect(matchesHotLang('zh-cn', 'zh')).toBe(true);
    expect(matchesHotLang('zh', 'zh')).toBe(true);
    expect(matchesHotLang('en-US', 'en')).toBe(true);
    expect(matchesHotLang('ja', 'zh')).toBe(false);
    expect(matchesHotLang(undefined, 'en')).toBe(false);
    expect(matchesHotLang(undefined, 'all')).toBe(true);

    const posts = hotBoardsSample().posts;
    expect(filterHotPosts(posts, 'all').map((p) => p.postId)).toEqual(['190001', '190002']);
    expect(filterHotPosts(posts, 'zh').map((p) => p.postId)).toEqual(['190001']);
    expect(filterHotPosts(posts, 'en').map((p) => p.postId)).toEqual(['190002']);
  });

  it('渲染实时飙升榜：流速、破圈倍数、互动指标、X 原帖链接与匿名聚合标注', () => {
    const html = renderToString(<HotPage data={hotBoardsSample()} />);
    expect(html).toContain('X 热榜');
    expect(html).toContain('实时飙升');
    expect(html).toContain('24h 热帖');
    expect(html).toContain('+2.4万/h');
    expect(html).toContain('4.5× 破圈');
    expect(html).toContain('8.4万');
    expect(html).toContain('https://x.com/alice_dev/status/190001');
    expect(html).toContain('匿名聚合公开指标');
    expect(html).toContain('chromewebstore.google.com');
  });

  it('支持切换 24h 热帖与语言筛选', () => {
    const dayHtml = renderToString(<HotPage data={hotBoardsSample()} initialTab="day" />);
    expect(dayHtml).toContain('https://x.com/carol_day/status/190099');
    expect(dayHtml).not.toContain('https://x.com/alice_dev/status/190001');

    const enHtml = renderToString(
      <HotPage data={hotBoardsSample()} initialTab="rising" initialLang="en" />,
    );
    expect(enHtml).toContain('https://x.com/bob_eng/status/190002');
    expect(enHtml).not.toContain('https://x.com/alice_dev/status/190001');
  });

  it('加载失败、空榜单与语言筛空均有克制空态与衔接入口', () => {
    const errHtml = renderToString(<HotPage data={null} />);
    expect(errHtml).toContain('data-empty-glyph="error"');
    expect(errHtml).toContain('热榜数据加载失败');
    expect(errHtml).toContain('重新加载');

    const emptyHtml = renderToString(
      <HotPage
        data={{
          generated_at: Date.UTC(2026, 11, 18, 12, 0, 0),
          window_hours: 2,
          min_reporters: 1,
          posts: [],
          day: [],
        }}
      />,
    );
    expect(emptyHtml).toContain('data-empty-glyph="list"');
    expect(emptyHtml).toContain('chromewebstore.google.com');
    expect(emptyHtml).toContain('addons.mozilla.org');

    const langEmptyHtml = renderToString(
      <HotPage data={hotBoardsSample()} initialTab="day" initialLang="en" />,
    );
    expect(langEmptyHtml).toContain('data-empty-glyph="search"');
    expect(langEmptyHtml).toContain('查看全部语言');
  });
});

describe('创作者发现页（/creators）', () => {
  it('matchesCreatorLang 与 filterAndSortCreators 按维度降序且 null 指标置底', () => {
    expect(matchesCreatorLang('zh', 'zh')).toBe(true);
    expect(matchesCreatorLang('en-GB', 'en')).toBe(true);
    expect(matchesCreatorLang('ja', 'en')).toBe(false);

    const list = creatorsSample().creators;
    expect(
      filterAndSortCreators(list, { sort: 'medianViews', lang: 'all', query: '' }).map(
        (c) => c.handle,
      ),
    ).toEqual(['steady_ja', 'builder_zh', 'viral_en']);

    expect(
      filterAndSortCreators(list, { sort: 'breakout', lang: 'all', query: '' }).map(
        (c) => c.handle,
      ),
    ).toEqual(['viral_en', 'builder_zh', 'steady_ja']);

    expect(
      filterAndSortCreators(list, { sort: 'outlierRate', lang: 'all', query: '' }).map(
        (c) => c.handle,
      ),
    ).toEqual(['viral_en', 'builder_zh', 'steady_ja']);

    expect(
      filterAndSortCreators(list, { sort: 'saveRate', lang: 'all', query: '' }).map(
        (c) => c.handle,
      ),
    ).toEqual(['builder_zh', 'steady_ja', 'viral_en']);

    expect(
      filterAndSortCreators(list, { sort: 'medianViews', lang: 'zh', query: '@BUILDER' }).map(
        (c) => c.handle,
      ),
    ).toEqual(['builder_zh']);
  });

  it('渲染创作者数据卡片、X 主页链接与「不卖推荐、不做担保」底部声明及申请入口', () => {
    const html = renderToString(<CreatorsPage data={creatorsSample()} />);
    expect(html).toContain('创作者发现');
    expect(html).toContain('中位浏览');
    expect(html).toContain('3× 爆款率');
    expect(html).toContain('高收藏率');
    expect(html).toContain('https://x.com/builder_zh');
    expect(html).toContain('4.2万');
    expect(html).toContain('18.0%');
    expect(html).toContain('3.20%');
    expect(html).toContain('纯公开数据算法自动汇总，不卖推荐、不做担保。');
    expect(html).toContain('href="/lists/apply"');
  });

  it('加载失败、空榜单与搜索无结果均展示对应空态', () => {
    const errHtml = renderToString(<CreatorsPage data={null} />);
    expect(errHtml).toContain('data-empty-glyph="error"');
    expect(errHtml).toContain('创作者数据加载失败');

    const emptyHtml = renderToString(
      <CreatorsPage
        data={{
          generated_at: Date.UTC(2026, 11, 18, 12, 0, 0),
          window_days: 30,
          min_sample: 10,
          creators: [],
        }}
      />,
    );
    expect(emptyHtml).toContain('data-empty-glyph="list"');
    expect(emptyHtml).toContain('chromewebstore.google.com');

    const noMatchHtml = renderToString(
      <CreatorsPage data={creatorsSample()} initialQuery="nonexistent_creator" />,
    );
    expect(noMatchHtml).toContain('data-empty-glyph="search"');
    expect(noMatchHtml).toContain('清除筛选');
  });
});

describe('社区规则包与关注清单页（/packs）', () => {
  it('filterCatalogPacks 支持按过滤规则包 / Starter Pack 分类切换与关键词检索', () => {
    const catalog = getPacksCatalog();
    expect(catalog.packs.length).toBeGreaterThanOrEqual(3);

    const filtersOnly = filterCatalogPacks(catalog.packs, { tab: 'filter', query: '' });
    expect(filtersOnly.length).toBeGreaterThanOrEqual(2);
    expect(filtersOnly.every((p) => p.meta.kind === 'filter')).toBe(true);

    const startersOnly = filterCatalogPacks(catalog.packs, { tab: 'starter', query: '' });
    expect(startersOnly.length).toBeGreaterThanOrEqual(1);
    expect(startersOnly.every((p) => p.meta.kind === 'starter')).toBe(true);

    const byHandle = filterCatalogPacks(catalog.packs, { tab: 'all', query: '@ai_xiaomu' });
    expect(byHandle.map((p) => p.meta.id)).toContain('ai_indie_builders_zh');

    const byRule = filterCatalogPacks(catalog.packs, { tab: 'filter', query: '仿冒官方客服' });
    expect(byRule.map((p) => p.meta.id)).toContain('zh_traffic_impersonation_shield');
  });

  it('SSR 完整渲染过滤规则包、Starter Pack 公益声明、订阅地址与提交 PR 指引', () => {
    const catalog = getPacksCatalog();
    const html = renderToString(<PacksPage data={catalog} />);
    expect(html).toContain('社区规则包');
    expect(html).toContain('过滤规则包');
    expect(html).toContain('关注清单 Starter Pack');
    expect(html).toContain('中文引流与仿冒号过滤增强包');
    expect(html).toContain('评论区复读与签到水贴折叠包');
    expect(html).toContain('中文 AI 与独立开发者入门清单');
    expect(html).toContain('免费公益策展、不卖推荐');
    expect(html).toContain('复制订阅地址');
    expect(html).toContain('https://feedsieve.win/v1/packs/zh_traffic_impersonation_shield.json');
    expect(html).toContain('https://feedsieve.win/v1/packs/ai_indie_builders_zh.json');
    expect(html).toContain('提交 PR 维护你的垂直包');
    expect(html).toContain(
      'https://github.com/realchendahuang/feedsieve/tree/main/community/packs',
    );
    expect(html).toContain('href="/lists/apply"');
  });

  it('支持初始分类过滤、加载失败空态与搜索无结果空态', () => {
    const catalog = getPacksCatalog();
    const starterOnlyHtml = renderToString(<PacksPage data={catalog} initialTab="starter" />);
    expect(starterOnlyHtml).toContain('data-pack-kind="starter"');
    expect(starterOnlyHtml).not.toContain('data-pack-kind="filter"');

    const errHtml = renderToString(<PacksPage data={null} />);
    expect(errHtml).toContain('data-empty-glyph="error"');
    expect(errHtml).toContain('规则包目录加载失败');

    const noMatchHtml = renderToString(
      <PacksPage data={catalog} initialQuery="definitely_not_a_real_pack_xyz" />,
    );
    expect(noMatchHtml).toContain('data-empty-glyph="search"');
    expect(noMatchHtml).toContain('清除筛选');
  });
});
