import {
  type AtomicBlock,
  type BBox,
  FIRST_SECTION_HEADING_RE,
  isValidBbox,
  type QuestionNode,
  SECTION_HEADER_RE,
  unionBboxes,
  validatePageSize,
} from "@examslice/core";

export const GROUPER_BLOCK_TYPES = [
  "text",
  "title",
  "figure",
  "table",
  "formula",
  "caption",
  "header",
  "footer",
  "other",
] as const;

export const GROUPER_ROLES = [
  "IGNORE",
  "B_SECTION",
  "I_SECTION",
  "B_MATERIAL",
  "I_MATERIAL",
  "B_QUESTION",
  "I_QUESTION",
  "B_SUBQ",
  "I_SUBQ",
] as const;

export const ROLE_IGNORE = 0;
export const ROLE_B_SECTION = 1;
export const ROLE_I_SECTION = 2;
export const ROLE_B_MATERIAL = 3;
export const ROLE_I_MATERIAL = 4;
export const ROLE_B_QUESTION = 5;
export const ROLE_I_QUESTION = 6;
export const ROLE_B_SUBQ = 7;
export const ROLE_I_SUBQ = 8;

const BLOCK_TYPE_TO_ID = new Map<string, number>(
  GROUPER_BLOCK_TYPES.map((name, idx) => [name, idx]),
);

const ARABIC_Q_START_RE = /^\s*\d{1,3}\s*(?:[.、．)）]|[（(【[])/;
const ARABIC_Q_NUM_RE = /^\s*(\d{1,3})\s*(?:[.、．)）]|[（(【[])(?!\d)/;
const READING_INTRO_RE = /^\s*(?:阅读下面|读下面|阅读材料|阅读短文|Read\s+the\s+following)/i;
const SUBQ_START_RE = /^\s*(?:[（(]\s*\d{1,3}\s*[)）]|[①②③④⑤⑥⑦⑧⑨⑩])/;
const CHOICE_OPT_START_RE = /^\s*[A-H]\s*[.、．)）](?!\s*\d{1,2}\s*[.、．])/;
const CHOICE_CONCLUSION_START_RE =
  /^\s*(?:其中)?(?:正确|错误|符合题意|不成立|成立|说法正确|结论正确)(?:的|有|结论|说法|序号)/;
const FOOTNOTE_START_RE = /^\s*[[「【(（]?\s*注\s*[\]」】)）]?\s*(?:[:：]|①|1[.、])/;
const READING_CONT_LEAD_RE = /^\s*(?:[“"‘'•·▪●\-–—]|Not\s+permitted|Note\s*:)/i;
const FIGURE_EXPLICIT_QNUM_RE = /第\s*(\d{1,3})\s*题\s*(?:图|附图|配图)/;
const BINDING_MARGIN_RE =
  /(?:密封线|弥封线|装订线|准考证号|考\s*号|学\s*号|班\s*级|姓\s*名|密\s*封|弥\s*封|装\s*订)/;
const SEAL_GLYPH_RE = /^[密封弥装订线内不准答题]{1,2}$/;
const EXAM_PREAMBLE_CUE_RE =
  /(?:注意事项|考试时间|时间\s*[：:]\s*\d+|满分\s*[：:]?\s*\d+|卷面分|本试卷共|答题卡|准考证号|试卷类型|机密★|绝密★|启用前|统一模拟考试|招生全国统一考试|期末|期中|联考|姓名\s*[：:]|班级\s*[：:]|考号\s*[：:]|座位号|请将答案|不得在草稿纸|考试结束后|(?:^|\s)评价(?:\s|$)|年级[上下]册)/;
// Colons (`:` / `：`) are intentionally not terminal because introducer stems expect continuations.
const TERMINAL_PUNCT_RE = /[.。?？!！)）;；…_—\s]$/;

export interface GrouperVocabConfig {
  schemaVersion: string;
  maxCharLen: number;
  geomDim: number;
  hasOrderHead?: boolean;
  blockTypes: readonly string[];
  roles: readonly string[];
  vocab: Record<string, number>;
}

export interface GrouperInputTensors {
  blockTypes: BigInt64Array;
  geom: Float32Array;
  charIds: BigInt64Array;
  numBlocks: number;
  geomDim: number;
  maxCharLen: number;
}

export interface NeuralGroupResult {
  nodes: QuestionNode[];
  ignoredBlockIds: string[];
  orderedBlocks: AtomicBlock[];
}

const FORBIDDEN_VOCAB_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SPECIAL_VOCAB_KEYS = new Set(["<PAD>", "<UNK>"]);

export function parseGrouperVocab(jsonText: string): GrouperVocabConfig {
  const parsed: unknown = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid grouper vocabulary");
  }
  const cfg = parsed as Partial<GrouperVocabConfig>;
  const matches = (values: unknown, expected: readonly string[]) =>
    Array.isArray(values) &&
    values.length === expected.length &&
    expected.every((name, i) => values[i] === name);
  if (
    cfg.schemaVersion !== "0.2.0" ||
    cfg.geomDim !== 16 ||
    cfg.maxCharLen !== 32 ||
    (cfg.hasOrderHead !== undefined && typeof cfg.hasOrderHead !== "boolean") ||
    !matches(cfg.roles, GROUPER_ROLES) ||
    !matches(cfg.blockTypes, GROUPER_BLOCK_TYPES) ||
    !cfg.vocab ||
    typeof cfg.vocab !== "object" ||
    Array.isArray(cfg.vocab)
  ) {
    throw new Error("Invalid or incompatible grouper_vocab.json");
  }
  const safeVocab: Record<string, number> = Object.create(null);
  for (const key of Object.keys(cfg.vocab)) {
    if (FORBIDDEN_VOCAB_KEYS.has(key) || (!SPECIAL_VOCAB_KEYS.has(key) && [...key].length !== 1)) {
      throw new Error("Invalid or incompatible grouper_vocab.json");
    }
    const v = cfg.vocab[key];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v >= 2048) {
      throw new Error("Invalid or incompatible grouper_vocab.json");
    }
    safeVocab[key] = v;
  }
  return {
    ...(cfg as GrouperVocabConfig),
    vocab: safeVocab,
  };
}

/**
 * Pure 2D, 100% permutation-invariant node featurizer (`geomDim = 16`, schema v0.2.0).
 * Has ZERO dependency on input array order or `columnIndex` heuristics.
 */
export function featurizeBlocksForGrouper(
  blocks: readonly AtomicBlock[],
  pageWidth: number,
  pageHeight: number,
  vocabCfg: GrouperVocabConfig,
): GrouperInputTensors {
  const n = blocks.length;
  validatePageSize(pageWidth, pageHeight);
  const { geomDim, maxCharLen } = vocabCfg;
  if (geomDim !== 16 || maxCharLen !== 32) throw new Error("Invalid grouper dimensions");
  const w = Math.max(pageWidth, 1);
  const h = Math.max(pageHeight, 1);

  const blockTypes = new BigInt64Array(n);
  const geom = new Float32Array(n * geomDim);
  const charIds = new BigInt64Array(n * maxCharLen);

  for (let i = 0; i < n; i += 1) {
    const b = blocks[i];
    if (!b) continue;

    if (!isValidBbox(b.bbox) || !Number.isFinite(b.confidence))
      throw new Error("Invalid grouper block");
    blockTypes[i] = BigInt(BLOCK_TYPE_TO_ID.get(b.blockType) ?? 0);
    const x1 = Math.max(0, Math.min(1 - 1e-4, b.bbox[0] / w));
    const y1 = Math.max(0, Math.min(1 - 1e-4, b.bbox[1] / h));
    const x2 = Math.min(1, Math.max(x1 + 1e-4, b.bbox[2] / w));
    const y2 = Math.min(1, Math.max(y1 + 1e-4, b.bbox[3] / h));

    const bw = x2 - x1;
    const bh = y2 - y1;
    const cx = (x1 + x2) * 0.5;
    const cy = (y1 + y2) * 0.5;
    const logAspect = Math.log1p(bw / Math.max(bh, 1e-4)) / 4.0;
    const relArea = bw * bh;
    const textLenNorm = Math.min(b.text.length, 200) / 200.0;

    const trimmed = b.text.trim();
    const startsArabic = ARABIC_Q_START_RE.test(trimmed) ? 1.0 : 0.0;
    const startsSubq = SUBQ_START_RE.test(trimmed) ? 1.0 : 0.0;
    const startsChoice = CHOICE_OPT_START_RE.test(trimmed) ? 1.0 : 0.0;
    const startsCjkHead = SECTION_HEADER_RE.test(trimmed) ? 1.0 : 0.0;
    const endsOpen = trimmed.length >= 4 && !TERMINAL_PUNCT_RE.test(trimmed) ? 1.0 : 0.0;

    const gOff = i * geomDim;
    geom[gOff] = x1;
    geom[gOff + 1] = y1;
    geom[gOff + 2] = x2;
    geom[gOff + 3] = y2;
    geom[gOff + 4] = bw;
    geom[gOff + 5] = bh;
    geom[gOff + 6] = cx;
    geom[gOff + 7] = cy;
    geom[gOff + 8] = logAspect;
    geom[gOff + 9] = relArea;
    geom[gOff + 10] = textLenNorm;
    if (geomDim >= 16) {
      geom[gOff + 11] = startsArabic;
      geom[gOff + 12] = startsSubq;
      geom[gOff + 13] = startsChoice;
      geom[gOff + 14] = startsCjkHead;
      geom[gOff + 15] = endsOpen;
    }

    const cOff = i * maxCharLen;
    let ci = 0;
    for (const ch of trimmed) {
      if (ci >= maxCharLen) break;
      const vid = Object.hasOwn(vocabCfg.vocab, ch) ? vocabCfg.vocab[ch] : undefined;
      const safeVid =
        typeof vid === "number" && Number.isInteger(vid) && vid >= 0 && vid < 2048 ? vid : 1;
      charIds[cOff + ci] = BigInt(safeVid);
      ci += 1;
    }
  }

  return { blockTypes, geom, charIds, numBlocks: n, geomDim, maxCharLen };
}

/**
 * Pure 2D spatial column-cluster bbox builder: splits a node's boxes into separate
 * per-column segments whenever horizontally disjoint column bands exist (works for
 * 1, 2, 3, or N columns without relying on heuristic `columnIndex` alone).
 */
function buildPerColumnBboxes2D(blocks: readonly AtomicBlock[]): BBox[] {
  if (blocks.length === 0) return [];
  if (blocks.length === 1) {
    const first = blocks[0];
    return first ? [first.bbox] : [];
  }

  // First group by explicit columnIndex when available
  const hasExplicitCols = blocks.every((b) => b.columnIndex !== undefined);
  const distinctCols = new Set(blocks.map((b) => b.columnIndex ?? 0));
  if (hasExplicitCols && distinctCols.size === 1) {
    const u = unionBboxes(blocks.map((b) => b.bbox));
    return u ? [u] : [];
  }
  if (hasExplicitCols && distinctCols.size > 1) {
    const byCol = new Map<number, BBox[]>();
    for (const b of blocks) {
      const col = b.columnIndex ?? 0;
      const arr = byCol.get(col) ?? [];
      arr.push(b.bbox);
      byCol.set(col, arr);
    }
    const cols = [...byCol.keys()].sort((a, b) => a - b);
    const out: BBox[] = [];
    for (const col of cols) {
      const u = unionBboxes(byCol.get(col) ?? []);
      if (u) out.push(u);
    }
    return out;
  }

  // Pure 2D fallback: cluster boxes whose vertical spans overlap or whose horizontal intervals overlap
  // so horizontally disjoint columns never merge into a giant cross-column box even when columnIndex is unset.
  const sorted = [...blocks].sort((a, b) => a.bbox[0] - b.bbox[0]);
  const clusters: { minX: number; maxX: number; boxes: BBox[] }[] = [];

  for (const blk of sorted) {
    const [x1, , x2] = blk.bbox;
    const bw = Math.max(x2 - x1, 1);
    let matched = false;
    for (const cl of clusters) {
      const inter = Math.min(cl.maxX, x2) - Math.max(cl.minX, x1);
      const minW = Math.min(cl.maxX - cl.minX, bw);
      if (inter > 0 || (minW > 0 && x1 - cl.maxX <= 28)) {
        cl.minX = Math.min(cl.minX, x1);
        cl.maxX = Math.max(cl.maxX, x2);
        cl.boxes.push(blk.bbox);
        matched = true;
        break;
      }
    }
    if (!matched) {
      clusters.push({ minX: x1, maxX: x2, boxes: [blk.bbox] });
    }
  }

  // If clusters are actually side-by-side elements on the SAME row (e.g. A.15cm and B.16cm, or text + QR),
  // merge clusters whose Y-spans overlap significantly.
  const finalBoxes: BBox[] = [];
  for (const cl of clusters) {
    const u = unionBboxes(cl.boxes);
    if (!u) continue;
    const prev = finalBoxes[finalBoxes.length - 1];
    if (prev) {
      const yInter = Math.min(prev[3], u[3]) - Math.max(prev[1], u[1]);
      const minH = Math.min(prev[3] - prev[1], u[3] - u[1]);
      const sameRowSideBySide = minH > 0 && yInter / minH >= 0.45 && u[0] - prev[2] <= 240;
      if (sameRowSideBySide) {
        const merged = unionBboxes([prev, u]);
        if (merged) {
          finalBoxes[finalBoxes.length - 1] = merged;
          continue;
        }
      }
    }
    finalBoxes.push(u);
  }
  return finalBoxes;
}

function deriveLabel(
  nodeType: QuestionNode["nodeType"],
  anchorText: string,
  fallbackId: string,
): string {
  const cleaned = anchorText.trim().split("\n")[0]?.trim() ?? "";
  if (nodeType === "question") {
    const m = /^\s*(?:[（(]\s*[A-Za-z]?\s*[)）]?\s*)?(\d{1,3})\s*(?:[、.．)）]|[（(【[])/.exec(
      cleaned,
    );
    if (m?.[1]) return `第${m[1]}题`;
    return fallbackId;
  }
  if (nodeType === "sub_question") {
    const m = /^\s*(?:[（(]\s*(\d{1,3})\s*[)）]|([①②③④⑤⑥⑦⑧⑨⑩]))/.exec(cleaned);
    if (m?.[1]) return `(${m[1]})`;
    if (m?.[2]) return m[2];
    return fallbackId;
  }
  if (nodeType === "section") {
    const stripped = cleaned.replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+/, "");
    return stripped.slice(0, 28) || fallbackId;
  }
  return cleaned.slice(0, 24) || fallbackId;
}

/**
 * Recovers a total 2D reading order permutation combining:
 *  1) Exact 2D vertical dominance inside the same column band (`h_overlap >= 0.35` & strictly above),
 *  2) Neural 2D pairwise tournament `orderLogits[i, j] = logit(P(i precedes j))` across columns/zones.
 * 100% permutation-invariant to input array order and works for arbitrary 1/2/3/N-column & mixed pages.
 */
export function computeNeuralReadingOrder(
  blocks: readonly AtomicBlock[],
  orderLogits: Float32Array,
): number[] {
  const n = blocks.length;
  const original = () => blocks.map((_, index) => index);
  if (orderLogits.length !== n * n || !orderLogits.every(Number.isFinite)) return original();

  const rawPrecedes = (bi: AtomicBlock, bj: AtomicBlock): boolean => {
    const wi = Math.max(bi.bbox[2] - bi.bbox[0], 1);
    const wj = Math.max(bj.bbox[2] - bj.bbox[0], 1);
    const xInter = Math.min(bi.bbox[2], bj.bbox[2]) - Math.max(bi.bbox[0], bj.bbox[0]);
    const hOverlap = xInter > 0 ? xInter / Math.min(wi, wj) : 0;
    const biCol = bi.columnIndex;
    const bjCol = bj.columnIndex;
    const strictColBefore =
      biCol !== undefined &&
      bjCol !== undefined &&
      biCol >= 0 &&
      bjCol >= 0 &&
      biCol < bjCol &&
      bi.bbox[2] <= bj.bbox[0] + 16;
    const strictColAfter =
      biCol !== undefined &&
      bjCol !== undefined &&
      biCol >= 0 &&
      bjCol >= 0 &&
      biCol > bjCol &&
      bj.bbox[2] <= bi.bbox[0] + 16;
    const verticalBefore =
      !strictColAfter &&
      hOverlap >= 0.35 &&
      bi.bbox[1] < bj.bbox[1] &&
      bi.bbox[3] <= bj.bbox[1] + 6;
    return verticalBefore || strictColBefore;
  };

  const precedes = (i: number, j: number): boolean => {
    const bi = blocks[i];
    const bj = blocks[j];
    if (!bi || !bj) return false;
    return rawPrecedes(bi, bj) && !rawPrecedes(bj, bi);
  };

  const compareCanonical = (i: number, j: number): number => {
    const a = blocks[i];
    const b = blocks[j];
    if (!a || !b) return 0;
    return (
      a.bbox[1] - b.bbox[1] ||
      a.bbox[0] - b.bbox[0] ||
      a.bbox[3] - b.bbox[3] ||
      a.bbox[2] - b.bbox[2] ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    );
  };

  const scores = new Float64Array(n);
  const inDeg = new Int32Array(n);
  const adj: number[][] = Array.from({ length: n }, () => []);

  for (let i = 0; i < n; i += 1) {
    let sum = 0;
    const rowOff = i * n;
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      if (precedes(i, j)) {
        // Strictly above in the same vertical band OR strictly in an earlier XY-Cut column
        sum += 1.0;
        adj[i]!.push(j);
        inDeg[j] = (inDeg[j] ?? 0) + 1;
      } else if (precedes(j, i)) {
        // Strictly below in the same vertical band OR strictly in a later XY-Cut column
        sum += 0.0;
      } else {
        const v = orderLogits[rowOff + j] ?? 0;
        sum += 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, v))));
      }
    }
    scores[i] = sum;
  }

  // Priority Kahn topological sort over strict same-band vertical dominance + XY-Cut column order,
  // using neural 2D tournament scores to order across unpartitioned/complex zones.
  // Guarantees ZERO vertical inversions and ZERO multi-column ping-ponging (e.g. A3 3-column)!
  const visited = new Uint8Array(n);
  const perm: number[] = [];
  let prevEmitted = -1;

  for (let step = 0; step < n; step += 1) {
    let bestIdx = -1;
    let bestScore = -Infinity;
    const prevBlk = prevEmitted >= 0 ? blocks[prevEmitted] : undefined;

    for (let i = 0; i < n; i += 1) {
      if (visited[i] || (inDeg[i] ?? 0) > 0) continue;
      let sc = scores[i] ?? 0;
      // Column-continuation locality: when a ready block sits directly below the just-emitted
      // block in the same 2D vertical band (e.g. a question's figure right below its stem),
      // prefer finishing that column before jumping across the gutter to another column.
      if (prevBlk && blocks[i] && adj[prevEmitted]?.includes(i)) {
        const curBlk = blocks[i]!;
        const vGap = curBlk.bbox[1] - prevBlk.bbox[3];
        const refH = Math.max(
          prevBlk.bbox[3] - prevBlk.bbox[1],
          curBlk.bbox[3] - curBlk.bbox[1],
          32,
        );
        if (vGap <= refH * 2.5) {
          sc += 2.0;
        }
      }
      if (
        bestIdx < 0 ||
        sc > bestScore + 1e-6 ||
        (Math.abs(sc - bestScore) <= 1e-6 && compareCanonical(i, bestIdx) < 0)
      ) {
        bestScore = sc;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) {
      for (let i = 0; i < n; i += 1) {
        if (visited[i]) continue;
        const sc = scores[i] ?? 0;
        if (
          bestIdx < 0 ||
          sc > bestScore + 1e-6 ||
          (Math.abs(sc - bestScore) <= 1e-6 && compareCanonical(i, bestIdx) < 0)
        ) {
          bestScore = sc;
          bestIdx = i;
        }
      }
    }
    if (bestIdx < 0) break;
    visited[bestIdx] = 1;
    perm.push(bestIdx);
    prevEmitted = bestIdx;
    for (const nxt of adj[bestIdx] ?? []) {
      inDeg[nxt] = Math.max(0, (inDeg[nxt] ?? 0) - 1);
    }
  }

  return perm.length === n && new Set(perm).size === n ? perm : original();
}

function pickBestTarget(
  rowIdx: number,
  n: number,
  attachLogits: Float32Array,
  allowedTargets: readonly number[],
): number | null {
  if (allowedTargets.length === 0) return null;
  const rowOffset = rowIdx * n;
  let best = allowedTargets[0] ?? null;
  let bestVal = best !== null ? (attachLogits[rowOffset + best] ?? -Infinity) : -Infinity;
  for (let k = 1; k < allowedTargets.length; k += 1) {
    const cand = allowedTargets[k];
    if (cand === undefined) continue;
    const val = attachLogits[rowOffset + cand] ?? -Infinity;
    if (val > bestVal) {
      bestVal = val;
      best = cand;
    }
  }
  return best;
}

/**
 * Pure 2D model-driven hierarchical tree decoder converting
 * `(role_logits, attach_logits, mat_ref_logits, optional order_logits)`
 * into a 3-level `section` -> `material`/`question` -> `sub_question` tree.
 *
 * When `orderLogits` is provided (v0.2.0 Layout-Graph model), reading order is recovered
 * directly from the neural 2D pairwise tournament matrix, making decoding 100% invariant
 * to input array order and arbitrary K-column layouts.
 */
export function decodeNeuralGroupTree(
  rawBlocks: readonly AtomicBlock[],
  rawRoleLogits: Float32Array,
  rawAttachLogits: Float32Array,
  rawMatRefLogits: Float32Array,
  rawOrderLogits?: Float32Array,
  options: { enableOcr?: boolean; enableHeuristicGuardrails?: boolean } = {},
): NeuralGroupResult {
  const guardrails = options.enableHeuristicGuardrails !== false;
  const n = rawBlocks.length;
  const numRoles = GROUPER_ROLES.length;
  if (n === 0) {
    return { nodes: [], ignoredBlockIds: [], orderedBlocks: [] };
  }

  if (
    rawBlocks.some((b) => !isValidBbox(b.bbox) || !Number.isFinite(b.confidence)) ||
    rawRoleLogits.length !== n * numRoles ||
    rawAttachLogits.length !== n * n ||
    rawMatRefLogits.length !== n * n ||
    (rawOrderLogits !== undefined &&
      (rawOrderLogits.length !== n * n || !rawOrderLogits.every(Number.isFinite))) ||
    ![rawRoleLogits, rawAttachLogits, rawMatRefLogits].every((values) =>
      values.every(Number.isFinite),
    )
  ) {
    throw new Error("Invalid neural grouping inputs");
  }

  // 0. Permute into neural 2D reading order when `orderLogits` is available
  let blocks: AtomicBlock[];
  let roleLogits: Float32Array;
  let attachLogits: Float32Array;
  let matRefLogits: Float32Array;

  if (rawOrderLogits && rawOrderLogits.length >= n * n) {
    const perm = computeNeuralReadingOrder(rawBlocks, rawOrderLogits);
    blocks = perm.map((oldIdx, newIdx) => ({
      ...rawBlocks[oldIdx]!,
      readingOrder: newIdx,
    }));
    roleLogits = new Float32Array(n * numRoles);
    attachLogits = new Float32Array(n * n);
    matRefLogits = new Float32Array(n * n);
    for (let ni = 0; ni < n; ni += 1) {
      const oi = perm[ni]!;
      for (let r = 0; r < numRoles; r += 1) {
        roleLogits[ni * numRoles + r] = rawRoleLogits[oi * numRoles + r] ?? 0;
      }
      for (let nj = 0; nj < n; nj += 1) {
        const oj = perm[nj]!;
        attachLogits[ni * n + nj] = rawAttachLogits[oi * n + oj] ?? 0;
        matRefLogits[ni * n + nj] = rawMatRefLogits[oi * n + oj] ?? 0;
      }
    }
  } else {
    blocks = rawBlocks.map((b, idx) => ({ ...b, readingOrder: idx }));
    roleLogits = rawRoleLogits;
    attachLogits = rawAttachLogits;
    matRefLogits = rawMatRefLogits;
  }

  // 1. Argmax predicted role per block (header/footer, binding-margin cutline, outer-gutter bleed slivers,
  // and first-section masthead preambles are ignored via pure 2D geometric invariants)
  const inferredPageW = Math.max(...blocks.map((b) => b.bbox[2]), 1);
  const inferredPageH = Math.max(...blocks.map((b) => b.bbox[3]), 1);

  // 1a. Detect left/right sealing-margin cutlines (`密封线`/`弥封线`/`装订线`) and main-body horizontal extent
  let leftSealCutX = -1;
  let rightSealCutX = Infinity;
  if (guardrails && blocks.length >= 4) {
    for (const blk of blocks) {
      const bw = blk.bbox[2] - blk.bbox[0];
      const bh = blk.bbox[3] - blk.bbox[1];
      const trimmed = blk.text.trim();
      const isSealToken =
        BINDING_MARGIN_RE.test(trimmed) || (SEAL_GLYPH_RE.test(trimmed) && bw <= 42 && bh <= 42);
      if (!isSealToken) continue;
      if (blk.bbox[2] <= inferredPageW * 0.14 && bw <= inferredPageW * 0.08) {
        leftSealCutX = Math.max(leftSealCutX, blk.bbox[2]);
      } else if (blk.bbox[0] >= inferredPageW * 0.86 && bw <= inferredPageW * 0.08) {
        rightSealCutX = Math.min(rightSealCutX, blk.bbox[0]);
      }
    }
  }

  const wideBodyBlocks = blocks.filter(
    (b) =>
      b.blockType !== "header" &&
      b.blockType !== "footer" &&
      b.bbox[2] - b.bbox[0] >= inferredPageW * 0.16 &&
      (leftSealCutX < 0 || b.bbox[0] >= leftSealCutX - 4) &&
      (rightSealCutX === Infinity || b.bbox[2] <= rightSealCutX + 4),
  );
  const hasMainBodyExtent = blocks.length >= 5 && wideBodyBlocks.length >= 3;
  const mainBodyLeftX = hasMainBodyExtent ? Math.min(...wideBodyBlocks.map((b) => b.bbox[0])) : 0;
  const mainBodyRightX = hasMainBodyExtent
    ? Math.max(...wideBodyBlocks.map((b) => b.bbox[2]))
    : inferredPageW;
  const outerGutterGap = Math.max(14, inferredPageW * 0.02);

  const isBindingMarginFurniture = (blk: AtomicBlock): boolean => {
    const bw = blk.bbox[2] - blk.bbox[0];
    const bh = blk.bbox[3] - blk.bbox[1];
    const trimmed = blk.text.trim();

    // Everything strictly outside a detected binding/sealing line belongs to the margin or adjacent page bleed
    if (leftSealCutX > 0 && blk.bbox[2] <= leftSealCutX + 4) return true;
    if (rightSealCutX < Infinity && blk.bbox[0] >= rightSealCutX - 4) return true;

    // Pure 2D outer-gutter bleed sliver: touches extreme photo edge, is narrow, and sits across a clear
    // horizontal gutter outside the main exam body (catches photographed adjacent-page edges even without OCR'd seal text)
    if (
      hasMainBodyExtent &&
      bw <= inferredPageW * 0.085 &&
      !ARABIC_Q_START_RE.test(trimmed) &&
      !SECTION_HEADER_RE.test(trimmed)
    ) {
      const touchesLeftBleed =
        blk.bbox[0] <= inferredPageW * 0.025 && blk.bbox[2] <= mainBodyLeftX - outerGutterGap;
      const touchesRightBleed =
        blk.bbox[2] >= inferredPageW * 0.975 && blk.bbox[0] >= mainBodyRightX + outerGutterGap;
      if (touchesLeftBleed || touchesRightBleed) return true;
    }

    const nearLeftMargin =
      blocks.length >= 4 && blk.bbox[2] <= inferredPageW * 0.085 && bw <= inferredPageW * 0.075;
    const nearRightMargin =
      blocks.length >= 4 && blk.bbox[0] >= inferredPageW * 0.915 && bw <= inferredPageW * 0.075;
    if (!nearLeftMargin && !nearRightMargin) return false;
    if (BINDING_MARGIN_RE.test(trimmed)) return true;
    // Isolated rotated single-character seal-line glyphs (e.g. "密", "封", "线") or tall narrow margin strips
    if (trimmed.length <= 2 && bw <= 38 && bh <= 38) return true;
    if (bh > bw * 2.5 && blk.blockType !== "figure") return true;
    return false;
  };

  // 1b. Geometric masthead anchor: when the first major section (`一、...` / `第一部分` / `Part I`) sits
  // in the upper half of the first column, non-question banners/badges/metadata strictly above it in the
  // same column (or spanning above all columns) belong to the exam masthead, never to questions.
  const marginIgnored = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    const blk = blocks[i];
    if (
      guardrails &&
      blk &&
      (blk.blockType === "header" || blk.blockType === "footer" || isBindingMarginFurniture(blk))
    ) {
      marginIgnored[i] = 1;
    }
  }

  let firstSecIdx = -1;
  for (let i = 0; i < n; i += 1) {
    if (marginIgnored[i]) continue;
    const blk = blocks[i];
    if (!blk || blk.blockType === "figure") continue;
    const trimmed = blk.text.trim();
    if (
      FIRST_SECTION_HEADING_RE.test(trimmed) &&
      blk.bbox[1] <= inferredPageH * 0.55 &&
      blk.bbox[0] < inferredPageW * 0.55
    ) {
      if (firstSecIdx < 0 || blk.bbox[1] < blocks[firstSecIdx]!.bbox[1]) {
        firstSecIdx = i;
      }
    }
  }

  let firstSecColMinX = 0;
  let firstSecColMaxX = inferredPageW;
  let otherColTopBodyY = Infinity;
  if (firstSecIdx >= 0) {
    const firstSec = blocks[firstSecIdx]!;
    const secCol = firstSec.columnIndex;
    const sameColBlocks =
      secCol !== undefined && secCol >= 0
        ? blocks.filter((b, idx) => !marginIgnored[idx] && b.columnIndex === secCol)
        : blocks.filter(
            (b, idx) =>
              !marginIgnored[idx] &&
              b.bbox[0] < inferredPageW * 0.52 &&
              b.bbox[2] <= inferredPageW * 0.62,
          );
    if (sameColBlocks.length > 0) {
      firstSecColMinX = Math.min(...sameColBlocks.map((b) => b.bbox[0]));
      firstSecColMaxX = Math.max(...sameColBlocks.map((b) => b.bbox[2]));
    }
    for (let i = 0; i < n; i += 1) {
      if (marginIgnored[i] || i === firstSecIdx) continue;
      const b = blocks[i]!;
      const inOtherCol =
        secCol !== undefined && secCol >= 0 && b.columnIndex !== undefined && b.columnIndex >= 0
          ? b.columnIndex !== secCol
          : b.bbox[0] > firstSecColMaxX + 8;
      if (
        inOtherCol &&
        (ARABIC_Q_START_RE.test(b.text.trim()) || SECTION_HEADER_RE.test(b.text.trim()))
      ) {
        otherColTopBodyY = Math.min(otherColTopBodyY, b.bbox[1]);
      }
    }
  }

  const isMastheadPreamble = (idx: number, blk: AtomicBlock): boolean => {
    const trimmed = blk.text.trim();
    if (FIRST_SECTION_HEADING_RE.test(trimmed)) return false;

    if (firstSecIdx >= 0 && idx !== firstSecIdx) {
      const firstSec = blocks[firstSecIdx]!;
      const bh = Math.max(blk.bbox[3] - blk.bbox[1], 1);
      const strictlyAboveSec =
        blk.bbox[3] <= firstSec.bbox[1] + 12 &&
        Math.max(0, blk.bbox[3] - firstSec.bbox[1]) < bh * 0.3;
      if (strictlyAboveSec) {
        const cx = (blk.bbox[0] + blk.bbox[2]) * 0.5;
        const bw = blk.bbox[2] - blk.bbox[0];
        const secCol = firstSec.columnIndex;
        const sameCol =
          (secCol !== undefined && secCol >= 0 && blk.columnIndex === secCol) ||
          (cx >= firstSecColMinX - 24 &&
            cx <= firstSecColMaxX + 24 &&
            blk.bbox[2] <= firstSecColMaxX + 36);
        const spanningAboveAll = blk.bbox[3] <= otherColTopBodyY + 8 && bw >= inferredPageW * 0.35;
        if (sameCol || spanningAboveAll) {
          const looksLikeRealQuestion =
            blk.blockType !== "figure" &&
            ARABIC_Q_START_RE.test(trimmed) &&
            trimmed.length >= 15 &&
            !EXAM_PREAMBLE_CUE_RE.test(trimmed);
          if (!looksLikeRealQuestion) return true;
        }
      }
    }

    // Minimal universal fallback for exam metadata at top of pages without a `一、...` section header
    if (
      blk.blockType !== "figure" &&
      blk.bbox[1] <= inferredPageH * 0.35 &&
      !ARABIC_Q_START_RE.test(trimmed) &&
      !SECTION_HEADER_RE.test(trimmed) &&
      EXAM_PREAMBLE_CUE_RE.test(trimmed)
    ) {
      const hasEarlierQuestionInCol = blocks.some((other, oi) => {
        if (oi === idx || marginIgnored[oi]) return false;
        const sameCol =
          blk.columnIndex !== undefined && other.columnIndex !== undefined
            ? other.columnIndex === blk.columnIndex
            : Math.abs(other.bbox[0] - blk.bbox[0]) <= inferredPageW * 0.25;
        return (
          sameCol && other.bbox[1] < blk.bbox[1] - 4 && ARABIC_Q_START_RE.test(other.text.trim())
        );
      });
      if (!hasEarlierQuestionInCol) return true;
    }

    return false;
  };

  const predRoles = new Int32Array(n);
  for (let i = 0; i < n; i += 1) {
    const blk = blocks[i];
    const previewText =
      options.enableOcr === false && (blk?.blockType === "text" || blk?.blockType === "title");
    if (guardrails && !previewText && blk && (marginIgnored[i] || isMastheadPreamble(i, blk))) {
      predRoles[i] = ROLE_IGNORE;
      continue;
    }
    const off = i * numRoles;
    let bestR = 0;
    let bestV = roleLogits[off] ?? -Infinity;
    for (let r = 1; r < numRoles; r += 1) {
      const v = roleLogits[off + r] ?? -Infinity;
      if (v > bestV) {
        bestV = v;
        bestR = r;
      }
    }
    if (!guardrails) {
      predRoles[i] = bestR;
    } else if (previewText && bestR === ROLE_IGNORE) {
      // Without OCR, a blank text detection is still a visible preview region.
      predRoles[i] = ROLE_B_QUESTION;
    } else if (
      blk &&
      FIGURE_EXPLICIT_QNUM_RE.test(blk.text) &&
      (blk.blockType === "caption" || blk.blockType === "figure" || /^\s*第/.test(blk.text))
    ) {
      predRoles[i] = ROLE_I_QUESTION;
    } else if (blk && blk.blockType !== "figure" && SECTION_HEADER_RE.test(blk.text)) {
      predRoles[i] = ROLE_B_SECTION;
    } else {
      predRoles[i] = bestR;
    }
  }

  // 1b. Structural role guardrails + monotonic question-number sequence consistency:
  // - Explicit monotonically increasing Arabic question numbers (`7. -> 8.`) cannot remain
  //   swallowed inside `I_SECTION`, `I_MATERIAL`, `I_QUESTION`, or `I_SUBQ`.
  // - Unnumbered prose paragraphs sandwiched strictly between consecutive numbered questions
  //   (`10. ...` -> unnumbered diary paragraph -> `11. ...`, or followed directly by `(1)`/`①`)
  //   cannot spawn a phantom `B_QUESTION` when the preceding question is not a closed MCQ.
  const extractLeadingQNum = (text: string): number | null => {
    const m = ARABIC_Q_NUM_RE.exec(text);
    if (!m?.[1]) return null;
    const num = Number.parseInt(m[1], 10);
    return num > 0 && num <= 200 ? num : null;
  };

  const hasNonVisualBlock = blocks.some(
    (b) =>
      b.blockType !== "figure" &&
      b.blockType !== "caption" &&
      b.blockType !== "header" &&
      b.blockType !== "footer",
  );
  let seenQuestionInSec = false;
  let activeMaterialInSec = false;
  let lastTopQNum: number | null = null;
  let lastTopQLeftX = 0;
  let lastTopQCol: number | undefined;
  let activeQuestionHasChoice = false;

  const findNextNumberedQInSec = (fromIdx: number): number | null => {
    for (let j = fromIdx + 1; j < n; j += 1) {
      const jr = predRoles[j];
      if (jr === ROLE_IGNORE) continue;
      if (jr === ROLE_B_SECTION || jr === ROLE_B_MATERIAL) return null;
      const jb = blocks[j];
      if (
        !jb ||
        jb.blockType === "figure" ||
        jb.blockType === "caption" ||
        jb.blockType === "formula"
      ) {
        continue;
      }
      const jTrim = jb.text.trim();
      if (CHOICE_OPT_START_RE.test(jTrim) || SUBQ_START_RE.test(jTrim)) continue;
      const qn = extractLeadingQNum(jTrim);
      if (qn !== null) return qn;
    }
    return null;
  };

  for (let i = 0; guardrails && i < n; i += 1) {
    const r = predRoles[i];
    const blk = blocks[i];
    if (!blk || r === ROLE_IGNORE) continue;
    const trimmed = blk.text.trim();
    if (r === ROLE_B_SECTION) {
      seenQuestionInSec = false;
      activeMaterialInSec = false;
      lastTopQNum = null;
      activeQuestionHasChoice = false;
      continue;
    }

    const isTextLike =
      blk.blockType !== "figure" && blk.blockType !== "caption" && blk.blockType !== "formula";
    const candQNum =
      isTextLike && !CHOICE_OPT_START_RE.test(trimmed) && !SUBQ_START_RE.test(trimmed)
        ? extractLeadingQNum(trimmed)
        : null;

    // A block starting with an explicit top-level Arabic question number (`23. 如图...`, `24. What...`)
    // can never remain swallowed inside `I_SECTION`/`I_MATERIAL`, nor can a monotonically increasing
    // column-aligned top-level number (`7. -> 8.`) remain swallowed inside `I_QUESTION`/`I_SUBQ`!
    const promoteFromSecOrMat =
      (r === ROLE_I_SECTION || r === ROLE_I_MATERIAL) && ARABIC_Q_START_RE.test(trimmed);
    const sameColAsPrevQ =
      lastTopQCol !== undefined && blk.columnIndex !== undefined
        ? blk.columnIndex === lastTopQCol
        : true;
    const promoteMonotonicFromQ =
      (r === ROLE_I_QUESTION || r === ROLE_I_SUBQ) &&
      candQNum !== null &&
      lastTopQNum !== null &&
      candQNum > lastTopQNum &&
      candQNum <= lastTopQNum + 4 &&
      trimmed.length >= 4 &&
      (!sameColAsPrevQ || blk.bbox[0] <= lastTopQLeftX + 36);

    if (promoteFromSecOrMat || promoteMonotonicFromQ) {
      predRoles[i] = ROLE_B_QUESTION;
      seenQuestionInSec = true;
      activeMaterialInSec = false;
      if (candQNum !== null) {
        lastTopQNum = candQNum;
        lastTopQLeftX = blk.bbox[0];
        lastTopQCol = blk.columnIndex;
      }
      activeQuestionHasChoice =
        CHOICE_OPT_START_RE.test(trimmed) || /\n\s*[A-D]\s*[.、．)）]/.test(trimmed);
      continue;
    }
    if (r === ROLE_I_QUESTION || r === ROLE_I_SUBQ) {
      if (CHOICE_OPT_START_RE.test(trimmed) || /\n\s*[A-D]\s*[.、．)）]/.test(trimmed)) {
        activeQuestionHasChoice = true;
      }
      continue;
    }
    if (r === ROLE_B_MATERIAL || r === ROLE_I_MATERIAL) {
      activeMaterialInSec = true;
      continue;
    }
    if (r === ROLE_B_QUESTION) {
      const isPureVisual = blk.blockType === "figure" || blk.blockType === "caption";
      const isEmptyNonVisual =
        trimmed.length === 0 &&
        (blk.blockType === "text" || blk.blockType === "title" || blk.blockType === "caption");
      const isStandaloneFormula = blk.blockType === "formula" && !ARABIC_Q_START_RE.test(trimmed);
      const lines = trimmed
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      const isChoiceRow =
        CHOICE_OPT_START_RE.test(trimmed) ||
        (!ARABIC_Q_START_RE.test(trimmed) &&
          lines.length <= 4 &&
          lines.some((l) => CHOICE_OPT_START_RE.test(l)));
      const isChoiceConclusion =
        !ARABIC_Q_START_RE.test(trimmed) && CHOICE_CONCLUSION_START_RE.test(trimmed);
      const isUnnumberedText =
        blk.blockType === "text" &&
        !ARABIC_Q_START_RE.test(trimmed) &&
        !SUBQ_START_RE.test(trimmed) &&
        !SECTION_HEADER_RE.test(trimmed);
      const isFootnote = isUnnumberedText && FOOTNOTE_START_RE.test(trimmed);
      const nextRole = i + 1 < n ? predRoles[i + 1] : ROLE_IGNORE;
      const sandwichedInMaterial =
        isUnnumberedText &&
        (activeMaterialInSec || nextRole === ROLE_I_MATERIAL) &&
        (nextRole === ROLE_I_MATERIAL || (activeMaterialInSec && !/[?？]\s*$/.test(trimmed)));
      const isDialogueOrBulletCont =
        isUnnumberedText &&
        (seenQuestionInSec || activeMaterialInSec) &&
        READING_CONT_LEAD_RE.test(trimmed) &&
        !/[?？]\s*$/.test(trimmed);

      // Unnumbered prose paragraph strictly between consecutive numbered questions (`N` and `N+1`),
      // or directly continuing an open (non-MCQ) numbered question into its `(1)/(2)` sub-questions.
      const nextQNum =
        isUnnumberedText && seenQuestionInSec && lastTopQNum !== null && !activeQuestionHasChoice
          ? findNextNumberedQInSec(i)
          : null;
      const sandwichedBetweenConsecutiveQ =
        isUnnumberedText &&
        seenQuestionInSec &&
        !activeMaterialInSec &&
        !activeQuestionHasChoice &&
        !READING_INTRO_RE.test(trimmed) &&
        lastTopQNum !== null &&
        (nextQNum === lastTopQNum + 1 || (sameColAsPrevQ && nextRole === ROLE_B_SUBQ));

      if (options.enableOcr !== false && isEmptyNonVisual && hasNonVisualBlock) {
        predRoles[i] = ROLE_IGNORE;
      } else if (sandwichedInMaterial) {
        predRoles[i] = ROLE_I_MATERIAL;
        activeMaterialInSec = true;
      } else if (isFootnote && (activeMaterialInSec || seenQuestionInSec)) {
        predRoles[i] = activeMaterialInSec ? ROLE_I_MATERIAL : ROLE_I_QUESTION;
      } else if (isDialogueOrBulletCont) {
        predRoles[i] = activeMaterialInSec ? ROLE_I_MATERIAL : ROLE_I_QUESTION;
      } else if (sandwichedBetweenConsecutiveQ) {
        predRoles[i] = ROLE_I_QUESTION;
      } else if (
        (isPureVisual && hasNonVisualBlock) ||
        (seenQuestionInSec && (isStandaloneFormula || isChoiceRow || isChoiceConclusion))
      ) {
        predRoles[i] = ROLE_I_QUESTION;
        if (isChoiceRow) activeQuestionHasChoice = true;
      } else {
        seenQuestionInSec = true;
        activeMaterialInSec = false;
        if (candQNum !== null) {
          lastTopQNum = candQNum;
          lastTopQLeftX = blk.bbox[0];
          lastTopQCol = blk.columnIndex;
        }
        activeQuestionHasChoice = isChoiceRow || /\n\s*[A-D]\s*[.、．)）]/.test(trimmed);
      }
    }
  }

  // 2. Collect anchors by role
  const sectionAnchors: number[] = [];
  const materialAnchors: number[] = [];
  const questionAnchors: number[] = [];
  const subqAnchors: number[] = [];
  const ignoredBlockIds: string[] = [];

  for (let i = 0; i < n; i += 1) {
    const r = predRoles[i];
    if (r === ROLE_B_SECTION) sectionAnchors.push(i);
    else if (r === ROLE_B_MATERIAL) materialAnchors.push(i);
    else if (r === ROLE_B_QUESTION) questionAnchors.push(i);
    else if (r === ROLE_B_SUBQ) subqAnchors.push(i);
    else if (r === ROLE_IGNORE) {
      const blk = blocks[i];
      if (blk) ignoredBlockIds.push(blk.id);
    }
  }

  for (let i = 0; i < n; i += 1) {
    const r = predRoles[i];
    if (r === ROLE_I_QUESTION && questionAnchors.length === 0) {
      predRoles[i] = ROLE_B_QUESTION;
      questionAnchors.push(i);
    } else if (r === ROLE_I_MATERIAL && materialAnchors.length === 0) {
      predRoles[i] = ROLE_B_MATERIAL;
      materialAnchors.push(i);
    } else if (r === ROLE_I_SECTION && sectionAnchors.length === 0) {
      predRoles[i] = ROLE_B_SECTION;
      sectionAnchors.push(i);
    } else if (r === ROLE_I_SUBQ && subqAnchors.length === 0 && questionAnchors.length > 0) {
      predRoles[i] = ROLE_I_QUESTION;
    }
  }

  // 3. Assign blocks to anchors via 2D learned pointers + universal projective tree invariants
  const anchorMembers = new Map<number, number[]>();
  const initAnchor = (idx: number) => {
    if (!anchorMembers.has(idx)) anchorMembers.set(idx, [idx]);
  };
  for (const a of [...sectionAnchors, ...materialAnchors, ...questionAnchors, ...subqAnchors]) {
    initAnchor(a);
  }

  const lastSectionBefore = (i: number): number => {
    let best = -1;
    for (const s of sectionAnchors) {
      if (s < i) best = s;
      else break;
    }
    return best;
  };

  const isSameRowBeside = (aIdx: number, bIdx: number): boolean => {
    if (!guardrails) return false;
    const a = blocks[aIdx];
    const b = blocks[bIdx];
    if (!a || !b) return false;
    const cyA = (a.bbox[1] + a.bbox[3]) * 0.5;
    const cyB = (b.bbox[1] + b.bbox[3]) * 0.5;
    const hRef = Math.max(a.bbox[3] - a.bbox[1], b.bbox[3] - b.bbox[1], 24);
    return Math.abs(cyA - cyB) <= hRef * 1.2 && (a.columnIndex ?? 0) === (b.columnIndex ?? 0);
  };

  const subqParent = new Map<number, number>();
  const activeSubqAnchors: number[] = [];
  for (const sq of subqAnchors) {
    const secFloor = lastSectionBefore(sq);
    const validQs = questionAnchors.filter((q) => q < sq && q > secFloor);
    const immediateQ = validQs.length > 0 ? validQs[validQs.length - 1] : undefined;
    if (immediateQ !== undefined) {
      subqParent.set(sq, immediateQ);
      activeSubqAnchors.push(sq);
    } else if (secFloor >= 0 && isSameRowBeside(sq, secFloor)) {
      const members = anchorMembers.get(secFloor) ?? [secFloor];
      if (!members.includes(sq)) members.push(sq);
      anchorMembers.set(secFloor, members);
    } else {
      questionAnchors.push(sq);
      questionAnchors.sort((a, b) => a - b);
    }
  }

  const filterProjectiveCandidates = (
    i: number,
    anchors: readonly number[],
    kind: "section" | "material" | "question" | "subq",
  ): number[] => {
    if (!guardrails) return [...anchors];
    const blk = blocks[i];
    const blkCol = blk?.columnIndex ?? 0;
    const isFloatingVisual = blk?.blockType === "figure" || blk?.blockType === "caption";
    const secFloor = kind === "section" ? -1 : lastSectionBefore(i);

    if (kind === "question") {
      const prevInSec = anchors.filter((a) => a < i && a > secFloor);
      const nearestPrev = prevInSec.length > 0 ? prevInSec[prevInSec.length - 1] : undefined;
      if (isFloatingVisual && blk) {
        // Pure 2D spatial band guard: a figure/caption prefers anchors overlapping its
        // horizontal column band (or sitting right beside it in the same column) over
        // anchors in a completely disjoint column across the page.
        const bw = Math.max(blk.bbox[2] - blk.bbox[0], 1);
        const sharesBand = (aIdx: number): boolean => {
          const ab = blocks[aIdx];
          if (!ab) return false;
          const aw = Math.max(ab.bbox[2] - ab.bbox[0], 1);
          const xInter = Math.min(blk.bbox[2], ab.bbox[2]) - Math.max(blk.bbox[0], ab.bbox[0]);
          if (xInter > 0 && xInter / Math.min(bw, aw) >= 0.15) return true;
          // Also allow side-by-side figure/QR on the same row within the same column
          const yInter = Math.min(blk.bbox[3], ab.bbox[3]) - Math.max(blk.bbox[1], ab.bbox[1]);
          const minH = Math.max(Math.min(blk.bbox[3] - blk.bbox[1], ab.bbox[3] - ab.bbox[1]), 1);
          return yInter / minH >= 0.35 && (ab.columnIndex ?? 0) === blkCol;
        };

        const sameBandPrev = [...anchors]
          .filter((a) => a < i && a > secFloor && sharesBand(a))
          .sort((a, b) => (blocks[b]?.bbox[3] ?? 0) - (blocks[a]?.bbox[3] ?? 0))[0];
        const sameBandNext = anchors.find(
          (a) =>
            a > i && a <= i + 2 && sharesBand(a) && !sectionAnchors.some((s) => s > i && s < a),
        );

        const cands: number[] = [];
        if (sameBandPrev !== undefined) cands.push(sameBandPrev);
        if (sameBandNext !== undefined) cands.push(sameBandNext);
        if (cands.length > 0) return cands;

        if (nearestPrev !== undefined) cands.push(nearestPrev);
        const nextSameCol = anchors.find(
          (a) =>
            a > i &&
            a <= i + 2 &&
            (blocks[a]?.columnIndex ?? 0) === blkCol &&
            !sectionAnchors.some((s) => s > i && s < a),
        );
        if (nextSameCol !== undefined) cands.push(nextSameCol);
        return cands;
      }
      return nearestPrev !== undefined ? [nearestPrev] : [];
    }

    if (kind === "subq") {
      const lastQ = questionAnchors.filter((q) => q < i).pop() ?? -1;
      const floor = Math.max(secFloor, lastQ);
      const prevSub = anchors.filter((a) => a < i && a > floor);
      const nearestSub = prevSub.length > 0 ? prevSub[prevSub.length - 1] : undefined;
      return nearestSub !== undefined ? [nearestSub] : [];
    }

    const prev = anchors.filter((a) => a < i && a > secFloor);
    const nearest = prev.length > 0 ? prev[prev.length - 1] : undefined;
    if (nearest !== undefined) {
      if (kind === "section") {
        const secBlk = blocks[nearest];
        const secCol = secBlk?.columnIndex ?? 0;
        // A section continuation must stay in the same column, with no intervening questions,
        // and sit directly adjacent to the section banner.
        if (secCol !== blkCol) return [];
        if (questionAnchors.some((q) => q > nearest && q < i)) return [];
        if (secBlk && blk && blk.bbox[1] - secBlk.bbox[3] > 90) return [];
      }
      return [nearest];
    }
    if (isFloatingVisual) {
      const nextSameCol = anchors.find(
        (a) => a > i && a <= i + 2 && (blocks[a]?.columnIndex ?? 0) === blkCol,
      );
      if (nextSameCol !== undefined) return [nextSameCol];
    }
    return [];
  };

  // 3a. Build explicit question-number lookup (`第X题图` -> question anchor `第X题`)
  const questionAnchorByNum = new Map<number, number[]>();
  for (const qa of questionAnchors) {
    const txt = blocks[qa]?.text.trim() ?? "";
    const m = /^\s*(?:[（(]\s*[A-Za-z]?\s*[)）]?\s*)?(\d{1,3})\s*(?:[、.．)）]|[（(【[])/.exec(txt);
    if (m?.[1]) {
      const qNum = Number.parseInt(m[1], 10);
      if (qNum > 0 && qNum <= 200) {
        const anchors = questionAnchorByNum.get(qNum) ?? [];
        anchors.push(qa);
        questionAnchorByNum.set(qNum, anchors);
      }
    }
  }

  // Pair each figure/caption with an explicit `第X题图` question anchor when present
  const explicitFigureTarget = new Map<number, number>();
  const detachedFigureIndices = new Set<number>();

  const extractExplicitFigNum = (text: string): number | null => {
    const m = FIGURE_EXPLICIT_QNUM_RE.exec(text);
    if (!m?.[1]) return null;
    const num = Number.parseInt(m[1], 10);
    return num > 0 && num <= 200 ? num : null;
  };

  // First inspect explicit captions / figure text directly
  const captionNumByIdx = new Map<number, number>();
  for (let i = 0; guardrails && i < n; i += 1) {
    const blk = blocks[i];
    if (!blk || predRoles[i] === ROLE_IGNORE) continue;
    const num = extractExplicitFigNum(blk.text);
    if (
      num !== null &&
      (blk.blockType === "caption" || blk.blockType === "figure" || blk.text.trim().length <= 16)
    ) {
      captionNumByIdx.set(i, num);
    }
  }

  // Link each `figure` to its directly underlying caption (`第X题图`) within the same X span
  for (let i = 0; i < n; i += 1) {
    const blk = blocks[i];
    if (!blk || predRoles[i] === ROLE_IGNORE) continue;
    let explicitNum = captionNumByIdx.get(i) ?? null;

    if (explicitNum === null && blk.blockType === "figure") {
      const fw = Math.max(blk.bbox[2] - blk.bbox[0], 1);
      let bestCapDist = Infinity;
      for (const [capIdx, capNum] of captionNumByIdx.entries()) {
        if (capIdx === i || lastSectionBefore(capIdx) !== lastSectionBefore(i)) continue;
        const cap = blocks[capIdx];
        if (!cap) continue;
        const cw = Math.max(cap.bbox[2] - cap.bbox[0], 1);
        const xInter = Math.min(blk.bbox[2], cap.bbox[2]) - Math.max(blk.bbox[0], cap.bbox[0]);
        const hOv = xInter > 0 ? xInter / Math.min(fw, cw) : 0;
        const vGap = cap.bbox[1] - blk.bbox[3];
        if (hOv >= 0.3 && vGap >= -12 && vGap <= 64 && Math.abs(vGap) < bestCapDist) {
          bestCapDist = Math.abs(vGap);
          explicitNum = capNum;
        }
      }
    }

    if (explicitNum !== null) {
      const matches = questionAnchorByNum.get(explicitNum) ?? [];
      const local = matches.filter((qa) => lastSectionBefore(qa) === lastSectionBefore(i));
      const distance = (qa: number) => {
        const box = blocks[qa]!.bbox;
        return Math.hypot(box[0] - blk.bbox[0], box[3] - blk.bbox[1]);
      };
      const targetAnchor =
        local.sort((a, b) => distance(a) - distance(b))[0] ??
        (matches.length === 1 ? matches[0] : undefined);
      if (targetAnchor !== undefined) {
        explicitFigureTarget.set(i, targetAnchor);
        // Mark as detached if another question anchor sits between the figure and its target
        // (or they are in different columns), so figureBboxes links cleanly without stretching
        // the target question's blue text bbox across unrelated questions!
        const lo = Math.min(i, targetAnchor);
        const hi = Math.max(i, targetAnchor);
        const hasInterveningQ = questionAnchors.some((qa) => qa > lo && qa < hi);
        const diffCol = (blocks[i]?.columnIndex ?? 0) !== (blocks[targetAnchor]?.columnIndex ?? 0);
        if (hasInterveningQ || diffCol) {
          detachedFigureIndices.add(i);
        }
      }
    }
  }

  for (let i = 0; i < n; i += 1) {
    const r = predRoles[i];
    if (
      explicitFigureTarget.has(i) &&
      (r === ROLE_I_QUESTION || r === ROLE_I_SUBQ || r === ROLE_I_MATERIAL)
    ) {
      const target = explicitFigureTarget.get(i)!;
      const members = anchorMembers.get(target) ?? [target];
      if (!members.includes(i)) members.push(i);
      anchorMembers.set(target, members);
      continue;
    }

    let target: number | null = null;
    if (r === ROLE_I_SECTION) {
      target = pickBestTarget(
        i,
        n,
        attachLogits,
        filterProjectiveCandidates(i, sectionAnchors, "section"),
      );
      if (target === null) {
        // An orphan I_SECTION separated from the previous section banner (e.g. top of next column
        // after questions in col 0) is a question block rather than a new section header unless it
        // explicitly matches a CJK section heading.
        const blk = blocks[i];
        const trimmed = blk?.text.trim() ?? "";
        if (guardrails && blk && !SECTION_HEADER_RE.test(trimmed)) {
          questionAnchors.push(i);
          questionAnchors.sort((a, b) => a - b);
          initAnchor(i);
          target = i;
        } else {
          sectionAnchors.push(i);
          sectionAnchors.sort((a, b) => a - b);
          initAnchor(i);
          target = i;
        }
      }
    } else if (r === ROLE_I_MATERIAL) {
      target = pickBestTarget(
        i,
        n,
        attachLogits,
        filterProjectiveCandidates(i, materialAnchors, "material"),
      );
    } else if (r === ROLE_I_QUESTION) {
      const cands = filterProjectiveCandidates(i, questionAnchors, "question");
      // Strict adjacent-column continuation guard for non-figure text continuations:
      // only the LAST question of column `c - 1` may continue at the top of column `c`.
      const blk = blocks[i];
      const blkCol = blk?.columnIndex;
      const isFloatingVisual = blk?.blockType === "figure" || blk?.blockType === "caption";
      const safeCands =
        guardrails && !isFloatingVisual && blkCol !== undefined && blkCol >= 0
          ? cands.filter((cand) => {
              const candCol = blocks[cand]?.columnIndex;
              if (candCol === undefined || candCol < 0 || candCol === blkCol) return true;
              if (candCol !== blkCol - 1) return false;
              const isLastInPrevCol = !questionAnchors.some(
                (qa) => qa > cand && blocks[qa]?.columnIndex === candCol,
              );
              const anyQInCurColBeforeI = questionAnchors.some(
                (qa) => qa < i && blocks[qa]?.columnIndex === blkCol,
              );
              return isLastInPrevCol && !anyQInCurColBeforeI;
            })
          : cands;
      target = pickBestTarget(i, n, attachLogits, safeCands);
      if (target === null) {
        const secFloor = lastSectionBefore(i);
        if (secFloor >= 0 && isSameRowBeside(i, secFloor)) {
          target = secFloor;
        } else {
          questionAnchors.push(i);
          questionAnchors.sort((a, b) => a - b);
          initAnchor(i);
          target = i;
        }
      }
    } else if (r === ROLE_I_SUBQ) {
      const curBlk = blocks[i];
      const isChoiceOption = curBlk ? CHOICE_OPT_START_RE.test(curBlk.text.trim()) : false;
      const subCands = filterProjectiveCandidates(i, activeSubqAnchors, "subq");
      const subAnchorBlk = subCands[0] !== undefined ? blocks[subCands[0]] : undefined;
      const subIsCircledStatement =
        subAnchorBlk !== undefined &&
        /^\s*[①②③④⑤⑥⑦⑧⑨⑩]/.test(subAnchorBlk.text.trim()) &&
        !/[（(]\s*[)）]/.test(subAnchorBlk.text);
      if (guardrails && isChoiceOption && subIsCircledStatement) {
        target = pickBestTarget(
          i,
          n,
          attachLogits,
          filterProjectiveCandidates(i, questionAnchors, "question"),
        );
      } else {
        target = pickBestTarget(i, n, attachLogits, subCands);
        if (target === null) {
          target = pickBestTarget(
            i,
            n,
            attachLogits,
            filterProjectiveCandidates(i, questionAnchors, "question"),
          );
        }
      }
    }
    if (target === null && (r === ROLE_I_MATERIAL || r === ROLE_I_SUBQ)) {
      // A later anchor on the page cannot own an orphan at the start of this section.
      const anchors = r === ROLE_I_MATERIAL ? materialAnchors : questionAnchors;
      anchors.push(i);
      anchors.sort((a, b) => a - b);
      initAnchor(i);
      continue;
    }
    if (target !== null) {
      const members = anchorMembers.get(target) ?? [target];
      if (!members.includes(i)) members.push(i);
      anchorMembers.set(target, members);
    }
  }

  const makeNode = (
    id: string,
    nodeType: QuestionNode["nodeType"],
    anchorIdx: number,
    memberIndices: number[],
    sharedRefIds: string[] = [],
    children: QuestionNode[] = [],
  ): QuestionNode => {
    const sortedIdx = Array.from(new Set(memberIndices)).sort((a, b) => a - b);
    const blks = sortedIdx
      .map((idx) => blocks[idx])
      .filter((b): b is AtomicBlock => b !== undefined);
    // Exclude non-contiguous explicitly linked figures/captions from the main text bounding box
    // so a shared figure strip (e.g. "第2题图 / 第3题图 / 第4题图") never causes overlapping question boxes,
    // while keeping them intact in `figureBboxes` for canvas highlighting and standalone PNG export!
    const coreBlks = sortedIdx
      .filter((idx) => !detachedFigureIndices.has(idx))
      .map((idx) => blocks[idx])
      .filter((b): b is AtomicBlock => b !== undefined);
    const bboxBlks = coreBlks.length > 0 ? coreBlks : blks;
    const anchorBlk = blocks[anchorIdx] ?? blks[0];
    return {
      id,
      nodeType,
      label: deriveLabel(nodeType, anchorBlk?.text ?? "", id),
      blockIds: blks.map((b) => b.id),
      sharedRefIds,
      bboxes: buildPerColumnBboxes2D(bboxBlks),
      figureBboxes: blks.filter((b) => b.blockType === "figure").map((b) => b.bbox),
      text: blks
        .map((b) => b.text.trim())
        .filter(Boolean)
        .join("\n"),
      children,
    };
  };

  // 4. Build material nodes first
  const materialIdByAnchor = new Map<number, string>();
  const nodeByAnchor = new Map<number, QuestionNode>();

  materialAnchors.sort((a, b) => a - b);
  materialAnchors.forEach((anchor, idx) => {
    const id = `M${idx + 1}`;
    materialIdByAnchor.set(anchor, id);
    nodeByAnchor.set(
      anchor,
      makeNode(id, "material", anchor, anchorMembers.get(anchor) ?? [anchor]),
    );
  });

  // 5. Build question nodes (nesting sub_questions)
  questionAnchors.sort((a, b) => a - b);
  questionAnchors.forEach((qAnchor, qIdx) => {
    const qId = `Q${qIdx + 1}`;
    const childSubAnchors = activeSubqAnchors
      .filter((sq) => subqParent.get(sq) === qAnchor)
      .sort((a, b) => a - b);

    const subNodes: QuestionNode[] = [];
    const allQMembers = [...(anchorMembers.get(qAnchor) ?? [qAnchor])];

    childSubAnchors.forEach((sqAnchor, sIdx) => {
      const sqMembers = anchorMembers.get(sqAnchor) ?? [sqAnchor];
      allQMembers.push(...sqMembers);
      subNodes.push(makeNode(`${qId}_sub${sIdx + 1}`, "sub_question", sqAnchor, sqMembers));
    });

    const refs: string[] = [];
    for (const mAnchor of materialAnchors) {
      const logit = matRefLogits[qAnchor * n + mAnchor] ?? -10;
      if (logit >= 0.0) {
        const mid = materialIdByAnchor.get(mAnchor);
        if (mid) refs.push(mid);
      }
    }

    nodeByAnchor.set(qAnchor, makeNode(qId, "question", qAnchor, allQMembers, refs, subNodes));
  });

  // 6. Build section nodes and nest subsequent materials/questions under their active section
  sectionAnchors.sort((a, b) => a - b);
  sectionAnchors.forEach((sAnchor, sIdx) => {
    const sId = `S${sIdx + 1}`;
    nodeByAnchor.set(
      sAnchor,
      makeNode(sId, "section", sAnchor, anchorMembers.get(sAnchor) ?? [sAnchor]),
    );
  });

  const orderedTopAnchors = [...sectionAnchors, ...materialAnchors, ...questionAnchors].sort(
    (a, b) => a - b,
  );
  const rootNodes: QuestionNode[] = [];
  let activeSection: QuestionNode | null = null;

  for (const anchor of orderedTopAnchors) {
    const node = nodeByAnchor.get(anchor);
    if (!node) continue;
    if (node.nodeType === "section") {
      rootNodes.push(node);
      activeSection = node;
    } else if (activeSection) {
      activeSection.children.push(node);
    } else {
      rootNodes.push(node);
    }
  }

  return { nodes: rootNodes, ignoredBlockIds, orderedBlocks: blocks };
}
