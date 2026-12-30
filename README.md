# ExamSlice

<p align="center">
  <strong>Local-first WebGPU exam-paper splitting &amp; multi-level nesting engine for the browser</strong><br/>
  Zero backend · 100% private on-device inference · Pure-2D Layout-Graph NN · WebGPU + WASM fallback
</p>

<p align="center">
  <img alt="License: Apache-2.0" src="https://img.shields.io/badge/License-Apache--2.0-274fee.svg" />
  <img alt="TypeScript Strict" src="https://img.shields.io/badge/TypeScript-Strict-3178c6.svg" />
  <img alt="Runtime: WebGPU / WASM" src="https://img.shields.io/badge/Runtime-WebGPU%20%2B%20WASM-10b981.svg" />
  <img alt="PRs Welcome" src="https://img.shields.io/badge/PRs-welcome-16a34a.svg" />
</p>

<p align="center">
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="./docs/sdk-guide.md">SDK &amp; Architecture Guide</a> ·
  <a href="./docs/editions-comparison.md">Open Source vs Pro</a> ·
  <a href="./docs/m1-benchmark-report.md">Benchmark Report</a> ·
  <a href="./CHANGELOG.md">Changelog</a>
</p>

---

## Why ExamSlice?

Most exam-paper splitting tools force you to upload student or school exams to remote servers, pay per page, or maintain GPU backends. **ExamSlice** focuses on **visual question splitting & multi-level hierarchy nesting** (`Section → Material / Question → Sub-Question → Linked Figures`) completely inside a browser **Web Worker** using **WebGPU** (with automatic **WASM** fallback):

- **100% Local & Private by Default**: Images and multi-page PDFs never leave the user's device.
- **Pure-2D Layout-Graph Transformer (`3.35 MB` FP16)**: Permutation-invariant 2D spatial graph network + **Recursive XY-Cut** with zero hardcoded 1/2-column assumptions — natively handles 1/2/3+ columns, `65/35` asymmetric workbooks, and mixed-region layouts.
- **Rich Multi-Level Nesting & Cropping**: Outputs structured `QuestionNode[]` trees with multi-segment cross-column `bboxes`, nested `(1)/(2)/(3)` sub-questions, and independent `figureBboxes` for one-click PNG export.
- **OPFS Persistent Model Cache**: Downloads Apache-2.0 FP16 ONNX weights once (verified via SHA-256) from Hugging Face, ModelScope, or your own CDN and caches them locally.
- **Multi-Page Interactive Studio (`apps/studio`)**: Built with React, React Router, Tailwind CSS v4, and shadcn/ui (`/`, `/playground`, `/docs`, `/compare`), featuring built-in zero-copyright demo sheets, multi-page PDF rendering, drag/resize/merge/delete box editing, and PNG / structure-only JSON export.

---

## Architecture Pipeline

```text
Exam Image / PDF Page Canvas (RGBA ImageData)
  │
  ▼  Stage 1: PP-DocLayout-Plus-L (FP16 ONNX, 62.4 MB)
Atomic Layout Blocks (text, title, formula, table, figure, caption)
  │
  ▼  Stage 2: Internal Line-Level Cues & Anti-Merge Split
De-merged Atomic Question Blocks (zero OCR noise exposed in UI)
  │
  ▼  Stage 3: Pure-2D Layout-Graph Transformer (examslice_grouper_fp16.onnx, 3.35 MB)
2D Node Roles + 2D Parent Edges + Antisymmetric 2D Pairwise Reading-Order Logits
  │
  ▼  Stage 4: Recursive XY-Cut + 2D Kahn Topological Tree Decoding (@examslice/core)
Nested QuestionNode[] Tree (Section → Question → Sub-Question → Figure + Cross-Column bboxes)
```

---

## Open Source (ExamSlice) vs. Commercial Pro (Spilt)

See the full matrix and methodology in [docs/editions-comparison.md](./docs/editions-comparison.md).

### 1. Ground-Truth Benchmark (Identical 12-Page Multi-Subject Set)

Measured on `ccace/chinese-exam-question-regions` (12 pages, 64 ground-truth questions across Math, Physics, Biology, Chinese, and English):

| Edition / Engine | F1@50 | Strict F1@70 | Precision@50 | Recall@50 | Box mIoU | Miss Rate |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **ExamSlice Open Source (`mode: "local"`, 0 VLM)** | **88.2%** | **77.9%** | 83.3% | 93.8% | 0.870 | 6.2% |
| **Spilt Commercial Pro (`mode: "pro"`)** | **97.7%** | **96.2%** | **95.5%** | **100.0%** | **0.930** | **0.0%** |

> On clean printed STEM/English pages, the local 2D model works strongly out of the box, while Commercial Pro leads by **+18.3 pp on strict `F1@70` boundary precision**, achieves **0% miss rate**, and handles long Chinese reading passages, handwriting erasure, LaTeX/OMML Word export, and 200+ page batch PDF queues.

### 2. Capability Comparison

| Dimension | ExamSlice Open Source (`Apache-2.0`) | Spilt Commercial Pro (Cloud / On-Prem) |
| :--- | :--- | :--- |
| **Runtime & Privacy** | 100% browser WebGPU / WASM, zero server upload, zero server cost | Managed Cloud API or air-gapped on-premise GPU cluster |
| **Core Model** | `PP-DocLayout-Plus-L` FP16 + `3.35 MB` Pure-2D Layout-Graph NN | Finetuned `8B SoM LoRA VLM` + Cloud Strong VLM Refiner routing |
| **Splitting & Nesting** | Single-page `Section → Question → Sub-Q → Figure` + cross-column `bboxes` | Deep nesting + **cross-page PDF stitching** + shared reading materials |
| **Multi-Column & Irregular** | Recursive XY-Cut + 2D topo-sort (1/2/3+ cols & 65/35 workbooks) | Parallel **K-column HD VLM** + full-page strong VLM fallback for irregular cards |
| **Handwriting / LaTeX / Word** | Focused purely on visual splitting & PNG / JSON crops | Heavy handwriting erasure, dual-source LaTeX/table OCR, editable **OMML Word / Markdown** |
| **Batch Production & Bank** | Browser interactive editing (drag, resize, merge, delete, crop) | 200+ page resumable PDF batch queue, **auto answer-sheet backfill**, question bank & grading |
| **Best Fit** | Web apps, Electron tools, privacy-first teacher tools, interactive cropping | Question-bank factories, schools, exam publishing & high-throughput platforms |

---

## Quick Start (SDK)

```bash
pnpm add examslice
```

```ts
import { createExamSlicer } from "examslice";

// 1. Default: 100% local browser WebGPU/WASM (free, zero upload)
const slicer = createExamSlicer({
  mode: "local",
  mirror: "huggingface", // or "modelscope" for CN mirror, or custom `modelBaseUrl`
  preferredBackend: "auto",
});

// 2. Pass RGBA ImageData from any <canvas>, image upload, or pdfjs-dist page
const result = await slicer.sliceImage(imageData, {
  enableAntiMergeSplit: true,
  enableNeuralGrouper: true,
  onProgress: (ev) => console.log(ev.stage, ev.message),
});

// 3. Traverse nested Section -> Question -> Sub-Question -> Figure tree
for (const node of result.nodes) {
  console.log(node.nodeType, node.label, {
    segments: node.bboxes,
    figures: node.figureBboxes,
    children: node.children,
  });
}
```

For Web Worker integration, interactive box editing helpers, self-hosting ONNX weights, and full `QuestionNode` schema documentation, read [docs/sdk-guide.md](./docs/sdk-guide.md).

---

## Workspace Layout

| Package / App | npm Name | Description |
| :--- | :--- | :--- |
| `packages/core` | `@examslice/core` | Zero-dependency TS geometry, Recursive XY-Cut ordering, anti-merge, grouping & box editors |
| `packages/webgpu` | `@examslice/webgpu` | `onnxruntime-web` WebGPU/WASM runtime, OPFS cache, Web Worker bridge, BYOK/Pro hooks |
| `packages/examslice` | `examslice` | Unified SDK entry (`examslice` + `examslice/worker`) |
| `apps/studio` | `@examslice/studio` | Multi-page React + shadcn/ui + Tailwind CSS Studio (`/`, `/playground`, `/docs`, `/compare`) |
| `models/manifest.json` | — | Verified FP16 ONNX manifest & SHA-256 checksums |

---

## Local Development

```bash
pnpm install
pnpm check-types
pnpm test
pnpm build
pnpm dev
```

Open `http://localhost:4173` (or `/playground`) to launch **ExamSlice Studio**. During local development, Vite automatically serves ONNX files in `./models/` under `/models/*` with `COOP/COEP` headers enabled.

## Community, Security & License

- Contributions welcome! Read [CONTRIBUTING.md](./CONTRIBUTING.md) and our [Code of Conduct](./CODE_OF_CONDUCT.md).
- Report security issues privately via [SECURITY.md](./SECURITY.md).
- Licensed under [Apache License 2.0](./LICENSE). See [NOTICE](./NOTICE) for upstream model and runtime attributions.
