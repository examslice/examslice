import type { AtomicBlock } from "./types.js";

interface ColumnSplit {
  splitX: number;
  leftCount: number;
  rightCount: number;
  crossingBodyCount: number;
  gutterWidth: number;
}

/**
 * Finds the best vertical whitespace gutter `splitX` in `[0.32*W, 0.74*W]` so both symmetric
 * (`50/50`) and asymmetric (`65/35`, `35/65`, e.g. main-column + side-exercise) two-column
 * layouts are detected cleanly without breaking single-column pages with side-by-side options.
 */
function detectTwoColumnSplit(
  blocks: readonly AtomicBlock[],
  pageWidth: number,
): ColumnSplit | null {
  const fullWidthThreshold = pageWidth * 0.65;
  const bodyBlocks = blocks.filter(
    (b) => b.blockType !== "header" && b.blockType !== "footer",
  );
  if (bodyBlocks.length < 4 || pageWidth <= 0) {
    return null;
  }

  // Collect candidate vertical split lines: 0.50*W plus every horizontal gap midpoint in [0.32W, 0.74W]
  const minSplit = pageWidth * 0.32;
  const maxSplit = pageWidth * 0.74;
  const candidates = new Set<number>([pageWidth * 0.5]);
  for (let p = 32; p <= 74; p += 2) {
    candidates.add((pageWidth * p) / 100);
  }
  const sortedByX2 = [...bodyBlocks].sort((a, b) => a.bbox[2] - b.bbox[2]);
  for (const b of sortedByX2) {
    const rightEdge = b.bbox[2];
    if (rightEdge >= minSplit - pageWidth * 0.04 && rightEdge <= maxSplit) {
      candidates.add(rightEdge + pageWidth * 0.01);
    }
  }

  let best: ColumnSplit | null = null;
  let bestScore = -Infinity;

  for (const splitX of candidates) {
    if (splitX < minSplit || splitX > maxSplit) continue;

    let leftCount = 0;
    let rightCount = 0;
    let crossingBodyCount = 0;
    let maxLeftX2 = 0;
    let minRightX1 = pageWidth;
    let leftMinY = Infinity;
    let leftMaxY = -Infinity;
    let rightMinY = Infinity;
    let rightMaxY = -Infinity;

    for (const blk of bodyBlocks) {
      const w = blk.bbox[2] - blk.bbox[0];
      const crosses =
        blk.bbox[0] < splitX - pageWidth * 0.035 && blk.bbox[2] > splitX + pageWidth * 0.035;
      if (crosses && blk.blockType !== "title") {
        crossingBodyCount += 1;
        continue;
      }
      if (w >= fullWidthThreshold && crosses) {
        continue;
      }
      if (blk.bbox[2] <= splitX + pageWidth * 0.035) {
        leftCount += 1;
        if (blk.bbox[2] > maxLeftX2) maxLeftX2 = blk.bbox[2];
        if (blk.bbox[1] < leftMinY) leftMinY = blk.bbox[1];
        if (blk.bbox[3] > leftMaxY) leftMaxY = blk.bbox[3];
      } else if (blk.bbox[0] >= splitX - pageWidth * 0.035) {
        rightCount += 1;
        if (blk.bbox[0] < minRightX1) minRightX1 = blk.bbox[0];
        if (blk.bbox[1] < rightMinY) rightMinY = blk.bbox[1];
        if (blk.bbox[3] > rightMaxY) rightMaxY = blk.bbox[3];
      }
    }

    if (leftCount < 2 || rightCount < 2) continue;
    const maxAllowedCross = Math.max(1, Math.floor((leftCount + rightCount) * 0.14));
    if (crossingBodyCount > maxAllowedCross) continue;

    // Require meaningful vertical overlap between left and right columns
    const overlapY = Math.min(leftMaxY, rightMaxY) - Math.max(leftMinY, rightMinY);
    const totalY = Math.max(leftMaxY, rightMaxY) - Math.min(leftMinY, rightMinY);
    if (totalY <= 0 || overlapY / totalY < 0.2) continue;

    const gutterWidth = Math.max(0, minRightX1 - maxLeftX2);
    // Prefer zero crossings, balanced columns, clean positive gutter, and slight preference for center when tied
    const centerPenalty = Math.abs(splitX / pageWidth - 0.5) * 4;
    const score =
      (leftCount + rightCount) * 2.0 -
      crossingBodyCount * 8.0 +
      Math.min(gutterWidth / pageWidth, 0.08) * 60.0 -
      centerPenalty;

    if (score > bestScore) {
      bestScore = score;
      best = {
        splitX: gutterWidth > 0 ? (maxLeftX2 + minRightX1) * 0.5 : splitX,
        leftCount,
        rightCount,
        crossingBodyCount,
        gutterWidth,
      };
    }
  }

  return best;
}

/**
 * Detects whether a page uses a symmetric or asymmetric two-column layout (guarding against
 * single-column pages with side-by-side A/B/C/D options) and assigns deterministic reading order.
 */
export function assignColumnsAndOrder(
  blocks: readonly AtomicBlock[],
  pageWidth: number,
): AtomicBlock[] {
  if (blocks.length === 0) {
    return [];
  }

  const split = detectTwoColumnSplit(blocks, pageWidth);
  const isTwoColumn = split !== null;
  const splitX = split?.splitX ?? pageWidth * 0.5;
  const fullWidthThreshold = pageWidth * 0.65;

  const annotated = blocks.map((blk) => {
    const w = blk.bbox[2] - blk.bbox[0];
    let columnIndex = 0;
    if (isTwoColumn) {
      const crossesGutter =
        blk.bbox[0] < splitX - pageWidth * 0.035 && blk.bbox[2] > splitX + pageWidth * 0.035;
      const isSpanning = (w >= fullWidthThreshold && crossesGutter) || crossesGutter;
      if (isSpanning) {
        columnIndex = -1;
      } else {
        const cx = (blk.bbox[0] + blk.bbox[2]) * 0.5;
        columnIndex = cx < splitX ? 0 : 1;
      }
    }
    return { ...blk, columnIndex };
  });

  annotated.sort((a, b) => {
    if (isTwoColumn) {
      const aCol = a.columnIndex ?? 0;
      const bCol = b.columnIndex ?? 0;
      const aSpan = aCol < 0;
      const bSpan = bCol < 0;
      if (aSpan && !bSpan) {
        if (a.bbox[3] <= b.bbox[1] + 12) return -1;
        if (a.bbox[1] >= b.bbox[3] - 12) return 1;
        return -1;
      }
      if (bSpan && !aSpan) {
        if (b.bbox[3] <= a.bbox[1] + 12) return 1;
        if (b.bbox[1] >= a.bbox[3] - 12) return -1;
        return 1;
      }
      if (aCol !== bCol) return aCol - bCol;
    }
    const yDiff = a.bbox[1] - b.bbox[1];
    if (Math.abs(yDiff) > 6) return yDiff;
    return a.bbox[0] - b.bbox[0];
  });

  return annotated.map((blk, idx) => ({
    ...blk,
    readingOrder: idx,
  }));
}
