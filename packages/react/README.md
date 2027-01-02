# @examslice/react

React hooks (`useExamSlicer`) and an interactive SVG bounding-box component (`<ExamSliceCanvas />`) for [ExamSlice](https://examslice.cc) — local-first WebGPU/WASM exam-paper question splitting in the browser.

## Install

```bash
npm install @examslice/react
```

## Quick Start

```tsx
import { useEffect, useRef, useState } from "react";
import { ExamSliceCanvas, useExamSlicer } from "@examslice/react";

export function ExamSplitter() {
  const { status, progress, nodes, result, reset, slice, updateNodeBox, mergeNodes, deleteNode } =
    useExamSlicer({
      config: { mirror: "modelscope", preferredBackend: "auto" },
    });

  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const generation = useRef(0);
  const ownedUrl = useRef<string | null>(null);
  const [failure, setFailure] = useState("");

  function releasePreview() {
    generation.current++;
    if (ownedUrl.current) URL.revokeObjectURL(ownedUrl.current);
    ownedUrl.current = null;
  }

  useEffect(() => releasePreview, []);

  async function handleFileChange(file: File) {
    releasePreview();
    const page = generation.current;
    reset();
    setFailure("");
    setImageUrl(null);
    setSelectedIds([]);
    try {
      await slice(file, { enableAntiMergeSplit: true, enableNeuralGrouper: true });
      if (page !== generation.current) return;
      ownedUrl.current = URL.createObjectURL(file);
      setImageUrl(ownedUrl.current);
    } catch (reason) {
      if (page !== generation.current || (reason instanceof Error && reason.name === "AbortError")) return;
      setFailure(reason instanceof Error ? reason.message : String(reason));
    }
  }

  return (
    <div>
      <input
        type="file"
        accept="image/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFileChange(file);
        }}
      />
      <p>
        Status: {status} {progress ? `· ${progress.message}` : ""}
      </p>
      {failure && <p role="alert">{failure}</p>}
      {imageUrl && result && (
        <ExamSliceCanvas
          key={imageUrl}
          imageSrc={imageUrl}
          imageWidth={result.imageWidth}
          imageHeight={result.imageHeight}
          nodes={nodes}
          selectedIds={selectedIds}
          editable
          onSelect={(id, { multi }) =>
            setSelectedIds((prev) =>
              multi ? (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]) : [id],
            )
          }
          onUpdateBbox={updateNodeBox}
        />
      )}
      {selectedIds.length >= 2 && (
        <button type="button" onClick={() => mergeNodes(selectedIds)}>
          Merge Selected
        </button>
      )}
      {selectedIds.length === 1 && (
        <button type="button" onClick={() => deleteNode(selectedIds[0]!)}>
          Delete Selected
        </button>
      )}
    </div>
  );
}
```

## Features

- **Automatic ONNX/WebGPU lifecycle**: disposes sessions automatically on unmount and safely handles React 18/19 Strict Mode double-mount.
- **Accepts browser inputs directly**: pass a `File`, `Blob`, `HTMLImageElement`, `HTMLCanvasElement`, `ImageBitmap`, `ImageData`, or `RgbaImage` directly to `slice()`.
- **Built-in cancellation & staleness protection**: overlapping calls cancel prior work so out-of-order responses never overwrite fresh results.
- **Zero-CSS `<ExamSliceCanvas />`**: renders multi-column question boxes, linked figures, labels, corner drag-resize handles, and manual box drawing with no external CSS required.

## Lifecycle and edits

Keep custom runtime factories, fetch functions and caches stable across renders. Changes to these references or configuration values retire the previous runtime.

`cancel()` stops progress and requests cancellation. Running ONNX stages can finish before the promise rejects. `reset()` also clears the page. Await `dispose()` to release runtime resources.

Import a page with `setNodes(nodes, { width, height })`. Edits return `false` on invalid input and keep the previous tree. Successful edits also update `result.nodes` when a result exists. Focus a question and press Enter or Space to select it. Escape cancels a drag.

## License

Apache-2.0
