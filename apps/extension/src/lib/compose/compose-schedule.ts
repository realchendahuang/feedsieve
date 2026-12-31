/**
 * 发帖框里的排期助手（内容脚本，ISOLATED world）。
 *
 * - 发帖框工具栏里 X 的日历图标旁加一个「排下一条」按钮（快捷键 Alt+N）：
 *   打开 X 自己的「安排表」并把五个下拉框填进下一个有空位的小时（分钟内随机），
 *   你只点 X 的「确认」。
 * - 「安排表」顶上加一排快捷时间：排下一条、+1 小时、+3 小时、明天此时、同上一条、±15 分钟；
 *   选的时间离已排期的帖子太近时提示。
 * - 面板「发帖 › 同步」：让 X 页面打开它自己的「预排期」列表（X 自己去拉数据，扩展只读）。
 * - 面板「草稿 › 排下一条」：发帖页会把时间先占好，这里只负责打开发帖框、贴正文、填时间；
 *   你在 X 里排好后（X 发出 CreateScheduledTweet），草稿和本机分配一起拿掉。
 *
 * 只改 X 自己的下拉框（写值 + 派发 change），不替你点「确认」「预排期」，也不调 X 的接口。
 */
import { CONTENT_TONE_TOKENS_CSS } from '../content/tone-tokens';
import { wrapMessageListener } from '../platform/extension-browser';
import type { UiLanguage } from '../platform/i18n';
import {
  DEFAULT_SCHEDULE_SETTINGS,
  isOccupied,
  nextFreeSlots,
  slotLabel,
  type ScheduleSettings,
} from './schedule-slots';
import {
  applyScheduledEvent,
  EMPTY_SCHEDULED_CACHE,
  getAssignments,
  getLastPick,
  getScheduledCache,
  getScheduleSettings,
  removeAssignmentsForPosts,
  removeAssignmentsMatching,
  removeDraftsMatching,
  setLastPick,
  subscribeAssignments,
  subscribeScheduledCache,
  subscribeScheduleSettings,
  upcomingTimes,
  type ScheduleAssignment,
  type ScheduledCache,
} from './schedule-store';
import { asScheduledEvent } from './scheduled-parse';

export const OPEN_SCHEDULED_MESSAGE = 'feedsieve:open-scheduled';
export const SCHEDULED_BRIDGE_EVENT = 'feedsieve:scheduled';
export const SCHEDULED_LIST_PATH = '/compose/post/unsent/scheduled';

const BAR_ATTR = 'data-fs-sched-bar';
const STYLE_ID = 'feedsieve-compose-styles';
const CONFIRM_SELECTOR = '[data-testid="scheduledConfirmationPrimaryAction"]';
const SCHEDULE_OPTION_SELECTOR = [
  '[data-testid="scheduleOption"]',
  'button[aria-label="Schedule post" i]',
  'button[aria-label="Schedule" i]',
  'button[aria-label="预排期帖子"]',
  'button[aria-label="预约发布"]',
  'button[aria-label="预约发布帖子"]',
  'button[aria-label="定时发布"]',
  'button[aria-label="定时发布帖子"]',
  'button[aria-label="定時發佈貼文"]',
  'button[aria-label="排程帖子"]',
  'button[aria-label="排程貼文"]',
  'button[aria-label="預約發佈"]',
  'button[aria-label="予約設定"]',
  'button[aria-label="ポストを予約"]',
  'button[aria-label="게시물 예약"]',
  'button[aria-label="예약하기"]',
  'button[aria-label="Programar publicación" i]',
  'button[aria-label="Programmer un post" i]',
  'button[aria-label="Beitrag planen" i]',
  'button[aria-label="Programar post" i]',
].join(', ');
const CONFIRM_LABELS = new Set([
  '确认',
  'Confirm',
  '更新',
  'Update',
  'Schedule',
  '预排期',
  '排期',
  '排程',
  '予約設定',
  '예약',
]);
const POPOVER_TIME_INPUT_SELECTOR = [
  'input[aria-label="Enter a time" i]',
  '[aria-label="Enter a time" i] input',
  'input[type="time"]',
  'input[aria-label*="时间"]',
  'input[aria-label*="時間"]',
  'input[aria-label*="Enter time" i]',
  'input[aria-label*="Select time" i]',
].join(', ');
const POPOVER_BOUNDARY_SELECTOR =
  'main, aside, nav, [data-testid="primaryColumn"], [data-testid="sidebarColumn"]';
const COMPOSER_EDITOR_SELECTOR =
  '[data-testid^="tweetTextarea_"], textarea[aria-multiline="true"], [role="textbox"][contenteditable="true"]';
const NON_NAV_BUTTON_RE =
  /^(?:确认|confirm|更新|update|schedule|预排期|排期|排程|post|reply|publish|clear|cancel|取消|清除|发布|发帖|回复|予約設定|예약)$/i;
const PREV_MONTH_RE = /prev|previous|上个?月|上一月|前月|이전|anterior|précédent|zurück/i;
const NEXT_MONTH_RE = /next|下个?月|下一月|次月|다음|siguiente|suivant|weiter/i;
const MAX_MONTH_STEPS = 24;
const PENDING_FILL_TTL_MS = 5_000;

function hasScheduleControls(root: Element): boolean {
  return Boolean(findScheduleFields(root) ?? findSchedulePopover(root));
}

function findScheduleDialog(): Element | null {
  const legacy = document.querySelector(CONFIRM_SELECTOR)?.closest('[role="dialog"]');
  if (legacy) return legacy;
  for (const dialog of document.querySelectorAll('[role="dialog"]')) {
    if (findScheduleFields(dialog)) return dialog;
  }
  return findSchedulePopover()?.root ?? null;
}

function findScheduleContainerFor(el: Element): Element | null {
  const dialog = el.closest('[role="dialog"]');
  if (dialog && hasScheduleControls(dialog)) return dialog;
  const active = findScheduleDialog();
  return active && active.contains(el) ? active : null;
}

function findConfirmHit(target: Element | null): Element | null {
  if (!target) return null;
  const legacy = target.closest(CONFIRM_SELECTOR);
  if (legacy) return legacy;
  const button = target.closest('button, [role="button"]');
  if (!button || button.closest(`[${BAR_ATTR}]`)) return null;
  if (!CONFIRM_LABELS.has((button.textContent ?? '').trim())) return null;
  return findScheduleContainerFor(button) ? button : null;
}
const MINUTE_MS = 60_000;
/** 本页刚确认过、还没出现在已排期列表里的时间，记这么久 */
const SESSION_USED_TTL_MS = 30 * MINUTE_MS;

const COPY = {
  zh: {
    next: '排下一条',
    nextTitle: (label: string) => `排下一条：${label}（Alt+N）`,
    noSlot: '节奏里没有空位',
    plus1: '+1 小时',
    plus3: '+3 小时',
    tomorrow: '明天此时',
    same: '同上一条',
    minus15: '−15 分',
    plus15: '+15 分',
    conflict: (minutes: number) => `离已排期的一条只差 ${minutes} 分钟`,
    past: '这个时间已经过了',
    fillFailed: '没填上，请手动选择',
  },
  en: {
    next: 'Schedule next',
    nextTitle: (label: string) => `Schedule next: ${label} (Alt+N)`,
    noSlot: 'No open slot in your cadence',
    plus1: '+1h',
    plus3: '+3h',
    tomorrow: 'Tomorrow',
    same: 'Same as last',
    minus15: '−15m',
    plus15: '+15m',
    conflict: (minutes: number) => `Only ${minutes} min from another scheduled post`,
    past: 'This time has passed',
    fillFailed: 'Could not fill in, please pick manually',
  },
} as const;

// ---------- X「安排表」里的下拉框 ----------

export interface ScheduleFields {
  month: HTMLSelectElement;
  day: HTMLSelectElement;
  year: HTMLSelectElement;
  hour: HTMLSelectElement;
  minute: HTMLSelectElement;
  /** 12 小时制界面的上午 / 下午 */
  meridiem: HTMLSelectElement | null;
}

function labelOf(select: HTMLSelectElement): string {
  const ids = (select.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
  const text = ids
    .map((id) => select.ownerDocument.getElementById(id)?.textContent ?? '')
    .join(' ');
  return (text || select.getAttribute('aria-label') || '').trim();
}

function numericValues(select: HTMLSelectElement): number[] {
  return [...select.options]
    .map((option) => option.value)
    .filter((value) => /^\d+$/.test(value))
    .map(Number);
}

/**
 * 找出「安排表」里的五个（12 小时制是六个）下拉框。
 * 先按标签文字（月 / 日 / 年 / 时 / 分，Month / Day …），认不出再按选项特征和顺序。
 */
export function findScheduleFields(root: ParentNode): ScheduleFields | null {
  const selects = [...root.querySelectorAll('select')];
  if (selects.length < 5) return null;
  const byLabel: Partial<Record<keyof ScheduleFields, HTMLSelectElement>> = {};
  const patterns: Array<[keyof ScheduleFields, RegExp]> = [
    ['month', /^(月|month)/i],
    ['day', /^(日|day)/i],
    ['year', /^(年|year)/i],
    ['hour', /^(时|小时|時|hour)/i],
    ['minute', /^(分|minute)/i],
    ['meridiem', /^(上午|下午|午前|午後|am|pm|am\/pm)/i],
  ];
  for (const select of selects) {
    const label = labelOf(select);
    const hit = patterns.find(([, re]) => re.test(label));
    if (hit && !byLabel[hit[0]]) byLabel[hit[0]] = select;
  }
  const rest = selects.filter((s) => !Object.values(byLabel).includes(s));
  const take = (test: (s: HTMLSelectElement) => boolean): HTMLSelectElement | undefined => {
    const index = rest.findIndex(test);
    return index >= 0 ? rest.splice(index, 1)[0] : undefined;
  };
  const year =
    byLabel.year ??
    take((s) => numericValues(s).every((v) => v >= 2000) && numericValues(s).length > 0);
  const minute = byLabel.minute ?? take((s) => numericValues(s).length === 60);
  const meridiem =
    byLabel.meridiem ?? take((s) => numericValues(s).length === 0 && s.options.length <= 3) ?? null;
  // 剩下的按出现顺序：月、日、时（X 的布局是日期一行、时间一行）
  const month = byLabel.month ?? take((s) => Math.max(...numericValues(s)) === 12);
  const day = byLabel.day ?? take((s) => Math.max(...numericValues(s)) >= 28);
  const hour = byLabel.hour ?? take(() => true);
  if (!month || !day || !year || !hour || !minute) return null;
  return { month, day, year, hour, minute, meridiem };
}

function isTwelveHour(fields: ScheduleFields): boolean {
  return fields.meridiem !== null && Math.max(...numericValues(fields.hour)) <= 12;
}

const selectInt = (s: HTMLSelectElement): number | null =>
  /^\d+$/.test(s.value) ? Number(s.value) : null;

/** 下拉框当前选中的时间（本地时区），没选全返回 null。 */
export function readScheduleFields(fields: ScheduleFields): number | null {
  const [y, mo, d, h, mi] = [
    selectInt(fields.year),
    selectInt(fields.month),
    selectInt(fields.day),
    selectInt(fields.hour),
    selectInt(fields.minute),
  ];
  if (y === null || mo === null || d === null || h === null || mi === null) return null;
  let hour = h;
  if (isTwelveHour(fields)) {
    const meridiem = fields.meridiem!;
    const option = [...meridiem.options].find((o) => o.value === meridiem.value);
    const text = `${option?.textContent ?? ''} ${meridiem.value}`;
    const pm = /p\.?m|下午|午後/i.test(text);
    hour = (h % 12) + (pm ? 12 : 0);
  }
  return new Date(y, mo - 1, d, hour, mi).getTime();
}

const nativeSelectDescriptor = Object.getOwnPropertyDescriptor(
  HTMLSelectElement.prototype,
  'value',
);
const nativeInputDescriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');

/** 写值并派发 change：X 是 React 受控组件，直接改 value 它不知道，要走原生 setter 再发事件。 */
function setSelect(select: HTMLSelectElement, value: string): boolean {
  if (![...select.options].some((option) => option.value === value)) return false;
  if (select.value === value) return true;
  if (nativeSelectDescriptor?.set) nativeSelectDescriptor.set.call(select, value);
  else select.value = value;
  select.dispatchEvent(new Event('input', { bubbles: true }));
  select.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

function setTextInput(input: HTMLInputElement, value: string): void {
  if (nativeInputDescriptor?.set) nativeInputDescriptor.set.call(input, value);
  else input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

// ---------- 2026-12 x-web Base UI Popover 排期选择器 ----------

export interface SchedulePopover {
  root: Element;
  grid: Element;
  timeInput: HTMLInputElement;
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const MONTH_PATTERN =
  'January|February|March|April|May|June|July|August|September|October|November|December|Sept|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec';
const EN_MONTH_YEAR_RE = new RegExp(`\\b(${MONTH_PATTERN})\\.?\\s+(\\d{4})\\b`, 'i');
const EN_MDY_RE = new RegExp(
  `\\b(${MONTH_PATTERN})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`,
  'i',
);
const EN_DMY_RE = new RegExp(
  `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_PATTERN})\\.?,?\\s+(\\d{4})\\b`,
  'i',
);
const CJK_MONTH_YEAR_RE = /(\d{4})\s*[年년]\s*(\d{1,2})\s*[月월]/;
const CJK_YMD_RE = /(\d{4})\s*[年년]\s*(\d{1,2})\s*[月월]\s*(\d{1,2})\s*[日일]?/;
const ISO_YMD_RE = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/;
const ISO_YM_RE = /\b(\d{4})[-/](\d{1,2})\b/;

function isPopoverBoundary(node: Element): boolean {
  if (node === document.body || node === document.documentElement) return true;
  if (node.matches(POPOVER_BOUNDARY_SELECTOR)) return true;
  if (node.querySelector('article')) return true;
  if (node.querySelector(COMPOSER_EDITOR_SELECTOR)) return true;
  return false;
}

function hasConfirmButton(root: Element): boolean {
  for (const button of root.querySelectorAll('button, [role="button"]')) {
    if (button.closest(`[${BAR_ATTR}]`)) continue;
    if (CONFIRM_LABELS.has((button.textContent ?? '').trim())) return true;
  }
  return false;
}

function commonGridContainer(root: Element): Element {
  const explicit = root.querySelector('[role="grid"]');
  if (explicit) return explicit;
  const cells = root.querySelectorAll('[role="gridcell"]');
  const first = cells[0];
  const last = cells[cells.length - 1];
  if (!first || !last) return root;
  let node: Element | null = first.parentElement;
  while (node && node !== root && !node.contains(last)) node = node.parentElement;
  return node ?? root;
}

/**
 * 识别 2026-12 x-web 的 Base UI Popover SchedulePicker：
 * 内含 `[role="gridcell"]` 日历网格与 `aria-label="Enter a time"`（或多语言时间输入），
 * 且不依赖 `[role="dialog"]` 或原生 `<select>`。
 */
export function findSchedulePopover(scope: ParentNode = document): SchedulePopover | null {
  if (scope instanceof Element && scope !== document.body && scope !== document.documentElement) {
    const timeInput = scope.querySelector<HTMLInputElement>(POPOVER_TIME_INPUT_SELECTOR);
    if (!timeInput || !scope.querySelector('[role="gridcell"]')) return null;
    return { root: scope, grid: commonGridContainer(scope), timeInput };
  }
  for (const timeInput of scope.querySelectorAll<HTMLInputElement>(POPOVER_TIME_INPUT_SELECTOR)) {
    let inner: Element | null = null;
    for (let node = timeInput.parentElement; node; node = node.parentElement) {
      if (isPopoverBoundary(node)) break;
      if (node.querySelector('[role="gridcell"]')) {
        inner = node;
        break;
      }
    }
    if (!inner) continue;
    let root = inner;
    let cursor = inner.parentElement;
    for (let depth = 0; depth < 2 && cursor; depth += 1, cursor = cursor.parentElement) {
      if (isPopoverBoundary(cursor)) break;
      const isPopupShell =
        cursor.getAttribute('role') === 'dialog' ||
        cursor.hasAttribute('data-side') ||
        cursor.hasAttribute('data-open') ||
        cursor.hasAttribute('data-base-ui-focusable') ||
        (cursor.getAttribute('data-slot') ?? '').includes('popover');
      if (isPopupShell || (!hasConfirmButton(root) && hasConfirmButton(cursor))) {
        root = cursor;
      }
    }
    return { root, grid: commonGridContainer(root), timeInput };
  }
  return null;
}

interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

function validCalendarDate(year: number, month: number, day: number): CalendarDate | null {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(year, month - 1, day);
  if (check.getFullYear() !== year || check.getMonth() + 1 !== month || check.getDate() !== day) {
    return null;
  }
  return { year, month, day };
}

function parseFullDateText(text: string): CalendarDate | null {
  const iso = ISO_YMD_RE.exec(text);
  if (iso) return validCalendarDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const cjk = CJK_YMD_RE.exec(text);
  if (cjk) return validCalendarDate(Number(cjk[1]), Number(cjk[2]), Number(cjk[3]));
  const mdy = EN_MDY_RE.exec(text);
  if (mdy) {
    const month = MONTH_NAMES[mdy[1]!.toLowerCase()];
    if (month) return validCalendarDate(Number(mdy[3]), month, Number(mdy[2]));
  }
  const dmy = EN_DMY_RE.exec(text);
  if (dmy) {
    const month = MONTH_NAMES[dmy[2]!.toLowerCase()];
    if (month) return validCalendarDate(Number(dmy[3]), month, Number(dmy[1]));
  }
  return null;
}

function parseMonthYearText(text: string): { year: number; month: number } | null {
  const cjk = CJK_MONTH_YEAR_RE.exec(text);
  if (cjk) {
    const year = Number(cjk[1]);
    const month = Number(cjk[2]);
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12) return { year, month };
  }
  const en = EN_MONTH_YEAR_RE.exec(text);
  if (en) {
    const month = MONTH_NAMES[en[1]!.toLowerCase()];
    const year = Number(en[2]);
    if (month && year >= 2000 && year <= 2100) return { year, month };
  }
  const iso = ISO_YM_RE.exec(text);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12) return { year, month };
  }
  return null;
}

function readCalendarMonth(root: Element): { year: number; month: number } | null {
  const gridLabel = root.querySelector('[role="grid"]')?.getAttribute('aria-label') ?? '';
  const fromGrid = parseMonthYearText(gridLabel);
  if (fromGrid) return fromGrid;
  for (const el of root.querySelectorAll(
    '[role="heading"], [aria-live], caption, h1, h2, h3, h4, button, span, div, p',
  )) {
    if (el.closest(`[${BAR_ATTR}]`) || el.closest('[role="gridcell"]')) continue;
    // 只读叶子或浅层标题，避免把整块日期网格拼在一起误匹配
    if (el.querySelector('[role="gridcell"]')) continue;
    const aria = (el.getAttribute('aria-label') ?? '').trim();
    if (aria && aria.length <= 40) {
      const parsedAria = parseMonthYearText(aria);
      if (parsedAria) return parsedAria;
    }
    const text = (el.textContent ?? '').trim();
    if (!text || text.length > 40) continue;
    const parsed = parseMonthYearText(text);
    if (parsed) return parsed;
  }
  return null;
}

function isCellDisabledOrOutside(cell: Element): boolean {
  const btn = cell.querySelector('button');
  for (const el of btn ? [cell, btn] : [cell]) {
    if (el.getAttribute('aria-disabled') === 'true') return true;
    if (el instanceof HTMLButtonElement && el.disabled) return true;
    if (el.hasAttribute('disabled')) return true;
    const outside =
      el.getAttribute('data-outside-month') ?? el.getAttribute('data-outside') ?? null;
    if (outside !== null && outside !== 'false') return true;
    const disabledAttr = el.getAttribute('data-disabled');
    if (disabledAttr !== null && disabledAttr !== 'false') return true;
  }
  return false;
}

function isCellSelected(cell: Element): boolean {
  const btn = cell.querySelector('button');
  for (const el of btn ? [cell, btn] : [cell]) {
    if (el.getAttribute('aria-selected') === 'true') return true;
    if (el.getAttribute('aria-pressed') === 'true') return true;
    const ds = el.getAttribute('data-selected');
    if (ds !== null && ds !== 'false') return true;
    const state = el.getAttribute('data-state');
    if (state === 'selected' || state === 'checked') return true;
  }
  return false;
}

function parseCellDate(
  cell: Element,
  displayedMonth: { year: number; month: number } | null,
): CalendarDate | null {
  const btn = cell.querySelector('button');
  for (const el of btn ? [cell, btn] : [cell]) {
    for (const attr of ['data-date', 'data-value', 'data-day', 'aria-label', 'title']) {
      const raw = el.getAttribute(attr);
      if (!raw) continue;
      const parsed = parseFullDateText(raw);
      if (parsed) return parsed;
    }
  }
  if (!displayedMonth) return null;
  const text = (btn?.textContent ?? cell.textContent ?? '').trim();
  if (!/^\d{1,2}$/.test(text)) return null;
  return validCalendarDate(displayedMonth.year, displayedMonth.month, Number(text));
}

function parseTimeString(raw: string): { hour: number; minute: number } | null {
  const text = raw.trim();
  if (!text) return null;
  const match = /(\d{1,2}):(\d{2})(?::\d{2})?/.exec(text);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return null;
  }
  const isPm = /\bp\.?m\.?\b|下午|午後/i.test(text);
  const isAm = /\ba\.?m\.?\b|上午|午前/i.test(text);
  if (isPm || isAm) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (isPm ? 12 : 0);
  } else if (hour < 0 || hour > 23) {
    return null;
  }
  return { hour, minute };
}

function formatTimeCandidates(input: HTMLInputElement, hour: number, minute: number): string[] {
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const fmt24 = `${hh}:${mm}`;
  if (input.type === 'time') return [fmt24];
  const hour12 = hour % 12 || 12;
  const pm = hour >= 12;
  const fmt12En = `${hour12}:${mm} ${pm ? 'PM' : 'AM'}`;
  const sample = `${input.value} ${input.placeholder}`.trim();
  if (/上午|下午|午前|午後/.test(sample)) {
    const period = /午前|午後/.test(sample) ? (pm ? '午後' : '午前') : pm ? '下午' : '上午';
    const cjk = /^\s*(?:上午|下午|午前|午後)/.test(sample)
      ? `${period} ${hour12}:${mm}`
      : `${hour12}:${mm} ${period}`;
    return [cjk, fmt24, fmt12En];
  }
  if (/\b[ap]\.?m\.?\b/i.test(sample)) return [fmt12En, fmt24];
  return [fmt24, fmt12En];
}

function popoverGridCells(popover: SchedulePopover): Element[] {
  const grids = [...popover.root.querySelectorAll('[role="grid"]')];
  if (grids.length > 1) {
    // 2026-12-31 x-web 翻月过渡动画期间会同时存在旧月与新月两个 [role="grid"]，
    // 优先扫描最后挂载的新网格，避免被即将退场的旧月 disabled 跨月格截胡。
    return grids.toReversed().flatMap((g) => [...g.querySelectorAll('[role="gridcell"]')]);
  }
  return [...popover.grid.querySelectorAll('[role="gridcell"]')];
}

/** 读出新版 Popover 当前选中的日期与时间（本地时区），读不全返回 null。 */
export function readSchedulePopover(popover: SchedulePopover): number | null {
  const time = parseTimeString(popover.timeInput.value);
  if (!time) return null;
  const displayedMonth = readCalendarMonth(popover.root);
  const cells = popoverGridCells(popover);
  const selected =
    cells.find((c) => isCellSelected(c) && !isCellDisabledOrOutside(c)) ??
    cells.find(isCellSelected);
  if (!selected) return null;
  const date = parseCellDate(selected, displayedMonth);
  if (!date) return null;
  return new Date(date.year, date.month - 1, date.day, time.hour, time.minute).getTime();
}

function findTargetDayCell(popover: SchedulePopover, target: CalendarDate): Element | null {
  const displayedMonth = readCalendarMonth(popover.root);
  const cells = popoverGridCells(popover);
  // 先精确匹配自带完整日期属性 / aria-label 的单元格（跳过 disabled/跨月格）
  for (const cell of cells) {
    if (isCellDisabledOrOutside(cell)) continue;
    const btn = cell.querySelector('button');
    let full: CalendarDate | null = null;
    for (const el of btn ? [cell, btn] : [cell]) {
      for (const attr of ['data-date', 'data-value', 'data-day', 'aria-label', 'title']) {
        const raw = el.getAttribute(attr);
        if (!raw) continue;
        full = parseFullDateText(raw);
        if (full) break;
      }
      if (full) break;
    }
    if (
      full &&
      full.year === target.year &&
      full.month === target.month &&
      full.day === target.day
    ) {
      return cell;
    }
  }
  // 再按「当前显示的年月 + 纯数字日期」匹配，排除当月首尾之外的跨月残余格
  if (
    !displayedMonth ||
    displayedMonth.year !== target.year ||
    displayedMonth.month !== target.month
  ) {
    return null;
  }
  const grids = [...popover.root.querySelectorAll('[role="grid"]')];
  const activeGrid = grids.length > 1 ? grids[grids.length - 1]! : popover.grid;
  const activeCells = [...activeGrid.querySelectorAll('[role="gridcell"]')];
  const dayNumbers = activeCells.map((cell) => {
    const text = (cell.querySelector('button')?.textContent ?? cell.textContent ?? '').trim();
    return /^\d{1,2}$/.test(text) ? Number(text) : null;
  });
  const monthStart = dayNumbers.indexOf(1);
  const monthEnd =
    monthStart >= 0
      ? (() => {
          const nextOne = dayNumbers.indexOf(1, monthStart + 20);
          return nextOne >= 0 ? nextOne : activeCells.length;
        })()
      : activeCells.length;
  for (let i = Math.max(0, monthStart); i < monthEnd; i += 1) {
    const cell = activeCells[i]!;
    if (isCellDisabledOrOutside(cell)) continue;
    if (dayNumbers[i] === target.day) return cell;
  }
  return null;
}

function findMonthNavButton(root: Element, direction: 'prev' | 'next'): HTMLButtonElement | null {
  const pattern = direction === 'prev' ? PREV_MONTH_RE : NEXT_MONTH_RE;
  for (const button of root.querySelectorAll<HTMLButtonElement>('button')) {
    if (button.closest(`[${BAR_ATTR}]`) || button.closest('[role="gridcell"]')) continue;
    const text = (button.textContent ?? '').trim();
    if (text && NON_NAV_BUTTON_RE.test(text)) continue;
    const label = `${button.getAttribute('aria-label') ?? ''} ${button.getAttribute('title') ?? ''}`;
    if (pattern.test(label)) return button;
  }
  // 兜底：无多语言 aria-label 时，只在月份标题同一行里认恰好两个纯图标翻页按钮
  for (const el of root.querySelectorAll('[role="heading"], [aria-live], span, div')) {
    if (el.closest(`[${BAR_ATTR}]`) || el.querySelector('[role="gridcell"]')) continue;
    if (!parseMonthYearText((el.textContent ?? '').trim())) continue;
    const header = el.parentElement;
    if (!header || header === root || header.querySelector('[role="gridcell"]')) continue;
    const navButtons = [...header.querySelectorAll<HTMLButtonElement>('button')].filter((btn) => {
      if (btn.closest(`[${BAR_ATTR}]`)) return false;
      const text = (btn.textContent ?? '').trim();
      return text === '' || /^[<>‹›←→]$/.test(text);
    });
    if (navButtons.length === 2) return direction === 'prev' ? navButtons[0]! : navButtons[1]!;
  }
  return null;
}

/**
 * 2026-12 x-web 的 Base UI / React Aria 日历格对孤立 `.click()` 无响应，需完整派发
 * pointerdown → mousedown → pointerup → mouseup → click 才会真正切换选中日期。
 */
function triggerCalendarCellSelect(target: HTMLElement): void {
  const pointerInit: MouseEventInit = { bubbles: true, cancelable: true, button: 0 };
  if (typeof PointerEvent === 'function') {
    target.dispatchEvent(new PointerEvent('pointerdown', pointerInit));
  }
  target.dispatchEvent(new MouseEvent('mousedown', pointerInit));
  if (typeof PointerEvent === 'function') {
    target.dispatchEvent(new PointerEvent('pointerup', pointerInit));
  }
  target.dispatchEvent(new MouseEvent('mouseup', pointerInit));
  target.click();
}

async function waitForCalendarTransition(
  root: Element,
  predicate: (popover: SchedulePopover) => boolean,
  maxWaitMs = 420,
): Promise<SchedulePopover | null> {
  const deadline = Date.now() + maxWaitMs;
  for (;;) {
    await tick();
    const current = findSchedulePopover(root);
    if (!current) return null;
    if (predicate(current)) return current;
    if (Date.now() >= deadline) return current;
  }
}

/**
 * 适配 2026-12 x-web Base UI Popover：选日历日期 + 填时间输入框，绝不点击 Schedule / Update / 发帖按钮；
 * 任何一步无法稳定完成则立即返回 false 交由用户手动选择（不死等）。
 */
async function fillSchedulePopover(root: Element, at: number): Promise<boolean> {
  const date = new Date(at);
  const target: CalendarDate = {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
  };
  let popover = findSchedulePopover(root);
  if (!popover) return false;

  // 1. 若目标日期不在当前月份视图，有限步翻月（遇到按钮失效或月份不变立即中止，绝不死循环）
  let dayCell = findTargetDayCell(popover, target);
  if (!dayCell) {
    let displayed = readCalendarMonth(popover.root);
    let steps = 0;
    while (displayed && steps < MAX_MONTH_STEPS) {
      const diff = (target.year - displayed.year) * 12 + (target.month - displayed.month);
      if (diff === 0) break;
      const nav = findMonthNavButton(popover.root, diff < 0 ? 'prev' : 'next');
      if (!nav || nav.disabled || nav.getAttribute('aria-disabled') === 'true') break;
      nav.click();
      steps += 1;
      const prevYear = displayed.year;
      const prevMonth = displayed.month;
      // 2026-12-31 x-web 翻月带 ~150ms 滑动动画，等待目标月或新网格完成切换且无双网格残留
      popover = await waitForCalendarTransition(root, (cur) => {
        const nextM = readCalendarMonth(cur.root);
        const monthMoved = nextM !== null && (nextM.year !== prevYear || nextM.month !== prevMonth);
        if (!monthMoved) return false;
        if (nextM.year === target.year && nextM.month === target.month) {
          return findTargetDayCell(cur, target) !== null;
        }
        return cur.root.querySelectorAll('[role="grid"]').length === 1;
      });
      if (!popover) return false;
      const nextDisplayed = readCalendarMonth(popover.root);
      if (
        !nextDisplayed ||
        (nextDisplayed.year === displayed.year && nextDisplayed.month === displayed.month)
      ) {
        break;
      }
      displayed = nextDisplayed;
    }
    dayCell = popover ? findTargetDayCell(popover, target) : null;
  }
  if (!dayCell) return false;

  if (!isCellSelected(dayCell)) {
    const clickable = dayCell.querySelector<HTMLElement>('button') ?? (dayCell as HTMLElement);
    triggerCalendarCellSelect(clickable);
    popover = await waitForCalendarTransition(
      root,
      (cur) => {
        const refreshed = findTargetDayCell(cur, target);
        return refreshed !== null && isCellSelected(refreshed);
      },
      240,
    );
    if (!popover) return false;
  }

  // 2. 填时间输入框
  popover = findSchedulePopover(root);
  if (!popover || popover.timeInput.disabled || popover.timeInput.readOnly) return false;
  const targetHour = date.getHours();
  const targetMinute = date.getMinutes();
  const candidates = formatTimeCandidates(popover.timeInput, targetHour, targetMinute);
  for (const candidate of candidates) {
    popover = findSchedulePopover(root);
    if (!popover) return false;
    popover.timeInput.focus();
    setTextInput(popover.timeInput, candidate);
    await tick();
    popover = findSchedulePopover(root);
    if (!popover) return false;
    const parsed = parseTimeString(popover.timeInput.value);
    if (parsed && parsed.hour === targetHour && parsed.minute === targetMinute) break;
  }

  // 3. 读回来核对：确保日期与时间都已真实落入控件
  popover = findSchedulePopover(root);
  const filled = popover ? readSchedulePopover(popover) : null;
  return filled !== null && Math.abs(filled - Math.floor(at / MINUTE_MS) * MINUTE_MS) < MINUTE_MS;
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 30));

/**
 * 把排期控件填成 at（分钟取整）：优先走旧版 5 个 `<select>`（按年→月→日→时→分），
 * 无 `<select>` 时自动适配 2026-12 x-web Base UI Popover（日历网格 + 时间输入框）。
 * 填完读回来核对；绝不点击确认 / Schedule / Update / 发帖按钮。
 */
export async function fillScheduleFields(root: ParentNode, at: number): Promise<boolean> {
  const first = findScheduleFields(root);
  if (!first) {
    return root instanceof Element ? fillSchedulePopover(root, at) : false;
  }
  const date = new Date(at);
  const steps: Array<[keyof ScheduleFields, string]> = [
    ['year', String(date.getFullYear())],
    ['month', String(date.getMonth() + 1)],
    ['day', String(date.getDate())],
  ];
  if (isTwelveHour(first)) {
    const hour12 = date.getHours() % 12 || 12;
    steps.push(['hour', String(hour12)]);
    const pm = date.getHours() >= 12;
    const option = [...first.meridiem!.options].find((o) =>
      pm
        ? /p\.?m|下午|午後/i.test(o.textContent ?? o.value)
        : /a\.?m|上午|午前/i.test(o.textContent ?? o.value),
    );
    if (option) steps.push(['meridiem', option.value]);
  } else {
    steps.push(['hour', String(date.getHours())]);
  }
  steps.push(['minute', String(date.getMinutes())]);
  for (const [field, value] of steps) {
    // 每一步重新找：X 重新渲染后元素可能换了
    const fields = findScheduleFields(root);
    const select = fields?.[field];
    if (!select || !setSelect(select, value)) return false;
    await tick();
  }
  const fields = findScheduleFields(root);
  const filled = fields ? readScheduleFields(fields) : null;
  return filled !== null && Math.abs(filled - Math.floor(at / MINUTE_MS) * MINUTE_MS) < MINUTE_MS;
}

// ---------- 快捷时间 ----------

/** 往后取整到 5 分钟 */
export function roundUp5(at: number): number {
  const step = 5 * MINUTE_MS;
  return Math.ceil(at / step) * step;
}

// ---------- 样式 ----------

function ensureComposeStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    ${CONTENT_TONE_TOKENS_CSS}
    [${BAR_ATTR}] {
      display: flex; flex-wrap: wrap; gap: 6px; align-items: center;
      padding: 4px 16px 12px;
      font: 13px/1.3 var(--fs-tone-sans);
    }
    [${BAR_ATTR}] button {
      height: 28px; padding: 0 11px; border-radius: 999px; corner-shape: round; cursor: pointer;
      border: 1px solid var(--fs-tone-border-strong);
      background: var(--fs-tone-surface);
      color: var(--fs-tone-ink);
      font: inherit; font-size: 12px; font-weight: 500; white-space: nowrap;
      transition: background-color var(--fs-tone-dur-control) var(--fs-tone-ease), border-color var(--fs-tone-dur-control) var(--fs-tone-ease);
    }
    [${BAR_ATTR}] button:hover:not([disabled]) {
      background: var(--fs-tone-hover);
      border-color: var(--fs-tone-border-hover);
    }
    [${BAR_ATTR}] button:focus-visible { outline: none; box-shadow: var(--fs-tone-focus); }
    [${BAR_ATTR}] button[disabled] { opacity: 0.45; cursor: default; }
    [${BAR_ATTR}] button.fs-primary {
      background: var(--fs-tone-primary);
      color: var(--fs-tone-on-primary);
      border-color: transparent;
      font-weight: 600;
    }
    [${BAR_ATTR}] button.fs-primary:hover:not([disabled]) {
      background: var(--fs-tone-primary-hover);
      border-color: transparent;
    }
    [${BAR_ATTR}] .fs-sched-warn { flex-basis: 100%; color: var(--fs-tone-warning-ink); font-size: 12px; min-height: 0; }
    [${BAR_ATTR}] .fs-sched-warn:empty { display: none; }
    @media (prefers-reduced-motion: reduce) {
      [${BAR_ATTR}] button { transition-duration: 0ms; }
    }
  `;
  (document.head ?? document.documentElement).append(style);
}

// ---------- 主体 ----------

export interface ComposeScheduleDeps {
  getLanguage: () => UiLanguage;
  /** 当前登录的 X 账号（小写 handle） */
  getAccount: () => string | null;
  now?: () => number;
}

function setWarn(bar: HTMLElement, text: string): void {
  const warn = bar.querySelector('.fs-sched-warn');
  if (warn) warn.textContent = text;
}

function dialogTime(dialog: Element): number | null {
  const fields = findScheduleFields(dialog);
  if (fields) return readScheduleFields(fields);
  const popover = findSchedulePopover(dialog);
  return popover ? readSchedulePopover(popover) : null;
}

function shiftDialogTime(dialog: Element, minutes: number): number | null {
  const current = dialogTime(dialog);
  return current === null ? null : current + minutes * MINUTE_MS;
}

function onScheduleMessage(
  message: unknown,
  sender?: { id?: string },
): Promise<unknown> | undefined {
  if (sender?.id && browser.runtime?.id && sender.id !== browser.runtime.id) {
    return undefined;
  }
  const msg = message as { type?: string } | null;
  if (msg?.type === OPEN_SCHEDULED_MESSAGE) {
    openScheduledList();
    return Promise.resolve({ ok: true });
  }
  return undefined;
}

export function createComposeSchedule(deps: ComposeScheduleDeps) {
  const now = deps.now ?? Date.now;
  let settings: ScheduleSettings = DEFAULT_SCHEDULE_SETTINGS;
  let cache: ScheduledCache = EMPTY_SCHEDULED_CACHE;
  let assignments: ScheduleAssignment[] = [];
  let lastPick: number | null = null;
  let sessionUsed: Array<{ at: number; recordedAt: number }> = [];
  let pendingFill: { at: number; record: boolean; expiresAt: number } | null = null;
  /** 同一个「下一条」在页面上保持稳定，别每次扫描都换一个随机分钟 */
  let preview: { at: number; computedAt: number } | null = null;
  /** 发帖框里刚占的时间；没点确认就关掉安排表时把它释放 */
  let pendingComposerAssignment: number | null = null;
  let observer: MutationObserver | null = null;
  let frame = 0;
  let conflictTimer: ReturnType<typeof setTimeout> | undefined;
  const watchedDialogs = new WeakSet<Element>();
  const cleanups: Array<() => void> = [];

  const copy = () => COPY[deps.getLanguage()];

  function occupied(): number[] {
    const t = now();
    sessionUsed = sessionUsed.filter((u) => t - u.recordedAt < SESSION_USED_TTL_MS);
    const account = deps.getAccount();
    const fromCache =
      !account || !cache.account || cache.account === account ? upcomingTimes(cache, t) : [];
    const fromAssignments = assignments.filter((a) => a.at > t).map((a) => a.at);
    return [...fromCache, ...fromAssignments, ...sessionUsed.map((u) => u.at)];
  }

  function invalidatePreview(): void {
    preview = null;
  }

  function nextSlot(): number | null {
    const t = now();
    if (preview && t - preview.computedAt < 30 * MINUTE_MS) return preview.at;
    const at = nextFreeSlots(settings, occupied(), t, 1)[0] ?? null;
    preview = at === null ? null : { at, computedAt: t };
    return at;
  }

  /** 关掉安排表却没确认：把刚才占的时间还回去。 */
  function releasePendingAssignment(): void {
    const at = pendingComposerAssignment;
    if (at === null) return;
    pendingComposerAssignment = null;
    sessionUsed = sessionUsed.filter((used) => Math.abs(used.at - at) >= MINUTE_MS);
    void removeAssignmentsMatching('', at)
      .then((list) => {
        assignments = list;
        invalidatePreview();
        refreshBars();
      })
      .catch(() => undefined);
  }

  function scheduleScan(): void {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      scan();
    });
  }

  function scan(): void {
    if (pendingFill && now() > pendingFill.expiresAt) pendingFill = null;
    const dialog = findScheduleDialog();
    if (!dialog) {
      releasePendingAssignment();
      return;
    }
    if (settings.composeHelper) ensureBar(dialog);
    else dialog.querySelector(`[${BAR_ATTR}]`)?.remove();
    if (!hasScheduleControls(dialog)) return;
    if (pendingFill !== null) {
      const pending = pendingFill;
      pendingFill = null;
      void fill(dialog, pending.at, pending.record);
    }
  }

  function refreshBars(): void {
    for (const bar of document.querySelectorAll(`[${BAR_ATTR}]`)) renderBar(bar as HTMLElement);
  }

  /** 打开 X 的「安排表」，等它出来后填当前节奏里的下一条。 */
  function openWithSlot(option?: HTMLElement | null): void {
    const target = option ?? document.querySelector<HTMLElement>(SCHEDULE_OPTION_SELECTOR);
    const dialog = findScheduleDialog();
    const at = nextSlot();
    if (dialog && hasScheduleControls(dialog)) {
      if (at !== null) void fill(dialog, at, true);
      return;
    }
    if (!target) return;
    pendingFill = at === null ? null : { at, record: true, expiresAt: now() + PENDING_FILL_TTL_MS };
    target.click();
  }

  async function fill(dialog: Element, at: number, record = false): Promise<void> {
    const ok = await fillScheduleFields(dialog, at);
    const bar = dialog.querySelector<HTMLElement>(`[${BAR_ATTR}]`);
    if (bar) {
      renderBar(bar, { skipConflictCheck: !ok });
      if (!ok) {
        clearTimeout(conflictTimer);
        conflictTimer = undefined;
        setWarn(bar, copy().fillFailed);
      }
    }
    if (ok) {
      // 发帖页传来的时间也先记在这里：用户关掉安排表没确认时一起释放
      pendingComposerAssignment = at;
      if (record) {
        sessionUsed.push({ at, recordedAt: now() });
        invalidatePreview();
        refreshBars();
      }
    }
  }

  function ensureBar(dialog: Element): void {
    if (dialog.querySelector(`[${BAR_ATTR}]`)) return;
    const fields = findScheduleFields(dialog);
    let barParent: Element | null = null;
    let beforeNode: Element | null = null;
    if (fields) {
      // 插在包住日期和时间两组下拉框的那一层前面（「将于 … 发布」那行下面）
      let block: Element | null = fields.month;
      while (block && !block.contains(fields.minute)) block = block.parentElement;
      if (!block || !block.parentElement || block === dialog) return;
      barParent = block.parentElement;
      beforeNode = block;
    } else {
      const popover = findSchedulePopover(dialog);
      if (!popover) return;
      let anchor: Element | null = popover.grid;
      while (anchor && anchor.parentElement && anchor.parentElement !== dialog) {
        anchor = anchor.parentElement;
      }
      barParent = dialog;
      beforeNode = anchor?.parentElement === dialog ? anchor : dialog.firstElementChild;
    }
    const bar = document.createElement('div');
    bar.setAttribute(BAR_ATTR, '');
    barParent.insertBefore(bar, beforeNode);
    renderBar(bar);
    if (!watchedDialogs.has(dialog)) {
      watchedDialogs.add(dialog);
      const recheck = (event: Event) => {
        if (event.target instanceof Element && event.target.closest(`[${BAR_ATTR}]`)) return;
        const current = dialog.querySelector<HTMLElement>(`[${BAR_ATTR}]`);
        if (current) checkConflict(dialog, current);
      };
      dialog.addEventListener('change', recheck);
      dialog.addEventListener('input', recheck);
      dialog.addEventListener('click', recheck);
    }
  }

  function renderBar(bar: HTMLElement, options?: { skipConflictCheck?: boolean }): void {
    const dialog = findScheduleContainerFor(bar);
    if (!dialog) return;
    const c = copy();
    const language = deps.getLanguage();
    const t = now();
    const slot = nextSlot();
    const items: Array<{
      key: string;
      label: string;
      at: () => number | null;
      primary?: boolean;
      disabled?: boolean;
    }> = [
      {
        key: 'next',
        label: slot === null ? c.noSlot : `${c.next} · ${slotLabel(slot, t, language)}`,
        at: () => nextSlot(),
        primary: true,
        disabled: slot === null,
      },
      { key: 'plus1', label: c.plus1, at: () => roundUp5(now() + 60 * MINUTE_MS) },
      { key: 'plus3', label: c.plus3, at: () => roundUp5(now() + 180 * MINUTE_MS) },
      { key: 'tomorrow', label: c.tomorrow, at: () => roundUp5(now() + 24 * 60 * MINUTE_MS) },
    ];
    if (lastPick !== null && lastPick > t) {
      items.push({
        key: 'same',
        label: `${c.same} · ${slotLabel(lastPick, t, language)}`,
        at: () => lastPick,
      });
    }
    items.push(
      { key: 'minus15', label: c.minus15, at: () => shiftDialogTime(dialog, -15) },
      { key: 'plus15', label: c.plus15, at: () => shiftDialogTime(dialog, 15) },
    );

    const signature = items
      .map((item) => `${item.key}:${item.label}:${item.disabled ? 1 : 0}`)
      .join('|');
    const existingWarn = bar.querySelector<HTMLElement>('.fs-sched-warn');
    if (bar.dataset.fsSchedSig === signature && existingWarn) {
      if (!options?.skipConflictCheck) checkConflict(dialog, bar);
      return;
    }

    const activeEl = document.activeElement;
    const focusedKey =
      activeEl instanceof HTMLButtonElement && bar.contains(activeEl)
        ? activeEl.dataset.fsSchedKey
        : undefined;

    const warn =
      existingWarn ??
      Object.assign(document.createElement('div'), {
        className: 'fs-sched-warn',
      });
    warn.setAttribute('role', 'status');
    warn.setAttribute('aria-live', 'polite');

    bar.dataset.fsSchedSig = signature;
    bar.replaceChildren(
      ...items.map((item) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.fsSchedKey = item.key;
        button.textContent = item.label;
        if (item.primary) button.className = 'fs-primary';
        if (item.disabled) button.disabled = true;
        button.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          const at = item.at();
          if (at !== null) void fill(dialog, at);
        });
        return button;
      }),
      warn,
    );

    if (focusedKey) {
      const sameBtn = bar.querySelector<HTMLButtonElement>(
        `button[data-fs-sched-key="${focusedKey}"]:not([disabled])`,
      );
      const fallbackBtn = sameBtn ?? bar.querySelector<HTMLButtonElement>('button:not([disabled])');
      fallbackBtn?.focus({ preventScroll: true });
    }
    if (!options?.skipConflictCheck) checkConflict(dialog, bar);
  }

  function checkConflict(dialog: Element, bar: HTMLElement): void {
    // X 重新渲染完再读；清掉旧 timer 避免覆盖更新的失败/冲突状态
    clearTimeout(conflictTimer);
    conflictTimer = setTimeout(() => {
      conflictTimer = undefined;
      const at = dialogTime(dialog);
      if (at === null) return setWarn(bar, '');
      if (at < now()) return setWarn(bar, copy().past);
      // 刚给这一条占的时间也会出现在 occupied 里，别把它自己算成冲突
      const taken = occupied().filter((time) => Math.abs(time - at) >= MINUTE_MS);
      const gap = Math.max(settings.minGapMinutes, 1);
      if (isOccupied(at, taken, gap)) {
        const nearest = Math.min(...taken.map((t) => Math.abs(t - at)));
        setWarn(bar, copy().conflict(Math.round(nearest / MINUTE_MS)));
      } else setWarn(bar, '');
    }, 60);
  }

  function onClick(event: MouseEvent): void {
    const confirm = findConfirmHit(event.target as Element | null);
    if (!confirm) return;
    const dialog = findScheduleContainerFor(confirm);
    const at = dialog ? dialogTime(dialog) : null;
    if (at === null || at <= now()) return;
    lastPick = at;
    const planned = pendingComposerAssignment;
    pendingComposerAssignment = null;
    if (planned !== null && Math.abs(planned - at) >= MINUTE_MS)
      sessionUsed = sessionUsed.filter((used) => Math.abs(used.at - planned) >= MINUTE_MS);
    sessionUsed.push({ at, recordedAt: now() });
    invalidatePreview();
    void setLastPick(at).catch(() => undefined);
  }

  function onKeydown(event: KeyboardEvent): void {
    if (!settings.composeHelper || !event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.code !== 'KeyN') return;
    const option = document.querySelector<HTMLElement>(SCHEDULE_OPTION_SELECTOR);
    const inDialog = findScheduleDialog();
    if (!option && !inDialog) return;
    event.preventDefault();
    event.stopPropagation();
    openWithSlot(option);
  }

  function onBridge(event: Event): void {
    const detail = (event as CustomEvent<unknown>).detail;
    if (typeof detail !== 'string' || detail.length > 1_000_000) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(detail);
    } catch {
      return;
    }
    const scheduled = asScheduledEvent(parsed);
    if (!scheduled) return;
    if (scheduled.kind === 'upsert') {
      // 已经进了列表：本页临时记的同一时间不用再记
      sessionUsed = sessionUsed.filter(
        (u) => Math.abs(u.at - scheduled.post.executeAt) >= MINUTE_MS,
      );
      void removeDraftsMatching(scheduled.post.text).catch(() => undefined);
      void removeAssignmentsMatching(scheduled.post.text, scheduled.post.executeAt)
        .then((list) => {
          assignments = list;
          invalidatePreview();
          refreshBars();
        })
        .catch(() => undefined);
    } else if (scheduled.kind === 'list') {
      void removeAssignmentsForPosts(scheduled.posts)
        .then((list) => {
          assignments = list;
          invalidatePreview();
          refreshBars();
        })
        .catch(() => undefined);
    }
    void applyScheduledEvent(scheduled, deps.getAccount(), now()).catch(() => undefined);
  }

  function start(): void {
    ensureComposeStyles();
    void getScheduleSettings().then((value) => {
      settings = value;
      scheduleScan();
    });
    void getScheduledCache().then((value) => {
      cache = value;
      invalidatePreview();
      refreshBars();
    });
    void getAssignments().then((value) => {
      assignments = value;
      invalidatePreview();
      refreshBars();
    });
    void getLastPick().then((value) => {
      lastPick = value;
    });
    cleanups.push(
      subscribeScheduleSettings((value) => {
        settings = value;
        invalidatePreview();
        scan();
        refreshBars();
      }),
      subscribeScheduledCache((value) => {
        cache = value;
        invalidatePreview();
        refreshBars();
      }),
      subscribeAssignments((value) => {
        assignments = value;
        invalidatePreview();
        refreshBars();
      }),
    );
    document.addEventListener(SCHEDULED_BRIDGE_EVENT, onBridge);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeydown, true);
    const wrappedScheduleMessage = wrapMessageListener(onScheduleMessage);
    browser.runtime.onMessage.addListener(wrappedScheduleMessage);
    cleanups.push(() => {
      document.removeEventListener(SCHEDULED_BRIDGE_EVENT, onBridge);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKeydown, true);
      browser.runtime.onMessage.removeListener(wrappedScheduleMessage);
    });
    observer = new MutationObserver(scheduleScan);
    observer.observe(document.body, { childList: true, subtree: true });
    scan();
  }

  function stop(): void {
    observer?.disconnect();
    observer = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    clearTimeout(conflictTimer);
    conflictTimer = undefined;
    cleanups.splice(0).forEach((fn) => {
      try {
        fn();
      } catch {
        // 上下文失效后扩展 API 会抛错，清理照常继续
      }
    });
    document.querySelectorAll(`[${BAR_ATTR}]`).forEach((el) => el.remove());
    document.getElementById(STYLE_ID)?.remove();
  }

  return { start, stop, nextSlot, openWithSlot };
}

/** 让 X 打开它自己的「草稿 › 预排期」：X 是单页应用，改地址后补一个 popstate 让它的路由接手。 */
function openScheduledList(): void {
  if (location.pathname === SCHEDULED_LIST_PATH) {
    history.replaceState(history.state, '', '/home');
    window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }
  history.pushState(history.state, '', SCHEDULED_LIST_PATH);
  window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
}
