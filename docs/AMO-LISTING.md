# AMO 上架材料（0.24.0）

2026-11-02 已按本文件提交 **0.13.2**；**0.15.0 已通过审核上线**，2026-11-08 提交 **0.18.0**（附源码包），2026-12-09 提交 **0.20.0**（附源码包），2026-12-16 更新至 **0.22.1**（附源码包），2026-12-20 准备更新至 **0.24.0**（附源码包）：<https://addons.mozilla.org/zh-CN/firefox/addon/feedsieve-fuluwa/>。slug 为 `feedsieve-fuluwa`，名称为「FeedSieve 福滤娃」。

官方 Firefox 条目使用 Gecko ID `feedsieve-official@feedsieve.win`。AMO 上已有的
`feedsieve@feedsieve.local` / 0.8.2 条目是第三方转载，`feedsieve@feedsieve.win`
也被对方占成了非公开条目（上传时报重复 ID），所以官方另用 `-official` 地址；
提交时不要选择「更新已有条目」，而是新建条目。

## 名称

使用：`FeedSieve 福滤娃`

如果 AMO 因已有同名条目要求区分，再临时加后缀：`FeedSieve 福滤娃（官方）`。

## 简短描述

```text
开源的 X (Twitter) 信息流净化与创作分析工具：识别标注垃圾与 AI 账号、一键原生拉黑；提供热帖榜、博主洞察与排行、创作者数据分析及定时发帖辅助。
```

## 详细描述

```text
FeedSieve（福滤娃）是一款开源的 X（Twitter）信息流净化与创作分析浏览器扩展，集内容发现、博主研究、创作者数据分析、排期发布与垃圾账号过滤于一体。界面采用「发现 · 创作 · 屏蔽」三栏结构，所有功能模块均可按需单独开关。扩展仅读取 X 已加载到页面的公开内容，不自动代刷、不额外请求 X 接口，不收集账号密码或登录凭证。

【发现：热帖与博主洞察】
· 推文实时指标：在推文右上角展示曝光流速、作者量级与破圈倍数，点击可展开单帖实时洞察浮层，查看详细互动构成与传播指标；同时支持在时间线原位恢复曝光量显示。
· 热帖榜：汇总你浏览过的高速升温帖子与社区全站热榜，支持按热度、回复机会、收藏数等维度排序与语言筛选。
· 博主排行榜与主页洞察：未停留在具体主页时展示「全站 / 我看过的」博主排行榜，支持按中位浏览、破圈、爆款率、收藏率与粉丝排序；点击任意博主即可在侧边栏预览其 365 天创作热力图、中位基线、爆款倍率、内容形式与时段规律，并支持导出 CSV、Markdown 完整报告、复制 Top 20 给 AI 及生成洞察分享图。
· 本地私密备注与历史对话：支持为任意账号添加仅存本机的备注名与标签，并一键直达 X 原生搜索查看双方历史对话。

【创作：数据分析、排期与写作辅助】
· 创作概览与内容漏斗：被动读取 X 创作者工作室原生数据（按登录账号隔离，仅保存在本机绝不上传），提供 15 项转化指标、4 步转化漏斗、回复曝光占比诊断、个人 RPM 区间校准与 365 天创作战报分享卡。
· 定时排期与长文辅助：提供周视图与日时间线排期台，支持按受众活跃时段推荐发帖窗口，发帖框一键填入下一空档（Alt+N）；X 文章编辑器粘贴 Markdown 自动排版并附带字数、阅读时长与大纲；支持在视频后台还原推文标题。

【屏蔽：垃圾账号、AI 回复识别与静音词】
· 垃圾账号识别与原生拉黑：对疑似垃圾及引流账号标注醒目提示与判定理由，正文原样保留；支持一键或批量调用 X 原生拉黑，跨设备同步生效，自动保护已关注账号，误标可随时撤销。社区黑名单、官方词库与白名单均公开公示并带数字签名。
· AI 回复识别：点击回复旁的检测图标即可基于近期公开回复评估 AI 特征并查看社区投票共识，支持在评论区标记或折叠。
· 静音词与界面净化：直接同步管理 X 账号静音词；提供高级搜索常驻频道、分享链接去追踪、推文精美卡片图、一键原图/最高码率 MP4/GIF 下载、串推纯净阅读导出、账号属地与透明度徽章、本地自定义过滤规则、端侧内联翻译（Firefox 不支持内置 `Translator` API 时按目标语言点击打开 `fixupx.com/.../zh` 或 `/en` 预览）及「静心模式（隐藏全站计数）」等工具。

【隐私与开源】
· 仅处理浏览器页面已加载的公开数据，创作者后台数据与私密备注严格保存在本机，绝不上传。
· 社区热榜、博主众包与 AI 识别均可单独关闭；开启「仅本地运行」后不向任何服务器发送或拉取数据。
· 完整隐私政策：https://github.com/realchendahuang/feedsieve/blob/main/PRIVACY.md
· MIT 协议开源，全部代码与治理规则公开：https://github.com/realchendahuang/feedsieve

适用范围：x.com。仅标注提示，不私自隐藏原帖，所有屏蔽操作均可撤销。
```

## Listing 字段

- 类别：Privacy & Security（隐私与安全）
- 标签：`twitter`, `x`, `social media`, `privacy`, `blocklist`
- 许可证：MIT
- 主页：https://feedsieve.win/
- 支持：https://github.com/realchendahuang/feedsieve/issues
- 隐私政策：https://github.com/realchendahuang/feedsieve/blob/main/PRIVACY.md
- 平台：仅桌面 Firefox（不勾 Android）
- 最低版本：Firefox 140

## 数据收集声明

manifest 声明四类，AMO 表单按此勾选：

- websiteContent（网站内容）
- websiteActivity（用户活动）
- personallyIdentifyingInfo（唯一标识 / 公开账号信息）
- authenticationInfo（认证信息：仅在你点击拉黑时从页面 Cookie 读取 ct0，随请求发给 x.com 本身，不发给 FeedSieve）

## 审核员说明

```text
FeedSieve is an open-source X (x.com) assistant. The submitted package is built
from the bundled full-source archive with:

  pnpm install --frozen-lockfile
  pnpm --filter @feedsieve/extension build:firefox

Build output matches the submitted zip byte-for-byte.

- The extension only runs on x.com (host permission https://x.com/*). No host
  permission is requested for api.x.com or api.feedsieve.win.
- It talks to the project's own API at https://api.feedsieve.win via CORS;
  no host permission is requested for it.
- Zero remote code: all JavaScript ships inside the submitted package. Heavy
  content-script UI modules are split into self-contained local ES module
  chunks loaded on demand via browser.runtime.getURL('/chunks/<file>') in
  apps/extension/src/lib/content/lazy-chunk.ts, enforced by a strict closed
  allowlist:
    1. chunks/lazy-ai-check.js
    2. chunks/lazy-article-editor.js
    3. chunks/lazy-media-download.js
    4. chunks/lazy-note-editor.js
    5. chunks/lazy-post-insight.js
    6. chunks/lazy-search-assist.js
    7. chunks/lazy-thread-reader.js
    8. chunks/lazy-tweet-card.js
  web_accessible_resources is narrowed strictly to ["chunks/lazy-*.js"] for
  https://x.com/* only; popup and unrelated chunks are not exposed.
- The `downloads` permission is used solely when the user explicitly clicks the
  download icon on a post, calling browser.downloads.download directly against
  pbs.twimg.com / video.twimg.com into a local `FeedSieve/` subfolder. No extra
  host_permissions are requested; the background enforces sender verification,
  a strict domain allowlist, and filename sanitization (path-traversal guard).
- Inline translation prefers the browser's built-in on-device Translator API.
  On Firefox builds where the built-in Translator API is unavailable, it never
  makes silent external requests — it simply prompts and opens
  `fixupx.com/.../zh` or `/en` (by target language) in a new tab on explicit
  user click.
- Account origin cache (`accountOriginCacheV1`, 14-day LRU) and custom local
  filter rules (`customFilterRulesV1`, `mark`/`fold` only, never auto-block)
  remain strictly local with zero uploads.
- On 2026-12 x-web (including the 2026-12-20 build using `kind:0,value`
  streaming JSON payloads), initial page data is streamed inside inline SSR
  <script> tags. The read-only MAIN world bridge extracts already-loaded public
  metrics and author metadata via read-only DOM observation and JSON.parse only
  (skipping non-JSON plain values) — it never executes scripts, mutates page
  runtime state, or sends extra requests.
- AI-flavor check runs only after an explicit click, sends up to 20 public
  replies of one account to the project API, which forwards the text once to a
  third-party language-model service for scoring. Details are in PRIVACY.md.
- Scheduling, article editing, tweet card PNG rendering (local Canvas 2D;
  static media loaded directly from pbs/abs/abs-0.twimg.com without cookies),
  saved search channels, private account notes, and passive interaction memory
  are strictly local; the extension never confirms, posts, or publishes on the
  user's behalf.
- This is the official listing published by the project author
  (feedsieve-official@feedsieve.win). The older FeedSieve 0.8.2 listing under
  another account (feedsieve@feedsieve.local) is a third-party redistribution
  and is not maintained by the project.
```

## 截图

已生成并随 0.13.2 上传到 AMO（1280×800，2026-11-02）：

- `assets/store/amo/screenshot-1.png` — 热帖：哪条正在火，一眼看到
- `assets/store/amo/screenshot-2.png` — 主页洞察：打开任何博主，看透他的爆款
- `assets/store/amo/screenshot-3.png` — 清理：黄推和引流号，只框不藏
- `assets/store/amo/screenshot-4.png` — 发帖：写帖、排期，一条龙

截图里的账号均已换成 `demo_creator` / `demo_ai_blog` 等示例账号，不含真实第三方账号。
