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
import { useCallback, useEffect, useRef, useState } from "react";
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
   * Automatically initialize ONNX models on mount (default: `false`).
   */
  autoInit?: boolean;
  /**
   * Optional custom runtime factory (primarily for testing or worker adapters).
   */
  runtimeFactory?: RuntimeFactory;
}

export interface UseExamSlicerReturn {
  status: ExamSlicerStatus;
  backend: ExecutionBackend | null;
  capability: WebGpuCapability | null;
  progress: SliceProgressEvent | null;
  result: PageSliceResult | null;
  nodes: QuestionNode[];
  error: Error | null;
  isLoading: boolean;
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
 * React hook managing the full ExamSlice WebGPU/WASM runtime lifecycle,
 * Strict-Mode-safe auto-disposal, request cancellation, and editable question trees.
 */
export function useExamSlicer(options: UseExamSlicerOptions = {}): UseExamSlicerReturn {
  const { config, autoInit = false, runtimeFactory } = options;

  const [status, setStatus] = useState<ExamSlicerStatus>("idle");
  const [backend, setBackend] = useState<ExecutionBackend | null>(null);
  const [capability, setCapability] = useState<WebGpuCapability | null>(null);
  const [progress, setProgress] = useState<SliceProgressEvent | null>(null);
  const [result, setResult] = useState<PageSliceResult | null>(null);
  const [nodes, setNodesState] = useState<QuestionNode[]>([]);
  const [error, setError] = useState<Error | null>(null);

  const configRef = useRef<WebGpuRuntimeConfig | undefined>(config);
  configRef.current = config;
  const factoryRef = useRef<RuntimeFactory | undefined>(runtimeFactory);
  factoryRef.current = runtimeFactory;

  const runtimeRef = useRef<ExamSliceRuntimeLike | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const opSeqRef = useRef(0);
  const readyBackendRef = useRef<ExecutionBackend | null>(null);
  const pageDimsRef = useRef<{ width: number; height: number } | null>(null);

  const getOrCreateRuntime = useCallback((): ExamSliceRuntimeLike => {
    if (!runtimeRef.current) {
      const factory = factoryRef.current ?? ((cfg: WebGpuRuntimeConfig) => createExamSlicer(cfg));
      runtimeRef.current = factory(configRef.current ?? {});
    }
    return runtimeRef.current;
  }, []);

  const dispose = useCallback(async () => {
    opSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    readyBackendRef.current = null;
    const active = runtimeRef.current;
    runtimeRef.current = null;
    if (active) {
      await active.dispose();
    }
    if (mountedRef.current) {
      setStatus("idle");
      setBackend(null);
      setProgress(null);
    }
  }, []);

  const cancel = useCallback(() => {
    opSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    if (mountedRef.current) {
      setStatus(readyBackendRef.current ? "ready" : "idle");
      setProgress(null);
    }
  }, []);

  const reset = useCallback(() => {
    pageDimsRef.current = null;
    setResult(null);
    setNodesState([]);
    setProgress(null);
    setError(null);
    setStatus(readyBackendRef.current ? "ready" : "idle");
  }, []);

  const init = useCallback(
    async (overrideBackend?: ExecutionBackend | "auto"): Promise<ExecutionBackend> => {
      const seq = ++opSeqRef.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const runtime = getOrCreateRuntime();
      if (mountedRef.current) {
        setStatus("initializing");
        setError(null);
      }

      try {
        const cap = await runtime.probeCapability();
        if (!mountedRef.current || opSeqRef.current !== seq) {
          throw new DOMException("Initialization cancelled", "AbortError");
        }
        setCapability(cap);

        const resolved = await runtime.initModels({
          preferredBackend: overrideBackend,
          signal: controller.signal,
          onProgress: (ev) => {
            if (mountedRef.current && opSeqRef.current === seq) {
              setProgress(ev);
            }
          },
        });

        if (!mountedRef.current || opSeqRef.current !== seq) {
          throw new DOMException("Initialization cancelled", "AbortError");
        }

        readyBackendRef.current = resolved;
        setBackend(resolved);
        setStatus("ready");
        return resolved;
      } catch (err) {
        if (mountedRef.current && opSeqRef.current === seq && !isAbortError(err)) {
          setError(toError(err));
          setStatus("error");
        }
        throw err;
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [getOrCreateRuntime],
  );

  const slice = useCallback(
    async (input: ImageSliceInput, runOptions: ImageSliceRunOptions = {}): Promise<PageSliceResult> => {
      const seq = ++opSeqRef.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const runtime = getOrCreateRuntime();
      if (mountedRef.current) {
        setStatus("slicing");
        setError(null);
      }

      try {
        const rgba = await decodeImageToRgba(input, controller.signal);
        if (!mountedRef.current || opSeqRef.current !== seq || controller.signal.aborted) {
          throw new DOMException("Slice cancelled", "AbortError");
        }

        const sliceResult = await runtime.sliceImage(rgba, {
          ...runOptions,
          onProgress: (ev) => {
            if (mountedRef.current && opSeqRef.current === seq) {
              setProgress(ev);
            }
            runOptions.onProgress?.(ev);
          },
        });

        if (!mountedRef.current || opSeqRef.current !== seq || controller.signal.aborted) {
          throw new DOMException("Slice cancelled", "AbortError");
        }

        readyBackendRef.current = sliceResult.backendUsed;
        pageDimsRef.current = { width: sliceResult.imageWidth, height: sliceResult.imageHeight };
        setBackend(sliceResult.backendUsed);
        setResult(sliceResult);
        setNodesState(sliceResult.nodes);
        setStatus("ready");
        return sliceResult;
      } catch (err) {
        if (mountedRef.current && opSeqRef.current === seq && !isAbortError(err)) {
          setError(toError(err));
          setStatus("error");
        }
        throw err;
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [getOrCreateRuntime],
  );

  const sliceBlocks = useCallback(
    async (input: PrecomputedPageInput, sliceOptions: SliceOptions = {}): Promise<PageSliceResult> => {
      const seq = ++opSeqRef.current;
      const runtime = getOrCreateRuntime();
      if (mountedRef.current) {
        setStatus("slicing");
        setError(null);
      }

      try {
        const sliceResult = await runtime.sliceBlocks(input, sliceOptions);
        if (!mountedRef.current || opSeqRef.current !== seq) {
          throw new DOMException("Slice cancelled", "AbortError");
        }
        readyBackendRef.current = sliceResult.backendUsed;
        pageDimsRef.current = { width: sliceResult.imageWidth, height: sliceResult.imageHeight };
        setBackend(sliceResult.backendUsed);
        setResult(sliceResult);
        setNodesState(sliceResult.nodes);
        setStatus("ready");
        return sliceResult;
      } catch (err) {
        if (mountedRef.current && opSeqRef.current === seq) {
          setError(toError(err));
          setStatus("error");
        }
        throw err;
      }
    },
    [getOrCreateRuntime],
  );

  const setNodes = useCallback((next: QuestionNode[]) => {
    setNodesState(next);
  }, []);

  const updateNodeBox = useCallback((nodeId: string, nextBbox: BBox, boxIndex = 0) => {
    const dims = pageDimsRef.current;
    if (!dims) return;
    setNodesState((prev) =>
      updateNodeBbox(prev, nodeId, nextBbox, dims.width, dims.height, boxIndex),
    );
  }, []);

  const mergeNodes = useCallback((nodeIds: readonly string[]) => {
    setNodesState((prev) => mergeQuestionNodes(prev, nodeIds));
  }, []);

  const deleteNode = useCallback((nodeId: string) => {
    setNodesState((prev) => deleteQuestionNode(prev, nodeId));
  }, []);

  const addManualNode = useCallback((bbox: BBox) => {
    const dims = pageDimsRef.current;
    if (!dims) return;
    setNodesState((prev) => addManualQuestionNode(prev, bbox, dims.width, dims.height));
  }, []);

  // Strict-Mode-safe lifecycle: mark mounted on setup, dispose cleanly on unmount.
  useEffect(() => {
    mountedRef.current = true;
    if (autoInit) {
      void init().catch(() => {
        // Error state is already captured in `error` / `status`.
      });
    }
    return () => {
      mountedRef.current = false;
      opSeqRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      readyBackendRef.current = null;
      const active = runtimeRef.current;
      runtimeRef.current = null;
      if (active) {
        void active.dispose();
      }
    };
  }, [autoInit, init]);

  return {
    status,
    backend,
    capability,
    progress,
    result,
    nodes,
    error,
    isLoading: status === "initializing" || status === "slicing",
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
