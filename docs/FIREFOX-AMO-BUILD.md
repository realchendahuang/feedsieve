# Building FeedSieve for Firefox (AMO source submission)

This archive contains the complete source used to build the submitted Firefox
package. Nothing is minified by hand and no generated code is edited.

## Requirements

- Node.js >= 22
- pnpm 11 (`corepack enable` picks the version from `package.json`)
- Network access once, for dependency installation

## Build

```sh
pnpm install --frozen-lockfile
pnpm --filter @feedsieve/extension build:firefox
```

The unpacked extension is written to `apps/extension/.output/firefox-mv3/`.
`pnpm install` runs `scripts/copy-runtime-data.mjs` and `wxt prepare`; the build
command copies the same data again before running WXT.

## What is in the archive

- `apps/extension/` — extension entrypoints, UI, content script, tests
- `packages/` — workspace libraries used by the extension
  (`@feedsieve/detector`, `metrics`, `x-adapter`, `community-lists`, `shared`,
  `block-queue`)
- `community/` — public list snapshot and keyword-pack data copied into the
  extension at build time
- `apps/extension/src/lib/detection/variant-tables.json` — variant mapping data
- lockfile, workspace config and TypeScript configs

Generated folders (`node_modules`, `.output`, `dist`, `.wrangler`) and local
configuration are not included.

## Runtime notes for reviewers

- Zero remote code: all JavaScript is built from this source archive and bundled
  inside the submitted zip. Heavy content-script UI modules are split into 5
  self-contained local ES module chunks loaded on demand via
  `browser.runtime.getURL('/chunks/<file>')` in
  `apps/extension/src/lib/content/lazy-chunk.ts`, enforced by a strict closed
  5-file allowlist (unknown filenames are rejected):
  - `chunks/lazy-article-editor.js`
  - `chunks/lazy-media-download.js`
  - `chunks/lazy-post-insight.js`
  - `chunks/lazy-search-assist.js`
  - `chunks/lazy-tweet-shot.js`
- `web_accessible_resources` is narrowed strictly to `["chunks/lazy-*.js"]` for
  `https://x.com/*` only, solely to allow those 5 bundled chunks to be
  dynamically imported by the content script. Popup bundles and unrelated chunks
  are not exposed.
- The extension only runs on `x.com` (host permission `https://x.com/*`). It
  does not request host permissions for `api.x.com` or `api.feedsieve.win`.
- On 2026-12 `x-web`, initial viewport payloads arrive inside streaming SSR
  inline `<script>` tags. The MAIN world read-only bridge extracts
  already-loaded public metrics and basic author metadata solely through
  read-only DOM observation and `JSON.parse` — it never executes scripts,
  mutates page runtime state, or makes extra requests to X.
- It talks to the project's own API at `https://api.feedsieve.win` with ordinary
  CORS requests; no host permission is requested for it.
- Scheduling (supporting both legacy dropdowns and 2026-12 `x-web` schedule
  popovers), article editing (Draft.js and Lexical), lossless native tweet
  screenshots (local visible-tab capture, stitch, framing, and optional slicing),
  one-shot copy-link tracking cleanup, and saved search channels all run
  locally; the extension never confirms, posts, or publishes on the user's
  behalf.

Contact: https://github.com/realchendahuang/feedsieve/issues
