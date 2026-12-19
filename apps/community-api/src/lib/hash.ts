export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/** 对两个字符串做 SHA-256 摘要后常数时间比较，避免长度/前缀侧信道。 */
export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(a)),
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(b)),
  ]);
  const ba = new Uint8Array(ha);
  const bb = new Uint8Array(hb);
  if (ba.length !== bb.length) return false;
  let diff = 0;
  for (let index = 0; index < ba.length; index += 1) {
    diff |= (ba[index] ?? 0) ^ (bb[index] ?? 0);
  }
  return diff === 0;
}

// 服务器加盐哈希：原始 installation UUID 绝不落库（OPEN_SOURCE_GOVERNANCE.md §5）
// salt 缺配时 `${salt}:${id}` 里的 salt 是 undefined，哈希退化为确定性的
// "undefined:<id>"（等价无盐，DB 泄露可离线穷举）——必须 fail closed，不能静默退化。
/**
 * 盐只要「配了」就能用：缺失、空串、被拼成字符串 "undefined" 时 fail closed。
 *
 * 2026-09-08 曾加过「至少 16 位」的检查，但线上一直在用的盐不到 16 位，检查一上线，
 * 所有用安装哈希的接口（名单上传、抢救、反馈样本、贡献统计）都返回 500，持续到 2026-10-30。
 * 换盐会让 3738 个历史安装的哈希全部对不上（撤票失效、可能重复计票），所以沿用旧盐、放宽检查。
 * 新部署仍建议用 ≥ 32 位随机盐。
 */
export function isUsableSalt(salt: unknown): salt is string {
  return typeof salt === 'string' && salt.trim().length > 0 && salt !== 'undefined';
}

export async function hashInstallationId(salt: string, installationId: string): Promise<string> {
  if (!isUsableSalt(salt)) {
    throw new Error('installation_salt_missing');
  }
  return sha256Hex(`${salt}:${installationId}`);
}

// IP 哈希：独立域前缀（与安装哈希不交叉），同样的 fail-closed 盐检查。
// 原始 IP 绝不落库（0001 隐私红线）。
export async function hashIp(salt: string, ip: string): Promise<string> {
  if (!isUsableSalt(salt)) {
    throw new Error('installation_salt_missing');
  }
  return sha256Hex(`ip:${salt}:${ip}`);
}

function expandIpv6(ip: string): string[] | null {
  const halves = ip.toLowerCase().split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  if (!groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) return null;
  return groups.map((group) => String(parseInt(group, 16)));
}

/**
 * IP 段：IPv4 取前 3 段（/24），IPv6 取前 3 组（/48）；IPv4 映射的 IPv6（::ffff:1.2.3.4）按 IPv4 算。
 * 同一家庭宽带、同一台机器换安装/会话还是同一段。
 */
export function ipNet(ip: string): string {
  const trimmed = ip.trim();
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/i.exec(trimmed);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}`;
  const groups = expandIpv6(trimmed);
  return groups ? `v6:${groups.slice(0, 3).join(':')}` : `raw:${trimmed}`;
}

/**
 * IP 网段加盐截断哈希（16 位 hex）：用于跨天投票/抢救/别名共识/AI 确认的多网段独立性校验。
 * - 仅保留网段级粒度（丢失 IPv4 主机位 / IPv6 后 80 位），绝不存原始或完整 IP；
 * - 独立域前缀 `ipnet:`，与安装哈希、完整 IP 限流哈希及热榜/规则命中日盐哈希严格域分离；
 * - 跨天保持稳定，防止单 IP 跨 UTC 午夜伪装成两个网段。
 */
export async function hashIpNet(salt: string, ip: string): Promise<string> {
  if (!isUsableSalt(salt)) {
    throw new Error('installation_salt_missing');
  }
  return (await sha256Hex(`ipnet:${salt}:${ipNet(ip)}`)).slice(0, 16);
}

/** 从可选客户端 IP 计算网段哈希；空串或未提供时返回 null。 */
export async function optionalIpNetHash(
  salt: string,
  ip: string | null | undefined,
): Promise<string | null> {
  const trimmed = ip?.trim();
  if (!trimmed) return null;
  return hashIpNet(salt, trimmed);
}
