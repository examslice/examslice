import type {
  BBox,
  ExecutionBackend,
  PageSliceResult,
  QuestionNode,
  RgbaImage,
  SliceProgressEvent,
  WebGpuCapability,
  WebGpuRuntimeConfig,
} from "examslice";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computed,
  createApp,
  createSSRApp,
  effectScope,
  h,
  nextTick,
  proxyRefs,
  reactive,
  ref,
  watch,
} from "vue";
import { renderToString } from "vue/server-renderer";
import {
  decoder,
  interactions,
  lifecycle,
  pixels,
  result,
  runtime,
} from "../../elements/test/contracts.js";
import {
  decodeImageToRgba,
  ExamSliceCanvas,
  type ExamSliceRuntimeLike,
  useExamSlicer,
} from "../src/index.js";

function makeSampleNodes(): QuestionNode[] {
  return [
    {
      id: "S1",
      nodeType: "section",
      label: "一、选择题",
      blockIds: ["b0"],
      sharedRefIds: [],
      bboxes: [[20, 20, 980, 90]],
      figureBboxes: [],
      text: "一、选择题",
      children: [
        {
          id: "Q1",
          nodeType: "question",
          label: "第 1 题",
          blockIds: ["b1"],
          sharedRefIds: [],
          bboxes: [[40, 110, 480, 340]],
          figureBboxes: [[280, 150, 460, 310]],
          text: "1. 已知函数 f(x)...",
          children: [],
        },
        {
          id: "Q2",
          nodeType: "question",
          label: "第 2 题",
          blockIds: ["b2"],
          sharedRefIds: [],
          bboxes: [
            [40, 360, 480, 520],
            [520, 110, 960, 260],
          ],
          figureBboxes: [],
          text: "2. 如图...",
          children: [],
        },
      ],
    },
  ];
}

function makeFakeResult(nodes: QuestionNode[] = makeSampleNodes()): PageSliceResult {
  return {
    schemaVersion: "0.1.0",
    imageWidth: 1000,
    imageHeight: 1400,
    backendUsed: "webgpu",
    atomicBlocks: [],
    ignoredBlockIds: [],
    nodes,
    stageTimings: [{ stage: "layout", durationMs: 36 }],
    warnings: [],
  };
}

function makeRgba(width = 16, height = 16): RgbaImage {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

function createMockRuntime(overrides: Partial<ExamSliceRuntimeLike> = {}): {
  runtime: ExamSliceRuntimeLike;
  disposeSpy: ReturnType<typeof vi.fn>;
  initSpy: ReturnType<typeof vi.fn>;
  sliceImageSpy: ReturnType<typeof vi.fn>;
} {
  const disposeSpy = vi.fn(async () => {});
  const initSpy = vi.fn(
    async (opts?: { onProgress?: (ev: SliceProgressEvent) => void }): Promise<ExecutionBackend> => {
      opts?.onProgress?.({ stage: "load_models", message: "Loading...", progress: 0.5 });
      return "webgpu";
    },
  );
  const sliceImageSpy = vi.fn(
    async (
      _image: RgbaImage,
      opts?: { onProgress?: (ev: SliceProgressEvent) => void },
    ): Promise<PageSliceResult> => {
      opts?.onProgress?.({ stage: "done", message: "Done", progress: 1 });
      return makeFakeResult();
    },
  );

  const runtime: ExamSliceRuntimeLike = {
    probeCapability: vi.fn(
      async () =>
        ({
          webgpuSupported: true,
          recommendedBackend: "webgpu",
          adapterName: "Mock GPU",
          reason: null,
        }) satisfies WebGpuCapability,
    ),
    initModels: initSpy,
    sliceImage: sliceImageSpy,
    sliceBlocks: vi.fn(async () => makeFakeResult()),
    dispose: disposeSpy,
    ...overrides,
  };

  return { runtime, disposeSpy, initSpy, sliceImageSpy };
}

describe("@examslice/vue", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it("initializes, slices, supports tree edits, and auto-disposes via effectScope", async () => {
    const { runtime, disposeSpy, initSpy } = createMockRuntime();
    const scope = effectScope();
    const slicer = scope.run(() => useExamSlicer({ runtimeFactory: () => runtime }))!;

    expect(slicer.status.value).toBe("idle");
    expect(slicer.isLoading.value).toBe(false);

    const backend = await slicer.init();
    expect(backend).toBe("webgpu");
    expect(initSpy).toHaveBeenCalledTimes(1);
    expect(slicer.status.value).toBe("ready");

    await slicer.slice(makeRgba());
    expect(slicer.result.value?.imageWidth).toBe(1000);
    expect(slicer.nodes.value[0]?.children).toHaveLength(2);

    slicer.updateNodeBox("Q1", [50, 120, 490, 350], 0);
    expect(slicer.nodes.value[0]?.children[0]?.bboxes[0]).toEqual([50, 120, 490, 350]);

    slicer.mergeNodes(["Q1", "Q2"]);
    expect(slicer.nodes.value[0]?.children).toHaveLength(1);

    slicer.addManualNode([120, 620, 420, 820]);
    expect(slicer.nodes.value).toHaveLength(2);
    const manualId = slicer.nodes.value[1]!.id;

    slicer.deleteNode(manualId);
    expect(slicer.nodes.value).toHaveLength(1);

    scope.stop();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
  });

  it("discards stale overlapping slice results cleanly", async () => {
    let resolveFirst!: (res: PageSliceResult) => void;
    let callCount = 0;
    const { runtime } = createMockRuntime({
      sliceImage: vi.fn(async () => {
        callCount += 1;
        if (callCount === 1) {
          return new Promise<PageSliceResult>((resolve) => {
            resolveFirst = resolve;
          });
        }
        return makeFakeResult([
          {
            id: "Q_NEWEST",
            nodeType: "question",
            label: "Newest",
            blockIds: [],
            sharedRefIds: [],
            bboxes: [[10, 10, 180, 180]],
            figureBboxes: [],
            text: "newest",
            children: [],
          },
        ]);
      }),
    });

    const scope = effectScope();
    const slicer = scope.run(() => useExamSlicer({ runtimeFactory: () => runtime }))!;

    const first = slicer.slice(makeRgba()).catch((reason: unknown) => reason);
    await Promise.resolve();
    await slicer.slice(makeRgba());
    expect(slicer.nodes.value[0]?.id).toBe("Q_NEWEST");

    resolveFirst(makeFakeResult());
    expect(await first).toMatchObject({ name: "AbortError" });
    expect(slicer.nodes.value[0]?.id).toBe("Q_NEWEST");

    scope.stop();
  });

  it("renders ExamSliceCanvas with boxes, figures, selection, and editable resize handles", async () => {
    const onSelect = vi.fn();
    const onUpdateBbox = vi.fn();
    const nodes = makeSampleNodes();

    const app = createApp({
      render() {
        return h(ExamSliceCanvas, {
          imageSrc: "data:image/png;base64,iVBORw0KGgo=",
          imageWidth: 1000,
          imageHeight: 1400,
          nodes,
          selectedIds: ["Q1"],
          editable: true,
          onSelect,
          "onUpdate:bbox": onUpdateBbox,
        });
      },
    });
    app.mount(container);
    await nextTick();

    expect(container.querySelectorAll("[data-node-id]").length).toBe(3);
    expect(container.querySelectorAll("[data-figure-box]").length).toBe(1);
    expect(container.querySelectorAll('[data-handle^="Q1-0-"]').length).toBe(4);

    const q2Rect = container.querySelector('[data-node-id="Q2"] rect');
    q2Rect?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: true }),
    );
    expect(onSelect).toHaveBeenCalledWith("Q2", { multi: true });

    const svg = container.querySelector("svg")!;
    vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 500,
      height: 700,
      right: 500,
      bottom: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const seHandle = container.querySelector('[data-handle="Q1-0-se"]')!;
    seHandle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
    await nextTick();
    svg.dispatchEvent(
      new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 300, clientY: 250 }),
    );
    await nextTick();
    svg.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 300, clientY: 250 }),
    );
    await nextTick();

    const expectedBbox: BBox = [40, 110, 600, 500];
    expect(onUpdateBbox).toHaveBeenCalledWith("Q1", expectedBbox, 0);

    app.unmount();
  });

  it("supports drawMode manual box creation and error/reset recovery", async () => {
    const onAddBox = vi.fn();
    const app = createApp({
      render() {
        return h(ExamSliceCanvas, {
          imageSrc: "data:image/png;base64,iVBORw0KGgo=",
          imageWidth: 1000,
          imageHeight: 1000,
          nodes: [],
          editable: true,
          drawMode: true,
          onAddBox,
        });
      },
    });
    app.mount(container);
    await nextTick();

    const svg = container.querySelector("svg")!;
    vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 500,
      height: 500,
      right: 500,
      bottom: 500,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    svg.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        pointerId: 2,
        clientX: 50,
        clientY: 60,
      }),
    );
    await nextTick();
    svg.dispatchEvent(
      new PointerEvent("pointermove", { bubbles: true, pointerId: 2, clientX: 200, clientY: 210 }),
    );
    await nextTick();
    svg.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, pointerId: 2, clientX: 200, clientY: 210 }),
    );
    await nextTick();
    expect(onAddBox).toHaveBeenCalledWith([100, 120, 400, 420]);
    app.unmount();

    const { runtime } = createMockRuntime({
      sliceImage: vi.fn(async () => {
        throw new Error("vue-boom");
      }),
    });
    const scope = effectScope();
    const slicer = scope.run(() => useExamSlicer({ runtimeFactory: () => runtime }))!;
    await expect(slicer.slice(makeRgba())).rejects.toThrow("vue-boom");
    expect(slicer.status.value).toBe("error");
    expect(slicer.error.value?.message).toBe("vue-boom");
    slicer.reset();
    expect(slicer.status.value).toBe("idle");
    expect(slicer.error.value).toBeNull();
    scope.stop();
  });

  it("rejects already-broken HTMLImageElement immediately and aborts pending image loads (#11)", async () => {
    const broken = document.createElement("img");
    Object.defineProperty(broken, "complete", { value: true, configurable: true });
    Object.defineProperty(broken, "naturalWidth", { value: 0, configurable: true });
    Object.defineProperty(broken, "naturalHeight", { value: 0, configurable: true });

    await expect(decodeImageToRgba(broken)).rejects.toThrow("Failed to load HTMLImageElement");

    const pending = document.createElement("img");
    Object.defineProperty(pending, "complete", { value: false, configurable: true });
    Object.defineProperty(pending, "naturalWidth", { value: 0, configurable: true });
    Object.defineProperty(pending, "naturalHeight", { value: 0, configurable: true });

    const ac = new AbortController();
    const decodePromise = decodeImageToRgba(pending, ac.signal);
    ac.abort();
    await expect(decodePromise).rejects.toMatchObject({ name: "AbortError" });
  });
});

decoder(decodeImageToRgba);

lifecycle(async (runtimeFactory, config) => {
  const options = reactive({ config, runtimeFactory });
  const scope = effectScope();
  const api = scope.run(() => useExamSlicer(options))!;
  return {
    api,
    snapshot: () => proxyRefs(api),
    configure: async (config) => {
      options.config = config;
    },
    update: async (change) => {
      await change();
    },
    close: async () => scope.stop(),
  };
}, true);

interactions(async (props, onSelect, onUpdateBbox, onAddBox) => {
  const host = document.createElement("div");
  document.body.append(host);
  const state = reactive(props);
  const app = createApp({
    render: () =>
      h(ExamSliceCanvas, { ...state, onSelect, "onUpdate:bbox": onUpdateBbox, onAddBox }),
  });
  app.mount(host);
  return {
    svg: host.querySelector("svg")!,
    render: async (changes) => {
      Object.assign(state, changes);
      await nextTick();
    },
    flush: async (fn) => {
      fn();
      await nextTick();
    },
    close: async () => {
      app.unmount();
      host.remove();
    },
  };
});

it("defers auto-init until client mount and cleans up after hydration", async () => {
  const rt = runtime();
  const runtimeFactory = vi.fn(() => rt);
  const component = {
    setup() {
      const api = useExamSlicer({ runtimeFactory, autoInit: true });
      return () => h("div", api.status.value);
    },
  };
  const host = document.createElement("div");
  host.innerHTML = await renderToString(createSSRApp(component));
  expect(host.innerHTML).toBe("<div>idle</div>");
  expect(runtimeFactory).not.toHaveBeenCalled();
  const app = createSSRApp(component);
  app.mount(host);
  await nextTick();
  expect(runtimeFactory).toHaveBeenCalledTimes(1);
  app.unmount();
  expect(rt.dispose).toHaveBeenCalledTimes(1);
});

it("publishes one coherent snapshot even when a synchronous watcher immediately resets", async () => {
  const scope = effectScope();
  const api = scope.run(() => useExamSlicer({ runtimeFactory: () => runtime() }))!;
  const changes = vi.fn();
  const stop = watch(
    api.result,
    (value) => {
      if (value) {
        changes(api.status.value, api.nodes.value, api.pageWidth.value, api.isLoading.value);
        api.reset();
      }
    },
    { flush: "sync" },
  );
  await api.slice(pixels);
  expect(changes).toHaveBeenCalledWith("ready", result().nodes, 100, false);
  expect(api.result.value).toBeNull();
  expect(api.nodes.value).toEqual([]);
  expect(api.pageWidth.value).toBe(0);
  stop();
  scope.stop();
});

it("unwraps ref() and computed() configs cleanly via MaybeRefOrGetter", async () => {
  const seen: WebGpuRuntimeConfig[] = [];
  const factory = vi.fn((cfg: WebGpuRuntimeConfig) => {
    seen.push({ ...cfg });
    return runtime();
  });

  const cfgRef = ref<WebGpuRuntimeConfig>({
    mode: "local",
    mirror: "modelscope",
  });
  const scope = effectScope();
  const api = scope.run(() => useExamSlicer({ config: cfgRef, runtimeFactory: factory }))!;
  await api.init();
  expect(seen[0]).toMatchObject({ mode: "local", mirror: "modelscope" });
  expect("__v_isRef" in (seen[0] as Record<string, unknown>)).toBe(false);

  cfgRef.value = { mode: "local", mirror: "huggingface" };
  await nextTick();
  await api.init();
  expect(seen[1]).toMatchObject({ mode: "local", mirror: "huggingface" });
  scope.stop();

  const mirror = ref<"modelscope" | "huggingface">("modelscope");
  const computedCfg = computed<WebGpuRuntimeConfig>(() => ({
    mode: "local",
    mirror: mirror.value,
  }));
  const scope2 = effectScope();
  const api2 = scope2.run(() => useExamSlicer({ config: computedCfg, runtimeFactory: factory }))!;
  await api2.init();
  expect(seen[2]).toMatchObject({ mode: "local", mirror: "modelscope" });
  scope2.stop();
});

it("batches multi-field reactive config mutations atomically without half-mutated runtimes", async () => {
  const factoryCalls: Array<{ mode?: string; apiKey?: string }> = [];
  const factory = vi.fn((cfg: { mode?: string; pro?: { apiKey?: string } }) => {
    factoryCalls.push({ mode: cfg.mode, apiKey: cfg.pro?.apiKey });
    return runtime();
  });
  const cfg = reactive<{ mode: "local" | "pro"; pro?: { apiKey: string } }>({
    mode: "local",
  });
  const scope = effectScope();
  scope.run(() => useExamSlicer({ config: cfg, autoInit: true, runtimeFactory: factory }));
  await nextTick();
  expect(factoryCalls).toEqual([{ mode: "local", apiKey: undefined }]);

  cfg.mode = "pro";
  cfg.pro = { apiKey: "sk-live" };
  await nextTick();
  expect(factoryCalls).toEqual([
    { mode: "local", apiKey: undefined },
    { mode: "pro", apiKey: "sk-live" },
  ]);
  scope.stop();
});

it("does not trigger autoInit inside effectScope when window is undefined (Node SSR)", () => {
  const origWindow = globalThis.window;
  const factory = vi.fn(() => runtime());
  vi.stubGlobal("window", undefined);
  const scope = effectScope();
  try {
    scope.run(() => useExamSlicer({ autoInit: true, runtimeFactory: factory }));
    expect(factory).not.toHaveBeenCalled();
  } finally {
    scope.stop();
    vi.stubGlobal("window", origWindow);
  }
});

it("watches reactive autoInit toggling from false to true after mount", async () => {
  const factory = vi.fn(() => runtime());
  const autoInit = ref(false);
  const scope = effectScope();
  const api = scope.run(() => useExamSlicer({ autoInit, runtimeFactory: factory }))!;
  await nextTick();
  expect(factory).not.toHaveBeenCalled();
  expect(api.status.value).toBe("idle");

  autoInit.value = true;
  await vi.waitFor(() => {
    expect(factory).toHaveBeenCalledTimes(1);
    expect(api.status.value).toBe("ready");
  });
  scope.stop();
});

it("cancels an active resize when selectedIds is mutated in-place mid-drag", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const selectedIds = ref<string[]>(["Q1"]);
  const onUpdateBbox = vi.fn();
  const nodes = makeSampleNodes();
  const app = createApp({
    render() {
      return h(ExamSliceCanvas, {
        imageSrc: "data:,a",
        imageWidth: 1000,
        imageHeight: 1400,
        nodes,
        selectedIds: selectedIds.value,
        editable: true,
        "onUpdate:bbox": onUpdateBbox,
      });
    },
  });
  app.mount(host);
  await nextTick();

  const svg = host.querySelector("svg")!;
  vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    width: 500,
    height: 700,
  } as DOMRect);
  const handle = host.querySelector('[data-handle="Q1-0-se"]')!;
  handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, button: 0 }));
  await nextTick();

  // In-place array mutation deselecting Q1 mid-drag
  selectedIds.value.splice(0);
  await nextTick();

  svg.dispatchEvent(
    new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 300, clientY: 250 }),
  );
  await nextTick();
  expect(onUpdateBbox).not.toHaveBeenCalled();

  app.unmount();
  host.remove();
});
