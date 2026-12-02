# Changelog

The package has not yet been published. This file records the changes included in the first release.

## 0.1.0 (unreleased)

### Added

- Host-controlled visual email editing with Puck, inline rich text, tables, image upload callbacks, undo/redo, and desktop/mobile previews.
- MJML import and export, HTML compilation, bounded virtual includes, and host-defined component adapters. The conversion-only `puck-mjml/core` entry supports server consumers.
- ESM and CommonJS packages with TypeScript declarations and bundled editor CSS, supporting React 18 and 19 with Puck 0.24.
- A blank document and 62 editable example templates, with provenance and third-party notices.

See the [API reference](docs/API.md) for the public contract and [MJML compatibility](docs/MJML_COMPATIBILITY.md) for supported behavior and limitations. Hosts own persistence, uploads, and publishing; trusted HTML and embedded images require explicit opt-in.

### Changed

- Removed the **Add or move blocks** panel from the Blocks tab. Blocks are added and reordered by dragging.
- Header buttons, the Preview and Export dialogs, and the demo Import dialog and template picker use Puck's theme tokens: its border, radius, type, accent, and backdrop colors. Export source is shown on a light surface, and primary actions use Puck's interactive color.
- The demo's Email compatibility panel uses Puck's theme tokens, shows summary figures as labelled rows, highlights the review count, and color-codes per-feature and per-client support.
- Updated application dependencies and development tools to current stable releases, including Puck 0.24.2, Tiptap 3.35, Vite 8, Vitest 5, and TypeScript 7. Development tools require Node.js 22.12 or newer. The isolated upstream reference renderer retains its reproducible dependency pins.
- Package dependencies now follow Puck. The shared Tiptap packages (`@tiptap/core`, `@tiptap/extension-bold`, `@tiptap/extension-link`) use a caret range (`^3.35.1`) instead of an exact `3.32.0` pin. It is compatible with Puck's `^3.30.4`, so npm installs one copy shared with `@puckeditor/core`. `@tiptap/core` is now a runtime dependency because the published declarations import its types. `happy-dom` uses Puck's `^21.0.4` range, and the `overrides` entry that pinned it is gone.
- Dependencies were upgraded to their latest compatible releases, including Tiptap 3.35.1, CodeMirror view 6.44.2, Vite 8.4.0, Vitest 5.1.2, oxlint 1.96.0, oxfmt 0.81.0, and PostCSS 8.5.34. The reference renderer's lockfile now resolves patched `engine.io` 6.6.12 and `glob` 14.0.6 for [GHSA-v775-f652-7rv6](https://github.com/advisories/GHSA-v775-f652-7rv6) and [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c); neither package ships in `puck-mjml`.
- Packages bundled into `dist` (CodeMirror, Lezer, `@noble/hashes`, Phosphor icons, `cheerio`, `mjml-browser`, `postcss`, `sanitize-html`) moved to `devDependencies`, so consumers no longer install about 65 MB of code they never load.
- `package.json` now declares `engines.node` `>=20.0.0` (matching Puck) and `sideEffects: ["**/*.css"]`, and `CHANGELOG.md` is included in the package.

### Fixed

- The editor stylesheets are imported by `EmailEditor` instead of the root re-export module. Side-effect-aware bundlers skipped that module, so the production demo shipped without Puck or editor styles. Hosts importing `puck-mjml/style.css` were not affected.
- Import, intrinsic preflight, include expansion, and custom-component expansion share the compiler ending-tag catalog. Content inside `mj-breakpoint` and `mj-carousel-image` can no longer trigger false intrinsic-layout resource errors.
- Include preprocessing now rejects excessive element nesting with a bounded error before recursive traversal exhausts the call stack. Opaque ending-tag content remains unchanged.
- `resolveMjmlIncludes` now takes its ending-tag list from the native MJML catalog instead of a hand-written list. The old list missed `mj-carousel-image` and `mj-breakpoint`, so an `<mj-include>` inside their content was expanded when MJML's own parser would leave it as written.
- `toMjml` and `compileEmail` no longer throw a `TypeError` when a document has no top-level `content` property; it is treated as an empty array. A non-array `content` now fails with `Email document content must be an array`.

### Security

- `type="css"` and `type="html"` includes now reject every MJML closing tag, not only their own wrapper's. A CSS file containing `</mj-head><mj-body>…` previously added ordinary, untrusted-looking MJML blocks to the document.
- `fromMjml` rejects markup nested more than 512 elements deep with a clear error. Deep input previously exhausted the call stack.
- rich-text import normalization walks the parsed tree directly. Selecting every element deduplicated the match set in quadratic time, so large flat text blocks took seconds to import.

### Tests and tooling

- Rich-text inventory checks run separately for each template and release their editor instances between cases, retaining full anchor and source-preservation coverage.
- Functional test budgets allow 30 seconds for editor/compiler unit cases and 60 seconds for multi-step browser flows on shared runners. Assertions and browser assertion deadlines are unchanged.
- Modal focus test cleanup restores spies even after a timeout, preventing one interrupted test from corrupting subsequent dialog checks.
- Browser import checks wait for the editor header before deciding whether to open its responsive menu, preventing a startup race on slower machines.
- Catalog regeneration now formats its output so an unchanged compiler does not leave a formatting-only diff.
- Type checking and linting now cover the TypeScript build and maintenance scripts. Fixed catalog indexing and the compiler window shim types in the catalog generator.
- Browser rich-text tests retry moving the caret to the document start. ProseMirror view 1.44.0, which Puck's Tiptap resolves to, restores the stored selection when a caret reaches the document start within 200 ms of focus, so an immediate `Control+Home` after a click was ignored.
- Added `bun run test:package:peers`, which installs the packed tarball from the registry with React 18 and with React 19, checks that Tiptap is shared with Puck, and runs the rich-text runtime check in ESM and CommonJS. CI runs it after `test:package`.
- `bun run typecheck` and `bun run lint` now cover the whole `tests/` directory, not only `tests/browser`. This fixed type errors that had gone unnoticed in `tests/template-overflow.test.ts`.
- Removed an unused variable from `scripts/regenerate-native-catalog.ts`.
- Removed `intro-inspect.ts`, an unused debug script at the repository root.

### Documentation

- Added the [API reference](docs/API.md), with every public export, the block-to-MJML mapping, and conversion and preprocessing examples, and this changelog.
- Packaged docs now link to source files on GitHub instead of relative paths that are not in the npm package.

## Known follow-ups (not yet implemented)

These were found during review and are **not** done. They are recorded here so they are not mistaken for current behavior.

- **Reduce the demo bundle.** `bun run build:demo` warns about large chunks. Loading the editor and the `mjml-browser` compiler on demand would shrink the first load.
- **Split large modules.** `src/import.ts` and `src/config.tsx` are each well over 1,000 lines and could be split by concern.
