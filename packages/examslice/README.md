# examslice

Local-first **WebGPU** exam-paper & PDF question splitting SDK for browsers. Zero backend required, 100% private by default, with automatic WASM fallback, optional BYOK VLM refinement, and one-line upgrade to Commercial Pro Cloud.

## Install

```bash
pnpm add examslice
```

## Quick Start

```ts
import { createExamSlicer } from "examslice";

const slicer = createExamSlicer({
  mode: "local",
  mirror: "huggingface", // or "modelscope"
});

const result = await slicer.sliceImage(imageData);
console.log(result.nodes);
```

See the [ExamSlice repository](https://github.com/examslice/examslice) for full documentation, Web Worker usage (`examslice/worker`), and Studio demo.

## License

Apache-2.0
