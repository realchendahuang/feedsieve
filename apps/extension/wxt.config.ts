import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';
import { copyRuntimeData } from './scripts/copy-runtime-data.mjs';

const EXTENSION_ROOT = dirname(fileURLToPath(import.meta.url));

const TONE_PRUNE_LAYERS = new Set(['tone.base', 'tone.components', 'tone.utilities']);

function collectUsedToneClasses(roots: string[]): Set<string> {
  const used = new Set<string>();
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const full = resolve(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (!['.ts', '.tsx', '.css', '.html'].includes(extname(full)) || full.includes('.test.')) {
        continue;
      }
      const text = readFileSync(full, 'utf8');
      for (const match of text.matchAll(/tone-[a-z0-9-]+/g)) {
        used.add(match[0]);
      }
    }
  };
  for (const root of roots) {
    try {
      walk(root);
    } catch {
      // 目录不存在时跳过，保持构建稳定
    }
  }
  return used;
}

function splitTopLevelSelectors(header: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let parens = 0;
  let brackets = 0;
  let quote: string | null = null;
  for (let i = 0; i < header.length; i++) {
    const ch = header[i]!;
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') parens++;
    else if (ch === ')') parens = Math.max(0, parens - 1);
    else if (ch === '[') brackets++;
    else if (ch === ']') brackets = Math.max(0, brackets - 1);
    else if (ch === ',' && parens === 0 && brackets === 0) {
      parts.push(header.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(header.slice(start).trim());
  return parts.filter(Boolean);
}

function pruneToneCssBlocks(css: string, usedTone: Set<string>, inToneLayer: boolean): string {
  const out: string[] = [];
  let i = 0;
  const n = css.length;
  while (i < n) {
    let pos = i;
    let quote: string | null = null;
    while (pos < n) {
      const ch = css[pos]!;
      if (quote) {
        if (ch === '\\') pos += 2;
        else {
          if (ch === quote) quote = null;
          pos++;
        }
        continue;
      }
      if (ch === '\\') {
        pos += 2;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        pos++;
        continue;
      }
      if (ch === '/' && css[pos + 1] === '*') {
        const end = css.indexOf('*/', pos + 2);
        pos = end === -1 ? n : end + 2;
        continue;
      }
      if (ch === ';' || ch === '{') break;
      pos++;
    }
    if (pos >= n) {
      out.push(css.slice(i));
      break;
    }
    if (css[pos] === ';') {
      out.push(css.slice(i, pos + 1));
      i = pos + 1;
      continue;
    }
    const header = css.slice(i, pos).trim();
    let depth = 1;
    let j = pos + 1;
    quote = null;
    while (j < n && depth > 0) {
      const ch = css[j]!;
      if (quote) {
        if (ch === '\\') j += 2;
        else {
          if (ch === quote) quote = null;
          j++;
        }
        continue;
      }
      if (ch === '\\') {
        j += 2;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        j++;
        continue;
      }
      if (ch === '/' && css[j + 1] === '*') {
        const end = css.indexOf('*/', j + 2);
        j = end === -1 ? n : end + 2;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      j++;
    }
    const body = css.slice(pos + 1, j - 1);
    if (header.startsWith('@layer')) {
      const layerName = header.slice(6).trim();
      const nextInTone = inToneLayer || TONE_PRUNE_LAYERS.has(layerName);
      const pruned = pruneToneCssBlocks(body, usedTone, nextInTone);
      if (pruned.trim()) out.push(`${header}{${pruned}}`);
    } else if (header.startsWith('@media') || header.startsWith('@supports')) {
      const pruned = pruneToneCssBlocks(body, usedTone, inToneLayer);
      if (pruned.trim()) out.push(`${header}{${pruned}}`);
    } else if (header.startsWith('@') || !inToneLayer) {
      out.push(css.slice(i, j));
    } else {
      const selectors = splitTopLevelSelectors(header);
      const kept = selectors.filter((sel) => {
        const matches = [...sel.matchAll(/\.(tone-[a-z0-9-]+)/g)].map((m) => m[1]!);
        // 仅当选择器完全依赖未被扩展引用的 .tone-* 类时才裁剪；保留所有通用/标签/Token 选择器
        if (matches.length === 0) return true;
        return matches.some((name) => usedTone.has(name));
      });
      if (kept.length > 0) {
        out.push(`${kept.join(',')}{${body}}`);
      }
    }
    i = j;
  }
  return out.join('');
}

// 精简弹窗构建中未消费的 tone.css 组件/排版配方（仅作用于 @layer tone.{base,components,utilities}）
function pruneUnusedToneCssPlugin() {
  return {
    name: 'feedsieve-prune-unused-tone-css',
    enforce: 'post' as const,
    generateBundle(
      _options: unknown,
      bundle: Record<string, { type: string; fileName: string; source?: string | Uint8Array }>,
    ) {
      const usedTone = collectUsedToneClasses([
        resolve(EXTENSION_ROOT, 'entrypoints/popup'),
        resolve(EXTENSION_ROOT, 'src/components'),
      ]);
      for (const asset of Object.values(bundle)) {
        if (asset.type !== 'asset' || !asset.fileName.endsWith('.css')) continue;
        if (typeof asset.source !== 'string' && !(asset.source instanceof Uint8Array)) continue;
        const raw =
          typeof asset.source === 'string'
            ? asset.source
            : Buffer.from(asset.source).toString('utf8');
        if (!raw.includes('@layer tone.')) continue;
        const next = pruneToneCssBlocks(raw, usedTone, false);
        asset.source = typeof asset.source === 'string' ? next : Buffer.from(next, 'utf8');
      }
    },
  };
}

// 大数据 JSON 不进 JS chunk：buildStart 时按 scripts/copy-runtime-data.mjs
// 的唯一清单拷入 public/，随扩展以静态资源发布，运行时
// 由后台读取并缓存到 storage。此前静态 import 让 background /
// content / popup 三个入口各抄一份，产物膨胀到 4 MB，CWS 上传 zip 也跟着翻倍。
function officialJsonPlugin() {
  return {
    name: 'feedsieve-copy-official-json',
    buildStart() {
      copyRuntimeData();
    },
  };
}

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // Firefox 也用 MV3；WXT 会为 Firefox 输出 background.scripts，Chrome 仍是 service worker。
  manifestVersion: 3,
  manifest: (env) => {
    const firefox = env.browser === 'firefox';
    return {
      name: 'FeedSieve',
      short_name: 'FeedSieve',
      // 商店简短描述同这一句（≤132 字），改动时同步 docs/AMO-LISTING.md
      description:
        '开源的 X (Twitter) 信息流净化与创作工具：识别标注垃圾账号、一键原生拉黑；提供热帖榜、博主洞察与排行、无损推文长截图及定时发帖辅助。',
      // 官方主页；AMO 审核与用户识别官方发布时使用
      homepage_url: 'https://feedsieve.win/',
      // unlimitedStorage：主页洞察的本地帖子库（profile-catalog.ts）会超过 storage.local 默认的 10 MB。
      // activeTab：原生无损推文长截图调用 browser.tabs.captureVisibleTab 必需（与 host_permissions x.com 组合，零升级权限弹窗）。
      // Firefox 没有 sidePanel，用 sidebar_action 承载同一个 popup.html。
      permissions: ['activeTab', 'storage', 'unlimitedStorage', ...(firefox ? [] : ['sidePanel'])],
      ...(firefox
        ? {
            sidebar_action: {
              default_panel: 'popup.html',
              default_title: 'FeedSieve',
              default_icon: { 16: '/icon-16.png', 32: '/icon-32.png', 48: '/icon-48.png' },
            },
            browser_specific_settings: {
              gecko: {
                // 官方 Firefox 版 ID。AMO 上 2026-09-07 出现的
                // feedsieve@feedsieve.local / slug=feedsieve 条目是第三方转载；
                // 连 feedsieve@feedsieve.win 也被对方占成了非公开条目（上传时报重复 ID），
                // 所以官方使用独立的 feedsieve-official@feedsieve.win。
                id: 'feedsieve-official@feedsieve.win',
                strict_min_version: '140.0',
                // Firefox 140 起的数据传输声明，和 PRIVACY.md 的条目对应。
                data_collection_permissions: {
                  required: [
                    'websiteContent',
                    'websiteActivity',
                    'personallyIdentifyingInfo',
                    'authenticationInfo',
                  ],
                },
              },
              // Android 端侧边栏与弹窗还没验收；先不发 Android，等真机测过再补 gecko_android。
            },
          }
        : { side_panel: { default_path: 'popup.html' } }),
      host_permissions: [
        'https://x.com/*',
        // dev 模式放行本地社区 API（wrangler dev）；生产构建不包含 localhost。
        ...(env.mode === 'development' ? ['http://localhost/*'] : []),
        // 社区 API（api.feedsieve.win）与订阅包（feedsieve.win 的 /v1/packs/*）均不占主机权限：
        // 服务端对 /v1/* 开了 CORS，扩展按普通跨域请求访问。
        // 加主机权限会让 Chrome 在升级时停用扩展等用户重新同意，不要加回来。
      ],
      icons: {
        16: '/icon-16.png',
        32: '/icon-32.png',
        48: '/icon-48.png',
        64: '/icon.png',
        128: '/icon-128.png',
      },
    };
  },
  vite: (env) => ({
    plugins: [officialJsonPlugin(), tailwindcss(), pruneUnusedToneCssPlugin()],
    build: {
      // 扩展本地产物直接从 chrome-extension:// / moz-extension:// 加载，无需 modulepreload；
      // 禁用可消除 Chrome DevTools 对 popup.html 产出 14 条 cross-world / unused modulepreload 告警。
      modulePreload: false,
    },
    define: {
      // dev/本地测试 API 覆盖：只在 development 构建生效（FEEDSIEVE_API_BASE=http://localhost:8787 pnpm dev）。
      // 生产构建恒为空字符串回退官方线上实例——pack-store 的 manifest 审计查不到
      // 代码内嵌地址，任何环境变量泄漏进生产 zip 都会静默指向错误 API，故此处必须按 mode 隔离。
      __FEEDSIEVE_API_BASE__: JSON.stringify(
        env.mode === 'development' ? (process.env.FEEDSIEVE_API_BASE ?? '') : '',
      ),
    },
  }),
  zip: {
    name: 'feedsieve',
    excludeSources: ['stats.html', '**/stats.html'],
  },
  hooks: {
    'vite:build:extendConfig': (entrypoints, viteConfig) => {
      const entry = entrypoints[0];
      if (
        entrypoints.length !== 1 ||
        entry?.type !== 'unlisted-script' ||
        !entry.name.startsWith('lazy-')
      ) {
        return;
      }
      if (Array.isArray(viteConfig.plugins)) {
        viteConfig.plugins = viteConfig.plugins.filter(
          (plugin) =>
            !plugin ||
            typeof plugin !== 'object' ||
            !('name' in plugin) ||
            plugin.name !== 'wxt:iife-anonymous',
        );
      }
      const build = (viteConfig.build ??= {});
      if (build.lib && typeof build.lib === 'object') {
        build.lib.formats = ['es'];
      }
      const rollup = (build.rollupOptions ??= {});
      if (rollup.output && !Array.isArray(rollup.output)) {
        rollup.output.format = 'es';
        rollup.output.entryFileNames = 'chunks/[name].js';
      }
    },
    'build:manifestGenerated': (_wxt, manifest) => {
      const existing = manifest.web_accessible_resources ?? [];
      manifest.web_accessible_resources = [
        ...existing,
        {
          resources: ['chunks/lazy-*.js'],
          matches: ['https://x.com/*'],
        },
      ] as typeof manifest.web_accessible_resources;
    },
  },
});
