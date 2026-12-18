---
name: feedsieve
description: 通过本地回环安全分权桥（FeedSieve Local Bridge）使用 `feedsieve` CLI 读取去噪热帖、活体书签、博主基线/CRM 备注、创作者 15 项漏斗与热力图，同步 Obsidian 知识库，以及写入需人类审核的受控草稿。适用于情报早报、创作者数据复盘、素材检索写作与书签沉淀。
---

# FeedSieve Local Bridge Agent Skill

本技能指导 Agent 通过本地 `feedsieve` CLI 与本机回环服务（`http://127.0.0.1:41973`）安全协同，消费 FeedSieve 浏览器扩展被动采集并经用户显式授权的本地快照。

## 安全红线（绝对禁止违背）

1. **绝不索取或读取任何登录凭证**：严禁请求、读取、拼接或传递 X 的 `ct0`、Cookie、`auth_token` 或浏览器会话文件。
2. **绝不代发或自动互动**：协议层与 CLI 彻底禁止自动发帖、自动点赞、自动关注、自动拉黑。所有文案产出只能通过 `feedsieve draft` 写入本地受控待取队列，由用户在 X 编辑器中人工审核后亲自点击发布。
3. **严格最小权限分权**：5 个只读 Scope（`hot` / `bookmarks` / `profile` / `crm` / `studio`）默认全关闭。若命令返回 `scope_not_authorized` 或 `bridge_not_paired`，只提示用户自行在扩展设置页按需勾选并完成 6 位配对码授权，**不得**擅自放宽或篡改 `~/.feedsieve/bridge-token.json`。
4. **绝不覆盖用户手写批注**：同步书签到 Obsidian 时一律使用 `feedsieve sync --to <dir>`，依赖 `<!-- feedsieve:start -->` / `<!-- feedsieve:end -->` 托管区幂等合并，绝不直接覆写目标 Markdown 文件。

## 命令速查与调用时机

所有命令均支持 `--json`（Agent 优先使用 `--json` 获取结构化数据）与 `--data-dir <path>`。

| 命令 | 何时调用 | 所需 Scope |
| --- | --- | --- |
| `feedsieve status --json` | 每次任务开始前检查配对状态、已授权 Scope 与本地 Vault 更新时间 | 无 |
| `feedsieve hot --limit <N> --json` | 获取已去黄去 AI 的提纯热帖与高潜力回复机会 | `hot` |
| `feedsieve bookmarks --query <q> [--author <h>] --limit <N> --json` | 按关键词、短语、标签或作者检索本地活体书签与串推全文 | `bookmarks` |
| `feedsieve profile <handle> --json` | 查指定博主的账号基线与本地 CRM 备注/互动记忆（自动按授权裁剪） | `profile` 和/或 `crm` |
| `feedsieve studio --json` | 读取 15 项创作者私密漏斗指标、Top 帖与 7×24 受众活跃热力图 | `studio` |
| `feedsieve sync --to <dir> [--dry-run] --json` | 将本地活体书签单向幂等镜像为 Obsidian Markdown | `bookmarks` |
| `feedsieve draft (--text <t> \| --file <md>) [--kind post\|article] [--title <t>] --json` | 将定稿文案送入本地草稿待取队列，等待人工审核发布 | 受控草稿队列 |

## 4 套高杠杆工作流

### 工作流 1：每日 10 条零噪声信号早报
1. 运行 `feedsieve status --json` 确认 `hot` 已授权且快照较新。
2. 运行 `feedsieve hot --limit 10 --json` 拉取已去黄去 AI 的高信噪比热帖。
3. 如需结合博主背景或过往关系筛选回复优先级，仅对前 3–5 位作者调用 `feedsieve profile <handle> --json`（未授权 `profile`/`crm` 时自动跳过）。
4. 输出结构化早报：每条提炼「核心信息 / 值得关注的理由 / 高价值切入回复角度（1 句）」，按机会分排序，不掺水。

### 工作流 2：15 项创作者私密漏斗归因与窗口优化
1. 运行 `feedsieve studio --json` 获取 15 项私密漏斗数据（曝光、详情展开、主页访问、关注转化、书签率等）与 7×24 热力图。
2. 定位最大断层环节（如高曝光低主页点击、高点赞低书签转化），对比 `topPosts` 的结构特征给出 3 条可执行改进动作。
3. 从 7×24 热力图提炼 Top 3 黄金发布窗口，输出简洁复盘结论。

### 工作流 3：借热帖 + 活体书签起草 X Article / 深度帖
1. 用 `feedsieve hot --limit 10 --json` 锁定当下有讨论势能的切题热点。
2. 用 `feedsieve bookmarks --query "<核心关键词>" --limit 15 --json` 调取用户平时沉淀的活体书签、串推与个人备注作为独家论据，拒绝空洞拼接。
3. 起草结构清晰的短帖或长文 Markdown，落盘或直接调用：
   ```bash
   feedsieve draft --kind article --title "<标题>" --file ./draft.md --json
   ```
   （短帖使用 `--kind post --text "<正文>"`）。
4. 明确告知用户草稿 ID，提醒其**不会自动发布**，需打开 X 编辑器人工审校后亲自发送。

### 工作流 4：Obsidian 活体书签单向安全沉淀
1. 先执行预演核对变更范围：
   ```bash
   feedsieve sync --to "<Obsidian目标目录>" --dry-run --json
   ```
2. 向用户确认新增/更新条数后执行正式同步：
   ```bash
   feedsieve sync --to "<Obsidian目标目录>" --json
   ```
3. 核验 `created` / `updated` / `unchanged` 统计，确认用户写在 `<!-- feedsieve:end -->` 之后的个人批注与自定义 Frontmatter 均已完整保留。

## 异常处理指引

- 返回 `bridge_not_paired`：告知用户尚未配对，引导其先在扩展设置页开启 Local Bridge 获取 6 位配对码，并执行 `feedsieve pair --code <6位码> --scopes <按需域>`。
- 返回 `scope_not_authorized`：明确指出缺少哪个 Scope，不要尝试绕过或读取未授权本地文件。
- 返回 `snapshot_not_found` 或快照为空：提示用户在浏览器扩展内点击同步快照，或确认本机 `feedsieve serve` 正在 `127.0.0.1:41973` 运行。
