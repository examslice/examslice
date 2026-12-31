#!/usr/bin/env node
/**
 * Exact TypeScript bridge for `scripts/eval-generalization.py`.
 * Reads JSON payload on stdin:
 *   - mode "prepare": runs `@examslice/core` attachOcrAndSplitMergedBlocks + assignColumnsAndOrder
 *     and `@examslice/webgpu` featurizeBlocksForGrouper.
 *   - mode "decode":  runs `@examslice/webgpu` decodeNeuralGroupTree and returns QuestionNode[].
 *
 * Ensures 100% bit-for-bit parity between Python offline benchmarking and browser runtime.
 */

import fs from "node:fs";
import {
  attachOcrAndSplitMergedBlocks,
  assignColumnsAndOrder,
  flattenNodes,
  unionBboxes,
} from "../packages/core/dist/index.js";
import {
  decodeNeuralGroupTree,
  featurizeBlocksForGrouper,
} from "../packages/webgpu/dist/index.js";

const input = JSON.parse(fs.readFileSync(0, "utf8"));

if (input.mode === "prepare") {
  const { layoutBlocks, ocrLines, width, height, vocabCfg } = input;
  const atomic = attachOcrAndSplitMergedBlocks(layoutBlocks, ocrLines, true);
  const ordered = assignColumnsAndOrder(atomic, width);
  const feats = featurizeBlocksForGrouper(ordered, width, height, vocabCfg);
  process.stdout.write(
    JSON.stringify({
      ordered,
      numBlocks: feats.numBlocks,
      geomDim: feats.geomDim,
      maxCharLen: feats.maxCharLen,
      blockTypes: Array.from(feats.blockTypes, (v) => Number(v)),
      geom: Array.from(feats.geom),
      charIds: Array.from(feats.charIds, (v) => Number(v)),
    }),
  );
} else if (input.mode === "decode") {
  const { ordered, roleLogits, attachLogits, matRefLogits, orderLogits } = input;
  const decoded = decodeNeuralGroupTree(
    ordered,
    new Float32Array(roleLogits),
    new Float32Array(attachLogits),
    new Float32Array(matRefLogits),
    orderLogits ? new Float32Array(orderLogits) : undefined,
  );
  // Extract top-level question boxes (union of each question's per-column segments + figures)
  const flat = flattenNodes(decoded.nodes);
  const questionNodes = flat.filter((n) => n.nodeType === "question");
  const predQuestionBoxes = questionNodes
    .map((q) => unionBboxes([...q.bboxes, ...q.figureBboxes]))
    .filter(Boolean);
  process.stdout.write(
    JSON.stringify({
      nodes: decoded.nodes,
      predQuestionBoxes,
      questionCount: questionNodes.length,
      ignoredCount: decoded.ignoredBlockIds.length,
    }),
  );
} else {
  console.error(`Unknown mode: ${input.mode}`);
  process.exit(1);
}
