import {
  type AtomicBlock,
  type BBox,
  type BlockType,
  bboxIou,
  clampBbox,
  validatePageSize,
} from "@examslice/core";

/**
 * Exact 20-class label table from `PP-DocLayout_plus-L/inference.yml`.
 */
export const PP_DOCLAYOUT_PLUS_L_LABELS = [
  "paragraph_title",
  "image",
  "text",
  "number",
  "abstract",
  "content",
  "figure_title",
  "formula",
  "table",
  "reference",
  "doc_title",
  "footnote",
  "header",
  "algorithm",
  "footer",
  "seal",
  "chart",
  "formula_number",
  "aside_text",
  "reference_content",
] as const;

export type DocLayoutLabel = (typeof PP_DOCLAYOUT_PLUS_L_LABELS)[number];

const LABEL_TO_BLOCK_TYPE: Record<DocLayoutLabel, BlockType> = {
  paragraph_title: "title",
  image: "figure",
  text: "text",
  number: "footer",
  abstract: "text",
  content: "text",
  figure_title: "caption",
  formula: "formula",
  table: "table",
  reference: "text",
  doc_title: "title",
  footnote: "footer",
  header: "header",
  algorithm: "text",
  footer: "footer",
  seal: "other",
  chart: "figure",
  formula_number: "formula",
  aside_text: "footer",
  reference_content: "text",
};

export interface DocLayoutDecodeOptions {
  scoreThreshold?: number;
  nmsIouThreshold?: number;
}

/**
 * Decodes `PP-DocLayout-Plus-L` raw `[N, 6]` float32 output (`[classId, score, x1, y1, x2, y2]`)
 * into deduplicated `AtomicBlock[]` clamped to `(imageWidth, imageHeight)`.
 */
export function decodeDocLayoutDetections(
  rawBoxes: Float32Array,
  imageWidth: number,
  imageHeight: number,
  options: DocLayoutDecodeOptions = {},
): AtomicBlock[] {
  validatePageSize(imageWidth, imageHeight);
  const scoreThreshold =
    typeof options.scoreThreshold === "number" && Number.isFinite(options.scoreThreshold)
      ? Math.max(0, options.scoreThreshold)
      : 0.42;
  const nmsIouThreshold =
    typeof options.nmsIouThreshold === "number" && Number.isFinite(options.nmsIouThreshold)
      ? options.nmsIouThreshold
      : 0.55;
  const rowCount = Math.floor(rawBoxes.length / 6);

  interface Candidate {
    blockType: BlockType;
    score: number;
    bbox: BBox;
  }

  const candidates: Candidate[] = [];
  for (let i = 0; i < rowCount; i += 1) {
    const base = i * 6;
    if (!rawBoxes.subarray(base, base + 6).every(Number.isFinite)) continue;
    const classId = Math.round(rawBoxes[base] ?? -1);
    const score = rawBoxes[base + 1] ?? 0;
    if (score < scoreThreshold || classId < 0 || classId >= PP_DOCLAYOUT_PLUS_L_LABELS.length) {
      continue;
    }
    const x1 = rawBoxes[base + 2] ?? 0;
    const y1 = rawBoxes[base + 3] ?? 0;
    const x2 = rawBoxes[base + 4] ?? 0;
    const y2 = rawBoxes[base + 5] ?? 0;
    const clamped = clampBbox([x1, y1, x2, y2], imageWidth, imageHeight);
    if (clamped[2] - clamped[0] < 4 || clamped[3] - clamped[1] < 4) {
      continue;
    }
    const label = PP_DOCLAYOUT_PLUS_L_LABELS[classId];
    if (!label) continue;
    candidates.push({
      blockType: LABEL_TO_BLOCK_TYPE[label],
      score,
      bbox: clamped,
    });
  }

  // Greedy NMS sorted by confidence descending
  candidates.sort((a, b) => b.score - a.score);
  const kept: Candidate[] = [];
  for (const cand of candidates) {
    const duplicate = kept.some((existing) => {
      const iou = bboxIou(existing.bbox, cand.bbox);
      return iou > 0 && iou >= nmsIouThreshold;
    });
    if (!duplicate) {
      kept.push(cand);
    }
  }

  return kept.map((item, idx) => ({
    id: `L${idx + 1}`,
    blockType: item.blockType,
    bbox: item.bbox,
    text: "",
    confidence: Math.round(item.score * 10000) / 10000,
  }));
}
