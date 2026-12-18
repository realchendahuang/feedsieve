// @vitest-environment happy-dom
/**
 * 推文精美卡片 Shadow DOM 浮条测试：加载→就绪、内存重绘零重拉、偏好持久化、放大灯箱与 Esc 隔离、资源全清。
 */
import type { RichTweetSnapshot } from '@feedsieve/x-adapter';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTweetCardController } from './card-toast';
import { SHARE_CARD_PREFS_KEY } from './tweet-card-prefs';

function createMinimalFakeCtx(): CanvasRenderingContext2D {
  const gradient = () => ({ addColorStop: () => undefined });
  return {
    font: '16px sans-serif',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    measureText: (text: string) => ({ width: text.length * 10 }) as TextMetrics,
    fillText: () => undefined,
    drawImage: () => undefined,
    fillRect: () => undefined,
    clearRect: () => undefined,
    save: () => undefined,
    restore: () => undefined,
    scale: () => undefined,
    translate: () => undefined,
    clip: () => undefined,
    arc: () => undefined,
    fill: () => undefined,
    stroke: () => undefined,
    beginPath: () => undefined,
    closePath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    arcTo: () => undefined,
    createLinearGradient: gradient,
    createRadialGradient: gradient,
  } as unknown as CanvasRenderingContext2D;
}

const origGetContext = HTMLCanvasElement.prototype.getContext;
const origToBlob = HTMLCanvasElement.prototype.toBlob;

function sampleSnapshot(): RichTweetSnapshot {
  return {
    postId: '2020111222333',
    handle: 'alice',
    displayName: 'Alice',
    avatarUrl: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg',
    createdAt: Date.UTC(2026, 10, 23, 9, 0, 0),
    runs: [{ kind: 'text', text: '测试一张精美的推文卡片。' }],
    plainText: '测试一张精美的推文卡片。',
    isTruncated: false,
    media: [{ url: 'https://pbs.twimg.com/media/X1?format=jpg&name=medium' }],
    quote: {
      handle: 'bob',
      displayName: 'Bob',
      text: '被引用的内容',
      media: [],
    },
    metrics: { replies: 3, retweets: 12, likes: 99, views: 4500 },
  };
}

describe('createTweetCardController', () => {
  let storageData: Record<string, unknown>;
  let fetchMock: ReturnType<typeof vi.fn>;
  let bitmapCloses: Array<ReturnType<typeof vi.fn>>;
  let createdUrls: string[];
  let revokedUrls: string[];
  let clipboardWrite: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    document.body.replaceChildren();
    storageData = {};
    bitmapCloses = [];
    createdUrls = [];
    revokedUrls = [];

    HTMLCanvasElement.prototype.getContext = function getContext() {
      return createMinimalFakeCtx();
    } as unknown as typeof HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.toBlob = function toBlob(cb) {
      cb(new Blob(['fake-png'], { type: 'image/png' }));
    };

    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: storageData[key] })),
          set: vi.fn(async (patch: Record<string, unknown>) => {
            Object.assign(storageData, patch);
          }),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    });

    fetchMock = vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => {
        const close = vi.fn();
        bitmapCloses.push(close);
        return { width: 800, height: 600, close };
      }),
    );

    let urlSeq = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const url = `blob:fs-card-${++urlSeq}`;
      createdUrls.push(url);
      return url;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => {
      revokedUrls.push(url);
    });

    clipboardWrite = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { write: clipboardWrite },
      configurable: true,
    });
    vi.stubGlobal(
      'ClipboardItem',
      class FakeClipboardItem {
        items: Record<string, unknown>;
        constructor(items: Record<string, unknown>) {
          this.items = items;
        }
      },
    );
  });

  afterEach(() => {
    HTMLCanvasElement.prototype.getContext = origGetContext;
    HTMLCanvasElement.prototype.toBlob = origToBlob;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('首次打开水合素材并渲染缩略图；切换衬底/开关不重发请求且记住偏好', async () => {
    const ctrl = createTweetCardController();
    const blob = await ctrl.open(sampleSnapshot(), null, {
      lang: 'zh',
      pageTheme: 'dark',
      calmMetrics: true,
    });
    expect(blob.type).toBe('image/png');
    ctrl.setClipboardOutcome(true);

    const host = document.querySelector<HTMLDivElement>('[data-fs-card-toast]');
    expect(host).not.toBeNull();
    const shadow = host!.shadowRoot!;

    // 暗色页 + 静心模式 → 默认选暮紫、隐藏互动开启
    expect(shadow.querySelector('[data-backdrop="grad-dusk"]')?.getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(shadow.querySelector('[data-toggle="hideMetrics"]')?.getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(shadow.querySelectorAll('[data-backdrop]').length).toBe(6);
    expect(shadow.querySelectorAll('[data-ratio]').length).toBe(4);
    expect(shadow.querySelector('[role="status"]')?.textContent).toContain('已复制卡片图');

    const initialFetches = fetchMock.mock.calls.length;
    expect(initialFetches).toBe(2); // avatar + 1 media

    // 切换到「冰蓝」衬底：零新增 fetch，自动回收旧 ObjectURL，写入剪贴板并持久化
    shadow.querySelector<HTMLButtonElement>('[data-backdrop="grad-sky"]')!.click();
    await new Promise((r) => setTimeout(r, 0));

    expect(fetchMock).toHaveBeenCalledTimes(initialFetches);
    expect(clipboardWrite).toHaveBeenCalledTimes(1);
    expect(revokedUrls).toContain(createdUrls[0]);
    expect(storageData[SHARE_CARD_PREFS_KEY]).toMatchObject({
      backdrop: 'grad-sky',
      backdropTouched: true,
    });

    // 切换「隐藏互动」：记住 hideMetricsTouched
    shadow.querySelector<HTMLButtonElement>('[data-toggle="hideMetrics"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(storageData[SHARE_CARD_PREFS_KEY]).toMatchObject({
      hideMetrics: false,
      hideMetricsTouched: true,
    });

    ctrl.dispose();
  });

  it('点缩略图打开灯箱；Esc 优先关闭灯箱且不冒泡到页面，再次 Esc 关闭浮条并释放全部 ImageBitmap', async () => {
    const ctrl = createTweetCardController();
    await ctrl.open(sampleSnapshot(), null, {
      lang: 'zh',
      pageTheme: 'light',
      calmMetrics: false,
    });

    const shadow = document.querySelector<HTMLDivElement>('[data-fs-card-toast]')!.shadowRoot!;
    const lightbox = shadow.querySelector<HTMLDivElement>('.lightbox')!;
    expect(lightbox.classList.contains('hidden')).toBe(true);

    shadow.querySelector<HTMLButtonElement>('.thumb-btn')!.click();
    expect(lightbox.classList.contains('hidden')).toBe(false);

    const leakedToBody = vi.fn();
    document.body.addEventListener('keydown', leakedToBody);

    // 第一次 Esc：只关灯箱，浮条仍在，事件不透传给页面
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(lightbox.classList.contains('hidden')).toBe(true);
    expect(document.querySelector('[data-fs-card-toast]')).not.toBeNull();
    expect(leakedToBody).not.toHaveBeenCalled();

    // 第二次 Esc：关闭浮条并释放全部 ImageBitmap 与 ObjectURL
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(document.querySelector('[data-fs-card-toast]')).toBeNull();
    expect(bitmapCloses.length).toBeGreaterThanOrEqual(2);
    for (const closeFn of bitmapCloses) expect(closeFn).toHaveBeenCalledTimes(1);
    expect(revokedUrls.length).toBeGreaterThanOrEqual(1);

    document.body.removeEventListener('keydown', leakedToBody);
  });

  it('灯箱未打开且页面存在模态框或发帖输入框时，不拦截全局 Escape 键', async () => {
    const ctrl = createTweetCardController();
    await ctrl.open(sampleSnapshot(), null, {
      lang: 'zh',
      pageTheme: 'dim',
      calmMetrics: false,
    });

    const host = document.querySelector<HTMLDivElement>('[data-fs-card-toast]')!;
    expect(host.dataset.theme).toBe('dim');

    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);

    const onBodyKeyDown = vi.fn();
    document.body.addEventListener('keydown', onBodyKeyDown);

    const ev = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
    modal.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(onBodyKeyDown).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-fs-card-toast]')).not.toBeNull();

    document.body.removeEventListener('keydown', onBodyKeyDown);
    modal.remove();
    ctrl.dispose();
  });

  it('渲染失败时展示重试按钮，点击重试可恢复生成卡片', async () => {
    let failFirst = true;
    HTMLCanvasElement.prototype.toBlob = function toBlob(cb) {
      if (failFirst) {
        failFirst = false;
        cb(null);
        return;
      }
      cb(new Blob(['recovered-png'], { type: 'image/png' }));
    };

    const ctrl = createTweetCardController();
    await expect(
      ctrl.open(sampleSnapshot(), null, {
        lang: 'zh',
        pageTheme: 'light',
        calmMetrics: false,
      }),
    ).rejects.toThrow();

    const shadow = document.querySelector<HTMLDivElement>('[data-fs-card-toast]')!.shadowRoot!;
    expect(shadow.querySelector('[role="status"]')?.textContent).toContain('生成失败');
    const retryBtn = [...shadow.querySelectorAll<HTMLButtonElement>('.actions .btn')].find(
      (b) => b.textContent === '重试' && !b.classList.contains('hidden'),
    )!;
    expect(retryBtn).toBeDefined();

    retryBtn.click();
    await vi.waitFor(() =>
      expect(shadow.querySelector('[role="status"]')?.textContent).toContain('卡片已就绪'),
    );
    expect(retryBtn.classList.contains('hidden')).toBe(true);
    ctrl.dispose();
  });

  it('Shadow DOM 按钮采用 1.5px 线性 SVG 图标并包含 Dim 层次与减弱动态守卫', async () => {
    const ctrl = createTweetCardController();
    await ctrl.open(sampleSnapshot(), null, {
      lang: 'zh',
      pageTheme: 'dim',
      calmMetrics: false,
    });

    const shadow = document.querySelector<HTMLDivElement>('[data-fs-card-toast]')!.shadowRoot!;
    const closeSvg = shadow.querySelector<SVGSVGElement>('.close-btn svg');
    expect(closeSvg?.getAttribute('stroke-width')).toBe('1.5');
    const actionSvgs = [...shadow.querySelectorAll<SVGSVGElement>('.actions .btn svg')];
    expect(actionSvgs.length).toBeGreaterThanOrEqual(2);
    expect(actionSvgs.every((svg) => svg.getAttribute('stroke-width') === '1.5')).toBe(true);
    const styleText = shadow.querySelector('style')?.textContent ?? '';
    expect(styleText).toContain(":host([data-theme='dim']) .panel");
    expect(styleText).toContain('prefers-reduced-motion: reduce');
    ctrl.dispose();
  });
});
