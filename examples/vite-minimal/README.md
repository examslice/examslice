# ExamSlice Minimal Vite Example

A tiny, standalone Vite + TypeScript app demonstrating how to integrate **`examslice`** with an off-thread Web Worker (`examslice/worker`), automatic **WebGPU → CPU (WASM)** execution, and `COOP/COEP` headers for multi-threaded WASM SIMD.

## Run

```bash
pnpm install
pnpm dev
```

Then open `http://localhost:5173`, upload any exam page image (PNG/JPG), and inspect the nested `QuestionNode[]` JSON output in your browser — 100% locally with zero backend.
