# AMO 上架材料（0.20.0）

2026-11-02 已按本文件提交 **0.13.2**；**0.15.0 已通过审核上线**，2026-11-08 提交 **0.18.0**（附源码包），2026-12-09 准备提交 **0.20.0**（附源码包）：<https://addons.mozilla.org/zh-CN/firefox/addon/feedsieve-fuluwa/>。slug 为 `feedsieve-fuluwa`，名称为「FeedSieve 福滤娃」。

官方 Firefox 条目使用 Gecko ID `feedsieve-official@feedsieve.win`。AMO 上已有的
`feedsieve@feedsieve.local` / 0.8.2 条目是第三方转载，`feedsieve@feedsieve.win`
也被对方占成了非公开条目（上传时报重复 ID），所以官方另用 `-official` 地址；
提交时不要选择「更新已有条目」，而是新建条目。

## 名称

使用：`FeedSieve 福滤娃`

如果 AMO 因已有同名条目要求区分，再临时加后缀：`FeedSieve 福滤娃（官方）`。

## 简短描述

```text
评论区不骚了，好帖也不漏了。黄推标出一键原生拉黑；流速与量级、热帖榜、博主爆款分析、定时排期与文章 Markdown，中文 X 副驾驶。
```

## 详细描述

```text
用了福滤娃，评论区不骚了，好帖也不漏了。

福滤娃（FeedSieve）是开源的中文 X（Twitter）刷推副驾驶：评论区里的黄推和引流号帮你标出来、一键拉黑；正在火的帖子和值得研究的博主，帮你一眼看清。

【清干净：只框不藏，拉黑交给你】
• 垃圾账号在时间线上打黄框，写明理由，推文原样保留，绝不擅自隐藏；标黄徽章带原地二次确认，手动拉黑采用居中确认弹窗防误点
• 点一下走 X 原生拉黑，手机、平板、电脑同步生效
• 关注的人与个人白名单自动保护并隐藏拉黑入口；拉错了在「已拉黑」里一键放回
• 批量拉黑有每日配额和随机间隔，遇到 X 限流立即停下
• 界面净化支持按需隐藏推荐/趋势/推广/Grok，并提供「静心模式（隐藏全站数字）」隐藏赞转评藏、浏览量与粉丝数字同时保留筛选能力

【看得准：每条帖子的热度与分享都顺手】
• 推文右上角显示每小时浏览数，正在火的变红；作者名旁显示 10 档量级和粉丝数
• 「热帖」汇总你最近在所有 X 标签页刷到的火帖，可按热度、回复机会、粉丝数、收藏数、最近刷到排序
• 「全站热榜」汇总其他用户刷到的火帖，分「飙升」和「24 小时」两个榜
• 分享菜单增强：原生「复制链接」无感去追踪参数、一键复制 fixupx / fxtwitter / vxtwitter 预览链接，以及纯本机 Canvas 一键生成 2× 推文精美卡片图

【测 AI 味：这条回复是不是 AI 写的】
• 点回复上的机器人图标，或打开博主主页的「AI 味」Tab，读取最近公开回复并给出 AI 味百分比与模型锐评
• 社区投票至少 3 票且领先才公开结论；两边持平显示「社区争议中」；报告卡支持一键填入 X 回复框（仍由你点击发送）
• 已有结论的号在评论区标「AI 味 N%」，可改成折叠或关闭

【发得顺：发帖节奏和长文写作】
• 设好集中发帖时段和每小时最多几条，系统按小时生成名额，分钟在小时内随机
• 面板「落笔」支持容量概览，点「排下一条」自动填入 X 安排表（兼容旧版与 2026-12 新版排期选择器），你只点确认
• 兼容 Draft.js 与 2026-12 新版 Lexical 文章编辑器：粘贴 Markdown 自动排版、插入本地图片、显示字数/阅读时长/大纲并自动本机备份

【挖得深：打开任意博主主页与轻 CRM】
• 爆款倍数：每条帖子的浏览是他自己中位数的几倍，3 倍以上标金色
• 爆款率、各内容形式（纯文字 / 图片 / 视频 / 引用）和发帖时段的表现；支持「补全这个博主」与主页人气行开关
• 高级搜索与常驻频道（Saved Searches）：保存常用筛选条件与滚动时间窗，在右侧栏一键切换
• 「我和 TA 的历史对话」与本地私密账号备注：一键直达原生双向搜索、被动沉淀本机互动记忆、按永久账号 ID 记录改名不丢的备注与标签（100% 存本机，支持 JSON / CSV / Obsidian Markdown 独立导出）
• 一键在 X 搜他的高赞帖、复制 Top 20 给 AI 分析、导出 CSV

【不越界】
• 只读 X 已经加载给你的数据（含 2026-12 新版 x-web 流式 SSR 首屏只读文本提取，不执行脚本、不改页面运行时），不额外请求 X；只有你主动点了「测 AI 味」或「补全这个博主」时才会滚动页面
• 热帖、主页数据、私密账号备注、互动记忆、常驻频道与文章备份存在本机，可随时清空；纯偏好配置支持导出导入
• 发帖、排期、发布文章与回复永远由你自己点最后一下
• 黑名单、词库全部公开，可在设置里分别关闭上报或一键开启「仅本地运行」

开源仓库：https://github.com/realchendahuang/feedsieve
官网：https://feedsieve.win
隐私政策：https://github.com/realchendahuang/feedsieve/blob/main/PRIVACY.md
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
  content-script UI modules are split into 5 self-contained local ES module
  chunks loaded on demand via browser.runtime.getURL('/chunks/<file>') in
  apps/extension/src/lib/content/lazy-chunk.ts, enforced by a strict closed
  5-file allowlist:
    1. chunks/lazy-ai-check.js
    2. chunks/lazy-article-editor.js
    3. chunks/lazy-note-editor.js
    4. chunks/lazy-search-assist.js
    5. chunks/lazy-tweet-card.js
  web_accessible_resources is narrowed strictly to ["chunks/lazy-*.js"] for
  https://x.com/* only; popup and unrelated chunks are not exposed.
- On 2026-12 x-web, initial page data is streamed inside inline SSR <script>
  tags. The read-only MAIN world bridge extracts already-loaded public metrics
  and author metadata via read-only DOM observation and JSON.parse only — it
  never executes scripts, mutates page runtime state, or sends extra requests.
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
