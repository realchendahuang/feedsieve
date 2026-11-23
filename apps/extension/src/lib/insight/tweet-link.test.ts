import { describe, expect, it } from 'vitest';
import {
  buildTweetUrl,
  previewHostOf,
  supportsFxEmbedExtras,
  transformCopiedXUrl,
} from './tweet-link';

describe('buildTweetUrl', () => {
  it('构建纯净 x.com 与各预览代理链接', () => {
    const id = { postId: '1850000000000000001', author: { handle: 'alice_01' } };
    expect(buildTweetUrl(id)).toBe('https://x.com/alice_01/status/1850000000000000001');
    expect(buildTweetUrl(id, { provider: 'fixupx' })).toBe(
      'https://fixupx.com/alice_01/status/1850000000000000001',
    );
    expect(buildTweetUrl(id, { provider: 'fxtwitter' })).toBe(
      'https://fxtwitter.com/alice_01/status/1850000000000000001',
    );
    expect(buildTweetUrl(id, { provider: 'vxtwitter' })).toBe(
      'https://vxtwitter.com/alice_01/status/1850000000000000001',
    );
  });

  it('仅 FxEmbed（fixupx / fxtwitter）追加翻译后缀与长文路径', () => {
    const id = { postId: '123456', author: { handle: 'sama' } };
    expect(buildTweetUrl(id, { provider: 'fixupx', translateLang: 'zh' })).toBe(
      'https://fixupx.com/sama/status/123456/zh',
    );
    expect(buildTweetUrl(id, { provider: 'fxtwitter', translateLang: 'en' })).toBe(
      'https://fxtwitter.com/sama/status/123456/en',
    );
    // vxtwitter 不支持翻译后缀，静默忽略
    expect(buildTweetUrl(id, { provider: 'vxtwitter', translateLang: 'zh' })).toBe(
      'https://vxtwitter.com/sama/status/123456',
    );
    // X 长文：FxEmbed 支持，vxtwitter 退回 x.com
    const article = { postId: '987654', author: { handle: 'writer' }, kind: 'article' as const };
    expect(buildTweetUrl(article, { provider: 'fixupx', translateLang: 'zh' })).toBe(
      'https://fixupx.com/writer/article/987654/zh',
    );
    expect(buildTweetUrl(article, { provider: 'vxtwitter' })).toBe(
      'https://x.com/writer/article/987654',
    );
  });

  it('缺少合法 handle 或 postId 时返回 null', () => {
    expect(buildTweetUrl(null)).toBeNull();
    expect(buildTweetUrl({ author: { handle: 'alice' } })).toBeNull();
    expect(buildTweetUrl({ postId: 'abc', author: { handle: 'alice' } })).toBeNull();
    expect(buildTweetUrl({ postId: '123', author: { handle: 'bad/handle' } })).toBeNull();
  });

  it('helper 返回正确的域名与能力标记', () => {
    expect(previewHostOf('off')).toBeNull();
    expect(previewHostOf('fixupx')).toBe('fixupx.com');
    expect(supportsFxEmbedExtras('fixupx')).toBe(true);
    expect(supportsFxEmbedExtras('fxtwitter.com')).toBe(true);
    expect(supportsFxEmbedExtras('vxtwitter')).toBe(false);
  });
});

describe('transformCopiedXUrl', () => {
  it('strip 模式清除推文与灯箱链接的追踪参数（含新版 a= 分享 token）', () => {
    expect(
      transformCopiedXUrl('https://x.com/alice/status/1850000000000000001?s=20&t=AbCdEf123', {
        mode: 'strip',
      }),
    ).toBe('https://x.com/alice/status/1850000000000000001');

    expect(
      transformCopiedXUrl(
        'https://x.com/realchendahuang/status/2124884610110853535?a=keHJmjAjPAMkVzo2Ckc&s=20',
        { mode: 'strip' },
      ),
    ).toBe('https://x.com/realchendahuang/status/2124884610110853535');

    expect(
      transformCopiedXUrl('https://x.com/alice/status/123/photo/1?s=46&t=xyz', { mode: 'strip' }),
    ).toBe('https://x.com/alice/status/123/photo/1');

    expect(
      transformCopiedXUrl('https://x.com/i/web/status/123?s=19&ref_src=twsrc', { mode: 'strip' }),
    ).toBe('https://x.com/i/web/status/123');

    // 已纯净时保持原字符串不变
    expect(transformCopiedXUrl('https://x.com/alice/status/123', { mode: 'strip' })).toBe(
      'https://x.com/alice/status/123',
    );
  });

  it('非推文 X 路径只剥离追踪参数，保留搜索与功能参数，并豁免 /i/redirect', () => {
    expect(
      transformCopiedXUrl('https://x.com/alice?a=tok123&s=21&t=token', { mode: 'strip' }),
    ).toBe('https://x.com/alice');

    expect(
      transformCopiedXUrl('https://x.com/search?q=feedsieve&src=typed_query&f=live&s=20', {
        mode: 'strip',
      }),
    ).toBe('https://x.com/search?q=feedsieve&f=live');

    expect(
      transformCopiedXUrl('https://x.com/i/redirect?url=https%3A%2F%2Fexample.com&s=20&t=abc', {
        mode: 'strip',
      }),
    ).toBe('https://x.com/i/redirect?url=https%3A%2F%2Fexample.com&s=20&t=abc');
  });

  it('preview 模式仅对推文/长文换白名单代理域，不误改搜索与主页链接', () => {
    expect(
      transformCopiedXUrl('https://x.com/alice/status/123?s=20&t=xyz', {
        mode: 'preview',
        previewHost: 'fixupx.com',
      }),
    ).toBe('https://fixupx.com/alice/status/123');

    // X 长文：fixupx 支持换域，vxtwitter 只去参不换域
    expect(
      transformCopiedXUrl('https://x.com/alice/article/999?s=20&t=xyz', {
        mode: 'preview',
        previewHost: 'fxtwitter.com',
      }),
    ).toBe('https://fxtwitter.com/alice/article/999');
    expect(
      transformCopiedXUrl('https://x.com/alice/article/999?s=20&t=xyz', {
        mode: 'preview',
        previewHost: 'vxtwitter.com',
      }),
    ).toBe('https://x.com/alice/article/999');

    // 个人主页 / 搜索页：只去参，不换域
    expect(
      transformCopiedXUrl('https://x.com/alice?s=21&t=xyz', {
        mode: 'preview',
        previewHost: 'fixupx.com',
      }),
    ).toBe('https://x.com/alice');

    // 非白名单域名（防投毒）：只去参，拒绝换域
    expect(
      transformCopiedXUrl('https://x.com/alice/status/123?s=20', {
        mode: 'preview',
        previewHost: 'evil.example.com',
      }),
    ).toBe('https://x.com/alice/status/123');
  });

  it('绝不误伤 box.com / netflix.com、多行正文、HTML 嵌入片段或关闭模式', () => {
    const samples = [
      'https://box.com/s/123?s=20&t=1',
      'https://www.netflix.com/title/123?t=1',
      'https://dropbox.com/s/abc?s=20',
      '看看这条 https://x.com/alice/status/123?s=20',
      '<blockquote class="twitter-tweet"><a href="https://twitter.com/a/status/1?s=20"></a></blockquote>',
      'http://x.com/alice/status/123?s=20',
    ];
    for (const sample of samples) {
      expect(transformCopiedXUrl(sample, { mode: 'preview', previewHost: 'fixupx.com' })).toBe(
        sample,
      );
    }

    expect(
      transformCopiedXUrl('https://x.com/alice/status/123?s=20&t=abc', {
        mode: 'off',
        previewHost: 'fixupx.com',
      }),
    ).toBe('https://x.com/alice/status/123?s=20&t=abc');
  });
});
