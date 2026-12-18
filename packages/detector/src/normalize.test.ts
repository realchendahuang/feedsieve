import { describe, expect, it } from 'vitest';
import { detect } from './detect';
import {
  normalizeForRuleMatch,
  normalizeText,
  stripNoiseSeparators,
  stripZeroWidth,
} from './normalize';

describe('normalize: 统一字符归一化底座', () => {
  it('handles empty string safely across all helpers', () => {
    expect(stripZeroWidth('')).toBe('');
    expect(normalizeText('')).toBe('');
    expect(stripNoiseSeparators('')).toBe('');
    expect(normalizeForRuleMatch('')).toBe('');
  });

  it('strips zero-width, soft-hyphen, bidi, BOM, and invisible filler chars', () => {
    expect(stripZeroWidth('d\u200bm\u200c me\u00ad\u2060\ufeff')).toBe('dm me');
    expect(stripZeroWidth('我\u200b福\u200c不\u200d黑\u3164\u034f')).toBe('我福不黑');
  });

  it('preserves valid emoji ZWJ sequences and variation selectors', () => {
    const family = '👨‍👩‍👧';
    const plane = '✈️';
    expect(stripZeroWidth(family)).toBe(family);
    expect(normalizeText(`${plane} ${family}`)).toBe(`${plane} ${family}`);
  });

  it('folds fullwidth, mathematical bold/italic, and special spaces via NFKC', () => {
    expect(normalizeText('ｄｍ　ｍｅ　ｆｏｒ　５００　ＵＳＤＴ')).toBe('dm me for 500 USDT');
    expect(normalizeText('𝐝𝐦 𝐦𝐞 𝐟𝐨𝐫 𝐜𝐫𝐲𝐩𝐭𝐨')).toBe('dm me for crypto');
    expect(normalizeText('Ｕｓｅｒ\u00a0１２３４５６')).toBe('User 123456');
  });

  it('strips noise separators between CJK chars and inside Latin words without breaking punctuation or URLs', () => {
    expect(normalizeForRuleMatch('福·利·在·主·页')).toBe('福利在主页');
    expect(normalizeForRuleMatch('加 我 微 信 稳*赚*不*赔')).toBe('加我微信稳赚不赔');
    expect(normalizeForRuleMatch('500 USDT g·i·v·e·a·w·a·y')).toBe('500 USDT giveaway');
    expect(normalizeForRuleMatch('c*r*y*p*t*o s~i~g~n~a~l~s')).toBe('crypto signals');
    // 保留正常句读（NFKC 将全角逗号折为半角逗号，但绝不吞并）与换行，避免跨句误拼
    expect(normalizeForRuleMatch('加我，微信被封了\n今天很开心')).toBe(
      '加我,微信被封了\n今天很开心',
    );
    // 保留正常英文连字符、下划线与 URL
    expect(normalizeForRuleMatch('https://github.com/my-org/web3_sdk')).toBe(
      'https://github.com/my-org/web3_sdk',
    );
  });

  it('catches adversarial zero-width / fullwidth / noise-split spam in detect() with zero false positives', () => {
    expect(
      detect({ handle: 'zw_test', text: 'd\u200bm\u200b me for c*r*y*p*t*o si\u200bg\u200bnals' })
        ?.ruleId,
    ).toBe('templated-text');
    expect(detect({ handle: 'fw_name', displayName: '用\u200b户　１２３４５６' })?.ruleId).toBe(
      'default-name-digits',
    );
    expect(
      detect({
        handle: 'salad_zw',
        displayName: '专·业·牵·线',
        text: 'h\u200bard fire 💙 lift road',
      })?.ruleId,
    ).toBe('word-salad');
    expect(
      detect({ handle: 'mhmsezruwzxjwl', text: '哈\u200b哈\u200b哈\u200b哈\u200b哈' })?.ruleId,
    ).toBe('weak-signal-combo');
    // 误伤守卫
    expect(
      detect({ handle: 'normal_cn', text: '今天加了我妈，微信语音聊了很久；茶有点涩，但很香。' }),
    ).toBeNull();
    expect(
      detect({ handle: 'grace_w', displayName: 'Grace', text: 'Some Days Feel 🖤 Hollow' }),
    ).toBeNull();
  });
});
