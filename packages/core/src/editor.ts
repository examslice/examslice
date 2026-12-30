import { clampBbox, unionBboxes } from "./geometry.js";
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
  const clamped = clampBbox(nextBbox, pageWidth, pageHeight);
  return nodes.map((node) => {
    if (node.id === nodeId) {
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

/**
 * Merges two or more selected nodes (anywhere in the tree) into a single combined question node.
 */
export function mergeQuestionNodes(
  nodes: readonly QuestionNode[],
  nodeIds: readonly string[],
): QuestionNode[] {
  const idSet = new Set(nodeIds);
  if (idSet.size < 2) {
    return [...nodes];
  }

  const all = flattenNodes(nodes);
  const targets = all.filter((n) => idSet.has(n.id));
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
    children: targets.flatMap((n) => n.children.filter((c) => !idSet.has(c.id))),
  };

  let inserted = false;
  const transform = (list: readonly QuestionNode[]): QuestionNode[] => {
    const out: QuestionNode[] = [];
    for (const node of list) {
      if (idSet.has(node.id)) {
        if (!inserted) {
          out.push(combined);
          inserted = true;
        }
        continue;
      }
      out.push(
        node.children.length > 0 ? { ...node, children: transform(node.children) } : node,
      );
    }
    return out;
  };

  return transform(nodes);
}

/**
 * Recursively deletes a node by ID from a nested tree.
 */
export function deleteQuestionNode(
  nodes: readonly QuestionNode[],
  nodeId: string,
): QuestionNode[] {
  const out: QuestionNode[] = [];
  for (const node of nodes) {
    if (node.id === nodeId) continue;
    out.push(
      node.children.length > 0
        ? { ...node, children: deleteQuestionNode(node.children, nodeId) }
        : node,
    );
  }
  return out;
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
  const nextNum = countQuestions(nodes) + 1;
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
