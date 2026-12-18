/**
 * 发帖框底部 1 行确定性 Pre-Flight 算法自检（内容脚本，ISOLATED world）。
 *
 * - 零 LLM、零网络请求：仅调用 `@feedsieve/metrics` 的 `checkPreFlight`，
 *   并只读消费本地 `studio-store.ts` 中已有的 7×24 受众活跃热力图；
 * - 零打扰：草稿为空或零问题时完全移除节点（0 像素占位），绝不阻断发帖；
 * - 极简克制：仅在命中外链降权 / 长回复 0 原创收益 / 互动诱导词 / 垃圾特征 / 受众低谷时，
 *   在发帖框底部工具栏旁显示 1 行 Tone UI 轻提醒标签（无说教长段落）。
 */
import {
  buildAudienceHeatmap,
  checkPreFlight,
  type AudienceHeatmap,
  type PreFlightIssue,
} from '@feedsieve/metrics';
import { CONTENT_TONE_TOKENS_CSS } from '../content/tone-tokens';
import type { UiLanguage } from '../platform/i18n';
import { getStudioData, subscribeStudioData, type StudioAccountData } from '../studio/studio-store';

export const PREFLIGHT_BAR_ATTR = 'data-fs-preflight-bar';
export const PREFLIGHT_STYLE_ID = 'feedsieve-compose-preflight-styles';

const COMPOSER_EDITOR_SELECTOR =
  '[data-testid^="tweetTextarea_"], textarea[aria-multiline="true"], [role="textbox"][contenteditable="true"]';
const COMPOSER_ACTION_SELECTOR =
  '[data-testid="tweetButtonInline"], [data-testid="tweetButton"], [data-testid="toolBar"]';
const SUBMIT_BUTTON_SELECTOR = '[data-testid="tweetButtonInline"], [data-testid="tweetButton"]';
const REPLY_LABEL_RE = /^(?:回复|回覆|reply|返信|답글|responder|répondre|antworten)$/i;
const REPLY_CONTEXT_RE = /(?:回复|Replying to)\s*@/i;
const CHECK_DEBOUNCE_MS = 180;

export interface PreFlightChip {
  code: PreFlightIssue['code'];
  text: string;
  title: string;
}

export interface EvaluateComposerPreFlightInput {
  text: string;
  isReply?: boolean;
  scheduledAt?: number | Date;
  audienceHeatmap?: AudienceHeatmap | readonly (readonly number[])[] | null;
  language: UiLanguage;
}

function formatIssueChip(issue: PreFlightIssue, language: UiLanguage): PreFlightChip {
  if (language === 'zh') {
    const text = `${issue.label} · ${issue.suggestion}`;
    const title = issue.detail ? `${text}（${issue.detail}）` : text;
    return { code: issue.code, text, title };
  }
  const enMap: Record<PreFlightIssue['code'], { label: string; suggestion: string }> = {
    external_link: { label: 'External link', suggestion: 'move to reply' },
    reply_zero_reward: { label: 'Long reply', suggestion: 'quote for original reach' },
    engagement_bait: { label: 'Engagement bait', suggestion: 'trim ask' },
    spam_risk: { label: 'Spam risk', suggestion: 'trim tags/words' },
    audience_trough: {
      label: 'Audience trough',
      suggestion: issue.suggestion
        .replace(/^建议改至\s*/, 'try ')
        .replace(/^建议改至受众活跃时段$/, 'pick active hour'),
    },
  };
  const mapped = enMap[issue.code];
  const text = `${mapped.label} · ${mapped.suggestion}`;
  const title = issue.detail ? `${text} (${issue.detail})` : text;
  return { code: issue.code, text, title };
}

/**
 * 纯函数入口：为空草稿或无风险返回 null（严格 0 像素隐藏）；
 * 有问题时返回最多 3 条极简克制的单行标签。
 */
export function evaluateComposerPreFlight(
  input: EvaluateComposerPreFlightInput,
): PreFlightChip[] | null {
  const trimmed = input.text.trim();
  if (!trimmed) return null;
  const result = checkPreFlight({
    text: input.text,
    ...(input.isReply !== undefined ? { isReply: input.isReply } : {}),
    ...(input.scheduledAt !== undefined ? { scheduledAt: input.scheduledAt } : {}),
    ...(input.audienceHeatmap ? { audienceHeatmap: input.audienceHeatmap } : {}),
  });
  if (result.issues.length === 0) return null;
  return result.issues.slice(0, 3).map((issue) => formatIssueChip(issue, input.language));
}

/** 从 StudioAccountData 中只读提取 7×24 受众热力图；未同步或无数据时返回 null。 */
export function heatmapFromStudioData(data: StudioAccountData | null): AudienceHeatmap | null {
  const points = data?.audience?.hourlyActivity;
  if (!Array.isArray(points) || points.length === 0) return null;
  const hm = buildAudienceHeatmap(points);
  return hm.totalEvents > 0 ? hm : null;
}

/** 读取发帖框正文（兼容 textarea 与 contenteditable）。 */
export function readComposerText(editor: Element): string {
  if (editor instanceof HTMLTextAreaElement || editor instanceof HTMLInputElement) {
    return editor.value;
  }
  const el = editor as HTMLElement;
  return typeof el.innerText === 'string' ? el.innerText : (el.textContent ?? '');
}

/** 向上寻找包含当前编辑框与工具栏/发帖按钮的最小发帖容器。 */
export function findComposerContainer(editor: Element): HTMLElement | null {
  // 排除 X 文章长文编辑器与搜索/私信输入框
  if (
    editor.closest('[data-testid="SearchBox_Search_Input"], [data-testid="dmComposerTextInput"]')
  ) {
    return null;
  }
  let node: HTMLElement | null = editor.parentElement;
  for (let depth = 0; node && depth < 12; depth += 1) {
    if (node === document.body || node === document.documentElement || node.tagName === 'MAIN') {
      break;
    }
    if (node.querySelector(COMPOSER_ACTION_SELECTOR)) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

/** 判断发帖框是否为回复框（引用推文不计为回复）。 */
export function detectComposerIsReply(
  editor: Element,
  container: Element,
  pathname = typeof location !== 'undefined' ? location.pathname : '',
  search = typeof location !== 'undefined' ? location.search : '',
): boolean {
  // 引用原帖卡片存在时是 Quote Tweet，不是回复
  if (container.querySelector('[data-testid="quoteTweet"]')) return false;
  if (pathname.startsWith('/intent/post') && new URLSearchParams(search).has('in_reply_to')) {
    return true;
  }
  const submit = container.querySelector(SUBMIT_BUTTON_SELECTOR);
  if (submit) {
    const label = (submit.textContent ?? submit.getAttribute('aria-label') ?? '').trim();
    if (REPLY_LABEL_RE.test(label)) return true;
  }
  const ariaLabel = (editor.getAttribute('aria-label') ?? '').trim();
  if (/(?:reply|回复|回覆|返信)/i.test(ariaLabel)) return true;
  // 详情页行内回复框
  if (
    /\/status\/\d+/.test(pathname) &&
    container.querySelector('[data-testid="tweetButtonInline"]')
  ) {
    return true;
  }
  // 仅检查编辑区上方的轻量上下文提示，不扫整个页面
  const dialog = container.closest('[role="dialog"]');
  const scope = dialog ?? container;
  for (const hint of scope.querySelectorAll('span, div')) {
    if (hint.contains(editor) || editor.contains(hint)) continue;
    if (hint.children.length > 2) continue;
    const text = (hint.textContent ?? '').trim();
    if (text.length > 0 && text.length <= 60 && REPLY_CONTEXT_RE.test(text)) {
      return true;
    }
  }
  return false;
}

function findBarAnchor(
  container: HTMLElement,
): { parent: HTMLElement; after: Element | null } | null {
  const toolbar = container.querySelector<HTMLElement>('[data-testid="toolBar"]');
  if (toolbar?.parentElement) {
    return { parent: toolbar.parentElement, after: toolbar };
  }
  const submit = container.querySelector<HTMLElement>(SUBMIT_BUTTON_SELECTOR);
  if (submit?.parentElement?.parentElement) {
    return { parent: submit.parentElement.parentElement, after: submit.parentElement };
  }
  return { parent: container, after: null };
}

function ensurePreFlightStyles(): void {
  if (document.getElementById(PREFLIGHT_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = PREFLIGHT_STYLE_ID;
  style.textContent = `
    ${CONTENT_TONE_TOKENS_CSS}
    [${PREFLIGHT_BAR_ATTR}] {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      padding: 4px 12px 6px;
      font: 12px/1.35 var(--fs-tone-sans);
    }
    [${PREFLIGHT_BAR_ATTR}] .fs-preflight-chip {
      display: inline-flex;
      align-items: center;
      max-width: 100%;
      padding: 2px 8px;
      border-radius: var(--fs-tone-radius-pill, 9999px);
      corner-shape: round;
      background: var(--fs-tone-warning-soft);
      border: 1px solid var(--fs-tone-warning-border);
      color: var(--fs-tone-warning-ink);
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  `;
  (document.head ?? document.documentElement).append(style);
}

export interface ComposePreFlightDeps {
  getLanguage: () => UiLanguage;
  getAccount: () => string | null;
  now?: () => number;
  /** 可选覆盖读取 Studio 数据的函数（单测用）。 */
  loadStudioData?: (account: string | null) => Promise<StudioAccountData | null>;
  /** 可选覆盖订阅 Studio 数据的函数（单测用）。 */
  watchStudioData?: (
    onChange: (data: StudioAccountData | null) => void,
    account: string | null,
  ) => () => void;
}

function removeBarIn(container: Element): void {
  container.querySelector(`[${PREFLIGHT_BAR_ATTR}]`)?.remove();
}

function renderBar(container: HTMLElement, chips: readonly PreFlightChip[] | null): void {
  const existing = container.querySelector<HTMLElement>(`[${PREFLIGHT_BAR_ATTR}]`);
  if (!chips || chips.length === 0) {
    existing?.remove();
    return;
  }
  const sig = chips.map((c) => `${c.code}:${c.text}`).join('|');
  if (existing && existing.dataset.fsPreflightSig === sig) return;

  let bar = existing;
  if (!bar) {
    const anchor = findBarAnchor(container);
    if (!anchor) return;
    bar = document.createElement('div');
    bar.setAttribute(PREFLIGHT_BAR_ATTR, '');
    bar.setAttribute('role', 'status');
    bar.setAttribute('aria-live', 'polite');
    if (anchor.after && anchor.after.parentElement === anchor.parent) {
      anchor.parent.insertBefore(bar, anchor.after.nextSibling);
    } else {
      anchor.parent.append(bar);
    }
  }
  bar.dataset.fsPreflightSig = sig;
  bar.replaceChildren(
    ...chips.map((chip) => {
      const pill = document.createElement('span');
      pill.className = 'fs-preflight-chip';
      pill.dataset.code = chip.code;
      pill.textContent = chip.text;
      pill.title = chip.title;
      return pill;
    }),
  );
}

export function createComposePreFlight(deps: ComposePreFlightDeps) {
  const now = deps.now ?? Date.now;
  const loadStudioData = deps.loadStudioData ?? ((account) => getStudioData(account));
  const watchStudioData =
    deps.watchStudioData ?? ((onChange, account) => subscribeStudioData(onChange, account));

  let active = false;
  let heatmap: AudienceHeatmap | null = null;
  let observer: MutationObserver | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let unsubStudio: (() => void) | null = null;
  let loadedAccount: string | null | undefined;

  function scan(): void {
    if (!active) return;
    // 文章长文编辑器走独立模块，不挂短帖 Pre-Flight 条
    if (typeof location !== 'undefined' && location.pathname.startsWith('/compose/articles')) {
      document.querySelectorAll(`[${PREFLIGHT_BAR_ATTR}]`).forEach((el) => el.remove());
      return;
    }
    const currentAccount = deps.getAccount();
    if (currentAccount !== loadedAccount) {
      refreshHeatmap(currentAccount);
    }

    const seenContainers = new Set<HTMLElement>();
    for (const editor of document.querySelectorAll(COMPOSER_EDITOR_SELECTOR)) {
      const container = findComposerContainer(editor);
      if (!container || seenContainers.has(container)) continue;
      seenContainers.add(container);

      const text = readComposerText(editor);
      const isReply = detectComposerIsReply(editor, container);
      const chips = evaluateComposerPreFlight({
        text,
        isReply,
        scheduledAt: now(),
        audienceHeatmap: heatmap,
        language: deps.getLanguage(),
      });
      renderBar(container, chips);
    }

    // 清理已失去编辑框的孤儿提示条
    for (const bar of document.querySelectorAll(`[${PREFLIGHT_BAR_ATTR}]`)) {
      const owned = [...seenContainers].some((c) => c.contains(bar));
      if (!owned) bar.remove();
    }
  }

  function scheduleScan(delay = CHECK_DEBOUNCE_MS): void {
    if (!active) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      scan();
    }, delay);
  }

  function refreshHeatmap(account: string | null): void {
    loadedAccount = account;
    unsubStudio?.();
    unsubStudio = null;
    void loadStudioData(account)
      .then((data) => {
        if (!active || loadedAccount !== account) return;
        heatmap = heatmapFromStudioData(data);
        scheduleScan(0);
      })
      .catch(() => undefined);
    try {
      unsubStudio = watchStudioData((data) => {
        if (!active || loadedAccount !== account) return;
        heatmap = heatmapFromStudioData(data);
        scheduleScan(0);
      }, account);
    } catch {
      unsubStudio = null;
    }
  }

  const onEditorEvent = (event: Event): void => {
    if (!active) return;
    const target = event.target;
    if (target instanceof Element && target.closest(`[${PREFLIGHT_BAR_ATTR}]`)) return;
    scheduleScan(CHECK_DEBOUNCE_MS);
  };

  function start(): void {
    if (active) return;
    active = true;
    ensurePreFlightStyles();
    refreshHeatmap(deps.getAccount());
    document.addEventListener('input', onEditorEvent, true);
    document.addEventListener('keyup', onEditorEvent, true);
    document.addEventListener('paste', onEditorEvent, true);
    document.addEventListener('focusin', onEditorEvent, true);
    observer = new MutationObserver(() => scheduleScan(CHECK_DEBOUNCE_MS));
    observer.observe(document.body, { childList: true, subtree: true });
    scan();
  }

  function stop(): void {
    if (!active) return;
    active = false;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    observer?.disconnect();
    observer = null;
    unsubStudio?.();
    unsubStudio = null;
    loadedAccount = undefined;
    document.removeEventListener('input', onEditorEvent, true);
    document.removeEventListener('keyup', onEditorEvent, true);
    document.removeEventListener('paste', onEditorEvent, true);
    document.removeEventListener('focusin', onEditorEvent, true);
    document.querySelectorAll(`[${PREFLIGHT_BAR_ATTR}]`).forEach((el) => el.remove());
    document.getElementById(PREFLIGHT_STYLE_ID)?.remove();
  }

  return { start, stop, scan, removeBarIn };
}
