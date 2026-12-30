# ExamSlice SDK & Architecture Guide

This guide documents the complete TypeScript SDK, Web Worker runtime, nested hierarchy data contract (`QuestionNode`), interactive box editing utilities, and production deployment best practices for **ExamSlice**.

---

## 1. Installation

```bash
pnpm add examslice
# or
npm install examslice
```

ExamSlice re-exports both `@examslice/core` (pure TypeScript geometry, ordering, grouping, and tree editors) and `@examslice/webgpu` (`onnxruntime-web` WebGPU/WASM runtime, OPFS cache, and Web Worker protocol).

---

## 2. Core API (`createExamSlicer`)

```ts
import { createExamSlicer } from "examslice";

const slicer = createExamSlicer({
  mode: "local",
  mirror: "modelscope",        // "huggingface" | "modelscope"
  modelBaseUrl: undefined,     // optional custom CDN / self-hosted "/models"
  preferredBackend: "auto",    // "auto" | "webgpu" | "wasm"
  verifySha256: true,          // verify downloaded ONNX weights against manifest.json
});
```

### Key Runtime Methods

| Method | Signature | Description |
| :--- | :--- | :--- |
| `probeCapability()` | `Promise<WebGpuCapability>` | Checks whether the browser supports WebGPU (`webgpuSupported`, `adapterName`, `recommendedBackend`). |
| `initModels(opts?)` | `Promise<ExecutionBackend>` | Pre-warms and caches FP16 ONNX sessions in OPFS before the first user upload. |
| `sliceImage(image, opts?)` | `Promise<PageSliceResult>` | Runs end-to-end layout detection, anti-merge splitting, Pure-2D Layout-Graph inference, and hierarchy decoding on an RGBA `ImageData` / `{ width, height, data }` buffer. |
| `dispose()` | `Promise<void>` | Releases active GPU/WASM ONNX sessions to reclaim memory. |

### `sliceImage` Options

```ts
const result = await slicer.sliceImage(imageData, {
  enableOcr: true,             // internal line-level numbering cues for anti-merge & grouping
  enableAntiMergeSplit: true,  // split vertically merged multi-question blocks
  enableNeuralGrouper: true,   // use 3.35 MB Pure-2D Layout-Graph Transformer
  preferredBackend: "auto",    // override per call if needed
  onProgress: (ev) => {
    // ev.stage: "load_models" | "layout" | "ocr_det" | "ocr_rec" | "anti_merge" | "group" | "done"
    console.log(ev.stage, ev.message, ev.progress);
  },
});
```

---

## 3. Running in a Web Worker (`examslice/worker`)

To keep UI scrolling and canvas dragging at 60 FPS during ONNX compilation and inference, run ExamSlice inside a module Web Worker:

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

worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
  const msg = event.data;
  if (msg.type === "progress") console.log(msg.event.message);
  if (msg.type === "result") console.log(msg.result.nodes);
  if (msg.type === "error") console.error(msg.message);
});

// 1. Initialize once
worker.postMessage({
  id: "init-1",
  type: "init",
  config: { mirror: "modelscope", preferredBackend: "auto", verifySha256: true },
} satisfies WorkerRequest);

// 2. Transfer RGBA buffer zero-copy to the worker
const buffer = imageData.data.slice().buffer;
worker.postMessage(
  {
    id: "slice-1",
    type: "sliceImage",
    image: { width: imageData.width, height: imageData.height, buffer },
    options: { enableAntiMergeSplit: true, enableNeuralGrouper: true },
  } satisfies WorkerRequest,
  [buffer],
);
```

---

## 4. Nested Hierarchy Data Contract

`sliceImage()` returns a `PageSliceResult`:

```ts
export type BBox = readonly [x1: number, y1: number, x2: number, y2: number];
export type QuestionNodeType = "section" | "material" | "question" | "sub_question";

export interface QuestionNode {
  id: string;
  nodeType: QuestionNodeType;
  label: string;
  blockIds: string[];
  sharedRefIds: string[];
  bboxes: BBox[];        // Multiple bboxes when a question wraps across columns
  figureBboxes: BBox[];  // Linked diagrams/charts for standalone cropping
  text: string;
  children: QuestionNode[];
}

export interface PageSliceResult {
  schemaVersion: "0.1.0";
  imageWidth: number;
  imageHeight: number;
  backendUsed: "webgpu" | "wasm";
  atomicBlocks: AtomicBlock[];
  ignoredBlockIds: string[];
  nodes: QuestionNode[];
  stageTimings: Array<{ stage: string; durationMs: number }>;
  warnings: string[];
}
```

### Node Hierarchy Semantics
- **`section`**: Major exam section header (e.g., `一、选择题`, `能力提升题`), nesting child `question` / `material` nodes inside `children`.
- **`material`**: Shared passage or stimulus block referenced by multiple questions via `sharedRefIds`.
- **`question`**: Primary question unit. When a question starts at the bottom of column `k` and continues at the top of column `k+1`, `bboxes` contains **two separate per-column segments** in reading order so crops never capture unrelated adjacent-column content.
- **`sub_question`**: Nested sub-parts `(1)`, `(2)`, `(3)` inside a parent question's `children`.
- **`figureBboxes`**: Diagrams, graphs, and geometric figures automatically bound to their owning question with 2D horizontal-band affinity.

---

## 5. Interactive Tree Editing Utilities (`@examslice/core`)

ExamSlice includes immutable tree helpers for building browser editors like ExamSlice Studio:

```ts
import {
  addManualQuestionNode,
  countQuestions,
  deleteQuestionNode,
  flattenNodes,
  mergeQuestionNodes,
  updateNodeBbox,
} from "examslice";

// Resize or move segment `boxIndex` of a node
const moved = updateNodeBbox(nodes, "q_3", [100, 200, 620, 480], pageW, pageH, 0);

// Merge two or more selected nodes into a single question
const merged = mergeQuestionNodes(moved, ["q_3", "q_4"]);

// Delete a node (recursively handles nested children)
const pruned = deleteQuestionNode(merged, "q_9");

// Add a new manual question box
const withManual = addManualQuestionNode(pruned, [80, 120, 500, 320], pageW, pageH);
```

---

## 6. Model Manifest, OPFS Cache & Self-Hosting

ExamSlice verifies every downloaded artifact against SHA-256 checksums declared in `models/manifest.json`:

| Artifact ID | Filename | Size | Purpose |
| :--- | :--- | :---: | :--- |
| `layout` | `pp_doclayout_plus_l_fp16.onnx` | 62.44 MB | FP16 document layout detector |
| `ocr-det` | `pp_ocr_v5_det_fp16.onnx` | 42.13 MB | Internal text-line detector (for anti-merge split) |
| `ocr-rec` | `pp_ocr_v5_rec_fp16.onnx` | 40.39 MB | Internal short-cue recognizer |
| `ocr-dict` | `pp_ocr_v5_dict.txt` | 72 KB | Character dictionary |
| `grouper` | `examslice_grouper_fp16.onnx` | 3.35 MB | Permutation-invariant Pure-2D Layout-Graph Transformer |
| `grouper-vocab` | `grouper_vocab.json` | 25 KB | Structural token vocabulary |

### Self-Hosting ONNX Weights on Your Own CDN
Copy `models/*` to your static bucket / Nginx server (with CORS enabled) and point `modelBaseUrl` at it:

```ts
const slicer = createExamSlicer({
  modelBaseUrl: "https://cdn.example.com/examslice-models",
  verifySha256: true,
});
```

### Recommended HTTP Headers (Multi-Threaded CPU WASM)
WebGPU works without special headers. For **pure CPU (`wasm`)** devices, ExamSlice supports both single-threaded WASM (zero header requirements) and multi-threaded **WASM SIMD** (`SharedArrayBuffer`, ~2–3× faster on CPU):

| Backend | Hardware Requirement | Typical Latency / Page | Pure-2D Grouper |
| :--- | :--- | :---: | :---: |
| `webgpu` | Chrome/Edge 113+ with iGPU/dGPU | ~1.1 – 1.6 s | ~35 – 60 ms |
| `wasm` *(multi-thread CPU)* | Any modern CPU + COOP/COEP headers | ~3 – 6 s | **~8.4 ms** |
| `wasm` *(single-thread CPU)* | Any browser, zero header setup | ~8 – 12 s | ~12 ms |

```ts
// Explicitly force pure CPU (WASM) execution
const cpuSlicer = createExamSlicer({
  preferredBackend: "wasm",
  wasmNumThreads: 4,
  wasmPaths: "/ort-wasm/", // optional self-hosted onnxruntime-web WASM binaries
});
```

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

---

## 7. Optional SDK Extensions (BYOK VLM & Pro Cloud)

The SDK also supports optional BYOK OpenAI-compatible VLM refinement and Commercial Pro Cloud using the same `PageSliceResult` schema:

```ts
// Option A: Bring Your Own OpenAI-Compatible VLM (e.g., local Ollama qwen2.5vl)
const byokSlicer = createExamSlicer({
  mode: "local",
  vlm: {
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "qwen2.5vl",
  },
});

// Option B: 1-line switch to Spilt Commercial Pro Cloud (97.7% F1)
const proSlicer = createExamSlicer({
  mode: "pro",
  pro: {
    endpointUrl: "https://api.examslice.dev",
    apiKey: "pk_live_...",
  },
});
```
