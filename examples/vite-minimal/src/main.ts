import type { WorkerRequest, WorkerResponse } from "examslice/worker";

const fileInput = document.getElementById("file") as HTMLInputElement;
const statusEl = document.getElementById("status") as HTMLParagraphElement;
const outputEl = document.getElementById("output") as HTMLPreElement;

const worker = new Worker(new URL("./slicer.worker.ts", import.meta.url), {
  type: "module",
});

let ready = false;

worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
  const msg = event.data;
  if (msg.type === "progress") {
    statusEl.textContent = `[${msg.event.stage}] ${msg.event.message}`;
  } else if (msg.type === "ready") {
    ready = true;
    statusEl.textContent = `Models ready (backend: ${msg.backend}). Upload an exam image.`;
  } else if (msg.type === "result") {
    statusEl.textContent = `Done (${msg.result.nodes.length} top-level nodes via ${msg.result.backendUsed})`;
    outputEl.textContent = JSON.stringify(msg.result.nodes, null, 2);
  } else if (msg.type === "error") {
    statusEl.textContent = `Error: ${msg.message}`;
  }
});

worker.postMessage({
  id: "init-1",
  type: "init",
  config: {
    mode: "local",
    mirror: "huggingface", // switch to "modelscope" for CN mirror
    preferredBackend: "auto",
  },
} satisfies WorkerRequest);

fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  fileInput.value = "";
  if (!file) return;
  if (!ready) {
    statusEl.textContent = "Loading models, please wait...";
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Failed to acquire 2D canvas context");
    ctx.drawImage(bitmap, 0, 0);
    const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    const buffer = imageData.data.slice().buffer;

    worker.postMessage(
      {
        id: `slice-${Date.now()}`,
        type: "sliceImage",
        image: { width: imageData.width, height: imageData.height, buffer },
        options: { enableAntiMergeSplit: true, enableNeuralGrouper: true },
      } satisfies WorkerRequest,
      [buffer],
    );
  } catch (reason) {
    statusEl.textContent = `Error: ${reason instanceof Error ? reason.message : String(reason)}`;
  } finally {
    bitmap?.close();
  }
});
