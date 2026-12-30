import { unionBboxes, type AtomicBlock, type BBox, type QuestionNode } from "@examslice/core";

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

export interface GrouperVocabConfig {
  schemaVersion: string;
  maxCharLen: number;
  geomDim: number;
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
}

export function parseGrouperVocab(jsonText: string): GrouperVocabConfig {
  const parsed = JSON.parse(jsonText) as GrouperVocabConfig;
  if (!parsed || typeof parsed.vocab !== "object") {
    throw new Error("Invalid grouper_vocab.json");
  }
  return parsed;
}

const ARABIC_Q_START_RE = /^\s*\d{1,3}\s*(?:[.、．)）]|[（(【\[])/;
const SUBQ_START_RE = /^\s*(?:[（(]\s*\d{1,3}\s*[)）]|[①②③④⑤⑥⑦⑧⑨⑩])/;
const CHOICE_OPT_START_RE = /^\s*[A-H]\s*[.、．)）](?!\s*\d{1,2}\s*[.、．])/;
const CJK_HEADING_START_RE =
  /^\s*(?:[一二三四五六七八九十]+[、.．]|第\s*[一二三四五六七八九十\d]+\s*[部分节大题]|Part\s+[IVX\d]+)/i;
const TERMINAL_PUNCT_RE = /[.。?？!！)）;；:：…_—\s]$/;

function isTextLikeBlock(bt: AtomicBlock["blockType"]): boolean {
  return bt === "text" || bt === "title" || bt === "formula" || bt === "caption";
}

/**
 * Encodes ordered `AtomicBlock[]` into the exact `(block_types, geom, char_ids)` tensors
 * expected by `examslice_grouper_fp16.onnx`.
 */
export function featurizeBlocksForGrouper(
  blocks: readonly AtomicBlock[],
  pageWidth: number,
  pageHeight: number,
  vocabCfg: GrouperVocabConfig,
): GrouperInputTensors {
  const n = blocks.length;
  const geomDim = vocabCfg.geomDim || 26;
  const maxCharLen = vocabCfg.maxCharLen || 32;
  const w = Math.max(pageWidth, 1);
  const h = Math.max(pageHeight, 1);

  const blockTypes = new BigInt64Array(n);
  const geom = new Float32Array(n * geomDim);
  const charIds = new BigInt64Array(n * maxCharLen);

  const normBoxes: Array<[number, number, number, number]> = blocks.map((b) => {
    const x1 = Math.max(0, Math.min(1, b.bbox[0] / w));
    const y1 = Math.max(0, Math.min(1, b.bbox[1] / h));
    const x2 = Math.max(x1 + 1e-4, Math.min(1, b.bbox[2] / w));
    const y2 = Math.max(y1 + 1e-4, Math.min(1, b.bbox[3] / h));
    return [x1, y1, x2, y2];
  });

  const colMinX1 = new Map<number, number>();
  for (let i = 0; i < n; i += 1) {
    const b = blocks[i];
    const nb = normBoxes[i];
    if (!b || !nb || !isTextLikeBlock(b.blockType)) continue;
    const col = b.columnIndex ?? 0;
    const cur = colMinX1.get(col);
    if (cur === undefined || nb[0] < cur) colMinX1.set(col, nb[0]);
  }
  const lastTextIdxByCol = new Map<number, number>();

  for (let i = 0; i < n; i += 1) {
    const b = blocks[i];
    const nb = normBoxes[i];
    if (!b || !nb) continue;

    blockTypes[i] = BigInt(BLOCK_TYPE_TO_ID.get(b.blockType) ?? 0);
    const [x1, y1, x2, y2] = nb;
    const bw = x2 - x1;
    const bh = y2 - y1;
    const cx = (x1 + x2) * 0.5;
    const cy = (y1 + y2) * 0.5;

    const col = b.columnIndex ?? 0;
    const colNorm = col >= 0 ? Math.min(col, 3) / 2.0 : -0.5;
    const prevBlk = i > 0 ? blocks[i - 1] : undefined;
    const nextBlk = i + 1 < n ? blocks[i + 1] : undefined;
    const prevBox = i > 0 ? normBoxes[i - 1] : undefined;
    const nextBox = i + 1 < n ? normBoxes[i + 1] : undefined;

    const samePrev = prevBlk && (prevBlk.columnIndex ?? 0) === col ? 1.0 : 0.0;
    const sameNext = nextBlk && (nextBlk.columnIndex ?? 0) === col ? 1.0 : 0.0;
    const vgapPrev = prevBox ? Math.max(-0.5, Math.min(0.5, y1 - prevBox[3])) : 0.0;
    const vgapNext = nextBox ? Math.max(-0.5, Math.min(0.5, nextBox[1] - y2)) : 0.0;
    const dxPrev = prevBox ? Math.max(-0.5, Math.min(0.5, x1 - prevBox[0])) : 0.0;
    const dxNext = nextBox ? Math.max(-0.5, Math.min(0.5, nextBox[0] - x1)) : 0.0;
    const logAspect = Math.log1p(bw / Math.max(bh, 1e-4)) / 4.0;
    const relArea = bw * bh;
    const textLenNorm = Math.min(b.text.length, 200) / 200.0;

    const prevTi = lastTextIdxByCol.get(col);
    const prevTextBox = prevTi !== undefined ? normBoxes[prevTi] : undefined;
    const prevTextBlk = prevTi !== undefined ? blocks[prevTi] : undefined;
    const vgapPrevText = prevTextBox ? Math.max(-0.5, Math.min(0.5, y1 - prevTextBox[3])) : 0.0;
    const dxPrevText = prevTextBox ? Math.max(-0.5, Math.min(0.5, x1 - prevTextBox[0])) : 0.0;
    const prevTrimmed = prevTextBlk ? prevTextBlk.text.trim() : "";
    const prevTextOpenEnd =
      prevTrimmed.length >= 4 && !TERMINAL_PUNCT_RE.test(prevTrimmed) ? 1.0 : 0.0;

    const colLeftIndent = Math.max(-0.2, Math.min(0.5, x1 - (colMinX1.get(col) ?? x1)));
    const trimmed = b.text.trim();
    const startsArabic = ARABIC_Q_START_RE.test(trimmed) ? 1.0 : 0.0;
    const startsSubq = SUBQ_START_RE.test(trimmed) ? 1.0 : 0.0;
    const startsChoice = CHOICE_OPT_START_RE.test(trimmed) ? 1.0 : 0.0;
    const startsCjkHead = CJK_HEADING_START_RE.test(trimmed) ? 1.0 : 0.0;

    const gOff = i * geomDim;
    geom[gOff] = x1;
    geom[gOff + 1] = y1;
    geom[gOff + 2] = x2;
    geom[gOff + 3] = y2;
    geom[gOff + 4] = bw;
    geom[gOff + 5] = bh;
    geom[gOff + 6] = cx;
    geom[gOff + 7] = cy;
    geom[gOff + 8] = colNorm;
    geom[gOff + 9] = samePrev;
    geom[gOff + 10] = sameNext;
    geom[gOff + 11] = vgapPrev;
    geom[gOff + 12] = vgapNext;
    geom[gOff + 13] = dxPrev;
    geom[gOff + 14] = dxNext;
    geom[gOff + 15] = logAspect;
    geom[gOff + 16] = relArea;
    geom[gOff + 17] = textLenNorm;
    if (geomDim >= 26) {
      geom[gOff + 18] = vgapPrevText;
      geom[gOff + 19] = dxPrevText;
      geom[gOff + 20] = colLeftIndent;
      geom[gOff + 21] = startsArabic;
      geom[gOff + 22] = startsSubq;
      geom[gOff + 23] = startsChoice;
      geom[gOff + 24] = startsCjkHead;
      geom[gOff + 25] = prevTextOpenEnd;
    }

    if (isTextLikeBlock(b.blockType)) {
      lastTextIdxByCol.set(col, i);
    }

    const cOff = i * maxCharLen;
    let ci = 0;
    for (const ch of trimmed) {
      if (ci >= maxCharLen) break;
      const vid = vocabCfg.vocab[ch];
      charIds[cOff + ci] = BigInt(vid !== undefined ? vid : 1);
      ci += 1;
    }
  }

  return { blockTypes, geom, charIds, numBlocks: n, geomDim, maxCharLen };
}

function buildPerColumnBboxes(blocks: readonly AtomicBlock[]): BBox[] {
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

function deriveLabel(
  nodeType: QuestionNode["nodeType"],
  anchorText: string,
  fallbackId: string,
): string {
  const cleaned = anchorText.trim().split("\n")[0]?.trim() ?? "";
  if (nodeType === "question") {
    const m = /^\s*(?:[（(]\s*[A-Za-z]?\s*[)）]?\s*)?(\d{1,3})\s*(?:[、.．)）]|[（(【\[])/.exec(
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
 * Pure model-driven hierarchical tree decoder converting `(role_logits, attach_logits, mat_ref_logits)`
 * into a 3-level `section` -> `material`/`question` -> `sub_question` tree with per-column bboxes.
 */
export function decodeNeuralGroupTree(
  blocks: readonly AtomicBlock[],
  roleLogits: Float32Array,
  attachLogits: Float32Array,
  matRefLogits: Float32Array,
): NeuralGroupResult {
  const n = blocks.length;
  const numRoles = GROUPER_ROLES.length;
  if (n === 0) {
    return { nodes: [], ignoredBlockIds: [] };
  }

  // 1. Argmax predicted role per block (header/footer page furniture is always IGNORE)
  const predRoles = new Int32Array(n);
  for (let i = 0; i < n; i += 1) {
    const blk = blocks[i];
    if (blk && (blk.blockType === "header" || blk.blockType === "footer")) {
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
    predRoles[i] = bestR;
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

  // Promote orphan `I_*` blocks if no anchor of that type exists on the page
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

  // 3. Assign blocks to anchors via learned pairwise `attach_logits`
  const anchorMembers = new Map<number, number[]>();
  const initAnchor = (idx: number) => {
    if (!anchorMembers.has(idx)) anchorMembers.set(idx, [idx]);
  };
  for (const a of [...sectionAnchors, ...materialAnchors, ...questionAnchors, ...subqAnchors]) {
    initAnchor(a);
  }

  // Universal tree boundary helper: index of the most recent section anchor strictly before `i`
  const lastSectionBefore = (i: number): number => {
    let best = -1;
    for (const s of sectionAnchors) {
      if (s < i) best = s;
      else break;
    }
    return best;
  };

  // Map each sub_question anchor -> parent question anchor via learned pointer
  // Universal document-tree invariants:
  // 1) Causal: sub-questions attach to a preceding question (`q < sq`)
  // 2) Section barrier: never cross a `section` boundary (`q > lastSectionBefore(sq)`)
  // 3) Projective/non-crossing: attach to the most recent active question before `sq`
  const subqParent = new Map<number, number>();
  const activeSubqAnchors: number[] = [];
  for (const sq of subqAnchors) {
    const secFloor = lastSectionBefore(sq);
    const validQs = questionAnchors.filter((q) => q < sq && q > secFloor);
    const immediateQ = validQs.length > 0 ? validQs[validQs.length - 1] : undefined;
    if (immediateQ !== undefined) {
      subqParent.set(sq, immediateQ);
      activeSubqAnchors.push(sq);
    } else if (
      secFloor >= 0 &&
      blocks[sq] &&
      blocks[secFloor] &&
      (blocks[sq]?.columnIndex ?? 0) === (blocks[secFloor]?.columnIndex ?? 0) &&
      Math.abs((blocks[sq]!.bbox[1] + blocks[sq]!.bbox[3]) * 0.5 - (blocks[secFloor]!.bbox[1] + blocks[secFloor]!.bbox[3]) * 0.5) <=
        Math.max(blocks[secFloor]!.bbox[3] - blocks[secFloor]!.bbox[1], 24) * 1.2
    ) {
      // Same-row subtitle beside a section header before any question -> attach to section
      const members = anchorMembers.get(secFloor) ?? [secFloor];
      if (!members.includes(sq)) members.push(sq);
      anchorMembers.set(secFloor, members);
    } else {
      // No parent question in scope -> promote sub_question to top-level question
      questionAnchors.push(sq);
      questionAnchors.sort((a, b) => a - b);
    }
  }

  /**
   * Projective + causal + section-barrier candidate filter so continuation blocks
   * NEVER jump over an intervening sibling question/section to create overlapping giant boxes.
   */
  const filterProjectiveCandidates = (
    i: number,
    anchors: readonly number[],
    kind: "section" | "material" | "question" | "subq",
  ): number[] => {
    const blk = blocks[i];
    const blkCol = blk?.columnIndex ?? 0;
    const isFloatingVisual = blk?.blockType === "figure" || blk?.blockType === "caption";
    const secFloor = kind === "section" ? -1 : lastSectionBefore(i);

    if (kind === "question") {
      // Preceding questions in the same section scope
      const prevInSec = anchors.filter((a) => a < i && a > secFloor);
      const nearestPrev = prevInSec.length > 0 ? prevInSec[prevInSec.length - 1] : undefined;
      if (isFloatingVisual) {
        // Floating figure/caption: only nearest preceding question OR immediately following same-col question
        const cands: number[] = [];
        if (nearestPrev !== undefined) cands.push(nearestPrev);
        const nextSameCol = anchors.find(
          (a) => a > i && a <= i + 2 && (blocks[a]?.columnIndex ?? 0) === blkCol,
        );
        if (nextSameCol !== undefined) cands.push(nextSameCol);
        return cands;
      }
      return nearestPrev !== undefined ? [nearestPrev] : [];
    }

    if (kind === "subq") {
      // Must not cross any intervening question or section boundary
      const lastQ = questionAnchors.filter((q) => q < i).pop() ?? -1;
      const floor = Math.max(secFloor, lastQ);
      const prevSub = anchors.filter((a) => a < i && a > floor);
      const nearestSub = prevSub.length > 0 ? prevSub[prevSub.length - 1] : undefined;
      return nearestSub !== undefined ? [nearestSub] : [];
    }

    // section / material
    const prev = anchors.filter((a) => a < i && a > secFloor);
    const nearest = prev.length > 0 ? prev[prev.length - 1] : undefined;
    if (nearest !== undefined) {
      // Never merge a column-local section heading into a page-wide spanning title (col=-1)
      if (kind === "section" && (blocks[nearest]?.columnIndex ?? 0) < 0 && blkCol >= 0) {
        return [];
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

  for (let i = 0; i < n; i += 1) {
    const r = predRoles[i];
    let target: number | null = null;
    if (r === ROLE_I_SECTION) {
      target = pickBestTarget(i, n, attachLogits, filterProjectiveCandidates(i, sectionAnchors, "section"));
      if (target === null) {
        // Column-local section after a page-wide spanning title -> promote to its own section anchor
        sectionAnchors.push(i);
        sectionAnchors.sort((a, b) => a - b);
        initAnchor(i);
        target = i;
      }
    } else if (r === ROLE_I_MATERIAL) {
      target = pickBestTarget(i, n, attachLogits, filterProjectiveCandidates(i, materialAnchors, "material"));
    } else if (r === ROLE_I_QUESTION) {
      target = pickBestTarget(i, n, attachLogits, filterProjectiveCandidates(i, questionAnchors, "question"));
      if (target === null) {
        const secFloor = lastSectionBefore(i);
        const secBlk = secFloor >= 0 ? blocks[secFloor] : undefined;
        const curBlk = blocks[i];
        const sameRowAsSec =
          secBlk &&
          curBlk &&
          (secBlk.columnIndex ?? 0) === (curBlk.columnIndex ?? 0) &&
          Math.abs((curBlk.bbox[1] + curBlk.bbox[3]) * 0.5 - (secBlk.bbox[1] + secBlk.bbox[3]) * 0.5) <=
            Math.max(secBlk.bbox[3] - secBlk.bbox[1], 24) * 1.2;
        if (sameRowAsSec) {
          target = secFloor;
        } else {
          // Orphan continuation block (e.g. tail of previous page's question) -> start a question anchor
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
      if (isChoiceOption && subIsCircledStatement) {
        // Choice options A/B/C/D following ①②③④ statements belong to the parent question, not bullet ④
        target = pickBestTarget(i, n, attachLogits, filterProjectiveCandidates(i, questionAnchors, "question"));
      } else {
        target = pickBestTarget(i, n, attachLogits, subCands);
        if (target === null) {
          target = pickBestTarget(i, n, attachLogits, filterProjectiveCandidates(i, questionAnchors, "question"));
        }
      }
    }
    if (target !== null) {
      const members = anchorMembers.get(target) ?? [target];
      if (!members.includes(i)) members.push(i);
      anchorMembers.set(target, members);
    }
  }

  // Helper to materialize a QuestionNode from sorted block indices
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
    const anchorBlk = blocks[anchorIdx] ?? blks[0];
    return {
      id,
      nodeType,
      label: deriveLabel(nodeType, anchorBlk?.text ?? "", id),
      blockIds: blks.map((b) => b.id),
      sharedRefIds,
      bboxes: buildPerColumnBboxes(blks),
      figureBboxes: blks.filter((b) => b.blockType === "figure").map((b) => b.bbox),
      text: blks
        .map((b) => b.text.trim())
        .filter(Boolean)
        .join("\n"),
      children,
    };
  };

  // 4. Build material nodes first so questions can reference their IDs
  const materialIdByAnchor = new Map<number, string>();
  const nodeByAnchor = new Map<number, QuestionNode>();

  materialAnchors.sort((a, b) => a - b);
  materialAnchors.forEach((anchor, idx) => {
    const id = `M${idx + 1}`;
    materialIdByAnchor.set(anchor, id);
    nodeByAnchor.set(anchor, makeNode(id, "material", anchor, anchorMembers.get(anchor) ?? [anchor]));
  });

  // 5. Build question nodes (nesting their predicted `sub_question` children and expanding parent bboxes)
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
    nodeByAnchor.set(sAnchor, makeNode(sId, "section", sAnchor, anchorMembers.get(sAnchor) ?? [sAnchor]));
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

  return { nodes: rootNodes, ignoredBlockIds };
}
