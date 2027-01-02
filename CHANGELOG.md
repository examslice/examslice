# Changelog

All notable changes to **ExamSlice** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.2] - 2027-01-03

### Added & Improved
- **WebGPU `shader-f16` Capability Probe (`@examslice/webgpu`)**:
  - Extended `WebGpuCapability` with optional `shaderF16Supported?: boolean` and probed `adapter.features.has("shader-f16")` during `detectWebGpuCapability()`.
  - When a WebGPU adapter does not advertise `shader-f16`, `recommendedBackend` now defaults to `"wasm"` for safer out-of-the-box execution while keeping `webgpuSupported: true` so explicit `preferredBackend: "webgpu"` overrides continue to work.
- **3-Tier Browser Model Cache (`@examslice/webgpu`)**:
  - Exported `IndexedDbModelCache` and upgraded `OpfsModelCache` into a 3-tier fallback chain (**OPFS → IndexedDB → Memory**), keeping persistent model caching working across Safari private mode, Firefox/WebView contexts, and OPFS-restricted environments.
  - Default runtime cache initialization now enables `OpfsModelCache` whenever either `navigator.storage` or `indexedDB` is present, and `delete()` evicts across all 3 tiers cleanly.
- **Studio SEO, GEO & Live Navigation (`apps/studio`)**:
  - Added static HTML prerendering, 3 Chinese guide landing pages (`/guides/mistake-notebook/`, `/guides/exam-ocr-preprocess/`, `/guides/exam-splitting-sdk/`), `<lastmod>` sitemap entries, expanded AI-crawler `robots.txt` rules, and a cached live GitHub star badge in the Studio navbar.

## [0.2.1] - 2027-01-02

### Summary
Patch hardening and compliance release integrating community PR [#13](https://github.com/examslice/examslice/pull/13) (`@muhammadrauf786`, closing [#12](https://github.com/examslice/examslice/issues/12)) plus **50+ confirmed fixes** from a 4-persona real-user & adversarial fuzz/concurrency/E2E audit, expanding automated test coverage from 310 to **369 passing tests**.

### Fixed & Hardened
- **Apache-2.0 Packaging & Sourcemaps (All 6 npm Packages)**:
  - Shipped `NOTICE` alongside `LICENSE` in all 6 publishable packages (`examslice`, `@examslice/core`, `@examslice/webgpu`, `@examslice/react`, `@examslice/vue`, `@examslice/elements`), enabled `inlineSources: true` in `tsconfig.base.json` so `.js.map` files never reference missing `../src/*.ts`, added `engines` and `sideEffects` metadata, and hardened `.github/workflows/verify-release.mjs` & `release.yml`.
- **Core & WebGPU Engine (`@examslice/core`, `@examslice/webgpu`, `examslice`)**:
  - **PR #13 (`@muhammadrauf786`)**: Kept `prepareOcrDetTensor`, `prepareOcrRecTensor`, and `prepareOcrRecBatchTensor` dimensions within caller-requested unaligned `maxSide`/`maxWidth` bounds while preserving 32/8 alignment.
  - Hardened `ocrRecBatchSize` (`NaN`/fractional clamping), `decodeOcrDetHeatmap` (negative/`NaN` options, transitive sorting, `[0, 1]` score clamp, `unclipRatio === 1.0`), `decodeCtcGreedy`/`decodeCtcGreedyBatch` bounds & empty-text confidence, `parseOcrCharacterDict` BOM/CR handling, and `decodeDocLayoutDetections` `NaN`/`0` thresholds.
  - Fixed `OpfsModelCache` 0-byte orphan cleanup & preserved readable OPFS cache across transient/`QuotaExceededError`/Safari write failures; fixed `ModelLoader` unhashed cross-origin cache poisoning, mirror-failover in-flight coalescing, negative `Content-Length`, and safe `resolveArtifactUrl` mirror lookup.
  - Fixed `worker.ts` immediate ID-reuse race (`active.delete(id)` before reply), added `cancel` request support and active/queued abort on `dispose`/re-`init`, and tightened nested config validation.
  - Fixed `grouper.ts` prototype-key vocabulary guards, normalized `[0, 1]` bounds, 2-cycle/tie-breaking permutation invariance, and `rawOrderLogits` validation; hardened `vlm.ts` JSON extraction & all-ignored pages; hardened `pro.ts` page/node/reference checks & forwarded `enableDeskew` + RFC 2397 Data URL MIME parsing.
  - Fixed `core` `mergeFragments` degenerate-bbox guards & cumulative column bounds, `mergeQuestionNodes` line/blockId deduplication, `addManualQuestionNode` same-millisecond unique IDs, `anti-merge.ts` `NaN` confidence filtering, `ordering.ts` `pageWidth` validation & transitive sorting, `geometry.ts` `NaN`/overflow safety, and cross-realm `Uint8ClampedArray` acceptance in `validateRgbaImage`.
- **Framework SDKs & Examples (`@examslice/react`, `@examslice/vue`, `@examslice/elements`)**:
  - Added cross-realm/iframe input guards, `<picture>` element support, SVG `Blob` fallback decoding, and positive finite `safeDimension()` guards preventing inverted bboxes and `viewBox="0 0 NaN NaN"`.
  - Fixed Vue `MaybeRefOrGetter` `config`/`autoInit`, batched reactive config watcher, Node SSR `effectScope` guard, and in-place `selectedIds` drag cancellation; fixed React 18 SSR `useIsomorphicLayoutEffect` and `autoInit` mount race; fixed `<exam-slice-canvas>` duplicate-ID Shadow DOM `<g>` leaks, pre-upgrade property shadowing precedence, and `undefined` attribute cleanup; fixed `deleteNode` no-op return and `window` `pointermove` fallback.
  - Updated all 4 examples to reset file `<input>` values, respect `mergeNodes()` validation results, and close `ImageBitmap` cleanly.
- **Studio Web App & SEO (`apps/studio`)**:
  - Added slicing/download **Cancel** button, touch-friendly **Multi-select** toggle, per-page 20-step **Undo (`Ctrl+Z`)**, localized staggered manual boxes, localized Chinese error messages, and semantic `<h1>`.
  - Fixed mobile touch scroll trap (scoped `touch-action: none` to boxes/handles), mobile Row 2 toolbar wrapping, `320px` Hero tab clipping, `/nonexistent` locale preservation, duplicate `BrandLogo` SVG gradient IDs, detached crop canvas cleanup, PDF.js abort rejection guard, and `@examslice/elements` sync across Compare/FAQ/JSON-LD/`llms*.txt`.

## [0.2.0] - 2027-01-02

### Milestone Summary
Major stability, security, and framework-SDK hardening release resolving **58 findings (1 P0, 21 P1, 36 P2)** from a full-repository dual-track adversarial audit, expanding automated test coverage from 105 to **310 passing tests** with strict TypeScript checking across both `src/` and `test/` in all 7 workspace packages.

### Fixed & Hardened
- **Framework SDK Lifecycle & Security (`@examslice/react`, `@examslice/vue`, `@examslice/elements`)**:
  - **P0 Data Boundary Fix**: Bound React `useExamSlicer` operations to committed config & runtime generation so switching from `pro`/VLM to `local` immediately retires the stale runtime and never dispatches pages to the old cloud endpoint.
  - **Cancellation, Reset & Disposal Integrity**: Added centralized operation admission, cooperative `AbortSignal` forwarding into `sliceImage()`/`sliceBlocks()`, post-cancel/dispose `onProgress` gating, generation-guarded `dispose()`, and synchronous abort on `reset()` so stale pages can never resurrect.
  - **React & Vue SSR / Reactivity Safety**: Separated React `autoInit` effect from unmount cleanup (toggling `autoInit` no longer disposes a live runtime); deferred Vue `autoInit` to `onMounted` for safe SSR (`renderToString`); consolidated Vue reactive state into an atomic `shallowRef` snapshot to prevent sync-watcher tearing.
  - **Safe Tree Editing**: Replaced throwing edit updaters with pure non-throwing validation so invalid `boxIndex`, bbox coordinates, or invalid merges never crash React reconciliation, and kept `result.nodes` synchronized atomically alongside `nodes` (plus optional dimensions on `setNodes`).
  - **Canvas Interaction, Accessibility & Elements Shadow DOM**: Added initiating `pointerId` tracking, primary-button filtering, `lostpointercapture`/mode/page/disconnect cleanup, final `pointerup` coordinate commit, top-most resize handle SVG layer, and keyboard focus/selection (`Enter`/`Space`/`Escape`). Fixed `<exam-slice-canvas>` in-place keyed SVG patching (no DOM wipe on controlled hover), pre-upgrade own-property replay (`_upgradeProperty`), scalar attribute reflection, and alias registration subclassing.
  - **Hardened `decodeImageToRgba()`**: Added strict dimension/byteLength/detached-buffer validation, rejected non-8-bit `ImageData` (`rgba-float16`), added realm-safe checks, raced `createImageBitmap` against `AbortSignal` with single-close cleanup, handled detached lazy images, and added scratch-2D rasterization fallback for non-2D `HTMLCanvasElement` inputs.
  - **Examples & READMEs**: Fixed A→B page/box overlay mismatch, eliminated unhandled promise rejections, fixed React StrictMode `URL.createObjectURL` leaks, and made the zero-build Elements HTML starter directly runnable.
- **Core Engine & WebGPU Runtime (`@examslice/core`, `@examslice/webgpu`, `examslice`)**:
  - **Shared Cold-Start Cancellation Isolation**: Gave shared `initModels()` its own internal `AbortController` with independent per-caller subscribers so aborting caller A never cancels caller B; underlying download aborts only when the final subscriber cancels or `dispose()` runs.
  - **Browser Compatibility**: Added `combineAbortSignals()` fallback when `AbortSignal.any` is unavailable, transparent RGBA white-background compositing in `image.ts`, and automatic `MemoryModelCache` fallback when OPFS `getDirectory()` is denied.
  - **Multi-Column Merge & Hierarchy Validation**: Updated `mergeNodes()` to preserve multi-column fragments instead of collapsing into a single giant union box, deduplicate by source block identity instead of raw text string, and reject invalid cross-depth/parent-child merges (plus new exported `canMergeNodes()` helper).
  - **Remote & Loader Hardening**: Added pre-headers abortable timeout racing and non-OK body cancellation for Pro/VLM `fetchFn`, non-secret query revision hashing in `ModelLoader` cache keys, page-level Pro bounds/`sharedRefIds`/duplicate-block validation, and observable `enableHeuristicGuardrails` propagation + local `enableDeskew` warning.
- **Studio Web App, GEO/SEO & Release Engineering (`apps/studio`, `.github/workflows`)**:
  - Persisted visible header/footer locale switches to `examslice_locale` without breaking native new-tab link behavior, tightened crawler token matching & query precedence, and normalized active route highlights for `/en` and `/zh-CN/*` aliases.
  - Switched PDF rendering to paired `pdfjs-dist/legacy` main + worker builds for broad Chrome 119+/Safari/Firefox compatibility.
  - Shared one pure `seo-schema.ts` `@graph` builder (`SoftwareApplication` + `SoftwareSourceCode` + `WebPage` + Docs-only `FAQPage`) with safe JSON-LD `\u003c` escaping across static build and client navigation so the browser never erases structured data.
  - Hardened Playground with white canvas compositing, edge-clamped move deltas (zero box shrinking), Pointer Events touch dragging, Ctrl-deselect guard, abortable image decoding, distinct empty-result vs never-run UI, visible warnings, deep-link hash sync (`/docs#faq`, `/compare#contact`), 320px Docs responsiveness, and localized accessible labels.
  - Added `.github/workflows/verify-release.mjs` for 6-package lockstep/metadata/archive verification and explicit `--tag` (`latest` vs `next`) npm channel handling in `release.yml`.

## [0.1.10] - 2027-01-02

### Fixed
- **Prevent Infinite Hang on Already-Broken `HTMLImageElement` (#11, reported by `@muhammadrauf786`)**:
  - Updated `decodeImageToRgba()` in `@examslice/react`, `@examslice/vue`, and `@examslice/elements` to reject immediately with `"Failed to load HTMLImageElement"` when `input.complete && (input.naturalWidth === 0 || input.naturalHeight === 0)`, instead of waiting forever for a `load`/`error` event that will never fire.
  - Added optional `AbortSignal` support to `decodeImageToRgba()` and wired `controller.signal` from `useExamSlicer().slice()` and `ExamSliceController.slice()` so cancelling or unmounting during image load rejects immediately with `AbortError` and cleans up listeners.

## [0.1.9] - 2027-01-02

### Added
- **Zero-Framework Web Component SDK (`@examslice/elements`)**:
  - Standard Custom Element `<exam-slice-canvas>` (`ExamSliceCanvasElement`) using encapsulated Shadow DOM with multi-column boxes, figure highlights, single/multi selection, corner drag-resize handles, manual box drawing, and bubbling/composed `CustomEvent`s (`examslice-select`, `examslice-hover`, `examslice-update-bbox`, `examslice-add-box`).
  - Framework-agnostic `ExamSliceController` (`EventTarget` + `subscribe()`) for Vanilla HTML, Svelte, Angular, Solid, Astro, and CDN ESM (`@examslice/elements/define`).
  - Added runnable zero-build starter in `examples/html-cdn/index.html` and full Vitest DOM test suite.
- **Studio Auto-Locale Routing & GEO Infrastructure (`apps/studio`)**:
  - Automatic first-visit browser-language routing (`zh*` on `/`, non-`zh*` to `/en/*`) with crawler exemption, saved preference priority, and smart default model mirror alignment (`modelscope` vs `huggingface`).
  - Added `/llms-full.txt`, AI-crawler-friendly `robots.txt`, `SoftwareApplication + FAQPage` JSON-LD `@graph` across all 12 pre-rendered HTML pages, and a tool-selection matrix comparing ExamSlice against PaddleOCR, MinerU, and Docling.

## [0.1.8] - 2027-01-02

### Added
- **Official React 18/19 SDK (`@examslice/react`)**:
  - `useExamSlicer()` hook managing WebGPU/WASM model initialization, progress events, direct browser input decoding (`File`, `Blob`, `HTMLImageElement`, `HTMLCanvasElement`, `ImageBitmap`, `ImageData`, `RgbaImage`), request cancellation, staleness guards, reactive tree-editing helpers (`updateNodeBox`, `mergeNodes`, `deleteNode`, `addManualNode`), and React Strict-Mode-safe auto-disposal.
  - Zero-CSS-dependency interactive `<ExamSliceCanvas />` SVG overlay supporting multi-column boxes, figure highlights, single/multi selection, corner drag-resize handles, and manual box drawing.
- **Official Vue 3 SDK (`@examslice/vue`)**:
  - `useExamSlicer()` Composition API composable with `ShallowRef`/`ComputedRef` reactivity, automatic `onScopeDispose` cleanup, cancellation & staleness guards, and reactive tree-editing helpers.
  - Zero-CSS-dependency interactive `<ExamSliceCanvas />` Vue 3 component with typed emits (`select`, `hover`, `update:bbox`, `add-box`).
- **Framework Examples & Docs**:
  - Added runnable starter templates in `examples/react-vite` and `examples/vue-vite`.
  - Added a dedicated **React & Vue SDK** section to Studio `/docs`, updated `README.md` / `README.zh-CN.md`, and wired `@examslice/react` & `@examslice/vue` into automated npm provenance releases.

## [0.1.7] - 2027-01-02

### Fixed
- **ONNX Session Ownership, Fallback & Worker Lifecycle Hardening (`@examslice/webgpu`)**:
  - Made `initModels()` transactional and single-flight per requested backend; partial failures and superseded initializations now release every acquired session cleanly, and WebGPU→WASM fallbacks drain and replace slots atomically.
  - Serialized worker `init` / `slice` / `dispose` commands, guarded automatic `onmessage` binding to dedicated worker scopes, validated unknown payloads and duplicate active request IDs, and deduplicated concurrent cold model downloads.
  - Added streaming byte-cap + `AbortSignal`/timeout enforcement on model downloads and graceful best-effort OPFS fallback to memory when browser storage is denied or quota-limited.
- **Silent Content Loss & Algorithm Robustness (`@examslice/core`, `@examslice/webgpu`)**:
  - Bounded `注意事项：` notice swallowing so numbered question sequences on unsectioned pages are preserved; fixed section-heading matching (`第1题图` no longer triggers a false section; `第Ⅰ卷`/`第一卷`/`Part I` recognized) and scoped figure caption links to their current section first.
  - Added local anchor recovery and complete block-accounting verification in `decodeNeuralGroupTree`, preserved geometry in `enableOcr: false` layout-only preview mode, enforced strict schema/coverage validation before accepting VLM refinements or Pro API responses, and hardened `editor.ts` merge/delete deduplication and `sharedRefIds` cleanup.
- **Studio Reliability & Zero-Data-Loss Editing (`apps/studio`)**:
  - Fixed worker client deadlock when switching mirrors/backends mid-run, cached worker initialization across repeated Slice calls, introduced document generation & page revision guards against overlapping loads/edits, kept `PlaygroundPage` / `DocsPage` mounted across 中文 ↔ EN switches (preserving `#hash` and `?query`), and ensured PDF.js `loadingTask.destroy()` + canvas cleanup + blob URL revocation in `finally`.

### Changed
- **72% Smaller Studio Homepage Bundle & Improved First-Run UX (`apps/studio`)**: Lazy-loaded `PlaygroundPage` / `DocsPage` / `ComparePage` and dynamically imported `pdfRenderer` on demand, cutting the initial homepage JS bundle from `1,584 kB` (`481 kB` gzip) to `439 kB` (`138 kB` gzip), and added explicit first-download OPFS cache hints.
- **Engineering Standards, Tests & CI Security**: Added `@biomejs/biome` linting in CI, added the first Studio unit test suite (**89 total unit tests** across all 4 packages), pinned GitHub Actions to full commit SHAs with least-privilege permissions, defaulted manual `release.yml` dispatch to `dry_run: true`, aligned `engines.node` to `>=22.13.0`, and generated `docs/assets/social-preview.png` (`1280×640`).

## [0.1.6] - 2027-01-02

### Fixed
- **Cached Model Integrity Verification & Self-Healing Refetch (`@examslice/webgpu`, #9 / #10 by `@muhammadrauf786`)**:
  - `ModelLoader.loadBytes()` now validates both cached hits and fresh downloads against manifest `sizeBytes` and SHA-256 (`verifySha256: true`); corrupt or truncated cache entries are evicted and refetched automatically, failed downloads are never cached, and unavailable `crypto.subtle.digest` fails loudly with an explicit opt-out message (`verifySha256: false`).
  - `OpfsModelCache.set()` now aborts its writable stream on error so interrupted writes cannot leave truncated artifacts under the final cache key; `MemoryModelCache` copies buffers on read/write to isolate cached bytes from caller mutation.

### Changed
- **Default Chinese Locale for Studio (`apps/studio`)**: `examslice.cc` now serves Chinese (`zh-CN`) by default at `/`, exposes English at `/en/*`, and retains backward-compatible `/zh-CN/*` routes and static SEO pages.

## [0.1.5] - 2027-01-01

### Fixed
- **Monotonic Question-Number Sequence Consistency (`@examslice/webgpu`)**:
  - Promotes column-aligned monotonically increasing top-level Arabic question numbers (e.g. `7. -> 8.`) out of `ROLE_I_QUESTION`/`ROLE_I_SUBQ` into independent `ROLE_B_QUESTION` anchors so tightly spaced consecutive questions no longer merge together.
  - Absorbs unnumbered continuation prose paragraphs sandwiched strictly between consecutive numbered questions (`N` and `N+1`, or continuing an open non-MCQ question directly into its `(1)/(2)` sub-questions) as `ROLE_I_QUESTION`, preventing multi-paragraph prompts (e.g. diary/passage stems) from splitting into phantom unnumbered questions.

## [0.1.4] - 2027-01-01

### Fixed
- **Binding/Sealing-Line Outer Bleed & Outer-Gutter Sliver Filter (`@examslice/webgpu`, `@examslice/core`)**: Added `弥封线/弥封` detection alongside `密封线/装订线`; any block strictly outside the detected binding margin cutline—or narrow adjacent-page slivers touching the outer image edge across a clear horizontal gutter from the main exam body—is now classified as `ROLE_IGNORE`.
- **First-Section Masthead Preamble Anchor (`@examslice/webgpu`, `@examslice/core`)**: Non-question masthead banners, decorative badges, duration/score blocks, and evaluation boxes strictly above the first major section header (`一、...` / `第一部分` / `Part I`) within the same column (or spanning above all columns) are filtered as `ROLE_IGNORE`, while preserving right-column top questions on A3 spreads and continuation questions above `二、...`.

## [0.1.3] - 2026-12-31

### Added
- **Ultra-Tall Image Guard in Studio (`apps/studio`)**: Detects stitched ultra-tall exam screenshots (`aspect ratio > 2.4` or `height > 3200px`) in the Playground and surfaces an explicit warning explaining why browser single-page layout models require single-page scans/PDFs, with direct guidance toward the Commercial Pro auto-split workflow.
- **Unified Model Card Generator (`scripts/upload-models-hf.py`)**: Added `--export-card` and `--card-only` modes and committed `docs/model-card.md` synced to both Hugging Face (`examslice/examslice-models`) and ModelScope (`neatfold/examslice-models`).

### Changed
- **Refreshed Package READMEs & Commercial Pro Production Benchmarks**: Updated `README.md`, `README.zh-CN.md`, `packages/examslice/README.md`, `docs/editions-comparison.md`, `apps/studio/src/pages/ComparePage.tsx`, and `apps/studio/public/llms.txt` with verified Commercial Pro metrics (`26/26` complex multi-column/handwritten STEM recall, `100%` OMR accuracy with `0` erasure false positives, `20k` FTS5 bank `6.75 ms` cold search / `19,022 QPS`, Typst A3 sealed PDF + native OMML Word, and LibreOffice + PDFium PPTX-to-whiteboard handoff).

## [0.1.2] - 2026-12-31

### Added
- **Browser In-Domain Pure-2D Grouper (`v0.5`, 3.35 MB)**: Retrained with `maybe_augment_reading_passage()` multi-paragraph reading augmentation, boosted `B_MATERIAL / I_MATERIAL` class weighting, and `83` additional zero-overlap browser-domain reading & 65/35 workbook pages (`98.73%` shuffled 2D reading-order accuracy, `99.33%` on synthetic multi-column layouts, `88.30%` `bQ_F1`; weights live on both Hugging Face and ModelScope with SHA-256 verification).
- **Unified OOD Generalization & Hierarchy-Fair Benchmark (`scripts/eval-generalization.py`)**: End-to-end browser-parity evaluator with built-in train/eval leakage auditing (`--exclude-train-jsonl`), 5-metric generalization profile (`F1@50`, `F1@70`, `Miss Rate`, `Zero-Edit@70`, `P10`), `Δ_OOD` decay, and symmetric hierarchy-fair scoring (`material + question + cross-column` segments).

### Fixed
- **Single-Row MCQ Option Fake-Column Prevention (`@examslice/core`)**: `findVerticalCuts` now requires each column partition to contain `>= 2` vertically distinct rows (`countDistinctVerticalRows`), stopping Recursive XY-Cut from slicing a single horizontal row of `A. / B. / C. / D.` options into fake columns (`col=2/3/5/6/7/8`).
- **Reading-Passage Anti-Oversplit & Question Promotion (`@examslice/webgpu`)**: Explicitly numbered Arabic questions (`24. What...`) inside `I_MATERIAL` are promoted to `B_QUESTION`, while unnumbered prose paragraphs sandwiched inside a reading passage, dialogue continuations, and `[注]` footnotes stay unified inside their parent `material`/`question` node.

### Verified Zero-Overlap Blind Gains (`v0.4 → v0.5`, 0% Train Overlap)
- **49-Page Locked 5-Domain Blind Set**: Flat `F1@50: 50.7% → 57.3% (+6.6%)`, `F1@70: 42.5% → 49.0% (+6.5%)`, `Miss Rate: 37.6% → 26.4% (-11.2%)`; Chinese long-reading `F1@70: 38.9% → 52.0% (+13.1%)`.
- **16-Page Human-Verified Blind Set (Hierarchy-Fair)**: Math `94.7% F1@70` (`100% F1@50`, `0% miss`), Physics `91.9% F1@70`, overall `67.9% F1@50 / 60.6% F1@70` at `3.2 s/page` on CPU.

## [0.1.1] - 2026-12-31

### Added
- **Browser In-Domain Distilled Pure-2D Grouper (`v0.4`, 3.35 MB)**: Retrained directly on `276` real browser-ONNX (`PP-DocLayout-Plus-L` + `PP-OCRv5` + `@examslice/core`) extracted exam pages aligned to `qwen4-max` teacher trees (including `69` real A3 3-column exams & `40` 65/35 workbooks). Real browser-domain 2D reading-order accuracy jumped **`93.64% → 98.43%` (+4.79%)**, with `90.70%` accuracy on browser `formula` option blocks and `93.83%` on `IGNORE` page furniture.
- **Standalone Minimal Starter & GEO Discovery**: Added [`examples/vite-minimal/`](./examples/vite-minimal/README.md) with `examslice/worker` + `COOP/COEP` config, enriched npm package READMEs, and added `apps/studio/public/llms.txt`.
- **Full Mobile-Responsive Studio**: Collapsible mobile drawer navigation, horizontally scrollable sample/layer strips, pinned file-picker button, responsive docs tables, and mobile-friendly contact card across all routes (`/` and `/zh-CN/`).

### Fixed
- **A3 3-Column & Stacked-Fraction Robustness**: Prevented Recursive XY-Cut from sub-cutting narrow single columns (`< 48%` page width), boosted landscape A3 OCR Det resolution (`960 → 1280`), mapped `aside_text` binding margins to ignored furniture, suppressed giant enclosing wrapper boxes & ghost empty overlapping text blocks, tightened vertically oversized title boxes to OCR lines, bound explicit `第X题图` figure strips without stretching question bboxes, and kept stacked-fraction `formula` option blocks attached to their parent question.
- **Accurate Runtime Fallback Reporting**: `ExamSliceRuntime.sliceImage()` now reports the live `sessions.backend` when a WebGPU session falls back to WASM during inference.

## [0.1.0] - 2026-12-30

### Added
- **Pure-2D Layout-Graph Transformer (`examslice_grouper_fp16.onnx`, 3.35 MB)**: Permutation-invariant 2D spatial graph network with 14-dim pairwise spatial edge features and antisymmetric 2D pairwise reading-order prediction (`99.33%` shuffled real-page 2D order accuracy, `98.88%` on unseen synthetic 3-column / asymmetric / mixed layouts).
- **Recursive XY-Cut Ordering (`@examslice/core`)**: Column-count-agnostic horizontal band & vertical gutter partitioning supporting 1/2/3+ columns, `65/35` asymmetric workbooks, and mixed top-single + bottom-multi-column sheets.
- **Browser WebGPU / WASM Runtime (`@examslice/webgpu`)**: `onnxruntime-web` FP16 ONNX execution (`PP-DocLayout-Plus-L` + `PP-OCRv5` internal cues + `ExamSliceLayoutGrouper`), automatic WebGPU → WASM fallback, OPFS persistent caching with SHA-256 verification, and off-thread `examslice/worker`.
- **Interactive Box Editors (`@examslice/core`)**: Immutable tree helpers (`updateNodeBbox`, `mergeQuestionNodes`, `deleteQuestionNode`, `addManualQuestionNode`) for browser-based manual refinement.
- **ExamSlice Studio (`apps/studio`)**: Multi-page React + Tailwind CSS v4 + shadcn/ui demo site (`/`, `/playground`, `/docs`, `/compare`) with built-in zero-copyright demo exam sheets, multi-page PDF rendering, hierarchical crop previews, and PNG / structure-only JSON export.
- **Programmatic Upgrade Hooks**: Optional BYOK OpenAI-compatible VLM refiner and 1-line `mode: "pro"` Spilt Commercial Pro client sharing the identical `PageSliceResult` schema.
