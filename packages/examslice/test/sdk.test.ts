import { describe, expect, it, vi } from "vitest";
import {
  type BlockSliceRunOptions,
  canMergeNodes,
  createExamSlicer,
  type ImageSliceRunOptions,
  mergeNodes,
} from "../src/index.js";

describe("examslice SDK entry", () => {
  it("creates a working ExamSliceRuntime via createExamSlicer()", async () => {
    const slicer = createExamSlicer({ mirror: "huggingface" });
    const res = await slicer.sliceBlocks({
      imageWidth: 800,
      imageHeight: 1200,
      blocks: [
        {
          id: "B1",
          blockType: "text",
          bbox: [40, 60, 760, 120],
          text: "1. First question",
          confidence: 0.99,
        },
      ],
    });
    expect(res.nodes).toHaveLength(1);
    expect(res.nodes[0]?.label).toBe("第1题");
  });
});

it("leaves the browser Window message handler intact when importing the worker entry", async () => {
  const existing = vi.fn();
  vi.stubGlobal("document", {});
  vi.stubGlobal("postMessage", vi.fn());
  vi.stubGlobal("onmessage", existing);
  try {
    await import("../src/worker.js");
    expect(globalThis.onmessage).toBe(existing);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("validates and clips precomputed blocks at the SDK boundary", async () => {
  const sdk = createExamSlicer({ preferredBackend: "wasm" });
  const block = {
    id: "B1",
    blockType: "text" as const,
    bbox: [10, 10, 40, 40] as const,
    text: "1. Stem",
    confidence: 0.9,
  };
  const input = { imageWidth: 20, imageHeight: 20, blocks: [block] };
  const result = await sdk.sliceBlocks(input);
  expect(result.nodes[0]?.bboxes[0]).toEqual([10, 10, 20, 20]);
  expect(result.atomicBlocks[0]?.bbox).toEqual([10, 10, 20, 20]);
  expect(block.bbox[2]).toBe(40);
  await expect(sdk.sliceBlocks({ ...input, imageWidth: 0 })).rejects.toThrow();
  await expect(sdk.sliceBlocks({ ...input, imageHeight: 1.5 })).rejects.toThrow();
  await expect(sdk.sliceBlocks({ ...input, blocks: [block, block] })).rejects.toThrow();
  await expect(
    sdk.sliceBlocks({ ...input, blocks: [{ ...block, confidence: NaN }] }),
  ).rejects.toThrow();
  await expect(
    sdk.sliceBlocks({ ...input, blocks: [{ ...block, bbox: [30, 0, 40, 5] }] }),
  ).rejects.toThrow();
});

it("exports merge validation and abortable run options from the SDK", async () => {
  const runtime = createExamSlicer({ preferredBackend: "wasm" });
  const signal = AbortSignal.abort();
  const imageOptions: ImageSliceRunOptions = { signal };
  const blockOptions: BlockSliceRunOptions = { signal };
  const page = { imageWidth: 1, imageHeight: 1, blocks: [] };
  await expect(runtime.sliceBlocks(page, blockOptions)).rejects.toBe(signal.reason);
  await expect(
    runtime.sliceImage({ width: 1, height: 1, data: new Uint8ClampedArray(4) }, imageOptions),
  ).rejects.toBe(signal.reason);
  expect(canMergeNodes([], []).ok).toBe(false);
  expect(mergeNodes([], [])).toEqual([]);
  const result = await runtime.sliceBlocks(page, { enableDeskew: true });
  expect(result.warnings).toEqual([expect.stringMatching(/enableDeskew.*Pro/)]);
});
