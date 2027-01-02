<p align="center">
  <a href="https://examslice.cc">
    <img src="https://raw.githubusercontent.com/examslice/examslice/main/docs/assets/banner.svg" alt="ExamSlice — In-Browser WebGPU & CPU (WASM) Exam Splitting SDK" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://examslice.cc"><img alt="Live Demo" src="https://img.shields.io/badge/Live%20Demo-examslice.cc-274fee?style=flat-square" /></a>
  <a href="https://www.npmjs.com/package/examslice"><img alt="npm version" src="https://img.shields.io/npm/v/examslice?style=flat-square&color=cb3837&logo=npm" /></a>
  <a href="https://github.com/examslice/examslice/blob/main/LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/License-Apache--2.0-274fee?style=flat-square" /></a>
  <img alt="Runtime" src="https://img.shields.io/badge/Runtime-WebGPU%20%2B%20CPU%20(WASM)-10b981?style=flat-square" />
  <img alt="Model" src="https://img.shields.io/badge/Pure--2D%20Grouper-3.35%20MB-6366f1?style=flat-square" />
</p>

# examslice

Local-first **WebGPU & Pure CPU (WASM)** exam-paper splitting and multi-level nesting SDK for browsers. Zero backend required, 100% private by default, powered by a **3.35 MB Pure-2D Layout-Graph Transformer** + **Recursive XY-Cut**.

- **Live Studio**: [https://examslice.cc/en/](https://examslice.cc/en/) · [中文演示站](https://examslice.cc/zh-CN/)
- **Source & Docs**: [github.com/examslice/examslice](https://github.com/examslice/examslice)
- **Pretrained Weights**: [Hugging Face](https://huggingface.co/examslice/examslice-models) · [ModelScope (CN)](https://www.modelscope.cn/models/neatfold/examslice-models)

<p align="center">
  <img src="https://raw.githubusercontent.com/examslice/examslice/main/docs/assets/demo.gif" alt="ExamSlice Multi-Layout Demo" width="100%" />
</p>

## Features

- **Any Multi-Column Layout** — 2-column, A3 3-column, `65/35` asymmetric workbooks, and `1+2` mixed pages via Recursive XY-Cut + permutation-invariant 2D Layout-Graph Transformer (`3.35 MB` FP16 ONNX), with binding-margin bleed guards, masthead anchoring, and monotonic question-number consistency.
- **Multi-Level Nesting Tree** — Outputs `Section → Material / Question → Sub-Question → Linked Figures` (`QuestionNode[]`) with per-column cross-stitch `bboxes` and standalone `figureBboxes`.
- **WebGPU + Automatic CPU (WASM) Fallback** — Hardware-accelerated via WebGPU (`~1.1–1.6s/page`) and runs seamlessly on GPU-less devices via multi-threaded WASM SIMD.
- **100% Local & Private** — Cooperative `AbortSignal` cancellation and SHA-256 verified weights cached in browser OPFS (with automatic in-memory fallback when OPFS is unavailable); exam images and PDFs never leave the user's device.

## Official Framework SDKs

Building a UI? Use the official framework adapters with interactive SVG bounding-box editing:

- **React 18 / 19**: [`@examslice/react`](https://www.npmjs.com/package/@examslice/react)
- **Vue 3**: [`@examslice/vue`](https://www.npmjs.com/package/@examslice/vue)
- **Vanilla HTML / Svelte / Angular / Solid / CDN**: [`@examslice/elements`](https://www.npmjs.com/package/@examslice/elements)

## Install

```bash
pnpm add examslice
# or
npm install examslice
```

## Quick Start

```ts
import { createExamSlicer } from "examslice";

const slicer = createExamSlicer({
  mode: "local",
  mirror: "huggingface",    // or "modelscope" (CN) / custom `modelBaseUrl`
  preferredBackend: "auto", // "auto" | "webgpu" | "wasm"
});

const controller = new AbortController();

const result = await slicer.sliceImage(imageData, {
  enableAntiMergeSplit: true,
  enableNeuralGrouper: true,
  signal: controller.signal,
  onProgress: (ev) => console.log(ev.stage, ev.message),
});

// Nested Section -> Question -> Sub-Question -> Figure hierarchy
console.log(result.nodes);
```

## Off-Thread Web Worker

```ts
// slicer.worker.ts
import "examslice/worker";
```

```ts
// main.ts
import type { WorkerRequest, WorkerResponse } from "examslice/worker";

const worker = new Worker(new URL("./slicer.worker.ts", import.meta.url), {
  type: "module",
});

worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
  if (event.data.type === "result") {
    console.log(event.data.result.nodes);
  }
};

worker.postMessage({
  id: "init-1",
  type: "init",
  config: { mirror: "huggingface", preferredBackend: "auto" },
} satisfies WorkerRequest);
```

## Interactive Box Editing Helpers

```ts
import {
  addManualQuestionNode,
  canMergeNodes,
  deleteQuestionNode,
  mergeQuestionNodes,
  updateNodeBbox,
} from "examslice";
```

## Need Commercial High-Precision Production (Spilt Commercial Pro)?

For **97.7% F1@50** production splitting on hard STEM & handwritten papers, handwriting erasure, cross-page stitching, **Typst A3 sealed PDF + native OMML Word + supervision/mistake reports**, **crease & erasure-resistant multi-page PDF OMR grading**, **millisecond-level school question banks**, and **second-level PPTX/WPS-to-whiteboard** 2D/3D STEM teaching, see [Open Source vs Commercial Pro](https://examslice.cc/en/compare) or reach out at **ooxpage@gmail.com**.

## License

Apache-2.0
