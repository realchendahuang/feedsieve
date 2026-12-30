/**
 * OG 分享卡模板（1200×630 PNG）：公示站各页面分享到 X、微信等平台时的预览图。
 * 本文件是纯模板层（无 IO，可单测）；光栅化与取数路由在 og-render.ts。
 * 为什么必须是 PNG：X/微信等平台不渲染 SVG 格式的 og:image——/assets/avatar.png
 * 等只服务于头像，分享预览一律走这里输出的 PNG。
 * 配色沿用公示站令牌：深色纸底 #0a0a0a、墨色 #f7f7f5、黄框金 #d4a017。
 */
export const OG_W = 1200;
export const OG_H = 630;
const PAD = 80;
/** 内容区宽度（左右各留 PAD） */
const CONTENT_W = OG_W - PAD * 2;
const LINE = '#2a2a2e';
const INK = '#f7f7f5';
const MIST = '#9a9a9f';
const SUBTLE = '#d0d0d0';
const GOLD = '#d4a017';
const FONT = 'Noto Sans SC';

/** 卡面 logo（ASSETS 里的 FeedSieve 头像转 data URI）：href 内嵌图，aspect 为宽高比 */
export interface OgLogo {
  href: string;
  aspect: number;
}

const CJK_RE = /^[\u2E80-\u9FFF\u3000-\u303F\uF900-\uFAFF\uFF00-\uFFEF]$/;

/**
 * 估宽：CJK 与全角按 1em，数字/大写 0.62，小写 0.52，空格 0.3，其余标点 0.32。
 * SVG 文本没有自动换行/截断，超宽全靠模板层预算。
 */
function textW(s: string, size: number): number {
  let em = 0;
  for (const ch of s) {
    if (CJK_RE.test(ch)) em += 1;
    else if (/[A-Z0-9@#%&WM]/.test(ch)) em += 0.62;
    else if (/[a-z]/.test(ch)) em += 0.52;
    else if (ch === ' ') em += 0.3;
    else em += 0.32;
  }
  return em * size;
}

/**
 * 按可用宽度贪心折行（最多 maxLines 行；放不下时最后一行补省略号）。
 * OG 卡没有自动换行，锐评最长 60 个汉字，单行放不下，所以给两行。
 */
export function wrapLines(s: string, maxW: number, size: number, maxLines: number): string[] {
  const chars = Array.from(s);
  const lines: string[] = [];
  let rest = chars;
  while (rest.length && lines.length < maxLines) {
    let take = rest.length;
    while (take > 1 && textW(rest.slice(0, take).join(''), size) > maxW - size) take -= 1;
    const line = rest.slice(0, take).join('');
    rest = rest.slice(take);
    lines.push(line);
  }
  if (rest.length) {
    const last = lines[maxLines - 1] ?? '';
    lines[maxLines - 1] = truncate(last + '…', maxW, size);
  }
  return lines;
}

/** 超宽截断：留出一个省略号的宽度 */
export function truncate(s: string, maxW: number, size: number): string {
  if (textW(s, size) <= maxW) return s;
  const chars = Array.from(s);
  while (chars.length > 1 && textW(chars.join(''), size) > maxW - size) chars.pop();
  return chars.join('') + '…';
}

export const SITE_URL_TEXT = 'feedsieve.win';

const linearGradient = `<linearGradient id="ogacc" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#78350f"/><stop offset="1" stop-color="#fbbf24"/></linearGradient>`;

/** 卡面骨架：底色 + 信号金辉光 + 内描边框 + 头像 logo，共用给全部卡面 */
function frame(logo: OgLogo | null): string {
  // 头像是方形位图，圆形裁剪走 clipPath（与扩展头像同款观感）
  const logoEl = logo
    ? `<clipPath id="ogavatar"><circle cx="${(PAD + 30).toFixed(1)}" cy="80" r="30"/></clipPath>
<image x="${PAD}" y="50" width="60" height="${(60 / logo.aspect).toFixed(1)}" clip-path="url(#ogavatar)" preserveAspectRatio="xMidYMid slice" href="${logo.href}"/>`
    : `<text x="${PAD}" y="84" font-size="34" font-weight="800" fill="${INK}">FeedSieve</text>`;
  return `<rect width="${OG_W}" height="${OG_H}" fill="#0a0a0a"/>
<radialGradient id="ogglow"><stop offset="0" stop-color="${GOLD}" stop-opacity="0.18"/><stop offset="1" stop-color="${GOLD}" stop-opacity="0"/></radialGradient>
<circle cx="1020" cy="-40" r="540" fill="url(#ogglow)"/>
<rect x="0.75" y="0.75" width="${OG_W - 1.5}" height="${OG_H - 1.5}" rx="24" fill="none" stroke="${LINE}" stroke-width="1.5"/>
${logoEl}`;
}

function footer(left: string): string {
  return `<rect x="${PAD}" y="578" width="${CONTENT_W}" height="1" fill="${LINE}"/>
<text x="${PAD}" y="608" font-size="24" fill="${MIST}">${esc(left)}</text>
<text x="${OG_W - PAD}" y="608" font-size="24" font-weight="600" fill="${SUBTLE}" text-anchor="end">${SITE_URL_TEXT}</text>`;
}

function esc(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** 站点首页 OG 卡入参（roster + 词库总量的卡面所需子集） */
export interface SiteOgStats {
  blacklistCount: number;
  whitelistCount: number;
}

/** 站点 OG 卡：品牌主视觉 + 名单总量大数（信号金），供首页分享预览 */
export function siteOgSvg(stats: SiteOgStats, logo: OgLogo | null): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_W}" height="${OG_H}" viewBox="0 0 ${OG_W} ${OG_H}" role="img" aria-label="FeedSieve">
<defs>${linearGradient}</defs>
<g font-family="${FONT}">
${frame(logo)}
<text x="${PAD}" y="290" font-size="72" font-weight="700" fill="${INK}">FeedSieve</text>
<text x="${PAD}" y="350" font-size="34" fill="${MIST}">信息流过滤 · AI 回复检测 · 热帖与主页分析</text>
<text x="${PAD}" y="496" font-size="120" font-weight="700" fill="${GOLD}">${esc(String(stats.blacklistCount))}</text>
<text x="${PAD}" y="546" font-size="28" fill="${MIST}">条垃圾账号公示 · ${esc(String(stats.whitelistCount))} 个推荐白名单账号</text>
${footer('开源、本地优先的 X 浏览器扩展')}
</g>
</svg>`;
}

/** 公示页 OG 卡入参（/lists 拆分页 + 申请页共用） */
export interface ListOgStat {
  title: string;
  /** 大数行：主数值（如黑名单总量） */
  big: string;
  bigLabel: string;
  /** 判定口径短句 */
  line: string;
  /** 快照 / 补充行 */
  sub: string;
}

/** 公示页 OG 卡：页标题 + 大数 + 口径行，公示页家族每条路由一张 */
export function listCardOgSvg(stat: ListOgStat, logo: OgLogo | null): string {
  const bigSize = stat.big.length >= 9 ? 96 : 128;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_W}" height="${OG_H}" viewBox="0 0 ${OG_W} ${OG_H}" role="img" aria-label="${esc(stat.title)} · FeedSieve">
<g font-family="${FONT}">
${frame(logo)}
<text x="${PAD}" y="200" font-size="30" font-weight="700" fill="${MIST}">名单公示</text>
<text x="${PAD}" y="278" font-size="62" font-weight="700" fill="${INK}">${esc(truncate(stat.title, CONTENT_W, 62))}</text>
<text x="${PAD}" y="352" font-size="28" fill="${MIST}">${esc(stat.line)}</text>
<text x="${PAD}" y="${496 - (bigSize - 128) * 0.6}" font-size="${bigSize}" font-weight="700" fill="${GOLD}">${esc(stat.big)}</text>
<text x="${PAD}" y="546" font-size="28" fill="${MIST}">${esc(truncate(`${stat.bigLabel} · ${stat.sub}`, CONTENT_W, 28))}</text>
${footer('与扩展执行的名单同源（签名快照）')}
</g>
</svg>`;
}
