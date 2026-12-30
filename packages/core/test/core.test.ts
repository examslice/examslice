import { describe, expect, it } from "vitest";
import {
  assignColumnsAndOrder,
  bboxIoa,
  bboxIou,
  groupBlocksDeterministic,
  unionBboxes,
  type AtomicBlock,
} from "../src/index.js";

describe("@examslice/core geometry", () => {
  it("computes IoU, IoA and union bboxes accurately", () => {
    const a = [0, 0, 100, 100] as const;
    const b = [50, 0, 150, 100] as const;
    expect(bboxIou(a, b)).toBeCloseTo(1 / 3, 5);
    expect(bboxIoa([20, 20, 40, 40], a)).toBeCloseTo(1, 5);
    expect(unionBboxes([a, b])).toEqual([0, 0, 150, 100]);
  });
});

describe("@examslice/core ordering & grouping", () => {
  it("orders a two-column exam left column first then right column", () => {
    const blocks: AtomicBlock[] = [
      { id: "B1", blockType: "text", bbox: [560, 100, 960, 180], text: "3. Right first", confidence: 0.99 },
      { id: "B2", blockType: "text", bbox: [40, 260, 440, 340], text: "2. Left second", confidence: 0.99 },
      { id: "B3", blockType: "text", bbox: [40, 100, 440, 180], text: "1. Left first", confidence: 0.99 },
      { id: "B4", blockType: "text", bbox: [560, 260, 960, 340], text: "4. Right second", confidence: 0.99 },
    ];

    const ordered = assignColumnsAndOrder(blocks, 1000);
    expect(ordered.map((b) => b.id)).toEqual(["B3", "B2", "B1", "B4"]);
  });

  it("groups options and sub-questions into their parent question", () => {
    const blocks: AtomicBlock[] = [
      { id: "H1", blockType: "header", bbox: [40, 10, 960, 40], text: "2026 模拟卷", confidence: 0.95 },
      { id: "S1", blockType: "title", bbox: [40, 60, 400, 90], text: "一、选择题", confidence: 0.98 },
      { id: "B1", blockType: "text", bbox: [40, 110, 460, 160], text: "1. 已知集合 A = {1, 2}", confidence: 0.98 },
      { id: "B2", blockType: "text", bbox: [40, 165, 460, 200], text: "A. 1   B. 2   C. 3   D. 4", confidence: 0.97 },
      { id: "B3", blockType: "text", bbox: [40, 220, 460, 270], text: "2. 解答下列问题", confidence: 0.98 },
      { id: "B4", blockType: "text", bbox: [40, 275, 460, 320], text: "(1) 求函数定义域", confidence: 0.97 },
      { id: "F1", blockType: "figure", bbox: [100, 330, 300, 460], text: "", confidence: 0.96 },
    ];

    const { nodes, ignoredBlockIds } = groupBlocksDeterministic(blocks);
    expect(ignoredBlockIds).toEqual(["H1"]);
    expect(nodes).toHaveLength(3);
    expect(nodes[0]?.nodeType).toBe("section");
    expect(nodes[1]?.blockIds).toEqual(["B1", "B2"]);
    expect(nodes[2]?.blockIds).toEqual(["B3", "B4", "F1"]);
    expect(nodes[2]?.figureBboxes).toHaveLength(1);
  });
});
