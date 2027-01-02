import { bboxArea, bboxIoa, isValidBbox, unionBboxes } from "./geometry.js";
import { SECTION_HEADER_RE } from "./grouping.js";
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
  /^\s*(?:[（(]\s*[A-Za-z]?\s*[)）]?\s*)?(\d{1,3})\s*(?:([、.．)）])|(?=[（(【[]))(?!\d)/;
const CHOICE_OPTION_RE = /^\s*[A-H]\s*[.、．)）](?!\s*\d{1,2}\s*[.、．])/;
const SUBQUESTION_RE = /^\s*(?:[（(]\s*\d{1,3}\s*[)）]|[①②③④⑤⑥⑦⑧⑨⑩])/;

function medianLineHeight(lines: readonly OcrLine[]): number {
  const heights = lines
    .filter((l) => isValidBbox(l.bbox))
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
    return cyA - cyB || a.bbox[0] - b.bbox[0] || a.bbox[1] - b.bbox[1];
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
    row.sort((a, b) => a.bbox[0] - b.bbox[0] || a.bbox[1] - b.bbox[1]);
  }
  return rows;
}

/**
 * 1) Drops giant false container boxes (e.g. a column-spanning figure/text box detected by
 *    DocLayout that wraps 2+ independent text/figure blocks across multiple questions).
 * 2) Drops inline `formula` / `other` layout boxes almost completely contained inside a
 *    `text` / `title` / `caption` block so OCR lines are never duplicated.
 */
function deduplicateContainedLayoutBlocks(blocks: readonly AtomicBlock[]): AtomicBlock[] {
  // Pass 1: suppress giant container boxes wrapping multiple substantive child blocks
  const withoutGiantWrappers = blocks.filter((blk, idx) => {
    if (blk.blockType === "table" || blk.blockType === "header" || blk.blockType === "footer") {
      return true;
    }
    const blkArea = bboxArea(blk.bbox);
    if (blkArea <= 0) return false;

    let containedSubstantive = 0;
    for (let j = 0; j < blocks.length; j += 1) {
      if (j === idx) continue;
      const inner = blocks[j];
      if (!inner) continue;
      // Ignore tiny inline formulas/other when counting substantive children inside a text block
      if (
        inner.blockType !== "text" &&
        inner.blockType !== "title" &&
        inner.blockType !== "figure" &&
        inner.blockType !== "table" &&
        inner.blockType !== "caption"
      ) {
        continue;
      }
      const innerArea = bboxArea(inner.bbox);
      if (innerArea > 0 && blkArea > innerArea * 1.6 && bboxIoa(inner.bbox, blk.bbox) >= 0.72) {
        containedSubstantive += 1;
      }
    }

    // A legitimate figure or formula never wraps >= 2 distinct text/figure/caption blocks;
    // a legitimate text block never wraps >= 3 distinct substantive blocks.
    if ((blk.blockType === "figure" || blk.blockType === "formula") && containedSubstantive >= 2) {
      return false;
    }
    if (containedSubstantive >= 3) {
      return false;
    }
    return true;
  });

  // Pass 2: drop redundant inline formula / sub-text boxes contained inside a larger text/title/formula block
  return withoutGiantWrappers.filter((blk, idx) => {
    if (blk.blockType === "figure" || blk.blockType === "table") {
      return true;
    }
    const blkArea = bboxArea(blk.bbox);
    const ioaThreshold = blk.blockType === "formula" ? 0.72 : 0.82;
    for (let j = 0; j < withoutGiantWrappers.length; j += 1) {
      if (j === idx) continue;
      const other = withoutGiantWrappers[j];
      if (!other) continue;
      if (other.blockType === "figure" || other.blockType === "table") continue;
      const otherArea = bboxArea(other.bbox);
      if (otherArea > blkArea * 1.15 && bboxIoa(blk.bbox, other.bbox) >= ioaThreshold) {
        // Inline formula or sub-text box inside a larger text/title/formula block -> drop redundant child box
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
    const out: AtomicBlock[] = [];
    for (const ln of ocrLines) {
      if (
        !ln ||
        !isValidBbox(ln.bbox) ||
        !Number.isFinite(ln.confidence) ||
        ln.confidence < 0.5 ||
        !ln.text.trim()
      ) {
        continue;
      }
      out.push({
        id: `B${out.length + 1}`,
        blockType: "text",
        bbox: ln.bbox,
        text: ln.text.trim(),
        confidence: ln.confidence,
      });
    }
    return out;
  }

  const dedupedLayout = deduplicateContainedLayoutBlocks(layoutBlocks);
  const medianH = medianLineHeight(ocrLines);

  // Assign each OCR line to AT MOST ONE best layout block (1-to-1) to eliminate duplicate text.
  const linesByBlock = new Map<number, OcrLine[]>();
  const usedLineIdx = new Set<number>();

  for (let i = 0; i < ocrLines.length; i += 1) {
    const ln = ocrLines[i];
    if (!ln || !isValidBbox(ln.bbox) || !Number.isFinite(ln.confidence)) continue;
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

  // Second pass: attach orphan OCR lines that sit horizontally inside and vertically adjacent
  // (e.g. stacked fraction numerators/superscripts protruding just above a text/formula block)
  // directly into that layout block so they never spawn phantom standalone blocks.
  const adjacentTolY = Math.max(medianH * 0.95, 22);
  for (let i = 0; i < ocrLines.length; i += 1) {
    if (usedLineIdx.has(i)) continue;
    const ln = ocrLines[i];
    if (!ln?.text.trim() || !isValidBbox(ln.bbox) || !Number.isFinite(ln.confidence)) continue;
    const lnW = Math.max(ln.bbox[2] - ln.bbox[0], 1);
    let bestBlkIdx = -1;
    let bestGap = Infinity;

    for (let bIdx = 0; bIdx < dedupedLayout.length; bIdx += 1) {
      const blk = dedupedLayout[bIdx];
      if (!blk) continue;
      if (blk.blockType !== "text" && blk.blockType !== "formula" && blk.blockType !== "title") {
        continue;
      }
      const horizOverlap = Math.min(ln.bbox[2], blk.bbox[2]) - Math.max(ln.bbox[0], blk.bbox[0]);
      if (horizOverlap < lnW * 0.6) continue;
      // Vertical gap (negative means slight vertical overlap)
      const vGap =
        ln.bbox[3] < blk.bbox[1]
          ? blk.bbox[1] - ln.bbox[3]
          : ln.bbox[1] > blk.bbox[3]
            ? ln.bbox[1] - blk.bbox[3]
            : 0;
      if (vGap <= adjacentTolY && vGap < bestGap) {
        bestGap = vGap;
        bestBlkIdx = bIdx;
      }
    }

    if (bestBlkIdx >= 0) {
      usedLineIdx.add(i);
      const list = linesByBlock.get(bestBlkIdx) ?? [];
      list.push(ln);
      linesByBlock.set(bestBlkIdx, list);
      const blk = dedupedLayout[bestBlkIdx];
      if (blk) {
        const expanded = unionBboxes([blk.bbox, ln.bbox]);
        if (expanded) {
          dedupedLayout[bestBlkIdx] = { ...blk, bbox: expanded };
        }
      }
    }
  }

  const out: AtomicBlock[] = [];
  let seq = 0;

  for (let bIdx = 0; bIdx < dedupedLayout.length; bIdx += 1) {
    const blk = dedupedLayout[bIdx];
    if (!blk) continue;
    const contained = linesByBlock.get(bIdx) ?? [];

    if (contained.length === 0) {
      // When OCR is active, drop ghost empty text/title/caption/formula boxes that received
      // zero OCR lines because their area overlaps real blocks (prevents phantom overlapping boxes).
      if (
        ocrLines.length > 0 &&
        !blk.text.trim() &&
        (blk.blockType === "text" ||
          blk.blockType === "title" ||
          blk.blockType === "caption" ||
          blk.blockType === "formula")
      ) {
        const overlapsRealBlock = dedupedLayout.some(
          (other, oIdx) =>
            oIdx !== bIdx &&
            (linesByBlock.get(oIdx)?.length ?? 0) > 0 &&
            (bboxIoa(other.bbox, blk.bbox) >= 0.3 || bboxIoa(blk.bbox, other.bbox) >= 0.3),
        );
        if (overlapsRealBlock) {
          continue;
        }
      }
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
      let tightBbox = blk.bbox;
      if (blk.blockType === "title" || blk.blockType === "text" || blk.blockType === "caption") {
        const ocrUnion = unionBboxes(contained.map((l) => l.bbox));
        if (ocrUnion) {
          const rawH = blk.bbox[3] - blk.bbox[1];
          const ocrH = Math.max(ocrUnion[3] - ocrUnion[1], 1);
          // Tighten grossly oversized DocLayout boxes that bleed vertically into neighboring questions
          if (rawH > ocrH * 1.8 && rawH - ocrH > 20) {
            tightBbox = ocrUnion;
          }
        }
      }
      out.push({ ...blk, id: `B${seq}`, bbox: tightBbox, text: text || blk.text });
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
      const joined = row
        .map((l) => l.text.trim())
        .join(" ")
        .trim();
      const firstLine = row[0];
      const rowLeftX = firstLine ? firstLine.bbox[0] : blockLeftX;
      const isChoice = CHOICE_OPTION_RE.test(joined);
      const isSubq = SUBQUESTION_RE.test(joined);
      const isSection = !isChoice && !isSubq && SECTION_HEADER_RE.test(joined);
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

      const curMinX =
        currentGroup.length > 0 ? Math.min(...currentGroup.map((l) => l.bbox[0])) : blockLeftX;
      if (startsNew && currentGroup.length > 0 && curMinX <= rowLeftX + leftMarginTol) {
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

    const formatRowsText = (rs: readonly OcrLine[][]): string => {
      // If row 0 is a narrow stacked-fraction numerator floating far right of row 1,
      // place row 1 first so the block's leading prefix (e.g. `(1)`) is preserved cleanly.
      if (rs.length >= 2 && rs[0]?.[0] && rs[1]?.[0]) {
        const r0x = rs[0][0].bbox[0];
        const r1x = rs[1][0].bbox[0];
        const r0Txt = rs[0].map((l) => l.text.trim()).join(" ");
        if (r0x > r1x + leftMarginTol && r0Txt.length <= 16) {
          const reordered = [rs[1], rs[0], ...rs.slice(2)];
          return reordered.map((r) => r.map((l) => l.text.trim()).join(" ")).join("\n");
        }
      }
      return rs.map((r) => r.map((l) => l.text.trim()).join(" ")).join("\n");
    };

    if (groups.length <= 1) {
      seq += 1;
      const text = formatRowsText(rows);
      out.push({ ...blk, id: `B${seq}`, text: text || blk.text });
      continue;
    }

    for (const grp of groups) {
      const mergedBox = unionBboxes(grp.map((l) => l.bbox));
      if (!mergedBox) continue;
      const grpRows = groupLinesIntoVisualRows(grp, medianH);
      const grpText = formatRowsText(grpRows);
      seq += 1;
      out.push({
        id: `B${seq}`,
        blockType: SECTION_HEADER_RE.test(grpText) ? "title" : "text",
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
    if (
      !ln?.text.trim() ||
      !isValidBbox(ln.bbox) ||
      !Number.isFinite(ln.confidence) ||
      ln.confidence < 0.5
    ) {
      continue;
    }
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
