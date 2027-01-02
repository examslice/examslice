import {
  addManualQuestionNode,
  type BBox,
  type BlockSliceRunOptions,
  canMergeNodes,
  createExamSlicer,
  deleteQuestionNode,
  type ExecutionBackend,
  flattenNodes,
  type ImageSliceRunOptions,
  isValidBbox,
  mergeQuestionNodes,
  type PageSliceResult,
  type PrecomputedPageInput,
  type QuestionNode,
  type SliceProgressEvent,
  updateNodeBbox,
  validatePageSize,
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

export interface SlicerSnapshot {
  status: ExamSlicerStatus;
  backend: ExecutionBackend | null;
  capability: WebGpuCapability | null;
  progress: SliceProgressEvent | null;
  result: PageSliceResult | null;
  nodes: QuestionNode[];
  error: Error | null;
  isLoading: boolean;
  pageWidth: number;
  pageHeight: number;
}

function emptyPage() {
  return { result: null, nodes: [], pageWidth: 0, pageHeight: 0 };
}

function initialState(): SlicerSnapshot {
  return {
    ...emptyPage(),
    status: "idle",
    backend: null,
    capability: null,
    progress: null,
    error: null,
    isLoading: false,
  };
}

// Snapshot value options (including nested credentials and manifests) independently
// of the caller. Transport, cache and cancellation handles have identity semantics.
export function binding(
  config: WebGpuRuntimeConfig | null | undefined = {},
  factory: RuntimeFactory = createExamSlicer,
) {
  const safeConfig = config && typeof config === "object" ? config : {};
  const { fetchFn, cache, signal, ...values } = safeConfig;
  const signature = JSON.stringify(values, (_, value) => {
    if (typeof value === "number" && !Number.isFinite(value)) return undefined;
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, value[key]]),
    );
  });
  return {
    signature,
    factory,
    config: { ...JSON.parse(signature), fetchFn, cache, signal } as WebGpuRuntimeConfig,
  };
}

type Binding = ReturnType<typeof binding>;

function hasValidNodeBboxes(nodes: readonly QuestionNode[]): boolean {
  if (!Array.isArray(nodes)) return false;
  for (const node of nodes) {
    if (!node || typeof node !== "object") return false;
    if (!Array.isArray(node.bboxes) || !node.bboxes.every(isValidBbox)) return false;
    if (
      node.figureBboxes !== undefined &&
      (!Array.isArray(node.figureBboxes) || !node.figureBboxes.every(isValidBbox))
    )
      return false;
    if (node.children !== undefined && !hasValidNodeBboxes(node.children)) return false;
  }
  return true;
}

function cloneNode(node: QuestionNode): QuestionNode {
  return {
    ...node,
    blockIds: [...(node.blockIds ?? [])],
    sharedRefIds: [...(node.sharedRefIds ?? [])],
    bboxes: node.bboxes.map((box) => [...box]),
    figureBboxes: (node.figureBboxes ?? []).map((box) => [...box]),
    children: (node.children ?? []).map(cloneNode),
  };
}

function cancelled() {
  return new DOMException("ExamSlice operation cancelled", "AbortError");
}

interface Operation {
  signal: AbortSignal;
  check: () => void;
  onProgress: (event: SliceProgressEvent) => void;
}

/** Single admission and publication path for init, image and precomputed work. */
export function createSlicer(initial: Binding, read?: () => Binding) {
  let state = initialState();
  const listeners = new Set<() => void>();
  let bound = initial;
  let runtime: ExamSliceRuntimeLike | null = null;
  let runtimeGen = 0;
  let opSeq = 0;
  let activeOpAbort: AbortController | null = null;
  let modelsReady = false;
  let closed = false;

  function publish(patch: Partial<SlicerSnapshot>) {
    const status = patch.status ?? state.status;
    state = { ...state, ...patch, isLoading: status === "initializing" || status === "slicing" };
    for (const listener of listeners) listener();
  }

  function invalidate() {
    const seq = ++opSeq;
    const previous = activeOpAbort;
    activeOpAbort = null;
    previous?.abort();
    return seq === opSeq;
  }

  function cancel() {
    if (invalidate())
      publish({
        status: modelsReady || state.result ? "ready" : "idle",
        error: null,
        progress: null,
      });
  }

  function reset() {
    if (invalidate())
      publish({
        ...emptyPage(),
        status: modelsReady ? "ready" : "idle",
        error: null,
        progress: null,
      });
  }

  async function dispose() {
    ++runtimeGen;
    const target = runtime;
    runtime = null;
    modelsReady = false;
    if (invalidate()) publish(initialState());
    await target?.dispose();
  }

  function bind(next: Binding) {
    if (
      bound.signature === next.signature &&
      bound.factory === next.factory &&
      bound.config.fetchFn === next.config.fetchFn &&
      bound.config.cache === next.config.cache &&
      bound.config.signal === next.config.signal
    )
      return false;
    bound = next;
    // A new inline factory on an otherwise empty owner must not trigger a
    // render-feedback loop by repeatedly publishing an identical empty state.
    if (
      !runtime &&
      !activeOpAbort &&
      state.status === "idle" &&
      !state.nodes.length &&
      !state.pageWidth &&
      !state.backend &&
      !state.capability
    )
      return true;
    void dispose().catch(() => {});
    return true;
  }

  async function run<T extends ExecutionBackend | PageSliceResult>(
    kind: "init" | "image" | "blocks",
    work: (rt: ExamSliceRuntimeLike, op: Operation) => Promise<T>,
    external?: AbortSignal,
    progress?: ImageSliceRunOptions["onProgress"],
  ): Promise<T> {
    if (closed) throw new Error("ExamSlice owner has been disposed or unmounted");
    if (read) bind(read());
    if (!invalidate()) throw cancelled();
    const seq = opSeq;
    const generation = runtimeGen;
    const controller = new AbortController();
    activeOpAbort = controller;
    const { signal } = controller;
    const owns = () =>
      !closed && generation === runtimeGen && seq === opSeq && activeOpAbort === controller;
    const check = () => {
      // Also catch plain (non-reactive) options mutated during an async decode
      // or capability probe, before passing pixels to the bound runtime.
      if (read && owns()) bind(read());
      if (!owns() || signal.aborted) throw cancelled();
    };
    const onProgress = (event: SliceProgressEvent) => {
      if (!owns() || signal.aborted) return;
      publish({ progress: event });
      // Synchronous subscribers can reset or replace the operation.
      if (owns() && !signal.aborted) progress?.(event);
    };
    const sources = [external, bound.config.signal];
    const abort = () => controller.abort();
    let rejectAbort: (() => void) | undefined;
    try {
      for (const source of sources) {
        if (source?.aborted) throw cancelled();
        source?.addEventListener("abort", abort, { once: true });
      }
      publish({
        status: kind === "init" ? "initializing" : "slicing",
        progress: null,
        error: null,
      });
      check();
      if (!runtime) {
        const created = bound.factory(bound.config);
        if (!owns()) {
          void created.dispose().catch(() => {});
          throw cancelled();
        }
        runtime = created;
      }
      check();
      // A custom adapter may ignore its signal. Detach promptly while keeping
      // a rejection handler attached to any late completion.
      const pending = work(runtime, { signal, check, onProgress });
      const aborted = new Promise<never>((_, reject) => {
        rejectAbort = () => reject(cancelled());
        if (signal.aborted) rejectAbort();
        else signal.addEventListener("abort", rejectAbort, { once: true });
      });
      const value = await Promise.race([pending, aborted]);
      check();
      activeOpAbort = null;
      if (kind !== "blocks") modelsReady = true;
      if (typeof value === "string") {
        publish({ status: "ready", backend: value });
      } else {
        publish({
          status: "ready",
          backend: value.backendUsed,
          result: value,
          nodes: value.nodes,
          pageWidth: value.imageWidth,
          pageHeight: value.imageHeight,
        });
      }
      return value;
    } catch (reason) {
      if (!owns()) throw cancelled();
      activeOpAbort = null;
      const error = signal.aborted
        ? cancelled()
        : reason instanceof Error
          ? reason
          : new Error(String(reason));
      if (error.name === "AbortError") {
        publish({
          status: modelsReady || state.result ? "ready" : "idle",
          progress: null,
          error: null,
        });
      } else {
        publish({ status: "error", error, progress: null });
      }
      throw error;
    } finally {
      if (rejectAbort) signal.removeEventListener("abort", rejectAbort);
      for (const source of sources) source?.removeEventListener("abort", abort);
      if (activeOpAbort === controller) activeOpAbort = null;
    }
  }

  function init(preferredBackend?: ExecutionBackend | "auto") {
    return run("init", async (rt, { signal, onProgress, check }) => {
      const capability = await rt.probeCapability();
      check();
      publish({ capability });
      check();
      return rt.initModels({ preferredBackend, signal, onProgress });
    });
  }

  function slice(source: ImageSliceInput, options: ImageSliceRunOptions = {}) {
    return run(
      "image",
      async (rt, { signal, onProgress, check }) => {
        const rgba = await decodeImageToRgba(source, signal);
        check();
        return rt.sliceImage(rgba, { ...options, signal, onProgress });
      },
      options.signal,
      options.onProgress,
    );
  }

  function sliceBlocks(page: PrecomputedPageInput, options: BlockSliceRunOptions = {}) {
    return run(
      "blocks",
      (rt, { signal }) => rt.sliceBlocks(page, { ...options, signal }),
      options.signal,
    );
  }

  // Core validates coordinates, page size and fragment bounds. An invalid edit is
  // a synchronous false result and never reaches a framework state updater.
  function edit(
    transform: (nodes: QuestionNode[]) => QuestionNode[] | null,
    dimensions?: { width: number; height: number },
  ): boolean {
    if (closed) return false;
    const pageWidth = dimensions?.width ?? state.pageWidth;
    const pageHeight = dimensions?.height ?? state.pageHeight;
    let nodes: QuestionNode[] | null;
    try {
      if (dimensions) validatePageSize(pageWidth, pageHeight);
      nodes = transform(state.nodes);
    } catch {
      return false;
    }
    if (!nodes) return false;
    const result = state.result
      ? { ...state.result, nodes, imageWidth: pageWidth, imageHeight: pageHeight }
      : null;
    publish({ nodes, result, pageWidth, pageHeight });
    return true;
  }

  const actions = {
    init,
    slice,
    sliceBlocks,
    reset,
    cancel,
    dispose,
    setNodes: (next: readonly QuestionNode[], dimensions?: { width: number; height: number }) =>
      edit(() => (hasValidNodeBboxes(next) ? next.map(cloneNode) : null), dimensions),
    updateNodeBox: (id: string, box: BBox, index = 0) =>
      edit((nodes) =>
        flattenNodes(nodes).some((node) => node.id === id)
          ? updateNodeBbox(nodes, id, box, state.pageWidth, state.pageHeight, index)
          : null,
      ),
    addManualNode: (box: BBox) =>
      edit((nodes) => addManualQuestionNode(nodes, box, state.pageWidth, state.pageHeight)),
    mergeNodes: (ids: readonly string[]) =>
      edit((nodes) => (canMergeNodes(nodes, ids).ok ? mergeQuestionNodes(nodes, ids) : null)),
    deleteNode: (id: string) =>
      edit((nodes) =>
        flattenNodes(nodes).some((node) => node.id === id) ? deleteQuestionNode(nodes, id) : null,
      ),
    deleteNodes: (ids: readonly string[]) =>
      edit((nodes) => {
        if (!ids.length) return null;
        const idSet = new Set(ids);
        if (!flattenNodes(nodes).some((node) => idSet.has(node.id))) return null;
        return ids.reduce(deleteQuestionNode, nodes);
      }),
  };
  return {
    actions,
    bind,
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open() {
      closed = false;
    },
    close() {
      closed = true;
      void dispose().catch(() => {});
    },
  };
}
export type SlicerActions = ReturnType<typeof createSlicer>["actions"];
