import { describe, expect, it } from "vitest";
import {
  addManualQuestionNode,
  assignColumnsAndOrder,
  attachOcrAndSplitMergedBlocks,
  bboxIoa,
  bboxIou,
  deleteQuestionNode,
  groupBlocksDeterministic,
  mergeQuestionNodes,
  unionBboxes,
  updateNodeBbox,
  type AtomicBlock,
  type OcrLine,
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

describe("@examslice/core ordering, anti-merge & grouping", () => {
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

  it("keeps single-column reading order when wide stems cross center alongside side-by-side options", () => {
    const blocks: AtomicBlock[] = [
      { id: "Q1", blockType: "text", bbox: [80, 100, 900, 140], text: "1. Wide single-column stem", confidence: 0.99 },
      { id: "Q1_L", blockType: "text", bbox: [80, 145, 420, 175], text: "A. 1  B. 2", confidence: 0.98 },
      { id: "Q1_R", blockType: "text", bbox: [560, 145, 900, 175], text: "C. 3  D. 4", confidence: 0.98 },
      { id: "Q2", blockType: "text", bbox: [80, 200, 900, 240], text: "2. Second wide stem", confidence: 0.99 },
      { id: "Q2_L", blockType: "text", bbox: [80, 245, 420, 275], text: "A. x  B. y", confidence: 0.98 },
      { id: "Q2_R", blockType: "text", bbox: [560, 245, 900, 275], text: "C. z  D. w", confidence: 0.98 },
    ];

    const ordered = assignColumnsAndOrder(blocks, 1000);
    expect(ordered.map((b) => b.id)).toEqual(["Q1", "Q1_L", "Q1_R", "Q2", "Q2_L", "Q2_R"]);
  });

  it("filters exam cover title and notice bullets before the first section", () => {
    const blocks: AtomicBlock[] = [
      { id: "H1", blockType: "header", bbox: [40, 10, 960, 40], text: "2026 模拟卷", confidence: 0.95 },
      { id: "T0", blockType: "title", bbox: [120, 50, 880, 95], text: "2026年普通高等学校招生统一模拟考试", confidence: 0.98 },
      { id: "N0", blockType: "text", bbox: [40, 105, 900, 135], text: "注意事项：", confidence: 0.97 },
      { id: "N1", blockType: "text", bbox: [40, 140, 900, 170], text: "1. 答题前，考生务必将姓名填写在答题卡上。", confidence: 0.97 },
      { id: "N2", blockType: "text", bbox: [40, 175, 900, 205], text: "2. 考试结束后将试卷交回。", confidence: 0.97 },
      { id: "S1", blockType: "title", bbox: [40, 220, 400, 250], text: "一、选择题", confidence: 0.98 },
      { id: "B1", blockType: "text", bbox: [40, 260, 460, 310], text: "1. 已知集合 A = {1, 2}", confidence: 0.98 },
      { id: "B2", blockType: "text", bbox: [40, 315, 460, 350], text: "A. 1   B. 2   C. 3   D. 4", confidence: 0.97 },
      { id: "B3", blockType: "text", bbox: [40, 370, 460, 420], text: "2. 解答下列问题", confidence: 0.98 },
      { id: "B4", blockType: "text", bbox: [40, 425, 460, 470], text: "(1) 求函数定义域", confidence: 0.97 },
      { id: "F1", blockType: "figure", bbox: [100, 480, 300, 610], text: "", confidence: 0.96 },
    ];

    const { nodes, ignoredBlockIds } = groupBlocksDeterministic(blocks);
    expect(ignoredBlockIds).toEqual(["H1", "T0", "N0", "N1", "N2"]);
    expect(nodes).toHaveLength(3);
    expect(nodes[0]?.nodeType).toBe("section");
    expect(nodes[1]?.blockIds).toEqual(["B1", "B2"]);
    expect(nodes[2]?.blockIds).toEqual(["B3", "B4", "F1"]);
    expect(nodes[2]?.figureBboxes).toHaveLength(1);
  });

  it("splits merged layout text blocks along monotonic question numbers without splitting options", () => {
    const layoutBlocks: AtomicBlock[] = [
      { id: "L1", blockType: "text", bbox: [40, 100, 480, 320], text: "", confidence: 0.95 },
    ];
    const ocrLines: OcrLine[] = [
      { bbox: [45, 105, 460, 135], text: "1. First question stem", confidence: 0.98 },
      { bbox: [45, 145, 460, 175], text: "A. 1  B. 2  C. 3  D. 4", confidence: 0.97 },
      { bbox: [45, 200, 460, 230], text: "2. Second question stem", confidence: 0.98 },
      { bbox: [45, 240, 460, 270], text: "(1) Sub-question stays attached", confidence: 0.96 },
    ];

    const blocks = attachOcrAndSplitMergedBlocks(layoutBlocks, ocrLines, true);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]?.text).toContain("1. First question stem");
    expect(blocks[0]?.text).toContain("A. 1");
    expect(blocks[1]?.text).toContain("2. Second question stem");
    expect(blocks[1]?.text).toContain("(1) Sub-question");
  });

  it("supports interactive node bbox update, merge, delete and manual addition", () => {
    const blocks: AtomicBlock[] = [
      { id: "B1", blockType: "text", bbox: [40, 100, 400, 160], text: "1. Q1", confidence: 0.99 },
      { id: "B2", blockType: "text", bbox: [40, 180, 400, 240], text: "2. Q2", confidence: 0.99 },
    ];
    const { nodes } = groupBlocksDeterministic(blocks);
    const updated = updateNodeBbox(nodes, "Q1", [-10, 90, 420, 170], 1000, 1000);
    expect(updated[0]?.bboxes[0]).toEqual([0, 90, 420, 170]);

    const merged = mergeQuestionNodes(updated, ["Q1", "Q2"]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.bboxes[0]).toEqual([0, 90, 420, 240]);

    const withManual = addManualQuestionNode(merged, [500, 100, 900, 300], 1000, 1000);
    expect(withManual).toHaveLength(2);

    const afterDelete = deleteQuestionNode(withManual, "Q1");
    expect(afterDelete).toHaveLength(1);
  });
});
