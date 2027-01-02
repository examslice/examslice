// @vitest-environment happy-dom
import type { QuestionNode } from "examslice";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Link, MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "../src/components/ui/tooltip.js";
import { StudioProvider } from "../src/context/StudioContext.js";
import { downloadBlob } from "../src/cropUtils.js";
import {
  canMergeSelectedNodes,
  decodeImageFile,
  PlaygroundPage,
  translateBox,
} from "../src/pages/PlaygroundPage.js";

const worker = vi.hoisted(() => ({ init: vi.fn(), sliceImageData: vi.fn(), dispose: vi.fn() }));
vi.mock("../src/slicerWorkerClient.js", () => ({
  StudioWorkerClient: class {
    init = worker.init;
    sliceImageData = worker.sliceImageData;
    dispose = worker.dispose;
  },
}));
vi.mock("../src/cropUtils.js", () => ({
  formatBboxSize: () => "",
  buildCropPreviewDataUrl: () => null,
  downloadBlob: vi.fn(),
}));
vi.mock("../src/demoSamples.js", () => ({
  buildDemoSamplePage: () => ({
    docName: "sample.png",
    asset: {
      pageIndex: 0,
      label: "sample",
      previewUrl: "data:,",
      width: 100,
      height: 100,
      imageData: { width: 100, height: 100 },
    },
  }),
}));
let root: Root | undefined;
afterEach(async () => {
  await act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
async function mount() {
  vi.stubGlobal("localStorage", new Storage());
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <MemoryRouter initialEntries={["/en/playground"]}>
        <StudioProvider>
          <TooltipProvider>
            <Link to="/playground">ZH</Link>
            <Link to="/en/playground">EN</Link>
            <PlaygroundPage />
          </TooltipProvider>
        </StudioProvider>
      </MemoryRouter>,
    ),
  );
}
function button(text: string) {
  return [...document.querySelectorAll("button")].find((el) => el.textContent?.trim() === text)!;
}

it("keeps width and height at all page edges", () => {
  for (const dx of [-300, 300])
    for (const dy of [-300, 300]) {
      const [x, y, right, bottom] = translateBox([10, 20, 70, 55], dx, dy, 150, 200);
      expect([right - x, bottom - y]).toEqual([60, 35]);
      expect([x, y]).toEqual([dx < 0 ? 0 : 90, dy < 0 ? 0 : 165]);
    }
});
it("rejects mixed depths, mixed types, different parents and missing merge targets", () => {
  function node(
    id: string,
    nodeType: QuestionNode["nodeType"],
    children: QuestionNode[] = [],
  ): QuestionNode {
    return {
      id,
      nodeType,
      children,
      label: id,
      text: "",
      blockIds: [],
      sharedRefIds: [],
      bboxes: [],
      figureBboxes: [],
    };
  }
  const tree = [
    node("a", "question", [node("a1", "sub_question"), node("a2", "sub_question")]),
    node("b", "question", [node("b1", "sub_question")]),
    node("m", "section"),
  ];
  expect(canMergeSelectedNodes(tree, ["a", "b"])).toBe(true);
  expect(canMergeSelectedNodes(tree, ["a1", "a2"])).toBe(true);
  for (const ids of [
    ["a", "a1"],
    ["a1", "b"],
    ["a", "m"],
    ["a1", "b1"],
    ["a", "unknown"],
    ["a", "a"],
  ])
    expect(canMergeSelectedNodes(tree, ids)).toBe(false);
});
it("toggles selection without dragging, tracks a single pointer and releases on cancellation", async () => {
  await mount();
  await act(() => button("Add").click());
  const box = document.querySelector<HTMLElement>(".slice-box")!;
  const overlay = box.parentElement!;
  overlay.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
  overlay.setPointerCapture = vi.fn();
  overlay.releasePointerCapture = vi.fn();
  overlay.hasPointerCapture = () => true;
  function send(type: string, options: PointerEventInit = {}) {
    return act(() => {
      (type === "pointerdown" ? box : overlay).dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: "touch", ...options }),
      );
    });
  }
  const start = box.style.left;
  await send("pointerdown", { button: 2 });
  await send("pointerdown", { ctrlKey: true });
  expect(box.classList.contains("slice-box-selected")).toBe(true);
  await send("pointerdown", { ctrlKey: true });
  await send("pointermove", { clientX: 20 });
  expect(box.classList.contains("slice-box-selected")).toBe(false);
  expect(box.style.left).toBe(start);
  expect(overlay.setPointerCapture).not.toHaveBeenCalled();
  await send("pointerdown");
  await send("pointermove", { pointerId: 2, clientX: 20 });
  expect(box.style.left).toBe(start);
  await send("pointermove", { clientX: 20 });
  expect(box.style.left).not.toBe(start);
  const moved = box.style.left;
  await send("pointercancel");
  await send("pointermove", { clientX: 40 });
  expect(box.style.left).toBe(moved);
  expect(overlay.releasePointerCapture).toHaveBeenCalledWith(1);
  const row = document.querySelector<HTMLElement>('li [role="button"]')!;
  await act(() => {
    row.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
  });
  expect(row.getAttribute("aria-pressed")).toBe("false");
});

it("distinguishes an empty result from idle and error, exports warnings and reports observed backend", async () => {
  worker.init.mockResolvedValue("webgpu");
  worker.sliceImageData.mockResolvedValueOnce({
    nodes: [],
    backendUsed: "wasm",
    stageTimings: [],
    warnings: ["neural_grouper_fallback: unavailable"],
  });
  await mount();
  expect(document.body.textContent).toContain("Click Slice");
  await act(async () => button("Slice").click());
  expect(document.body.textContent).not.toContain("Click Slice");
  expect(document.body.textContent).toContain("No questions detected");
  expect(document.body.textContent).toContain("Used CPU (WASM)");
  expect(document.querySelector('[role="status"]')?.textContent).toContain(
    "Neural grouping failed",
  );
  await act(() => {
    [...document.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Export"))!
      .click();
  });
  const blob = vi.mocked(downloadBlob).mock.calls[0]![0];
  expect(JSON.parse(await blob.text())).toMatchObject({
    status: "sliced",
    warnings: ["neural_grouper_fallback: unavailable"],
  });
  worker.sliceImageData.mockRejectedValueOnce(new Error("worker failure"));
  await act(async () => button("Slice").click());
  expect(document.body.textContent).toContain("Processing failed");
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("worker failure");
});

it.each(["load", "error", "abort", "late-abort"])(
  "handles decode %s with exactly one URL release",
  async (outcome) => {
    class FakeImage extends EventTarget {
      naturalWidth = 2;
      naturalHeight = 1;
      src = "";
    }
    let img: FakeImage;
    vi.stubGlobal(
      "Image",
      class extends FakeImage {
        constructor() {
          super();
          img = this;
        }
      },
    );
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL: () => "blob:test", revokeObjectURL });
    const ctx = { fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn(), getImageData: vi.fn() };
    const canvas = { width: 0, height: 0, getContext: () => ctx, toDataURL: vi.fn() };
    const allocate = vi
      .spyOn(document, "createElement")
      .mockReturnValue(canvas as unknown as HTMLCanvasElement);
    const controller = new AbortController();
    const result = decodeImageFile(new File([], "a.png"), controller.signal);
    if (outcome === "abort") controller.abort();
    img!.dispatchEvent(new Event(outcome === "error" ? "error" : "load"));
    if (outcome === "late-abort") controller.abort();
    if (outcome === "load") {
      await result;
      expect(ctx.fillStyle).toBe("#ffffff");
      expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 2, 1);
      expect(ctx.fillRect).toHaveBeenCalledBefore(ctx.drawImage);
      expect([canvas.width, canvas.height]).toEqual([0, 0]);
    } else {
      await expect(result).rejects.toThrow();
      if (outcome === "abort") expect(img!.src).toBe("");
      expect(allocate).not.toHaveBeenCalled();
      expect(ctx.drawImage).not.toHaveBeenCalled();
    }
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:test");
  },
);

it("takes the latest mirror at decode completion and freezes it until the job finishes", async () => {
  vi.stubEnv("DEV", false);
  let release!: (backend: string) => void;
  worker.init.mockReturnValueOnce(
    new Promise<string>((resolve) => {
      release = resolve;
    }),
  );
  worker.sliceImageData.mockResolvedValue({
    nodes: [],
    backendUsed: "wasm",
    stageTimings: [],
    warnings: [],
  });
  await mount();
  let image!: EventTarget;
  vi.stubGlobal(
    "Image",
    class extends EventTarget {
      naturalWidth = 10;
      naturalHeight = 10;
      constructor() {
        super();
        image = this;
      }
    },
  );
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:image");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillRect() {},
    drawImage() {},
    getImageData: () => ({ width: 10, height: 10 }),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:,");
  const input = document.querySelector("input[type=file]")!;
  Object.defineProperty(input, "files", {
    value: [new File([], "new.png", { type: "image/png" })],
  });
  await act(() => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(() => document.querySelector<HTMLAnchorElement>('a[href="/playground"]')!.click());
  await act(async () => {
    image.dispatchEvent(new Event("load"));
  });
  expect(worker.init.mock.calls[0]?.[0]).toMatchObject({ mirror: "modelscope" });
  await act(() => document.querySelector<HTMLAnchorElement>('a[href="/en/playground"]')!.click());
  await act(async () => {
    release("wasm");
  });
  await act(async () => button("Slice").click());
  expect(worker.init.mock.calls[1]?.[0]).toMatchObject({ mirror: "huggingface" });
});
