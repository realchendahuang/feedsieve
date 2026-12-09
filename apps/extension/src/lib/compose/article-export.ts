/**
 * X 文章编辑器当前内容 → Markdown / 纯文本：「复制为 Markdown」、字数统计与本机备份共用。
 *
 * - 旧版 Draft.js（2026-10-31 实测）：每段是 `[data-block="true"]`，标签 / class 表示类型
 *   （h1 = 标题、h2 = 副标题、`longform-unordered-list-item`、`longform-ordered-list-item`、blockquote、
 *   其余是正文）；段里的文字在 `span[data-offset-key]`，加粗 / 斜体 / 删除线写在它的 style 上，
 *   链接是包在外面的 `<a href>`。
 * - 2026-12 x-web Lexical：正文容器为 `[data-article-part="body"] [contenteditable="true"]`，
 *   无 `[data-block="true"]` / `span[data-offset-key]`，按语义块级子节点
 *   （`h1, h2, h3, p, blockquote, ul, ol, pre, figure`）遍历。
 */

const SEMANTIC_BLOCK_TAGS = new Set([
  'H1',
  'H2',
  'H3',
  'P',
  'BLOCKQUOTE',
  'UL',
  'OL',
  'PRE',
  'FIGURE',
]);

/**
 * 读取文章正文里的顶层块节点：
 * - 存在 Draft.js `[data-block="true"]` 时保持原行为返回全部 Draft 块；
 * - 否则按 Lexical 语义块级子节点遍历，不重复进入已匹配语义块的子节点（避免 blockquote>p 或嵌套列表重复）。
 */
export function readArticleBlocks(root: ParentNode): Element[] {
  const draftBlocks = [...root.querySelectorAll('[data-block="true"]')];
  if (draftBlocks.length > 0) return draftBlocks;

  const container =
    root instanceof Element &&
    !root.matches('[contenteditable="true"]') &&
    root.querySelector('[contenteditable="true"]')
      ? root.querySelector('[contenteditable="true"]')!
      : root;

  const blocks: Element[] = [];
  const collect = (parent: ParentNode): void => {
    for (const child of parent.children) {
      if (SEMANTIC_BLOCK_TAGS.has(child.tagName)) {
        blocks.push(child);
      } else if (child.children.length > 0) {
        const before = blocks.length;
        collect(child);
        if (
          blocks.length === before &&
          child.tagName === 'DIV' &&
          ((child.textContent ?? '').trim() !== '' || child.querySelector('img') !== null)
        ) {
          blocks.push(child);
        }
      } else if (child.tagName === 'DIV' && (child.textContent ?? '').trim() !== '') {
        blocks.push(child);
      }
    }
  };
  collect(container);
  return blocks;
}

function escapeMarkdown(text: string): string {
  return text.replace(/([\\`*_[\]])/g, '\\$1');
}

function wrapMarks(
  text: string,
  opts: { bold?: boolean; italic?: boolean; strike?: boolean },
): string {
  if (!text.trim()) return text;
  // 记号要贴着文字，首尾空白放在外面
  const lead = /^\s*/.exec(text)![0];
  const tail = /\s*$/.exec(text)![0];
  let core = text.slice(lead.length, text.length - tail.length);
  if (opts.strike) core = `~~${core}~~`;
  if (opts.italic) core = `*${core}*`;
  if (opts.bold) core = `**${core}**`;
  return lead + core + tail;
}

function wrap(text: string, style: string): string {
  return wrapMarks(text, {
    strike: /line-through/.test(style),
    italic: /italic/.test(style),
    bold: /bold|font-weight:\s*[6-9]00/.test(style),
  });
}

function formatInlineCode(raw: string): string {
  const clean = raw.replace(/\u200b/g, '');
  if (!clean) return '';
  if (!clean.includes('`')) return `\`${clean}\``;
  return `\`\` ${clean} \`\``;
}

function inlineMarkdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return escapeMarkdown(node.textContent ?? '');
  if (!(node instanceof Element)) return '';
  const tag = node.tagName;
  if (tag === 'BR') return '\n';
  if (tag === 'A') {
    const href = node.getAttribute('href') ?? '';
    const label = [...node.childNodes].map(inlineMarkdown).join('');
    return /^(https?:|mailto:)/i.test(href) ? `[${label}](${href})` : label;
  }
  if (tag === 'CODE') {
    return formatInlineCode(node.textContent ?? '');
  }
  if (tag === 'IMG') {
    const src = (node.getAttribute('src') ?? '').trim();
    if (!/^https?:/i.test(src)) return '';
    const alt = escapeMarkdown((node.getAttribute('alt') ?? '').replace(/\u200b/g, '').trim());
    return `![${alt}](${src})`;
  }
  if (tag === 'STRONG' || tag === 'B') {
    return wrapMarks([...node.childNodes].map(inlineMarkdown).join(''), { bold: true });
  }
  if (tag === 'EM' || tag === 'I') {
    return wrapMarks([...node.childNodes].map(inlineMarkdown).join(''), { italic: true });
  }
  if (tag === 'S' || tag === 'DEL' || tag === 'STRIKE') {
    return wrapMarks([...node.childNodes].map(inlineMarkdown).join(''), { strike: true });
  }
  if (node.matches('span[data-offset-key]') && node.querySelector('[data-text="true"]')) {
    return wrap(escapeMarkdown(node.textContent ?? ''), node.getAttribute('style') ?? '');
  }
  const inner = [...node.childNodes].map(inlineMarkdown).join('');
  if (tag === 'SPAN') {
    const style = node.getAttribute('style') ?? '';
    if (style) {
      return wrapMarks(inner, {
        strike: /line-through/.test(style) && !node.closest('s, del, strike'),
        italic: /italic/.test(style) && !node.closest('em, i'),
        bold: /bold|font-weight:\s*[6-9]00/.test(style) && !node.closest('strong, b'),
      });
    }
  }
  return inner;
}

type BlockKind = 'h1' | 'h2' | 'h3' | 'ul' | 'ol' | 'quote' | 'p';

function kindOf(block: Element): BlockKind {
  const tag = block.tagName;
  const cls = block.className;
  if (tag === 'H1' || /header-one/.test(cls)) return 'h1';
  if (tag === 'H2' || /header-two/.test(cls)) return 'h2';
  if (tag === 'H3' || /header-three/.test(cls)) return 'h3';
  if (/unordered-list-item/.test(cls)) return 'ul';
  if (/ordered-list-item/.test(cls)) return 'ol';
  if (tag === 'BLOCKQUOTE' || /blockquote/.test(cls)) return 'quote';
  return 'p';
}

/** 列表缩进：Draft 用 public-DraftStyleDefault-depthN 表示层级 */
function depthOf(block: Element): number {
  const match = /DraftStyleDefault-depth(\d)/.exec(block.className);
  return match ? Number(match[1]) : 0;
}

function listToMarkdown(list: Element, depth = 0): string[] {
  const ordered = list.tagName === 'OL';
  const lines: string[] = [];
  let counter = 0;
  for (const child of list.children) {
    if (child.tagName === 'UL' || child.tagName === 'OL') {
      lines.push(...listToMarkdown(child, depth + 1));
      continue;
    }
    if (child.tagName !== 'LI') continue;
    const nestedLists: Element[] = [];
    const ownParts: string[] = [];
    for (const part of child.childNodes) {
      if (part instanceof Element && (part.tagName === 'UL' || part.tagName === 'OL')) {
        nestedLists.push(part);
      } else {
        ownParts.push(inlineMarkdown(part));
      }
    }
    const ownText = ownParts
      .join('')
      .replace(/\u200b/g, '')
      .trim();
    if (ownText) {
      const indent = '  '.repeat(depth);
      if (ordered) {
        counter += 1;
        lines.push(`${indent}${counter}. ${ownText}`);
      } else {
        lines.push(`${indent}- ${ownText}`);
      }
    }
    for (const nested of nestedLists) {
      lines.push(...listToMarkdown(nested, depth + 1));
    }
  }
  return lines;
}

function listToPlainLines(list: Element): string[] {
  const lines: string[] = [];
  for (const child of list.children) {
    if (child.tagName === 'UL' || child.tagName === 'OL') {
      lines.push(...listToPlainLines(child));
      continue;
    }
    if (child.tagName !== 'LI') continue;
    const own: string[] = [];
    const nestedLists: Element[] = [];
    for (const part of child.childNodes) {
      if (part instanceof Element && (part.tagName === 'UL' || part.tagName === 'OL')) {
        nestedLists.push(part);
      } else {
        own.push(part.textContent ?? '');
      }
    }
    const text = own
      .join('')
      .replace(/\u200b/g, '')
      .trim();
    if (text) lines.push(text);
    for (const nested of nestedLists) lines.push(...listToPlainLines(nested));
  }
  return lines;
}

function codeBlockToMarkdown(pre: Element): string {
  const code = pre.querySelector('code') ?? pre;
  const langSource = `${code.className} ${pre.className} ${pre.getAttribute('data-highlight-language') ?? ''} ${code.getAttribute('data-highlight-language') ?? ''}`;
  const langMatch = /(?:^|\s)(?:language-|lang-)([a-z0-9_+-]+)/i.exec(langSource);
  const attrLang =
    pre.getAttribute('data-highlight-language') ?? code.getAttribute('data-highlight-language');
  const lang = (langMatch?.[1] ?? attrLang ?? '').trim();
  const body = (code.textContent ?? '').replace(/\u200b/g, '').replace(/\n$/, '');
  const fence = body.includes('```') ? '~~~~' : '```';
  return `${fence}${lang}\n${body}\n${fence}`;
}

function figureToMarkdown(figure: Element): string | null {
  const img = figure.querySelector('img');
  const caption = (figure.querySelector('figcaption')?.textContent ?? '')
    .replace(/\u200b/g, '')
    .trim();
  const src = (img?.getAttribute('src') ?? '').trim();
  const alt = (img?.getAttribute('alt') ?? '').replace(/\u200b/g, '').trim();
  if (img && /^https?:/i.test(src)) {
    const label = escapeMarkdown(alt || caption);
    const md = `![${label}](${src})`;
    if (caption && alt && caption !== alt) return `${md}\n*${escapeMarkdown(caption)}*`;
    return md;
  }
  return caption ? escapeMarkdown(caption) : null;
}

/** 文章正文 → 纯文本（兼容 Draft.js 与 2026-12 x-web Lexical，供字数统计与纯文本导出）。 */
export function articleToPlainText(editor: Element): string {
  const draftBlocks = [...editor.querySelectorAll('[data-block="true"]')];
  if (draftBlocks.length > 0) {
    return draftBlocks.map((b) => (b.textContent ?? '').replace(/\u200b/g, '')).join('\n');
  }
  const lines: string[] = [];
  for (const block of readArticleBlocks(editor)) {
    switch (block.tagName) {
      case 'UL':
      case 'OL':
        lines.push(...listToPlainLines(block));
        break;
      case 'BLOCKQUOTE': {
        const inner = [...block.querySelectorAll('p')];
        if (inner.length > 0) {
          for (const p of inner) {
            const text = (p.textContent ?? '').replace(/\u200b/g, '').trim();
            if (text) lines.push(text);
          }
        } else {
          const text = (block.textContent ?? '').replace(/\u200b/g, '').trim();
          if (text) lines.push(text);
        }
        break;
      }
      case 'FIGURE': {
        const caption = (block.querySelector('figcaption')?.textContent ?? '')
          .replace(/\u200b/g, '')
          .trim();
        if (caption) lines.push(caption);
        break;
      }
      default: {
        const text = (block.textContent ?? '').replace(/\u200b/g, '');
        if (text.trim()) lines.push(text);
        break;
      }
    }
  }
  return lines.join('\n');
}

export function articleToMarkdown(editor: Element, title = ''): string {
  const out: string[] = [];
  if (title.trim()) out.push(`# ${title.trim()}`);
  const draftBlocks = [...editor.querySelectorAll('[data-block="true"]')];
  if (draftBlocks.length > 0) {
    let previous: BlockKind | null = null;
    let counter = 0;
    for (const block of draftBlocks) {
      const kind = kindOf(block);
      const text = inlineMarkdown(block).replace(/\u200b/g, '');
      if (kind !== 'ol') counter = 0;
      const indent = '  '.repeat(depthOf(block));
      let line: string;
      switch (kind) {
        case 'h1':
          line = `## ${text.trim()}`;
          break;
        case 'h2':
          line = `### ${text.trim()}`;
          break;
        case 'h3':
          line = `#### ${text.trim()}`;
          break;
        case 'ul':
          line = `${indent}- ${text.trim()}`;
          break;
        case 'ol':
          counter += 1;
          line = `${indent}${counter}. ${text.trim()}`;
          break;
        case 'quote':
          line = text
            .split('\n')
            .map((part) => `> ${part}`)
            .join('\n');
          break;
        default:
          // 段内软换行用行尾两个空格保住
          line = text.split('\n').join('  \n');
      }
      if (kind === 'p' && !text.trim()) {
        previous = kind;
        continue;
      }
      // 同一个列表的项之间不空行，其余段落之间空一行
      const sameList = (kind === 'ul' || kind === 'ol') && previous === kind;
      out.push(sameList ? `\n${line}` : `\n\n${line}`);
      previous = kind;
    }
    return out.join('').replace(/^\n+/, '').trim() + '\n';
  }

  for (const block of readArticleBlocks(editor)) {
    let chunk: string | null = null;
    switch (block.tagName) {
      case 'H1': {
        const text = inlineMarkdown(block)
          .replace(/\u200b/g, '')
          .trim();
        if (text) chunk = `## ${text}`;
        break;
      }
      case 'H2': {
        const text = inlineMarkdown(block)
          .replace(/\u200b/g, '')
          .trim();
        if (text) chunk = `### ${text}`;
        break;
      }
      case 'H3': {
        const text = inlineMarkdown(block)
          .replace(/\u200b/g, '')
          .trim();
        if (text) chunk = `#### ${text}`;
        break;
      }
      case 'UL':
      case 'OL': {
        const lines = listToMarkdown(block, 0);
        if (lines.length > 0) chunk = lines.join('\n');
        break;
      }
      case 'BLOCKQUOTE': {
        const innerPs = [...block.querySelectorAll('p')];
        const raw =
          innerPs.length > 0
            ? innerPs
                .map((p) =>
                  inlineMarkdown(p)
                    .replace(/\u200b/g, '')
                    .replace(/^\n+|\n+$/g, ''),
                )
                .filter((s) => s.trim() !== '')
                .join('\n')
            : inlineMarkdown(block)
                .replace(/\u200b/g, '')
                .replace(/^\n+|\n+$/g, '');
        if (raw.trim()) {
          chunk = raw
            .split('\n')
            .map((part) => `> ${part}`)
            .join('\n');
        }
        break;
      }
      case 'PRE':
        chunk = codeBlockToMarkdown(block);
        break;
      case 'FIGURE':
        chunk = figureToMarkdown(block);
        break;
      default: {
        const text = inlineMarkdown(block)
          .replace(/\u200b/g, '')
          .replace(/^\n+|\n+$/g, '');
        if (text.trim()) chunk = text.split('\n').join('  \n');
        break;
      }
    }
    if (chunk !== null) out.push(`\n\n${chunk}`);
  }
  return out.join('').replace(/^\n+/, '').trim() + '\n';
}
