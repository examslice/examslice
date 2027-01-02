import { describe, expect, it } from "vitest";
import {
  type AtomicBlock,
  addManualQuestionNode,
  assignColumnsAndOrder,
  attachOcrAndSplitMergedBlocks,
  bboxArea,
  bboxIntersectionArea,
  bboxIoa,
  bboxIou,
  canMergeNodes,
  clampBbox,
  countQuestions,
  deleteQuestionNode,
  flattenNodes,
  groupBlocksDeterministic,
  mergeQuestionNodes,
  type OcrLine,
  unionBboxes,
  updateNodeBbox,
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

describe("@examslice/core ordering, anti-merge & hierarchical grouping", () => {
  it("orders a two-column exam left column first then right column", () => {
    const blocks: AtomicBlock[] = [
      {
        id: "B1",
        blockType: "text",
        bbox: [560, 100, 960, 180],
        text: "3. Right first",
        confidence: 0.99,
      },
      {
        id: "B2",
        blockType: "text",
        bbox: [40, 260, 440, 340],
        text: "2. Left second",
        confidence: 0.99,
      },
      {
        id: "B3",
        blockType: "text",
        bbox: [40, 100, 440, 180],
        text: "1. Left first",
        confidence: 0.99,
      },
      {
        id: "B4",
        blockType: "text",
        bbox: [560, 260, 960, 340],
        text: "4. Right second",
        confidence: 0.99,
      },
    ];

    const ordered = assignColumnsAndOrder(blocks, 1000);
    expect(ordered.map((b) => b.id)).toEqual(["B3", "B2", "B1", "B4"]);
  });

  it("keeps single-column reading order when wide stems cross center alongside side-by-side options", () => {
    const blocks: AtomicBlock[] = [
      {
        id: "Q1",
        blockType: "text",
        bbox: [80, 100, 900, 140],
        text: "1. Wide single-column stem",
        confidence: 0.99,
      },
      {
        id: "Q1_L",
        blockType: "text",
        bbox: [80, 145, 420, 175],
        text: "A. 1  B. 2",
        confidence: 0.98,
      },
      {
        id: "Q1_R",
        blockType: "text",
        bbox: [560, 145, 900, 175],
        text: "C. 3  D. 4",
        confidence: 0.98,
      },
      {
        id: "Q2",
        blockType: "text",
        bbox: [80, 200, 900, 240],
        text: "2. Second wide stem",
        confidence: 0.99,
      },
      {
        id: "Q2_L",
        blockType: "text",
        bbox: [80, 245, 420, 275],
        text: "A. x  B. y",
        confidence: 0.98,
      },
      {
        id: "Q2_R",
        blockType: "text",
        bbox: [560, 245, 900, 275],
        text: "C. z  D. w",
        confidence: 0.98,
      },
    ];

    const ordered = assignColumnsAndOrder(blocks, 1000);
    expect(ordered.map((b) => b.id)).toEqual(["Q1", "Q1_L", "Q1_R", "Q2", "Q2_L", "Q2_R"]);
  });

  it("never splits a single horizontal row of four MCQ options (A/B/C/D) into fake columns", () => {
    const blocks: AtomicBlock[] = [
      {
        id: "Q27",
        blockType: "text",
        bbox: [100, 250, 900, 280],
        text: "27. What is the author's attitude?",
        confidence: 0.99,
      },
      {
        id: "OA",
        blockType: "text",
        bbox: [110, 290, 260, 315],
        text: "A. Doubtful.",
        confidence: 0.98,
      },
      {
        id: "OB",
        blockType: "text",
        bbox: [320, 290, 480, 315],
        text: "B. Optimistic.",
        confidence: 0.98,
      },
      {
        id: "OC",
        blockType: "text",
        bbox: [540, 290, 700, 315],
        text: "C. Indifferent.",
        confidence: 0.98,
      },
      {
        id: "OD",
        blockType: "text",
        bbox: [760, 290, 910, 315],
        text: "D. Reserved.",
        confidence: 0.98,
      },
      {
        id: "Q28",
        blockType: "text",
        bbox: [100, 340, 900, 370],
        text: "28. What is the best title?",
        confidence: 0.99,
      },
      {
        id: "OA2",
        blockType: "text",
        bbox: [110, 380, 260, 405],
        text: "A. One",
        confidence: 0.98,
      },
      {
        id: "OB2",
        blockType: "text",
        bbox: [320, 380, 480, 405],
        text: "B. Two",
        confidence: 0.98,
      },
      {
        id: "OC2",
        blockType: "text",
        bbox: [540, 380, 700, 405],
        text: "C. Three",
        confidence: 0.98,
      },
      {
        id: "OD2",
        blockType: "text",
        bbox: [760, 380, 910, 405],
        text: "D. Four",
        confidence: 0.98,
      },
    ];
    const ordered = assignColumnsAndOrder(blocks, 1000);
    expect(ordered.map((b) => b.id)).toEqual([
      "Q27",
      "OA",
      "OB",
      "OC",
      "OD",
      "Q28",
      "OA2",
      "OB2",
      "OC2",
      "OD2",
    ]);
    expect(ordered.every((b) => b.columnIndex === 0)).toBe(true);
  });

  it("builds section -> question -> sub_question hierarchy and filters exam preambles", () => {
    const blocks: AtomicBlock[] = [
      {
        id: "H1",
        blockType: "header",
        bbox: [40, 10, 960, 40],
        text: "2026 模拟卷",
        confidence: 0.95,
      },
      {
        id: "T0",
        blockType: "title",
        bbox: [120, 50, 880, 95],
        text: "2026年普通高等学校招生统一模拟考试",
        confidence: 0.98,
      },
      {
        id: "N0",
        blockType: "text",
        bbox: [40, 105, 900, 135],
        text: "注意事项：",
        confidence: 0.97,
      },
      {
        id: "N1",
        blockType: "text",
        bbox: [40, 140, 900, 170],
        text: "1. 答题前，考生务必将姓名填写在答题卡上。",
        confidence: 0.97,
      },
      {
        id: "S1",
        blockType: "title",
        bbox: [40, 220, 400, 250],
        text: "一、选择题",
        confidence: 0.98,
      },
      {
        id: "B1",
        blockType: "text",
        bbox: [40, 260, 460, 310],
        text: "1. 已知集合 A = {1, 2}",
        confidence: 0.98,
      },
      {
        id: "B2",
        blockType: "text",
        bbox: [40, 315, 460, 350],
        text: "A. 1   B. 2   C. 3   D. 4",
        confidence: 0.97,
      },
      {
        id: "B3",
        blockType: "text",
        bbox: [40, 370, 460, 420],
        text: "2. 解答下列问题",
        confidence: 0.98,
      },
      {
        id: "B4",
        blockType: "text",
        bbox: [40, 425, 460, 465],
        text: "(1) 求函数定义域",
        confidence: 0.97,
      },
      {
        id: "B5",
        blockType: "text",
        bbox: [40, 470, 460, 510],
        text: "(2) 求函数值域",
        confidence: 0.97,
      },
      { id: "F1", blockType: "figure", bbox: [100, 520, 300, 610], text: "", confidence: 0.96 },
    ];

    const { nodes, ignoredBlockIds } = groupBlocksDeterministic(blocks);
    expect(ignoredBlockIds).toEqual(["H1", "T0", "N0", "N1"]);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]?.nodeType).toBe("section");
    expect(nodes[0]?.children).toHaveLength(2);
    expect(countQuestions(nodes)).toBe(2);

    const q1 = nodes[0]?.children[0];
    const q2 = nodes[0]?.children[1];
    expect(q1?.blockIds).toEqual(["B1", "B2"]);
    expect(q2?.blockIds).toEqual(["B3", "B4", "B5", "F1"]);
    expect(q2?.children).toHaveLength(2);
    expect(q2?.children[0]?.nodeType).toBe("sub_question");
    expect(q2?.children[0]?.label).toBe("(1)");
    expect(q2?.children[1]?.label).toBe("(2)");
  });

  it("produces per-column bboxes for cross-column questions and handles parenthesized question starts", () => {
    const blocks: AtomicBlock[] = [
      {
        id: "S1",
        blockType: "title",
        bbox: [40, 100, 440, 140],
        text: "一、选择题",
        confidence: 0.98,
        columnIndex: 0,
      },
      {
        id: "Q3_a",
        blockType: "text",
        bbox: [40, 820, 440, 900],
        text: "3. 如图，直线AB、CD相交...",
        confidence: 0.98,
        columnIndex: 0,
      },
      {
        id: "Q3_b",
        blockType: "text",
        bbox: [540, 100, 940, 180],
        text: "则∠1的度数为___",
        confidence: 0.97,
        columnIndex: 1,
      },
      {
        id: "S2",
        blockType: "title",
        bbox: [540, 220, 940, 260],
        text: "二、解答题",
        confidence: 0.96,
        columnIndex: 1,
      },
      {
        id: "Q6",
        blockType: "text",
        bbox: [540, 280, 940, 380],
        text: "6（综合与实践）如图，取两根木条",
        confidence: 0.98,
        columnIndex: 1,
      },
    ];

    const { nodes } = groupBlocksDeterministic(blocks);
    expect(nodes).toHaveLength(2);
    expect(nodes[0]?.nodeType).toBe("section");
    expect(nodes[0]?.children).toHaveLength(1);
    const q3 = nodes[0]?.children[0];
    expect(q3?.label).toBe("第3题");
    // Two separate per-column bboxes instead of one giant page-wide rectangle!
    expect(q3?.bboxes).toHaveLength(2);
    expect(q3?.bboxes[0]?.[2]).toBeLessThanOrEqual(450);
    expect(q3?.bboxes[1]?.[0]).toBeGreaterThanOrEqual(530);

    expect(nodes[1]?.nodeType).toBe("section");
    expect(nodes[1]?.children).toHaveLength(1);
    expect(nodes[1]?.children[0]?.label).toBe("第6题");
  });

  it("assigns OCR lines 1-to-1 without duplicating text across overlapping formula/text blocks", () => {
    const layoutBlocks: AtomicBlock[] = [
      { id: "L1", blockType: "text", bbox: [40, 100, 480, 320], text: "", confidence: 0.95 },
      { id: "L2", blockType: "formula", bbox: [50, 145, 220, 175], text: "", confidence: 0.91 },
    ];
    const ocrLines: OcrLine[] = [
      { bbox: [45, 105, 460, 135], text: "1. First question stem", confidence: 0.98 },
      { bbox: [50, 145, 220, 175], text: "A. 1  B. 2  C. 3  D. 4", confidence: 0.97 },
      { bbox: [45, 200, 460, 230], text: "2. Second question stem", confidence: 0.98 },
      { bbox: [45, 240, 460, 270], text: "(1) Sub-question becomes child block", confidence: 0.96 },
    ];

    const blocks = attachOcrAndSplitMergedBlocks(layoutBlocks, ocrLines, true);
    expect(blocks).toHaveLength(3);
    expect(blocks[0]?.text).toContain("1. First question stem");
    expect(blocks[0]?.text).toContain("A. 1");
    expect(blocks[1]?.text).toContain("2. Second question stem");
    expect(blocks[2]?.text).toContain("(1) Sub-question");
    // Ensure A. 1 was not duplicated
    const joinedAll = blocks.map((b) => b.text).join("\n");
    expect(joinedAll.match(/A\. 1/g)?.length).toBe(1);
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

  it("marks centered gutter-crossing titles as columnIndex=-1 and attaches stacked fraction numerators", () => {
    const blocks: AtomicBlock[] = [
      {
        id: "T1",
        blockType: "title",
        bbox: [520, 120, 760, 160],
        text: "6.1 Square Roots",
        confidence: 0.99,
      },
      {
        id: "L1",
        blockType: "text",
        bbox: [100, 240, 560, 320],
        text: "1. Left col Q1",
        confidence: 0.99,
      },
      {
        id: "L2",
        blockType: "text",
        bbox: [100, 360, 560, 440],
        text: "2. Left col Q2",
        confidence: 0.99,
      },
      {
        id: "R1",
        blockType: "text",
        bbox: [680, 240, 1160, 320],
        text: "3. Right col Q3",
        confidence: 0.99,
      },
      {
        id: "R2",
        blockType: "text",
        bbox: [680, 360, 1160, 440],
        text: "4. Right col Q4",
        confidence: 0.99,
      },
    ];
    const ordered = assignColumnsAndOrder(blocks, 1280);
    expect(ordered[0]?.id).toBe("T1");
    expect(ordered[0]?.columnIndex).toBe(-1);
    expect(ordered[1]?.columnIndex).toBe(0);
    expect(ordered[3]?.columnIndex).toBe(1);

    const layoutBlocks: AtomicBlock[] = [
      { id: "F1", blockType: "text", bbox: [680, 591, 1040, 629], text: "", confidence: 0.97 },
    ];
    const ocrLines: OcrLine[] = [
      { bbox: [986, 575, 1026, 597], text: "225", confidence: 0.98 },
      { bbox: [682, 595, 1037, 625], text: "(1)0.01; (2)(-3)^2; (3) 121", confidence: 0.98 },
    ];
    const merged = attachOcrAndSplitMergedBlocks(layoutBlocks, ocrLines, true);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.bbox[1]).toBe(575);
    expect(merged[0]?.text.startsWith("(1)")).toBe(true);
    expect(merged[0]?.text).toContain("225");
  });

  it("detects asymmetric 65/35 two-column workbook layouts via dynamic gutter projection", () => {
    // Left main lecture column: x=[120..740] (10%..62%), Right exercise sidebar: x=[790..1100] (66%..92%)
    const blocks: AtomicBlock[] = [
      {
        id: "L1",
        blockType: "text",
        bbox: [120, 200, 740, 340],
        text: "Main lecture part 1",
        confidence: 0.99,
      },
      {
        id: "R1",
        blockType: "text",
        bbox: [790, 200, 1100, 320],
        text: "2. Side exercise 1",
        confidence: 0.99,
      },
      {
        id: "L2",
        blockType: "text",
        bbox: [120, 380, 740, 620],
        text: "Example 3 stem",
        confidence: 0.99,
      },
      {
        id: "R2",
        blockType: "text",
        bbox: [790, 380, 1100, 640],
        text: "3. Side exercise 2",
        confidence: 0.99,
      },
      {
        id: "L3",
        blockType: "text",
        bbox: [120, 680, 740, 860],
        text: "Analysis & solution",
        confidence: 0.99,
      },
      {
        id: "R3",
        blockType: "text",
        bbox: [790, 700, 1100, 880],
        text: "(3) Side sub-question",
        confidence: 0.99,
      },
    ];
    const ordered = assignColumnsAndOrder(blocks, 1200);
    expect(ordered.map((b) => b.id)).toEqual(["L1", "L2", "L3", "R1", "R2", "R3"]);
    expect(ordered.slice(0, 3).every((b) => b.columnIndex === 0)).toBe(true);
    expect(ordered.slice(3).every((b) => b.columnIndex === 1)).toBe(true);
  });

  it("handles 3-column layouts and mixed 1-col-top + 2-col-bottom pages via recursive XY-Cut", () => {
    // 3-column A3 booklet
    const threeCol: AtomicBlock[] = [
      {
        id: "C1A",
        blockType: "text",
        bbox: [40, 100, 340, 260],
        text: "1. Col1 A",
        confidence: 0.99,
      },
      {
        id: "C2A",
        blockType: "text",
        bbox: [420, 100, 740, 260],
        text: "3. Col2 A",
        confidence: 0.99,
      },
      {
        id: "C3A",
        blockType: "text",
        bbox: [820, 100, 1140, 260],
        text: "5. Col3 A",
        confidence: 0.99,
      },
      {
        id: "C1B",
        blockType: "text",
        bbox: [40, 300, 340, 480],
        text: "2. Col1 B",
        confidence: 0.99,
      },
      {
        id: "C2B",
        blockType: "text",
        bbox: [420, 300, 740, 480],
        text: "4. Col2 B",
        confidence: 0.99,
      },
      {
        id: "C3B",
        blockType: "text",
        bbox: [820, 300, 1140, 480],
        text: "6. Col3 B",
        confidence: 0.99,
      },
    ];
    const ord3 = assignColumnsAndOrder(threeCol, 1200);
    expect(ord3.map((b) => b.id)).toEqual(["C1A", "C1B", "C2A", "C2B", "C3A", "C3B"]);
    expect(ord3.map((b) => b.columnIndex)).toEqual([0, 0, 1, 1, 2, 2]);

    // Mixed: full-width top reading passage + 2-column questions below
    const mixed: AtomicBlock[] = [
      {
        id: "TOP",
        blockType: "text",
        bbox: [60, 80, 1140, 340],
        text: "Reading passage across full width...",
        confidence: 0.99,
      },
      {
        id: "L1",
        blockType: "text",
        bbox: [60, 400, 560, 520],
        text: "1. Bottom left 1",
        confidence: 0.99,
      },
      {
        id: "R1",
        blockType: "text",
        bbox: [640, 400, 1140, 520],
        text: "3. Bottom right 1",
        confidence: 0.99,
      },
      {
        id: "L2",
        blockType: "text",
        bbox: [60, 560, 560, 680],
        text: "2. Bottom left 2",
        confidence: 0.99,
      },
      {
        id: "R2",
        blockType: "text",
        bbox: [640, 560, 1140, 680],
        text: "4. Bottom right 2",
        confidence: 0.99,
      },
    ];
    const ordMix = assignColumnsAndOrder(mixed, 1200);
    expect(ordMix.map((b) => b.id)).toEqual(["TOP", "L1", "L2", "R1", "R2"]);
    expect(ordMix[0]?.columnIndex).toBe(-1);
    expect(ordMix.slice(1, 3).every((b) => b.columnIndex === 0)).toBe(true);
    expect(ordMix.slice(3).every((b) => b.columnIndex === 1)).toBe(true);
  });

  it("drops giant false enclosing container boxes while preserving inner questions and inline formulas", () => {
    const layoutBlocks: AtomicBlock[] = [
      // Giant false figure wrapper spanning the entire left column
      { id: "GIANT", blockType: "figure", bbox: [60, 120, 560, 1180], text: "", confidence: 0.61 },
      { id: "T1", blockType: "text", bbox: [80, 140, 540, 220], text: "", confidence: 0.96 },
      { id: "F1", blockType: "formula", bbox: [240, 160, 320, 195], text: "", confidence: 0.88 },
      { id: "T2", blockType: "text", bbox: [80, 260, 540, 340], text: "", confidence: 0.97 },
      { id: "FIG", blockType: "figure", bbox: [100, 360, 260, 480], text: "", confidence: 0.95 },
    ];
    const ocrLines = [
      { bbox: [85, 150, 530, 190] as const, text: "2. 矩形 ABCD 的对角线", confidence: 0.98 },
      { bbox: [85, 270, 530, 310] as const, text: "3. 正方形 ABCD 中", confidence: 0.98 },
    ];
    const atomic = attachOcrAndSplitMergedBlocks(layoutBlocks, ocrLines, true);
    // GIANT must be suppressed; inline formula F1 deduped into T1; T1, T2, FIG preserved!
    expect(atomic.some((b) => b.bbox[3] - b.bbox[1] > 900)).toBe(false);
    expect(atomic.map((b) => b.blockType)).toEqual(["text", "text", "figure"]);
    expect(atomic[0]?.text).toContain("2.");
    expect(atomic[1]?.text).toContain("3.");
  });

  it("never sub-cuts inside a single column of an A3 3-column page when questions contain right-side or side-by-side figures", () => {
    // Reproduces A3 3-column page (1800px wide) where Col 0 has stem + (1)/(2) + right-side figure,
    // and Col 2 has Q25 with side-by-side `图1 | 图2`.
    const a3Blocks: AtomicBlock[] = [
      // Col 0 (x: 80..560)
      {
        id: "Q20_S",
        blockType: "text",
        bbox: [80, 120, 560, 190],
        text: "20. 如图，在菱形 ABCD 中...",
        confidence: 0.99,
      },
      {
        id: "Q20_1",
        blockType: "text",
        bbox: [80, 200, 320, 235],
        text: "(1) △ADE ≌ △CDF;",
        confidence: 0.99,
      },
      {
        id: "Q20_2",
        blockType: "text",
        bbox: [80, 240, 320, 275],
        text: "(2) ∠DEF = ∠DFE.",
        confidence: 0.99,
      },
      { id: "Q20_F", blockType: "figure", bbox: [360, 205, 550, 330], text: "", confidence: 0.97 },
      {
        id: "Q21_S",
        blockType: "text",
        bbox: [80, 420, 560, 500],
        text: "21. 如图...",
        confidence: 0.99,
      },
      // Col 1 (x: 620..1120)
      {
        id: "Q23_S",
        blockType: "text",
        bbox: [620, 120, 1120, 190],
        text: "23. 如图...",
        confidence: 0.99,
      },
      {
        id: "Q23_1",
        blockType: "text",
        bbox: [620, 200, 880, 240],
        text: "(1) 求证...",
        confidence: 0.99,
      },
      { id: "Q23_F", blockType: "figure", bbox: [930, 200, 1110, 310], text: "", confidence: 0.97 },
      {
        id: "Q24_S",
        blockType: "text",
        bbox: [620, 450, 1120, 540],
        text: "24. 如图...",
        confidence: 0.99,
      },
      // Col 2 (x: 1180..1680) with side-by-side 图1 and 图2
      {
        id: "Q25_S",
        blockType: "text",
        bbox: [1180, 120, 1680, 240],
        text: "25. 某数学兴趣小组...",
        confidence: 0.99,
      },
      {
        id: "Q25_1",
        blockType: "text",
        bbox: [1180, 250, 1500, 340],
        text: "(1) 观察猜想...",
        confidence: 0.99,
      },
      {
        id: "Q25_2",
        blockType: "text",
        bbox: [1180, 350, 1680, 440],
        text: "(2) 数学思考...",
        confidence: 0.99,
      },
      {
        id: "Q25_F1",
        blockType: "figure",
        bbox: [1190, 450, 1420, 620],
        text: "",
        confidence: 0.97,
      },
      {
        id: "Q25_F2",
        blockType: "figure",
        bbox: [1440, 450, 1670, 620],
        text: "",
        confidence: 0.97,
      },
    ];

    const ordered = assignColumnsAndOrder(a3Blocks, 1800);
    const colOf = (id: string) => ordered.find((b) => b.id === id)?.columnIndex;

    // Every block in Col 0 shares columnIndex 0; Col 1 shares 1; Col 2 shares 2!
    expect([
      colOf("Q20_S"),
      colOf("Q20_1"),
      colOf("Q20_2"),
      colOf("Q20_F"),
      colOf("Q21_S"),
    ]).toEqual([0, 0, 0, 0, 0]);
    expect([colOf("Q23_S"), colOf("Q23_1"), colOf("Q23_F"), colOf("Q24_S")]).toEqual([1, 1, 1, 1]);
    expect([
      colOf("Q25_S"),
      colOf("Q25_1"),
      colOf("Q25_2"),
      colOf("Q25_F1"),
      colOf("Q25_F2"),
    ]).toEqual([2, 2, 2, 2, 2]);
  });

  it("drops ghost empty text blocks overlapping real questions and tightens vertically oversized title boxes", () => {
    const layoutBlocks: AtomicBlock[] = [
      { id: "Q10", blockType: "text", bbox: [620, 260, 1140, 390], text: "", confidence: 0.98 },
      // Ghost overlapping box whose OCR lines were all claimed by Q10
      { id: "GHOST", blockType: "text", bbox: [640, 210, 1020, 415], text: "", confidence: 0.62 },
      // Vertically oversized section title bleeding upward into Q10 options
      { id: "SEC2", blockType: "title", bbox: [620, 385, 1020, 480], text: "", confidence: 0.95 },
    ];
    const ocrLines = [
      {
        bbox: [625, 265, 1135, 340] as const,
        text: "10. 从-2,-1,1,2这四个数中...",
        confidence: 0.99,
      },
      {
        bbox: [625, 452, 980, 474] as const,
        text: "二、填空题：本大题共6小题，每小题3分，共18分。",
        confidence: 0.99,
      },
    ];
    const atomic = attachOcrAndSplitMergedBlocks(layoutBlocks, ocrLines, true);
    expect(atomic).toHaveLength(2);
    expect(atomic.some((b) => b.text.trim() === "")).toBe(false);
    const sec = atomic.find((b) => b.blockType === "title");
    // SEC2 must tighten to its actual OCR line y=452..474 instead of bleeding up to y=385!
    expect(sec?.bbox[1]).toBeGreaterThanOrEqual(450);
  });
});

describe("notice, heading and edit regressions", () => {
  const group = (...lines: string[]) =>
    groupBlocksDeterministic(
      lines.map((text, index) => ({
        id: String(index),
        text,
        blockType: "text",
        confidence: 1,
        bbox: [10, 10 + index * 30, 300, 30 + index * 30],
      })),
    );

  it("ends a notice before unsectioned questions and keeps numbered rules in the notice", () => {
    for (const first of ["1. 计算 1 + 1", "1. Apples", "求证 ABC"]) {
      const result = group("注意事项：", "1. 请填涂答题卡", "2. 字迹不得潦草", first, "2. Pears");
      expect(result.ignoredBlockIds).toEqual(["0", "1", "2"]);
      expect(result.nodes).toHaveLength(2);
    }
  });

  it.each(["第Ⅰ卷", "第一卷", "Part I"])("recognizes %s but excludes captions", (heading) => {
    const { nodes } = group(heading, "1. Stem", "第1题图", "2. Next");
    expect(nodes).toHaveLength(1);
    expect(nodes[0]?.nodeType).toBe("section");
    expect(nodes[0]?.children[0]?.blockIds).toEqual(["1", "2"]);
    expect(nodes[0]?.children).toHaveLength(2);
  });

  it("keeps ordered column fragments and repeats text only for distinct blocks", () => {
    const { nodes } = group("1. Stem", "2. Next");
    const first = nodes[0]!;
    first.bboxes = [
      [60, 1, 100, 30],
      [0, 70, 40, 99],
    ];
    first.text = "Same";
    const second = nodes[1]!;
    second.text = "Same";
    expect(mergeQuestionNodes(nodes, ["Q1", "Q2"])[0]?.text).toBe("Same\nSame");
    second.bboxes = [
      [60, 32, 100, 48],
      [62, 80, 98, 90],
    ];
    second.blockIds.unshift(first.blockIds[0]!);
    second.text = "Same\nSame";
    const [merged] = mergeQuestionNodes(nodes, ["Q2", "Q1"]);
    expect(merged).toMatchObject({
      bboxes: [
        [0, 70, 40, 99],
        [60, 1, 100, 48],
        [62, 80, 98, 90],
      ],
      blockIds: ["0", "1"],
      text: "Same\nSame",
    });
    expect(first.bboxes[0]).toEqual([60, 1, 100, 30]);
  });

  it("rejects mixed levels and preserves sibling types, children and references", () => {
    const { nodes } = group("1. Stem", "(1) one", "(2) two", "2. Next", "(1) three");
    for (const ids of [
      ["Q1", "Q1_sub1"],
      ["Q1_sub1", "Q2"],
      ["Q1_sub1", "Q2_sub1"],
    ]) {
      expect(canMergeNodes(nodes, ids)).toEqual({
        ok: false,
        reason: expect.stringMatching(/hierarchy/),
      });
      expect(() => mergeQuestionNodes(nodes, ids)).toThrow(/hierarchy/);
    }
    expect(canMergeNodes(nodes, ["Q1", "unknown"]).ok).toBe(false);
    expect(canMergeNodes(nodes, ["Q1", "Q1"]).ok).toBe(false);
    const ids = ["Q1_sub1", "Q1_sub2"];
    expect(canMergeNodes(nodes, ids)).toEqual({ ok: true });
    nodes[1]!.sharedRefIds = [...ids];
    const merged = mergeQuestionNodes(nodes, ids);
    expect(merged[0]?.children).toMatchObject([{ nodeType: "sub_question", blockIds: ["1", "2"] }]);
    expect(merged[1]?.sharedRefIds).toEqual(["Q1_sub1"]);
    expect(countQuestions(merged)).toBe(2);
    const top = mergeQuestionNodes(merged, ["Q1", "Q2"]);
    expect(flattenNodes(top).map((n) => n.id)).toEqual(["Q1", "Q1_sub1", "Q2_sub1"]);
    expect(countQuestions(top)).toBe(1);
  });

  it("repairs material references", () => {
    const { nodes } = group("第一卷", "1. Stem", "(1) Child", "2. Next");
    const material = { ...nodes[0]!, id: "M1", nodeType: "material" as const, children: [] };
    const refs = [material, ...nodes[0]!.children.map((n) => ({ ...n, sharedRefIds: ["M1"] }))];
    expect(mergeQuestionNodes(refs, ["M1", "Q1"])[0]?.sharedRefIds).toEqual([]);
    expect(deleteQuestionNode(refs, "M1").every((n) => n.sharedRefIds.length === 0)).toBe(true);
    expect(refs[1]?.sharedRefIds).toEqual(["M1"]);
  });

  it("rejects invalid fragments, empty intersections and non-finite coordinates", () => {
    const { nodes } = group("1. Stem");
    for (const index of [-1, 0.25, 4]) {
      expect(() => updateNodeBbox(nodes, "Q1", [1, 1, 5, 5], 10, 10, index)).toThrow();
    }
    expect(() => addManualQuestionNode([], [11, 1, 12, 2], 10, 10)).toThrow();
    expect(() => addManualQuestionNode([], [0, 0, Infinity, 2], 10, 10)).toThrow();
    expect(() => updateNodeBbox(nodes, "Q1", [5, 5, 4, 4], 10, 10)).toThrow();
  });

  it("merges wide-and-narrow same-column fragments using cumulative column bounds", () => {
    const { nodes } = group("1. Stem", "2. Next");
    nodes[0]!.bboxes = [
      [50, 100, 120, 130], // narrow header on left
      [50, 135, 450, 195], // full-column stem
    ];
    nodes[1]!.bboxes = [[220, 200, 450, 250]]; // right-indented option inside the same column
    const [merged] = mergeQuestionNodes(nodes, ["Q1", "Q2"]);
    expect(merged?.bboxes).toEqual([[50, 100, 450, 250]]);
  });

  it("generates unique manual question IDs across same-millisecond delete-and-add cycles", () => {
    const nowSpy = () => 1_700_000_000_000;
    const origNow = Date.now;
    Date.now = nowSpy;
    try {
      let nodes = addManualQuestionNode([], [10, 10, 100, 40], 500, 500);
      nodes = addManualQuestionNode(nodes, [10, 50, 100, 80], 500, 500);
      // Delete the first manual question so countQuestions drops back to 1
      const firstId = nodes[0]!.id;
      nodes = deleteQuestionNode(nodes, firstId);
      nodes = addManualQuestionNode(nodes, [10, 90, 100, 120], 500, 500);
      const ids = nodes.map((n) => n.id);
      expect(new Set(ids).size).toBe(ids.length);
    } finally {
      Date.now = origNow;
    }
  });

  it("guards geometry helpers against NaN and huge finite coordinates", () => {
    expect(bboxArea([Number.NaN, 0, 10, 10])).toBe(0);
    expect(bboxIntersectionArea([0, 0, 10, 10], [Number.NaN, 0, 10, 10])).toBe(0);
    expect(bboxIoa([Number.NaN, 0, 10, 10], [0, 0, 10, 10])).toBe(0);
    expect(bboxIou([0, 0, 10, 10], [Number.NaN, 0, 10, 10])).toBe(0);
    expect(clampBbox([Number.NaN, 0, 10, 10], 100, 100)).toEqual([0, 0, 10, 10]);
    expect(clampBbox([Number.NaN, Number.NaN, Number.NaN, Number.NaN], 100, 100)).toEqual([
      0, 0, 0, 0,
    ]);
    expect(bboxIou([0, 0, 1e200, 1e200], [0, 0, 1e200, 1e200])).toBeCloseTo(1, 6);
    expect(bboxIou([-1e308, -1e308, 1e308, 1e308], [-1e308, -1e308, 1e308, 1e308])).toBeCloseTo(
      1,
      6,
    );
    expect(bboxIoa([0, 0, 1e200, 1e200], [0, 0, 1e200, 1e200])).toBeCloseTo(1, 6);
  });

  it("handles degenerate bboxes and shared textless blocks safely in mergeQuestionNodes", () => {
    const degenerateNodes = [
      {
        id: "Q1",
        nodeType: "question" as const,
        label: "Q1",
        blockIds: ["B1"],
        sharedRefIds: [],
        bboxes: [[10, 10, 10, 50] as const, [10, 55, 10, 80] as const, [10, 10, 100, 50] as const],
        figureBboxes: [],
        text: "a",
        children: [],
      },
      {
        id: "Q2",
        nodeType: "question" as const,
        label: "Q2",
        blockIds: ["B2"],
        sharedRefIds: [],
        bboxes: [[10, 85, 10, 110] as const],
        figureBboxes: [],
        text: "b",
        children: [],
      },
    ];
    const mergedDeg = mergeQuestionNodes(degenerateNodes, ["Q1", "Q2"]);
    expect(mergedDeg[0]?.bboxes).toEqual([[10, 10, 100, 50]]);

    const sharedFigureNodes = [
      {
        id: "Q1",
        nodeType: "question" as const,
        label: "Q1",
        blockIds: ["B1_fig", "B2_txt"],
        sharedRefIds: [],
        bboxes: [[10, 10, 100, 50] as const],
        figureBboxes: [],
        text: "Line 1 from B2\nLine 2 from B2",
        children: [],
      },
      {
        id: "Q2",
        nodeType: "question" as const,
        label: "Q2",
        blockIds: ["B1_fig", "B3_txt"],
        sharedRefIds: [],
        bboxes: [[10, 60, 100, 100] as const],
        figureBboxes: [],
        text: "Line 1 from B3\nLine 2 from B3",
        children: [],
      },
    ];
    const mergedShared = mergeQuestionNodes(sharedFigureNodes, ["Q1", "Q2"]);
    expect(mergedShared[0]?.text).toBe(
      "Line 1 from B2\nLine 2 from B2\nLine 1 from B3\nLine 2 from B3",
    );
  });

  it("filters NaN confidence and invalid bboxes in anti-merge and sorts rows permutation-invariantly", () => {
    const layout: AtomicBlock[] = [
      { id: "L1", blockType: "text", bbox: [10, 10, 100, 50], text: "", confidence: 0.9 },
    ];
    const ocr: OcrLine[] = [
      { bbox: [15, 15, 95, 45], text: "1. valid", confidence: 0.9 },
      { bbox: [200, 200, 300, 230], text: "2. orphan nan", confidence: Number.NaN },
      { bbox: [200, 250, 200, 280], text: "3. orphan deg", confidence: 0.95 },
    ];
    const blocks = attachOcrAndSplitMergedBlocks(layout, ocr);
    expect(blocks).toHaveLength(1);
    expect(() => groupBlocksDeterministic(blocks)).not.toThrow();

    const noLayout = attachOcrAndSplitMergedBlocks(
      [],
      [
        { bbox: [10, 10, 50, 30], text: "   ", confidence: 0.9 },
        { bbox: [10, 40, 50, 60], text: "hi", confidence: Number.NaN },
        { bbox: [10, 70, 50, 90], text: "low", confidence: 0.2 },
        { bbox: [10, 100, 10, 120], text: "deg", confidence: 0.9 },
        { bbox: [10, 130, 80, 160], text: "1. ok", confidence: 0.95 },
      ],
    );
    expect(noLayout).toHaveLength(1);
    expect(noLayout[0]?.text).toBe("1. ok");

    // Permutation invariance of visual row grouping
    const bigBox: AtomicBlock[] = [
      { id: "L1", blockType: "text", bbox: [0, 0, 400, 100], text: "", confidence: 0.9 },
    ];
    const cyclic: OcrLine[] = [
      { bbox: [250, 0, 300, 24], text: "A", confidence: 0.9 },
      { bbox: [130, 10, 180, 34], text: "B", confidence: 0.9 },
      { bbox: [10, 20, 60, 44], text: "C", confidence: 0.9 },
    ];
    const perms = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ];
    const texts = new Set(
      perms.map(
        (p) =>
          attachOcrAndSplitMergedBlocks(
            bigBox,
            p.map((i) => cyclic[i]!),
            false,
          )[0]?.text,
      ),
    );
    expect(texts.size).toBe(1);
  });

  it("validates pageWidth and produces permutation-invariant top-down ordering", () => {
    const sample: AtomicBlock[] = [
      { id: "A", blockType: "text", bbox: [200, 10, 250, 20], text: "A", confidence: 0.9 },
      { id: "B", blockType: "text", bbox: [100, 15, 150, 25], text: "B", confidence: 0.9 },
      { id: "C", blockType: "text", bbox: [10, 20, 60, 30], text: "C", confidence: 0.9 },
    ];
    for (const badWidth of [0, -100, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => assignColumnsAndOrder(sample, badWidth)).toThrow(RangeError);
    }
    const perms = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ];
    const orders = new Set(
      perms.map((p) =>
        assignColumnsAndOrder(
          p.map((i) => sample[i]!),
          1000,
        )
          .map((b) => b.id)
          .join(","),
      ),
    );
    expect(orders.size).toBe(1);
  });
});
