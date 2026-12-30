import { bboxArea, bboxIoa, unionBboxes } from "./geometry.js";
import type { AtomicBlock, BBox } from "./types.js";

export interface OcrLine {
  bbox: BBox;
  text: string;
  confidence: number;
}

/**
 * Matches top-level Arabic question starts, including bold workbook numbering followed
 * directly by parenthesized tags like `6（综合与实践）` or `4（教材P7变式）`.
 */
const TOP_LEVEL_ARABIC_Q_RE =
  /^\s*(?:[（(]\s*[A-Za-z]?\s*[)）]?\s*)?(\d{1,3})\s*(?:([、.．)）])|(?=[（(【\[]))(?!\d)/;
const CHOICE_OPTION_RE = /^\s*[A-H]\s*[.、．)）](?!\s*\d{1,2}\s*[.、．])/;
const SUBQUESTION_RE = /^\s*(?:[（(]\s*\d{1,3}\s*[)）]|[①②③④⑤⑥⑦⑧⑨⑩])/;
const SECTION_START_RE =
  /^\s*(?:[一二三四五六七八九十]+[、.．]|第\s*[一二三四五六七八九十\d]+\s*[部分节大题]|知识点\s*[一二三四五六七八九十\d]+|.{0,3}(?:基础|能力|素养|综合|拓展|真题|高频|重难)(?:培优|提升|巩固|过关|演练|训练|探究|突破)题?)/;

function medianLineHeight(lines: readonly OcrLine[]): number {
  const heights = lines
    .map((l) => l.bbox[3] - l.bbox[1])
    .filter((h) => h >= 6 && h <= 160)
    .sort((a, b) => a - b);
  if (heights.length === 0) return 24;
  return heights[Math.floor(heights.length / 2)] ?? 24;
}

function groupLinesIntoVisualRows(lines: readonly OcrLine[], medianH: number): OcrLine[][] {
  const sorted = [...lines].sort((a, b) => {
    const cyA = (a.bbox[1] + a.bbox[3]) * 0.5;
    const cyB = (b.bbox[1] + b.bbox[3]) * 0.5;
    if (Math.abs(cyA - cyB) <= medianH * 0.48) {
      return a.bbox[0] - b.bbox[0];
    }
    return cyA - cyB;
  });

  const rows: OcrLine[][] = [];
  for (const ln of sorted) {
    const cy = (ln.bbox[1] + ln.bbox[3]) * 0.5;
    const lastRow = rows[rows.length - 1];
    if (lastRow && lastRow.length > 0) {
      const rowCy =
        lastRow.reduce((acc, item) => acc + (item.bbox[1] + item.bbox[3]) * 0.5, 0) /
        lastRow.length;
      if (Math.abs(cy - rowCy) <= medianH * 0.52) {
        lastRow.push(ln);
        continue;
      }
    }
    rows.push([ln]);
  }
  for (const row of rows) {
    row.sort((a, b) => a.bbox[0] - b.bbox[0]);
  }
  return rows;
}

/**
 * Drops inline `formula` / `other` layout boxes that are almost completely contained
 * inside a `text` / `title` / `caption` block so OCR lines are never duplicated.
 */
function deduplicateContainedLayoutBlocks(blocks: readonly AtomicBlock[]): AtomicBlock[] {
  return blocks.filter((blk, idx) => {
    if (blk.blockType === "figure" || blk.blockType === "table") {
      return true;
    }
    const blkArea = bboxArea(blk.bbox);
    for (let j = 0; j < blocks.length; j += 1) {
      if (j === idx) continue;
      const other = blocks[j];
      if (!other) continue;
      if (other.blockType === "figure" || other.blockType === "table") continue;
      const otherArea = bboxArea(other.bbox);
      if (otherArea > blkArea * 1.15 && bboxIoa(blk.bbox, other.bbox) >= 0.82) {
        // Inline formula or sub-text box inside a larger text/title block -> drop redundant child box
        return false;
      }
    }
    return true;
  });
}

function blockTypePriority(bt: AtomicBlock["blockType"]): number {
  if (bt === "text" || bt === "title" || bt === "caption") return 3;
  if (bt === "table" || bt === "formula") return 2;
  if (bt === "header" || bt === "footer") return 1;
  return 0; // figure / other
}

/**
 * Attaches each OCR line 1-to-1 to its best-matching layout block (preventing duplicate text)
 * and applies vertical line-level anti-merge splitting on top-level questions, section banners,
 * and explicit sub-question boundaries so nesting can be constructed cleanly downstream.
 */
export function attachOcrAndSplitMergedBlocks(
  layoutBlocks: readonly AtomicBlock[],
  ocrLines: readonly OcrLine[],
  enableAntiMergeSplit = true,
): AtomicBlock[] {
  if (layoutBlocks.length === 0) {
    return ocrLines.map((ln, idx) => ({
      id: `B${idx + 1}`,
      blockType: "text",
      bbox: ln.bbox,
      text: ln.text,
      confidence: ln.confidence,
    }));
  }

  const dedupedLayout = deduplicateContainedLayoutBlocks(layoutBlocks);
  const medianH = medianLineHeight(ocrLines);

  // Assign each OCR line to AT MOST ONE best layout block (1-to-1) to eliminate duplicate text.
  const linesByBlock = new Map<number, OcrLine[]>();
  const usedLineIdx = new Set<number>();

  for (let i = 0; i < ocrLines.length; i += 1) {
    const ln = ocrLines[i];
    if (!ln) continue;
    let bestBlkIdx = -1;
    let bestScore = 0;

    for (let bIdx = 0; bIdx < dedupedLayout.length; bIdx += 1) {
      const blk = dedupedLayout[bIdx];
      if (!blk) continue;
      const ioa = bboxIoa(ln.bbox, blk.bbox);
      if (ioa < 0.45) continue;
      const score = ioa + blockTypePriority(blk.blockType) * 0.05;
      if (score > bestScore) {
        bestScore = score;
        bestBlkIdx = bIdx;
      }
    }

    if (bestBlkIdx >= 0) {
      usedLineIdx.add(i);
      const list = linesByBlock.get(bestBlkIdx) ?? [];
      list.push(ln);
      linesByBlock.set(bestBlkIdx, list);
    }
  }

  const out: AtomicBlock[] = [];
  let seq = 0;

  for (let bIdx = 0; bIdx < dedupedLayout.length; bIdx += 1) {
    const blk = dedupedLayout[bIdx];
    if (!blk) continue;
    const contained = linesByBlock.get(bIdx) ?? [];

    if (contained.length === 0) {
      seq += 1;
      out.push({ ...blk, id: `B${seq}` });
      continue;
    }

    const rows = groupLinesIntoVisualRows(contained, medianH);
    const shouldTrySplit =
      enableAntiMergeSplit &&
      (blk.blockType === "text" || blk.blockType === "title") &&
      rows.length >= 2;

    if (!shouldTrySplit) {
      seq += 1;
      const text = rows.map((r) => r.map((l) => l.text.trim()).join(" ")).join("\n");
      out.push({ ...blk, id: `B${seq}`, text: text || blk.text });
      continue;
    }

    const blockLeftX = Math.min(...contained.map((l) => l.bbox[0]));
    const leftMarginTol = Math.max(medianH * 1.5, 28);
    const groups: OcrLine[][] = [];
    let currentGroup: OcrLine[] = [];
    let prevQNum: number | null = null;

    for (let rIdx = 0; rIdx < rows.length; rIdx += 1) {
      const row = rows[rIdx];
      if (!row || row.length === 0) continue;
      const joined = row.map((l) => l.text.trim()).join(" ").trim();
      const firstLine = row[0];
      const rowLeftX = firstLine ? firstLine.bbox[0] : blockLeftX;
      const isChoice = CHOICE_OPTION_RE.test(joined);
      const isSubq = SUBQUESTION_RE.test(joined);
      const isSection = !isChoice && !isSubq && SECTION_START_RE.test(joined);
      const arabicMatch = !isChoice && !isSubq ? TOP_LEVEL_ARABIC_Q_RE.exec(joined) : null;
      const candNum = arabicMatch ? Number.parseInt(arabicMatch[1] ?? "0", 10) : null;

      let startsNew = false;
      if (rIdx > 0 && !isChoice) {
        if (isSection) {
          startsNew = true;
        } else if (isSubq && rowLeftX - blockLeftX <= leftMarginTol * 1.4) {
          // Split explicit `(1)` / `(2)` / `①` into separate child-ready blocks;
          // `groupBlocksDeterministic` nests them under the parent question's `children`.
          startsNew = true;
        } else if (
          candNum !== null &&
          candNum > 0 &&
          candNum <= 200 &&
          rowLeftX - blockLeftX <= leftMarginTol
        ) {
          if (prevQNum === null || (candNum > prevQNum && candNum <= prevQNum + 15)) {
            startsNew = true;
          }
        }
      }

      if (startsNew && currentGroup.length > 0) {
        groups.push(currentGroup);
        currentGroup = [...row];
      } else {
        currentGroup.push(...row);
      }

      if (candNum !== null && candNum > 0 && candNum <= 200 && !isChoice && !isSubq) {
        if (rIdx === 0 || startsNew) {
          prevQNum = candNum;
        }
      } else if (isSection) {
        prevQNum = null;
      }
    }

    if (currentGroup.length > 0) {
      groups.push(currentGroup);
    }

    if (groups.length <= 1) {
      seq += 1;
      const text = rows.map((r) => r.map((l) => l.text.trim()).join(" ")).join("\n");
      out.push({ ...blk, id: `B${seq}`, text: text || blk.text });
      continue;
    }

    for (const grp of groups) {
      const mergedBox = unionBboxes(grp.map((l) => l.bbox));
      if (!mergedBox) continue;
      const grpRows = groupLinesIntoVisualRows(grp, medianH);
      const grpText = grpRows.map((r) => r.map((l) => l.text.trim()).join(" ")).join("\n");
      seq += 1;
      out.push({
        id: `B${seq}`,
        blockType: SECTION_START_RE.test(grpText) ? "title" : "text",
        bbox: mergedBox,
        text: grpText,
        confidence: blk.confidence,
      });
    }
  }

  // Recover high-confidence OCR lines outside all layout boxes
  for (let i = 0; i < ocrLines.length; i += 1) {
    if (usedLineIdx.has(i)) continue;
    const ln = ocrLines[i];
    if (!ln || !ln.text.trim() || ln.confidence < 0.5) continue;
    seq += 1;
    out.push({
      id: `B${seq}`,
      blockType: "text",
      bbox: ln.bbox,
      text: ln.text.trim(),
      confidence: ln.confidence,
    });
  }

  return out;
}
