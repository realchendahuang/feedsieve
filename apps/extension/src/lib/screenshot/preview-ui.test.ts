// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TweetShotCaptureError } from './bridge';
import { DEFAULT_TWEET_SHOT_PREFS, TWEET_SHOT_PREFS_KEY } from './prefs';
import {
  createTweetShotController,
  TWEET_SHOT_HOST_ATTR,
  type TweetShotControllerDeps,
} from './preview-ui';
import type { CapturedTweetShot, FramedShotResult, SlicedShotPage, TweetShotPrefs } from './types';

function makeFakeCanvas(width = 600, height = 400): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function makeShot(overrides: Partial<CapturedTweetShot> = {}): CapturedTweetShot {
  const width = overrides.width ?? 600;
  const height = overrides.height ?? 400;
  const dpr = overrides.dpr ?? 2;
  return {
    rawCanvas: makeFakeCanvas(width * dpr, height * dpr),
    width,
    height,
    dpr,
    postUrl: 'https://x.com/alice/status/1850000000000000001',
    handle: 'alice',
    postId: '1850000000000000001',
    pageTheme: 'light',
    articleBreaks: [
      {
        index: 0,
        postId: '1850000000000000001',
        top: 0,
        bottom: height,
        isFocal: true,
        isAuthor: true,
      },
    ],
    anonymizeZones: [],
    articleCount: 1,
    ...overrides,
  };
}

function makeArticle(): HTMLElement {
  const article = document.createElement('article');
  article.setAttribute('data-testid', 'tweet');
  document.body.appendChild(article);
  return article;
}

describe('createTweetShotController (preview-ui)', () => {
  let storageData: Record<string, unknown>;
  let clipboardWrite: ReturnType<typeof vi.fn>;
  let createObjectURL: ReturnType<typeof vi.fn>;
  let revokeObjectURL: ReturnType<typeof vi.fn>;
  let urlSeq: number;

  beforeEach(() => {
    document.body.replaceChildren();
    storageData = {};
    urlSeq = 0;

    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: storageData[key] })),
          set: vi.fn(async (patch: Record<string, unknown>) => {
            Object.assign(storageData, patch);
          }),
        },
        onChanged: {
          addListener: vi.fn(),
          removeListener: vi.fn(),
        },
      },
    });

    clipboardWrite = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write: clipboardWrite },
    });
    vi.stubGlobal(
      'ClipboardItem',
      class FakeClipboardItem {
        readonly items: Record<string, unknown>;
        constructor(items: Record<string, unknown>) {
          this.items = items;
        }
      },
    );

    createObjectURL = vi.fn(() => `blob:shot-${++urlSeq}`);
    revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  function createDeps(overrides: Partial<TweetShotControllerDeps> = {}): TweetShotControllerDeps & {
    openRangePicker: ReturnType<typeof vi.fn>;
    captureShot: ReturnType<typeof vi.fn>;
    renderFramed: ReturnType<typeof vi.fn>;
    renderSlices: ReturnType<typeof vi.fn>;
    toBlob: ReturnType<typeof vi.fn>;
  } {
    const defaultShot = makeShot();
    const openRangePicker = vi.fn(async ({ focalArticle }) => ({
      articles: [focalArticle],
      excluded: [],
    }));
    const captureShot = vi.fn(async () => defaultShot);
    const renderFramed = vi.fn((shot: CapturedTweetShot): FramedShotResult => ({
      canvas: makeFakeCanvas((shot.width + 64) * shot.dpr, (shot.height + 96) * shot.dpr),
      width: (shot.width + 64) * shot.dpr,
      height: (shot.height + 96) * shot.dpr,
    }));
    const shouldSlice = (w: number, h: number) => h / w > 2.2;
    const renderSlices = vi.fn((): SlicedShotPage[] => [
      { index: 1, total: 3, canvas: makeFakeCanvas(1200, 1600), width: 1200, height: 1600 },
      { index: 2, total: 3, canvas: makeFakeCanvas(1200, 1600), width: 1200, height: 1600 },
      { index: 3, total: 3, canvas: makeFakeCanvas(1200, 1200), width: 1200, height: 1200 },
    ]);
    const toBlob = vi.fn(async () => new Blob(['png-bytes'], { type: 'image/png' }));

    return {
      openRangePicker,
      captureShot,
      renderFramed,
      shouldSlice,
      renderSlices,
      getPrefs: async () =>
        (storageData[TWEET_SHOT_PREFS_KEY] as TweetShotPrefs | undefined) ?? {
          ...DEFAULT_TWEET_SHOT_PREFS,
        },
      setPrefs: async (patch) => {
        const cur = (storageData[TWEET_SHOT_PREFS_KEY] as TweetShotPrefs | undefined) ?? {
          ...DEFAULT_TWEET_SHOT_PREFS,
        };
        const next = { ...cur, ...patch };
        storageData[TWEET_SHOT_PREFS_KEY] = next;
        return next;
      },
      toBlob,
      ...overrides,
    } as TweetShotControllerDeps & {
      openRangePicker: ReturnType<typeof vi.fn>;
      captureShot: ReturnType<typeof vi.fn>;
      renderFramed: ReturnType<typeof vi.fn>;
      renderSlices: ReturnType<typeof vi.fn>;
      toBlob: ReturnType<typeof vi.fn>;
    };
  }

  it('标准预览弹层：自动写入剪贴板、零重截实时微调并持久化到 tweetShotPrefsV1', async () => {
    const article = makeArticle();
    const shotWithZones = makeShot({
      anonymizeZones: [{ x: 10, y: 220, width: 40, height: 40, kind: 'avatar' }],
    });
    const deps = createDeps({
      captureShot: vi.fn(async () => shotWithZones),
    });

    const ctrl = createTweetShotController(deps);
    await ctrl.run(article, { lang: 'zh', pageTheme: 'dark', isFocal: false, silent: false });

    const host = document.querySelector<HTMLDivElement>(`[${TWEET_SHOT_HOST_ATTR}]`);
    expect(host).not.toBeNull();
    expect(host!.getAttribute('data-fs-shot-ui')).toBe('1');
    expect(host!.getAttribute('data-theme')).toBe('dark');

    const shadow = host!.shadowRoot!;
    expect(deps.openRangePicker).not.toHaveBeenCalled();
    expect(deps.captureShot).toHaveBeenCalledTimes(1);
    expect(clipboardWrite).toHaveBeenCalledTimes(1);

    // 状态轻标显示「已复制」
    expect(shadow.querySelector('.status-badge')?.textContent).toBe('已复制');
    expect(shadow.querySelector<HTMLImageElement>('.preview-img')?.src).toBe('blob:shot-1');

    // 5 个外框芯片与 4 个开关芯片齐全，且路人打码可用
    const frameChips = [...shadow.querySelectorAll<HTMLButtonElement>('[data-frame]')];
    expect(frameChips.map((b) => b.textContent?.trim())).toEqual([
      '跟随主题',
      '浅灰',
      '纯白',
      '暗夜',
      '无外框',
    ]);
    const anonymizeBtn = shadow.querySelector<HTMLButtonElement>(
      '[data-toggle="anonymizeReplies"]',
    )!;
    expect(anonymizeBtn.disabled).toBe(false);

    // 切换外框与二维码：零重截（captureShot 仍为 1 次）、实时重绘、立即持久化
    shadow.querySelector<HTMLButtonElement>('[data-frame="pure-white"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(deps.captureShot).toHaveBeenCalledTimes(1);
    expect(deps.renderFramed).toHaveBeenCalledTimes(2);
    expect(storageData[TWEET_SHOT_PREFS_KEY]).toMatchObject({ frame: 'pure-white' });
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:shot-1');

    shadow.querySelector<HTMLButtonElement>('[data-toggle="showQrCode"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(deps.captureShot).toHaveBeenCalledTimes(1);
    expect(deps.renderFramed).toHaveBeenCalledTimes(3);
    expect(storageData[TWEET_SHOT_PREFS_KEY]).toMatchObject({
      frame: 'pure-white',
      showQrCode: true,
    });

    // 切换纯净去痕：持久化并触发重截
    shadow.querySelector<HTMLButtonElement>('[data-toggle="cleanMode"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(storageData[TWEET_SHOT_PREFS_KEY]).toMatchObject({ cleanMode: false });
    expect(deps.captureShot).toHaveBeenCalledTimes(2);
    expect(deps.captureShot.mock.calls[1]![0]).toMatchObject({ cleanMode: false });

    ctrl.dispose();
    expect(document.querySelector(`[${TWEET_SHOT_HOST_ATTR}]`)).toBeNull();
  });

  it('无路人评论区域时「路人打码」开关禁用不可点', async () => {
    const article = makeArticle();
    const deps = createDeps({
      captureShot: vi.fn(async () => makeShot({ anonymizeZones: [] })),
    });
    const ctrl = createTweetShotController(deps);
    await ctrl.run(article, { lang: 'zh', pageTheme: 'light' });

    const shadow = document.querySelector(`[${TWEET_SHOT_HOST_ATTR}]`)!.shadowRoot!;
    const anonymizeBtn = shadow.querySelector<HTMLButtonElement>(
      '[data-toggle="anonymizeReplies"]',
    )!;
    expect(anonymizeBtn.disabled).toBe(true);
    expect(anonymizeBtn.getAttribute('aria-pressed')).toBe('false');
    ctrl.dispose();
  });

  it('详情页（isFocal: true）先调范围选择器，取消则安静退出，确认则按所选区间截图', async () => {
    const focal = makeArticle();
    const reply1 = makeArticle();
    const trash = makeArticle();

    // 场景 1：用户取消范围选择
    const cancelDeps = createDeps({
      openRangePicker: vi.fn(async () => null),
    });
    const ctrl = createTweetShotController(cancelDeps);
    await ctrl.run(focal, { lang: 'zh', pageTheme: 'light', isFocal: true, silent: false });
    expect(cancelDeps.openRangePicker).toHaveBeenCalledTimes(1);
    expect(cancelDeps.captureShot).not.toHaveBeenCalled();
    expect(document.querySelector(`[${TWEET_SHOT_HOST_ATTR}]`)).toBeNull();

    // 场景 2：用户确认范围并踢除废楼
    const okDeps = createDeps({
      openRangePicker: vi.fn(async () => ({
        articles: [focal, reply1],
        excluded: [trash],
      })),
    });
    const ctrl2 = createTweetShotController(okDeps);
    await ctrl2.run(focal, { lang: 'zh', pageTheme: 'light', isFocal: true, silent: false });
    expect(okDeps.captureShot).toHaveBeenCalledWith(
      expect.objectContaining({
        articles: [focal, reply1],
        excludedArticles: [trash],
        focalArticle: focal,
      }),
    );
    expect(document.querySelector(`[${TWEET_SHOT_HOST_ATTR}]`)).not.toBeNull();
    ctrl2.dispose();
  });

  it('截图进行中展示实时分片与拼接进度提示', async () => {
    const article = makeArticle();
    const observedToasts: string[] = [];
    const deps = createDeps({
      captureShot: vi.fn(async ({ onProgress }) => {
        const readToast = () =>
          document
            .querySelector(`[${TWEET_SHOT_HOST_ATTR}]`)
            ?.shadowRoot?.querySelector('.toast-pill')?.textContent ?? '';
        observedToasts.push(readToast());
        onProgress?.({ stage: 'capturing', current: 2, total: 4 });
        observedToasts.push(readToast());
        onProgress?.({ stage: 'stitching', current: 4, total: 4 });
        observedToasts.push(readToast());
        return makeShot();
      }),
    });

    const ctrl = createTweetShotController(deps);
    await ctrl.run(article, { lang: 'zh', pageTheme: 'light' });
    expect(observedToasts).toEqual(['正在截图…', '正在截图 2/4…', '正在拼接…']);
    ctrl.dispose();
  });

  it('极速静默模式（silent: true）：跳过选择器直接套框复制并弹出自动消失轻吐司', async () => {
    vi.useFakeTimers();
    const article = makeArticle();
    const deps = createDeps();
    const ctrl = createTweetShotController(deps);

    await ctrl.run(article, { lang: 'zh', pageTheme: 'light', isFocal: true, silent: true });

    expect(deps.openRangePicker).not.toHaveBeenCalled();
    expect(deps.captureShot).toHaveBeenCalledTimes(1);
    expect(clipboardWrite).toHaveBeenCalledTimes(1);

    const shadow = document.querySelector(`[${TWEET_SHOT_HOST_ATTR}]`)!.shadowRoot!;
    // 弹层隐藏，仅显示轻吐司
    expect(shadow.querySelector('.backdrop')?.classList.contains('hidden')).toBe(true);
    expect(shadow.querySelector('.toast-pill')?.textContent).toContain('已复制截图');

    // 自动消失并卸载宿主
    vi.advanceTimersByTime(3_000);
    expect(document.querySelector(`[${TWEET_SHOT_HOST_ATTR}]`)).toBeNull();
    ctrl.dispose();
  });

  it('极速静默模式写剪贴板失败时，自动降级打开预览弹层供下载', async () => {
    clipboardWrite.mockRejectedValueOnce(new Error('not allowed'));
    const article = makeArticle();
    const deps = createDeps();
    const ctrl = createTweetShotController(deps);

    await ctrl.run(article, { lang: 'zh', pageTheme: 'light', silent: true });

    const shadow = document.querySelector(`[${TWEET_SHOT_HOST_ATTR}]`)!.shadowRoot!;
    expect(shadow.querySelector('.backdrop')?.classList.contains('hidden')).toBe(false);
    expect(shadow.querySelector('.status-badge')?.textContent).toBe('复制失败，请点下载 PNG');
    ctrl.dispose();
  });

  it('高宽比 > 2.2 显示「智能切片」按钮，开启后展示分页预览、单页复制与全部下载 PNG', async () => {
    const article = makeArticle();
    const tallShot = makeShot({ width: 600, height: 1800 });
    const deps = createDeps({
      captureShot: vi.fn(async () => tallShot),
    });

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    const ctrl = createTweetShotController(deps);
    await ctrl.run(article, { lang: 'zh', pageTheme: 'light' });

    const shadow = document.querySelector(`[${TWEET_SHOT_HOST_ATTR}]`)!.shadowRoot!;
    const sliceBtn = shadow.querySelector<HTMLButtonElement>('[data-action="toggle-slice"]')!;
    expect(sliceBtn.classList.contains('hidden')).toBe(false);

    // 开启智能切片
    sliceBtn.click();
    await new Promise((r) => setTimeout(r, 0));

    expect(deps.renderSlices).toHaveBeenCalledTimes(1);
    const sliceCards = [...shadow.querySelectorAll('.slice-card')];
    expect(sliceCards).toHaveLength(3);
    expect(sliceCards.map((c) => c.querySelector('.slice-num')?.textContent)).toEqual([
      '1/3',
      '2/3',
      '3/3',
    ]);
    expect(shadow.querySelector('[data-action="download"]')?.textContent).toContain('全部下载 PNG');

    // 单页复制第 2 页
    const prevWriteCount = clipboardWrite.mock.calls.length;
    shadow.querySelector<HTMLButtonElement>('[data-slice-copy="2"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(clipboardWrite.mock.calls.length).toBe(prevWriteCount + 1);
    expect(shadow.querySelector('.status-badge')?.textContent).toBe('已复制 2/3');

    // 全部下载 PNG（3 张）
    vi.useFakeTimers();
    shadow.querySelector<HTMLButtonElement>('[data-action="download"]')!.click();
    vi.advanceTimersByTime(300);
    expect(clickSpy).toHaveBeenCalledTimes(3);

    ctrl.dispose();
  });

  it('支持点击 1:1 放大、⌘C 复制、⌘S 下载与 Esc 分层退出并归还焦点', async () => {
    const triggerBtn = document.createElement('button');
    triggerBtn.textContent = 'origin';
    document.body.appendChild(triggerBtn);
    triggerBtn.focus();

    const article = makeArticle();
    const deps = createDeps();
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    const ctrl = createTweetShotController(deps);
    await ctrl.run(article, { lang: 'en', pageTheme: 'light' });

    const shadow = document.querySelector(`[${TWEET_SHOT_HOST_ATTR}]`)!.shadowRoot!;
    expect(shadow.querySelector('.title')?.textContent).toBe('Tweet screenshot');

    // ⌘C 复制
    const writesBefore = clipboardWrite.mock.calls.length;
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'c', metaKey: true, cancelable: true }),
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(clipboardWrite.mock.calls.length).toBe(writesBefore + 1);

    // ⌘S 下载 PNG
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true }),
    );
    expect(clickSpy).toHaveBeenCalledTimes(1);

    // 点击预览图进入 1:1 放大
    shadow.querySelector<HTMLButtonElement>('[data-action="zoom"]')!.click();
    expect(shadow.querySelector('.stage')?.classList.contains('is-zoomed')).toBe(true);

    // 第一次按 Esc 仅退出 1:1 放大，不关弹层
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(shadow.querySelector('.stage')?.classList.contains('is-zoomed')).toBe(false);
    expect(document.querySelector(`[${TWEET_SHOT_HOST_ATTR}]`)).not.toBeNull();

    // 第二次按 Esc 关闭弹层并归还焦点
    vi.useFakeTimers();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    vi.advanceTimersByTime(200);
    expect(document.querySelector(`[${TWEET_SHOT_HOST_ATTR}]`)).toBeNull();
    expect(document.activeElement).toBe(triggerBtn);
  });

  it('遇 Chrome MV3 activeTab 未授权（permission-denied）时给出明确操作引导提示', async () => {
    const article = makeArticle();
    const deps = createDeps({
      captureShot: vi.fn(async () => {
        throw new TweetShotCaptureError(
          'permission-denied',
          "Either the '<all_urls>' or 'activeTab' permission is required.",
        );
      }),
    });
    const ctrl = createTweetShotController(deps);
    await ctrl.run(article, { lang: 'zh', pageTheme: 'dark' });

    const shadow = document.querySelector(`[${TWEET_SHOT_HOST_ATTR}]`)!.shadowRoot!;
    const toast = shadow.querySelector('.toast-pill.is-error');
    expect(toast?.textContent).toContain('福滤娃图标');
    ctrl.dispose();
  });
});
