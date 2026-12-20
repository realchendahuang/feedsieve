/**
 * Parameterized 2026-12 no-data-testid X.com DOM fixtures across all 3 X themes:
 * - light (#ffffff)
 * - dim   (#15202b)
 * - dark  (#000000)
 */

export const X_THEMES = {
  light: {
    name: 'light',
    dataTheme: 'light',
    bg: '#ffffff',
    fg: '#0f1419',
    sub: '#536471',
    border: '#eff3f4',
    surface: '#f7f9f9',
  },
  dim: {
    name: 'dim',
    dataTheme: 'dim',
    bg: '#15202b',
    fg: '#f7f9f9',
    sub: '#8b98a5',
    border: '#38444d',
    surface: '#1e2732',
  },
  dark: {
    name: 'dark',
    dataTheme: 'dark',
    bg: '#000000',
    fg: '#e7e9ea',
    sub: '#71767b',
    border: '#2f3336',
    surface: '#16181c',
  },
};

export const SSR_POST_ID = '2130300000000000010';
export const CLEAN_POST_ID = '2130300000000000020';

function escapeInlineJsonScript(obj) {
  return JSON.stringify(JSON.stringify(obj)).replaceAll('</', '<\\/');
}

function baseCss(theme) {
  return `
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background-color: ${theme.bg};
      color: ${theme.fg};
      display: flex;
      justify-content: center;
      gap: 24px;
      padding: 16px;
    }
    body > header { width: 220px; flex: none; }
    body > main { width: 600px; flex: none; border: 1px solid ${theme.border}; border-radius: 12px; }
    body > aside { width: 320px; flex: none; }
    .outer-card, #focal-post, .profile-card { padding: 14px 16px; border-bottom: 1px solid ${theme.border}; }
    .x-avatar img { width: 40px; height: 40px; border-radius: 50%; background: #64748b; display: block; }
    a { color: inherit; text-decoration: none; }
    .text-secondary { color: ${theme.sub}; font-size: 14px; }
    .text-primary { font-size: 15px; line-height: 1.45; margin-top: 4px; }
    .font-semibold { font-weight: 700; color: ${theme.fg}; }
    .flex { display: flex; }
    .flex-col { flex-direction: column; }
    .items-center { align-items: center; }
    .items-start { align-items: flex-start; }
    .justify-between { justify-content: space-between; }
    .gap-1 { gap: 4px; }
    .gap-2 { gap: 8px; }
    .gap-3 { gap: 12px; }
    .min-w-0 { min-width: 0; }
    #search-capsule {
      display: flex;
      align-items: center;
      border: 1px solid ${theme.border};
      border-radius: 999px;
      padding: 8px 12px;
      margin-bottom: 14px;
      background: ${theme.surface};
    }
    #search-capsule input { border: 0; background: transparent; color: ${theme.fg}; flex: 1; outline: none; }
    button { cursor: pointer; background: transparent; border: none; color: ${theme.sub}; font: inherit; }
  `;
}

export function buildSsrHomePayload(nowMs = Date.now()) {
  return {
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
                            created_at_ms: nowMs - 2 * 3600_000,
                            full_text:
                              'SSR 首屏直出热门推文，用于验证流速、悬浮卡与四标签单帖洞察。',
                          },
                          media_entities2: [
                            {
                              type: 'photo',
                              media_url_https: 'https://pbs.twimg.com/media/ssr_e2e.jpg',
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
                                verification: { is_blue_verified: true, verified_type: 'Blue' },
                                relationship_counts: { followers: 88_000, following: 150 },
                                tweet_counts: { tweets: 1_200 },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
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
                            favorite_count: 310,
                            retweet_count: 44,
                            reply_count: 18,
                            quote_count: 5,
                            bookmark_count: 88,
                          },
                          details: {
                            created_at_ms: nowMs - 90 * 60_000,
                            full_text: '今天读了一篇很好的架构实践文章，分享一下核心权衡。',
                          },
                          core: {
                            user_results: {
                              result: {
                                rest_id: '10020',
                                core: {
                                  screen_name: 'clean_author',
                                  name: 'Clean Author',
                                  created_at_ms: Date.parse('2023-03-01T00:00:00Z'),
                                },
                                verification: { is_blue_verified: true, verified_type: 'Blue' },
                                relationship_counts: { followers: 56_000, following: 180 },
                                tweet_counts: { tweets: 840 },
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
}

export function buildUserRepliesPayload(nowMs = Date.now()) {
  return JSON.stringify({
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
          relationship_counts: { followers: 25_000, following: 120 },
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
                            views: { count: String(12_000 * idx) },
                            counts: {
                              favorite_count: 110 * idx,
                              retweet_count: 12,
                              reply_count: 6,
                              quote_count: 1,
                              bookmark_count: 24,
                            },
                            details: {
                              created_at_ms: nowMs - idx * 86_400_000,
                              full_text: `Alice E2E post ${idx}`,
                            },
                            core: {
                              user_results: {
                                result: {
                                  rest_id: '20001',
                                  core: {
                                    screen_name: 'alice',
                                    name: 'Creator Alice',
                                    created_at_ms: Date.parse('2023-01-01T00:00:00Z'),
                                  },
                                  relationship_counts: { followers: 25_000, following: 120 },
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
}

function tweetCard2026({
  id,
  handle,
  name,
  postId,
  body,
  likes = 12,
  views = '4.2K',
  verified = true,
}) {
  const badge = verified
    ? '<svg aria-hidden="true" width="14" height="14"><use href="#icon-verified-premium-color"></use></svg>'
    : '';
  return `
    <div data-navigation-stop="" id="${id}" class="outer-card">
      <a aria-hidden="true" href="/${handle}/status/${postId}"></a>
      <article class="flex flex-col gap-1">
        <div class="flex gap-2">
          <div class="relative flex w-10 shrink-0 flex-col items-center self-stretch">
            <div data-post-avatar="true"><div class="size-10"></div></div>
          </div>
          <div class="flex min-w-0 flex-1 flex-col gap-2" style="flex:1;">
            <div class="flex items-start justify-between gap-2">
              <div class="x-middot-group max-w-full text-body font-normal text-secondary min-w-0 flex items-center gap-1">
                <div class="flex items-center gap-2">
                  <a class="x-link" href="/${handle}">
                    <div class="x-avatar"><img alt="@${handle}" src="https://pbs.twimg.com/profile_images/206/${handle}_normal.jpg" /></div>
                  </a>
                  <span class="flex items-center gap-1">
                    <a class="x-link" href="/${handle}"><div class="font-semibold">${name}</div></a>
                    ${badge}
                  </span>
                  <span><a class="x-link" href="/${handle}"><span>@${handle}</span></a></span>
                </div>
                <span><a class="x-link" href="/${handle}/status/${postId}">2h</a></span>
              </div>
              <div class="flex shrink-0 items-center gap-1">
                <button type="button" data-slot="xds-menu-trigger" aria-label="更多">···</button>
              </div>
            </div>
            <div class="max-w-full text-body font-normal text-primary whitespace-pre-wrap letterforms-chirp wrap-anywhere" dir="auto"><span>${body}</span></div>
            <div role="group" aria-label="${likes} 点赞、${views} 次观看" class="flex items-center justify-between" style="margin-top:6px;">
              <div data-engagement-action="reply"><button type="button" class="x-engagement-button" aria-label="回复">💬</button></div>
              <div data-engagement-action="retweet"><button type="button" data-slot="xds-menu-trigger" aria-label="转帖">🔁</button></div>
              <div data-engagement-action="like"><button type="button" aria-label="${likes} 次点赞。点赞"><span class="x-engagement-pill"><span class="x-animated-count-visual">${likes}</span></span></button></div>
              <div data-engagement-action="generic"><button type="button" class="x-engagement-button" aria-label="${views} views"><span class="x-animated-count-visual">${views}</span></button></div>
              <div class="flex items-center">
                <button type="button" data-engagement-action="share" data-slot="xds-menu-trigger" aria-label="分享"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"><use href="#icon-share"></use></svg></button>
              </div>
            </div>
          </div>
        </div>
      </article>
    </div>`;
}

export function buildXHomeHtml(
  themeKey = 'light',
  { extraSpamCount = 1, nowMs = Date.now() } = {},
) {
  const theme = X_THEMES[themeKey] ?? X_THEMES.light;
  const ssrPayload = buildSsrHomePayload(nowMs);
  const extraSpamCards = Array.from({ length: extraSpamCount }, (_, idx) =>
    tweetCard2026({
      id: `card-spam-${idx}`,
      handle: idx === 0 ? 'spammer_x' : `spam_extra_${idx}`,
      name: idx === 0 ? '广告引流号' : `同城引流号 ${idx}`,
      postId: `213030000000000010${idx}`,
      body: `全国空降同城上门 福利主页自取 178926631852${idx}`,
    }),
  ).join('');

  return `<!doctype html><html data-theme="${theme.dataTheme}"><head><style>${baseCss(theme)}</style></head><body style="background-color:${theme.bg};color:${theme.fg};">
    <script data-ssr-self-destruct="1" data-tsr-stream-part="">
      ($R=>$R[45].next($R[46]={kind:1,requestId:4,key:"ssrHomeQuery{}",result:$R[47]={kind:0,value:${escapeInlineJsonScript(ssrPayload)}}}))({45:{next(){}}});
      document.currentScript.remove();
    </script>
    <header>
      <nav>
        <button type="button" id="account-switcher" class="flex items-center gap-2">
          <div class="x-avatar"><img alt="@self_reader" src="https://pbs.twimg.com/profile_images/206/self_normal.jpg" /></div>
          <span>Self Reader</span>
          <span>@self_reader</span>
        </button>
      </nav>
    </header>
    <main>
      <div role="tablist" id="home-tabs" class="flex gap-2" style="padding:10px 16px;border-bottom:1px solid ${theme.border};">
        <button type="button" role="tab" id="tab-foryou" data-active="">
          <span aria-hidden="true" class="invisible" style="display:none;">为你推荐</span>
          <span>为你推荐</span>
        </button>
        <button type="button" role="tab" id="tab-following">
          <span aria-hidden="true" class="invisible" style="display:none;">正在关注</span>
          <span>正在关注</span>
        </button>
      </div>
      ${tweetCard2026({
        id: 'card-ssr',
        handle: 'ssr_creator',
        name: 'SSR Creator',
        postId: SSR_POST_ID,
        body: 'SSR 首屏直出热门推文，用于验证流速、悬浮卡与四标签单帖洞察。',
        likes: 420,
        views: '92K',
      })}
      ${extraSpamCards}
      ${tweetCard2026({
        id: 'card-clean',
        handle: 'clean_author',
        name: 'Clean Author',
        postId: CLEAN_POST_ID,
        body: '今天读了一篇很好的架构实践文章，分享一下核心权衡。',
        likes: 310,
        views: '48K',
      })}
    </main>
    <aside role="complementary" id="shared-sidebar">
      <form role="search">
        <div data-slot="xds-combobox-input-group" id="search-capsule">
          <input type="search" aria-label="搜索" placeholder="搜索 X" />
        </div>
      </form>
      <div id="sidebar-stack">
        <section role="region" id="trends-region"><h2 role="heading">有什么新鲜事</h2><div>趋势条目</div></section>
      </div>
    </aside>
    <script>
      window.__escapeHits = 0;
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') window.__escapeHits += 1;
      });
      document.querySelectorAll('[data-engagement-action="share"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          document.querySelectorAll('[data-slot="xds-menu-content"]').forEach((m) => m.remove());
          const article = btn.closest('article');
          const link = article?.querySelector('a[href*="/status/"]')?.getAttribute('href') || '/clean_author/status/${CLEAN_POST_ID}';
          const menu = document.createElement('div');
          menu.setAttribute('data-slot', 'xds-menu-content');
          menu.style.cssText = 'position:fixed;right:24px;top:24px;z-index:999;background:${theme.surface};border:1px solid ${theme.border};border-radius:12px;padding:6px;';
          menu.innerHTML =
            '<div role="menuitem" data-slot="xds-menu-item" id="xds-copy"><span class="relative shrink-0"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"><use href="#icon-link"></use></svg></span><div class="relative min-w-0 flex-1">通过聊天发送</div></div>';
          menu.querySelector('#xds-copy').addEventListener('click', () => {
            void navigator.clipboard.writeText('https://x.com' + link + '?s=20&t=track123').catch(() => undefined);
          });
          document.body.appendChild(menu);
        });
      });
    </script>
  </body></html>`;
}

export function buildXDetailHtml(themeKey = 'light') {
  const theme = X_THEMES[themeKey] ?? X_THEMES.light;
  return `<!doctype html><html data-theme="${theme.dataTheme}"><head><style>${baseCss(theme)}</style></head><body style="background-color:${theme.bg};color:${theme.fg};">
    <main>
      <article id="focal-post" class="flex flex-col gap-2">
        <div class="flex items-center gap-2">
          <a href="/focal_op"><strong class="font-semibold">主帖作者</strong></a>
          <span class="text-secondary">@focal_op</span>
        </div>
        <div class="text-primary">这是一个讨论工程架构与扩展体验的主帖。</div>
        <div class="text-secondary"><a href="/focal_op/status/2130400000000000001">上午10:00 · 2026年12月8日</a></div>
        <div role="group" class="flex gap-2">
          <div data-engagement-action="reply"><button type="button" aria-label="回复">💬</button></div>
        </div>
      </article>
      ${tweetCard2026({
        id: 'reply-ai',
        handle: 'ai_bot',
        name: 'AI Bot',
        postId: '2130400000000000002',
        body: '这是一条非常典型的机器人自动生成长回复内容，用来测试折叠、面板对比度与填入回复框。',
      })}
    </main>
    <script>
      document.querySelectorAll('[data-engagement-action="reply"] button').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (document.querySelector('[role="dialog"]:not(#fs-ai-panel)')) return;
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
            img.src = URL.createObjectURL(input.files[0]);
            img.alt = input.files[0].name;
            dialog.querySelector('.preview-zone').appendChild(img);
          });
        });
      });
    </script>
  </body></html>`;
}

export function buildXProfileHtml(themeKey = 'light') {
  const theme = X_THEMES[themeKey] ?? X_THEMES.light;
  return `<!doctype html><html data-theme="${theme.dataTheme}"><head><style>${baseCss(theme)}</style></head><body style="background-color:${theme.bg};color:${theme.fg};">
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
      <div class="profile-card">
        <div style="font-size:20px;font-weight:700;">Creator Alice</div>
        <div class="text-secondary">@alice</div>
        <div id="alice-follow-row" class="flex gap-2" style="margin-top:8px;">
          <a href="/alice/following"><span class="font-semibold">120</span><span> 正在关注</span></a>
          <a href="/alice/verified_followers"><span class="font-semibold">25K</span><span> 关注者</span></a>
        </div>
      </div>
      <nav><div role="tablist" id="alice-tablist" class="flex gap-2" style="padding:10px 16px;border-bottom:1px solid ${theme.border};">
        <button type="button" role="tab" aria-selected="true" data-active="">
          <span aria-hidden="true" class="invisible" style="display:none;">帖子</span>
          <span class="visible-label">帖子</span>
        </button>
        <button type="button" role="tab" aria-selected="false">
          <span aria-hidden="true" class="invisible" style="display:none;">回复</span>
          <span class="visible-label">回复</span>
        </button>
      </div></nav>
      ${tweetCard2026({
        id: 'alice-post-1',
        handle: 'alice',
        name: 'Creator Alice',
        postId: '2130700000000000001',
        body: '置顶代表作，用于验证个人主页备注胶囊实时回显。',
      })}
    </main>
  </body></html>`;
}

export function buildXArticleEditorHtml(themeKey = 'light') {
  const theme = X_THEMES[themeKey] ?? X_THEMES.light;
  return `<!doctype html><html data-theme="${theme.dataTheme}"><head><style>
    ${baseCss(theme)}
    textarea[data-article-part="title"] { width:100%; font-size:24px; font-weight:700; background:transparent; color:${theme.fg}; border:0; outline:none; padding:12px 0; }
  </style></head><body style="background-color:${theme.bg};color:${theme.fg};">
    <main style="padding:18px;">
      <textarea data-article-part="title" placeholder="Title">2026 新版 X 长文编辑器验收</textarea>
      <div data-article-part="body">
        <div contenteditable="true" role="textbox">
          <h1><span data-lexical-text="true">第一章 架构目标</span></h1>
          <p><span data-lexical-text="true">这是一段用于验收长文大纲与字数统计不截断的正文示例内容。</span></p>
          <h2><span data-lexical-text="true">1.1 主题一致性</span></h2>
          <h3><span data-lexical-text="true">细节说明</span></h3>
        </div>
      </div>
    </main>
  </body></html>`;
}

function intRange(from, to) {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

function scheduleSelectHtml(id, label, values, selected) {
  return `
    <label id="L${id}" style="margin-right:4px;">${label}</label>
    <select id="SELECTOR_${id}" aria-labelledby="L${id}">
      <option value=""></option>
      ${values.map((v) => `<option value="${v}"${v === selected ? ' selected' : ''}>${v}</option>`).join('')}
    </select>`;
}

export function buildXComposeScheduleHtml(themeKey = 'light') {
  const theme = X_THEMES[themeKey] ?? X_THEMES.light;
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();

  return `<!doctype html><html data-theme="${theme.dataTheme}"><head><style>${baseCss(theme)}
    [role="dialog"] { margin: 24px auto; width: 480px; padding: 20px; border: 1px solid ${theme.border}; border-radius: 16px; background: ${theme.surface}; }
  </style></head><body style="background-color:${theme.bg};color:${theme.fg};">
    <main>
      <div role="dialog" id="x-schedule-dialog">
        <div>将于 … 发布</div>
        <div class="all">
          <div class="date" style="margin:12px 0;display:flex;gap:8px;align-items:center;">
            ${scheduleSelectHtml(1, '月', intRange(1, 12), month)}
            ${scheduleSelectHtml(2, '日', intRange(1, 31), day)}
            ${scheduleSelectHtml(3, '年', [year + 2, year + 1, year], year)}
          </div>
          <div class="time" style="margin:12px 0;display:flex;gap:8px;align-items:center;">
            ${scheduleSelectHtml(4, '时', intRange(0, 23), 9)}
            ${scheduleSelectHtml(5, '分', intRange(0, 59), 15)}
          </div>
        </div>
        <button type="button" data-testid="scheduledConfirmationPrimaryAction">确认</button>
      </div>
    </main>
  </body></html>`;
}

export function buildXStudioContentHtml(themeKey = 'light') {
  const theme = X_THEMES[themeKey] ?? X_THEMES.light;
  return `<!doctype html><html data-theme="${theme.dataTheme}"><head><style>${baseCss(theme)}
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    th, td { padding: 10px; border-bottom: 1px solid ${theme.border}; text-align: left; }
  </style></head><body style="background-color:${theme.bg};color:${theme.fg};">
    <header>
      <nav>
        <button type="button" id="studio-account-switcher">
          <span>Self Reader</span>
          <span>@self_reader</span>
        </button>
      </nav>
    </header>
    <main style="padding:16px;">
      <h1>Content</h1>
      <div role="table" id="studio-content-table">
        <table>
          <thead><tr><th>Post</th><th>Impressions</th><th>Likes</th></tr></thead>
          <tbody>
            <tr><td>Tone UI 在 Chrome MV3 扩展里的落地实践总结</td><td>48,000</td><td>420</td></tr>
          </tbody>
        </table>
      </div>
    </main>
  </body></html>`;
}
