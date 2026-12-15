import type { Lang } from '@feedsieve/shared';
import type { AiRhythm } from './client';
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
  ai: 'var(--fs-tone-danger-ink, #bf2328)',
  mixed: 'var(--fs-tone-warning-ink, #8a4f00)',
  human: 'var(--fs-tone-success-ink, #156f57)',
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
  lookup: (handle: string) => Promise<Known | null>;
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
    [${TAB_ATTR}] .fs-ai-tab-pct { margin-left: 4px; font-weight: 600; font-variant-numeric: tabular-nums; }
    #${PANEL_ID} {
      --fs-ai-z-panel: var(--fs-tone-z-popover, 2147483060);
      position: fixed; top: 72px; right: 24px; z-index: var(--fs-ai-z-panel); width: 324px; box-sizing: border-box;
      padding: 18px; border-radius: 18px; corner-shape: superellipse(1.75);
      background: var(--fs-tone-glass-bg, rgba(255, 255, 255, 0.94));
      backdrop-filter: blur(18px) saturate(165%);
      -webkit-backdrop-filter: blur(18px) saturate(165%);
      color: var(--fs-tone-ink, #09090b);
      border: 1px solid var(--fs-tone-glass-border, rgba(9, 9, 11, 0.09));
      box-shadow: var(--fs-tone-glass-shadow, 0 20px 48px rgba(9, 9, 11, 0.11), 0 3px 10px rgba(9, 9, 11, 0.05));
      font: 14px/1.45 var(--fs-tone-sans, "InterVariable", "Inter", "MiSans VF", "MiSans", -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", sans-serif);
      animation: fs-ai-in .22s cubic-bezier(.23,1,.32,1);
    }
    #${PANEL_ID} * { box-sizing: border-box; }
    @keyframes fs-ai-in { from { opacity: 0; transform: translateY(-6px) scale(.98); } }
    .fs-ai-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
    .fs-ai-title { font-weight: 600; font-size: 15px; letter-spacing: -.01em; }
    .fs-ai-handle { color: var(--fs-tone-ink-muted, #52525b); font-size: 13px; margin-left: 6px; font-weight: 500; }
    .fs-ai-x { width: 26px; height: 26px; border: 0; border-radius: 999px; corner-shape: round; background: transparent; color: var(--fs-tone-ink-muted, #52525b); font-size: 18px; cursor: pointer; line-height: 1; }
    .fs-ai-x:hover { background: var(--fs-tone-hover, rgba(9, 9, 11, 0.04)); color: var(--fs-tone-ink, #09090b); }
    .fs-ai-x:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-ai-primary, .fs-ai-ghost {
      display: flex; align-items: center; justify-content: center; text-align: center;
      width: 100%; height: 38px; padding: 0 12px; border-radius: 9999px; corner-shape: round;
      font: 600 13px/1 inherit; font-family: inherit; cursor: pointer;
      transition: background-color 140ms cubic-bezier(.23,1,.32,1), border-color 140ms cubic-bezier(.23,1,.32,1);
    }
    .fs-ai-primary:focus-visible, .fs-ai-ghost:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-ai-primary:disabled, .fs-ai-ghost:disabled { opacity: .55; cursor: default; }
    .fs-ai-primary { border: 0; background: var(--fs-tone-primary, #09090b); color: var(--fs-tone-on-primary, #ffffff); }
    .fs-ai-primary:hover:not(:disabled) { background: var(--fs-tone-primary-hover, #27272a); }
    .fs-ai-ghost { border: 1px solid var(--fs-tone-border, #ededf0); background: var(--fs-tone-surface, #ffffff); color: var(--fs-tone-ink, #09090b); }
    .fs-ai-ghost:hover:not(:disabled) { background: var(--fs-tone-hover, rgba(9, 9, 11, 0.04)); }
    .fs-ai-row { display: flex; gap: 8px; margin-top: 10px; }
    .fs-ai-row > * { flex: 1; }
    .fs-ai-status { font-weight: 600; margin-bottom: 10px; }
    .fs-ai-track { position: relative; height: 7px; border-radius: 999px; background: var(--fs-tone-recessed, #f4f4f5); overflow: hidden; }
    .fs-ai-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--fs-tone-success, #1a7e64), var(--fs-tone-warning, #d99b18), var(--fs-tone-danger, #ce2d32)); transition: width .4s ease; }
    .fs-ai-sweep::after {
      content: ""; position: absolute; inset: 0; width: 40%;
      background: linear-gradient(90deg, transparent, rgba(255,255,255,.45), transparent);
      animation: fs-ai-sweep 1.1s linear infinite;
    }
    @keyframes fs-ai-sweep { from { transform: translateX(-100%); } to { transform: translateX(260%); } }
    .fs-ai-pulse { animation: fs-ai-pulse 1s ease-in-out infinite; }
    @keyframes fs-ai-pulse { 50% { opacity: .45; } }
    .fs-ai-verdict { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 10px; margin: 2px 0 10px; }
    .fs-ai-pct { font-size: 56px; font-weight: 600; line-height: 1; letter-spacing: -.028em; font-variant-numeric: tabular-nums; }
    .fs-ai-pct small { font-size: 24px; font-weight: 600; margin-left: 2px; }
    .fs-ai-meter { position: relative; height: 7px; border-radius: 999px; margin: 0 0 14px;
      background: linear-gradient(90deg, var(--fs-tone-success, #1a7e64), var(--fs-tone-warning, #d99b18), var(--fs-tone-danger, #ce2d32)); }
    .fs-ai-dot { position: absolute; top: 50%; width: 15px; height: 15px; margin: -7.5px 0 0 -7.5px; border-radius: 50%;
      background: var(--fs-tone-surface, #ffffff); box-shadow: 0 0 0 2.5px var(--fs-tone-ink, #09090b); transition: left .7s cubic-bezier(.23,1,.32,1); }
    .fs-ai-level { display: inline-block; padding: 4px 12px; border-radius: 9999px; corner-shape: round; font-weight: 600; color: #ffffff; font-size: 14px;
      margin-bottom: 6px; }
    html[data-feedsieve-theme="dark"] .fs-ai-level { color: #0a0a0a; }
    .fs-ai-roast { margin: 10px 0 14px; font-size: 14px; font-weight: 600; color: var(--fs-tone-ink, #09090b); }
    .fs-ai-stats { display: flex; justify-content: space-between; padding: 10px 0; margin-bottom: 4px;
      border-top: 1px solid var(--fs-tone-border-subtle, rgba(9, 9, 11, 0.06)); border-bottom: 1px solid var(--fs-tone-border-subtle, rgba(9, 9, 11, 0.06)); }
    .fs-ai-stats div { display: flex; flex-direction: column; gap: 2px; }
    .fs-ai-stats span { color: var(--fs-tone-ink-muted, #52525b); font-size: 12px; }
    .fs-ai-stats b { font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; }
    .fs-ai-row.fs-ai-share > .fs-ai-ghost { flex: 0 0 auto; width: auto; padding: 0 14px; }
    .fs-ai-tally { margin-top: 10px; color: var(--fs-tone-ink-muted, #52525b); font-size: 12px; text-align: center; }
    .fs-ai-toast { margin-top: 10px; text-align: center; font-size: 12px; color: var(--fs-tone-success-ink, #156f57); }
    .fs-ai-voted { border-color: var(--fs-tone-accent-border, #d4d4d8) !important; background: var(--fs-tone-accent-soft, #f4f4f5) !important; color: var(--fs-tone-accent-ink, #09090b) !important; }
    .fs-ai-error { color: var(--fs-tone-warning-ink, #8a4f00); font-weight: 600; margin-bottom: 12px; }
    .fs-ai-note { margin-top: 10px; padding: 8px 10px; border-radius: 10px; corner-shape: superellipse(1.75); background: var(--fs-tone-recessed, #f4f4f5);
      color: var(--fs-tone-ink-secondary, #36363c); font-size: 12px; text-align: center; }
    .fs-ai-stop { margin-top: 12px; }
    .fs-ai-mark { display: inline-flex; align-items: center; gap: 3px; height: 20px; margin-left: 6px;
      padding: 0 7px 0 6px; border-radius: 999px; corner-shape: round; font: 600 12px/1 var(--fs-tone-sans, system-ui, sans-serif);
      border: 0; background: var(--fs-tone-danger, #ce2d32); color: #ffffff; flex: none; align-self: center; white-space: nowrap;
      box-shadow: 0 1px 2px rgba(9, 9, 11, 0.2); }
    .fs-ai-mark::before { content: none; }
    .fs-ai-mark svg { width: 12px; height: 12px; flex: none; }
    .fs-ai-mark[data-tone="mixed"] { background: #8a4f00; color: #ffffff; }
    .fs-ai-mark:hover { filter: brightness(1.08); }
    .fs-ai-mark:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    .fs-ai-entry { display: inline-flex; align-items: center; justify-content: center;
      width: 20px; height: 20px; margin-right: 4px; padding: 0; border: 0; border-radius: 50%; corner-shape: round;
      background: var(--fs-tone-hover, rgba(9, 9, 11, 0.04)); color: var(--fs-tone-ink-muted, #52525b); opacity: .88; cursor: pointer;
      flex: none; align-self: center; transition: background-color 140ms cubic-bezier(.23,1,.32,1), color 140ms cubic-bezier(.23,1,.32,1); }
    .x-middot-group .fs-ai-entry { margin-right: 0; }
    .fs-ai-entry svg { width: 14px; height: 14px; }
    .fs-ai-entry:hover { color: var(--fs-tone-ai-ink, #524ec2); background: var(--fs-tone-ai-soft, #f4f4fd); opacity: 1; }
    .fs-ai-entry:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    article[data-fs-ai-tone="ai"] { box-shadow: inset 3px 0 0 var(--fs-tone-danger, #ce2d32); }
    article[data-fs-ai-tone="mixed"] { box-shadow: inset 3px 0 0 var(--fs-tone-warning, #d99b18); }
    [data-fs-ai-fold="1"] > :not(.fs-ai-foldbar) { display: none !important; }
    .fs-ai-foldbar { display: flex; align-items: center; gap: 8px; padding: 10px 16px;
      color: var(--fs-tone-ink-muted, #52525b); font: 13px/1.4 var(--fs-tone-sans, system-ui, sans-serif); border-bottom: 1px solid var(--fs-tone-border-subtle, rgba(9, 9, 11, 0.06)); }
    .fs-ai-foldbar button { border: 0; background: none; color: var(--fs-tone-ink, #09090b); cursor: pointer; font: inherit; font-weight: 500; padding: 0; }
    .fs-ai-foldbar button:hover { text-decoration: underline; }
    .fs-ai-foldbar button:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); border-radius: 4px; }
    @media (prefers-reduced-transparency: reduce) {
      #${PANEL_ID} { background: var(--fs-tone-surface, #ffffff); backdrop-filter: none; -webkit-backdrop-filter: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      #${PANEL_ID}, .fs-ai-sweep::after, .fs-ai-pulse { animation: none; }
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
  document.head.appendChild(style);
}
