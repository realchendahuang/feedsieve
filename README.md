<p align="center">
  <img src="assets/brand/avatar-hires.png" width="100" alt="福滤娃 FeedSieve" />
</p>

<h1 align="center">福滤娃 FeedSieve</h1>

<p align="center">
  <strong>净化 X 信息流，洞察高价值内容与创作者。</strong><br>
  开源的 X（Twitter）信息流净化与创作分析工具：过滤垃圾与 AI 账号、发现热帖与博主、分析创作数据与排期发布——本地优先，安全克制。
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/feedsieve/amhdjglnonjaoenddnifpnljgmocfdph"><img src="https://img.shields.io/chrome-web-store/v/amhdjglnonjaoenddnifpnljgmocfdph?logo=googlechrome&logoColor=white&label=Chrome%20Web%20Store" alt="Chrome Web Store 版本" /></a>
  <a href="https://addons.mozilla.org/zh-CN/firefox/addon/feedsieve-fuluwa/"><img src="https://img.shields.io/amo/v/feedsieve-fuluwa?logo=firefoxbrowser&logoColor=white&label=Firefox%20Add-ons" alt="Firefox Add-ons 版本" /></a>
  <a href="https://chromewebstore.google.com/detail/feedsieve/amhdjglnonjaoenddnifpnljgmocfdph"><img src="https://img.shields.io/chrome-web-store/users/amhdjglnonjaoenddnifpnljgmocfdph?label=users" alt="商店用户数" /></a>
  <a href="https://github.com/realchendahuang/feedsieve/stargazers"><img src="https://img.shields.io/github/stars/realchendahuang/feedsieve?logo=github&color=gold" alt="GitHub Stars" /></a>
  <a href="https://github.com/realchendahuang/feedsieve/releases"><img src="https://img.shields.io/github/v/release/realchendahuang/feedsieve?logo=github" alt="最新 Release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/realchendahuang/feedsieve" alt="MIT License" /></a>
  <a href="https://github.com/realchendahuang/feedsieve/commits/main"><img src="https://img.shields.io/github/commit-activity/m/realchendahuang/feedsieve?label=commits" alt="提交活跃度" /></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-brightgreen" alt="PRs welcome" /></a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/feedsieve/amhdjglnonjaoenddnifpnljgmocfdph"><strong>⬇️ Chrome 商店一键安装</strong></a>
  ·
  <a href="https://addons.mozilla.org/zh-CN/firefox/addon/feedsieve-fuluwa/"><strong>🦊 Firefox 商店一键安装</strong></a>
  ·
  <a href="https://feedsieve.win"><strong>🌐 官网与公示</strong></a>
  ·
  <a href="https://feedsieve.win/hot">实时热榜</a>
  ·
  <a href="https://feedsieve.win/creators">创作者榜</a>
  ·
  <a href="https://feedsieve.win/packs">规则包与清单</a>
  ·
  <a href="https://feedsieve.win/guide">使用教程</a>
  ·
  <a href="https://feedsieve.win/lists/blacklist">黑名单公示</a>
  ·
  <a href="https://feedsieve.win/lists/keywords">开源词库</a>
  ·
  <a href="CHANGELOG.md">更新日志</a>
</p>

---

## 它能做什么

|            | 清干净                                                    | 看得准                                                                                                    | 挖得深                                                                     | 发得顺                                                                               | 辨得清                                                       |
| ---------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| **解决**   | 评论区的黄推、引流号、水军与页面噪音                      | 刷了一晚上不知道哪条在火，分享链接带追踪参或想快速出卡片图                                                | 想研究一个博主、记住怎么认识的、常驻跟踪固定搜索主题                       | 手动卡点发帖、Markdown 排版与插图来回折腾                                            | 分不清对面是真人还是 AI 复读机                               |
| **做法**   | 黄框标出写明理由，居中确认走 X 原生拉黑，支持社区规则包订阅、3 档角色预设与静心模式去数 | 每条帖子显示流速、作者量级与事前爆款 2.0 信号；汇总本地与全站火帖并做 CRM 回复狙击；分享链接去追踪、切换预览代理并本机出卡片图 | 主页爆款倍数、365 天创作与爆款足迹热力图、历史对话与私密备注、常驻搜索频道、被动活体书签库与 Obsidian 单向导出 | 创作者工作室 15 项转化漏斗、诚实个人 RPM 区间校准、受众 7×24 排期联动、发帖前 `Pre-Flight` 算法自检、文章 Markdown 直粘与离线战报卡 | 先经纯 CPU 端侧被动 AI 雷达初筛（支持仅本地运行），在线按需交模型给百分比与锐评；多人重合才公开，够票进社区名单 |
| **在哪看** | 时间线上、弹窗「屏蔽 › 黑名单 / 静音词」                | 推文右上角、分享菜单、弹窗 / 侧边栏「发现 › 热帖」                                                        | 博主资料卡概况行与备注条、右侧栏常驻频道、侧边栏「发现 › 博主」                | 弹窗 / 侧边栏「创作 › 概览 / 内容 / 排期」、X 创作者后台与文章编辑器                                                              | 评论区机器人图标、主页「AI 味」Tab、弹窗「屏蔽 › AI 号」     |

除了你主动点的「AI 味」检测和「补全这个博主」会往下滚动，扩展**不替你滚动页面、不额外请求 X、不上传你的登录凭证**，详见下文「[数据从哪来](#数据从哪来)」。

---

## 清干净：只框不藏，拉黑交给你

中文 X 的评论区，黄推复读机、币圈引流怪、洗稿僵尸号比真人还勤快。常见的自救工具走两个极端：本地隐藏只骗得了这一个浏览器，手机上照样骑脸；黑盒拉黑脚本规则不公开、误杀没人知道，还会因为狂刷接口把你自己的号送进风控。

福滤娃的做法：

- **只框不藏，防误点确认**：命中的账号打黄框，写明理由（`命中黑名单: 3人标记`、`全角变形: 那一夜你没有拒绝我`），推文原样保留，要不要送走由你决定；标黄徽章「拉黑」带原地二次确认，推文右下角手动拉黑升级为居中确认弹窗（必选理由，默认不聚焦提交），已关注与白名单账号自动隐藏拉黑入口。
- **原生拉黑**：用你已登录的 X 会话调用原生 Block，手机、平板、电脑同步生效，对方再也不能回复、@、私信你。
- **不连累你的号**：批量拉黑每 24 小时最多 400 个，带随机间隔；X 一返回 429 就停下休眠。
- **误伤能救**：关注的人自动保护；拉错了在「已拉黑」里一键放回；社区抢救票能让误标账号全网解封。
- **原生静音、界面净化、自定义过滤与静心模式**：弹窗「屏蔽 › 静音词」可在旧版 X 网页端直连管理原生静音词并同步到手机 App（2026-12 新版 `x-web` 下提供直达 X 原生静音词设置页入口）；支持**本地自定义过滤规则**（`customFilterRulesV1`，仅限标黄 `mark` 或温和折叠 `fold`，豁免自己 / 已关注 / 白名单，绝不自动拉黑）；设置里的「界面净化」（默认全关闭，按需勾选）支持隐藏「为你推荐」/ 趋势 / 推荐关注 / 付费推广 / Grok / 帖子「推广」按钮、淡化纯回复位蓝标、切换系统字体、**停在「正在关注」并锁住、搜索默认最新（Latest）、宽屏专注模式、搜索页折叠计数条**，以及一键开启**「隐藏全站数字（静心模式）」**——隐藏全站赞转评藏、浏览量、粉丝数、红点角标与热度数字，同时完整保留水军标黄、AI 味检测与拉黑能力。
- **规则公开与社区规则包订阅**：[社区黑名单](https://feedsieve.win/lists/blacklist)、[开源词库](https://feedsieve.win/lists/keywords)、[推荐白名单](https://feedsieve.win/lists/whitelist)与[社区规则包与关注清单](https://feedsieve.win/packs)全部公示；名单快照带 Ed25519 签名，本地验签后才生效。扩展支持零新增权限只读订阅官方目录的社区过滤规则包（封闭被动 Schema + ReDoS 静态守卫，仅本地标黄或温和折叠、自动豁免关注与白名单，**绝不自动拉黑、绝不计入社区举报票数**）及免费公益策展的创作者 Starter Pack。
- **3 档角色预设**：设置首页顶部提供「纯净阅读 / 情报猎手 / 创作者全能」一键切换，直接映射到既有模块单开关，手动微调后自动切回自定义。

|              | 本地隐藏       | 黑盒拉黑脚本       | **福滤娃**                          |
| ------------ | -------------- | ------------------ | ----------------------------------- |
| 生效范围     | 只有这个浏览器 | 全端               | **全端**                            |
| 你看得到什么 | 内容直接消失   | 后台静默拉黑       | **黄框 + 理由，内容原样**           |
| 谁来决定     | 插件           | 插件               | **你点了才拉黑**                    |
| 误伤         | 不知道         | 申诉无门           | **一键放回 + 社区抢救**             |
| 账号安全     | 不调接口       | 并发狂刷，容易 429 | **400 个/天 + 随机间隔 + 限流熔断** |

---

## 看得准：哪条正在火，一眼可见

- **流速与单帖实时数据浮层**：推文右上角显示当前每小时浏览数（`1K/h` 以上变红，`10K/h` 以上实心红；老帖或低流速帖显示淡色数据图标），点击即可在帖子旁原地展开实时数据浮层——精确拆出浏览 / 点赞 / 纯转发 / 引用 / 回复 / 收藏 6 项数据并一键直达引用与转发列表，同步给出互动率、藏赞比、转赞比、评赞比、X `vm-ranker` 权重构成条、相对常态倍数，以及详情页已加载评论区的水军/AI 号与高粉回复体检。算法说明见 [docs/03](docs/03-X推荐算法与指标设计.md)。
- **量级**：作者名旁显示微光 / 新芽 / 新锐 / 星火 / 人气 / 达人 / 知名 / 影响力 / 头部 / 顶流和粉丝数；悬停看关注比、注册时间、疑似互关号等提示。
- **热帖、事前爆款 2.0 与 CRM 回复狙击**：弹窗或侧边栏里汇总你最近 2 小时在所有 X 标签页刷到的火帖。
  - 可按热度、回复机会、粉丝数、收藏数、最近刷到排序；综合曝光二阶加速度、藏赞-曝光剪刀差与作者常态突破倍数识别早期起飞的**事前爆款 2.0** 信号。
  - 「回复机会」融合评论区热评垄断度降权与本机 CRM 关系层级（核心互关 / 目标人脉 / 熟人互动）及互动冷却/久未联系召回加权，只读消费本机备注与互动记忆，不上传任何关系数据。
  - 没在看的时候新帖直接插到顶部，正在看的时候只出提示条，列表不会在你手底下跳。
  - 可以隐藏单条帖子或某个作者，同一作者的多条自动合并，支持 j / k 键盘操作。
- **全站热榜**：汇总所有福滤娃用户刷到的火帖，至少 3 个人看到才上榜，同步在官网[实时热榜](https://feedsieve.win/hot)公开展示。只上报正在火的公开帖子指标，不带你的账号，可在设置里关闭。
- **分享链接去追踪与预览代理**：点击 X 原生「复制链接」时单次武装无感剥离 `?s=`、`&t=` 等追踪参数（不常驻劫持剪贴板）；分享菜单内置一键复制预览链接（`fixupx` / `fxtwitter` / `vxtwitter` 可在「设置 › 通用」切换，按住 `Alt` 追加 `/zh` 或 `/en` 译文预览）。
- **推文精美卡片图与一键媒体下载**：分享菜单一键生成 2× Retina PNG 卡片并写入剪贴板（本机 Canvas 2D 离线渲染，支持 6 套衬底与 `3:4` / `4:5` / `1:1` 比例）；推文底部支持**一键下载原图、最高码率 MP4 视频与 GIF**（`downloads` 权限直拉 `pbs.twimg.com` / `video.twimg.com` 保存至本机 `FeedSieve/` 子目录，无额外主机权限，严格白名单与防路径穿越）。
- **串推纯净阅读导出、账号属地徽章与端侧内联翻译**：任意整串推文可一键展开纯净阅读弹窗并导出 Markdown（纯本机内存拼接）；博主主页被动展示公开的**账号属地与透明度徽章**（`accountOriginCacheV1`，14 天 LRU 纯本机零上传，点击未命中才单发 1 次请求并带 429 熔断）；**端侧内联翻译**优先调用浏览器内置 `Translator` API 零上传本地翻译，不支持时仅提示点击按目标语言打开 `fixupx.com/.../zh` 或 `/en` 预览链接。

---

## 挖得深：打开任意博主主页

<p align="center">
  <img src="assets/screens/profile.png" width="420" alt="博主主页洞察：中位浏览、爆款率、内容形式与发帖时段" />
</p>

X 的主页只按时间排帖子，想找一个博主最好的那几条，只能一直往下翻。福滤娃支持在博主资料卡下开启一行概况（可在「博主」面板一键开启），并在侧边栏「博主」给出完整分析：

- **爆款倍数**：每条帖子的浏览 ÷ 他自己帖子浏览的中位数。用中位数不用平均数，一两条大爆款不会把基线拉偏；3 倍以上标金色。博主主页上，主人自己的帖子右上角也会直接显示倍数。
- **爆款率与基线**：只算原创和引用、发出满 24 小时的帖子；刚发的帖子按预计 24 小时浏览估算，标 `~`。
- **365 天创作与爆款足迹热力图**：按本机时区本地日历日统计过去 365 天原创与引用发帖，采用 Hybrid P90 4 档翠绿分色，成熟 3× 爆款当日鎏金高亮（≥10× 亮金微星标），附今日宽容连更统计，并支持一键生成 `16:9` / `4:5` 高清 PNG 分享海报。
- **规律**：纯文字 / 图片 / 视频 / 引用各自的中位倍数；7 天 × 6 个时段的发帖热力图。
- **补数据、高阶搜索与常驻频道**：点击「补全这个博主」可滚动加载更多帖子（页面右下角常驻「停止补全」随时可停）；工具条与 X 搜索框旁均支持按条件构建 X 运算符搜索与 Google 站内搜索，并可将常用条件存为**常驻搜索频道（Saved Searches）**（支持色标与 `within_time:` 滚动时间窗），在首页和搜索页右侧栏一键无刷新切换。
- **「我和 TA 的历史对话」与本地私密账号备注（轻 CRM）**：在博主主页和「博主」顶部一键跳转原生 X 双向搜索查看历史来往对话（零额外请求），并在正常浏览时被动沉淀本机来往回复记忆（按当前登录账号分桶）；支持为任意账号填写短备注名、6 色标签、认识来源与私密备注，以永久 `xUserId` 锚定改名不丢，时间线仅对已备注账号显示紧凑胶囊。备注与互动记忆 **100% 仅存本机 `storage.local`**，支持独立导出为 JSON / CSV / Obsidian Markdown。
- **被动活体书签与串推库（IndexedDB）**：在你正常浏览 X 书签、点击收藏/取消收藏或打开串推详情时，被动收割页面已返回的书签与同作者串推并写入本机 IndexedDB（零额外请求、零自动翻页、100% 本机存储绝不上传），支持本地混合检索与 Obsidian 单向 Markdown 导出（仅更新 YAML Frontmatter 托管字段与 `<!-- feedsieve:start --> ... <!-- feedsieve:end -->` 托管区，完整保留用户手写批注）。
- **创作者发现榜与带走**：官网[创作者榜](https://feedsieve.win/creators)基于近 30 天公开原创帖自动汇总创作者指标（不卖推荐、不做担保）；单博主页可复制 Top 20 爆款给 AI 分析钩子和结构，或导出 CSV。

---

## 发得顺：创作者工作室本地分析、排期与文章，都在 X 里完成

弹窗顶栏收拢为 **发现（热帖 / 博主）· 创作（概览 / 内容 / 排期）· 屏蔽（黑名单 / AI 号 / 静音词）** 三格场景导航 + 右上角全局设置齿轮。创作者工作室数据 **100% 仅存本机 `storage.local`（按登录账号分桶）**、绝不上传、不进众包、零后台轮询；所有发帖、排期与文章编辑的**最后一下永远由你点**。

- **内容 15 项隐藏转化漏斗与一键导出**（「创作 › 内容」& `/i/account_analytics/content` 原位增强条）：直接还原 X 内容分析表隐藏的 15 项单帖指标——4 步转化漏斗（曝光 → 详情展开 → 访问主页 → 涨粉）、千次曝光涨粉、外链点击率、回复曝光水分告警（回复不计原创奖励）、短帖与 X 长文章（Articles）对比；支持一键导出 UTF-8 BOM CSV 与 AI 复盘 Markdown。
- **诚实个人 RPM 区间校准 & 达标冲刺**（「创作 › 概览」& `/i/jf/creators/original_content_rewards`）：用你自己的历史实发记录对齐周二 UTC 截止的 14 天蓝V认证曝光，反推出个人 RPM 区间（`!` 悬浮透明列出每期反推公式）；未开通或暂无实发记录时**绝不瞎猜金额**，自动切换为 90 天 50 万蓝V曝光 + 500 蓝V粉丝冲刺进度条与预计达标天数。附用户主动发起的 3 步同步轻引导与默认关闭的可选首页右侧栏 3 行速览卡。
- **受众 7×24 排期联动 & 视频 `Untitled` 标题还原**：在「创作 › 排期」与排期设置里优先用创作者工作室「受众」页的 7×24 真实活跃高峰一键套用黄金发帖窗；在 `/i/account_analytics/video` 原位将 X 表格的 `Untitled` 还原为对应推文摘要直达链接，并展示视频 25% / 50% / 完播漏斗条。
- **365 天足迹与 Tone UI 离线战报卡**：「创作 › 概览」内存只读合并本机主页与 90 天工作室原创帖展示 365 天足迹热力图，并支持一键生成 `宣纸白 / 碳黑 / 鎏金黑` × `16:9 / 4:5` 的周期战报或热力图 2× PNG（**默认隐藏收益金额**，仅勾选后展示），可直接复制、下载或安全填入 X 发帖框（不替你点发布）。
- **发帖前 `Pre-Flight` 算法自检**：在 X 发帖框输入时，以纯本地确定性规则在底部显示 1 行轻提醒——检查正文外链降权、长内容回复 0 原创曝光收益、互动诱导/垃圾风险词，以及结合本机已有 7×24 受众热力图的低谷时段。零网络、零模型、零阻断，无风险时 0 像素占位。
- **发帖节奏与只读排期台**：先设集中时段、每小时上限与最小间隔，在发帖框日历旁点「排下一条」（`Alt+N`）自动填好下个空档（兼容旧版与 2026-12 新版 `x-web` 排期选择器）；「创作 › 排期」按天列出本周容量与 X「草稿 › 预排期」同步结果。
- **Markdown 直粘与本地图片**：兼容旧版 Draft.js 与 2026-12 新版 Lexical 文章编辑器，粘贴 Markdown 自动排版并自动填标题；相对路径图片与 Obsidian 嵌入先转占位段再一键上传插回原位；附字数/大纲写作小面板与每篇 5 版、最多 30 篇的本机 Markdown 自动备份。

创作者工作室私密数据、发帖节奏、本机占好的排期、读到的预排期和文章备份都只存本机（`storage.local`），不上传，也不为此额外请求 X。

---

## 辨得清：这条回复是不是 AI 写的

中文 X 的评论区正在被 AI 复读机占领：语气客气、结构工整、说了一屏等于没说。福滤娃给账号算一个「AI 味」，但**不搞单人审判**。

- **纯 CPU 端侧被动 AI 雷达初筛与 AI 味百分比**：读这个账号最近 6–20 条公开回复，先在本机以纯 CPU 规则评估回复延迟、长度变异系数、昼夜活跃熵与模板重复度——开启「仅本地运行」时零网络请求即可给出本地初筛参考结论；在线模式下对高置信明显真人直接本地快速放行以减少云端模型调用与每日配额消耗（保留手动「强制云端复核」入口），其余进入云端给 AI 味百分比、档位和一句锐评。本地初筛样本（`passiveSamples`）绝不上传云端。入口：评论区回复上的机器人图标、博主主页「AI 味」Tab、面板「AI 味」（含「测测我自己」）。
- **一个人测不算数**：你测出的结论先只给你本人看；另一个安装测到重合的回复、或独立重判落在同一侧，才对所有人公开。
- **投票定论，不再人工复核**：至少 3 个不同安装投「是 AI」且多于「是真人」，进社区 AI 号名单；「是真人」票 ≥ 3 且领先，公开为真人并撤下名单；两边都 ≥ 3 且持平则显示「社区争议中」。判定模型（DeepSeek V4.1 Flash，不可用时回落 Cloudflare Clef）只给初始判断、分数与一句话锐评，票数领先的一方优先。
- **AI 号广场**：官网 [`feedsieve.win/ai`](https://feedsieve.win/ai) 汇总可以公示的 AI / 疑似账号——判定依据、主页公开数据和最近几条公开回复，方便你决定要不要屏蔽；来源既有模型判定与社区投票，也有**维护者审计收录**（2026-11-09 首批 304 个 AI 回复机器人来自公开的 [X 机器人回复审计表](https://docs.google.com/spreadsheets/d/1CT2FFkGFzwSkY4vkEkiyF6mlmULZGuztHg8QtqFBzvI)，逐条核对后收录，感谢整理者）。疑似账号单独标注，误判可申诉。拉黑仍由你自己在 X 上点。
- **评论区标记**：已有结论的号在评论区和时间线显示「AI 味 N%」，可折叠；整块「AI 味标注」（含回复上的检测入口）可在设置 › 功能里关掉。识别范围可选全部 / 仅蓝V / 跳过蓝V；已关注和个人白名单默认不处理，已关注可在面板里单独打开自动标记。
- **能带走与填入回复框**：生成正方形分享报告图、分享带预览的链接；从推文点开的报告卡支持「填入回复框」一键附上报告图（仍由你点击回复发送）。结论过期或你想重测，都能重新发起。
- **代价说清楚**：进入云端判定时会把截断后的回复（每条 200 字、去掉短链，不含本地雷达初筛字段 `passiveSamples`）交给第三方语言模型判定一次；被判为 AI / 疑似 AI 的账号会保存最多 20 条参与判定的回复样本（含原帖摘要、回复间隔），用于官网 AI 号广场公示，判为真人时删除。「仅本地运行」模式下仅做零联网本地初筛，不调用云端模型；在线模式每个安装每天最多 20 次云端判定。详见 [`PRIVACY.md`](PRIVACY.md) 第 9 条。

---

## 数据从哪来

同类工具拿数据的方式差别很大，这直接关系到你的 X 账号安不安全：

| 做法                          | 谁在用                          | 能看多少         | 对你账号的风险                 |
| ----------------------------- | ------------------------------- | ---------------- | ------------------------------ |
| 读页面已经加载的数据          | **福滤娃**、Polaris、X-Insights | 你看到多少算多少 | 无                             |
| 扩展自动滚动页面              | X Sort                          | 几百条           | 大号会触发验证码、限流         |
| 用你的登录会话直接请求 X 接口 | XOutlier、TweetDigger           | 一年甚至全部     | X 条款禁止爬取，风控算在你头上 |

福滤娃只做第一种：只读 X 已经给页面的数据（包括 X 自己的 GraphQL 响应与 2026-12 新版 `x-web` 流式 SSR 首屏内联 `<script>` 的只读 DOM 观察与文本解析，不执行脚本、不修改页面运行时），不替你滚动、不翻页、不额外请求 X。只有三个例外，都由你主动触发：

- **AI 味检测**：会在那个账号的「回复」页往下翻几屏，读取 X 已经加载的内容；不会替你刷新或请求新数据。
- **补全这个博主**：在博主主页上一路滚到底，让 X 自己加载更多帖子；正常几十秒，再点一次随时停，不额外请求 X。
- **在 X 搜高赞帖**：打开一次普通的 X 搜索，和你自己搜完全一样。

本地数据（热帖、博主主页帖子库、创作者工作室本地分析数据、被动活体书签与串推库 IndexedDB、私密账号备注、被动互动记忆、常驻搜索频道、发帖节奏、本机占好的排期、文章备份、分享与卡片偏好、静音词镜像）只存在你的浏览器里，可在设置里分别管理或一键清空；所有纯偏好配置可在「设置 › 数据与隐私」导出 / 导入迁移（创作者工作室私密数据、活体书签库与 Local Bridge 配对令牌不随偏好打包，私密账号备注与活体书签分别支持独立导出）。会离开设备的只有：你明确拉黑 / 加白的账号（「名单上传」）、正在火的公开帖子指标（「全站热榜」）、博主主页公开帖子数字众包、官方规则匿名命中统计，以及你主动发起且未在本地快速放行的 AI 味云端判定截断回复文本（交给第三方模型判定一次），均可在设置里关闭；打开「仅本地运行」后什么都不上传（AI 味检测切换为纯本机零联网初筛）。完整说明见 [`PRIVACY.md`](PRIVACY.md)。

### 本机 Local Bridge、`feedsieve` CLI 与 Agent Skill（默认关闭、严格分权）

面向希望把本机已沉淀的 X 信号接入命令行工具或 AI 助手的用户，仓库 `packages/cli` 提供零外部依赖的 `feedsieve` CLI、本机回环守护（`127.0.0.1:41973`）与官方 Agent Skill（`packages/cli/skills/feedsieve/SKILL.md`）：

- **默认关闭、零新增权限**：扩展侧默认完全关闭 Local Bridge；仅在用户显式开启并完成 6 位配对码 + Bearer Token 授权（`0600` 权限落盘于 `~/.feedsieve/`）后，才按用户独立勾选的 5 项只读 Scope（`hot` / `bookmarks` / `profile` / `crm` / `studio`）向本机回环同步裁剪后的快照；未运行本机守护时也可零权限一键导出本地 Vault JSON 或 Obsidian Markdown。
- **只读分析 + 受控草稿，绝不碰凭证**：CLI 支持 `feedsieve status / pair / serve / hot / bookmarks / profile / studio / sync --to <dir> / draft`；其中 `sync` 将本地活体书签幂等镜像到 Obsidian 目录并严格保护用户手写批注，`draft` 仅写入本地待审核草稿队列。协议与实现层面**永不读取或传输 `ct0`/Cookie/登录凭证，永不支持自动发帖、自动点赞、自动关注或自动拉黑**。

---

## 上手

1. **装好就能用**：打开 `x.com` 正常刷，黄推自动打黄框，帖子右上角出现流速。
2. **顺手送走**：黄框操作栏直接点「拉黑」；攒多了打开弹窗「屏蔽 › 黑名单」一键批量；「静音词」同步管理 X 原生静音词。
3. **看热帖与分享**：点扩展图标，或者打开侧边栏一直挂着，「热帖」会跟着你的浏览自动更新；点击推文分享菜单可无感去追踪复制链接、复制预览代理链接或本机一键生成无损推文长截图。
4. **研究博主与记人脉**：打开他的主页往下滚一点，侧边栏「博主」看爆款倍数、基线和热力图；可一键开启「主页人气行」、点「历史对话」查往来回复、记本地私密备注，或把常用高级搜索存成右侧栏常驻频道。
5. **排发帖**：在「发帖」设置发帖节奏后，打开 X 发帖框点日历旁的「排下一条」（`Alt+N`），在「发帖」里一眼看清本周容量与已排期帖子；写长文可在 `/compose/articles` 直接粘贴 Markdown 并插入本地图片。
6. **测 AI 味**：详情页点回复 `@handle` 旁的机器人图标，或弹窗「屏蔽 › AI 号」→「测测我自己」。

更多见 [网页版使用指南](https://feedsieve.win/guide)。

---

## 安装方式

| 安装途径                                  | 说明与步骤                                                                                                                                                                                                                                                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Chrome 应用商店**                       | 打开 [Chrome 商店页面](https://chromewebstore.google.com/detail/feedsieve/amhdjglnonjaoenddnifpnljgmocfdph) 点「添加至 Chrome」，自动接收更新                                                                                                                                                          |
| **Firefox 附加组件（AMO）**               | 打开 [Firefox 商店页面](https://addons.mozilla.org/zh-CN/firefox/addon/feedsieve-fuluwa/) 点「添加到 Firefox」，自动接收更新。AMO 上另有第三方转载的 0.8.2 `feedsieve` 条目（GUID `feedsieve@feedsieve.local`），不是本项目发布，请认准「FeedSieve 福滤娃」；详见 [`docs/FIREFOX.md`](docs/FIREFOX.md) |
| **Edge / Brave / Arc 等 Chromium 浏览器** | 用上面的 Chrome 商店链接，允许来自其他商店的扩展即可                                                                                                                                                                                                                                                   |
| **离线包（GitHub Releases）**             | Chrome / Chromium：下载 `feedsieve-*-chrome.zip` 解压 → `chrome://extensions` 打开开发者模式 → 加载已解压的扩展程序。Firefox：下载 `feedsieve-*-firefox.zip` → `about:debugging#/runtime/this-firefox` → 临时载入附加组件                                                                              |
| **从源码构建**                            | 见下方本地开发（Node ≥ 22、pnpm）                                                                                                                                                                                                                                                                      |

---

## 系统工作流程

```text
x.com 页面
  │
  ├── [MAIN World] 只读网络桥：只读 X 自己的 GraphQL 响应 + 2026-12 流式 SSR 内联 <script> 文本解析
  │        （不执行脚本、不改页面运行时、不改请求、不发额外请求）
  │   [MAIN World] Link Clean Bridge：仅在点击原生「复制链接」瞬间单次武装去追踪参数，同帧撤防
  │        │
  │        ▼
  │   [ISOLATED World] 严格消毒后按模块分流（重模块 chunks/lazy-*.js 随包按需本地加载，零远程代码）
  │        │
  │        ├─ 检测：后台集中解析社区签名黑名单 + 开源词库 + 社区规则包订阅（仅 mark/fold）+ 模糊指纹
  │        │        → 自己、关注、白名单一票豁免 → 黄框 + 理由（徽章二次确认 / 手动拉黑居中确认）
  │        │        → 用户确认 → 拉黑队列（400/24h、随机间隔、429 熔断）→ X 原生 Block
  │        │
  │        ├─ 热度与分享：流速、量级与事前爆款 2.0 → 后台汇总所有 X 标签页（storage.session）
  │        │        → 弹窗 / 侧边栏「热帖」（含 CRM 加权回复狙击）；正在火的公开帖子指标 → 全站热榜（可关）
  │        │        → 分享菜单：去追踪 / 预览代理 / 本机 Canvas 推文卡片图（仅直连 X 静态图 CDN，不上传）
  │        │
  │        ├─ 主页、书签与轻 CRM：博主本地帖子库（storage.local）+ 被动活体书签与串推库（IndexedDB）
  │        │        → 匿名帖子数字众包 → 官方 API（可关）；书签库 100% 纯本机，支持 Obsidian 单向导出
  │        │        → 历史对话 / 被动互动记忆 / 私密账号备注 / 常驻搜索频道（100% storage.local，绝不上传）
  │        │
  │        ├─ 创作与发帖：创作者工作室本地分析（100% 本机）+ 发帖框 Pre-Flight 本地算法自检（零网络）
  │        │        → 读 X「草稿 › 预排期」→ 本地节奏算每小时名额 → 填进 X 发帖框 / 安排表
  │        │        → 文章编辑器（Draft.js / Lexical）：Markdown 转 X 格式 + 本机备份（都不自动提交）
  │        │
  │        └─ AI 味：你点检测 → 读回复页已加载内容 → 先经纯 CPU 端侧被动 AI 雷达初筛（支持仅本地运行）
  │                 → 在线高置信真人快速放行，其余走官方 API 判一次 → 多人重合才公开 / 评论区标记 / 填入回复框
  │
  ├── 扩展后台 ──> 官方 API：签名名单、词库与只读规则包（/v1/packs/*）下载、名单上传、全站热榜、主页众包、AI 味判定
  └── [可选·默认关闭] Local Bridge（127.0.0.1:41973，6 位配对码 + Bearer Token + 5 项只读 Scope）──> feedsieve CLI / Agent Skill
```

---

## 本地开发与贡献

本项目采用 Monorepo 架构管理：

| 模块路径                   | 职责与技术栈                                                                                            |
| -------------------------- | ------------------------------------------------------------------------------------------------------- |
| `apps/extension`           | 扩展本体：**WXT + React 19 + TypeScript**，Manifest V3；弹窗与侧边栏共用一套界面                        |
| `apps/community-api`       | 社区后端：**Cloudflare Workers + Hono + PostgreSQL（Drizzle + Hyperdrive）+ R2**，支持 Ed25519 签名分发 |
| `apps/admin`               | 维护后台：React + Tailwind，受 Cloudflare Access 身份断言保护                                           |
| `packages/detector`        | 独立检测器纯逻辑与金标测试语料库（Golden Corpus）                                                       |
| `packages/block-queue`     | 具备自适应退避与熔断特性的拉黑队列状态机                                                                |
| `packages/x-adapter`       | X 页面 DOM/网络读取与原生动作适配层                                                                     |
| `packages/metrics`         | 流速、量级、热度分、爆款倍数与博主基线等指标的纯函数                                                    |
| `packages/community-lists` | 共享的社区名单序列化、解析、Ed25519 验签与社区规则包/Starter Pack 安全校验契约                        |
| `packages/cli`             | 零外部依赖本机回环 Local Bridge 服务、`feedsieve` CLI 与官方 Agent Skill 模板（严格分权、默认关闭）    |
| `community/`               | 规范的 YAML 名单源文件、Schema、每日镜像快照，以及社区规则包与关注清单（`community/packs/`）            |

### 常用命令

```sh
git clone https://github.com/realchendahuang/feedsieve.git
cd feedsieve
pnpm install
git config core.hooksPath .githooks     # 启用本地 pre-push 质量门禁

pnpm verify                   # 执行全量质量门禁（Lint + Typecheck + 全量单测 + 扩展构建）
pnpm build:extension          # 编译扩展，产物位于 apps/extension/.output/chrome-mv3
pnpm keyword-packs:build      # 由公开 YAML 词库构建签名官方词库 JSON
pnpm release 0.24.0         # 发版：校验 CHANGELOG → verify → tag → GitHub Release
```

贡献准则见 [`CONTRIBUTING.md`](CONTRIBUTING.md)；设计文档在 [`docs/`](docs/README.md)。

---

## Star History

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=realchendahuang/feedsieve&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=realchendahuang/feedsieve&type=Date" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=realchendahuang/feedsieve&type=Date" />
  </picture>
</p>

---

## 开源许可

本项目依据 [MIT License](LICENSE) 开源。

### 开源范围

- **开源**：浏览器扩展、检测器、拉黑队列、X 适配层、社区 API、名单评分算法、名单 Schema、公开名单与词库、生成脚本。
- **闭源**：小筛子周刊（作者的另一款产品，独立仓库、独立服务）。它不依赖本仓库代码，也不接触本仓库的用户数据。
- **商标不在许可范围内**：FeedSieve、福滤娃、小筛子周刊 的名称与图标归作者所有。fork 可以改代码，但上架商店时请换名称与图标——商店要求唯一名称，也避免用户混淆。

### 开源不等于没有门禁

只接受 PR；名单改动必须过 Schema 校验与净票阈值；商店包由维护者本机签名发布，PR 不打包。
