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
  computed,
  getCurrentScope,
  onScopeDispose,
  ref,
  shallowRef,
  type ComputedRef,
  type ShallowRef,
} from "vue";
import {
  decodeImageToRgba,
  type ExamSliceRuntimeLike,
  type ExamSlicerStatus,
  type ImageSliceInput,
  type RuntimeFactory,
} from "./internal.js";

export interface UseExamSlicerOptions {
  /**
   * Runtime configuration passed to `createExamSlicer(config)`.
   */
  config?: WebGpuRuntimeConfig;
  /**
   * Automatically initialize ONNX models immediately when called (default: `false`).
   */
  autoInit?: boolean;
  /**
   * Optional custom runtime factory (primarily for testing or worker adapters).
   */
  runtimeFactory?: RuntimeFactory;
}

export interface UseExamSlicerReturn {
  status: ComputedRef<ExamSlicerStatus>;
  backend: ComputedRef<ExecutionBackend | null>;
  capability: ComputedRef<WebGpuCapability | null>;
  progress: ComputedRef<SliceProgressEvent | null>;
  result: ComputedRef<PageSliceResult | null>;
  nodes: ShallowRef<QuestionNode[]>;
  error: ComputedRef<Error | null>;
  isLoading: ComputedRef<boolean>;
  init: (overrideBackend?: ExecutionBackend | "auto") => Promise<ExecutionBackend>;
  slice: (input: ImageSliceInput, options?: ImageSliceRunOptions) => Promise<PageSliceResult>;
  sliceBlocks: (input: PrecomputedPageInput, options?: SliceOptions) => Promise<PageSliceResult>;
  cancel: () => void;
  reset: () => void;
  dispose: () => Promise<void>;
  setNodes: (next: QuestionNode[]) => void;
  updateNodeBox: (nodeId: string, nextBbox: BBox, boxIndex?: number) => void;
  mergeNodes: (nodeIds: readonly string[]) => void;
  deleteNode: (nodeId: string) => void;
  addManualNode: (bbox: BBox) => void;
}

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

/**
 * Vue 3 composable managing the ExamSlice WebGPU/WASM runtime lifecycle,
 * automatic `onScopeDispose` cleanup, cancellation, and editable question trees.
 */
export function useExamSlicer(options: UseExamSlicerOptions = {}): UseExamSlicerReturn {
  const { config, autoInit = false, runtimeFactory } = options;

  const status = ref<ExamSlicerStatus>("idle");
  const backend = ref<ExecutionBackend | null>(null);
  const capability = shallowRef<WebGpuCapability | null>(null);
  const progress = shallowRef<SliceProgressEvent | null>(null);
  const result = shallowRef<PageSliceResult | null>(null);
  const nodes = shallowRef<QuestionNode[]>([]);
  const error = shallowRef<Error | null>(null);
  const isLoading = computed(() => status.value === "initializing" || status.value === "slicing");

  let runtime: ExamSliceRuntimeLike | null = null;
  let abortController: AbortController | null = null;
  let disposed = false;
  let opSeq = 0;
  let readyBackend: ExecutionBackend | null = null;
  let pageDims: { width: number; height: number } | null = null;

  const getOrCreateRuntime = (): ExamSliceRuntimeLike => {
    if (!runtime) {
      const factory = runtimeFactory ?? ((cfg: WebGpuRuntimeConfig) => createExamSlicer(cfg));
      runtime = factory(config ?? {});
    }
    return runtime;
  };

  const dispose = async () => {
    opSeq += 1;
    abortController?.abort();
    abortController = null;
    readyBackend = null;
    const active = runtime;
    runtime = null;
    if (active) {
      await active.dispose();
    }
    if (!disposed) {
      status.value = "idle";
      backend.value = null;
      progress.value = null;
    }
  };

  const cancel = () => {
    opSeq += 1;
    abortController?.abort();
    abortController = null;
    if (!disposed) {
      status.value = readyBackend ? "ready" : "idle";
      progress.value = null;
    }
  };

  const reset = () => {
    pageDims = null;
    result.value = null;
    nodes.value = [];
    progress.value = null;
    error.value = null;
    status.value = readyBackend ? "ready" : "idle";
  };

  const init = async (overrideBackend?: ExecutionBackend | "auto"): Promise<ExecutionBackend> => {
    const seq = ++opSeq;
    abortController?.abort();
    const controller = new AbortController();
    abortController = controller;

    const rt = getOrCreateRuntime();
    status.value = "initializing";
    error.value = null;

    try {
      const cap = await rt.probeCapability();
      if (disposed || opSeq !== seq) {
        throw new DOMException("Initialization cancelled", "AbortError");
      }
      capability.value = cap;

      const resolved = await rt.initModels({
        preferredBackend: overrideBackend,
        signal: controller.signal,
        onProgress: (ev) => {
          if (!disposed && opSeq === seq) {
            progress.value = ev;
          }
        },
      });

      if (disposed || opSeq !== seq) {
        throw new DOMException("Initialization cancelled", "AbortError");
      }

      readyBackend = resolved;
      backend.value = resolved;
      status.value = "ready";
      return resolved;
    } catch (err) {
      if (!disposed && opSeq === seq && !isAbortError(err)) {
        error.value = toError(err);
        status.value = "error";
      }
      throw err;
    } finally {
      if (abortController === controller) {
        abortController = null;
      }
    }
  };

  const slice = async (
    input: ImageSliceInput,
    runOptions: ImageSliceRunOptions = {},
  ): Promise<PageSliceResult> => {
    const seq = ++opSeq;
    abortController?.abort();
    const controller = new AbortController();
    abortController = controller;

    const rt = getOrCreateRuntime();
    status.value = "slicing";
    error.value = null;

    try {
      const rgba = await decodeImageToRgba(input, controller.signal);
      if (disposed || opSeq !== seq || controller.signal.aborted) {
        throw new DOMException("Slice cancelled", "AbortError");
      }

      const sliceResult = await rt.sliceImage(rgba, {
        ...runOptions,
        onProgress: (ev) => {
          if (!disposed && opSeq === seq) {
            progress.value = ev;
          }
          runOptions.onProgress?.(ev);
        },
      });

      if (disposed || opSeq !== seq || controller.signal.aborted) {
        throw new DOMException("Slice cancelled", "AbortError");
      }

      readyBackend = sliceResult.backendUsed;
      pageDims = { width: sliceResult.imageWidth, height: sliceResult.imageHeight };
      backend.value = sliceResult.backendUsed;
      result.value = sliceResult;
      nodes.value = sliceResult.nodes;
      status.value = "ready";
      return sliceResult;
    } catch (err) {
      if (!disposed && opSeq === seq && !isAbortError(err)) {
        error.value = toError(err);
        status.value = "error";
      }
      throw err;
    } finally {
      if (abortController === controller) {
        abortController = null;
      }
    }
  };

  const sliceBlocks = async (
    input: PrecomputedPageInput,
    sliceOptions: SliceOptions = {},
  ): Promise<PageSliceResult> => {
    const seq = ++opSeq;
    const rt = getOrCreateRuntime();
    status.value = "slicing";
    error.value = null;

    try {
      const sliceResult = await rt.sliceBlocks(input, sliceOptions);
      if (disposed || opSeq !== seq) {
        throw new DOMException("Slice cancelled", "AbortError");
      }
      readyBackend = sliceResult.backendUsed;
      pageDims = { width: sliceResult.imageWidth, height: sliceResult.imageHeight };
      backend.value = sliceResult.backendUsed;
      result.value = sliceResult;
      nodes.value = sliceResult.nodes;
      status.value = "ready";
      return sliceResult;
    } catch (err) {
      if (!disposed && opSeq === seq) {
        error.value = toError(err);
        status.value = "error";
      }
      throw err;
    }
  };

  const setNodes = (next: QuestionNode[]) => {
    nodes.value = next;
  };

  const updateNodeBox = (nodeId: string, nextBbox: BBox, boxIndex = 0) => {
    if (!pageDims) return;
    nodes.value = updateNodeBbox(
      nodes.value,
      nodeId,
      nextBbox,
      pageDims.width,
      pageDims.height,
      boxIndex,
    );
  };

  const mergeNodes = (nodeIds: readonly string[]) => {
    nodes.value = mergeQuestionNodes(nodes.value, nodeIds);
  };

  const deleteNode = (nodeId: string) => {
    nodes.value = deleteQuestionNode(nodes.value, nodeId);
  };

  const addManualNode = (bbox: BBox) => {
    if (!pageDims) return;
    nodes.value = addManualQuestionNode(nodes.value, bbox, pageDims.width, pageDims.height);
  };

  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true;
      void dispose();
    });
  }

  if (autoInit) {
    void init().catch(() => {
      // Error state is captured in `error` / `status`.
    });
  }

  return {
    status: computed(() => status.value),
    backend: computed(() => backend.value),
    capability: computed(() => capability.value),
    progress: computed(() => progress.value),
    result: computed(() => result.value),
    nodes,
    error: computed(() => error.value),
    isLoading,
    init,
    slice,
    sliceBlocks,
    cancel,
    reset,
    dispose,
    setNodes,
    updateNodeBox,
    mergeNodes,
    deleteNode,
    addManualNode,
  };
}
