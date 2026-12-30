import { unionBboxes } from "./geometry.js";
import type { AtomicBlock, BBox, QuestionNode } from "./types.js";

/**
 * Matches top-level Arabic question starts including workbook style `6（综合与实践）`.
 */
const TOP_LEVEL_ARABIC_Q_RE =
  /^\s*(?:[（(]\s*[A-Za-z]?\s*[)）]?\s*)?(\d{1,3})\s*(?:([、.．)）])|(?=[（(【\[]))(?!\d)/;

/**
 * Matches standard exam sections (`一、选择题`, `第Ⅰ卷`) AND Chinese workbook module /
 * knowledge-point banners (`知识点一 ...`, `基础培优题`, `能力提升题`, `拓展延伸`).
 */
const SECTION_HEADER_RE =
  /^\s*(?:[一二三四五六七八九十]+[、.．]|第\s*[一二三四五六七八九十\d]+\s*[部分节大题]|知识点\s*[一二三四五六七八九十\d]+|.{0,3}(?:基础|能力|素养|综合|拓展|真题|高频|重难)(?:培优|提升|巩固|过关|演练|训练|探究|突破)题?)/;

const WORKBOOK_SUBTITLE_RE =
  /^\s*(?:挖掘教材|高于教材|一题两用|综合应用|提升能力|基础设问|延展设问|思维拓展|知识梳理)/;

const CHOICE_OPTION_RE = /^\s*[A-H]\s*[.、．)）](?!\s*\d{1,2}\s*[.、．])/;
const SUBQUESTION_RE = /^\s*(?:[（(]\s*(\d{1,3})\s*[)）]|([①②③④⑤⑥⑦⑧⑨⑩]))/;

const EXAM_PREAMBLE_CUE_RE =
  /(?:注意事项|考试时间|满分\s*\d+|本试卷共|答题卡|准考证号|试卷类型|机密★|启用前|统一模拟考试|招生全国统一考试|期末考试|期中考试|联考|姓名[：:]|班级[：:]|考号[：:]|座位号|绝密★|请将答案|不得在草稿纸|考试结束后|第[一二三四五六七八九十\d]+章)/;

export interface DeterministicGroupResult {
  nodes: QuestionNode[];
  ignoredBlockIds: string[];
}

/**
 * Computes per-column union bounding boxes so cross-column questions produce
 * clean separate fragments (`[col0Box, col1Box]`) instead of one giant page-wide rectangle.
 */
function buildPerColumnBboxes(blocks: readonly AtomicBlock[]): BBox[] {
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
  const figureBboxes: BBox[] = blocks
    .filter((b) => b.blockType === "figure")
    .map((b) => b.bbox);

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
): DeterministicGroupResult {
  const topNodes: QuestionNode[] = [];
  const ignoredBlockIds: string[] = [];

  let currentSection: QuestionNode | null = null;
  let currentLabel: string | null = null;
  let currentBlocks: AtomicBlock[] = [];
  let qCounter = 0;
  let secCounter = 0;
  let seenSectionOrQuestion = false;
  let inNoticePreamble = false;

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

  for (const blk of orderedBlocks) {
    if (blk.blockType === "header" || blk.blockType === "footer") {
      ignoredBlockIds.push(blk.id);
      continue;
    }

    const text = blk.text.trim();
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

    // Filter exam cover titles, chapter headings, and notice rules before first section/question
    if (!seenSectionOrQuestion) {
      if (isSection) {
        seenSectionOrQuestion = true;
        inNoticePreamble = false;
      } else if (
        blk.blockType !== "figure" &&
        (EXAM_PREAMBLE_CUE_RE.test(text) ||
          /^\d+\.\d+(?:\.\d+)?\s+/.test(text) ||
          (blk.blockType === "title" && !TOP_LEVEL_ARABIC_Q_RE.test(text)) ||
          (inNoticePreamble && text.length < 180))
      ) {
        if (/注意事项/.test(text)) {
          inNoticePreamble = true;
        }
        ignoredBlockIds.push(blk.id);
        continue;
      }
    }

    if (isSection) {
      flushQuestion();
      seenSectionOrQuestion = true;
      inNoticePreamble = false;
      secCounter += 1;
      const cleanLabel = text
        .replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+/, "")
        .split("\n")[0]
        ?.slice(0, 32) ?? `Section ${secCounter}`;
      const secNode = buildNodeFromBlocks(`S${secCounter}`, "section", cleanLabel, [blk]);
      topNodes.push(secNode);
      currentSection = secNode;
      continue;
    }

    // Attach short workbook banner taglines (`挖掘教材，高于教材`, `一题两用...`) to the active section
    // rather than spawning a fake question node before Question 1.
    if (
      currentBlocks.length === 0 &&
      currentSection !== null &&
      blk.blockType !== "figure" &&
      WORKBOOK_SUBTITLE_RE.test(text)
    ) {
      currentSection.blockIds.push(blk.id);
      currentSection.bboxes = buildPerColumnBboxes([
        ...orderedBlocks.filter((b) => currentSection?.blockIds.includes(b.id)),
      ]);
      currentSection.text = [currentSection.text, text].filter(Boolean).join("\n");
      continue;
    }

    const arabicMatch = !isChoice && !isSubq ? TOP_LEVEL_ARABIC_Q_RE.exec(text) : null;
    if (arabicMatch && blk.blockType !== "figure") {
      const qNum = Number.parseInt(arabicMatch[1] ?? "0", 10);
      if (qNum > 0 && qNum <= 200) {
        flushQuestion();
        seenSectionOrQuestion = true;
        inNoticePreamble = false;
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
