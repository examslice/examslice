# @examslice/vue

Vue 3 composables (`useExamSlicer`) and an interactive SVG bounding-box component (`<ExamSliceCanvas />`) for [ExamSlice](https://examslice.cc) — local-first WebGPU/WASM exam-paper question splitting in the browser.

## Install

```bash
npm install @examslice/vue
```

## Quick Start

```vue
<script setup lang="ts">
import { onUnmounted, ref } from "vue";
import { ExamSliceCanvas, useExamSlicer } from "@examslice/vue";

const { status, progress, nodes, result, slice, updateNodeBox, mergeNodes, deleteNode } =
  useExamSlicer({
    config: { mirror: "modelscope", preferredBackend: "auto" },
  });

const imageUrl = ref<string | null>(null);
const selectedIds = ref<string[]>([]);

async function onFileChange(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value);
  imageUrl.value = URL.createObjectURL(file);
  await slice(file, { enableAntiMergeSplit: true, enableNeuralGrouper: true });
}

function onSelect(id: string, { multi }: { multi: boolean }) {
  if (!multi) {
    selectedIds.value = [id];
    return;
  }
  selectedIds.value = selectedIds.value.includes(id)
    ? selectedIds.value.filter((x) => x !== id)
    : [...selectedIds.value, id];
}

onUnmounted(() => {
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value);
});
</script>

<template>
  <div>
    <input type="file" accept="image/*" @change="onFileChange" />
    <p>Status: {{ status }} {{ progress ? `· ${progress.message}` : "" }}</p>
    <ExamSliceCanvas
      v-if="imageUrl && result"
      :image-src="imageUrl"
      :image-width="result.imageWidth"
      :image-height="result.imageHeight"
      :nodes="nodes"
      :selected-ids="selectedIds"
      editable
      @select="onSelect"
      @update:bbox="updateNodeBox"
    />
    <button v-if="selectedIds.length >= 2" type="button" @click="mergeNodes(selectedIds)">
      Merge Selected
    </button>
    <button v-if="selectedIds.length === 1" type="button" @click="deleteNode(selectedIds[0]!)">
      Delete Selected
    </button>
  </div>
</template>
```

## Features

- **Automatic `onScopeDispose` cleanup**: disposes ONNX/WebGPU sessions automatically when the component or Pinia/effectScope unmounts.
- **Accepts browser inputs directly**: pass `File`, `Blob`, `HTMLImageElement`, `HTMLCanvasElement`, `ImageBitmap`, `ImageData`, or `RgbaImage` directly to `slice()`.
- **Concurrency & cancellation safety**: overlapping slices cancel prior work and discard stale responses.
- **Zero-CSS `<ExamSliceCanvas />`**: responsive SVG overlay with multi-column boxes, figure highlights, corner drag-resize handles, and manual box drawing.

## License

Apache-2.0
