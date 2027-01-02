import {
  type AtomicBlock,
  assignColumnsAndOrder,
  attachOcrAndSplitMergedBlocks,
  bboxIoa,
  checkedPageBbox,
  type ExecutionBackend,
  flattenNodes,
  groupBlocksDeterministic,
  type OcrLine,
  type PageSliceResult,
  type SliceOptions,
  type StageTiming,
  validatePageSize,
} from "@examslice/core";
import * as ort from "onnxruntime-web";
import { MemoryModelCache, type ModelCache, OpfsModelCache } from "./cache.js";
import { detectWebGpuCapability, type WebGpuCapability } from "./capability.js";
import { decodeDocLayoutDetections } from "./doclayout.js";
import {
  decodeNeuralGroupTree,
  featurizeBlocksForGrouper,
  GROUPER_BLOCK_TYPES,
  type GrouperVocabConfig,
  parseGrouperVocab,
} from "./grouper.js";
import {
  cropRgba,
  prepareDocLayoutTensor,
  prepareOcrDetTensor,
  prepareOcrRecBatchTensor,
  type RgbaImage,
  validateRgbaImage,
} from "./image.js";
import { ModelLoader, type ModelLoadProgress } from "./loader.js";
import { DEFAULT_MODEL_MANIFEST, type ModelManifest, type ModelMirror } from "./manifest.js";
import { decodeCtcGreedyBatch, decodeOcrDetHeatmap, parseOcrCharacterDict } from "./ocr.js";
import { isProCloudConfigured, ProCloudClient, type ProCloudConfig } from "./pro.js";
import { abortable, abortReason, combineAbortSignals, throwIfAborted } from "./response.js";
import { type ByokVlmConfig, isByokVlmConfigured, OpenAiCompatibleVlmRefiner } from "./vlm.js";

export type RuntimeMode = "local" | "pro";

export interface SliceProgressEvent {
  stage:
    | "load_models"
    | "layout"
    | "ocr_det"
    | "ocr_rec"
    | "anti_merge"
    | "group"
    | "vlm_refine"
    | "pro_cloud"
    | "done";
  message: string;
  progress?: number;
  modelProgress?: ModelLoadProgress;
}

export interface WebGpuRuntimeConfig {
  mode?: RuntimeMode;
  pro?: ProCloudConfig;
  manifest?: ModelManifest;
  mirror?: ModelMirror;
  /**
   * Optional custom model base URL (e.g. `"/models"` for local Studio dev or private CDN).
   */
  modelBaseUrl?: string;
  /**
   * Optional path override for `onnxruntime-web` WASM binaries.
   */
  wasmPaths?: string;
  wasmNumThreads?: number;
  verifySha256?: boolean;
  /** Download deadline and size ceiling for unchecked model artifacts. */
  timeoutMs?: number;
  maxBytes?: number;
  signal?: AbortSignal;
  cache?: ModelCache;
  fetchFn?: typeof fetch;
  preferredBackend?: ExecutionBackend | "auto";
  vlm?: ByokVlmConfig;
}

export interface PrecomputedPageInput {
  imageWidth: number;
  imageHeight: number;
  blocks: readonly AtomicBlock[];
}

export interface BlockSliceRunOptions extends SliceOptions {
  /** Cancels this call at stage boundaries. In-flight ONNX runs finish before cancellation. */
  signal?: AbortSignal;
}

export interface ImageSliceRunOptions extends BlockSliceRunOptions {
  /**
   * Skip OCR recognition for ultra-fast layout-only preview when false (default: true).
   */
  enableOcr?: boolean;
  /**
   * Max long side for OCR text detector input (default: 960).
   */
  ocrDetMaxSide?: number;
  /**
   * Number of aspect-ratio-grouped text lines processed per OCR Rec batch (default: 8).
   */
  ocrRecBatchSize?: number;
  /**
   * Use the neural ONNX Layout-Tree Grouper (`examslice_grouper_fp16.onnx`) for
   * model-driven hierarchy & grouping (default: true).
   */
  enableNeuralGrouper?: boolean;
  /**
   * Optional encoded image data URL (`data:image/jpeg;base64,...`) used by BYOK VLM or Pro Cloud mode.
   */
  imageDataUrl?: string;
  /**
   * Optional per-call BYOK VLM override.
   */
  vlm?: ByokVlmConfig;
  /**
   * Optional callback reporting model download and stage progress.
   */
  onProgress?: (event: SliceProgressEvent) => void;
}

interface SessionSlot {
  session: ort.InferenceSession | null;
  backend: ExecutionBackend;
  bytes: Uint8Array;
  runs: Set<Promise<ort.InferenceSession.OnnxValueMapType>>;
  fallback?: Promise<ort.InferenceSession>;
}

interface LoadedSessions {
  requested: ExecutionBackend;
  layout: SessionSlot;
  ocrDet: SessionSlot;
  ocrRec: SessionSlot;
  ocrDict: string[];
  grouper: SessionSlot | null;
  grouperVocab: GrouperVocabConfig | null;
}

interface InitOptions {
  preferredBackend?: ExecutionBackend | "auto";
  onProgress?: (event: SliceProgressEvent) => void;
  signal?: AbortSignal;
}

interface InitSubscriber {
  signal?: AbortSignal;
  onProgress?: InitOptions["onProgress"];
  resolve: (sessions: LoadedSessions) => void;
  reject: (reason: unknown) => void;
  cleanup: () => void;
}

interface PendingInit {
  backend: ExecutionBackend | "auto";
  controller: AbortController;
  subscribers: Set<InitSubscriber>;
}

const DESKEW_WARNING = "enableDeskew is only supported in Pro mode. Proceeding without deskew.";

function sessionSlots(sessions: LoadedSessions): SessionSlot[] {
  const { layout, ocrDet, ocrRec, grouper } = sessions;
  return grouper ? [layout, ocrDet, ocrRec, grouper] : [layout, ocrDet, ocrRec];
}

function effectiveBackend(sessions: LoadedSessions): ExecutionBackend {
  return sessionSlots(sessions).some((slot) => slot.session && slot.backend === "webgpu")
    ? "webgpu"
    : "wasm";
}

async function releaseSessions(sessions: ort.InferenceSession[]): Promise<void> {
  await Promise.allSettled(sessions.map(async (session) => session.release()));
}

/**
 * Coordinates browser-side WebGPU/WASM ONNX execution, OPFS model caching,
 * batched OCR recognition, optional BYOK VLM refinement, and Pro Cloud mode.
 */
export class ExamSliceRuntime {
  readonly mode: RuntimeMode;
  readonly pro?: ProCloudConfig;
  readonly manifest: ModelManifest;
  readonly mirror: ModelMirror;
  readonly modelBaseUrl?: string;
  readonly cache: ModelCache;
  readonly preferredBackend: ExecutionBackend | "auto";
  readonly vlm?: ByokVlmConfig;

  private readonly wasmPaths?: string;
  private readonly wasmNumThreads?: number;
  private readonly verifySha256: boolean;
  private readonly fetchFn?: typeof fetch;
  private readonly downloads: Pick<WebGpuRuntimeConfig, "timeoutMs" | "maxBytes" | "signal">;
  private lifecycle: Promise<void> = Promise.resolve();
  private pending?: PendingInit;
  private readonly initializations = new Set<PendingInit>();
  private readonly activeSlices = new Set<Promise<PageSliceResult>>();
  private capability: WebGpuCapability | null = null;
  private sessions: LoadedSessions | null = null;

  constructor(config: WebGpuRuntimeConfig = {}) {
    this.mode = config.mode ?? "local";
    this.pro = config.pro;
    this.manifest = config.manifest ?? DEFAULT_MODEL_MANIFEST;
    this.mirror = config.mirror ?? this.manifest.defaultMirror;
    this.modelBaseUrl = config.modelBaseUrl;
    this.wasmPaths = config.wasmPaths;
    this.wasmNumThreads = config.wasmNumThreads;
    this.verifySha256 = config.verifySha256 ?? true;
    this.fetchFn = config.fetchFn;
    this.downloads = {
      timeoutMs: config.timeoutMs,
      maxBytes: config.maxBytes,
      signal: config.signal,
    };
    this.cache =
      config.cache ??
      ((typeof navigator !== "undefined" && "storage" in navigator) ||
      typeof indexedDB !== "undefined"
        ? new OpfsModelCache()
        : new MemoryModelCache());
    this.preferredBackend = config.preferredBackend ?? "auto";
    this.vlm = config.vlm;
  }

  async probeCapability(): Promise<WebGpuCapability> {
    if (!this.capability) {
      this.capability = await detectWebGpuCapability();
    }
    return this.capability;
  }

  async resolveBackend(override?: ExecutionBackend | "auto"): Promise<ExecutionBackend> {
    const requested = override ?? this.preferredBackend;
    if (requested === "wasm") {
      return "wasm";
    }
    const cap = await this.probeCapability();
    if (requested === "webgpu") {
      return cap.webgpuSupported ? "webgpu" : "wasm";
    }
    return cap.recommendedBackend;
  }

  private async createOrtSession(
    bytes: Uint8Array,
    preferred: ExecutionBackend,
  ): Promise<{ session: ort.InferenceSession; backend: ExecutionBackend }> {
    if (this.wasmPaths) {
      ort.env.wasm.wasmPaths = this.wasmPaths;
    }
    if (typeof this.wasmNumThreads === "number") {
      ort.env.wasm.numThreads = this.wasmNumThreads;
    }

    if (preferred === "webgpu") {
      try {
        const session = await ort.InferenceSession.create(bytes, {
          executionProviders: ["webgpu", "wasm"],
          graphOptimizationLevel: "all",
        });
        return { session, backend: "webgpu" };
      } catch {
        // Gracefully fall back to WASM if WebGPU EP fails to compile a specific graph
      }
    }

    const session = await ort.InferenceSession.create(bytes, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    return { session, backend: "wasm" };
  }

  /**
   * Downloads (or loads from OPFS cache) and initializes the ONNX sessions.
   */
  async initModels(options: InitOptions = {}): Promise<ExecutionBackend> {
    throwIfAborted(options.signal);
    if (this.mode === "pro") return "webgpu";
    return effectiveBackend(await this.acquireSessions(options));
  }

  // Register admission synchronously, before capability detection or any await.
  // Only transitions drain earlier slices. Slices sharing a backend run concurrently.
  private async acquireSessions(options: InitOptions): Promise<LoadedSessions> {
    const combined = combineAbortSignals([options.signal, this.downloads.signal]);
    const { signal } = combined;
    try {
      throwIfAborted(signal);
      const backend = options.preferredBackend ?? this.preferredBackend;
      const pending =
        this.pending?.backend === backend && !this.pending.controller.signal.aborted
          ? this.pending
          : this.startInitialization(backend);
      return await new Promise<LoadedSessions>((resolve, reject) => {
        const onAbort = () => subscriber.reject(abortReason(signal!));
        const subscriber: InitSubscriber = {
          signal,
          onProgress: options.onProgress,
          resolve,
          reject: (reason) => {
            subscriber.cleanup();
            reject(reason);
            if (!pending.subscribers.size) pending.controller.abort(reason);
          },
          cleanup: () => {
            signal?.removeEventListener("abort", onAbort);
            pending.subscribers.delete(subscriber);
          },
        };
        pending.subscribers.add(subscriber);
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    } finally {
      combined.dispose();
    }
  }

  private startInitialization(backend: PendingInit["backend"]): PendingInit {
    const earlier = [...this.activeSlices];
    const pending: PendingInit = {
      backend,
      controller: new AbortController(),
      subscribers: new Set(),
    };
    this.pending = pending;
    this.initializations.add(pending);
    const { signal } = pending.controller;
    const promise = this.lifecycle.then(async () => {
      throwIfAborted(signal);
      const target = await abortable(this.resolveBackend(backend), signal);
      throwIfAborted(signal);
      if (
        this.sessions?.requested === target &&
        sessionSlots(this.sessions).every((s) => s.session)
      ) {
        return this.sessions;
      }
      await this.releaseAfter(earlier, signal);
      throwIfAborted(signal);
      this.sessions = await this.initialize(target, pending);
      return this.sessions;
    });
    const clear = () => {
      this.initializations.delete(pending);
      if (this.pending === pending) this.pending = undefined;
    };
    this.lifecycle = promise.then(
      (sessions) => {
        clear();
        for (const subscriber of pending.subscribers) {
          subscriber.cleanup();
          subscriber.resolve(sessions);
        }
      },
      (error) => {
        clear();
        for (const subscriber of pending.subscribers) subscriber.reject(error);
      },
    );
    return pending;
  }

  private async initialize(
    targetBackend: ExecutionBackend,
    pending: PendingInit,
  ): Promise<LoadedSessions> {
    const { controller, subscribers } = pending;
    const { signal } = controller;
    const loader = new ModelLoader({
      ...this.downloads,
      signal,
      manifest: this.manifest,
      mirror: this.mirror,
      baseUrl: this.modelBaseUrl,
      cache: this.cache,
      verifySha256: this.verifySha256,
      fetchFn: this.fetchFn,
      onProgress: (mp) => {
        const ratio = mp.totalBytes > 0 ? Math.min(1, mp.loadedBytes / mp.totalBytes) : undefined;
        const event: SliceProgressEvent = {
          stage: "load_models",
          message: mp.fromCache
            ? `Loaded ${mp.filename} from cache`
            : `Downloading ${mp.filename}...`,
          progress: ratio,
          modelProgress: mp,
        };
        for (const subscriber of subscribers) {
          if (subscriber.signal?.aborted) continue;
          try {
            subscriber.onProgress?.(event);
          } catch (error) {
            subscriber.reject(error);
          }
        }
      },
    });

    const hasGrouperArtifact =
      this.manifest.artifacts.some((a) => a.id === "grouper") &&
      this.manifest.artifacts.some((a) => a.id === "grouper-vocab");

    const acquired: ort.InferenceSession[] = [];
    const acquire = async (bytes: Uint8Array): Promise<SessionSlot> => {
      signal.throwIfAborted();
      const created = await this.createOrtSession(bytes, targetBackend);
      acquired.push(created.session);
      return { ...created, bytes, runs: new Set() };
    };
    try {
      const [layoutBytes, detBytes, recBytes, dictText, grouperBytes, grouperVocabText] =
        await Promise.all([
          loader.loadBytes("layout"),
          loader.loadBytes("ocr-det"),
          loader.loadBytes("ocr-rec"),
          loader.loadText("ocr-dict"),
          hasGrouperArtifact ? loader.loadBytes("grouper") : null,
          hasGrouperArtifact ? loader.loadText("grouper-vocab") : null,
        ]);
      const ocrDict = parseOcrCharacterDict(dictText);
      const grouperVocab = grouperVocabText === null ? null : parseGrouperVocab(grouperVocabText);
      const layout = await acquire(layoutBytes);
      const ocrDet = await acquire(detBytes);
      const ocrRec = await acquire(recBytes);
      const grouper = grouperBytes ? await acquire(grouperBytes) : null;
      signal.throwIfAborted();
      return { requested: targetBackend, layout, ocrDet, ocrRec, ocrDict, grouper, grouperVocab };
    } catch (err) {
      if (acquired.length) await releaseSessions(acquired);
      throw err;
    }
  }

  private async runWithWebGpuFallback(
    sessions: LoadedSessions,
    name: "layout" | "ocrDet" | "ocrRec" | "grouper",
    feeds: Record<string, ort.Tensor>,
    runInfo: { warnings: string[]; providers: Set<ExecutionBackend>; signal?: AbortSignal },
  ): Promise<ort.InferenceSession.OnnxValueMapType> {
    const slot = sessions[name];
    if (!slot?.session) throw new Error(`ExamSlice ONNX session '${name}' is unavailable`);
    const { warnings, providers, signal } = runInfo;
    const runFallback = async (fallback: Promise<ort.InferenceSession>) => {
      const session = await fallback;
      throwIfAborted(signal);
      const result = await session.run(feeds);
      providers.add("wasm");
      return result;
    };
    throwIfAborted(signal);
    if (slot.fallback) {
      warnings.push(`webgpu_runtime_fallback_${name}:using shared WASM fallback`);
      return runFallback(slot.fallback);
    }
    const current = slot.session;
    const backend = slot.backend;
    if (sessions.requested === "webgpu" && backend === "wasm") {
      const warning = `webgpu_runtime_fallback_${name}:using WASM session`;
      if (!warnings.includes(warning)) warnings.push(warning);
    }
    const run = Promise.resolve().then(() => {
      throwIfAborted(signal);
      return current.run(feeds);
    });
    slot.runs.add(run);
    try {
      const result = await run;
      providers.add(backend);
      return result;
    } catch (err) {
      throwIfAborted(signal);
      if (slot.backend !== "webgpu") throw err;
      const reason = err instanceof Error ? err.message : String(err);
      warnings.push(`webgpu_runtime_fallback_${name}:${reason.slice(0, 120)}`);
      slot.fallback ??= this.replaceWithWasm(slot, current);
      return runFallback(slot.fallback);
    } finally {
      slot.runs.delete(run);
    }
  }

  private async replaceWithWasm(
    slot: SessionSlot,
    previous: ort.InferenceSession,
  ): Promise<ort.InferenceSession> {
    // Wait for raw GPU runs only. Their callers may themselves await this replacement.
    await Promise.allSettled(slot.runs);
    try {
      const replacement = await this.createOrtSession(slot.bytes, "wasm");
      slot.session = replacement.session;
      slot.backend = replacement.backend;
      return replacement.session;
    } catch (err) {
      slot.session = null;
      throw err;
    } finally {
      await releaseSessions([previous]);
      slot.fallback = undefined;
    }
  }

  private async releaseAfter(
    slices: Promise<PageSliceResult>[],
    signal?: AbortSignal,
  ): Promise<void> {
    const drained = Promise.allSettled(slices);
    if (signal) await abortable(drained, signal);
    else await drained;
    throwIfAborted(signal);
    if (!this.sessions) return;
    const slots = sessionSlots(this.sessions);
    this.sessions = null;
    await releaseSessions(slots.flatMap((slot) => (slot.session ? [slot.session] : [])));
  }

  /** Cancel pending initialization, drain admitted inference and release its sessions. */
  dispose(): Promise<void> {
    this.pending = undefined;
    for (const pending of this.initializations) {
      pending.controller.abort();
      for (const subscriber of pending.subscribers) {
        subscriber.reject(abortReason(pending.controller.signal));
      }
    }
    const earlier = [...this.activeSlices];
    this.lifecycle = this.lifecycle.then(() => this.releaseAfter(earlier));
    return this.lifecycle;
  }

  /**
   * End-to-end exam-page slicing from an RGBA image buffer.
   * - `mode: "local"` (default): `PP-DocLayout-Plus-L` → `PP-OCRv5 Det` → batched `PP-OCRv5 Rec` → `@examslice/core` (+ optional BYOK VLM).
   * - `mode: "pro"`: seamlessly routes to the commercial Pro Cloud API returning the same `PageSliceResult`.
   */
  async sliceImage(image: RgbaImage, options: ImageSliceRunOptions = {}): Promise<PageSliceResult> {
    const { signal, onProgress } = options;
    throwIfAborted(signal);
    options = {
      ...options,
      onProgress: (event) => {
        throwIfAborted(signal);
        onProgress?.(event);
        throwIfAborted(signal);
      },
    };
    validateRgbaImage(image);
    if (this.mode === "pro") {
      if (!isProCloudConfigured(this.pro)) {
        throw new Error('ExamSlice `mode: "pro"` requires `pro: { apiKey }`');
      }
      if (!options.imageDataUrl) {
        throw new Error('ExamSlice `mode: "pro"` requires `options.imageDataUrl`');
      }
      options.onProgress?.({ stage: "pro_cloud", message: "Slicing via ExamSlice Pro Cloud..." });
      const commaIdx = options.imageDataUrl.indexOf(",");
      const meta = commaIdx >= 0 ? options.imageDataUrl.slice(0, commaIdx) : "";
      const base64 =
        commaIdx >= 0 ? options.imageDataUrl.slice(commaIdx + 1) : options.imageDataUrl;
      const mimeMatch = /^data:([^;,\s]+)(?:;[^;,]*)*;base64$/i.exec(meta);
      const client = new ProCloudClient(this.pro, this.fetchFn);
      const proRes = await client.sliceImage(
        {
          imageBase64: base64,
          mimeType: mimeMatch?.[1] ?? "image/jpeg",
          imageWidth: image.width,
          imageHeight: image.height,
          ...(options.enableDeskew !== undefined ? { enableDeskew: options.enableDeskew } : {}),
        },
        signal,
      );
      options.onProgress?.({
        stage: "done",
        message: `Done (${proRes.nodes.length} nodes via Pro Cloud)`,
        progress: 1,
      });
      return proRes;
    }

    const start = performance.now();
    const run = this.acquireSessions(options).then((sessions) =>
      this.sliceLocal(image, options, sessions, start),
    );
    this.activeSlices.add(run);
    try {
      return await run;
    } finally {
      this.activeSlices.delete(run);
    }
  }

  private async sliceLocal(
    image: RgbaImage,
    options: ImageSliceRunOptions,
    sessions: LoadedSessions,
    start: number,
  ): Promise<PageSliceResult> {
    const stageTimings: StageTiming[] = [
      {
        stage: "init_models",
        durationMs: Math.round((performance.now() - start) * 100) / 100,
      },
    ];
    const warnings: string[] = options.enableDeskew ? [DESKEW_WARNING] : [];
    const providers = new Set<ExecutionBackend>();
    const runInfo = { warnings, providers, signal: options.signal };

    // Stage 1: PP-DocLayout-Plus-L
    options.onProgress?.({ stage: "layout", message: "Running PP-DocLayout..." });
    const tLayout0 = performance.now();
    const layoutPrep = prepareDocLayoutTensor(image, 800);
    const layoutOut = await this.runWithWebGpuFallback(
      sessions,
      "layout",
      {
        im_shape: new ort.Tensor("float32", layoutPrep.imShape, [1, 2]),
        image: new ort.Tensor("float32", layoutPrep.imageData, layoutPrep.dims),
        scale_factor: new ort.Tensor("float32", layoutPrep.scaleFactor, [1, 2]),
      },
      runInfo,
    );
    throwIfAborted(options.signal);
    const layoutBoxesTensor = layoutOut.fetch_name_0 ?? Object.values(layoutOut)[0];
    const layoutBlocks =
      layoutBoxesTensor && layoutBoxesTensor.data instanceof Float32Array
        ? decodeDocLayoutDetections(layoutBoxesTensor.data, image.width, image.height)
        : [];
    stageTimings.push({
      stage: "layout_detect",
      durationMs: Math.round((performance.now() - tLayout0) * 100) / 100,
    });

    // Stage 2 & 3: PP-OCRv5 Det + Aspect-Ratio-Bucketed Batched Rec
    const ocrLines: OcrLine[] = [];
    if (options.enableOcr !== false) {
      options.onProgress?.({ stage: "ocr_det", message: "Detecting text lines (PP-OCRv5)..." });
      const tDet0 = performance.now();
      const defaultDetMaxSide =
        image.width / Math.max(image.height, 1) >= 1.25 && image.width >= 1400 ? 1280 : 960;
      const detPrep = prepareOcrDetTensor(image, options.ocrDetMaxSide ?? defaultDetMaxSide);
      const detOut = await this.runWithWebGpuFallback(
        sessions,
        "ocrDet",
        {
          x: new ort.Tensor("float32", detPrep.tensorData, detPrep.dims),
        },
        runInfo,
      );
      throwIfAborted(options.signal);
      const probTensor = detOut.fetch_name_0 ?? Object.values(detOut)[0];
      const rawDetBoxes =
        probTensor && probTensor.data instanceof Float32Array
          ? decodeOcrDetHeatmap(
              probTensor.data,
              detPrep.dims[3],
              detPrep.dims[2],
              detPrep.scaleX,
              detPrep.scaleY,
              image.width,
              image.height,
            )
          : [];
      stageTimings.push({
        stage: "ocr_det",
        durationMs: Math.round((performance.now() - tDet0) * 100) / 100,
      });

      // Skip OCR Rec on text lines sitting purely inside header/footer regions
      const ignoredZones = layoutBlocks.filter(
        (b) => b.blockType === "header" || b.blockType === "footer",
      );
      const detBoxes = rawDetBoxes.filter(
        (cand) => !ignoredZones.some((z) => bboxIoa(cand.bbox, z.bbox) >= 0.75),
      );

      // Sort by aspect ratio so padded batch widths stay tight and fast
      const sortedEntries = detBoxes
        .map((box, origIndex) => ({
          box,
          origIndex,
          aspect: (box.bbox[2] - box.bbox[0]) / Math.max(box.bbox[3] - box.bbox[1], 1),
        }))
        .sort((a, b) => a.aspect - b.aspect);

      const defaultBatch = sessions.ocrRec.backend === "webgpu" ? 8 : 1;
      const rawBatch = options.ocrRecBatchSize;
      const batchSize =
        typeof rawBatch === "number" && Number.isFinite(rawBatch)
          ? Math.max(1, Math.min(16, Math.trunc(rawBatch)))
          : defaultBatch;
      const tRec0 = performance.now();
      const decodedByOrig = new Map<number, OcrLine>();

      for (let start = 0; start < sortedEntries.length; start += batchSize) {
        const chunk = sortedEntries.slice(start, start + batchSize);
        const crops = chunk.map((entry) => cropRgba(image, entry.box.bbox));
        const batchPrep = prepareOcrRecBatchTensor(crops);

        options.onProgress?.({
          stage: "ocr_rec",
          message: `Recognizing text lines ${Math.min(start + chunk.length, sortedEntries.length)}/${sortedEntries.length} (batch=${chunk.length})...`,
          progress: Math.min(1, (start + chunk.length) / Math.max(sortedEntries.length, 1)),
        });

        const recOut = await this.runWithWebGpuFallback(
          sessions,
          "ocrRec",
          {
            x: new ort.Tensor("float32", batchPrep.tensorData, batchPrep.dims),
          },
          runInfo,
        );
        throwIfAborted(options.signal);
        const logitsTensor = recOut.fetch_name_0 ?? Object.values(recOut)[0];
        if (logitsTensor && logitsTensor.data instanceof Float32Array) {
          const bCount = Number(logitsTensor.dims[0] ?? chunk.length);
          const timeSteps = Number(logitsTensor.dims[1] ?? 0);
          const vocabSize = Number(logitsTensor.dims[2] ?? 0);
          const decodedList = decodeCtcGreedyBatch(
            logitsTensor.data,
            bCount,
            timeSteps,
            vocabSize,
            sessions.ocrDict,
          );
          for (let j = 0; j < chunk.length; j += 1) {
            const entry = chunk[j];
            const dec = decodedList[j];
            if (entry && dec?.text) {
              decodedByOrig.set(entry.origIndex, {
                bbox: entry.box.bbox,
                text: dec.text,
                confidence: dec.confidence,
              });
            }
          }
        }
      }

      for (let i = 0; i < detBoxes.length; i += 1) {
        const line = decodedByOrig.get(i);
        if (line) ocrLines.push(line);
      }

      stageTimings.push({
        stage: "ocr_rec",
        durationMs: Math.round((performance.now() - tRec0) * 100) / 100,
      });
    }

    // Stage 4: Anti-merge + Column order + Deterministic grouping
    options.onProgress?.({ stage: "anti_merge", message: "Merging layout & OCR blocks..." });
    const tMerge0 = performance.now();
    const atomicBlocks = attachOcrAndSplitMergedBlocks(
      layoutBlocks,
      ocrLines,
      options.enableAntiMergeSplit ?? true,
    );
    stageTimings.push({
      stage: "anti_merge",
      durationMs: Math.round((performance.now() - tMerge0) * 100) / 100,
    });

    options.onProgress?.({ stage: "group", message: "Grouping exam questions..." });
    const tOrder0 = performance.now();
    let ordered = assignColumnsAndOrder(atomicBlocks, image.width);
    stageTimings.push({
      stage: "column_order",
      durationMs: Math.round((performance.now() - tOrder0) * 100) / 100,
    });

    const tGroup0 = performance.now();
    let nodes: PageSliceResult["nodes"] = [];
    let ignoredBlockIds: string[] = [];

    const neuralEnabled =
      options.enableNeuralGrouper !== false &&
      sessions.grouper !== null &&
      sessions.grouperVocab !== null &&
      ordered.length > 0;
    if (neuralEnabled && ordered.length > 256) {
      warnings.push("neural_grouper_skipped_block_limit");
    }
    const useNeural = neuralEnabled && ordered.length <= 256;

    if (useNeural && sessions.grouperVocab) {
      try {
        const feats = featurizeBlocksForGrouper(
          ordered,
          image.width,
          image.height,
          sessions.grouperVocab,
        );
        const gOut = await this.runWithWebGpuFallback(
          sessions,
          "grouper",
          {
            block_types: new ort.Tensor("int64", feats.blockTypes, [1, feats.numBlocks]),
            geom: new ort.Tensor("float32", feats.geom, [1, feats.numBlocks, feats.geomDim]),
            char_ids: new ort.Tensor("int64", feats.charIds, [
              1,
              feats.numBlocks,
              feats.maxCharLen,
            ]),
          },
          runInfo,
        );
        throwIfAborted(options.signal);
        const roleT = gOut.role_logits;
        const attT = gOut.attach_logits;
        const ordT = gOut.order_logits;
        const matT = gOut.mat_ref_logits;
        if (
          roleT?.data instanceof Float32Array &&
          attT?.data instanceof Float32Array &&
          matT?.data instanceof Float32Array
        ) {
          const decodedTree = decodeNeuralGroupTree(
            ordered,
            roleT.data,
            attT.data,
            matT.data,
            ordT?.data instanceof Float32Array ? ordT.data : undefined,
            {
              enableOcr: options.enableOcr,
              enableHeuristicGuardrails: options.enableHeuristicGuardrails,
            },
          );
          const accounted = new Set([
            ...decodedTree.ignoredBlockIds,
            ...flattenNodes(decodedTree.nodes).flatMap((node) => node.blockIds),
          ]);
          if (ordered.some((block) => !accounted.has(block.id))) {
            throw new Error("Neural grouping omitted input blocks");
          }
          ordered = decodedTree.orderedBlocks;
          nodes = decodedTree.nodes;
          ignoredBlockIds = decodedTree.ignoredBlockIds;
          stageTimings.push({
            stage: "neural_grouper",
            durationMs: Math.round((performance.now() - tGroup0) * 100) / 100,
          });
        } else {
          throw new Error("Missing neural grouping outputs");
        }
      } catch (err) {
        throwIfAborted(options.signal);
        warnings.push(
          `neural_grouper_fallback:${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const emptyLayoutOnlyFallback =
      options.enableOcr === false &&
      options.enableHeuristicGuardrails === false &&
      nodes.length === 0 &&
      ordered.some((b) => b.blockType !== "header" && b.blockType !== "footer");

    if ((nodes.length === 0 && ignoredBlockIds.length === 0) || emptyLayoutOnlyFallback) {
      const detRes = groupBlocksDeterministic(ordered, { enableOcr: options.enableOcr });
      nodes = detRes.nodes;
      ignoredBlockIds = detRes.ignoredBlockIds;
      stageTimings.push({
        stage: "deterministic_group",
        durationMs: Math.round((performance.now() - tGroup0) * 100) / 100,
      });
    }

    // Stage 5 (Optional): BYOK OpenAI-compatible VLM refinement
    const vlmCfg = options.vlm ?? this.vlm;
    if (isByokVlmConfigured(vlmCfg) && ordered.length > 0) {
      options.onProgress?.({
        stage: "vlm_refine",
        message: `Refining grouping with BYOK VLM (${vlmCfg.model})...`,
      });
      const tVlm0 = performance.now();
      try {
        const refiner = new OpenAiCompatibleVlmRefiner(vlmCfg, this.fetchFn);
        const refined = await refiner.refine(
          {
            imageDataUrl: options.imageDataUrl,
            atomicBlocks: ordered,
            draftNodes: nodes,
            draftIgnoredBlockIds: ignoredBlockIds,
          },
          options.signal,
        );
        throwIfAborted(options.signal);
        nodes = refined.nodes;
        ignoredBlockIds = refined.ignoredBlockIds;
      } catch (err) {
        throwIfAborted(options.signal);
        warnings.push(`byok_vlm_fallback:${err instanceof Error ? err.message : String(err)}`);
      }
      stageTimings.push({
        stage: "byok_vlm_refine",
        durationMs: Math.round((performance.now() - tVlm0) * 100) / 100,
      });
    }

    const figureCount = ordered.filter((b) => b.blockType === "figure").length;
    if (figureCount >= 4) {
      warnings.push("complex_multi_figure_page");
    }

    options.onProgress?.({ stage: "done", message: `Done (${nodes.length} nodes)`, progress: 1 });

    return {
      schemaVersion: "0.1.0",
      imageWidth: image.width,
      imageHeight: image.height,
      backendUsed: providers.has("webgpu") ? "webgpu" : "wasm",
      providersUsed: [...providers],
      atomicBlocks: ordered,
      ignoredBlockIds,
      nodes,
      stageTimings,
      warnings,
    };
  }

  /**
   * Runs the pure client-side ordering + deterministic question-grouping stages
   * over precomputed atomic blocks (useful for tests or custom upstream OCR).
   */
  async sliceBlocks(
    input: PrecomputedPageInput,
    options: BlockSliceRunOptions = {},
  ): Promise<PageSliceResult> {
    throwIfAborted(options.signal);
    validatePageSize(input.imageWidth, input.imageHeight);
    const ids = new Set<string>();
    const blocks = input.blocks.map((block) => {
      if (
        typeof block.id !== "string" ||
        !block.id.trim() ||
        ids.has(block.id) ||
        !Number.isFinite(block.confidence) ||
        typeof block.text !== "string" ||
        !GROUPER_BLOCK_TYPES.includes(block.blockType)
      ) {
        throw new Error("Invalid or duplicate precomputed block");
      }
      ids.add(block.id);
      return { ...block, bbox: checkedPageBbox(block.bbox, input.imageWidth, input.imageHeight) };
    });
    const backendUsed = await this.resolveBackend(options.preferredBackend);
    throwIfAborted(options.signal);
    const stageTimings: StageTiming[] = [];

    const tOrder0 = performance.now();
    const ordered = assignColumnsAndOrder(blocks, input.imageWidth);
    stageTimings.push({
      stage: "column_order",
      durationMs: Math.round((performance.now() - tOrder0) * 100) / 100,
    });

    const tGroup0 = performance.now();
    const { nodes, ignoredBlockIds } = groupBlocksDeterministic(ordered);
    stageTimings.push({
      stage: "deterministic_group",
      durationMs: Math.round((performance.now() - tGroup0) * 100) / 100,
    });

    return {
      schemaVersion: "0.1.0",
      imageWidth: input.imageWidth,
      imageHeight: input.imageHeight,
      backendUsed,
      atomicBlocks: ordered,
      ignoredBlockIds,
      nodes,
      stageTimings,
      warnings: options.enableDeskew ? [DESKEW_WARNING] : [],
    };
  }
}
