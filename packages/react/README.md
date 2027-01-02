# @examslice/react

React hooks (`useExamSlicer`) and an interactive SVG bounding-box component (`<ExamSliceCanvas />`) for [ExamSlice](https://examslice.cc) — local-first WebGPU/WASM exam-paper question splitting in the browser.

## Install

```bash
npm install @examslice/react
```

## Quick Start

```tsx
import { useState } from "react";
import { ExamSliceCanvas, useExamSlicer } from "@examslice/react";

export function ExamSplitter() {
  const { status, progress, nodes, result, slice, updateNodeBox, mergeNodes, deleteNode } =
    useExamSlicer({
      config: { mirror: "modelscope", preferredBackend: "auto" },
    });

  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  async function onFileChange(file: File) {
    setImageUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    await slice(file, { enableAntiMergeSplit: true, enableNeuralGrouper: true });
  }

  return (
    <div>
      <input
        type="file"
        accept="image/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void onFileChange(file);
        }}
      />
      <p>
        Status: {status} {progress ? `· ${progress.message}` : ""}
      </p>
      {imageUrl && result && (
        <ExamSliceCanvas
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

## License

Apache-2.0
