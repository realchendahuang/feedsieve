import { describe, expect, it } from 'vitest';
import { hashInstallationId, hashIp, hashIpNet, ipNet, optionalIpNetHash } from '../src/lib/hash';

describe('installationId 加盐哈希', () => {
  it('正常出盐', async () => {
    const hash = await hashInstallationId('0123456789abcdef', 'install-1');
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    // 盐进消息：同 id 不同盐哈希不同
    const otherSalt = await hashInstallationId('fedcba9876543210', 'install-1');
    expect(hash).not.toBe(otherSalt);
  });

  it('salt 缺失 / 空串 fail closed：无盐哈希可离线穷举，绝不静默退化', async () => {
    for (const salt of [undefined, '', '   ', 'undefined']) {
      await expect(hashInstallationId(salt as unknown as string, 'install-1')).rejects.toThrow(
        'installation_salt_missing',
      );
      await expect(hashIpNet(salt as unknown as string, '203.0.113.5')).rejects.toThrow(
        'installation_salt_missing',
      );
    }
  });

  it('沿用线上不到 16 位的旧盐：历史安装的哈希保持不变', async () => {
    const hash = await hashInstallationId('short-salt', 'install-1');
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).toBe(await hashInstallationId('short-salt', 'install-1'));
  });

  it('hashIpNet 按 IPv4 /24 与 IPv6 /48 归一化、取 16 位截断哈希且与 hashIp 域分离', async () => {
    const salt = '0123456789abcdef';
    expect(ipNet('203.0.113.10')).toBe('203.0.113');
    expect(ipNet('::ffff:203.0.113.99')).toBe('203.0.113');
    expect(await hashIpNet(salt, '203.0.113.10')).toBe(await hashIpNet(salt, '203.0.113.200'));
    expect(await hashIpNet(salt, '203.0.113.10')).not.toBe(await hashIpNet(salt, '203.0.114.10'));
    expect(await hashIpNet(salt, '2001:db8:1:2::1')).toBe(
      await hashIpNet(salt, '2001:db8:1:ffff::9'),
    );
    expect(await hashIpNet(salt, '203.0.113.10')).toMatch(/^[0-9a-f]{16}$/);
    // 与完整 IP 哈希严格域分离
    expect(await hashIpNet(salt, '203.0.113.10')).not.toBe(
      (await hashIp(salt, '203.0.113.10')).slice(0, 16),
    );
    expect(await optionalIpNetHash(salt, '   ')).toBeNull();
    expect(await optionalIpNetHash(salt, undefined)).toBeNull();
  });
});
