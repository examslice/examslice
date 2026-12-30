import {
  assignColumnsAndOrder,
  attachOcrAndSplitMergedBlocks,
  groupBlocksDeterministic,
  type AtomicBlock,
  type ExecutionBackend,
  type OcrLine,
  type PageSliceResult,
  type SliceOptions,
  type StageTiming,
} from "@examslice/core";
import * as ort from "onnxruntime-web";
import { MemoryModelCache, OpfsModelCache, type ModelCache } from "./cache.js";
import { detectWebGpuCapability, type WebGpuCapability } from "./capability.js";
import { decodeDocLayoutDetections } from "./doclayout.js";
import {
  cropRgba,
  prepareDocLayoutTensor,
  prepareOcrDetTensor,
  prepareOcrRecTensor,
  type RgbaImage,
} from "./image.js";
import { ModelLoader, type ModelLoadProgress } from "./loader.js";
import { DEFAULT_MODEL_MANIFEST, type ModelManifest, type ModelMirror } from "./manifest.js";
import { decodeCtcGreedy, decodeOcrDetHeatmap, parseOcrCharacterDict } from "./ocr.js";
import type { ByokVlmConfig } from "./vlm.js";

export type RuntimeMode = "local" | "pro";

export interface ProCloudConfig {
  endpointUrl?: string;
  apiKey: string;
}

export interface SliceProgressEvent {
  stage:
    | "load_models"
    | "layout"
    | "ocr_det"
    | "ocr_rec"
    | "anti_merge"
    | "group"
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

export interface ImageSliceRunOptions extends SliceOptions {
  /**
   * Skip OCR recognition for ultra-fast layout-only preview when false (default: true).
   */
  enableOcr?: boolean;
  /**
   * Max long side for OCR text detector input (default: 960).
   */
  ocrDetMaxSide?: number;
  /**
   * Optional callback reporting model download and stage progress.
   */
  onProgress?: (event: SliceProgressEvent) => void;
}

interface LoadedSessions {
  backend: ExecutionBackend;
  layout: ort.InferenceSession;
  ocrDet: ort.InferenceSession;
  ocrRec: ort.InferenceSession;
  ocrDict: string[];
}

/**
 * Coordinates browser-side WebGPU/WASM ONNX execution, OPFS model caching,
 * and deterministic question slicing.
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
    this.cache =
      config.cache ??
      (typeof navigator !== "undefined" && Boolean(navigator.storage?.getDirectory)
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
  async initModels(options?: {
    preferredBackend?: ExecutionBackend | "auto";
    onProgress?: (event: SliceProgressEvent) => void;
  }): Promise<ExecutionBackend> {
    const targetBackend = await this.resolveBackend(options?.preferredBackend);
    if (this.sessions && this.sessions.backend === targetBackend) {
      return this.sessions.backend;
    }

    await this.dispose();

    const loader = new ModelLoader({
      manifest: this.manifest,
      mirror: this.mirror,
      baseUrl: this.modelBaseUrl,
      cache: this.cache,
      verifySha256: this.verifySha256,
      fetchFn: this.fetchFn,
      onProgress: (mp) => {
        const ratio = mp.totalBytes > 0 ? Math.min(1, mp.loadedBytes / mp.totalBytes) : undefined;
        options?.onProgress?.({
          stage: "load_models",
          message: mp.fromCache
            ? `Loaded ${mp.filename} from cache`
            : `Downloading ${mp.filename}...`,
          progress: ratio,
          modelProgress: mp,
        });
      },
    });

    const [layoutBytes, detBytes, recBytes, dictText] = await Promise.all([
      loader.loadBytes("layout"),
      loader.loadBytes("ocr-det"),
      loader.loadBytes("ocr-rec"),
      loader.loadText("ocr-dict"),
    ]);

    const layoutRes = await this.createOrtSession(layoutBytes, targetBackend);
    const detRes = await this.createOrtSession(detBytes, targetBackend);
    const recRes = await this.createOrtSession(recBytes, targetBackend);

    const effectiveBackend: ExecutionBackend =
      layoutRes.backend === "webgpu" || detRes.backend === "webgpu" || recRes.backend === "webgpu"
        ? "webgpu"
        : "wasm";

    this.sessions = {
      backend: effectiveBackend,
      layout: layoutRes.session,
      ocrDet: detRes.session,
      ocrRec: recRes.session,
      ocrDict: parseOcrCharacterDict(dictText),
    };
    return effectiveBackend;
  }

  /**
   * Releases active ONNX sessions to free GPU/WASM memory.
   */
  async dispose(): Promise<void> {
    if (!this.sessions) return;
    const prev = this.sessions;
    this.sessions = null;
    await Promise.allSettled([
      prev.layout.release(),
      prev.ocrDet.release(),
      prev.ocrRec.release(),
    ]);
  }

  /**
   * End-to-end client-side exam-page slicing directly from an RGBA image buffer:
   * `PP-DocLayout-Plus-L` → `PP-OCRv5 Det` → `PP-OCRv5 Rec` → `@examslice/core`.
   */
  async sliceImage(
    image: RgbaImage,
    options: ImageSliceRunOptions = {},
  ): Promise<PageSliceResult> {
    const stageTimings: StageTiming[] = [];
    const warnings: string[] = [];

    const tInit0 = performance.now();
    const backendUsed = await this.initModels({
      preferredBackend: options.preferredBackend,
      onProgress: options.onProgress,
    });
    stageTimings.push({
      stage: "init_models",
      durationMs: Math.round((performance.now() - tInit0) * 100) / 100,
    });

    const sessions = this.sessions;
    if (!sessions) {
      throw new Error("ExamSlice ONNX sessions failed to initialize");
    }

    // Stage 1: PP-DocLayout-Plus-L
    options.onProgress?.({ stage: "layout", message: "Running PP-DocLayout..." });
    const tLayout0 = performance.now();
    const layoutPrep = prepareDocLayoutTensor(image, 800);
    const layoutOut = await sessions.layout.run({
      im_shape: new ort.Tensor("float32", layoutPrep.imShape, [1, 2]),
      image: new ort.Tensor("float32", layoutPrep.imageData, layoutPrep.dims),
      scale_factor: new ort.Tensor("float32", layoutPrep.scaleFactor, [1, 2]),
    });
    const layoutBoxesTensor = layoutOut["fetch_name_0"] ?? Object.values(layoutOut)[0];
    const layoutBlocks =
      layoutBoxesTensor && layoutBoxesTensor.data instanceof Float32Array
        ? decodeDocLayoutDetections(layoutBoxesTensor.data, image.width, image.height)
        : [];
    stageTimings.push({
      stage: "layout_detect",
      durationMs: Math.round((performance.now() - tLayout0) * 100) / 100,
    });

    // Stage 2 & 3: PP-OCRv5 Det + Rec
    const ocrLines: OcrLine[] = [];
    if (options.enableOcr !== false) {
      options.onProgress?.({ stage: "ocr_det", message: "Detecting text lines (PP-OCRv5)..." });
      const tDet0 = performance.now();
      const detPrep = prepareOcrDetTensor(image, options.ocrDetMaxSide ?? 960);
      const detOut = await sessions.ocrDet.run({
        x: new ort.Tensor("float32", detPrep.tensorData, detPrep.dims),
      });
      const probTensor = detOut["fetch_name_0"] ?? Object.values(detOut)[0];
      const detBoxes =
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

      const tRec0 = performance.now();
      for (let i = 0; i < detBoxes.length; i += 1) {
        const box = detBoxes[i];
        if (!box) continue;
        if (i % 6 === 0) {
          options.onProgress?.({
            stage: "ocr_rec",
            message: `Recognizing text line ${i + 1}/${detBoxes.length}...`,
            progress: (i + 1) / Math.max(detBoxes.length, 1),
          });
        }
        const strip = cropRgba(image, box.bbox);
        const recPrep = prepareOcrRecTensor(strip);
        const recOut = await sessions.ocrRec.run({
          x: new ort.Tensor("float32", recPrep.tensorData, recPrep.dims),
        });
        const logitsTensor = recOut["fetch_name_0"] ?? Object.values(recOut)[0];
        if (logitsTensor && logitsTensor.data instanceof Float32Array) {
          const timeSteps = Number(logitsTensor.dims[1] ?? 0);
          const vocabSize = Number(logitsTensor.dims[2] ?? 0);
          const decoded = decodeCtcGreedy(logitsTensor.data, timeSteps, vocabSize, sessions.ocrDict);
          if (decoded.text) {
            ocrLines.push({
              bbox: box.bbox,
              text: decoded.text,
              confidence: decoded.confidence,
            });
          }
        }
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
    const ordered = assignColumnsAndOrder(atomicBlocks, image.width);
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

    const figureCount = ordered.filter((b) => b.blockType === "figure").length;
    if (figureCount >= 4) {
      warnings.push("complex_multi_figure_page");
    }

    options.onProgress?.({ stage: "done", message: `Done (${nodes.length} nodes)`, progress: 1 });

    return {
      schemaVersion: "0.1.0",
      imageWidth: image.width,
      imageHeight: image.height,
      backendUsed,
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
    options: SliceOptions = {},
  ): Promise<PageSliceResult> {
    const backendUsed = await this.resolveBackend(options.preferredBackend);
    const stageTimings: StageTiming[] = [];

    const tOrder0 = performance.now();
    const ordered = assignColumnsAndOrder(input.blocks, input.imageWidth);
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
      warnings: [],
    };
  }
}
