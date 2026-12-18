# FeedSieve 社区规则包与关注清单（`community/packs/`）

本目录存放通过开源 PR 审阅的社区主题过滤规则包（`filters/`）与一键关注清单 Starter Pack（`starters/`），由 `index.json` 统一索引。

## 目录结构

- `index.json`：公开目录索引（含各包路径、版本、条目数与 SHA-256 校验值）
- `filters/*.json`：垂直领域过滤规则包（`kind: "filter"`）
- `starters/*.json`：垂直领域优质创作者入门清单（`kind: "starter"`）

## 硬性红线（自动门禁校验）

1. **封闭被动声明式 Schema**：仅允许字面词条、有序词组、安全线性正则与结构化 `when` 条件；严禁任何脚本、表达式代码或未知字段。
2. **禁止自动拉黑与共识计票**：过滤包 `default_action` 仅允许 `fold`（温和折叠）或 `mark`（标黄待核对），绝不自动拉黑，也不参与社区共识计票或训练样本上报。
3. **ReDoS 安全门禁**：每个过滤包最多 30 条正则，单条不超过 120 字符；自动拦截反向引用、环视、嵌套量词、重叠分支量词与多项式回溯通配链。
4. **Starter Pack 公益红线**：每份关注清单必须显式携带 `pledge`（免费公益策展、不卖推荐），每条账号必须附带公开推荐理由 `note`，头像仅限 `pbs.twimg.com`，且不得包含官方黑名单账号；绝不做自动关注。

## 提交 PR 维护你的垂直包

1. 在 `filters/` 或 `starters/` 新增符合 `@feedsieve/community-lists` `validateCommunityPack` 规范的 JSON 文件。
2. 更新 `index.json` 中的条目与对应文件 SHA-256。
3. 运行 `pnpm vitest run packages/community-lists` 确认 Schema、SHA-256、ReDoS 门禁与黑名单交叉校验全部通过后提交 PR。
