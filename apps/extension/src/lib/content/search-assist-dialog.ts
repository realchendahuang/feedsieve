/**
 * 高级搜索表单弹窗（懒加载块：用户第一次点击搜索框旁按钮或右侧栏「+」时按需加载）。
 */
import type { UiLanguage } from '../platform/i18n';
import {
  buildAdvancedQuery,
  cleanHandle,
  googleSearchUrl,
  handleFromLocation,
  resolveChannelQuery,
  stripXOperators,
  xSearchUrl,
  type ChannelTimeRange,
  type DistanceUnit,
  type RepliesMode,
  type SearchContent,
  type SearchSort,
} from '../search/advanced';
import {
  CHANNEL_COLORS,
  MAX_CHANNEL_NAME_LENGTH,
  MAX_SAVED_CHANNELS,
  SAVED_SEARCH_TEMPLATES,
  createSavedSearchChannel,
  deleteSavedSearchChannel,
  moveSavedSearchChannel,
  normalizeChannelName,
  savedChannelQueryText,
  updateSavedSearchChannel,
  type ChannelColorId,
  type CreateChannelResult,
  type SavedSearchChannel,
  type SavedSearchQuery,
  type UpdateChannelResult,
} from '../settings/saved-searches';
import {
  DEFAULT_SEARCH_ASSIST_PREFS,
  getSearchAssistPrefs,
  setSearchAssistPrefs,
  type SearchAssistPrefs,
} from '../settings/search-assist';
import {
  SEARCH_ASSIST_BACKDROP_CLASS,
  SEARCH_ASSIST_SHARED_COPY,
  showSearchToast,
  type SearchDialogOpenOptions,
} from './search-assist-shared';

const SAVE_DEBOUNCE_MS = 600;
const DELETE_ARM_MS = 3_000;
const COPY_FEEDBACK_MS = 1_600;
const EXIT_ANIM_MS = 135;
const SEARCH_BACKDROP_EXIT_CLASS = 'fs-adv-backdrop-exiting';
const SEARCH_DIALOG_EXIT_CLASS = 'fs-adv-dialog-exiting';
const SVG_NS = 'http://www.w3.org/2000/svg';

function makeLinearIcon(paths: readonly string[], size = 14): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

const LANGS: ReadonlyArray<readonly [string, string]> = [
  ['', '不限'],
  ['zh', '中文'],
  ['en', '英文'],
  ['ja', '日语'],
  ['ko', '韩语'],
  ['es', '西班牙语'],
  ['fr', '法语'],
  ['de', '德语'],
  ['pt', '葡萄牙语'],
  ['ru', '俄语'],
  ['ar', '阿拉伯语'],
  ['hi', '印地语'],
];

const LANGS_EN: ReadonlyArray<readonly [string, string]> = [
  ['', 'Any'],
  ['zh', 'Chinese'],
  ['en', 'English'],
  ['ja', 'Japanese'],
  ['ko', 'Korean'],
  ['es', 'Spanish'],
  ['fr', 'French'],
  ['de', 'German'],
  ['pt', 'Portuguese'],
  ['ru', 'Russian'],
  ['ar', 'Arabic'],
  ['hi', 'Hindi'],
];

const COPY = {
  zh: {
    ...SEARCH_ASSIST_SHARED_COPY.zh,
    title: '高级搜索',
    sections: {
      words: {
        title: '搜索词',
        help: '全部词用空格分隔；精确短语会自动加引号；任意词生成 (a OR b)；排除词每个前面加 -；标签自动补 #。',
      },
      people: {
        title: '博主',
        help: '对应 from:、to: 和 @提到。来自博主就是只看这个人发的；在个人主页打开时会自动带入当前博主，留空表示不限。',
      },
      dates: {
        title: '时间',
        help: '最近 24 小时 / 7 天 / 30 天走 X 滚动时间窗（within_time:），每次点击频道实时生效；最近 1 年按本地日期前推（since:）；指定日期对应 since: 和 until:。',
      },
      engagement: {
        title: '互动',
        help: '对应 min_replies:、min_retweets:、min_faves:；填 0 或不填表示不限。',
      },
      filters: {
        title: '筛选',
        help: '对应 filter: 系列：图片、视频、原生视频、媒体、链接、引用；还能排除回复、排除转推、只看认证账号、只看我关注的人（filter:follows）。',
      },
      location: {
        title: '位置',
        help: '对应 near: 和 within:；地名带空格会自动加引号。',
      },
      more: {
        title: '更多',
        help: '没有做控件的运算符（如 list:、conversation_id:、url:）可以直接写在这里，原样拼进查询。',
      },
    },
    fields: {
      allWords: '包含全部词',
      exactPhrase: '精确短语',
      anyWords: '任意词',
      noneWords: '排除词',
      hashtags: '话题标签',
      language: '语言',
      from: '来自博主',
      to: '发给博主',
      mention: '提到博主',
      timeRange: '时间范围',
      since: '起始日期',
      until: '结束日期',
      minReplies: '最低回复',
      minRetweets: '最低转发',
      minLikes: '最低点赞',
      content: '内容类型',
      replies: '回复',
      excludeRetweets: '排除转推',
      verifiedOnly: '只看认证账号',
      followsOnly: '只看我关注的人',
      near: '地点',
      within: '距离',
      sort: '排序',
      raw: '自定义条件',
    },
    placeholders: {
      allWords: '空格分隔多个词',
      exactPhrase: '必须完整出现的一段话',
      anyWords: '任意一个即可，空格或逗号分隔',
      noneWords: '包含这些词的不要',
      hashtags: '#话题，多个用空格分隔',
      from: '不带 @，例如 realchendahuang',
      to: '发给谁，不带 @',
      mention: '提到谁，不带 @',
      near: '城市或地名',
      within: '数字',
      raw: '例如 list:12345 lang:zh',
      channelName: '频道名（最多 32 字）',
    },
    langs: LANGS,
    timeRanges: [
      ['any', '不限'],
      ['1d', '最近 24 小时'],
      ['7d', '最近 7 天'],
      ['30d', '最近 30 天'],
      ['1y', '最近 1 年'],
      ['custom', '指定日期'],
    ] as ReadonlyArray<readonly [ChannelTimeRange, string]>,
    content: {
      any: '不限',
      images: '图片',
      videos: '视频',
      native_video: '原生视频',
      media: '媒体（图/视频）',
      links: '含链接',
      quote: '引用帖',
    },
    replies: { any: '全部', exclude: '排除回复', only: '只看回复' },
    sort: { top: '最热', live: '最新' },
    units: { km: '公里', mi: '英里' },
    colorNames: {
      slate: '石墨',
      blue: '海蓝',
      emerald: '翠绿',
      amber: '琥珀',
      rose: '珊瑚',
      violet: '紫罗兰',
      cyan: '青碧',
      indigo: '靛青',
    } satisfies Record<ChannelColorId, string>,
    savedChannelsHeading: '常驻频道',
    templatesHeading: '暂无常驻频道 · 一键示范模板',
    emptyChannelsHeading: '暂无常驻频道',
    emptyNoPresets: '暂无常驻频道与预设模板',
    emptyCtaBuild: '自定义筛选',
    emptyCtaSave: '存为首个频道',
    importCurrent: '导入当前搜索',
    runChannel: (name: string) => `直接搜索「${name}」`,
    previewEmpty: '填写任意条件后实时预览 X 搜索式',
    copyQuery: '复制',
    copiedShort: '已复制',
    copiedQuery: '已复制搜索式',
    copyFailed: '复制失败',
    saveAsChannel: '存为频道',
    saveAsNew: '另存为',
    updateChannel: '更新频道',
    cancelEdit: '退出编辑',
    deleteChannel: '删除',
    confirmDelete: '确认删除？',
    moveLeft: '前移频道',
    moveRight: '后移频道',
    includeAutoFrom: (handle: string) => `仅限 @${handle}`,
    confirmSave: '确认保存',
    confirmUpdate: '确认更新',
    cancel: '取消',
    limitReachedTip: `最多保存 ${MAX_SAVED_CHANNELS} 个常驻频道`,
    toastSaved: '已存为常驻频道',
    toastUpdated: '已更新常驻频道',
    toastDeleted: '已删除常驻频道',
    toastSaveFailed: '保存失败，请重试',
    toastDeleteFailed: '删除失败，请重试',
    toastLimit: `最多保存 ${MAX_SAVED_CHANNELS} 个常驻频道`,
    reset: '重置',
    close: '关闭',
    google: '在 Google 搜',
    search: '在 X 搜',
  },
  en: {
    ...SEARCH_ASSIST_SHARED_COPY.en,
    title: 'Advanced search',
    sections: {
      words: {
        title: 'Keywords',
        help: 'All words are separated by spaces; an exact phrase is quoted; any-of becomes (a OR b); each excluded word gets a leading -; hashtags get a #.',
      },
      people: {
        title: 'People',
        help: 'Maps to from:, to: and an @mention. "From" limits results to that author; on a profile page it is filled with that handle automatically, and leaving it empty means anyone.',
      },
      dates: {
        title: 'Dates',
        help: 'Last 24h / 7d / 30d use X rolling within_time: windows so saved channels stay fresh; Last 1 year computes local since:; Custom dates map to since: and until:.',
      },
      engagement: {
        title: 'Engagement',
        help: 'Maps to min_replies:, min_retweets: and min_faves:. Empty or 0 means no minimum.',
      },
      filters: {
        title: 'Filters',
        help: 'Maps to the filter: family: images, videos, native video, media, links, quotes; also exclude replies, exclude reposts, verified-only and people you follow (filter:follows).',
      },
      location: {
        title: 'Location',
        help: 'Maps to near: and within:. Place names with spaces are quoted automatically.',
      },
      more: {
        title: 'More',
        help: 'Operators without a dedicated field (list:, conversation_id:, url:) go here and are appended as written.',
      },
    },
    fields: {
      allWords: 'All of these words',
      exactPhrase: 'Exact phrase',
      anyWords: 'Any of these words',
      noneWords: 'None of these words',
      hashtags: 'Hashtags',
      language: 'Language',
      from: 'From these accounts',
      to: 'To these accounts',
      mention: 'Mentioning these accounts',
      timeRange: 'Time window',
      since: 'Since',
      until: 'Until',
      minReplies: 'Minimum replies',
      minRetweets: 'Minimum reposts',
      minLikes: 'Minimum likes',
      content: 'Content type',
      replies: 'Replies',
      excludeRetweets: 'Exclude reposts',
      verifiedOnly: 'Verified accounts only',
      followsOnly: 'People you follow only',
      near: 'Near',
      within: 'Within',
      sort: 'Sort',
      raw: 'Custom operators',
    },
    placeholders: {
      allWords: 'Separate words with spaces',
      exactPhrase: 'A phrase that must appear exactly',
      anyWords: 'Any one is enough; spaces or commas',
      noneWords: 'Exclude posts containing these',
      hashtags: '#tags, separated by spaces',
      from: 'No @, e.g. realchendahuang',
      to: 'Recipient, no @',
      mention: 'Mentioned account, no @',
      near: 'City or place',
      within: 'Number',
      raw: 'e.g. list:12345 lang:zh',
      channelName: 'Channel name (up to 32 chars)',
    },
    langs: LANGS_EN,
    timeRanges: [
      ['any', 'Any time'],
      ['1d', 'Last 24 hours'],
      ['7d', 'Last 7 days'],
      ['30d', 'Last 30 days'],
      ['1y', 'Last 1 year'],
      ['custom', 'Custom dates'],
    ] as ReadonlyArray<readonly [ChannelTimeRange, string]>,
    content: {
      any: 'Any',
      images: 'Images',
      videos: 'Videos',
      native_video: 'Native video',
      media: 'Media (images/videos)',
      links: 'With links',
      quote: 'Quote posts',
    },
    replies: { any: 'All', exclude: 'Exclude replies', only: 'Replies only' },
    sort: { top: 'Top', live: 'Latest' },
    units: { km: 'km', mi: 'mi' },
    colorNames: {
      slate: 'Slate',
      blue: 'Blue',
      emerald: 'Emerald',
      amber: 'Amber',
      rose: 'Rose',
      violet: 'Violet',
      cyan: 'Cyan',
      indigo: 'Indigo',
    } satisfies Record<ChannelColorId, string>,
    savedChannelsHeading: 'Saved channels',
    templatesHeading: 'No saved channels · Starter templates',
    emptyChannelsHeading: 'No saved channels',
    emptyNoPresets: 'No saved channels or presets yet',
    emptyCtaBuild: 'Start building',
    emptyCtaSave: 'Save first channel',
    importCurrent: 'Import current search',
    runChannel: (name: string) => `Run "${name}"`,
    previewEmpty: 'Fill in any field to preview the X search query',
    copyQuery: 'Copy',
    copiedShort: 'Copied',
    copiedQuery: 'Query copied',
    copyFailed: 'Copy failed',
    saveAsChannel: 'Save channel',
    saveAsNew: 'Save as new',
    updateChannel: 'Update',
    cancelEdit: 'Exit edit',
    deleteChannel: 'Delete',
    confirmDelete: 'Confirm delete?',
    moveLeft: 'Move left',
    moveRight: 'Move right',
    includeAutoFrom: (handle: string) => `Only @${handle}`,
    confirmSave: 'Save',
    confirmUpdate: 'Update',
    cancel: 'Cancel',
    limitReachedTip: `Up to ${MAX_SAVED_CHANNELS} saved channels`,
    toastSaved: 'Saved as channel',
    toastUpdated: 'Channel updated',
    toastDeleted: 'Channel deleted',
    toastSaveFailed: 'Save failed. Retry',
    toastDeleteFailed: 'Delete failed. Retry',
    toastLimit: `Up to ${MAX_SAVED_CHANNELS} saved channels`,
    reset: 'Reset',
    close: 'Close',
    google: 'Search on Google',
    search: 'Search on X',
  },
} as const;

export interface SearchAssistDialogDeps {
  getLanguage: () => UiLanguage;
  isEnabled: () => boolean;
  getPath: () => string;
  getSearch: () => string;
  openUrl: (url: string) => void;
  openTab: (url: string) => void;
  loadPrefs?: () => Promise<SearchAssistPrefs>;
  savePrefs?: (prefs: SearchAssistPrefs) => Promise<void>;
  getChannels?: () => readonly SavedSearchChannel[];
  getTemplates?: () => typeof SAVED_SEARCH_TEMPLATES;
  createChannel?: (input: {
    name: string;
    color: ChannelColorId;
    query: SavedSearchQuery;
  }) => Promise<CreateChannelResult>;
  updateChannel?: (
    id: string,
    patch: { name?: string; color?: ChannelColorId; query?: SavedSearchQuery },
  ) => Promise<UpdateChannelResult>;
  deleteChannel?: (id: string) => Promise<SavedSearchChannel[]>;
  moveChannel?: (id: string, delta: -1 | 1) => Promise<SavedSearchChannel[]>;
  onChannelsChanged?: (channels: SavedSearchChannel[]) => void;
  onExpandedChange?: (expanded: boolean) => void;
  hideTips?: () => void;
}

export interface SearchAssistDialogController {
  ready(): Promise<void>;
  open(options?: SearchDialogOpenOptions): void;
  close(): void;
  syncLocation(): void;
  syncBackdrop(): void;
  reopenForLanguage(): void;
  syncChannels(channels: readonly SavedSearchChannel[]): void;
  isOpen(): boolean;
  stop(): void;
}

function textField(
  label: string,
  name: string,
  value: string,
  options: {
    placeholder?: string;
    wide?: boolean;
    hidden?: boolean;
    type?: 'text' | 'date';
    inputMode?: 'numeric';
    onInput: (value: string) => void;
  },
): HTMLElement {
  const field = document.createElement('label');
  field.className = `fs-adv-field${options.wide ? ' fs-adv-field-wide' : ''}${
    options.hidden ? ' fs-adv-dates-hidden' : ''
  }`;
  const caption = document.createElement('span');
  caption.className = 'fs-adv-label';
  caption.textContent = label;
  const input = document.createElement('input');
  input.type = options.type ?? 'text';
  input.name = name;
  if (options.inputMode) input.inputMode = options.inputMode;
  input.value = value;
  if (options.placeholder) input.placeholder = options.placeholder;
  input.addEventListener('input', () => options.onInput(input.value));
  field.append(caption, input);
  return field;
}

function selectField(
  label: string,
  name: string,
  value: string,
  options: ReadonlyArray<readonly [string, string]>,
  onChange: (value: string) => void,
  wide = false,
): HTMLElement {
  const field = document.createElement('label');
  field.className = `fs-adv-field${wide ? ' fs-adv-field-wide' : ''}`;
  const caption = document.createElement('span');
  caption.className = 'fs-adv-label';
  caption.textContent = label;
  const select = document.createElement('select');
  select.name = name;
  for (const [key, text] of options) {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = text;
    select.appendChild(option);
  }
  select.value = value;
  select.addEventListener('change', () => onChange(select.value));
  field.append(caption, select);
  return field;
}

function checkField(
  label: string,
  name: string,
  checked: boolean,
  onChange: (value: boolean) => void,
): HTMLElement {
  const field = document.createElement('label');
  field.className = 'fs-adv-check';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.name = name;
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  field.append(input, document.createTextNode(label));
  return field;
}

type SaveBarMode = 'create' | 'update' | 'saveAs';

export function createSearchAssistDialog(
  deps: SearchAssistDialogDeps,
): SearchAssistDialogController {
  const loadPrefs = deps.loadPrefs ?? getSearchAssistPrefs;
  const savePrefs = deps.savePrefs ?? setSearchAssistPrefs;
  const createChannel = deps.createChannel ?? createSavedSearchChannel;
  const updateChannel = deps.updateChannel ?? updateSavedSearchChannel;
  const deleteChannel = deps.deleteChannel ?? deleteSavedSearchChannel;
  const moveChannel = deps.moveChannel ?? moveSavedSearchChannel;

  let draftPrefs: SearchAssistPrefs = { ...DEFAULT_SEARCH_ASSIST_PREFS };
  /** 当前表单正在编辑的条件：非编辑态时等同草稿；编辑已有频道时不覆写草稿。 */
  let prefs: SearchAssistPrefs = { ...DEFAULT_SEARCH_ASSIST_PREFS };
  /** 「来自博主」不持久化：打开时用当前页面的博主做默认值，用户改过就听用户的。 */
  let author = '';
  let authorTouched = false;
  let draftAuthor = '';
  let draftAuthorTouched = false;
  let handle: string | null = handleFromLocation(deps.getPath(), deps.getSearch());
  let channels: SavedSearchChannel[] = [...(deps.getChannels?.() ?? [])];
  let editingChannelId: string | null = null;

  let saveBarMode: SaveBarMode | null = null;
  let saveName = '';
  let saveColor: ChannelColorId = 'blue';
  let includeAutoFrom = false;
  let deleteArmed = false;
  let deleteTimer: number | undefined;

  let backdrop: HTMLElement | null = null;
  let exitingBackdrop: HTMLElement | null = null;
  let exitTimer: number | undefined;
  let copyTimer: number | undefined;
  let prevFocused: HTMLElement | null = null;
  let onDocumentKeyDown: ((event: KeyboardEvent) => void) | null = null;
  let mutating = false;
  let previousOverflow = '';
  let scrollLocked = false;
  let saveTimer: number | undefined;

  const getTemplates = () => deps.getTemplates?.() ?? SAVED_SEARCH_TEMPLATES;
  const copy = () => COPY[deps.getLanguage()];

  function clearExiting(): void {
    if (exitTimer !== undefined) {
      window.clearTimeout(exitTimer);
      exitTimer = undefined;
    }
    exitingBackdrop?.remove();
    exitingBackdrop = null;
    for (const stale of document.querySelectorAll(`.${SEARCH_BACKDROP_EXIT_CLASS}`)) {
      stale.remove();
    }
  }

  function unbindDocumentKeyDown(): void {
    if (!onDocumentKeyDown) return;
    document.removeEventListener('keydown', onDocumentKeyDown, true);
    onDocumentKeyDown = null;
  }

  function bindDocumentKeyDown(): void {
    if (onDocumentKeyDown) return;
    onDocumentKeyDown = (event: KeyboardEvent) => {
      if (!backdrop?.isConnected) return;
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      if (saveBarMode) {
        closeSaveBar();
        return;
      }
      close();
    };
    document.addEventListener('keydown', onDocumentKeyDown, true);
  }

  function lockBodyScroll(): void {
    previousOverflow = document.body.style.overflow;
    if (previousOverflow === 'hidden') {
      scrollLocked = false;
      return;
    }
    document.body.style.overflow = 'hidden';
    scrollLocked = true;
  }

  function unlockBodyScroll(): void {
    if (!scrollLocked) return;
    scrollLocked = false;
    if (document.body.style.overflow === 'hidden') {
      document.body.style.overflow = previousOverflow;
    }
  }

  function disarmDelete(): void {
    window.clearTimeout(deleteTimer);
    deleteTimer = undefined;
    deleteArmed = false;
  }

  function currentEditingChannel(): SavedSearchChannel | null {
    if (!editingChannelId) return null;
    return channels.find((item) => item.id === editingChannelId) ?? null;
  }

  function isAutoFilledAuthor(): boolean {
    return !authorTouched && Boolean(cleanHandle(author));
  }

  function effectiveSaveFrom(): string {
    if (saveBarMode && isAutoFilledAuthor()) {
      return includeAutoFrom ? cleanHandle(author) : '';
    }
    return cleanHandle(author);
  }

  function buildChannelQueryForSave(): SavedSearchQuery {
    return {
      ...prefs,
      from: effectiveSaveFrom(),
    };
  }

  function buildQuery(): string {
    return buildAdvancedQuery(
      resolveChannelQuery({
        ...prefs,
        from: author,
      }),
    );
  }

  function hasWords(): boolean {
    return Boolean(
      prefs.allWords.trim() ||
      prefs.exactPhrase.trim() ||
      prefs.anyWords.trim() ||
      prefs.hashtags.trim(),
    );
  }

  function googleReady(): boolean {
    return Boolean(author.trim() || hasWords());
  }

  function scheduleSaveDraft(): void {
    if (editingChannelId) return;
    draftPrefs = { ...prefs };
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      void savePrefs(draftPrefs).catch(() => undefined);
    }, SAVE_DEBOUNCE_MS);
  }

  function setPref<Key extends keyof SearchAssistPrefs>(
    key: Key,
    value: SearchAssistPrefs[Key],
  ): void {
    prefs = { ...prefs, [key]: value };
    scheduleSaveDraft();
    syncDynamicUi();
  }

  function currentPageSearchInfo(): { query: string; sort: SearchSort } | null {
    if (deps.getPath() !== '/search') return null;
    const params = new URLSearchParams(deps.getSearch());
    const query = (params.get('q') ?? '').replace(/\s+/g, ' ').trim();
    if (!query) return null;
    return { query, sort: params.get('f') === 'live' ? 'live' : 'top' };
  }

  function suggestChannelName(): string {
    const candidate =
      prefs.allWords.trim() ||
      prefs.exactPhrase.trim() ||
      prefs.hashtags.trim() ||
      prefs.anyWords.trim() ||
      stripXOperators(prefs.raw).trim() ||
      prefs.raw.trim() ||
      (authorTouched && cleanHandle(author) ? `@${cleanHandle(author)}` : '');
    return normalizeChannelName(candidate);
  }

  function syncDynamicUi(): void {
    const dialog = backdrop?.querySelector<HTMLElement>('.fs-adv-dialog');
    if (!dialog) return;
    const query = buildQuery();
    const hasQuery = Boolean(query.trim());
    const c = copy();

    const previewText = dialog.querySelector<HTMLElement>('.fs-adv-preview-text');
    if (previewText) {
      previewText.textContent = hasQuery ? `${query} · ${c.sort[prefs.sort]}` : c.previewEmpty;
      previewText.setAttribute('data-empty', String(!hasQuery));
    }
    const emptyCta = dialog.querySelector<HTMLButtonElement>('[data-fs-empty-cta]');
    if (emptyCta) {
      emptyCta.textContent = hasQuery ? c.emptyCtaSave : c.emptyCtaBuild;
      emptyCta.setAttribute('data-fs-empty-mode', hasQuery ? 'save' : 'build');
    }
    const copyBtn = dialog.querySelector<HTMLButtonElement>('.fs-adv-copy');
    if (copyBtn) copyBtn.disabled = !hasQuery;

    const search = dialog.querySelector<HTMLButtonElement>('.fs-adv-go');
    if (search) search.disabled = !hasQuery;
    const google = dialog.querySelector<HTMLButtonElement>('.fs-adv-google');
    if (google) google.disabled = !googleReady();

    const atLimit = channels.length >= MAX_SAVED_CHANNELS;
    for (const btn of dialog.querySelectorAll<HTMLButtonElement>('[data-fs-save-new]')) {
      btn.disabled = !hasQuery || atLimit;
    }
    const updateBtn = dialog.querySelector<HTMLButtonElement>('.fs-adv-update-btn');
    if (updateBtn) updateBtn.disabled = !hasQuery;

    const confirmBtn = dialog.querySelector<HTMLButtonElement>('.fs-adv-save-confirm');
    if (confirmBtn) {
      const saveQueryOk = Boolean(savedChannelQueryText(buildChannelQueryForSave()));
      confirmBtn.disabled = !normalizeChannelName(saveName) || !saveQueryOk;
    }

    const customDates = prefs.timeRange === 'custom';
    for (const name of ['since', 'until'] as const) {
      const input = dialog.querySelector<HTMLInputElement>(`input[name="${name}"]`);
      input?.closest('.fs-adv-field')?.classList.toggle('fs-adv-dates-hidden', !customDates);
    }
    const timeSelect = dialog.querySelector<HTMLSelectElement>('select[name="timeRange"]');
    if (timeSelect && timeSelect.value !== prefs.timeRange) {
      timeSelect.value = prefs.timeRange;
    }
  }

  function rebuildDialog(focusSelector?: string): void {
    if (!backdrop) return;
    const prevScrollTop = backdrop.querySelector<HTMLElement>('.fs-adv-body')?.scrollTop ?? 0;
    const next = buildDialog();
    next.setAttribute('data-fs-rebuilt', '1');
    backdrop.replaceWith(next);
    backdrop = next;
    const nextBody = backdrop.querySelector<HTMLElement>('.fs-adv-body');
    if (nextBody && prevScrollTop > 0) nextBody.scrollTop = prevScrollTop;
    syncDynamicUi();
    if (focusSelector) {
      backdrop.querySelector<HTMLElement>(focusSelector)?.focus();
    }
  }

  function enterEditChannel(channel: SavedSearchChannel): void {
    if (!editingChannelId) {
      draftPrefs = { ...prefs };
      draftAuthor = author;
      draftAuthorTouched = authorTouched;
    }
    disarmDelete();
    editingChannelId = channel.id;
    const { from, ...rest } = channel.query;
    prefs = { ...rest };
    author = from;
    authorTouched = true;
    saveBarMode = null;
    saveName = channel.name;
    saveColor = channel.color;
    includeAutoFrom = false;
    rebuildDialog();
  }

  function exitEditMode(): void {
    if (!editingChannelId) return;
    disarmDelete();
    editingChannelId = null;
    saveBarMode = null;
    prefs = { ...draftPrefs };
    author = draftAuthor;
    authorTouched = draftAuthorTouched;
    if (!authorTouched && handle) author = handle;
    rebuildDialog();
  }

  function openSaveBar(
    mode: SaveBarMode,
    initial?: { name?: string; color?: ChannelColorId },
  ): void {
    if ((mode === 'create' || mode === 'saveAs') && channels.length >= MAX_SAVED_CHANNELS) {
      showSearchToast(copy().toastLimit);
      return;
    }
    disarmDelete();
    const editing = currentEditingChannel();
    saveBarMode = mode;
    saveName = initial?.name ?? (editing ? editing.name : suggestChannelName());
    saveColor = initial?.color ?? (editing ? editing.color : 'blue');
    includeAutoFrom = false;
    rebuildDialog('.fs-adv-save-input');
  }

  function closeSaveBar(): void {
    if (!saveBarMode) return;
    saveBarMode = null;
    rebuildDialog();
  }

  async function commitSaveBar(): Promise<void> {
    if (!saveBarMode || mutating) return;
    const name = normalizeChannelName(saveName);
    const query = buildChannelQueryForSave();
    if (!name || !savedChannelQueryText(query)) return;
    const mode = saveBarMode;
    const c = copy();
    mutating = true;
    try {
      if (mode === 'update' && editingChannelId) {
        const result = await updateChannel(editingChannelId, { name, color: saveColor, query });
        if (!result.ok) {
          showSearchToast(c.toastSaveFailed);
          return;
        }
        channels = result.channels;
        deps.onChannelsChanged?.(channels);
        saveBarMode = null;
        rebuildDialog();
        showSearchToast(c.toastUpdated);
        return;
      }

      const result = await createChannel({ name, color: saveColor, query });
      if (!result.ok) {
        showSearchToast(result.error === 'limit_reached' ? c.toastLimit : c.toastSaveFailed);
        return;
      }
      channels = result.channels;
      deps.onChannelsChanged?.(channels);
      saveBarMode = null;
      editingChannelId = result.channel.id;
      author = result.channel.query.from;
      authorTouched = true;
      rebuildDialog();
      showSearchToast(c.toastSaved);
    } catch {
      showSearchToast(c.toastSaveFailed);
    } finally {
      mutating = false;
    }
  }

  async function handleDeleteClick(): Promise<void> {
    if (!editingChannelId || mutating) return;
    if (!deleteArmed) {
      deleteArmed = true;
      const btn = backdrop?.querySelector<HTMLButtonElement>('.fs-adv-danger');
      if (btn) {
        btn.textContent = copy().confirmDelete;
        btn.setAttribute('data-armed', 'true');
      }
      window.clearTimeout(deleteTimer);
      deleteTimer = window.setTimeout(() => {
        deleteArmed = false;
        const currentBtn = backdrop?.querySelector<HTMLButtonElement>('.fs-adv-danger');
        if (currentBtn) {
          currentBtn.textContent = copy().deleteChannel;
          currentBtn.removeAttribute('data-armed');
        }
      }, DELETE_ARM_MS);
      return;
    }
    const targetId = editingChannelId;
    disarmDelete();
    mutating = true;
    try {
      const next = await deleteChannel(targetId);
      channels = next;
      deps.onChannelsChanged?.(channels);
      exitEditMode();
      showSearchToast(copy().toastDeleted);
    } catch {
      showSearchToast(copy().toastDeleteFailed);
    } finally {
      mutating = false;
    }
  }

  async function handleMoveEditing(delta: -1 | 1): Promise<void> {
    if (!editingChannelId || mutating) return;
    mutating = true;
    try {
      const next = await moveChannel(editingChannelId, delta);
      channels = next;
      deps.onChannelsChanged?.(channels);
      rebuildDialog();
    } catch {
      showSearchToast(copy().toastSaveFailed);
    } finally {
      mutating = false;
    }
  }

  function applyTemplate(templateId: string): void {
    const template = getTemplates().find((item) => item.id === templateId);
    if (!template) return;
    disarmDelete();
    editingChannelId = null;
    const { from, ...rest } = template.query;
    prefs = { ...rest };
    draftPrefs = { ...rest };
    author = from;
    authorTouched = true;
    scheduleSaveDraft();
    openSaveBar('create', {
      name: template.name[deps.getLanguage()],
      color: template.color,
    });
  }

  function importCurrentSearch(): void {
    const info = currentPageSearchInfo();
    if (!info) return;
    disarmDelete();
    editingChannelId = null;
    prefs = {
      ...DEFAULT_SEARCH_ASSIST_PREFS,
      raw: info.query,
      sort: info.sort,
    };
    draftPrefs = { ...prefs };
    author = '';
    authorTouched = true;
    scheduleSaveDraft();
    openSaveBar('create', {
      name: normalizeChannelName(stripXOperators(info.query) || info.query),
      color: 'blue',
    });
  }

  function close(animateOut = true): void {
    if (!backdrop) return;
    unbindDocumentKeyDown();
    disarmDelete();
    saveBarMode = null;
    window.clearTimeout(saveTimer);
    window.clearTimeout(copyTimer);
    copyTimer = undefined;
    if (!editingChannelId) {
      draftPrefs = { ...prefs };
      void savePrefs(draftPrefs).catch(() => undefined);
    } else {
      editingChannelId = null;
      prefs = { ...draftPrefs };
      author = draftAuthor;
      authorTouched = draftAuthorTouched;
    }
    const returnFocus = prevFocused;
    prevFocused = null;
    const closingBackdrop = backdrop;
    backdrop = null;
    clearExiting();
    if (!animateOut || prefersReducedMotion() || !closingBackdrop.isConnected) {
      closingBackdrop.remove();
    } else {
      closingBackdrop.classList.remove(SEARCH_ASSIST_BACKDROP_CLASS);
      closingBackdrop.classList.add(SEARCH_BACKDROP_EXIT_CLASS);
      const closingDialog = closingBackdrop.querySelector<HTMLElement>('.fs-adv-dialog');
      if (closingDialog) {
        closingDialog.classList.remove('fs-adv-dialog');
        closingDialog.classList.add(SEARCH_DIALOG_EXIT_CLASS);
        closingDialog.removeAttribute('role');
        closingDialog.removeAttribute('aria-modal');
      }
      exitingBackdrop = closingBackdrop;
      exitTimer = window.setTimeout(() => {
        clearExiting();
      }, EXIT_ANIM_MS);
    }
    unlockBodyScroll();
    deps.onExpandedChange?.(false);
    deps.hideTips?.();
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  }

  function open(options?: SearchDialogOpenOptions): void {
    if (!deps.isEnabled()) return;
    clearExiting();
    channels = [...(deps.getChannels?.() ?? channels)];
    if (options?.editChannelId) {
      const target = channels.find((item) => item.id === options.editChannelId);
      if (target) {
        if (!editingChannelId) {
          draftPrefs = { ...prefs };
          draftAuthor = author;
          draftAuthorTouched = authorTouched;
        }
        editingChannelId = target.id;
        const { from, ...rest } = target.query;
        prefs = { ...rest };
        author = from;
        authorTouched = true;
      }
    }
    if (backdrop) {
      rebuildDialog('.fs-adv-field input');
      return;
    }
    prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    deps.hideTips?.();
    if (!editingChannelId && !authorTouched && handle) author = handle;
    backdrop = buildDialog();
    lockBodyScroll();
    document.body.appendChild(backdrop);
    bindDocumentKeyDown();
    syncDynamicUi();
    deps.onExpandedChange?.(true);
    backdrop.querySelector<HTMLInputElement>('.fs-adv-field input')?.focus();
  }

  function runChannelDirectly(channel: SavedSearchChannel): void {
    const query = savedChannelQueryText(channel.query);
    if (!query) return;
    close();
    deps.openUrl(xSearchUrl(query, channel.query.sort));
  }

  function searchX(): void {
    const query = buildQuery();
    if (!query.trim()) return;
    close();
    deps.openUrl(xSearchUrl(query, prefs.sort));
  }

  function searchGoogle(): void {
    if (!googleReady()) return;
    close();
    deps.openTab(
      googleSearchUrl({
        from: author,
        allWords: prefs.allWords,
        exactPhrase: prefs.exactPhrase,
        anyWords: prefs.anyWords,
        noneWords: prefs.noneWords,
        hashtags: prefs.hashtags,
        timeRange: prefs.timeRange,
        since: prefs.since,
        until: prefs.until,
      }),
    );
  }

  function resetPrefs(): void {
    disarmDelete();
    editingChannelId = null;
    saveBarMode = null;
    prefs = { ...DEFAULT_SEARCH_ASSIST_PREFS };
    draftPrefs = { ...DEFAULT_SEARCH_ASSIST_PREFS };
    author = '';
    authorTouched = true;
    draftAuthor = '';
    draftAuthorTouched = true;
    scheduleSaveDraft();
    rebuildDialog('.fs-adv-field input');
  }

  function helpIcon(note: string): HTMLElement {
    const icon = document.createElement('span');
    icon.className = 'fs-adv-help';
    icon.textContent = '!';
    icon.setAttribute('role', 'img');
    icon.setAttribute('tabindex', '0');
    icon.setAttribute('aria-label', note);
    icon.setAttribute('data-fs-tip', note);
    icon.setAttribute('data-fs-tip-title', copy().helpTitle);
    return icon;
  }

  function section(
    title: string,
    help: string,
    children: HTMLElement[],
    columns: 2 | 3 = 2,
  ): HTMLElement {
    const block = document.createElement('section');
    block.className = 'fs-adv-section';
    const head = document.createElement('div');
    head.className = 'fs-adv-section-head';
    const heading = document.createElement('h3');
    heading.textContent = title;
    head.append(heading, helpIcon(help));
    const grid = document.createElement('div');
    grid.className = columns === 3 ? 'fs-adv-grid fs-adv-grid-3' : 'fs-adv-grid';
    grid.append(...children);
    block.append(head, grid);
    return block;
  }

  function withinField(): HTMLElement {
    const c = copy();
    const field = document.createElement('label');
    field.className = 'fs-adv-field';
    const caption = document.createElement('span');
    caption.className = 'fs-adv-label';
    caption.textContent = c.fields.within;
    const row = document.createElement('div');
    row.className = 'fs-adv-within';
    const input = document.createElement('input');
    input.type = 'text';
    input.name = 'within';
    input.inputMode = 'numeric';
    input.value = prefs.within;
    input.placeholder = c.placeholders.within;
    input.addEventListener('input', () => setPref('within', input.value));
    const unit = document.createElement('select');
    unit.name = 'unit';
    for (const [key, text] of Object.entries(c.units)) {
      const option = document.createElement('option');
      option.value = key;
      option.textContent = text;
      unit.appendChild(option);
    }
    unit.value = prefs.unit;
    unit.addEventListener('change', () => setPref('unit', unit.value as DistanceUnit));
    row.append(input, unit);
    field.append(caption, row);
    return field;
  }

  function buildChannelsHeader(): HTMLElement {
    const c = copy();
    const templates = getTemplates();
    const bar = document.createElement('div');
    bar.className = 'fs-adv-channels';

    const head = document.createElement('div');
    head.className = 'fs-adv-channels-head';
    const label = document.createElement('span');
    label.className = 'fs-adv-channels-label';
    const labelIcon = makeLinearIcon(
      channels.length > 0
        ? ['m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z']
        : [
            'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z',
            'm16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36Z',
          ],
      13,
    );
    label.append(
      labelIcon,
      document.createTextNode(
        channels.length > 0
          ? c.savedChannelsHeading
          : templates.length > 0
            ? c.templatesHeading
            : c.emptyChannelsHeading,
      ),
    );
    head.appendChild(label);

    const headActions = document.createElement('div');
    headActions.className = 'fs-adv-channels-head-actions';
    if (channels.length === 0) {
      const hasQuery = Boolean(buildQuery().trim());
      const emptyCta = document.createElement('button');
      emptyCta.type = 'button';
      emptyCta.className = 'fs-adv-empty-cta';
      emptyCta.setAttribute('data-fs-empty-cta', '1');
      emptyCta.setAttribute('data-fs-empty-mode', hasQuery ? 'save' : 'build');
      emptyCta.textContent = hasQuery ? c.emptyCtaSave : c.emptyCtaBuild;
      emptyCta.addEventListener('click', () => {
        if (emptyCta.getAttribute('data-fs-empty-mode') === 'save') {
          openSaveBar('create');
        } else {
          backdrop?.querySelector<HTMLInputElement>('input[name="allWords"]')?.focus();
        }
      });
      headActions.appendChild(emptyCta);
    }

    if (currentPageSearchInfo()) {
      const importBtn = document.createElement('button');
      importBtn.type = 'button';
      importBtn.className = 'fs-adv-import-btn';
      importBtn.append(
        makeLinearIcon(
          ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm7 10 5 5 5-5', 'M12 15V3'],
          12,
        ),
        document.createTextNode(c.importCurrent),
      );
      importBtn.addEventListener('click', importCurrentSearch);
      headActions.appendChild(importBtn);
    }
    if (headActions.childElementCount > 0) head.appendChild(headActions);

    const list = document.createElement('div');
    list.className = 'fs-adv-channels-list';

    if (channels.length > 0) {
      for (const channel of channels) {
        const wrap = document.createElement('div');
        wrap.className = 'fs-adv-chip-wrap';
        wrap.setAttribute('data-fs-color', channel.color);
        if (channel.id === editingChannelId) wrap.setAttribute('data-editing', 'true');

        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'fs-adv-chip';
        chip.setAttribute('data-fs-dialog-channel', channel.id);
        const dot = document.createElement('span');
        dot.className = 'fs-ch-dot';
        dot.setAttribute('aria-hidden', 'true');
        const text = document.createElement('span');
        text.className = 'fs-ch-name';
        text.textContent = channel.name;
        chip.append(dot, text);
        chip.addEventListener('click', () => enterEditChannel(channel));

        const run = document.createElement('button');
        run.type = 'button';
        run.className = 'fs-adv-chip-run';
        run.appendChild(makeLinearIcon(['M7 7h10v10', 'M7 17 17 7'], 13));
        run.setAttribute('aria-label', c.runChannel(channel.name));
        run.setAttribute('title', c.runChannel(channel.name));
        run.addEventListener('click', (event) => {
          event.stopPropagation();
          runChannelDirectly(channel);
        });

        wrap.append(chip, run);
        list.appendChild(wrap);
      }
    } else if (templates.length > 0) {
      for (const template of templates) {
        const tpl = document.createElement('button');
        tpl.type = 'button';
        tpl.className = 'fs-adv-tpl';
        tpl.setAttribute('data-fs-color', template.color);
        tpl.setAttribute('data-fs-template', template.id);
        const dot = document.createElement('span');
        dot.className = 'fs-ch-dot';
        dot.setAttribute('aria-hidden', 'true');
        const text = document.createElement('span');
        text.textContent = template.name[deps.getLanguage()];
        tpl.append(dot, text);
        tpl.addEventListener('click', () => applyTemplate(template.id));
        list.appendChild(tpl);
      }
    } else {
      const empty = document.createElement('div');
      empty.className = 'fs-adv-empty-state';
      const info = document.createElement('span');
      info.className = 'fs-adv-empty-info';
      info.append(
        makeLinearIcon(['M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z', 'm21 21-4.35-4.35'], 14),
        document.createTextNode(c.emptyNoPresets),
      );
      empty.appendChild(info);
      list.appendChild(empty);
    }

    bar.append(head, list);
    return bar;
  }

  function buildPreviewBar(): HTMLElement {
    const c = copy();
    const bar = document.createElement('div');
    bar.className = 'fs-adv-preview';

    const ico = document.createElement('span');
    ico.className = 'fs-adv-preview-ico';
    ico.appendChild(
      makeLinearIcon(['M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z', 'm21 21-4.35-4.35'], 13),
    );

    const text = document.createElement('span');
    text.className = 'fs-adv-preview-text';

    const renderCopyBtn = (copied: boolean): void => {
      copyBtn.setAttribute('data-copied', String(copied));
      copyBtn.replaceChildren(
        makeLinearIcon(
          copied
            ? ['M20 6 9 17l-5-5']
            : [
                'M9 9h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z',
                'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
              ],
          12,
        ),
        document.createTextNode(copied ? c.copiedShort : c.copyQuery),
      );
    };

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'fs-adv-copy';
    renderCopyBtn(false);
    copyBtn.addEventListener('click', () => {
      const query = buildQuery().trim();
      if (!query) return;
      if (!navigator.clipboard?.writeText) {
        showSearchToast(c.copyFailed);
        return;
      }
      void navigator.clipboard
        .writeText(query)
        .then(() => {
          showSearchToast(c.copiedQuery);
          if (copyBtn.isConnected) {
            renderCopyBtn(true);
            window.clearTimeout(copyTimer);
            copyTimer = window.setTimeout(() => {
              copyTimer = undefined;
              if (copyBtn.isConnected) renderCopyBtn(false);
            }, COPY_FEEDBACK_MS);
          }
        })
        .catch(() => showSearchToast(c.copyFailed));
    });

    bar.append(ico, text, copyBtn);
    return bar;
  }

  function buildSaveBar(): HTMLElement | null {
    if (!saveBarMode) return null;
    const c = copy();
    const bar = document.createElement('div');
    bar.className = 'fs-adv-save-bar';

    const row = document.createElement('div');
    row.className = 'fs-adv-save-row';

    const input = document.createElement('input');
    input.type = 'text';
    input.name = 'channelName';
    input.className = 'fs-adv-save-input';
    input.maxLength = MAX_CHANNEL_NAME_LENGTH;
    input.value = saveName;
    input.placeholder = c.placeholders.channelName;
    input.addEventListener('input', () => {
      saveName = input.value;
      syncDynamicUi();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        void commitSaveBar();
      }
    });

    const picker = document.createElement('div');
    picker.className = 'fs-adv-color-picker';
    picker.setAttribute('role', 'group');
    for (const color of CHANNEL_COLORS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fs-adv-color-dot';
      btn.setAttribute('data-fs-color', color);
      btn.setAttribute('aria-label', c.colorNames[color]);
      btn.setAttribute('aria-pressed', String(saveColor === color));
      btn.addEventListener('click', () => {
        saveColor = color;
        for (const dot of picker.querySelectorAll<HTMLButtonElement>('.fs-adv-color-dot')) {
          dot.setAttribute('aria-pressed', String(dot.getAttribute('data-fs-color') === saveColor));
        }
      });
      picker.appendChild(btn);
    }
    row.append(input, picker);

    const actions = document.createElement('div');
    actions.className = 'fs-adv-save-actions';

    if ((saveBarMode === 'create' || saveBarMode === 'saveAs') && isAutoFilledAuthor()) {
      const cleaned = cleanHandle(author);
      actions.appendChild(
        checkField(c.includeAutoFrom(cleaned), 'includeAutoFrom', includeAutoFrom, (checked) => {
          includeAutoFrom = checked;
          syncDynamicUi();
        }),
      );
    }

    const btns = document.createElement('div');
    btns.className = 'fs-adv-save-btns';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'fs-adv-save-cancel';
    cancel.textContent = c.cancel;
    cancel.addEventListener('click', closeSaveBar);

    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = 'fs-adv-save-confirm';
    confirm.textContent = saveBarMode === 'update' ? c.confirmUpdate : c.confirmSave;
    confirm.addEventListener('click', () => void commitSaveBar());

    btns.append(cancel, confirm);
    actions.appendChild(btns);
    bar.append(row, actions);
    return bar;
  }

  function buildFooter(): HTMLElement {
    const c = copy();
    const footer = document.createElement('footer');
    footer.className = 'fs-adv-foot';
    const editing = currentEditingChannel();
    const editingIndex = editing ? channels.findIndex((item) => item.id === editing.id) : -1;

    if (editing) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'fs-adv-danger';
      del.textContent = deleteArmed ? c.confirmDelete : c.deleteChannel;
      if (deleteArmed) del.setAttribute('data-armed', 'true');
      del.addEventListener('click', () => void handleDeleteClick());

      const exit = document.createElement('button');
      exit.type = 'button';
      exit.className = 'fs-adv-reset';
      exit.textContent = c.cancelEdit;
      exit.addEventListener('click', exitEditMode);

      const left = document.createElement('button');
      left.type = 'button';
      left.className = 'fs-adv-order-btn';
      left.appendChild(makeLinearIcon(['m12 19-7-7 7-7', 'M19 12H5'], 14));
      left.disabled = editingIndex <= 0;
      left.setAttribute('aria-label', c.moveLeft);
      left.addEventListener('click', () => void handleMoveEditing(-1));

      const right = document.createElement('button');
      right.type = 'button';
      right.className = 'fs-adv-order-btn';
      right.appendChild(makeLinearIcon(['M5 12h14', 'm12 5 7 7-7 7'], 14));
      right.disabled = editingIndex === -1 || editingIndex >= channels.length - 1;
      right.setAttribute('aria-label', c.moveRight);
      right.addEventListener('click', () => void handleMoveEditing(1));

      const spacer = document.createElement('span');
      spacer.className = 'fs-adv-spacer';

      const saveAs = document.createElement('button');
      saveAs.type = 'button';
      saveAs.className = 'fs-adv-save-btn';
      saveAs.setAttribute('data-fs-save-new', '1');
      saveAs.textContent = c.saveAsNew;
      if (channels.length >= MAX_SAVED_CHANNELS)
        saveAs.setAttribute('data-fs-tip', c.limitReachedTip);
      saveAs.addEventListener('click', () => openSaveBar('saveAs'));

      const update = document.createElement('button');
      update.type = 'button';
      update.className = 'fs-adv-save-btn fs-adv-update-btn';
      update.textContent = c.updateChannel;
      update.addEventListener('click', () => openSaveBar('update'));

      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'fs-adv-go';
      go.textContent = c.search;
      go.addEventListener('click', searchX);

      footer.append(del, exit, left, right, spacer, saveAs, update, go);
      return footer;
    }

    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'fs-adv-reset';
    reset.textContent = c.reset;
    reset.addEventListener('click', resetPrefs);

    const spacer = document.createElement('span');
    spacer.className = 'fs-adv-spacer';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'fs-adv-save-btn';
    saveBtn.setAttribute('data-fs-save-new', '1');
    saveBtn.textContent = c.saveAsChannel;
    if (channels.length >= MAX_SAVED_CHANNELS)
      saveBtn.setAttribute('data-fs-tip', c.limitReachedTip);
    saveBtn.addEventListener('click', () => openSaveBar('create'));

    const google = document.createElement('button');
    google.type = 'button';
    google.className = 'fs-adv-google';
    google.textContent = c.google;
    google.addEventListener('click', searchGoogle);

    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'fs-adv-go';
    go.textContent = c.search;
    go.addEventListener('click', searchX);

    footer.append(reset, spacer, saveBtn, google, go);
    return footer;
  }

  function buildDialog(): HTMLElement {
    const c = copy();
    const root = document.createElement('div');
    root.className = SEARCH_ASSIST_BACKDROP_CLASS;
    root.addEventListener('click', (event) => {
      if (event.target === root) close();
    });

    const dialog = document.createElement('div');
    dialog.className = 'fs-adv-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'fs-adv-title');
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (saveBarMode) {
          closeSaveBar();
          return;
        }
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusables = [
        ...dialog.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex="0"]'),
      ].filter((el) => !(el as HTMLButtonElement).disabled && !el.closest('.fs-adv-dates-hidden'));
      if (focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      }
    });

    const header = document.createElement('header');
    header.className = 'fs-adv-head';
    const heading = document.createElement('h2');
    heading.id = 'fs-adv-title';
    heading.textContent = c.title;
    header.append(heading, helpIcon(c.triggerHelp));
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fs-adv-close';
    closeBtn.setAttribute('aria-label', c.close);
    closeBtn.appendChild(makeLinearIcon(['M18 6 6 18', 'm6 6 12 12'], 15));
    closeBtn.addEventListener('click', () => close());
    header.appendChild(closeBtn);

    const channelsHeader = buildChannelsHeader();

    const body = document.createElement('div');
    body.className = 'fs-adv-body';

    const fields = c.fields;
    const hideDates = prefs.timeRange !== 'custom';
    body.append(
      section(c.sections.words.title, c.sections.words.help, [
        textField(fields.allWords, 'allWords', prefs.allWords, {
          placeholder: c.placeholders.allWords,
          wide: true,
          onInput: (value) => setPref('allWords', value),
        }),
        textField(fields.exactPhrase, 'exactPhrase', prefs.exactPhrase, {
          placeholder: c.placeholders.exactPhrase,
          wide: true,
          onInput: (value) => setPref('exactPhrase', value),
        }),
        textField(fields.anyWords, 'anyWords', prefs.anyWords, {
          placeholder: c.placeholders.anyWords,
          onInput: (value) => setPref('anyWords', value),
        }),
        textField(fields.noneWords, 'noneWords', prefs.noneWords, {
          placeholder: c.placeholders.noneWords,
          onInput: (value) => setPref('noneWords', value),
        }),
        textField(fields.hashtags, 'hashtags', prefs.hashtags, {
          placeholder: c.placeholders.hashtags,
          onInput: (value) => setPref('hashtags', value),
        }),
        selectField(fields.language, 'language', prefs.language, c.langs, (value) =>
          setPref('language', value),
        ),
      ]),
      section(c.sections.people.title, c.sections.people.help, [
        textField(fields.from, 'from', author, {
          placeholder: c.placeholders.from,
          wide: true,
          onInput: (value) => {
            author = value;
            authorTouched = true;
            syncDynamicUi();
          },
        }),
        textField(fields.to, 'to', prefs.to, {
          placeholder: c.placeholders.to,
          onInput: (value) => setPref('to', value),
        }),
        textField(fields.mention, 'mention', prefs.mention, {
          placeholder: c.placeholders.mention,
          onInput: (value) => setPref('mention', value),
        }),
      ]),
      section(c.sections.dates.title, c.sections.dates.help, [
        selectField(
          fields.timeRange,
          'timeRange',
          prefs.timeRange,
          c.timeRanges,
          (value) => setPref('timeRange', value as ChannelTimeRange),
          true,
        ),
        textField(fields.since, 'since', prefs.since, {
          type: 'date',
          hidden: hideDates,
          onInput: (value) => {
            if (value && prefs.timeRange !== 'custom') {
              prefs = { ...prefs, timeRange: 'custom', since: value };
              scheduleSaveDraft();
              syncDynamicUi();
              return;
            }
            setPref('since', value);
          },
        }),
        textField(fields.until, 'until', prefs.until, {
          type: 'date',
          hidden: hideDates,
          onInput: (value) => {
            if (value && prefs.timeRange !== 'custom') {
              prefs = { ...prefs, timeRange: 'custom', until: value };
              scheduleSaveDraft();
              syncDynamicUi();
              return;
            }
            setPref('until', value);
          },
        }),
      ]),
      section(
        c.sections.engagement.title,
        c.sections.engagement.help,
        [
          textField(fields.minReplies, 'minReplies', prefs.minReplies, {
            inputMode: 'numeric',
            onInput: (value) => setPref('minReplies', value),
          }),
          textField(fields.minRetweets, 'minRetweets', prefs.minRetweets, {
            inputMode: 'numeric',
            onInput: (value) => setPref('minRetweets', value),
          }),
          textField(fields.minLikes, 'minLikes', prefs.minLikes, {
            inputMode: 'numeric',
            onInput: (value) => setPref('minLikes', value),
          }),
        ],
        3,
      ),
      section(
        c.sections.filters.title,
        c.sections.filters.help,
        [
          selectField(
            fields.content,
            'content',
            prefs.content,
            [
              ['any', c.content.any],
              ['images', c.content.images],
              ['videos', c.content.videos],
              ['native_video', c.content.native_video],
              ['media', c.content.media],
              ['links', c.content.links],
              ['quote', c.content.quote],
            ],
            (value) => setPref('content', value as SearchContent),
          ),
          selectField(
            fields.replies,
            'replies',
            prefs.replies,
            [
              ['any', c.replies.any],
              ['exclude', c.replies.exclude],
              ['only', c.replies.only],
            ],
            (value) => setPref('replies', value as RepliesMode),
          ),
          selectField(
            fields.sort,
            'sort',
            prefs.sort,
            [
              ['top', c.sort.top],
              ['live', c.sort.live],
            ],
            (value) => setPref('sort', value as SearchSort),
          ),
          (() => {
            const checks = document.createElement('div');
            checks.className = 'fs-adv-check-row fs-adv-field-wide';
            checks.append(
              checkField(
                fields.excludeRetweets,
                'excludeRetweets',
                prefs.excludeRetweets,
                (value) => setPref('excludeRetweets', value),
              ),
              checkField(fields.verifiedOnly, 'verifiedOnly', prefs.verifiedOnly, (value) =>
                setPref('verifiedOnly', value),
              ),
              checkField(fields.followsOnly, 'followsOnly', prefs.followsOnly, (value) =>
                setPref('followsOnly', value),
              ),
            );
            return checks;
          })(),
        ],
        3,
      ),
      section(c.sections.location.title, c.sections.location.help, [
        textField(fields.near, 'near', prefs.near, {
          placeholder: c.placeholders.near,
          onInput: (value) => setPref('near', value),
        }),
        withinField(),
      ]),
      section(c.sections.more.title, c.sections.more.help, [
        textField(fields.raw, 'raw', prefs.raw, {
          placeholder: c.placeholders.raw,
          wide: true,
          onInput: (value) => setPref('raw', value),
        }),
      ]),
    );

    const preview = buildPreviewBar();
    const saveBar = buildSaveBar();
    const footer = buildFooter();

    dialog.append(header, channelsHeader, body, preview);
    if (saveBar) dialog.appendChild(saveBar);
    dialog.appendChild(footer);
    root.appendChild(dialog);
    return root;
  }

  function syncLocation(): void {
    const next = handleFromLocation(deps.getPath(), deps.getSearch());
    if (next === handle) return;
    handle = next;
    if (!editingChannelId) {
      author = '';
      authorTouched = false;
    } else {
      draftAuthor = '';
      draftAuthorTouched = false;
    }
  }

  function syncBackdrop(): void {
    if (!backdrop || backdrop.isConnected) return;
    unbindDocumentKeyDown();
    backdrop = null;
    prevFocused = null;
    disarmDelete();
    saveBarMode = null;
    unlockBodyScroll();
    deps.onExpandedChange?.(false);
  }

  function reopenForLanguage(): void {
    if (!backdrop) return;
    rebuildDialog();
  }

  function syncChannels(next: readonly SavedSearchChannel[]): void {
    channels = [...next];
    if (editingChannelId && !channels.some((item) => item.id === editingChannelId)) {
      editingChannelId = null;
      saveBarMode = null;
      prefs = { ...draftPrefs };
      author = draftAuthor;
      authorTouched = draftAuthorTouched;
    }
    if (backdrop) rebuildDialog();
  }

  const loaded = loadPrefs()
    .then((loadedPrefs) => {
      draftPrefs = loadedPrefs;
      if (!editingChannelId) prefs = loadedPrefs;
      if (backdrop && !editingChannelId) {
        rebuildDialog();
      }
    })
    .catch(() => {
      draftPrefs = { ...DEFAULT_SEARCH_ASSIST_PREFS };
      if (!editingChannelId) prefs = { ...DEFAULT_SEARCH_ASSIST_PREFS };
    });

  function stop(): void {
    disarmDelete();
    window.clearTimeout(saveTimer);
    window.clearTimeout(copyTimer);
    copyTimer = undefined;
    close(false);
    clearExiting();
  }

  return {
    ready: () => loaded,
    open,
    close: () => close(true),
    syncLocation,
    syncBackdrop,
    reopenForLanguage,
    syncChannels,
    isOpen: () => Boolean(backdrop?.isConnected),
    stop,
  };
}
