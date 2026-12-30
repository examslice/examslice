# Changelog

All notable changes to **ExamSlice** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-30

### Added
- **Pure-2D Layout-Graph Transformer (`examslice_grouper_fp16.onnx`, 3.35 MB)**: Permutation-invariant 2D spatial graph network with 14-dim pairwise spatial edge features and antisymmetric 2D pairwise reading-order prediction (`99.33%` shuffled real-page 2D order accuracy, `98.88%` on unseen synthetic 3-column / asymmetric / mixed layouts).
- **Recursive XY-Cut Ordering (`@examslice/core`)**: Column-count-agnostic horizontal band & vertical gutter partitioning supporting 1/2/3+ columns, `65/35` asymmetric workbooks, and mixed top-single + bottom-multi-column sheets.
- **Browser WebGPU / WASM Runtime (`@examslice/webgpu`)**: `onnxruntime-web` FP16 ONNX execution (`PP-DocLayout-Plus-L` + `PP-OCRv5` internal cues + `ExamSliceLayoutGrouper`), automatic WebGPU → WASM fallback, OPFS persistent caching with SHA-256 verification, and off-thread `examslice/worker`.
- **Interactive Box Editors (`@examslice/core`)**: Immutable tree helpers (`updateNodeBbox`, `mergeQuestionNodes`, `deleteQuestionNode`, `addManualQuestionNode`) for browser-based manual refinement.
- **ExamSlice Studio (`apps/studio`)**: Multi-page React + Tailwind CSS v4 + shadcn/ui demo site (`/`, `/playground`, `/docs`, `/compare`) with built-in zero-copyright demo exam sheets, multi-page PDF rendering, hierarchical crop previews, and PNG / structure-only JSON export.
- **Programmatic Upgrade Hooks**: Optional BYOK OpenAI-compatible VLM refiner and 1-line `mode: "pro"` Spilt Commercial Pro client sharing the identical `PageSliceResult` schema.
