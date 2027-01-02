# Changelog

All notable changes to **ExamSlice** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
