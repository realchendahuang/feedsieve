// @vitest-environment happy-dom
/**
 * AI 味报告分享卡的绘制与 PLG 回流页脚回归测试。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawShareCard, type ShareCardInput } from './share-card';

function installSpyCanvas() {
  const texts: string[] = [];
  const gradient = () => ({ addColorStop: vi.fn() });
  const ctx = {
    font: '24px sans-serif',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    arcTo: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    measureText: (text: string) => ({ width: Array.from(text).length * 16 }) as TextMetrics,
    fillText: (text: string) => {
      texts.push(text);
    },
  };
  HTMLCanvasElement.prototype.getContext = function getContext() {
    return ctx as unknown as CanvasRenderingContext2D;
  } as unknown as typeof HTMLCanvasElement.prototype.getContext;
  return { texts };
}

const origGetContext = HTMLCanvasElement.prototype.getContext;

afterEach(() => {
  HTMLCanvasElement.prototype.getContext = origGetContext;
  vi.restoreAllMocks();
});

function baseInput(overrides: Partial<ShareCardInput> = {}): ShareCardInput {
  return {
    handle: 'DemoUser',
    displayName: '测试用户',
    flavor: { percent: 85, tone: 'ai', level: 'AI 味很冲' },
    comment: '每条回复都像客服模版。',
    replyCount: 24,
    medianGapS: 38,
    cv: 0.22,
    lang: 'zh',
    date: new Date('2026-12-18T00:00:00Z'),
    ...overrides,
  };
}

describe('drawShareCard (AI 味报告卡)', () => {
  it('已公开确认账号在页脚展示精准查证短链 feedsieve.win/ai/@{handle}', () => {
    const { texts } = installSpyCanvas();
    const canvas = drawShareCard(baseInput({ confirmedPublic: true }));
    expect(canvas.width).toBe(1080);
    expect(canvas.height).toBe(1080);
    expect(texts.some((t) => t.includes('feedsieve.win/ai/@demouser'))).toBe(true);
    expect(texts.some((t) => t.includes('公开查证'))).toBe(true);
  });

  it('低 AI 味真人自测场景展示正向人味传播提示，且不在短链里泄露 handle', () => {
    const { texts } = installSpyCanvas();
    drawShareCard(
      baseInput({
        handle: 'real_human',
        flavor: { percent: 15, tone: 'human', level: '活人感爆棚' },
        confirmedPublic: false,
      }),
    );
    expect(texts).toContain('测测你的人味');
    expect(texts.some((t) => t.includes('feedsieve.win/ai'))).toBe(true);
    expect(texts.some((t) => t.includes('feedsieve.win/ai/@real_human'))).toBe(false);
  });

  it('未公开确认的高 AI 味账号仅展示通用入口 feedsieve.win/ai，不伪造公开查证链', () => {
    const { texts } = installSpyCanvas();
    drawShareCard(baseInput({ handle: 'suspect_acc', confirmedPublic: false }));
    expect(texts.some((t) => t.includes('feedsieve.win/ai'))).toBe(true);
    expect(texts.some((t) => t.includes('feedsieve.win/ai/@suspect_acc'))).toBe(false);
  });
});
