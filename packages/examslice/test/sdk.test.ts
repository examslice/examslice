import { describe, expect, it } from "vitest";
import { createExamSlicer } from "../src/index.js";

describe("examslice SDK entry", () => {
  it("creates a working ExamSliceRuntime via createExamSlicer()", async () => {
    const slicer = createExamSlicer({ mirror: "huggingface" });
    const res = await slicer.sliceBlocks({
      imageWidth: 800,
      imageHeight: 1200,
      blocks: [
        { id: "B1", blockType: "text", bbox: [40, 60, 760, 120], text: "1. First question", confidence: 0.99 },
      ],
    });
    expect(res.nodes).toHaveLength(1);
    expect(res.nodes[0]?.label).toBe("第1题");
  });
});
