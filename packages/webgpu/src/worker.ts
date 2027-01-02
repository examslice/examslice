import type { PageSliceResult } from "@examslice/core";
import { type RgbaImage, validateRgbaImage } from "./image.js";
import { throwIfAborted } from "./response.js";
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
  | { id: string; type: "cancel"; targetId?: string }
  | { id: string; type: "dispose" };

export type WorkerResponse =
  | { id: string; type: "progress"; event: SliceProgressEvent }
  | { id: string; type: "result"; result: PageSliceResult }
  | { id: string; type: "ready"; backend: string }
  | { id: string; type: "cancelled"; targetId?: string }
  | { id: string; type: "disposed" }
  | { id: string; type: "error"; message: string; errorName?: string; aborted?: boolean };

interface WorkerScopeLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
}

const MAX_TIMEOUT_MS = 2_147_483_647;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function validTimeoutMs(value: unknown): boolean {
  return value === undefined || (positiveInt(value) && value <= MAX_TIMEOUT_MS);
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
        (vlm.apiKey === undefined || typeof vlm.apiKey === "string") &&
        validTimeoutMs(vlm.timeoutMs) &&
        (vlm.maxResponseBytes === undefined || positiveInt(vlm.maxResponseBytes))))
  );
}

function validManifest(manifest: unknown): boolean {
  if (!isRecord(manifest) || !isRecord(manifest.mirrors) || !Array.isArray(manifest.artifacts)) {
    return false;
  }
  const mirrors = manifest.mirrors;
  const mirrorKeys = Object.keys(mirrors);
  if (
    mirrorKeys.length === 0 ||
    !mirrorKeys.every((key) => {
      const url = mirrors[key];
      return typeof url === "string" && url.trim().length > 0;
    })
  ) {
    return false;
  }
  if (
    typeof manifest.defaultMirror !== "string" ||
    !Object.hasOwn(mirrors, manifest.defaultMirror)
  ) {
    return false;
  }
  return manifest.artifacts.every(
    (a) =>
      isRecord(a) &&
      typeof a.id === "string" &&
      a.id.trim().length > 0 &&
      typeof a.filename === "string" &&
      a.filename.trim().length > 0 &&
      typeof a.sha256 === "string" &&
      typeof a.sizeBytes === "number" &&
      Number.isSafeInteger(a.sizeBytes) &&
      a.sizeBytes >= 0,
  );
}

function isRequest(value: unknown): value is WorkerRequest {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id.trim()) return false;
  if (value.type === "dispose") return true;
  if (value.type === "cancel") {
    return (
      value.targetId === undefined ||
      (typeof value.targetId === "string" && value.targetId.trim().length > 0)
    );
  }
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
        (isRecord(config.pro) &&
          typeof config.pro.apiKey === "string" &&
          (config.pro.endpointUrl === undefined || typeof config.pro.endpointUrl === "string") &&
          validTimeoutMs(config.pro.timeoutMs) &&
          (config.pro.maxResponseBytes === undefined ||
            positiveInt(config.pro.maxResponseBytes)))) &&
      (config.wasmPaths === undefined || typeof config.wasmPaths === "string") &&
      (config.wasmNumThreads === undefined || positiveInt(config.wasmNumThreads)) &&
      validTimeoutMs(config.timeoutMs) &&
      (config.maxBytes === undefined || positiveInt(config.maxBytes)) &&
      (config.verifySha256 === undefined || typeof config.verifySha256 === "boolean") &&
      (config.modelBaseUrl === undefined || typeof config.modelBaseUrl === "string") &&
      (config.manifest === undefined || validManifest(config.manifest))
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
  const active = new Set<string>();
  const controllers = new Map<string, AbortController>();

  const finish = (id: string, response: WorkerResponse) => {
    active.delete(id);
    controllers.delete(id);
    scope.postMessage(response);
  };

  const abortAllPending = () => {
    const reason = new DOMException("The operation was aborted", "AbortError");
    for (const controller of controllers.values()) {
      controller.abort(reason);
    }
  };

  const execute = async (
    req: Exclude<WorkerRequest, { type: "cancel" }>,
    epoch: number,
    controller: AbortController,
  ) => {
    const { id } = req;
    const onProgress = (event: SliceProgressEvent) => {
      if (epoch === generation && !controller.signal.aborted) {
        scope.postMessage({ id, type: "progress", event });
      }
    };
    if (req.type === "sliceImage") {
      throwIfAborted(controller.signal);
      if (epoch !== generation) {
        throw new DOMException("The operation was aborted", "AbortError");
      }
      const { width, height, buffer, byteOffset = 0, byteLength } = req.image;
      const image: RgbaImage = {
        width,
        height,
        data: new Uint8ClampedArray(buffer, byteOffset, byteLength),
      };
      validateRgbaImage(image);
      if (!runtime && epoch === 0) runtime = new ExamSliceRuntime();
      if (!runtime) throw new Error("Initialize the worker before slicing");
      const result = await runtime.sliceImage(image, {
        ...req.options,
        signal: controller.signal,
        onProgress,
      });
      finish(id, { id, type: "result", result });
      return;
    }
    await runtime?.dispose();
    runtime = null;
    if (req.type === "dispose") {
      finish(id, { id, type: "disposed" });
      return;
    }
    if (epoch !== generation) throw new Error("Worker initialization superseded");
    throwIfAborted(controller.signal);
    const candidate = new ExamSliceRuntime(req.config);
    try {
      const backend = await candidate.initModels({ onProgress, signal: controller.signal });
      if (epoch !== generation) throw new Error("Worker initialization superseded");
      runtime = candidate;
      finish(id, { id, type: "ready", backend });
    } finally {
      if (candidate !== runtime) await candidate.dispose();
    }
  };

  scope.onmessage = ({ data }) => {
    const rawId = isRecord(data) && typeof data.id === "string" ? data.id : "";
    const id = rawId.trim() ? rawId : "";
    if (!isRequest(data)) {
      if (id && active.has(id)) {
        scope.postMessage({ id: "", type: "error", message: "Duplicate active request ID" });
        return;
      }
      scope.postMessage({ id, type: "error", message: "Invalid worker request" });
      return;
    }
    if (data.type === "cancel") {
      const targetId = data.targetId;
      if (targetId !== undefined) {
        if (active.has(id)) {
          scope.postMessage({ id: "", type: "error", message: "Duplicate active request ID" });
          return;
        }
        controllers
          .get(targetId)
          ?.abort(new DOMException("The operation was aborted", "AbortError"));
        scope.postMessage({ id, type: "cancelled", targetId });
        return;
      }
      if (controllers.has(id)) {
        controllers.get(id)?.abort(new DOMException("The operation was aborted", "AbortError"));
        scope.postMessage({ id, type: "cancelled", targetId: id });
        return;
      }
      if (active.has(id)) {
        scope.postMessage({ id: "", type: "error", message: "Duplicate active request ID" });
        return;
      }
      abortAllPending();
      scope.postMessage({ id, type: "cancelled" });
      return;
    }
    // Reserve the empty ID for protocol errors that cannot safely be
    // correlated with one request (including duplicates).
    if (active.has(id)) {
      scope.postMessage({ id: "", type: "error", message: "Duplicate active request ID" });
      return;
    }
    active.add(id);
    if (data.type !== "sliceImage") {
      generation++;
      abortAllPending();
    }
    const controller = new AbortController();
    controllers.set(id, controller);
    const epoch = generation;
    queue = queue
      .then(() => execute(data, epoch, controller))
      .catch((err: unknown) => {
        const errorName = err instanceof Error ? err.name : undefined;
        const aborted =
          controller.signal.aborted ||
          errorName === "AbortError" ||
          (err instanceof Error && /superseded/i.test(err.message));
        const message =
          err instanceof Error
            ? err.message
            : typeof err === "string" && err
              ? err
              : "Worker request failed";
        finish(id, {
          id,
          type: "error",
          message,
          ...(errorName ? { errorName } : {}),
          ...(aborted ? { aborted: true } : {}),
        });
      })
      .finally(() => {
        active.delete(id);
        controllers.delete(id);
      });
  };
}

const scope = globalThis as unknown as WorkerScopeLike;
if (typeof scope.postMessage === "function" && typeof document === "undefined") {
  attachWorker(scope);
}
