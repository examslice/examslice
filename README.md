# ExamSlice

Local-first **WebGPU** exam-paper question splitting engine that runs directly in the browser — zero backend required, 100% private by default, with optional BYOK (Bring-Your-Own-Key) VLM refinement.

> 面向浏览器的本地优先 WebGPU 试卷切题引擎：零后端、100% 本地隐私推理，支持 WebGPU → WASM 自动降级与可选自带 VLM Key 精修。

## Features

- **In-Browser WebGPU + WASM Fallback**: Runs Apache-2.0-friendly ONNX layout & OCR models (`PP-DocLayout` + `PP-OCRv5`) directly on client GPUs via `onnxruntime-web`, with automatic WASM fallback.
- **Deterministic Question-Splitting Core (`@examslice/core`)**: Pure TypeScript geometry primitives, multi-column reading order, anti-merge splitting, and FSM guardrails.
- **OPFS Local Model Cache (`@examslice/webgpu`)**: Downloads quantized ONNX weights once from Hugging Face or ModelScope mirrors and caches them in the browser Origin Private File System.
- **Optional BYOK VLM Refinement**: Connect any OpenAI-compatible Vision-Language Model (cloud or local Ollama/vLLM) when splitting complex multi-figure or reading-comprehension layouts.

## Workspace Layout

| Package / App | npm Name | Description |
| :--- | :--- | :--- |
| `packages/core` | `@examslice/core` | Pure TypeScript types, geometry math, column ordering & deterministic question grouping |
| `packages/webgpu` | `@examslice/webgpu` | Browser WebGPU/WASM runtime, model manifest, OPFS cache & optional BYOK VLM adapter |
| `packages/examslice` | `examslice` | Unified SDK entry package (`pnpm add examslice`) |
| `apps/studio` | `@examslice/studio` | Vite + React + TypeScript local WebGPU demo workbench |
| `models/manifest.json` | — | Model artifact manifest (weights hosted on Hugging Face / ModelScope, never committed to Git) |

## Quick Start

```bash
pnpm install
pnpm check-types
pnpm test
pnpm build
pnpm dev
```

## License

Licensed under the [Apache License 2.0](./LICENSE).
