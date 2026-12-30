import type { AtomicBlock } from "./types.js";

/**
 * Detects whether a page uses a genuine two-column layout (guarding against single-column
 * pages with side-by-side A/B/C/D options) and assigns deterministic reading order.
 */
export function assignColumnsAndOrder(
  blocks: readonly AtomicBlock[],
  pageWidth: number,
): AtomicBlock[] {
  if (blocks.length === 0) {
    return [];
  }

  const midX = pageWidth * 0.5;
  const fullWidthThreshold = pageWidth * 0.62;
  let leftCount = 0;
  let rightCount = 0;
  let crossingBodyCount = 0;

  for (const blk of blocks) {
    if (blk.blockType === "header" || blk.blockType === "footer") {
      continue;
    }
    const w = blk.bbox[2] - blk.bbox[0];
    const crossesCenter = blk.bbox[0] < midX - pageWidth * 0.06 && blk.bbox[2] > midX + pageWidth * 0.06;
    if (crossesCenter && blk.blockType !== "title") {
      crossingBodyCount += 1;
      continue;
    }
    if (w >= fullWidthThreshold) {
      continue;
    }
    if (blk.bbox[2] <= midX + pageWidth * 0.04) {
      leftCount += 1;
    } else if (blk.bbox[0] >= midX - pageWidth * 0.04) {
      rightCount += 1;
    }
  }

  // A genuine two-column page has balanced left/right columns and very few center-crossing body blocks.
  const isTwoColumn =
    leftCount >= 2 &&
    rightCount >= 2 &&
    crossingBodyCount <= Math.max(1, Math.floor((leftCount + rightCount) * 0.15));

  const annotated = blocks.map((blk) => {
    const w = blk.bbox[2] - blk.bbox[0];
    let columnIndex = 0;
    if (isTwoColumn) {
      const crossesGutter =
        blk.bbox[0] < midX - pageWidth * 0.04 && blk.bbox[2] > midX + pageWidth * 0.04;
      const isSpanning = w >= fullWidthThreshold || crossesGutter;
      if (isSpanning) {
        columnIndex = -1;
      } else {
        const cx = (blk.bbox[0] + blk.bbox[2]) * 0.5;
        columnIndex = cx < midX ? 0 : 1;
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
        // Spanning headers/titles above the columns come before both columns;
        // spanning footers below the columns come after both columns.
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
