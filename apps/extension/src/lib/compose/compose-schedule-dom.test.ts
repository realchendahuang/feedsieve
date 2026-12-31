// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { createArticleHelper, detectArticleTheme, pasteHtml, readOutline } from './article-editor';
import {
  createComposeSchedule,
  fillScheduleFields,
  findScheduleFields,
  findSchedulePopover,
  readScheduleFields,
  readSchedulePopover,
  roundUp5,
} from './compose-schedule';

/** 按 2026-10-31 实测的 X「安排表」结构：五个带标签的下拉框，月 / 日 / 年 / 时 / 分。 */
function scheduleDialog(): HTMLElement {
  const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const select = (id: number, label: string, values: number[], selected: number) => `
    <label id="L${id}">${label}</label>
    <select id="SELECTOR_${id}" aria-labelledby="L${id}">
      <option value=""></option>
      ${values.map((v) => `<option value="${v}"${v === selected ? ' selected' : ''}>${v}</option>`).join('')}
    </select>`;
  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  dialog.innerHTML = `
    <div>将于 … 发布</div>
    <div class="all">
      <div class="date">
        ${select(1, '月', range(1, 12), 11)}${select(2, '日', range(1, 30), 1)}${select(3, '年', [2028, 2027, 2026], 2026)}
      </div>
      <div class="time">${select(4, '时', range(0, 23), 0)}${select(5, '分', range(0, 59), 15)}</div>
    </div>`;
  document.body.replaceChildren(dialog);
  // happy-dom 不认 innerHTML 里的 selected，显式设一遍
  const initial: Record<string, string> = {
    SELECTOR_1: '11',
    SELECTOR_2: '1',
    SELECTOR_3: '2026',
    SELECTOR_4: '0',
    SELECTOR_5: '15',
  };
  for (const [id, value] of Object.entries(initial))
    (dialog.querySelector(`#${id}`) as HTMLSelectElement).value = value;
  return dialog;
}

describe('X 安排表下拉框', () => {
  it('按标签认出五个下拉框并读出时间', () => {
    const dialog = scheduleDialog();
    const fields = findScheduleFields(dialog)!;
    expect(fields.month.id).toBe('SELECTOR_1');
    expect(fields.minute.id).toBe('SELECTOR_5');
    expect(readScheduleFields(fields)).toBe(new Date(2026, 10, 1, 0, 15).getTime());
  });

  it('标签认不出时按选项特征认', () => {
    const dialog = scheduleDialog();
    dialog.querySelectorAll('label').forEach((label) => (label.textContent = '?'));
    const fields = findScheduleFields(dialog)!;
    expect([
      fields.month.id,
      fields.day.id,
      fields.year.id,
      fields.hour.id,
      fields.minute.id,
    ]).toEqual(['SELECTOR_1', 'SELECTOR_2', 'SELECTOR_3', 'SELECTOR_4', 'SELECTOR_5']);
  });

  it('填值并派发 change，读回来一致', async () => {
    const dialog = scheduleDialog();
    const changes: string[] = [];
    dialog.addEventListener('change', (event) =>
      changes.push((event.target as HTMLSelectElement).id),
    );
    const at = new Date(2027, 0, 3, 21, 30).getTime();
    expect(await fillScheduleFields(dialog, at)).toBe(true);
    expect(readScheduleFields(findScheduleFields(dialog)!)).toBe(at);
    expect(changes).toEqual(['SELECTOR_3', 'SELECTOR_1', 'SELECTOR_2', 'SELECTOR_4', 'SELECTOR_5']);
  });

  it('选项里没有的值（超出可选年份）返回失败', async () => {
    const dialog = scheduleDialog();
    expect(await fillScheduleFields(dialog, new Date(2030, 0, 1).getTime())).toBe(false);
  });

  it('快捷时间往后取整到 5 分钟', () => {
    expect(roundUp5(new Date(2026, 10, 1, 9, 1).getTime())).toBe(
      new Date(2026, 10, 1, 9, 5).getTime(),
    );
    expect(roundUp5(new Date(2026, 10, 1, 9, 5).getTime())).toBe(
      new Date(2026, 10, 1, 9, 5).getTime(),
    );
  });

  it('安排表弹窗无 scheduledConfirmationPrimaryAction testid 时，仍按五个下拉框识别并挂载快捷栏', async () => {
    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          set: vi.fn(async () => undefined),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      runtime: { onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    });
    const dialog = scheduleDialog();
    dialog.insertAdjacentHTML('beforeend', '<button type="button">确认</button>');
    const helper = createComposeSchedule({
      getLanguage: () => 'zh',
      getAccount: () => 'me',
      now: () => new Date(2026, 10, 1, 0, 0).getTime(),
    });
    helper.start();
    await new Promise((r) => setTimeout(r, 20));
    expect(dialog.querySelector('[data-fs-sched-bar]')).not.toBeNull();
    helper.stop();
    vi.unstubAllGlobals();
  });

  it('2026-12 x-web 发帖框「定时发布帖子」按钮（无 data-testid）响应 Alt+N 快捷键触发', async () => {
    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          set: vi.fn(async () => undefined),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      runtime: { onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    });
    document.body.innerHTML =
      '<div class="toolbar"><button type="button" aria-label="定时发布帖子" data-slot="xds-button"></button></div>';
    const button = document.querySelector<HTMLButtonElement>('button[aria-label="定时发布帖子"]')!;
    const clicked = vi.fn();
    button.addEventListener('click', clicked);
    const helper = createComposeSchedule({
      getLanguage: () => 'zh',
      getAccount: () => 'me',
      now: () => new Date(2026, 11, 31, 10, 0).getTime(),
    });
    helper.start();
    await new Promise((r) => setTimeout(r, 20));
    document.dispatchEvent(
      new KeyboardEvent('keydown', {
        code: 'KeyN',
        key: 'n',
        altKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(clicked).toHaveBeenCalledTimes(1);
    helper.stop();
    vi.unstubAllGlobals();
  });
});

describe('2026-12 x-web Base UI Popover 排期选择器', () => {
  const MONTH_LABELS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  /** 模拟 2026-12 x-web Base UI Popover SchedulePicker（无 role="dialog"、无原生 <select>） */
  function mountSchedulePopover(opts?: {
    year?: number;
    month?: number;
    selectedDay?: number;
    timeType?: 'time' | 'text';
    initialTime?: string;
    brokenNav?: boolean;
    disabledDays?: number[];
    confirmLabel?: string;
  }) {
    let year = opts?.year ?? 2026;
    let month = opts?.month ?? 12;
    let selected: { y: number; m: number; d: number } | null =
      opts?.selectedDay !== undefined ? { y: year, m: month, d: opts.selectedDay } : null;
    const disabledDays = new Set(opts?.disabledDays ?? []);
    const clicks = { schedule: 0, post: 0 };

    const portal = document.createElement('div');
    portal.setAttribute('data-base-ui-portal', '');
    const popup = document.createElement('div');
    popup.setAttribute('data-slot', 'popover-popup');
    popup.setAttribute('data-open', '');
    popup.innerHTML = `
      <div class="cal-header">
        <button type="button" aria-label="Previous month">‹</button>
        <div role="heading" class="cal-title"></div>
        <button type="button" aria-label="Next month">›</button>
      </div>
      <div role="grid" class="cal-grid"></div>
      <div class="time-row">
        <input type="${opts?.timeType ?? 'text'}" aria-label="Enter a time" value="${opts?.initialTime ?? '9:00 AM'}" />
      </div>
      <div class="footer">
        <button type="button" class="confirm-btn">${opts?.confirmLabel ?? 'Schedule'}</button>
      </div>
    `;
    portal.appendChild(popup);

    const titleEl = popup.querySelector('.cal-title')!;
    const gridEl = popup.querySelector('.cal-grid')!;
    const prevBtn = popup.querySelector<HTMLButtonElement>('[aria-label="Previous month"]')!;
    const nextBtn = popup.querySelector<HTMLButtonElement>('[aria-label="Next month"]')!;
    const timeInput = popup.querySelector<HTMLInputElement>('input')!;
    const confirmBtn = popup.querySelector<HTMLButtonElement>('.confirm-btn')!;
    confirmBtn.addEventListener('click', () => {
      clicks.schedule += 1;
    });

    const renderGrid = () => {
      titleEl.textContent = `${MONTH_LABELS[month - 1]} ${year}`;
      gridEl.replaceChildren();
      const daysInMonth = new Date(year, month, 0).getDate();
      for (let d = 1; d <= daysInMonth; d += 1) {
        const cell = document.createElement('div');
        cell.setAttribute('role', 'gridcell');
        const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        cell.setAttribute('data-date', iso);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = String(d);
        if (disabledDays.has(d)) {
          btn.disabled = true;
          cell.setAttribute('aria-disabled', 'true');
        }
        if (selected && selected.y === year && selected.m === month && selected.d === d) {
          cell.setAttribute('aria-selected', 'true');
        }
        btn.addEventListener('click', () => {
          if (btn.disabled) return;
          selected = { y: year, m: month, d };
          renderGrid();
        });
        cell.appendChild(btn);
        gridEl.appendChild(cell);
      }
    };

    prevBtn.addEventListener('click', () => {
      if (opts?.brokenNav) return;
      month -= 1;
      if (month < 1) {
        month = 12;
        year -= 1;
      }
      renderGrid();
    });
    nextBtn.addEventListener('click', () => {
      if (opts?.brokenNav) return;
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
      renderGrid();
    });
    renderGrid();

    // 额外放一个发帖框里的 Post 按钮，确保排期填充绝不误点
    const composer = document.createElement('div');
    composer.innerHTML = `
      <textarea aria-multiline="true" placeholder="What's happening?"></textarea>
      <button type="button" class="post-btn">Post</button>
    `;
    composer.querySelector('.post-btn')!.addEventListener('click', () => {
      clicks.post += 1;
    });
    document.body.replaceChildren(composer, portal);
    return { popup, timeInput, confirmBtn, clicks };
  }

  it('无 [role="dialog"] 与 <select> 时识别 Popover，跨月选日期并填 12 小时制时间，绝不点 Schedule/Post', async () => {
    const { popup, timeInput, clicks } = mountSchedulePopover({
      year: 2026,
      month: 12,
      selectedDay: 9,
      timeType: 'text',
      initialTime: '9:00 AM',
    });
    const popover = findSchedulePopover();
    expect(popover?.root).toBe(popup);

    const target = new Date(2027, 0, 15, 21, 30).getTime();
    expect(await fillScheduleFields(popup, target)).toBe(true);
    expect(timeInput.value).toBe('9:30 PM');
    expect(readSchedulePopover(findSchedulePopover()!)).toBe(target);
    expect(clicks.schedule).toBe(0);
    expect(clicks.post).toBe(0);
  });

  it('适配 <input type="time"> 的 24 小时制 Popover', async () => {
    const { popup, timeInput, clicks } = mountSchedulePopover({
      year: 2026,
      month: 12,
      selectedDay: 9,
      timeType: 'time',
      initialTime: '09:00',
    });
    const target = new Date(2026, 11, 20, 14, 5).getTime();
    expect(await fillScheduleFields(popup, target)).toBe(true);
    expect(timeInput.value).toBe('14:05');
    expect(readSchedulePopover(findSchedulePopover(popup)!)).toBe(target);
    expect(clicks.schedule).toBe(0);
    expect(clicks.post).toBe(0);
  });

  it('翻月失效或目标日禁用时立即安全降级返回 false（不死等、不误点）', async () => {
    const broken = mountSchedulePopover({
      year: 2026,
      month: 12,
      brokenNav: true,
    });
    expect(await fillScheduleFields(broken.popup, new Date(2027, 2, 10, 10, 0).getTime())).toBe(
      false,
    );
    expect(broken.clicks.schedule).toBe(0);
    expect(broken.clicks.post).toBe(0);

    const disabled = mountSchedulePopover({
      year: 2026,
      month: 12,
      disabledDays: [25],
    });
    expect(await fillScheduleFields(disabled.popup, new Date(2026, 11, 25, 10, 0).getTime())).toBe(
      false,
    );
    expect(disabled.clicks.schedule).toBe(0);
    expect(disabled.clicks.post).toBe(0);
  });

  it('无 data-date 时按中文月份标题与当月范围精确点击，不误点跨月首尾残余日期', async () => {
    const popup = document.createElement('div');
    popup.setAttribute('data-open', '');
    // 模拟 2026年12月：前面带 11/30，后面带 1/1，均无 data-date
    popup.innerHTML = `
      <div class="header"><span>2026年12月</span></div>
      <div role="grid">
        <div role="gridcell" data-outside-month="true"><button type="button">30</button></div>
        <div role="gridcell"><button type="button">1</button></div>
        <div role="gridcell"><button type="button">2</button></div>
        <div role="gridcell"><button type="button">15</button></div>
        <div role="gridcell"><button type="button">30</button></div>
        <div role="gridcell"><button type="button">31</button></div>
        <div role="gridcell" data-outside-month="true"><button type="button">1</button></div>
      </div>
      <input type="text" aria-label="Enter a time" value="10:00" />
      <button type="button">Schedule</button>
    `;
    const cells = [...popup.querySelectorAll('[role="gridcell"]')];
    for (const cell of cells) {
      cell.querySelector('button')!.addEventListener('click', () => {
        for (const c of cells) c.removeAttribute('aria-selected');
        cell.setAttribute('aria-selected', 'true');
      });
    }
    document.body.replaceChildren(popup);

    const target = new Date(2026, 11, 30, 18, 45).getTime();
    expect(await fillScheduleFields(popup, target)).toBe(true);
    // 选中的必须是当月的 30（索引 4），绝不是前面跨月的 30（索引 0）
    expect(cells[0]!.getAttribute('aria-selected')).toBeNull();
    expect(cells[4]!.getAttribute('aria-selected')).toBe('true');
    expect(readSchedulePopover(findSchedulePopover(popup)!)).toBe(target);
  });

  it('createComposeSchedule 识别锚定 button[aria-label="Schedule post"] 的 Popover 并挂载快捷栏与记录确认', async () => {
    const setMock = vi.fn(async () => undefined);
    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          set: setMock,
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      runtime: { onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    });

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.setAttribute('aria-label', 'Schedule post');
    let mounted: ReturnType<typeof mountSchedulePopover> | null = null;
    trigger.addEventListener('click', () => {
      mounted = mountSchedulePopover({
        year: 2026,
        month: 12,
        selectedDay: 9,
        timeType: 'time',
        initialTime: '09:00',
        confirmLabel: 'Update',
      });
      document.body.prepend(trigger);
    });
    document.body.replaceChildren(trigger);

    const helper = createComposeSchedule({
      getLanguage: () => 'en',
      getAccount: () => 'me',
      now: () => new Date(2026, 11, 9, 8, 0).getTime(),
    });
    helper.start();
    await new Promise((r) => setTimeout(r, 20));
    helper.openWithSlot();
    await new Promise((r) => setTimeout(r, 150));

    expect(mounted).not.toBeNull();
    expect(mounted!.popup.querySelector('[data-fs-sched-bar]')).not.toBeNull();
    // 自动填充后绝不替用户点击 Update / Post
    expect(mounted!.clicks.schedule).toBe(0);
    expect(mounted!.clicks.post).toBe(0);

    // 用户亲自点 Update 后记录 lastPick
    mounted!.confirmBtn.click();
    await new Promise((r) => setTimeout(r, 20));
    expect(setMock).toHaveBeenCalled();

    helper.stop();
    vi.unstubAllGlobals();
  });
});

describe('文章编辑器', () => {
  it('大纲读 h1 / h2 块', () => {
    document.body.innerHTML = `<div data-testid="composer">
      <h1 data-block="true">一</h1><div data-block="true">正文</div><h2 data-block="true">二</h2><h2 data-block="true"> </h2>
    </div>`;
    const outline = readOutline(document.querySelector('[data-testid="composer"]')!);
    expect(outline.map((o) => [o.level, o.text])).toEqual([
      [1, '一'],
      [2, '二'],
    ]);
  });

  it('粘贴走 X 编辑器自己的 paste 事件，带 HTML 和纯文本', () => {
    document.body.innerHTML = '<div data-testid="composer" contenteditable="true"></div>';
    const editor = document.querySelector('[data-testid="composer"]')!;
    let received: { html: string; text: string } | null = null;
    editor.addEventListener('paste', (event) => {
      const data = (event as ClipboardEvent).clipboardData!;
      received = { html: data.getData('text/html'), text: data.getData('text/plain') };
    });
    pasteHtml(editor, '<h2>x</h2>', 'x');
    expect(received).toEqual({ html: '<h2>x</h2>', text: 'x' });
  });

  it('2026-12 x-web Lexical 编辑器：识别 data-article-part 标题/正文、h1-h3 大纲、字数与安全 SVG 图标', async () => {
    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          set: vi.fn(async () => undefined),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      runtime: { onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    });
    window.history.pushState({}, '', '/compose/articles/edit/123456789/focus');
    document.documentElement.setAttribute('data-theme', 'light');
    document.body.style.backgroundColor = 'rgba(0, 0, 0, 0)';
    document.body.innerHTML = `
      <textarea data-article-part="title" placeholder="Add a title"></textarea>
      <div data-article-part="body">
        <div contenteditable="true">
          <h1>第一章</h1>
          <p>这是第一段正文内容 hello world</p>
          <h2>第二节</h2>
          <h3>第三级标题</h3>
          <p>🖼 图片 1：images/shot.png</p>
        </div>
      </div>`;
    const titleEl = document.querySelector<HTMLTextAreaElement>(
      'textarea[data-article-part="title"]',
    )!;
    titleEl.value = '我的长文标题';

    const bodyEl = document.querySelector('[data-article-part="body"] [contenteditable="true"]')!;
    expect(readOutline(bodyEl).map((item) => [item.level, item.text])).toEqual([
      [1, '第一章'],
      [2, '第二节'],
      [3, '第三级标题'],
    ]);

    const helper = createArticleHelper({ getLanguage: () => 'zh' });
    helper.start();
    try {
      const panel = document.getElementById('feedsieve-article-panel')!;
      expect(panel).not.toBeNull();
      // 透明 body + html[data-theme="light"] 必须通过 data-feedsieve-theme 切到浅色令牌，不落回暗色兜底
      expect(document.documentElement.getAttribute('data-feedsieve-theme')).toBe('light');
      const articleCss = document.getElementById('feedsieve-article-styles')?.textContent ?? '';
      expect(articleCss).toContain('--fs-tone-bg: #f7f7f5;');
      expect(articleCss).toContain('--fs-z-floating');
      expect(articleCss).toContain('--fs-z-toast');
      expect(articleCss).not.toContain('--fs-tone-z-dock, 40');
      expect(articleCss).not.toContain('--fs-tone-z-toast, 70');
      expect(panel.querySelector('.fs-ap-head-row')).not.toBeNull();
      expect(panel.querySelector('.fs-ap-stats')).not.toBeNull();

      // 字数统计不为 0，大纲含 3 项且点击跳转触发 scrollIntoView 与高亮
      expect(panel.querySelector('.fs-ap-stats')?.textContent).not.toMatch(/^0 字/);
      const outlineButtons = panel.querySelectorAll('ol li button');
      expect(outlineButtons).toHaveLength(3);
      const h3 = bodyEl.querySelector('h3')!;
      const scrollSpy = vi.fn();
      h3.scrollIntoView = scrollSpy;
      (outlineButtons[2] as HTMLButtonElement).click();
      expect(scrollSpy).toHaveBeenCalled();
      expect(h3.classList.contains('fs-ap-flash')).toBe(true);

      // 复制 Markdown 触发的 toast 与 .fs-toast 统一：带 aria-live="polite" 并清掉旧 .fs-toast
      const existingToast = document.createElement('div');
      existingToast.className = 'fs-toast';
      existingToast.textContent = 'old';
      document.body.append(existingToast);
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: vi.fn(async () => undefined) },
      });
      panel.querySelector<HTMLButtonElement>('button[data-fs-ap-action="copy"]')!.click();
      await new Promise((r) => setTimeout(r, 0));
      const articleToast = document.getElementById('feedsieve-article-toast');
      expect(articleToast).not.toBeNull();
      expect(articleToast?.classList.contains('fs-toast')).toBe(true);
      expect(articleToast?.getAttribute('aria-live')).toBe('polite');
      expect(document.querySelectorAll('.fs-toast')).toHaveLength(1);

      // 4 处按钮图标均为 SVG DOM API（createElementNS）创建，含正确 SVG namespace 与子节点
      const svgs = [...panel.querySelectorAll('svg')];
      expect(svgs).toHaveLength(4);
      for (const svg of svgs) {
        expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg');
        expect(svg.children.length).toBeGreaterThan(0);
      }
    } finally {
      helper.stop();
      document.documentElement.removeAttribute('data-theme');
      document.documentElement.removeAttribute('data-feedsieve-theme');
      document.body.style.backgroundColor = '';
      window.history.pushState({}, '', '/');
      vi.unstubAllGlobals();
    }
  });

  it('排期快捷栏重复刷新时不重建未变化的按钮、不丢失键盘焦点', async () => {
    const dialog = scheduleDialog();
    dialog.insertAdjacentHTML('beforeend', '<button type="button">确认</button>');
    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          set: vi.fn(async () => undefined),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      runtime: { onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    });
    const schedule = createComposeSchedule({
      getLanguage: () => 'zh',
      getAccount: () => 'alice',
      now: () => new Date(2026, 10, 1, 9, 0).getTime(),
    });
    schedule.start();
    try {
      await new Promise((r) => setTimeout(r, 40));
      const bar = dialog.querySelector<HTMLElement>('[data-fs-sched-bar]')!;
      expect(bar).not.toBeNull();
      const plus1Btn = bar.querySelector<HTMLButtonElement>('button[data-fs-sched-key="plus1"]')!;
      expect(plus1Btn).not.toBeNull();
      plus1Btn.focus();
      expect(document.activeElement).toBe(plus1Btn);

      // 点击 +1 小时触发 fill -> renderBar：状态签名未变时按钮实例不被替换，焦点不丢
      plus1Btn.click();
      await new Promise((r) => setTimeout(r, 40));
      const plus1After = bar.querySelector<HTMLButtonElement>('button[data-fs-sched-key="plus1"]')!;
      expect(plus1After).toBe(plus1Btn);
      expect(document.activeElement).toBe(plus1Btn);
    } finally {
      schedule.stop();
      vi.unstubAllGlobals();
    }
  });

  it('detectArticleTheme 优先读 data-theme、跳过 rgba(0, 0, 0, 0) 透明色，最后回退 matchMedia', () => {
    const origMatchMedia = window.matchMedia;
    const setSystemDark = (dark: boolean) => {
      window.matchMedia = vi.fn().mockReturnValue({
        matches: dark,
        media: '(prefers-color-scheme: dark)',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      });
    };

    try {
      // 1. data-theme 最高优先级（即使 body 是透明 rgba(0, 0, 0, 0) 且系统暗色）
      setSystemDark(true);
      document.documentElement.setAttribute('data-theme', 'light');
      document.body.style.backgroundColor = 'rgba(0, 0, 0, 0)';
      expect(detectArticleTheme()).toBe('light');

      document.documentElement.setAttribute('data-theme', 'dark');
      document.body.style.backgroundColor = 'rgb(255, 255, 255)';
      expect(detectArticleTheme()).toBe('dark');

      // 2. 无 data-theme：body 透明时跳过并读取 html 浅色背景
      document.documentElement.removeAttribute('data-theme');
      document.body.removeAttribute('data-theme');
      document.body.style.backgroundColor = 'rgba(0, 0, 0, 0)';
      document.documentElement.style.backgroundColor = 'rgb(255, 255, 255)';
      expect(detectArticleTheme()).toBe('light');

      // 3. body 与 html 均透明时回退 matchMedia
      document.documentElement.style.backgroundColor = 'rgba(0, 0, 0, 0)';
      setSystemDark(false);
      expect(detectArticleTheme()).toBe('light');
      setSystemDark(true);
      expect(detectArticleTheme()).toBe('dark');
    } finally {
      document.documentElement.removeAttribute('data-theme');
      document.body.removeAttribute('data-theme');
      document.documentElement.style.backgroundColor = '';
      document.body.style.backgroundColor = '';
      window.matchMedia = origMatchMedia;
    }
  });

  it('2026-12-31 Base UI 日历：纯 <button> 月份标题、仅响应 pointerdown 的跨年翻月选日、以及失败提示不被 checkConflict 抹掉', async () => {
    const portal = document.createElement('div');
    portal.setAttribute('data-base-ui-portal', '');
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');

    let displayedYear = 2026;
    let displayedMonth = 12;
    let selectedIso = '2026-12-31';

    const monthBtn = document.createElement('button');
    monthBtn.type = 'button';
    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.setAttribute('aria-label', '下个月');
    const grid = document.createElement('div');
    grid.setAttribute('role', 'grid');
    const timeInput = document.createElement('input');
    timeInput.type = 'time';
    timeInput.setAttribute('aria-label', '输入时间');
    timeInput.value = '18:00';

    const renderCalendar = (): void => {
      const label = `${displayedYear}年${displayedMonth}月`;
      monthBtn.textContent = label;
      monthBtn.setAttribute('aria-label', label);
      const entries =
        displayedYear === 2026 && displayedMonth === 12
          ? [{ iso: '2026-12-31', day: '31', label: '2026年12月31日星期四', disabled: false }]
          : [
              { iso: '2026-12-31', day: '31', label: '2026年12月31日星期四', disabled: true },
              { iso: '2027-01-01', day: '1', label: '2027年1月1日星期五', disabled: false },
            ];
      grid.replaceChildren(
        ...entries.map((entry) => {
          const cell = document.createElement('div');
          cell.setAttribute('role', 'gridcell');
          cell.setAttribute('aria-selected', selectedIso === entry.iso ? 'true' : 'false');
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = entry.day;
          btn.setAttribute('aria-label', entry.label);
          if (entry.disabled) btn.disabled = true;
          // 模拟 2026-12-31 X Base UI 日历：孤立 click 不切换，必须收到 pointerdown/mousedown
          let pointerArmed = false;
          btn.addEventListener('pointerdown', () => {
            pointerArmed = true;
          });
          btn.addEventListener('mousedown', () => {
            pointerArmed = true;
          });
          btn.addEventListener('click', () => {
            if (!pointerArmed || btn.disabled) return;
            pointerArmed = false;
            selectedIso = entry.iso;
            renderCalendar();
          });
          cell.appendChild(btn);
          return cell;
        }),
      );
    };

    nextBtn.addEventListener('click', () => {
      displayedYear = 2027;
      displayedMonth = 1;
      // 模拟 2026-12-31 x-web 翻月过渡动画：短暂并存旧月网格与新月网格，60ms 后旧网格卸载
      const staleGrid = grid.cloneNode(true) as HTMLDivElement;
      dialog.insertBefore(staleGrid, grid);
      renderCalendar();
      setTimeout(() => staleGrid.remove(), 60);
    });
    renderCalendar();
    dialog.append(monthBtn, nextBtn, grid, timeInput);
    portal.appendChild(dialog);
    document.body.replaceChildren(portal);

    const targetAt = new Date(2027, 0, 1, 18, 25).getTime();
    const ok = await fillScheduleFields(dialog, targetAt);
    expect(ok).toBe(true);
    expect(selectedIso).toBe('2027-01-01');
    expect(timeInput.value).toBe('18:25');

    // 验证 fill() 失败时提示不会被 60ms 后的 checkConflict 清空
    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          set: vi.fn(async () => undefined),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      runtime: { onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    });
    const fixedNow = new Date(2026, 11, 31, 18, 0).getTime();
    const schedule = createComposeSchedule({
      getLanguage: () => 'zh',
      getAccount: () => 'alice',
      now: () => fixedNow,
    });
    schedule.start();
    try {
      await new Promise((r) => setTimeout(r, 50));
      timeInput.readOnly = true;
      const bar = dialog.querySelector<HTMLElement>('[data-fs-sched-bar]');
      expect(bar).not.toBeNull();
      const plus1 = [...bar!.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('+1 小时'),
      );
      expect(plus1).toBeDefined();
      plus1!.click();
      await new Promise((r) => setTimeout(r, 150));
      expect(bar!.querySelector('.fs-sched-warn')?.textContent).toBe('没填上，请手动选择');
    } finally {
      schedule.stop();
      vi.unstubAllGlobals();
    }
  });
});
