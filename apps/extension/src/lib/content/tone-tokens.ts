/**
 * Single-source Tone UI (Radix Sand + Cobalt `#1856ce`) CSS custom properties
 * for X.com injected Light-DOM overlays and Shadow DOM hosts (`screenshot/preview-ui.ts`, `screenshot/picker.ts`).
 *
 * Strictly synced 1:1 with `packages/shared/styles/tone-brand.css`:
 * - 90% Radix Sand ground (`#f7f7f5` Light / `#111110` Dark / `#15202b` X Dim)
 * - 9% Pure Ink primary (`#1a1a17` Light / `#f0f0ec` Dark & Dim)
 * - <=1% Cobalt accent (`#2159c5` / `#174fbb` Light; `#6596f1` / `#82adfc` Dark & Dim)
 * - Dark/Dim `--fs-tone-on-accent: #111110` (6.47:1 AA on `#6596f1`)
 */

export type ContentPageTheme = 'light' | 'dim' | 'dark';

export const CONTENT_THEME_ATTRIBUTE = 'data-feedsieve-theme';

/** Unified z-index hierarchy shared across all injected X.com panels, popovers, modals & toasts. */
export const CONTENT_Z_INDEX = {
  badge: 2147483020,
  floating: 2147483040,
  popover: 2147483050,
  modal: 2147483060,
  toast: 2147483070,
  tooltip: 2147483080,
} as const;

/** Exact logo-matched Cobalt & Radix Sand constants for Canvas export cards & JS-side theming. */
export const BRAND_COBALT = {
  logoRaw: '#1856ce',
  lightBg: '#f7f7f5',
  lightSurface: '#ffffff',
  lightPrimary: '#1a1a17',
  lightAccent: '#2159c5',
  lightAccentSolid: '#174fbb',
  lightAccentHover: '#033ca7',
  lightAccentInk: '#174fbb',
  lightAccentSoft: '#edf3ff',
  lightAccentBorder: '#c0d7ff',
  lightOnAccent: '#ffffff',
  darkBg: '#111110',
  darkSurface: '#191918',
  darkPrimary: '#f0f0ec',
  darkAccent: '#6596f1',
  darkAccentSolid: '#6596f1',
  darkAccentHover: '#7baaff',
  darkAccentInk: '#82adfc',
  darkAccentSoft: 'rgba(101, 150, 241, 0.15)',
  darkAccentBorder: 'rgba(101, 150, 241, 0.34)',
  darkOnAccent: '#111110',
  dimBg: '#15202b',
  dimSurface: '#1c2936',
} as const;

function parseOpaqueRgb(color: string): [number, number, number] | null {
  const trimmed = color.trim().toLowerCase();
  if (!trimmed || trimmed === 'transparent') return null;
  const srgbMatch =
    /^color\(\s*srgb\s+(\d+(?:\.\d+)?|\.\d+)\s+(\d+(?:\.\d+)?|\.\d+)\s+(\d+(?:\.\d+)?|\.\d+)(?:\s*\/\s*(\d+(?:\.\d+)?|\.\d+)(%?))?\s*\)$/.exec(
      trimmed,
    );
  if (srgbMatch) {
    if (srgbMatch[4] !== undefined) {
      const rawAlpha = Number(srgbMatch[4]);
      const alpha = srgbMatch[5] === '%' ? rawAlpha / 100 : rawAlpha;
      if (!Number.isFinite(alpha) || alpha === 0) return null;
    }
    const r = Number(srgbMatch[1]) * 255;
    const g = Number(srgbMatch[2]) * 255;
    const b = Number(srgbMatch[3]) * 255;
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
    return [r, g, b];
  }
  const match =
    /^rgba?\(\s*(\d+(?:\.\d+)?|\.\d+)[,\s]+(\d+(?:\.\d+)?|\.\d+)[,\s]+(\d+(?:\.\d+)?|\.\d+)(?:\s*[,/]\s*(\d+(?:\.\d+)?|\.\d+)(%?))?\s*\)$/.exec(
      trimmed,
    );
  if (!match) return null;
  if (match[4] !== undefined) {
    const rawAlpha = Number(match[4]);
    const alpha = match[5] === '%' ? rawAlpha / 100 : rawAlpha;
    if (!Number.isFinite(alpha) || alpha === 0) return null;
  }
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
  return [r, g, b];
}

function classifyRgbTheme([r, g, b]: [number, number, number]): ContentPageTheme {
  const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (luma >= 0.5) return 'light';
  // X.com Dim mode uses #15202b (rgb(21, 32, 43)) — distinct cool-slate blue cast vs #000000 Lights Out.
  if (b - r >= 10 && r >= 10 && r <= 48 && g >= 18 && g <= 58 && b >= 28 && b <= 72) {
    return 'dim';
  }
  return 'dark';
}

function parseExplicitThemeToken(raw: string | null | undefined): ContentPageTheme | null {
  const value = raw?.trim().toLowerCase();
  if (!value) return null;
  if (value === 'dim') return 'dim';
  if (value === 'light') return 'light';
  if (value === 'dark' || value === 'lights-out' || value === 'lightsout' || value === 'black') {
    return 'dark';
  }
  return null;
}

function readClassThemeHint(doc: Document): ContentPageTheme | null {
  for (const node of [doc.documentElement, doc.body]) {
    if (!node?.classList) continue;
    if (node.classList.contains('dim')) return 'dim';
    if (node.classList.contains('dark') || node.classList.contains('lights-out')) return 'dark';
    if (node.classList.contains('light')) return 'light';
  }
  return null;
}

/**
 * Detect active X.com theme across all 3 modes: `light` (#ffffff), `dim` (#15202b), and `dark` (#000000).
 * Checks explicit `data-theme`/`data-color-mode`, opaque background RGB (including `color(srgb ...)` and
 * `#react-root`/`main` containers to separate Dim from Lights Out), `html`/`body` class & `color-scheme`,
 * then system preference.
 */
export function detectContentTheme(doc: Document = document): ContentPageTheme {
  let explicitTheme: ContentPageTheme | null = null;
  for (const node of [doc.documentElement, doc.body]) {
    const parsed =
      parseExplicitThemeToken(node?.getAttribute('data-theme')) ??
      parseExplicitThemeToken(node?.getAttribute('data-color-mode'));
    if (parsed === 'dim') return 'dim';
    if (parsed) {
      explicitTheme = parsed;
      break;
    }
  }

  const bgCandidates: Array<Element | null | undefined> = [
    doc.body,
    doc.documentElement,
    doc.getElementById?.('react-root'),
    doc.querySelector?.('main'),
  ];
  for (const node of bgCandidates) {
    if (!node) continue;
    const rgb = parseOpaqueRgb(getComputedStyle(node).backgroundColor);
    if (!rgb) continue;
    const detected = classifyRgbTheme(rgb);
    if (detected === 'dim') return 'dim';
    if (explicitTheme) return explicitTheme;
    return detected;
  }

  if (explicitTheme) return explicitTheme;

  const classHint = readClassThemeHint(doc);
  if (classHint) return classHint;

  for (const node of [doc.documentElement, doc.body]) {
    if (!node) continue;
    const scheme = getComputedStyle(node).colorScheme?.trim().toLowerCase();
    if (scheme === 'dark') return 'dark';
    if (scheme === 'light') return 'light';
  }

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function isDarkContentTheme(theme: ContentPageTheme): boolean {
  return theme !== 'light';
}

const SHARED_GEOMETRY_AND_Z = `
  --fs-z-badge: ${CONTENT_Z_INDEX.badge};
  --fs-z-floating: ${CONTENT_Z_INDEX.floating};
  --fs-z-popover: ${CONTENT_Z_INDEX.popover};
  --fs-z-modal: ${CONTENT_Z_INDEX.modal};
  --fs-z-toast: ${CONTENT_Z_INDEX.toast};
  --fs-z-tooltip: ${CONTENT_Z_INDEX.tooltip};
  --fs-tone-z-dock: var(--fs-z-floating);
  --fs-tone-z-popover: var(--fs-z-popover);
  --fs-tone-z-modal: var(--fs-z-modal);
  --fs-tone-z-toast: var(--fs-z-toast);
  --fs-tone-z-tooltip: var(--fs-z-tooltip);
  --fs-tone-radius-sm: 6px;
  --fs-tone-radius-md: 10px;
  --fs-tone-radius-lg: 16px;
  --fs-tone-radius-xl: 22px;
  --fs-tone-radius-pill: 9999px;
  --fs-tone-corner: superellipse(1.75);
  --fs-tone-dur-press-in: 90ms;
  --fs-tone-dur-micro: 110ms;
  --fs-tone-dur-control: 160ms;
  --fs-tone-dur-exit: 130ms;
  --fs-tone-dur-press-out: 200ms;
  --fs-tone-ease: cubic-bezier(0.23, 1, 0.32, 1);
  --fs-tone-ease-exit: cubic-bezier(0.4, 0, 1, 1);
  --fs-tone-ease-press: cubic-bezier(0.22, 1.04, 0.36, 1);
  --fs-tone-sans:
    "InterVariable", "Inter Variable", "Inter", "MiSans VF", "MiSans", "HarmonyOS Sans",
    "HarmonyOS Sans SC", "OPPO Sans 4.0", -apple-system, BlinkMacSystemFont, "PingFang SC",
    "Hiragino Sans GB", "Microsoft YaHei UI", sans-serif;
  --fs-tone-mono:
    "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "MiSans VF",
    "PingFang SC", monospace;
`;

const LIGHT_TOKEN_VARS = `
  color-scheme: light;
  --fs-tone-bg: #f7f7f5;
  --fs-tone-surface: #ffffff;
  --fs-tone-recessed: #eeeeea;
  --fs-tone-subtle: #f2f2ef;
  --fs-tone-hover: rgba(26, 26, 23, 0.045);
  --fs-tone-active: rgba(26, 26, 23, 0.08);
  --fs-tone-selected: rgba(33, 89, 197, 0.09);
  --fs-tone-ink: #1a1a17;
  --fs-tone-ink-secondary: #383733;
  --fs-tone-ink-muted: #504f4a;
  --fs-tone-ink-faint: #63625d;
  --fs-tone-border: #e6e6e1;
  --fs-tone-border-subtle: rgba(26, 26, 23, 0.06);
  --fs-tone-border-strong: #d2d1cb;
  --fs-tone-border-control: #8f8d86;
  --fs-tone-border-control-soft: color-mix(in srgb, #8f8d86 48%, #d2d1cb);
  --fs-tone-border-hover: #6f6d67;
  --fs-tone-primary: #1a1a17;
  --fs-tone-primary-hover: #2e2e2a;
  --fs-tone-on-primary: #fdfdfc;
  --fs-tone-accent: #2159c5;
  --fs-tone-accent-solid: #174fbb;
  --fs-tone-accent-hover: #033ca7;
  --fs-tone-accent-active: #00308e;
  --fs-tone-accent-ink: #174fbb;
  --fs-tone-accent-soft: #edf3ff;
  --fs-tone-accent-border: #c0d7ff;
  --fs-tone-on-accent: #ffffff;
  --fs-tone-ring: rgba(33, 89, 197, 0.28);
  --fs-tone-success: #1a7e64;
  --fs-tone-success-ink: #006e56;
  --fs-tone-success-soft: #e9f8f2;
  --fs-tone-success-border: #bcdfd2;
  --fs-tone-warning: #b87700;
  --fs-tone-warning-ink: #815200;
  --fs-tone-warning-soft: #fef2e3;
  --fs-tone-warning-border: #eed1ae;
  --fs-tone-danger: #ce2d32;
  --fs-tone-danger-ink: #a5292b;
  --fs-tone-danger-soft: #fff0ee;
  --fs-tone-danger-border: #fec6c1;
  --fs-tone-ink-on-danger: #ffffff;
  --fs-tone-blaze: #cc3a1d;
  --fs-tone-blaze-ink: #b92c11;
  --fs-tone-blaze-soft: rgba(204, 58, 29, 0.1);
  --fs-tone-blaze-border: #f9c6bc;
  --fs-tone-info: #2563a8;
  --fs-tone-info-ink: #205ea3;
  --fs-tone-info-soft: #ecf5ff;
  --fs-tone-info-border: #bed9f9;
  --fs-tone-ai: #5b5bd6;
  --fs-tone-ai-ink: #4d4db5;
  --fs-tone-ai-soft: #f1f3ff;
  --fs-tone-ai-border: #ccd3ff;
  --fs-tone-specular-top: none;
  --fs-tone-shadow-card:
    0 1px 2px rgba(26, 26, 23, 0.045),
    0 4px 12px -2px rgba(26, 26, 23, 0.035);
  --fs-tone-input-trough:
    inset 0 1px 2px rgba(26, 26, 23, 0.04),
    0 1px 1px rgba(26, 26, 23, 0.02);
  --fs-tone-glass-bg: rgba(247, 247, 245, 0.92);
  --fs-tone-glass-border: rgba(26, 26, 23, 0.09);
  --fs-tone-glass-shadow:
    inset 0 1px 0 0 rgba(255, 255, 255, 0.8),
    0 20px 48px rgba(26, 26, 23, 0.11),
    0 3px 10px rgba(26, 26, 23, 0.05);
  --fs-tone-floating-dark-bg: rgba(22, 22, 20, 0.94);
  --fs-tone-floating-dark-fg: #f0f0ec;
  --fs-tone-floating-dark-muted: #b3b1a9;
  --fs-tone-floating-dark-border: rgba(240, 240, 236, 0.14);
  --fs-tone-backdrop: rgba(26, 26, 23, 0.36);
  --fs-tone-focus:
    0 0 0 2px var(--fs-tone-bg),
    0 0 0 4px var(--fs-tone-accent),
    0 0 0 6px var(--fs-tone-ring);
  --fs-tone-input-focus:
    var(--fs-tone-input-trough),
    0 0 0 3px var(--fs-tone-ring);
${SHARED_GEOMETRY_AND_Z}`;

const DARK_TOKEN_VARS = `
  color-scheme: dark;
  --fs-tone-bg: #111110;
  --fs-tone-surface: #191918;
  --fs-tone-recessed: #131312;
  --fs-tone-subtle: #141413;
  --fs-tone-hover: rgba(240, 240, 236, 0.065);
  --fs-tone-active: rgba(240, 240, 236, 0.11);
  --fs-tone-selected: rgba(101, 150, 241, 0.16);
  --fs-tone-ink: #f0f0ec;
  --fs-tone-ink-secondary: #d2d0c9;
  --fs-tone-ink-muted: #b3b1a9;
  --fs-tone-ink-faint: #929088;
  --fs-tone-border: #252522;
  --fs-tone-border-subtle: rgba(240, 240, 236, 0.07);
  --fs-tone-border-strong: #43423d;
  --fs-tone-border-control: #696760;
  --fs-tone-border-control-soft: color-mix(in srgb, #696760 48%, #43423d);
  --fs-tone-border-hover: #84827a;
  --fs-tone-primary: #f0f0ec;
  --fs-tone-primary-hover: #ddddd8;
  --fs-tone-on-primary: #111110;
  --fs-tone-accent: #6596f1;
  --fs-tone-accent-solid: #6596f1;
  --fs-tone-accent-hover: #7baaff;
  --fs-tone-accent-active: #5786e0;
  --fs-tone-accent-ink: #82adfc;
  --fs-tone-accent-soft: rgba(101, 150, 241, 0.15);
  --fs-tone-accent-border: rgba(101, 150, 241, 0.34);
  --fs-tone-on-accent: #111110;
  --fs-tone-ring: rgba(101, 150, 241, 0.36);
  --fs-tone-success: #17785e;
  --fs-tone-success-ink: #75c3a8;
  --fs-tone-success-soft: rgba(23, 120, 94, 0.16);
  --fs-tone-success-border: rgba(23, 120, 94, 0.34);
  --fs-tone-warning: #ffc53d;
  --fs-tone-warning-ink: #fac757;
  --fs-tone-warning-soft: rgba(255, 197, 61, 0.16);
  --fs-tone-warning-border: rgba(255, 197, 61, 0.34);
  --fs-tone-danger: #c6292e;
  --fs-tone-danger-ink: #fe8b83;
  --fs-tone-danger-soft: rgba(198, 41, 46, 0.16);
  --fs-tone-danger-border: rgba(198, 41, 46, 0.34);
  --fs-tone-ink-on-danger: #ffffff;
  --fs-tone-blaze: #c43519;
  --fs-tone-blaze-ink: #ff977d;
  --fs-tone-blaze-soft: rgba(255, 151, 125, 0.14);
  --fs-tone-blaze-border: rgba(255, 151, 125, 0.32);
  --fs-tone-info: #0068c0;
  --fs-tone-info-ink: #75b5ff;
  --fs-tone-info-soft: rgba(0, 104, 192, 0.16);
  --fs-tone-info-border: rgba(0, 104, 192, 0.34);
  --fs-tone-ai: #5858d2;
  --fs-tone-ai-ink: #9fa9ff;
  --fs-tone-ai-soft: rgba(88, 88, 210, 0.16);
  --fs-tone-ai-border: rgba(88, 88, 210, 0.34);
  --fs-tone-specular-top: inset 0 1px 0 rgba(255, 255, 255, 0.055);
  --fs-tone-shadow-card:
    0 1px 2px rgba(0, 0, 0, 0.36),
    0 6px 16px -4px rgba(0, 0, 0, 0.28);
  --fs-tone-input-trough: inset 0 1px 2px rgba(0, 0, 0, 0.3);
  --fs-tone-glass-bg: rgba(25, 25, 24, 0.94);
  --fs-tone-glass-border: rgba(255, 255, 255, 0.13);
  --fs-tone-glass-shadow:
    inset 0 1px 0 0 rgba(255, 255, 255, 0.09),
    0 20px 48px -10px rgba(0, 0, 0, 0.68),
    0 0 0 1px rgba(255, 255, 255, 0.08);
  --fs-tone-floating-dark-bg: rgba(25, 25, 24, 0.96);
  --fs-tone-floating-dark-fg: #f0f0ec;
  --fs-tone-floating-dark-muted: #b3b1a9;
  --fs-tone-floating-dark-border: rgba(240, 240, 236, 0.14);
  --fs-tone-backdrop: rgba(0, 0, 0, 0.56);
  --fs-tone-focus:
    0 0 0 2px var(--fs-tone-bg),
    0 0 0 4px var(--fs-tone-accent),
    0 0 0 6px var(--fs-tone-ring);
  --fs-tone-input-focus:
    var(--fs-tone-input-trough),
    0 0 0 3px var(--fs-tone-ring);
`;

/** X.com Dim (`#15202b`) overrides on top of Dark tokens for crisp slate elevation without blending. */
const DIM_SURFACE_OVERRIDES = `
  --fs-tone-bg: #15202b;
  --fs-tone-surface: #1c2936;
  --fs-tone-recessed: #121c26;
  --fs-tone-subtle: #182532;
  --fs-tone-border: #2c3c4c;
  --fs-tone-border-subtle: rgba(240, 240, 236, 0.085);
  --fs-tone-border-strong: #43566a;
  --fs-tone-border-control: #5d7288;
  --fs-tone-border-control-soft: color-mix(in srgb, #5d7288 48%, #43566a);
  --fs-tone-border-hover: #7c93aa;
  --fs-tone-glass-bg: rgba(24, 36, 48, 0.94);
  --fs-tone-glass-border: rgba(240, 240, 236, 0.14);
  --fs-tone-floating-dark-bg: rgba(24, 36, 48, 0.96);
  --fs-tone-backdrop: rgba(8, 14, 20, 0.58);
`;

/** Build Light/Dark/Dim `--fs-tone-*` CSS rules for Light-DOM content styles (`html[data-feedsieve-theme=...]`). */
export function buildContentToneTokensCss(themeAttr = CONTENT_THEME_ATTRIBUTE): string {
  return `
    html,
    html[${themeAttr}='light'] {
${LIGHT_TOKEN_VARS}
    }
    html[${themeAttr}='dark'],
    html[${themeAttr}='dim'] {
${DARK_TOKEN_VARS}
    }
    html[${themeAttr}='dim'] {
${DIM_SURFACE_OVERRIDES}
    }
  `;
}

/** Build Shadow DOM `:host` `--fs-tone-*` CSS rules (`:host([data-theme='light'|'dim'|'dark'])`). */
export function buildShadowToneTokensCss(): string {
  return `
    :host,
    :host([data-theme='light']) {
${LIGHT_TOKEN_VARS}
    }
    :host([data-theme='dark']),
    :host([data-theme='dim']) {
${DARK_TOKEN_VARS}
    }
    :host([data-theme='dim']) {
${DIM_SURFACE_OVERRIDES}
    }
  `;
}

/** Prebuilt Light-DOM token block for `src/lib/content/styles.ts` and lazy injected overlays. */
export const CONTENT_TONE_TOKENS_CSS = buildContentToneTokensCss();

/** Prebuilt Shadow DOM `:host` token block for `src/lib/screenshot/preview-ui.ts` and `picker.ts`. */
export const SHADOW_TONE_TOKENS_CSS = buildShadowToneTokensCss();
