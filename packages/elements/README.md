# @examslice/elements

Zero-framework Web Component (`<exam-slice-canvas>`) and browser runtime controller (`ExamSliceController`) for [ExamSlice](https://examslice.cc) — works out of the box in **Vanilla HTML**, **Svelte**, **Angular**, **Solid**, **Astro**, **HTMX**, or directly via CDN ESM.

## Install

```bash
npm install @examslice/elements
```

## Quick Start (Vanilla HTML / Svelte / Angular / Solid)

```html
<input id="file" type="file" accept="image/*" />
<p id="status">Select an exam page image...</p>
<div id="stage" hidden><exam-slice-canvas id="canvas" editable></exam-slice-canvas></div>

<script type="module">
  import "https://esm.sh/@examslice/elements@0.2.2/define";
  import { ExamSliceController } from "https://esm.sh/@examslice/elements@0.2.2";

  const slicer = new ExamSliceController({
    config: { mirror: "modelscope", preferredBackend: "auto" },
  });
  const stage = document.getElementById("stage");
  const canvas = document.getElementById("canvas");
  const statusEl = document.getElementById("status");

  let activeObjectUrl = null;
  let generation = 0;
  const unsubscribe = slicer.subscribe((snap) => {
    statusEl.textContent = `Status: ${snap.status}${snap.progress ? ` · ${snap.progress.message}` : ""}`;
    if (snap.result) {
      canvas.imageWidth = snap.result.imageWidth;
      canvas.imageHeight = snap.result.imageHeight;
      canvas.nodes = snap.nodes;
    }
  });

  canvas.addEventListener("examslice-select", (e) => {
    canvas.selectedIds = [e.detail.nodeId];
  });
  canvas.addEventListener("examslice-update-bbox", (e) => {
    slicer.updateNodeBox(e.detail.nodeId, e.detail.bbox, e.detail.boxIndex);
  });

  function clearPage() {
    generation++;
    stage.hidden = true;
    canvas.editable = false;
    canvas.nodes = [];
    canvas.selectedIds = [];
    canvas.imageSrc = "";
    if (activeObjectUrl) URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }

  document.getElementById("file").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    clearPage();
    const page = generation;
    slicer.reset();
    try {
      await slicer.slice(file, { enableAntiMergeSplit: true, enableNeuralGrouper: true });
      if (page !== generation) return;
      activeObjectUrl = URL.createObjectURL(file);
      canvas.imageSrc = activeObjectUrl;
      canvas.editable = true;
      stage.hidden = false;
    } catch (reason) {
      if (page !== generation || reason?.name === "AbortError") return;
      clearPage();
      statusEl.textContent = reason.message ?? String(reason);
    }
  });

  window.addEventListener("pagehide", (event) => {
    clearPage();
    if (!event.persisted) unsubscribe();
    void slicer.dispose().catch(console.error);
  });
</script>
```

## Custom Events

All events bubble and cross Shadow DOM (`bubbles: true, composed: true`):

- `examslice-select` — `{ nodeId: string, multi: boolean }`
- `examslice-hover` — `{ nodeId: string | null }`
- `examslice-update-bbox` — `{ nodeId: string, bbox: BBox, boxIndex: number }`
- `examslice-add-box` — `{ bbox: BBox }`

## Lifecycle and edits

Call `updateConfig(config)` to replace the controller configuration. Use `src` or `imageSrc` for the page URL. Set `show-figures="false"` or `show-labels="false"` to hide these default-on layers.

`cancel()` stops progress and requests cancellation. Running ONNX stages can finish before the promise rejects. `reset()` also clears the page. Await `dispose()` to release runtime resources.

Import a page with `setNodes(nodes, { width, height })`. Edits return `false` on invalid input and keep the previous tree. Successful edits also update `result.nodes` when a result exists. Focus a question and press Enter or Space to select it. Escape cancels a drag.

## License

Apache-2.0
