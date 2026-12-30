import { describe, expect, it } from 'vitest';
import { listCardOgSvg, siteOgSvg, wrapLines } from '../src/site/og';

describe('OG 卡模板与折行', () => {
  it('长文本折成多行，不超宽', () => {
    const text =
      '「每条都是先肯定再补一句泛化建议，跨十二个人用同一副骨架，工整得像模板工厂流水线出来的。」';
    const lines = wrapLines(text, 650, 26, 3);
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(
      lines.map((line) => Array.from(line).length).reduce((a, b) => a + b, 0),
    ).toBeLessThanOrEqual(Array.from(text).length);
  });

  it('超三行时最后一行带省略号', () => {
    const long = '「' + '工'.repeat(120) + '」';
    const lines = wrapLines(long, 650, 26, 3);
    expect(lines).toHaveLength(3);
    expect(lines[2]!.endsWith('…')).toBe(true);
  });

  it('站点与公示页 OG 卡正确渲染且无 undefined', () => {
    const siteSvg = siteOgSvg({ blacklistCount: 698, whitelistCount: 131 }, null);
    expect(siteSvg).toContain('698');
    expect(siteSvg).toContain('131');
    expect(siteSvg).not.toContain('undefined');

    const listSvg = listCardOgSvg(
      {
        title: '黑名单公示',
        line: '拉黑票 − 误标票 ≥ 3',
        big: '698',
        bigLabel: '条黑名单账号',
        sub: '快照 2026.12.30.1',
      },
      null,
    );
    expect(listSvg).toContain('黑名单公示');
    expect(listSvg).toContain('698');
    expect(listSvg).not.toContain('undefined');
  });
});
