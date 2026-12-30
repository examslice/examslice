import type { PageSliceResult } from "examslice";
import type {
  ImageSliceRunOptions,
  SliceProgressEvent,
  WebGpuRuntimeConfig,
} from "examslice";
import type { WorkerRequest, WorkerResponse } from "examslice/worker";

export class StudioWorkerClient {
  private worker: Worker | null = null;
  private reqCounter = 0;

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL("./slicer.worker.ts", import.meta.url), {
        type: "module",
      });
    }
    return this.worker;
  }

  async init(
    config: Omit<WebGpuRuntimeConfig, "cache" | "fetchFn">,
    onProgress?: (event: SliceProgressEvent) => void,
  ): Promise<string> {
    const worker = this.ensureWorker();
    const id = `req_${++this.reqCounter}`;
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        worker.removeEventListener("message", handler);
        worker.removeEventListener("error", onErr);
        worker.removeEventListener("messageerror", onMsgErr);
      };
      const onErr = (ev: ErrorEvent) => {
        cleanup();
        reject(new Error(ev.message || "ExamSlice worker crashed"));
      };
      const onMsgErr = () => {
        cleanup();
        reject(new Error("ExamSlice worker message deserialization error"));
      };
      const handler = (ev: MessageEvent<WorkerResponse>) => {
        const msg = ev.data;
        if (msg.id !== id) return;
        if (msg.type === "progress") {
          onProgress?.(msg.event);
        } else if (msg.type === "ready") {
          cleanup();
          resolve(msg.backend);
        } else if (msg.type === "error") {
          cleanup();
          reject(new Error(msg.message));
        }
      };
      worker.addEventListener("message", handler);
      worker.addEventListener("error", onErr);
      worker.addEventListener("messageerror", onMsgErr);
      const req: WorkerRequest = { id, type: "init", config };
      worker.postMessage(req);
    });
  }

  async sliceImageData(
    imageData: ImageData,
    options: Omit<ImageSliceRunOptions, "onProgress"> = {},
    onProgress?: (event: SliceProgressEvent) => void,
  ): Promise<PageSliceResult> {
    const worker = this.ensureWorker();
    const id = `req_${++this.reqCounter}`;
    const copy = new Uint8ClampedArray(imageData.data.length);
    copy.set(imageData.data);
    const buffer = copy.buffer;

    return new Promise((resolve, reject) => {
      const cleanup = () => {
        worker.removeEventListener("message", handler);
        worker.removeEventListener("error", onErr);
        worker.removeEventListener("messageerror", onMsgErr);
      };
      const onErr = (ev: ErrorEvent) => {
        cleanup();
        reject(new Error(ev.message || "ExamSlice worker crashed"));
      };
      const onMsgErr = () => {
        cleanup();
        reject(new Error("ExamSlice worker message deserialization error"));
      };
      const handler = (ev: MessageEvent<WorkerResponse>) => {
        const msg = ev.data;
        if (msg.id !== id) return;
        if (msg.type === "progress") {
          onProgress?.(msg.event);
        } else if (msg.type === "result") {
          cleanup();
          resolve(msg.result);
        } else if (msg.type === "error") {
          cleanup();
          reject(new Error(msg.message));
        }
      };
      worker.addEventListener("message", handler);
      worker.addEventListener("error", onErr);
      worker.addEventListener("messageerror", onMsgErr);
      const req: WorkerRequest = {
        id,
        type: "sliceImage",
        image: { width: imageData.width, height: imageData.height, buffer },
        options,
      };
      worker.postMessage(req, [buffer]);
    });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}
