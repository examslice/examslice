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
<exam-slice-canvas id="canvas" editable></exam-slice-canvas>

<script type="module">
  import "@examslice/elements/define";
  import { ExamSliceController } from "@examslice/elements";

  const slicer = new ExamSliceController({
    config: { mirror: "modelscope", preferredBackend: "auto" },
  });
  const canvas = document.getElementById("canvas");
  const statusEl = document.getElementById("status");

  slicer.subscribe((snap) => {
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

  document.getElementById("file").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    canvas.imageSrc = URL.createObjectURL(file);
    await slicer.slice(file, { enableAntiMergeSplit: true, enableNeuralGrouper: true });
  });
</script>
```

## Custom Events

All events bubble and cross Shadow DOM (`bubbles: true, composed: true`):

- `examslice-select` — `{ nodeId: string, multi: boolean }`
- `examslice-hover` — `{ nodeId: string | null }`
- `examslice-update-bbox` — `{ nodeId: string, bbox: BBox, boxIndex: number }`
- `examslice-add-box` — `{ bbox: BBox }`

## License

Apache-2.0
