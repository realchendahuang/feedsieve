import { describe, expect, it } from 'vitest';
import { validateWhitelistEntry } from '../src/maintainer-whitelist';

describe('validateWhitelistEntry', () => {
  it('剥离前导 @ 并统一转小写', () => {
    const res = validateWhitelistEntry({
      handle: '@Alice_Dev',
      note: '长期分享开源工具',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.handle).toBe('alice_dev');
  });

  it('对 name 与 note 去除 NUL 字符', () => {
    const res = validateWhitelistEntry({
      handle: 'bob',
      name: 'Bo\u0000b',
      note: '正常\u0000创作者账号',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.name).toBe('Bob');
    expect(res.value.note).toBe('正常创作者账号');
  });

  it('拒绝非法 handle', () => {
    expect(validateWhitelistEntry({ handle: '@@alice', note: '合法说明文字' }).ok).toBe(false);
    expect(validateWhitelistEntry({ handle: 'bad handle', note: '合法说明文字' }).ok).toBe(false);
  });
});
