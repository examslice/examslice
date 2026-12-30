import type { AtomicBlock } from "./types.js";

/**
 * Detects whether a page uses a two-column layout based on horizontal center distribution
 * and assigns deterministic reading order across columns.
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

  for (const blk of blocks) {
    const w = blk.bbox[2] - blk.bbox[0];
    if (w >= fullWidthThreshold) {
      continue;
    }
    if (blk.bbox[2] <= midX + pageWidth * 0.04) {
      leftCount += 1;
    } else if (blk.bbox[0] >= midX - pageWidth * 0.04) {
      rightCount += 1;
    }
  }

  const isTwoColumn = leftCount >= 2 && rightCount >= 2;

  const annotated = blocks.map((blk) => {
    const w = blk.bbox[2] - blk.bbox[0];
    let columnIndex = 0;
    if (isTwoColumn && w < fullWidthThreshold) {
      const cx = (blk.bbox[0] + blk.bbox[2]) * 0.5;
      columnIndex = cx < midX ? 0 : 1;
    }
    return { ...blk, columnIndex };
  });

  annotated.sort((a, b) => {
    const aSpan = a.bbox[2] - a.bbox[0] >= fullWidthThreshold;
    const bSpan = b.bbox[2] - b.bbox[0] >= fullWidthThreshold;
    if (aSpan && !bSpan && a.bbox[3] <= b.bbox[1] + 8) return -1;
    if (bSpan && !aSpan && b.bbox[3] <= a.bbox[1] + 8) return 1;
    const colDiff = (a.columnIndex ?? 0) - (b.columnIndex ?? 0);
    if (colDiff !== 0) return colDiff;
    const yDiff = a.bbox[1] - b.bbox[1];
    if (Math.abs(yDiff) > 6) return yDiff;
    return a.bbox[0] - b.bbox[0];
  });

  return annotated.map((blk, idx) => ({
    ...blk,
    readingOrder: idx,
  }));
}
