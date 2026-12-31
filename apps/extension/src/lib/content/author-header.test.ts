// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { findAuthorMetaRow } from './author-header';

describe('findAuthorMetaRow', () => {
  it('普通推文返回作者区最后一个非自家装饰子行', () => {
    const area = document.createElement('div');
    area.innerHTML =
      '<div id="name">Alice</div><div id="meta">@alice · 1h</div><span class="fs-tier">12K</span>';
    expect(findAuthorMetaRow(area)?.id).toBe('meta');
  });

  it.each(['推广', 'Promoted', '广告', 'Ad'])(
    '末尾为纯文本广告标签「%s」时回退到 nameArea，避免破坏广告判定',
    (label) => {
      const area = document.createElement('div');
      area.className = 'x-middot-group';
      area.innerHTML = `<div><a href="/sponsor">Sponsor</a></div><span>${label}</span>`;
      expect(findAuthorMetaRow(area)).toBe(area);
    },
  );
});
