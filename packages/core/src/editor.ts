import { checkedPageBbox, isValidBbox, unionBboxes } from "./geometry.js";
import type { BBox, QuestionNode } from "./types.js";

/**
 * Collects all nodes in depth-first pre-order across nested `section -> question -> sub_question` trees.
 */
export function flattenNodes(nodes: readonly QuestionNode[]): QuestionNode[] {
  const out: QuestionNode[] = [];
  const walk = (list: readonly QuestionNode[]) => {
    for (const n of list) {
      out.push(n);
      if (n.children.length > 0) {
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return out;
}

/**
 * Counts top-level `question` nodes across a nested tree.
 */
export function countQuestions(nodes: readonly QuestionNode[]): number {
  let count = 0;
  const walk = (list: readonly QuestionNode[]) => {
    for (const n of list) {
      if (n.nodeType === "question") {
        count += 1;
        continue;
      }
      if (n.children.length > 0) {
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return count;
}

/**
 * Recursively updates one bounding box fragment (`boxIndex`, default 0) of a node in a nested tree.
 */
export function updateNodeBbox(
  nodes: readonly QuestionNode[],
  nodeId: string,
  nextBbox: BBox,
  pageWidth: number,
  pageHeight: number,
  boxIndex = 0,
): QuestionNode[] {
  const clamped = checkedPageBbox(nextBbox, pageWidth, pageHeight);
  return nodes.map((node) => {
    if (node.id === nodeId) {
      if (!Number.isInteger(boxIndex) || boxIndex < 0 || boxIndex >= node.bboxes.length) {
        throw new RangeError("Invalid bounding box fragment index");
      }
      const nextBoxes = [...node.bboxes];
      nextBoxes[boxIndex] = clamped;
      return {
        ...node,
        bboxes: nextBoxes,
      };
    }
    if (node.children.length > 0) {
      return {
        ...node,
        children: updateNodeBbox(node.children, nodeId, nextBbox, pageWidth, pageHeight, boxIndex),
      };
    }
    return node;
  });
}

function cleanReferences(
  nodes: QuestionNode[],
  replacements = new Map<string, string>(),
): QuestionNode[] {
  const ids = new Set(flattenNodes(nodes).map((node) => node.id));
  const clean = (node: QuestionNode): QuestionNode => ({
    ...node,
    sharedRefIds: [...new Set(node.sharedRefIds.map((id) => replacements.get(id) ?? id))].filter(
      (id) => id !== node.id && ids.has(id),
    ),
    children: node.children.map(clean),
  });
  return nodes.map(clean);
}

/** Only siblings of compatible types may be combined. Material may join a question. */
export function canMergeNodes(
  nodes: readonly QuestionNode[],
  targetIds: readonly string[],
): { ok: boolean; reason?: string } {
  const ids = new Set(targetIds);
  if (ids.size < 2) return { ok: false, reason: "Select at least two different nodes" };
  const all = flattenNodes(nodes);
  const targets = all.filter((node) => ids.has(node.id));
  if (targets.length !== ids.size)
    return { ok: false, reason: "Unknown or duplicate merge target" };

  const siblings = [nodes, ...all.map((node) => node.children)].some(
    (list) => list.filter((node) => ids.has(node.id)).length === ids.size,
  );
  const types = new Set(targets.map((node) => node.nodeType));
  if (
    !siblings ||
    (types.size > 1 &&
      !targets.every((node) => node.nodeType === "material" || node.nodeType === "question"))
  ) {
    return { ok: false, reason: "Cannot merge nodes across incompatible hierarchy levels" };
  }
  return { ok: true };
}

function sameColumn(a: BBox, b: BBox): boolean {
  const overlap = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  return overlap >= Math.min(a[2] - a[0], b[2] - b[0]) / 2;
}

function mergeFragments(boxes: readonly BBox[]): BBox[] {
  const valid = boxes.filter(isValidBbox);
  const columns: { minX: number; maxX: number; boxes: BBox[] }[] = [];
  for (const box of [...valid].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const column = columns.find((group) => sameColumn([group.minX, 0, group.maxX, 1], box));
    if (column) {
      column.minX = Math.min(column.minX, box[0]);
      column.maxX = Math.max(column.maxX, box[2]);
      column.boxes.push(box);
    } else {
      columns.push({ minX: box[0], maxX: box[2], boxes: [box] });
    }
  }
  return columns.flatMap((column) => {
    const spans: BBox[] = [];
    for (const box of column.boxes.sort((a, b) => a[1] - b[1] || a[0] - b[0])) {
      const previous = spans.at(-1);
      if (previous) {
        const height = Math.min(previous[3] - previous[1], box[3] - box[1]);
        const maxGap = Math.min(20, Math.max(4, height / 4));
        if (box[1] - previous[3] <= maxGap) {
          const merged = unionBboxes([previous, box]);
          if (merged) {
            spans[spans.length - 1] = merged;
            continue;
          }
        }
      }
      spans.push(box);
    }
    return spans;
  });
}

/** Combines sibling nodes in tree order and redirects references to the first ID. */
export function mergeQuestionNodes(
  nodes: readonly QuestionNode[],
  nodeIds: readonly string[],
): QuestionNode[] {
  const idSet = new Set(nodeIds);
  if (idSet.size < 2) return [...nodes];
  const validation = canMergeNodes(nodes, nodeIds);
  if (!validation.ok) throw new Error(validation.reason);
  const targets = flattenNodes(nodes).filter((n) => idSet.has(n.id));
  const first = targets[0]!;
  const blockIds = new Set<string>();
  const seenLineByBlockId = new Map<string, string>();
  const texts: string[] = [];
  for (const node of targets) {
    const text = node.text.trim();
    const lines = text ? text.split("\n") : [];
    // Only deduplicate individual lines when a line matches the previously recorded
    // text for that exact blockId, avoiding text loss when textless blocks (e.g. figures)
    // share IDs alongside multi-line text blocks.
    if (lines.length > 0 && lines.length === node.blockIds.length) {
      lines.forEach((line, index) => {
        const id = node.blockIds[index]!;
        const isDuplicateForBlock = blockIds.has(id) && seenLineByBlockId.get(id) === line;
        if (line && !isDuplicateForBlock) {
          texts.push(line);
        }
        if (!blockIds.has(id)) {
          blockIds.add(id);
          if (line) seenLineByBlockId.set(id, line);
        }
      });
    } else {
      if (text && (!node.blockIds.length || node.blockIds.some((id) => !blockIds.has(id)))) {
        texts.push(text);
      }
      for (const id of node.blockIds) blockIds.add(id);
    }
  }
  const combined: QuestionNode = {
    ...first,
    nodeType: targets.some((n) => n.nodeType === "question") ? "question" : first.nodeType,
    blockIds: [...blockIds],
    sharedRefIds: targets.flatMap((n) => n.sharedRefIds),
    bboxes: mergeFragments(targets.flatMap((n) => n.bboxes)),
    figureBboxes: [
      ...new Map(
        targets.flatMap((n) => n.figureBboxes.map((box) => [box.join(","), box] as const)),
      ).values(),
    ],
    text: texts.join("\n"),
    children: targets.flatMap((n) => n.children),
  };

  const transform = (list: readonly QuestionNode[]): QuestionNode[] =>
    list.flatMap((node) => {
      if (node === first) return [combined];
      if (idSet.has(node.id)) return [];
      return [{ ...node, children: transform(node.children) }];
    });

  return cleanReferences(transform(nodes), new Map(targets.map((node) => [node.id, first.id])));
}

export { mergeQuestionNodes as mergeNodes };

/**
 * Recursively deletes a node by ID from a nested tree.
 */
export function deleteQuestionNode(nodes: readonly QuestionNode[], nodeId: string): QuestionNode[] {
  const remove = (list: readonly QuestionNode[]): QuestionNode[] =>
    list
      .filter((node) => node.id !== nodeId)
      .map((node) => ({ ...node, children: remove(node.children) }));
  return cleanReferences(remove(nodes));
}

/**
 * Adds a manual user-drawn question box to the node list.
 */
export function addManualQuestionNode(
  nodes: readonly QuestionNode[],
  bbox: BBox,
  pageWidth: number,
  pageHeight: number,
): QuestionNode[] {
  const existingIds = new Set(flattenNodes(nodes).map((node) => node.id));
  const nextNum = countQuestions(nodes) + 1;
  const stamp = Date.now().toString(36);
  let suffix = nextNum;
  let id = `Q_manual_${stamp}_${suffix}`;
  while (existingIds.has(id)) {
    suffix += 1;
    id = `Q_manual_${stamp}_${suffix}`;
  }
  const clamped = checkedPageBbox(bbox, pageWidth, pageHeight);
  return [
    ...nodes,
    {
      id,
      nodeType: "question",
      label: `手动题 ${nextNum}`,
      blockIds: [],
      sharedRefIds: [],
      bboxes: [clamped],
      figureBboxes: [],
      text: "",
      children: [],
    },
  ];
}
