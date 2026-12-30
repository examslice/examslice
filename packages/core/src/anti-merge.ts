import { bboxIoa, unionBboxes } from "./geometry.js";
import type { AtomicBlock, BBox } from "./types.js";

export interface OcrLine {
  bbox: BBox;
  text: string;
  confidence: number;
}

const TOP_LEVEL_ARABIC_Q_RE =
  /^\s*(?:[（(]\s*[A-Za-z]?\s*[)）]?\s*)?(\d{1,3})\s*([、.．)）])(?!\d)/;
const CHOICE_OPTION_RE = /^\s*[A-H]\s*[.、．)）](?!\s*\d{1,2}\s*[.、．])/;
const SUBQUESTION_RE = /^\s*(?:[（(]\s*\d{1,3}\s*[)）]|[①②③④⑤⑥⑦⑧⑨⑩])/;
const SECTION_START_RE =
  /^\s*(?:[一二三四五六七八九十]+[、.．]|第\s*[一二三四五六七八九十\d]+\s*[部分节大题])/;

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
 * Attaches OCR lines to detected layout blocks and applies basic vertical line-level
 * anti-merge splitting when an oversized `text` / `title` block contains multiple
 * monotonic top-level Arabic questions (refusing to split on options or sub-questions).
 */
export function attachOcrAndSplitMergedBlocks(
  layoutBlocks: readonly AtomicBlock[],
  ocrLines: readonly OcrLine[],
  enableAntiMergeSplit = true,
): AtomicBlock[] {
  if (layoutBlocks.length === 0) {
    // Fallback: synthesize atomic blocks directly from OCR lines when layout yields nothing
    return ocrLines.map((ln, idx) => ({
      id: `B${idx + 1}`,
      blockType: "text",
      bbox: ln.bbox,
      text: ln.text,
      confidence: ln.confidence,
    }));
  }

  const medianH = medianLineHeight(ocrLines);
  const usedLineIdx = new Set<number>();
  const out: AtomicBlock[] = [];
  let seq = 0;

  for (const blk of layoutBlocks) {
    const contained: OcrLine[] = [];
    for (let i = 0; i < ocrLines.length; i += 1) {
      const ln = ocrLines[i];
      if (!ln) continue;
      if (bboxIoa(ln.bbox, blk.bbox) >= 0.45) {
        contained.push(ln);
        usedLineIdx.add(i);
      }
    }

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
    const leftMarginTol = Math.max(medianH * 1.4, 24);
    const groups: OcrLine[][] = [];
    let currentGroup: OcrLine[] = [];
    let prevQNum: number | null = null;

    for (let rIdx = 0; rIdx < rows.length; rIdx += 1) {
      const row = rows[rIdx];
      if (!row || row.length === 0) continue;
      const joined = row.map((l) => l.text.trim()).join(" ").trim();
      const firstLine = row[0];
      const rowLeftX = firstLine ? firstLine.bbox[0] : blockLeftX;
      const isOptionOrSubq = CHOICE_OPTION_RE.test(joined) || SUBQUESTION_RE.test(joined);
      const isSection = !isOptionOrSubq && SECTION_START_RE.test(joined);
      const arabicMatch = !isOptionOrSubq ? TOP_LEVEL_ARABIC_Q_RE.exec(joined) : null;
      const candNum = arabicMatch ? Number.parseInt(arabicMatch[1] ?? "0", 10) : null;

      let startsNew = false;
      if (rIdx > 0 && !isOptionOrSubq) {
        if (isSection) {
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

      if (candNum !== null && candNum > 0 && candNum <= 200 && !isOptionOrSubq) {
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

  // Recover high-confidence OCR lines that fell outside all layout boxes (e.g. missed short stem/number)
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
