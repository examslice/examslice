import type { PageSliceResult } from "@examslice/core";
import { type RgbaImage, validateRgbaImage } from "./image.js";
import {
  ExamSliceRuntime,
  type ImageSliceRunOptions,
  type SliceProgressEvent,
  type WebGpuRuntimeConfig,
} from "./runtime.js";

export type WorkerRequest =
  | { id: string; type: "init"; config: Omit<WebGpuRuntimeConfig, "cache" | "fetchFn" | "signal"> }
  | {
      id: string;
      type: "sliceImage";
      image: {
        width: number;
        height: number;
        buffer: ArrayBuffer;
        byteOffset?: number;
        byteLength?: number;
      };
      options?: Omit<ImageSliceRunOptions, "onProgress" | "signal">;
    }
  | { id: string; type: "dispose" };

export type WorkerResponse =
  | { id: string; type: "progress"; event: SliceProgressEvent }
  | { id: string; type: "result"; result: PageSliceResult }
  | { id: string; type: "ready"; backend: string }
  | { id: string; type: "disposed" }
  | { id: string; type: "error"; message: string };

interface WorkerScopeLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function validSettings(settings: Record<string, unknown>): boolean {
  const { preferredBackend, vlm } = settings;
  return (
    (preferredBackend === undefined ||
      preferredBackend === "auto" ||
      preferredBackend === "wasm" ||
      preferredBackend === "webgpu") &&
    (vlm === undefined ||
      (isRecord(vlm) &&
        typeof vlm.baseUrl === "string" &&
        typeof vlm.model === "string" &&
        (vlm.apiKey === undefined || typeof vlm.apiKey === "string")))
  );
}

function isRequest(value: unknown): value is WorkerRequest {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id.trim()) return false;
  if (value.type === "dispose") return true;
  if (value.type === "init") {
    const config = value.config;
    return (
      isRecord(config) &&
      validSettings(config) &&
      !("cache" in config || "fetchFn" in config || "signal" in config) &&
      (config.mode === undefined || config.mode === "local" || config.mode === "pro") &&
      (config.mirror === undefined ||
        config.mirror === "huggingface" ||
        config.mirror === "modelscope") &&
      (config.pro === undefined ||
        (isRecord(config.pro) && typeof config.pro.apiKey === "string")) &&
      (config.wasmPaths === undefined || typeof config.wasmPaths === "string") &&
      (config.wasmNumThreads === undefined || positiveInt(config.wasmNumThreads)) &&
      (config.timeoutMs === undefined || positiveInt(config.timeoutMs)) &&
      (config.maxBytes === undefined || positiveInt(config.maxBytes)) &&
      (config.verifySha256 === undefined || typeof config.verifySha256 === "boolean") &&
      (config.modelBaseUrl === undefined || typeof config.modelBaseUrl === "string") &&
      (config.manifest === undefined ||
        (isRecord(config.manifest) &&
          isRecord(config.manifest.mirrors) &&
          Array.isArray(config.manifest.artifacts) &&
          config.manifest.artifacts.every(
            (a) =>
              isRecord(a) &&
              typeof a.id === "string" &&
              typeof a.filename === "string" &&
              typeof a.sha256 === "string" &&
              Number.isSafeInteger(a.sizeBytes),
          )))
    );
  }
  if (value.type !== "sliceImage" || !isRecord(value.image)) return false;
  const { width, height, buffer, byteOffset, byteLength } = value.image;
  const { options } = value;
  return (
    positiveInt(width) &&
    positiveInt(height) &&
    buffer instanceof ArrayBuffer &&
    (byteOffset === undefined || byteOffset === 0 || positiveInt(byteOffset)) &&
    (byteLength === undefined || positiveInt(byteLength)) &&
    (options === undefined ||
      (isRecord(options) &&
        !("signal" in options) &&
        validSettings(options) &&
        [
          "enableOcr",
          "enableAntiMergeSplit",
          "enableDeskew",
          "enableHeuristicGuardrails",
          "enableNeuralGrouper",
        ].every((key) => options[key] === undefined || typeof options[key] === "boolean") &&
        (options.imageDataUrl === undefined || typeof options.imageDataUrl === "string") &&
        (options.ocrDetMaxSide === undefined || positiveInt(options.ocrDetMaxSide)) &&
        (options.ocrRecBatchSize === undefined || positiveInt(options.ocrRecBatchSize))))
  );
}

export function attachWorker(scope: WorkerScopeLike): void {
  let runtime: ExamSliceRuntime | null = null;
  let queue = Promise.resolve();
  let generation = 0;
  let initializing: AbortController | undefined;
  const active = new Set<string>();

  const execute = async (req: WorkerRequest, epoch: number) => {
    const { id } = req;
    const onProgress = (event: SliceProgressEvent) => {
      if (epoch === generation) scope.postMessage({ id, type: "progress", event });
    };
    if (req.type === "sliceImage") {
      const { width, height, buffer, byteOffset = 0, byteLength } = req.image;
      const image: RgbaImage = {
        width,
        height,
        data: new Uint8ClampedArray(buffer, byteOffset, byteLength),
      };
      validateRgbaImage(image);
      if (!runtime && epoch === 0) runtime = new ExamSliceRuntime();
      if (!runtime) throw new Error("Initialize the worker before slicing");
      const result = await runtime.sliceImage(image, { ...req.options, onProgress });
      scope.postMessage({ id, type: "result", result });
      return;
    }
    await runtime?.dispose();
    runtime = null;
    if (req.type === "dispose") {
      scope.postMessage({ id, type: "disposed" });
      return;
    }
    if (epoch !== generation) throw new Error("Worker initialization superseded");
    const candidate = new ExamSliceRuntime(req.config);
    initializing = new AbortController();
    try {
      const backend = await candidate.initModels({ onProgress, signal: initializing.signal });
      if (epoch !== generation) throw new Error("Worker initialization superseded");
      runtime = candidate;
      scope.postMessage({ id, type: "ready", backend });
    } finally {
      initializing = undefined;
      if (candidate !== runtime) await candidate.dispose();
    }
  };

  scope.onmessage = ({ data }) => {
    const id = isRecord(data) && typeof data.id === "string" ? data.id : "";
    // Reserve the empty ID for protocol errors that cannot safely be
    // correlated with one request (including duplicates).
    if (active.has(id)) {
      scope.postMessage({ id: "", type: "error", message: "Duplicate active request ID" });
      return;
    }
    if (!isRequest(data)) {
      scope.postMessage({ id, type: "error", message: "Invalid worker request" });
      return;
    }
    active.add(id);
    if (data.type !== "sliceImage") {
      generation++;
      initializing?.abort();
    }
    const epoch = generation;
    queue = queue
      .then(() => execute(data, epoch))
      .catch((err: unknown) => {
        scope.postMessage({
          id,
          type: "error",
          message: err instanceof Error ? err.message : "Worker request failed",
        });
      })
      .finally(() => active.delete(id));
  };
}

const scope = globalThis as unknown as WorkerScopeLike;
if (typeof scope.postMessage === "function" && typeof document === "undefined") {
  attachWorker(scope);
}
