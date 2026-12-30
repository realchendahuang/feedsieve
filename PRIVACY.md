# FeedSieve 隐私政策 / Privacy Policy

生效日期：2026-09-01（2026-09-13 增补独立用户反馈样本；2026-10-30 增补本地热帖、全站热榜与本机保存的博主主页帖子；2026-10-31 增补博主主页帖子库众包、调整全站热榜上报节奏与防刷、增补 AI 味检测与规则命中上报，随 0.11.0 发布生效；2026-11-01 增补发帖排期与文章编辑（仅本机），随 0.12.0 发布生效；2026-11-01 调整 AI 味公开裁决为社区投票 + 模型判定，不再由维护者复核；2026-11-01 增补：你自己的主页公开帖子数字也参与主页帖子库众包，使用独立的每日会话编号；2026-11-02 取消主页帖子库的粉丝数门槛；2026-11-04 增补 X 原生静音词管理，首次写入前确认；2026-11-07 增补 AI 号广场：公开 AI / 疑似 AI 账号的回复摘要、节奏指标与主页公开数据，AI 味检测的回复正文保存口径相应调整；AI 味检测的判定模型换成维护者自营 goupiti 中转的 DeepSeek V4.1 Flash（非零留存），Cloudflare Clef 保留为回落；增补模型锐评（判定模型根据公开回复生成的一句话评语，公开展示）；2026-11-09 增补 AI 号广场「维护者审计收录」：公开审计理由（≤240 字）、审计分类与证据帖链接，该类条目不含模型分数与回复样本（维护者审计收录与社区/模型已公开认定为真人的账号互斥）；2026-11-11 增补：AI 味报告卡可「填入回复框」，只把本机生成的报告图放进 X 回复框，是否发送仍由用户决定；2026-11-23 增补：分享链接本地去追踪参数与预览代理域（fixupx / fxtwitter / vxtwitter）偏好，只在本机处理与写入剪贴板，不向代理域名发起任何网络请求；2026-11-24 增补本地私密账号备注（`accountNotesV1` / `accountNoteTagsV1` / `crmSettingsV1`）与被动互动记忆（`interactionMemoryV1`，按登录账号分桶），100% 仅存本机绝不上传，「历史对话」仅跳转 X 原生搜索页；2026-12-30 更新：分享菜单「推文截图」采用浏览器本机可视区无损截取与离线装裱/切片，偏好（`tweetShotPrefsV1`）仅存本机且不上传任何截图内容；2026-12-09 增补说明：2026-12 新版 x-web 首屏经流式 SSR 内联 `<script>` 载入，只读网络桥仅通过只读 DOM 观察与文本解析提取页面已加载公开指标与作者基础信息，不执行脚本、不修改页面运行时、不发额外请求；同步对齐中英文版本口径；2026-12-14 增补创作者工作室本地分析（`creatorStudioV1:<handle>` / `creatorStudioIndexV1` / `studioSettingsV1` / `studioGuideStateV1`）、365 天创作足迹热力图与离线战报卡，100% 仅存本机绝不上传，不进入全站热榜与主页众包，零后台轮询，战报卡默认隐藏收益金额；2026-12-18 增补纯 CPU 端侧被动 AI 雷达初筛（`local_only` 零联网本地初筛、在线高置信真人本地快速放行，绝不额外上传 `passiveSamples`）、本地发帖前 `Pre-Flight` 算法自检、本地活体书签与串推库（IndexedDB `feedsieve-local-v1`）与 Obsidian 单向导出、社区规则包与 Starter Pack（`/v1/packs/*` 只读静态拉取，零新增权限、仅本地标黄/折叠、绝不自动拉黑、绝不计票）、默认关闭且严格分权的本机 Local Bridge（`127.0.0.1:41973` 回环，6 位配对码 + Bearer Token，永不读传 `ct0`/Cookie、永不代发或自动互动），以及官网公共页（`/hot`、`/creators`、`/packs`）数据与索引边界说明；2026-12-20 增补一键媒体下载（`downloads` 权限，直拉 `pbs.twimg.com` / `video.twimg.com` 保存至 `FeedSieve/`，无额外主机权限）、账号属地与透明度本地缓存（`accountOriginCacheV1`，14 天 LRU 纯本机零上传，仅点击徽章且未命中时单发 1 次请求，429 熔断）、本地自定义过滤规则（`customFilterRulesV1`，仅 `mark`/`fold` 绝不自动拉黑），以及串推纯净阅读导出与浏览器端侧 `Translator` API 内联翻译（不支持时仅提示点击打开 `fixupx.com/.../zh` 或 `/en` 预览链接）；2026-12-30 精简下线：移除 X 原生静音词、创作者工作室本地分析与离线战报卡、本地活体书签（IndexedDB）与本机 Local Bridge、发帖前 `Pre-Flight` 自检、串推阅读器、端侧内联翻译、账号属地徽章缓存及 AI/主页旧报告图功能，保留无损推文长截图、一键媒体下载、本地自定义过滤规则、社区规则包与纯 CPU 端侧 AI 雷达初筛） · Contact: [GitHub Issues](https://github.com/realchendahuang/feedsieve/issues)

FeedSieve（福滤娃）是 X（Twitter）扩展：黄框标注垃圾账号、用户点击后执行拉黑；并基于页面已经加载的公开数据，显示帖子热度、热帖列表和博主主页分析。
本政策说明它处理什么数据、什么数据出设备、什么数据绝不出设备。

Firefox 版通过 `browser_specific_settings.gecko.data_collection_permissions` 声明与本文相同的数据用途（websiteContent / websiteActivity / personallyIdentifyingInfo / authenticationInfo）；两个浏览器的口径一致。

---

## 中文

### 只在本地处理（绝不出设备）

- X 页面内容：推文文本、昵称、简介、链接 —— 在本地用于识别垃圾账号；用户处理后的有限证据按下述授权上传。
- 识别结果与动作记录：标注、拉黑、撤销、白名单、本地统计，以及你自定义的关键词规则、对官方预置词包的订阅/启停状态和最近一次校验通过的公开词库版本缓存。例外：官方规则打黄框的账号会按下文第 10 条匿名上报（可单独关闭）。
- 你的 X 关注列表：用于形成每个用户自己的「关注保护」名单，只保存在浏览器本地，绝不作为白名单或抢救票上传。
- X 登录凭证（ct0 / bearer）：仅在你点击拉黑/撤销时从页面 Cookie 读取 `ct0`，随该次请求发给 x.com 本身；不存储、不写日志、不发送给 FeedSieve 或任何第三方。
- 浏览历史（访问过哪些网址）、私信、密码：不收集。开启「参与全站热榜」时会上传你刷到的公开帖子指标，见下文第 7 条；你打开过的博主主页的公开帖子数字按第 8 条共享。
- 帖子公开指标与作者公开资料：你浏览 X 时页面已经加载的帖子浏览数、互动数、发布时间、正文前 1000 字、作者名称、头像地址、粉丝数，用于在本地显示流速、量级和「热帖」列表。在 2026-12 新版 x-web 上，首屏公开数据经流式 SSR 内联 `<script>` 载入，只读网络桥仅通过只读 DOM 观察与文本解析提取页面已加载的公开指标与作者基础信息（不执行脚本、不修改页面运行时、不发额外请求）。多个 X 标签页的数据会在扩展后台合并，只保存在浏览器的会话内存里（`storage.session`），关闭浏览器即清空；扩展不会为此额外请求 X。开启「参与全站热榜」时，其中一部分按下文第 7 条上传。
- 博主主页的帖子：你在 X 上打开过的博主主页，扩展会保存你浏览时页面已经加载的这个博主的公开帖子和公开资料（各项计数、发帖时间、正文前 1000 字、帖子类型），用于「主页」视图显示他的爆款和规律。保存在本机（`storage.local`，不设数量上限、不淘汰），其中的公开帖子数字按下文第 8 条与其他用户共享。扩展不会主动替你滚动页面，也不会额外请求 X；只有你在「主页」视图里点「补全这个博主」时，才会一路向下滚动让 X 自己加载更多帖子（正常几十秒，页面异常时最多 10 分钟，随时可停）。可随时在「设置 → 清空主页数据」删除本机数据。
- 发帖排期与文章编辑：你设的发帖时间表、扩展在 X「草稿 › 预排期」页面和你新建 / 修改 / 删除预排期帖子时顺带读到的已排期帖子（ID、发布时间、正文前 280 字、图片数、图片缩略图地址），以及你在 X 文章编辑器里粘贴或导入的 Markdown、文章编辑时自动存的备份（标题和正文的 Markdown，每篇 5 个版本、最多 30 篇），都只在本机处理（`storage.local`），不上传到 FeedSieve 服务器，可在面板里删除。面板显示缩略图时会从 X 的图片 CDN（`pbs.twimg.com` / `video.twimg.com`）加载图片，不经过 FeedSieve 服务器。扩展只在你打开 X 自带的「安排表」时填入快捷时间，不替你写帖、点「确认」「预排期」「发布」，也不为此额外请求 X 的接口。
- 分享链接与预览代理偏好：本地保存原生「复制链接」的追踪参数清理策略与聊天预览代理域名偏好（`shareSettingsV1`，`storage.local`），不上传。扩展只在你点击 X 原生菜单项瞬间临时清洗写入剪贴板的 X URL，或在点击分享菜单的预览链接项时将规范 URL 字符串写入剪贴板；不读取你的剪贴板内容，也不向 `fixupx.com` / `fxtwitter.com` / `vxtwitter.com` 等代理域名发起任何网络请求。
- 推文长截图：在分享菜单点击「推文截图」时，扩展仅在当前标签页调用浏览器原生可视区截屏接口在本地完成无损裁剪、拼接、装裱与可选智能切片，并直接写入剪贴板或保存 PNG，绝不上传推文正文或截图到 FeedSieve 或任何第三方服务器；样式偏好（外框主题、纯净去痕、路人打码、原帖链接、二维码、自动展开开关，键名 `tweetShotPrefsV1`）仅保存在本机 `storage.local` 并可随个人配置导入导出，零新增权限、零额外 X 接口请求。
- 高级搜索与常驻频道（Saved Searches）：你在高级搜索弹窗填写的草稿条件、保存的常驻频道（名称、颜色标、搜索条件与时间窗）以及显示开关（`searchAssist`、`searchAssistSidebarChannels`、`searchAssistPrefsV1`、`savedSearchesV1`）仅保存在本机 `storage.local`，绝不上传；扩展不会在后台轮询你的搜索结果，只在你主动点击频道或搜索按钮时跳转到 `x.com/search`（或经你主动点击打开 Google 站内搜索）。
- 本地私密账号备注与被动互动记忆：你为任意账号填写的备注名、彩色标签、认识来源（含可选的 `https://x.com/...` 来源链接）、私密备注正文及改名追踪记录（`accountNotesV1`、`accountNoteTagsV1`、`accountNotesLastExportAtV1`、`crmSettingsV1`），以及扩展在你正常浏览 X 时从页面已加载回复里被动沉淀的「我 ↔ TA」回复次数与最近最多 5 条摘录（`interactionMemoryV1`，严格按当前登录账号分桶隔离），**100% 仅保存在浏览器本机 `storage.local`**，绝不上传至 FeedSieve 或任何第三方，也不注入 X 页面脚本环境（MAIN world）。「历史对话」按钮只拼接原生 `https://x.com/search?q=...&f=live` 链接由你主动点开，扩展不替你发后台搜索请求。账号备注采用独立导出/导入（JSON / CSV / Obsidian Markdown），不随个人偏好配置打包；本地互动记忆可随时在「调校 › 数据与隐私」一键清空（不影响已保存的私密备注）。
- 纯 CPU 端侧被动 AI 雷达初筛：AI 味检测在读取公开回复样本后，先在本机运行纯 CPU 规则初筛（评估回复延迟、正文长度分布、昼夜活跃熵与模板重复度）：高置信明显真人直接本地快速放行以减少云端模型调用；在「仅本地运行」（关闭自动贡献）模式下，完全零网络请求即可给出本地初筛参考结论；无论在线还是离线，用于本地初筛的丰富样本（`passiveSamples`）**绝不额外上传**至云端（详见下文第 9 条）。
- 个人配置备份：只有你点击「导出个人配置」或选择文件导入时，扩展才会在本机创建或读取 JSON 文件。它仅含自定义关键词、自定义过滤规则、官方词库开关、界面语言、社区名单显示偏好以及界面净化、模块总开关、发帖节奏/编辑器开关、高级搜索表单偏好与常驻频道、主页展示开关、账号备注显示偏好（不含备注内容）、AI 味显示偏好、分享链接偏好和推文截图偏好；不含登录态、安装 ID、黑白名单、关注保护、私密账号备注、本地互动记忆、已排期帖子、文章备份、历史、队列、统计或名单上传授权。该功能不会自动上传文件或内容。

### 仅存本机的新增能力（2026-12-20）

- **一键媒体下载（`downloads` 权限）**：仅在你主动点击推文底部下载图标时，由后台调用浏览器原生 `browser.downloads.download` 直拉 `pbs.twimg.com` / `video.twimg.com` 保存至本机 `FeedSieve/` 子目录，不经 FeedSieve 服务器，不后台自动下载，不申请额外主机权限；后台严格校验扩展来源、域名白名单与文件名（防路径穿越）。
- **自定义过滤规则（`customFilterRulesV1`）**：仅在本机保存并执行，动作严格限定标黄（`mark`）或温和折叠（`fold`），豁免自己/已关注/白名单，绝不自动拉黑、绝不计票。

### 离开设备的数据

**1. 社区名单同步（无你的任何数据）**
扩展从官方 API `api.feedsieve.win` 下载社区名单快照（黑名单与验证正常白名单，JSON，经 SHA-256 校验与发布者签名验证），最多每 30 分钟检查一次；有新版本时优先只下载两版之间的增量，套在本机已验证的旧版上，重建出的全文必须与签名清单里的 SHA-256 一致，否则改下载全量。该请求不包含你的任何个人数据。

**1.1 社区规则包与 Starter Pack（`/v1/packs/*`，无你的任何数据）**
扩展通过既有官方域名 `feedsieve.win` 的只读静态接口（`/v1/packs/index.json`、`/v1/packs/:id`，带 ETag 304 缓存）按需拉取经开源 PR 审阅、封闭被动 Schema、ReDoS 静态守卫与 SHA-256 门禁校验的公开规则包与关注清单（Starter Pack）。该过程**零新增扩展权限**，请求不携带你的安装 ID、订阅偏好或任何个人数据。你订阅的过滤规则包仅在本机生效且严格限定为标黄（`mark`）或温和折叠（`fold`），自动豁免已关注与白名单账号，**绝不自动拉黑、绝不计入社区举报票数或反馈样本**；Starter Pack 仅作公开策展参考，绝不自动关注。

**2. 黑白名单上传（默认开启，可一键关闭）**
开启「名单上传」时，扩展同步你明确维护的本地黑名单和白名单，包括升级前已保存在本机的历史记录。它不上传仅仅浏览过、仅仅被标注但未处理的账号（被官方规则标注的账号另按第 10 条匿名上报，不是票）；也不上传关注保护名单、你的自定义关键词或官方词库的订阅/启停状态。公开词库下载不携带安装 ID、X 账号、浏览历史或自定义词；由关键词触发的拉黑不会回灌成社区举报票，但其显式操作证据可进入下述独立待审样本池；直接执行「社区清理」产生的批量拉黑同样只记录在本机。

- 黑名单：`handle`（对方账号名）、可选 `x_user_id`、分类、话术指纹单向哈希、外链 hostname（最多 5 个），以及拉黑时刻的判定材料——命中那条推文的原文（截 500 字）、作者昵称与简介原文。这些内容本来就是你拉黑动作发生时公开发布的 X 内容，随票上传用于官方反滥用分析与误报治理，只在「名单上传」开启时发送，且不含你尚未处理的浏览内容。
- 白名单：`handle`、可选 `x_user_id`、当时的检测来源、规则 ID 与检测理由（旧记录可能只有 handle）
- 两者共同携带：本机随机安装 ID 与扩展版本号；服务端只保存安装 ID 的加盐哈希，以及用于反刷日限流的 IP 加盐哈希和用于多网段独立性校验的网段（IPv4 `/24`、IPv6 `/48`）加盐截断哈希，绝不保存原始或完整 IP

同一安装对同一账号只保留一个当前判断，后一次“拉黑 / 白名单”覆盖前一次。本地名单删除后会撤回当前票；原始上报证据仍用于误标审计，直到你提出服务器数据删除请求。关闭「名单上传」后完全不发送。

**3. 贡献统计查询**
仅当本机曾上报过（存在安装 ID）时，打开扩展面板会查询你的累计贡献数。请求经 POST body 发送安装 ID，返回纯数字。从未上报过的设备不产生此请求。

**4. 抢救票（显式动作）**
你认为误伤并点击「抢救」时，上报 `handle`、可选 `x_user_id`、误标规则证据与安装 ID，并作为当前负标签计票；服务端只保存安装 ID 的加盐哈希、IP 日限流哈希与网段（IPv4 `/24`、IPv6 `/48`）加盐截断哈希。

**5. 关键词贡献（显式动作）**
你在关键词页点击「贡献给官方词库」（或在官网词库页提交）时，上传你主动挑选的短语与安装 ID（网页通道为加盐哈希后的 IP）。短语进入维护者人工审阅队列，审阅通过后才纳入官方词库；不参与黑名单计票。受每日额度限制。

**6. 独立用户反馈样本（v0.9.4）**
开启「名单上传」时，用户明确标记垃圾、采纳检测后拉黑（包括页面批量操作）、点击误标加入白名单，会保存独立事件。事件包含对方账号和可用的帖子 ID、正文（最多 4000 字符）、昵称（160 字符）、简介（1000 字符）、截断标记、证据采集与操作时间、扩展及词库版本、检测来源/规则/信号。个人用途拉黑、社区名单批量清理、普通添加白名单和仅浏览/仅检测不创建这些样本。自定义关键词正文不上传，规则 ID 脱敏。

样本由用户反馈产生，不自动当作真实内容标签，不影响社区票数。维护者经受保护的后台复核，另存结论、模板家族、招揽/导流/引用/否定等标注及审计历史；复核后的证据用于反滥用评测及未来模型研究，不公开到名单、GitHub 或模型供应商；这些样本不交给任何外部模型（AI 味检测见第 9 条，与样本无关）。网络失败保留本地独立事件，下次同步补交；关闭「名单上传」暂停采集和补交，重新开启可补交此前积压。服务器删除请求覆盖这些样本及其复核记录；关闭上传本身不删除已提交记录。

**7. 全站热榜（默认开启，可单独关闭；「仅本地运行」打开时一并停止）**
扩展默认每 15 分钟最多一次（服务器可以把间隔调长，最长 1 小时），把你正常浏览 X 时页面已经加载的、**正在火的**公开帖子（流速达到每小时 1000 次浏览）的指标发给官方 API，用来汇总「全站热帖」；其余帖子、X 标记为可能敏感的帖子不上传，上次发过且数字没怎么变的也不重发。上传字段：帖子 ID、作者 handle、昵称、头像地址、是否蓝标、粉丝数、发帖时间、正文前 280 字、第一张图片地址、浏览/点赞/转发/回复/引用/收藏数，以及观测时刻（取整到分钟）。不上传：你自己的 X 账号与帖子、受保护账号的帖子、在私信/通知/书签/列表/社群/设置页面上看到的帖子、安装 ID、Cookie 或任何 X 凭证。请求只带一个每天更换的随机会话编号（服务器加盐哈希后保存，只用于限速和「足够多人看到才上榜」的门槛），跨天无法关联。为了防止一台机器换编号刷榜，服务器把请求 IP 所在网段（IPv4 前 3 段、IPv6 前 3 组）连同当天日期加盐哈希后取前 16 位（每天换，跨天同样无法关联），和观测存在一起，用来要求上榜帖子来自不同网段；不保存完整 IP。扩展不会为此额外请求 X；上传直接从扩展后台发往官方 API，不经过 x.com 页面。服务器保存观测（含网段哈希）26 小时、帖子 48 小时后删除。

**8. 博主主页帖子库众包（默认开启；「仅本地运行」打开时一并停止）**
你打开过某个博主的主页后，扩展会从官方 API 取回其他用户已经收集到的这个博主的公开帖子数字，合并进本机；同时把你浏览时页面已经加载、服务器还没有或已经明显更新的这个博主的公开帖子数字发给官方 API（最多 15 分钟一次），让下一个打开这个主页的人直接看到。只报服务器还不知道的部分，已知的不重复上传。上传字段：帖子 ID、博主 handle、发帖时间、帖子类型（原创/回复/引用）、媒体类型、是否置顶、正文前 280 字、第一张图片地址、语言、浏览/点赞/转发/回复/引用/收藏数；博主的昵称、头像地址、是否蓝标、粉丝数、关注数、发帖数、注册时间。不上传：你自己的 X 账号信息、受保护账号的帖子、只在私信/通知/书签/列表/社群/设置页面上看到的帖子、你打开过哪些主页的记录、安装 ID、Cookie 或任何 X 凭证。上报只带一个每天更换的随机会话编号（与全站热榜的不是同一个，服务器加盐哈希后只用于每日限额，不和帖子存在一起）。你自己的主页和别人的主页一样参与：这些公开帖子数字会以上述方式上报（本人提供的数据最完整），但用另一个单独的每日会话编号，和你看其他主页的记录不在同一个会话里。取回某个博主的数据时，服务器和 Cloudflare 会和访问任何网站一样看到请求的 IP 和博主 handle，服务器不保存二者的对应关系（限额只记 IP 的加盐哈希和当天次数）；受保护账号不会去取。粉丝数不设门槛：小博主的公开帖子同样可能对以后有用。服务器按帖子去重，一条帖子只存一份。基于这份公开帖子库，服务器每 2 小时预计算一次「全站博主排行榜」（`GET /v1/profile-leaderboard`，只包含近 30 天成熟原帖达标的公开聚合指标，自动剔除社区黑名单、举报嫌疑、规则命中、已确认/疑似 AI 号、异常互关及低互动/擦边账号，不含帖子正文），供扩展在「发现 › 博主」非主页状态下展示；打开「仅本地运行」时不拉取全站榜，也不发起远程博主预览请求，只展示你在这台设备上打开过的博主。

**9. AI 味检测（显式动作；「仅本地运行」模式下仅做零联网本地初筛）**
只有你点了回复上的机器人图标、主页的「AI 味」Tab 或面板里的「开始检测 / 测测我自己」，扩展才会在那个账号的「回复」页往下翻几屏，读取 X 已经加载的这个账号最近最多 20 条公开回复及其所回复的原帖（回复截 200 字、原帖截 80 字、去掉 t.co 短链）、帖子 ID，以及页面上显示的这个账号的昵称和头像地址。扩展不会为此额外请求 X。

采样后，扩展会先在本机运行**纯 CPU 端侧被动 AI 雷达初筛**：
- 开启「仅本地运行」（关闭自动贡献）时，完全不发起任何网络请求，仅在本地基于已有样本给出初筛参考结论并存于本机；
- 在线模式下，若本地初筛对高置信明显真人触发快速放行，同样直接在本机返回结论，减少云端模型调用与每日配额消耗（你仍可手动点击「强制云端复核」绕过本地放行）；
- 需要进入云端判定时，仅将上述截断后的回复与间隔、对方 handle、本机随机安装 ID、回复涉及的不同人数（纯数字）及页面昵称/头像地址发给官方 API，**绝不额外上传 `passiveSamples` 等本地初筛样本字段**。

官方 API 把最近 10 条回复和回复间隔（不含 handle）交给判定模型服务（官方实例为维护者自营的 goupiti 中转，转发 DeepSeek V4.1 Flash 判定；该中转与上游可能保留请求内容，不是零留存；不可用时回落到 Cloudflare Workers AI 的 Clef，零留存）判定一次；分数落在灰色地带时再用后 10 条判一次。结论（AI / 疑似 / 真人、分数、参与判定的回复 ID、节奏统计、昵称、头像地址、模型锐评）按账号缓存 7–30 天。被判为 AI 或疑似 AI 的账号，服务器会另存最多 20 条参与判定的回复正文（每条最多 200 字）、原帖摘要（最多 80 字）、发帖时间和与上一条回复的间隔，用于 AI 号广场展示（只有按公开规则可以公示的账号才会展示，见第 9.1 条）；重判为真人时删除该账号已存的全部样本，证据不足时不保存。一个人测出的结论只返回给他本人：要等来自不同网段的另一个安装交来正文哈希一致的重合回复、或跨网段独立重判落在同一侧，才对所有人公开（主页 Tab、评论区标记、官网结果页 `feedsieve.win/ai/账号`、分享预览图）。公开结论由社区票和模型判定一起决定：任一方向至少 3 票、满足多网段独立性且领先，就按该方向公开；两边都达标且持平，显示「社区争议中」；不再由维护者复核，也不会因为申诉自动撤下。

你点「是 AI / 是真人」时上传对方 handle、你的选择和安装 ID（服务端按 IP 日限流只保存加盐 IP 哈希，并保存 IP 网段 IPv4 `/24` 或 IPv6 `/48` 的加盐截断哈希用于多网段独立性校验，绝不保存原始或完整 IP）。AI 票至少 3 票、满足多网段独立性且多于真人票时，账号进入社区 AI 号名单；真人票至少 3 票、满足多网段独立性且领先时，公开结论为真人并从名单撤下；两边都达标且持平显示「社区争议中」。扩展每 30 分钟最多下载一次这份名单（只含 handle、分数、是否入名单），用来在评论区标记或折叠，你可以在面板「AI 味」里关掉或改成折叠。你查过谁、自己测出的结果、投过什么只在本机另存一份（`storage.local`）。检测失败时（回复不够、太集中、你点了停止）只上报失败类型，不带账号。每个安装每天最多发起 20 次新判定。

**9.1 AI 号广场（公开展示）**
官网「[AI 号广场](https://feedsieve.win/ai)」（`feedsieve.win/ai` 与 `feedsieve.win/ai/账号`）公开展示按公开规则可以公示的 AI 号与疑似 AI 号，帮访客判断是否值得屏蔽。展示内容：

- handle、昵称、头像、结论（页面会把「疑似」单独标注，不与 AI 号混列）、模型分数、判定时间、模型锐评（由判定模型根据公开回复生成的一句话评语，只描述写法/节奏）；
- 回复节奏指标：中位回复间隔、≤90 秒回复占比、≤6 字回复占比、长度变异系数、参与判定的回复条数；
- 主页公开数据：粉丝数、关注数、发帖数、注册时间、是否蓝V。这些来自第 8 条的主页帖子库众包，没采到的显示为「未知」，不会显示成 0；
- 维护者审计收录（第三类来源，与模型判定 / 社区投票并列）：来源标注「维护者审计」、审计分类（如 AI 垃圾 / 色情引流）、公开理由（维护者逐条核对公开回复后的说明，≤240 字）与证据帖链接；这类账号没有模型分数、回复节奏指标与回复样本，单独计数，不与「AI 号」统计混在一起。社区或模型已公开认定为真人的账号不做审计收录；已有模型判定的账号只补充审计说明，不覆盖原分数；
- 社区票数（AI 票 / 真人票）与是否已进公共 AI 号名单；
- 最近的回复样本：列表页最多 3 条、账号详情页最多 12 条，每条正文最多显示 120 字（超出以省略号收尾），附原帖摘要（若有）、发帖时间、与上一条回复的间隔，以及这条回复在 X 上的链接。

这些正文都来自被判定账号自己公开发布的回复；「维护者审计收录」的说明与证据帖来自维护者的人工审计（来源如公开的「X 机器人回复审计表」），同样是公开可查的公开内容。以上内容只用来参考「是否值得屏蔽」，不构成事实认定。判定与票数口径见第 9 条，性质与救济见 [DISCLAIMER.md](https://github.com/realchendahuang/feedsieve/blob/main/DISCLAIMER.md)。服务器对每个账号最多保存 20 条回复样本，只在账号可公示时展示：判定过期后不再作为公开展示的依据；若账号靠社区「是 AI」票留在广场，则按名单口径继续展示。重判为真人时删除该账号的全部样本。屏蔽与否始终由你自己在 X 上决定，FeedSieve 不代你执行任何拉黑。

**10. 规则命中上报（默认开启，可单独关闭；「仅本地运行」打开时一并停止）**
扩展的官方规则（官方关键词词库、昵称/提及招揽、内置组合规则、社区指纹/域名）给某个账号打了黄框时，会匿名记一条，默认每 15 分钟最多上报一次：对方 handle、规则 ID、检测来源、分类、正文指纹的单向哈希、触发的帖子 ID。同一账号同一规则每天只报一次。不上传：你的自定义关键词及其命中、名单命中、正文原文、昵称和简介、你自己的 X 账号、安装 ID、Cookie 或任何 X 凭证；扩展不会为此额外请求 X。请求只带一个每天更换的随机会话编号（与全站热榜、主页帖子库的都不是同一个），服务器另存「IP 网段 + 当天日期」加盐哈希的前 16 位，用来判断命中来自不同网络；不保存完整 IP。

命中**不是投票**，永远不会单独让一个账号进入黑名单。服务器只用它：统计每条规则 14 天内的误伤率（被点「误标？」的账号 ÷ 被它标注的账号），误伤率超线的规则自动停用并随签名名单下发；给已有至少 2 张人工净票、没有误标票的账号作独立佐证（最近 7 天里某一天来自至少 3 个不同网段；网段哈希每天换，所以按天统计）；推断名单条目的分类；给维护者复核排序。服务器保存 21 天后删除。

**11. 官网公共页（`/hot`、`/creators`、`/packs`）**
官网新增的[实时热榜](https://feedsieve.win/hot)（`/hot`）、[创作者发现榜](https://feedsieve.win/creators)（`/creators`）与[社区规则包与关注清单](https://feedsieve.win/packs)（`/packs`），仅展示第 7 条既有匿名聚合的全站热帖、第 8 条既有公开预计算的创作者聚合指标（页面提供 `/lists/apply` 申请退出入口）以及开源仓库静态策展的规则包与 Starter Pack，**无任何新增客户端上报字段**。搜索引擎索引仅面向上述正向聚合与公开策展页面（空数据时自动回退 `noindex`）；黑名单个案与未达到公开条件的 AI 味检测页继续维持 `noindex`。

### 服务器保存什么

官方 API（运行在 Cloudflare Workers，数据存放在维护者自管服务器上的 PostgreSQL 数据库）保存：handle、x_user_id、分类、指纹、外链域名、拉黑时携带的公开判定材料（推文原文/昵称/简介，只做反滥用分析，不对外公开检索）、误标来源/规则/理由、当前黑白标签、AI 味判定结果（含分数、节奏指标与模型锐评 `comment`）、AI 号广场公开展示用的回复样本（仅被判为 AI / 疑似 AI 的账号，每账号最多 20 条，正文最多 200 字，公开展示时截到 120 字）、AI 号广场维护者审计收录（handle、审计分类、公开审计说明、证据帖 ID、时间）、加盐哈希后的安装 ID、你主动贡献的关键词短语、时间。不保存原始 IP（接口限流只保存加盐哈希，防刷多网段独立性校验只保存 IPv4 `/24` 或 IPv6 `/48` 网段的加盐截断哈希）、原始安装 ID、Cookie、任何 X 凭证。

### 删除与退出

- 关闭上报：扩展面板 → 设置 → 关闭「名单上传」；或分别关闭「参与全站热榜」「上报规则命中」；打开「仅本地运行」停止全部上报（AI 味检测切换为纯本机零联网初筛）。
- 删除服务器数据：在 [GitHub Issues](https://github.com/realchendahuang/feedsieve/issues) 提出请求，按安装 ID 哈希删除相关记录。
- AI 号广场样本：重判为真人时自动删除该账号的全部样本，判定过期后随下一次判定替换；认为自己被误判，可在[申诉入口](https://feedsieve.win/lists/apply?kind=appeal)提交（邮箱验证）。
- 卸载扩展即删除浏览器内的全部本地数据（`storage.local`）。

### 变更

政策更新会发布在本文件，重大变更随扩展版本说明公告。

---

## English

### Processed locally only (never leaves the device)

- X page content: tweet text, display names, bios, links — detection runs locally; bounded evidence from explicit actions may be uploaded as described below.
- Detection results and actions: marks, blocks, unblocks, allowlist, local stats, plus your custom keyword rules, official wordpack subscriptions/toggles, and the last verified public wordpack cache. Exception: accounts marked by official rules are reported anonymously under item 10 below (can be turned off separately).
- Your X following list: used as a per-user protection list and stored locally only. It is never uploaded as an allow or rescue vote.
- Your X session credentials (ct0 / bearer): read from the page cookie only at the moment you click block/unblock, and sent only to x.com itself. Never stored, logged, or sent to FeedSieve or any third party.
- Browsing history (which URLs you visit), direct messages, passwords: not collected. With "Join the global hot list" on, metrics of public posts you scroll past are uploaded as described in item 7 below; public post numbers of creator profiles you open are shared as described in item 8.
- Public post metrics and public author profiles: view and engagement counts, post time, the first 1000 characters, author name, avatar URL and follower count of posts X already loaded while you browse, used locally for velocity, tier and the "Hot posts" list. On 2026-12 `x-web`, initial viewport data arrives inside streaming SSR inline `<script>` tags; the read-only network bridge extracts already-loaded public metrics and basic author metadata solely via read-only DOM observation and text parsing (it never executes scripts, modifies page runtime state, or makes extra requests to X). Data from several X tabs is merged in the extension background and kept only in browser session memory (`storage.session`), cleared when the browser closes; the extension makes no extra requests to X for it. With "Join the global hot list" on, a subset is uploaded as described in item 7 below.
- Creator profile posts: for creator profiles you open on X, the extension keeps the public posts and public profile stats X already loaded while you browse (counts, post time, first 1000 characters, post type), so the "Profile" view can show their outliers and patterns. It is stored on this device (`storage.local`, no count limit and no eviction); its public post numbers are shared with other users as described in item 8 below. The extension never scrolls the page on its own or makes extra requests to X for it; only when you click "Backfill this creator" in the Profile view does it scroll down so X loads more posts (usually tens of seconds, up to 10 minutes on stalled pages, stoppable at any time). Clear the local copy any time under Settings → Clear profile data.
- Posting schedule and article editing: your posting schedule, the scheduled posts the extension reads from X’s Drafts › Scheduled page and from the scheduled posts you create, edit or delete on X (ID, publish time, first 280 characters, media count, thumbnail URLs), Markdown you paste or import into the X Articles editor, and automatic backups of articles you edit (title and body as Markdown, 5 versions per article, up to 30 articles) are processed on this device only (`storage.local`), never uploaded to FeedSieve, and can be deleted in the panel. Thumbnails shown in the panel load directly from X's image CDNs (`pbs.twimg.com` / `video.twimg.com`) without passing through FeedSieve servers. The extension only fills in quick times in X’s own schedule picker and converts Markdown to X’s editor formatting; it never clicks Confirm, Schedule or Publish for you and makes no extra requests to X for this.
- Share link & preview proxy preferences: your native “Copy link” tracking-parameter cleaning mode and embed preview proxy preference (`shareSettingsV1`) are stored locally only (`storage.local`) and never uploaded. The extension only cleans X URLs at the moment you click X’s native menu item or writes a formatted preview URL string to the clipboard when you click the injected preview item; it never reads your clipboard and never sends network requests to `fixupx.com`, `fxtwitter.com`, or `vxtwitter.com`.
- Tweet screenshots: when you click “Screenshot tweet” in X’s share menu, the extension captures the visible area locally via the browser’s native tab capture API, stitches, frames, and optionally slices the lossless PNG entirely on your device, and copies it to the clipboard or saves it locally — no tweet text or screenshot image is ever sent to FeedSieve or any third-party service. Style preferences (frame style, clean UI, reply anonymization, source URL, QR code, and auto-expand toggles under `tweetShotPrefsV1`) stay in local `storage.local` and are included in optional personal config backups, with zero new permissions and zero extra X API calls.
- Advanced search & saved channels: your advanced search form draft, saved search channels (name, color tag, filter criteria and rolling time window) and display toggles (`searchAssist`, `searchAssistSidebarChannels`, `searchAssistPrefsV1`, `savedSearchesV1`) are stored locally only (`storage.local`) and never uploaded. The extension never polls X in the background for search updates; it only navigates to `x.com/search` (or opens Google site search) when you explicitly click a channel or search button.
- Local private account notes & passive interaction memory: aliases, colored tags, "met from" notes (and optional `https://x.com/...` source URLs), private notes, rename history (`accountNotesV1`, `accountNoteTagsV1`, `accountNotesLastExportAtV1`, `crmSettingsV1`), and passively recorded reply counts plus up to 5 recent snippets between you and each account (`interactionMemoryV1`, strictly partitioned per signed-in handle) are **stored 100% locally in `storage.local`**, never uploaded to FeedSieve or any third party, and never exposed to the X page MAIN world. "Conversations" only opens a native `https://x.com/search?q=...&f=live` link on your explicit click, with zero background X search requests. Notes are exported/imported independently (JSON / CSV / Obsidian Markdown) separate from personal config; local interaction memory can be cleared any time under Settings → Data & privacy without deleting your notes.
- CPU-only on-device passive AI radar screening: for AI flavor checks, collected samples first pass through a CPU-only on-device passive radar: in local-only mode (auto-contribute off), screening runs with zero network requests; in online mode, high-confidence obvious humans fast-pass locally to cut cloud LLM calls (with an explicit "Force cloud review" option still available). Rich local screening samples (`passiveSamples`) are **never uploaded** to the server (see item 9).
- Personal config backup: only an explicit “Export personal config” click or file import creates or reads a local JSON file. It contains custom keywords, custom filter rules, official-rule switches, UI language, community display preferences, interface clean-up, module toggles, posting schedule/editor switches, advanced search preferences and saved channels, insight display toggles, account-note display preferences (excluding note content), AI display preferences, share link preferences, and tweet screenshot preferences only; it excludes sign-in data, installation IDs, lists, following protection, private account notes, local interaction memory, scheduled posts, article backups, history, queues, statistics, and list-upload consent. This feature never uploads the file or its contents automatically.

### Local-only additions (2026-12-20)

- **One-click media downloads (`downloads` permission)**: only when you explicitly click the download icon on a post does the extension background call native `browser.downloads.download` to fetch directly from `pbs.twimg.com` / `video.twimg.com` into your local `FeedSieve/` subfolder — no FeedSieve servers involved, no background downloads, and zero extra `host_permissions`. The background strictly validates the extension sender, domain allowlist, and filename (path-traversal protection).
- **Custom local filter rules (`customFilterRulesV1`)**: stored and evaluated locally only; actions are strictly limited to `mark` or soft `fold`, automatically exempting yourself, accounts you follow, and your allowlist — never auto-blocking and never counting toward community votes.

### Data that leaves the device

**1. Community list sync (contains none of your data)**
The extension downloads the community snapshot (JSON, SHA-256 and publisher-signature verified) from the official API `api.feedsieve.win`, checking at most every 30 minutes. When a new version exists it first fetches only the changes between the two versions and applies them to the verified local copy; the rebuilt file must match the SHA-256 in the signed manifest, otherwise the full file is downloaded. No personal data is included in this request.

**1.1 Community rule packs & Starter Packs (`/v1/packs/*`, contains none of your data)**
When you browse or subscribe to community rule packs and Starter Packs, the extension performs read-only fetches against static endpoints on the existing official host `feedsieve.win` (`/v1/packs/index.json`, `/v1/packs/:id`, with ETag 304 caching) for publicly reviewed JSON validated by closed passive schemas, static ReDoS guards, and SHA-256 checks. This requires **zero new extension permissions** and sends no installation ID, subscription preferences, or personal data. Subscribed filter packs only mark (`mark`) or softly fold (`fold`) locally while exempting followed and allowlisted accounts — they **never auto-block and never count toward community report votes or feedback samples**. Starter Packs are public curated lists only and never auto-follow accounts.

**2. Blocklist and allowlist uploads (default on, one toggle to disable)**
When “List uploads” is enabled, the extension syncs the local blocklist and allowlist entries you explicitly maintain, including records already stored locally before an upgrade. Merely viewed or merely marked accounts are never uploaded as votes (accounts marked by official rules are reported anonymously under item 10, which are not votes). Neither is the following-protection list. Blocks performed by Community Clean are kept as local action records and do not create new community report votes.

- Blocklist: `handle`, optional `x_user_id`, category, one-way content fingerprint, and up to five external link hostnames — plus the evidence behind the decision at block time: the text of the tweet that triggered the block (truncated to 500 characters), the account's display name, and its bio. Those are contents the account had published publicly on X when you blocked it; they are uploaded with the vote for spam analysis and false-positive review, only while “List uploads” is enabled, and never include content you merely viewed without acting on.
- Allowlist: `handle`, optional `x_user_id`, detection source, rule ID, and the detector's reason when available; legacy records may contain only the handle
- Both include a random local installation ID and extension version; the server stores only a salted hash of that ID, plus a salted IP rate-limit hash and truncated network hash (IPv4 `/24` or IPv6 `/48`) for multi-network anti-abuse checks — never the raw or full IP

Each installation has only one current judgment per account, so a later block/allow decision replaces the earlier one. Removing a local list entry retracts the current vote; original evidence remains for false-positive auditing until you request server-side deletion. Turn off “List uploads” to stop all such transmissions.

**3. Contribution stats**
Only if this device has contributed before, opening the popup queries your cumulative counts. The installation ID is sent in a POST body; the response is numbers only. Devices that never contributed make no such request.

**4. Rescue votes (explicit action)**
Clicking rescue on a wrongly marked account reports its `handle`, optional `x_user_id`, rule evidence, and installation ID as a current negative label; the server stores only a salted installation hash, a salted IP rate-limit hash, and a truncated network hash (IPv4 `/24` or IPv6 `/48`).

**5. Keyword contributions (explicit action)**
When you click “Contribute to official wordpacks” in the keywords page (or submit from the website wordpack tab), the phrases you actively selected are uploaded together with the installation ID (the web channel sends a salted, hashed IP instead). Phrases enter a maintainer review queue and are added to official wordpacks only after review; they never affect blocklist votes. Daily quotas apply.

**6. Independent user feedback samples (v0.9.4)**
While List uploads is enabled, explicit spam marking, accepting a detection by blocking (including page batches), and correcting a false positive create independent evidence events. Events include the target handle, available post ID, text (4000 characters), display name (160), bio (1000), truncation flags, observation/action times, extension/catalog versions, and detector source/rule/signals. Personal blocks, community batch cleanup, ordinary allowlist additions, passive browsing and engine judgments alone do not create samples. Custom keyword text is excluded and custom rule IDs are redacted.

Feedback is an unverified claim, independent of community votes. Maintainers review evidence behind authenticated admin access and record separate labels, template families, semantic tags and review history. Reviewed evidence supports anti-abuse evaluation and future model research; it is not published in lists or GitHub or sent to model vendors. These samples are never passed to any external model (the AI flavor check in item 9 is separate). Failed uploads remain in a local outbox; disabling List uploads pauses collection and retries, and re-enabling can send the backlog. Server deletion requests cover samples and review history. Disabling uploads alone does not delete submitted data.

**7. Global hot list (on by default, can be turned off on its own; local-only mode stops it too)**
By default at most once every 15 minutes (the server can stretch this to up to 1 hour), the extension sends the official API metrics of public posts that X already loaded while you browsed and that are **heating up** (at least 1,000 views per hour), to build the global hot list; other posts and posts X marks as possibly sensitive are not sent, and posts already sent whose numbers barely moved are not sent again. Fields sent: post ID, author handle, display name, avatar URL, verified flag, follower count, post time, the first 280 characters, the first image URL, view/like/repost/reply/quote/bookmark counts, and the observation time (rounded to the minute). Not sent: your own X account or posts, posts from protected accounts, posts seen on DM, notification, bookmark, list, community or settings pages, the install ID, cookies or any X credentials. Requests carry only a random session ID that changes every day (stored as a salted hash, used only for rate limits and the "seen by enough people" threshold), so days cannot be linked. To stop one machine from rotating IDs to game the list, the server stores with each observation the first 16 characters of a salted hash of the request's network (first 3 parts of an IPv4 address, first 3 groups of IPv6) plus the date, and requires listed posts to come from different networks. The hash changes every day, so days still cannot be linked; the full IP is not stored. The extension makes no extra requests to X for this; uploads go from the extension background straight to the official API, not through the x.com page. The server deletes observations (including the network hash) after 26 hours and posts after 48 hours.

**8. Shared creator profile library (on by default; local-only mode stops it)**
After you open a creator's profile, the extension fetches the public post numbers other users already collected for that creator from the official API and merges them locally. It also sends the official API that creator's public post numbers that X already loaded while you browsed and that the server does not have yet or has an outdated copy of (at most once every 15 minutes), so the next person opening the profile sees them right away. Only what the server does not know yet is sent. Fields sent: post ID, creator handle, post time, post type (original/reply/quote), media type, pinned flag, the first 280 characters, the first image URL, language, view/like/repost/reply/quote/bookmark counts; the creator's display name, avatar URL, verified flag, follower, following and post counts, and join date. Not sent: your own X account identity, posts from protected accounts, posts seen only on DM, notification, bookmark, list, community or settings pages, which profiles you opened, the install ID, cookies or any X credentials. Uploads carry only a random session ID that changes every day (separate from the hot list one, stored as a salted hash only for daily rate limits and never stored with posts). Your own profile participates just like other profiles: its public post numbers are uploaded in the same way (your own view is the most complete), using a separate daily session ID that is never in the same session as the other profiles you view. When fetching a creator's data, the server and Cloudflare see the request IP and the creator handle, as with any website; the server does not store the link between them (rate limits keep only a salted IP hash and a daily count); protected accounts are never fetched. There is no follower-count threshold: public posts from smaller creators can also be useful later. The server de-duplicates by post and keeps one copy of each post. From this public library, the server precomputes a "Global creator rankings" snapshot every 2 hours (`GET /v1/profile-leaderboard`, containing only public aggregate metrics from mature original posts over the past 30 days while excluding blocklisted, reported, rule-hit, AI, follow-farm, and NSFW/low-engagement accounts, with no post text) to show in "Discover › Creators" when you are not on a profile page. When local-only mode is on, neither the global rankings nor remote creator previews are fetched, and only creators you have opened on this device are shown.

**9. AI flavor check (explicit action; local-only mode runs offline screening with zero network requests)**
Only after you click the robot icon on a reply, the "AI flavor" tab on a profile, or "Check / Check myself" in the panel does the extension scroll a few screens down that account's Replies tab and read up to 20 of its most recent public replies X already loaded, the posts they reply to (replies truncated to 200 characters, parent posts to 80, t.co links removed), post IDs, and the display name and avatar URL shown on the page. The extension makes no extra requests to X for this.

Before any network call, collected samples run through a **CPU-only on-device passive AI radar**:
- In local-only mode (auto-contribute off), screening completes entirely on your device with zero network requests and stores the local reference result only on this device.
- In online mode, high-confidence obvious humans fast-pass locally without calling the cloud model or spending daily quota (you can still click "Force cloud review" explicitly).
- When cloud judgment runs, only the truncated replies, reply gaps, account handle, random install ID, distinct-author count (a number only), and shown display name/avatar URL are sent to the official API; local radar screening samples (`passiveSamples`) are **never uploaded**.

The official API passes the 10 most recent replies and the reply gaps (without the handle) to the judgment model service (on the official instance this is a maintainer-run goupiti relay forwarding to DeepSeek V4.1 Flash; that relay and its upstream may retain request content, so it is not zero-retention; if unavailable it falls back to Cloudflare's own Clef on Workers AI, zero retention) once, and a second time with the next 10 when the score is borderline. The result (AI / suspect / human, score, IDs of replies used, rhythm stats, display name, avatar URL, model comment) is cached per account for 7–30 days. For accounts judged AI or suspect, the server also stores up to 20 replies used in the judgment (200 characters each), a parent-post excerpt (80 characters), the post time and the gap to the previous reply, for display in the AI account square (shown only for accounts that are public under the public rules, see item 9.1); when an account is re-judged human, all stored samples for it are deleted, and an insufficient result stores nothing. A result from one person is returned only to that person; it becomes visible to everyone (profile tab, reply labels, the public page `feedsieve.win/ai/handle`, share previews) only after another install from a different network submits overlapping replies with matching normalized text hashes or an independent cross-network re-check lands on the same side. The public verdict is decided by community votes together with the model result: at least 3 votes across multiple networks in one direction and a lead in that direction publishes that verdict; qualified votes tied on both sides show "community dispute". Maintainer review is no longer used, and an appeal no longer withdraws a public verdict automatically.

Clicking "It's AI / It's human" sends the handle, your choice and the install ID (the server keeps only a salted IP hash for daily rate limits and a truncated salted network hash — IPv4 `/24` or IPv6 `/48` — for multi-network checks, never the raw or full IP). An account joins the community AI list when at least 3 votes across multiple networks say AI and they outnumber human votes; when at least 3 multi-network human votes lead, the public verdict is human and the account leaves the list; qualified votes tied on both sides show "community dispute". The extension downloads that list (handle, score, listed flag) at most every 30 minutes to label or fold those accounts in replies; you can turn this off or switch to folding under "AI flavor" in the panel. Who you checked, your own results and your votes are also kept on this device (`storage.local`). When a check fails (too few replies, too concentrated, or you pressed Stop), only the failure type is reported, without any account. Each install can start at most 20 new checks per day.

**9.1 AI account square (public display)**
The official "[AI account square](https://feedsieve.win/ai)" (`feedsieve.win/ai` and `feedsieve.win/ai/handle`) shows accounts that are public under the public rules — AI accounts and suspected AI accounts — so visitors can decide whether an account is worth blocking. It shows:

- handle, display name, avatar, verdict (suspected accounts are labeled "suspected" and kept visually separate from AI accounts), model score, judgment time, and model comment (`comment`: a one-sentence note generated by the judgment model from public replies, describing writing style and rhythm only);
- reply rhythm metrics: median reply gap, share of replies within 90 seconds, share of replies of 6 characters or fewer, length coefficient of variation, and number of replies used;
- public profile data: followers, following, posts, join date, and blue verification, taken from the profile crowdsourcing in item 8 and shown as "unknown" rather than 0 when not collected;
- maintainer audit listing (a third source alongside model judgment and community votes): labeled "Maintainer audit", with an audit category (such as AI spam or adult solicitation), a public reason written after reviewing public replies (up to 240 characters), and evidence post links; these entries carry no model score, reply rhythm metrics, or reply samples and are counted separately from "AI account" totals. Accounts already publicly determined to be human by community votes or the model are not listed via maintainer audit; accounts with an existing model judgment only receive the audit note without overwriting their original score;
- community vote counts (AI / human) and whether the account is on the public AI list;
- recent reply samples: up to 3 on the list page and up to 12 on the account page, each showing at most 120 characters of the reply text (longer text ends with an ellipsis), a parent-post excerpt if any, the post time, the gap to the previous reply, and a link to that reply on X.

All reply text comes from replies the judged account published publicly; notes and evidence post links in maintainer audit listings come from manual maintainer reviews (such as the public X bot-reply audit spreadsheet) of publicly accessible posts. All of the above is provided only as a reference for "is this account worth blocking" and is not a factual finding. See item 9 for the verdict and vote rules and [DISCLAIMER.md](https://github.com/realchendahuang/feedsieve/blob/main/DISCLAIMER.md) for the nature of the content and remedies. The server keeps at most 20 reply samples per account, shown only while the account is public: once the verdict expires it is no longer used as the basis for public display, and an account that stays in the square on community "AI" votes is shown under the list rules. When an account is re-judged human, all its samples are deleted. Whether to block is always your own decision on X; FeedSieve never performs blocks for you.

**10. Rule hit reports (on by default, can be turned off on its own; local-only mode stops it too)**
When an official rule (the official keyword packs, profile/mention invitation rules, built-in combination rules, community fingerprints or domains) marks an account, the extension records it anonymously and reports at most every 15 minutes by default: the account handle, rule ID, detection source, category, a one-way hash of the text fingerprint, and the post ID. Each account and rule is reported at most once a day. Not sent: your custom keywords or their hits, list hits, tweet text, display names or bios, your own X account, the install ID, cookies or any X credentials; the extension makes no extra requests to X for this. Requests carry only a random session ID that changes every day (separate from the hot list and profile library ones); the server also stores the first 16 characters of a salted hash of the request's network plus the date to tell hits from different networks apart; the full IP is not stored.

Rule hits are **not votes** and can never put an account on the blocklist by themselves. The server uses them only to measure each rule's false-positive rate over 14 days (accounts marked "Misflagged?" ÷ accounts the rule marked) and turn off rules above the limit through the signed list; to back up accounts that already have at least 2 net human votes and no false-positive votes (hits from at least 3 networks on one day in the last 7 days; the network hash changes daily, so networks are counted per day); to infer list categories; and to sort the maintainers' review queue. The server deletes them after 21 days.

**11. Public website pages (`/hot`, `/creators`, `/packs`)**
The public website pages for [Hot posts](https://feedsieve.win/hot) (`/hot`), [Creators](https://feedsieve.win/creators) (`/creators`), and [Community packs & Starter Packs](https://feedsieve.win/packs) (`/packs`) display only the existing anonymous hot-list aggregates from item 7, existing precomputed public creator aggregates from item 8 (with an opt-out request entry at `/lists/apply`), and statically curated open-source packs, with **no new client upload fields**. Search indexing covers only these positive aggregate and curated pages (falling back to `noindex` when empty); individual blacklist entries and unconfirmed AI account pages continue to remain `noindex`.

### What the server stores

The official API (running on Cloudflare Workers, with data in a PostgreSQL database on servers run by the maintainer) stores: handle, x_user_id, category, fingerprint, link domains, the public block-time evidence carried with votes (tweet text, display name, bio — used for abuse analysis, never publicly searchable), false-positive source/rule/reason, current block/allow label, AI judgment results (including score, rhythm stats, and model `comment`), reply samples used for the public AI account square (AI / suspect accounts only, at most 20 per account, 200 characters of text in storage and 120 shown publicly), AI account square maintainer audit listings (handle, audit category, public audit note, evidence post IDs, timestamp), salted-hashed installation ID, keyword phrases you actively contributed, and timestamps. It does not store raw IPs (IP-level rate limits keep only a salted hash, and multi-network anti-abuse checks keep only a truncated salted hash of the IPv4 `/24` or IPv6 `/48` network), raw installation IDs, cookies, or any X credentials.

### Deletion and opt-out

- Stop reporting: popup → Settings → disable List uploads; or turn off "Join the global hot list" and "Report rule hits" separately; local-only mode stops all uploads (AI flavor check switches to offline local screening).
- Delete server data: open a request in [GitHub Issues](https://github.com/realchendahuang/feedsieve/issues); records are deleted by hashed installation ID.
- AI account square samples: when an account is re-judged human, all its samples are deleted automatically; when a verdict expires, samples are no longer used for public display and are replaced by the next judgment. If you believe you were wrongly judged, submit an appeal through the [appeal entry](https://feedsieve.win/lists/apply?kind=appeal) (email-verified).
- Uninstalling the extension removes all browser-local data (`storage.local`).

### Changes

Updates are published in this file; significant changes ship with release notes.
