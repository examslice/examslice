import { clampBbox, unionBboxes } from "./geometry.js";
import type { BBox, QuestionNode } from "./types.js";

/**
 * Immutable helper to update a question node's primary bounding box (clamped to page bounds).
 */
export function updateNodeBbox(
  nodes: readonly QuestionNode[],
  nodeId: string,
  nextBbox: BBox,
  pageWidth: number,
  pageHeight: number,
): QuestionNode[] {
  const clamped = clampBbox(nextBbox, pageWidth, pageHeight);
  return nodes.map((node) =>
    node.id === nodeId
      ? {
          ...node,
          bboxes: [clamped],
        }
      : node,
  );
}

/**
 * Merges two or more selected nodes into a single combined question node.
 */
export function mergeQuestionNodes(
  nodes: readonly QuestionNode[],
  nodeIds: readonly string[],
): QuestionNode[] {
  const idSet = new Set(nodeIds);
  if (idSet.size < 2) {
    return [...nodes];
  }
  const targets = nodes.filter((n) => idSet.has(n.id));
  const first = targets[0];
  if (!first || targets.length < 2) {
    return [...nodes];
  }

  const allBoxes = targets.flatMap((n) => n.bboxes);
  const mergedBbox = unionBboxes(allBoxes);
  const combined: QuestionNode = {
    ...first,
    nodeType: "question",
    blockIds: targets.flatMap((n) => n.blockIds),
    sharedRefIds: Array.from(new Set(targets.flatMap((n) => n.sharedRefIds))),
    bboxes: mergedBbox ? [mergedBbox] : [],
    figureBboxes: targets.flatMap((n) => n.figureBboxes),
    text: targets
      .map((n) => n.text.trim())
      .filter(Boolean)
      .join("\n"),
    children: targets.flatMap((n) => n.children),
  };

  let inserted = false;
  const result: QuestionNode[] = [];
  for (const node of nodes) {
    if (!idSet.has(node.id)) {
      result.push(node);
    } else if (!inserted) {
      result.push(combined);
      inserted = true;
    }
  }
  return result;
}

/**
 * Deletes a node by ID.
 */
export function deleteQuestionNode(
  nodes: readonly QuestionNode[],
  nodeId: string,
): QuestionNode[] {
  return nodes.filter((n) => n.id !== nodeId);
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
  const nextNum = nodes.filter((n) => n.nodeType === "question").length + 1;
  const id = `Q_manual_${Date.now().toString(36)}_${nextNum}`;
  const clamped = clampBbox(bbox, pageWidth, pageHeight);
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
