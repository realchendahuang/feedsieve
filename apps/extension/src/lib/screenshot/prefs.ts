/**
 * 推文长截图的本地偏好持久化（browser.storage.local，纳入个人配置备份）。
 */

import { SHOT_FRAME_STYLES, type ShotFrameStyle, type TweetShotPrefs } from './types';

export const TWEET_SHOT_PREFS_KEY = 'tweetShotPrefsV1';

export const DEFAULT_TWEET_SHOT_PREFS: TweetShotPrefs = {
  frame: 'auto',
  cleanMode: true,
  anonymizeReplies: false,
  showSourceUrl: true,
  showQrCode: false,
  autoExpandMore: true,
};

export function isShotFrameStyle(value: unknown): value is ShotFrameStyle {
  return typeof value === 'string' && (SHOT_FRAME_STYLES as readonly string[]).includes(value);
}

export function normalizeTweetShotPrefs(raw: unknown): TweetShotPrefs {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<TweetShotPrefs>;
  return {
    frame: isShotFrameStyle(value.frame) ? value.frame : DEFAULT_TWEET_SHOT_PREFS.frame,
    cleanMode:
      typeof value.cleanMode === 'boolean' ? value.cleanMode : DEFAULT_TWEET_SHOT_PREFS.cleanMode,
    anonymizeReplies:
      typeof value.anonymizeReplies === 'boolean'
        ? value.anonymizeReplies
        : DEFAULT_TWEET_SHOT_PREFS.anonymizeReplies,
    showSourceUrl:
      typeof value.showSourceUrl === 'boolean'
        ? value.showSourceUrl
        : DEFAULT_TWEET_SHOT_PREFS.showSourceUrl,
    showQrCode:
      typeof value.showQrCode === 'boolean'
        ? value.showQrCode
        : DEFAULT_TWEET_SHOT_PREFS.showQrCode,
    autoExpandMore:
      typeof value.autoExpandMore === 'boolean'
        ? value.autoExpandMore
        : DEFAULT_TWEET_SHOT_PREFS.autoExpandMore,
  };
}

export async function getTweetShotPrefs(): Promise<TweetShotPrefs> {
  const stored = await browser.storage.local.get(TWEET_SHOT_PREFS_KEY);
  return normalizeTweetShotPrefs(stored[TWEET_SHOT_PREFS_KEY]);
}

export async function setTweetShotPrefs(patch: Partial<TweetShotPrefs>): Promise<TweetShotPrefs> {
  const current = await getTweetShotPrefs();
  const next = normalizeTweetShotPrefs({ ...current, ...patch });
  await browser.storage.local.set({ [TWEET_SHOT_PREFS_KEY]: next });
  return next;
}

export function subscribeTweetShotPrefs(onChange: (prefs: TweetShotPrefs) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, areaName: string): void => {
    if (areaName !== 'local' || !changes[TWEET_SHOT_PREFS_KEY]) return;
    onChange(normalizeTweetShotPrefs(changes[TWEET_SHOT_PREFS_KEY].newValue));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
