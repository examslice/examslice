import type { AtomicBlock } from "./types.js";

interface VerticalCut {
  splitX: number;
  crossingCount: number;
  gutterWidth: number;
}

/**
 * Counts how many vertically non-overlapping rows exist in a block list.
 * Used to ensure a vertical column cut separates genuine multi-row columns
 * rather than chopping a single horizontal row of side-by-side MCQ options (`A. B. C. D.`).
 */
function countDistinctVerticalRows(blocks: readonly AtomicBlock[]): number {
  if (blocks.length === 0) return 0;
  const sorted = [...blocks].sort((a, b) => a.bbox[1] - b.bbox[1]);
  let rows = 0;
  let rowY1 = -Infinity;
  let rowY2 = -Infinity;
  for (const b of sorted) {
    const [, y1, , y2] = b.bbox;
    const h = Math.max(y2 - y1, 1);
    const curH = Math.max(rowY2 - rowY1, 1);
    const inter = Math.min(rowY2, y2) - Math.max(rowY1, y1);
    if (rows === 0 || inter / Math.min(h, curH) < 0.35) {
      rows += 1;
      rowY1 = y1;
      rowY2 = y2;
    } else {
      rowY1 = Math.min(rowY1, y1);
      rowY2 = Math.max(rowY2, y2);
    }
  }
  return rows;
}

/**
 * Finds all clean vertical whitespace cuts inside a 2D region, supporting arbitrary
 * K-column layouts (1, 2, 3, 4+ columns, symmetric or asymmetric like 65/35) while
 * guarding against false splits on single-column pages with side-by-side A/B/C/D options.
 */
function findVerticalCuts(
  blocks: readonly AtomicBlock[],
  regionMinX: number,
  regionMaxX: number,
  pageWidth: number,
): number[] {
  const regionW = regionMaxX - regionMinX;
  const minSubColW = Math.max(pageWidth * 0.21, 1);
  // Never vertically sub-cut an already-narrow single column (e.g. text + right-side figure or
  // side-by-side `图1 | 图2` inside one column of an A3 3-column page), or a 1-row strip.
  if (blocks.length < 4 || regionW <= 0 || regionW < pageWidth * 0.48) {
    return [];
  }
  if (countDistinctVerticalRows(blocks) < 2) {
    return [];
  }

  // Sweep candidate cut positions across interior of the region
  const minCutX = Math.max(regionMinX + regionW * 0.18, regionMinX + minSubColW);
  const maxCutX = Math.min(regionMaxX - regionW * 0.18, regionMaxX - minSubColW);
  if (minCutX >= maxCutX) {
    return [];
  }
  const candidates = new Set<number>();
  for (let p = 20; p <= 80; p += 2) {
    candidates.add(regionMinX + (regionW * p) / 100);
  }
  for (const b of blocks) {
    if (b.bbox[2] >= minCutX && b.bbox[2] <= maxCutX) {
      candidates.add(b.bbox[2] + regionW * 0.008);
    }
  }

  const validCuts: VerticalCut[] = [];
  const crossTol = regionW * 0.025;

  for (const splitX of candidates) {
    if (splitX < minCutX || splitX > maxCutX) continue;
    const leftBlocks: AtomicBlock[] = [];
    const rightBlocks: AtomicBlock[] = [];
    let crossingCount = 0;
    let maxLeftX2 = regionMinX;
    let minRightX1 = regionMaxX;
    let leftMinY = Infinity;
    let leftMaxY = -Infinity;
    let rightMinY = Infinity;
    let rightMaxY = -Infinity;

    for (const blk of blocks) {
      const crosses = blk.bbox[0] < splitX - crossTol && blk.bbox[2] > splitX + crossTol;
      if (crosses) {
        if (blk.blockType !== "title") crossingCount += 1;
        continue;
      }
      if (blk.bbox[2] <= splitX + crossTol) {
        leftBlocks.push(blk);
        if (blk.bbox[2] > maxLeftX2) maxLeftX2 = blk.bbox[2];
        if (blk.bbox[1] < leftMinY) leftMinY = blk.bbox[1];
        if (blk.bbox[3] > leftMaxY) leftMaxY = blk.bbox[3];
      } else if (blk.bbox[0] >= splitX - crossTol) {
        rightBlocks.push(blk);
        if (blk.bbox[0] < minRightX1) minRightX1 = blk.bbox[0];
        if (blk.bbox[1] < rightMinY) rightMinY = blk.bbox[1];
        if (blk.bbox[3] > rightMaxY) rightMaxY = blk.bbox[3];
      }
    }

    const leftCount = leftBlocks.length;
    const rightCount = rightBlocks.length;
    if (leftCount < 2 || rightCount < 2) continue;
    // Each resulting column MUST contain >= 2 vertically stacked rows so a single horizontal
    // option strip (`A. ...  B. ...  C. ...  D. ...`) is NEVER misclassified as 2 columns!
    if (countDistinctVerticalRows(leftBlocks) < 2 || countDistinctVerticalRows(rightBlocks) < 2) {
      continue;
    }
    const maxAllowedCross = Math.max(1, Math.floor((leftCount + rightCount) * 0.14));
    if (crossingCount > maxAllowedCross) continue;

    const overlapY = Math.min(leftMaxY, rightMaxY) - Math.max(leftMinY, rightMinY);
    const totalY = Math.max(leftMaxY, rightMaxY) - Math.min(leftMinY, rightMinY);
    if (totalY <= 0 || overlapY / totalY < 0.2) continue;

    const gutterWidth = Math.max(0, minRightX1 - maxLeftX2);
    const centeredCut = gutterWidth > 0 ? (maxLeftX2 + minRightX1) * 0.5 : splitX;
    validCuts.push({ splitX: centeredCut, crossingCount, gutterWidth });
  }

  if (validCuts.length === 0) {
    return [];
  }

  // Greedily pick non-overlapping vertical cuts separated by at least 18% of region width
  validCuts.sort((a, b) => {
    if (a.crossingCount !== b.crossingCount) return a.crossingCount - b.crossingCount;
    return b.gutterWidth - a.gutterWidth;
  });

  const minColSpacing = Math.max(regionW * 0.18, minSubColW);
  const chosen: number[] = [];
  for (const c of validCuts) {
    if (
      c.splitX - regionMinX >= minSubColW &&
      regionMaxX - c.splitX >= minSubColW &&
      chosen.every((x) => Math.abs(x - c.splitX) >= minColSpacing)
    ) {
      chosen.push(c.splitX);
    }
  }
  chosen.sort((a, b) => a - b);

  // Verify every resulting column partition has >= 2 blocks so we never over-slice
  const counts = new Array<number>(chosen.length + 1).fill(0);
  for (const blk of blocks) {
    const cx = (blk.bbox[0] + blk.bbox[2]) * 0.5;
    let col = 0;
    while (col < chosen.length && cx >= (chosen[col] ?? Infinity)) {
      col += 1;
    }
    counts[col] = (counts[col] ?? 0) + 1;
  }
  if (counts.some((c) => c < 2)) {
    // Fall back to single strongest cut if multi-cut created a sparse slice
    const best = validCuts[0];
    return best ? [best.splitX] : [];
  }

  return chosen;
}

/**
 * Splits a region horizontally into bands whenever wide/spanning body blocks separate
 * different layout zones (e.g. a full-width top reading passage above a 2-col or 3-col grid).
 */
function findHorizontalBandSplits(
  blocks: readonly AtomicBlock[],
  regionW: number,
): AtomicBlock[][] {
  if (blocks.length < 3 || regionW <= 0) {
    return [[...blocks]];
  }
  const sorted = [...blocks].sort((a, b) => a.bbox[1] - b.bbox[1]);
  const wideThreshold = regionW * 0.65;

  // Sweep Y intervals to find horizontal gaps where NO block crosses the Y line
  const bands: AtomicBlock[][] = [];
  let current: AtomicBlock[] = [];
  let curMaxY = -Infinity;

  for (const blk of sorted) {
    if (current.length > 0 && blk.bbox[1] >= curMaxY + 2) {
      bands.push(current);
      current = [blk];
      curMaxY = blk.bbox[3];
    } else {
      current.push(blk);
      if (blk.bbox[3] > curMaxY) curMaxY = blk.bbox[3];
    }
  }
  if (current.length > 0) bands.push(current);
  if (bands.length <= 1) return [sorted];

  // Merge consecutive non-wide bands together so standard multi-column columns stay intact,
  // while keeping wide spanning bands isolated as separate horizontal regions!
  const merged: AtomicBlock[][] = [];
  for (const band of bands) {
    const isWideBand = band.some((b) => b.bbox[2] - b.bbox[0] >= wideThreshold);
    const prev = merged[merged.length - 1];
    const prevIsWide = prev ? prev.some((b) => b.bbox[2] - b.bbox[0] >= wideThreshold) : true;
    if (!isWideBand && prev && !prevIsWide) {
      prev.push(...band);
    } else {
      merged.push([...band]);
    }
  }
  return merged;
}

/**
 * Recursive XY-Cut layout analyzer supporting arbitrary K-column (1, 2, 3, 4+),
 * asymmetric (65/35, 35/65), and mixed-region (1-col top + multi-col bottom) pages.
 */
export function assignColumnsAndOrder(
  blocks: readonly AtomicBlock[],
  pageWidth: number,
): AtomicBlock[] {
  if (!Number.isFinite(pageWidth) || pageWidth <= 0) {
    throw new RangeError("Expected positive finite pageWidth");
  }
  if (blocks.length === 0) {
    return [];
  }

  const headers: AtomicBlock[] = [];
  const footers: AtomicBlock[] = [];
  const body: AtomicBlock[] = [];

  for (const b of blocks) {
    if (b.blockType === "header") headers.push(b);
    else if (b.blockType === "footer") footers.push(b);
    else body.push(b);
  }

  const sortTopDown = (list: AtomicBlock[]): AtomicBlock[] => {
    if (list.length <= 1) return [...list];
    const byY = [...list].sort(
      (a, b) =>
        a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    const rows: { anchorY: number; items: AtomicBlock[] }[] = [];
    for (const blk of byY) {
      const lastRow = rows[rows.length - 1];
      if (lastRow && blk.bbox[1] - lastRow.anchorY <= 6) {
        lastRow.items.push(blk);
      } else {
        rows.push({ anchorY: blk.bbox[1], items: [blk] });
      }
    }
    const out: AtomicBlock[] = [];
    for (const row of rows) {
      row.items.sort(
        (a, b) =>
          a.bbox[0] - b.bbox[0] ||
          a.bbox[1] - b.bbox[1] ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      );
      out.push(...row.items);
    }
    return out;
  };

  const ordered: AtomicBlock[] = [];

  // Headers first as spanning (-1)
  for (const h of sortTopDown(headers)) {
    ordered.push({ ...h, columnIndex: -1 });
  }

  // Recursive XY-Cut on body blocks
  let nextColId = 0;

  const processRegion = (regionBlocks: AtomicBlock[], depth: number): void => {
    if (regionBlocks.length === 0) return;
    if (regionBlocks.length <= 2 || depth >= 4) {
      const colId = depth === 0 ? 0 : nextColId++;
      for (const b of sortTopDown(regionBlocks)) {
        ordered.push({ ...b, columnIndex: colId });
      }
      return;
    }

    const rMinX = Math.min(...regionBlocks.map((b) => b.bbox[0]));
    const rMaxX = Math.max(...regionBlocks.map((b) => b.bbox[2]));
    const rW = Math.max(rMaxX - rMinX, 1);

    // 1. Try horizontal band separation around full-width spanning zones (only at top-level depth 0,
    // e.g. a full-page 1-col reading passage over a 2/3-col grid — never inside a single column).
    if (depth === 0) {
      const hBands = findHorizontalBandSplits(regionBlocks, rW);
      if (hBands.length > 1) {
        // Check if at least one band is multi-column and another is spanning/single-column
        const hasMixedZones = hBands.some((band) => {
          const bMinX = Math.min(...band.map((b) => b.bbox[0]));
          const bMaxX = Math.max(...band.map((b) => b.bbox[2]));
          return findVerticalCuts(band, bMinX, bMaxX, pageWidth).length > 0;
        });
        if (hasMixedZones) {
          for (const band of hBands) {
            const isWideSpan = band.some((b) => b.bbox[2] - b.bbox[0] >= rW * 0.65);
            if (isWideSpan && band.length <= 4) {
              for (const b of sortTopDown(band)) {
                ordered.push({ ...b, columnIndex: -1 });
              }
            } else {
              processRegion(band, depth + 1);
            }
          }
          return;
        }
      }
    }

    // 2. Try vertical K-column cut across this region
    const vCuts = findVerticalCuts(regionBlocks, rMinX, rMaxX, pageWidth);
    if (vCuts.length === 0) {
      const colId = depth === 0 ? 0 : nextColId++;
      for (const b of sortTopDown(regionBlocks)) {
        ordered.push({ ...b, columnIndex: colId });
      }
      return;
    }

    // Separate blocks that strictly cross any vertical cut (centered spanning titles/banners)
    const crossTol = rW * 0.025;
    const spanningTop: AtomicBlock[] = [];
    const spanningBottom: AtomicBlock[] = [];
    const buckets: AtomicBlock[][] = Array.from({ length: vCuts.length + 1 }, () => []);

    const nonSpanning = regionBlocks.filter(
      (blk) =>
        !vCuts.some((cutX) => blk.bbox[0] < cutX - crossTol && blk.bbox[2] > cutX + crossTol),
    );
    const colMinY = nonSpanning.length > 0 ? Math.min(...nonSpanning.map((b) => b.bbox[1])) : 0;
    const colMaxY =
      nonSpanning.length > 0 ? Math.max(...nonSpanning.map((b) => b.bbox[3])) : Infinity;

    for (const blk of regionBlocks) {
      const crossesCut = vCuts.some(
        (cutX) => blk.bbox[0] < cutX - crossTol && blk.bbox[2] > cutX + crossTol,
      );
      if (crossesCut) {
        if (blk.bbox[3] <= colMinY + 18) {
          spanningTop.push(blk);
        } else if (blk.bbox[1] >= colMaxY - 18) {
          spanningBottom.push(blk);
        } else {
          // Mid-page spanning banner -> place at top if in upper half, else nearest col
          spanningTop.push(blk);
        }
        continue;
      }
      const cx = (blk.bbox[0] + blk.bbox[2]) * 0.5;
      let colIdx = 0;
      while (colIdx < vCuts.length && cx >= (vCuts[colIdx] ?? Infinity)) {
        colIdx += 1;
      }
      buckets[colIdx]?.push(blk);
    }

    for (const b of sortTopDown(spanningTop)) {
      ordered.push({ ...b, columnIndex: -1 });
    }
    for (const bucket of buckets) {
      if (bucket.length === 0) continue;
      // Recurse inside each column ONLY if the column is still wide enough to contain sub-columns
      const bMinX = Math.min(...bucket.map((b) => b.bbox[0]));
      const bMaxX = Math.max(...bucket.map((b) => b.bbox[2]));
      const subCuts =
        bMaxX - bMinX >= pageWidth * 0.48 ? findVerticalCuts(bucket, bMinX, bMaxX, pageWidth) : [];
      if (subCuts.length > 0 && depth < 3) {
        processRegion(bucket, depth + 1);
      } else {
        const colId = nextColId++;
        for (const b of sortTopDown(bucket)) {
          ordered.push({ ...b, columnIndex: colId });
        }
      }
    }
    for (const b of sortTopDown(spanningBottom)) {
      ordered.push({ ...b, columnIndex: -1 });
    }
  };

  processRegion(body, 0);

  // Footers last as spanning (-1)
  for (const f of sortTopDown(footers)) {
    ordered.push({ ...f, columnIndex: -1 });
  }

  return ordered.map((blk, idx) => ({
    ...blk,
    readingOrder: idx,
  }));
}
