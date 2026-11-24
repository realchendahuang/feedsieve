// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isAllowedTwimgUrl,
  loadCorsImage,
  segmentGraphemes,
  wrapRichParagraphs,
} from './canvas-kit';
import {
  DEFAULT_SHARE_CARD_PREFS,
  normalizeShareCardPrefs,
  resolveEffectiveCardPrefs,
} from './tweet-card-prefs';

function createMeasureCtx(): CanvasRenderingContext2D {
  const fontSize = (font: string) => Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16);
  const ctx = {
    font: '24px sans-serif',
    measureText(this: { font: string }, text: string) {
      return { width: segmentGraphemes(text).length * fontSize(this.font) * 0.6 } as TextMetrics;
    },
  };
  return ctx as unknown as CanvasRenderingContext2D;
}

describe('canvas-kit 扩展工具', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('segmentGraphemes 不拆散 ZWJ 组合 Emoji 与国旗序列', () => {
    expect(segmentGraphemes('A👨‍👩‍👧‍👦🇨🇳中')).toEqual(['A', '👨‍👩‍👧‍👦', '🇨🇳', '中']);
  });

  it('isAllowedTwimgUrl 严格限制只放行 X 官方静态图床', () => {
    expect(isAllowedTwimgUrl('https://pbs.twimg.com/media/abc?format=jpg&name=medium')).toBe(true);
    expect(isAllowedTwimgUrl('https://abs.twimg.com/sticky/default_profile_images/a.png')).toBe(
      true,
    );
    expect(isAllowedTwimgUrl('https://abs-0.twimg.com/emoji/v2/72x72/1f525.png')).toBe(true);
    expect(isAllowedTwimgUrl('http://pbs.twimg.com/media/abc.jpg')).toBe(false);
    expect(isAllowedTwimgUrl('https://evil.example/media/abc.jpg')).toBe(false);
    expect(isAllowedTwimgUrl('https://abs.twimg.com/responsive-web/client.js')).toBe(false);
  });

  it('loadCorsImage 先试 force-cache，失败时自动切换 reload 重试', async () => {
    const fakeBitmap = { width: 100, height: 100, close: vi.fn() } as unknown as ImageBitmap;
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('CORS cached opaque'))
      .mockResolvedValueOnce({
        ok: true,
        blob: async () => new Blob(['png'], { type: 'image/png' }),
      });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(fakeBitmap));

    const bitmap = await loadCorsImage('https://pbs.twimg.com/media/A?format=jpg&name=medium');
    expect(bitmap).toBe(fakeBitmap);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({
      mode: 'cors',
      credentials: 'omit',
      cache: 'force-cache',
    });
    expect(fetchMock.mock.calls[1]![1]).toMatchObject({
      mode: 'cors',
      credentials: 'omit',
      cache: 'reload',
    });
  });

  it('wrapRichParagraphs 保留空行、中文避头尾、内联粗体与 Emoji 并在超出 maxLines 时截断', () => {
    const ctx = createMeasureCtx();
    const { lines, truncated } = wrapRichParagraphs(
      ctx,
      [
        { kind: 'text', text: '第一段文字，' },
        { kind: 'text', text: '重点', bold: true },
        { kind: 'emoji', alt: '🔥', url: 'https://abs-0.twimg.com/emoji/v2/72x72/1f525.png' },
        { kind: 'newline' },
        { kind: 'newline' },
        { kind: 'text', text: '第二段非常长非常长非常长非常长的内容用于触发截断测试' },
      ],
      { maxWidth: 160, maxLines: 4, fontSize: 24 },
    );

    expect(lines.some((line) => line.isEmpty)).toBe(true);
    expect(lines.length).toBeLessThanOrEqual(4);
    expect(truncated).toBe(true);
    // 任意非空行首不落中文标点
    for (const line of lines) {
      if (line.isEmpty) continue;
      const first = line.segments[0];
      if (first?.kind === 'text') {
        expect(/^[，。、；：？！]/.test(first.text)).toBe(false);
      }
    }
  });
});

describe('tweet-card-prefs', () => {
  it('非法值安全回退默认值，并根据页面主题与静心模式自动推导未手动改过的偏好', () => {
    expect(
      normalizeShareCardPrefs({ backdrop: 'unknown', ratio: '99:1', hideMetrics: 'yes' }),
    ).toEqual(DEFAULT_SHARE_CARD_PREFS);

    const autoDarkCalm = resolveEffectiveCardPrefs(DEFAULT_SHARE_CARD_PREFS, {
      pageTheme: 'dark',
      calmMetrics: true,
    });
    expect(autoDarkCalm.backdrop).toBe('grad-dusk');
    expect(autoDarkCalm.hideMetrics).toBe(true);

    const explicitUser = resolveEffectiveCardPrefs(
      normalizeShareCardPrefs({
        backdrop: 'pure-light',
        backdropTouched: true,
        hideMetrics: false,
        hideMetricsTouched: true,
      }),
      { pageTheme: 'dark', calmMetrics: true },
    );
    expect(explicitUser.backdrop).toBe('pure-light');
    expect(explicitUser.hideMetrics).toBe(false);
  });
});
