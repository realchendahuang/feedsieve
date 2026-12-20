// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildTranslateFallbackUrl,
  createInlineTranslateController,
  detectTextLangHeuristic,
  shouldOfferInlineTranslate,
  translateTextOnDevice,
} from './inline-translate';

afterEach(() => {
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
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

  it('复用 LanguageDetector 实例，translate 抛错后清除坏 session，且 unavailable 带 fallbackUrl', async () => {
    const detect = vi.fn(async () => [{ detectedLanguage: 'fr' }]);
    const createDetector = vi.fn(async () => ({ detect }));
    vi.stubGlobal('LanguageDetector', { create: createDetector });

    let calls = 0;
    const createTranslator = vi.fn(async () => ({
      translate: vi.fn(async () => {
        calls += 1;
        if (calls === 1) throw new Error('session crashed');
        return '你好法语';
      }),
    }));
    const availability = vi.fn(async ({ sourceLanguage }: { sourceLanguage: string }) =>
      sourceLanguage === 'de' ? 'unavailable' : 'readily',
    );
    vi.stubGlobal('Translator', { availability, create: createTranslator });

    const failed = await translateTextOnDevice({
      text: 'Bonjour le monde',
      targetLang: 'zh',
    });
    expect(failed).toEqual({ ok: false, reason: 'failed' });

    const recovered = await translateTextOnDevice({
      text: 'Bonjour tout le monde',
      targetLang: 'zh',
    });
    expect(recovered).toEqual({ ok: true, text: '你好法语', sourceLang: 'fr' });
    // LanguageDetector 只创建一次，Translator 坏 session 被清除后重新创建
    expect(createDetector).toHaveBeenCalledTimes(1);
    expect(createTranslator).toHaveBeenCalledTimes(2);

    const unavailable = await translateTextOnDevice({
      text: 'Guten Tag',
      sourceLangHint: 'de',
      handle: 'alice',
      postId: '200',
      targetLang: 'zh',
    });
    expect(unavailable).toEqual({
      ok: false,
      reason: 'unavailable',
      fallbackUrl: 'https://fixupx.com/alice/status/200/zh',
    });
  });

  it('零底栏注入且详情页按语种过滤：中文推文返回 false，外语推文可按需翻译并支持开关清理', async () => {
    expect(detectTextLangHeuristic('Gemini Agent 竟然有两套东西，默认断网隔离')).toBe('zh');
    expect(detectTextLangHeuristic('Hello world from X redesign timeline')).toBe('en');

    history.replaceState(null, '', '/alice/status/301');
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/alice">Alice</a></div>
        <a href="/alice/status/301"><time datetime="2026-12-20T00:00:00Z">1h</time></a>
        <div data-testid="tweetText">Gemini Agent 竟然有两套东西，默认是断网隔离的。</div>
        <div role="group"><button data-testid="like"></button></div>
      </article>`;
    const zhArticle = document.querySelector<HTMLElement>('article')!;
    const ctrl = createInlineTranslateController({ getLanguage: () => 'zh' });
    expect(ctrl.canTranslate(zhArticle)).toBe(false);
    expect(zhArticle.querySelector('[data-fs-action]')).toBeNull();

    vi.stubGlobal('Translator', {
      availability: vi.fn(async () => 'readily'),
      create: vi.fn(async () => ({
        translate: vi.fn(async () => '这是一条关于浏览器扩展的日文帖子。'),
      })),
    });
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/bob">Bob</a></div>
        <a href="/bob/status/302"><time datetime="2026-12-20T00:00:00Z">1h</time></a>
        <div data-testid="tweetText">ブラウザ拡張機能についての投稿です。</div>
        <div role="group"><button data-testid="like"></button></div>
      </article>`;
    const enArticle = document.querySelector<HTMLElement>('article')!;
    expect(ctrl.canTranslate(enArticle)).toBe(true);
    expect(enArticle.querySelector('[data-fs-action]')).toBeNull();

    await ctrl.translateArticle(enArticle);
    expect(ctrl.hasTranslation(enArticle)).toBe(true);
    expect(enArticle.textContent).toContain('这是一条关于浏览器扩展的日文帖子。');

    ctrl.setEnabled(false);
    expect(ctrl.hasTranslation(enArticle)).toBe(false);
    expect(ctrl.canTranslate(enArticle)).toBe(false);
    ctrl.dispose();
  });
});
