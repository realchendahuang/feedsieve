/**
 * 推文精美卡片图的本地偏好（browser.storage.local，不上传，纳入个人配置备份）。
 */

export const SHARE_CARD_PREFS_KEY = 'shareCardPrefsV1';

export const CARD_BACKDROP_IDS = [
  'pure-light',
  'pure-dark',
  'grad-peach',
  'grad-sky',
  'grad-dusk',
  'grad-sand',
] as const;

export type CardBackdropId = (typeof CARD_BACKDROP_IDS)[number];

export const CARD_ASPECT_RATIOS = ['auto', '3:4', '4:5', '1:1'] as const;

export type CardAspectRatio = (typeof CARD_ASPECT_RATIOS)[number];

export interface ShareCardPrefs {
  backdrop: CardBackdropId;
  ratio: CardAspectRatio;
  hideMetrics: boolean;
  hideMedia: boolean;
  hideQuote: boolean;
  showWatermark: boolean;
  /** 用户是否显式切换过衬底；false 时首次默认跟随当前 X 主题自动选亮/暗渐变 */
  backdropTouched: boolean;
  /** 用户是否显式切换过「隐藏互动数字」；false 时若开启了静心模式自动默认隐藏 */
  hideMetricsTouched: boolean;
}

export const DEFAULT_SHARE_CARD_PREFS: ShareCardPrefs = {
  backdrop: 'grad-peach',
  ratio: 'auto',
  hideMetrics: false,
  hideMedia: false,
  hideQuote: false,
  showWatermark: false,
  backdropTouched: false,
  hideMetricsTouched: false,
};

export function isCardBackdropId(value: unknown): value is CardBackdropId {
  return typeof value === 'string' && (CARD_BACKDROP_IDS as readonly string[]).includes(value);
}

export function isCardAspectRatio(value: unknown): value is CardAspectRatio {
  return typeof value === 'string' && (CARD_ASPECT_RATIOS as readonly string[]).includes(value);
}

export function normalizeShareCardPrefs(raw: unknown): ShareCardPrefs {
  const value = (raw ?? {}) as Partial<ShareCardPrefs>;
  return {
    backdrop: isCardBackdropId(value.backdrop) ? value.backdrop : DEFAULT_SHARE_CARD_PREFS.backdrop,
    ratio: isCardAspectRatio(value.ratio) ? value.ratio : DEFAULT_SHARE_CARD_PREFS.ratio,
    hideMetrics: value.hideMetrics === true,
    hideMedia: value.hideMedia === true,
    hideQuote: value.hideQuote === true,
    showWatermark: value.showWatermark === true,
    backdropTouched: value.backdropTouched === true,
    hideMetricsTouched: value.hideMetricsTouched === true,
  };
}

/** 结合当前页面亮暗主题与「静心模式」推导出实际生效的卡片参数。 */
export function resolveEffectiveCardPrefs(
  prefs: ShareCardPrefs,
  context: { pageTheme: 'light' | 'dark'; calmMetrics: boolean },
): ShareCardPrefs {
  return {
    ...prefs,
    backdrop: prefs.backdropTouched
      ? prefs.backdrop
      : context.pageTheme === 'dark'
        ? 'grad-dusk'
        : 'grad-peach',
    hideMetrics: prefs.hideMetricsTouched ? prefs.hideMetrics : context.calmMetrics,
  };
}

export async function getShareCardPrefs(): Promise<ShareCardPrefs> {
  const stored = await browser.storage.local.get(SHARE_CARD_PREFS_KEY);
  return normalizeShareCardPrefs(stored[SHARE_CARD_PREFS_KEY]);
}

export async function setShareCardPrefs(patch: Partial<ShareCardPrefs>): Promise<ShareCardPrefs> {
  const next = normalizeShareCardPrefs({ ...(await getShareCardPrefs()), ...patch });
  await browser.storage.local.set({ [SHARE_CARD_PREFS_KEY]: next });
  return next;
}

export function subscribeShareCardPrefs(onChange: (prefs: ShareCardPrefs) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, areaName: string): void => {
    if (areaName !== 'local' || !changes[SHARE_CARD_PREFS_KEY]) return;
    onChange(normalizeShareCardPrefs(changes[SHARE_CARD_PREFS_KEY].newValue));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
