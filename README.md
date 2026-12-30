# ExamSlice

Local-first **WebGPU** exam-paper question splitting engine that runs directly in the browser — zero backend required, 100% private by default, with optional BYOK (Bring-Your-Own-Key) VLM refinement and one-line upgrade to Commercial Pro Cloud.

> 面向浏览器的本地优先 WebGPU 试卷切题引擎：零后端、100% 本地隐私推理，支持 WebGPU → WASM 自动降级、浏览器端框选微调导出与可选 VLM 精修。

## Features

- **In-Browser WebGPU + WASM Fallback (`@examslice/webgpu`)**: Runs Apache-2.0 FP16 ONNX models (`PP-DocLayout-Plus-L` + `PP-OCRv5` with aspect-ratio-bucketed batched recognition) inside a browser Web Worker via `onnxruntime-web`, with automatic WASM fallback.
- **Zero-Dependency Splitting Core (`@examslice/core`)**: Pure TypeScript geometry primitives, basic line-level anti-merge splitting, multi-column reading order, exam preamble filtering, and interactive box-editing helpers.
- **OPFS Local Model Cache & SHA-256 Verification**: Downloads FP16 ONNX weights once from Hugging Face or ModelScope mirrors and caches them locally in the Origin Private File System.
- **Multi-Page PDF & Interactive Studio (`apps/studio`)**: Renders multi-page PDFs locally with `pdfjs-dist` (zero upload), supports drag/resize/merge/delete box editing, and exports per-question PNG crops or multi-page JSON.
- **BYOK VLM & One-Line Pro Cloud Upgrade**: Connect any OpenAI-compatible VLM (`OpenAI` / `Qwen` / `Ollama` / `vLLM`), or switch seamlessly to `createExamSlicer({ mode: "pro", pro: { apiKey } })` for 97%+ zero-edit accuracy.

## Workspace Layout

| Package / App | npm Name | Description |
| :--- | :--- | :--- |
| `packages/core` | `@examslice/core` | Pure TypeScript types, geometry math, anti-merge, column ordering, grouping & box editors |
| `packages/webgpu` | `@examslice/webgpu` | Browser WebGPU/WASM ONNX pipeline (`PP-DocLayout` + `PP-OCRv5`), OPFS cache & Web Worker |
| `packages/examslice` | `examslice` | Unified SDK entry package (`pnpm add examslice`) + `examslice/worker` |
| `apps/studio` | `@examslice/studio` | Vite + React + TypeScript interactive local WebGPU workbench |
| `models/manifest.json` | — | Verified FP16 ONNX manifest & SHA-256 checksums (weights hosted on Hugging Face / ModelScope) |

## SDK Usage

```ts
import { createExamSlicer } from "examslice";

const slicer = createExamSlicer({
  mode: "local", // 100% browser-local WebGPU/WASM (default)
  mirror: "huggingface", // or "modelscope" for CN mirror
});

const result = await slicer.sliceImage(imageData, {
  enableOcr: true,
  enableAntiMergeSplit: true,
  ocrRecBatchSize: 8,
  onProgress: (ev) => console.log(ev.stage, ev.message),
});

// Optional: 1-line upgrade to Commercial Pro Cloud (97%+ accuracy, handwriting erasure, LaTeX/Word)
const proSlicer = createExamSlicer({
  mode: "pro",
  pro: { apiKey: "pk_live_..." },
});

console.log(result.nodes, proSlicer.mode);
```

## Quick Start

```bash
pnpm install
pnpm check-types
pnpm test
pnpm build
pnpm dev
```

Open `http://localhost:4173` to launch **ExamSlice Studio**. During local development, Vite serves any ONNX files placed under `./models/` at `/models/*` automatically.

## Docs

- [Open-Source Plan & Open-Core Roadmap](./docs/open-source-plan.md)
- [M1 FP16 ONNX Parity, ORT-Web & Zero-VLM Baseline Report](./docs/m1-benchmark-report.md)

## License

Licensed under the [Apache License 2.0](./LICENSE).
