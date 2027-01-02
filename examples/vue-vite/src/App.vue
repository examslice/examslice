<script setup lang="ts">
import { countQuestions, ExamSliceCanvas, useExamSlicer } from "@examslice/vue";
import { computed, onUnmounted, ref } from "vue";

const {
  status,
  backend,
  progress,
  result,
  nodes,
  reset,
  slice,
  updateNodeBox,
  mergeNodes,
  deleteNode,
  addManualNode,
} = useExamSlicer({
  config: {
    mode: "local",
    mirror: "modelscope", // switch to "huggingface" outside China
    preferredBackend: "auto",
  },
});

const imageUrl = ref<string | null>(null);
const selectedIds = ref<string[]>([]);
const drawMode = ref(false);
const questionCount = computed(() => countQuestions(nodes.value));

let generation = 0;
const failure = ref("");

function releasePreview() {
  generation++;
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value);
  imageUrl.value = null;
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  releasePreview();
  const page = generation;
  reset();
  failure.value = "";
  selectedIds.value = [];
  drawMode.value = false;
  try {
    await slice(file, { enableAntiMergeSplit: true, enableNeuralGrouper: true });
    if (page === generation) imageUrl.value = URL.createObjectURL(file);
  } catch (reason) {
    if (page !== generation || (reason instanceof Error && reason.name === "AbortError")) return;
    failure.value = reason instanceof Error ? reason.message : String(reason);
  }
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

function onMergeSelected() {
  if (mergeNodes(selectedIds.value)) {
    failure.value = "";
    selectedIds.value = [];
  } else {
    failure.value = "Selected nodes cannot be merged (select sibling nodes of compatible types).";
  }
}

function onDeleteSelected() {
  if (selectedIds.value[0] && deleteNode(selectedIds.value[0])) {
    failure.value = "";
    selectedIds.value = [];
  }
}

onUnmounted(releasePreview);
</script>

<template>
  <main style="max-width: 960px; margin: 24px auto; font-family: system-ui, sans-serif">
    <h1>ExamSlice + Vue 3</h1>
    <div style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap">
      <input type="file" accept="image/*" @change="onFileChange" />
      <label style="display: inline-flex; gap: 6px; align-items: center">
        <input v-model="drawMode" :disabled="!imageUrl" type="checkbox" />
        Draw manual box
      </label>
      <button v-if="selectedIds.length >= 2" type="button" @click="onMergeSelected">
        Merge Selected ({{ selectedIds.length }})
      </button>
      <button v-if="selectedIds.length === 1" type="button" @click="onDeleteSelected">
        Delete Selected
      </button>
    </div>

    <p style="color: #475569; font-size: 14px">
      Status: <strong>{{ status }}</strong>
      <span v-if="backend"> · Backend: {{ backend }}</span>
      <span v-if="progress"> · {{ progress.message }}</span>
      <span v-if="result"> · Questions: {{ questionCount }}</span>
    </p>
    <p v-if="failure" role="alert">{{ failure }}</p>

    <div
      v-if="imageUrl && result"
      style="border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden"
    >
      <ExamSliceCanvas
        :key="imageUrl"
        :image-src="imageUrl"
        :image-width="result.imageWidth"
        :image-height="result.imageHeight"
        :nodes="nodes"
        :selected-ids="selectedIds"
        editable
        :draw-mode="drawMode"
        @select="onSelect"
        @update:bbox="updateNodeBox"
        @add-box="
          (bbox) => {
            addManualNode(bbox);
            drawMode = false;
          }
        "
      />
    </div>
  </main>
</template>
