// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  extractArticleImages,
  insertLocalImages,
  matchImageFiles,
  readImageSlots,
} from './article-images';

function editorWith(blocks: string[]): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = blocks
    .map((text) => `<div data-block="true"><span data-text="true">${text}</span></div>`)
    .join('');
  return host;
}

describe('文章本地图片', () => {
  it('按正文顺序认出占位段（普通段落不算）', () => {
    const host = editorWith([
      '第一段',
      '🖼 图片 1：images/foo.png · 双链图',
      '🖼 图片 2：bar.png',
      '普通段落',
    ]);
    const slots = readImageSlots(host);
    expect(slots.map((slot) => [slot.index, slot.src, slot.name])).toEqual([
      [1, 'images/foo.png', 'foo.png'],
      [2, 'bar.png', 'bar.png'],
    ]);
    expect(slots[0]?.block).toBe(host.querySelectorAll('[data-block="true"]')[1]);
  });

  it('选中的文件按文件名配对，名字对不上的按顺序补位', () => {
    const slots = [{ name: 'foo.png' }, { name: 'BAR.PNG' }, { name: '没选到.png' }];
    const files = [{ name: 'bar.png' }, { name: 'foo.png' }, { name: '随手改名.jpg' }];
    expect(matchImageFiles(slots, files)).toEqual([1, 0, 2]);
    expect(matchImageFiles(slots, [])).toEqual([null, null, null]);
    expect(matchImageFiles([{ name: 'a.png' }], [{ name: 'b.png' }, { name: 'c.png' }])).toEqual([
      0,
    ]);
  });

  it('没选到对应文件时不动编辑器，只报 unmatched', async () => {
    const host = editorWith(['🖼 图片 1：foo.png', '🖼 图片 2：bar.png']);
    const result = await insertLocalImages({
      host,
      files: [],
      slots: readImageSlots(host),
      sleep: async () => {},
    });
    expect(result).toEqual({ inserted: 0, failed: 0, unmatched: 2, remaining: 2 });
  });

  it('2026-12 x-web Lexical 正文：识别语义块占位符并提取 figure/img 图片', async () => {
    const wrapper = document.createElement('div');
    wrapper.setAttribute('data-article-part', 'body');
    wrapper.innerHTML = `
      <div contenteditable="true">
        <h1>标题</h1>
        <p><span data-lexical-text="true">🖼 图片 1：assets/demo.png · 示例图</span></p>
        <figure>
          <img src="https://pbs.twimg.com/media/existing.jpg" alt="已插入图" />
          <figcaption>图注说明</figcaption>
        </figure>
        <blockquote><p>🖼 图片 2：quote.jpg</p></blockquote>
      </div>`;
    document.body.replaceChildren(wrapper);
    const body = wrapper.querySelector<HTMLElement>('[contenteditable="true"]')!;

    const slots = readImageSlots(body);
    expect(slots.map((s) => [s.index, s.src, s.name])).toEqual([
      [1, 'assets/demo.png', 'demo.png'],
      [2, 'quote.jpg', 'quote.jpg'],
    ]);

    const images = extractArticleImages(body);
    expect(images.map((i) => ({ src: i.src, alt: i.alt, caption: i.caption }))).toEqual([
      {
        src: 'https://pbs.twimg.com/media/existing.jpg',
        alt: '已插入图',
        caption: '图注说明',
      },
    ]);

    // 模拟 Lexical 粘贴图片后插入新 figure，并响应 Backspace 清空占位段
    body.addEventListener('paste', () => {
      const fig = document.createElement('figure');
      fig.innerHTML = '<img src="https://pbs.twimg.com/media/new.png" alt="new" />';
      body.insertBefore(fig, slots[0]!.block);
    });
    body.addEventListener('keydown', (event) => {
      if (event.key === 'Backspace') {
        slots[0]!.block.textContent = '';
      }
    });

    const result = await insertLocalImages({
      host: body,
      files: [new File(['img'], 'demo.png', { type: 'image/png' })],
      slots,
      sleep: async () => {},
      uploadTimeoutMs: 500,
    });
    expect(result).toEqual({ inserted: 1, failed: 0, unmatched: 1, remaining: 1 });
    expect(extractArticleImages(body)).toHaveLength(2);
  });

  it('Lexical 首段与末段清理空占位块时绝不越界爬出 host（不误把外部工具栏/底栏当成相邻段落）', async () => {
    // 场景 1：首段是图片占位符，host 前面紧贴着编辑页外部的 <div> 工具栏（无图片）
    // 期望：占位段清空后，由于在 host 内前面没有任何段落（不越界看外部工具栏），
    // 删除空段应发 Delete 并进下一段，而不是发 Backspace。
    document.body.innerHTML = `
      <div class="external-toolbar">Toolbar</div>
      <div data-article-part="body" contenteditable="true">
        <p>🖼 图片 1：first.png</p>
        <p>后一段正文</p>
      </div>
      <div class="external-footer">Footer</div>`;
    const firstHost = document.querySelector<HTMLElement>('[contenteditable="true"]')!;
    const firstSlots = readImageSlots(firstHost);
    const firstKeys: string[] = [];
    firstHost.addEventListener('paste', () => {
      // 模拟图片插到首段之后（让占位段保持首段位置），验证 previous 不越界
      const fig = document.createElement('figure');
      fig.innerHTML = '<img src="https://pbs.twimg.com/media/first.png" alt="first" />';
      firstHost.appendChild(fig);
    });
    firstHost.addEventListener('keydown', (event) => {
      firstKeys.push(event.key);
      if (event.key === 'Backspace') firstSlots[0]!.block.textContent = '';
    });

    await insertLocalImages({
      host: firstHost,
      files: [new File(['a'], 'first.png', { type: 'image/png' })],
      slots: firstSlots,
      sleep: async () => {},
      uploadTimeoutMs: 500,
    });
    // 第 1 次 Backspace 清空文字；随后 removeEmptyBlock 应发 Delete（绝非第二次 Backspace）
    expect(firstKeys).toEqual(['Backspace', 'Delete']);

    // 场景 2：末段是图片占位符，图片插在它前面（<figure>），host 后面紧贴外部 <div> 底栏
    // 期望：previous 是 <figure>（不可 Backspace），next 在 host 内为 null（不越界看外部底栏），
    // removeEmptyBlock 不再发 Backspace 也不发 Delete。
    document.body.innerHTML = `
      <div class="external-toolbar">Toolbar</div>
      <div data-article-part="body" contenteditable="true">
        <p>🖼 图片 1：last.png</p>
      </div>
      <div class="external-footer">Footer</div>`;
    const lastHost = document.querySelector<HTMLElement>('[contenteditable="true"]')!;
    const lastSlots = readImageSlots(lastHost);
    const lastKeys: string[] = [];
    lastHost.addEventListener('paste', () => {
      const fig = document.createElement('figure');
      fig.innerHTML = '<img src="https://pbs.twimg.com/media/last.png" alt="last" />';
      lastHost.insertBefore(fig, lastSlots[0]!.block);
    });
    lastHost.addEventListener('keydown', (event) => {
      lastKeys.push(event.key);
      if (event.key === 'Backspace') lastSlots[0]!.block.textContent = '';
    });

    await insertLocalImages({
      host: lastHost,
      files: [new File(['b'], 'last.png', { type: 'image/png' })],
      slots: lastSlots,
      sleep: async () => {},
      uploadTimeoutMs: 500,
    });
    // 仅有清空占位文字的那 1 次 Backspace；不会越界拿外部 footer 发 Delete，也不会 Backspace 误删前面图片
    expect(lastKeys).toEqual(['Backspace']);
  });
});
