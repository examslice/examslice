# examslice

Local-first **WebGPU / WASM** exam-paper splitting & multi-level nesting SDK for browsers. Zero backend required, 100% private by default, powered by a **3.35 MB Pure-2D Layout-Graph Transformer** + **Recursive XY-Cut**.

## Install

```bash
pnpm add examslice
```

## Quick Start

```ts
import { createExamSlicer } from "examslice";

const slicer = createExamSlicer({
  mode: "local",
  mirror: "huggingface", // or "modelscope" / custom `modelBaseUrl`
  preferredBackend: "auto",
});

const result = await slicer.sliceImage(imageData, {
  enableAntiMergeSplit: true,
  enableNeuralGrouper: true,
});

// Nested Section -> Question -> Sub-Question -> Figure hierarchy
console.log(result.nodes);
```

See the [SDK & Architecture Guide](https://github.com/examslice/examslice/blob/main/docs/sdk-guide.md) for off-thread Web Worker (`examslice/worker`), interactive box editing helpers, and self-hosting ONNX weights.

## License

Apache-2.0
