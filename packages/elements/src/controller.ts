import {
  addManualQuestionNode,
  createExamSlicer,
  deleteQuestionNode,
  mergeQuestionNodes,
  updateNodeBbox,
  type BBox,
  type ExecutionBackend,
  type ImageSliceRunOptions,
  type PageSliceResult,
  type PrecomputedPageInput,
  type QuestionNode,
  type SliceOptions,
  type SliceProgressEvent,
  type WebGpuCapability,
  type WebGpuRuntimeConfig,
} from "examslice";
import {
  decodeImageToRgba,
  type ExamSliceRuntimeLike,
  type ExamSlicerStatus,
  type ImageSliceInput,
  type RuntimeFactory,
} from "./internal.js";

export interface ExamSliceControllerOptions {
  config?: WebGpuRuntimeConfig;
  runtimeFactory?: RuntimeFactory;
}

export interface ExamSliceControllerSnapshot {
  status: ExamSlicerStatus;
  backend: ExecutionBackend | null;
  capability: WebGpuCapability | null;
  progress: SliceProgressEvent | null;
  result: PageSliceResult | null;
  nodes: QuestionNode[];
  error: Error | null;
  isLoading: boolean;
}

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

/**
 * Framework-agnostic stateful controller for ExamSlice.
 * Emits a `"change"` event whenever status, progress, result, nodes, or error updates,
 * making it easy to wire into Vanilla JS, Svelte stores, Angular signals, or Solid signals.
 */
export class ExamSliceController extends EventTarget {
  private statusValue: ExamSlicerStatus = "idle";
  private backendValue: ExecutionBackend | null = null;
  private capabilityValue: WebGpuCapability | null = null;
  private progressValue: SliceProgressEvent | null = null;
  private resultValue: PageSliceResult | null = null;
  private nodesValue: QuestionNode[] = [];
  private errorValue: Error | null = null;

  private readonly config: WebGpuRuntimeConfig;
  private readonly runtimeFactory: RuntimeFactory;
  private runtime: ExamSliceRuntimeLike | null = null;
  private abortController: AbortController | null = null;
  private opSeq = 0;
  private readyBackend: ExecutionBackend | null = null;
  private pageDims: { width: number; height: number } | null = null;

  constructor(options: ExamSliceControllerOptions = {}) {
    super();
    this.config = options.config ?? {};
    this.runtimeFactory =
      options.runtimeFactory ?? ((cfg: WebGpuRuntimeConfig) => createExamSlicer(cfg));
  }

  get status(): ExamSlicerStatus {
    return this.statusValue;
  }

  get backend(): ExecutionBackend | null {
    return this.backendValue;
  }

  get capability(): WebGpuCapability | null {
    return this.capabilityValue;
  }

  get progress(): SliceProgressEvent | null {
    return this.progressValue;
  }

  get result(): PageSliceResult | null {
    return this.resultValue;
  }

  get nodes(): QuestionNode[] {
    return this.nodesValue;
  }

  get error(): Error | null {
    return this.errorValue;
  }

  get isLoading(): boolean {
    return this.statusValue === "initializing" || this.statusValue === "slicing";
  }

  getSnapshot(): ExamSliceControllerSnapshot {
    return {
      status: this.statusValue,
      backend: this.backendValue,
      capability: this.capabilityValue,
      progress: this.progressValue,
      result: this.resultValue,
      nodes: this.nodesValue,
      error: this.errorValue,
      isLoading: this.isLoading,
    };
  }

  subscribe(listener: (snapshot: ExamSliceControllerSnapshot) => void): () => void {
    const handler = () => listener(this.getSnapshot());
    this.addEventListener("change", handler);
    return () => this.removeEventListener("change", handler);
  }

  private emitChange(): void {
    this.dispatchEvent(new Event("change"));
  }

  private getOrCreateRuntime(): ExamSliceRuntimeLike {
    if (!this.runtime) {
      this.runtime = this.runtimeFactory(this.config);
    }
    return this.runtime;
  }

  async init(overrideBackend?: ExecutionBackend | "auto"): Promise<ExecutionBackend> {
    const seq = ++this.opSeq;
    this.abortController?.abort();
    const controller = new AbortController();
    this.abortController = controller;

    const rt = this.getOrCreateRuntime();
    this.statusValue = "initializing";
    this.errorValue = null;
    this.emitChange();

    try {
      const cap = await rt.probeCapability();
      if (this.opSeq !== seq) {
        throw new DOMException("Initialization cancelled", "AbortError");
      }
      this.capabilityValue = cap;
      this.emitChange();

      const resolved = await rt.initModels({
        preferredBackend: overrideBackend,
        signal: controller.signal,
        onProgress: (ev) => {
          if (this.opSeq === seq) {
            this.progressValue = ev;
            this.emitChange();
          }
        },
      });

      if (this.opSeq !== seq) {
        throw new DOMException("Initialization cancelled", "AbortError");
      }

      this.readyBackend = resolved;
      this.backendValue = resolved;
      this.statusValue = "ready";
      this.emitChange();
      return resolved;
    } catch (err) {
      if (this.opSeq === seq && !isAbortError(err)) {
        this.errorValue = toError(err);
        this.statusValue = "error";
        this.emitChange();
      }
      throw err;
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  async slice(
    input: ImageSliceInput,
    runOptions: ImageSliceRunOptions = {},
  ): Promise<PageSliceResult> {
    const seq = ++this.opSeq;
    this.abortController?.abort();
    const controller = new AbortController();
    this.abortController = controller;

    const rt = this.getOrCreateRuntime();
    this.statusValue = "slicing";
    this.errorValue = null;
    this.emitChange();

    try {
      const rgba = await decodeImageToRgba(input, controller.signal);
      if (this.opSeq !== seq || controller.signal.aborted) {
        throw new DOMException("Slice cancelled", "AbortError");
      }

      const sliceResult = await rt.sliceImage(rgba, {
        ...runOptions,
        onProgress: (ev) => {
          if (this.opSeq === seq) {
            this.progressValue = ev;
            this.emitChange();
          }
          runOptions.onProgress?.(ev);
        },
      });

      if (this.opSeq !== seq || controller.signal.aborted) {
        throw new DOMException("Slice cancelled", "AbortError");
      }

      this.readyBackend = sliceResult.backendUsed;
      this.pageDims = { width: sliceResult.imageWidth, height: sliceResult.imageHeight };
      this.backendValue = sliceResult.backendUsed;
      this.resultValue = sliceResult;
      this.nodesValue = sliceResult.nodes;
      this.statusValue = "ready";
      this.emitChange();
      return sliceResult;
    } catch (err) {
      if (this.opSeq === seq && !isAbortError(err)) {
        this.errorValue = toError(err);
        this.statusValue = "error";
        this.emitChange();
      }
      throw err;
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  async sliceBlocks(
    input: PrecomputedPageInput,
    sliceOptions: SliceOptions = {},
  ): Promise<PageSliceResult> {
    const seq = ++this.opSeq;
    const rt = this.getOrCreateRuntime();
    this.statusValue = "slicing";
    this.errorValue = null;
    this.emitChange();

    try {
      const sliceResult = await rt.sliceBlocks(input, sliceOptions);
      if (this.opSeq !== seq) {
        throw new DOMException("Slice cancelled", "AbortError");
      }
      this.readyBackend = sliceResult.backendUsed;
      this.pageDims = { width: sliceResult.imageWidth, height: sliceResult.imageHeight };
      this.backendValue = sliceResult.backendUsed;
      this.resultValue = sliceResult;
      this.nodesValue = sliceResult.nodes;
      this.statusValue = "ready";
      this.emitChange();
      return sliceResult;
    } catch (err) {
      if (this.opSeq === seq) {
        this.errorValue = toError(err);
        this.statusValue = "error";
        this.emitChange();
      }
      throw err;
    }
  }

  cancel(): void {
    this.opSeq += 1;
    this.abortController?.abort();
    this.abortController = null;
    this.statusValue = this.readyBackend ? "ready" : "idle";
    this.progressValue = null;
    this.emitChange();
  }

  reset(): void {
    this.pageDims = null;
    this.resultValue = null;
    this.nodesValue = [];
    this.progressValue = null;
    this.errorValue = null;
    this.statusValue = this.readyBackend ? "ready" : "idle";
    this.emitChange();
  }

  async dispose(): Promise<void> {
    this.opSeq += 1;
    this.abortController?.abort();
    this.abortController = null;
    this.readyBackend = null;
    const active = this.runtime;
    this.runtime = null;
    if (active) {
      await active.dispose();
    }
    this.statusValue = "idle";
    this.backendValue = null;
    this.progressValue = null;
    this.emitChange();
  }

  setNodes(next: QuestionNode[]): void {
    this.nodesValue = next;
    this.emitChange();
  }

  updateNodeBox(nodeId: string, nextBbox: BBox, boxIndex = 0): void {
    if (!this.pageDims) return;
    this.nodesValue = updateNodeBbox(
      this.nodesValue,
      nodeId,
      nextBbox,
      this.pageDims.width,
      this.pageDims.height,
      boxIndex,
    );
    this.emitChange();
  }

  mergeNodes(nodeIds: readonly string[]): void {
    this.nodesValue = mergeQuestionNodes(this.nodesValue, nodeIds);
    this.emitChange();
  }

  deleteNode(nodeId: string): void {
    this.nodesValue = deleteQuestionNode(this.nodesValue, nodeId);
    this.emitChange();
  }

  addManualNode(bbox: BBox): void {
    if (!this.pageDims) return;
    this.nodesValue = addManualQuestionNode(
      this.nodesValue,
      bbox,
      this.pageDims.width,
      this.pageDims.height,
    );
    this.emitChange();
  }
}
