import { unionBboxes } from "./geometry.js";
import type { AtomicBlock, BBox, QuestionNode } from "./types.js";

const TOP_LEVEL_ARABIC_Q_RE =
  /^\s*(?:[（(]\s*[A-Za-z]?\s*[)）]?\s*)?(\d{1,3})\s*([、.．)）])(?!\d)/;
const SECTION_HEADER_RE =
  /^\s*(?:[一二三四五六七八九十]+[、.．]|第\s*[一二三四五六七八九十\d]+\s*[部分节大题])/;
const CHOICE_OPTION_RE = /^\s*[A-H]\s*[.、．)）](?!\s*\d{1,2}\s*[.、．])/;
const SUBQUESTION_RE = /^\s*(?:[（(]\s*\d{1,3}\s*[)）]|[①②③④⑤⑥⑦⑧⑨⑩])/;

/**
 * Common exam cover/header/notice cues that appear BEFORE the first section or question
 * and should not be misclassified as questions.
 */
const EXAM_PREAMBLE_CUE_RE =
  /(?:注意事项|考试时间|满分\s*\d+|本试卷共|答题卡|准考证号|试卷类型|机密★|启用前|统一模拟考试|招生全国统一考试|期末考试|期中考试|联考|姓名[：:]|班级[：:]|考号[：:]|座位号|绝密★|请将答案|不得在草稿纸|考试结束后)/;

export interface DeterministicGroupResult {
  nodes: QuestionNode[];
  ignoredBlockIds: string[];
}

function buildQuestionNode(
  id: string,
  nodeType: QuestionNode["nodeType"],
  label: string,
  blocks: readonly AtomicBlock[],
): QuestionNode {
  const merged = unionBboxes(blocks.map((b) => b.bbox));
  const figureBboxes: BBox[] = blocks
    .filter((b) => b.blockType === "figure")
    .map((b) => b.bbox);

  return {
    id,
    nodeType,
    label,
    blockIds: blocks.map((b) => b.id),
    sharedRefIds: [],
    bboxes: merged ? [merged] : [],
    figureBboxes,
    text: blocks
      .map((b) => b.text.trim())
      .filter(Boolean)
      .join("\n"),
    children: [],
  };
}

/**
 * Baseline zero-VLM deterministic question grouper.
 * Filters exam cover/notice preambles before the first section/question,
 * and groups ordered atomic blocks into sections and top-level questions.
 */
export function groupBlocksDeterministic(
  orderedBlocks: readonly AtomicBlock[],
): DeterministicGroupResult {
  const nodes: QuestionNode[] = [];
  const ignoredBlockIds: string[] = [];

  let currentLabel: string | null = null;
  let currentBlocks: AtomicBlock[] = [];
  let qCounter = 0;
  let secCounter = 0;
  let seenSectionOrQuestion = false;
  let inNoticePreamble = false;

  const flushQuestion = () => {
    if (currentBlocks.length === 0) return;
    qCounter += 1;
    const label = currentLabel ?? `Q${qCounter}`;
    nodes.push(buildQuestionNode(`Q${qCounter}`, "question", label, currentBlocks));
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
    const isSection =
      !isChoice && !isSubq && SECTION_HEADER_RE.test(text) && blk.blockType !== "figure";

    // Filter exam cover titles and "注意事项：1. ... 2. ..." numbered rules before the first section.
    if (!seenSectionOrQuestion) {
      if (isSection) {
        seenSectionOrQuestion = true;
        inNoticePreamble = false;
      } else if (
        blk.blockType !== "figure" &&
        (EXAM_PREAMBLE_CUE_RE.test(text) ||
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
      nodes.push(buildQuestionNode(`S${secCounter}`, "section", text.slice(0, 32), [blk]));
      continue;
    }

    const arabicMatch = !isChoice && !isSubq ? TOP_LEVEL_ARABIC_Q_RE.exec(text) : null;
    if (arabicMatch && blk.blockType !== "figure") {
      flushQuestion();
      seenSectionOrQuestion = true;
      inNoticePreamble = false;
      currentLabel = `第${arabicMatch[1]}题`;
      currentBlocks = [blk];
      continue;
    }

    if (currentBlocks.length === 0) {
      seenSectionOrQuestion = true;
      currentLabel = `Q${qCounter + 1}`;
    }
    currentBlocks.push(blk);
  }

  flushQuestion();

  return { nodes, ignoredBlockIds };
}
