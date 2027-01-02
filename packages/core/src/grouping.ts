import { isValidBbox, unionBboxes } from "./geometry.js";
import type { AtomicBlock, BBox, QuestionNode } from "./types.js";

/**
 * Matches top-level Arabic question starts including workbook style `6（综合与实践）`.
 */
const TOP_LEVEL_ARABIC_Q_RE =
  /^\s*(?:[（(]\s*[A-Za-z]?\s*[)）]?\s*)?(\d{1,3})\s*(?:([、.．)）])|(?=[（(【[]))(?!\d)/;

/**
 * Matches standard top-level exam section headers (`一、选择题`, `第Ⅰ卷`) for the
 * lightweight deterministic fallback when the neural ONNX grouper is disabled.
 */
export const SECTION_HEADER_RE =
  /^\s*(?:[一二三四五六七八九十]+\s*[、.．]|第\s*[一二三四五六七八九十\dⅠ-ⅫIVX]+\s*(?:部分|大题|节|卷)|Part\s+[IVX\dⅠ-Ⅻ]+(?![a-z\d])|Section\s+(?:[A-Z]|\d+)\b)/i;

const NOTICE_INSTRUCTION_RE =
  /答题卡|填涂|不得|字迹|试卷共|答题前|考生务必|准考证|考试结束|请将答案/;
const QUESTION_CUE_RE =
  /计算|已知|求解|求证|求值|解答|解方程|下列|如图|证明|[?？=＋+×÷]|\b(?:solve|calculate|find|what|which)\b/i;

const CHOICE_OPTION_RE = /^\s*[A-H]\s*[.、．)）](?!\s*\d{1,2}\s*[.、．])/;
const SUBQUESTION_RE = /^\s*(?:[（(]\s*(\d{1,3})\s*[)）]|([①②③④⑤⑥⑦⑧⑨⑩]))/;

const EXAM_PREAMBLE_CUE_RE =
  /(?:注意事项|考试时间|时间\s*[：:]\s*\d+|满分\s*[：:]?\s*\d+|卷面分|本试卷共|答题卡|准考证号|试卷类型|机密★|启用前|统一模拟考试|招生全国统一考试|期末|期中|联考|姓名[：:]|班级[：:]|考号[：:]|座位号|绝密★|请将答案|不得在草稿纸|考试结束后|(?:^|\s)评价(?:\s|$)|年级[上下]册)/;
const BINDING_MARGIN_RE =
  /(?:密封线|弥封线|装订线|准考证号|考\s*号|学\s*号|班\s*级|姓\s*名|密\s*封|弥\s*封|装\s*订)/;
export const FIRST_SECTION_HEADING_RE =
  /^\s*(?:一\s*[、.．]|第\s*[一1ⅠI]\s*(?:部分|大题|节|卷)|Part\s+(?:I|1)\b|Section\s+(?:A|1)\b)/i;

export interface DeterministicGroupResult {
  nodes: QuestionNode[];
  ignoredBlockIds: string[];
}

/**
 * Computes per-column union bounding boxes so cross-column questions produce
 * clean separate fragments (`[col0Box, col1Box]`) instead of one giant page-wide rectangle.
 */
export function buildPerColumnBboxes(blocks: readonly AtomicBlock[]): BBox[] {
  const byCol = new Map<number, BBox[]>();
  for (const b of blocks) {
    const col = b.columnIndex ?? 0;
    const arr = byCol.get(col) ?? [];
    arr.push(b.bbox);
    byCol.set(col, arr);
  }
  const cols = [...byCol.keys()].sort((a, b) => a - b);
  const result: BBox[] = [];
  for (const col of cols) {
    const merged = unionBboxes(byCol.get(col) ?? []);
    if (merged) {
      result.push(merged);
    }
  }
  return result;
}

function buildNodeFromBlocks(
  id: string,
  nodeType: QuestionNode["nodeType"],
  label: string,
  blocks: readonly AtomicBlock[],
  children: QuestionNode[] = [],
): QuestionNode {
  const bboxes = buildPerColumnBboxes(blocks);
  const figureBboxes: BBox[] = blocks.filter((b) => b.blockType === "figure").map((b) => b.bbox);

  return {
    id,
    nodeType,
    label,
    blockIds: blocks.map((b) => b.id),
    sharedRefIds: [],
    bboxes,
    figureBboxes,
    text: blocks
      .map((b) => b.text.trim())
      .filter(Boolean)
      .join("\n"),
    children,
  };
}

/**
 * Extracts explicit `(1)/(2)/(3)` / `①/②` sub-questions inside a parent question's blocks
 * into nested `sub_question` child nodes.
 */
function extractSubQuestionChildren(
  parentId: string,
  blocks: readonly AtomicBlock[],
): QuestionNode[] {
  const subGroups: Array<{ label: string; blocks: AtomicBlock[] }> = [];
  let activeSub: { label: string; blocks: AtomicBlock[] } | null = null;

  for (const blk of blocks) {
    const txt = blk.text.trim();
    const m = blk.blockType !== "figure" ? SUBQUESTION_RE.exec(txt) : null;
    if (m) {
      if (activeSub) subGroups.push(activeSub);
      const label = m[1] ? `(${m[1]})` : (m[2] ?? `子问${subGroups.length + 1}`);
      activeSub = { label, blocks: [blk] };
    } else if (activeSub) {
      // Stop attaching workbook sub-banners (`延展设问`) only when another sub-question starts
      activeSub.blocks.push(blk);
    }
  }
  if (activeSub) {
    subGroups.push(activeSub);
  }

  // Only emit sub_question children when at least 1 explicit sub-question exists
  return subGroups.map((sg, idx) =>
    buildNodeFromBlocks(`${parentId}_sub${idx + 1}`, "sub_question", sg.label, sg.blocks),
  );
}

/**
 * Deterministic hierarchical question grouper producing a clean 3-level tree:
 * `section` (optional) → `question` (with per-column multi-bbox support) → `sub_question`.
 */
export function groupBlocksDeterministic(
  orderedBlocks: readonly AtomicBlock[],
  options: { enableOcr?: boolean } = {},
): DeterministicGroupResult {
  if (
    orderedBlocks.some((block) => !isValidBbox(block.bbox) || !Number.isFinite(block.confidence))
  ) {
    throw new RangeError("Invalid block geometry or confidence");
  }
  const topNodes: QuestionNode[] = [];
  const ignoredBlockIds: string[] = [];

  let currentSection: QuestionNode | null = null;
  let currentLabel: string | null = null;
  let currentBlocks: AtomicBlock[] = [];
  let qCounter = 0;
  let secCounter = 0;
  let seenSectionOrQuestion = false;
  let noticeLinesLeft = 0;

  const pushQuestionNode = (qNode: QuestionNode) => {
    if (currentSection) {
      currentSection.children.push(qNode);
    } else {
      topNodes.push(qNode);
    }
  };

  const flushQuestion = () => {
    if (currentBlocks.length === 0) return;
    qCounter += 1;
    const id = `Q${qCounter}`;
    const label = currentLabel ?? id;
    const subChildren = extractSubQuestionChildren(id, currentBlocks);
    pushQuestionNode(buildNodeFromBlocks(id, "question", label, currentBlocks, subChildren));
    currentLabel = null;
    currentBlocks = [];
  };

  const inferredPageW = Math.max(...orderedBlocks.map((b) => b.bbox[2]), 1);
  const inferredPageH = Math.max(...orderedBlocks.map((b) => b.bbox[3]), 1);
  let leftSealCutX = -1;
  let rightSealCutX = Infinity;
  if (orderedBlocks.length >= 4) {
    for (const b of orderedBlocks) {
      const bw = b.bbox[2] - b.bbox[0];
      if (!BINDING_MARGIN_RE.test(b.text.trim())) continue;
      if (b.bbox[2] <= inferredPageW * 0.14 && bw <= inferredPageW * 0.08) {
        leftSealCutX = Math.max(leftSealCutX, b.bbox[2]);
      } else if (b.bbox[0] >= inferredPageW * 0.86 && bw <= inferredPageW * 0.08) {
        rightSealCutX = Math.min(rightSealCutX, b.bbox[0]);
      }
    }
  }
  const firstSecBlock = orderedBlocks.find(
    (b) =>
      b.blockType !== "figure" &&
      FIRST_SECTION_HEADING_RE.test(b.text.trim()) &&
      b.bbox[1] <= inferredPageH * 0.55 &&
      b.bbox[0] < inferredPageW * 0.55,
  );

  for (const blk of orderedBlocks) {
    if (
      blk.blockType === "header" ||
      blk.blockType === "footer" ||
      (leftSealCutX > 0 && blk.bbox[2] <= leftSealCutX + 4) ||
      (rightSealCutX < Infinity && blk.bbox[0] >= rightSealCutX - 4)
    ) {
      ignoredBlockIds.push(blk.id);
      continue;
    }

    const text = blk.text.trim();
    if (
      options.enableOcr === false &&
      !text &&
      (blk.blockType === "title" || blk.blockType === "text")
    ) {
      flushQuestion();
      seenSectionOrQuestion = true;
    }
    const isChoice = CHOICE_OPTION_RE.test(text);
    const isSubq = SUBQUESTION_RE.test(text);
    const isGraphicBanner =
      blk.blockType === "figure" &&
      text.length > 0 &&
      text.length <= 80 &&
      blk.bbox[3] - blk.bbox[1] <= 180;
    const isSection =
      !isChoice &&
      !isSubq &&
      SECTION_HEADER_RE.test(text) &&
      (blk.blockType !== "figure" || isGraphicBanner);

    // Filter exam cover titles, badges, chapter headings, and notice rules before first section/question
    if (!seenSectionOrQuestion) {
      const aboveFirstSecSameCol =
        firstSecBlock !== undefined &&
        blk.id !== firstSecBlock.id &&
        blk.bbox[3] <= firstSecBlock.bbox[1] + 12 &&
        (firstSecBlock.columnIndex === undefined ||
          blk.columnIndex === undefined ||
          blk.columnIndex === firstSecBlock.columnIndex);
      // Only a short run of ambiguous prose belongs to a notice. Numbered
      // items start questions unless they explicitly describe exam rules.
      const noticeLine =
        noticeLinesLeft > 0 &&
        (NOTICE_INSTRUCTION_RE.test(text) ||
          (text.length < 180 && !TOP_LEVEL_ARABIC_Q_RE.test(text) && !QUESTION_CUE_RE.test(text)));
      if (isSection) {
        seenSectionOrQuestion = true;
        noticeLinesLeft = 0;
      } else if (
        aboveFirstSecSameCol ||
        (blk.blockType !== "figure" &&
          (EXAM_PREAMBLE_CUE_RE.test(text) ||
            /^\d+\.\d+(?:\.\d+)?\s+/.test(text) ||
            (blk.blockType === "title" && !TOP_LEVEL_ARABIC_Q_RE.test(text)) ||
            noticeLine))
      ) {
        if (/注意事项/.test(text)) {
          noticeLinesLeft = 6;
        } else if (noticeLinesLeft > 0) {
          noticeLinesLeft -= 1;
        }
        ignoredBlockIds.push(blk.id);
        continue;
      }
    }

    if (isSection) {
      flushQuestion();
      seenSectionOrQuestion = true;
      noticeLinesLeft = 0;
      secCounter += 1;
      const cleanLabel =
        text
          .replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+/, "")
          .split("\n")[0]
          ?.slice(0, 32) ?? `Section ${secCounter}`;
      const secNode = buildNodeFromBlocks(`S${secCounter}`, "section", cleanLabel, [blk]);
      topNodes.push(secNode);
      currentSection = secNode;
      continue;
    }

    const arabicMatch = !isChoice && !isSubq ? TOP_LEVEL_ARABIC_Q_RE.exec(text) : null;
    if (arabicMatch && blk.blockType !== "figure") {
      const qNum = Number.parseInt(arabicMatch[1] ?? "0", 10);
      if (qNum > 0 && qNum <= 200) {
        flushQuestion();
        seenSectionOrQuestion = true;
        noticeLinesLeft = 0;
        currentLabel = `第${qNum}题`;
        currentBlocks = [blk];
        continue;
      }
    }

    if (currentBlocks.length === 0) {
      seenSectionOrQuestion = true;
      currentLabel = `Q${qCounter + 1}`;
    }
    currentBlocks.push(blk);
  }

  flushQuestion();

  return { nodes: topNodes, ignoredBlockIds };
}
