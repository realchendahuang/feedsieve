# Firefox 支持

Firefox 版与 Chrome 版共用同一套代码，构建目标为 MV3。当前状态：**Chrome / Firefox 双端均已上架**；官方 AMO 条目 [FeedSieve 福滤娃](https://addons.mozilla.org/zh-CN/firefox/addon/feedsieve-fuluwa/) 的 0.15.0 已通过审核并公开（2026-11-05 前后），0.18.0 已于 2026-11-08 提交，0.20.0 已于 2026-12-09 提交，0.22.1 已于 2026-12-16 更新，**0.24.0**（新增一键原生媒体下载 `downloads`、账号属地徽章、本地自定义过滤规则、串推纯净阅读导出、端侧内联翻译降级提示及 2026-12-20 `x-web` 适配加固）准备提交审核（含 AMO 审核用源码包）。

> **AMO 上的 `feedsieve` 条目不是本项目发布的。** 2026-09-07，AMO 账号「AI小鲸鱼」在注册 19 分钟后用 `feedsieve@feedsieve.local` 上架了 0.8.2；该 ID 和条目属于对方，不能复用。`feedsieve@feedsieve.win` 也被对方占成了非公开条目（上传时报重复 ID），官方改用 `feedsieve-official@feedsieve.win` 另建条目；不举报对方，靠官方条目、README 和审核说明区分。详见下方「AMO 上架」。

## 构建

```sh
pnpm --filter @feedsieve/extension build:firefox
pnpm check:extension:firefox
```

产物在 `apps/extension/.output/firefox-mv3/`。校验脚本会检查 MV3、Gecko ID、权限、`sidebar_action`、`background.scripts`、MAIN world 网络桥和入口文件。

> 懒加载模块说明：自 0.20.0 起，内容脚本将重模块拆分为独立随包 ESM 块，由 `lazy-chunk.ts` 经固定闭集白名单按需调用本地 `import(browser.runtime.getURL(...))` 加载（共 8 个固定文件，含 `chunks/lazy-post-insight.js` 与 0.24.0 新增的 `chunks/lazy-media-download.js`、`chunks/lazy-thread-reader.js`），零远程代码；`web_accessible_resources` 同步收窄至 `['chunks/lazy-*.js']`（仅 `https://x.com/*`），不暴露弹窗或其他无关 chunk。

发版打包（含 `web-ext lint`、zip 审计和 AMO 审核用完整源码包）：

```sh
sh scripts/pack-firefox.sh
```

产出 `feedsieve-<version>-firefox.zip`、`feedsieve-<version>-firefox-source.zip` 及各自 `.sha256`。源码包只含 `apps/extension`、`packages/*`、`community/*` 和根配置；已验证从源码包 `pnpm install --frozen-lockfile` 后构建出的产物与提交 zip 完全一致。

## 本机调试

### 方式一：about:debugging（推荐）

1. 打开 Firefox，地址栏输入 `about:debugging#/runtime/this-firefox`
2. 点「临时加载附加组件」，选择 `apps/extension/.output/firefox-mv3/manifest.json`
3. 侧边栏会出现 FeedSieve；工具栏弹窗在扩展菜单里
4. 改代码后重新 build，在 about:debugging 里点「重载」

### 方式二：web-ext

```sh
npx web-ext run --source-dir apps/extension/.output/firefox-mv3
```

`web-ext run` 会用临时 profile 启动 Firefox 并自动加载扩展；关闭终端后临时扩展消失。

## 与 Chrome 版的差异

| 项           | Chrome                                 | Firefox                                                                         |
| ------------ | -------------------------------------- | ------------------------------------------------------------------------------- |
| 侧边栏       | `side_panel` + `sidePanel` 权限        | `sidebar_action` + 同一个 `popup.html`                                          |
| 后台         | service worker                         | `background.scripts`（事件页，空闲会停）                                        |
| 权限         | storage / unlimitedStorage / sidePanel / downloads | storage / unlimitedStorage / downloads                                          |
| Gecko ID     | —                                      | `feedsieve-official@feedsieve.win`（官方 ID；`.local` / `.win` 都被第三方占用） |
| 最低版本     | —                                      | Firefox 140；暂不声明 Android（侧边栏 / 弹窗未验收）                            |
| 数据传输声明 | 商店隐私权表单                         | `browser_specific_settings.gecko.data_collection_permissions`                   |

`getChromeSidePanel()` 在 Firefox 下用 `browser.sidebarAction` 模拟 `open` / `close`，调用方无需分支。两者都要求用户手势，从 content script 转发点击时可能失败，界面按「侧边栏打开失败」提示。

- **`downloads` 权限（0.24.0 新增）**：仅在用户主动点击推文下载图标时，由后台调用原生 `browser.downloads.download` 直拉 `pbs.twimg.com` / `video.twimg.com` 保存至本机 `FeedSieve/` 子目录，不申请额外 `host_permissions`；后台严格校验扩展来源、域名白名单与文件名（防路径穿越）。
- **内联翻译降级体验**：Chrome 等支持端侧 `Translator` API 的浏览器可直接本地离线翻译；Firefox 暂未提供内置 `Translator` API 时，不会静默发起任何外部请求，而是提示并由用户点击后按目标语言在新标签打开 `fixupx.com/.../zh` 或 `/en` 预览链接。

## AMO 上架

### 先处理第三方转载条目

AMO 上的 <https://addons.mozilla.org/zh-CN/firefox/addon/feedsieve/>（0.8.2，GUID `feedsieve@feedsieve.local`）不是本项目发布：

- 账号「AI小鲸鱼」创建于 2026-09-07T20:33Z，19 分钟后（20:52Z）就上架了 FeedSieve 0.8.2
- 同一账号还发布了 `xclipper-firefox@example.com`（X/Twitter Web Clipper），同样是占位 GUID
- 该包的 manifest 没有 author / homepage，support 链接却指向本项目的 GitHub Issues；数据收集声明为 `none`，也没有许可证和隐私政策
- 包内只有旧 API 域名 `feedsieve-api.chendahuang.com`（已失效），没有任何新域名；代码看起来是旧版原样转载，但更新权在对方手里，不能引导用户安装

处理方式（2026-11-02 确认不举报）：

1. 对方条目继续留在 AMO，我们不更新它，也不把官方 ID 改成 `.local`
2. `feedsieve@feedsieve.win` 也被对方占成了非公开条目——上传 0.13.1 时报「发现重复的附加组件 ID」
3. 官方改用 `feedsieve-official@feedsieve.win` 另建条目；标题用「FeedSieve 福滤娃」，名称冲突时再加「（官方）」
4. README 和 listing 里说明 AMO 上已有的 0.8.2 条目不是官方发布，避免用户装错

### 官方版提交

上架文案、字段、数据收集勾选和审核员说明见 [`AMO-LISTING.md`](AMO-LISTING.md)。

提交记录：2026-11-02 提交 0.13.2；0.15.0 通过审核上线；2026-11-08 提交 0.18.0；2026-12-09 提交 0.20.0；2026-12-16 更新至 0.22.1；2026-12-20 准备提交 0.24.0（附源码包，同步 `downloads` 权限、2026-12-20 `x-web` `kind:0,value` SSR 流式载荷兼容、0.24.0 新功能与 8 个 `chunks/lazy-*.js` 审核说明）。条目 <https://addons.mozilla.org/zh-CN/firefox/addon/feedsieve-fuluwa/>，审核通过后 AMO 自动发布，已装 0.8.2 的第三方条目用户不会自动迁移到官方条目。

发版前：

1. 用登录了 X 的 Firefox 完成下方「尚未验证」清单
2. `pnpm check:extension:firefox` 通过
3. `npx web-ext lint --source-dir apps/extension/.output/firefox-mv3`，要求 0 errors
4. 更新 `PRIVACY.md`、本文件和 `CHANGELOG.md`；确认 `data_collection_permissions` 与隐私政策逐项对应

提交时：

1. 在 [AMO 开发者中心](https://addons.mozilla.org/developers/) 新建条目（官方 ID `feedsieve-official@feedsieve.win`），上传 Firefox zip
2. 附完整 monorepo 源码 zip（WXT 默认 sources.zip 只含扩展子目录，不含 `packages/*`）和构建说明
3. 审核说明里写清：零远程代码（`chunks/lazy-*.js` 仅固定随包白名单文件按需本地动态导入，`web_accessible_resources` 收窄为 `['chunks/lazy-*.js']`）；`downloads` 权限仅用于用户点击下载时直拉 `pbs.twimg.com` / `video.twimg.com` 保存至 `FeedSieve/`（严格域名白名单与文件名消毒，无额外主机权限）；Firefox 无内置端侧 `Translator` API 时仅提示点击按目标语言打开 `fixupx.com/.../zh` 或 `/en`；2026-12 `x-web` 流式 SSR 内联 `<script>` 只做只读 DOM 观察与文本解析（含 2026-12-20 `kind:0,value` 流式 JSON 载荷，跳过非 JSON 普通值；不执行脚本、不改运行时、不发额外请求）；AI 味检测会把公开回复交给第三方语言模型判定一次；`browser.storage` 与 `https://x.com/*` 主机权限的用途（不申请 `api.x.com` 或 `api.feedsieve.win` 主机权限）；并说明官方发布（`feedsieve-official@feedsieve.win`）与转载条目的区别
4. listing：MIT 许可证、隐私政策 URL、主页 `https://feedsieve.win/`、截图、当前功能描述；数据收集选网站内容 / 用户活动 / 唯一标识 / 认证信息四类
5. 只勾桌面 Firefox；Android 等真机验收后再开

审核通过后 AMO 自动发布。

## 已验证 / 未验证

已在 macOS + Firefox 159 验证：

- 临时加载、扩展 ID 识别
- 侧边栏渲染，热帖 / 主页 / 发帖 / AI 味 / 清理 / 设置六个视图切换
- background 事件页按需唤醒（about:debugging 显示「运行中」）
- `check-firefox.mjs` 全项通过
- `web-ext lint`：0 errors（0.20.0 起文章编辑器静态 SVG 改用 DOM API 创建消除 4 条告警；剩余良性警告为 React DOM、Android `strict_min_version` 提示，以及 `lazy-chunk.ts` 本地白名单 `import()` 提示）

尚未验证（需要真实 X 登录态）：

- x.com（含 2026-12 新版 `x-web` 流式 SSR 首屏）上的内容脚本标注、MAIN world 网络桥与 `link-clean-bridge`
- Firefox 140+ 内容脚本按需动态加载 `chunks/lazy-*.js`（`lazy-ai-check.js` / `lazy-article-editor.js` / `lazy-media-download.js` / `lazy-note-editor.js` / `lazy-post-insight.js` / `lazy-search-assist.js` / `lazy-thread-reader.js` / `lazy-tweet-card.js`）
- 拉黑 / 撤销、关注保护、名单上传开关
- Firefox for Android
