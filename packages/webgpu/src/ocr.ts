import { type BBox, clampBbox, validatePageSize } from "@examslice/core";

export interface DbBoxCandidate {
  bbox: BBox;
  score: number;
}

export interface DbPostProcessOptions {
  binarizeThreshold?: number;
  boxThreshold?: number;
  minBoxPixels?: number;
  unclipRatio?: number;
  maxCandidates?: number;
}

/**
 * Pure-TypeScript DBNet post-processor (`PP-OCRv5_server_det` probability map `[1, 1, H, W]` -> text boxes).
 * Uses 4-connected BFS component labeling + mean-score filtering + DB-style unclip expansion.
 */
export function decodeOcrDetHeatmap(
  probMap: Float32Array,
  mapWidth: number,
  mapHeight: number,
  scaleX: number,
  scaleY: number,
  origWidth: number,
  origHeight: number,
  options: DbPostProcessOptions = {},
): DbBoxCandidate[] {
  validatePageSize(mapWidth, mapHeight);
  validatePageSize(origWidth, origHeight);
  if (![scaleX, scaleY].every((v) => Number.isFinite(v) && v > 0)) {
    throw new RangeError("Invalid OCR scales");
  }
  const finiteOr = (value: number | undefined, fallback: number): number =>
    typeof value === "number" && Number.isFinite(value) ? value : fallback;
  const thresh = finiteOr(options.binarizeThreshold, 0.3);
  const boxThresh = finiteOr(options.boxThreshold, 0.52);
  const minPx = Math.max(1, Math.floor(finiteOr(options.minBoxPixels, 10)));
  const unclipRatio = Math.max(1, finiteOr(options.unclipRatio, 1.45));
  const maxCandidates = Math.max(0, Math.floor(finiteOr(options.maxCandidates, 600)));

  const total = mapWidth * mapHeight;
  if (probMap.length < total) throw new RangeError("Truncated OCR heatmap");
  if (maxCandidates === 0) return [];
  const active = (i: number) => Number.isFinite(probMap[i]) && probMap[i]! > thresh;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const candidates: DbBoxCandidate[] = [];

  for (let idx = 0; idx < total; idx += 1) {
    if (visited[idx] || !active(idx)) {
      continue;
    }

    let head = 0;
    let tail = 0;
    queue[tail++] = idx;
    visited[idx] = 1;

    let minX = mapWidth;
    let minY = mapHeight;
    let maxX = 0;
    let maxY = 0;
    let count = 0;
    let scoreSum = 0;

    while (head < tail) {
      const cur = queue[head++] ?? 0;
      const cy = Math.floor(cur / mapWidth);
      const cx = cur - cy * mapWidth;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
      count += 1;
      scoreSum += probMap[cur] ?? 0;

      if (cx > 0) {
        const left = cur - 1;
        if (!visited[left] && active(left)) {
          visited[left] = 1;
          queue[tail++] = left;
        }
      }
      if (cx + 1 < mapWidth) {
        const right = cur + 1;
        if (!visited[right] && active(right)) {
          visited[right] = 1;
          queue[tail++] = right;
        }
      }
      if (cy > 0) {
        const up = cur - mapWidth;
        if (!visited[up] && active(up)) {
          visited[up] = 1;
          queue[tail++] = up;
        }
      }
      if (cy + 1 < mapHeight) {
        const down = cur + mapWidth;
        if (!visited[down] && active(down)) {
          visited[down] = 1;
          queue[tail++] = down;
        }
      }
    }

    if (count < minPx) continue;
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    if (bw < 3 || bh < 3) continue;

    const meanScore = scoreSum / count;
    if (!Number.isFinite(meanScore) || meanScore < boxThresh) continue;

    // Approximate DBNet polygon unclip distance: d = area * (unclipRatio - 1) / perimeter
    const area = bw * bh;
    const perimeter = 2 * (bw + bh);
    const pad =
      unclipRatio <= 1
        ? 0
        : Math.min(Math.max(1, (area * (unclipRatio - 1.0)) / Math.max(perimeter, 1)), bh * 0.65);

    const x1 = (minX - pad) * scaleX;
    const y1 = (minY - pad) * scaleY;
    const x2 = (maxX + 1 + pad) * scaleX;
    const y2 = (maxY + 1 + pad) * scaleY;

    if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
    const clamped = clampBbox([x1, y1, x2, y2], origWidth, origHeight);
    if (clamped[2] - clamped[0] >= 6 && clamped[3] - clamped[1] >= 6) {
      const clampedScore = Math.max(0, Math.min(1, meanScore));
      candidates.push({
        bbox: clamped,
        score: Math.round(clampedScore * 10000) / 10000,
      });
    }
  }

  candidates.sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);
  const rows: { anchorY: number; items: DbBoxCandidate[] }[] = [];
  for (const cand of candidates) {
    const lastRow = rows[rows.length - 1];
    if (lastRow && cand.bbox[1] - lastRow.anchorY <= 8) {
      lastRow.items.push(cand);
    } else {
      rows.push({ anchorY: cand.bbox[1], items: [cand] });
    }
  }
  const ordered: DbBoxCandidate[] = [];
  for (const row of rows) {
    row.items.sort((a, b) => a.bbox[0] - b.bbox[0] || a.bbox[1] - b.bbox[1]);
    ordered.push(...row.items);
  }

  return ordered.slice(0, maxCandidates);
}

/**
 * Parses `pp_ocr_v5_dict.txt` into the exact CTC vocabulary table:
 * index 0 = CTC blank, indices 1..N = file lines, index N+1 = space `" "`.
 */
export function parseOcrCharacterDict(dictText: string): string[] {
  const lines = dictText
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  while (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return ["", ...lines, " "];
}

/**
 * Greedy CTC decoder for `PP-OCRv5_server_rec` output (`[1, T, C]`).
 */
export function decodeCtcGreedy(
  logits: Float32Array,
  timeSteps: number,
  vocabSize: number,
  dict: readonly string[],
): { text: string; confidence: number } {
  if (
    !Number.isSafeInteger(timeSteps) ||
    !Number.isSafeInteger(vocabSize) ||
    timeSteps < 0 ||
    vocabSize < 0
  ) {
    throw new RangeError("Invalid CTC tensor dimensions");
  }
  if (timeSteps === 0 || vocabSize === 0) {
    return { text: "", confidence: 0 };
  }
  if (logits.length < timeSteps * vocabSize) {
    throw new RangeError("Truncated CTC logits");
  }
  let prevIdx = 0;
  let text = "";
  let scoreSum = 0;
  let charCount = 0;

  for (let t = 0; t < timeSteps; t += 1) {
    const offset = t * vocabSize;
    let bestIdx = 0;
    let bestVal = -Infinity;
    for (let c = 0; c < vocabSize; c += 1) {
      const v = logits[offset + c] ?? -Infinity;
      if (Number.isFinite(v) && v > bestVal) {
        bestVal = v;
        bestIdx = c;
      }
    }

    if (bestIdx !== 0 && bestIdx !== prevIdx) {
      const ch = dict[bestIdx];
      if (ch !== undefined && ch.length > 0) {
        text += ch;
        scoreSum += Math.max(0, Math.min(1, bestVal));
        charCount += 1;
      }
    }
    prevIdx = bestIdx;
  }

  const trimmed = text.trim();
  return {
    text: trimmed,
    confidence:
      trimmed.length > 0 && charCount > 0 ? Math.round((scoreSum / charCount) * 10000) / 10000 : 0,
  };
}

/**
 * Greedy CTC decoder for a batched `PP-OCRv5_server_rec` output (`[B, T, C]`).
 */
export function decodeCtcGreedyBatch(
  logits: Float32Array,
  batchSize: number,
  timeSteps: number,
  vocabSize: number,
  dict: readonly string[],
): Array<{ text: string; confidence: number }> {
  if (
    !Number.isSafeInteger(batchSize) ||
    !Number.isSafeInteger(timeSteps) ||
    !Number.isSafeInteger(vocabSize) ||
    batchSize < 0 ||
    timeSteps < 0 ||
    vocabSize < 0
  ) {
    throw new RangeError("Invalid CTC batch tensor dimensions");
  }
  const sampleStride = timeSteps * vocabSize;
  if (logits.length < batchSize * sampleStride) {
    throw new RangeError("Truncated CTC batch logits");
  }
  const out: Array<{ text: string; confidence: number }> = [];
  for (let b = 0; b < batchSize; b += 1) {
    const slice = logits.subarray(b * sampleStride, (b + 1) * sampleStride);
    out.push(decodeCtcGreedy(slice, timeSteps, vocabSize, dict));
  }
  return out;
}
