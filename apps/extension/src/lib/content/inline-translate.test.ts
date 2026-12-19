import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildTranslateFallbackUrl,
  shouldOfferInlineTranslate,
  translateTextOnDevice,
} from './inline-translate';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('inline-translate', () => {
  it('正确判断是否显示端侧翻译入口及生成预览代理降级链接', () => {
    expect(shouldOfferInlineTranslate('en', 'zh')).toBe(true);
    expect(shouldOfferInlineTranslate('zh-CN', 'zh')).toBe(false);
    expect(shouldOfferInlineTranslate('zxx', 'zh')).toBe(false);
    expect(buildTranslateFallbackUrl('@Alice', '123456', 'zh')).toBe(
      'https://fixupx.com/Alice/status/123456/zh',
    );
  });

  it('不支持 Translator API 时优雅返回 unsupported + fallbackUrl', async () => {
    vi.stubGlobal('Translator', undefined);
    const res = await translateTextOnDevice({
      text: 'Hello world from X',
      handle: 'alice',
      postId: '100',
      targetLang: 'zh',
    });
    expect(res).toEqual({
      ok: false,
      reason: 'unsupported',
      fallbackUrl: 'https://fixupx.com/alice/status/100/zh',
    });
  });

  it('支持 Translator API 时完成翻译并复用结果缓存', async () => {
    const translate = vi.fn(async () => '你好世界');
    const create = vi.fn(async () => ({ translate }));
    const availability = vi.fn(async () => 'readily');
    vi.stubGlobal('Translator', { availability, create });

    const first = await translateTextOnDevice({
      text: 'Hello world',
      cacheKey: 't-1',
      sourceLangHint: 'en',
      targetLang: 'zh',
    });
    const second = await translateTextOnDevice({
      text: 'Hello world',
      cacheKey: 't-1',
      sourceLangHint: 'en',
      targetLang: 'zh',
    });
    expect(first).toEqual({ ok: true, text: '你好世界', sourceLang: 'en' });
    expect(second).toEqual({ ok: true, text: '你好世界', sourceLang: 'en' });
    expect(create).toHaveBeenCalledTimes(1);
    expect(translate).toHaveBeenCalledTimes(1);
  });
});
