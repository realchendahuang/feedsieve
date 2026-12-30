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
  inside the submitted zip. Heavy content-script UI modules are split into 8
  self-contained local ES module chunks loaded on demand via
  `browser.runtime.getURL('/chunks/<file>')` in
  `apps/extension/src/lib/content/lazy-chunk.ts`, enforced by a strict closed
  8-file allowlist (unknown filenames are rejected):
  - `chunks/lazy-ai-check.js`
  - `chunks/lazy-article-editor.js`
  - `chunks/lazy-media-download.js`
  - `chunks/lazy-note-editor.js`
  - `chunks/lazy-post-insight.js`
  - `chunks/lazy-search-assist.js`
  - `chunks/lazy-thread-reader.js`
  - `chunks/lazy-tweet-shot.js`
- `web_accessible_resources` is narrowed strictly to `["chunks/lazy-*.js"]` for
  `https://x.com/*` only, solely to allow those 8 bundled chunks to be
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
- The AI-flavor check (only after an explicit click) sends up to 20 public
  replies of one account to the project's API, which forwards the text once to a
  third-party language-model service for scoring. Full details are in
  `PRIVACY.md`.
- Scheduling (supporting both legacy dropdowns and 2026-12 `x-web` schedule
  popovers), article editing (Draft.js and Lexical), tweet image card rendering
  (local Canvas 2D; static avatars/media/Twemoji loaded directly from
  `pbs.twimg.com` / `abs.twimg.com` / `abs-0.twimg.com` without cookies),
  one-shot copy-link tracking cleanup, saved search channels, local private
  account notes, and passive interaction memory all run locally; the extension
  never confirms, posts, or publishes on the user's behalf.

Contact: https://github.com/realchendahuang/feedsieve/issues
