# ExamSlice

<p align="center">
  <strong>Local-first WebGPU exam-paper &amp; PDF question splitting engine for the browser</strong><br/>
  Zero backend · 100% private on-device inference · WebGPU + WASM fallback · Optional BYOK VLM &amp; Pro Cloud
</p>

<p align="center">
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="./docs/open-source-plan.md">Architecture &amp; Roadmap</a> ·
  <a href="./docs/m1-benchmark-report.md">M1 Benchmark Report</a> ·
  <a href="./LICENSE">Apache-2.0 License</a>
</p>

---

## Why ExamSlice?

Most exam-paper splitting tools require uploading student or school papers to a cloud server, paying per page, or maintaining heavy Python/GPU backends. **ExamSlice** runs Apache-2.0 FP16 ONNX models (`PP-DocLayout-Plus-L` + `PP-OCRv5` + a 3.4 MB 2D-spatial Neural Layout-Tree Grouper) directly inside a browser **Web Worker** using **WebGPU** (with automatic **WASM** fallback):

- **100% Local & Private by Default**: Images and multi-page PDFs stay on the user's device.
- **OPFS Persistent Model Cache**: Downloads FP16 ONNX weights once (verified via SHA-256) from Hugging Face or ModelScope mirrors and caches them locally.
- **Interactive Box Editing & Export**: Drag, resize, merge, delete, or add question boxes in the browser, then export clean per-question PNG crops or structured JSON.
- **Smooth Accuracy Ladder**: Use free local WebGPU for standard printed exams, plug in any OpenAI-compatible **BYOK VLM** (`OpenAI` / `Qwen` / `Ollama` / `vLLM`), or switch in one line to **ExamSlice Pro Cloud** (`mode: "pro"`) for 97%+ zero-edit accuracy.

---

## Open-Source vs Commercial Pro Benchmark

Measured on a 12-page multi-subject validation benchmark (`ccace/chinese-exam-question-regions`, 64 ground-truth questions):

| Edition / Engine | Math | Physics | Biology | Chinese | English | Overall F1@50 | Key Capabilities |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **ExamSlice OSS (`mode: "local"`, 2D Layout-Graph, 0 VLM)** | **100.0%** | **100.0%** | **90.5%** | 40.0% | **100.0%** | **88.2%** | Free local WebGPU/WASM (~1.1–1.6s/page), permutation-invariant 2D Layout-Graph + Recursive XY-Cut (1/2/3+ cols & mixed), per-figure PNG crop, PDF & interactive box editor |
| **ExamSlice OSS + BYOK VLM** | 95%+ | 95%+ | 85%+ | 85%+ | 85%+ | **~88–94%** | Bring your own OpenAI-compatible VLM or local Ollama |
| **Commercial Pro (`mode: "pro"`)** | **98%+** | **98%+** | **97%+** | **96%+** | **96%+** | **97.7%** | Finetuned SoM LoRA VLM, handwriting erasure, dual-source LaTeX transcription, answer-sheet auto-backfill, editable OMML Word export |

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
  mirror: "huggingface", // or "modelscope" for CN mirror
});

const result = await slicer.sliceImage(imageData, {
  enableOcr: true,
  enableAntiMergeSplit: true,
  onProgress: (ev) => console.log(ev.stage, ev.message),
});

console.log(result.nodes);

// 2. Optional: 1-line upgrade to Commercial Pro Cloud (same PageSliceResult schema)
const proSlicer = createExamSlicer({
  mode: "pro",
  pro: { apiKey: "pk_live_..." },
});
```

---

## Workspace Layout

| Package / App | npm Name | Description |
| :--- | :--- | :--- |
| `packages/core` | `@examslice/core` | Zero-dependency TS geometry, column ordering, basic anti-merge, grouping & box editors |
| `packages/webgpu` | `@examslice/webgpu` | `onnxruntime-web` WebGPU/WASM pipeline (`PP-DocLayout` + `PP-OCRv5`), OPFS cache, Worker, BYOK VLM & Pro client |
| `packages/examslice` | `examslice` | Unified SDK entry (`examslice` + `examslice/worker`) |
| `apps/studio` | `@examslice/studio` | Vite + React local WebGPU & multi-page PDF studio workbench |
| `models/manifest.json` | — | Verified FP16 ONNX manifest & SHA-256 checksums (weights hosted on Hugging Face / ModelScope) |

---

## Local Development

```bash
pnpm install
pnpm check-types
pnpm test
pnpm build
pnpm dev
```

Open `http://localhost:4173` to launch **ExamSlice Studio**. During local development, Vite automatically serves any ONNX files in `./models/` under `/models/*` with `COOP/COEP` headers enabled.

## License & Attributions

Licensed under the [Apache License 2.0](./LICENSE). See [NOTICE](./NOTICE) for upstream model and runtime attributions.
