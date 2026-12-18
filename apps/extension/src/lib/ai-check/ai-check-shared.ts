import type { Lang } from '@feedsieve/shared';
import { CONTENT_TONE_TOKENS_CSS, CONTENT_Z_INDEX } from '../content/tone-tokens';
import type { AiLocalRadarMeta, AiRhythm } from './client';
import type { ApiTweet } from './evidence';

export const SITE_BASE = 'https://feedsieve.win';
export const MARK_ATTR = 'data-fs-ai-mark';
export const TONE_ATTR = 'data-fs-ai-tone';
export const FOLD_ATTR = 'data-fs-ai-fold';
export const AUTOSTART_KEY = 'fs-ai-autostart';
export const BUTTON_ATTR = 'data-fs-ai';
export const TAB_ATTR = 'data-fs-ai-tab';
export const PANEL_ID = 'fs-ai-panel';
export const STYLE_ID = 'feedsieve-ai-check-styles';

export const TONE_COLOR = {
  ai: 'var(--fs-tone-danger-ink, #a5292b)',
  mixed: 'var(--fs-tone-warning-ink, #815200)',
  human: 'var(--fs-tone-success-ink, #006e56)',
} as const;

/** 一个账号的结论：服务端可公开的，或者自己测过、还没公开的（只有本人能看到） */
export interface Known {
  verdict: 'ai' | 'suspect' | 'human' | 'insufficient' | null;
  score: number | null;
  replyCount: number;
  rhythm: AiRhythm | null;
  expired: boolean;
  votes: { ai_count: number; human_count: number; listed: boolean } | null;
  myVote: 'ai' | 'human' | null;
  /** 来自自己的本机记录、服务端还没公开 */
  mineOnly: boolean;
  underReview: boolean;
  /** 判定模型给的一句话锐评（服务端判的或自己测出来的） */
  comment: string | null;
  /** 端侧被动 AI 雷达初筛元信息（本地初筛 / 在线真人快速放行） */
  localRadar?: AiLocalRadarMeta | null;
}

export type Judged = Known & { score: number; verdict: 'ai' | 'suspect' | 'human' };

export function judged(k: Known | null | undefined): k is Judged {
  return !!k && k.score !== null && !!k.verdict && k.verdict !== 'insufficient';
}

export interface AiCheckDeps {
  getLanguage: () => Lang;
  getSelfHandle: () => string | null;
  /** 已关注、个人白名单：不标记、不折叠（已关注可在设置里单独放开） */
  isProtected?: (handle: string) => boolean;
  /** 个人白名单：永远不自动标记 */
  isAllowlisted?: (handle: string) => boolean;
  /** 用户自己关注的人：默认不自动标记，markFollowing 打开后照常标 */
  isFollowing?: (handle: string) => boolean;
  /** 模块总开关：关掉后页面上的标签、折叠、检测按钮和主页 Tab 全部撤掉 */
  isEnabled?: () => boolean;
  send: (message: unknown) => Promise<unknown>;
}

export interface AiCheckRunnerHost {
  getLanguage: () => Lang;
  send: (message: unknown) => Promise<unknown>;
  isStopped: () => boolean;
  getApiTweets: () => readonly ApiTweet[];
  lookup: (handle: string, force?: boolean) => Promise<Known | null>;
  getKnown: (handle: string) => Known | null | undefined;
  setKnown: (handle: string, entry: Known) => void;
  repliesTab: (handle: string) => HTMLElement | null;
  ensureTab: () => void;
  openInNewTab: (handle: string, force: boolean, postId?: string) => void;
}

export interface AiCheckRunner {
  openFromTab(handle: string, force?: boolean): void;
  showKnown(handle: string, known: Judged, postId?: string): void;
  startFromPanel(handle: string, force: boolean): void;
  run(handle: string, force?: boolean, postId?: string): Promise<void>;
  onApiTweets(tweets: readonly ApiTweet[]): void;
  tick(profile: { handle: string; tab: string } | null): void;
  hasPendingFor(handle: string): boolean;
  closePanel(): void;
  stop(): void;
}

export type AiCheckRunnerFactory = (host: AiCheckRunnerHost) => AiCheckRunner;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function ensureAiCheckStyles(): void {
  const css = `
    ${CONTENT_TONE_TOKENS_CSS}
    [${TAB_ATTR}] .fs-ai-tab-pct { margin-left: 4px; font-weight: 600; font-variant-numeric: tabular-nums; }
    [${TAB_ATTR}] .fs-ai-tab-pct[data-tone="ai"] { color: var(--fs-tone-danger-ink); }
    [${TAB_ATTR}] .fs-ai-tab-pct[data-tone="mixed"] { color: var(--fs-tone-warning-ink); }
    [${TAB_ATTR}] .fs-ai-tab-pct[data-tone="human"] { color: var(--fs-tone-success-ink); }
    #${PANEL_ID} {
      --fs-ai-z-panel: var(--fs-z-popover, ${CONTENT_Z_INDEX.popover});
      position: fixed; top: 72px; right: min(24px, 3vw); z-index: var(--fs-ai-z-panel);
      width: 324px; max-width: calc(100vw - 24px); max-height: calc(100vh - 96px);
      overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--fs-tone-border-strong) transparent;
      box-sizing: border-box;
      padding: 18px; border-radius: var(--fs-tone-radius-lg, 16px); corner-shape: var(--fs-tone-corner, superellipse(1.75));
      background: var(--fs-tone-glass-bg);
      backdrop-filter: blur(18px) saturate(165%);
      -webkit-backdrop-filter: blur(18px) saturate(165%);
      color: var(--fs-tone-ink);
      border: 1px solid var(--fs-tone-glass-border);
      box-shadow: var(--fs-tone-glass-shadow);
      font: 14px/1.45 var(--fs-tone-sans);
      animation: fs-ai-in 180ms var(--fs-tone-ease-press, cubic-bezier(0.22, 1.04, 0.36, 1)) both;
    }
    html[data-feedsieve-theme='dim'] #${PANEL_ID} {
      box-shadow:
        inset 0 1px 0 0 rgba(218, 232, 245, 0.12),
        0 20px 44px -10px rgba(6, 13, 21, 0.56),
        0 0 0 1px rgba(218, 232, 245, 0.08);
    }
    #${PANEL_ID}:focus { outline: none; }
    #${PANEL_ID} * { box-sizing: border-box; }
    @keyframes fs-ai-in {
      from { opacity: 0; transform: translateY(4px) scale(0.985); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes fs-ai-toast-in {
      from { opacity: 0; transform: translateY(4px) scale(0.985); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    .fs-ai-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
    .fs-ai-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; font-size: 15px; letter-spacing: -.01em; color: var(--fs-tone-ink); }
    .fs-ai-handle { color: var(--fs-tone-ink-muted); font-size: 13px; margin-left: 6px; font-weight: 500; }
    .fs-ai-x { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 0; border-radius: var(--fs-tone-radius-pill, 9999px); corner-shape: round; background: transparent; color: var(--fs-tone-ink-muted); font-size: 18px; cursor: pointer; line-height: 1; transition: background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), transform var(--fs-tone-dur-press-out, 200ms) var(--fs-tone-ease-press); }
    .fs-ai-x:hover { background: var(--fs-tone-hover); color: var(--fs-tone-ink); }
    .fs-ai-x:active { transform: scale(0.94); transition-duration: var(--fs-tone-dur-press-in, 90ms); }
    .fs-ai-x:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-ai-primary, .fs-ai-ghost {
      display: flex; align-items: center; justify-content: center; text-align: center;
      width: 100%; height: 38px; padding: 0 12px; border-radius: var(--fs-tone-radius-pill, 9999px); corner-shape: round;
      font: 600 13px/1 inherit; font-family: inherit; cursor: pointer;
      transition: background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), border-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), transform var(--fs-tone-dur-press-out, 200ms) var(--fs-tone-ease-press);
    }
    .fs-ai-primary:active:not(:disabled), .fs-ai-ghost:active:not(:disabled) { transform: scale(0.98); transition-duration: var(--fs-tone-dur-press-in, 90ms); }
    .fs-ai-primary:focus-visible, .fs-ai-ghost:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-ai-primary:disabled, .fs-ai-ghost:disabled {
      border: 1px solid var(--fs-tone-border);
      background: var(--fs-tone-subtle);
      color: var(--fs-tone-ink-muted);
      opacity: 1;
      cursor: default;
    }
    .fs-ai-primary { border: 0; background: var(--fs-tone-primary); color: var(--fs-tone-on-primary); }
    .fs-ai-primary:hover:not(:disabled) { background: var(--fs-tone-primary-hover); }
    .fs-ai-ghost { border: 1px solid var(--fs-tone-border); background: var(--fs-tone-subtle); color: var(--fs-tone-ink); }
    .fs-ai-ghost:hover:not(:disabled) { background: var(--fs-tone-hover); border-color: var(--fs-tone-border-strong); }
    .fs-ai-row { display: flex; gap: 8px; margin-top: 10px; }
    .fs-ai-row > * { flex: 1; }
    .fs-ai-stack-gap { margin-top: 10px; }
    .fs-ai-status { font-weight: 600; margin-bottom: 10px; color: var(--fs-tone-ink); }
    .fs-ai-track { position: relative; height: 7px; border-radius: var(--fs-tone-radius-pill, 9999px); background: var(--fs-tone-recessed); overflow: hidden; }
    .fs-ai-fill { height: 100%; border-radius: var(--fs-tone-radius-pill, 9999px); background: linear-gradient(90deg, var(--fs-tone-success), var(--fs-tone-warning), var(--fs-tone-danger)); transition: width 200ms var(--fs-tone-ease); }
    .fs-ai-sweep::after {
      content: ""; position: absolute; inset: 0; width: 40%;
      background: linear-gradient(90deg, transparent, color-mix(in srgb, #ffffff 36%, transparent), transparent);
      animation: fs-ai-sweep 1.1s linear infinite;
    }
    @keyframes fs-ai-sweep { from { transform: translateX(-100%); } to { transform: translateX(260%); } }
    .fs-ai-pulse { animation: fs-ai-pulse 1s ease-in-out infinite; }
    @keyframes fs-ai-pulse { 50% { opacity: .45; } }
    .fs-ai-verdict { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 10px; margin: 2px 0 10px; }
    .fs-ai-pct { font-size: 56px; font-weight: 600; line-height: 1; letter-spacing: -.028em; font-variant-numeric: tabular-nums; }
    .fs-ai-pct[data-tone="ai"] { color: var(--fs-tone-danger-ink); }
    .fs-ai-pct[data-tone="mixed"] { color: var(--fs-tone-warning-ink); }
    .fs-ai-pct[data-tone="human"] { color: var(--fs-tone-success-ink); }
    .fs-ai-pct small { font-size: 24px; font-weight: 600; margin-left: 2px; }
    .fs-ai-meter { position: relative; height: 7px; border-radius: var(--fs-tone-radius-pill, 9999px); margin: 0 0 14px;
      background: linear-gradient(90deg, var(--fs-tone-success), var(--fs-tone-warning), var(--fs-tone-danger)); }
    .fs-ai-dot { position: absolute; top: 50%; width: 15px; height: 15px; margin: -7.5px 0 0 -7.5px; border-radius: 50%;
      background: var(--fs-tone-surface); box-shadow: 0 0 0 2.5px var(--fs-tone-ink); transition: left 200ms var(--fs-tone-ease); }
    .fs-ai-level { display: inline-block; padding: 4px 12px; border-radius: var(--fs-tone-radius-pill, 9999px); corner-shape: round; font-weight: 600; font-size: 14px; margin-bottom: 6px; color: var(--fs-tone-on-primary); }
    .fs-ai-level[data-tone="ai"] { background: var(--fs-tone-danger-ink); }
    .fs-ai-level[data-tone="mixed"] { background: var(--fs-tone-warning-ink); }
    .fs-ai-level[data-tone="human"] { background: var(--fs-tone-success-ink); }
    .fs-ai-roast { margin: 10px 0 14px; font-size: 14px; font-weight: 600; color: var(--fs-tone-ink); }
    .fs-ai-stats { display: flex; justify-content: space-between; padding: 10px 0; margin-bottom: 4px;
      border-top: 1px solid var(--fs-tone-border-subtle); border-bottom: 1px solid var(--fs-tone-border-subtle); }
    .fs-ai-stats div { display: flex; flex-direction: column; gap: 2px; }
    .fs-ai-stats span { color: var(--fs-tone-ink-muted); font-size: 12px; }
    .fs-ai-stats b { font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--fs-tone-ink); }
    .fs-ai-row.fs-ai-share > .fs-ai-ghost { flex: 0 0 auto; width: auto; padding: 0 14px; }
    .fs-ai-row.fs-ai-share > :first-child { flex: 1 1 auto; width: auto; }
    .fs-ai-tally { margin-top: 10px; color: var(--fs-tone-ink-muted); font-size: 12px; text-align: center; }
    .fs-ai-toast { margin-top: 10px; padding: 6px 10px; border-radius: var(--fs-tone-radius-sm, 6px); background: var(--fs-tone-success-soft); border: 1px solid var(--fs-tone-success-border); text-align: center; font-size: 12px; font-weight: 500; color: var(--fs-tone-success-ink); animation: fs-ai-toast-in 160ms var(--fs-tone-ease) both; }
    .fs-ai-toast[data-tone="error"] { background: var(--fs-tone-danger-soft); border-color: var(--fs-tone-danger-border); color: var(--fs-tone-danger-ink); }
    .fs-ai-voted { border-color: var(--fs-tone-accent-border) !important; background: var(--fs-tone-accent-soft) !important; color: var(--fs-tone-accent-ink) !important; }
    .fs-ai-error { color: var(--fs-tone-warning-ink); font-weight: 600; margin-bottom: 12px; }
    .fs-ai-note { margin-top: 10px; padding: 8px 10px; border-radius: var(--fs-tone-radius-md, 10px); corner-shape: var(--fs-tone-corner, superellipse(1.75)); background: var(--fs-tone-recessed);
      color: var(--fs-tone-ink-secondary); font-size: 12px; text-align: center; }
    .fs-ai-stop { margin-top: 12px; }
    .fs-ai-mark { display: inline-flex; align-items: center; gap: 3px; height: 20px; margin-left: 6px;
      padding: 0 7px 0 6px; border-radius: var(--fs-tone-radius-pill, 9999px); corner-shape: round; font: 600 12px/1 var(--fs-tone-sans);
      border: 0; background: var(--fs-tone-danger); color: var(--fs-tone-ink-on-danger); flex: none; align-self: center; white-space: nowrap;
      box-shadow: var(--fs-tone-shadow-card); cursor: pointer;
      transition: filter var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), transform var(--fs-tone-dur-press-out, 200ms) var(--fs-tone-ease-press); }
    .fs-ai-mark::before { content: none; }
    .fs-ai-mark svg { width: 12px; height: 12px; flex: none; }
    .fs-ai-mark[data-tone="mixed"] { background: var(--fs-tone-warning-ink); color: var(--fs-tone-on-primary); }
    .fs-ai-mark:hover { filter: brightness(1.08); }
    .fs-ai-mark:active { transform: scale(0.96); transition-duration: var(--fs-tone-dur-press-in, 90ms); }
    .fs-ai-mark:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-ai-entry { display: inline-flex; align-items: center; justify-content: center;
      width: 20px; height: 20px; margin-right: 4px; padding: 0; border: 0; border-radius: 50%; corner-shape: round;
      background: var(--fs-tone-hover); color: var(--fs-tone-ink-muted); opacity: .88; cursor: pointer;
      flex: none; align-self: center; transition: background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), transform var(--fs-tone-dur-press-out, 200ms) var(--fs-tone-ease-press); }
    .x-middot-group .fs-ai-entry { margin-right: 0; }
    .fs-ai-entry svg { width: 14px; height: 14px; }
    .fs-ai-entry:hover { color: var(--fs-tone-accent-ink); background: var(--fs-tone-accent-soft); opacity: 1; }
    .fs-ai-entry:active { transform: scale(0.94); transition-duration: var(--fs-tone-dur-press-in, 90ms); }
    .fs-ai-entry:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    article[data-fs-ai-tone="ai"] { box-shadow: inset 3px 0 0 var(--fs-tone-danger); }
    article[data-fs-ai-tone="mixed"] { box-shadow: inset 3px 0 0 var(--fs-tone-warning); }
    [data-fs-ai-fold="1"] > :not(.fs-ai-foldbar) { display: none !important; }
    .fs-ai-foldbar { display: flex; align-items: center; gap: 8px; padding: 10px 16px;
      color: var(--fs-tone-ink-muted); font: 13px/1.4 var(--fs-tone-sans); border-bottom: 1px solid var(--fs-tone-border-subtle); }
    .fs-ai-foldbar svg { flex: none; color: var(--fs-tone-ink-faint); }
    .fs-ai-foldbar button { border: 1px solid var(--fs-tone-border); border-radius: var(--fs-tone-radius-pill, 9999px); background: var(--fs-tone-surface); color: var(--fs-tone-ink); cursor: pointer; font: inherit; font-size: 12px; font-weight: 500; height: 24px; padding: 0 10px; margin-left: auto; transition: background-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), border-color var(--fs-tone-dur-control, 160ms) var(--fs-tone-ease), transform var(--fs-tone-dur-press-out, 200ms) var(--fs-tone-ease-press); }
    .fs-ai-foldbar button:hover { background: var(--fs-tone-hover); border-color: var(--fs-tone-border-strong); }
    .fs-ai-foldbar button:active { transform: scale(0.96); transition-duration: var(--fs-tone-dur-press-in, 90ms); }
    .fs-ai-foldbar button:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    @media (prefers-reduced-transparency: reduce) {
      #${PANEL_ID} { background: var(--fs-tone-surface); backdrop-filter: none; -webkit-backdrop-filter: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      #${PANEL_ID}, .fs-ai-toast, .fs-ai-sweep::after, .fs-ai-pulse { animation: none; }
      .fs-ai-fill, .fs-ai-dot, .fs-ai-primary, .fs-ai-ghost, .fs-ai-x, .fs-ai-mark, .fs-ai-entry, .fs-ai-foldbar button { transition: none; }
      .fs-ai-primary:active, .fs-ai-ghost:active, .fs-ai-x:active, .fs-ai-mark:active, .fs-ai-entry:active, .fs-ai-foldbar button:active { transform: none; }
    }
  `;
  const existing = document.getElementById(STYLE_ID);
  if (existing) {
    if (existing.textContent !== css) existing.textContent = css;
    return;
  }
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = css;
  (document.head ?? document.documentElement).appendChild(style);
}
