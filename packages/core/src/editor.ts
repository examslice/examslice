import { checkedPageBbox, unionBboxes } from "./geometry.js";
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

function cleanReferences(nodes: QuestionNode[], replacements = new Map<string, string>()): QuestionNode[] {
  const ids = new Set(flattenNodes(nodes).map((node) => node.id));
  const clean = (node: QuestionNode): QuestionNode => ({
    ...node,
    sharedRefIds: [...new Set(node.sharedRefIds.map((id) => replacements.get(id) ?? id))]
      .filter((id) => id !== node.id && ids.has(id)),
    children: node.children.map(clean),
  });
  return nodes.map(clean);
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

  // A question often aggregates its children's blocks already. Consume each
  // selected subtree once and lift surviving children to the merged node.
  const children: QuestionNode[] = [];
  const prune = (list: readonly QuestionNode[]): QuestionNode[] =>
    list.flatMap((node) => {
      const remaining = prune(node.children);
      return idSet.has(node.id) ? remaining : [{ ...node, children: remaining }];
    });
  const roots = (list: readonly QuestionNode[]): QuestionNode[] =>
    list.flatMap((node) => idSet.has(node.id) ? [node] : roots(node.children));
  for (const root of roots(nodes)) children.push(...prune(root.children));

  const blockIds = new Set<string>();
  const texts = new Set<string>();
  const seenLines = new Set<string>();
  for (const node of targets) {
    if (!node.blockIds.length || node.blockIds.some((id) => !blockIds.has(id))) {
      const overlapping = node.blockIds.some((id) => blockIds.has(id));
      const lines = node.text.trim().split("\n");
      const text = overlapping ? lines.filter((line) => !seenLines.has(line)).join("\n") : node.text.trim();
      if (text) texts.add(text);
      for (const line of lines) seenLines.add(line);
    }
    for (const id of node.blockIds) blockIds.add(id);
  }
  const mergedBbox = unionBboxes(targets.flatMap((n) => n.bboxes));
  const combined: QuestionNode = {
    ...first,
    nodeType: "question",
    blockIds: [...blockIds],
    sharedRefIds: targets.flatMap((n) => n.sharedRefIds),
    bboxes: mergedBbox ? [mergedBbox] : [],
    figureBboxes: [...new Map(targets.flatMap((n) =>
      n.figureBboxes.map((box) => [box.join(","), box] as const))).values()],
    text: [...texts].join("\n"),
    children,
  };

  const transform = (list: readonly QuestionNode[]): QuestionNode[] =>
    list.flatMap((node) => {
      if (node === first) return [combined];
      if (idSet.has(node.id)) return [];
      return [{ ...node, children: transform(node.children) }];
    });

  return cleanReferences(transform(nodes), new Map(targets.map((node) => [node.id, first.id])));
}

/**
 * Recursively deletes a node by ID from a nested tree.
 */
export function deleteQuestionNode(
  nodes: readonly QuestionNode[],
  nodeId: string,
): QuestionNode[] {
  const remove = (list: readonly QuestionNode[]): QuestionNode[] =>
    list.filter((node) => node.id !== nodeId)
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
  const nextNum = countQuestions(nodes) + 1;
  const id = `Q_manual_${Date.now().toString(36)}_${nextNum}`;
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
