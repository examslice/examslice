import {
  assignColumnsAndOrder,
  groupBlocksDeterministic,
  type AtomicBlock,
  type ExecutionBackend,
  type PageSliceResult,
  type SliceOptions,
  type StageTiming,
} from "@examslice/core";
import { MemoryModelCache, OpfsModelCache, type ModelCache } from "./cache.js";
import { detectWebGpuCapability, type WebGpuCapability } from "./capability.js";
import { DEFAULT_MODEL_MANIFEST, type ModelManifest, type ModelMirror } from "./manifest.js";
import type { ByokVlmConfig } from "./vlm.js";

export interface WebGpuRuntimeConfig {
  manifest?: ModelManifest;
  mirror?: ModelMirror;
  cache?: ModelCache;
  preferredBackend?: ExecutionBackend | "auto";
  vlm?: ByokVlmConfig;
}

export interface PrecomputedPageInput {
  imageWidth: number;
  imageHeight: number;
  blocks: readonly AtomicBlock[];
}

/**
 * Coordinates browser-side WebGPU/WASM execution, model caching, and deterministic slicing.
 */
export class ExamSliceRuntime {
  readonly manifest: ModelManifest;
  readonly mirror: ModelMirror;
  readonly cache: ModelCache;
  readonly preferredBackend: ExecutionBackend | "auto";
  readonly vlm?: ByokVlmConfig;

  private capability: WebGpuCapability | null = null;

  constructor(config: WebGpuRuntimeConfig = {}) {
    this.manifest = config.manifest ?? DEFAULT_MODEL_MANIFEST;
    this.mirror = config.mirror ?? this.manifest.defaultMirror;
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

  /**
   * Runs the pure client-side ordering + deterministic question-grouping stages
   * over detected atomic blocks (from ONNX PP-DocLayout + PP-OCRv5 or fixtures).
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
