import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
/**
 * 2026-12 新版无 data-testid x-web 全链路端到端验收：真 Chromium + 真 MV3 构建产物（content + xhr-bridge + link-clean-bridge + lazy chunks + SW + popup）。
 *
 * 覆盖：
 * 1. 自毁式流式 SSR 内联 <script>（kind:"Result.Ok",value:"..." + document.currentScript.remove()）与新版 api.x.com/graphql（含裸 POST /graphql、counts / details.created_at_ms / media_entities2 / user_result_by_screen_name / UserRepliesTimeline / followingQuery）；
 * 2. 2026-12 真机推文卡（div[data-navigation-stop]、.x-middot-group 内头像 + data-post-avatar="true" 占位、data-engagement-action="generic" 浏览量、<button> 回复、<use href="#icon-verified-premium-color">、零互动省略 role="group"）+ 嵌套 data-slot="embedded-tweet-frame" > article 引用帖隔离 + 无 <time> Snowflake 时间还原；
 * 3. 首页/主页双 <span> <button role="tab">（首页「隐藏为你推荐」先切后藏；主页「AI 味」Tab 无双份文案、无 chevron SVG / aria-haspopup 残留）；
 * 4. 静心模式（generic 浏览量、span.font-semibold 粉丝数、吸顶帖数、流速/量级/人气行全隐，黄框与拉黑入口不受影响）+ 侧栏「你可能喜欢 / 今日新闻」精准隐藏且不误藏搜索框与常驻频道条；
 * 5. 分享菜单三链路（XDS <svg fill="none"> 图标重置为 fill="currentColor"、无 data-engagement-action="share" 兜底按钮、link-clean-bridge 单次清洗 ?s=&t= 后撤防、chunks/lazy-tweet-card.js 懒加载出浮条）与轻 CRM 自账号兜底 / chunks/lazy-note-editor.js / 首页备注胶囊；
 * 6. 详情页原生 <textarea aria-multiline="true"> 回复框（弹窗态 + 折叠占位展开内联态）与 /compose/articles/edit/* Lexical 长文编辑器基础挂载（chunks/lazy-article-editor.js）；
 * 7. 扩展弹窗（popup.html）全视图切换无报错。
 *
 * 运行：node scripts/smoke-redesign-e2e.mjs（需先 pnpm build:extension）
 */
import { chromium } from 'playwright';

const source = resolve('apps/extension/.output/chrome-mv3');
const manifest = JSON.parse(readFileSync(join(source, 'manifest.json'), 'utf8'));

// 1×1 透明 PNG：离线拦截 twimg 头像/配图，保证 lazy-tweet-card Canvas 渲染零网络报错
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const TWITTER_EPOCH = 1288834974657n;
const padTwo = (n) => String(n).padStart(2, '0');
function formatLocalTimeFromSnowflake(postId) {
  const ms = Number((BigInt(postId) >> 22n) + TWITTER_EPOCH);
  const d = new Date(ms);
  return `${d.getFullYear()}-${padTwo(d.getMonth() + 1)}-${padTwo(d.getDate())} ${padTwo(d.getHours())}:${padTwo(d.getMinutes())}`;
}

function escapeInlineJsonScript(obj) {
  return JSON.stringify(JSON.stringify(obj)).replaceAll('</', '<\\/');
}

function redesignCard2026({
  id,
  handle,
  name,
  postId,
  body,
  verified = true,
  promoted = false,
  ownPromoteBtn = false,
  zeroEngagement = false,
  shareFallback = false,
  likes = 3,
  views = '440',
  quoted = null,
}) {
  const badge = verified
    ? '<svg aria-hidden="true"><use href="#icon-verified-premium-color"></use></svg>'
    : '';
  const meta = promoted
    ? '<a id="ad-badge-promoted" href="/ad_brand">广告</a>'
    : `<span><a class="x-link" href="/${handle}/status/${postId}">2h</a></span>`;
  const promoteBtn = ownPromoteBtn
    ? '<button type="button" role="button" class="own-promote"><span>推广</span></button>'
    : '';
  const cellAnchor = promoted
    ? ''
    : `<a aria-hidden="true" href="/${handle}/status/${postId}"></a>`;
  const quotedHtml = quoted
    ? `
      <div role="link" data-slot="embedded-tweet-frame" data-navigation-stop="">
        <a aria-hidden="true" href="/${quoted.handle}/status/${quoted.postId}"></a>
        <article id="${quoted.id}" class="flex flex-col gap-1">
          <div class="x-middot-group max-w-full text-body font-normal text-secondary min-w-0">
            <div class="flex items-center gap-1 min-w-0">
              <a class="x-link" href="/${quoted.handle}"><div class="font-semibold">${quoted.name}</div></a>
              <span><a class="x-link" href="/${quoted.handle}"><span>@${quoted.handle}</span></a></span>
            </div>
            <span><a class="x-link" href="/${quoted.handle}/status/${quoted.postId}">5h</a></span>
          </div>
          <div class="max-w-full text-body font-normal text-primary whitespace-pre-wrap letterforms-chirp wrap-anywhere" dir="auto"><span>${quoted.body}</span></div>
        </article>
      </div>`
    : '';
  const groupAttrs = zeroEngagement
    ? 'class="flex items-center justify-between"'
    : `role="group" aria-label="${likes} 点赞、${views} 次观看" class="flex items-center justify-between"`;
  const shareAttrs = shareFallback
    ? 'type="button" data-slot="xds-menu-trigger" aria-label="分享"'
    : 'type="button" data-engagement-action="share" data-slot="xds-menu-trigger" aria-label="分享"';

  return `
    <div data-navigation-stop="" id="${id}" class="outer-card">
      ${cellAnchor}
      <article class="flex flex-col gap-1">
        <div class="flex gap-2">
          <div class="relative flex w-10 shrink-0 flex-col items-center self-stretch">
            <div data-post-avatar="true"><div class="size-10"></div></div>
          </div>
          <div class="flex min-w-0 flex-1 flex-col gap-3">
            <div class="flex flex-col gap-0.5">
              <div class="@container/post flex items-start justify-between gap-2">
                <div class="x-middot-group max-w-full text-body font-normal text-secondary min-w-0">
                  <div class="-ms-12 -mb-5 flex items-start gap-2" data-anchor-to-hovered-child="">
                    <div>
                      <a class="x-link" href="/${handle}">
                        <div class="x-avatar"><img alt="@${handle}" src="https://pbs.twimg.com/profile_images/206/${handle}_normal.jpg" /></div>
                      </a>
                    </div>
                    <div class="flex items-center gap-1 min-w-0">
                      <span class="max-w-full min-w-0 flex shrink-0 items-center gap-1">
                        <a class="x-link" href="/${handle}"><div class="font-semibold">${name}</div></a>
                        ${badge}
                      </span>
                      <span><a class="x-link" href="/${handle}"><span>@${handle}</span></a></span>
                    </div>
                  </div>
                  ${meta}
                </div>
                <div class="flex shrink-0 items-center gap-1">
                  ${promoteBtn}
                  <span><button type="button" data-slot="xds-button" aria-label="解释这个帖子"><span class="x-button-slot"></span></button></span>
                  <button type="button" data-slot="xds-menu-trigger" aria-label="更多"><span class="x-button-slot"></span></button>
                </div>
              </div>
              <div class="max-w-full text-body font-normal text-primary whitespace-pre-wrap letterforms-chirp wrap-anywhere" dir="auto"><span>${body}</span></div>
            </div>
            ${quotedHtml}
            <div ${groupAttrs}>
              <div data-engagement-action="reply"><button type="button" class="x-engagement-button" aria-label="0 条回复。回复"><span class="x-engagement-pill"></span></button></div>
              <div data-engagement-action="retweet"><button type="button" data-slot="xds-menu-trigger" aria-label="0 次转帖。转帖"><span class="x-engagement-pill"></span></button></div>
              <div data-engagement-action="like"><button type="button" aria-label="${likes} 次点赞。点赞"><span class="x-engagement-pill"><span><svg aria-hidden="true"><use href="#icon-heart"></use></svg></span>${likes > 0 ? `<span><span class="x-animated-count-visual">${likes}</span></span>` : ''}</span></button></div>
              <div data-engagement-action="generic"><button type="button" class="x-engagement-button" aria-label="${views} views. View post analytics"><span class="x-engagement-pill"><span><svg aria-hidden="true"><use href="#icon-analytics"></use></svg></span><span><span class="x-animated-count-visual">${views}</span></span></span></button></div>
              <div class="flex shrink-0 items-center">
                <div><span data-engagement-action="bookmark"><button type="button" aria-label="书签"><span class="x-engagement-pill"></span></button></span></div>
                <button ${shareAttrs}><span class="x-engagement-pill"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><use href="#icon-share"></use></svg></span></button>
              </div>
            </div>
          </div>
        </div>
      </article>
    </div>`;
}

const nowMs = Date.now();
const SSR_POST_ID = '2130300000000000010';
const CLEAN_POST_ID = '2130300000000000020';

const ssrHomePayload = {
  data: {
    home: {
      home_timeline_urt: {
        instructions: [
          {
            __typename: 'TimelineAddEntries',
            entries: [
              {
                entry_id: `tweet-${SSR_POST_ID}`,
                content: {
                  content: {
                    tweet_results: {
                      result: {
                        __typename: 'Tweet',
                        rest_id: SSR_POST_ID,
                        views: { count: '92000' },
                        counts: {
                          favorite_count: 420,
                          retweet_count: 60,
                          reply_count: 25,
                          quote_count: 8,
                          bookmark_count: 110,
                        },
                        details: {
                          created_at_ms: nowMs - 2 * 3600 * 1000,
                          full_text: 'SSR 首屏直出帖子，验证流式自毁脚本提取与嵌套引用帖隔离。',
                        },
                        media_entities2: [
                          {
                            type: 'photo',
                            media_url_https: 'https://pbs.twimg.com/media/ssr_2026.jpg',
                          },
                        ],
                        core: {
                          user_results: {
                            result: {
                              rest_id: '10010',
                              core: {
                                screen_name: 'ssr_creator',
                                name: 'SSR Creator',
                                created_at_ms: Date.parse('2022-05-01T00:00:00Z'),
                              },
                              verification: {
                                is_blue_verified: true,
                                verified_type: 'Blue',
                              },
                              relationship_counts: { followers: 88000, following: 150 },
                              tweet_counts: { tweets: 1200 },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            ],
          },
        ],
      },
    },
  },
};

const apiHomePayload = JSON.stringify({
  data: {
    home: {
      home_timeline_urt: {
        instructions: [
          {
            __typename: 'TimelineAddEntries',
            entries: [
              {
                entry_id: `tweet-${CLEAN_POST_ID}`,
                content: {
                  content: {
                    tweet_results: {
                      result: {
                        __typename: 'Tweet',
                        rest_id: CLEAN_POST_ID,
                        views: { count: '48000' },
                        counts: {
                          favorite_count: 320,
                          retweet_count: 45,
                          reply_count: 18,
                          quote_count: 6,
                          bookmark_count: 90,
                        },
                        details: {
                          created_at_ms: nowMs - 2 * 3600 * 1000,
                          full_text: '今天读了一篇很好的技术文章，分享一下笔记。',
                        },
                        media_entities2: [
                          {
                            type: 'photo',
                            media_url_https: 'https://pbs.twimg.com/media/clean_2026.jpg',
                          },
                        ],
                        core: {
                          user_results: {
                            result: {
                              rest_id: '10002',
                              core: {
                                screen_name: 'clean_author',
                                name: 'Clean Author',
                                created_at_ms: Date.parse('2024-01-01T00:00:00Z'),
                              },
                              verification: {
                                is_blue_verified: true,
                                verified_type: 'Blue',
                              },
                              relationship_counts: { followers: 56000, following: 200 },
                              tweet_counts: { tweets: 800 },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            ],
          },
        ],
      },
    },
  },
});

const aliceRepliesTimelinePayload = JSON.stringify({
  data: {
    user_result_by_screen_name: {
      result: {
        rest_id: '20001',
        core: {
          screen_name: 'alice',
          name: 'Creator Alice',
          created_at_ms: Date.parse('2023-01-01T00:00:00Z'),
        },
        verification: { is_blue_verified: true, verified_type: 'Blue' },
        relationship_counts: { followers: 25000, following: 120 },
        tweet_counts: { tweets: 300 },
        profile_user_replies_timeline: {
          timeline: {
            instructions: [
              {
                __typename: 'TimelineAddEntries',
                entries: [1, 2, 3, 4, 5].map((idx) => ({
                  entry_id: `tweet-213070000000000000${idx}`,
                  content: {
                    content: {
                      tweet_results: {
                        result: {
                          __typename: 'Tweet',
                          rest_id: `213070000000000000${idx}`,
                          views: { count: String(10000 * idx) },
                          counts: {
                            favorite_count: 100 * idx,
                            retweet_count: 10,
                            reply_count: 5,
                            quote_count: 1,
                            bookmark_count: 20,
                          },
                          details: {
                            created_at_ms: nowMs - idx * 86400 * 1000,
                            full_text: `Alice 2026-12 post ${idx}`,
                          },
                          media_entities2: [
                            {
                              type: 'photo',
                              media_url_https: `https://pbs.twimg.com/media/alice_${idx}.jpg`,
                            },
                          ],
                          core: {
                            user_results: {
                              result: {
                                rest_id: '20001',
                                core: {
                                  screen_name: 'alice',
                                  name: 'Creator Alice',
                                  created_at_ms: Date.parse('2023-01-01T00:00:00Z'),
                                },
                                relationship_counts: { followers: 25000, following: 120 },
                                tweet_counts: { tweets: 300 },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                })),
              },
            ],
          },
        },
      },
    },
  },
});

const followingPage1Payload = JSON.stringify({
  data: {
    user_result_by_screen_name: {
      result: {
        rest_id: '90001',
        core: { screen_name: 'self_reader', name: 'Self Reader' },
        following_timeline: {
          timeline: {
            instructions: [
              {
                __typename: 'TimelineAddEntries',
                entries: [
                  {
                    entry_id: 'user-30001',
                    content: {
                      content: {
                        user_results: {
                          result: {
                            rest_id: '30001',
                            core: { screen_name: 'followed_pal', name: 'Followed Pal' },
                            relationship_perspectives: { following: true },
                          },
                        },
                      },
                    },
                  },
                  {
                    entry_id: 'cursor-bottom-1',
                    content: {
                      cursor_type: 'Bottom',
                      value: 'cursor-page-2',
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    },
  },
});

const followingPage2Payload = JSON.stringify({
  data: {
    user_result_by_screen_name: {
      result: {
        rest_id: '90001',
        core: { screen_name: 'self_reader', name: 'Self Reader' },
        following_timeline: {
          timeline: {
            instructions: [
              {
                __typename: 'TimelineAddEntries',
                entries: [
                  {
                    entry_id: 'user-30002',
                    content: {
                      content: {
                        user_results: {
                          result: {
                            rest_id: '30002',
                            core: { screen_name: 'followed_pal_2', name: 'Followed Pal 2' },
                            relationship_perspectives: { following: true },
                          },
                        },
                      },
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    },
  },
});

const homeHtml = `<!doctype html><html data-theme="light"><head><style>
  .xweb-grid { display: grid; grid-template-columns: var(--x-main-column-width, 600px) minmax(0, 1fr); }
  .xweb-grid > main { width: 100%; max-width: var(--x-main-column-width, 600px); margin: 0 auto; }
  .xweb-grid > aside { display: flex; flex-direction: column; }
</style></head><body>
  <script data-ssr-self-destruct="1" data-tsr-stream-part="">
    ($R=>$R[45].next($R[46]={kind:1,requestId:4,key:"ssrHomeQuery{}",result:$R[47]={kind:0,value:${escapeInlineJsonScript(ssrHomePayload)}}}))({45:{next(){}}});
    document.currentScript.remove();
  </script>
  <header>
    <nav>
      <a id="nav-grok" href="/i/grok">Grok</a>
      <button type="button" id="account-switcher">
        <div class="x-avatar"></div>
        <span>Self Reader</span>
        <span>@self_reader</span>
      </button>
    </nav>
  </header>
  <div class="xweb-grid" style="--x-main-column-width: 600px;">
  <main>
    <div role="tablist" id="home-tabs">
      <button type="button" role="tab" id="tab-foryou" data-active="">
        <span aria-hidden="true" class="invisible">为你推荐</span>
        <span>为你推荐</span>
        <span data-tab-underline=""></span>
      </button>
      <button type="button" role="tab" id="tab-following">
        <span aria-hidden="true" class="invisible">正在关注</span>
        <span>正在关注</span>
        <span data-tab-underline=""></span>
      </button>
    </div>
    ${redesignCard2026({
      id: 'card-ssr',
      handle: 'ssr_creator',
      name: 'SSR Creator',
      postId: SSR_POST_ID,
      body: 'SSR 首屏直出帖子，验证流式自毁脚本提取与嵌套引用帖隔离。',
      likes: 420,
      views: '92K',
      quoted: {
        id: 'nested-quoted-article',
        handle: 'quoted_spam',
        name: 'Quoted Spam',
        postId: '2130100000000000099',
        body: '全国空降同城上门引用垃圾正文',
      },
    })}
    ${redesignCard2026({
      id: 'card-spam',
      handle: 'spammer_x',
      name: '广告号',
      postId: '2130300000000000011',
      body: '全国空降同城上门',
    })}
    ${redesignCard2026({
      id: 'card-clean',
      handle: 'clean_author',
      name: 'Clean Author',
      postId: CLEAN_POST_ID,
      body: '今天读了一篇很好的技术文章，分享一下笔记。',
      ownPromoteBtn: true,
      zeroEngagement: true,
      shareFallback: true,
      likes: 0,
      views: '48K',
    })}
    ${redesignCard2026({
      id: 'card-alice',
      handle: 'alice',
      name: 'Creator Alice',
      postId: '2130300000000000030',
      body: '在首页展示一条 Alice 的推文，用于验证本地备注胶囊渲染。',
    })}
    ${redesignCard2026({
      id: 'card-ad',
      handle: 'ad_brand',
      name: 'Brand Ad',
      postId: '2130300000000000013',
      body: '全国空降同城上门限时大促推广信息',
      promoted: true,
    })}
  </main>
  <aside role="complementary" id="shared-sidebar">
    <form role="search">
      <div data-slot="xds-combobox-input-group" id="search-capsule">
        <input type="search" aria-label="搜索" />
      </div>
    </form>
    <div id="sidebar-stack">
      <div id="live-card"><h2 role="heading">X 上的直播</h2><div>直播间</div></div>
      <div id="news-zh"><h2 role="heading">今日新闻</h2><div>热点要闻</div></div>
      <div id="news-en"><h2 role="heading">Today’s News</h2><div>Top headline</div></div>
      <section role="region" id="trends-region"><h2 role="heading">有什么新鲜事</h2><div>趋势条目</div></section>
      <div id="wtf-card"><h2 role="heading">推荐关注</h2><div>某人</div></div>
      <div id="yml-zh"><h2 role="heading">你可能喜欢</h2><div>推荐博主</div></div>
      <div id="yml-en"><h2 role="heading">You might like</h2><div>@suggested</div></div>
      <div id="plain-sidebar-footer"><a href="/tos">服务条款</a></div>
    </div>
  </aside>
  </div>
  <div data-slot="xds-dock">
    <div data-slot="xds-dock-window" id="dock-grok">
      <div data-slot="xds-dock-launcher"><button type="button" aria-label="展开 Grok"></button></div>
    </div>
    <div data-slot="xds-dock-window" id="dock-chat">
      <div data-slot="xds-dock-launcher"><button type="button" aria-label="聊天"></button></div>
    </div>
  </div>
  <script>
    window.__cardClicks = [];
    window.__followingClicks = 0;
    window.__mainCopied = [];
    const nativeClipboard = navigator.clipboard;
    const origWriteText = nativeClipboard.writeText.bind(nativeClipboard);
    Object.defineProperty(nativeClipboard, 'writeText', {
      configurable: true,
      writable: true,
      value(text) {
        window.__mainCopied.push(text);
        return origWriteText(text).catch(() => undefined);
      },
    });
    document.getElementById('tab-following').addEventListener('click', () => {
      window.__followingClicks += 1;
      document.getElementById('tab-foryou').removeAttribute('data-active');
      document.getElementById('tab-following').setAttribute('data-active', '');
      const marker = document.createElement('span');
      marker.hidden = true;
      document.getElementById('home-tabs').appendChild(marker);
    });
    document.querySelectorAll('.outer-card').forEach((card) => {
      card.addEventListener('click', () => window.__cardClicks.push(card.id));
    });
    document.querySelectorAll('[data-engagement-action="share"], [data-slot="xds-menu-trigger"][aria-label="分享"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        document.querySelectorAll('[data-slot="xds-menu-content"]').forEach((m) => m.remove());
        const article = btn.closest('article');
        const link = article?.querySelector('a[href*="/status/"]')?.getAttribute('href') || '/clean_author/status/${CLEAN_POST_ID}';
        const menu = document.createElement('div');
        menu.setAttribute('data-slot', 'xds-menu-content');
        menu.innerHTML =
          '<div role="menuitem" data-slot="xds-menu-item" id="xds-copy">' +
          '<span class="relative shrink-0"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><use href="#icon-link"></use></svg></span>' +
          '<div class="relative min-w-0 flex-1">通过聊天发送</div></div>';
        menu.querySelector('#xds-copy').addEventListener('click', () => {
          void navigator.clipboard.writeText('https://x.com' + link + '?s=20&t=track123');
        });
        document.body.appendChild(menu);
      });
    });
  </script>
</body></html>`;

const detailHtml = `<!doctype html><html data-theme="light"><body>
  <main>
    ${redesignCard2026({ id: 'leading-ad', handle: 'ad_top', name: '前置广告', postId: '2130400000000000000', body: '插在主帖之前的推广帖', promoted: true })}
    <article id="focal-post" class="flex flex-col gap-3">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <a href="/focal_op"><div class="x-avatar"><img src="https://pbs.twimg.com/profile_images/206/focal_op_normal.jpg" /></div></a>
          <div class="flex flex-col">
            <div class="flex items-center gap-1">
              <a href="/focal_op"><div class="font-semibold">主帖作者<img alt="🌸" src="https://abs-0.twimg.com/emoji/v2/svg/1f338.svg" /></div></a>
              <a href="/org_hq"><img src="https://pbs.twimg.com/profile_images/2/org.jpg" alt="Org" /></a>
              <svg aria-hidden="true"><use href="#icon-verified-premium-color"></use></svg>
            </div>
            <div><a href="/focal_op"><span>@focal_op</span></a></div>
          </div>
        </div>
        <div class="flex items-center gap-1">
          <button type="button" data-slot="xds-menu-trigger" aria-label="更多"></button>
        </div>
      </div>
      <div class="text-body whitespace-pre-wrap wrap-anywhere"><span>同意 <a href="/other_op/status/2130400000000000888">前文</a></span></div>
      <div role="radiogroup">
        <button type="button"><div class="whitespace-pre-wrap wrap-anywhere"><span>全国空降同城上门投票选项</span></div></button>
      </div>
      <div class="meta-row">
        <a href="/focal_op/status/2130400000000000001">上午10:00 · 2026年12月8日</a>
        <span>推广</span>
      </div>
      <div class="community-note">
        <div class="whitespace-pre-wrap wrap-anywhere"><span>读者背景信息：全国空降同城上门防骗提示</span></div>
      </div>
      <div role="group">
        <div data-engagement-action="reply"><button type="button" aria-label="回复"></button></div>
        <div data-engagement-action="like"><button type="button" aria-label="点赞"></button></div>
        <button type="button" data-engagement-action="share" data-slot="xds-menu-trigger" aria-label="分享"><svg viewBox="0 0 24 24" fill="none"><use href="#icon-share"></use></svg></button>
      </div>
    </article>
    ${redesignCard2026({ id: 'reply-op-self', handle: 'focal_op', name: '主帖作者', postId: '2130400000000000004', body: '补充一句我自己的看法。' })}
    ${redesignCard2026({ id: 'reply-ai', handle: 'ai_bot', name: 'AI Bot', postId: '2130400000000000002', body: '这是一条非常典型的机器人自动生成长回复内容，用来测试折叠与填入回复框。' })}
    ${redesignCard2026({ id: 'reply-thin', handle: 'blue_water', name: '水贴蓝标', postId: '2130400000000000003', body: '支持一下', verified: true })}
    ${redesignCard2026({ id: 'reply-ad-mention', handle: 'ad_reply', name: '评论广告', postId: '2130400000000000005', body: '正文带主帖链接 <a href="/focal_op/status/2130400000000000001">回看</a>', promoted: true })}
  </main>
  <script>
    window.__detailClicks = [];
    document.querySelectorAll('.outer-card').forEach((card) => {
      card.addEventListener('click', () => window.__detailClicks.push(card.id));
    });
    document.querySelectorAll('[data-engagement-action="reply"] button').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (document.querySelector('[role="dialog"]')) return;
        const dialog = document.createElement('div');
        dialog.setAttribute('role', 'dialog');
        dialog.innerHTML =
          '<textarea aria-multiline="true" placeholder="Post your reply"></textarea>' +
          '<div class="preview-zone"></div>' +
          '<input type="file" accept="image/png,image/jpeg" hidden />' +
          '<button id="send-reply" type="button">回复</button>';
        document.body.appendChild(dialog);
        const input = dialog.querySelector('input');
        input.addEventListener('change', () => {
          if (!input.files || !input.files[0]) return;
          const img = document.createElement('img');
          img.src = 'blob:https://x.com/mock-upload-id';
          img.alt = input.files[0].name;
          dialog.querySelector('.preview-zone').appendChild(img);
        });
      });
    });
  </script>
</body></html>`;

const inlineDetailHtml = `<!doctype html><html data-theme="light"><body>
  <aside>
    <textarea aria-multiline="true" placeholder="Sidebar composer"></textarea>
    <input type="file" accept="image/png" id="sidebar-input" hidden />
  </aside>
  <main>
    ${redesignCard2026({ id: 'focal-ai-reply', handle: 'ai_bot', name: 'AI Bot', postId: '2130400000000000099', body: '被直接点进详情页的一条 AI 回复，下方是 2026-12 折叠占位内联回复框。' })}
    <div class="inline-composer-shell">
      <div id="collapsed-placeholder"><span>Post your reply</span></div>
      <div class="preview-zone"></div>
      <button id="send-inline-reply" type="button">回复</button>
    </div>
  </main>
  <script>
    window.__sidebarTouched = false;
    window.__placeholderExpanded = false;
    document.getElementById('sidebar-input').addEventListener('change', () => {
      window.__sidebarTouched = true;
    });
    document.querySelectorAll('[data-engagement-action="reply"] button').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
    });
    const placeholder = document.getElementById('collapsed-placeholder');
    placeholder.addEventListener('click', () => {
      const shell = document.querySelector('.inline-composer-shell');
      if (shell.querySelector('textarea')) return;
      window.__placeholderExpanded = true;
      placeholder.remove();
      const box = document.createElement('div');
      box.className = 'editor-box';
      const ta = document.createElement('textarea');
      ta.id = 'inline-textarea';
      ta.setAttribute('aria-multiline', 'true');
      ta.placeholder = 'Post your reply';
      ta.addEventListener('focus', () => {
        setTimeout(() => {
          if (shell.querySelector('input[type="file"]')) return;
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = 'image/png,image/jpeg';
          input.hidden = true;
          input.addEventListener('change', () => {
            if (!input.files || !input.files[0]) return;
            const img = document.createElement('img');
            img.src = 'blob:https://x.com/mock-inline-upload';
            shell.querySelector('.preview-zone').appendChild(img);
          });
          shell.appendChild(input);
        }, 40);
      });
      box.appendChild(ta);
      shell.prepend(box);
    });
  </script>
</body></html>`;

const profileHtml = `<!doctype html><html data-theme="light"><body>
  <header>
    <nav>
      <button type="button" id="profile-account-switcher">
        <div class="x-avatar"></div>
        <span>Self Reader</span>
        <span>@self_reader</span>
      </button>
    </nav>
  </header>
  <main>
    <div id="mobile-header-placeholder"></div>
    <div class="sticky" data-top-chrome="true" id="alice-sticky-header">
      <h2>Creator Alice</h2>
      <div id="alice-post-count">1,629 帖子</div>
      <button type="button" id="alice-sticky-grok" aria-label="Grok">Grok</button>
    </div>
    <div class="profile-card">
      <div>Creator Alice</div>
      <div>@alice</div>
      <div id="alice-follow-row">
        <a id="alice-following-link" href="/alice/following"><span id="alice-following-num" class="font-semibold">120</span><span> 正在关注</span></a>
        <a id="alice-followers-link" href="/alice/verified_followers"><span id="alice-followers-num" class="font-semibold">25K</span><span> 关注者</span></a>
      </div>
    </div>
    <nav><div role="tablist" id="alice-tablist">
      <button type="button" role="tab" id="alice-tab-posts" aria-selected="true" data-active="" data-composite-item-active="" aria-haspopup="menu" aria-expanded="false" aria-controls="posts-menu">
        <span aria-hidden="true" class="invisible"><span class="inner-wrap">帖子<span class="ico"><svg aria-hidden="true"><use href="#icon-chevron-down"></use></svg></span></span></span>
        <span class="visible-label"><span class="inner-wrap">帖子<span class="ico"><svg aria-hidden="true"><use href="#icon-chevron-down"></use></svg></span></span></span>
        <span data-tab-underline=""></span>
      </button>
      <button type="button" role="tab" id="alice-tab-replies" aria-selected="false" aria-haspopup="menu" aria-expanded="false" aria-controls="replies-menu">
        <span aria-hidden="true" class="invisible"><span class="inner-wrap">回复<span class="ico"><svg aria-hidden="true"><use href="#icon-chevron-down"></use></svg></span></span></span>
        <span class="visible-label"><span class="inner-wrap">回复<span class="ico"><svg aria-hidden="true"><use href="#icon-chevron-down"></use></svg></span></span></span>
        <span data-tab-underline=""></span>
      </button>
    </div></nav>
    ${redesignCard2026({ id: 'alice-post-1', handle: 'alice', name: 'Creator Alice', postId: '2130700000000000001', body: '我的代表作置顶推文' })}
  </main>
</body></html>`;

const articleEditorHtml = `<!doctype html><html data-theme="light"><body>
  <main>
    <textarea data-article-part="title" placeholder="Title">2026 新版 X 长文测试</textarea>
    <div data-article-part="body">
      <div contenteditable="true" role="textbox">
        <h1><span data-lexical-text="true">第一章 背景</span></h1>
        <p><span data-lexical-text="true">这是一段使用 Lexical 编辑器渲染的长文测试内容。</span></p>
        <h2><span data-lexical-text="true">1.1 协议变更</span></h2>
        <h3><span data-lexical-text="true">细节说明</span></h3>
      </div>
    </div>
  </main>
</body></html>`;

const temp = mkdtempSync(join(tmpdir(), 'feedsieve-redesign-e2e-'));
const extension = join(temp, 'extension');
cpSync(source, extension, { recursive: true });

const context = await chromium.launchPersistentContext(join(temp, 'profile'), {
  channel: 'chromium',
  headless: true,
  proxy: { server: 'http://127.0.0.1:9' },
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});

try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const extensionId = new URL(worker.url()).host;
  await context.setOffline(true);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: 'https://x.com',
  });

  const nowSec = Math.floor(Date.now() / 1000);
  const baseUiSettings = {
    v: 2,
    cleanUi: true,
    hideForYou: true,
    hideTrends: true,
    hideWhoToFollow: true,
    hidePromoted: true,
    hidePromoteButton: false,
    hideGrok: true,
    dimPremiumReplies: true,
    systemFont: true,
    hideMetrics: false,
  };

  await worker.evaluate(
    async ({ now, ui }) => {
      // eslint-disable-next-line no-undef
      await chrome.storage.local.set({
        searchAssist: true,
        searchAssistSidebarChannels: true,
        savedSearchesV1: {
          v: 1,
          channels: [
            {
              id: 'ch_ai_2026',
              name: 'AI 前沿',
              color: 'blue',
              query: {
                allWords: 'AI Agent',
                exactPhrase: '',
                anyWords: '',
                noneWords: '',
                hashtags: '',
                language: 'zh',
                to: '',
                mention: '',
                timeRange: '7d',
                since: '',
                until: '',
                minReplies: '',
                minRetweets: '',
                minLikes: '100',
                content: 'any',
                replies: 'exclude',
                excludeRetweets: false,
                verifiedOnly: false,
                followsOnly: false,
                near: '',
                within: '',
                unit: 'km',
                sort: 'top',
                raw: '',
                from: '',
              },
              createdAt: now * 1000,
              updatedAt: now * 1000,
            },
          ],
        },
        profileLine: true,
        shareSettingsV1: {
          nativeLinkClean: 'strip',
          previewProvider: 'fixupx',
        },
        uiSettingsV1: ui,
        aiCheckSettingsV1: { mode: 'fold', scope: 'all', markFollowing: false },
        aiChecksV1: {
          ai_bot: {
            handle: 'ai_bot',
            verdict: 'ai',
            score: 0.94,
            replyCount: 15,
            judgedAt: now,
            expiresAt: now + 86400,
            comment: '句式高度同质，间隔极其机械',
          },
        },
      });
    },
    { now: nowSec, ui: baseUiSettings },
  );

  const corsHeaders = {
    'access-control-allow-origin': 'https://x.com',
    'access-control-allow-credentials': 'true',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
  };

  await context.route('https://api.x.com/**', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders });
    }
    const url = new URL(route.request().url());
    if (url.pathname === '/graphql' || url.pathname.includes('/HomeLatestTimeline')) {
      return route.fulfill({
        contentType: 'application/json',
        headers: corsHeaders,
        body: apiHomePayload,
      });
    }
    if (url.pathname.includes('/UserRepliesTimeline')) {
      return route.fulfill({
        contentType: 'application/json',
        headers: corsHeaders,
        body: aliceRepliesTimelinePayload,
      });
    }
    if (url.pathname.includes('/followingQuery')) {
      const pageNum = url.searchParams.get('page');
      return route.fulfill({
        contentType: 'application/json',
        headers: corsHeaders,
        body: pageNum === '2' ? followingPage2Payload : followingPage1Payload,
      });
    }
    return route.fulfill({ status: 404, headers: corsHeaders, body: '{}' });
  });

  await context.route('https://pbs.twimg.com/**', (route) =>
    route.fulfill({
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: TINY_PNG,
    }),
  );
  await context.route('https://abs.twimg.com/**', (route) =>
    route.fulfill({
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: TINY_PNG,
    }),
  );
  await context.route('https://abs-0.twimg.com/**', (route) =>
    route.fulfill({
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: TINY_PNG,
    }),
  );

  await context.route('https://x.com/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/focal_op/status/')) {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: detailHtml });
    }
    if (url.pathname.startsWith('/ai_bot/status/')) {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: inlineDetailHtml });
    }
    if (url.pathname.startsWith('/compose/articles/edit/')) {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: articleEditorHtml });
    }
    if (url.pathname === '/alice') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: profileHtml });
    }
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: homeHtml });
  });

  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  // === 1. 2026-12 新版首页全链路：自毁 SSR + 裸 POST api.x.com/graphql + 嵌套引用隔离 + 双 span Tab + 侧栏常驻频道 + 分享三链路 + 静心模式 ===
  await page.goto('https://x.com/home');
  await page.waitForSelector('#card-spam .fs-badge', { timeout: 20_000 });
  await page.waitForSelector('#card-clean .fs-manual-mark', { timeout: 10_000 });

  // 1a. 自毁式流式 SSR 内联脚本已被移除，但 #card-ssr 仍凭 ssrPending 自动渲染流速与量级（无需 fetch）
  assert.equal(await page.locator('script[data-ssr-self-destruct]').count(), 0);
  await page.waitForSelector(`#card-ssr .fs-velocity[data-fs-velocity="${SSR_POST_ID}"]`, {
    timeout: 10_000,
  });
  await page.waitForSelector('#card-ssr .fs-tier', { timeout: 10_000 });
  assert.match((await page.locator('#card-ssr .fs-tier').textContent()) ?? '', /88K/);
  // ssrPending 首达已消费：再次触发 xhr-replay 时全部回放事件均带 replay: true（不重复计流速）
  const replayFlags = await page.evaluate(() => {
    const flags = [];
    const listener = (event) => {
      try {
        flags.push(JSON.parse(event.detail).replay === true);
      } catch {
        flags.push(false);
      }
    };
    // eslint-disable-next-line no-undef
    document.addEventListener('feedsieve:xhr-items', listener);
    // eslint-disable-next-line no-undef
    document.dispatchEvent(new CustomEvent('feedsieve:xhr-replay'));
    // eslint-disable-next-line no-undef
    document.removeEventListener('feedsieve:xhr-items', listener);
    return flags;
  });
  assert(replayFlags.length > 0 && replayFlags.every(Boolean));

  // 1b. 嵌套引用帖隔离：引用正文含垃圾词、不同 postId，但外层 #card-ssr 不被误标，嵌套 <article> 零重复打标
  assert.equal(await page.locator('#card-ssr .fs-badge').count(), 0);
  assert.equal(await page.locator('#nested-quoted-article .fs-badge').count(), 0);
  assert.equal(await page.locator('#nested-quoted-article .fs-manual-mark').count(), 0);
  // 标注边框打在 2026-12 div[data-navigation-stop] 壳上
  assert.match(
    (await page.locator('#card-spam').getAttribute('data-fs-marked')) ?? '',
    /2130300000000000011/,
  );
  // 未备注账号零注入
  assert.equal(await page.locator('#card-alice .fs-note-chip').count(), 0);

  // 1c. 新版裸 POST https://api.x.com/graphql（new Request 克隆请求体提取 operationName + 2026-12 Relay counts/details.created_at_ms/media_entities2）
  await page.evaluate(() =>
    fetch(
      new Request('https://api.x.com/graphql', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ operationName: 'HomeLatestTimeline', variables: {} }),
      }),
    ),
  );
  await page.waitForSelector(`#card-clean .fs-velocity[data-fs-velocity="${CLEAN_POST_ID}"]`, {
    timeout: 10_000,
  });
  await page.waitForSelector('#card-clean .fs-tier', { timeout: 10_000 });
  assert.match((await page.locator('#card-clean .fs-tier').textContent()) ?? '', /56K/);

  // 1d. 首页双 <span> <button role="tab">：「隐藏为你推荐」先切到「正在关注」再隐藏「为你推荐」
  await page.waitForSelector('#tab-foryou[data-fs-clean="foryou"]', {
    state: 'attached',
    timeout: 10_000,
  });
  assert.equal(
    // eslint-disable-next-line no-undef
    await page.evaluate(() => getComputedStyle(document.querySelector('#tab-foryou')).display),
    'none',
  );
  assert.equal(
    // eslint-disable-next-line no-undef
    await page.evaluate(() => window.__followingClicks),
    1,
  );
  assert.equal(await page.locator('#tab-following').getAttribute('data-fs-clean'), null);

  // 1e. 点击误标与手动拉黑按钮：均不能冒泡触发外层条目点击
  await page.locator('#card-spam .fs-allow').click();
  await page.waitForSelector('#card-spam .fs-badge', { state: 'detached' });
  await page.locator('#card-clean .fs-manual-mark').click();
  await page.waitForSelector('.fs-block-dialog', { timeout: 10_000 });
  assert.equal(await page.locator('.fs-block-confirm').isDisabled(), true);
  await page.locator('.fs-block-cancel').click();
  await page.waitForSelector('.fs-block-dialog', { state: 'detached' });
  assert.deepEqual(
    // eslint-disable-next-line no-undef
    await page.evaluate(() => window.__cardClicks),
    [],
  );

  // 1f. 分享菜单三链路（零互动无 role="group" + 无 data-engagement-action="share" 兜底按钮）
  await page.waitForFunction(
    // eslint-disable-next-line no-undef
    () => window.__feedsieveLinkCleanBridge?.getConfig?.()?.mode === 'strip',
    undefined,
    { timeout: 10_000 },
  );
  await page.locator('#card-clean button[aria-label="分享"]').click();
  await page.waitForSelector('[data-slot="xds-menu-content"] [data-fs-share-item]');
  const shareCheck = await page.evaluate(() => {
    const items = [
      // eslint-disable-next-line no-undef
      ...document.querySelectorAll('[data-slot="xds-menu-content"] [data-fs-share-item]'),
    ];
    return items.map((item) => {
      const svg = item.querySelector('svg');
      return {
        text: item.textContent?.trim() ?? '',
        fill: svg?.getAttribute('fill'),
        viewBox: svg?.getAttribute('viewBox'),
        hasStroke: svg?.hasAttribute('stroke'),
        hasPath: Boolean(svg?.querySelector('path')),
      };
    });
  });
  assert.deepEqual(
    shareCheck.map((i) => i.text).toSorted(),
    ['复制 fixupx 链接', '复制为 Markdown', '生成推文卡片图'].toSorted(),
  );
  for (const item of shareCheck) {
    assert(!item.text.includes('通过聊天发送'), `Leaked native menu label in ${item.text}`);
    assert.equal(item.fill, 'currentColor');
    assert.equal(item.viewBox, '0 0 24 24');
    assert.equal(item.hasStroke, false);
    assert.equal(item.hasPath, true);
  }
  // 点原生「复制链接」：link-clean-bridge 单次清洗 ?s=&t= 并立即撤防
  await page.locator('#xds-copy').click();
  const cleanBridgeResult = await page.evaluate(async () => {
    await navigator.clipboard.writeText(
      'https://x.com/clean_author/status/2130300000000000020?s=20&t=keepme',
    );
    // eslint-disable-next-line no-undef
    return window.__mainCopied.slice();
  });
  assert.deepEqual(cleanBridgeResult, [
    `https://x.com/clean_author/status/${CLEAN_POST_ID}`,
    `https://x.com/clean_author/status/${CLEAN_POST_ID}?s=20&t=keepme`,
  ]);

  // 点「生成推文卡片图」：按需加载 chunks/lazy-tweet-card.js 并渲染 Shadow DOM 浮条与 PNG 缩略图
  await page.locator('#card-clean button[aria-label="分享"]').click();
  await page.waitForSelector('[data-slot="xds-menu-content"] [data-fs-share-item]');
  await page
    .locator('[data-slot="xds-menu-content"] [data-fs-share-item]', { hasText: '生成推文卡片图' })
    .click();
  await page.waitForSelector('[data-fs-card-toast]', { timeout: 10_000 });
  await page
    .locator('[data-fs-card-toast] .panel[data-theme="light"]')
    .waitFor({ timeout: 10_000 });
  await page
    .locator('[data-fs-card-toast] .thumb-img[src^="blob:"]')
    .waitFor({ state: 'attached', timeout: 10_000 });
  await page.locator('[data-fs-card-toast] .close-btn').click();
  await page.waitForSelector('[data-fs-card-toast]', { state: 'detached' });

  // 无 <time> Snowflake 时间还原：对 #card-ssr 点「复制为 Markdown」检查还原后的时间
  await page.locator('#card-ssr [data-engagement-action="share"]').click();
  await page.waitForSelector('[data-slot="xds-menu-content"] [data-fs-share-item]');
  await page
    .locator('[data-slot="xds-menu-content"] [data-fs-share-item]', { hasText: '复制为 Markdown' })
    .click();
  await page.waitForSelector('.fs-toast', { timeout: 10_000 });
  const copiedMarkdown = await page.evaluate(() => navigator.clipboard.readText());
  assert(
    copiedMarkdown.includes(formatLocalTimeFromSnowflake(SSR_POST_ID)),
    `Expected Snowflake timestamp in Markdown, got: ${copiedMarkdown}`,
  );
  assert(copiedMarkdown.includes('@ssr_creator'));

  // 1g. 2026-12 侧栏净化（你可能喜欢 / 今日新闻 / You might like / Today's News）+ 搜索框 + 常驻频道条
  assert.equal(await page.locator('#card-ad article').getAttribute('data-fs-clean'), 'promoted');
  assert.equal(await page.locator('#card-ad .fs-badge').count(), 1);
  assert.equal(await page.locator('#card-clean article').getAttribute('data-fs-clean'), null);
  assert.equal(
    await page
      .locator('#card-clean button[aria-label="解释这个帖子"]')
      .getAttribute('data-fs-clean'),
    'grok',
  );
  for (const id of ['trends-region', 'news-zh', 'news-en']) {
    assert.equal(await page.locator(`#${id}`).getAttribute('data-fs-clean'), 'trends');
  }
  for (const id of ['wtf-card', 'yml-zh', 'yml-en']) {
    assert.equal(await page.locator(`#${id}`).getAttribute('data-fs-clean'), 'follow');
  }
  assert.equal(await page.locator('#shared-sidebar').getAttribute('data-fs-clean'), null);
  assert.equal(await page.locator('#sidebar-stack').getAttribute('data-fs-clean'), null);
  assert.equal(await page.locator('#live-card').getAttribute('data-fs-clean'), null);
  assert.equal(await page.locator('#plain-sidebar-footer').getAttribute('data-fs-clean'), null);
  assert.equal(await page.locator('#dock-grok').getAttribute('data-fs-clean'), 'grok');
  assert.equal(await page.locator('#dock-chat').getAttribute('data-fs-clean'), null);

  // 宽屏模式（x-web div:has(> main):has(> aside)）：收起右侧栏并放宽主列至 780px
  await worker.evaluate(async (ui) => {
    // eslint-disable-next-line no-undef
    await chrome.storage.local.set({ uiSettingsV1: { ...ui, wideTimeline: true } });
  }, baseUiSettings);
  await page.waitForFunction(
    // eslint-disable-next-line no-undef
    () => document.documentElement.hasAttribute('data-fs-clean-wide'),
    undefined,
    { timeout: 10_000 },
  );
  const wideCheck = await page.evaluate(() => ({
    // eslint-disable-next-line no-undef
    asideDisplay: getComputedStyle(document.querySelector('aside')).display,
    // eslint-disable-next-line no-undef
    mainMaxWidth: getComputedStyle(document.querySelector('main')).maxWidth,
  }));
  assert.equal(wideCheck.asideDisplay, 'none');
  assert.equal(wideCheck.mainMaxWidth, '780px');
  await worker.evaluate(async (ui) => {
    // eslint-disable-next-line no-undef
    await chrome.storage.local.set({ uiSettingsV1: { ...ui, wideTimeline: false } });
  }, baseUiSettings);
  await page.waitForFunction(
    // eslint-disable-next-line no-undef
    () => !document.documentElement.hasAttribute('data-fs-clean-wide'),
    undefined,
    { timeout: 10_000 },
  );

  // 常驻频道条挂载在侧栏且不被 clean-ui 误藏
  await page.waitForSelector('section[data-fs-channels="1"] .fs-ch-chip', { timeout: 10_000 });
  assert.match(
    (await page.locator('section[data-fs-channels="1"]').textContent()) ?? '',
    /AI 前沿/,
  );
  assert.equal(
    await page.locator('section[data-fs-channels="1"]').getAttribute('data-fs-clean'),
    null,
  );

  // 搜索框挂载在 2026-12 [data-slot="xds-combobox-input-group"] 末尾并可打开弹窗（chunks/lazy-search-assist.js）
  await page.waitForSelector('#search-capsule > .fs-search-trigger:last-child', {
    timeout: 10_000,
  });
  await page.locator('#search-capsule .fs-search-trigger').click();
  await page.waitForSelector('.fs-adv-dialog', { timeout: 10_000 });
  await page.locator('.fs-adv-close').click();

  // 1h. 静心模式（首页）：generic 浏览量、流速、量级与点赞数字隐藏，点赞按钮与拉黑入口保留可见
  await worker.evaluate(async (ui) => {
    // eslint-disable-next-line no-undef
    await chrome.storage.local.set({ uiSettingsV1: { ...ui, hideMetrics: true } });
  }, baseUiSettings);
  await page.waitForFunction(
    // eslint-disable-next-line no-undef
    () => document.documentElement.hasAttribute('data-fs-clean-metrics'),
    undefined,
    { timeout: 10_000 },
  );
  const calmHome = await page.evaluate(
    (selectors) => {
      const result = {};
      for (const [key, sel] of Object.entries(selectors)) {
        // eslint-disable-next-line no-undef
        result[key] = getComputedStyle(document.querySelector(sel)).display;
      }
      return result;
    },
    {
      genericViews: '#card-ssr [data-engagement-action="generic"]',
      likeCount: '#card-ssr [data-engagement-action="like"] .x-animated-count-visual',
      likeBtn: '#card-ssr [data-engagement-action="like"] button',
      velocity: '#card-ssr .fs-velocity',
      tier: '#card-ssr .fs-tier',
      manualBlock: '#card-ssr .fs-manual-mark',
    },
  );
  assert.equal(calmHome.genericViews, 'none');
  assert.equal(calmHome.likeCount, 'none');
  assert.notEqual(calmHome.likeBtn, 'none');
  assert.equal(calmHome.velocity, 'none');
  assert.equal(calmHome.tier, 'none');
  assert.notEqual(calmHome.manualBlock, 'none');

  await worker.evaluate(async (ui) => {
    // eslint-disable-next-line no-undef
    await chrome.storage.local.set({ uiSettingsV1: ui });
  }, baseUiSettings);
  await page.waitForFunction(
    // eslint-disable-next-line no-undef
    () => !document.documentElement.hasAttribute('data-fs-clean-metrics'),
    undefined,
    { timeout: 10_000 },
  );

  // === 2. 2026-12 帖子详情页全链路 + 原生 <textarea aria-multiline="true"> 回复框 ===
  await page.goto('https://x.com/focal_op/status/2130400000000000001');
  await page.waitForSelector('#reply-thin .fs-ai-entry', { timeout: 15_000 });
  await page.waitForSelector('#focal-post .fs-manual-mark', { timeout: 10_000 });
  assert.equal(await page.locator('#focal-post .fs-badge').count(), 0);
  assert.equal(await page.locator('#focal-post .fs-ai-entry').count(), 0);
  assert.equal(await page.locator('#reply-op-self .fs-ai-entry').count(), 0);
  assert.equal(
    await page.evaluate(() => {
      // eslint-disable-next-line no-undef
      const entry = document.querySelector('#reply-thin .fs-ai-entry');
      // eslint-disable-next-line no-undef
      const timeSpan = document.querySelector(
        '#reply-thin article a[href$="/status/2130400000000000003"]',
      )?.parentElement;
      return Boolean(entry && timeSpan && !timeSpan.contains(entry));
    }),
    true,
  );
  // 2026-12 SVG sprite 认证标蓝 V 短回复被淡化；主帖豁免；前置与评论广告隐藏
  await page.waitForFunction(
    () =>
      // eslint-disable-next-line no-undef
      document.querySelector('#reply-thin article')?.getAttribute('data-fs-clean') === 'premium',
  );
  assert.equal(await page.locator('#focal-post').getAttribute('data-fs-clean'), null);
  assert.equal(await page.locator('#leading-ad article').getAttribute('data-fs-clean'), 'promoted');
  assert.equal(
    await page.locator('#reply-ad-mention article').getAttribute('data-fs-clean'),
    'promoted',
  );
  // 已知 AI 回复在 2026-12 div[data-navigation-stop] 壳上折叠，展开不触发外层点击
  await page.waitForSelector('#reply-ai[data-fs-ai-fold="1"] > .fs-ai-foldbar');
  await page.locator('#reply-ai .fs-ai-foldbar button').click();
  assert.equal(await page.locator('#reply-ai').getAttribute('data-fs-ai-fold'), null);
  assert.deepEqual(
    // eslint-disable-next-line no-undef
    await page.evaluate(() => window.__detailClicks),
    [],
  );

  // 打开 AI 报告卡 → 点「填入回复框」：2026-12 <button> 回复触发原生 <textarea aria-multiline="true"> 弹窗
  await page.locator('#reply-ai .fs-ai-mark').click();
  const panel = page.locator('#fs-ai-panel');
  await panel.locator('.fs-ai-level').waitFor();
  await panel.getByRole('button', { name: '填入回复框' }).click();
  await page.waitForSelector('[role="dialog"] textarea[aria-multiline="true"]', {
    timeout: 10_000,
  });
  await page.waitForSelector('[role="dialog"] .preview-zone img[src^="blob:"]', {
    timeout: 15_000,
  });
  assert.equal(await page.locator('#send-reply').textContent(), '回复');
  assert.match((await panel.locator('.fs-ai-toast').textContent()) ?? '', /已填入回复框/);

  // === 2b. 2026-12 详情页折叠态占位（<span>Post your reply</span>）自动展开为原生 <textarea> 内联框 ===
  await page.goto('https://x.com/ai_bot/status/2130400000000000099');
  await page.waitForSelector('#focal-ai-reply .fs-ai-mark', { timeout: 15_000 });
  await page.locator('#focal-ai-reply .fs-ai-mark').click();
  await panel.locator('.fs-ai-level').waitFor();
  await panel.getByRole('button', { name: '填入回复框' }).click();
  await page.waitForSelector('.inline-composer-shell #inline-textarea', { timeout: 10_000 });
  await page.waitForSelector('.inline-composer-shell .preview-zone img[src^="blob:"]', {
    timeout: 15_000,
  });
  assert.equal(
    // eslint-disable-next-line no-undef
    await page.evaluate(() => window.__placeholderExpanded),
    true,
  );
  assert.equal(await page.locator('#send-inline-reply').textContent(), '回复');
  assert.equal(
    // eslint-disable-next-line no-undef
    await page.evaluate(() => window.__sidebarTouched),
    false,
  );

  // === 3. 2026-12 个人主页全链路：双 span 菜单 Tab + api.x.com UserRepliesTimeline + followingQuery + 轻 CRM/备注 + 静心模式 ===
  await page.goto('https://x.com/alice');
  await page.waitForSelector('[data-fs-ai-tab]', { timeout: 15_000 });
  // 验证克隆的「AI 味」Tab 无双份文案、无 chevron SVG、无 aria-haspopup 残留
  const aiTabInfo = await page.evaluate(() => {
    // eslint-disable-next-line no-undef
    const tab = document.querySelector('[data-fs-ai-tab]');
    return {
      svgCount: tab?.querySelectorAll('svg').length ?? -1,
      hasPopup: tab?.hasAttribute('aria-haspopup') ?? true,
      hasExpanded: tab?.hasAttribute('aria-expanded') ?? true,
      hasControls: tab?.hasAttribute('aria-controls') ?? true,
      invisibleText: tab?.querySelector('.invisible')?.textContent?.trim() ?? '',
      visibleText: tab?.querySelector('.visible-label')?.textContent?.trim() ?? '',
    };
  });
  assert.equal(aiTabInfo.svgCount, 0);
  assert.equal(aiTabInfo.hasPopup, false);
  assert.equal(aiTabInfo.hasExpanded, false);
  assert.equal(aiTabInfo.hasControls, false);
  assert.equal(aiTabInfo.invisibleText, 'AI 味');
  assert.equal(aiTabInfo.visibleText, 'AI 味');

  // 新版 api.x.com/graphql/<id>/UserRepliesTimeline + user_result_by_screen_name 驱动主页人气行
  await page.evaluate(() => fetch('https://api.x.com/graphql/mockHash/UserRepliesTimeline'));
  await page.waitForSelector('.fs-profile-line', { timeout: 15_000 });
  const profileLineText = (await page.locator('.fs-profile-line').textContent()) ?? '';
  assert.match(profileLineText, /2\.5万 粉丝|25K/);
  assert.match(profileLineText, /已收 5 条/);

  // 新版 api.x.com/graphql/<id>/followingQuery（无 GET ?variables= 降级被动采集，不抛 following_variables_missing）
  await worker.evaluate(async () => {
    const t = Date.now();
    // eslint-disable-next-line no-undef
    await chrome.storage.local.set({
      followingAllowlistSyncStateV1: {
        status: 'waiting',
        collected: 0,
        startedAt: t,
        updatedAt: t,
      },
    });
  });
  await page.evaluate(() => fetch('https://api.x.com/graphql/mockHash/followingQuery'));
  let afterPage1 = null;
  for (let i = 0; i < 50; i++) {
    afterPage1 = await worker.evaluate(async () => {
      // eslint-disable-next-line no-undef
      return chrome.storage.local.get(['followingAllowlistV1', 'followingAllowlistSyncStateV1']);
    });
    if (
      afterPage1.followingAllowlistSyncStateV1?.status === 'running' &&
      afterPage1.followingAllowlistV1?.some((item) => item.handle === 'followed_pal')
    ) {
      break;
    }
    await page.waitForTimeout(100);
  }
  assert.equal(afterPage1.followingAllowlistSyncStateV1?.status, 'running');
  assert(afterPage1.followingAllowlistV1?.some((item) => item.handle === 'followed_pal'));

  await page.evaluate(() => fetch('https://api.x.com/graphql/mockHash/followingQuery?page=2'));
  let afterPage2 = null;
  for (let i = 0; i < 50; i++) {
    afterPage2 = await worker.evaluate(async () => {
      // eslint-disable-next-line no-undef
      return chrome.storage.local.get(['followingAllowlistV1', 'followingAllowlistSyncStateV1']);
    });
    if (afterPage2.followingAllowlistSyncStateV1?.status === 'complete') break;
    await page.waitForTimeout(100);
  }
  assert.equal(afterPage2.followingAllowlistSyncStateV1?.status, 'complete');
  assert.equal(afterPage2.followingAllowlistSyncStateV1?.collected, 2);
  assert(afterPage2.followingAllowlistV1?.some((item) => item.handle === 'followed_pal_2'));

  // 轻 CRM（无 AppTabBar_Profile_Link，靠左下角切换按钮兜底识别自账号 @self_reader，且绝不污染 xSelfHandleV1）
  await page.waitForSelector('.fs-profile-crm .fs-crm-conv-link', { timeout: 10_000 });
  const convHref = (await page.locator('.fs-crm-conv-link').getAttribute('href')) ?? '';
  assert(convHref.includes('from%3Aself_reader'), `Expected self_reader fallback in ${convHref}`);
  assert(convHref.includes('to%3Aalice'), `Expected to:alice in ${convHref}`);
  const storedSelf = await worker.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const res = await chrome.storage.local.get('xSelfHandleV1');
    return res.xSelfHandleV1 ?? null;
  });
  assert.equal(storedSelf, null);

  // 点击「+ 记备注」加载 chunks/lazy-note-editor.js，保存备注并在主页与首页时间线同步渲染胶囊
  await page.locator('.fs-crm-note-btn').click();
  await page.waitForSelector('.fs-note-popover', { timeout: 10_000 });
  await page.locator('.fs-note-popover input[type="text"]').first().fill('技术博主·Alice');
  await page.locator('.fs-note-popover .fs-np-primary-btn').click();
  await page.waitForSelector('.fs-note-popover', { state: 'detached' });
  assert.match((await page.locator('.fs-crm-note-btn').textContent()) ?? '', /技术博主·Alice/);
  await page.waitForSelector('#alice-post-1 .fs-note-chip', { timeout: 10_000 });
  assert.match(
    (await page.locator('#alice-post-1 .fs-note-chip').textContent()) ?? '',
    /技术博主·Alice/,
  );

  // 静心模式（个人主页）：吸顶帖数、吸顶 Grok、span.font-semibold 粉丝数、主页人气行全隐，关注者链接保持可见
  await worker.evaluate(async (ui) => {
    // eslint-disable-next-line no-undef
    await chrome.storage.local.set({ uiSettingsV1: { ...ui, hideMetrics: true } });
  }, baseUiSettings);
  await page.waitForSelector('#alice-post-count[data-fs-clean="metric"]', {
    state: 'attached',
    timeout: 10_000,
  });
  const calmProfile = await page.evaluate(
    (selectors) => {
      const result = {};
      for (const [key, sel] of Object.entries(selectors)) {
        // eslint-disable-next-line no-undef
        result[key] = getComputedStyle(document.querySelector(sel)).display;
      }
      return result;
    },
    {
      postCount: '#alice-post-count',
      stickyGrok: '#alice-sticky-grok',
      followersNum: '#alice-followers-num',
      followersLink: '#alice-followers-link',
      profileLine: '.fs-profile-line',
    },
  );
  assert.equal(calmProfile.postCount, 'none');
  assert.equal(calmProfile.stickyGrok, 'none');
  assert.equal(calmProfile.followersNum, 'none');
  assert.notEqual(calmProfile.followersLink, 'none');
  assert.equal(calmProfile.profileLine, 'none');

  await worker.evaluate(async (ui) => {
    // eslint-disable-next-line no-undef
    await chrome.storage.local.set({ uiSettingsV1: ui });
  }, baseUiSettings);

  // 回到首页：验证 Alice 备注胶囊在首页时间线自动渲染
  await page.goto('https://x.com/home');
  await page.waitForSelector('#card-alice .fs-note-chip', { timeout: 15_000 });
  assert.match(
    (await page.locator('#card-alice .fs-note-chip').textContent()) ?? '',
    /技术博主·Alice/,
  );

  // === 4. 2026-12 Lexical 长文编辑器基础挂载（chunks/lazy-article-editor.js） ===
  await page.goto('https://x.com/compose/articles/edit/2130500000000000001');
  await page.waitForSelector('#feedsieve-article-panel', { timeout: 15_000 });
  const articleInfo = await page.evaluate(() => {
    // eslint-disable-next-line no-undef
    const panelEl = document.getElementById('feedsieve-article-panel');
    return {
      outline: [...(panelEl?.querySelectorAll('ol li button') ?? [])].map((b) =>
        b.textContent?.trim(),
      ),
      stats: panelEl?.querySelector('.fs-ap-stats')?.textContent?.trim() ?? '',
      themeAttr: globalThis.document.documentElement.getAttribute('data-feedsieve-theme') ?? '',
      computedBg: panelEl ? globalThis.getComputedStyle(panelEl).backgroundColor : '',
    };
  });
  assert.deepEqual(articleInfo.outline, ['第一章 背景', '1.1 协议变更', '细节说明']);
  assert.match(articleInfo.stats, /\d+\s*字/);
  assert.equal(articleInfo.themeAttr, 'light');
  assert.match(articleInfo.computedBg, /^rgba?\(247,\s*247,\s*245/);

  // === 5. 弹窗 / 侧边栏全视图渲染检查 ===
  const popup = await context.newPage();
  popup.on('pageerror', (err) => pageErrors.push(`popup: ${err.message}`));
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.waitForSelector('button, [role="tab"]', { timeout: 10_000 });
  const dockButtons = popup.locator('.floating-dock button');
  const dockCount = await dockButtons.count();
  assert(dockCount >= 3, `Expected popup dock items, got ${dockCount}`);
  let navCount = 0;
  for (let g = 0; g < dockCount; g++) {
    await dockButtons.nth(g).click();
    navCount += 1;
    const subButtons = popup.locator('.section-subnav button');
    const subCount = await subButtons.count();
    for (let s = 0; s < subCount; s++) {
      await subButtons.nth(s).click();
      navCount += 1;
    }
  }
  await popup.locator('.nav-settings').click();
  await popup.waitForSelector('.masthead-back', { timeout: 5_000 });
  navCount += 1;
  await popup.locator('.masthead-back').click();
  assert.deepEqual(pageErrors, []);

  console.log(
    JSON.stringify({
      scenario: 'redesign-2026-12-full-e2e-and-popup',
      version: manifest.version,
      coverage: [
        'streaming-ssr-self-destruct-and-ssrPending',
        'bare-post-api-x-com-graphql-relay-2026-12',
        'embedded-tweet-frame-quote-isolation',
        'snowflake-time-without-time-tag',
        'double-span-button-tabs-home-and-profile',
        'calm-mode-generic-views-semibold-followers-sticky-count',
        'sidebar-clean-you-might-like-todays-news-and-channels',
        'share-menu-xds-svg-fill-link-clean-bridge-lazy-tweet-card',
        'light-crm-dom-self-fallback-and-lazy-note-editor',
        'following-query-passive-sync-degradation',
        'native-textarea-reply-dialog-and-collapsed-inline',
        'lexical-article-editor-lazy-chunk',
      ],
      navTabsChecked: navCount,
      pageErrors,
      passed: true,
    }),
  );
} finally {
  await context.close();
  rmSync(temp, { recursive: true, force: true });
}
