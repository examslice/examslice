<p align="center">
  <a href="https://examslice.cc">
    <img src="./docs/assets/banner.svg" alt="ExamSlice — Local-First WebGPU & CPU (WASM) Exam Splitting Engine" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://examslice.cc"><img alt="Live Demo" src="https://img.shields.io/badge/Live%20Demo-examslice.cc-274fee?style=flat-square" /></a>
  <a href="https://www.npmjs.com/package/examslice"><img alt="npm version" src="https://img.shields.io/npm/v/examslice?style=flat-square&color=cb3837&logo=npm" /></a>
  <a href="https://github.com/examslice/examslice/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/examslice/examslice/ci.yml?branch=main&style=flat-square&label=CI" /></a>
  <a href="./LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/License-Apache--2.0-274fee?style=flat-square" /></a>
  <img alt="Runtime" src="https://img.shields.io/badge/Runtime-WebGPU%20%2B%20CPU%20(WASM)-10b981?style=flat-square" />
  <img alt="Model" src="https://img.shields.io/badge/Pure--2D%20Grouper-3.35%20MB-6366f1?style=flat-square" />
  <a href="https://huggingface.co/examslice/examslice-models"><img alt="Hugging Face Models" src="https://img.shields.io/badge/Hugging%20Face-examslice%2Fexamslice--models-ffd21e?style=flat-square&logo=huggingface&logoColor=000" /></a>
  <a href="https://www.modelscope.cn/models/neatfold/examslice-models"><img alt="ModelScope Models" src="https://img.shields.io/badge/ModelScope-neatfold%2Fexamslice--models-624aff?style=flat-square" /></a>
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-Strict-3178c6?style=flat-square" />
</p>

<p align="center">
  <a href="https://examslice.cc/en/"><strong>Live Studio (EN)</strong></a> ·
  <a href="https://examslice.cc/zh-CN/"><strong>在线演示站 (中文)</strong></a> ·
  <a href="https://examslice.cc/en/playground"><strong>Playground</strong></a> ·
  <a href="./README.zh-CN.md"><strong>简体中文</strong></a> ·
  <a href="https://huggingface.co/examslice/examslice-models">Hugging Face</a> ·
  <a href="https://www.modelscope.cn/models/neatfold/examslice-models">ModelScope</a> ·
  <a href="./docs/sdk-guide.md">SDK Guide</a> ·
  <a href="./docs/editions-comparison.md">Open Source vs Pro</a>
</p>

---

## ✨ Highlights

- **Pure-2D Layout-Graph Transformer (`3.35 MB`)** — Permutation-invariant 2D spatial graph network + **Recursive XY-Cut** with binding-margin bleed guards, masthead preamble anchoring, and monotonic question-number consistency. Zero hardcoded 1/2-column heuristics; handles 1/2/3+ columns, `65/35` workbooks, and `1+2` mixed layouts.
- **Multi-Level Nesting Tree** — Outputs structured `Section → Material / Question → Sub-Question → Linked Figures` (`QuestionNode[]`) with per-column cross-stitch `bboxes` and standalone figure crops.
- **WebGPU & Pure CPU (WASM)** — Hardware-accelerated via WebGPU (`~1.1–1.6s/page`) with transparent fallback to multi-threaded CPU WASM SIMD on machines without a GPU.
- **100% Local & Private** — Runs inside a browser Web Worker with cooperative `AbortSignal` cancellation. Weights are SHA-256 verified and cached in local **OPFS** (with automatic in-memory fallback when OPFS is unavailable); exam images and PDFs never leave the device.
- **Framework SDKs & Interactive Studio** — Official `@examslice/react`, `@examslice/vue`, and zero-framework `@examslice/elements` Web Component packages, plus a bilingual shadcn/ui Studio (`/en/`, `/zh-CN/`, `/playground`, `/docs`, `/compare`) with 5 built-in layouts, legacy-compatible multi-page PDF parsing, touch/pointer box editors, and PNG/JSON export.

---

## 🎬 Live Demo & Multi-Layout Showcase

<p align="center">
  <img src="./docs/assets/demo.gif" alt="ExamSlice Animated Multi-Layout Splitting Demo (2-Col, A3 3-Column, 65/35 Workbook, 1+2 Mixed)" width="100%" />
</p>

<details open>
<summary><strong>🖼️ In-Browser Playground Screenshot (Real Local ONNX Inference + Cropped Tree)</strong></summary>

<p align="center">
  <img src="./docs/assets/studio-playground.png" alt="ExamSlice Studio Playground running real local ONNX splitting and nested cropping" width="100%" />
</p>

</details>

<p align="center">
  <img src="./docs/assets/layouts-showcase.svg" alt="ExamSlice Multi-Layout Support: 2-Col Cross-Stitch, A3 3-Column, 65/35 Asymmetric, 1+2 Mixed" width="100%" />
</p>

---

## 🏗️ Architecture

<p align="center">
  <img src="./docs/assets/architecture.svg" alt="ExamSlice 4-Stage On-Device Inference Architecture" width="100%" />
</p>

---

## 🚀 Quick Start

```bash
pnpm add examslice
```

```ts
import { createExamSlicer } from "examslice";

const slicer = createExamSlicer({
  mode: "local",
  mirror: "huggingface",   // or "modelscope" (CN) / custom `modelBaseUrl`
  preferredBackend: "auto", // auto WebGPU -> CPU (WASM) fallback
});

const result = await slicer.sliceImage(imageData, {
  enableAntiMergeSplit: true,
  enableNeuralGrouper: true,
});

console.log(result.nodes); // Section -> Question -> Sub-Question -> Figure
```

### React, Vue 3 & Web Component SDKs

Official lightweight framework adapters include auto-disposing hooks/composables (`useExamSlicer`), a zero-framework Custom Element (`<exam-slice-canvas>` for Vanilla HTML / Svelte / Angular / Solid), and interactive SVG bounding-box editing:

```bash
# React 18 / 19
pnpm add @examslice/react

# Vue 3
pnpm add @examslice/vue

# Zero-framework Web Component (Vanilla HTML / Svelte / Angular / Solid)
pnpm add @examslice/elements
```

<details>
<summary><strong>⚛️ React (<code>@examslice/react</code>), 💚 Vue 3 (<code>@examslice/vue</code>) &amp; 🧩 Web Component (<code>@examslice/elements</code>)</strong></summary>

```tsx
// React (see examples/react-vite)
import { ExamSliceCanvas, useExamSlicer } from "@examslice/react";

const { status, nodes, result, slice, updateNodeBox } = useExamSlicer({
  config: { mirror: "huggingface", preferredBackend: "auto" },
});
await slice(file); // accepts File, Blob, HTMLImageElement, Canvas, ImageData, RgbaImage
```

```vue
<!-- Vue 3 (see examples/vue-vite) -->
<script setup lang="ts">
import { ExamSliceCanvas, useExamSlicer } from "@examslice/vue";

const { status, nodes, result, slice, updateNodeBox } = useExamSlicer({
  config: { mirror: "huggingface", preferredBackend: "auto" },
});
</script>
```

```html
<!-- Zero-build CDN Web Component (see examples/html-cdn) -->
<exam-slice-canvas id="canvas" editable></exam-slice-canvas>
<script type="module">
  import "https://esm.sh/@examslice/elements@0.2.0/define";
  import { ExamSliceController } from "https://esm.sh/@examslice/elements@0.2.0";

  const slicer = new ExamSliceController({
    config: { mirror: "huggingface", preferredBackend: "auto" },
  });
  const canvas = document.getElementById("canvas");
  const result = await slicer.slice(file);
  canvas.src = URL.createObjectURL(file);
  canvas.imageWidth = result.width;
  canvas.imageHeight = result.height;
  canvas.nodes = result.nodes;
</script>
```

</details>

<details>
<summary><strong>🧵 Off-Thread Web Worker & Pure CPU (WASM) Configuration</strong></summary>

```ts
// slicer.worker.ts
import "examslice/worker";

// Force pure CPU (WASM) mode without a GPU
const cpuSlicer = createExamSlicer({
  preferredBackend: "wasm",
  wasmNumThreads: 4, // requires COOP/COEP headers for multi-threaded SIMD
});
```

See [docs/sdk-guide.md](./docs/sdk-guide.md) for the complete Worker protocol, `QuestionNode` schema, interactive box editors, and self-hosting CDN setup.

</details>

---

## 📊 Benchmarks, Comparisons & Editions

### ExamSlice vs. General Document Parsers

| Dimension | ExamSlice (`v0.2.0`) | PaddleOCR | MinerU | Docling |
| :--- | :--- | :--- | :--- | :--- |
| **Runtime** | **100% In-Browser (WebGPU / CPU WASM)** | Python / C++ Server | Python + GPU Server | Python Server |
| **Primary Output** | **Section → Question → Sub-Q → Figure tree** | Flat OCR lines / layout regions | Generic PDF-to-Markdown / JSON | Generic PDF/Office JSON / Markdown |
| **Cross-Column BBoxes** | **Native multi-segment `bboxes`** | Not built-in | Reading order only | Reading order only |
| **Question-Figure Linking** | **Native `figureBboxes` per question** | Standalone figures | Standalone images | Standalone images |
| **Frontend SDK & Editor** | **React, Vue 3, Web Component + SVG editor** | None | None | None |
| **Best Fit** | **Exam splitting, EdTech web apps, zero-upload** | General OCR & tables | Papers / reports to Markdown | Enterprise doc ingestion & RAG |

See the full interactive comparison matrix at [examslice.cc/en/compare](https://examslice.cc/en/compare).

### Open Source vs. Spilt Commercial Pro

Evaluated on the identical 12-page multi-subject validation set (`ccace/chinese-exam-question-regions`, 64 ground-truth questions):

| Metric | ExamSlice Open Source (`0 VLM`) | Spilt Commercial Pro |
| :--- | :---: | :---: |
| **F1@50** | 88.2% | **97.7%** |
| **Strict F1@70** | 77.9% | **96.2%** |
| **Precision@50** | 83.3% | **95.5%** |
| **Recall@50** | 93.8% | **100.0%** |
| **Box mIoU** | 0.870 | **0.930** |
| **Miss Rate** | 6.2% | **0.0%** |

| Feature | ExamSlice Open Source | Spilt Commercial Pro |
| :--- | :---: | :---: |
| In-browser WebGPU & CPU (WASM), zero upload | ✓ | Cloud / On-Prem |
| Section → Question → Sub-Q → Figure nesting | ✓ | ✓ |
| 2/3-column, 65/35 & 1+2 mixed layouts | ✓ | ✓ |
| Cross-column multi-segment `bboxes` & figure crops | ✓ | ✓ |
| Interactive box editor & PNG / JSON export | ✓ | ✓ |
| Ultra-tall stitched screenshot auto-slicing | ✕ | ✓ |
| Camera paper crop, perspective deskew & lighting enhance | ✕ | ✓ |
| 8B SoM LoRA VLM + strong VLM Refiner (handwritten & STEM) | ✕ | ✓ |
| Cross-page PDF stitching & answer-sheet backfill | ✕ | ✓ |
| Heavy handwriting erasure & AI batch grading | ✕ | ✓ |
| Typst A3 sealed PDF, native OMML Word & supervision/mistake reports | ✕ | ✓ |
| High-precision multi-page PDF OMR grading (crease, shadow & erasure resilient) | ✕ | ✓ |
| Millisecond-level school question bank & full-text knowledge search | ✕ | ✓ |
| Second-level PPTX/WPS-to-whiteboard handoff, 2D/3D STEM & K-12 multi-role suite | ✕ | ✓ |
| License | `Apache-2.0` | Commercial / API |

> **Open-Source Scope & Limitations**: ExamSlice Open Source (`0 VLM`, `3.35 MB`) is optimized for clean single-page exam images and multi-page PDFs. It does **not** include ultra-tall stitched screenshot auto-slicing (single-page models resize inputs to `800–960px`), camera perspective deskew / handwriting erasure, VLM semantic refiner for complex long reading passages / irregular magazine cards, cross-page question stitching, or LaTeX / Word (OMML) export — all of which are provided in **Spilt Commercial Pro** ([full comparison](./docs/editions-comparison.md)).

---

## 📦 Packages

| Package | Description |
| :--- | :--- |
| [`examslice`](./packages/examslice) | Unified browser SDK (`examslice` + `examslice/worker`) |
| [`@examslice/react`](./packages/react) | React 18/19 `useExamSlicer` hook & interactive `<ExamSliceCanvas />` |
| [`@examslice/vue`](./packages/vue) | Vue 3 `useExamSlicer` composable & interactive `<ExamSliceCanvas />` |
| [`@examslice/elements`](./packages/elements) | Zero-framework Web Component (`<exam-slice-canvas>`) & `ExamSliceController` (Vanilla HTML / Svelte / Angular / Solid) |
| [`@examslice/core`](./packages/core) | Zero-dependency TS geometry, Recursive XY-Cut, anti-merge & tree editors |
| [`@examslice/webgpu`](./packages/webgpu) | `onnxruntime-web` WebGPU/WASM runtime, OPFS cache & SHA-256 loader |
| [`@examslice/studio`](./apps/studio) | Multi-page React + shadcn/ui Studio (`/`, `/playground`, `/docs`, `/compare`) |

---

## 🗺️ Roadmap

- [x] Pure-2D permutation-invariant Layout-Graph Transformer (`3.35 MB` FP16 ONNX)
- [x] Recursive XY-Cut arbitrary multi-column & mixed-region partitioning
- [x] Browser WebGPU + CPU (WASM) runtime with OPFS SHA-256 cache (with in-memory fallback), Web Worker & cooperative cancellation
- [x] Official framework SDKs: `@examslice/react`, `@examslice/vue`, and `@examslice/elements` (Web Component / CDN)
- [x] Bilingual multi-page Studio with 5 built-in layouts, multi-page PDF support & interactive touch/pointer box editors
- [ ] Lightweight mobile preset (`~50 MB` total download for instant cold start)
- [ ] Batch multi-page PDF splitting and per-question ZIP export in Studio
- [ ] Optional npm CLI & Node.js ONNX Runtime adapter

---

## 🛠️ Local Development

```bash
pnpm install
pnpm lint
pnpm check-types
pnpm test
pnpm build
pnpm dev
```

Open `http://localhost:4173` to launch **ExamSlice Studio**. Vite automatically serves local weights under `./models/*` with `COOP/COEP` headers enabled.

## 🤝 Contact, Community & License

- **Commercial Pro / Enterprise & Engineering Contact**: [`ooxpage@gmail.com`](mailto:ooxpage@gmail.com) · [Open Source vs Pro](https://examslice.cc/en/compare)
- **WeChat Tech Support**: Scan below and note **`ExamSlice`**

<p>
  <img src="./docs/assets/wechat-qr.png" alt="ExamSlice WeChat QR Code" width="148" />
</p>

- Contributions are welcome! See [CONTRIBUTING.md](./CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).
- Security vulnerabilities: see [SECURITY.md](./SECURITY.md).
- Licensed under [Apache-2.0](./LICENSE). Third-party attributions in [NOTICE](./NOTICE).
