import type { PageSliceResult } from "@examslice/core";
import type { RgbaImage } from "./image.js";
import {
  ExamSliceRuntime,
  type ImageSliceRunOptions,
  type SliceProgressEvent,
  type WebGpuRuntimeConfig,
} from "./runtime.js";

export type WorkerRequest =
  | { id: string; type: "init"; config: Omit<WebGpuRuntimeConfig, "cache" | "fetchFn"> }
  | {
      id: string;
      type: "sliceImage";
      image: { width: number; height: number; buffer: ArrayBuffer };
      options?: Omit<ImageSliceRunOptions, "onProgress">;
    }
  | { id: string; type: "dispose" };

export type WorkerResponse =
  | { id: string; type: "progress"; event: SliceProgressEvent }
  | { id: string; type: "result"; result: PageSliceResult }
  | { id: string; type: "ready"; backend: string }
  | { id: string; type: "disposed" }
  | { id: string; type: "error"; message: string };

let runtime: ExamSliceRuntime | null = null;

interface WorkerScopeLike {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
}

const scope = globalThis as unknown as WorkerScopeLike;

if (typeof scope.postMessage === "function") {
  scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
    const req = event.data;
    void (async () => {
      try {
        if (req.type === "init") {
          runtime = new ExamSliceRuntime(req.config);
          const backend = await runtime.initModels({
            onProgress: (ev) => scope.postMessage({ id: req.id, type: "progress", event: ev }),
          });
          scope.postMessage({ id: req.id, type: "ready", backend });
          return;
        }
        if (req.type === "sliceImage") {
          if (!runtime) {
            runtime = new ExamSliceRuntime();
          }
          const rgba: RgbaImage = {
            width: req.image.width,
            height: req.image.height,
            data: new Uint8ClampedArray(req.image.buffer),
          };
          const result = await runtime.sliceImage(rgba, {
            ...req.options,
            onProgress: (ev) => scope.postMessage({ id: req.id, type: "progress", event: ev }),
          });
          scope.postMessage({ id: req.id, type: "result", result });
          return;
        }
        if (req.type === "dispose") {
          await runtime?.dispose();
          runtime = null;
          scope.postMessage({ id: req.id, type: "disposed" });
        }
      } catch (err) {
        scope.postMessage({
          id: req.id,
          type: "error",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    })();
  };
}
