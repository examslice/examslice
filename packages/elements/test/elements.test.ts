import type {
  BBox,
  ExecutionBackend,
  PageSliceResult,
  QuestionNode,
  RgbaImage,
  SliceProgressEvent,
  WebGpuCapability,
} from "examslice";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  decodeImageToRgba,
  defineExamSliceElements,
  type ExamSliceAddBoxDetail,
  type ExamSliceCanvasElement,
  ExamSliceController,
  type ExamSliceRuntimeLike,
  type ExamSliceSelectDetail,
  type ExamSliceUpdateBboxDetail,
} from "../src/index.js";
import { decoder, interactions, lifecycle, sample } from "./contracts.js";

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
          text: "1. 已知...",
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
    stageTimings: [{ stage: "layout", durationMs: 30 }],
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
} {
  const disposeSpy = vi.fn(async () => {});
  const initSpy = vi.fn(
    async (opts?: { onProgress?: (ev: SliceProgressEvent) => void }): Promise<ExecutionBackend> => {
      opts?.onProgress?.({ stage: "load_models", message: "Loading...", progress: 0.5 });
      return "webgpu";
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
    sliceImage: vi.fn(async () => makeFakeResult()),
    sliceBlocks: vi.fn(async () => makeFakeResult()),
    dispose: disposeSpy,
    ...overrides,
  };
  return { runtime, disposeSpy, initSpy };
}

describe("@examslice/elements", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    defineExamSliceElements();
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
  });

  it("manages runtime lifecycle, tree edits, staleness protection, and disposal in ExamSliceController", async () => {
    const { runtime, disposeSpy, initSpy } = createMockRuntime();
    const controller = new ExamSliceController({ runtimeFactory: () => runtime });
    const changes = vi.fn();
    const unsubscribe = controller.subscribe(changes);

    const backend = await controller.init();
    expect(backend).toBe("webgpu");
    expect(initSpy).toHaveBeenCalledTimes(1);
    expect(controller.status).toBe("ready");

    await controller.slice(makeRgba());
    expect(controller.nodes[0]?.children).toHaveLength(2);

    controller.updateNodeBox("Q1", [50, 120, 490, 350], 0);
    expect(controller.nodes[0]?.children[0]?.bboxes[0]).toEqual([50, 120, 490, 350]);

    controller.mergeNodes(["Q1", "Q2"]);
    expect(controller.nodes[0]?.children).toHaveLength(1);

    controller.addManualNode([100, 600, 400, 800]);
    expect(controller.nodes).toHaveLength(2);
    const manualId = controller.nodes[1]!.id;
    controller.deleteNode(manualId);
    expect(controller.nodes).toHaveLength(1);

    unsubscribe();
    await controller.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(controller.status).toBe("idle");
    expect(changes).toHaveBeenCalled();
  });

  it("discards stale overlapping slice calls in ExamSliceController", async () => {
    let resolveFirst!: (res: PageSliceResult) => void;
    let calls = 0;
    const { runtime } = createMockRuntime({
      sliceImage: vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          return new Promise<PageSliceResult>((resolve) => {
            resolveFirst = resolve;
          });
        }
        return makeFakeResult([
          {
            id: "Q_LATEST",
            nodeType: "question",
            label: "Latest",
            blockIds: [],
            sharedRefIds: [],
            bboxes: [[10, 10, 150, 150]],
            figureBboxes: [],
            text: "latest",
            children: [],
          },
        ]);
      }),
    });

    const controller = new ExamSliceController({ runtimeFactory: () => runtime });
    const first = controller.slice(makeRgba()).catch((reason: unknown) => reason);
    await Promise.resolve();
    await controller.slice(makeRgba());
    expect(controller.nodes[0]?.id).toBe("Q_LATEST");

    resolveFirst(makeFakeResult());
    expect(await first).toMatchObject({ name: "AbortError" });
    expect(controller.nodes[0]?.id).toBe("Q_LATEST");
  });

  it("renders <exam-slice-canvas> Shadow DOM boxes, selection, corner resize, and draw-mode events", () => {
    const el = document.createElement("exam-slice-canvas") as ExamSliceCanvasElement;
    el.imageSrc = "data:image/png;base64,iVBORw0KGgo=";
    el.imageWidth = 1000;
    el.imageHeight = 1400;
    el.nodes = makeSampleNodes();
    el.selectedIds = ["Q1"];
    el.editable = true;
    host.appendChild(el);

    const shadow = el.shadowRoot!;
    expect(shadow.querySelectorAll("[data-node-id]").length).toBe(3);
    expect(shadow.querySelectorAll("[data-figure-box]").length).toBe(1);
    expect(shadow.querySelectorAll('[data-handle^="Q1-0-"]').length).toBe(4);

    const selectEvents: ExamSliceSelectDetail[] = [];
    const resizeEvents: ExamSliceUpdateBboxDetail[] = [];
    const addEvents: ExamSliceAddBoxDetail[] = [];
    el.addEventListener("examslice-select", (ev) => {
      selectEvents.push((ev as CustomEvent<ExamSliceSelectDetail>).detail);
    });
    el.addEventListener("examslice-update-bbox", (ev) => {
      resizeEvents.push((ev as CustomEvent<ExamSliceUpdateBboxDetail>).detail);
    });
    el.addEventListener("examslice-add-box", (ev) => {
      addEvents.push((ev as CustomEvent<ExamSliceAddBoxDetail>).detail);
    });

    // Click Q2 with shiftKey
    const q2Rect = shadow.querySelector('[data-node-id="Q2"] rect')!;
    q2Rect.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: true }),
    );
    expect(selectEvents).toEqual([{ nodeId: "Q2", multi: true }]);

    // Resize Q1 se corner
    const svg = shadow.querySelector("svg")!;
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
    const seHandle = shadow.querySelector('[data-handle="Q1-0-se"]')!;
    seHandle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
    svg.dispatchEvent(
      new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 300, clientY: 250 }),
    );
    svg.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 300, clientY: 250 }),
    );
    const expectedBbox: BBox = [40, 110, 600, 500];
    expect(resizeEvents).toEqual([{ nodeId: "Q1", bbox: expectedBbox, boxIndex: 0 }]);

    // Draw manual box in drawMode
    el.drawMode = true;
    svg.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        pointerId: 2,
        clientX: 50,
        clientY: 70,
      }),
    );
    svg.dispatchEvent(
      new PointerEvent("pointermove", { bubbles: true, pointerId: 2, clientX: 200, clientY: 210 }),
    );
    svg.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, pointerId: 2, clientX: 200, clientY: 210 }),
    );
    expect(addEvents).toEqual([{ bbox: [100, 140, 400, 420] }]);
  });

  it("rejects already-broken HTMLImageElement immediately and aborts pending loads on cancel (#11)", async () => {
    const broken = document.createElement("img");
    Object.defineProperty(broken, "complete", { value: true, configurable: true });
    Object.defineProperty(broken, "naturalWidth", { value: 0, configurable: true });
    Object.defineProperty(broken, "naturalHeight", { value: 0, configurable: true });

    await expect(decodeImageToRgba(broken)).rejects.toThrow("Failed to load HTMLImageElement");

    const { runtime } = createMockRuntime();
    const controller = new ExamSliceController({ runtimeFactory: () => runtime });
    const pending = document.createElement("img");
    Object.defineProperty(pending, "complete", { value: false, configurable: true });
    Object.defineProperty(pending, "naturalWidth", { value: 0, configurable: true });
    Object.defineProperty(pending, "naturalHeight", { value: 0, configurable: true });

    const slicePromise = controller.slice(pending);
    controller.cancel();
    await expect(slicePromise).rejects.toMatchObject({ name: "AbortError" });
    expect(controller.status).toBe("idle");
  });
});

decoder(decodeImageToRgba);

lifecycle(async (runtimeFactory, config) => {
  const api = new ExamSliceController({ runtimeFactory, config });
  return {
    api,
    snapshot: () => api.getSnapshot(),
    configure: async (config) => api.updateConfig(config),
    update: async (change) => {
      await change();
    },
    close: api.dispose,
  };
}, false);

interactions(async (props, select, resize, add) => {
  defineExamSliceElements();
  const el = document.createElement("exam-slice-canvas") as ExamSliceCanvasElement;
  document.body.append(el);
  Object.assign(el, props);
  el.addEventListener("examslice-select", (event) => {
    const { nodeId, multi } = (event as CustomEvent<ExamSliceSelectDetail>).detail;
    select(nodeId, { multi });
  });
  el.addEventListener("examslice-update-bbox", (event) => {
    const { nodeId, bbox, boxIndex } = (event as CustomEvent<ExamSliceUpdateBboxDetail>).detail;
    resize(nodeId, bbox, boxIndex);
  });
  el.addEventListener("examslice-add-box", (event) =>
    add((event as CustomEvent<ExamSliceAddBoxDetail>).detail.bbox),
  );
  return {
    svg: el.shadowRoot!.querySelector("svg")!,
    render: async (changes) => {
      Object.assign(el, changes);
    },
    flush: async (fn) => fn(),
    close: async () => el.remove(),
  };
});

it("replays own properties, reflects scalars, retains press targets and cancels on disconnect", () => {
  defineExamSliceElements();
  defineExamSliceElements("my-exam");
  defineExamSliceElements("my-exam");
  const el = document.createElement("my-exam") as ExamSliceCanvasElement;
  // Simulate an undefined element's properties before its first connectedCallback.
  Object.defineProperties(el, {
    nodes: { value: [sample()], configurable: true },
    editable: { value: true, configurable: true },
    imageWidth: { value: 100, configurable: true },
  });
  document.body.append(el);
  expect(el.hasAttribute("editable")).toBe(true);
  expect(el.getAttribute("image-width")).toBe("100");
  el.imageHeight = 100;
  el.editable = false;
  expect(el.hasAttribute("editable")).toBe(false);
  el.setAttribute("editable", "");
  expect(el.editable).toBe(true);
  el.showFigures = false;
  el.showLabels = false;
  expect(el.getAttribute("show-labels")).toBe("false");
  expect(el.getAttribute("show-figures")).toBe("false");
  el.alt = "exam";
  el.src = "data:,test";
  expect(el.getAttribute("alt")).toBe("exam");
  expect(el.getAttribute("src")).toBe("data:,test");
  const shadow = el.shadowRoot!;
  const rect = shadow.querySelector("[data-node-id] rect")!;
  const click = vi.fn();
  el.addEventListener("examslice-select", click);
  el.addEventListener("examslice-hover", (ev) => {
    el.hoveredId = (ev as CustomEvent).detail.nodeId;
  });
  rect.dispatchEvent(new PointerEvent("pointerenter"));
  expect(el.hoveredId).toBe("A");
  el.selectedIds = ["A"];
  expect(shadow.querySelector("[data-node-id] rect")).toBe(rect);
  rect.dispatchEvent(new MouseEvent("click"));
  rect.dispatchEvent(new PointerEvent("pointerleave"));
  expect(click).toHaveBeenCalledTimes(1);
  expect(el.hoveredId).toBeNull();
  el.drawMode = true;
  expect(el.hasAttribute("draw-mode")).toBe(true);
  const svg = shadow.querySelector("svg")!;
  vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    width: 100,
    height: 100,
  } as DOMRect);
  svg.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 2, button: 0 }));
  expect(shadow.querySelector("[data-draw-preview]")).toBeTruthy();
  el.remove();
  document.body.append(el);
  expect(shadow.querySelector("[data-draw-preview]")).toBeNull();
  el.remove();
});

it("does not leak Shadow DOM nodes on duplicate node IDs", () => {
  defineExamSliceElements();
  const el = document.createElement("exam-slice-canvas") as ExamSliceCanvasElement;
  document.body.append(el);
  el.imageWidth = 100;
  el.imageHeight = 100;
  el.nodes = [sample("DUP"), sample("DUP")];
  el.selectedIds = ["DUP"];
  el.editable = true;

  const shadow = el.shadowRoot!;
  expect(shadow.querySelectorAll('[data-node-id="DUP"]').length).toBe(2);

  for (let i = 0; i < 5; i++) {
    el.hoveredId = i % 2 === 0 ? "DUP" : null;
  }
  expect(shadow.querySelectorAll('[data-node-id="DUP"]').length).toBe(2);

  el.nodes = [];
  expect(shadow.querySelectorAll("[data-node-id]").length).toBe(0);
  expect(shadow.querySelectorAll("[data-handle]").length).toBe(0);
  el.remove();
});

it("preserves pre-upgrade src vs imageSrc precedence and does not clobber post-upgrade setAttribute", () => {
  const tag1 = "exam-slice-pre-order-test";
  defineExamSliceElements(tag1);

  // Case 1: src set first, then imageSrc -> imageSrc wins
  const pre1 = document.createElement(tag1) as ExamSliceCanvasElement;
  Object.defineProperty(pre1, "src", { value: "data:,img1", configurable: true, enumerable: true });
  Object.defineProperty(pre1, "imageSrc", {
    value: "data:,img2",
    configurable: true,
    enumerable: true,
  });
  document.body.append(pre1);
  expect(pre1.imageSrc).toBe("data:,img2");
  expect(pre1.src).toBe("data:,img2");
  expect(pre1.shadowRoot!.querySelector("img")?.getAttribute("src")).toBe("data:,img2");
  pre1.remove();

  // Case 2: imageSrc set first, then src -> src wins
  const pre1b = document.createElement(tag1) as ExamSliceCanvasElement;
  Object.defineProperty(pre1b, "imageSrc", {
    value: "data:,img2",
    configurable: true,
    enumerable: true,
  });
  Object.defineProperty(pre1b, "src", {
    value: "data:,img1",
    configurable: true,
    enumerable: true,
  });
  document.body.append(pre1b);
  expect(pre1b.imageSrc).toBe("data:,img1");
  expect(pre1b.src).toBe("data:,img1");
  expect(pre1b.shadowRoot!.querySelector("img")?.getAttribute("src")).toBe("data:,img1");
  pre1b.remove();

  // Case 3: post-upgrade setAttribute before connectedCallback is not clobbered by stale own prop
  const pre2 = document.createElement(tag1) as ExamSliceCanvasElement;
  Object.defineProperty(pre2, "imageWidth", {
    value: 500,
    configurable: true,
    enumerable: true,
  });
  pre2.setAttribute("image-width", "1200");
  document.body.append(pre2);
  expect(pre2.imageWidth).toBe(1200);
  expect(pre2.getAttribute("image-width")).toBe("1200");
  pre2.remove();
});

it("sanitizes imageWidth/imageHeight and clears attributes on undefined imageSrc/src/alt", () => {
  defineExamSliceElements();
  const el = document.createElement("exam-slice-canvas") as ExamSliceCanvasElement;
  document.body.append(el);
  const shadow = el.shadowRoot!;
  const svg = shadow.querySelector("svg")!;
  const img = shadow.querySelector("img")!;

  for (const bad of [0, -50, Number.NaN, Number.POSITIVE_INFINITY]) {
    el.imageWidth = bad;
    el.imageHeight = bad;
    expect(el.imageWidth).toBe(1);
    expect(el.imageHeight).toBe(1);
    expect(el.getAttribute("image-width")).toBe("1");
    expect(el.getAttribute("image-height")).toBe("1");
    expect(svg.getAttribute("viewBox")).toBe("0 0 1 1");
  }

  el.setAttribute("image-width", "Infinity");
  el.setAttribute("image-height", "-20");
  expect(el.imageWidth).toBe(1);
  expect(el.imageHeight).toBe(1);
  expect(el.getAttribute("image-width")).toBe("1");
  expect(el.getAttribute("image-height")).toBe("1");
  expect(svg.getAttribute("viewBox")).toBe("0 0 1 1");

  el.imageSrc = "data:,initial";
  expect(img.getAttribute("src")).toBe("data:,initial");

  el.imageSrc = undefined as unknown as string;
  expect(el.imageSrc).toBe("");
  expect(el.hasAttribute("image-src")).toBe(false);
  expect(el.hasAttribute("src")).toBe(false);
  expect(img.hasAttribute("src")).toBe(false);

  el.src = "data:,again";
  expect(img.getAttribute("src")).toBe("data:,again");
  el.src = undefined as unknown as string;
  expect(el.src).toBe("");
  expect(el.hasAttribute("src")).toBe(false);
  expect(el.hasAttribute("image-src")).toBe(false);
  expect(img.hasAttribute("src")).toBe(false);

  el.alt = undefined as unknown as string;
  expect(el.alt).toBe("Exam page");
  expect(el.hasAttribute("alt")).toBe(false);
  el.remove();
});

it("does not emit change event on no-op deleteNode/deleteNodes in ExamSliceController", () => {
  const { runtime } = createMockRuntime();
  const controller = new ExamSliceController({ runtimeFactory: () => runtime });
  const listener = vi.fn();
  controller.addEventListener("change", listener);

  expect(controller.deleteNode("MISSING")).toBe(false);
  expect(controller.deleteNodes([])).toBe(false);
  expect(controller.deleteNodes(["MISSING"])).toBe(false);
  expect(listener).not.toHaveBeenCalled();
});
