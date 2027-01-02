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
import { act, StrictMode, Suspense, startTransition, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  type UseExamSlicerReturn,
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
    stageTimings: [{ stage: "layout", durationMs: 42 }],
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
      opts?.onProgress?.({ stage: "layout", message: "Detecting layout", progress: 0.4 });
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

describe("@examslice/react", () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
  });

  it("initializes, slices RGBA input, updates reactive tree edits, and disposes on unmount", async () => {
    const { runtime, disposeSpy, initSpy } = createMockRuntime();
    let latest!: UseExamSlicerReturn;

    const runtimeFactory = () => runtime;
    function Harness() {
      const api = useExamSlicer({ runtimeFactory });
      useEffect(() => {
        latest = api;
      });
      return <div data-status={api.status}>{api.nodes.length}</div>;
    }

    root = createRoot(container);
    await act(async () => {
      root?.render(<Harness />);
    });

    expect(latest.status).toBe("idle");

    await act(async () => {
      const backend = await latest.init();
      expect(backend).toBe("webgpu");
    });
    expect(initSpy).toHaveBeenCalledTimes(1);
    expect(latest.status).toBe("ready");
    expect(latest.backend).toBe("webgpu");
    expect(latest.capability?.webgpuSupported).toBe(true);

    await act(async () => {
      const res = await latest.slice(makeRgba());
      expect(res.nodes).toHaveLength(1);
    });
    expect(latest.result?.imageWidth).toBe(1000);
    expect(latest.nodes[0]?.children).toHaveLength(2);

    // Edit bbox, add manual node, merge Q1 + Q2, then delete manual node
    await act(async () => {
      latest.updateNodeBox("Q1", [50, 120, 490, 350], 0);
    });
    expect(latest.nodes[0]?.children[0]?.bboxes[0]).toEqual([50, 120, 490, 350]);

    await act(async () => {
      latest.mergeNodes(["Q1", "Q2"]);
    });
    expect(latest.nodes[0]?.children).toHaveLength(1);

    await act(async () => {
      latest.addManualNode([100, 600, 400, 800]);
    });
    expect(latest.nodes).toHaveLength(2);
    const manualId = latest.nodes[1]!.id;

    await act(async () => {
      latest.deleteNode(manualId);
    });
    expect(latest.nodes).toHaveLength(1);

    await act(async () => {
      root?.unmount();
      root = null;
    });
    expect(disposeSpy).toHaveBeenCalledTimes(1);
  });

  it("handles React StrictMode double-mount cleanly and discards stale overlapping slices", async () => {
    const createdRuntimes: Array<{ disposeSpy: ReturnType<typeof vi.fn> }> = [];
    let resolveFirst!: (res: PageSliceResult) => void;
    let callCount = 0;

    const factory = () => {
      const mock = createMockRuntime({
        sliceImage: vi.fn(async () => {
          callCount += 1;
          if (callCount === 1) {
            return new Promise<PageSliceResult>((resolve) => {
              resolveFirst = resolve;
            });
          }
          return makeFakeResult([
            {
              id: "Q_FRESH",
              nodeType: "question",
              label: "Fresh",
              blockIds: [],
              sharedRefIds: [],
              bboxes: [[10, 10, 200, 200]],
              figureBboxes: [],
              text: "fresh",
              children: [],
            },
          ]);
        }),
      });
      createdRuntimes.push({ disposeSpy: mock.disposeSpy });
      return mock.runtime;
    };

    let latest!: UseExamSlicerReturn;
    function Harness() {
      const api = useExamSlicer({ runtimeFactory: factory });
      useEffect(() => {
        latest = api;
      });
      return null;
    }

    root = createRoot(container);
    await act(async () => {
      root?.render(
        <StrictMode>
          <Harness />
        </StrictMode>,
      );
    });

    // Launch slow call #1, let it enter runtime.sliceImage, then supersede with fast call #2
    let firstPromise!: Promise<unknown>;
    await act(async () => {
      firstPromise = latest.slice(makeRgba()).catch((reason: unknown) => reason);
      await Promise.resolve();
      await latest.slice(makeRgba());
    });

    expect(latest.nodes[0]?.id).toBe("Q_FRESH");

    // Resolve stale call #1 late — must NOT overwrite Q_FRESH
    await act(async () => {
      resolveFirst(makeFakeResult());
      expect(await firstPromise).toMatchObject({ name: "AbortError" });
    });
    expect(latest.nodes[0]?.id).toBe("Q_FRESH");
    expect(createdRuntimes.length).toBeGreaterThanOrEqual(1);
  });

  it("renders ExamSliceCanvas boxes, figures, selection, and editable corner handles", async () => {
    const onSelect = vi.fn();
    const onUpdateBbox = vi.fn();
    const nodes = makeSampleNodes();

    root = createRoot(container);
    await act(async () => {
      root?.render(
        <ExamSliceCanvas
          imageSrc="data:image/png;base64,iVBORw0KGgo="
          imageWidth={1000}
          imageHeight={1400}
          nodes={nodes}
          selectedIds={["Q1"]}
          editable
          onSelect={onSelect}
          onUpdateBbox={onUpdateBbox}
        />,
      );
    });

    // Section + Q1 (1 box) + Q2 (2 boxes) + 1 figure box
    expect(container.querySelectorAll("[data-node-id]").length).toBe(3);
    expect(container.querySelectorAll("[data-figure-box]").length).toBe(1);
    // Q1 is selected and editable -> 4 corner handles
    expect(container.querySelectorAll('[data-handle^="Q1-0-"]').length).toBe(4);

    // Click Q2 first rect with shiftKey -> multi select
    const q2Rect = container.querySelector('[data-node-id="Q2"] rect');
    expect(q2Rect).not.toBeNull();
    await act(async () => {
      q2Rect?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: true }),
      );
    });
    expect(onSelect).toHaveBeenCalledWith("Q2", { multi: true });

    // Simulate resizing Q1 se corner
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
    await act(async () => {
      seHandle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
    });
    await act(async () => {
      svg.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          pointerId: 1,
          clientX: 300,
          clientY: 250,
        }),
      );
    });
    await act(async () => {
      svg.dispatchEvent(
        new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 300, clientY: 250 }),
      );
    });
    const expectedBbox: BBox = [40, 110, 600, 500];
    expect(onUpdateBbox).toHaveBeenCalledWith("Q1", expectedBbox, 0);
  });

  it("supports drawMode manual box creation and cancel/reset/error flows", async () => {
    const onAddManualBox = vi.fn();
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <ExamSliceCanvas
          imageSrc="data:image/png;base64,iVBORw0KGgo="
          imageWidth={1000}
          imageHeight={1000}
          nodes={[]}
          editable
          drawMode
          onAddManualBox={onAddManualBox}
        />,
      );
    });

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

    await act(async () => {
      svg.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          pointerId: 2,
          clientX: 50,
          clientY: 60,
        }),
      );
    });
    await act(async () => {
      svg.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          pointerId: 2,
          clientX: 200,
          clientY: 210,
        }),
      );
    });
    await act(async () => {
      svg.dispatchEvent(
        new PointerEvent("pointerup", { bubbles: true, pointerId: 2, clientX: 200, clientY: 210 }),
      );
    });
    expect(onAddManualBox).toHaveBeenCalledWith([100, 120, 400, 420]);

    // Test error + reset in useExamSlicer
    const { runtime } = createMockRuntime({
      sliceImage: vi.fn(async () => {
        throw new Error("boom");
      }),
    });
    let latest!: UseExamSlicerReturn;
    const runtimeFactory = () => runtime;
    function ErrorHarness() {
      const api = useExamSlicer({ runtimeFactory });
      useEffect(() => {
        latest = api;
      });
      return null;
    }
    await act(async () => {
      root?.render(<ErrorHarness />);
    });
    await act(async () => {
      await expect(latest.slice(makeRgba())).rejects.toThrow("boom");
    });
    expect(latest.status).toBe("error");
    expect(latest.error?.message).toBe("boom");

    await act(async () => {
      latest.reset();
    });
    expect(latest.status).toBe("idle");
    expect(latest.error).toBeNull();
  });

  it("rejects already-broken HTMLImageElement immediately and aborts pending image loads on cancel (#11)", async () => {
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
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.createElement("div"));
  let latest!: UseExamSlicerReturn;
  function App({ options }: { options?: WebGpuRuntimeConfig }) {
    const api = useExamSlicer({ runtimeFactory, config: options });
    useEffect(() => {
      latest = api;
    });
    return null;
  }
  const configure = async (options?: WebGpuRuntimeConfig) => {
    await act(async () => root.render(<App options={options} />));
  };
  await configure(config);
  return {
    api: latest,
    snapshot: () => latest,
    configure,
    update: async (change) => {
      await act(async () => {
        await change();
      });
    },
    close: async () => {
      await act(async () => root.unmount());
    },
  };
}, true);

interactions(async (props, onSelect, onUpdateBbox, onAddManualBox) => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const flush = async (fn: () => void) => {
    await act(async () => {
      fn();
    });
  };
  const render = async (changes: Partial<typeof props>) => {
    Object.assign(props, changes);
    await flush(() =>
      root.render(
        <ExamSliceCanvas
          {...props}
          onSelect={onSelect}
          onUpdateBbox={onUpdateBbox}
          onAddManualBox={onAddManualBox}
        />,
      ),
    );
  };
  await render({});
  return {
    svg: host.querySelector("svg")!,
    render,
    flush,
    close: async () => {
      await flush(() => root.unmount());
      host.remove();
    },
  };
});

it("keeps a suspended Pro render invisible to the committed local handler", async () => {
  const transport = vi.fn();
  const suspended = vi.fn();
  const gate = new Promise<never>(() => {});
  const factory = vi.fn((cfg: WebGpuRuntimeConfig) =>
    runtime({
      sliceImage: async () => {
        if (cfg.mode === "pro" || cfg.vlm) transport();
        return result();
      },
    }),
  );
  const root = createRoot(document.createElement("div"));
  let api!: UseExamSlicerReturn;
  function App({ cloud = false }: { cloud?: boolean }) {
    const current = useExamSlicer({
      runtimeFactory: factory,
      config: cloud
        ? {
            mode: "pro",
            pro: { apiKey: "dummy" },
            vlm: { baseUrl: "https://mock.invalid", model: "model" },
          }
        : { mode: "local" },
    });
    useEffect(() => {
      api = current;
    });
    if (cloud) {
      suspended();
      throw gate;
    }
    return null;
  }
  const render = (cloud = false) =>
    root.render(
      <Suspense fallback={null}>
        <App cloud={cloud} />
      </Suspense>,
    );
  await act(async () => render());
  await act(async () => {
    startTransition(() => render(true));
  });
  expect(suspended).toHaveBeenCalled();
  await act(async () => {
    await api.slice(pixels, { imageDataUrl: "data:image/png;base64,AAAA" });
  });
  expect(factory.mock.calls[0]?.[0].mode).toBe("local");
  expect(transport).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});

it("keeps StrictMode runtime alive when disabling autoInit and retires it exactly once", async () => {
  const factory = vi.fn(() => runtime());
  let api!: UseExamSlicerReturn;
  function App({ enabled }: { enabled: boolean }) {
    const value = useExamSlicer({
      runtimeFactory: factory,
      config: { mode: "local" },
      autoInit: enabled,
    });
    useEffect(() => {
      api = value;
    });
    return null;
  }
  const root = createRoot(document.createElement("div"));
  const render = (enabled: boolean) =>
    root.render(
      <StrictMode>
        <App enabled={enabled} />
      </StrictMode>,
    );
  await act(async () => render(true));
  const live = factory.mock.results.at(-1)!.value;
  expect(api.status).toBe("ready");
  await act(async () => render(false));
  expect(live.dispose).not.toHaveBeenCalled();
  expect(api.backend).toBe("wasm");
  await act(async () => root.unmount());
  for (const mock of factory.mock.results) expect(mock.value.dispose).toHaveBeenCalledTimes(1);
});

it("does not abort a child mount-time slice() when parent has autoInit: true", async () => {
  const rt = runtime();
  const factory = vi.fn(() => rt);
  let childResult: PageSliceResult | null = null;
  let childError: unknown = null;

  function Child({ slice }: { slice: UseExamSlicerReturn["slice"] }) {
    useEffect(() => {
      slice(pixels).then(
        (res) => {
          childResult = res;
        },
        (err) => {
          childError = err;
        },
      );
    }, [slice]);
    return null;
  }

  function Parent() {
    const api = useExamSlicer({ runtimeFactory: factory, autoInit: true });
    return <Child slice={api.slice} />;
  }

  const root = createRoot(document.createElement("div"));
  await act(async () => {
    root.render(<Parent />);
  });
  expect(childError).toBeNull();
  expect(childResult).not.toBeNull();
  expect(factory).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
});

it("renders ExamSliceCanvas cleanly with NaN/zero dimensions and SSR", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const html = renderToStaticMarkup(
      <ExamSliceCanvas imageSrc="data:,a" imageWidth={Number.NaN} imageHeight={0} nodes={[]} />,
    );
    expect(html).toContain('viewBox="0 0 1 1"');
    expect(html).not.toContain("NaN");
    expect(errorSpy).not.toHaveBeenCalled();
  } finally {
    errorSpy.mockRestore();
  }
});
