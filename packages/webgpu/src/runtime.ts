import {
  assignColumnsAndOrder,
  attachOcrAndSplitMergedBlocks,
  bboxIoa,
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
  decodeNeuralGroupTree,
  featurizeBlocksForGrouper,
  parseGrouperVocab,
  type GrouperVocabConfig,
} from "./grouper.js";
import {
  cropRgba,
  prepareDocLayoutTensor,
  prepareOcrDetTensor,
  prepareOcrRecBatchTensor,
  type RgbaImage,
} from "./image.js";
import { ModelLoader, type ModelLoadProgress } from "./loader.js";
import { DEFAULT_MODEL_MANIFEST, type ModelManifest, type ModelMirror } from "./manifest.js";
import {
  decodeCtcGreedyBatch,
  decodeOcrDetHeatmap,
  parseOcrCharacterDict,
} from "./ocr.js";
import { ProCloudClient, isProCloudConfigured, type ProCloudConfig } from "./pro.js";
import {
  OpenAiCompatibleVlmRefiner,
  isByokVlmConfigured,
  type ByokVlmConfig,
} from "./vlm.js";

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

interface LoadedSessions {
  backend: ExecutionBackend;
  layout: ort.InferenceSession;
  layoutBytes: Uint8Array;
  layoutBackend: ExecutionBackend;
  ocrDet: ort.InferenceSession;
  ocrDetBytes: Uint8Array;
  ocrDetBackend: ExecutionBackend;
  ocrRec: ort.InferenceSession;
  ocrRecBytes: Uint8Array;
  ocrRecBackend: ExecutionBackend;
  ocrDict: string[];
  grouper: ort.InferenceSession | null;
  grouperBytes: Uint8Array | null;
  grouperBackend: ExecutionBackend;
  grouperVocab: GrouperVocabConfig | null;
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
    if (this.mode === "pro") {
      return "webgpu";
    }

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

    const hasGrouperArtifact =
      this.manifest.artifacts.some((a) => a.id === "grouper") &&
      this.manifest.artifacts.some((a) => a.id === "grouper-vocab");

    const [layoutBytes, detBytes, recBytes, dictText, grouperBytes, grouperVocabText] =
      await Promise.all([
        loader.loadBytes("layout"),
        loader.loadBytes("ocr-det"),
        loader.loadBytes("ocr-rec"),
        loader.loadText("ocr-dict"),
        hasGrouperArtifact ? loader.loadBytes("grouper").catch(() => null) : Promise.resolve(null),
        hasGrouperArtifact
          ? loader.loadText("grouper-vocab").catch(() => null)
          : Promise.resolve(null),
      ]);

    const layoutRes = await this.createOrtSession(layoutBytes, targetBackend);
    const detRes = await this.createOrtSession(detBytes, targetBackend);
    const recRes = await this.createOrtSession(recBytes, targetBackend);
    const grouperRes = grouperBytes
      ? await this.createOrtSession(grouperBytes, targetBackend)
      : null;

    const effectiveBackend: ExecutionBackend =
      layoutRes.backend === "webgpu" ||
      detRes.backend === "webgpu" ||
      recRes.backend === "webgpu" ||
      grouperRes?.backend === "webgpu"
        ? "webgpu"
        : "wasm";

    this.sessions = {
      backend: effectiveBackend,
      layout: layoutRes.session,
      layoutBytes,
      layoutBackend: layoutRes.backend,
      ocrDet: detRes.session,
      ocrDetBytes: detBytes,
      ocrDetBackend: detRes.backend,
      ocrRec: recRes.session,
      ocrRecBytes: recBytes,
      ocrRecBackend: recRes.backend,
      ocrDict: parseOcrCharacterDict(dictText),
      grouper: grouperRes?.session ?? null,
      grouperBytes,
      grouperBackend: grouperRes?.backend ?? "wasm",
      grouperVocab: grouperVocabText ? parseGrouperVocab(grouperVocabText) : null,
    };
    return effectiveBackend;
  }

  private async runWithWebGpuFallback(
    slot: "layout" | "ocrDet" | "ocrRec" | "grouper",
    feeds: Record<string, ort.Tensor>,
    warnings: string[],
  ): Promise<ort.InferenceSession.OnnxValueMapType> {
    const sessions = this.sessions;
    if (!sessions) {
      throw new Error("ExamSlice ONNX sessions are not initialized");
    }
    const session = sessions[slot];
    if (!session) {
      throw new Error(`ExamSlice ONNX session '${slot}' is unavailable`);
    }
    const backendKey =
      slot === "layout"
        ? "layoutBackend"
        : slot === "ocrDet"
          ? "ocrDetBackend"
          : slot === "ocrRec"
            ? "ocrRecBackend"
            : "grouperBackend";
    const bytesKey =
      slot === "layout"
        ? "layoutBytes"
        : slot === "ocrDet"
          ? "ocrDetBytes"
          : slot === "ocrRec"
            ? "ocrRecBytes"
            : "grouperBytes";

    try {
      return await session.run(feeds);
    } catch (err) {
      if (sessions[backendKey] !== "webgpu") {
        throw err;
      }
      const rawBytes = sessions[bytesKey];
      if (!rawBytes) {
        throw err;
      }
      // Runtime WebGPU kernel error (e.g. driver/op limitation): transparently fall back to WASM.
      const reason = err instanceof Error ? err.message : String(err);
      warnings.push(`webgpu_runtime_fallback_${slot}:${reason.slice(0, 120)}`);
      await session.release().catch(() => undefined);
      const fallback = await this.createOrtSession(rawBytes, "wasm");
      sessions[slot] = fallback.session;
      sessions[backendKey] = "wasm";
      if (
        sessions.layoutBackend !== "webgpu" &&
        sessions.ocrDetBackend !== "webgpu" &&
        sessions.ocrRecBackend !== "webgpu" &&
        sessions.grouperBackend !== "webgpu"
      ) {
        sessions.backend = "wasm";
      }
      return await fallback.session.run(feeds);
    }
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
      prev.grouper?.release() ?? Promise.resolve(),
    ]);
  }

  /**
   * End-to-end exam-page slicing from an RGBA image buffer.
   * - `mode: "local"` (default): `PP-DocLayout-Plus-L` → `PP-OCRv5 Det` → batched `PP-OCRv5 Rec` → `@examslice/core` (+ optional BYOK VLM).
   * - `mode: "pro"`: seamlessly routes to the commercial Pro Cloud API returning the same `PageSliceResult`.
   */
  async sliceImage(
    image: RgbaImage,
    options: ImageSliceRunOptions = {},
  ): Promise<PageSliceResult> {
    if (this.mode === "pro") {
      if (!isProCloudConfigured(this.pro)) {
        throw new Error('ExamSlice `mode: "pro"` requires `pro: { apiKey }`');
      }
      if (!options.imageDataUrl) {
        throw new Error('ExamSlice `mode: "pro"` requires `options.imageDataUrl`');
      }
      options.onProgress?.({ stage: "pro_cloud", message: "Slicing via ExamSlice Pro Cloud..." });
      const [meta, base64] = options.imageDataUrl.split(",", 2);
      const mimeMatch = /^data:([^;]+);base64$/i.exec(meta ?? "");
      const client = new ProCloudClient(this.pro, this.fetchFn);
      const proRes = await client.sliceImage({
        imageBase64: base64 ?? options.imageDataUrl,
        mimeType: mimeMatch?.[1] ?? "image/jpeg",
        imageWidth: image.width,
        imageHeight: image.height,
      });
      options.onProgress?.({
        stage: "done",
        message: `Done (${proRes.nodes.length} nodes via Pro Cloud)`,
        progress: 1,
      });
      return proRes;
    }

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
    const layoutOut = await this.runWithWebGpuFallback(
      "layout",
      {
        im_shape: new ort.Tensor("float32", layoutPrep.imShape, [1, 2]),
        image: new ort.Tensor("float32", layoutPrep.imageData, layoutPrep.dims),
        scale_factor: new ort.Tensor("float32", layoutPrep.scaleFactor, [1, 2]),
      },
      warnings,
    );
    const layoutBoxesTensor = layoutOut["fetch_name_0"] ?? Object.values(layoutOut)[0];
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
        "ocrDet",
        {
          x: new ort.Tensor("float32", detPrep.tensorData, detPrep.dims),
        },
        warnings,
      );
      const probTensor = detOut["fetch_name_0"] ?? Object.values(detOut)[0];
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

      const defaultBatch = backendUsed === "webgpu" ? 8 : 1;
      const batchSize = Math.max(1, Math.min(16, options.ocrRecBatchSize ?? defaultBatch));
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
          "ocrRec",
          {
            x: new ort.Tensor("float32", batchPrep.tensorData, batchPrep.dims),
          },
          warnings,
        );
        const logitsTensor = recOut["fetch_name_0"] ?? Object.values(recOut)[0];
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
            if (entry && dec && dec.text) {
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
    const ordered = assignColumnsAndOrder(atomicBlocks, image.width);
    stageTimings.push({
      stage: "column_order",
      durationMs: Math.round((performance.now() - tOrder0) * 100) / 100,
    });

    const tGroup0 = performance.now();
    let nodes: PageSliceResult["nodes"] = [];
    let ignoredBlockIds: string[] = [];

    const useNeural =
      options.enableNeuralGrouper !== false &&
      sessions.grouper !== null &&
      sessions.grouperVocab !== null &&
      ordered.length > 0 &&
      ordered.length <= 256;

    if (useNeural && sessions.grouperVocab) {
      try {
        const feats = featurizeBlocksForGrouper(
          ordered,
          image.width,
          image.height,
          sessions.grouperVocab,
        );
        const gOut = await this.runWithWebGpuFallback(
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
          warnings,
        );
        const roleT = gOut["role_logits"];
        const attT = gOut["attach_logits"];
        const ordT = gOut["order_logits"];
        const matT = gOut["mat_ref_logits"];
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
          );
          nodes = decodedTree.nodes;
          ignoredBlockIds = decodedTree.ignoredBlockIds;
          stageTimings.push({
            stage: "neural_grouper",
            durationMs: Math.round((performance.now() - tGroup0) * 100) / 100,
          });
        }
      } catch (err) {
        warnings.push(
          `neural_grouper_fallback:${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (nodes.length === 0 && ignoredBlockIds.length === 0) {
      const detRes = groupBlocksDeterministic(ordered);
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
        const refined = await refiner.refine({
          imageDataUrl: options.imageDataUrl,
          atomicBlocks: ordered,
          draftNodes: nodes,
        });
        nodes = refined.nodes;
        ignoredBlockIds = refined.ignoredBlockIds;
      } catch (err) {
        warnings.push(
          `byok_vlm_fallback:${err instanceof Error ? err.message : String(err)}`,
        );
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
      backendUsed: sessions.backend,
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
