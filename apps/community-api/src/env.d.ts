// Worker 运行时绑定。
declare namespace Cloudflare {
  interface Env {
    /** PostgreSQL 经 Hyperdrive 接入；用 src/db/client.ts 的 getDb(env) 访问 */
    HYPERDRIVE: Hyperdrive;
    /** 公开、版本化的关键词词库生成物；源文件仍提交在 community/keyword-packs/。 */
    KEYWORD_PACKS?: R2Bucket;
    ASSETS: Fetcher;
    /** 官网公开页（/ /lists /styles.css /assets）仅服务这个 hostname；缺省 = 该域名 404。 */
    SITE_HOST?: string;
    INSTALLATION_SALT: string;
    /** 快照与词库发布者私钥（PKCS8 DER base64，见 scripts/keygen.mjs）；缺省 = 不签名 */
    SIGNING_PRIVATE_KEY?: string;
    /** 签名使用的 key_id（对应扩展内置 trusted-keys.ts 的公钥） */
    SIGNING_KEY_ID?: string;
    /** "1" = 公开快照端点只服务已签名行；缺省 = 兼容旧部署（不设门槛） */
    REQUIRE_SIGNED_SNAPSHOTS?: string;
    /** "1" = 词库后台发布/回滚必须带发布者签名，密钥缺失时拒绝发布；缺省 = 兼容本地/CI（不设门槛） */
    REQUIRE_SIGNED_KEYWORD_PACKS?: string;
    /** 设置后随签名快照下发「破坏性动作暂停」开关（值为公开理由）；清除即恢复 */
    DESTRUCTIVE_KILL_SWITCH?: string;
    /** Agent 维护通道密钥（`id:secret` 逗号分隔，secret ≥16 位）；缺省 = 该通道不可用 */
    AGENT_API_KEYS?: string;
    /** 部署环境标记 */
    WORKER_ENV?: string;
    /** 仅测试："1" 时允许在 withDb 作用域外调用 getDb（vitest.config.ts 注入） */
    FEEDSIEVE_TEST?: string;
    /** 全站热榜的独立加盐（≥16 位，线上用 wrangler secret put 设置）；缺省回落 INSTALLATION_SALT */
    HOT_SALT?: string;
    /** 全站热榜上榜所需的最少不同会话数（1–20）；不设时按最近 2 小时的活跃上报人数自动定（1 → 2 → 3） */
    HOT_MIN_REPORTERS?: string;
    /** 扩展上报全站热榜观测的间隔（分钟，5–60，默认 15）；随上报响应下发，调长即可降写入量 */
    HOT_UPLOAD_INTERVAL_MIN?: string;
  }
}
